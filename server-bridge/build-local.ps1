param([Parameter(Mandatory)][string]$Server)
& "$PSScriptRoot/../scripts/build-mod.ps1" -Module 'server-bridge' -Installation $Server
