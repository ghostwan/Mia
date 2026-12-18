// Lecture du texte d'un PDF, sans dépendance : objets (et flux d'objets), arbre des pages, flux de contenu
// décompressés par le navigateur, opérateurs de texte (Tj, TJ, ', "), polices décodées par leur table
// ToUnicode, leur tableau /Differences ou l'encodage WinAnsi. Ne lit pas le texte d'un PDF scanné (images)
// ni d'un PDF chiffré.

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));
const table = (enc) => [...new TextDecoder(enc).decode(Uint8Array.from({ length: 256 }, (_, i) => i))];
const WIN = table('windows-1252'); const MAC = table('macintosh');

/** Octets → chaîne binaire (un caractère par octet), pour chercher la structure du fichier. */
function binary(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}

/** Décompression zlib ; un flux tronqué rend ce qui a pu être lu. */
async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const parts = []; let size = 0;
  try {
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; }
  } catch { /* fin de flux abîmée : on garde le début */ }
  const out = new Uint8Array(size); let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  return out;
}

// ---------- Dictionnaires (texte brut des objets) ----------

/** Valeur brute de la clé `key` dans le dictionnaire `dict` : référence, nom, nombre, tableau ou dictionnaire. */
function value(dict, key) {
  if (!dict) return null;
  const re = new RegExp(`/${key}(?![A-Za-z0-9#._-])`, 'g');
  let depth = 0; let last = 0; let m;
  // On ne garde que la clé au premier niveau du dictionnaire (pas celle d'un sous-dictionnaire).
  while ((m = re.exec(dict))) {
    for (let i = last; i < m.index; i++) {
      if (dict[i] === '<' && dict[i + 1] === '<') { depth++; i++; } else if (dict[i] === '>' && dict[i + 1] === '>') { depth--; i++; }
    }
    last = m.index;
    if (depth !== 1 && !(depth === 0 && !dict.trimStart().startsWith('<<'))) continue;
    let i = re.lastIndex;
    while (WS.has(dict.charCodeAt(i))) i++;
    const ref = /^(\d+)\s+(\d+)\s+R/.exec(dict.slice(i, i + 30));
    if (ref) return ref[0];
    const open = dict[i] === '[' ? '[' : dict.startsWith('<<', i) ? '<<' : null;
    if (open) {
      const close = open === '[' ? ']' : '>>'; let d = 0; let j = i;
      for (; j < dict.length; j++) {
        if (dict.startsWith(open, j)) { d++; j += open.length - 1; } else if (dict.startsWith(close, j)) { d--; j += close.length - 1; if (!d) break; }
      }
      return dict.slice(i, j + 1);
    }
    const tok = /^\/?[^\s/<>[\]()]+/.exec(dict.slice(i, i + 200));
    return tok ? tok[0] : null;
  }
  return null;
}
const refNum = (raw) => { const m = /^(\d+)\s+\d+\s+R$/.exec(raw || ''); return m ? Number(m[1]) : null; };
const refs = (raw) => [...String(raw || '').matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => Number(m[1]));

// ---------- Objets du fichier ----------

async function readObjects(bytes, src) {
  const objects = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = re.exec(src))) {
    const start = re.lastIndex;
    const endobj = src.indexOf('endobj', start);
    const st = src.indexOf('stream', start);
    const obj = {};
    if (st >= 0 && (endobj < 0 || st < endobj)) {
      obj.dict = src.slice(start, st);
      let a = st + 6;
      if (src[a] === '\r') a++;
      if (src[a] === '\n') a++;
      const len = Number(/^\d+$/.test(value(obj.dict, 'Length') || '') ? value(obj.dict, 'Length') : NaN);
      let b = a + len;
      if (!(len >= 0 && /^\s*endstream/.test(src.slice(b, b + 20)))) {
        b = src.indexOf('endstream', a);
        if (b < 0) b = src.length;
        if (src[b - 1] === '\n') b--;
        if (src[b - 1] === '\r') b--;
      }
      obj.data = bytes.subarray(a, b);
      re.lastIndex = Math.max(re.lastIndex, b); // ne pas chercher d'objets dans les données binaires
    } else {
      obj.dict = src.slice(start, endobj < 0 ? src.length : endobj);
    }
    objects.set(Number(m[1]), obj);
  }
  // Flux d'objets (PDF 1.5+) : de petits objets regroupés et compressés.
  for (const obj of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(obj.dict)) continue;
    const text = binary(await streamBytes(obj));
    const first = Number(value(obj.dict, 'First')); const n = Number(value(obj.dict, 'N'));
    const nums = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let k = 0; k < n; k++) {
      const num = nums[2 * k]; const off = first + nums[2 * k + 1];
      const end = k + 1 < n ? first + nums[2 * k + 3] : text.length;
      if (!objects.has(num)) objects.set(num, { dict: text.slice(off, end) });
    }
  }
  return objects;
}

