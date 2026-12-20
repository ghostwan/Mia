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
STAGE=${MIA_FIREFOX_STAGE:-dist/Mia-firefox} # dossier de sortie (les tests en donnent un temporaire)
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
// Raccourcis : Firefox garde les siens (⌘E rechercher la sélection, ⌘⇧C inspecteur…) et ceux d'une extension
// ne les remplacent pas. La version Firefox prend partout des raccourcis en Alt (Option sur Mac), libres.
const FIREFOX_KEYS = { _execute_sidebar_action: 'Alt+M', 'open-full': 'Alt+Shift+M', 'copy-url': 'Alt+Shift+C', 'open-todo': 'Alt+Shift+Y' };
for (const [name, key] of Object.entries(FIREFOX_KEYS)) if (m.commands[name]) m.commands[name].suggested_key = { default: key };
// Pages isolées : non prises en charge par Firefox (à remplacer, cf. PASSATION « Bêta Firefox »).
delete m.sandbox;
// Nouvel onglet : pas de remplacement par le manifeste (une extension ne peut pas renvoyer vers about:newtab, le
// réglage ne pourrait pas être décoché) ; background.js remplace la page de Firefox par Mia si le réglage est coché.
delete m.chrome_url_overrides;
if (m.content_security_policy) delete m.content_security_policy.sandbox;
const chromeOnly = new Set(['sidePanel', 'offscreen', 'favicon']);
m.permissions = m.permissions.filter((p) => !chromeOnly.has(p));
// Signature « non listée » (release/sign-firefox.sh) : Mozilla exige la déclaration des données collectées ; Mia
// n'en collecte aucune pour elle-même. Mises à jour : Firefox lit updates.json dans la dernière release du dépôt.
const repo = (process.env.MIA_RELEASE_REPO || (fs.readFileSync('lib/config.js', 'utf8').match(/RELEASE_REPO = '([^']+)'/) || [])[1] || 'ghostwan/Mia').trim();
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('MIA_RELEASE_REPO invalide');
m.browser_specific_settings = { gecko: { id: 'mia@ghostwan.github.io', strict_min_version: '140.0',
  update_url: `https://github.com/${repo}/releases/latest/download/updates.json`,
  data_collection_permissions: { required: ['none'] } } };
// Version imposée (essai de signature : chaque envoi à Mozilla demande une version nouvelle, ex. 2.1.0.12).
if (process.env.MIA_FIREFOX_VERSION) m.version = process.env.MIA_FIREFOX_VERSION;
if (!/^\d+(\.\d+){0,3}$/.test(m.version)) throw new Error(`Version invalide pour Firefox : ${m.version}`);
fs.writeFileSync(path, `${JSON.stringify(m, null, 2)}\n`);
JS
echo "$STAGE"
