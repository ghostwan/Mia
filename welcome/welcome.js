// Assistant de premier lancement : synchronisation, modèle d'IA (et outils de Mia pour la CLI Copilot), modules.
// La synchronisation vient d'abord : des réglages déjà présents ailleurs sont récupérés (la première synchronisation
// donne raison au service), et les étapes qu'ils rendent inutiles sont sautées.
// Ouvert à l'installation (background.js) et depuis Réglages → Modèle. N'écrit qu'aux actions de l'utilisateur.
import { getSettings, saveSettings } from '../lib/storage.js';
import { listModels } from '../lib/providers.js';
import { mountPresets } from '../lib/endpoints.js';
import { acpOneShot, cliOptions, agentLabel } from '../lib/acp.js';
import { DEV_COPY, TOOLS_INSTALLERS, toolsOs, devInstallCommand } from '../lib/config.js';
import { requestSync, syncProvider, setSyncProvider } from '../lib/sync.js';
import { cleanRepo } from '../lib/githubsync.js';
import { openSidePanel } from '../lib/panel.js';
import { addRevealButtons } from '../lib/secretfield.js';

const $ = (id) => document.getElementById(id);
const STEPS = [...document.querySelectorAll('.step')].map((s) => s.dataset.step);
let settings = await getSettings();
let current = 0;
const history = [];
let recovered = false; // réglages récupérés par la synchronisation

// ---------- Navigation ----------

$('dots').append(...STEPS.map(() => document.createElement('li')));
function show(index) {
  current = Math.max(0, Math.min(STEPS.length - 1, index));
  document.querySelectorAll('.step').forEach((s, i) => { s.hidden = i !== current; });
  [...$('dots').children].forEach((d, i) => { d.className = i < current ? 'done' : i === current ? 'on' : ''; });
  $('skip').parentElement.hidden = STEPS[current] === 'done';
  if (STEPS[current] === 'done') chrome.storage.local.set({ onboarding: { done: Date.now() } });
  window.scrollTo(0, 0);
}
// Réglages récupérés : l'étape Fonctions est sautée ; l'étape Modèle aussi, sauf pour la CLI (outils à installer ici).
function next() {
  const step = STEPS[current];
  if (recovered && step === 'sync') return STEPS.indexOf(settings.provider === 'copilot-cli' ? 'model' : 'done');
  if (recovered && step === 'model') return STEPS.indexOf('done');
  return current + 1;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-next]')) { history.push(current); show(next()); }
  if (e.target.closest('[data-prev]')) show(history.length ? history.pop() : current - 1);
});
$('skip').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

// ---------- Modèle ----------

const FIELDS = {
  'anthropic-key': [(s) => s.anthropic.apiKey, (v) => ({ anthropic: { apiKey: v } })],
  'models-pat': [(s) => s.models.pat, (v) => ({ models: { pat: v } })],
  'custom-url': [(s) => s.custom.baseUrl, (v) => ({ custom: { baseUrl: v } })],
  'custom-key': [(s) => s.custom.apiKey, (v) => ({ custom: { apiKey: v } })],
};
for (const [id, [, patch]] of Object.entries(FIELDS)) {
  $(id).addEventListener('change', async (e) => { settings = await saveSettings(patch(e.target.value.trim())); });
}

const paintPreset = mountPresets({
  select: $('custom-preset'), note: $('custom-preset-note'), url: $('custom-url'), key: $('custom-key'),
  get: () => settings, save: async (patch) => { settings = await saveSettings(patch); },
});

// Choix de l'assistant : « claude-code » = fournisseur copilot-cli avec l'agent local Claude Code.
const choiceOf = (s) => (s.provider === 'copilot-cli' && s.copilotCli?.engine === 'claude' ? 'claude-code'
  : s.provider === 'copilot' ? 'copilot-cli' : s.provider);
function showProvider(choice) {
  document.querySelectorAll('input[name=provider]').forEach((r) => { r.checked = r.value === choice; });
  document.querySelectorAll('.detail[data-for]').forEach((d) => { d.hidden = !d.dataset.for.split(' ').includes(choice); });
  document.querySelectorAll('.for-claude').forEach((e) => { e.hidden = choice !== 'claude-code'; });
  $('tools-what').textContent = choice === 'claude-code'
    ? 'Téléchargez les outils de Mia : ils installent Claude Code et le lien avec Chrome (et Node.js si besoin).'
    : 'Téléchargez les outils de Mia : ils installent la CLI Copilot et le lien avec Chrome (et Node.js si besoin).';
  $('check-status').textContent = '';
  $('check-status').className = 'status';
}
// Les champs suivent les réglages : au départ, puis après une synchronisation qui les a remplacés.
function paintSettings() {
  for (const [id, [read]] of Object.entries(FIELDS)) $(id).value = read(settings);
  paintPreset();
  showProvider(choiceOf(settings));
  for (const f of ['todo']) $(`feat-${f}`).checked = !!settings.features?.[f];
  $('model-recovered').hidden = !recovered;
}
document.querySelectorAll('input[name=provider]').forEach((r) => r.addEventListener('change', async () => {
  const cli = r.value === 'claude-code' || r.value === 'copilot-cli';
  settings = await saveSettings(cli
    ? { provider: 'copilot-cli', copilotCli: { engine: r.value === 'claude-code' ? 'claude' : 'copilot' } }
    : { provider: r.value });
  showProvider(r.value);
}));

