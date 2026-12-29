"""Process verified contributions sequentially against the latest database."""
import json
import logging
from collections.abc import Callable, Mapping

from protocol_client import ProtocolClient

LOG = logging.getLogger("uvicorn.error")
type Transform = Callable[[object], Mapping[str, object]]
type Append = Callable[[str | None, dict], str]


class Transformer:
    def __init__(self, protocol: ProtocolClient, transform: Transform, append: Append):
        self.protocol = protocol
        self.transform = transform
        self.append = append

    def process(self, asset, previous):
        raw = self.protocol.read(asset["rawCID"], "raw")
        fields = self.transform(json.loads(raw))
        journal = asset["journal"]
        record = {
            **fields,
            "asset_id": asset["id"],
            "owner": asset["account"],
            "source_url": journal["url"],
            "tls_timestamp": journal["tlsTimestamp"],
        }
        snapshot = self.protocol.read(previous, "database") if previous else None
        updated = self.append(snapshot, record)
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
