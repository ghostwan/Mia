# Outils de Mia pour la version distribuée sous Windows (équivalent de install-tools.sh) :
#   - copie l'hôte natif dans %LOCALAPPDATA%\Mia\outils ;
#   - demande les modèles voulus (GitHub Copilot, Claude Code, les deux), puis installe Node.js et ces modèles
#     (CLI Copilot ; Claude Code et son adaptateur ACP) dans ce dossier s'ils manquent (rien ne touche au système) ;
#   - en option, la transcription locale (uv, puis Python et le modèle) ;
#   - enregistre l'hôte auprès des navigateurs par native\install.ps1, pour l'identifiant fixe de Mia ;
#   - propose la connexion à GitHub (copilot login) si la CLI n'est pas connectée.
# Sans droit administrateur. Lancé par « Installer les outils de Mia.cmd » (double-clic) ou :
#   powershell -ExecutionPolicy Bypass -File install-tools.ps1 [-Engine copilot,claude|none] [-Transcription] [-NoPrompt] [-PauseAtEnd] [-ExtId <identifiant>]
# -PauseAtEnd : attend Entrée avant de fermer la fenêtre (lancement par l'installateur .exe).
# Codes de sortie : 0 terminé, 1 erreur ; connexions à faire : 3 CLI Copilot, 4 Claude Code, 5 les deux.
# Sans -Engine : demandé (GitHub Copilot par défaut, et avec -NoPrompt).
param(
  [string]$Engine = '',
  [switch]$Transcription,
  [switch]$NoPrompt,
  [switch]$PauseAtEnd,
  [string]$ExtId = 'miaaejifbjokdhceagmhfddbdpnogpop'
)
# Erreurs des commandes PowerShell : fatales. Celles des programmes (node, npm, uv) : jugées sur leur code de
# sortie ; PowerShell 5 rendrait sinon fatal le moindre message sur leur sortie d'erreur.
$ErrorActionPreference = 'Continue'
$PSDefaultParameterValues = @{ '*:ErrorAction' = 'Stop' }
$ProgressPreference = 'SilentlyContinue' # la barre de progression ralentit beaucoup Invoke-WebRequest (PowerShell 5)
Set-StrictMode -Version 2
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

function Say([string]$t) { Write-Host $t }
function Finish([int]$code) {
  if ($PauseAtEnd) { Write-Host ''; Read-Host 'Appuyez sur Entrée pour fermer cette fenêtre' | Out-Null }
  exit $code
}
function Fail([string]$t) { Write-Host $t -ForegroundColor Red; Finish 1 }
trap { Write-Host "Erreur : $_" -ForegroundColor Red; Finish 1 }
function Fetch([string]$url, [string]$out) {
  for ($i = 1; $i -le 3; $i++) {
    try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $out; return } catch { if ($i -eq 3) { throw } ; Start-Sleep -Seconds 2 }
  }
}
function Find-Command([string]$name) {
  $c = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source } else { return '' }
}
function New-TempDir { $d = Join-Path ([IO.Path]::GetTempPath()) ("mia-" + [Guid]::NewGuid().ToString('N')); New-Item -ItemType Directory -Path $d | Out-Null; return $d }

# Hôte natif : à côté du script dans le paquet distribué, sinon dans le dépôt.
$Src = Join-Path $PSScriptRoot 'native'
if (-not (Test-Path (Join-Path $Src 'mia-host.mjs'))) { $Src = Join-Path $PSScriptRoot '..\..\..\native' }
if (-not (Test-Path (Join-Path $Src 'mia-host.mjs'))) { Fail "Hôte natif introuvable à côté de ce script ($PSScriptRoot)." }
if (-not $env:LOCALAPPDATA) { Fail 'LOCALAPPDATA non défini : lancez ce script dans votre session Windows.' }
$Dest = Join-Path $env:LOCALAPPDATA 'Mia\outils'
$Bin = Join-Path $Dest 'bin'
$Arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
$UvArch = if ($Arch -eq 'arm64') { 'aarch64' } else { 'x86_64' }
New-Item -ItemType Directory -Force -Path (Join-Path $Dest 'host'), $Bin | Out-Null
$env:Path = "$Bin;$(Join-Path $Dest 'node');$env:Path"

