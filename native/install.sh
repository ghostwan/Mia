#!/bin/sh
# Installe l'hôte natif de Mia pour Chrome (macOS et Linux).
# Usage : native/install.sh [identifiant-de-l-extension] [--transcription]
#   identifiant      facultatif : par défaut celui de Mia (fixé par la « key » du manifeste), le même partout
#   --transcription  installe aussi la transcription locale des réunions (Parakeet v3, Python 3.10 à 3.13)
set -eu

EXT_ID="miaaejifbjokdhceagmhfddbdpnogpop"
case "${1:-}" in
  [a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p][a-p]) EXT_ID="$1"; shift ;;
  ""|--transcription) ;;
  *@*) shift ;; # identifiant Firefox (mia@…) : le manifeste Firefox est toujours écrit, Chrome garde celui de Mia
  *) echo "Usage : $0 [identifiant-de-l-extension] [--transcription] (identifiant de 32 lettres ; par défaut celui de Mia)" >&2; exit 1 ;;
esac
WITH_ASR=0
[ "${1:-}" = "--transcription" ] && WITH_ASR=1

DIR="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node || true)"
COPILOT="${MIA_COPILOT_PATH:-$(command -v copilot || true)}"
# Claude Code et son adaptateur ACP installés par les outils de Mia (facultatif ; sinon cherchés dans le PATH).
CLAUDE="${MIA_CLAUDE_PATH:-}"
CLAUDE_ACP="${MIA_CLAUDE_ACP_PATH:-}"
[ -n "$NODE" ] || { echo "Node.js (18 ou plus récent) est requis et introuvable dans le PATH." >&2; exit 1; }

# ---------- Transcription locale (facultative) ----------
VENV="$DIR/.venv"
ASR_MODEL="${MIA_ASR_MODEL:-nemo-parakeet-tdt-0.6b-v3}"
# Python pris en charge par onnxruntime : 3.10 à 3.13. Un Python plus récent (3.14, 3.15…) n'a pas encore ses paquets.
py_ok() { "$1" -c 'import sys; sys.exit(not ((3, 10) <= sys.version_info[:2] <= (3, 13)))' 2>/dev/null; }
# Échec d'installation : notre explication, suivie de la dernière ligne d'erreur de uv ou de pip (la seule affichée
# par l'installateur).
asr_err() {
  why="$(grep -v '^[[:space:]]*$' "$1" | tail -n 1 | sed 's/^[^[:alnum:]]*//' | cut -c1-200)"
  cat "$1" >&2
  echo "Les paquets de la transcription n'ont pas pu être installés${why:+ : $why}" >&2
  rm -f "$1"; exit 1
}
if [ "$WITH_ASR" = 1 ]; then
  echo "Installation de la transcription locale dans ${VENV}…"
  # Un environnement créé avec un Python non pris en charge (trop ancien ou trop récent) est recréé.
  [ -x "$VENV/bin/python" ] && ! py_ok "$VENV/bin/python" && rm -rf "$VENV"
  OUT="$(mktemp)"
  if command -v uv >/dev/null 2>&1; then
    # Python 3.12 fourni par uv (téléchargé au besoin), sans tenir compte du Python réglé dans le terminal
    # (pyenv, 3.9 de macOS, 3.15 trop récent…).
    UV_PYTHON_PREFERENCE=only-managed uv venv --quiet --allow-existing --python 3.12 "$VENV" >"$OUT" 2>&1 \
      && VIRTUAL_ENV="$VENV" uv pip install --quiet "onnx-asr[cpu,hub]" >>"$OUT" 2>&1 \
      || asr_err "$OUT"
  else
    PY=""
    for candidate in python3.12 python3.13 python3.11 python3.10 python3; do
      found="$(command -v "$candidate" || true)"
      if [ -n "$found" ] && py_ok "$found"; then PY="$found"; break; fi
    done
    [ -n "$PY" ] || { rm -f "$OUT"; echo "Python 3.10 à 3.13 est requis pour la transcription locale. Installez-le, par exemple : brew install uv (recommandé) ou brew install python@3.12, puis relancez ce script." >&2; exit 1; }
    "$PY" -m venv "$VENV" >"$OUT" 2>&1 \
      && "$VENV/bin/python" -m pip install --quiet --upgrade pip >>"$OUT" 2>&1 \
      && "$VENV/bin/python" -m pip install --quiet "onnx-asr[cpu,hub]" >>"$OUT" 2>&1 \
      || asr_err "$OUT"
  fi
  rm -f "$OUT"
  # Le modèle est téléchargé maintenant, avec le réseau du terminal (proxy compris) :
  # Mia n'aura ensuite plus besoin d'Internet pour transcrire.
  echo "Téléchargement du modèle $ASR_MODEL et du modèle de reconnaissance des voix (une seule fois, environ 700 Mo)…"
  MIA_ASR_ONLINE=1 "$VENV/bin/python" "$DIR/mia-transcribe.py" "$ASR_MODEL" --download-only >/dev/null \
    || { echo "Le modèle n'a pas pu être téléchargé (réseau ou proxy ?). Relancez ce script plus tard." >&2; exit 1; }
