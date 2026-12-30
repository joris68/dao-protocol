# Local data DAO

Docker Desktop with Compose is the only host dependency. From this directory run

```sh
docker compose up --build --wait
```

Open [the client](http://localhost:5173), choose **Try a contribution**, select a sample seller and press **Prove and contribute**. The status moves from Contributed to Finished after the worker polls the registry. Repeat with the other seller to append a second row. Each seller can contribute this source once. The default demo uses a synthetic GitHub profile. No wallet, API credentials or real data are required.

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
| [GitHub OAuth](local/.env.github.example) | `local/.env.github` | Optional GitHub sign-in on the access service |
| [Pinata](local/.env.pinata.example) | `local/.env.pinata` | Access service only, when Pinata is selected |
| [Mock attestation](local/.env.attestation.example) | `local/.env.attestation` | Access service and worker |
| [Worker](TransformationService/.env.example) | `TransformationService/.env` | Worker polling interval |
| [Client](client/.env.example) | `client/.env` | Public browser settings |

Keep secrets out of the root and client files. Values prefixed with `VITE_` can be exposed in the browser. The runtime env files are ignored by Git and excluded from Docker builds.

### Optional GitHub sign-in

1. [Register a GitHub OAuth app](https://github.com/settings/applications/new) with homepage `http://localhost:5173` and callback `http://localhost:5173/github/callback`. Use the same `CLIENT_PORT` for both if you changed it.
2. Copy `local/.env.github.example` to `local/.env.github` and enter the OAuth app's client ID and secret there. Use a dedicated demo app and a test account.
3. Run `docker compose up --build --wait`. Open the client on **localhost**, select **Try a contribution**, then **Sign in with GitHub**. Review the fields before contributing. To return to sample mode, remove the credentials and recreate the access container.

The [GitHub adapter](local/github.mjs) uses authorization code flow with state and PKCE. It requests no additional scopes. The local service exchanges the code and calls [GET /user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) once. It discards the token and keeps only five public profile fields in memory for ten minutes. The browser receives an opaque session cookie and a preview. No GitHub username, email, account ID or access token is included in the contribution.

Signing in authenticates the profile fetch. The proof, timestamp, wallet and attestation remain simulated. One contribution per seller does not enforce one per GitHub account. The profile statistics can identify an account. Use offline Kubo and non-sensitive test data. Session expiry does not remove contributed records.

### Switching storage

The default `STORAGE_PROVIDER=kubo` keeps files on offline IPFS. To use Pinata, stop the stack with `docker compose down`, copy `local/.env.pinata.example` to `local/.env.pinata` and fill in `PINATA_JWT` and `PINATA_GATEWAY_URL`. Use a publicly readable HTTPS gateway such as `https://example.mypinata.cloud` without an `/ipfs` suffix. Set `STORAGE_PROVIDER=pinata` in the root `.env` and run `docker compose up --build --wait` again.

Pinata publishes encrypted files to public IPFS. Kubo still starts but stays offline and unused in this mode. The proof, chain, access keys and attestation remain simulations. Use synthetic data only.

The provider setting replaces `APP_ENV`. Each provider keeps its own registry and vault in the `registry` or `pinata_registry` volume. Switching providers does not migrate files. Keep both volumes to retain the keys.

The [factory](local/repositories/index.ts) loads one implementation of [StorageRepository](local/repositories/repository.ts). Both expose `pin(bytes)` and `retrieve(cid)`. The access layer owns encryption and file validation. The repositories handle storage and use the same binary data format.

| Layer | Configuration |
|---|---|
| React and proxy | [Public settings](client/src/config.ts) and [Vite](client/vite.config.ts) use `VITE_API_BASE` and the server-side `ACCESS_URL`. The source is fixed to `https://api.github.com/user`. |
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

After an attestation check, `retrieve` downloads the encrypted file with `cat`. It asks Kubo to recompute the CID using the same chunking settings with `only-hash=true`. This checks the content without saving a second copy. The access service verifies the HMAC before decrypting.

## Development and tests

React source is mounted read-only for hot reload. Rebuild after changing shared protocol code, services, dependencies or contracts. All package installations and compilation run inside Docker. The initial build downloads base images, packages and Solidity compilers. The default sample with Kubo works offline after the build.

```sh
docker compose build checks
```

The [test build](tests/Dockerfile) reuses the service images and runs the React build, lint and contribution tests, a Hardhat contract test, offline GitHub OAuth tests and nine integration tests. Docker caches successful steps. Use `--no-cache` to force a full rebuild. The integration stage runs with external networking disabled. It starts Kubo and the HTTP services on loopback and exercises the same TypeScript contribution function used by React. Storage contract tests run against real Kubo and an offline HTTP stand-in for Pinata. Coverage includes multi-block pin persistence, automatic processing, two sellers, restart recovery, ciphertext tampering, failed proofs, duplicate submissions, invalid signatures and stale or repeated mock quotes.

## Transformation service

[main.py](TransformationService/main.py) starts FastAPI, schedules polling and selects the dataset functions. [Transformer](TransformationService/transformer.py) processes pending verified contributions and adds the asset ID, owner, source URL and TLS timestamp. [ProtocolClient](TransformationService/protocol_client.py) handles registry calls, mock attestation, file transfers and signed updates.

The [GitHub profile implementation](TransformationService/github_profile.py) supplies two functions. `transform(data)` receives decoded JSON and returns the dataset fields for one row. The schema accepts `public_repos`, `followers`, `following`, `public_gists` and `created_at`. To change the mapping while keeping the same columns, replace just this function. If the columns change, also update `append(snapshot, record)`, which writes the complete row into DuckDB and returns the updated base64 snapshot.

## How the registry checks the encrypted file

The proof and encryption receipt cover different parts of a contribution. The proof verifier checks the program image and journal digest. The encryption authority attests that it encrypted the extraction from that same journal and pinned the resulting ciphertext under the submitted CID.

1. The client computes SHA-256 over the six ABI-encoded journal fields. It sends the extraction, public metadata and seller label to the access service.
2. The service validates the profile and metadata, resolves the label to the actual Hardhat seller address and independently computes the digest from the plaintext it encrypts. After storage returns the CID, it signs an [EIP-712 receipt](protocol/receipt.ts) containing the seller address, digest, `keccak256(abi.encode(journal))` over the five public fields, and raw CID. The domain includes the chain ID and registry address.
3. The client compares the returned digest with its own. The [registry](protocol/contracts/DataRegistryImpl.sol) reconstructs the receipt using `msg.sender` and verifies the configured signer. Only a valid receipt, proof and source policy can produce `ContributionVerified`. Failed checks leave the seller eligible to retry.

The local wallet lives in the registry volume and is separate from the worker signing key. Restarts replay the original signatures. The signer is trusted to encrypt the exact bytes it attests to. The contract does not decrypt IPFS files or independently prove correct encryption. A future Lit implementation must restrict this signing capability to the approved action and obtain the domain from trusted configuration.

## Protocol boundaries

The [Lit Actions](litActions/) are work in progress for the future Lit Network integration. Keep them separate from the [JavaScript mock](local/access.mjs) that handles encryption, decryption and key access locally. Both Compose storage modes currently use the mock. Selecting Pinata changes storage only.

- **Client** runs both simulated vlayer requests through [contribute](client/src/lib/contribution.ts). The prover returns the seal and ABI bytes. The [journal codec](client/src/lib/journal.ts) decodes the six fields and hashes the complete journal with SHA-256. The client sends the extraction to the access service and submits only public metadata, digest, seal, CID and signed encryption receipt. The raw extraction stays outside transaction calldata.
- **Access** runs the [local API](local/server.mjs). The [registry adapter](local/registry.mjs) starts an in-process Hardhat network and creates the verifier and registry on startup. The Solidity registry checks the source, notary, mock seal, encryption receipt, duplicate submissions, worker address and previous database CID. Seller labels map to local signers. The service indexes contract receipts for the worker. Proofs are reproducible fixtures, with no TLSNotary or real zero-knowledge verification.
- **Storage** uses AES-256-CTR with a fresh IV and HMAC-SHA256. Each new upload has an authenticated file type checked before registration. Local keys stand in for Lit PKPs. Local mode uses offline Kubo. Pinata provides remote storage.
- **Worker** runs FastAPI and DuckDB. Each read and signing-key request carries an HMAC mock quote bound to the operation, CID, timestamp, nonce and configured measurement. The access service checks a 60-second window and persists the replay window in the registry volume. FastAPI authenticates the proposed update with a local HMAC key. The JavaScript service submits it with the Hardhat worker account. No TDX hardware, Phala deployment or production signing key is involved.
- **Schema** stores the asset ID, Hardhat seller address, source URL, simulated TLS timestamp and five profile fields. The fixture and schema are examples for the contribution protocol. Buyer queries are outside this demo.

Use test data only. The development attestation secret is public by default. Local callers can impersonate participants. The local proof verifier is a simulation. The encryption receipt cannot establish GitHub provenance by itself.
