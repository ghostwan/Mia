// Fenêtres du partage par catalogues (lib/catalog.js) : partager un élément (pull request), l'installer, le mettre à
// jour avec son changelog, résoudre une modification faite des deux côtés (garder, prendre, fusionner avec Mia,
// proposer ma version). Utilisées par « Mes pages », le catalogue et les réglages. Styles : viewer/share.css.
import { icon } from '../sidepanel/icons.js';
import { showIsolated } from '../lib/firefox.js';
import { TYPES, TYPE_WORDS, catalogsOf, cachedCatalogs, shareItem, forkedFrom, installItem, updateSource,
  changelog, summarizeChanges, itemDiff, mergeWithMia, getItemFiles, getItemShots, publishesDirect, fits, miaVersion, localData } from '../lib/catalog.js';
import { toFiles, fromFiles, privacyFindings, nextVersion, changeKind, exportFile, versionLabel, tagList, isExtraFile, itemWebUrl } from '../lib/catalogdata.js';
import { renderMarkdown } from '../lib/markdown.js';
import { skillCard } from './skillsheet.js';
const foldTag = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const h = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
};
const fmtDate = (d) => (d ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d)) : '');
const settingsUrl = () => chrome.runtime.getURL('options/options.html#memory');

/** Fenêtre modale : rend { dlg, body, foot, status(text, kind), close }. */
function dialog(title, iconName = 'share') {
  const dlg = h('dialog', { className: 'mia-dlg' });
  const body = h('div', { className: 'dlg-body' });
  const statusEl = h('span', { className: 'dlg-status' });
  const foot = h('div', { className: 'dlg-foot' }, statusEl);
  const close = h('button', { type: 'button', title: 'Fermer' }, icon('x'));
  close.setAttribute('aria-label', 'Fermer');
  close.addEventListener('click', () => dlg.close());
  dlg.append(h('form', { method: 'dialog', onsubmit: (e) => e.preventDefault() },
    h('div', { className: 'dlg-head' }, icon(iconName), h('strong', { textContent: title, title }), close), body, foot));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  const status = (text, kind = '') => { statusEl.textContent = text; statusEl.className = `dlg-status ${kind}`; };
  return { dlg, body, foot, status, close: () => dlg.close() };
}
const field = (label, input) => h('label', {}, label, input);
const button = (text, { primary = false, iconName = '' } = {}) => h('button', { type: 'button', className: primary ? 'primary' : '' }, iconName ? icon(iconName) : null, text);

/** Aperçu texte des fichiers (tronqué) : ce qui sera écrit, ou installé. */
function preview(files, max = 14000) {
  let left = max;
  const parts = [];
  for (const f of files) {
    if (left <= 0) { parts.push('[… suite non affichée]'); break; }
    const text = typeof f.content === 'string' ? f.content : f.base64 ? '(capture d’écran)' : '(fichier binaire ou trop gros : non repris)';
    const cut = text.length > Math.min(left, 5000) ? `${text.slice(0, Math.min(left, 5000))}\n[… tronqué]` : text;
    left -= cut.length;
    parts.push(files.length > 1 ? `===== ${f.path}\n${cut}` : cut);
  }
  return h('pre', { textContent: parts.join('\n\n') });
}

/** Image réduite (1600 px de large au plus) en WebP, sous 400 Ko : rend son base64. */
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bmp.width);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const url = canvas.toDataURL('image/webp', q);
    const base64 = url.slice(url.indexOf(',') + 1);
    if (base64.length * 0.75 <= 400_000) return base64;
  }
  throw new Error('Capture trop lourde, même réduite : recadrez-la.');
}

function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

const slug = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);

/**
 * Partager un élément : choix du catalogue, version (facultative, proposée), métiers, « ce qui change », aperçu
 * exact de ce qui sera écrit et repérage des données personnelles. « Proposer » pousse une branche et ouvre la
 * pull request ; « Exporter » enregistre un fichier .mia, sans dépôt.
 * `local` : { type, id, name, data, source } (copie locale) ; `catalog` : catalogue imposé (proposer ma version).
 */
