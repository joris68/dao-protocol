"""Dataset-specific mapping and DuckDB schema for the GitHub profiles."""
import base64
import tempfile
from contextlib import closing
from datetime import datetime
from pathlib import Path
from typing import TypedDict

import duckdb


class ProfileFields(TypedDict):
    public_repos: int
    followers: int
    following: int
    public_gists: int
    created_at: str


def transform(data: object) -> ProfileFields:
    counts = ("public_repos", "followers", "following", "public_gists")
    if not isinstance(data, dict) or set(data) != {*counts, "created_at"}:
        raise ValueError("Unexpected GitHub profile fields")
    if any(type(data[k]) is not int or not 0 <= data[k] <= 2**53 - 1 for k in counts):
        raise ValueError("Invalid GitHub count")
    created = data["created_at"]
    if not isinstance(created, str) or not created.endswith("Z"):
        raise ValueError("Invalid GitHub account creation time")
    datetime.fromisoformat(created)
    return ProfileFields(public_repos=data["public_repos"], followers=data["followers"],
                         following=data["following"], public_gists=data["public_gists"], created_at=created)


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
            db.execute("INSERT INTO contributions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       [record[k] for k in ("asset_id", "owner", "source_url", "tls_timestamp",
                                            "public_repos", "followers", "following", "public_gists", "created_at")])
            db.commit()
        return base64.b64encode(path.read_bytes()).decode()
