// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title Certificate registry with revocation and computed expiry
/// @notice Records attestations by trusted issuers, not proof of real-world training.
/// @dev No payments, external calls, token transfers, upgrades or enumeration loops.
contract CertificateRegistry is AccessControl {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    /// @dev Revocation takes precedence over expiry when deriving a status.
    enum Status { Unknown, Revoked, Expired, Valid }

    struct Certificate {
        address issuer;
        bytes32 documentHash;
        uint256 issuedAt;
        uint256 expiresAt;
        bool revoked;
    }

    uint256 public nextId = 1;
    mapping(uint256 id => Certificate certificate) private certificates;

    error ZeroAdmin();
    error EmptyHash();
    error InvalidExpiry(uint256 expiresAt, uint256 currentTime);
    error UnknownCertificate(uint256 id);
    error CertificateAlreadyRevoked(uint256 id);
    error UnauthorizedRevoker(address caller, uint256 id);

    event CertificateIssued(
        uint256 indexed id,
        address indexed issuer,
        bytes32 indexed documentHash,
        uint256 issuedAt,
        uint256 expiresAt
    );
    event CertificateRevoked(uint256 indexed id, address indexed revokedBy);

    /// @param admin Account controlling issuer roles; it is not automatically an issuer.
    constructor(address admin) {
        if (admin == address(0)) revert ZeroAdmin();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice Register a file hash. The same hash may receive another distinct ID.
    /// @param documentHash keccak256 of the exact file bytes, computed off-chain.
    /// @param expiresAt Unix timestamp strictly greater than this block's timestamp.
    /// @return id New immutable record ID.
    function issueCertificate(bytes32 documentHash, uint256 expiresAt)
        external onlyRole(ISSUER_ROLE) returns (uint256 id)
    {
        if (documentHash == bytes32(0)) revert EmptyHash();
        if (expiresAt <= block.timestamp) revert InvalidExpiry(expiresAt, block.timestamp);

        id = nextId++;
        certificates[id] = Certificate(msg.sender, documentHash, block.timestamp, expiresAt, false);
        emit CertificateIssued(id, msg.sender, documentHash, block.timestamp, expiresAt);
    }

    /// @notice Revoke an existing record, including an expired record.
    /// @dev Admin may revoke any record; the original issuer must still hold ISSUER_ROLE.
    function revokeCertificate(uint256 id) external {
        Certificate storage certificate = certificates[id];
        if (certificate.issuer == address(0)) revert UnknownCertificate(id);
        bool isAdmin = hasRole(DEFAULT_ADMIN_ROLE, msg.sender);
        bool isActiveOriginalIssuer = certificate.issuer == msg.sender && hasRole(ISSUER_ROLE, msg.sender);
        if (!isAdmin && !isActiveOriginalIssuer) revert UnauthorizedRevoker(msg.sender, id);
        if (certificate.revoked) revert CertificateAlreadyRevoked(id);
        certificate.revoked = true;
        emit CertificateRevoked(id, msg.sender);
    }

    /// @notice Read the immutable registration fields and current revocation flag.
    /// @dev Unknown IDs revert here; getStatus returns Unknown for discovery queries.
    function getCertificate(uint256 id) external view returns (Certificate memory) {
        Certificate memory certificate = certificates[id];
        if (certificate.issuer == address(0)) revert UnknownCertificate(id);
        return certificate;
    }

    /// @notice Compute status without needing an expiry transaction or keeper.
    function getStatus(uint256 id) public view returns (Status) {
        Certificate storage certificate = certificates[id];
        if (certificate.issuer == address(0)) return Status.Unknown;
        if (certificate.revoked) return Status.Revoked;
        if (block.timestamp >= certificate.expiresAt) return Status.Expired;
        return Status.Valid;
    }

    /// @notice True only for a currently valid registration with an identical file hash.
    function verifyCertificate(uint256 id, bytes32 documentHash) external view returns (bool) {
        return getStatus(id) == Status.Valid && certificates[id].documentHash == documentHash;
    }
}