fi
PYTHON=""
[ -x "$VENV/bin/python" ] && PYTHON="$VENV/bin/python"

# macOS : un dossier venu d'un zip téléchargé, ou des fichiers écrits par un programme lancé depuis Chrome
# (paquets des serveurs MCP de la CLI Copilot), portent la marque de quarantaine ; Gatekeeper refuse alors
# d'ouvrir leurs modules compilés (.so) avec une alerte en boucle. L'hôte natif la retire aussi à chaque lancement.
if [ "$(uname -s)" = "Darwin" ]; then
  for d in "$(dirname "$DIR")" "$HOME/.copilot/.uv-cache" "$HOME/.copilot/.uv-tools" "$HOME/.local/share/uv"; do
    [ -d "$d" ] && xattr -dr com.apple.quarantine "$d" 2>/dev/null || true
  done
fi

# Chrome lance l'hôte sans le PATH du terminal : les chemins absolus sont figés ici.
LAUNCHER="$DIR/mia-host-launcher.sh"
HOST_ARGS="\"$DIR/mia-host.mjs\" --copilot \"${COPILOT:-copilot}\" --python \"$PYTHON\" --claude \"$CLAUDE\" --claude-acp \"$CLAUDE_ACP\""
if [ "$(uname -s)" = "Darwin" ] && [ "${MIA_SANS_LAUNCHD:-}" != 1 ]; then
  # macOS : tout ce qu'écrit un descendant de Chrome est mis en quarantaine (Gatekeeper refuse ensuite les
  # modules .so téléchargés par uvx pour les serveurs MCP). L'hôte est donc lancé par launchd, un processus
  # par connexion ; Chrome ne lance que mia-relay.mjs, qui lui passe les trames par un socket Unix.
  LABEL="com.mia.host"
  AGENT="$HOME/Library/LaunchAgents/$LABEL.plist"
  SOCK_DIR="$HOME/Library/Application Support/Mia"
  SOCK="$SOCK_DIR/host.sock"
  mkdir -p "$SOCK_DIR" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
  chmod 700 "$SOCK_DIR"
  xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
  cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$NODE")</string>
    <string>$(xml "$DIR/mia-host.mjs")</string>
    <string>--copilot</string><string>$(xml "${COPILOT:-copilot}")</string>
    <string>--python</string><string>$(xml "$PYTHON")</string>
    <string>--claude</string><string>$(xml "$CLAUDE")</string>
    <string>--claude-acp</string><string>$(xml "$CLAUDE_ACP")</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(xml "$PATH")</string>
    <key>LANG</key><string>$(xml "${LANG:-fr_FR.UTF-8}")</string>
  </dict>
  <key>inetdCompatibility</key><dict><key>Wait</key><false/></dict>
  <key>Sockets</key>
  <dict>
    <key>Listener</key>
    <dict>
      <key>SockPathName</key><string>$(xml "$SOCK")</string>
      <key>SockPathMode</key><integer>384</integer>
    </dict>
  </dict>
  <key>StandardErrorPath</key><string>$(xml "$HOME/Library/Logs/mia-host.log")</string>
</dict>
</plist>
PLIST
  DOMAIN="gui/$(id -u)"
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  LOADED=0
  for _ in 1 2 3 4 5; do
    if launchctl bootstrap "$DOMAIN" "$AGENT" 2>/dev/null; then LOADED=1; break; fi
    sleep 1
  done
  if [ "$LOADED" = 1 ]; then
    echo "Hôte natif lancé par launchd ($LABEL) : les fichiers qu'il écrit ne sont pas mis en quarantaine."
  else
    echo "Attention : l'agent launchd $LABEL n'a pas pu être chargé ; l'hôte sera lancé directement par Chrome." >&2
  fi
  cat > "$LAUNCHER" <<LAUNCH