export async function openShareDialog(settings, local, { catalog = '', onDone } = {}) {
  const type = local.type;
  const data = await localData(settings, local);
  const cats = catalogsOf(settings);
  const cache = await cachedCatalogs();
  const d = dialog(`Partager ${TYPE_WORDS[type]} « ${local.name} »`);
  const catSel = h('select', {}, ...cats.map((c) => h('option', { value: c.id, textContent: c.name })));
  catSel.value = catalog || (cats.some((c) => c.id === local.source?.catalog) ? local.source.catalog : cats[0]?.id || '');
  const idIn = h('input', { value: local.source?.item || (type === 'page' ? slug(local.name) : local.id), spellcheck: false });
  const verIn = h('input', { placeholder: 'Facultative, ex. 1.0.0', spellcheck: false });
  const rolesIn = h('input', { placeholder: 'Ex. PM, Team lead', spellcheck: false });
  const rolesList = h('datalist', { id: `roles-${Date.now()}` });
  rolesIn.setAttribute('list', rolesList.id);
  const tagsIn = h('input', { placeholder: 'Ex. réunions, Jira', spellcheck: false });
  // Suggestions : tags proposés par le catalogue (mia-catalog.json) puis ceux déjà utilisés, un clic les ajoute.
  const tagSugg = h('div', { className: 'dlg-tags' });
  const changesIn = h('input', { maxLength: 120 });
  const recipeIn = h('textarea', { rows: 3, placeholder: 'Ce qu’il faut demander à Mia pour refaire cette page avec ses propres données.' });
  const readmeIn = h('textarea', { rows: 4, placeholder: 'Facultatif (Markdown) : à quoi il sert, comment s’en servir, ce qu’il faut avant (connecteurs, données)…' });
  // Captures d'écran : celles du catalogue (reprises telles quelles), plus celles ajoutées (fichier ou collage).
  let shots = [];
  let shotsTouched = false;
  const shotBox = h('div', { className: 'dlg-shot-pick' });
  const shotFile = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const addShot = button('Ajouter une capture', { iconName: 'plus' });
  addShot.title = 'Image (PNG, JPEG…), ou collez-la (⌘V / Ctrl+V) dans cette fenêtre';
  addShot.addEventListener('click', () => shotFile.click());
  const paintShots = () => {
    shotBox.replaceChildren(...shots.map((sh) => {
      const del = h('button', { type: 'button', title: 'Retirer cette capture' }, icon('x'));
      del.addEventListener('click', () => { shots = shots.filter((x) => x !== sh); shotsTouched = true; paintShots(); refresh(); });
      return h('figure', {}, h('img', { src: `data:${sh.mime};base64,${sh.base64}`, alt: sh.path }), del);
    }), ...(shots.length < 6 ? [addShot] : []), shotFile);
  };
  async function takeImages(list) {
    for (const f of [...list].filter((x) => x.type.startsWith('image/')).slice(0, 6 - shots.length)) {
      try {
        const base64 = await shrinkImage(f);
        let n = shots.length + 1;
        while (shots.some((x) => x.path === `screenshots/capture-${n}.webp`)) n++;
        shots.push({ path: `screenshots/capture-${n}.webp`, mime: 'image/webp', base64 });
        shotsTouched = true;
      } catch (e) { d.status(`✗ ${e.message}`, 'err'); }
    }
    paintShots();
    refresh();
  }
  shotFile.addEventListener('change', () => { takeImages(shotFile.files); shotFile.value = ''; });
  const findBox = h('div', { className: 'dlg-row', style: 'grid-template-columns: 1fr' });
  const modeNote = h('p', { className: 'dlg-note' });
  const previewBox = h('div');
  let blocked = false;

  const entryFor = () => (cache[catSel.value]?.items || []).find((e) => e.type === type && e.id === idIn.value.trim());
  function refresh({ reset = false } = {}) {
    const entry = entryFor();
    const manifest = cache[catSel.value]?.manifest || {};
    rolesList.replaceChildren(...(manifest.roles || []).map((r) => h('option', { value: r })));
    const mine = tagList(tagsIn.value).map(foldTag);
    const known = tagList([...(manifest.tags || []), ...(cache[catSel.value]?.items || []).flatMap((e) => e.tags || [])]);
    tagSugg.replaceChildren(...known.length ? known.filter((t) => !mine.includes(foldTag(t))).slice(0, 10).map((t) => {
      const b = h('button', { type: 'button', title: 'Ajouter ce tag' }, icon('plus'), t);
      b.addEventListener('click', () => { tagsIn.value = tagList([...tagList(tagsIn.value), t]).join(', '); refresh(); });
      return b;
    }) : []);
    tagSugg.hidden = !tagSugg.children.length;
    if (reset) {
      const prev = entry?.version || (local.source?.catalog === catSel.value ? local.source.version : '');
      verIn.value = entry ? nextVersion(prev, changeKind(type, entry, data)) : prev || '';
      rolesIn.value = (entry?.roles || []).join(', ') || settings.share?.role || '';
      tagsIn.value = (entry?.tags || []).join(', ');
      recipeIn.value = recipeIn.value || entry?.recipe || local.data?.summary || '';
      if (entry) loadExtras(entry);
      else { extrasFor = ''; extrasReady = true; }
    }
    changesIn.placeholder = entry ? 'Une ligne : ce qui change pour les autres (titre de la pull request)' : 'Une ligne : à quoi il sert (titre de la pull request)';
    const files = toFiles(type, data, meta());
    previewBox.replaceChildren(h('details', { open: type === 'skill' }, h('summary', { textContent: `Ce qui sera écrit dans le dépôt (${files.length} fichier${files.length > 1 ? 's' : ''})` }), preview(files)));
    const found = privacyFindings(files.filter((f) => typeof f.content === 'string').map((f) => f.content).join('\n'));
    if (shots.length) found.push({ level: 'warn', text: 'Vérifiez que les captures ne montrent pas de données personnelles ou internes.' });
    blocked = found.some((f) => f.level === 'danger');
    findBox.replaceChildren(...found.map((f) => h('p', { className: `dlg-find ${f.level}`, textContent: f.text })));
    propose.disabled = blocked || !cats.length;
    // Mode choisi par qui gère le catalogue : publication directe (ou dépôt encore vide), sinon pull request.
    const direct = publishesDirect(cache[catSel.value]) || !!cache[catSel.value]?.empty;
    propose.lastChild.textContent = direct ? 'Publier dans le catalogue' : 'Proposer au catalogue';
    modeNote.textContent = `${type === 'page' ? 'Une page contient souvent vos données : relisez l’aperçu. ' : ''}${direct
      ? 'Ce catalogue publie directement : votre partage est visible de tous dès l’envoi (avec vos identifiants git).'
      : 'Mia pousse une branche avec vos identifiants git, puis ouvre la pull request : rien n’est publié tant qu’elle n’est pas fusionnée.'}`;
  }
  // Descriptif et captures déjà dans le catalogue : repris (le dossier de l'élément est réécrit à chaque partage).
  let extrasFor = '';
  let extrasReady = false;
  async function loadExtras(entry) {
    const key = `${catSel.value}:${entry.id}`;
    if (extrasFor === key) return;
    extrasFor = key;
    extrasReady = false;
    const [files, list] = await Promise.all([getItemFiles(catSel.value, type, entry.id).catch(() => []), entry.shots?.length ? getItemShots(catSel.value, type, entry.id) : []]);
    if (extrasFor !== key) return;
    const readme = files.find((f) => f.path === 'README.md')?.content;
    if (readme && !readmeIn.value.trim()) readmeIn.value = readme.trim();
    if (!shotsTouched) shots = list;
    extrasReady = true;
    paintShots();
    refresh();
  }
  const meta = () => ({ version: verIn.value.trim(), roles: rolesIn.value, tags: tagsIn.value, // Pas encore relus : undefined, shareItem reprend ceux du catalogue.
    readme: extrasReady || readmeIn.value.trim() ? readmeIn.value : undefined, shots: extrasReady || shotsTouched ? shots : undefined, ...(type === 'page' ? { recipe: recipeIn.value.trim() } : {}),
    forkedFrom: forkedFrom(local, catSel.value) });

  const propose = button('Proposer au catalogue', { primary: true, iconName: 'share' });
  const exp = button('Exporter (.mia)', { iconName: 'download' });
  const cancel = button('Annuler');
  cancel.addEventListener('click', d.close);
  exp.addEventListener('click', () => {
    download(`${idIn.value.trim() || 'partage'}.mia`, exportFile(type, idIn.value.trim() || local.id, toFiles(type, data, meta())));
    d.status('Fichier enregistré : à envoyer à qui vous voulez, il s’importe depuis le catalogue.', 'ok');
  });
  propose.addEventListener('click', async () => {
    const item = idIn.value.trim();
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(item)) { d.status('Identifiant : lettres, chiffres et tirets.', 'err'); return; }
    for (const b of [propose, exp, cancel]) b.disabled = true;
    d.status('Envoi de la branche vers le dépôt…');
    try {
      const r = await shareItem(settings, catSel.value, { type, item, data, meta: meta(), changes: changesIn.value, local });
      if (r.unchanged) d.status('Rien à proposer : le catalogue contient déjà cette version.', 'ok');
      else if (r.direct) d.status('✓ Publié : visible dans le catalogue dès maintenant.', 'ok');
      else if (r.url) {
        d.status(`✓ ${r.directRefused ? 'Publication directe refusée par le dépôt (branche protégée ?) : partage envoyé en pull request. ' : 'Branche envoyée. '}La page de pull request s’est ouverte : créez-la pour soumettre votre partage.`, 'ok');
        chrome.tabs.create({ url: r.url });
      }
      else d.status(`✓ Branche ${r.branch} envoyée. Ouvrez une pull request depuis cette branche sur votre forge.`, 'ok');
      onDone?.(r);
      cancel.textContent = 'Fermer';
      cancel.disabled = false;
    } catch (e) {
      d.status(`✗ ${e.message}`, 'err');
      for (const b of [propose, exp, cancel]) b.disabled = false;
      propose.disabled = blocked;
    }
  });
  if (!cats.length) {
    d.body.append(h('p', { className: 'dlg-note' }, 'Aucun catalogue pour l’instant. Ajoutez-en un (dépôt GitHub ou GitLab de votre équipe ou de vos amis) dans ',
      h('a', { href: settingsUrl(), target: '_blank', textContent: 'Réglages → Mémoire & skills → Partage' }), '. En attendant, vous pouvez exporter un fichier .mia.'));
  } else {
    d.body.append(h('div', { className: 'dlg-row' }, field('Catalogue', catSel), field('Identifiant', idIn), field('Version', verIn)),
      h('div', { className: 'dlg-row' }, field('Métiers concernés', rolesIn), field('Tags ou catégories', tagsIn)), rolesList, tagSugg,
      field('Descriptif', readmeIn), field('Ce qui change', changesIn),
      ...(type === 'page' ? [field('Recette (refaire la page avec ses données)', recipeIn)] : []), field('Captures d’écran', shotBox));
    d.dlg.addEventListener('paste', (e) => { const imgs = [...(e.clipboardData?.files || [])]; if (imgs.length) { e.preventDefault(); takeImages(imgs); } });
  }
  d.body.append(findBox, previewBox, modeNote);
  d.foot.append(cancel, exp, propose);
  for (const el of [catSel, idIn]) el.addEventListener('change', () => refresh({ reset: true }));
  for (const el of [verIn, rolesIn, tagsIn, recipeIn, readmeIn]) el.addEventListener('input', () => refresh());
  paintShots();
  refresh({ reset: true });
  changesIn.focus();
}

