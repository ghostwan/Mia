# Installe l'hôte natif de Mia pour Chrome, Edge, Brave et Chromium sous Windows (équivalent de install.sh).
# Usage : powershell -ExecutionPolicy Bypass -File native\install.ps1 [identifiant-de-l-extension] [-Transcription]
#   identifiant     facultatif : par défaut celui de Mia (fixé par la « key » du manifeste), le même partout
#   -Transcription  installe aussi la transcription locale des réunions (Parakeet v3, Python 3.12 fourni par uv)
#   -Copilot <chemin>  CLI Copilot à utiliser (copilot.cmd, .exe ou script .js) ; sinon celle du PATH
#   -Node <chemin>     node.exe à utiliser ; sinon celui du PATH
#   -Claude <chemin>, -ClaudeAcp <chemin>  Claude Code et son adaptateur ACP installés par les outils de Mia
# Rien n'est écrit hors du profil de l'utilisateur
# (registre HKCU), aucun droit administrateur n'est demandé.
param(
  [Parameter(Position = 0)][string]$ExtId = 'miaaejifbjokdhceagmhfddbdpnogpop',
  [switch]$Transcription,
  [string]$Copilot = $env:MIA_COPILOT_PATH,
  [string]$Node = '',
  [string]$Claude = $env:MIA_CLAUDE_PATH,
  [string]$ClaudeAcp = $env:MIA_CLAUDE_ACP_PATH
)
# Erreurs des commandes PowerShell : fatales. Celles des programmes (node, npm, uv) : jugées sur leur code de
# sortie ; PowerShell 5 rendrait sinon fatal le moindre message sur leur sortie d'erreur.
$ErrorActionPreference = 'Continue'
$PSDefaultParameterValues = @{ '*:ErrorAction' = 'Stop' }
Set-StrictMode -Version 2

# Identifiant Firefox (mia@…) : le manifeste Firefox est toujours écrit ; Chrome garde celui de Mia.
if ($ExtId -like '*@*') { $ExtId = 'miaaejifbjokdhceagmhfddbdpnogpop' }
if ($ExtId -notmatch '^[a-p]{32}$') {
  Write-Host -ForegroundColor Red "Usage : install.ps1 [identifiant-de-l-extension] [-Transcription] (identifiant de 32 lettres ; par défaut celui de Mia)"
  exit 1
}
$Dir = $PSScriptRoot
function Fail([string]$t) { Write-Host $t -ForegroundColor Red; exit 1 }
function Find-Command([string]$name) {
  $c = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source } else { return '' }
}
if (-not $Node) { $Node = Find-Command 'node' }
if (-not $Node) { Fail 'Node.js (18 ou plus récent) est requis et introuvable dans le PATH.' }
if (-not $Copilot) { $Copilot = Find-Command 'copilot' }

# ---------- Transcription locale (facultative) ----------
$Venv = Join-Path $Dir '.venv'
$VenvPython = Join-Path $Venv 'Scripts\python.exe'
$AsrModel = if ($env:MIA_ASR_MODEL) { $env:MIA_ASR_MODEL } else { 'nemo-parakeet-tdt-0.6b-v3' }
if ($Transcription) {
  Write-Host "Installation de la transcription locale dans $Venv…"
  $uv = Find-Command 'uv'
  if (-not $uv) { Fail 'uv est requis pour la transcription locale : winget install astral-sh.uv (ou les outils de Mia), puis relancez ce script.' }
  # Python pris en charge par onnxruntime : 3.10 à 3.13. Un environnement créé avec un autre Python est recréé.
  if (Test-Path $VenvPython) {
    & $VenvPython -c 'import sys; sys.exit(not ((3, 10) <= sys.version_info[:2] <= (3, 13)))' 2>$null
    if ($LASTEXITCODE -ne 0) { Remove-Item -Recurse -Force $Venv }
  }
  # Python 3.12 fourni par uv, sans tenir compte d'un Python installé trop ancien ou trop récent.
  $env:UV_PYTHON_PREFERENCE = 'only-managed'
  & $uv venv --quiet --allow-existing --python 3.12 $Venv
  $code = $LASTEXITCODE
  Remove-Item Env:UV_PYTHON_PREFERENCE
  if ($code -ne 0) { Fail "uv venv a échoué ($code)." }
  $env:VIRTUAL_ENV = $Venv
  & $uv pip install --quiet 'onnx-asr[cpu,hub]'
  if ($LASTEXITCODE -ne 0) { Fail "Installation de onnx-asr impossible ($LASTEXITCODE)." }
  Remove-Item Env:VIRTUAL_ENV
  # Le modèle est téléchargé maintenant, avec le réseau du terminal : Mia n'aura plus besoin d'Internet pour transcrire.
  Write-Host "Téléchargement du modèle $AsrModel et du modèle de reconnaissance des voix (une seule fois, environ 700 Mo)…"
  $env:MIA_ASR_ONLINE = '1'
  & $VenvPython (Join-Path $Dir 'mia-transcribe.py') $AsrModel --download-only | Out-Null
  $code = $LASTEXITCODE
  Remove-Item Env:MIA_ASR_ONLINE
  if ($code -ne 0) { Fail 'Le modèle n''a pas pu être téléchargé (réseau ou proxy ?). Relancez ce script plus tard.' }
}
$Python = if (Test-Path $VenvPython) { $VenvPython } else { '' }

