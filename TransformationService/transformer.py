"""Process verified contributions sequentially against the latest database."""
import json
import logging

from database import append
from github_profile import parse_profile
from protocol_client import ProtocolClient

LOG = logging.getLogger("uvicorn.error")


class Transformer:
    def __init__(self, protocol: ProtocolClient):
        self.protocol = protocol

    def process(self, asset, previous):
        raw = self.protocol.read(asset["rawCID"], "raw")
        fields = parse_profile(json.loads(raw))
        journal = asset["journal"]
        record = {
            **fields,
            "asset_id": asset["id"],
            "owner": asset["account"],
            "source_url": journal["url"],
            "tls_timestamp": journal["tlsTimestamp"],
        }
        snapshot = self.protocol.read(previous, "database") if previous else None
        updated = append(snapshot, record)
        return self.protocol.publish(asset["id"], json.dumps([record]), previous, updated)

    def poll(self):
        state = self.protocol.chain()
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
                previous = self.protocol.chain()["databaseCID"]
            except Exception as exc:
                LOG.warning("Asset %s pending retry (%s)", asset["id"], type(exc).__name__)
                failures += 1
        return failures
