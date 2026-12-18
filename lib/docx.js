// Lecture du texte d'un .docx (archive ZIP contenant word/document.xml), sans dépendance.

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function zipEntry(buffer, wanted) {
  const view = new DataView(buffer);
  // Fin du répertoire central : on la cherche depuis la fin du fichier.
  let eocd = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('fichier illisible');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  for (let n = 0; n < count && view.getUint32(p, true) === 0x02014b50; n++) {
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(new Uint8Array(buffer, p + 46, nameLen));
    if (name === wanted) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = new Uint8Array(buffer, start, size);
      if (method === 0) return data;
      if (method === 8) return inflate(data);
      throw new Error('compression non prise en charge');
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('document Word invalide');
}

export async function docxToText(file) {
  const xml = new TextDecoder().decode(await zipEntry(await file.arrayBuffer(), 'word/document.xml'));
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const out = [];
  for (const para of doc.getElementsByTagName('w:p')) {
    let line = '';
    for (const node of para.getElementsByTagName('*')) {
      if (node.tagName === 'w:t') line += node.textContent;
      else if (node.tagName === 'w:tab') line += '\t';
      else if (node.tagName === 'w:br') line += '\n';
    }
    out.push(line);
  }
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('document vide');
  return text;
}