/** Liste des versions (changelog) : notes de chaque commit ; un commit sans description est résumé par le modèle. */
async function changelogList(settings, catId, entry, since, sinceVersion = '') {
  const box = h('ol', { className: 'dlg-log' }, h('li', { textContent: 'Lecture de l’historique…' }));
  (async () => {
    let commits;
    try { commits = await changelog(catId, entry, since, sinceVersion); } catch (e) { box.replaceChildren(h('li', { textContent: `Historique indisponible : ${e.message}` })); return; }
    if (!commits.length) { box.replaceChildren(h('li', { textContent: 'Aucun changement enregistré.' })); return; }
    box.replaceChildren(...commits.map((c) => h('li', {}, h('b', { textContent: c.label }), h('small', { textContent: ` · ${c.author} · ${fmtDate(c.date)}` }),
      c.generic ? h('div', { className: 'auto', textContent: 'Modification sans description' }) : h('ul', {}, ...c.notes.map((n) => h('li', { textContent: n }))))));
    // Commits sans description depuis la version installée : un résumé automatique du diff, marqué comme tel.
    if (since && commits.some((c) => c.generic)) {
      const auto = h('li', {}, h('b', { textContent: 'Résumé automatique' }), h('div', { className: 'auto', textContent: 'Mia résume les modifications sans description…' }));
      box.append(auto);
      try {
        const notes = await summarizeChanges(settings, catId, entry, since);
        auto.replaceChildren(h('b', { textContent: 'Résumé automatique' }), h('small', { textContent: ' · rédigé par Mia d’après les modifications' }), h('ul', {}, ...(notes.length ? notes : ['Aucune différence de contenu.']).map((n) => h('li', { textContent: n }))));
      } catch (e) { auto.replaceChildren(h('b', { textContent: 'Résumé automatique' }), h('div', { className: 'auto', textContent: `indisponible : ${e.message}` })); }
    }
  })();
  return box;
}

