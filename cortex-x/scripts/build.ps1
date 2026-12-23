$ErrorActionPreference="Stop"
$project=Split-Path $PSScriptRoot -Parent
$app=Join-Path $env:LOCALAPPDATA 'CORTEX-X'
$env:PATH="$app\node;$env:PATH"
$env:npm_config_cache="$app\npm-cache"
Push-Location -LiteralPath $app
try {
Copy-Item "$project\package*.json" .
if (!(Test-Path node_modules) -or ($args -contains '--install')) {
    npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE) {throw 'Install failed'}
}
foreach($dir in 'frontend','robotics') {
    Copy-Item -LiteralPath "$project\$dir" -Destination $app -Recurse -Force
}
& '.\node_modules\.bin\tsc.cmd' -p frontend --noEmit
if ($LASTEXITCODE) {throw 'Type check failed'}
& '.\node_modules\.bin\vite.cmd' build frontend --outDir "$app\bundle" --emptyOutDir
if ($LASTEXITCODE) {throw 'Build failed'}
if (!(Test-Path "$project\dist")) { New-Item -ItemType Directory "$project\dist" | Out-Null }
Copy-Item "$app\bundle\*" "$project\dist" -Recurse -Force
} finally {
    Pop-Location
}

