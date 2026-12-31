// Dictée dans la saisie du chat : le micro est transcrit par le moteur de transcription de Mia
// (local par défaut : le son ne quitte pas la machine). Le texte s'insère au fil des pauses, sans envoyer, et se
// précise à chaque pause : la phrase entière est retranscrite (lib/dictation.js).
import { createTranscriber, encodeWav } from '../lib/transcribe.js';
import { withCombo, dictationCombo, dictationLang, phoneCombo, phoneDictation } from '../lib/asrcombos.js';
import { applyLexicon } from '../lib/lexicon.js';
import { listen, speechLang } from '../lib/speech.js';
import { unpackPcm } from '../lib/phonemic.js';
import { createSplitter, joinFrames } from '../lib/dictation.js';

const RATE = 16000;
const TAIL_MS = 250; // après le clic d'arrêt, le micro écoute encore un instant : le dernier mot est souvent en route
const LIMIT_MS = 5 * 60 * 1000;
const LOST_MS = 15 * 1000; // plus de son du téléphone (page fermée, réseau perdu) : la dictée se termine
const PHONE_IDLE_MS = 20 * 60 * 1000; // sur une petite machine distante, le chargement peut prendre une vingtaine de secondes
const IDLE_MS = 5 * 60 * 1000; // moteur gardé chargé entre deux dictées (le modèle local met plusieurs secondes à charger)

// Réglages du moteur pour la dictée : sa propre combinaison modèle + langue, qui ne suit pas le dernier choix
// de l'enregistreur (une réunion transcrite en anglais ne fait pas dicter en anglais).
const forDictation = (settings) => withCombo(settings, dictationCombo(settings));

// Moteur de transcription partagé : lancé au survol du micro ou au premier clic, réutilisé tant que les
// réglages de transcription ne changent pas, arrêté après IDLE_MS sans dictée.
let warm = null; // { key, transcriber, timer }
function transcriberFor(settings, onStatus) {
  const key = JSON.stringify({ ...settings.transcription, lexicon: undefined }); // le lexique s'applique après le moteur
  if (warm && warm.key === key) { clearTimeout(warm.timer); return warm.transcriber; }
  warm?.transcriber.close();
  const transcriber = createTranscriber(settings, onStatus);
  const entry = { key, transcriber, timer: 0 };
  warm = entry;
  transcriber.ready.catch(() => { if (warm === entry) warm = null; });
  return transcriber;
}
function idle(transcriber, ms = IDLE_MS) {
  if (warm?.transcriber !== transcriber) { transcriber.close(); return; }
  clearTimeout(warm.timer);
  warm.timer = setTimeout(() => { if (warm?.transcriber === transcriber) { transcriber.close(); warm = null; } }, ms);
}
function drop(transcriber) {
  if (warm?.transcriber === transcriber) { clearTimeout(warm.timer); warm = null; }
  transcriber.close();
}

/**
 * Branche la dictée sur un bouton. `onText(texte, provisoire)` écrit un passage transcrit et renvoie de quoi le
 * remplacer (`provisoire` au prochain appel), ou null si l'utilisateur a changé ce texte entre-temps ;
 * `onError(message)` les erreurs, `onState('off'|'listening'|'working')` l'état du bouton,
 * `onLevel(niveau)` le niveau du micro (0 à 1) toutes les 100 ms pendant l'écoute, `onSpoken(texte)` la fin d'une
 * dictée par le navigateur (lexique à appliquer), `onStatus(texte)` le chargement du moteur, `onSend()` l'envoi demandé
 * par le téléphone une fois tout transcrit.
 */
