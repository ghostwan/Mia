#!/usr/bin/env node
// Faux hôte natif : parle le protocole de native/mia-host.mjs sans Python ni modèle.
// Chaque morceau reçu devient « Parole N. » (ou le N-ième texte de FAKE_TEXTS, séparés par « | ») ; l'empreinte vocale
// alterne entre deux voix selon FAKE_VOICES.
// Moteur lent ou muet : FAKE_READY_GATE et FAKE_REPLY_GATE désignent chacune un fichier ; tant qu'il n'existe pas, le
// moteur ne se dit pas prêt (ou ne rend aucun morceau), sans fermer le port. Le test crée le fichier pour le libérer.
import { existsSync } from 'node:fs';

let buffer = Buffer.alloc(0); let n = 0;
const write = (msg) => { const body = Buffer.from(JSON.stringify(msg)); const head = Buffer.alloc(4); head.writeUInt32LE(body.length); process.stdout.write(Buffer.concat([head, body])); };
const held = []; // messages retenus par un fichier absent, dans l'ordre
const release = () => { for (let i = 0; i < held.length;) { if (existsSync(held[i].gate)) write(held.splice(i, 1)[0].msg); else i++; } };
const send = (msg) => {
  const gate = msg.transcribeReady ? process.env.FAKE_READY_GATE : msg.transcribed ? process.env.FAKE_REPLY_GATE : '';
  if (!gate) return write(msg);
  held.push({ gate, msg }); release();
};
if (process.env.FAKE_READY_GATE || process.env.FAKE_REPLY_GATE) setInterval(release, 50);
const VOICES = { a: [1, 0, 0], b: [0, 1, 0] };
const order = (process.env.FAKE_VOICES || 'a').split('');
const texts = process.env.FAKE_TEXTS ? process.env.FAKE_TEXTS.split('|') : null;
process.stdin.on('data', (data) => {
  buffer = Buffer.concat([buffer, data]);
  while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE(0)) {
    const len = buffer.readUInt32LE(0);
    const msg = JSON.parse(buffer.subarray(4, 4 + len).toString());
    buffer = buffer.subarray(4 + len);
    if (msg.transcribeStart) {
      if (process.env.FAKE_FAIL) send({ transcribeFatal: 'Transcription locale non installée (test).' });
      else send({ transcribeReady: { model: msg.transcribeStart.model, voice: true } });
    } else if (msg.transcribe) {
      const bytes = Buffer.from(msg.transcribe.wav, 'base64').length;
      const voice = order[n % order.length]; n++;
      send({ transcribed: { id: msg.transcribe.id, text: bytes > 44 + 16000 ? (texts ? texts[(n - 1) % texts.length] : `${msg.transcribe.language ? `(${msg.transcribe.language}) ` : ''}Parole ${n}.`) : '', emb: msg.transcribe.voice ? VOICES[voice] : null } });
    }
  }
});
process.stdin.on('end', () => process.exit(0));