function diffDetails(catId, entry, from) {
  const pre = h('pre', { textContent: 'Chargement…' });
  const det = h('details', {}, h('summary', { textContent: 'Voir le diff' }), pre);
  det.addEventListener('toggle', async () => {
    if (!det.open || pre.dataset.done) return;
    pre.dataset.done = '1';
    try { pre.textContent = (await itemDiff(catId, entry, from)) || 'Aucune différence.'; } catch (e) { pre.textContent = e.message; }
  }, { once: false });
  return det;
}

const appLine = (data) => (data.static || !data.start?.length ? 'Servie par Mia (aucune commande lancée)' : `Commande lancée : ${data.start.join(' ')}`);

/** Captures d'écran (chargées après coup) : vignettes, un clic agrandit ou réduit. */
function shotsGallery(shots) {
  const box = h('div', { className: 'dlg-shots' });
  box.hidden = true;
  shots.then((list) => {
    box.replaceChildren(...list.map((s) => {
      const img = h('img', { src: `data:${s.mime};base64,${s.base64}`, alt: 'Capture d’écran', title: 'Agrandir' });
      img.addEventListener('click', () => { const z = box.classList.toggle('zoom'); for (const i of box.children) i.title = z ? 'Réduire' : 'Agrandir'; });
      return img;
    }));
    box.hidden = !list.length;
  });
  return box;
}

