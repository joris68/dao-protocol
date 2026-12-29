import base64
import json
import os
import time
import duckdb
import httpx
import subprocess
import tempfile
import unittest
from pathlib import Path

from main import Transformer

ROOT = Path(__file__).resolve().parents[1]
ALICE, BOB = ("0x" + char * 40 for char in "ab")


class ProtocolTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.client = httpx.Client(base_url="http://127.0.0.1:8787", trust_env=False)
        self.addCleanup(self.client.close)
        self.start()
        self.worker = Transformer(self.post)

    def start(self):
        self.server = subprocess.Popen(
            ["node", "local/server.mjs"], cwd=ROOT,
            env={**os.environ, "DATA_DIR": str(self.folder)},
        )
        self.addCleanup(self.stop, self.server)
        for _ in range(100):
            try:
                self.post("/chain")
                return
            except httpx.ConnectError:
                time.sleep(0.1)
        self.fail("Registry did not start")

    @staticmethod
    def stop(process):
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)

    def post(self, path, body=None):
        if path == "/test-client":
            return json.loads(subprocess.check_output(
                ["node", "local/test-client.mjs", body["owner"], "fail" if body.get("fail") else "submit"],
                cwd=ROOT, timeout=15))
        response = self.client.post(path, json=body or {})
        if response.is_error:
            raise ValueError(response.json()["error"])
        return response.json()

    def test_fastapi_listener(self):
        worker = subprocess.Popen(["uvicorn", "main:app", "--log-level", "warning"])
        self.addCleanup(self.stop, worker)
        self.post("/test-client", {"owner": ALICE})
        for _ in range(100):
            if self.post("/chain")["assets"][0]["status"] == "Finished":
                health = self.client.get("http://127.0.0.1:8000/health").json()
                self.assertEqual(health["engine"], "duckdb")
                return
            time.sleep(0.1)
        self.fail("No transformation event")

    def test_round_trip(self):
        failed = self.post("/test-client", {"owner": ALICE, "fail": True})
        self.assertEqual(failed["status"], "Failed")
        self.worker.poll()
        self.assertEqual(self.post("/chain")["databaseCID"], "")
        first = self.post("/test-client", {"owner": ALICE})
        self.assertEqual(first["status"], "Contributed")
        self.assertNotIn(b"timezone", (self.folder / first["rawCID"]).read_bytes())
        self.assertNotIn("rawData", json.dumps(self.post("/chain")))
        with self.assertRaisesRegex(ValueError, "already contributed"):
            self.post("/contributions", {**first, "seal": "0x00"})
        self.assertEqual(self.worker.poll(), 0)
        old = self.post("/chain")["databaseCID"]
        self.stop(self.server)
        self.start()
        self.post("/test-client", {"owner": BOB})
        self.assertEqual(self.worker.poll(), 0)
        state = self.post("/chain")
        self.assertNotEqual(old, state["databaseCID"])
        self.assertEqual([a["status"] for a in state["assets"]], ["Failed", "Finished", "Finished"])
        for asset in state["assets"][1:]:
            records = json.loads(self.worker.read(asset["transformedCID"], "records"))
            self.assertEqual(records[0]["owner"], asset["account"])
        db = self.folder / "result.db"
        db.write_bytes(base64.b64decode(self.worker.read(state["databaseCID"], "database")))
        connection = duckdb.connect(str(db))
        try:
            rows = connection.execute("SELECT owner, timezone FROM contributions ORDER BY asset_id").fetchall()
            self.assertEqual(rows, [(a["account"], "UTC") for a in state["assets"][1:]])
        finally:
            connection.close()
        self.worker.poll()
        self.assertEqual(self.post("/chain"), state)

    def test_attestation(self):
        quote = self.worker.quote("sign")
        self.post("/signing-key", quote)
        with self.assertRaisesRegex(ValueError, "repeated"):
            self.post("/signing-key", quote)
        for value in (0, 9999999999):
            with self.assertRaisesRegex(ValueError, "Stale"):
                self.post("/signing-key", {**self.worker.quote("sign"), "timestamp": value})
        with self.assertRaisesRegex(ValueError, "Invalid mock quote"):
            self.post("/signing-key", self.worker.quote("decrypt"))
        self.worker.measurement = "other"
        with self.assertRaisesRegex(ValueError, "Wrong measurement"):
            self.post("/signing-key", self.worker.quote("sign"))

    def test_tampering(self):
        asset = self.post("/test-client", {"owner": ALICE})
        cid = asset["rawCID"]
        with self.assertRaisesRegex(ValueError, "Invalid transformation signature"):
            self.post("/transformations", {"id": 0, "previousCID": "", "databaseCID": cid,
                                           "transformedCID": cid, "signature": "0"*64})
        (self.folder / cid).write_bytes(b"damaged")
        self.assertEqual(self.worker.poll(), 1)
        self.assertEqual(self.post("/chain")["assets"][0]["status"], "Contributed")
