import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import solc from 'solc';

export const artifactPath = 'artifacts/contracts/CertificateRegistry.sol/CertificateRegistry.json';
export async function exportBuild() {
  const artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
  let sourceName = artifact.inputSourceName || artifact.sourceName;
  const sources = {};
  async function visit(name) {
    if (sources[name]) return;
    const file = name.startsWith('@') ? path.join('node_modules', name) : name;
    const content = await readFile(file, 'utf8'); sources[name] = { content };
    for (const match of content.matchAll(/import\s+(?:[^;]*?from\s+)?["']([^"']+)["']\s*;/g)) {
      const dependency = match[1].startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(name), match[1])) : match[1];
      await visit(dependency);
    }
  }
  await visit('contracts/CertificateRegistry.sol');
  let input = { language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'], '': ['ast'] } } } };
  // Prefer the exact compiler input emitted by Hardhat to preserve metadata settings.
  try {
    for (const name of await readdir('artifacts/build-info')) {
      if (!name.endsWith('.json')) continue;
      const info = JSON.parse(await readFile(`artifacts/build-info/${name}`, 'utf8'));
      const candidate = info.input || (info.language === 'Solidity' ? info : null);
      if (candidate?.sources?.[sourceName]) { input = candidate; break; }
    }
  } catch { /* The standalone compiler comparison below remains mandatory. */ }
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors || []).filter(e => e.severity === 'error');
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join('\n'));
  if (!input.sources[sourceName] && input.sources['contracts/CertificateRegistry.sol']) sourceName = 'contracts/CertificateRegistry.sol';
  const compiled = output.contracts[sourceName].CertificateRegistry;
  if (`0x${compiled.evm.bytecode.object}` !== artifact.bytecode) throw new Error('Standard JSON does not reproduce Hardhat creation bytecode.');
  await mkdir('deployment', { recursive: true }); await mkdir('evidence', { recursive: true });
  await writeFile('deployment/standard-input.json', JSON.stringify(input, null, 2) + '\n');
  await writeFile('deployment/compiler-metadata.json', compiled.metadata + '\n');
  await writeFile('deployment/CertificateRegistry.abi.json', JSON.stringify(artifact.abi, null, 2) + '\n');
  const manifest = { generatedAt: new Date().toISOString(), compiler: solc.version(), optimizer: input.settings.optimizer,
    evmVersion: input.settings.evmVersion, source: 'contracts/CertificateRegistry.sol', fullyQualifiedName: `${sourceName}:CertificateRegistry`,
    sourceSha256: createHash('sha256').update(await readFile('contracts/CertificateRegistry.sol')).digest('hex'),
    creationBytecodeSha256: createHash('sha256').update(artifact.bytecode).digest('hex'),
    creationBytes: (artifact.bytecode.length - 2) / 2, runtimeBytes: (artifact.deployedBytecode.length - 2) / 2,
    standardJsonReproducesArtifact: true, dependency: '@openzeppelin/contracts@5.4.0' };
  await writeFile('evidence/build-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('/export-build.mjs')) console.log(JSON.stringify(await exportBuild(), null, 2));
