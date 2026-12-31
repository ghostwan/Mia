#!/bin/sh
# Outils de Mia pour la version distribuée (macOS et Linux), sans dépôt ni terminal à préparer :
#   - copie l'hôte natif dans un dossier stable de l'utilisateur ;
#   - installe Node.js, et les modèles choisis (CLI GitHub Copilot, Claude Code et son adaptateur ACP), dans ce
#     dossier s'ils manquent (rien ne touche au système) ;
#   - en option, la transcription locale (uv, puis Python et le modèle) ;
#   - enregistre l'hôte auprès des navigateurs par native/install.sh (même lancement que le script :
#     launchd sur macOS), pour l'identifiant fixe de Mia.
# Lancé par le paquet macOS (postinstall) ou l'archive Linux (.run), en tant qu'utilisateur, jamais root.
# Usage : install-tools.sh [--engine copilot,claude|none] [--transcription] [--ext-id <identifiant>]
#   --engine : modèles choisis par l'utilisateur (demandés par l'installateur, plusieurs possibles, séparés
#              par des virgules ; « none » : hôte seul) ; GitHub Copilot par défaut.
# Codes de sortie : 0 terminé, 1 erreur ; connexions à faire : 3 CLI Copilot, 4 Claude Code, 5 les deux.
# Transcription demandée mais impossible : le reste est installé, la raison est dans transcription-erreur.txt.
set -eu

EXT_ID="miaaejifbjokdhceagmhfddbdpnogpop"
ASR=""
ENGINE="copilot"
while [ $# -gt 0 ]; do
  case "$1" in
    --transcription) ASR="--transcription" ;;
    --ext-id) shift; EXT_ID="$1" ;;
    --engine) shift; ENGINE="$1" ;;
    *) echo "Option inconnue : $1" >&2; exit 1 ;;
  esac
  shift
done
WANT_COPILOT=0; WANT_CLAUDE=0
for e in $(printf '%s' "$ENGINE" | tr ',' ' '); do
  case "$e" in
    copilot) WANT_COPILOT=1 ;;
    claude) WANT_CLAUDE=1 ;;
    none) ;;
    *) echo "Modèle inconnu : $e (copilot, claude ou none)" >&2; exit 1 ;;
  esac
done
[ "$(id -u)" != 0 ] || [ "${MIA_ALLOW_ROOT:-}" = 1 ] || { echo "À lancer en tant qu'utilisateur, pas root." >&2; exit 1; }

SRC="$(cd "$(dirname "$0")" && pwd)"
case "$(uname -s)" in
  Darwin) DEST="$HOME/Library/Application Support/Mia/outils"; OS=darwin ;;
  Linux)  DEST="${XDG_DATA_HOME:-$HOME/.local/share}/mia/outils"; OS=linux ;;
  *) echo "Système non pris en charge : $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) ARCH=arm64; UV_ARCH=aarch64 ;;
  x86_64|amd64)  ARCH=x64; UV_ARCH=x86_64 ;;
  *) echo "Processeur non pris en charge : $(uname -m)" >&2; exit 1 ;;
esac
BIN="$DEST/bin"
mkdir -p "$DEST/host" "$BIN"
export PATH="$BIN:$DEST/node/bin:$PATH"

say() { printf '%s\n' "$*"; }
fetch() { curl -fsSL --retry 3 "$1" -o "$2"; }

# ---------- Hôte natif ----------
say "Copie de l'hôte natif dans $DEST/host…"
for f in mia-host.mjs platform.mjs signal.mjs code.mjs gradle.mjs commit.mjs xcode.mjs capture.mjs mia-relay.mjs mia-transcribe.py mia-speak.py install.sh; do cp "$SRC/native/$f" "$DEST/host/$f"; done
mkdir -p "$DEST/host/remote" && cp "$SRC/native/remote/qr.mjs" "$DEST/host/remote/qr.mjs"

# ---------- Node.js (22 ou plus récent, demandé par la CLI Copilot) ----------
node_ok() { command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)' 2>/dev/null; }
if ! node_ok; then
  say "Installation de Node.js 22 dans $DEST/node…"
  TMP="$(mktemp -d)"
  fetch "https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt" "$TMP/sums"
  NAME="$(grep -o "node-v22[0-9.]*-$OS-$ARCH\.tar\.gz" "$TMP/sums" | head -1)"
  [ -n "$NAME" ] || { echo "Version de Node.js introuvable pour $OS-$ARCH." >&2; exit 1; }
  fetch "https://nodejs.org/dist/latest-v22.x/$NAME" "$TMP/$NAME"
  SUM="$(grep " $NAME\$" "$TMP/sums" | cut -d' ' -f1)"
  GOT="$( (shasum -a 256 "$TMP/$NAME" 2>/dev/null || sha256sum "$TMP/$NAME") | cut -d' ' -f1)"
  [ "$SUM" = "$GOT" ] || { echo "Somme de contrôle de Node.js incorrecte." >&2; exit 1; }
  rm -rf "$DEST/node" && mkdir -p "$DEST/node"
  tar -xzf "$TMP/$NAME" -C "$DEST/node" --strip-components 1
  rm -rf "$TMP"
