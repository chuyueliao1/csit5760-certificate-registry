"""Recover interrupted official npm downloads; every tarball is integrity checked."""
from pathlib import Path
import requests, hashlib, base64, subprocess, json, time

root = Path(__file__).resolve().parents[1]
target = root / '.tools' / 'npm-tarballs'
target.mkdir(parents=True, exist_ok=True)
packages = [('@nomicfoundation/edr', '0.12.0-next.4'),
            ('@nomicfoundation/edr-win32-x64-msvc', '0.12.0-next.4'),
            ('@sinclair/typebox', '0.34.52'), ('chalk', '5.6.2'), ('@sentry/core', '9.47.2')]
records = []
for name, version in packages:
    response = requests.get(f'https://registry.npmjs.org/{name}/{version}', timeout=60)
    response.raise_for_status()
    dist = response.json()['dist']
    archive = target / (name.replace('@', '').replace('/', '-') + '-' + version + '.tgz')
    for attempt in range(3):
        try:
            data = archive.read_bytes() if archive.exists() else requests.get(dist['tarball'], timeout=180).content
            algorithm, encoded = dist['integrity'].split('-', 1)
            actual = base64.b64encode(hashlib.new(algorithm, data).digest()).decode()
            if actual != encoded: raise ValueError(f'Integrity mismatch for {name}')
            archive.write_bytes(data)
            command = ['npm.cmd', 'cache', 'add', str(archive), '--ignore-scripts', '--loglevel=error']
            result = subprocess.run(command, shell=True, cwd=root, capture_output=True, text=True, timeout=120)
            if result.returncode: raise RuntimeError(result.stderr)
            records.append({'package': f'{name}@{version}', 'bytes': len(data), 'integrity': dist['integrity'], 'checked': True})
            print(f'{name}@{version}: verified and cached ({len(data)} bytes)', flush=True)
            break
        except Exception:
            if attempt == 2: raise
            time.sleep(2)
(target / 'integrity-checks.json').write_text(json.dumps(records, indent=2), encoding='utf-8')
