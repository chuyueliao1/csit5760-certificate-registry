import hre from 'hardhat';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { keccak256, toHex } from 'viem';

const { viem, networkHelpers } = await hre.network.connect();
const [admin, issuer] = await viem.getWalletClients();
const client = await viem.getPublicClient();
const registry = await viem.deployContract('CertificateRegistry', [admin.account.address]);
const role = await registry.read.ISSUER_ROLE();
const transactions: Record<string, unknown>[] = [];
async function record(label: string, hash: `0x${string}`) {
  const receipt = await client.waitForTransactionReceipt({ hash });
  transactions.push({ label, hash, block: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), status: receipt.status });
}
await record('grant issuer', await registry.write.grantRole([role, issuer.account.address]));
const originalHash = keccak256(toHex(readFileSync('examples/certificate.txt')));
const alteredHash = keccak256(toHex(readFileSync('examples/certificate-altered.txt')));
const expiry = BigInt(await networkHelpers.time.latest()) + 3600n;
await record('issue certificate', await registry.write.issueCertificate([originalHash, expiry], { account: issuer.account }));
const originalVerified = await registry.read.verifyCertificate([1n, originalHash]);
const alteredVerified = await registry.read.verifyCertificate([1n, alteredHash]);
await record('revoke certificate', await registry.write.revokeCertificate([1n], { account: issuer.account }));
const revokedVerified = await registry.read.verifyCertificate([1n, originalHash]);
const result = { generatedAt: new Date().toISOString(), network: 'Hardhat local simulation; NOT a public deployment',
  chainId: await client.getChainId(), address: registry.address, originalHash, alteredHash,
  originalVerified, alteredVerified, revokedVerified, transactions };
if (!originalVerified || alteredVerified || revokedVerified) throw new Error('Demo invariants failed');
mkdirSync('evidence', { recursive: true });
writeFileSync('evidence/local-demo.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
