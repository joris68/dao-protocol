"""FastAPI server and polling lifecycle for the compute service."""
import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI

from protocol_client import ProtocolClient, access_client
from transformer import Transformer

POLL_SECONDS = float(os.getenv("POLL_SECONDS", "2"))
if not 0 < POLL_SECONDS <= 3600:
    raise ValueError("POLL_SECONDS must be between 0 and 3600 seconds")

LOG = logging.getLogger("uvicorn.error")


async def consume(app):
    with access_client() as client:
        worker = Transformer(ProtocolClient(client))
        while True:
            try:
                failures = await asyncio.to_thread(worker.poll)
                app.state.status = "retrying" if failures else "ready"
            except Exception as exc:
                LOG.warning("Registry unavailable (%s)", type(exc).__name__)
                app.state.status = "offline"
            await asyncio.sleep(POLL_SECONDS)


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
