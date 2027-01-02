# Build only the renderer and shared protocol. No game or modpack assets are included.
param([Parameter(Mandatory)][string]$Client)
$ErrorActionPreference = 'Stop'
$lib = (Resolve-Path -LiteralPath (Join-Path $Client 'libraries')).Path
$neo = Join-Path $lib 'net/neoforged/neoforge/21.1.248/neoforge-21.1.248-client.jar'
if (!(Test-Path -LiteralPath $neo)) { throw 'Expected an installed NeoForge 21.1.248 client' }
$deps = Get-ChildItem -LiteralPath $lib -Filter '*.jar' -File -Recurse |
    Where-Object Name -NotMatch '^client-1.21.1-.*-(extra|slim)\.jar|^neoforge-.*-server|^server-1.21.1.jar|gson-2.8' |
    Sort-Object { $_.Name -notlike 'neoforge-*-client.jar' }
$cp = ($deps.FullName -join ';').Replace('\','/')
$build = Join-Path $PSScriptRoot 'build'
$classes = Join-Path $build ('local/' + [guid]::NewGuid())
$dest = Join-Path $build 'libs'
New-Item -ItemType Directory -Force -Path $classes,$dest | Out-Null
$argsFile = Join-Path $build 'compile.args'
[IO.File]::WriteAllText($argsFile, '-proc:none -encoding UTF-8 -classpath "' + $cp + '"')
$sources = Get-ChildItem "$PSScriptRoot/src/main/java","$PSScriptRoot/../animation-protocol/src/main/java" -Filter '*.java' -Recurse
& "$env:JAVA_HOME/bin/javac.exe" "@$argsFile" -d $classes $sources.FullName
if ($LASTEXITCODE) { throw 'javac failed' }
$jar = Join-Path $dest 'archivox-animation-0.1.0.jar'
& "$env:JAVA_HOME/bin/jar.exe" cf $jar -C $classes . -C "$PSScriptRoot/src/main/resources" .
if ($LASTEXITCODE) { throw 'jar failed' }
Get-FileHash $jar
