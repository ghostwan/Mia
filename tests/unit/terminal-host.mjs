// Hôte natif : commande de terminal (expérimental). Sortie au fil de l'eau, code de sortie, dossier suivi après
// « cd », réponses de l'utilisateur à la commande, arrêt qui tue tout le groupe, commande refusée si vide.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, statSync } from 'node:fs';
import { askpassScript, askpassEnv } from '../../native/platform.mjs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'win32') { console.log('terminal-host : non vérifié sous Windows'); process.exit(0); }
const here = dirname(fileURLToPath(import.meta.url));
const HOST = join(here, '../../native/mia-host.mjs');
const home = realpathSync(mkdtempSync(join(tmpdir(), 'mia-term-')));
mkdirSync(join(home, 'projet'));

/** Hôte lancé comme par Chrome ; `run(req)` rend { out, result, started } ; `stopAfter` : arrêt demandé après ce texte. */
function host() {
  const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home, SHELL: '/bin/sh', DISPLAY: ':0' } });
  const post = (m) => { const body = Buffer.from(JSON.stringify(m)); const head = Buffer.alloc(4); head.writeUInt32LE(body.length); p.stdin.write(Buffer.concat([head, body])); };
  const listeners = new Set();
  let buf = Buffer.alloc(0);
  p.stdout.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      const n = buf.readUInt32LE(0);
      const m = JSON.parse(buf.subarray(4, 4 + n).toString());
      buf = buf.subarray(4 + n);
      for (const l of listeners) l(m);
    }
  });
  let n = 0;
  const run = (req, { stopAfter, answers = [] } = {}) => new Promise((resolve) => {
    const id = `t${++n}`;
    let out = ''; let started = null;
    const l = (m) => {
      if (m.termStarted?.id === id) started = m.termStarted;
      if (m.termOut?.id === id) { out += m.termOut.text; if (answers.length && out.includes(answers[0][0])) post({ termInput: { id, ...answers.shift()[1] } }); if (stopAfter && out.includes(stopAfter)) { stopAfter = null; post({ termStop: { id } }); } }
      if (m.termResult?.id === id) { listeners.delete(l); resolve({ out, started, result: m.termResult }); }
    };
    listeners.add(l);
    post({ term: { id, ...req } });
  });
  return { run, close: () => p.stdin.end() };
}

const h = host();
let r = await h.run({ command: 'echo bonjour; echo erreur >&2' });
assert.ok(r.result.ok && r.result.code === 0, 'commande réussie');
assert.ok(r.out.includes('bonjour') && r.out.includes('erreur'), 'sortie et erreurs transmises');
assert.strictEqual(r.started.cwd, home, 'sans dossier : dossier personnel');
assert.strictEqual(r.started.home, home);
assert.strictEqual(r.result.cwd, home);

r = await h.run({ command: 'exit 3' });
assert.ok(r.result.ok && r.result.code === 3, 'code de sortie rendu');

r = await h.run({ command: 'cd projet && pwd' });
assert.strictEqual(r.out.trim(), join(home, 'projet'));
assert.strictEqual(r.result.cwd, join(home, 'projet'), 'dossier suivi après « cd »');
r = await h.run({ command: 'pwd', cwd: r.result.cwd });
assert.strictEqual(r.out.trim(), join(home, 'projet'), 'commande suivante dans ce dossier');
r = await h.run({ command: 'pwd', cwd: '~/projet' });
assert.strictEqual(r.out.trim(), join(home, 'projet'), '« ~ » accepté');
r = await h.run({ command: 'pwd', cwd: join(home, 'absent') });
assert.strictEqual(r.out.trim(), home, 'dossier disparu : dossier personnel');

r = await h.run({ command: `printf 'Nom ? '; read n; printf 'Ville ? '; read v; echo "$n de $v"; cat; echo fin; printf "%s" "$TERM"` },
  { answers: [['Nom ?', { text: 'Zoé' }], ['Ville ?', { text: 'Brest' }], ['Zoé de Brest', { end: true }]] });
assert.ok(r.started.input && /Zoé de Brest\s*fin\s*dumb$/.test(r.out), `réponses reçues par la commande, puis fin de saisie (${r.out})`);
r = await h.run({ command: 'exec 0<&-; echo ferme; sleep 0.3; echo apres' }, { answers: [['ferme', { text: 'x' }]] });
assert.ok(r.result.code === 0 && r.out.includes('apres'), 'réponse à une commande qui n’écoute plus : sans effet');
r = await h.run({ command: 'cat; : rg motif' });
assert.ok(r.result.code === 0 && r.started.input === false, 'rg : entrée fermée, il cherche dans le dossier');

