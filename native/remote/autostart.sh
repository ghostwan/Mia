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

# Codespace réveillé sans éditeur (jeton de la page de réveil) : GitHub ne joue « postStartCommand » qu'à l'ouverture de
# l'éditeur. Une ligne en tête du script d'allumage de l'image, propre à cette machine, lance donc Mia aussitôt.
# L'environnement utile est repris d'ici (jamais les jetons), celui de l'allumage étant presque vide.
INIT="${MIA_REMOTE_INIT:-/usr/local/share/docker-init.sh}"
hook() {
  q() { printf "'%s'" "$(printf %s "$1" | sed "s/'/'\\\\''/g")"; }
  {
    echo "# Écrit par native/remote/autostart.sh : lance Mia à distance à l'allumage de la machine."
    for v in PATH HOME LANG CODESPACES CODESPACE_NAME GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN MIA_REMOTE_DIR; do
      eval "val=\${$v:-}"
      [ -n "$val" ] && echo "export $v=$(q "$val")"
    done
    echo "export MIA_REMOTE_ALLUMAGE=1"
    echo "A=$(q "$HERE/autostart.sh"); n=0"
    echo 'while [ ! -f "$A" ] && [ $n -lt 60 ]; do n=$((n + 1)); sleep 1; done'
    echo "echo \"\$(date +%H:%M:%S) Machine allumée : lancement de Mia.\" >> $(q "$LOG")"
    echo 'exec sh "$A"'
  } > "$DIR/allumage.sh"
  run="sh $(q "$DIR/allumage.sh")"
  line="( if [ \"\$(id -u)\" = 0 ]; then su $(id -un) -s /bin/sh -c \"$run\"; else $run; fi ) > /dev/null 2>&1 < /dev/null & # mia-a-distance"
  new="$DIR/allumage.tmp"
  { head -n 1 "$INIT"; printf '%s\n' "$line"; tail -n +2 "$INIT" | grep -v '# mia-a-distance$'; } > "$new"
  if ! cmp -s "$new" "$INIT" && sh -n "$new"; then
    if [ -w "$INIT" ]; then cat "$new" > "$INIT"; else sudo -n tee "$INIT" < "$new" > /dev/null; fi &&
      echo "Mia à distance se lancera désormais dès l'allumage de la machine."
  fi
  rm -f "$new"
}
if [ "$CODESPACES" = true ] && [ -z "$MIA_REMOTE_ALLUMAGE" ] && head -n 1 "$INIT" 2>/dev/null | grep -q '^#!'; then hook; fi

# Le numéro gardé date peut-être d'avant la mise en veille : un autre programme a pu le reprendre depuis.
running() {
  p="$(cat "$PID" 2>/dev/null)"
  [ -n "$p" ] || return 1
  case "$({ tr "\0" " " < "/proc/$p/cmdline"; } 2>/dev/null || ps -p "$p" -o args= 2>/dev/null)" in
    *remote/server.mjs*|*"remote/autostart.sh --garde"*) return 0 ;;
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
