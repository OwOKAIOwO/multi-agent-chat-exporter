param(
    [switch]$Codex,
    [switch]$Float,
    [switch]$CliOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoUrl = 'https://github.com/OwOKAIOwO/multi-agent-chat-exporter.git'
$installDir = if ($env:MACE_INSTALL_DIR -and $env:MACE_INSTALL_DIR.Trim()) {
    $env:MACE_INSTALL_DIR.Trim()
} else {
    Join-Path $HOME 'multi-agent-chat-exporter'
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'git is required. Install Git first.'
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js >= 22.15.0 is required.'
}
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw 'npm is required.'
}

$nodeCheck = & node -e 'const [maj,min]=process.versions.node.split(".").map(Number); if (maj < 22 || (maj === 22 && min < 15)) { process.exit(1); }'
if ($LASTEXITCODE -ne 0) {
    $ver = (& node -v)
    throw "Node.js >= 22.15.0 is required (found $ver)."
}

if (Test-Path -LiteralPath (Join-Path $installDir '.git')) {
    Write-Host "Updating $installDir..."
    & git -C $installDir pull --ff-only
    if ($LASTEXITCODE -ne 0) { throw 'git pull --ff-only failed.' }
} elseif (Test-Path -LiteralPath $installDir) {
    throw "$installDir already exists and is not a git repo. Set MACE_INSTALL_DIR to another path."
} else {
    Write-Host "Cloning $repoUrl into $installDir..."
    & git clone --depth 1 $repoUrl $installDir
    if ($LASTEXITCODE -ne 0) { throw 'git clone failed.' }
}

Push-Location $installDir
try {
    & npm install
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
    & npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build failed.' }

    if ($CliOnly) {
        Write-Host "Done. Run CLI with: node `"$installDir\dist\cli.js`" --help"
        return
    }

    $explicit = $Codex -or $Float
    $wantCodex = [bool]$Codex
    $wantFloat = [bool]$Float

    if (-not $explicit) {
        $wantFloat = $true
        $hasCodex = [bool](Get-Command codex -ErrorAction SilentlyContinue)
        if (-not $hasCodex -and $env:LOCALAPPDATA) {
            $binRoot = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
            if (Test-Path -LiteralPath $binRoot) {
                $found = Get-ChildItem -LiteralPath $binRoot -Filter 'codex.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($found) { $hasCodex = $true }
            }
        }
        $wantCodex = $hasCodex
    }

    if ($wantCodex) {
        & npm run install:codex
        if ($LASTEXITCODE -ne 0) { throw 'npm run install:codex failed.' }
    }
    if ($wantFloat) {
        & npm run install:float
        if ($LASTEXITCODE -ne 0) { throw 'npm run install:float failed.' }
    }

    Write-Host "Installed to $installDir"
    Write-Host "CLI: node `"$installDir\dist\cli.js`" --help"
    Write-Host "UI:  npm --prefix `"$installDir`" run ui"
} finally {
    Pop-Location
}
