"""Communication with the registry and access layer through the local API."""
import hashlib
import hmac
import os
import secrets
import time
from urllib.parse import urlsplit

import httpx

ACCESS_URL = os.getenv("ACCESS_URL", "http://127.0.0.1:8787").rstrip("/")
url = urlsplit(ACCESS_URL)
if url.scheme not in ("http", "https") or not url.hostname or url.username or url.query or url.fragment:
    raise ValueError("Invalid ACCESS_URL")


def access_client() -> httpx.Client:
    return httpx.Client(base_url=ACCESS_URL, timeout=30, trust_env=False)


class ProtocolClient:
    def __init__(self, client: httpx.Client):
        self.client = client
        self.measurement = os.getenv("MOCK_MEASUREMENT", "local-compose")
        self.attester = os.getenv("MOCK_ATTESTER", "local-attester").encode()

    def post(self, path, body=None):
        response = self.client.post(path, json=body or {})
        if response.is_error:
            raise ValueError(response.json()["error"])
        return response.raise_for_status().json()

    def chain(self):
        return self.post("/chain")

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
        return self.post("/worker/encrypt", {"kind": kind, "data": data})["cid"]

    def publish(self, asset_id, records, previous, snapshot):
        key = self.post("/signing-key", self.quote("sign"))["key"]
        transformed = self.upload("records", records)
        database = self.upload("database", snapshot)
        message = f"{asset_id}|{transformed}|{previous}|{database}"
        signature = hmac.new(key.encode(), message.encode(), hashlib.sha256).hexdigest()
        return self.post("/transformations", {
            "id": asset_id, "transformedCID": transformed, "previousCID": previous,
            "databaseCID": database, "signature": signature,
        })
