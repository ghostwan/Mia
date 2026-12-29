// Mia à distance — Codespace réveillé sans éditeur : GitHub n'ouvre l'accès au port 8377 que si un client le demande
// (l'éditeur, d'habitude). « gh codespace ports forward » fait cette demande depuis la machine ; le port reste privé.
// gh n'y signale aucune activité : la mise en veille du Codespace n'est pas repoussée.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const SHARED = '/workspaces/.codespaces/shared';
const isToken = (v) => /^(gh[a-z]|github_pat)_\w+$/.test(v);

/** Jeton que GitHub donne au Codespace, lu dans l'environnement ou dans ses fichiers (en clair ou en base64). */
export function codespaceToken(env = process.env, dir = SHARED) {
  if (isToken(env.GITHUB_TOKEN || '')) return env.GITHUB_TOKEN;
  for (const f of ['.env-secrets', '.env']) {
    let text;
    try { text = readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
    const v = /^(?:export\s+)?GITHUB_TOKEN=["']?([^"'\s]+)/m.exec(text)?.[1] || '';
    for (const t of [v, Buffer.from(v, 'base64').toString('utf8').trim()]) if (isToken(t)) return t;
  }
  return '';
}

/** Tient le port ouvert tant que le serveur tourne ; rend de quoi arrêter. Le jeton est relu à chaque essai : GitHub le renouvelle. */
export function openPort({ port, name, log, env = process.env, dir = SHARED, gh = 'gh', pause = 5000, tries = 12 }) {
  let child; let timer; let stopped = false; let failed = 0;
  const again = (why) => {
    if (stopped) return;
    failed++;
    if (failed === 1 || failed === tries) log(`Accès au port ${port} non ouvert${failed === tries ? ', abandon : ouvrez le Codespace' : ', nouvel essai'} (${why}).`);
    if (failed < tries) timer = setTimeout(run, pause);
  };
  function run() {
    const token = codespaceToken(env, dir);
    if (!token) return again('jeton du Codespace introuvable');
    let errors = ''; const began = Date.now(); let over = false;
    const end = (why) => { if (over) return; over = true; if (Date.now() - began > 60000) failed = 0; again(why); };
    log(`Demande d'accès au port ${port}, sans éditeur.`);
    child = spawn(gh, ['codespace', 'ports', 'forward', `${port}:0`, '-c', name], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...env, GH_TOKEN: token, GITHUB_TOKEN: token, GH_PROMPT_DISABLED: '1' } });
    child.stderr.on('data', (d) => { errors = (errors + d).slice(-1000); });
    child.on('error', (e) => end(e.message));
    child.on('exit', (code) => end(errors.trim().split('\n').pop() || `code ${code}`));
    return undefined;
  }
  run();
  return () => { stopped = true; clearTimeout(timer); child?.kill(); };
}
