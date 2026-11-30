import { readFile, writeFile } from 'node:fs/promises';
import { createPublicClient, http, formatEther, isAddress } from 'viem';
import { sepolia } from 'viem/chains';
const previous = JSON.parse(await readFile('deployment/wallet-preparation.json', 'utf8'));
const publicAddress = process.argv[2] || previous.publicAddress;
if (!isAddress(publicAddress)) throw new Error('A valid public Ethereum address is required.');
const client = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', { timeout: 15000, retryCount: 0 }) });
try {
  if (await client.getChainId() !== 11155111) throw new Error('RPC is not Sepolia.');
  const balanceTestETH = formatEther(await client.getBalance({ address: publicAddress }));
  const record = { network: 'Sepolia', chainId: 11155111, publicAddress, balanceCheckedAt: new Date().toISOString(), balanceTestETH,
    status: balanceTestETH === '0' ? 'Test ETH funding and signed deployment pending' : 'Test ETH received; signed deployment pending' };
  await writeFile('deployment/wallet-preparation.json', JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify(record, null, 2));
} catch (error) { console.error(error.shortMessage || error.message); process.exitCode = 1; }
