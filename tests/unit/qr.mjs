// QR code de l'adresse de Mia à distance (native/remote/qr.mjs). Les empreintes ci-dessous sont celles de
// matrices relues avec un décodeur indépendant (jsQR) : un écart veut dire que le code ne se scanne plus.
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { qrMatrix, qrTerminal } from '../../native/remote/qr.mjs';
import { webUrl } from '../../native/remote/screen.mjs';

const print = (text) => { const m = qrMatrix(text); return [(m.length - 17) / 4, createHash('sha256').update(m.map((r) => r.map((b) => +b).join('')).join('\n')).digest('hex').slice(0, 12)]; };
assert.deepEqual(print('A'), [1, 'f195dbbdf146']);
assert.deepEqual(print('http://127.0.0.1:8377/?k=abc'), [2, '5d7abcf6e1ae']);
// Adresse d'un Codespace avec sa clé : deux blocs de correction.
assert.deepEqual(print('https://exemple-de-nom-de-codespace-x7v9q4r5wgh2pq9-8377.app.github.dev/?k=z6msaceAYIlJJebd_lIZoSG45b2Qk1D_'), [6, 'a57487bae464']);
assert.deepEqual(print('é'.repeat(60)), [6, '89750fb8209b'], 'longueur comptée en octets');
assert.deepEqual(print('x'.repeat(140)), [7, '095fcd0a1fbb'], 'information de version à partir de la version 7');
assert.deepEqual(print('z'.repeat(271)), [10, '8579a5955f8b'], 'blocs de tailles différentes');
assert.throws(() => qrMatrix('z'.repeat(272)), /trop long/);

// Terminal : marge claire autour, une ligne de texte pour deux lignes de modules, noir sur blanc imposé.
const lines = qrTerminal('A').split('\n');
assert.equal(lines.length, Math.ceil((21 + 4) / 2));
assert.ok(lines.every((l) => l.startsWith('\x1b[30;47m') && l.endsWith('\x1b[0m') && l.length === 8 + 25 + 4));
assert.match(lines[0], /^\x1b\[30;47m {25}\x1b\[0m$/);

// Adresse ouverte dans le Chromium distant : pages web seulement.
assert.equal(webUrl('outlook.office.com/mail'), 'https://outlook.office.com/mail');
assert.equal(webUrl(' http://127.0.0.1:8080/x '), 'http://127.0.0.1:8080/x');
for (const bad of ['', 'file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'pas une adresse', 'localhost']) assert.equal(webUrl(bad), null, bad);
console.log('qr : ok');