/** Données décodées d'un flux (sans filtre ou FlateDecode) ; vide pour un autre filtre (image…). */
async function streamBytes(obj) {
  if (!obj?.data) return new Uint8Array();
  const filter = value(obj.dict, 'Filter') || '';
  const names = filter.match(/\/[A-Za-z0-9]+/g) || [];
  let data = obj.data;
  for (const f of names) {
    if (f === '/FlateDecode' || f === '/Fl') data = await inflate(data);
    else return new Uint8Array();
  }
  return data;
}

// ---------- Polices ----------

const GLYPHS = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quoteright: '’', quotesingle: "'",
  parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', colon: ':', semicolon: ';',
  less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^',
  underscore: '_', quoteleft: '‘', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', endash: '–', emdash: '—',
  bullet: '•', ellipsis: '…', quotedblleft: '“', quotedblright: '”', quotedblbase: '„', quotesinglbase: '‚', guillemotleft: '«', guillemotright: '»',
  guilsinglleft: '‹', guilsinglright: '›', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', oe: 'œ', OE: 'Œ', ae: 'æ', AE: 'Æ', germandbls: 'ß',
  degree: '°', Euro: '€', euro: '€', copyright: '©', registered: '®', trademark: '™', section: '§', paragraph: '¶', dotlessi: 'ı', minus: '−',
  multiply: '×', divide: '÷', nbspace: ' ', exclamdown: '¡', questiondown: '¿', ordfeminine: 'ª', ordmasculine: 'º', periodcentered: '·',
  dagger: '†', daggerdbl: '‡', sterling: '£', yen: '¥', cent: '¢', plusminus: '±', mu: 'µ', oslash: 'ø', Oslash: 'Ø', eth: 'ð', thorn: 'þ',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};
const ACCENTS = { acute: '́', grave: '̀', circumflex: '̂', dieresis: '̈', tilde: '̃', cedilla: '̧', ring: '̊', caron: '̌' };
function glyph(name) {
  if (GLYPHS[name]) return GLYPHS[name];
  if (name.length === 1) return name;
  let m = /^uni((?:[0-9A-Fa-f]{4})+)$/.exec(name);
  if (m) return String.fromCharCode(...m[1].match(/.{4}/g).map((h) => parseInt(h, 16)));
  if ((m = /^u([0-9A-Fa-f]{4,6})$/.exec(name))) return String.fromCodePoint(parseInt(m[1], 16));
  if ((m = /^([A-Za-z])(acute|grave|circumflex|dieresis|tilde|cedilla|ring|caron)$/.exec(name))) return (m[1] + ACCENTS[m[2]]).normalize('NFC');
  return '';
}

const utf16 = (hex) => String.fromCharCode(...(hex.match(/.{1,4}/g) || []).map((h) => parseInt(h.padEnd(4, '0'), 16)));

/** Table ToUnicode (CMap) : code → texte ; taille des codes (1 ou 2 octets). */
function parseCMap(text) {
  const map = new Map(); let bytes = 1;
  for (const block of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    const h = /<([0-9A-Fa-f]+)>/.exec(block[1]); if (h && h[1].length >= 4) bytes = 2;
  }
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) { map.set(parseInt(m[1], 16), utf16(m[2])); if (m[1].length >= 4) bytes = 2; }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]*>|\[[^\]]*\])/g)) {
      const lo = parseInt(m[1], 16); const hi = Math.min(parseInt(m[2], 16), lo + 0xffff);
      if (m[1].length >= 4) bytes = 2;
      if (m[3].startsWith('[')) {
        [...m[3].matchAll(/<([0-9A-Fa-f]*)>/g)].forEach((d, k) => { if (lo + k <= hi) map.set(lo + k, utf16(d[1])); });
      } else {
        const hex = m[3].slice(1, -1); const base = utf16(hex);
        for (let c = lo; c <= hi; c++) {
          const last = base.charCodeAt(base.length - 1) + (c - lo);
          map.set(c, base.slice(0, -1) + String.fromCharCode(last));
        }
      }
    }
  }
  return { map, bytes };
}

