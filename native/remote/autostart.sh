#!/bin/sh
# Mia à distance — lance le serveur s'il ne tourne pas déjà (réveil d'un Codespace, ouverture d'un terminal), et le
# relance s'il s'arrête sur une erreur. Ne fait rien tant que Mia à distance n'a jamais été lancée à la main (pas de clé).
DIR="${MIA_REMOTE_DIR:-$HOME/.mia-remote}"
[ -f "$DIR/cle" ] || exit 0
HERE="$(cd "$(dirname "$0")" && pwd)"
PID="$DIR/serveur.pid"
LOG="$DIR/serveur.log"
umask 077

if [ "$1" = "--garde" ]; then
  n=0
  while [ $n -lt 5 ]; do
    echo $$ > "$PID" # le serveur y met son propre numéro une fois prêt
    start=$(date +%s)
    node "$HERE/server.mjs" --no-qr && exit 0 # arrêt demandé, ou relève par une mise à jour
    # Une panne après un long service ne compte pas parmi les démarrages manqués.
    [ $(($(date +%s) - start)) -gt 300 ] && n=0
    n=$((n + 1))
    echo "Mia à distance s'est arrêtée sur une erreur (essai $n sur 5)."
    sleep "${MIA_REMOTE_PAUSE:-5}"
  done
  rm -f "$PID"
  exit 1
fi

# Le numéro gardé date peut-être d'avant la mise en veille : un autre programme a pu le reprendre depuis.
running() {
  p="$(cat "$PID" 2>/dev/null)"
  [ -n "$p" ] || return 1
  case "$({ tr "\0" " " < "/proc/$p/cmdline"; } 2>/dev/null || ps -p "$p" -o args= 2>/dev/null)" in
    *remote/server.mjs*|*remote/autostart.sh*) return 0 ;;
  esac
  return 1
}
if running; then echo "Mia à distance tourne déjà (journal : $LOG)."; exit 0; fi
if ! command -v node >/dev/null 2>&1; then echo "Mia à distance : Node introuvable, serveur non lancé." | tee -a "$LOG"; exit 0; fi
# Détaché du terminal et du groupe de la commande de démarrage : il survit à leur fin. Le journal contient l'adresse
# avec la clé : il reste privé, comme elle.
$(command -v setsid) nohup sh "$HERE/autostart.sh" --garde >> "$LOG" 2>&1 < /dev/null &
echo $! > "$PID"
echo "Mia à distance démarre, prête dans quelques secondes (journal : $LOG)."