/** Aperçu vivant d'une page (cadre isolé, comme les vignettes de « Mes pages »). */
function pagePreview(html, external) {
  const frame = h('iframe', { title: 'Aperçu de la page', className: 'dlg-frame' });
  const onMsg = (e) => {
    if (e.source !== frame.contentWindow || e.data?.type !== 'mia-ready') return;
    e.source.postMessage({ type: 'mia-render', html, state: [], external: !!external }, '*');
  };
  window.addEventListener('message', onMsg);
  showIsolated(frame, chrome.runtime.getURL('viewer/sandbox.html'), html, external);
  return h('div', { className: 'dlg-thumb' }, frame);
}

/**
 * Fiche d'un élément du catalogue : descriptif, captures, contenu (consignes, aperçu de la page, commande et fichiers
 * de l'app), métiers et tags, historique. Pied : installer, ou l'action de son état chez l'utilisateur.
 * `actions(entry)` : boutons supplémentaires (état installé), fournis par la page du catalogue.
 */
export async function openDetailDialog(settings, entry, { onDone, actions = null } = {}) {
  const inst = entry.installed;
  const d = dialog(`${TYPES[entry.type]} « ${entry.name} »`, 'catalog');
  const cancel = button(inst ? 'Fermer' : 'Annuler');
  cancel.addEventListener('click', d.close);
  const go = inst ? null : button(entry.type === 'app' ? 'Installer et autoriser' : 'Installer', { primary: true, iconName: 'download' });
  d.foot.append(cancel, ...(go ? [go] : actions ? [actions(entry, d.close)] : []));
  // Lien vers l'artefact sur la forge (dossier de l'élément, branche principale), pour lire ses fichiers sur place.
  const web = itemWebUrl(catalogsOf(settings).find((c) => c.id === entry.catalog), entry.catalogBranch, entry.path);
  // Skill : sa commande (/id), celle qu'on tapera dans le chat une fois installé.
  if (entry.type === 'skill') d.body.append(h('p', { className: 'dlg-cmd' }, h('code', { textContent: `/${entry.id}`, title: 'Commande à taper dans le chat' })));
  d.body.append(h('p', { className: 'dlg-note dlg-meta' }, [entry.catalogName, versionLabel(entry), entry.author, fmtDate(entry.date), entry.forkedFrom ? `dérivé de ${entry.forkedFrom}` : ''].filter(Boolean).join(' · '),
    web ? h('a', { href: web, target: '_blank', rel: 'noopener', className: 'dlg-web', title: web }, icon('external'), 'Voir dans le dépôt') : null));
  if (entry.roles?.length || entry.tags?.length) {
    d.body.append(h('div', { className: 'dlg-chips' }, ...(entry.roles || []).map((r) => h('span', { textContent: r, title: 'Métier' })),
      ...(entry.tags || []).map((t) => h('span', { className: 'tag', textContent: t, title: 'Tag' }))));
  }
  const readme = h('div', { className: 'dlg-readme' });
  if (entry.description && !entry.readme) readme.append(h('p', { textContent: entry.description }));
  d.body.append(readme, shotsGallery(entry.shots?.length ? getItemShots(entry.catalog, entry.type, entry.id) : Promise.resolve([])));
  if (go && !fits(entry)) { d.body.append(h('p', { className: 'dlg-find danger', textContent: `Nécessite Mia ${entry.requires} (vous avez la ${miaVersion()}) : mettez Mia à jour pour l’installer.` })); go.disabled = true; }
  if (go) go.disabled = true;
  d.status('Lecture du contenu…');
  let files;
  try { files = await getItemFiles(entry.catalog, entry.type, entry.id); } catch (e) { d.status(`✗ ${e.message}`, 'err'); return; }
  const { data, meta } = fromFiles(entry.type, entry.id, files);
  // Descriptif complet (README.md) : Markdown rendu (texte échappé, sans HTML brut).
  if (meta.readme) readme.innerHTML = renderMarkdown(meta.readme);
  const content = files.filter((f) => !isExtraFile(f.path));
  if (entry.type === 'skill') {
    // Consignes : aperçu Markdown ou SKILL.md du catalogue (numéroté), comme la fiche d'un skill installé.
    d.body.append(skillCard(data.prompt, files.find((f) => /(^|\/)SKILL\.md$/.test(f.path))?.content || data.prompt));
    if (data.context) d.body.append(h('p', { className: 'dlg-note', textContent: `Contexte joint : ${data.context}` }));
    if (data.env?.length) d.body.append(h('p', { className: 'dlg-note', textContent: `Variables d'environnement demandées au lancement (agent local) : ${data.env.join(', ')}` }));
  }
  if (entry.type === 'page') {
    if (meta.recipe) d.body.append(field('Recette (pour la refaire avec ses données)', h('pre', { textContent: meta.recipe })));
    d.body.append(field('Aperçu', pagePreview(data.html, data.external)));
  }
  if (entry.type === 'app') {
    d.body.append(h('p', { className: `dlg-find${data.static ? '' : ' danger'}`, textContent: appLine(data) }));
    if (go) d.body.append(h('p', { className: 'dlg-note', textContent: 'Une app partagée exécute du code écrit par quelqu’un d’autre : installez seulement celles d’un auteur de confiance. Installer l’autorise à se lancer.' }));
    d.body.append(h('details', {}, h('summary', { textContent: `Fichiers (${content.length}) : ${content.map((f) => f.path).join(', ')}` }), preview(content)));
  }
  d.body.append(h('details', {}, h('summary', { textContent: 'Historique des versions' }), await changelogList(settings, entry.catalog, entry, '')));
  d.status(go && entry.type === 'skill' ? 'Le skill devient un skill perso, mis à jour quand le catalogue évolue (avec votre accord).' : '');
  if (!go) return;
  go.disabled = !fits(entry);
  go.addEventListener('click', async () => {
    go.disabled = true;
    d.status('Installation…');
    try {
      const r = await installItem(settings, entry.catalog, entry, { files });
      d.status(`✓ Installé${r.type === 'skill' ? ` : /${r.id}` : ''}${r.skipped?.length ? ` (fichiers non repris : ${r.skipped.join(', ')})` : ''}.`, 'ok');
      cancel.textContent = 'Fermer';
      onDone?.(r);
    } catch (e) { d.status(`✗ ${e.message}`, 'err'); go.disabled = false; }
  });
}
/** Installer = la fiche de l'élément, avec son bouton « Installer ». */
export const openInstallDialog = openDetailDialog;

