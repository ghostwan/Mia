# Mia Lite

Seconde extension du dépôt (dossier `mia-lite/`), chargée séparément de Mia : version allégée limitée à
l'enregistrement et à la transcription locale des réunions. Les conventions du `CLAUDE.md` racine
s'appliquent, plus :

- Données propres : `liteSettings`, `liteMeetings`, IndexedDB `mia-lite-audio`. Tout changement de format
  s'accompagne d'une migration testée ; un champ ajouté a une valeur par défaut.
- Aucune permission réseau, aucun modèle de langage : le son et le texte ne quittent pas la machine.
- `lib/transcribe.js`, `lib/voices.js` et `lib/people.js` sont des copies de `../lib/` : modifier l'original, puis recopier
  (`cp lib/transcribe.js lib/voices.js lib/people.js mia-lite/lib/` depuis la racine). `tests/unit/lite-copies.mjs` échoue
  sinon. Les icônes sont volontairement d'une autre couleur (vert sarcelle) pour distinguer les deux
  extensions : ne pas les réaligner sur celles de Mia. L'hôte natif (`../native/`) est commun.
- Tests : `tests/e2e/lite-*.js` (`cd tests && node run.js lite`).
