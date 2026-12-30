"""FastAPI server and polling lifecycle for the compute service."""
import asyncio
import logging
from contextlib import asynccontextmanager, suppress

import httpx
from fastapi import FastAPI

import config
from github_profile import append, transform
from protocol_client import ProtocolClient
from transformer import Transformer

LOG = logging.getLogger("uvicorn.error")


async def consume(app):
    with httpx.Client(base_url=config.ACCESS_URL, timeout=30, trust_env=False) as client:
        worker = Transformer(ProtocolClient(client), transform, append)
        while True:
            try:
                failures = await asyncio.to_thread(worker.poll)
                app.state.status = "retrying" if failures else "ready"
            except Exception as exc:
                LOG.warning("Registry unavailable (%s)", type(exc).__name__)
                app.state.status = "offline"
            await asyncio.sleep(config.POLL_SECONDS)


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