/** Nouvelle version disponible : nouveautés depuis la version installée, diff, puis Mettre à jour / Plus tard / Épingler. */
export async function openUpdateDialog(settings, inst, { onDone } = {}) {
  const { local, entry } = inst;
  const d = dialog(`${TYPES[entry.type]} « ${local.name} » : ${versionLabel(local.source)} → ${versionLabel(entry)}`, 'refresh');
  if (local.source?.renamedFrom) d.body.append(h('p', { className: 'dlg-find', textContent: `Renommé dans le catalogue : la commande /${local.id} devient /${entry.id}.` }));
  d.body.append(h('p', { className: 'dlg-note', textContent: `${entry.catalogName} · nouveautés depuis votre version` }),
    await changelogList(settings, entry.catalog, entry, local.source.commit, local.source.version), diffDetails(entry.catalog, entry, local.source.commit));
  if (entry.type === 'app') d.body.append(h('p', { className: 'dlg-note', textContent: `${appLine(entry)}. Mettre à jour autorise la nouvelle version à se lancer.` }));
  const update = button('Mettre à jour', { primary: true, iconName: 'download' });
  const later = button('Plus tard');
  const pin = button('Épingler cette version', { iconName: 'pushpin' });
  later.addEventListener('click', d.close);
  pin.addEventListener('click', async () => { await updateSource(settings, local, { pinned: true }); onDone?.(); d.close(); });
  if (!fits(entry)) { update.disabled = true; d.status(`Nécessite Mia ${entry.requires} (vous avez la ${miaVersion()}).`, 'err'); }
  update.addEventListener('click', async () => {
    for (const b of [update, later, pin]) b.disabled = true;
    d.status('Mise à jour…');
    try { await installItem(settings, entry.catalog, entry, { local }); onDone?.(); d.close(); } catch (e) { d.status(`✗ ${e.message}`, 'err'); for (const b of [update, later, pin]) b.disabled = false; }
  });
  d.foot.append(pin, later, update);
}

