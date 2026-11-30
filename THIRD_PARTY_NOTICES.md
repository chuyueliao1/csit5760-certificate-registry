# Third-party material

- OpenZeppelin Contracts **5.4.0**, MIT. `AccessControl` and its imported interfaces, context and ERC-165 helpers are reused through npm. Original copyright and license headers are retained in dependency sources. https://github.com/OpenZeppelin/openzeppelin-contracts/tree/v5.4.0
- Hardhat **3.0.0** and the listed **3.0.0** Nomic Foundation plugins, MIT. Used as development and testing tools. https://github.com/NomicFoundation/hardhat
- viem **2.38.5**, MIT. Used for ABI encoding, RPC and keccak256. https://github.com/wevm/viem
- Solidity **0.8.28** compiler, GPL-3.0. The compiler is a tool, not part of the deployed contract. https://docs.soliditylang.org/en/v0.8.28/
- Slither **0.11.3**, AGPL-3.0. Used as a separate analysis tool; its package is not bundled in the submission. https://github.com/crytic/slither/tree/0.11.3
- Course guidelines and the supplied report/proposal templates establish the submission structure.
- OpenAI ChatGPT assisted with design, implementation, tests, diagnostics and document preparation. No external tutorial's complete application was represented as original student code.

The core registry's domain logic is in `contracts/CertificateRegistry.sol`; role checking, role management and inherited role events come from OpenZeppelin. Synthetic certificate text and workflow diagrams were prepared for this project.
