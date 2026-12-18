// Lecture du texte d'un PDF : PDF construit à la main (police WinAnsi avec largeurs, crénage TJ, flux d'objets
// compressé, /Differences), puis refus clairs (chiffré, sans texte, pas un PDF).
import assert from 'node:assert';
import zlib from 'node:zlib';
const { pdfToText } = await import('../../lib/pdf.js');

/** Assemble un PDF : objets { num: dict | { dict, stream } }. */
function build(objects, trailer) {
  const parts = [Buffer.from('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  for (const [num, o] of Object.entries(objects)) {
    if (o.stream) {
      parts.push(Buffer.from(`${num} 0 obj\n${o.dict.replace('>>', ` /Length ${o.stream.length} >>`)}\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1'));
    } else parts.push(Buffer.from(`${num} 0 obj\n${o}\nendobj\n`, 'latin1'));
  }
  parts.push(Buffer.from(`trailer\n${trailer}\n%%EOF\n`, 'latin1'));
  return new Uint8Array(Buffer.concat(parts));
}
const flate = (s) => zlib.deflateSync(Buffer.from(s, 'latin1'));

// Page 1 : police simple WinAnsi, accents en octets (é = E9), crénage et blanc dans TJ, deux morceaux sur une ligne.
const page1 = 'BT /F1 12 Tf 72 700 Td (R\xe9union d\x92\xe9quipe) Tj 0 -14 Td [(Ord) 20 (re) -400 (du)] TJ ( jour) Tj 60 0 Td (suite) Tj ET';
// Page 2 : police à /Differences (glyphes nommés), dans un flux d'objets.
const page2 = 'BT /F2 10 Tf 50 500 Td <010203> Tj T* (\\(fin\\)) Tj ET';
const objstm = '5 0 6 60 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 32 /Widths 9 0 R >>                                          << /Type /Font /Subtype /Type1 /Encoding << /Differences [ 1 /eacute /oe /uni20AC ] >> >>';
const widths = `[${Array.from({ length: 224 }, () => 500).join(' ')}]`;
const pdf = build({
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
  3: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',
  4: '<< /Type /Page /Parent 2 0 R /Contents [8 0 R] >>',
  7: { dict: '<< /Filter /FlateDecode >>', stream: flate(page1) },
  8: { dict: '<< /Filter /FlateDecode >>', stream: flate(page2) },
  9: widths,
  10: { dict: '<< /Type /ObjStm /N 2 /First 10 /Filter /FlateDecode >>', stream: flate(objstm) },
}, '<< /Root 1 0 R /Size 11 >>');
const text = await pdfToText(pdf);
assert.strictEqual(text, '[Page 1]\nRéunion d’équipe\nOrdre du jour suite\n\n[Page 2]\néœ€\n(fin)');

await assert.rejects(pdfToText(build({ 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [] >>', 3: '<< /Filter /Standard >>' }, '<< /Root 1 0 R /Encrypt 3 0 R >>')), /chiffré/);
await assert.rejects(pdfToText(build({ 1: '<< /Type /Catalog /Pages 2 0 R >>', 2: '<< /Type /Pages /Kids [3 0 R] >>', 3: '<< /Type /Page /Contents 4 0 R >>', 4: { dict: '<< >>', stream: Buffer.from('q 1 0 0 1 0 0 cm /Im1 Do Q') } }, '<< /Root 1 0 R >>')), /aucun texte/);
await assert.rejects(pdfToText(new TextEncoder().encode('bonjour')), /illisible/);
console.log('pdf ok');
