import { readFile } from 'node:fs/promises';
import { keccak256, toHex } from 'viem';
const file = process.argv[2] || 'examples/certificate.txt';
console.log(JSON.stringify({ file, algorithm: 'keccak256 of exact bytes', hash: keccak256(toHex(await readFile(file))) }, null, 2));
