import { readFile, writeFile } from 'node:fs/promises';
import { createPublicClient, http, keccak256, toHex, decodeFunctionData, encodeAbiParameters, parseAbiParameters } from 'viem';
import { sepolia } from 'viem/chains';
const deployment = JSON.parse(await readFile('deployment/sepolia.json', 'utf8'));
const artifact = JSON.parse(await readFile('artifacts/contracts/CertificateRegistry.sol/CertificateRegistry.json', 'utf8'));
const client = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', { timeout: 20000, retryCount: 1 }) });
const serial = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const originalHash = keccak256(toHex(await readFile('examples/certificate.txt')));
const alteredHash = keccak256(toHex(await readFile('examples/certificate-altered.txt')));
if (await client.getChainId() !== 11155111) throw new Error('RPC is not Sepolia.');
const [runtime, creation, creationReceipt, latestBlock] = await Promise.all([
  client.getCode({ address: deployment.address }), client.getTransaction({ hash: deployment.transactionHash }),
  client.getTransactionReceipt({ hash: deployment.transactionHash }), client.getBlock({ blockTag: 'safe' }).then(block => block.number),
]);
const encoded = encodeAbiParameters(parseAbiParameters('address'), deployment.constructorArguments).slice(2);
if (runtime !== artifact.deployedBytecode || creationReceipt.status !== 'success' || creation.input.toLowerCase() !== (artifact.bytecode + encoded).toLowerCase()) throw new Error('Creation/runtime does not match submitted build.');
const fromBlock = BigInt(deployment.blockNumber);
const events = [];
// Keep each log request bounded for public RPC limits.
for (let start = fromBlock; start <= latestBlock; start += 500n) {
  const end = start + 499n < latestBlock ? start + 499n : latestBlock;
  for (const eventName of ['RoleGranted', 'CertificateIssued', 'CertificateRevoked']) {
    const logs = await client.getContractEvents({ address: deployment.address, abi: artifact.abi, eventName, fromBlock: start, toBlock: end, strict: true });
    if (logs.some(log => log.address.toLowerCase() !== deployment.address.toLowerCase())) throw new Error('RPC returned a log outside the registry address filter.');
    events.push(...logs.map(log => ({ event: eventName, args: log.args, transactionHash: log.transactionHash, blockNumber: log.blockNumber, logIndex: log.logIndex })));
  }
}
events.sort((a,b) => a.blockNumber === b.blockNumber ? a.logIndex-b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1);
const hashes = [...new Set(events.map(x => x.transactionHash))];
const interactions = [];
for (const hash of hashes) {
  if (hash === deployment.transactionHash) continue;
  const [tx, receipt] = await Promise.all([client.getTransaction({ hash }), client.getTransactionReceipt({ hash })]);
  if (receipt.status !== 'success' || !receipt.logs.some(log => log.address.toLowerCase() === deployment.address.toLowerCase())) throw new Error(`No successful registry log in ${hash}.`);
  const direct = tx.to?.toLowerCase() === deployment.address.toLowerCase();
  const decoded = direct ? decodeFunctionData({ abi: artifact.abi, data: tx.input }) : { functionName: 'wallet-mediated call; identified by registry events', args: [] };
  interactions.push({ function: decoded.functionName, arguments: decoded.args, outerTransactionTo: tx.to, directRegistryTransaction: direct, registryEvents: events.filter(e => e.transactionHash === hash).map(e => e.event), transactionHash: hash, blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed, sender: tx.from, status: receipt.status, explorerUrl: `https://sepolia.etherscan.io/tx/${hash}` });
}
async function snapshot(id, blockNumber, phase) {
  const options = { address: deployment.address, abi: artifact.abi, blockNumber };
  const [status, originalVerified, alteredVerified, certificate, block] = await Promise.all([
    client.readContract({ ...options, functionName: 'getStatus', args: [id] }),
    client.readContract({ ...options, functionName: 'verifyCertificate', args: [id, originalHash] }),
    client.readContract({ ...options, functionName: 'verifyCertificate', args: [id, alteredHash] }),
    client.readContract({ ...options, functionName: 'getCertificate', args: [id] }),
    client.getBlock({ blockNumber }),
  ]);
  return { phase, id, blockNumber, blockTimestamp: block.timestamp, status: Number(status),
    statusName: ['Unknown','Revoked','Expired','Valid'][Number(status)], originalVerified, alteredVerified, certificate };
}
const snapshots = [];
const historicalReadErrors = [];
for (const issued of events.filter(e => e.event === 'CertificateIssued')) {
  if (issued.args.documentHash !== originalHash) continue;
  const revoked = events.find(e => e.event === 'CertificateRevoked' && e.args.id === issued.args.id);
  for (const [block, phase] of [[issued.blockNumber, 'at issuance block'], ...(revoked ? [[revoked.blockNumber,'at revocation block']] : []), [latestBlock,'latest observed state']]) {
    try { snapshots.push(await snapshot(issued.args.id, block, phase)); }
    catch (error) { historicalReadErrors.push({ id: issued.args.id, blockNumber: block, phase, error: error.shortMessage || error.message }); }
  }
}
const successfulIds = snapshots.filter(x => x.status === 3 && x.originalVerified && !x.alteredVerified).map(x => x.id);
const completedId = successfulIds.find(id => snapshots.some(x => x.id === id && x.status === 1 && !x.originalVerified && !x.alteredVerified));
const result = { checkedAt: new Date().toISOString(), network: 'Sepolia', chainId: 11155111, address: deployment.address,
  deploymentTransactionHash: deployment.transactionHash, deploymentBlock: fromBlock, latestObservedBlock: latestBlock, observationBlockTag: 'safe',
  runtimeMatch: true, creationInputMatch: true, originalHash, alteredHash, events, interactions, snapshots, historicalReadErrors,
  workflowComplete: completedId !== undefined, completedCertificateId: completedId,
  explanation: 'Read-only RPC collection. Historical eth_call results are pinned to the actual issuance/revocation blocks; no transaction was signed by this collector.' };
await writeFile('deployment/sepolia-public-evidence.json', serial(result));
// Recover receipts even if an earlier helper rejected a wallet-mediated outer transaction.
const recovered = interactions.map(tx => ({ label: tx.registryEvents.join(', '), transactionHash: tx.transactionHash,
  blockNumber: tx.blockNumber, gasUsed: tx.gasUsed, status: tx.status, outerTransactionTo: tx.outerTransactionTo,
  registryEvents: tx.registryEvents, directRegistryTransaction: tx.directRegistryTransaction,
  collectionMethod: 'Read-only RPC; successful receipt and registry-address logs checked' }));
await writeFile('deployment/sepolia-interactions.json', serial(recovered));
console.log(serial({ address: result.address, runtimeMatch: true, events: events.map(e => ({ event:e.event, block:e.blockNumber, id:e.args.id })),
  snapshots: snapshots.map(x => ({ id:x.id, phase:x.phase, status:x.statusName, originalVerified:x.originalVerified, alteredVerified:x.alteredVerified })),
  historicalReadErrors, workflowComplete: result.workflowComplete }));
