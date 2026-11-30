# CertificateRegistry security review

Review scope: `contracts/CertificateRegistry.sol`, Solidity 0.8.28, optimizer enabled with 200 runs, Cancun EVM; OpenZeppelin Contracts 5.4.0. This is an educational review, not an independent professional audit. The exact source digest, tool command, date and compiler digest are in `run-manifest.json`.

## Automated analysis

Slither 0.11.3 completed successfully (`slither.json: success=true`), analysing six contracts with 100 detectors. Its nonzero process exit reports findings; it does not mean compilation failed. The raw output and all five findings are retained. No source changes were made merely to suppress warnings.

| ID | Detector severity / confidence | Location | Assessment and disposition | Regression evidence |
|---|---|---|---|---|
| S01 | incorrect-equality: Medium / High | verifyCertificate, line 95 | False positive for the intended enum and bytes32 comparisons. `getStatus` returns one of four discrete enum values, so comparison with `Status.Valid` is exact and required. The document digest must also match exactly. There is no equality comparison between a timestamp and a target second in this expression. Retained without suppression. | T10, T11, T20–T23 |
| S02 | timestamp: Low / Medium | verifyCertificate, line 95 | Intended indirect time dependency through getStatus. A matching document is accepted only before expiry. Accepted design limitation: the chain timestamp determines validity. | T10, T20–T23 |
| S03 | timestamp: Low / Medium | getCertificate, line 80 | False positive from struct data-flow overapproximation. The condition compares the stored issuer address with address(0); it does not use issuedAt, expiresAt or block.timestamp. All stored issuers originate from msg.sender after role checking. | T03, T12, T33 |
| S04 | timestamp: Low / Medium | issueCertificate, line 56 | Intended validation: expiresAt must be strictly greater than the execution block timestamp. A transaction delayed until its deadline must fail. Accepted chain-time dependency; expiry is not a randomness or payment mechanism. | T08, T09, T31 |
| S05 | timestamp: Low / Medium | getStatus, line 89 | Intended expiry rule using >=, so expiry is invalid at the boundary and remains invalid afterward. Accepted chain-time dependency. Applications should allow a practical time margin and not treat this as a precise wall-clock attestation. | T20–T24 |

The detector's original severity is kept separate from this review's disposition. “False positive” does not mean the tool finding was deleted. Test identifiers refer to the executable tests and `evidence/test-results.json`; the JSON records actual results, including failures if a run fails.

## Manual review

| Area | Review result | Residual risk or action |
|---|---|---|
| Issuance authority | onlyRole(ISSUER_ROLE) protects issuance; an admin does not receive this role automatically. | An authorized issuer can register a false claim. The contract proves registry state, not the truth of an academic award. |
| Revocation authority | Only an active original issuer or any current admin may revoke. Other issuers cannot revoke another issuer's record. | Admin compromise can cause malicious role changes and revocations. Use a dedicated test wallet; production governance would require stronger controls. |
| Role removal | Removing ISSUER_ROLE blocks future issuance and issuer-side revocation, while historical certificates retain their explicit status. | Removal is not retrospective certificate revocation. Admin must revoke individual records when required. |
| Administrative continuity | OpenZeppelin AccessControl governs grant, revoke and renounce operations. | Revoking or renouncing the last admin can permanently prevent role administration. This accepted prototype limitation is documented; a production version should use delayed two-step admin transfer. |
| Record integrity | Monotonic IDs and no update function preserve issuer, digest, issuedAt and expiresAt. Only revoked can change from false to true. | Duplicate file hashes intentionally receive different IDs. A verifier must choose the intended certificate and trust its issuer. |
| State transitions | Unknown, valid, expired and revoked states are explicitly ordered; revoked takes priority. Expiry is computed without a keeper. | There is no unrevocation, renewal or correction function. Reissue under a new ID when appropriate. |
| Input boundaries | Zero administrator, zero digest and nonfuture expiry are rejected. Unknown IDs are handled consistently. Solidity 0.8 checked arithmetic protects ID increment. | uint256 exhaustion is impractical; extremely distant expiry remains a permitted issuer choice. |
| External interaction | No external calls, payable functions, token transfers, delegatecall or upgrade path exist in the application contract. | Unexpected Ether forced into the address cannot be recovered; users must not send funds. Reentrancy is not introduced by an external interaction path here. |
| Privacy | Only digest, addresses, timestamps and revocation state are stored. Synthetic fixtures contain no real personal data. | A public hash can support guessing or correlation of predictable documents. Hashing alone is not confidentiality. Do not publish sensitive originals. |
| Off-chain integrity | File hashing uses exact bytes and build export compares complete creation bytecode. | Whitespace or line-ending changes produce a different hash. Keep original files and verify the network and contract address. |
| Browser deployment | Wallet signs locally; server binds to loopback, validates same-origin requests, deployment input, receipt and runtime bytecode. | The user must review wallet prompts. An RPC outage or rejected signature is not evidence of deployment success. |

## Reproduction and evidence

Run `npm ci`, `npm run evidence` and `npm run typecheck`. For Windows Slither reproduction, run `scripts/setup-audit.ps1`, then `.tools/audit-venv/Scripts/python.exe scripts/run-audit.py`. The setup downloads an official compiler and verifies its SHA-256 digest. Raw results are `slither.json` and `slither-output.txt`. Automated results do not establish the absence of vulnerabilities.

Primary references: [Solidity security considerations](https://docs.soliditylang.org/en/v0.8.28/security-considerations.html), [OpenZeppelin AccessControl](https://docs.openzeppelin.com/contracts/5.x/api/access#AccessControl), [Slither strict equality detector](https://github.com/crytic/slither/wiki/Detector-Documentation#dangerous-strict-equalities), [Slither timestamp detector](https://github.com/crytic/slither/wiki/Detector-Documentation#block-timestamp).
