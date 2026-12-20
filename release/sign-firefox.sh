#!/bin/sh
# Version Firefox signée par Mozilla, en distribution « non listée » (hors catalogue addons.mozilla.org) : un .xpi
# que Firefox installe et garde, et le fichier updates.json par lequel Firefox se met à jour tout seul.
# Usage : AMO_JWT_ISSUER=… AMO_JWT_SECRET=… sh release/sign-firefox.sh
#   MIA_FIREFOX_VERSION : version imposée (essai : chaque envoi à Mozilla demande une version jamais envoyée) ;
#   MIA_RELEASE_REPO    : dépôt des releases (défaut : lib/config.js).
# Produit dist/mia-<version>.xpi et dist/updates.json. Les clés d'API restent dans l'environnement : jamais écrites.
set -eu
cd "$(dirname "$0")/.."
if [ -z "${AMO_JWT_ISSUER:-}" ] || [ -z "${AMO_JWT_SECRET:-}" ]; then
  echo "Clé d'API Mozilla absente (AMO_JWT_ISSUER, AMO_JWT_SECRET) : cf. PASSATION, section Bêta Firefox." >&2; exit 1
fi
# Espaces ou retour à la ligne collés avec la clé (copier-coller) : retirés, sinon Mozilla refuse la signature JWT.
AMO_JWT_ISSUER=$(printf %s "$AMO_JWT_ISSUER" | tr -d '[:space:]')
AMO_JWT_SECRET=$(printf %s "$AMO_JWT_SECRET" | tr -d '[:space:]')
STAGE=dist/Mia-firefox
MIA_FIREFOX_STAGE=$STAGE sh release/build-firefox.sh >/dev/null
VERSION=$(node -p "require('./$STAGE/manifest.json').version")
REPO=${MIA_RELEASE_REPO:-$(node -p "/RELEASE_REPO = '([^']+)'/.exec(require('fs').readFileSync('lib/config.js','utf8'))[1]")}
OUT=dist/firefox-signed
rm -rf "$OUT"
# web-ext : celui des tests s'il est installé, sinon téléchargé par npx (version fixée).
WEBEXT="tests/node_modules/.bin/web-ext"
[ -x "$WEBEXT" ] || WEBEXT="npx --yes web-ext@8.10.0"
$WEBEXT sign --channel unlisted --source-dir "$STAGE" --artifacts-dir "$OUT" \
  --api-key "$AMO_JWT_ISSUER" --api-secret "$AMO_JWT_SECRET" --approval-timeout 900000 --no-config-discovery
XPI=$(ls "$OUT"/*.xpi | head -1)
cp "$XPI" "dist/mia-$VERSION.xpi"
node - "$VERSION" "$REPO" <<'JS'
const [version, repo] = process.argv.slice(2);
const updates = { addons: { 'mia@ghostwan.github.io': { updates: [{ version,
  update_link: `https://github.com/${repo}/releases/download/v${version}/mia-${version}.xpi` }] } } };
require('fs').writeFileSync('dist/updates.json', `${JSON.stringify(updates, null, 2)}\n`);
JS
echo "dist/mia-$VERSION.xpi"
