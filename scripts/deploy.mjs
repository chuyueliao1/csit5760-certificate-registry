import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createPublicClient, createWalletClient, http, encodeAbiParameters, parseAbiParameters } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { exportBuild, artifactPath } from './export-build.mjs';

const secret = process.env.DEPLOYER_PRIVATE_KEY;
if (!secret || !/^0x[0-9a-fA-F]{64}$/.test(secret)) throw new Error('Set a dedicated TEST wallet key locally in .env, or use npm run wallet without exporting a private key.');
const account = privateKeyToAccount(secret);
const rpc = process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';
const publicClient = createPublicClient({ chain: sepolia, transport: http(rpc) });
if (await publicClient.getChainId() !== 11155111) throw new Error('Only Sepolia deployment is permitted by this script.');
const build = await exportBuild();
const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
const wallet = createWalletClient({ account, chain: sepolia, transport: http(rpc) });
console.log(`Deploying CertificateRegistry on Sepolia; administrator ${account.address}`);
const tx = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [account.address] });
const receipt = await publicClient.waitForTransactionReceipt({ hash: tx, confirmations: 2 });
if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error('Deployment did not succeed');
const runtime = await publicClient.getCode({ address: receipt.contractAddress });
if (runtime !== artifact.deployedBytecode) throw new Error('On-chain runtime does not match this build.');
const block = await publicClient.getBlock({ blockNumber: receipt.blockNumber });
const record = { network: 'Sepolia', chainId: 11155111, contract: 'CertificateRegistry', address: receipt.contractAddress,
  deployer: account.address, constructorArguments: [account.address], constructorArgumentsEncoded: encodeAbiParameters(parseAbiParameters('address'), [account.address]).slice(2),
  transactionHash: tx, blockNumber: receipt.blockNumber.toString(), deployedAt: new Date(Number(block.timestamp) * 1000).toISOString(),
  tool: 'viem CLI script', build, runtimeMatch: true, explorerUrl: `https://sepolia.etherscan.io/address/${receipt.contractAddress}#code`,
  verification: { status: 'not yet verified' } };
await mkdir('deployment', { recursive: true });
await writeFile('deployment/sepolia.json', JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record, null, 2));
