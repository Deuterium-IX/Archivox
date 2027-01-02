#Requires -Version 7.2
param([string]$Wish,[switch]$Test,[string]$Reference,[switch]$Cathedral,[switch]$Blender,[switch]$Votive)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$env:JAVA_HOME=(Resolve-Path "$root/jdk21.0.13_1").Path
$env:ARCHIVOX_CODEX=(Get-Command codex).Source
$node=(Resolve-Path "$root/ax-tools/node.exe").Path
if (!(Test-Path "$root/dx-studio/server.properties")) {throw 'Prepare the isolated dx-studio copy first.'}
if (Get-NetTCPConnection -State Listen -LocalPort 25590,18778 -ErrorAction SilentlyContinue) {throw 'Studio port already in use'}
if ($Votive) {$Cathedral=$true}
if ($Blender -and !$Cathedral) {throw 'The automatic Blender rig requires -Cathedral or -Votive.'}
if ($Cathedral) {
    $gallery=Join-Path "$root/gallery" (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
    Write-Host "Gallery $gallery"
    $env:ARCHIVOX_GALLERY=$gallery
}
if ($Reference) {$env:ARCHIVOX_REFERENCE=(Resolve-Path -LiteralPath $Reference).Path}
else {Remove-Item Env:ARCHIVOX_REFERENCE -ErrorAction SilentlyContinue}
if (!$Test -and !$Wish) {$Wish=Read-Host '描述建筑愿望，回车使用默认设计'}
Push-Location "$PSScriptRoot/.."
try {
    $clientPid=& "$PSScriptRoot/launch-local.ps1"
    Write-Host "AxCamera $clientPid"
    try {
        $env:ARCHIVOX_STUDIO_WISH=$Wish
        $env:ARCHIVOX_STUDIO_KEEP=if ($Test) {'0'} else {'1'}
        if ($Votive) {& $node packages/live-agent/studio.mjs --votive}
        elseif ($Cathedral) {& $node packages/live-agent/studio.mjs --cathedral}
        else {& $node packages/live-agent/studio.mjs}
        if ($LASTEXITCODE) {throw 'Camera session failed. Check the studio log.'}
    } finally {
        if (Get-Process -Id $clientPid -ErrorAction SilentlyContinue) {
            & $node --input-type=module -e "import{camera}from './packages/live-agent/camera.mjs';await camera('../dx-client/archivox-camera','stop',{},10000)"
        }
    }
    if ($Blender) {
        $presetArgs=@()
        if ($Votive) {$presetArgs=@('--mods',"$root/Deuterium IX/.minecraft/mods",'--preset','cathedral2')}
        & "$root/ax-tools/blender-4.5.3-windows-x64/blender.exe" -b --factory-startup -t 6 --python-exit-code 1 -P "$root/Archivox/blender/render.py" -- --jar "$root/Deuterium IX/.minecraft/versions/DeuteriumIX-Dev/DeuteriumIX-Dev.jar" @presetArgs --input "$gallery/site.json" --out "$gallery/render" --size 2560 --samples 24 --save --views cover nave front dusk altar loft
        if ($LASTEXITCODE) {throw 'Blender render failed.'}
    }
} finally {Pop-Location}