async function loadFont(objects, raw) {
  const dict = refNum(raw) != null ? objects.get(refNum(raw))?.dict : raw;
  const font = { bytes: /\/Subtype\s*\/Type0\b/.test(dict || '') ? 2 : 1, cmap: null, diff: null };
  if (!dict) return font;
  const tu = refNum(value(dict, 'ToUnicode'));
  if (tu != null) {
    const { map, bytes } = parseCMap(binary(await streamBytes(objects.get(tu))));
    if (map.size) { font.cmap = map; font.bytes = font.bytes === 2 ? 2 : bytes; }
  }
  let enc = value(dict, 'Encoding');
  if (refNum(enc) != null) enc = objects.get(refNum(enc))?.dict;
  if (/MacRomanEncoding/.test(enc || '')) font.base = MAC;
  const diffs = value(enc, 'Differences');
  if (diffs) {
    font.diff = new Map(); let code = 0;
    for (const t of diffs.slice(1, -1).match(/\/[^\s/[\]]+|\d+/g) || []) {
      if (t[0] === '/') font.diff.set(code++, glyph(t.slice(1))); else code = Number(t);
    }
  }
  // Largeurs des glyphes (millièmes de la taille du corps) : distinguer un vrai blanc d'une suite de morceaux.
  const deref = (raw) => (refNum(raw) != null ? objects.get(refNum(raw))?.dict : raw);
  const nums = (raw) => (String(deref(raw) || '').match(/[-\d.]+/g) || []).map(Number);
  if (font.bytes === 2) {
    const desc = refs(value(dict, 'DescendantFonts'))[0];
    const cid = desc != null ? objects.get(desc)?.dict : null;
    if (cid) {
      font.widths = new Map(); font.dw = Number(value(cid, 'DW')) || 1000;
      const w = String(deref(value(cid, 'W')) || '').match(/\[|\]|[-\d.]+/g) || [];
      for (let k = 1; k < w.length - 1;) { // tableau extérieur [ … ]
        const first = Number(w[k]);
        if (w[k + 1] === '[') { let c = first; k += 2; while (k < w.length && w[k] !== ']') font.widths.set(c++, Number(w[k++])); k++; }
        else { for (let c = first; c <= Number(w[k + 1]) && c - first < 65536; c++) font.widths.set(c, Number(w[k + 2])); k += 3; }
      }
    }
  } else if (value(dict, 'Widths')) {
    const first = Number(value(dict, 'FirstChar')) || 0;
    font.widths = new Map(nums(value(dict, 'Widths')).map((v, k) => [first + k, v]));
  }
  return font;
}

const LIGATURES = { '\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl', '\ufb05': 'st', '\ufb06': 'st' };

/** Texte d'une chaîne et sa largeur (millièmes du corps ; 500 par glyphe quand la police ne la donne pas). */
function decodeString(bytes, font) {
  let text = ''; let width = 0;
  const add = (code, s) => { text += s; width += font?.widths?.get(code) ?? (font?.dw && font.bytes === 2 ? font.dw : 500); };
  if (font?.bytes === 2) {
    for (let i = 0; i + 1 < bytes.length; i += 2) { const code = (bytes[i] << 8) | bytes[i + 1]; add(code, font.cmap?.get(code) ?? ''); }
  } else {
    for (const c of bytes) add(c, font?.cmap?.get(c) ?? font?.diff?.get(c) ?? (font?.base || WIN)[c]);
  }
  return { text: text.replace(/[\ufb00-\ufb06]/g, (l) => LIGATURES[l]), width };
}

// ---------- Flux de contenu ----------

