"""Optional Windows recovery when Node's compiler download is blocked."""
from pathlib import Path
import requests, hashlib, subprocess, json, shutil, sys

root = Path(__file__).resolve().parents[1]
if sys.platform != 'win32': raise SystemExit('This recovery helper is for the tested Windows environment only.')
result = subprocess.run(['node', '--input-type=module', '-e',
    "import { getCacheDir } from '@nomicfoundation/hardhat-utils/global-dir'; console.log(await getCacheDir());"],
    cwd=root, capture_output=True, text=True, check=True)
cache = Path(result.stdout.strip()) / 'compilers-v3'
records = []
for platform, local in [('windows-amd64', root/'.tools/solc-0.8.28.exe'), ('wasm', root/'node_modules/solc/soljson.js')]:
    response = requests.get(f'https://binaries.soliditylang.org/{platform}/list.json', timeout=60)
    response.raise_for_status(); index = response.json()
    name = index['releases']['0.8.28']; build = next(b for b in index['builds'] if b['path'] == name)
    expected = build['sha256'].removeprefix('0x')
    data = local.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        response = requests.get(f'https://binaries.soliditylang.org/{platform}/{name}', timeout=120)
        response.raise_for_status(); data = response.content
    if hashlib.sha256(data).hexdigest() != expected: raise ValueError('Compiler integrity mismatch')
    destination = cache/platform; destination.mkdir(parents=True, exist_ok=True)
    (destination/name).write_bytes(data)
    (destination/'list.json').write_text(json.dumps(index), encoding='utf-8')
    records.append({'platform': platform, 'version': '0.8.28', 'sha256': expected, 'verified': True})
    print(f'{platform}: verified official Solidity 0.8.28 cached', flush=True)
(root/'.tools/compiler-cache-checks.json').write_text(json.dumps(records, indent=2), encoding='utf-8')
