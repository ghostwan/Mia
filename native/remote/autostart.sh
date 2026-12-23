#!/bin/sh
# Mia à distance — lance le serveur s'il ne tourne pas déjà (réveil d'un Codespace, ouverture d'un terminal).
# Ne fait rien tant que Mia à distance n'a jamais été lancée à la main sur cette machine (pas de clé).
DIR="${MIA_REMOTE_DIR:-$HOME/.mia-remote}"
[ -f "$DIR/cle" ] || exit 0
HERE="$(cd "$(dirname "$0")" && pwd)"
PID="$DIR/serveur.pid"
if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then exit 0; fi
command -v node >/dev/null 2>&1 || exit 0
# Détaché du terminal : il survit à sa fermeture. Le journal contient l'adresse avec la clé : il reste privé, comme elle.
umask 077
nohup node "$HERE/server.mjs" --no-qr >> "$DIR/serveur.log" 2>&1 &
echo $! > "$PID"
echo "Mia à distance démarrée (journal : $DIR/serveur.log)."
