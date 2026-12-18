// Transcription de la parole : un morceau d'audio (WAV 16 kHz mono) -> du texte.
// Deux moteurs : un modèle local piloté par l'hôte natif de Mia (Parakeet par défaut),
// ou un serveur compatible avec l'API de transcription d'OpenAI (local ou d'entreprise).

const HOST = 'com.mia.host';

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Échantillons flottants (-1..1) -> fichier WAV PCM 16 bits mono. */
export function encodeWav(samples, sampleRate = 16000) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const ascii = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(view.buffer);
}

function localTranscriber({ model, language }, onStatus) {
  let port;
  let fatal = null;
  const waiting = new Map();
  let readyResolve; let readyReject;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  ready.catch(() => {});
  const fail = (message) => {
    fatal = new Error(message);
    readyReject(fatal);
    for (const { reject } of waiting.values()) reject(fatal);
    waiting.clear();
  };
  try {
    port = chrome.runtime.connectNative(HOST);
  } catch (e) {
    fail(`Hôte natif de Mia indisponible : ${e.message}`);
  }
  port?.onMessage.addListener((msg) => {
    if (msg.transcribeReady) readyResolve(`Modèle local ${msg.transcribeReady.model}${msg.transcribeReady.voice ? ', reconnaissance des voix' : ''}`);
    else if (msg.transcribeStatus) onStatus?.(msg.transcribeStatus);
    else if (msg.transcribeFatal) fail(msg.transcribeFatal);
    else if (msg.transcribed) {
      const w = waiting.get(msg.transcribed.id);
      waiting.delete(msg.transcribed.id);
      if (msg.transcribed.error) w?.reject(new Error(msg.transcribed.error)); else w?.resolve({ text: msg.transcribed.text || '', emb: msg.transcribed.emb || null });
    }
  });
  port?.onDisconnect.addListener(() => {
    const reason = chrome.runtime.lastError?.message || '';
    fail(/not found|introuvable/i.test(reason)
      ? "L'hôte natif de Mia n'est pas installé : lancez la commande d'installation indiquée dans les réglages (rubrique Transcription)."
      : `La transcription locale s'est arrêtée. ${reason}`.trim());
  });
  port?.postMessage({ transcribeStart: { model } });
  return {
    ready,
    /** Texte et, si `voice`, empreinte vocale du morceau (null quand le modèle de voix n'est pas installé). */
    analyze(wav, { voice = false } = {}) {
      if (fatal) return Promise.reject(fatal);
      const id = crypto.randomUUID();
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        port.postMessage({ transcribe: { id, wav: toBase64(wav), language, voice } });
      });
    },
    async transcribe(wav) { return (await this.analyze(wav)).text; },
    close() { try { port?.disconnect(); } catch { /* déjà fermé */ } },
  };
}

function apiTranscriber({ api, language }) {
  const root = (api.baseUrl || '').trim().replace(/\/+$/, '');
  return {
    ready: root ? Promise.resolve(`Serveur ${new URL(root).host}`) : Promise.reject(new Error("Renseignez l'URL du serveur de transcription dans les réglages.")),
    async transcribe(wav) {
      const form = new FormData();
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'audio.wav');
      form.append('model', api.model || 'whisper-1');
      form.append('response_format', 'json');
      if (language) form.append('language', language);
      let res;
      try {
        res = await fetch(`${root}/audio/transcriptions`, { method: 'POST', body: form, headers: api.apiKey ? { Authorization: `Bearer ${api.apiKey}` } : {} });
      } catch (e) {
        throw new Error(`Serveur de transcription injoignable (${e.message}).`);
      }
      if (!res.ok) throw new Error(`Le serveur de transcription a répondu ${res.status} : ${(await res.text()).slice(0, 200)}`);
      return ((await res.json()).text || '').trim();
    },
    // Un serveur de transcription ne renvoie pas d'empreinte vocale : pas de reconnaissance des voix.
    async analyze(wav) { return { text: await this.transcribe(wav), emb: null }; },
    close() {},
  };
}

/**
 * @returns {{ ready: Promise<string>, transcribe(wav: Uint8Array): Promise<string>, analyze(wav: Uint8Array, options?: {voice: boolean}): Promise<{text: string, emb: number[]|null}>, close(): void }}
 */
export function createTranscriber(settings, onStatus) {
  const t = settings.transcription;
  return t.engine === 'api' ? apiTranscriber(t) : localTranscriber(t, onStatus);
}
