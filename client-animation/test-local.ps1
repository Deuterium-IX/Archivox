# Test the last local build without touching a Minecraft instance.
$ErrorActionPreference = 'Stop'
$build = Join-Path $PSScriptRoot 'build'
$jar = (Resolve-Path (Join-Path $build 'libs/archivox-animation-0.1.0.jar')).Path
$classes = Join-Path $build 'test-local'
New-Item -ItemType Directory -Force -Path $classes | Out-Null
$cp = (Get-Content -LiteralPath (Join-Path $build 'compile.args') -Raw).Split('"')[1]
$argsFile = Join-Path $classes 'test.args'
[IO.File]::WriteAllText($argsFile, '-classpath "' + "$classes;$jar;$cp".Replace('\','/') + '"')
& "$env:JAVA_HOME/bin/javac.exe" "@$argsFile" -proc:none -d $classes "$PSScriptRoot/src/test/java/AnimationJarTest.java"
if ($LASTEXITCODE) { throw 'javac failed' }
Push-Location $classes
try {
    & "$env:JAVA_HOME/bin/java.exe" -ea "@$argsFile" AnimationJarTest
    if ($LASTEXITCODE) { throw 'Animation jar tests failed' }
} finally { Pop-Location }
