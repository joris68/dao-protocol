"""Docker supplies service DNS names. Isolated integration tests use loopback."""
import os
from urllib.parse import urlsplit

ACCESS_URL = os.getenv("ACCESS_URL", "http://127.0.0.1:8787").rstrip("/")
url = urlsplit(ACCESS_URL)
if url.scheme not in ("http", "https") or not url.hostname or url.username or url.query or url.fragment:
    raise ValueError("Invalid ACCESS_URL")
MOCK_ATTESTER = os.environ.get("MOCK_ATTESTER", "local-attester").encode()
MOCK_MEASUREMENT = os.environ.get("MOCK_MEASUREMENT", "local-compose")
POLL_SECONDS = float(os.getenv("POLL_SECONDS", "2"))
if not 0 < POLL_SECONDS <= 3600:
    raise ValueError("POLL_SECONDS must be between 0 and 3600 seconds")
