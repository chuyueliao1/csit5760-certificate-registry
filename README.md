# Certificate Verification Registry

CSIT5760 Blockchain and Smart Contracts individual project  
**Student:** Liao Chuyue / 21208162  
**Instructor:** RAJKHOWA, Pritom  
**Repository:** https://github.com/chuyueliao1/csit5760-certificate-registry

The registry records certificate file hashes signed by administrator-approved issuers. Anyone can inspect a record and check its hash, revocation and expiry without relying on the training provider's website. Blockchain preserves the registration history; it cannot prove that training occurred or that an approved issuer is honest.

## Public Sepolia deployment

- Network: Sepolia, chain ID **11155111**.
- Registry: [`0xecddc5366678c0bc727ca83637d1e8ea65339927`](https://sepolia.etherscan.io/address/0xecddc5366678c0bc727ca83637d1e8ea65339927#code).
- [Creation transaction](https://sepolia.etherscan.io/tx/0x102da08b128061bd0f1583156aa56a628a86bd20be9a2a2048a5c30f007e5da8), block **12242839**, 30 November 2026 10:05:24 UTC.
- Deployer / initial admin: `0x9efdab826680d081d0bf2361b0aec49876f9f150`.
- Entire creation input and runtime match the submitted build. **Etherscan source verification completed** using Standard JSON input; the success screen showed matching bytecode and ABI for this address. Method and provenance are recorded in `deployment/etherscan-verification-evidence.json`. Automated explorer-page retrieval returned HTTP 403; that request is not claimed as verification evidence.

Certificate **1** was issued in block **12242865** and revoked in block **12242867**. Read-only historical calls confirmed Valid / original true / altered false at issuance, then Revoked / original false / altered false at revocation. Exact receipts, logs and pinned-block reads are in `deployment/sepolia-public-evidence.json`. The public demonstration explicitly self-granted issuer authority; local permission tests use distinct accounts.

Some MetaMask writes use a wallet routing contract, so the outer transaction recipient differs from the registry. The evidence collector checks the successful receipt and the registry's actual emitting address, then independently reads registry state. Public outer-transaction gas includes wallet overhead and is not compared directly with the local direct-call gas figures.

## Implemented scope

- An administrator grants and removes `ISSUER_ROLE`. The administrator is not implicitly an issuer.
- Active issuers register nonzero file hashes with a future Unix expiry timestamp.
- IDs start at 1 and increase monotonically. Identical hashes may have distinct IDs; existing registration fields cannot be overwritten.
- The active original issuer or an administrator may revoke a record once, including after expiry.
- Status is `Unknown=0`, `Revoked=1`, `Expired=2`, `Valid=3`. Revocation takes precedence over expiry. A record is invalid at the exact expiry timestamp.
- Removing an issuer prevents new issuance and issuer-side revocation; historical certificates retain their status until expiry or an explicit administrator revocation.
- Events expose issuance, revocation and role changes. Unknown `getCertificate` queries revert; discovery/status and verification queries return Unknown/false.
- No payments, ERC-20/ERC-721 assets, IPFS, external contract calls, upgrade proxy or large front end. Ordinary Ether transfers revert. Forced Ether is outside this ordinary-transfer guarantee and cannot affect verification.

## Prerequisites and exact versions

Tested on Windows with Node.js 22.14.0 and npm 10.9.2. Use Node.js 22.13.0 or later. The committed lockfile fixes transitive packages.

| Component | Version | Purpose |
|---|---|---|
| Solidity | 0.8.28 | Contract compiler |
| OpenZeppelin Contracts | 5.4.0 | `AccessControl`, inherited ERC-165/context utilities |
| Hardhat | 3.0.0 | Local EVM, build and script/test execution |
| Hardhat viem / network helpers / node test runner | 3.0.0 each | Typed interaction, snapshots and test runner |
| viem | 2.38.5 | ABI encoding, file hashes and JSON-RPC |
| TypeScript | 5.8.3 | Tests and local demo |
| Slither | 0.11.3 | Independent static analysis with native solc |

The original proposal specified Hardhat 3 without a patch version. Version 3.0.0 and a minimal plugin set are pinned because the newer toolbox referenced an unavailable transitive package. This changes the development environment, not the proposed contract behavior.

## Install and compile

```powershell
npm ci
npm run build
```

The first build may download the official Solidity 0.8.28 compiler. Compilation uses optimization enabled with **200 runs**, **Cancun EVM**, and the fixed compiler version. An explicit WASM compiler preference keeps the build consistent across platforms.

## Tests, demo and evidence

```powershell
npm test
npm run demo
npm run hash -- examples/certificate.txt
npm run hash -- examples/certificate-altered.txt
npm run typecheck
npm run evidence
```

`tests/CertificateRegistry.ts` defines 36 positive, negative, boundary, authorization, event and Ether-handling cases. It uses separate local administrator, issuer, second issuer and outsider accounts. Local accounts and transactions are simulated and are not public testnet evidence.

The test command uses Node's built-in TAP reporter with `tsx` and the Hardhat runtime. This avoids a stream/reporting failure in the pinned Hardhat custom reporter on Node 22.14.0; assertions, fixtures and the simulated EVM remain the same. The command exits nonzero on test failure. No coverage percentage is claimed.

`npm run evidence` runs compilation, all tests and the complete local issue/verify/tamper/revoke demo. It saves actual results in `evidence/test-results.json`, a full test table in `evidence/test-cases.csv`, command output, environment versions and source hashes. `deployment/standard-input.json` must reproduce the creation bytecode exactly before it is accepted as verification input. Test results and logs describe their execution time and network.

Synthetic examples contain no real student information. Hash the **exact bytes** with keccak256; changing content, whitespace or newline encoding changes the hash. `.gitattributes` fixes LF text files for reproducibility.

## Security analysis

On Windows, with `uv` and Python 3.12 available:

```powershell
powershell -NoProfile -File scripts/setup-audit.ps1
.tools\audit-venv\Scripts\python.exe scripts/run-audit.py
```

The setup script downloads the native compiler from the official Solidity binary index and checks SHA256. It isolates Slither in `.tools/audit-venv`. See `audit/slither.json`, `audit/slither-output.txt`, `audit/run-manifest.json` and `audit/SECURITY_REVIEW.md`. A nonzero Slither process exit code may indicate reported findings; the wrapper also checks the JSON `success` flag. Do not equate zero warnings with proof of security.

The audit scope is this registry and its selected OpenZeppelin dependencies, with manual review of access control, repeated execution, expiry, state transitions, Ether, arithmetic, denial of service, external calls and public data. Tool findings must be interpreted and retested rather than copied without explanation.

## Sepolia deployment and interaction

Public deployment is complete only when `deployment/sepolia.json` contains the actual creation transaction, contract address and matching runtime, and the source is verified on Etherscan. Absence of that record means deployment is still pending. Local demo addresses are never a substitute.

### Browser wallet route without exporting a private key

1. Install MetaMask from its official website and create a dedicated test wallet yourself. Keep the recovery phrase and password private.
2. Enable test networks, select **Ethereum Sepolia**, and obtain free test ETH for its public `0x...` account address. The faucet URL is not a wallet address. No real ETH is needed.
3. Run `npm run evidence`, then `npm run wallet`.
4. Open **http://127.0.0.1:8787** in the browser containing MetaMask.
5. Connect, deploy, and click **Verify runtime and save deployment**. The server independently checks the Sepolia creation transaction and runtime against this source build before recording public metadata.
6. Grant your account the issuer role, issue the synthetic certificate, verify original versus altered hashes, revoke it, and verify again. Confirm each transaction in MetaMask. The single-wallet public demonstration uses an explicit self-grant; automated tests use separate roles.

The helper binds only to loopback, permits only same-origin JSON writes and has no fields or endpoints for passwords, keys or recovery phrases. It persists public receipts only. A closed local helper does not affect the deployed contract.

After the public workflow, run `node scripts/collect-public-evidence.mjs` to recover all registry events and historical verification results, including wallet-mediated calls. This is read-only and does not sign transactions.

### Optional CLI deployment

Create `.env` locally from `.env.example` if you intentionally use the CLI. Never commit completed credentials. Alternatively use the browser route above, which does not need a key export.

```powershell
npm run build
npm run deploy:sepolia
```

The CLI refuses any chain other than Sepolia, deploys with the dedicated test account as administrator, waits for confirmation, compares runtime bytecode, and writes `deployment/sepolia.json`.

### Source verification

With an Etherscan API key stored locally, run `npm run verify:sepolia`. Alternatively use Etherscan's **Verify and Publish** page with **Solidity Standard JSON Input**, `deployment/standard-input.json`, compiler `v0.8.28+commit.7893614a`, the recorded constructor argument and the unchanged build settings. Do not flatten or edit deployed source. Save the direct verified URL and screenshot; verification is not complete until Etherscan reports success.

For every deployment record: network/chain ID 11155111, contract name/address, deployer, constructor address, transaction hash/block, UTC deployment time, compiler, optimizer/runs, EVM version and exact source hash. Interactions are recorded in `deployment/sepolia-interactions.json` by the wallet helper. Public records contain no authentication secrets.

## Submission and limitations

The final report follows the supplied seven-chapter template with references and appendices. The submission package contains one PDF report, source, tests, required workflow scripts, lockfile, configuration, audit output, evidence and README. It excludes the editable Word copy, study notes, standalone copies of figures embedded in the report, cache-repair and preparation utilities, `.git`, `.env`, `.tools`, `node_modules`, cache and build directories. `npm run package:submission` checks readiness, selects the final deliverables and refuses to label an incomplete public deployment as final.

Trust and limitations: the administrator may authorize a dishonest issuer, revoke legitimate records, or lose/renounce the last admin role. Public role history does not authenticate a real institution by itself. Issuer removal does not automatically revoke earlier certificates. There is no bulk compromise recovery, on-chain file storage, subject identity/ownership claim or privacy guarantee from hashing low-entropy personal data. Timestamps are chain time and unsuitable for exact real-world timing promises. No withdrawal function exists because payments are out of scope; forced funds may remain stranded. Future work could add controlled administrator transfer, multisignature administration, issuer identity governance and a small verifier interface after their trust and security implications are assessed.

## Attribution and AI assistance

OpenZeppelin permission code is reused under its MIT license and is not claimed as original work. See `THIRD_PARTY_NOTICES.md`. AI assisted implementation, tests, documentation and report preparation. The student remains responsible for correctness, understanding the code and explaining its design under the course's AI policy.
