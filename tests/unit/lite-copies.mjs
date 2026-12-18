// Mia Lite embarque des copies des modules lib/ de Mia (une extension ne lit rien hors de son dossier) :
// ceux-ci doivent rester identiques. Les icônes, elles, sont volontairement d'une autre couleur pour
// distinguer les deux extensions — on vérifie seulement qu'elles existent.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let bad = 0;
for (const f of ['lib/transcribe.js', 'lib/voices.js', 'lib/people.js']) {
  const same = fs.readFileSync(path.join(root, f)).equals(fs.readFileSync(path.join(root, 'mia-lite', f)));
  console.log(`${f} identique dans mia-lite/ : ${same}`);
  if (!same) bad++;
}
for (const f of ['icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png']) {
  const exists = fs.existsSync(path.join(root, 'mia-lite', f));
  const diff = exists && !fs.readFileSync(path.join(root, f)).equals(fs.readFileSync(path.join(root, 'mia-lite', f)));
  console.log(`mia-lite/${f} : présent ${exists}, couleur distincte de Mia ${diff}`);
  if (!exists) bad++;
}
if (bad) { console.log('ECHEC : recopiez les modules depuis la racine (cp lib/transcribe.js lib/voices.js lib/people.js mia-lite/lib/)'); process.exit(1); }
