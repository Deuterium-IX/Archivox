#Requires -Version 7.2
param([string]$Wish,[switch]$Test)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$env:JAVA_HOME=(Resolve-Path "$root/jdk21.0.13_1").Path
$env:ARCHIVOX_CODEX=(Get-Command codex).Source
$node=(Resolve-Path "$root/ax-tools/node.exe").Path
if (!(Test-Path "$root/dx-studio/server.properties")) {throw 'Prepare the isolated dx-studio copy first.'}
if (Get-NetTCPConnection -State Listen -LocalPort 25590,18778 -ErrorAction SilentlyContinue) {throw 'Studio port already in use'}
if (!$Test -and !$Wish) {$Wish=Read-Host '描述地形和建筑愿望，回车使用示例茶室'}
Push-Location "$PSScriptRoot/.."
try {
    $clientPid=& "$PSScriptRoot/launch-local.ps1"
    Write-Host "AxCamera $clientPid"
    try {
        $env:ARCHIVOX_STUDIO_WISH=$Wish
        $env:ARCHIVOX_STUDIO_KEEP=if ($Test) {'0'} else {'1'}
        & $node packages/live-agent/studio.mjs
        if ($LASTEXITCODE) {throw 'Camera session failed. Check the studio log.'}
    } finally {
        if (Get-Process -Id $clientPid -ErrorAction SilentlyContinue) {
            & $node --input-type=module -e "import{camera}from './packages/live-agent/camera.mjs';await camera('../dx-client/archivox-camera','stop',{},10000)"
        }
    }
} finally {Pop-Location}
