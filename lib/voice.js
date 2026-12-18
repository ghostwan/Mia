// Voix de Mia : lecture à voix haute des réponses et réponses vocales en réunion.
// Trois moteurs, tous sur l'ordinateur (aucun texte ne part chez un tiers) :
//   - « system » : voix du système via Chrome (speechSynthesis), sans installation ;
//   - « piper » et « kokoro » : voix neuronales, synthétisées par l'hôte natif (native/mia-speak.py) ; la voix
//     est téléchargée une fois, à la demande (réglages). Le texte est découpé en phrases : la suivante est
//     préparée pendant que la précédente est lue, sans saccade.
import { pickVoice, speechChunks, VOICE_TUNING } from './meetask.js';

const HOST = 'com.mia.host';
const IDLE_MS = 5 * 60 * 1000;

/** Voix Piper proposées sans catalogue (hors ligne) ; le catalogue complet vient de rhasspy/piper-voices. */
export const PIPER_DEFAULTS = ['fr_FR-siwis-medium', 'fr_FR-upmc-medium', 'fr_FR-tom-medium', 'en_US-amy-medium', 'en_GB-alba-medium', 'de_DE-thorsten-medium', 'es_ES-davefx-medium', 'it_IT-paola-medium'];
export const PIPER_CATALOG = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/voices.json';
/** Voix Kokoro (un seul fichier pour toutes) : identifiant → langue. */
export const KOKORO_VOICES = {
  ff_siwis: 'Français — Siwis (femme)',
  af_heart: 'Anglais US — Heart (femme)', af_bella: 'Anglais US — Bella (femme)', af_nicole: 'Anglais US — Nicole (femme)', am_michael: 'Anglais US — Michael (homme)',
  bf_emma: 'Anglais GB — Emma (femme)', bm_george: 'Anglais GB — George (homme)',
  ef_dora: 'Espagnol — Dora (femme)', if_sara: 'Italien — Sara (femme)', pf_dora: 'Portugais BR — Dora (femme)',
  jf_alpha: 'Japonais — Alpha (femme)', zf_xiaobei: 'Chinois — Xiaobei (femme)', hf_alpha: 'Hindi — Alpha (femme)',
};
const KOKORO_LANG = { f: 'fr-fr', a: 'en-us', b: 'en-gb', e: 'es', i: 'it', p: 'pt-br', j: 'ja', z: 'cmn', h: 'hi' };

/** Réglages de voix, avec valeurs par défaut (champ absent des anciens réglages ; ancienne voix de réunion reprise). */
export function speechSettings(settings) {
  const s = settings?.speech || {};
  return {
    engine: ['piper', 'kokoro'].includes(s.engine) ? s.engine : 'system',
    piperVoice: s.piperVoice || 'fr_FR-siwis-medium',
    kokoroVoice: KOKORO_VOICES[s.kokoroVoice] ? s.kokoroVoice : 'ff_siwis',
    systemVoice: s.systemVoice ?? settings?.meetingAsk?.voice ?? '',
    speed: Number(s.speed) > 0 ? Number(s.speed) : 1,
    lang: (settings?.transcription?.language || 'fr').slice(0, 2) || 'fr',
  };
}

// ---------- Hôte natif ----------
let port = null;
let idle = 0;
const waiting = new Map();
let onStatus = null;
function connect() {
  clearTimeout(idle);
  idle = setTimeout(() => { if (!waiting.size) { try { port?.disconnect(); } catch { /* déjà fermé */ } port = null; } }, IDLE_MS);
  if (port) return port;
  port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener((m) => {
    if (m.spoken) {
      const w = waiting.get(m.spoken.id);
      waiting.delete(m.spoken.id);
      if (m.spoken.error) w?.reject(new Error(m.spoken.error)); else w?.resolve(m.spoken);
    } else if (m.speakStatus) onStatus?.(m.speakStatus);
    else if (m.speakFatal) { for (const w of waiting.values()) w.reject(new Error(m.speakFatal)); waiting.clear(); }
  });
  port.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message || '';
    const error = new Error(/not found|introuvable/i.test(reason) ? "L'hôte natif de Mia n'est pas installé : installez les outils de Mia." : `La synthèse vocale s'est arrêtée. ${reason}`.trim());
    for (const w of waiting.values()) w.reject(error);
    waiting.clear();
    port = null;
  });
  return port;
}
function request(payload) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    waiting.set(id, { resolve, reject });
    try { connect().postMessage({ speak: { ...payload, id } }); } catch (e) { waiting.delete(id); reject(e); }
  });
}

