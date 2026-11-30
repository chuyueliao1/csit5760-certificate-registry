import { spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { exportBuild } from './export-build.mjs';

await mkdir('evidence', { recursive: true });
const runs = [];
function run(name, args, native = false) {
  const startedAt = new Date().toISOString();
  const r = spawnSync(process.execPath, native ? args : ['node_modules/hardhat/dist/src/cli.js', ...args], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  const output = (r.stdout || '') + (r.stderr || '');
  return writeFile(`evidence/${name}.txt`, output.replace(/\u001b\[[0-9;]*m/g, '')).then(() => {
    runs.push({ name, command: `${native ? 'node' : 'npx hardhat'} ${args.join(' ')}`, startedAt, exitCode: r.status });
    process.stdout.write(output);
    if (r.status !== 0) throw new Error(`${name} failed; see evidence/${name}.txt`);
  });
}
await run('compilation', ['build']);
await run('tests', ['--import', 'tsx/esm', '--test', 'tests/CertificateRegistry.ts'], true);
const build = await exportBuild();
await run('demo', ['run', 'scripts/demo.ts']);
const result = JSON.parse(await readFile('evidence/test-results.json', 'utf8'));
const columns = ['id', 'category', 'purpose', 'preconditions', 'steps', 'expected', 'actual', 'status'];
const quote = v => `"${String(typeof v === 'object' ? JSON.stringify(v) : v ?? '').replaceAll('"', '""')}"`;
await writeFile('evidence/test-cases.csv', [columns.join(','), ...result.tests.map(t => columns.map(c => quote(t[c])).join(','))].join('\n') + '\n');
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const environment = { generatedAt: new Date().toISOString(), platform: process.platform, arch: process.arch, node: process.version,
  dependencies: pkg.dependencies, devDependencies: pkg.devDependencies, overrides: pkg.overrides, runs, build,
  sourceSha256: createHash('sha256').update(await readFile('contracts/CertificateRegistry.sol')).digest('hex') };
await writeFile('evidence/environment.json', JSON.stringify(environment, null, 2) + '\n');
console.log(`${result.passed} passed / ${result.failed} failed; CSV, logs, exact compiler input and build manifest saved.`);
