#!/bin/sh
# Construit dist/mia-<version>.zip, la version de Mia à distribuer (dossier « Mia » à charger dans
# chrome://extensions, mode développeur, « Charger l'extension non empaquetée »).
# Différences avec le dépôt :
#   - DEV_COPY à false dans lib/config.js : pas de mode développement. La « key » (release/manifest-key.txt, clé
#     publique, identifiant fixe miaaejifbjokdhceagmhfddbdpnogpop) est déjà dans le manifest.json du dépôt.
#   - dépôt des releases injecté dans lib/config.js s'il est fourni (variable MIA_RELEASE_REPO), sinon celui
#     déjà committé.
#   - sans les tests, Mia Lite, la documentation interne ni ce dossier.
set -eu
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./manifest.json').version")
STAGE=dist/Mia
ZIP="dist/mia-$VERSION.zip"
rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

git ls-files --cached --others --exclude-standard | grep -Ev '^(tests|mia-lite|release|\.github)/|^(CLAUDE|AGENTS|PASSATION)\.md$|^\.gitignore$|(^|/)\.DS_Store$' |
  while IFS= read -r f; do
    [ -f "$f" ] || continue
    mkdir -p "$STAGE/$(dirname "$f")"
    cp -p "$f" "$STAGE/$f"
  done

node - "$STAGE" <<'JS'
const fs = require('fs');
const stage = process.argv[2];
const manifestPath = `${stage}/manifest.json`;
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.key = fs.readFileSync('release/manifest-key.txt', 'utf8').trim();
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
const configPath = `${stage}/lib/config.js`;
let config = fs.readFileSync(configPath, 'utf8');
for (const [name, env] of [['RELEASE_REPO', 'MIA_RELEASE_REPO']]) {
  const value = (process.env[env] || '').trim();
  if (!value) continue;
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(value)) throw new Error(`${env} invalide`);
  config = config.replace(new RegExp(`export const ${name} = '[^']*';`), `export const ${name} = '${value}';`);
}
config = config.replace(/export const DEV_COPY = true;/, 'export const DEV_COPY = false;');
if (!config.includes('DEV_COPY = false')) throw new Error('DEV_COPY introuvable dans lib/config.js');
fs.writeFileSync(configPath, config);
JS

(cd dist && zip -qrX "mia-$VERSION.zip" Mia)
echo "$ZIP"
