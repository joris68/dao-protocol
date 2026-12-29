# Local data DAO

Docker Desktop with Compose is the only host dependency. From this directory run

```sh
docker compose up --build --wait
```

Open [the client](http://localhost:5173), choose **Try a contribution**, select a sample seller and press **Prove and contribute**. The status moves from Contributed to Finished after the worker polls the registry. Repeat with the other seller to append a second row. Each seller can contribute this source once. The sample comes from the original exchange information script and uses a synthetic UTC response. No wallet, API credentials or real data are required.

The [worker health endpoint](http://localhost:8000/health) shows whether the worker can reach the registry. Inspect the public transactions and latest database CID with

```sh
docker compose exec access node -e "fetch('http://127.0.0.1:8787/chain',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.json()).then(console.log)"
docker compose logs -f transformer access
```

Stop with `docker compose down`. The registry volume retains the encrypted objects, local vault and public transaction history. The local EVM replays the history on startup. To run a fresh demo without deleting existing data, stop the stack and use `docker compose -p dao-fresh up --build --wait`.

## Development and tests

React source is mounted read-only for hot reload. Rebuild after changing shared protocol code, services, dependencies or contracts. All package installations and compilation run inside Docker. The initial build downloads base images, packages and Solidity compilers. No live chain or external provider is contacted by the contribution flow.

```sh
docker build --target checks .
```

The checks target runs the React build and lint, a Hardhat contract test and four integration tests. Docker caches successful steps. Use `--no-cache` to force a full rebuild. The integration stage runs with external networking disabled. It starts the HTTP services on loopback and exercises the same TypeScript contribution function used by React. Coverage includes automatic processing, two sellers, restart recovery, ciphertext tampering, failed proofs, duplicate submissions, invalid signatures and stale or repeated mock quotes.

## Protocol boundaries

- **Client** runs the two simulated vlayer requests, verifies the returned ABI layout, hashes the full journal with SHA-256, sends the extraction to the access service and submits only public metadata, digest, seal and CID. The raw extraction stays outside transaction calldata.
- **Access** runs the JavaScript service and an in-process Hardhat network. The Solidity registry checks the source, notary, mock seal, duplicate submissions, worker address and previous database CID. Seller labels map to local signers. The service indexes contract receipts for the worker. Proofs are reproducible fixtures, with no TLSNotary or real zero-knowledge verification.
- **Storage** uses AES-256-CTR with a fresh IV and HMAC-SHA256. CIDv1 names address encrypted files in a Docker volume. Local keys stand in for Lit PKPs. Neither Pinata nor IPFS is contacted.
- **Worker** runs FastAPI and DuckDB. Each read and signing-key request carries an HMAC mock quote bound to the operation, CID, timestamp, nonce and configured measurement. The access service checks a 60-second window and tracks used nonces in memory. FastAPI authenticates the proposed update with a local HMAC key. The JavaScript service submits it with the Hardhat worker account. No TDX hardware, Phala deployment or production signing key is involved.
- **Schema** stores the asset ID, Hardhat seller address, source URL, TLS timestamp and timezone. The fixture and schema are examples for the contribution protocol. Buyer queries are outside this demo.

Use synthetic data only. The development attestation secret is public by default. Local callers can impersonate participants. The contract alone cannot prove that separately supplied metadata or encrypted content matches the journal digest. The local service checks against the known fixture. A production deployment would need a proof binding those values and a trusted attestation verifier. Older provider scripts under protocol/scripts and litActions are outside the Docker workflow.
