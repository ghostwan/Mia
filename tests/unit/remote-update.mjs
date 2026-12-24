// Mia à distance : mise à jour depuis le téléphone (native/remote/update.mjs). Un dépôt d'origine et sa copie, en
// vrai git : rien à signaler, une version disponible, la copie avancée, et les cas où rien n'est touché.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createUpdater } from '../../native/remote/update.mjs';

const ok = (label, cond, got) => { console.log(label, cond, cond ? '' : JSON.stringify(got)); if (!cond) process.exitCode = 1; };
const root = mkdtempSync(path.join(tmpdir(), 'mia-update-'));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();
const origin = path.join(root, 'origine'); const copy = path.join(root, 'copie');
git(root, 'init', '-q', '-b', 'master', origin);
writeFileSync(path.join(origin, 'a.txt'), 'un');
git(origin, 'add', '.'); git(origin, 'commit', '-q', '-m', 'Départ');
git(root, 'clone', '-q', origin, copy);
const logs = [];
const up = createUpdater({ dir: copy, log: (...a) => logs.push(a.join(' ')) });

let s = await up.status(true);
ok('1. à jour : rien à proposer:', s.available === false && s.behind === 0 && s.branch === 'master', s);
ok('   mise à jour demandée quand même : refusée, sans rien changer:', (await up.apply()).ok === false);

writeFileSync(path.join(origin, 'a.txt'), 'deux');
git(origin, 'commit', '-q', '-am', 'Nouvelle fonction');
ok('2. état gardé dix minutes (pas de requête à chaque page):', (await up.status()).available === false);
s = await up.status(true);
ok('   nouvelle version annoncée, avec son titre:', s.available && s.behind === 1 && s.title === 'Nouvelle fonction', s);

writeFileSync(path.join(copy, 'a.txt'), 'modifié sur place');
s = await up.status(true);
ok('3. fichier modifié sur place : rien n’est proposé ni touché:', !s.available && /modifiés sur place/.test(s.reason) && (await up.apply()).ok === false && readFileSync(path.join(copy, 'a.txt'), 'utf8') === 'modifié sur place', s);
git(copy, 'checkout', '-q', '--', 'a.txt');

const done = await up.apply();
ok('4. mise à jour appliquée (avance rapide), journalisée:', done.ok && readFileSync(path.join(copy, 'a.txt'), 'utf8') === 'deux' && /Mia mise à jour \(1 commit/.test(logs.join('\n')), [done, logs]);
ok('   ensuite : de nouveau à jour:', (await up.status()).available === false);

writeFileSync(path.join(copy, 'b.txt'), 'local'); git(copy, 'add', '.'); git(copy, 'commit', '-q', '-m', 'Commit local');
writeFileSync(path.join(origin, 'a.txt'), 'trois'); git(origin, 'commit', '-q', '-am', 'Suite');
s = await up.status(true);
ok('5. branche qui a divergé : rien n’est proposé ni fusionné:', !s.available && /commits locaux/.test(s.reason) && (await up.apply()).ok === false && git(copy, 'log', '-1', '--format=%s') === 'Commit local', s);
