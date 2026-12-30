// Mia à distance — garder le Codespace allumé pendant qu'on se sert de Mia. GitHub arrête la machine après un délai
// sans activité dans un éditeur ou un terminal connecté : l'usage de Mia ne compte pas. « gh codespace ssh <commande> »
// lui signale une activité chaque minute tant que la commande tourne ; elle tourne donc tant que Mia sert, pas plus.
import { spawn } from 'node:child_process';
import { codespaceEnv } from '../platform.mjs';

const MINUTE = 60000;
/** Sans geste depuis ce délai, un chat resté affiché ne compte plus : une page oubliée viderait le quota d'heures. */
export const SHOWN_MAX = 30 * MINUTE;
/** Même garde-fou pour une réponse en cours, qui peut être longue ou bloquée. */
export const ANSWER_MAX = 120 * MINUTE;

/** Se sert-on de Mia ? shown : chat affiché ; answering : réponse en cours ; idle : temps depuis le dernier geste (ms). */
export const inUse = ({ shown, answering, idle }) => (!!shown && idle < SHOWN_MAX) || (!!answering && idle < ANSWER_MAX);

/**
 * Tient la machine allumée tant que `wanted()` le dit, regardé toutes les `every` ms ; rend de quoi arrêter.
 * Un échec est réessayé de plus en plus tard (une heure au plus) et annoncé une fois par `onFail`.
 */
export function keepAwake({ wanted, name, log, onFail, env = process.env, dir, gh = 'gh', every = 20000, retry = MINUTE }) {
  let child = null; let stopped = false; let failed = 0; let next = 0; let timer;
  function start() {
    // Le jeton est relu à chaque fois : GitHub le renouvelle.
    const token = codespaceEnv({ ...env, CODESPACES: 'true' }, dir).GITHUB_TOKEN;
    if (!token) return fail('jeton du Codespace introuvable');
    // « cat » s'arrête avec son entrée : rien ne reste sur la machine si ce serveur s'arrête, même brutalement.
    const c = spawn(gh, ['codespace', 'ssh', '-c', name, '--', '-o', 'BatchMode=yes', 'echo mia-allumee; exec cat'], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...env, GH_TOKEN: token, GITHUB_TOKEN: token, GH_PROMPT_DISABLED: '1' } });
    child = c;
    let errors = ''; let over = false;
    const end = (why) => { if (over) return; over = true; if (child === c) { child = null; fail(why); } };
    c.stdin.on('error', () => {}); // gh déjà arrêté
    c.stdout.on('data', (d) => { if (child === c && String(d).includes('mia-allumee')) { failed = 0; log('Codespace gardé allumé pendant l’usage de Mia.'); } });
    c.stderr.on('data', (d) => { errors = (errors + d).slice(-1000); });
    c.on('error', (e) => end(e.message));
    c.on('exit', (code) => end(errors.trim().split('\n').pop() || `code ${code}`));
    return undefined;
  }
  function fail(why) {
    if (stopped) return;
    failed++;
    next = Date.now() + Math.min(retry * 4 ** (failed - 1), 60 * MINUTE);
    if (failed === 1) log(`Codespace non gardé allumé, nouvel essai plus tard (${why}).`);
    if (failed === 2) { log(`Codespace toujours pas gardé allumé (${why}).`); onFail?.(why); }
  }
  function release(now) {
    const c = child; child = null;
    if (!c) return;
    c.stdin.end();
    if (now) c.kill(); else setTimeout(() => { if (c.exitCode === null) c.kill(); }, 5000).unref();
  }
  async function look() {
    const want = await Promise.resolve().then(wanted).catch(() => false);
    if (stopped) return;
    if (want && !child && Date.now() >= next) start();
    else if (!want && child) { release(); log('Mia ne sert plus : le Codespace peut se mettre en veille.'); }
    timer = setTimeout(look, every);
    timer.unref();
  }
  look();
  return () => { stopped = true; clearTimeout(timer); release(true); };
}
