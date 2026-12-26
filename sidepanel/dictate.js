// Dictée dans la saisie du chat : le micro est transcrit par le moteur de transcription de Mia
// (local par défaut : le son ne quitte pas la machine). Le texte s'insère au fil des pauses, sans envoyer.
import { createTranscriber, encodeWav } from '../lib/transcribe.js';
import { withCombo, dictationCombo } from '../lib/asrcombos.js';
import { applyLexicon } from '../lib/lexicon.js';

const RATE = 16000;     // trames de 100 ms (record/pcm-worklet.js)
const MAX_FRAMES = 250; // 25 s : un morceau plus long est transcrit même sans pause
const LIMIT_MS = 5 * 60 * 1000;
const IDLE_MS = 5 * 60 * 1000; // moteur gardé chargé entre deux dictées (le modèle local met plusieurs secondes à charger)

// Réglages du moteur pour la dictée : sa propre combinaison modèle + langue, qui ne suit pas le dernier choix
// de l'enregistreur (une réunion transcrite en anglais ne fait pas dicter en anglais).
const forDictation = (settings) => withCombo(settings, dictationCombo(settings));

// Moteur de transcription partagé : lancé au survol du micro ou au premier clic, réutilisé tant que les
// réglages de transcription ne changent pas, arrêté après IDLE_MS sans dictée.
let warm = null; // { key, transcriber, timer }
function transcriberFor(settings) {
  const key = JSON.stringify({ ...settings.transcription, lexicon: undefined }); // le lexique s'applique après le moteur
  if (warm && warm.key === key) { clearTimeout(warm.timer); return warm.transcriber; }
  warm?.transcriber.close();
  const transcriber = createTranscriber(settings);
  const entry = { key, transcriber, timer: 0 };
  warm = entry;
  transcriber.ready.catch(() => { if (warm === entry) warm = null; });
  return transcriber;
}
function idle(transcriber) {
  if (warm?.transcriber !== transcriber) { transcriber.close(); return; }
  clearTimeout(warm.timer);
  warm.timer = setTimeout(() => { if (warm?.transcriber === transcriber) { transcriber.close(); warm = null; } }, IDLE_MS);
}
function drop(transcriber) {
  if (warm?.transcriber === transcriber) { clearTimeout(warm.timer); warm = null; }
  transcriber.close();
}

/**
 * Branche la dictée sur un bouton. `onText(texte)` reçoit chaque morceau transcrit,
 * `onError(message)` les erreurs, `onState('off'|'listening'|'working')` l'état du bouton,
 * `onLevel(niveau)` le niveau du micro (0 à 1) toutes les 100 ms pendant l'écoute.
 */
