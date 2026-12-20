#!/bin/sh
# Bêta Firefox (branche beta/firefox) : construit dist/Mia-firefox, à charger dans about:debugging →
# « Ce Firefox » → « Charger un module complémentaire temporaire… » (choisir manifest.json).
# Le manifeste de Chrome est transformé :
#   - service worker → page d'arrière-plan (Firefox n'a pas de service worker d'extension) ;
#   - side_panel → sidebar_action (barre latérale de Firefox) ;
#   - « key » (identifiant Chrome) → browser_specific_settings.gecko.id ;
#   - clés et permissions propres à Chrome retirées (sandbox, offscreen, favicon, minimum_chrome_version) ;
#   - sans native/ : l'hôte natif s'installe depuis le dépôt (son manifeste Firefox reste à faire).
set -eu
cd "$(dirname "$0")/.."
STAGE=dist/Mia-firefox
rm -rf "$STAGE"
mkdir -p "$STAGE"

git ls-files --cached --others --exclude-standard | grep -Ev '^(tests|release|\.github|docs|native)/|^(CLAUDE|AGENTS|PASSATION)\.md$|^\.gitignore$|(^|/)\.DS_Store$' |
  while IFS= read -r f; do
    [ -f "$f" ] || continue
    mkdir -p "$STAGE/$(dirname "$f")"
    cp -p "$f" "$STAGE/$f"
  done

node - "$STAGE" <<'JS'
const fs = require('fs');
const stage = process.argv[2];
const path = `${stage}/manifest.json`;
const m = JSON.parse(fs.readFileSync(path, 'utf8'));
delete m.key;
m.name = 'Mia — assistant IA du navigateur'; // Firefox : 45 caractères au plus
delete m.minimum_chrome_version;
m.background = { scripts: ['background.js'], type: 'module' };
m.sidebar_action = { default_panel: m.side_panel.default_path, default_title: 'Mia', default_icon: m.action.default_icon, open_at_install: false };
delete m.side_panel;
// Raccourci d'ouverture : commande native de Firefox qui bascule la barre latérale (sans passer par le script).
m.commands._execute_sidebar_action = m.commands._execute_action;
delete m.commands._execute_action;
// Pages isolées : non prises en charge par Firefox (à remplacer, cf. PASSATION « Bêta Firefox »).
delete m.sandbox;
if (m.content_security_policy) delete m.content_security_policy.sandbox;
const chromeOnly = new Set(['sidePanel', 'offscreen', 'favicon']);
m.permissions = m.permissions.filter((p) => !chromeOnly.has(p));
m.browser_specific_settings = { gecko: { id: 'mia@ghostwan.github.io', strict_min_version: '140.0' } };
fs.writeFileSync(path, `${JSON.stringify(m, null, 2)}\n`);
JS
echo "$STAGE"
