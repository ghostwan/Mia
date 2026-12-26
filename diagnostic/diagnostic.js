// État de Mia : ce qui marche sur ce poste, vérifié en lecture seule à l'ouverture (lib/diagnostic.js).
import { getSettings } from '../lib/storage.js';
import { icon } from '../sidepanel/icons.js';
import { versionLabel, DEV_COPY } from '../lib/config.js';
import { copyText } from '../lib/clipboard.js';
import { planChecks, runDiagnostic, reportText, summary, GROUPS, STATES } from '../lib/diagnostic.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children.filter((c) => c != null && c !== '')); return n; };
const ICONS = { ok: 'check', warn: 'alert', fail: 'x', off: 'minus', run: 'refresh' };
const TABS = { services: 'Réglages d’Outlook et Teams', model: 'Réglages du modèle', sync: 'Réglages de synchronisation', transcription: 'Réglages de transcription' };
const browser = () => {
  const b = navigator.userAgentData?.brands?.find((x) => /chrome|chromium|edge|firefox/i.test(x.brand) && !/not/i.test(x.brand));
  return [b ? `${b.brand} ${b.version}` : (navigator.userAgent.match(/(Firefox|Chrome)\/\d+/) || [''])[0].replace('/', ' '), navigator.userAgentData?.platform || navigator.platform].filter(Boolean).join(' · ');
};

let rows = [];      // lignes affichées, dans l'ordre ; une ligne prévue peut en donner plusieurs (une par fonction d'une page)
let started = 0;
let ticking = null;

function line(r) {
  const running = r.state === 'run';
  const secs = Math.round((Date.now() - started) / 1000);
  const li = el('li', { className: r.state });
  li.dataset.check = r.id;
  li.append(
    el('span', { className: 'dot' }, icon(ICONS[r.state] || 'minus')),
    el('div', { className: 'what' },
      el('div', { className: 'line' }, el('b', { textContent: r.label }), el('span', { className: 'state', textContent: running ? `${r.step}… ${secs} s` : STATES[r.state] })),
      r.detail && el('p', { className: 'detail', textContent: r.detail }),
      r.hint && el('p', { className: 'hint', textContent: r.hint }),
      r.open && el('a', { href: chrome.runtime.getURL(`options/options.html#${r.open}`), target: '_blank', textContent: `${TABS[r.open]} ↗` })),
  );
  return li;
}

function draw() {
  const left = rows.filter((r) => r.state === 'run');
  const planned = new Set(rows.map((r) => r.plan)).size;
  const doneCount = planned - new Set(left.map((r) => r.plan)).size;
  const bad = rows.filter((r) => r.state === 'fail').length; const warn = rows.filter((r) => r.state === 'warn').length;
  $('verdict').textContent = left.length ? 'Vérification en cours…'
    : bad ? `${bad} point${bad > 1 ? 's' : ''} en échec` : warn ? `${warn} point${warn > 1 ? 's' : ''} à regarder` : 'Tout ce qui a été vérifié est en ordre';
  $('progress').textContent = left.length ? `${doneCount} sur ${planned} : ${left[0].step.toLowerCase()}…` : `${rows.length} vérifications : ${summary(rows)}.`;
  $('groups').replaceChildren(...GROUPS.map(([group, title]) => {
    const list = rows.filter((r) => r.group === group);
    return list.length ? el('section', { className: 'card' }, el('h2', { textContent: title }), el('ul', { className: 'rows' }, ...list.map(line))) : '';
  }).filter(Boolean));
  $('copy').disabled = $('rerun').disabled = !!left.length;
  document.body.dataset.done = left.length ? '' : '1';
}

async function run() {
  const settings = await getSettings();
  started = Date.now();
  rows = planChecks(settings).map((p) => ({ ...p, plan: p.id, state: 'run' }));
  draw();
  clearInterval(ticking);
  ticking = setInterval(draw, 1000);
  await runDiagnostic(settings, (id, got) => {
    const at = rows.findIndex((r) => r.plan === id);
    rows.splice(at, rows.filter((r) => r.plan === id).length, ...got.map((r) => ({ ...r, plan: id })));
    draw();
  });
  clearInterval(ticking);
  draw();
}

for (const b of document.querySelectorAll('[data-icon]')) b.append(icon(b.dataset.icon));
$('about').textContent = `Mia ${versionLabel()}${DEV_COPY ? ' · copie du dépôt' : ''} · ${browser()}`;
$('rerun').addEventListener('click', run);
$('copy').addEventListener('click', async () => {
  await copyText(reportText(rows, { browser: browser() }), 'markdown');
  const label = $('copy').lastElementChild; const was = label.textContent;
  label.textContent = 'Copié';
  setTimeout(() => { label.textContent = was; }, 1500);
});
run();