fi
NODE="$(command -v node)"

# ---------- CLI GitHub Copilot (si ce modèle est choisi) ----------
# Une CLI déjà présente (celle du terminal, éventuellement une préversion) est gardée, et passée à l'hôte
# même si ce modèle n'est pas coché, pour pouvoir en changer plus tard dans Mia.
"$DEST/node/bin/npm" --version >/dev/null 2>&1 && NPM="$DEST/node/bin/npm" || NPM="$(command -v npm)"
bin_of() { "$NODE" -p "const b=require(process.argv[1]+'/package.json').bin; typeof b==='string'?b:(b[process.argv[2]]||Object.values(b)[0])" "$1" "$2"; }
COPILOT="$(command -v copilot || true)"
if [ "$WANT_COPILOT" = 1 ] && { [ -z "$COPILOT" ] || [ "$COPILOT" = "$BIN/copilot" ]; }; then
  say "Installation (ou mise à jour) de la CLI GitHub Copilot dans $DEST/copilot…"
  "$NPM" install --global --silent --no-fund --no-audit --prefix "$DEST/copilot" @github/copilot
  PKG="$DEST/copilot/lib/node_modules/@github/copilot"
  ENTRY="$(bin_of "$PKG" copilot)"
  # Lanceur qui fixe le Node à utiliser : Chrome et launchd n'ont pas le PATH du terminal.
  printf '#!/bin/sh\nPATH="%s:$PATH" exec "%s" "%s" "$@"\n' "$(dirname "$NODE")" "$NODE" "$PKG/$ENTRY" > "$BIN/copilot"
  chmod +x "$BIN/copilot"
  COPILOT="$BIN/copilot"
fi

# ---------- Claude Code et son adaptateur ACP (si ce modèle est choisi) ----------
# Claude Code déjà installé (terminal) : gardé. Sinon installé ici par npm, avec l'adaptateur ACP qui le
# relie à Mia (sans lui, l'hôte le télécharge par npx au premier lancement).
works() { [ -n "$1" ] && "$1" --version >/dev/null 2>&1; }
CLAUDE="$(command -v claude || true)"
# Installateur officiel de Claude Code : souvent hors du PATH de connexion (ajouté par ~/.zshrc seulement).
if [ -z "$CLAUDE" ]; then
  for c in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
    [ -x "$c" ] && CLAUDE="$c" && break
  done
fi
# Un « claude » qui ne démarre pas (paquet npm resté à son stub, voir plus bas) compte comme absent.
[ "$CLAUDE" = "$BIN/claude" ] || works "$CLAUDE" || CLAUDE=""
CLAUDE_ACP=""
CLAUDE_NEW=0
if [ "$WANT_CLAUDE" = 1 ]; then
  PKGS="@agentclientprotocol/claude-agent-acp"
  if [ -z "$CLAUDE" ] || [ "$CLAUDE" = "$BIN/claude" ]; then PKGS="@anthropic-ai/claude-code $PKGS"; [ -n "$CLAUDE" ] || CLAUDE_NEW=1; fi
  say "Installation (ou mise à jour) de Claude Code pour Mia dans $DEST/claude…"
  # Scripts et dépendances facultatives forcés : le binaire de Claude Code vient d'une dépendance facultative
  # propre au système, copiée par son script postinstall (un ~/.npmrc qui les coupe laisserait un stub).
  "$NPM" install --global --silent --no-fund --no-audit --ignore-scripts=false --include=optional --prefix "$DEST/claude" $PKGS
  ACP_PKG="$DEST/claude/lib/node_modules/@agentclientprotocol/claude-agent-acp"
  CLAUDE_ACP="$ACP_PKG/$(bin_of "$ACP_PKG" claude-agent-acp)"
  CC_PKG="$DEST/claude/lib/node_modules/@anthropic-ai/claude-code"
  if [ -d "$CC_PKG" ] && { [ -z "$CLAUDE" ] || [ "$CLAUDE" = "$BIN/claude" ]; }; then
    CLAUDE="$CC_PKG/$(bin_of "$CC_PKG" claude)"
    # bin/claude.exe n'est qu'un stub tant que le postinstall n'a pas copié le binaire : on le rejoue, puis
    # on se rabat sur le lanceur Node fourni par le paquet.
    works "$CLAUDE" || "$NODE" "$CC_PKG/install.cjs" >/dev/null 2>&1 || true
    if ! works "$CLAUDE" && [ -f "$CC_PKG/cli-wrapper.cjs" ]; then
      printf '#!/bin/sh\nexec "%s" "%s" "$@"\n' "$NODE" "$CC_PKG/cli-wrapper.cjs" > "$DEST/claude/claude-node"
      chmod +x "$DEST/claude/claude-node"
      CLAUDE="$DEST/claude/claude-node"
    fi
    works "$CLAUDE" || { echo "Claude Code installé mais impossible à lancer ($CLAUDE)." >&2; exit 1; }
    ln -sf "$CLAUDE" "$BIN/claude"
  fi
