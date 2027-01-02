#Requires -Version 7.2
# Windows x64 / NeoForge 21.1.248. Invoke via pwsh -NoProfile -File.
# Run build-local.ps1 first. The only output on successful launch is the Java PID.
param(
    [string]$Pack = "$PSScriptRoot/../../Deuterium IX/.minecraft",
    [string]$Client = "$PSScriptRoot/../../dx-client",
    [string]$JavaHome = "$PSScriptRoot/../../jdk21.0.13_1",
    [switch]$PrepareOnly
)
$ErrorActionPreference = 'Stop'
$pack = (Resolve-Path -LiteralPath $Pack).Path
$client = [IO.Path]::GetFullPath($Client)
$java = (Resolve-Path -LiteralPath "$JavaHome/bin/java.exe").Path
if ($client -eq $pack -or $client.StartsWith($pack+'\',[StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose an isolated camera directory outside the installed game.'
}
$marker = "$client/.archivox-camera-profile"
if (!(Test-Path -LiteralPath $marker)) {
    if ((Test-Path -LiteralPath $client) -and (Get-ChildItem -LiteralPath $client -Force)) {
        throw 'Choose a new camera directory.'
    }
    New-Item -ItemType Directory -Force -Path $client | Out-Null
    Set-Content -LiteralPath $marker -Value 'preparing'
}
if ((Get-Content -Raw -LiteralPath $marker).Trim() -ne 'AxCamera') {
    foreach ($dir in 'mods','resourcepacks','tacz','vettura','kubejs','ldlib2','moonlight-global-datapacks','limitless_vehicle','defaultconfigs') {
        if (Test-Path -LiteralPath "$pack/$dir") {
            & robocopy "$pack/$dir" "$client/$dir" /E /XJ /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
            if ($LASTEXITCODE -ge 8) {throw "Copy failed for $dir"}
        }
    }
    New-Item -ItemType Directory -Force -Path "$client/config","$client/natives","$client/archivox-camera","$client/inactive" | Out-Null
    # The standalone studio has no Deuterium network chat service.
    Get-ChildItem -LiteralPath "$client/mods" -File -Filter 'deuterium-chat*.jar' |
        Move-Item -Destination "$client/inactive"
    foreach ($config in 'fml.toml','connector.json','modernfix-mixins.properties','neoforge-client.toml','tacz-client.toml','tacz-common.toml','tacz-pre.toml','sodium-mixins.properties') {
        if (Test-Path -LiteralPath "$pack/config/$config") {
            Copy-Item -LiteralPath "$pack/config/$config" -Destination "$client/config"
        }
    }
    Set-Content -LiteralPath "$client/config/deuterium-opening.properties" -Value @(
        'serverAddress=127.0.0.1:25590','windowMode=windowed','musicVolume=0.0'
    )
    Set-Content -LiteralPath "$client/config/borderlesswindow-client.toml" -Value 'enabled = false'
    $packs = Get-Content -LiteralPath "$pack/options.txt" | Where-Object {$_ -like 'resourcePacks:*'}
    Set-Content -LiteralPath "$client/options.txt" -Value @(
        'version:3955','fullscreen:false','lang:zh_cn','renderDistance:11','simulationDistance:5',
        'guiScale:2','maxFps:45','enableVsync:false','pauseOnLostFocus:false','soundCategory_master:0.0',
        'onboardAccessibility:false','tutorialStep:none','skipMultiplayerWarning:true','gamma:0.5',$packs
    )
    Set-Content -LiteralPath "$client/local.hosts" -Value "127.0.0.1 localhost $env:COMPUTERNAME"
    Set-Content -LiteralPath $marker -Value 'AxCamera'
}
$id = 'DeuteriumIX-Dev'
$profile = Get-Content -Raw -LiteralPath "$pack/versions/$id/$id.json" | ConvertFrom-Json
$libraries = "$pack/libraries"
$files = foreach ($dep in $profile.libraries) {
    if ($dep.rules -and !($dep.rules | Where-Object {$_.os.name -eq 'windows' -and $_.action -eq 'allow'})) {continue}
    if ($dep.name -match 'natives-windows-(arm64|x86)$|:linux-') {continue}
    (Resolve-Path -LiteralPath "$libraries/$($dep.downloads.artifact.path)").Path
}
$files += (Resolve-Path -LiteralPath "$pack/versions/$id/$id.jar").Path
$cp = ($files | Select-Object -Unique) -join ';'
$jvm = foreach ($arg in $profile.arguments.jvm) {
    if ($arg -is [string]) {
        $arg.Replace('${natives_directory}',"$client/natives").Replace('${classpath}',$cp).
            Replace('${launcher_name}','Archivox').Replace('${launcher_version}','1').
            Replace('${library_directory}',$libraries).Replace('${classpath_separator}',';').Replace('${version_name}',$id)
    }
}
$game = $profile.arguments.game | Where-Object {$_ -is [string]}
$fml = $game[[array]::IndexOf($game,'--fml.neoForgeVersion')..($game.Length-1)]
$arguments = @(
    '-Xms1G','-Xmx8G','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8','-Dstderr.encoding=UTF-8',
    '-Djdk.net.hosts.file=local.hosts','-Djava.net.useSystemProxies=false'
) + $jvm + @(
    $profile.mainClass,'--username','AxCamera','--version',$id,'--gameDir',$client,
    '--assetsDir',"$pack/assets",'--assetIndex',$profile.assetIndex.id,'--uuid','dfab83a9feec350396a9c9fa527c7f31',
    '--accessToken','0','--userType','legacy','--versionType','release','--width','960','--height','600'
) + $fml
$lines = foreach ($arg in $arguments) {
    if ($arg -match '["\r\n]') {throw 'Invalid profile argument'}
    '"' + $arg.Replace('\','/') + '"'
}
Set-Content -LiteralPath "$client/camera.args" -Value $lines -Encoding utf8NoBOM
if ($PrepareOnly) {return}
$camera = 'archivox-camera-0.5.0.jar'
if (!(Test-Path -LiteralPath "$PSScriptRoot/build/libs/$camera")) {
    throw 'Build the camera mod with client-camera/build-local.ps1 first.'
}
Copy-Item -LiteralPath "$PSScriptRoot/build/libs/$camera" -Destination "$client/mods/$camera" -Force
$animation = "$PSScriptRoot/../client-animation/build/libs/archivox-animation-0.1.0.jar"
if (!(Test-Path -LiteralPath $animation)) {
    throw 'Build the required animation mod with client-animation/build-local.ps1 first.'
}
Copy-Item -LiteralPath $animation -Destination "$client/mods/" -Force
# Never replay an acknowledged stop after a restart. A newly queued request is retained.
$request = "$client/archivox-camera/request.json"
$response = "$client/archivox-camera/response.json"
if ((Test-Path -LiteralPath $request) -and (Test-Path -LiteralPath $response)) {
    $last = Get-Content -LiteralPath $request -Raw | ConvertFrom-Json
    $reply = Get-Content -LiteralPath $response -Raw | ConvertFrom-Json
    if ($last.action -eq 'stop' -and $last.id -eq $reply.id) {
        Remove-Item -LiteralPath $request
    }
}
$env:ARCHIVOX_CAMERA = '1'
$env:ALSOFT_DRIVERS = 'null'
Remove-Item Env:ARCHIVOX_TOKEN -ErrorAction SilentlyContinue
$process = Start-Process -FilePath $java -WorkingDirectory $client -WindowStyle Hidden -ArgumentList '@camera.args' -RedirectStandardOutput "$client/camera.log" -RedirectStandardError "$client/camera.err" -PassThru
$process.Id
