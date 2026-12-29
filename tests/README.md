# Tests de Mia

Deux familles, sans aucun compte réel :

- **`unit/`** : les modules de `lib/` exécutés directement dans Node (capacité, to-do, synchronisation,
  numéros de semaine…). `unit/firefox-lint.mjs` analyse la version Firefox (bêta) avec `web-ext lint` de Mozilla, sans jamais échouer (lignes « Firefox à revoir »).
- **`e2e/`** : Chromium piloté par Playwright, l'extension chargée depuis ce dépôt, et des **services
  simulés** (faux modèle compatible OpenAI, faux Jira, Confluence, GitLab, Datadog, console BigQuery,
  pages Teams et Outlook, cache MSAL…). Chaque scénario lance son propre profil de navigateur temporaire.

## Lancer

```sh
cd tests
npm install                     # Playwright et web-ext, une fois
npx playwright install chromium # le navigateur de test, une fois
npm test                        # tout (≈ 2 min 20 sur 8 cœurs, contre ≈ 14 min en série)
npm run quick                   # mode rapide (≈ 1 min) : voir ci-dessous
node run.js dia watch           # seulement les fichiers dont le nom contient « dia » ou « watch »
node run.js -j 1 watch          # en série (défaut : nombre de cœurs − 2 fichiers à la fois)
VERBOSE=1 node run.js watch     # afficher le détail même quand le test passe
```

`run.js` affiche ✓ (réussi), ✗ (échec : le détail suit) ou ○ (ignoré, prérequis absent ou mode rapide),
dans l'ordre où les fichiers se terminent, puis la liste des échecs.

- **Parallèle** : chaque scénario a son propre profil et ses faux serveurs sur un port libre (`listen(0)`).
  Les fichiers qui écoutent un **port fixe** (faux Outlook/Teams derrière `--host-resolver-rules`, port de
  débogage…) sont repérés dans leur source et ne tournent jamais en même temps qu'un autre fichier sur le
  même port. Les durées du dernier passage (`mia-tests-durees.json` dans le dossier temporaire) font partir
  les plus longs en premier.
- **Mode rapide** (`--quick`) : ignore les tests du moteur de transcription local (`hasPython()`), ceux qui
  rejouent un enregistrement audio en temps réel (`--use-file-for-fake-audio-capture`, ≈ 2 min chacun :
  `dictation`…) et la vraie CLI Copilot. Pour itérer ; lancer `npm test`
  avant de committer un changement qui touche la transcription ou les réunions.
- Si un test devient instable en parallèle (délai dépassé sous charge), le relancer seul pour trancher.
- Préférer `waitForSelector` / `waitForFunction` à `waitForTimeout` : un délai fixe ralentit toute la suite
  et devient faux sous charge.

## Lire un résultat

Un nouveau test vérifie avec `verify` de `lib.js`, qui s'écrit comme `console.log` et fait échouer le test si une condition
n'est pas remplie : `verify('réunion supprimée', liste.length === 1, '| trace gardée', id in tombstones)`. Un texte ou un nombre
n'est qu'affiché : comparer la valeur attendue. Un contrôle négatif s'écrit à l'endroit (`!fuite`, pas `fuite`).

`same(libellé, valeur, attendu)` compare un texte, une liste ou un objet (ou un texte à une expression régulière) et montre l'écart.
Tous les scénarios vérifient ainsi, ou par `check` / `assert` : une suite verte suffit, sans relire les lignes. `console.log` ne
sert plus qu'aux titres et aux diagnostics.

Derrière un proxy HTTPS (variable `HTTPS_PROXY`), Chromium y envoie aussi les domaines redirigés par
`--host-resolver-rules` vers les faux serveurs locaux : ces tests doivent lancer Chromium avec
`--no-proxy-server`, sinon ils atteignent les vrais sites et échouent.

## Prérequis particuliers

| Tests | Prérequis |
| --- | --- |
| Moteur de transcription réel (`hasPython()`) | Moteur de transcription local : `sh native/install.sh <id> --transcription` (l'id est affiché par `node -e "console.log(require('./lib').ID)"` depuis `tests/`), ou `MIA_PYTHON=/chemin/vers/python`. Ignorés sinon. |
| `remote` | Lance `native/remote/server.mjs`, qui démarre son propre Chromium (celui de Playwright) sur un port libre. |
| `copilot-cli` | La partie « vraie CLI » utilise `copilot` dans le PATH, ou `MIA_COPILOT_CLI`. |
| `m365-session*` | Ils détournent `teams.cloud.microsoft` et `outlook.office.com` vers un faux serveur local (`--host-resolver-rules`) et utilisent `openssl` pour un certificat de test. Ils ne passent pas dans un environnement dont le proxy redirige ces domaines vers le vrai Microsoft (cas du bac à sable cloud où ils ont été écrits). |

## Écrire un test

Partir d'un scénario proche. `lib.js` fournit `EXT` (dossier de l'extension), `ID` (identifiant de
l'extension, dérivé du chemin comme le fait Chrome), `tmp(nom)`, `FIX` (fixtures), `shot(nom)` (captures
dans le dossier temporaire, ou `MIA_SHOTS`), `certs()` et `PYTHON`/`hasPython()`.

Les pages de l'extension s'ouvrent à `chrome-extension://${ID}/…` ; les modules se testent depuis une page
de l'extension avec `page.evaluate(() => import('/lib/…'))`. Pour une donnée datée, figer l'horloge avec
`page.clock.install({ time })`.

## Comparer deux moteurs de transcription sur une même réunion

Outil de développement, `tools/asr-eval.mjs` (Node seul), lancé depuis la racine du dépôt :

1. Décochez « Corriger les transcriptions avec mon lexique » (pour comparer le texte brut des moteurs), puis téléchargez la
   transcription (« Télécharger (.txt) ») : `parakeet.txt`.
2. Choisissez un autre modèle à côté de « Retranscrire » (par exemple un Whisper), retranscrivez, téléchargez : `whisper.txt`.
   Retranscrire remplace le texte : téléchargez avant.
3. Corrigez à la main quelques minutes d'une des deux (ou d'une copie) : `reference.txt` — la même plage dans chaque fichier.
4. `node tests/tools/asr-eval.mjs reference.txt parakeet.txt whisper.txt --lexicon lexique.txt` (le lexique : le contenu de la
   zone « Lexique » des réglages). Rend, par transcription, le taux d'erreur de mots, et pour chacun de vos termes la part
   retrouvée telle quelle puis après application du lexique.
