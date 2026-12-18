#!/bin/sh
# Outils de Mia pour Linux (archive auto-extractible) : hôte natif, CLI GitHub Copilot (ou Claude Code), Node.js si besoin,
# transcription locale en option. Usage : sh mia-outils-linux.run
set -eu
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
LINE="$(awk '/^__ARCHIVE__$/ { print NR + 1; exit 0 }' "$0")"
tail -n +"$LINE" "$0" | tar -xz -C "$TMP"
echo "Outils de Mia : installation dans votre dossier personnel (aucun droit administrateur nécessaire)."
ENGINE=copilot
ASR=""
if [ -t 0 ]; then
  printf "Quels modèles d'IA installer pour Mia ? 1) GitHub Copilot  2) Claude Code  3) les deux  4) aucun [1] "
  read -r answer || answer=""
  case "$answer" in 2*) ENGINE=claude ;; 3*) ENGINE=copilot,claude ;; 4*) ENGINE=none ;; esac
  printf "Installer aussi la transcription locale des réunions (environ 700 Mo) ? [o/N] "
  read -r answer || answer=""
  case "$answer" in [oOyY]*) ASR="--transcription" ;; esac
fi
set +e
sh "$TMP/install-tools.sh" --engine "$ENGINE" $ASR "$@"
code=$?
set -e
# Connexions à faire : 3 CLI Copilot, 4 Claude Code, 5 les deux.
BIN="${XDG_DATA_HOME:-$HOME/.local/share}/mia/outils/bin"
tool() { [ -x "$BIN/$1" ] && echo "$BIN/$1" || echo "$1"; }
if [ "$code" = 3 ] || [ "$code" = 5 ]; then
  COPILOT="$(tool copilot)"
  if [ -t 0 ]; then
    printf "Connecter la CLI Copilot à votre compte GitHub maintenant ? [O/n] "
    read -r answer || answer=""
    case "$answer" in [nN]*) echo "Plus tard : lancez « $COPILOT login »." ;; *) "$COPILOT" login || true ;; esac
  else
    echo "Dernière étape : lancez « $COPILOT login » pour connecter la CLI Copilot à GitHub."
  fi
fi
if [ "$code" = 4 ] || [ "$code" = 5 ]; then
  CLAUDE="$(tool claude)"
  if [ -t 0 ]; then
    printf "Connecter Claude Code maintenant (tapez /login, puis /exit) ? [O/n] "
    read -r answer || answer=""
    case "$answer" in [nN]*) echo "Plus tard : lancez « $CLAUDE » puis /login." ;; *) "$CLAUDE" || true ;; esac
  else
    echo "Dernière étape : lancez « $CLAUDE » puis /login pour connecter Claude Code."
  fi
fi
case "$code" in 3|4|5) code=0 ;; esac
[ "$code" = 0 ] && echo "Terminé : revenez dans Mia et cliquez sur « Vérifier »."
exit "$code"
__ARCHIVE__
