// Hôte natif : commande de terminal (expérimental). Sortie au fil de l'eau, code de sortie, dossier suivi après
// « cd », environnement sans entrée clavier, arrêt qui tue tout le groupe, commande refusée si vide.
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync } from 'node:fs';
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
  const p = spawn(process.execPath, [HOST], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HOME: home, USERPROFILE: home, SHELL: '/bin/sh' } });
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
  const run = (req, { stopAfter } = {}) => new Promise((resolve) => {
    const id = `t${++n}`;
    let out = ''; let started = null;
    const l = (m) => {
      if (m.termStarted?.id === id) started = m.termStarted;
      if (m.termOut?.id === id) { out += m.termOut.text; if (stopAfter && out.includes(stopAfter)) { stopAfter = null; post({ termStop: { id } }); } }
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

r = await h.run({ command: 'cat; echo fin; printf "%s" "$TERM"' });
assert.ok(/fin\s*dumb$/.test(r.out), 'pas d’entrée clavier : une commande qui lit le clavier se termine');

r = await h.run({ command: "printf 'é'; echo 'une `ligne`'; commande_inconnue_xyz" });
assert.ok(r.out.startsWith('éune `ligne`') && r.result.code === 127, 'accents et commande introuvable');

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