// Outils de Mia : installateur macOS, Windows ou Linux pour la version distribuée, script pour une copie du dépôt.
const os = toolsOs();
const release = !DEV_COPY;
$('cli-release').hidden = !release;
$('cli-dev').hidden = release;
$('cli-command').textContent = devInstallCommand(chrome.runtime.id);
$('cli-copy').addEventListener('click', () => navigator.clipboard.writeText($('cli-command').textContent));
if (os) {
  $('tools-download').href = TOOLS_INSTALLERS[os];
  $('tools-download').textContent = { mac: 'Télécharger pour macOS', win: 'Télécharger pour Windows', linux: 'Télécharger pour Linux' }[os];
  if (os === 'mac') {
    $('tools-open').textContent = "Ouvrez le fichier téléchargé et suivez l'installation. Une fenêtre Terminal s'ouvre ensuite pour vous connecter à GitHub. "
      + "Si macOS le bloque : Réglages Système → Confidentialité et sécurité → « Ouvrir quand même ».";
  } else if (os === 'win') {
    $('tools-open').textContent = "Ouvrez le fichier téléchargé : une fenêtre pose deux questions puis vous connecte à GitHub. "
      + "Si Windows affiche « Windows a protégé votre ordinateur » : Informations complémentaires → Exécuter quand même.";
  } else {
    const code = document.createElement('code');
    code.textContent = 'sh mia-outils-linux.run';
    $('tools-open').append('Dans un terminal, depuis le dossier du téléchargement : ', code, ', puis répondez aux questions.');
  }
} else {
  $('cli-release').querySelector('.todo-steps').hidden = true;
  $('tools-unsupported').hidden = false;
}

$('check').addEventListener('click', async () => {
  const out = $('check-status');
  out.className = 'status';
  out.textContent = 'Vérification…';
  try {
    settings = await getSettings();
    if (settings.provider === 'copilot-cli') {
      const { info, engineVersion } = await acpOneShot({ ...cliOptions(settings), messages: [{ role: 'user', content: 'Réponds uniquement : OK' }], meter: { use: 'test' } });
      out.textContent = `✓ ${agentLabel(info, engineVersion, settings.copilotCli?.engine)} répond`;
    } else {
      const models = await listModels({ refresh: true });
      if (!models.length) throw new Error('aucun modèle disponible');
      out.textContent = `✓ ${models.length} modèle(s) disponible(s)`;
    }
    out.className = 'status ok';
  } catch (e) {
    out.className = 'status err';
    out.textContent = `✗ ${e.message}`;
  }
});

// ---------- Fonctions ----------

for (const f of ['todo']) {
  $(`feat-${f}`).addEventListener('change', async (e) => { settings = await saveSettings({ features: { [f]: e.target.checked } }); });
}

// ---------- Synchronisation ----------

$('gh-repo').value = settings.sync.github?.repo || '';
$('gh-token').value = settings.sync.github?.token || '';
let syncChoice = await syncProvider();
const ghReady = () => /^[\w.-]+\/[\w.-]+$/.test(cleanRepo($('gh-repo').value)) && !!$('gh-token').value.trim();
const paintSync = () => {
  document.querySelectorAll('input[name=sync]').forEach((r) => { r.checked = r.value === syncChoice; });
  $('sync-github').hidden = syncChoice !== 'github';
  $('sync-connect-row').hidden = syncChoice === 'none';
  $('sync-connect').textContent = syncChoice === 'github' ? 'Restaurer mes réglages' : '';
  $('sync-connect').disabled = syncChoice === 'github' && !ghReady();
};
paintSync();
document.querySelectorAll('input[name=sync]').forEach((r) => r.addEventListener('change', () => {
  syncChoice = r.value;
  $('sync-status').textContent = '';
  if (syncChoice === 'none') setSyncProvider('none');
  paintSync();
}));
for (const id of ['gh-repo', 'gh-token']) $(id).addEventListener('input', paintSync);
$('sync-connect').addEventListener('click', async () => {
  const out = $('sync-status');
  out.className = 'status';
  out.textContent = 'Connexion…';
  try {
    if (syncChoice === 'github') {
      settings = await saveSettings({ sync: { github: { repo: cleanRepo($('gh-repo').value), token: $('gh-token').value.trim() } } });
    }
    await setSyncProvider(syncChoice);
    out.textContent = 'Synchronisation…';
    const status = await requestSync();
    settings = await getSettings();
    recovered = !!status?.settingsReceived;
    paintSettings();
    out.className = 'status ok';
    out.textContent = recovered ? '✓ Réglages récupérés' : '✓ Connecté et synchronisé';
  } catch (e) {
    out.className = 'status err';
    out.textContent = `✗ ${e.message}`;
  }
});

// ---------- Fin ----------

const commands = await chrome.commands.getAll();
const windowId = (await chrome.windows.getCurrent().catch(() => null))?.id;
$('shortcut').textContent = commands.find((c) => c.name === '_execute_action' || c.name === '_execute_sidebar_action')?.shortcut || (os === 'mac' ? '⌘E' : 'Alt+M');
// Sans attente avant l'ouverture : le panneau ne s'ouvre que dans le geste de l'utilisateur.
$('open-mia').addEventListener('click', () => openSidePanel(windowId));
$('open-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());

paintSettings();
show(0);

addRevealButtons();
