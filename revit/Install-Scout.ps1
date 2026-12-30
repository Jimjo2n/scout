param([ValidateSet('2024','2025','2026')][string]$Year='2025')
$ErrorActionPreference='Stop'
if(Get-Process -Name Revit -ErrorAction SilentlyContinue){throw 'Close Revit before installing Scout.'}
$base=Join-Path $env:APPDATA "Autodesk/Revit/Addins/$Year"
$target=Join-Path $base 'Scout'
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item -LiteralPath "$PSScriptRoot/$Year/Scout.Revit.dll" -Destination $target
Copy-Item -LiteralPath "$PSScriptRoot/$Year/Newtonsoft.Json.dll" -Destination $target
Copy-Item -LiteralPath "$PSScriptRoot/Scout.addin" -Destination $base
Write-Output "Scout installed for Revit $Year. Open the Scout tab to link a test model."
