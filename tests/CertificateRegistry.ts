import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import hre from "hardhat";
import { keccak256, toHex, zeroAddress, maxUint256 } from "viem";

const { viem, networkHelpers } = await hre.network.connect();
const hash = keccak256(toHex(readFileSync("examples/certificate.txt")));
const changedHash = keccak256(toHex(readFileSync("examples/certificate-altered.txt")));
const emptyHash = `0x${"00".repeat(32)}` as const;
const records: Record<string, unknown>[] = [];

async function fixture() {
  const [admin, issuer, otherIssuer, outsider] = await viem.getWalletClients();
  const registry = await viem.deployContract("CertificateRegistry", [admin.account.address]);
  const publicClient = await viem.getPublicClient();
  const role = await registry.read.ISSUER_ROLE();
  const adminRole = await registry.read.DEFAULT_ADMIN_ROLE();
  await registry.write.grantRole([role, issuer.account.address]);
  await registry.write.grantRole([role, otherIssuer.account.address]);
  const expiry = BigInt(await networkHelpers.time.latest()) + 3600n;
  const issue = () => registry.write.issueCertificate([hash, expiry], { account: issuer.account });
  return { registry, admin, issuer, otherIssuer, outsider, publicClient, role, adminRole, expiry, issue };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function reverts(operation: Promise<unknown>, errorName: string) {
  await assert.rejects(operation, (error: unknown) => {
    assert.match(error instanceof Error ? error.message : String(error), new RegExp(errorName));
    return true;
  });
  return { revert: errorName };
}

function check(id: string, category: string, purpose: string, steps: string, expected: string,
  run: (f: Fixture) => Promise<unknown>) {
  it(`${id} ${purpose}`, async () => {
    const started = new Date().toISOString();
    const item: Record<string, unknown> = { id, category, purpose,
      preconditions: "Fresh registry; admin and two authorized issuers; separate outsider; synthetic file hashes.",
      steps, expected, started };
    try {
      item.actual = await run(await networkHelpers.loadFixture(fixture)) ?? "All stated assertions passed.";
      item.status = "PASS";
    } catch (error) {
      item.actual = error instanceof Error ? error.message : String(error);
      item.status = "FAIL";
      throw error;
    } finally { records.push(item); }
  });
}

describe("CertificateRegistry", { concurrency: false }, () => {
  check("T01", "deployment", "Initial roles and identifier", "Read admin/issuer roles and nextId.",
    "Admin holds DEFAULT_ADMIN_ROLE but is not implicitly an issuer; nextId=1.", async f => {
      assert.equal(await f.registry.read.hasRole([f.adminRole, f.admin.account.address]), true);
      assert.equal(await f.registry.read.hasRole([f.role, f.admin.account.address]), false);
      assert.equal(await f.registry.read.nextId(), 1n);
      return { admin: f.admin.account.address, adminIsIssuer: false, nextId: "1" };
    });
  check("T02", "negative", "Zero administrator is rejected", "Deploy with zero address.", "ZeroAdmin revert.",
    async () => reverts(viem.deployContract("CertificateRegistry", [zeroAddress]), "ZeroAdmin"));
  check("T03", "positive", "Authorized issuance stores exact fields", "Issuer registers original hash.",
    "Issuer, hash, block time and expiry match; not revoked; nextId=2.", async f => {
      const tx = await f.issue(); const receipt = await f.publicClient.waitForTransactionReceipt({ hash: tx });
      const block = await f.publicClient.getBlock({ blockNumber: receipt.blockNumber });
      const c = await f.registry.read.getCertificate([1n]);
      assert.equal(c.issuer.toLowerCase(), f.issuer.account.address.toLowerCase());
      assert.equal(c.documentHash, hash); assert.equal(c.issuedAt, block.timestamp);
      assert.equal(c.expiresAt, f.expiry); assert.equal(c.revoked, false);
      assert.equal(await f.registry.read.nextId(), 2n);
      return { ...c, transaction: tx, nextId: 2n };
    });
  check("T04", "event", "Issuance event includes all fields", "Inspect CertificateIssued log.",
    "ID, issuer, hash, issue timestamp and expiry are exact.", async f => {
      const tx = await f.issue(); const r = await f.publicClient.waitForTransactionReceipt({ hash: tx });
      const events = await f.registry.getEvents.CertificateIssued({}, { fromBlock: r.blockNumber, toBlock: r.blockNumber });
      assert.equal(events.length, 1);
      const a = events[0].args;
      assert.equal(a.id, 1n); assert.equal(a.issuer?.toLowerCase(), f.issuer.account.address.toLowerCase());
      assert.equal(a.documentHash, hash); assert.equal(a.expiresAt, f.expiry);
      assert.equal(a.issuedAt, (await f.publicClient.getBlock({ blockNumber: r.blockNumber })).timestamp);
      return a;
    });
  check("T05", "authorization", "Outsider cannot issue", "Outsider invokes issuance.",
    "AccessControlUnauthorizedAccount; ID and state unchanged.", async f => {
      const result = await reverts(f.registry.write.issueCertificate([hash, f.expiry], { account: f.outsider.account }), "AccessControlUnauthorizedAccount");
      assert.equal(await f.registry.read.nextId(), 1n); assert.equal(await f.registry.read.getStatus([1n]), 0);
      return result;
    });
  check("T06", "authorization", "Admin needs explicit issuer permission", "Unprivileged-for-issuance admin tries to issue.",
    "AccessControlUnauthorizedAccount.", f => reverts(f.registry.write.issueCertificate([hash, f.expiry]), "AccessControlUnauthorizedAccount"));
  check("T07", "negative", "Zero file hash is rejected", "Authorized issuer submits bytes32(0).", "EmptyHash; no ID consumed.", async f => {
    const result = await reverts(f.registry.write.issueCertificate([emptyHash, f.expiry], { account: f.issuer.account }), "EmptyHash");
    assert.equal(await f.registry.read.nextId(), 1n); return result;
  });
  check("T08", "boundary", "Past expiry is rejected", "Issue with expiry in the past.", "InvalidExpiry.", async f =>
    reverts(f.registry.write.issueCertificate([hash, 1n], { account: f.issuer.account }), "InvalidExpiry"));
  check("T09", "boundary", "Expiry equal to transaction timestamp is rejected", "Set next block time and submit equal expiry with explicit gas.",
    "Transaction reverts; nextId remains 1.", async f => {
      const target = BigInt(await networkHelpers.time.latest()) + 20n;
      await networkHelpers.time.setNextBlockTimestamp(target);
      const result = await reverts(f.issuer.sendTransaction({ to: f.registry.address,
        data: (await import("viem")).encodeFunctionData({ abi: f.registry.abi, functionName: "issueCertificate", args: [hash, target] }), gas: 300000n }), "InvalidExpiry");
      assert.equal(BigInt(await networkHelpers.time.latest()), target);
      assert.equal(await f.registry.read.nextId(), 1n);
      assert.equal(await f.registry.read.getStatus([1n]), 0);
      return { timestamp: target, ...result, nextId: 1n, status: "Unknown" };
    });
  check("T10", "positive", "Original file verifies", "Issue then verify original hash.", "Status Valid and verification true.", async f => {
    await f.issue(); assert.equal(await f.registry.read.getStatus([1n]), 3);
    assert.equal(await f.registry.read.verifyCertificate([1n, hash]), true); return { status: "Valid", verified: true, hash };
  });
  check("T11", "integrity", "Altered file fails verification", "Hash both synthetic files and check changed hash.", "Different bytes produce mismatching hash and false.", async f => {
    await f.issue(); assert.notEqual(hash, changedHash); assert.equal(await f.registry.read.verifyCertificate([1n, changedHash]), false);
    return { original: hash, altered: changedHash, verified: false };
  });
  check("T12", "negative", "Unknown record is not valid", "Query ID 0, 999 and max uint256.", "All Unknown, all verification false; getCertificate reverts.", async f => {
    for (const id of [0n, 999n, maxUint256]) {
      assert.equal(await f.registry.read.getStatus([id]), 0);
      assert.equal(await f.registry.read.verifyCertificate([id, hash]), false);
      await reverts(f.registry.read.getCertificate([id]), "UnknownCertificate");
    } return { ids: ["0", "999", maxUint256.toString()], status: "Unknown" };
  });
  check("T13", "state", "Repeated hash produces distinct immutable records", "Issue identical hash twice with distinct expiries.",
    "IDs 1 and 2 exist independently; first record unchanged.", async f => {
      await f.issue(); const first = await f.registry.read.getCertificate([1n]);
      await f.registry.write.issueCertificate([hash, f.expiry + 1n], { account: f.issuer.account });
      assert.deepEqual(await f.registry.read.getCertificate([1n]), first);
      assert.equal((await f.registry.read.getCertificate([2n])).expiresAt, f.expiry + 1n);
      assert.equal(await f.registry.read.nextId(), 3n); return { distinctIds: [1, 2], firstUnchanged: true };
    });
  check("T14", "positive", "Original active issuer can revoke", "Issue then revoke as original issuer.", "Revoked flag and status; verification false; original fields preserved.", async f => {
    await f.issue(); const original = await f.registry.read.getCertificate([1n]);
    await f.registry.write.revokeCertificate([1n], { account: f.issuer.account });
    const c = await f.registry.read.getCertificate([1n]);
    assert.deepEqual(c, { ...original, revoked: true });
    assert.equal(await f.registry.read.getStatus([1n]), 1); assert.equal(await f.registry.read.verifyCertificate([1n, hash]), false);
    return { status: "Revoked", verified: false, immutableFieldsPreserved: true };
  });
  check("T15", "event", "Revocation identifies actor", "Admin revokes and inspect CertificateRevoked.", "ID=1 and revokedBy=admin.", async f => {
    await f.issue(); const tx = await f.registry.write.revokeCertificate([1n]);
    const r = await f.publicClient.waitForTransactionReceipt({ hash: tx });
    const logs = await f.registry.getEvents.CertificateRevoked({}, { fromBlock: r.blockNumber, toBlock: r.blockNumber });
    assert.equal(logs.length, 1); assert.equal(logs[0].args.id, 1n);
    assert.equal(logs[0].args.revokedBy?.toLowerCase(), f.admin.account.address.toLowerCase()); return logs[0].args;
  });
  check("T16", "authorization", "Outsider cannot revoke", "Outsider revokes a valid certificate.", "UnauthorizedRevoker; certificate stays Valid.", async f => {
    await f.issue(); const r = await reverts(f.registry.write.revokeCertificate([1n], { account: f.outsider.account }), "UnauthorizedRevoker");
    assert.equal(await f.registry.read.getStatus([1n]), 3); return r;
  });
  check("T17", "authorization", "Other issuer cannot revoke", "Another authorized issuer revokes record 1.", "UnauthorizedRevoker.", async f => {
    await f.issue(); return reverts(f.registry.write.revokeCertificate([1n], { account: f.otherIssuer.account }), "UnauthorizedRevoker");
  });
  check("T18", "negative", "Revoking an absent record fails", "Admin revokes ID 0 and 999.", "UnknownCertificate for both.", async f => {
    await reverts(f.registry.write.revokeCertificate([0n]), "UnknownCertificate");
    return reverts(f.registry.write.revokeCertificate([999n]), "UnknownCertificate");
  });
  check("T19", "state", "Repeated revocation fails", "Revoke twice as authorized issuer.", "CertificateAlreadyRevoked; flag stays true.", async f => {
    await f.issue(); await f.registry.write.revokeCertificate([1n], { account: f.issuer.account });
    const r = await reverts(f.registry.write.revokeCertificate([1n], { account: f.issuer.account }), "CertificateAlreadyRevoked");
    assert.equal((await f.registry.read.getCertificate([1n])).revoked, true); return r;
  });
  check("T20", "boundary", "One second before expiry is valid", "Advance chain to expiresAt-1.", "Valid and verification true.", async f => {
    await f.issue(); await networkHelpers.time.increaseTo(f.expiry - 1n);
    assert.equal(await f.registry.read.getStatus([1n]), 3); assert.equal(await f.registry.read.verifyCertificate([1n, hash]), true);
    return { timestamp: f.expiry - 1n, expiry: f.expiry, status: "Valid" };
  });
  check("T21", "boundary", "Exact expiry is invalid", "Advance chain to expiresAt.", "Expired and verification false.", async f => {
    await f.issue(); await networkHelpers.time.increaseTo(f.expiry);
    assert.equal(await f.registry.read.getStatus([1n]), 2); assert.equal(await f.registry.read.verifyCertificate([1n, hash]), false);
    return { timestamp: f.expiry, status: "Expired" };
  });
  check("T22", "boundary", "One second after expiry is invalid", "Advance chain to expiresAt+1.", "Expired; stored revocation flag remains false.", async f => {
    await f.issue(); await networkHelpers.time.increaseTo(f.expiry + 1n);
    assert.equal(await f.registry.read.getStatus([1n]), 2); assert.equal((await f.registry.read.getCertificate([1n])).revoked, false);
    return { status: "Expired", noKeeperTransaction: true };
  });
  check("T23", "state", "Revoked status takes precedence over expiry", "Revoke then advance beyond expiry.", "Revoked, not Expired.", async f => {
    await f.issue(); await f.registry.write.revokeCertificate([1n]); await networkHelpers.time.increaseTo(f.expiry + 1n);
    assert.equal(await f.registry.read.getStatus([1n]), 1); return { status: "Revoked" };
  });
  check("T24", "state", "Expired certificates remain revocable", "Expire then revoke as administrator.", "Expired transitions to Revoked.", async f => {
    await f.issue(); await networkHelpers.time.increaseTo(f.expiry);
    await f.registry.write.revokeCertificate([1n]); assert.equal(await f.registry.read.getStatus([1n]), 1); return { status: "Revoked" };
  });
  check("T25", "authorization", "Issuer removal blocks new issuance", "Admin removes issuer role; issuer tries new issuance.", "AccessControlUnauthorizedAccount.", async f => {
    await f.registry.write.revokeRole([f.role, f.issuer.account.address]);
    return reverts(f.issue(), "AccessControlUnauthorizedAccount");
  });
  check("T26", "state", "Issuer removal preserves historical validity", "Issue, remove role, verify old record.", "Record remains Valid and authentic to stored bytes.", async f => {
    await f.issue(); await f.registry.write.revokeRole([f.role, f.issuer.account.address]);
    assert.equal(await f.registry.read.verifyCertificate([1n, hash]), true); return { historicalCertificateValid: true };
  });
  check("T27", "authorization", "Removed issuer cannot revoke historical record", "Remove role after issuance; try issuer and admin revocation.",
    "Issuer rejected; administrator can still revoke.", async f => {
      await f.issue(); await f.registry.write.revokeRole([f.role, f.issuer.account.address]);
      await reverts(f.registry.write.revokeCertificate([1n], { account: f.issuer.account }), "UnauthorizedRevoker");
      await f.registry.write.revokeCertificate([1n]); assert.equal(await f.registry.read.getStatus([1n]), 1);
      return { formerIssuerRejected: true, administratorRevoked: true };
    });
  check("T28", "authorization", "Outsider cannot grant issuer role", "Outsider grants itself issuer role.", "AccessControlUnauthorizedAccount and no privilege gained.", async f => {
    const r = await reverts(f.registry.write.grantRole([f.role, f.outsider.account.address], { account: f.outsider.account }), "AccessControlUnauthorizedAccount");
    assert.equal(await f.registry.read.hasRole([f.role, f.outsider.account.address]), false); return r;
  });
  check("T29", "authorization", "Issuer cannot remove another issuer", "Issuer attempts role administration.", "AccessControlUnauthorizedAccount.", f =>
    reverts(f.registry.write.revokeRole([f.role, f.otherIssuer.account.address], { account: f.issuer.account }), "AccessControlUnauthorizedAccount"));
  check("T30", "event", "Role changes are observable", "Grant issuer role to outsider then revoke it.", "RoleGranted and RoleRevoked events identify account and sender.", async f => {
    const grant = await f.registry.write.grantRole([f.role, f.outsider.account.address]);
    const receipt = await f.publicClient.waitForTransactionReceipt({ hash: grant });
    const logs = await f.registry.getEvents.RoleGranted({}, { fromBlock: receipt.blockNumber, toBlock: receipt.blockNumber });
    assert.equal(logs.length, 1); assert.equal(logs[0].args.role, f.role);
    assert.equal(logs[0].args.account?.toLowerCase(), f.outsider.account.address.toLowerCase());
    assert.equal(logs[0].args.sender?.toLowerCase(), f.admin.account.address.toLowerCase());
    const revoke = await f.registry.write.revokeRole([f.role, f.outsider.account.address]);
    const r = await f.publicClient.waitForTransactionReceipt({ hash: revoke });
    const revoked = await f.registry.getEvents.RoleRevoked({}, { fromBlock: r.blockNumber, toBlock: r.blockNumber });
    assert.equal(revoked.length, 1); return { grant: logs[0].args, revoke: revoked[0].args };
  });
  check("T31", "boundary", "Maximum expiry is accepted without arithmetic overflow", "Issue with max uint256 expiry.", "Stored expiry exact and status Valid.", async f => {
    await f.registry.write.issueCertificate([hash, maxUint256], { account: f.issuer.account });
    assert.equal((await f.registry.read.getCertificate([1n])).expiresAt, maxUint256);
    assert.equal(await f.registry.read.getStatus([1n]), 3); return { expiry: maxUint256, status: "Valid" };
  });
  check("T32", "Ether", "Ordinary Ether transfers are rejected", "Send 1 wei to registry with explicit gas.", "Missing receive/fallback revert and unchanged registry balance.", async f => {
    const before = await f.publicClient.getBalance({ address: f.registry.address });
    const result = await reverts(f.outsider.sendTransaction({ to: f.registry.address, value: 1n, gas: 100000n }), "no fallback nor receive function");
    assert.equal(await f.publicClient.getBalance({ address: f.registry.address }), before);
    return { ...result, contractBalance: before };
  });
  check("T33", "state", "Read calls do not mutate records or increment IDs", "Read all query functions repeatedly.", "Record and nextId unchanged.", async f => {
    await f.issue(); const before = await f.registry.read.getCertificate([1n]);
    for (let i = 0; i < 5; i++) { await f.registry.read.getStatus([1n]); await f.registry.read.verifyCertificate([1n, hash]); }
    assert.deepEqual(await f.registry.read.getCertificate([1n]), before); assert.equal(await f.registry.read.nextId(), 2n);
    return { unchanged: true, nextId: 2n };
  });
  check("T34", "authorization", "Issuer can renounce its role", "Issuer renounces its role then attempts issuance.", "Role false and issuance rejected.", async f => {
    await f.registry.write.renounceRole([f.role, f.issuer.account.address], { account: f.issuer.account });
    assert.equal(await f.registry.read.hasRole([f.role, f.issuer.account.address]), false);
    return reverts(f.issue(), "AccessControlUnauthorizedAccount");
  });
  check("T35", "state", "Revoking one record does not revoke another", "Issue same file twice and revoke ID 1.", "ID 1 Revoked; ID 2 Valid.", async f => {
    await f.issue(); await f.issue(); await f.registry.write.revokeCertificate([1n]);
    assert.equal(await f.registry.read.getStatus([1n]), 1); assert.equal(await f.registry.read.getStatus([2n]), 3);
    return { first: "Revoked", second: "Valid" };
  });
  check("T36", "authorization", "Admin can explicitly become issuer", "Admin grants itself ISSUER_ROLE then issues.", "Issuance succeeds with admin as recorded issuer.", async f => {
    await f.registry.write.grantRole([f.role, f.admin.account.address]);
    await f.registry.write.issueCertificate([hash, f.expiry]);
    assert.equal((await f.registry.read.getCertificate([1n])).issuer.toLowerCase(), f.admin.account.address.toLowerCase());
    return { explicitGrantRequired: true, issuer: f.admin.account.address };
  });
});

after(() => {
  mkdirSync("evidence", { recursive: true });
  const result = { generatedAt: new Date().toISOString(), framework: "Hardhat 3 / node:test / viem",
    network: "local EDR simulation (not Sepolia)", tests: records.sort((a,b) => String(a.id).localeCompare(String(b.id))),
    passed: records.filter(x => x.status === "PASS").length, failed: records.filter(x => x.status === "FAIL").length };
  writeFileSync("evidence/test-results.json", JSON.stringify(result, (_,v) => typeof v === "bigint" ? v.toString() : v, 2) + "\n");
});