/** Lexèmes d'un flux de contenu (les images en ligne BI … ID … EI sont sautées). */
function* tokens(b) {
  const n = b.length; let i = 0;
  const word = () => { let s = ''; while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) s += String.fromCharCode(b[i++]); return s; };
  while (i < n) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; } // commentaire
    if (c === 40) { // (chaîne)
      const out = []; let depth = 1; i++;
      while (i < n) {
        const ch = b[i++];
        if (ch === 92) {
          const e = b[i++];
          const esc = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[e];
          if (esc != null) out.push(esc);
          else if (e >= 48 && e <= 55) { let v = e - 48; for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + b[i++] - 48; out.push(v & 255); }
          else if (e === 13) { if (b[i] === 10) i++; }
          else if (e !== 10) out.push(e);
          continue;
        }
        if (ch === 40) depth++;
        else if (ch === 41 && !--depth) break;
        out.push(ch);
      }
      yield { t: 'str', v: Uint8Array.from(out) }; continue;
    }
    if (c === 60 && b[i + 1] === 60) { i += 2; yield { t: '<<' }; continue; }
    if (c === 62 && b[i + 1] === 62) { i += 2; yield { t: '>>' }; continue; }
    if (c === 60) { // <chaîne hexadécimale>
      let hex = ''; i++;
      while (i < n && b[i] !== 62) { if (!WS.has(b[i])) hex += String.fromCharCode(b[i]); i++; }
      i++;
      if (hex.length % 2) hex += '0';
      yield { t: 'str', v: Uint8Array.from(hex.match(/../g) || [], (h) => parseInt(h, 16) || 0) }; continue;
    }
    if (c === 91) { i++; yield { t: '[' }; continue; }
    if (c === 93) { i++; yield { t: ']' }; continue; }
    if (c === 47) { i++; yield { t: 'name', v: word() }; continue; }
    const s = word();
    if (!s) { i++; continue; }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) { yield { t: 'num', v: parseFloat(s) }; continue; }
    if (s === 'ID') { // données d'une image en ligne, jusqu'à « EI »
      i++;
      while (i < n && !(b[i] === 69 && b[i + 1] === 73 && WS.has(b[i - 1]) && (i + 2 >= n || WS.has(b[i + 2])))) i++;
      i += 2; continue;
    }
    yield { t: 'op', v: s };
  }
}

/** Texte d'un flux de contenu ; `out` reçoit les morceaux, `fonts` les polices de la page. */
async function runContent(data, ctx, out, depth = 0) {
  const stack = [];
  let font = null; let size = 12; let lastY = null;
  let advance = 0; // chemin parcouru depuis le début de la ligne (Td/Tm), en unités du texte
  const show = (bytes) => { const { text, width } = decodeString(bytes, font); if (text) out.push(text); advance += (width / 1000) * size; };
  const newline = () => { if (out.length && !out[out.length - 1].endsWith('\n')) out.push('\n'); };
  const space = () => { const l = out[out.length - 1]; if (l && !/\s$/.test(l)) out.push(' '); };
  for (const tok of tokens(data)) {
    if (tok.t !== 'op') {
      if (tok.t === ']') { const i = stack.lastIndexOf('['); stack.splice(i < 0 ? 0 : i, Infinity, { t: 'arr', v: stack.slice(i + 1) }); }
      else if (tok.t === '>>') { const i = stack.lastIndexOf('<<'); stack.splice(i < 0 ? 0 : i, Infinity, { t: 'dict' }); }
      else stack.push(tok.t === '[' || tok.t === '<<' ? tok.t : tok);
      continue;
    }
    const top = stack[stack.length - 1]; const arg = (k) => stack[stack.length - k];
    switch (tok.v) {
      case 'Tf': font = await ctx.font(arg(2)?.v); size = Math.abs(arg(1)?.v) || 12; break;
      case 'Tj': if (top?.t === 'str') show(top.v); break;
      case "'": case '"': newline(); advance = 0; if (top?.t === 'str') show(top.v); break;
      case 'TJ':
        for (const el of top?.t === 'arr' ? top.v : []) {
          if (el.t === 'str') show(el.v);
          else if (el.t === 'num') { if (el.v < -180) space(); advance -= (el.v / 1000) * size; } // grand écart = espace entre deux mots
        }
        break;
      case 'Td': case 'TD': {
        // Même ligne : blanc seulement si le saut dépasse la fin du texte déjà écrit (sinon, suite du même mot).
        const gap = (arg(2)?.v || 0) - advance;
        if (arg(1)?.v) newline(); else if (gap > size * 0.15 || gap < -size) space();
        advance = 0; break;
      }
      case 'T*': newline(); advance = 0; break;
      case 'Tm': { const y = arg(1)?.v; if (lastY != null && Math.abs(y - lastY) > 1) newline(); else space(); lastY = y; advance = 0; break; }
      case 'ET': space(); break;
      case 'Do': if (depth < 4 && arg(1)?.t === 'name') { const form = await ctx.form(arg(1).v); if (form) await runContent(form.data, form.ctx, out, depth + 1); } break;
      default: break;
    }
    stack.length = 0;
  }
}