fi

# ---------- Transcription locale (facultative) : uv fournit un Python récent ----------
# Facultative : un échec (réseau, proxy…) n'empêche pas le reste ; la raison est notée dans
# $ASR_ERR pour que l'installateur l'affiche.
ASR_ERR="$DEST/transcription-erreur.txt"
rm -f "$ASR_ERR"
asr_fail() { printf '%s\n' "$1" | cut -c1-300 > "$ASR_ERR"; say "Transcription locale non installée : $1"; ASR=""; }
if [ -n "$ASR" ] && ! command -v uv >/dev/null 2>&1; then
  say "Installation de uv (Python pour la transcription)…"
  case "$OS" in darwin) TRIPLE="$UV_ARCH-apple-darwin" ;; *) TRIPLE="$UV_ARCH-unknown-linux-gnu" ;; esac
  TMP="$(mktemp -d)"
  if fetch "https://github.com/astral-sh/uv/releases/latest/download/uv-$TRIPLE.tar.gz" "$TMP/uv.tar.gz" \
    && tar -xzf "$TMP/uv.tar.gz" -C "$TMP" && cp "$TMP/uv-$TRIPLE/uv" "$BIN/uv" && chmod +x "$BIN/uv"; then :
  else asr_fail "uv n'a pas pu être téléchargé depuis github.com (réseau ou proxy ?)."; fi
  rm -rf "$TMP"
fi

# ---------- Enregistrement auprès des navigateurs ----------
register() { MIA_COPILOT_PATH="$COPILOT" MIA_CLAUDE_PATH="$CLAUDE" MIA_CLAUDE_ACP_PATH="$CLAUDE_ACP" sh "$DEST/host/install.sh" "$EXT_ID" "$@"; }
if [ -n "$ASR" ]; then
  ERRF="$(mktemp)"
  if register --transcription 2>"$ERRF"; then cat "$ERRF" >&2
  else
    cat "$ERRF" >&2
    asr_fail "$(grep -v '^[[:space:]]*$' "$ERRF" | tail -n 1)"
    [ -s "$ASR_ERR" ] && [ "$(tr -d '[:space:]' < "$ASR_ERR")" != "" ] || echo "erreur inconnue (voir le journal)." > "$ASR_ERR"
    say "Installation des outils sans la transcription locale…"
    register
  fi
  rm -f "$ERRF"
else
  register
fi
say "Outils de Mia installés dans $DEST."

# ---------- Connexions à faire ----------
TODO=0
# La CLI Copilot garde sa connexion dans ~/.copilot.
if [ "$WANT_COPILOT" = 1 ]; then
  if grep -q '"logged_in_users"[[:space:]]*:[[:space:]]*\[[[:space:]]*{' "$HOME/.copilot/config.json" 2>/dev/null; then
    say "CLI Copilot : déjà connectée."
  else
    say "CLI Copilot : connexion à GitHub à faire (copilot login)."
    TODO=3
  fi
fi
# Claude Code : compte (abonnement) dans ~/.claude.json, ou clé d'API dans l'environnement.
if [ "$WANT_CLAUDE" = 1 ]; then
  if [ "$CLAUDE_NEW" = 0 ] && { grep -q '"oauthAccount"' "$HOME/.claude.json" 2>/dev/null || [ -n "${ANTHROPIC_API_KEY:-}" ]; }; then
    say "Claude Code : $CLAUDE (déjà connecté)."
  else
    say "Claude Code : connexion à faire (claude, puis /login)."
    TODO=$((TODO == 3 ? 5 : 4))
  fi
fi
exit "$TODO"
