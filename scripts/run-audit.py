from pathlib import Path
import subprocess, json, hashlib, sys
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1]
out = root / 'audit'
out.mkdir(exist_ok=True)
executable = root / '.tools' / 'audit-venv' / 'Scripts' / 'slither.exe'
compiler = root / '.tools' / 'solc-0.8.28.exe'
command = [str(executable), 'contracts/CertificateRegistry.sol', '--compile-force-framework', 'solc',
           '--solc', str(compiler), '--solc-remaps', '@openzeppelin/=node_modules/@openzeppelin/',
           '--solc-args', '--optimize --optimize-runs 200 --evm-version cancun',
           '--filter-paths', 'node_modules', '--exclude-dependencies', '--json', 'audit/slither.json']
# Slither refuses to replace an existing JSON result; only remove its own prior output.
result_file = out / 'slither.json'
if result_file.exists(): result_file.unlink()
result = subprocess.run(command, cwd=root, capture_output=True, text=True, encoding='utf-8', errors='replace')
(out / 'slither-output.txt').write_text(result.stdout + result.stderr, encoding='utf-8')
version = subprocess.run([str(executable), '--version'], capture_output=True, text=True).stdout.strip()
manifest = {'generatedAt': datetime.now(timezone.utc).isoformat(), 'tool': 'Slither', 'version': version,
            'command': command, 'exitCode': result.returncode,
            'sourceSha256': hashlib.sha256((root/'contracts/CertificateRegistry.sol').read_bytes()).hexdigest(),
            'compilerSha256': hashlib.sha256(compiler.read_bytes()).hexdigest()}
if result_file.exists():
    report = json.loads(result_file.read_text(encoding='utf-8'))
    manifest['success'] = report.get('success')
    manifest['findings'] = [{'check': d['check'], 'impact': d['impact'], 'confidence': d['confidence'],
                             'description': d['description']} for d in report.get('results', {}).get('detectors', [])]
(out / 'run-manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
print(json.dumps(manifest, indent=2))
if not manifest.get('success'): sys.exit(1)