/**
 * Modifié des deux côtés : garder ma version (cette version du catalogue est écartée), prendre la leur, fusionner
 * avec Mia (résultat relu et corrigeable avant d'être enregistré), ou proposer ma version au catalogue.
 */
export async function openConflictDialog(settings, inst, { onDone } = {}) {
  const { local, entry } = inst;
  const d = dialog(`« ${local.name} » : modifié chez vous et dans le catalogue`, 'merge');
  const choice = (iconName, title, text, fn) => {
    const b = h('button', { type: 'button' }, h('b', {}, icon(iconName), title), h('small', { textContent: text }));
    b.addEventListener('click', fn);
    return b;
  };
  const choices = h('div', { className: 'dlg-choices' });
  const close = button('Fermer');
  close.addEventListener('click', d.close);
  d.foot.append(close);
  const run = async (fn) => {
    for (const b of choices.children) b.disabled = true;
    try { await fn(); } catch (e) { d.status(`✗ ${e.message}`, 'err'); for (const b of choices.children) b.disabled = false; }
  };
  choices.append(
    choice('check', 'Garder la mienne', `Cette version (${versionLabel(entry)}) n’est plus proposée ; la suivante le sera.`, () => run(async () => {
      await updateSource(settings, local, { ignore: entry.tree }); onDone?.(); d.close();
    })),
    choice('download', 'Prendre la leur', 'Votre version est remplacée (exportez-la d’abord si besoin).', () => run(async () => {
      if (!confirm(`Remplacer votre version de « ${local.name} » par celle du catalogue ? Vos modifications seront perdues.`)) { for (const b of choices.children) b.disabled = false; return; }
      d.status('Mise à jour…');
      await installItem(settings, entry.catalog, entry, { local }); onDone?.(); d.close();
    })),
    choice('merge', 'Fusionner avec Mia', 'Mia combine les deux ; vous relisez le résultat avant de l’enregistrer.', () => run(() => mergeFlow(settings, inst, d, choices, onDone))),
    choice('share', 'Proposer ma version', 'Pull request vers le catalogue, pour que tout le monde en profite.', () => { d.close(); openShareDialog(settings, local, { catalog: entry.catalog, onDone }); }),
  );
  d.body.append(h('p', { className: 'dlg-note', textContent: `${entry.catalogName} : ${versionLabel(local.source)} → ${versionLabel(entry)}. Nouveautés du catalogue :` }),
    await changelogList(settings, entry.catalog, entry, local.source.commit, local.source.version), choices);
}

async function mergeFlow(settings, inst, d, choices, onDone) {
  const { local, entry } = inst;
  const t0 = Date.now();
  const tick = setInterval(() => d.status(`${d.dlg.dataset.step || 'Fusion en cours…'} ${Math.round((Date.now() - t0) / 1000)} s`), 1000);
  let result;
  try {
    result = await mergeWithMia(settings, inst, { onStep: (s) => { d.dlg.dataset.step = s; } });
  } finally { clearInterval(tick); }
  choices.remove();
  const area = entry.type === 'skill' ? h('textarea', { rows: 12, value: result.data.prompt }) : null;
  d.body.append(h('p', { className: 'dlg-note', textContent: result.merged.length
    ? `Fusionné par Mia : ${result.merged.join(', ')}. Relisez avant d’enregistrer.`
    : 'Les modifications ne se chevauchaient pas : chaque côté a été repris tel quel.' }),
  area ? field('Consignes fusionnées (modifiables)', area) : preview(entry.type === 'page' ? [{ path: 'page.html', content: result.data.html }] : result.data.files));
  if (entry.type === 'app') d.body.append(h('p', { className: 'dlg-note', textContent: `${appLine(result.data)}. Enregistrer autorise cette version à se lancer.` }));
  const save = button('Enregistrer la fusion', { primary: true, iconName: 'check' });
  d.foot.append(save);
  d.status('Votre copie gardera des différences avec le catalogue : vous pourrez les proposer ensuite.');
  save.addEventListener('click', async () => {
    save.disabled = true;
    const data = area ? { ...result.data, prompt: area.value.trim() } : result.data;
    try {
      await installItem(settings, entry.catalog, entry, { local, data, files: result.theirFiles });
      onDone?.();
      d.close();
    } catch (e) { d.status(`✗ ${e.message}`, 'err'); save.disabled = false; }
  });
}

