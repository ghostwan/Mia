// Mia à distance — moteur de transcription de la machine (Parakeet), qui sert à la dictée du téléphone. Installé
// seulement à la demande de l'utilisateur, depuis le chat du téléphone (environ 1 Go), par native/install.sh.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const LIMIT = 40 * 60 * 1000; // téléchargement bloqué : l'installation est abandonnée

/** @param {{ dir: string, log: (...a: any[]) => void, onReady: () => void }} o dir : dossier native/ (install.sh, .venv) */
export function createAsr({ dir, log, onReady }) {
  let job = null; // { step, since }
  let error = '';
  let known = false; // moteur déjà signalé à onReady (il a aussi pu être installé à la main, dans le terminal)
  const installed = () => {
    const lib = path.join(dir, '.venv', 'lib');
    try { return existsSync(path.join(dir, '.venv', 'bin', 'python')) && readdirSync(lib).some((v) => existsSync(path.join(lib, v, 'site-packages', 'onnx_asr'))); } catch { return false; }
  };
  /** state : 'ready' | 'installing' (step, seconds) | 'failed' (error) | 'absent'. */
  function status() {
    if (job) return { state: 'installing', step: job.step, seconds: Math.round((Date.now() - job.since) / 1000) };
    if (error) return { state: 'failed', error };
    if (!installed()) return { state: 'absent' };
    if (!known) { known = true; onReady(); }
    return { state: 'ready' };
  }
  function install() {
    if (job) return status();
    error = '';
    const mine = job = { step: 'Préparation', since: Date.now() };
    log('Installation de la transcription, demandée depuis le téléphone…');
    let last = '';
    const end = (why) => {
      if (job !== mine) return;
      clearTimeout(timer);
      job = null; error = why;
      log(why ? `Transcription non installée : ${why}` : 'Transcription installée.');
      if (!why) { known = true; onReady(); }
    };
    const child = spawn('sh', [path.join(dir, 'install.sh'), '--transcription'], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* déjà terminée */ } end('installation trop longue, abandonnée. Vérifiez le réseau de la machine.'); }, LIMIT);
    timer.unref();
    child.stdout.setEncoding('utf8').on('data', (d) => {
      if (/Installation de la transcription/.test(d)) mine.step = 'Moteur (1 sur 2)';
      if (/Téléchargement du modèle/.test(d)) mine.step = 'Modèle, environ 700 Mo (2 sur 2)';
    });
    child.stderr.setEncoding('utf8').on('data', (d) => { last = d.trim().split('\n').pop().slice(0, 240) || last; });
    child.on('error', (e) => end(e.message));
    child.on('close', (code) => end(code ? last || `code ${code}` : installed() ? '' : 'le moteur reste introuvable après l’installation.'));
    return status();
  }
  return { status, install };
}
