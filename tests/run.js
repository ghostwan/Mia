#!/usr/bin/env node
// Lance les tests de Mia : unitaires (lib/ en Node) et de bout en bout (Chromium + extension chargée,
// services simulés), en parallèle. Usage : node tests/run.js [options] [filtre…]   ex. node tests/run.js dia brief
//   -j N      nombre de fichiers lancés en même temps (défaut : cœurs − 2, au moins 2 ; -j 1 = en série)
//   --quick   mode rapide : ignore les tests du moteur de transcription local, ceux qui rejouent un
//             enregistrement audio en temps réel et la vraie CLI Copilot
// Les tests de bout en bout affichent leurs vérifications : un test n'est compté en échec que s'il se
// termine en erreur ou affiche « ECHEC ». Un « false » affiché là où « true » est attendu ne fait PAS
// échouer le test : relire la sortie avec VERBOSE=1 (voir README).
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const filters = [];
let jobs = Math.max(2, (os.availableParallelism?.() || os.cpus().length) - 2);
let quick = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--quick') quick = true;
  else if (a === '-j' || a === '--jobs') jobs = Math.max(1, parseInt(args[++i], 10) || 1);
  else if (/^-j\d+$/.test(a)) jobs = Math.max(1, parseInt(a.slice(2), 10));
  else filters.push(a);
}

const pick = (dir, ext) => (fs.existsSync(path.join(__dirname, dir)) ? fs.readdirSync(path.join(__dirname, dir)) : []).filter((f) => f.endsWith(ext))
  .map((f) => path.join(dir, f)).filter((f) => !filters.length || filters.some((w) => f.includes(w)));
const files = [...pick('unit', '.mjs'), ...pick('e2e', '.js')];

// Ressources partagées : deux fichiers qui écoutent le même port fixe (faux serveur derrière
// --host-resolver-rules, port de débogage…) ne tournent jamais en même temps.
const source = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8');
const locks = (src) => [...src.matchAll(/(?:\.listen\(|remote-debugging-port=|PORT = )(\d{2,5})\b/g)].map((m) => `port:${m[1]}`);
// Mode rapide : sans moteur de transcription local (hasPython) ni audio rejoué en temps réel (≈ 2 min chacun).
const heavy = (src) => /hasPython\(\)|use-file-for-fake-audio-capture/.test(src);

// Durées du dernier passage (hors dépôt) : les fichiers les plus longs partent en premier.
const timesFile = path.join(os.tmpdir(), 'mia-tests-durees.json');
let times = {};
try { times = JSON.parse(fs.readFileSync(timesFile, 'utf8')); } catch {}

const env = { ...process.env };
if (quick) delete env.MIA_COPILOT_CLI;

const results = [];
const queue = [];
for (const file of files) {
  const src = source(file);
  if (quick && heavy(src)) { results.push({ file, skipped: true }); console.log(`○ ${file} (mode rapide)`); continue; }
  queue.push({ file, locks: locks(src), s: times[file] ?? (file.startsWith('unit/') ? 0 : 10) });
}
queue.sort((a, b) => b.s - a.s);
const held = new Set();
const t0 = Date.now();

function runOne(item) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, item.file)], { cwd: __dirname, env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { out += '\nECHEC : délai de 240 s dépassé'; child.kill('SIGKILL'); }, 240000);
    child.on('close', (status) => {
      clearTimeout(timer);
      const skipped = /^IGNORÉ/m.test(out);
      const ok = !skipped && status === 0 && !/ECHEC|AssertionError/.test(out);
      const s = Math.round((Date.now() - start) / 100) / 10;
      results.push({ file: item.file, ok, skipped, s });
      console.log(`${skipped ? '○' : ok ? '✓' : '✗'} ${item.file} (${s} s)`);
      if (process.env.VERBOSE || (!ok && !skipped)) console.log(out.replace(/^/gm, '    '));
      resolve();
    });
  });
}

async function worker() {
  while (queue.length) {
    const i = queue.findIndex((it) => it.locks.every((k) => !held.has(k)));
    if (i < 0) { await new Promise((r) => setTimeout(r, 100)); continue; }
    const [item] = queue.splice(i, 1);
    item.locks.forEach((k) => held.add(k));
    await runOne(item);
    item.locks.forEach((k) => held.delete(k));
  }
}

(async () => {
  await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, worker));
  try { fs.writeFileSync(timesFile, JSON.stringify({ ...times, ...Object.fromEntries(results.filter((r) => r.s != null).map((r) => [r.file, r.s])) })); } catch {}
  const failed = results.filter((r) => !r.ok && !r.skipped);
  const skipped = results.filter((r) => r.skipped).length;
  console.log(`\n${results.length - failed.length - skipped} réussi(s), ${failed.length} échec(s), ${skipped} ignoré(s) en ${Math.round((Date.now() - t0) / 1000)} s (${jobs} en parallèle${quick ? ', mode rapide' : ''}).`);
  if (failed.length) console.log(`Échecs : ${failed.map((r) => r.file).join(', ')}`);
  process.exit(failed.length ? 1 : 0);
})();