/** Repère d'un élément venu d'un catalogue : catalogue et version, ou « MAJ » quand une décision l'attend. */
export function shareChip(inst) {
  if (!inst) return null;
  const maj = inst.state === 'update' || inst.state === 'conflict';
  const cat = inst.entry?.catalogName || inst.local.source.catalog;
  const mod = inst.state === 'modified';
  const text = maj ? 'MAJ' : inst.state === 'pending' ? 'Proposé' : mod ? 'Modifié' : inst.local.source.version || cat;
  return h('span', { className: `share-chip${maj ? ' maj' : mod ? ' mod' : ''}`, textContent: text, title: `${cat} · ${({ update: 'nouvelle version disponible', conflict: 'modifié chez vous et dans le catalogue', modified: 'modifié chez vous depuis sa publication : « Republier » propose la nouvelle version', pinned: 'version épinglée', pending: 'en attente de fusion de votre pull request', orphan: 'retiré du catalogue' })[inst.state] || 'à jour'}` });
}

/** Modifié chez soi depuis la publication : le bouton Partager devient « Republier » (titre et mise en avant). */
export const republishes = (inst) => inst?.state === 'modified';
export const republishTitle = (inst) => `Vous l’avez modifié : republier la nouvelle version dans « ${inst.entry?.catalogName || inst.local.source.catalog} »`;


/**
 * Import de skills depuis le disque : aperçu de chaque skill trouvé (consignes), case à cocher, et ce qu'il remplace
 * (skill perso du même identifiant, ou skill intégré qu'il surcharge). `onImport(skills)` enregistre ceux cochés.
 */
export function openSkillImportDialog(found, { custom = [], builtin = [], onImport }) {
  const d = dialog(found.length > 1 ? `Importer ${found.length} skills` : `Importer le skill « ${found[0]?.name || ''} »`, 'download');
  const rows = found.map((s) => {
    const box = h('input', { type: 'checkbox', checked: true });
    const note = custom.some((c) => c.id === s.id) ? 'remplace votre skill du même nom'
      : builtin.some((b) => b.id === s.id) ? 'remplace le skill intégré (« Rétablir l’original » le rétablit)' : '';
    const el = h('details', { className: 'dlg-skill' },
      h('summary', {}, box, h('b', { textContent: ` /${s.id}` }), ` · ${s.name}`, note ? h('span', { className: 'dlg-find warn', textContent: note }) : null,
        h('small', { textContent: s.description || '' })),
      preview([{ path: 'SKILL.md', content: s.prompt }]),
      h('p', { className: 'dlg-note', textContent: `${s.path}${s.context ? ` · contexte : ${s.context === 'tabs' ? 'tous les onglets' : 'historique'}` : ''}` }));
    box.addEventListener('click', (e) => e.stopPropagation());
    box.addEventListener('change', () => { go.disabled = !rows.some((r) => r.box.checked); });
    return { s, box, el };
  });
  d.body.append(...rows.map((r) => r.el),
    h('p', { className: 'dlg-note', textContent: 'Les skills importés deviennent des skills perso, synchronisés avec vos réglages, et modifiables comme les autres.' }));
  const cancel = button('Annuler');
  cancel.addEventListener('click', d.close);
  const go = button('Importer', { primary: true, iconName: 'download' });
  go.addEventListener('click', async () => {
    go.disabled = true;
    try { await onImport(rows.filter((r) => r.box.checked).map((r) => r.s)); d.close(); } catch (e) { d.status(`✗ ${e.message}`, 'err'); go.disabled = false; }
  });
  d.foot.append(cancel, go);
}
