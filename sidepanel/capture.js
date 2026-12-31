// Capture de l'écran d'un appareil sous la réponse (lib/codecapture.js) : vidéo en cours avec « Terminer », puis aperçu et boutons.
import { CAPTURE_MAX, clock, fresh, isVideo, readCapture, recording } from '../lib/codecapture.js';
import { host, statusText } from '../lib/code.js';
import { icon } from './icons.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
const loaded = new Map(); // id → promesse de { blob, url }, pour ne pas relire le fichier à chaque affichage
const failures = new Map(); // id → message
const load = (p) => { if (!loaded.has(p.id)) loaded.set(p.id, readCapture(p, host).then((blob) => ({ blob, url: URL.createObjectURL(blob) }))); return loaded.get(p.id); };

function live(p) {
  const time = el('small', { textContent: '0:00' }); const end = el('button', { type: 'button', className: 'primary', textContent: 'Terminer' });
  const rec = recording.get(p.id); if (rec.ending) { end.disabled = true; end.textContent = 'Un instant…'; }
  end.addEventListener('click', (e) => { e.stopPropagation(); rec.ending = true; end.disabled = true; end.textContent = 'Un instant…'; rec.end(); });
  const tick = () => { time.textContent = `${clock(Math.min(CAPTURE_MAX, (Date.now() - rec.since) / 1000))} / ${clock(CAPTURE_MAX)}`; };
  tick(); const timer = setInterval(() => { if (!time.isConnected || !recording.has(p.id)) clearInterval(timer); else tick(); }, 500);
  return el('div', { className: 'proposal-kept capture rec' }, el('div', { className: 'p-line' }, el('span', { className: 'rec-dot', ariaHidden: 'true' }), el('span', { className: 'p-name', textContent: 'Vidéo en cours' }), time, end));
}

/** `attach(url de données, nom)` : joint la photo à la prochaine question. */
export function captureNode(p, { attach } = {}) {
  if (recording.has(p.id)) return live(p);
  const video = isVideo(p); const head = el('div', { className: 'p-line', title: `${p.repo} : ${p.file || p.title}` }, icon(video ? 'video' : 'image'), el('span', { className: 'p-name', textContent: p.title }), el('small', { textContent: p.status === 'rec' ? 'interrompue' : statusText(p) }));
  const box = el('div', { className: `proposal-kept capture ${p.status}` }, head);
  if (p.status !== 'done') { if (p.text) box.append(el('div', { className: 'p-body' }, el('p', { textContent: p.text }))); return box; }
  const view = el('div', { className: 'capture-view' }); const said = el('p', { className: 'p-warn', hidden: true });
  const tell = (e) => { said.textContent = e.message || String(e); said.hidden = false; };
  const button = (name, text, act, props = {}) => { const b = el('button', { type: 'button', ...props }, icon(name), el('span', { textContent: text })); b.addEventListener('click', () => { said.hidden = true; Promise.resolve(act(b)).catch(tell); }); return b; };
  const show = async () => {
    const { url } = await load(p).catch((e) => { loaded.delete(p.id); failures.set(p.id, e.message); throw e; });
    failures.delete(p.id); view.replaceChildren(video ? el('video', { src: url, controls: true, muted: true, preload: 'metadata', ariaLabel: p.file }) : el('img', { src: url, alt: `Photo de l’écran : ${p.file}` }));
    see.hidden = true;
  };
  const see = button('eye', video ? 'Voir la vidéo' : 'Voir la photo', show);
  const bar = el('div', { className: 'confirm-bar' }, see);
  if (!video) {
    bar.append(button('copy', 'Copier', async (b) => { const { blob } = await load(p); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); const t = b.querySelector('span'); t.textContent = 'Copiée'; setTimeout(() => { t.textContent = 'Copier'; }, 1500); }, { title: 'À coller dans la merge request' }));
    if (attach) bar.append(button('chat', 'Joindre', async () => { const { blob } = await load(p); const data = await new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => fail(r.error); r.readAsDataURL(blob); }); attach(data, p.file); }, { title: 'Joindre à votre prochaine question : la photo partira alors au modèle' }));
  }
  bar.append(button('folder', 'Ouvrir le dossier', () => host({ op: 'captureReveal', file: p.file }), { title: 'Retrouver le fichier, à glisser dans la merge request' }));
  if (failures.has(p.id)) tell({ message: failures.get(p.id) }); else if (loaded.has(p.id) || fresh.has(p.id)) show().then(() => {
    if (!fresh.has(p.id)) return; // première fois seulement : l'aperçu, plus haut que la ligne, passerait sous la saisie
    const media = view.firstChild; const down = () => { if (box.isConnected && !document.querySelector('.msg.live') && fresh.delete(p.id)) box.scrollIntoView({ block: 'end' }); };
    media.addEventListener(video ? 'loadedmetadata' : 'load', down, { once: true });
  }, tell);
  box.append(el('div', { className: 'p-body' }, view, said, bar)); return box;
}
