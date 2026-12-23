// QR code sans dépendance, pour afficher dans le terminal l'adresse de Mia à distance (à scanner avec le
// téléphone). Mode octets, correction d'erreurs de niveau L, versions 1 à 10 (jusqu'à 271 octets).

// Par version : [octets de correction par bloc, [nombre de blocs, octets de données par bloc]…].
const BLOCKS = [null, [7, [1, 19]], [10, [1, 34]], [15, [1, 55]], [20, [1, 80]], [26, [1, 108]], [18, [2, 68]], [20, [2, 78]], [24, [2, 97]], [30, [2, 116]], [18, [2, 68], [2, 69]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// Corps de Galois GF(256) (polynôme 0x11d) pour les codes de Reed-Solomon.
const EXP = new Uint8Array(512); const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** Octets de correction d'un bloc de données. */
function correction(data, count) {
  let gen = [1];
  for (let i = 0; i < count; i++) { const next = new Array(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const rem = new Array(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem.shift();
    rem.push(0);
    for (let j = 0; j < count; j++) rem[j] ^= mul(gen[j + 1], factor);
  }
  return rem;
}

/** Reste d'une division binaire (codes BCH des informations de format et de version). */
function bch(value, bits, poly) {
  let v = value << bits;
  for (let i = Math.floor(Math.log2(v)); i >= bits; i--) if (v & (1 << i)) v ^= poly << (i - bits);
  return (value << bits) | v;
}

/** Matrice du QR code d'un texte : lignes de booléens (true = module sombre). */
export function qrMatrix(text) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  const dataSize = (v) => BLOCKS[v].slice(1).reduce((n, [count, size]) => n + count * size, 0);
  const version = BLOCKS.findIndex((b, v) => b && bytes.length + (v < 10 ? 2 : 3) <= dataSize(v));
  if (version < 0) throw new Error('Texte trop long pour un QR code');
  const [ecSize, ...groups] = BLOCKS[version];

  // Données : mode octets, longueur, octets, fin, remplissage.
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const total = dataSize(version) * 8;
  put(0, Math.min(4, total - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < total; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0));

  // Blocs entrelacés : données, puis correction.
  const blocks = []; let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) { const d = data.slice(at, at + size); at += size; blocks.push({ d, e: correction(d, ecSize) }); }
  const stream = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.d.length)); i++) for (const b of blocks) if (i < b.d.length) stream.push(b.d[i]);
  for (let i = 0; i < ecSize; i++) for (const b of blocks) stream.push(b.e[i]);

  // Motifs fixes.
  const n = 17 + 4 * version;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, dark) => { if (r >= 0 && r < n && c >= 0 && c < n) { m[r][c] = dark; fixed[r][c] = true; } };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) set(r0 + r, c0 + c, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)));
  }
  for (const r of ALIGN[version]) for (const c of ALIGN[version]) {
    if (fixed[r][c]) continue; // coins déjà pris par les repères
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  for (let i = 8; i < n - 8; i++) { if (!fixed[6][i]) set(6, i, i % 2 === 0); if (!fixed[i][6]) set(i, 6, i % 2 === 0); }
  set(n - 8, 8, true);
  // Places réservées aux informations de format et de version (écrites après le masque).
  for (let i = 0; i < 9; i++) { if (!fixed[8][i]) set(8, i, false); if (!fixed[i][8]) set(i, 8, false); }
  for (let i = 0; i < 8; i++) { set(8, n - 1 - i, false); if (i < 7) set(n - 1 - i, 8, false); }
  if (version >= 7) for (let i = 0; i < 18; i++) { set(Math.floor(i / 3), n - 11 + (i % 3), false); set(n - 11 + (i % 3), Math.floor(i / 3), false); }

  // Données en zigzag, de bas en haut, par colonnes de deux ; masque 0 (damier).
  let k = 0;
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) {
      const r = up ? n - 1 - i : i;
      for (const c of [right, right - 1]) {
        if (fixed[r][c]) continue;
        const bit = k < stream.length * 8 ? (stream[k >> 3] >> (7 - (k & 7))) & 1 : 0;
        k++;
        m[r][c] = (bit === 1) !== ((r + c) % 2 === 0);
      }
    }
  }

  // Format (niveau L, masque 0) et version.
  const format = bch(0b01000, 10, 0x537) ^ 0x5412;
  const bit = (v, i) => ((v >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) m[8][i] = bit(format, 14 - i);
  m[8][7] = bit(format, 8); m[8][8] = bit(format, 7); m[7][8] = bit(format, 6);
  for (let i = 0; i <= 5; i++) m[5 - i][8] = bit(format, 5 - i);
  for (let i = 0; i <= 6; i++) m[n - 1 - i][8] = bit(format, 14 - i);
  for (let i = 0; i <= 7; i++) m[8][n - 8 + i] = bit(format, 7 - i);
  if (version >= 7) {
    const info = bch(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) { m[Math.floor(i / 3)][n - 11 + (i % 3)] = bit(info, i); m[n - 11 + (i % 3)][Math.floor(i / 3)] = bit(info, i); }
  }
  return m;
}

/** QR code en caractères pour le terminal : noir sur blanc quel que soit le thème, deux lignes de modules par ligne de texte. */
export function qrTerminal(text, margin = 2) {
  const m = qrMatrix(text);
  const n = m.length;
  const dark = (r, c) => r >= 0 && r < n && c >= 0 && c < n && m[r][c];
  const lines = [];
  for (let r = -margin; r < n + margin; r += 2) {
    let line = '';
    for (let c = -margin; c < n + margin; c++) line += dark(r, c) ? (dark(r + 1, c) ? '█' : '▀') : (dark(r + 1, c) ? '▄' : ' ');
    lines.push(`\x1b[30;47m${line}\x1b[0m`);
  }
  return lines.join('\n');
}
