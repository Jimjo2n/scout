param(
  [Parameter(Mandatory)][string]$DesktopExe,
  [Parameter(Mandatory)][string]$PluginDirectory,
  [Parameter(Mandatory)][string]$OutFile
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$fx = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$resources = @{
  desktop = $DesktopExe
  logo = "$PSScriptRoot\logo.png"
  manifest = "$PluginDirectory\Scout.addin"
  license = "$root\LICENSE"
  fontlicense = "$root\licenses\Archivo-OFL.txt"
  font = "$root\src\assets\archivo.ttf"
}
foreach ($year in 2024,2025,2026) {
  $resources["addin$year"] = "$PluginDirectory\$year\Scout.Revit.dll"
  $resources["json$year"] = "$PluginDirectory\$year\Newtonsoft.Json.dll"
}
$options = @('/nologo','/target:winexe','/optimize+','/platform:x64','/codepage:65001',"/out:$OutFile",
  "/win32icon:$root\src-tauri\icons\icon.ico","/win32manifest:$PSScriptRoot\Setup.manifest",
  '/reference:System.Xaml.dll','/reference:Microsoft.CSharp.dll')
foreach ($name in 'PresentationCore','PresentationFramework','WindowsBase') {
  $options += "/reference:$fx\WPF\$name.dll"
}
foreach ($entry in $resources.GetEnumerator()) {
  $options += "/resource:$($entry.Value),$($entry.Key)"
}
& "$fx\csc.exe" @options "$PSScriptRoot\Setup.cs"
if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }
