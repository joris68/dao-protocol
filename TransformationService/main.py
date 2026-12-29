"""Single local consumer of the registry's verified contribution events."""
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import duckdb
import tempfile
import time
from contextlib import asynccontextmanager, closing, suppress
from pathlib import Path

import httpx
from fastapi import FastAPI

LOG = logging.getLogger("uvicorn.error")


def append(snapshot, record):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "community.db"
        if snapshot:
            path.write_bytes(base64.b64decode(snapshot, validate=True))
        with closing(duckdb.connect(str(path))) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS contributions (
                asset_id BIGINT PRIMARY KEY, owner VARCHAR, source_url VARCHAR,
                tls_timestamp BIGINT, timezone VARCHAR)""")
            db.execute("INSERT INTO contributions VALUES (?, ?, ?, ?, ?)",
                       [record[k] for k in ("asset_id", "owner", "source_url", "tls_timestamp", "timezone")])
            db.commit()
        return base64.b64encode(path.read_bytes()).decode()


class Transformer:
    def __init__(self, post):
        self.post = post
        self.measurement = os.getenv("MOCK_MEASUREMENT", "local-compose")
        self.attester = os.getenv("MOCK_ATTESTER", "local-attester").encode()

    def quote(self, operation, cid=""):
        timestamp = int(time.time())
        nonce = secrets.token_hex(16)
        report = f"{operation}|{cid}|{timestamp}|{nonce}|{self.measurement}"
        signature = hmac.new(self.attester, report.encode(), hashlib.sha256).hexdigest()
        return {"timestamp": timestamp, "nonce": nonce, "encryptedCID": cid,
                "attestation": {"composeHash": self.measurement, "quote": signature}}

    def read(self, cid, kind):
        result = self.post("/decrypt", self.quote("decrypt", cid))
        if result["kind"] != kind:
            raise ValueError("Unexpected file type")
        return result["data"]

    def upload(self, kind, data):
        return self.post("/encrypt", {"kind": kind, "data": data})["cid"]

    def process(self, asset, previous):
        raw = self.read(asset["rawCID"], "raw")
        data = json.loads(raw)
        if data != {"timezone": "UTC"}:
            raise ValueError("Unexpected local fixture")
        snapshot = self.read(previous, "database") if previous else None
        key = self.post("/signing-key", self.quote("sign"))["key"]
        journal = asset["journal"]
        record = {"asset_id": asset["id"], "owner": asset["account"],
                  "source_url": journal["url"], "tls_timestamp": journal["tlsTimestamp"],
                  "timezone": data["timezone"]}
        updated = append(snapshot, record)
        transformed = self.upload("records", json.dumps([record]))
        database = self.upload("database", updated)
        message = f"{asset['id']}|{transformed}|{previous}|{database}"
        signature = hmac.new(key.encode(), message.encode(), hashlib.sha256).hexdigest()
        return self.post("/transformations", {
            "id": asset["id"], "transformedCID": transformed, "previousCID": previous,
            "databaseCID": database, "signature": signature,
        })

    def poll(self):
        state = self.post("/chain", {})
        previous = state["databaseCID"]
        failures = 0
        for event in state["events"]:
            if event["type"] != "ContributionVerified":
                continue
            asset = state["assets"][event["id"]]
            if asset["status"] != "Contributed":
                continue
            try:
                self.process(asset, previous)
                previous = self.post("/chain", {})["databaseCID"]
            except Exception as exc:
                LOG.warning("Asset %s pending retry (%s)", asset["id"], type(exc).__name__)
                failures += 1
        return failures


async def consume(app):
    with httpx.Client(base_url=os.getenv("ACCESS_URL", "http://127.0.0.1:8787"),
                      timeout=30, trust_env=False) as client:
        def post(path, body):
            return client.post(path, json=body).raise_for_status().json()

        worker = Transformer(post)
        while True:
            try:
                failures = await asyncio.to_thread(worker.poll)
                app.state.status = "retrying" if failures else "ready"
            except Exception as exc:
                LOG.warning("Registry unavailable (%s)", type(exc).__name__)
                app.state.status = "offline"
            await asyncio.sleep(2)


@asynccontextmanager
async def lifespan(app):
    app.state.status = "starting"
    task = asyncio.create_task(consume(app))
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Local DAO transformer", lifespan=lifespan)


@app.get("/health")
def health():
    return {"worker": app.state.status, "engine": "duckdb",
            "attestation": "mock"}
