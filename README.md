# Local data DAO

Docker Desktop with Compose is the only host dependency. From this directory run

```sh
docker compose up --build --wait
```

Open [the client](http://localhost:5173), choose **Try a contribution**, select a sample seller and press **Prove and contribute**. The status moves from Contributed to Finished after the worker polls the registry. Repeat with the other seller to append a second row. Each seller can contribute this source once. The sample uses a synthetic UTC response for the exchange information endpoint. No wallet, API credentials or real data are required.

The [worker health endpoint](http://localhost:8000/health) shows whether the worker can reach the registry. Inspect the public transactions and latest database CID with

```sh
docker compose exec access node --input-type=module -e "import { config } from './local/config.mjs'; fetch(config.url+'/chain',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.json()).then(console.log)"
docker compose logs -f transformer access
```

Stop with `docker compose down`. Keep both volumes. The `ipfs` volume retains pinned ciphertext. The `registry` volume retains the vault, authenticated file types, replay window and public transaction history. The local EVM replays the history on startup. To run a fresh demo without deleting existing data, stop the stack and use `docker compose -p dao-fresh up --build --wait`.

## Configuration

One [Compose file](compose.yaml) starts the local stack. The [client](client/Dockerfile), [access service](local/Dockerfile) and [transformation service](TransformationService/Dockerfile) each have their own Dockerfile. Kubo uses its official image directly. The access build uses the repository root as its context because it also needs the contracts and shared client code.

No env files are needed for the default demo. To override settings, copy only the relevant example to the indicated path.

| Example | Copy to | Used by |
|---|---|---|
| [Compose](.env.example) | `.env` | Public settings for ports, URLs and storage selection |
| [Pinata](local/.env.pinata.example) | `local/.env.pinata` | Access service only, when Pinata is selected |
| [Mock attestation](local/.env.attestation.example) | `local/.env.attestation` | Access service and worker |
| [Worker](TransformationService/.env.example) | `TransformationService/.env` | Worker polling interval |
| [Client](client/.env.example) | `client/.env` | Public browser settings |

Keep secrets out of the root and client files. Values prefixed with `VITE_` can be exposed in the browser. The runtime env files are ignored by Git and excluded from Docker builds.

### Switching storage

The default `STORAGE_PROVIDER=kubo` keeps files on offline IPFS. To use Pinata, stop the stack with `docker compose down`, copy `local/.env.pinata.example` to `local/.env.pinata` and fill in `PINATA_JWT` and `PINATA_GATEWAY_URL`. Use a publicly readable HTTPS gateway such as `https://example.mypinata.cloud` without an `/ipfs` suffix. Set `STORAGE_PROVIDER=pinata` in the root `.env` and run `docker compose up --build --wait` again.

Pinata publishes encrypted files to public IPFS. Kubo still starts but stays offline and unused in this mode. The proof, chain, access keys and attestation remain simulations. Use synthetic data only.

The provider setting replaces `APP_ENV`. Each provider keeps its own registry and vault in the original `registry` or `pinata_registry` volume. Switching providers does not migrate files. Keep both volumes to retain the keys.

The [factory](local/repositories/index.ts) loads one implementation of [StorageRepository](local/repositories/repository.ts). Both expose `pin(bytes)` and `retrieve(cid)`. The access layer owns encryption and file validation. The repositories handle storage and use the same binary data format.

| Layer | Configuration |
|---|---|
| React and proxy | [Public settings](client/src/config.ts) and [Vite](client/vite.config.ts) use `VITE_API_BASE`, `SOURCE_URL` mapped to `VITE_SOURCE_URL`, and the server-side `ACCESS_URL`. |
| Access | [config.mjs](local/config.mjs) sets the listener, data directory and mock attestation settings. |
| Storage | [config.ts](local/repositories/config.ts) validates only the selected provider's endpoints and credentials. |
| Worker | [config.py](TransformationService/config.py) reads `ACCESS_URL`, `POLL_SECONDS` and mock attestation settings. |
| Chain | [config.ts](protocol/config.ts) defines the isolated EVM and mock verifier image ID. |

## Local IPFS

Kubo runs offline on an internal Docker network shared with the access service. Its API and gateway have no published ports. After contributing, list the pinned content identifiers (CIDs) from inside Docker.

```sh
docker compose exec kubo ipfs pin ls --type=recursive
```

The browser and FastAPI send data to the access service. [access.mjs](local/access.mjs) encrypts it and passes the encrypted bytes to [kubo.ts](local/repositories/kubo.ts). Its `pin` function asks Kubo to save the bytes, checks that the file and all its chunks are pinned, and returns the CID. Pinning protects the file from local garbage collection.

After an attestation check, `retrieve` downloads the encrypted file with `cat`. It asks Kubo to recompute the CID using the same chunking settings with `only-hash=true`. This checks the content without saving a second copy. The access service verifies the HMAC before decrypting. Files registered before the upgrade remain readable from the old registry volume. Re-upload unsubmitted files from earlier versions.

## Development and tests

React source is mounted read-only for hot reload. Rebuild after changing shared protocol code, services, dependencies or contracts. All package installations and compilation run inside Docker. The initial build downloads base images, packages and Solidity compilers. Local mode contacts no external provider during contributions.

```sh
docker compose build checks
```

The [test build](tests/Dockerfile) reuses the service images and runs the React build, lint and contribution tests, a Hardhat contract test and eight integration tests. Docker caches successful steps. Use `--no-cache` to force a full rebuild. The integration stage runs with external networking disabled. It starts Kubo and the HTTP services on loopback and exercises the same TypeScript contribution function used by React. Storage contract tests run against real Kubo and an offline HTTP stand-in for Pinata. Coverage includes multi-block pin persistence, automatic processing, two sellers, restart recovery, ciphertext tampering, failed proofs, duplicate submissions, invalid signatures and stale or repeated mock quotes.

## Transformation service

[main.py](TransformationService/main.py) starts FastAPI, schedules polling and selects the dataset functions. [Transformer](TransformationService/transformer.py) processes pending verified contributions and adds the asset ID, owner, source URL and TLS timestamp. [ProtocolClient](TransformationService/protocol_client.py) handles registry calls, mock attestation, file transfers and signed updates.

The [exchange information implementation](TransformationService/exchange_info.py) supplies two functions. `transform(data)` receives decoded JSON and returns the dataset fields for one row. The local fixture accepts only `{"timezone": "UTC"}`. To change the mapping while keeping the same columns, replace just this function. If the columns change, also update `append(snapshot, record)`, which writes the complete row into DuckDB and returns the updated base64 snapshot.

## Protocol boundaries

The [Lit Actions](litActions/) are work in progress for the future Lit Network integration. Keep them separate from the [JavaScript mock](local/access.mjs) that handles encryption, decryption and key access locally. Both Compose storage modes currently use the mock. Selecting Pinata changes storage only.

- **Client** runs both simulated vlayer requests through [contribute](client/src/lib/contribution.ts). The prover returns the seal and ABI bytes. The [journal codec](client/src/lib/journal.ts) decodes the six fields and hashes the complete journal with SHA-256. The client sends the extraction to the access service and submits only public metadata, digest, seal and CID. The raw extraction stays outside transaction calldata.
- **Access** runs the [local API](local/server.mjs). The [registry adapter](local/registry.mjs) starts an in-process Hardhat network and creates the verifier and registry on startup. The Solidity registry checks the source, notary, mock seal, duplicate submissions, worker address and previous database CID. Seller labels map to local signers. The service indexes contract receipts for the worker. Proofs are reproducible fixtures, with no TLSNotary or real zero-knowledge verification.
- **Storage** uses AES-256-CTR with a fresh IV and HMAC-SHA256. Each new upload has an authenticated file type checked before registration. Local keys stand in for Lit PKPs. Local mode uses offline Kubo. Pinata provides remote storage.
- **Worker** runs FastAPI and DuckDB. Each read and signing-key request carries an HMAC mock quote bound to the operation, CID, timestamp, nonce and configured measurement. The access service checks a 60-second window and persists the replay window in the registry volume. FastAPI authenticates the proposed update with a local HMAC key. The JavaScript service submits it with the Hardhat worker account. No TDX hardware, Phala deployment or production signing key is involved.
- **Schema** stores the asset ID, Hardhat seller address, source URL, TLS timestamp and timezone. The fixture and schema are examples for the contribution protocol. Buyer queries are outside this demo.

Use synthetic data only. The development attestation secret is public by default. Local callers can impersonate participants. The contract alone cannot prove that separately supplied metadata or encrypted content matches the journal digest. The local service checks against the known fixture. A production deployment would need a proof binding those values and a trusted attestation verifier.
