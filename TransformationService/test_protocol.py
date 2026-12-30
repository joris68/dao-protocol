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

from github_profile import append, transform
from protocol_client import ProtocolClient
from transformer import Transformer

ROOT = Path(__file__).resolve().parents[1]
ALICE, BOB = ("0x" + char * 40 for char in "ab")


class ProtocolTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.client = httpx.Client(base_url="http://127.0.0.1:8787", trust_env=False)
        self.addCleanup(self.client.close)
        self.protocol = ProtocolClient(self.client)
        self.ipfs_env = {**os.environ, "IPFS_PATH": str(self.folder / "ipfs")}
        subprocess.run(["ipfs", "init", "--profile=test"], env=self.ipfs_env,
                       stdout=subprocess.DEVNULL, check=True)
        subprocess.run(["ipfs", "config", "Addresses.API", "/ip4/127.0.0.1/tcp/5001"],
                       env=self.ipfs_env, check=True)
        self.start_kubo()
        self.start()
        self.worker = Transformer(self.protocol, transform, append)

    def start_kubo(self):
        self.kubo = subprocess.Popen(["ipfs", "daemon", "--offline"], env=self.ipfs_env,
                                     stdout=subprocess.DEVNULL)
        self.addCleanup(self.stop, self.kubo)
        for _ in range(100):
            try:
                self.rpc("id")
                return
            except httpx.ConnectError:
                time.sleep(0.1)
        self.fail("Offline Kubo did not start")

    def rpc(self, command, **params):
        return self.client.post("http://127.0.0.1:5001/api/v0/" + command,
                                params=params).raise_for_status()

    def test_repository_contract(self):
        with self.assertRaisesRegex(ValueError, "Expected the GitHub profile"):
            self.protocol.post("/encrypt", {"kind": "records", "data": "[]"})
        subprocess.run(["node", "local/repositories.test.mjs"], cwd=ROOT, timeout=30, check=True)

    def test_ipfs_persistence(self):
        data = "private sample" * 50000
        cid = self.protocol.upload("records", data)
        self.assertFalse((self.folder / cid).exists())
        self.assertGreater(len(self.rpc("ls", arg=cid).json()["Objects"][0]["Links"]), 1)
        self.stop(self.kubo)
        with self.assertRaisesRegex(ValueError, "IPFS unavailable"):
            self.protocol.upload("records", data)
        self.start_kubo()
        self.assertIn(cid, self.rpc("pin/ls", arg=cid, type="recursive").json()["Keys"])
        self.assertEqual(self.protocol.read(cid, "records"), data)

    def start(self):
        self.server = subprocess.Popen(
            ["node", "local/server.mjs"], cwd=ROOT,
            env={**os.environ, "DATA_DIR": str(self.folder)},
        )
        self.addCleanup(self.stop, self.server)
        for _ in range(100):
            try:
                self.protocol.chain()
                return
            except httpx.ConnectError:
                time.sleep(0.1)
        self.fail("Registry did not start")

    @staticmethod
    def stop(process):
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)

    def contribute(self, owner, mode="submit"):
        return json.loads(subprocess.check_output(
            ["node", "local/test-client.mjs", owner, mode], cwd=ROOT, timeout=15))

    def test_fastapi_listener(self):
        worker = subprocess.Popen(["uvicorn", "main:app", "--log-level", "warning"])
        self.addCleanup(self.stop, worker)
        self.contribute(ALICE)
        for _ in range(100):
            if self.protocol.chain()["assets"][0]["status"] == "Finished":
                health = self.client.get("http://127.0.0.1:8000/health").json()
                self.assertEqual(health["engine"], "duckdb")
                return
            time.sleep(0.1)
        self.fail("No transformation event")

    def test_custom_transform(self):
        def limit_repos(data):
            return {**data, "public_repos": min(data["public_repos"], 10)}

        self.contribute(ALICE)
        worker = Transformer(self.protocol, limit_repos, append)
        self.assertEqual(worker.poll(), 0)
        state = self.protocol.chain()
        asset = state["assets"][0]
        records = json.loads(self.protocol.read(asset["transformedCID"], "records"))
        self.assertEqual(records[0]["public_repos"], 10)
        self.assertEqual(records[0]["owner"], asset["account"])
        db = self.folder / "result.db"
        db.write_bytes(base64.b64decode(self.protocol.read(state["databaseCID"], "database")))
        with duckdb.connect(str(db), read_only=True) as connection:
            self.assertEqual(connection.execute("SELECT public_repos FROM contributions").fetchall(), [(10,)])

    def test_round_trip(self):
        failed = self.contribute(ALICE, "fail")
        self.assertEqual(failed["status"], "Failed")
        self.worker.poll()
        self.assertEqual(self.protocol.chain()["databaseCID"], "")
        first = self.contribute(ALICE)
        self.assertEqual(first["status"], "Contributed")
        self.assertNotIn(b"public_repos", self.rpc("cat", arg=first["rawCID"]).content)
        self.assertNotIn("rawData", json.dumps(self.protocol.chain()))
        with self.assertRaisesRegex(ValueError, "already contributed"):
            self.protocol.post("/contributions", {**first, "seal": "0x00"})
        self.assertEqual(self.worker.poll(), 0)
        old = self.protocol.chain()["databaseCID"]
        self.stop(self.server)
        self.start()
        self.contribute(BOB)
        self.assertEqual(self.worker.poll(), 0)
        state = self.protocol.chain()
        self.assertNotEqual(old, state["databaseCID"])
        self.assertEqual([a["status"] for a in state["assets"]], ["Failed", "Finished", "Finished"])
        for asset in state["assets"][1:]:
            records = json.loads(self.protocol.read(asset["transformedCID"], "records"))
            self.assertEqual(records[0]["owner"], asset["account"])
        db = self.folder / "result.db"
        db.write_bytes(base64.b64decode(self.protocol.read(state["databaseCID"], "database")))
        connection = duckdb.connect(str(db))
        try:
            rows = connection.execute("SELECT owner, public_repos, followers, following, public_gists, year(created_at) FROM contributions ORDER BY asset_id").fetchall()
            self.assertEqual(rows, [(a["account"], 42, 128, 56, 8, 2018) for a in state["assets"][1:]])
        finally:
            connection.close()
        self.worker.poll()
        self.assertEqual(self.protocol.chain(), state)

    def test_attestation(self):
        quote = self.protocol.quote("sign")
        self.protocol.post("/signing-key", quote)
        with self.assertRaisesRegex(ValueError, "repeated"):
            self.protocol.post("/signing-key", quote)
        self.stop(self.server)
        self.start()
        with self.assertRaisesRegex(ValueError, "repeated"):
            self.protocol.post("/signing-key", quote)
        for value in (0, 9999999999):
            with self.assertRaisesRegex(ValueError, "Stale"):
                self.protocol.post("/signing-key", {**self.protocol.quote("sign"), "timestamp": value})
        with self.assertRaisesRegex(ValueError, "Invalid mock quote"):
            self.protocol.post("/signing-key", self.protocol.quote("decrypt"))
        self.protocol.measurement = "other"
        with self.assertRaisesRegex(ValueError, "Wrong measurement"):
            self.protocol.post("/signing-key", self.protocol.quote("sign"))

    def test_file_type_before_submission(self):
        submission = self.contribute(ALICE, "prepare")
        wrong = self.protocol.upload("records", "[]")
        with self.assertRaisesRegex(ValueError, "Expected raw file"):
            self.protocol.post("/contributions", {**submission, "rawCID": wrong})
        self.assertEqual(self.protocol.chain()["assets"], [])
        self.assertEqual(self.contribute(ALICE)["status"], "Contributed")

    def test_encryption_receipt(self):
        first = self.contribute(ALICE, "prepare")
        second = self.contribute(ALICE, "prepare")
        self.assertNotEqual(first["rawCID"], second["rawCID"])
        # Both CIDs hold the same authentic profile, but only one was signed for this receipt.
        for change in ({"rawCID": second["rawCID"]}, {"owner": BOB}, {"signature": "0x"}):
            result = self.protocol.post("/contributions", {**first, **change})
            self.assertEqual(result["status"], "Failed")
        self.assertEqual(self.worker.poll(), 0)
        self.assertEqual(self.protocol.chain()["databaseCID"], "")
        self.stop(self.server)
        self.start()
        self.assertEqual(self.protocol.post("/contributions", first)["status"], "Contributed")
        self.assertEqual(self.worker.poll(), 0)
        self.assertEqual(self.protocol.chain()["assets"][-1]["status"], "Finished")

    def test_tampering(self):
        asset = self.contribute(ALICE)
        cid = asset["rawCID"]
        with self.assertRaisesRegex(ValueError, "Invalid transformation signature"):
            self.protocol.post("/transformations", {"id": 0, "previousCID": "", "databaseCID": cid,
                                           "transformedCID": cid, "signature": "0"*64})
        # A modified envelope gets a different, valid IPFS CID but fails our HMAC.
        damaged = bytearray(self.rpc("cat", arg=cid).content)
        damaged[0] ^= 1
        changed = self.client.post("http://127.0.0.1:5001/api/v0/add?cid-version=1&raw-leaves=true",
                                   files={"file": ("encrypted.bin", bytes(damaged))}).raise_for_status()
        with self.assertRaisesRegex(ValueError, "Corrupt ciphertext"):
            self.protocol.read(changed.json()["Hash"], "raw")
        self.rpc("pin/rm", arg=cid)
        self.rpc("repo/gc")
        self.assertEqual(self.worker.poll(), 1)
        self.assertEqual(self.protocol.chain()["assets"][0]["status"], "Contributed")
