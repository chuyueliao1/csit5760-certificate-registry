$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$toolsDir = Join-Path $projectRoot '.tools'
New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
$compilerList = Invoke-RestMethod -Uri 'https://binaries.soliditylang.org/windows-amd64/list.json'
$compilerName = $compilerList.releases.'0.8.28'
$compilerBuild = $compilerList.builds | Where-Object path -EQ $compilerName
$compilerFile = Join-Path $toolsDir 'solc-0.8.28.exe'
if (-not (Test-Path -LiteralPath $compilerFile)) {
    Invoke-WebRequest -Uri ('https://binaries.soliditylang.org/windows-amd64/' + $compilerName) -OutFile $compilerFile -UseBasicParsing
}
$expectedHash = $compilerBuild.sha256 -replace '^0x',''
if ((Get-FileHash -LiteralPath $compilerFile -Algorithm SHA256).Hash -ine $expectedHash) { throw 'Solidity compiler SHA256 mismatch' }
uv venv --python 'C:\Users\Catherine\Documents\VScode\.venv\Scripts\python.exe' '.tools/audit-venv'
if ($LASTEXITCODE -ne 0) { throw 'Audit virtual environment creation failed' }
uv pip install --python '.tools/audit-venv/Scripts/python.exe' 'slither-analyzer==0.11.3'
if ($LASTEXITCODE -ne 0) { throw 'Slither installation failed' }
Write-Output ('Verified native compiler SHA256: ' + $expectedHash)