export function mountDictation(button, { getSettings, onText, onError, onState = () => {}, onLevel = () => {}, onSpoken = () => {}, onStatus = () => {}, onSend = () => {} }) {
  let rec = null;
  const setState = (s) => {
    button.classList.toggle('on', s === 'listening');
    button.classList.toggle('busy', s === 'working');
    button.title = s === 'listening' ? 'Arrêter la dictée' : s === 'working' ? 'Transcription en cours…' : 'Dicter (transcription locale)';
    onState(s);
  };
  setState('off');
  // Langue de la dictée, lue aussi par le téléphone (native/remote/chat.js), qui n'a pas les réglages.
  let lang = 'fr';
  const readLang = async (s) => {
    s ||= await getSettings();
    lang = dictationLang(s);
    button.dataset.speech = lang;
    // Serveur de transcription réglé : le son du téléphone peut passer par lui, sans moteur sur la machine.
    button.toggleAttribute('data-server', s.transcription.engine === 'api' && !!s.transcription.api?.baseUrl);
    // Navigateur choisi pour le téléphone : rien ne se charge ici, et le moteur préparé pour lui libère sa mémoire.
    const browser = phoneDictation(s) === 'browser';
    if (browser !== button.hasAttribute('data-browser')) delete button.dataset.micFailed; // nouveau choix : nouvel essai
    button.toggleAttribute('data-browser', browser);
    if (browser && warm?.phone && !rec) drop(warm.transcriber);
  };
  readLang();
  chrome.storage.onChanged.addListener((c) => { if (c.settings?.newValue?.transcription) readLang(c.settings.newValue); });
  button.addEventListener('click', () => (rec ? stop() : start()));
  // Préchargement : le survol (ou le focus clavier) du micro lance le moteur, prêt quand on clique.
  const prewarm = async () => { if (!rec) idle(transcriberFor(forDictation(await getSettings()))); };
  button.addEventListener('pointerenter', prewarm);
  button.addEventListener('focus', prewarm);

  // Mia à distance (page servie à un téléphone) : la reconnaissance vocale du navigateur transcrit au fil de
  // la parole, sans moteur à charger. Le son passe alors par le service vocal du navigateur, pas par Mia.
  let speechFailed = false;
  function startSpeech(Speech) {
    const session = {};
    let said = '';
    try {
      session.speech = listen(Speech, {
        lang: speechLang(lang),
        write(text, live) { const next = onText(text, live); if (next) said = next.text.trim(); return next; },
        onError(code) {
          if (code === 'not-allowed') { onError('Micro refusé : autorisez-le pour ce site dans le navigateur, puis réessayez.'); return; }
          // Service vocal absent (Brave le coupe) : les essais suivants passent par le moteur de transcription.
          speechFailed = true;
          onError('La dictée du navigateur n’est pas disponible ici : utilisez la touche micro du clavier, ou ouvrez Mia dans Chrome.');
        },
        onEnd() { onSpoken(said); if (rec === session) { rec = null; setState('off'); } },
      });
    } catch (err) { speechFailed = true; onError(err?.message || String(err)); return; }
    rec = session;
    setState('listening');
  }

  // Mia à distance : le micro est sur le téléphone, le moteur ici. Le son arrive par l'événement « mia:mic »
  // (native/remote/mirror-agent.js) : { warm } au retour sur le chat (moteur préparé), { mic, on: true }, puis { mic, pcm }…, puis { mic, on: false, send }.
  function startPhone(mic) {
    if (rec) return; // une dictée à la fois, même avec deux appareils
    const session = { mic, splitter: createSplitter(), failed: false };
    rec = session;
    button.dataset.mic = mic; // suivi par le téléphone : il coupe son micro si la dictée s'arrête ici
    delete button.dataset.micFailed;
    session.queue = getSettings().then((s) => {
      session.transcriber = transcriberFor(withCombo(s, phoneCombo(s)), (text) => { if (rec === session) onStatus(text); });
      if (warm) warm.phone = true;
      return session.transcriber.ready;
    }).then(() => { if (rec === session) onStatus(''); }).catch((err) => fail(session, err));
    session.timer = setTimeout(() => { if (rec === session) stop(); }, LIMIT_MS);
    session.lost = setTimeout(() => { if (rec === session) stop(); }, LOST_MS);
    setState('listening');
  }
  // Préparation manquée (mémoire de la machine…) : dite une fois et pas retentée à chaque retour sur le chat.
  function preparedForPhone() {
    if (!warm || warm.phone) return;
    warm.phone = true;
    warm.transcriber.ready.catch((err) => { if (!rec) { button.dataset.micFailed = '1'; onError(`${err.message} La dictée passe par le navigateur du téléphone.`); } });
  }
  button.addEventListener('mia:mic', async ({ detail }) => {
    if (detail.warm) { if (!rec) { const s = await getSettings(); if (!rec && phoneDictation(s) !== 'browser') { idle(transcriberFor(withCombo(s, phoneCombo(s))), PHONE_IDLE_MS); preparedForPhone(); } } return; }
    if (detail.on) { startPhone(detail.mic); return; }
    const session = rec;
    if (session?.mic !== detail.mic) return;
    if (detail.pcm) {
      clearTimeout(session.lost);
      session.lost = setTimeout(() => { if (rec === session) stop(); }, LOST_MS);
      for (const data of unpackPcm(detail.pcm)) frame(session, data);
      return;
    }
    await stop();
    if (detail.send && !session.failed) onSend();
  });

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
    const session = { stream, ctx, transcriber, splitter: createSplitter(), queue: Promise.resolve(), failed: false };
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
    const heard = session.splitter.push(data);
    if (rec === session) onLevel(Math.min(1, Math.sqrt(heard.level / 0.3))); // voix normale ≈ mi-hauteur, voix forte = plein
    if (heard.closed) write(session, heard.closed);
    else if (heard.pause) write(session, session.splitter.passage);
  }

  // Transcrit le passage tel qu'il est maintenant. Une demande déjà en attente pour lui prendra le son le plus récent.
  function write(session, passage) {
    passage.want = passage.frames.length;
    if (passage.waiting) return;
    passage.waiting = true;
    session.queue = session.queue.then(async () => {
      passage.waiting = false;
      if (session.failed) return;
      const to = passage.want;
      if (passage.last <= (passage.done || 0)) return; // rien dit depuis la dernière fois
      const read = async () => {
        const text = (await session.transcriber.transcribe(encodeWav(joinFrames(passage.frames, passage.from || 0, to), RATE)))?.trim();
        return text ? applyLexicon(text, (await getSettings()).transcription?.lexicon) : '';
      };
      let text = await read();
      let live = text && onText(text, passage.live);
      if (text && !live) {
        // Texte corrigé, effacé ou envoyé pendant la dictée : il reste tel quel, seule la suite s'ajoute.
        Object.assign(passage, { from: passage.done, live: null });
        text = await read();
        live = text && onText(text, null);
      }
      if (live) passage.live = live;
      passage.done = to;
    }).catch((err) => fail(session, err));
  }

  function release(session) {
    if (session.released) return;
    session.released = true;
    clearTimeout(session.timer); clearTimeout(session.lost);
    if (session.mic && button.dataset.mic === session.mic) delete button.dataset.mic;
    if (session.mic) return;
    try { session.node?.disconnect(); } catch { /* déjà débranché */ }
    session.stream.getTracks().forEach((t) => t.stop());
    session.ctx.close().catch(() => {});
  }

  function fail(session, err) {
    if (session.failed) return;
    session.failed = true;
    onError(err?.message || String(err));
    if (rec === session) rec = null;
    release(session);
    if (session.mic) button.dataset.micFailed = '1'; // le téléphone repasse à la reconnaissance de son navigateur
    if (session.transcriber) drop(session.transcriber);
    setState('off');
  }

  async function stop() {
    const session = rec;
    if (!session) return;
    if (session.speech) { session.speech.stop(); return; } // la fin arrive par onend, après le dernier morceau
    rec = null;
    setState('working');
    if (!session.mic) await new Promise((resolve) => setTimeout(resolve, TAIL_MS)); // le téléphone l'a déjà attendu
    release(session);
    const last = session.splitter.end();
    if (last) write(session, last);
    await session.queue;
    if (session.transcriber && !session.failed) idle(session.transcriber, session.mic ? PHONE_IDLE_MS : IDLE_MS);
    if (!rec) setState('off');
  }

  return { stop: () => rec && stop(), get active() { return !!rec; } };
}
