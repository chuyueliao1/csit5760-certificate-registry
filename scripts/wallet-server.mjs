import httpServer from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createPublicClient, http, encodeFunctionData, decodeFunctionResult, keccak256, toHex, encodeAbiParameters, parseAbiParameters, isAddress, parseEventLogs } from 'viem';
import { sepolia } from 'viem/chains';
import { exportBuild, artifactPath } from './export-build.mjs';

const build = await exportBuild();
const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
const client = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com') });
const port = 8787;
const origin = `http://127.0.0.1:${port}`;
const allowed = new Set(['grantRole', 'issueCertificate', 'revokeCertificate', 'getStatus', 'getCertificate', 'verifyCertificate']);
const serial = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2);
async function bodyOf(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 1024 * 1024) throw new Error('Request exceeds 1 MiB'); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function argsFor(name, args) {
  if (name === 'issueCertificate') return [args[0], BigInt(args[1])];
  if (['getStatus', 'getCertificate', 'revokeCertificate'].includes(name)) return [BigInt(args[0])];
  if (name === 'verifyCertificate') return [BigInt(args[0]), args[1]];
  return args;
}
const server = httpServer.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'");
  function json(code, value) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(serial(value)); }
  try {
    if (req.headers.host !== `127.0.0.1:${port}`) return json(403, { error: 'Use the displayed loopback address.' });
    if (req.method === 'POST' && (req.headers.origin !== origin || !req.headers['content-type']?.startsWith('application/json'))) return json(403, { error: 'Same-origin JSON requests only.' });
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(await readFile('web/wallet.html')); return;
    }
    if (req.method === 'GET' && req.url === '/api/artifact') return json(200, { ...artifact, build,
      issuerRole: keccak256(toHex('ISSUER_ROLE')), originalHash: keccak256(toHex(await readFile('examples/certificate.txt'))),
      alteredHash: keccak256(toHex(await readFile('examples/certificate-altered.txt'))) });
    if (req.method === 'GET' && req.url === '/api/deployment') {
      try { return json(200, JSON.parse(await readFile('deployment/sepolia.json', 'utf8'))); }
      catch { return json(200, null); }
    }
    if (req.method === 'POST' && req.url === '/api/encode') {
      const { name, args } = await bodyOf(req);
      if (!allowed.has(name)) throw new Error('Function is not part of this workflow');
      return json(200, { data: encodeFunctionData({ abi: artifact.abi, functionName: name, args: argsFor(name, args) }) });
    }
    if (req.method === 'POST' && req.url === '/api/decode') {
      const { name, data } = await bodyOf(req);
      if (!allowed.has(name)) throw new Error('Unknown function');
      return json(200, { value: decodeFunctionResult({ abi: artifact.abi, functionName: name, data }) });
    }
    if (req.method === 'POST' && req.url === '/api/record-deployment') {
      const { transactionHash, account } = await bodyOf(req);
      if (!/^0x[0-9a-fA-F]{64}$/.test(transactionHash) || !isAddress(account)) throw new Error('Invalid public transaction/account');
      if (await client.getChainId() !== 11155111) throw new Error('RPC is not Sepolia');
      const [tx, receipt] = await Promise.all([client.getTransaction({ hash: transactionHash }), client.getTransactionReceipt({ hash: transactionHash })]);
      if (receipt.status !== 'success' || !receipt.contractAddress || tx.to !== null) throw new Error('Successful contract creation required');
      const encoded = encodeAbiParameters(parseAbiParameters('address'), [account]).slice(2);
      if (tx.from.toLowerCase() !== account.toLowerCase() || tx.input.toLowerCase() !== (artifact.bytecode + encoded).toLowerCase()) throw new Error('Transaction does not deploy this build with the displayed administrator');
      const runtime = await client.getCode({ address: receipt.contractAddress });
      if (runtime !== artifact.deployedBytecode) throw new Error('Deployed runtime differs from submitted source');
      const block = await client.getBlock({ blockNumber: receipt.blockNumber });
      const record = { contract: 'CertificateRegistry', network: 'Sepolia', chainId: 11155111,
        address: receipt.contractAddress, deployer: tx.from, constructorArguments: [account], constructorArgumentsEncoded: encoded,
        transactionHash, blockNumber: receipt.blockNumber.toString(), deployedAt: new Date(Number(block.timestamp) * 1000).toISOString(),
        tool: 'MetaMask via local wallet helper', build, runtimeMatch: true, independentRpcChecked: true,
        explorerUrl: `https://sepolia.etherscan.io/address/${receipt.contractAddress}#code`, verification: { status: 'not yet verified' } };
      await mkdir('deployment', { recursive: true }); await writeFile('deployment/sepolia.json', serial(record) + '\n');
      return json(200, record);
    }
    if (req.method === 'POST' && req.url === '/api/record-interaction') {
      const { transactionHash, label } = await bodyOf(req);
      const deployment = JSON.parse(await readFile('deployment/sepolia.json', 'utf8'));
      const receipt = await client.getTransactionReceipt({ hash: transactionHash });
      const tx = await client.getTransaction({ hash: transactionHash });
      if (await client.getChainId() !== 11155111) throw new Error('RPC is not Sepolia');
      const registryLogs = receipt.logs.filter(log => log.address.toLowerCase() === deployment.address.toLowerCase());
      const registryEvents = parseEventLogs({ abi: artifact.abi, logs: registryLogs, strict: true }).map(log => log.eventName);
      if (receipt.status !== 'success' || registryEvents.length === 0) throw new Error('Successful registry event in the transaction receipt required');
      let evidence = []; try { evidence = JSON.parse(await readFile('deployment/sepolia-interactions.json', 'utf8')); } catch {}
      if (!evidence.some(x => x.transactionHash === transactionHash)) evidence.push({ label: String(label).slice(0, 80), transactionHash, blockNumber: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), status: receipt.status, input: tx.input, outerTransactionTo: tx.to, registryEvents, directRegistryTransaction: tx.to?.toLowerCase() === deployment.address.toLowerCase() });
      await writeFile('deployment/sepolia-interactions.json', serial(evidence) + '\n'); return json(200, { saved: true });
    }
    json(404, { error: 'Not found' });
  } catch (error) { json(400, { error: error.message }); }
});
server.listen(port, '127.0.0.1', () => console.log(`Open ${origin} in the browser containing MetaMask. No private key is requested or received.`));
