#Requires -Version 7.2
# Reuse only an existing, EULA-approved local test server installation.
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../..").Path
$src="$root/dx-server"
$target="$root/dx-studio"
if (Test-Path -LiteralPath $target) {throw 'Existing studio retained. Use run-studio.ps1.'}
if (!(Select-String -LiteralPath "$src/eula.txt" -Pattern '^eula=true$' -Quiet)) {throw 'Requires accepted EULA on dx-server.'}
New-Item -Type Directory -Path $target,"$target/mods"|Out-Null
foreach ($folder in 'config','defaultconfigs','kubejs','libraries','moonlight-global-datapacks','tacz','vettura','ldlib2','local.hosts','eula.txt'){
    Copy-Item -LiteralPath "$src/$folder" -Destination $target -Recurse
}
$clientOnly=(Get-ChildItem -LiteralPath "$src/disabled" -Filter '*.jar').Name
Get-ChildItem -LiteralPath "$root/Deuterium IX/.minecraft/mods" -Filter '*.jar' |
    Where-Object {$_.Name -notin $clientOnly} | Copy-Item -Destination "$target/mods"
Copy-Item -LiteralPath "$src/mods/archivox-bridge-0.4.0.jar" -Destination "$target/mods"
@'
server-ip=127.0.0.1
server-port=25590
online-mode=false
enforce-secure-profile=false
max-players=1
allow-flight=true
gamemode=spectator
force-gamemode=true
spawn-protection=0
level-type=minecraft\:flat
generate-structures=false
difficulty=peaceful
view-distance=11
simulation-distance=4
enable-query=false
enable-rcon=false
'@ | Set-Content -LiteralPath "$target/server.properties" -Encoding ascii
