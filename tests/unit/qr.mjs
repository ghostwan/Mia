// QR code de l'adresse de Mia à distance (native/remote/qr.mjs). Les empreintes ci-dessous sont celles de
// matrices relues avec un décodeur indépendant (jsQR) : un écart veut dire que le code ne se scanne plus.
import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { qrMatrix, qrTerminal } from '../../native/remote/qr.mjs';
import { webUrl } from '../../native/remote/screen.mjs';
import { device } from '../../native/remote/device.mjs';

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

// Journal des sessions : l'appareil se reconnaît (type, navigateur, système, modèle, adresse).
const PIXEL = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
assert.equal(device({ 'user-agent': PIXEL, 'sec-ch-ua-model': '"Pixel 8"', 'sec-ch-ua-mobile': '?1', 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }), 'téléphone, Chrome 142 sur Android (Pixel 8), 203.0.113.7');
assert.equal(device({ 'user-agent': PIXEL }, '::ffff:127.0.0.1'), 'téléphone, Chrome 142 sur Android, 127.0.0.1', 'modèle masqué « K » non affiché');
assert.equal(device({ 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36' }), 'ordinateur, Chrome 142 sur Mac');
assert.equal(device({ 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' }), 'téléphone, Safari 18 sur iPhone');
assert.equal(device({ 'user-agent': 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0' }), 'téléphone, Firefox 133 sur Android');
assert.equal(device({ 'user-agent': 'curl/8.5.0' }), 'ordinateur, curl sur système inconnu');
assert.ok(!/[\n\x1b]/.test(device({ 'user-agent': 'x\n21:00:00 Clé acceptée\x1b[2J', 'sec-ch-ua-model': 'a\nb' })), 'pas de fausse ligne dans le journal');
console.log('qr : ok');
