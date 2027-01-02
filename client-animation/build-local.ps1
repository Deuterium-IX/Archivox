param([Parameter(Mandatory)][string]$Client)
& "$PSScriptRoot/../scripts/build-mod.ps1" -Module 'client-animation' -Installation $Client
