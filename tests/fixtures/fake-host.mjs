#!/usr/bin/env node
// Faux hôte natif : parle le protocole de native/mia-host.mjs sans Python ni modèle.
// Chaque morceau reçu devient « Parole N. » (ou le N-ième texte de FAKE_TEXTS, séparés par « | ») ; l'empreinte vocale
// alterne entre deux voix selon FAKE_VOICES.
let buffer = Buffer.alloc(0); let n = 0;
const send = (msg) => { const body = Buffer.from(JSON.stringify(msg)); const head = Buffer.alloc(4); head.writeUInt32LE(body.length); process.stdout.write(Buffer.concat([head, body])); };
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
