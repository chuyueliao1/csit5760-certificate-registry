import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import AdmZip from 'adm-zip';

const prepared = process.argv.includes('--allow-incomplete');
const digest = data => createHash('sha256').update(data).digest('hex');
async function json(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } }
const [tests, audit, environment, report, deployment] = await Promise.all([
  json('evidence/test-results.json'), json('audit/run-manifest.json'), json('evidence/environment.json'),
  json('evidence/report-manifest.json'), json('deployment/sepolia.json'),
]);
const qa = await json('evidence/report-qa.json');
const publicEvidence = await json('deployment/sepolia-public-evidence.json');
const sourceSha256 = digest(await readFile('contracts/CertificateRegistry.sol'));
const missing = [];
if (!tests || tests.passed !== 36 || tests.failed !== 0 || tests.tests.length !== 36) missing.push('All 36 tests must pass.');
if (!audit?.success || audit.sourceSha256 !== sourceSha256) missing.push('Successful Slither analysis must match the current source.');
if (!environment || environment.sourceSha256 !== sourceSha256 || environment.runs.some(r => r.exitCode !== 0)) missing.push('Successful build, test and demo evidence must match the current source.');
if (!report || report.sourceSha256 !== sourceSha256 || report.testsGeneratedAt !== tests?.generatedAt) missing.push('Report must use the current source and test evidence.');
if (!deployment || deployment.chainId !== 11155111 || !deployment.runtimeMatch || deployment.build.sourceSha256 !== sourceSha256) missing.push('Wallet-signed Sepolia deployment and matching runtime are required.');
if (deployment?.verification?.status !== 'verified') missing.push('Etherscan source verification is required.');
if (!publicEvidence?.workflowComplete || !publicEvidence.creationInputMatch || !publicEvidence.runtimeMatch || publicEvidence.address?.toLowerCase() !== deployment?.address?.toLowerCase()) missing.push('Public issuance, altered-file rejection and revocation evidence are required.');
if (!report?.publicDeploymentComplete) missing.push('Regenerate the report after public deployment and verification.');
const pdf = prepared ? 'report-prepared.pdf' : 'report.pdf';
try { const bytes = await readFile(pdf); if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error();
  if (!qa?.visualInspectionComplete || qa.pdfSha256 !== digest(bytes)) missing.push('Visual review must match the exact PDF being packaged.');
}
catch { missing.push(`${pdf} must be rendered and reviewed.`); }
await mkdir('submission', { recursive: true });
const readiness = { checkedAt: new Date().toISOString(), sourceSha256, readyForFinalSubmission: missing.length === 0,
  packageMode: prepared ? 'Prepared; incomplete public evidence' : 'Final', remainingItems: missing };
await writeFile('submission/readiness.json', JSON.stringify(readiness, null, 2) + '\n');
if (missing.length && !prepared) throw new Error(`Final packaging refused:\n- ${missing.join('\n- ')}\nUse --allow-incomplete only to create a clearly labelled Prepared archive.`);
const basename = `21208162_Liao_Chuyue_CSIT5760_${prepared ? 'Prepared' : 'FinalProject'}`;
const zip = new AdmZip();
const manifest = [];
const files = ['README.md', 'THIRD_PARTY_NOTICES.md', 'package.json', 'package-lock.json', 'hardhat.config.ts',
  'tsconfig.json', '.env.example', '.gitignore', '.gitattributes', pdf,
  // Include only the scripts needed by the documented build, test, audit and deployment workflows.
  'scripts/collect-evidence.mjs', 'scripts/collect-public-evidence.mjs', 'scripts/demo.ts',
  'scripts/deploy.mjs', 'scripts/export-build.mjs', 'scripts/hash-file.mjs',
  'scripts/package-submission.mjs', 'scripts/run-audit.py', 'scripts/setup-audit.ps1',
  'scripts/verify-deployment.mjs', 'scripts/wallet-server.mjs',
  // One deployment record, complete public workflow evidence and exact verification input.
  'deployment/CertificateRegistry.abi.json', 'deployment/ETHERSCAN_VERIFICATION.txt',
  'deployment/etherscan-verification-evidence.json', 'deployment/sepolia-interactions.json',
  'deployment/sepolia-public-evidence.json', 'deployment/sepolia.json', 'deployment/standard-input.json',
  // Retain reproducible results and the metadata used by this packager's readiness checks.
  'evidence/build-manifest.json', 'evidence/compilation.txt', 'evidence/demo.txt',
  'evidence/environment.json', 'evidence/local-demo.json', 'evidence/report-manifest.json',
  'evidence/report-qa.json', 'evidence/test-cases.csv', 'evidence/test-results.json',
  'evidence/tests.txt', 'evidence/typecheck.txt'];
// Word copies, embedded-figure exports, study notes, cache-repair utilities and preparation checks
// remain in the working repository but are not final coursework deliverables.
const directories = ['contracts', 'tests', 'web', 'examples', 'audit'];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.posix.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symlink excluded: ${file}`);
    if (entry.isDirectory()) await walk(file); else files.push(file);
  }
}
for (const directory of directories) await walk(directory);
for (const file of [...new Set(files)].sort()) {
  if (/(^|\/)(node_modules|\.tools|\.git|__pycache__)(\/|$)/.test(file) || /\.(pem|key|pyc)$/i.test(file) || (path.basename(file).startsWith('.env') && file !== '.env.example')) throw new Error(`Forbidden package path: ${file}`);
  const data = await readFile(file);
  if (!/\.(pdf|docx|png)$/i.test(file) && /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(data.toString())) throw new Error(`Private key marker in ${file}`);
  zip.addFile(`${basename}/${file}`, data);
  manifest.push({ file, bytes: data.length, sha256: digest(data) });
}
zip.addFile(`${basename}/SUBMISSION_STATUS.json`, Buffer.from(JSON.stringify(readiness, null, 2) + '\n'));
zip.addFile(`${basename}/FILE_MANIFEST.json`, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
const output = path.join('submission', `${basename}.zip`);
zip.writeZip(output);
// Read back the archive and check every stored file against its input digest.
const check = new AdmZip(output);
for (const item of manifest) {
  if (digest(check.readFile(`${basename}/${item.file}`)) !== item.sha256) throw new Error(`Archive integrity failure: ${item.file}`);
}
console.log(`${output}\n${manifest.length} files; archive read-back integrity passed.`);
console.log(JSON.stringify(readiness, null, 2));
