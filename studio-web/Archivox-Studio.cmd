@echo off
setlocal
cd /d "%~dp0"
set "NODE=node"
if exist "..\..\ax-tools\node.exe" set "NODE=..\..\ax-tools\node.exe"
"%NODE%" original.mjs %*
if errorlevel 1 pause
