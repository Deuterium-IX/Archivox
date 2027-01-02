# Windows local build. Compile only the selected side against its own NeoForge libraries.
param(
    [Parameter(Mandatory)][ValidateSet('server-bridge','client-animation','client-camera')][string]$Module,
    [Parameter(Mandatory)][string]$Installation
)
$ErrorActionPreference = 'Stop'
if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath "$env:JAVA_HOME/bin/javac.exe")) {
    throw 'Set JAVA_HOME to your JDK 21 directory.'
}
$project = (Resolve-Path -LiteralPath "$PSScriptRoot/../$Module").Path
$side = if ($Module -eq 'server-bridge') { 'server' } else { 'client' }
$jarName = @{
    'server-bridge' = 'archivox-bridge-0.4.0.jar'
    'client-animation' = 'archivox-animation-0.1.0.jar'
    'client-camera' = 'archivox-camera-0.5.0.jar'
}[$Module]
$lib = (Resolve-Path -LiteralPath (Join-Path $Installation 'libraries')).Path
$neo = Join-Path $lib "net/neoforged/neoforge/21.1.248/neoforge-21.1.248-$side.jar"
if (!(Test-Path -LiteralPath $neo)) { throw "Expected an installed NeoForge 21.1.248 $side at $Installation" }
$exclude = if ($side -eq 'server') { 'slim.jar|gson-2.8|^client-|^neoforge-.*-client|^server-1.21.1.jar' }
           else { '^client-1.21.1-.*-(extra|slim)\.jar|^neoforge-.*-server|^server-1.21.1.jar|gson-2.8' }
$deps = Get-ChildItem -LiteralPath $lib -Filter '*.jar' -File -Recurse |
    Where-Object Name -NotMatch $exclude | Sort-Object { $_.FullName -ne $neo }
$cp = ($deps.FullName -join ';').Replace('\','/')
$build = Join-Path $project 'build'
$dest = Join-Path $build 'libs'
$classes = Join-Path $build ('local/' + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $classes,$dest | Out-Null
$argsFile = Join-Path $build 'compile.args'
[IO.File]::WriteAllText($argsFile, '-proc:none -encoding UTF-8 -classpath "' + $cp + '"')
$sourceDirs = @("$project/src/main/java")
if ($Module -ne 'client-camera') { $sourceDirs += "$project/../animation-protocol/src/main/java" }
$sources = Get-ChildItem -LiteralPath $sourceDirs -Filter '*.java' -Recurse
& "$env:JAVA_HOME/bin/javac.exe" "@$argsFile" --release 21 -d $classes $sources.FullName
if ($LASTEXITCODE) { throw 'javac failed' }
$jar = Join-Path $dest $jarName
& "$env:JAVA_HOME/bin/jar.exe" cf $jar -C $classes . -C "$project/src/main/resources" .
if ($LASTEXITCODE) { throw 'jar failed' }
Get-FileHash -LiteralPath $jar
