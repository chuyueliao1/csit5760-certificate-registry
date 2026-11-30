import { readFile, writeFile } from 'node:fs/promises';
const key = process.env.ETHERSCAN_API_KEY;
if (!key) throw new Error('Set ETHERSCAN_API_KEY locally, or use Standard JSON verification in Etherscan and record its direct URL.');
const record = JSON.parse(await readFile('deployment/sepolia.json', 'utf8'));
if (record.chainId !== 11155111) throw new Error('Only Sepolia is supported');
const source = await readFile('deployment/standard-input.json', 'utf8');
const form = new URLSearchParams({ chainid: '11155111', apikey: key, module: 'contract', action: 'verifysourcecode',
  contractaddress: record.address, sourceCode: source, codeformat: 'solidity-standard-json-input',
  contractname: record.build.fullyQualifiedName, compilerversion: `v${record.build.compiler.split('.Emscripten')[0]}`,
  constructorArguements: record.constructorArgumentsEncoded });
const endpoint = 'https://api.etherscan.io/v2/api';
const response = await (await fetch(endpoint, { method: 'POST', body: form })).json();
if (response.status !== '1') throw new Error(`Verification submission rejected: ${response.result}`);
console.log('Verification submitted. Waiting for Etherscan result.');
for (let attempt = 0; attempt < 20; attempt++) {
  await new Promise(resolve => setTimeout(resolve, 6000));
  const query = new URLSearchParams({ chainid: '11155111', apikey: key, module: 'contract', action: 'checkverifystatus', guid: response.result });
  const status = await (await fetch(`${endpoint}?${query}`)).json();
  if (status.status === '1') {
    record.verification = { status: 'verified', checkedAt: new Date().toISOString(), result: status.result };
    await writeFile('deployment/sepolia.json', JSON.stringify(record, null, 2) + '\n');
    console.log(record.explorerUrl); process.exit(0);
  }
  if (!/pending|queue/i.test(status.result)) throw new Error(`Verification failed: ${status.result}`);
}
throw new Error('Verification still pending; check Etherscan before claiming success.');