if (-not $Engine) {
  $Engine = 'copilot'
  if (-not $NoPrompt) {
    $r = Read-Host "Quels modèles d'IA installer pour Mia ? 1) GitHub Copilot  2) Claude Code  3) les deux  4) aucun [1]"
    switch -regex ($r) { '^2' { $Engine = 'claude' } '^3' { $Engine = 'copilot,claude' } '^4' { $Engine = 'none' } }
  }
}
$engines = @($Engine -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($e in $engines) { if ($e -notin 'copilot', 'claude', 'none') { Fail "Modèle inconnu : $e (copilot, claude ou none)" } }
$WantCopilot = $engines -contains 'copilot'
$WantClaude = $engines -contains 'claude'
if (-not $Transcription -and -not $NoPrompt) {
  $r = Read-Host 'Installer aussi la transcription locale des réunions (environ 1 Go, tout reste sur cet ordinateur) ? [o/N]'
  $Transcription = $r -match '^(o|oui|y|yes)$'
}

# ---------- Hôte natif ----------
Say "Copie de l'hôte natif dans $Dest\host…"
foreach ($f in 'mia-host.mjs', 'platform.mjs', 'signal.mjs', 'code.mjs', 'gradle.mjs', 'commit.mjs', 'xcode.mjs', 'capture.mjs', 'mia-transcribe.py', 'mia-speak.py', 'install.ps1') { Copy-Item (Join-Path $Src $f) (Join-Path $Dest "host\$f") -Force }
New-Item -ItemType Directory -Force (Join-Path $Dest 'host\remote') | Out-Null
Copy-Item (Join-Path $Src 'remote\qr.mjs') (Join-Path $Dest 'host\remote\qr.mjs') -Force

# ---------- Node.js (22 ou plus récent, demandé par la CLI Copilot) ----------
function Node-Ok {
  $n = Find-Command 'node'
  if (-not $n) { return $false }
  $v = & $n -p 'parseInt(process.versions.node)' 2>$null
  return ([int]$v -ge 22)
}
if (-not (Node-Ok)) {
  Say "Installation de Node.js 22 dans $Dest\node…"
  $tmp = New-TempDir
  $base = 'https://nodejs.org/dist/latest-v22.x'
  Fetch "$base/SHASUMS256.txt" "$tmp\sums"
  $line = Get-Content "$tmp\sums" | Where-Object { $_ -match "  (node-v22[0-9.]*-win-$Arch\.zip)$" } | Select-Object -First 1
  if (-not $line) { Fail "Version de Node.js introuvable pour win-$Arch." }
  $sum, $name = $line -split '\s+', 2
  Fetch "$base/$name" "$tmp\$name"
  if ((Get-FileHash "$tmp\$name" -Algorithm SHA256).Hash -ne $sum.ToUpper()) { Fail 'Somme de contrôle de Node.js incorrecte.' }
  Expand-Archive "$tmp\$name" -DestinationPath "$tmp\x" -Force
  if (Test-Path "$Dest\node") { Remove-Item "$Dest\node" -Recurse -Force }
  Move-Item (Get-ChildItem "$tmp\x" -Directory | Select-Object -First 1).FullName "$Dest\node"
  Remove-Item $tmp -Recurse -Force
}
$Node = Find-Command 'node'

# ---------- CLI GitHub Copilot (si ce modèle est choisi) ----------
# Une CLI déjà présente (celle du terminal, éventuellement une préversion) est gardée, et passée à l'hôte même
# si ce modèle n'est pas coché, pour pouvoir en changer plus tard dans Mia.
# Installée dans le dossier des outils ; l'hôte lance son script avec Node (Node refuse les .cmd sans shell).
$CopilotPrefix = Join-Path $Dest 'copilot'
$CopilotPkg = Join-Path $CopilotPrefix 'node_modules\@github\copilot'
$Copilot = Find-Command 'copilot'
$CopilotJs = ''
$npm = Join-Path (Split-Path $Node) 'npm.cmd'
if (-not (Test-Path $npm)) { $npm = Find-Command 'npm' }
function Bin-Of([string]$pkg, [string]$name) {
  $b = & $Node -p "const b=require(process.argv[1]+'/package.json').bin; typeof b==='string'?b:(b[process.argv[2]]||Object.values(b)[0])" $pkg $name
  return [IO.Path]::GetFullPath((Join-Path $pkg $b))
}
if ($WantCopilot -and ((Test-Path $CopilotPkg) -or -not $Copilot)) {
  Say "Installation (ou mise à jour) de la CLI GitHub Copilot dans $CopilotPrefix…"
  & $npm install --global --silent --no-fund --no-audit --prefix $CopilotPrefix '@github/copilot'
  if ($LASTEXITCODE -ne 0) { Fail "Installation de la CLI Copilot impossible (npm, code $LASTEXITCODE)." }
  $CopilotJs = Bin-Of $CopilotPkg 'copilot'
  # Raccourci pour le terminal (copilot login, mises à jour) ; Mia, elle, lance le script directement.
  [IO.File]::WriteAllText((Join-Path $Bin 'copilot.cmd'), "@echo off`r`n""$Node"" ""$CopilotJs"" %*`r`n", [Text.Encoding]::Default)
  $Copilot = $CopilotJs
}

# ---------- Claude Code et son adaptateur ACP (si ce modèle est choisi) ----------
# Claude Code déjà installé (terminal) : gardé. Sinon installé ici par npm, avec l'adaptateur ACP qui le relie à Mia.
$ClaudePrefix = Join-Path $Dest 'claude'
$ClaudePkg = Join-Path $ClaudePrefix 'node_modules\@anthropic-ai\claude-code'
$Claude = Find-Command 'claude'
if (-not $Claude -and (Test-Path (Join-Path $HOME '.local\bin\claude.exe'))) { $Claude = Join-Path $HOME '.local\bin\claude.exe' }
# Un « claude » qui ne démarre pas (paquet npm resté à son stub, voir plus bas) compte comme absent.
function Claude-Works([string]$c) { if (-not $c) { return $false }; & $c --version *> $null; return ($LASTEXITCODE -eq 0) }
if ($Claude -and $Claude -ne (Join-Path $Bin 'claude.cmd') -and -not (Claude-Works $Claude)) { $Claude = '' }
$ClaudeAcp = ''
$ClaudeNew = $false
if ($WantClaude) {
  $ours = (-not $Claude) -or ($Claude -eq (Join-Path $Bin 'claude.cmd'))
  $pkgs = @('@agentclientprotocol/claude-agent-acp')
  if ($ours) { $pkgs = @('@anthropic-ai/claude-code') + $pkgs; $ClaudeNew = -not $Claude }
  Say "Installation (ou mise à jour) de Claude Code pour Mia dans $ClaudePrefix…"
  # Scripts et dépendances facultatives forcés : le binaire de Claude Code vient d'une dépendance facultative
  # propre au système, copiée par son script postinstall (un .npmrc qui les coupe laisserait un stub).
  & $npm install --global --silent --no-fund --no-audit --ignore-scripts=false --include=optional --prefix $ClaudePrefix @pkgs
  if ($LASTEXITCODE -ne 0) { Fail "Installation de Claude Code impossible (npm, code $LASTEXITCODE)." }
  $ClaudeAcp = Bin-Of (Join-Path $ClaudePrefix 'node_modules\@agentclientprotocol\claude-agent-acp') 'claude-agent-acp'
  if ($ours -and (Test-Path $ClaudePkg)) {
    $Claude = Bin-Of $ClaudePkg 'claude'
    if (-not (Claude-Works $Claude)) { & $Node (Join-Path $ClaudePkg 'install.cjs') *> $null }
    if (-not (Claude-Works $Claude)) { Fail "Claude Code installé mais impossible à lancer ($Claude)." }
    [IO.File]::WriteAllText((Join-Path $Bin 'claude.cmd'), "@echo off`r`n""$Claude"" %*`r`n", [Text.Encoding]::Default)
  }
}

# ---------- Transcription locale (facultative) : uv fournit un Python récent ----------
if ($Transcription -and -not (Find-Command 'uv')) {
  Say 'Installation de uv (Python pour la transcription)…'
  $tmp = New-TempDir
  # Facultative : un échec (réseau, proxy…) n'empêche pas d'installer le reste.
  try {
    Fetch "https://github.com/astral-sh/uv/releases/latest/download/uv-$UvArch-pc-windows-msvc.zip" "$tmp\uv.zip"
    Expand-Archive "$tmp\uv.zip" -DestinationPath "$tmp\x" -Force
    Copy-Item (Get-ChildItem "$tmp\x" -Recurse -Filter 'uv.exe' | Select-Object -First 1).FullName (Join-Path $Bin 'uv.exe') -Force
  } catch {
    Write-Host "Transcription locale non installée : uv n'a pas pu être téléchargé depuis github.com (réseau ou proxy ?)." -ForegroundColor Yellow
    $Transcription = $false
  }
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# ---------- Enregistrement auprès des navigateurs ----------
$installArgs = @{ ExtId = $ExtId; Node = $Node }
if ($Copilot) { $installArgs.Copilot = $Copilot }
if ($Claude) { $installArgs.Claude = $Claude }
if ($ClaudeAcp) { $installArgs.ClaudeAcp = $ClaudeAcp }
if ($Transcription) { $installArgs.Transcription = $true }
$global:LASTEXITCODE = 0
& (Join-Path $Dest 'host\install.ps1') @installArgs
if ($LASTEXITCODE -ne 0 -and $Transcription) {
  Write-Host 'Transcription locale non installée (voir le message ci-dessus) ; installation des outils sans elle. Relancez l''installateur plus tard pour l''ajouter.' -ForegroundColor Yellow
  $installArgs.Remove('Transcription')
  $global:LASTEXITCODE = 0
  & (Join-Path $Dest 'host\install.ps1') @installArgs
}
if ($LASTEXITCODE -ne 0) { Fail "L'enregistrement de l'hôte natif a échoué." }
Say "Outils de Mia installés dans $Dest."

# ---------- Connexions ----------
# La CLI Copilot garde sa connexion dans %USERPROFILE%\.copilot ; Claude Code dans %USERPROFILE%\.claude.json.
function Copilot-In { $cfg = Join-Path $HOME '.copilot\config.json'; return ((Test-Path $cfg) -and ((Get-Content $cfg -Raw) -match '"logged_in_users"\s*:\s*\[\s*\{')) }
function Claude-In { $cfg = Join-Path $HOME '.claude.json'; return ((-not $ClaudeNew) -and (($env:ANTHROPIC_API_KEY) -or ((Test-Path $cfg) -and ((Get-Content $cfg -Raw) -match '"oauthAccount"')))) }
$todo = 0
if ($WantCopilot) {
  if (Copilot-In) { Say 'CLI Copilot : déjà connectée.' }
  elseif (-not $NoPrompt) {
    Say 'Connexion de la CLI Copilot à votre compte GitHub (un code à saisir dans le navigateur)…'
    if ($Copilot -match '\.[cm]?js$') { & $Node $Copilot login } else { & $Copilot login }
  }
  if (-not (Copilot-In)) { Say 'CLI Copilot : connexion à GitHub à faire (copilot login dans un terminal).'; $todo = 3 }
}
if ($WantClaude) {
  if (Claude-In) { Say "Claude Code : $Claude (déjà connecté)." }
  else {
    if (-not $NoPrompt) {
      Say 'Connexion de Claude Code : dans la session qui s''ouvre, tapez /login, suivez les instructions, puis /exit.'
      & $Claude
    }
    $ClaudeNew = $false
    if (-not (Claude-In)) { Say 'Claude Code : connexion à faire (claude, puis /login).'; $todo = if ($todo -eq 3) { 5 } else { 4 } }
  }
}
Finish $todo