/** Télécharge (une fois) la voix d'un moteur neuronal ; `status(texte)` suit l'avancement. */
export function downloadVoice(engine, voice, status) {
  onStatus = status;
  return request({ op: 'download', engine, voice }).finally(() => { onStatus = null; });
}
/** Voix déjà téléchargées : { piper: [noms], kokoro: bool }. */
export const installedVoices = () => request({ op: 'installed' }).then((r) => r.voices);

function synthesize(text, sp) {
  const voice = sp.engine === 'piper' ? sp.piperVoice : sp.kokoroVoice;
  return request({ op: 'speak', engine: sp.engine, voice, lang: KOKORO_LANG[voice[0]] || 'fr-fr', text, speed: sp.speed })
    .then((r) => `data:audio/wav;base64,${r.wav}`);
}

/**
 * Lit un texte (Markdown accepté) avec la voix réglée. `max` : longueur des morceaux. Renvoie { stop() } ;
 * `onEnd()` à la fin (ou à l'arrêt), `onError(message)` si la voix neuronale échoue (la voix du système prend
 * alors le relais), `onStart()` quand le son commence.
 */
export function speakText(markdown, settings, { onEnd = () => {}, onError = () => {}, onStart = () => {}, max } = {}) {
  const sp = speechSettings(settings);
  let stopped = false;
  let current = null;
  let fallback = null;
  const finish = () => { if (!stopped) { stopped = true; onEnd(); } };
  const handle = { stop() { if (stopped) return; stopped = true; current?.pause(); fallback?.stop(); globalThis.speechSynthesis?.cancel(); onEnd(); } };

  const system = () => {
    const synth = globalThis.speechSynthesis;
    const voice = synth && pickVoice(synth.getVoices(), sp.lang, sp.systemVoice);
    const parts = speechChunks(markdown, max || 220);
    if (!voice || !parts.length) { onError(voice ? '' : 'Aucune voix installée sur cet ordinateur dans cette langue (Mia n’utilise pas de voix en ligne).'); finish(); return; }
    synth.cancel();
    onStart();
    parts.forEach((part, i) => {
      const u = Object.assign(new SpeechSynthesisUtterance(part), VOICE_TUNING);
      u.voice = voice; u.lang = voice.lang;
      if (i === parts.length - 1) u.onend = finish;
      u.onerror = finish;
      synth.speak(u);
    });
  };

  if (sp.engine === 'system') { system(); return handle; }

  // Voix neuronale : chaque phrase est synthétisée pendant que la précédente est lue.
  (async () => {
    const parts = speechChunks(markdown, max || 400);
    if (!parts.length) return finish();
    try {
      let next = synthesize(parts[0], sp);
      for (let i = 0; i < parts.length && !stopped; i++) {
        const url = await next;
        if (stopped) return;
        next = i + 1 < parts.length ? synthesize(parts[i + 1], sp) : null;
        next?.catch(() => {});
        current = new Audio(url);
        if (i === 0) onStart();
        await new Promise((resolve, reject) => { current.onended = resolve; current.onerror = () => reject(new Error('lecture du son impossible')); current.play().catch(reject); });
      }
      finish();
    } catch (e) {
      if (stopped) return;
      onError(`${sp.engine === 'piper' ? 'Piper' : 'Kokoro'} : ${e.message} — voix du système à la place.`);
      fallback = { stop() {} };
      system();
    }
  })();
  return handle;
}
