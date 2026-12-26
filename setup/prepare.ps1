# From a fresh clone, run with PowerShell 7. This installs dependencies only.
# Use an empty parent folder with enough free space on the selected drive.
[CmdletBinding()]
param()
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $repo
$vendor = Join-Path $root 'vendor'
if (Test-Path -LiteralPath $vendor) {
    throw 'A sibling vendor directory already exists. Use a fresh parent or configure the existing installation as described in SETUP.md.'
}
$harness = Join-Path $vendor 'spark-ace-harness'
$python = Join-Path $vendor 'python'
$cache = Join-Path $vendor 'cache'
$assets = Get-Content -LiteralPath (Join-Path $repo 'lib/assets.json') -Raw | ConvertFrom-Json
foreach ($tool in @('git', 'node', 'npm.cmd', 'py')) {
    if (-not (Get-Command -Name $tool -ErrorAction SilentlyContinue)) { throw "Missing dependency $tool" }
}
$nodeVersion = node -p 'process.versions.node'
if ([version]$nodeVersion -lt [version]'24.11.0') { throw 'Use Node.js 24.11 or later.' }
py -3.14 -I -B -c "import sys; assert sys.version_info[:2] == (3, 14)"
if ($LASTEXITCODE -ne 0) { throw 'Use a local Python 3.14 installation.' }
New-Item -ItemType Directory -Path $vendor | Out-Null
$before = @{}
foreach ($name in @('TEMP','TMP','TMPDIR','PIP_CACHE_DIR','NPM_CONFIG_CACHE','XDG_CACHE_HOME','GIT_TERMINAL_PROMPT','PIP_DISABLE_PIP_VERSION_CHECK')) {
    $before[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
}
try {
    foreach ($name in @('TEMP','TMP','TMPDIR','PIP_CACHE_DIR','NPM_CONFIG_CACHE','XDG_CACHE_HOME')) {
        $sub = Join-Path $cache $name
        New-Item -ItemType Directory -Path $sub -Force | Out-Null
        [Environment]::SetEnvironmentVariable($name,$sub,'Process')
    }
    $env:GIT_TERMINAL_PROMPT='0'
    $env:PIP_DISABLE_PIP_VERSION_CHECK='1'
    git init -q $harness
    if ($LASTEXITCODE -ne 0) { throw 'Cannot initialize the Harness checkout.' }
    git -C $harness config --local core.autocrlf false
    if ($LASTEXITCODE -ne 0) { throw 'Cannot set local checkout format.' }
    git -C $harness fetch --depth=1 --no-tags https://github.com/XHToken/spark-ace-harness.git $assets.harness.revision
    if ($LASTEXITCODE -ne 0) { throw 'Cannot fetch the pinned Harness revision.' }
    git -C $harness checkout -q --detach FETCH_HEAD
    if ($LASTEXITCODE -ne 0 -or (git -C $harness rev-parse HEAD) -ne $assets.harness.revision) { throw 'Harness checkout differs.' }
    foreach ($name in @('package.json','package-lock.json')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination (Join-Path $vendor $name)
    }
    npm.cmd ci --prefix $vendor --ignore-scripts --no-fund --no-audit --registry https://registry.npmjs.org
    if ($LASTEXITCODE -ne 0) { throw 'Node dependencies failed.' }
    py -3.14 -I -B -m venv $python
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create the isolated Python runtime.' }
    $exe = Join-Path $python 'Scripts/python.exe'
    & $exe -I -B -m pip install --index-url https://pypi.org/simple --only-binary=:all: -r (Join-Path $PSScriptRoot 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Python dependencies failed.' }
    Write-Output 'Ready to verify bundled examples. No model weights were downloaded.'
}
finally {
    foreach ($name in $before.Keys) { [Environment]::SetEnvironmentVariable($name,$before[$name],'Process') }
}