# ---------- Lanceur ----------
# Chrome lance l'hôte sans le PATH du terminal : les chemins absolus sont figés dans un .bat. Les dossiers du
# profil y sont écrits en %LOCALAPPDATA% / %USERPROFILE% : cmd.exe lit le .bat dans la page de code de la
# console, un nom d'utilisateur accentué écrit en clair y serait déformé.
function Bat-Path([string]$p) {
  if (-not $p) { return '' }
  $p = $p.Replace('%', '%%')
  foreach ($v in 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE') {
    $root = [Environment]::GetEnvironmentVariable($v)
    if ($root -and $p.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { return "%$v%" + $p.Substring($root.Length) }
  }
  return $p
}
$Launcher = Join-Path $Dir 'mia-host-launcher.bat'
$copilotArg = if ($Copilot) { $Copilot } else { 'copilot' }
$bat = "@echo off`r`n""$(Bat-Path $Node)"" ""$(Bat-Path (Join-Path $Dir 'mia-host.mjs'))"" --copilot ""$(Bat-Path $copilotArg)"" --python ""$(Bat-Path $Python)"" --claude ""$(Bat-Path $Claude)"" --claude-acp ""$(Bat-Path $ClaudeAcp)""`r`n"
$oem = [Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
[IO.File]::WriteAllText($Launcher, $bat, $oem)

# ---------- Manifeste et registre ----------
$Manifest = Join-Path $Dir 'com.mia.host.json'
$origins = @()
if (Test-Path $Manifest) {
  try { $origins = @((Get-Content $Manifest -Raw | ConvertFrom-Json).allowed_origins | Where-Object { $_ -match '^chrome-extension://[a-p]{32}/$' }) } catch { $origins = @() }
}
# Les extensions déjà autorisées le restent (par exemple une autre copie de Mia à un autre identifiant).
$origins = @($origins + "chrome-extension://$ExtId/" | Select-Object -Unique)
$json = [ordered]@{
  name = 'com.mia.host'
  description = 'Pont entre Mia et les programmes locaux (CLI GitHub Copilot, transcription)'
  path = $Launcher
  type = 'stdio'
  allowed_origins = $origins
} | ConvertTo-Json
[IO.File]::WriteAllText($Manifest, $json, (New-Object Text.UTF8Encoding $false))

$browsers = [ordered]@{
  'Google Chrome' = 'Google\Chrome'
  'Chromium' = 'Chromium'
  'Microsoft Edge' = 'Microsoft\Edge'
  'Brave' = 'BraveSoftware\Brave-Browser'
}
foreach ($b in $browsers.Keys) {
  $key = "HKCU:\Software\$($browsers[$b])\NativeMessagingHosts\com.mia.host"
  New-Item -Path $key -Force | Out-Null
  Set-Item -Path $key -Value $Manifest
  Write-Host "Installé pour : $b"
}

# Firefox (bêta) : manifeste à part, qui désigne l'extension par son identifiant (allowed_extensions).
if (Test-Path "$env:APPDATA\Mozilla") {
  $FirefoxManifest = Join-Path $Dir 'com.mia.host.firefox.json'
  $ffJson = [ordered]@{
    name = 'com.mia.host'
    description = 'Pont entre Mia et les programmes locaux (CLI GitHub Copilot, transcription)'
    path = $Launcher
    type = 'stdio'
    allowed_extensions = @('mia@ghostwan.github.io')
  } | ConvertTo-Json
  [IO.File]::WriteAllText($FirefoxManifest, $ffJson, (New-Object Text.UTF8Encoding $false))
  $key = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.mia.host'
  New-Item -Path $key -Force | Out-Null
  Set-Item -Path $key -Value $FirefoxManifest
  Write-Host 'Installé pour : Firefox'
}

if ($Copilot) { Write-Host "CLI Copilot : $Copilot (pensez à « copilot login »)" } else { Write-Host 'CLI Copilot : absente (le fournisseur « Copilot CLI » ne sera pas disponible)' }
$claude = if ($Claude) { $Claude } else { Find-Command 'claude' }
if ($claude) { Write-Host "Claude Code : $claude (agent local au choix dans les réglages ; pensez à « /login » dans claude)" }
if ($Python) { Write-Host "Transcription locale : installée ($AsrModel)" } else { Write-Host 'Transcription locale : non installée (relancez avec -Transcription pour l''ajouter)' }
Write-Host 'Terminé. Rechargez Mia dans chrome://extensions si elle était ouverte.'
