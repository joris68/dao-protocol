"""Append GitHub contributions to the encrypted database's DuckDB snapshot."""
import base64
import tempfile
from contextlib import closing
from pathlib import Path

import duckdb

from github_profile import PROFILE_FIELDS

COLUMNS = ("asset_id", "owner", "source_url", "tls_timestamp", *PROFILE_FIELDS)


def append(snapshot: str | None, record: dict) -> str:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "community.db"
        if snapshot:
            path.write_bytes(base64.b64decode(snapshot, validate=True))
        with closing(duckdb.connect(str(path))) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS contributions (
                asset_id BIGINT PRIMARY KEY, owner VARCHAR, source_url VARCHAR,
                tls_timestamp BIGINT, public_repos BIGINT, followers BIGINT,
                following BIGINT, public_gists BIGINT, created_at TIMESTAMPTZ)""")
            placeholders = ", ".join("?" for _ in COLUMNS)
            db.execute(
                f"INSERT INTO contributions ({', '.join(COLUMNS)}) VALUES ({placeholders})",
                [record[column] for column in COLUMNS],
            )
            db.commit()
        return base64.b64encode(path.read_bytes()).decode()
