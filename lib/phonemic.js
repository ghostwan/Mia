// Micro du téléphone pour Mia à distance : le son part, par morceaux de 300 ms, vers la machine qui le transcrit.
// Chargé par native/remote/chat.js : aucun appel chrome.* ici.
const RATE = 16000;
const TAIL_MS = 250; // le dernier mot est souvent encore en route quand on touche le bouton

/** Trames flottantes → PCM 16 bits en base64. */
export function packPcm(frames) {
  const out = new Int16Array(frames.reduce((n, f) => n + f.length, 0));
  let at = 0;
  for (const f of frames) for (const v of f) out[at++] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
/** L'inverse, en trames de `size` échantillons (un reste incomplet est ignoré : l'envoi se fait par trames entières). */
export function unpackPcm(b64, size = 1600) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
  const frames = [];
  for (let i = 0; i + size <= pcm.length; i += size) frames.push(Float32Array.from(pcm.subarray(i, i + size), (v) => v / 32767));
  return frames;
}

/** Ouvre le micro ; `onAudio(base64)` et `onLevel(0 à 1)`. Renvoie { stop() } (attend le dernier morceau). */
export async function openMic({ onAudio, onLevel }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  let ctx;
  const release = () => { stream.getTracks().forEach((t) => t.stop()); ctx?.close().catch(() => {}); };
  let held = [];
  const flush = () => { if (held.length) onAudio(packPcm(held)); held = []; };
  try {
    ctx = new AudioContext({ sampleRate: RATE });
    await ctx.audioWorklet.addModule('/record/pcm-worklet.js');
    const node = new AudioWorkletNode(ctx, 'pcm-frames', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    node.port.onmessage = ({ data }) => {
      let sum = 0;
      for (const v of data) sum += v * v;
      onLevel(Math.min(1, Math.sqrt(Math.sqrt(sum / data.length) / 0.3)));
      held.push(data);
      if (held.length >= 3) flush();
    };
    ctx.createMediaStreamSource(stream).connect(node);
    if (ctx.state === 'suspended') await ctx.resume();
  } catch (e) { release(); throw e; }
  let stopped = null;
  return { stop: () => (stopped ||= new Promise((ok) => { setTimeout(() => { release(); flush(); ok(); }, TAIL_MS); })) };
}