r = await h.run({ command: "printf 'é'; echo 'une `ligne`'; commande_inconnue_xyz" });
assert.ok(r.out.startsWith('éune `ligne`') && r.result.code === 127, 'accents et commande introuvable');

// sudo sans terminal : script askpass en repli (fenêtre du système), avec la commande rappelée ; Linux ici, la
// fenêtre étant un faux zenity. Un askpass déjà réglé par l'utilisateur est gardé.
assert.ok(askpassScript('darwin').includes('osascript') && askpassScript('darwin').includes('hidden answer'), 'macOS : fenêtre à saisie masquée');
assert.strictEqual(askpassScript('win32'), '', 'Windows : pas de sudo');
assert.deepStrictEqual(askpassEnv({}, { file: '/a', command: ' sudo ls ', platform: 'darwin' }), { SUDO_ASKPASS: '/a', MIA_SUDO_COMMAND: 'sudo ls', DISPLAY: ':0' }, 'macOS : DISPLAY posée, sans quoi sudo ignore askpass');
assert.deepStrictEqual(askpassEnv({ DISPLAY: ':1' }, { file: '/a', platform: 'linux' }), { SUDO_ASKPASS: '/a', MIA_SUDO_COMMAND: '' }, 'DISPLAY existante gardée');
assert.deepStrictEqual(askpassEnv({}, { file: '/a', platform: 'linux' }), {}, 'Linux sans écran : rien');
assert.deepStrictEqual(askpassEnv({ SUDO_ASKPASS: '/moi', DISPLAY: ':0' }, { file: '/a', platform: 'darwin' }), {}, 'askpass de l’utilisateur gardé');
assert.deepStrictEqual(askpassEnv({}, { file: '/a', platform: 'win32' }), {});
if (process.platform === 'linux') {
  const bin = join(home, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'zenity'), '#!/bin/sh\necho "FENETRE $*" >&2\necho secret\n', { mode: 0o755 });
  r = await h.run({ command: `PATH="${bin}:$PATH"; echo "chemin=$SUDO_ASKPASS"; "$SUDO_ASKPASS" "Mot de passe :"` });
  assert.ok(r.out.includes(`chemin=${join(home, '.mia', 'askpass.sh')}`), 'SUDO_ASKPASS donné à la commande');
  assert.ok(/^secret$/m.test(r.out), 'mot de passe rendu sur la sortie du script');
  assert.ok(r.out.includes('--hide-text') && r.out.includes('"$SUDO_ASKPASS" "Mot de passe :"') && r.out.includes('Mot de passe :'), 'saisie masquée, commande et invite rappelées');
  assert.strictEqual(statSync(join(home, '.mia', 'askpass.sh')).mode & 0o777, 0o700, 'script réservé à l’utilisateur');
  r = await h.run({ command: 'PATH=/nulle/part; "$SUDO_ASKPASS" x; echo "code=$?"' });
  assert.ok(r.out.includes('code=1') && r.out.includes('aucune fenêtre'), 'aucun outil de fenêtre : échec dit clairement');
}

// Arrêt : la commande et ses enfants sont tués, la suite ne s'exécute pas.
const t0 = Date.now();
r = await h.run({ command: 'echo debut; sleep 30 & sleep 30; echo jamais' }, { stopAfter: 'debut' });
assert.ok(r.result.ok && Date.now() - t0 < 5000, 'arrêt rapide');
assert.ok(r.result.signal === 'SIGTERM' || r.result.code !== 0, 'arrêt signalé');
assert.ok(!r.out.includes('jamais'));

r = await h.run({ command: '   ' });
assert.ok(!r.result.ok && /vide/.test(r.result.error), 'commande vide refusée');

// Sortie très longue : transmise jusqu'à la limite, puis coupée, sans bloquer la commande.
r = await h.run({ command: 'head -c 3000000 /dev/zero | tr "\\0" a; echo; echo fini' });
assert.ok(r.result.ok && r.result.code === 0);
assert.ok(r.out.length < 2.3e6 && /plus affichée/.test(r.out) && !r.out.includes('fini'), `sortie bornée (${r.out.length})`);
h.close();
console.log('terminal-host OK');
