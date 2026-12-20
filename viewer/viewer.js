// Affiche une page générée par le chat dans un cadre isolé, et conserve l'état de ses cases à cocher.
import { getPages, updatePageState, deletePage } from '../lib/storage.js';
import { showIsolated } from '../lib/firefox.js';
import { downloadPage, askMia } from './common.js';
import { EXTERNAL_RISK } from '../lib/pageimages.js';
import { savePage } from '../lib/storage.js';

const $ = (id) => document.getElementById(id);
const frame = $('frame');
const id = new URLSearchParams(location.search).get('id');

const pages = await getPages();
const page = pages.find((p) => p.id === id);

const fmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
$('pages').replaceChildren(...pages.map((p) => Object.assign(document.createElement('option'), {
  value: p.id, textContent: `${p.title} — ${fmt.format(p.createdAt)}`, selected: p.id === id,
})));
$('pages').addEventListener('change', (e) => { location.search = `?id=${e.target.value}`; });

if (!id) {
  location.replace('pages.html'); // sans page désignée : la galerie
} else if (!page) {
  frame.hidden = true;
  $('empty').hidden = false;
  $('download').hidden = true;
  $('delete').hidden = true;
  $('edit').hidden = true;
} else {
  document.title = page.title;
  let saveTimer;
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow) return;
    if (e.data?.type === 'mia-ready') {
      frame.contentWindow.postMessage({ type: 'mia-render', html: page.html, state: page.state || [], external: !!page.external }, '*');
    } else if (e.data?.type === 'mia-state' && Array.isArray(e.data.state)) {
      clearTimeout(saveTimer);
      const state = e.data.state.slice(0, 2000).map(Boolean);
      saveTimer = setTimeout(() => updatePageState(page.id, state), 200);
    }
  });
  // Le cadre n'est chargé qu'une fois l'écouteur en place, pour ne pas manquer son signal.
  showIsolated(frame, 'sandbox.html', page.html, page.external);

  $('download').addEventListener('click', () => downloadPage(page));
  $('edit').addEventListener('click', () => askMia(page));
  // Contenu externe, page par page et sur demande, avec rappel du risque.
  const ext = $('external');
  ext.hidden = false;
  ext.textContent = page.external ? 'Contenu externe : autorisé' : 'Contenu externe : bloqué';
  ext.classList.toggle('warn', !!page.external);
  ext.title = page.external ? 'Cette page charge des sites tiers. Cliquer pour les bloquer.' : 'Cette page ne contacte aucun site. Cliquer pour autoriser le contenu externe.';
  ext.addEventListener('click', async () => {
    if (!page.external && !confirm(`${EXTERNAL_RISK}\n\nAutoriser le contenu externe pour « ${page.title} » ?`)) return;
    const fresh = (await getPages()).find((p) => p.id === page.id) || page; // cases cochées depuis l'ouverture
    await savePage({ ...fresh, external: !page.external });
    location.reload();
  });
  $('delete').addEventListener('click', async () => {
    if (!confirm('Supprimer cette page ?')) return;
    await deletePage(page.id);
    location.href = 'pages.html';
  });
}
