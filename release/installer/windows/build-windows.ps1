# Construit dist\Mia-Outils-Windows.exe (Inno Setup 6, installé par Chocolatey s'il manque).
# Usage : powershell -ExecutionPolicy Bypass -File release\installer\windows\build-windows.ps1
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\..')
$version = (Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json).version
$iscc = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'
if (-not (Test-Path $iscc)) {
  choco install innosetup -y --no-progress | Out-Host
  if (-not (Test-Path $iscc)) { throw "Inno Setup introuvable ($iscc)." }
}
New-Item -ItemType Directory -Force -Path (Join-Path $root 'dist') | Out-Null
& $iscc /Qp "/DMyVersion=$version" (Join-Path $PSScriptRoot 'mia-outils.iss')
if ($LASTEXITCODE -ne 0) { throw "ISCC a échoué ($LASTEXITCODE)." }
Write-Host "Construit : dist\Mia-Outils-Windows.exe ($version)"
