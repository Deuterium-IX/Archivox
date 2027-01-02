@echo off
cd /d "%~dp0.."
set ARCHIVOX_STUDIO_PORT=18780
if exist "..\ax-tools\node.exe" (
  "..\ax-tools\node.exe" studio-web/server.mjs
) else (
  node studio-web/server.mjs
)
pause