#!/bin/sh
exec "$NODE" "$DIR/mia-relay.mjs" "$SOCK" $HOST_ARGS
LAUNCH
else
  cat > "$LAUNCHER" <<LAUNCH
#!/bin/sh
exec "$NODE" $HOST_ARGS
LAUNCH
fi
chmod +x "$LAUNCHER"

case "$(uname -s)" in
  Darwin) BASE="$HOME/Library/Application Support" ;;
  *)      BASE="$HOME/.config" ;;
esac

install_for() {
  [ -d "$BASE/$1" ] || return 0
  mkdir -p "$BASE/$1/NativeMessagingHosts"
  # Les extensions déjà autorisées le restent (par exemple une autre copie de Mia à un autre identifiant).
  ORIGINS="$("$NODE" -e 'const fs=require("fs");let o=[];try{o=JSON.parse(fs.readFileSync(process.argv[1],"utf8")).allowed_origins||[]}catch{}const id="chrome-extension://"+process.argv[2]+"/";console.log(JSON.stringify([...new Set([...o.filter((x)=>/^chrome-extension:\/\/[a-p]{32}\/$/.test(x)),id])]))' "$BASE/$1/NativeMessagingHosts/com.mia.host.json" "$EXT_ID")"
  cat > "$BASE/$1/NativeMessagingHosts/com.mia.host.json" <<JSON
{
  "name": "com.mia.host",
  "description": "Pont entre Mia et les programmes locaux (CLI GitHub Copilot, transcription)",
  "path": "$LAUNCHER",
  "type": "stdio",
  "allowed_origins": $ORIGINS
}
JSON
  echo "Installé pour : $1"
}
# Firefox (bêta) : manifeste à part, qui désigne l'extension par son identifiant (allowed_extensions).
FIREFOX_ID="mia@ghostwan.github.io"
install_firefox() {
  [ -d "$1" ] || return 0
  mkdir -p "$1/$2"
  cat > "$1/$2/com.mia.host.json" <<JSON
{
  "name": "com.mia.host",
  "description": "Pont entre Mia et les programmes locaux (CLI GitHub Copilot, transcription)",
  "path": "$LAUNCHER",
  "type": "stdio",
  "allowed_extensions": ["$FIREFOX_ID"]
}
JSON
  echo "Installé pour : Firefox"
}
if [ "$(uname -s)" = "Darwin" ]; then
  install_firefox "$BASE/Mozilla" "NativeMessagingHosts"
else
  install_firefox "$HOME/.mozilla" "native-messaging-hosts"
fi
if [ "$(uname -s)" = "Darwin" ]; then
  install_for "Google/Chrome"; install_for "Google/Chrome Beta"; install_for "Chromium"; install_for "Microsoft Edge"; install_for "BraveSoftware/Brave-Browser"; install_for "Dia"; install_for "Dia/User Data"; install_for "Arc/User Data"
else
  install_for "google-chrome"; install_for "google-chrome-beta"; install_for "chromium"; install_for "microsoft-edge"; install_for "BraveSoftware/Brave-Browser"
fi

if [ -n "$COPILOT" ]; then echo "CLI Copilot : $COPILOT (pensez à « copilot login »)"; else echo "CLI Copilot : absente (le fournisseur « Copilot CLI » ne sera pas disponible)"; fi
if [ -n "$CLAUDE" ]; then echo "Claude Code : $CLAUDE (agent local au choix dans les réglages ; pensez à « /login » dans claude)"; elif command -v claude >/dev/null 2>&1; then echo "Claude Code : $(command -v claude) (agent local au choix dans les réglages ; pensez à « /login » dans claude)"; fi
if [ -n "$PYTHON" ] && "$PYTHON" -c 'import onnx_asr' 2>/dev/null; then echo "Transcription locale : installée ($ASR_MODEL)"; else echo "Transcription locale : non installée (relancez avec --transcription pour l'ajouter)"; fi
echo "Terminé. Rechargez Mia dans chrome://extensions si elle était ouverte."
