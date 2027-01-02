# Build a matched pair for operators. No third-party files, game data or credentials.
param(
    [Parameter(Mandatory)][string]$Server,
    [Parameter(Mandatory)][string]$Client
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/..").Path
$artifacts = @{
    server = & "$root/server-bridge/build-local.ps1" -Server $Server
    client = & "$root/client-animation/build-local.ps1" -Client $Client
}
& "$root/client-animation/test-local.ps1"
$stage = Join-Path $root ('dist/neoforge-' + [guid]::NewGuid())
$checksums = foreach ($side in 'client','server') {
    $file = $artifacts[$side]
    $dir = Join-Path $stage "$side/mods"
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    Copy-Item -LiteralPath $file.Path -Destination $dir
    $file.Hash + '  ' + $side + '/mods/' + (Split-Path -Leaf $file.Path)
}
$checksums | Set-Content "$stage/SHA256SUMS.txt" -Encoding ascii
Copy-Item -LiteralPath "$root/LICENSE","$root/README.md" -Destination $stage
$zip = Join-Path $root 'dist/Archivox-Deuterium-1.21.1.zip'
Compress-Archive -Path "$stage/*" -DestinationPath $zip -Force
Get-FileHash -LiteralPath $zip