// ---------- Document ----------

function pageList(objects, src) {
  const seen = new Set(); const pages = [];
  const walk = (num, inherited) => {
    if (num == null || seen.has(num)) return; seen.add(num);
    const dict = objects.get(num)?.dict; if (!dict) return;
    const resources = value(dict, 'Resources') || inherited;
    if (/\/Type\s*\/Pages\b/.test(dict) || value(dict, 'Kids')) refs(value(dict, 'Kids')).forEach((k) => walk(k, resources));
    else pages.push({ dict, resources });
  };
  const roots = [...src.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
  const catalog = roots.length ? objects.get(Number(roots[roots.length - 1][1]))?.dict : null;
  walk(refNum(value(catalog, 'Pages')), null);
  if (pages.length) return pages;
  // Arbre introuvable : les pages dans l'ordre des objets.
  return [...objects.entries()].sort((a, b) => a[0] - b[0]).filter(([, o]) => /\/Type\s*\/Page(?!s)\b/.test(o.dict)).map(([, o]) => ({ dict: o.dict, resources: value(o.dict, 'Resources') }));
}

function context(objects, resourcesRaw, cache) {
  const res = refNum(resourcesRaw) != null ? objects.get(refNum(resourcesRaw))?.dict : resourcesRaw;
  const sub = (key) => { const raw = value(res, key); return refNum(raw) != null ? objects.get(refNum(raw))?.dict : raw; };
  const fonts = sub('Font'); const xobjects = sub('XObject');
  return {
    async font(name) {
      const raw = value(fonts, name); if (!raw) return null;
      const key = refNum(raw) ?? raw;
      if (!cache.has(key)) cache.set(key, loadFont(objects, raw));
      return cache.get(key);
    },
    async form(name) {
      const num = refNum(value(xobjects, name)); const obj = objects.get(num);
      if (!obj || !/\/Subtype\s*\/Form\b/.test(obj.dict)) return null;
      return { data: await streamBytes(obj), ctx: context(objects, value(obj.dict, 'Resources') || resourcesRaw, cache) };
    },
  };
}

/** Texte d'un PDF (ArrayBuffer ou Uint8Array), page par page. Erreur claire si rien n'est lisible. */
export async function pdfToText(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const src = binary(bytes);
  if (!src.startsWith('%PDF') && !src.slice(0, 1024).includes('%PDF')) throw new Error('fichier PDF illisible');
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(src)) throw new Error('PDF chiffré : texte illisible');
  const objects = await readObjects(bytes, src);
  const cache = new Map(); const pages = [];
  for (const page of pageList(objects, src)) {
    const out = [];
    const ctx = context(objects, page.resources, cache);
    const contents = value(page.dict, 'Contents');
    for (const num of refs(contents)) await runContent(await streamBytes(objects.get(num)), ctx, out);
    const text = out.join('').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    pages.push(text);
  }
  if (!pages.length) throw new Error('fichier PDF illisible');
  if (pages.join('').replace(/[^\p{L}]/gu, '').length < 10) throw new Error('aucun texte dans ce PDF (document scanné ?)');
  return pages.length === 1 ? pages[0] : pages.map((t, i) => `[Page ${i + 1}]\n${t}`).join('\n\n');
}