export function mountDictation(button, { getSettings, onText, onError, onState = () => {}, onLevel = () => {} }) {
  let rec = null;
  const setState = (s) => {
    button.classList.toggle('on', s === 'listening');
    button.classList.toggle('busy', s === 'working');
    button.title = s === 'listening' ? 'Arrêter la dictée' : s === 'working' ? 'Transcription en cours…' : 'Dicter (transcription locale)';
    onState(s);
  };
  setState('off');
  button.addEventListener('click', () => (rec ? stop() : start()));
  // Préchargement : le survol (ou le focus clavier) du micro lance le moteur, prêt quand on clique.
  const prewarm = async () => { if (!rec) idle(transcriberFor(forDictation(await getSettings()))); };
  button.addEventListener('pointerenter', prewarm);
  button.addEventListener('focus', prewarm);

  // Mia à distance (page servie à un téléphone) : la reconnaissance vocale du navigateur transcrit au fil de
  // la parole, sans moteur à charger. Le son passe alors par le service vocal du navigateur, pas par Mia.
  let speechFailed = false;
  function startSpeech(Speech) {
    const speech = new Speech();
    const session = { speech };
    speech.lang = navigator.language || 'fr-FR';
    speech.continuous = true;
    speech.interimResults = false;
    speech.onresult = async (e) => {
      const lexicon = (await getSettings()).transcription?.lexicon;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i].isFinal ? e.results[i][0].transcript.trim() : '';
        if (text) onText(applyLexicon(text, lexicon));
      }
    };
    speech.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed') { onError('Micro refusé : autorisez-le pour ce site dans le navigateur, puis réessayez.'); return; }
      // Service vocal absent (Brave le coupe) : les essais suivants passent par le moteur de transcription.
      speechFailed = true;
      onError('La dictée du navigateur n’est pas disponible ici : utilisez la touche micro du clavier, ou ouvrez Mia dans Chrome.');
    };
    speech.onend = () => { if (rec === session) { rec = null; setState('off'); } };
    rec = session;
    try { speech.start(); } catch (err) { rec = null; speechFailed = true; onError(err?.message || String(err)); return; }
    setState('listening');
  }

  async function start() {
    if (button.classList.contains('busy')) return;
    const Speech = document.documentElement.classList.contains('mia-remote') && !speechFailed && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (Speech) { startSpeech(Speech); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      if (e.name !== 'NotAllowedError') { onError(`Micro indisponible (${e.message}).`); return; }
      // Le panneau latéral ne peut pas afficher la demande d'accès au micro : un onglet de Mia s'en charge.
      const denied = (await navigator.permissions?.query({ name: 'microphone' }).catch(() => null))?.state === 'denied';
      if (denied) { onError("Micro bloqué pour Mia : autorisez-le dans les réglages du site de l'extension, puis réessayez."); return; }
      chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/mic.html') });
      onError("Autorisez le micro dans l'onglet qui vient de s'ouvrir, puis recliquez sur le micro.");
      return;
    }
    const transcriber = transcriberFor(forDictation(await getSettings()));
    const ctx = new AudioContext({ sampleRate: RATE });
    const session = { stream, ctx, transcriber, frames: [], speech: 0, silence: 0, noise: 0.01, queue: Promise.resolve(), failed: false };
    rec = session;
    transcriber.ready.catch((err) => fail(session, err));
    try {
      await ctx.audioWorklet.addModule('../record/pcm-worklet.js');
    } catch (err) { fail(session, err); return; }
    if (rec !== session) return;
    session.node = new AudioWorkletNode(ctx, 'pcm-frames', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    session.node.port.onmessage = (m) => frame(session, m.data);
    ctx.createMediaStreamSource(stream).connect(session.node);
    session.timer = setTimeout(() => { if (rec === session) stop(); }, LIMIT_MS);
    setState('listening');
  }

  function frame(session, data) {
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    onLevel(Math.min(1, Math.sqrt(rms / 0.3))); // voix normale ≈ mi-hauteur, voix forte = plein
    const voiced = rms > Math.max(0.012, session.noise * 3);
    if (!voiced) session.noise = session.noise * 0.95 + rms * 0.05;
    session.frames.push(data);
    if (voiced) { session.speech++; session.silence = 0; } else session.silence++;
    // Avant la première parole, on ne garde qu'un court amorçage.
    if (!session.speech) { if (session.frames.length > 5) session.frames.shift(); return; }
    if ((session.speech >= 5 && session.silence >= 7 && session.frames.length >= 20) || session.frames.length >= MAX_FRAMES) flush(session);
  }

  function flush(session) {
    if (!session.speech || session.failed) { session.frames = []; session.speech = 0; return; }
    const samples = new Float32Array(session.frames.length * 1600);
    session.frames.forEach((f, i) => samples.set(f, i * 1600));
    session.frames = []; session.speech = 0; session.silence = 0;
    const wav = encodeWav(samples, RATE);
    session.queue = session.queue
      .then(() => (session.failed ? '' : session.transcriber.transcribe(wav)))
      .then(async (text) => { if (text?.trim()) onText(applyLexicon(text.trim(), (await getSettings()).transcription?.lexicon)); })
      .catch((err) => fail(session, err));
  }

  function release(session) {
    clearTimeout(session.timer);
    try { session.node?.disconnect(); } catch { /* déjà débranché */ }
    session.stream.getTracks().forEach((t) => t.stop());
    session.ctx.close().catch(() => {});
  }

  function fail(session, err) {
    if (session.failed) return;
    session.failed = true;
    onError(err?.message || String(err));
    if (rec === session) { rec = null; release(session); }
    drop(session.transcriber);
    setState('off');
  }

  async function stop() {
    const session = rec;
    if (!session) return;
    if (session.speech) { session.speech.stop(); return; } // la fin arrive par onend, après le dernier morceau
    rec = null;
    release(session);
    flush(session);
    setState('working');
    await session.queue;
    idle(session.transcriber);
    if (!rec) setState('off');
  }

  return { stop: () => rec && stop(), get active() { return !!rec; } };
}
