"""Dataset-specific mapping and DuckDB schema for the local exchange fixture."""
import base64
import tempfile
from contextlib import closing
from pathlib import Path
from typing import TypedDict

import duckdb


class ExchangeFields(TypedDict):
    timezone: str


def transform(data: object) -> ExchangeFields:
    """Map a decoded extraction to the dataset fields of one contribution."""
    if not isinstance(data, dict) or data != {"timezone": "UTC"}:
        raise ValueError("Unexpected local fixture")
    return {"timezone": data["timezone"]}


def append(snapshot: str | None, record: dict) -> str:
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
