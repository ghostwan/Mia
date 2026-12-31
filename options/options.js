import { requestReload } from '../lib/reload.js';
import { tempoCloud } from '../lib/tempocloud.js';
import { updateState, pendingOf, updatePage } from '../lib/selfupdate.js';
import { checkShortcuts, forgetLostShortcuts } from '../lib/shortcuts.js';
import { IS_FIREFOX } from '../lib/firefox.js';
import { gitlabUser } from '../lib/gitlab.js';
import { ensureCombos, mountComboManager, withCombo, combosOf, comboText, PHONE_DICTATION, phoneDictation } from '../lib/asrcombos.js';
import { getVoices, forgetVoice, renameVoice } from '../lib/voices.js';
import { nameParts, sameName } from '../lib/people.js';
import { parseLexicon, formatLexicon } from '../lib/lexicon.js';
import { getTodos, clearTodos, lastCleared, restoreCleared } from '../lib/todos.js';
import { getDirectory, saveDirectory, knownFullNames, autoLink, importPeople, exportVoicesWithPeople, importVoicesWithPeople } from '../lib/directory.js';
import { datadogMonitors } from '../lib/analytics.js';
import {
  getSettings, saveSettings, getMemories, addMemories, updateMemory, deleteMemory, clearMemories,
  getCustomSkills, saveCustomSkills, saveSkillEnv, feature, SERVICES, serviceOn, saveMcpSeen, mcpSeenAt, TASK_MODELS, taskModel, defaultModel,
} from '../lib/storage.js';
import { SWITCHES, VALUES, switchOn, valueOf } from '../lib/settingstool.js';

// Modules à case propre ; les services de travail ont chacun leur interrupteur (SERVICES).
const MODULES = ['todo'];
import { listModels, chatStream } from '../lib/providers.js';
import { mountPresets } from '../lib/endpoints.js';
import { sourcePicker, sourcesPatch, todoSourceIds, seenSources } from '../lib/todosources.js';
import { BUILTIN_SKILLS, slugify, getAllSkills, upsertCustomSkill, skillsFromFiles } from '../lib/skills.js';
import { getFavorites, removeFavorite, renameFavorite, chromeFolders, SEARCH_ENGINES, searchEngine, searchTemplate, fold } from '../lib/favorites.js';
import { extensionPortal } from '../lib/usage.js';
import { icon } from '../sidepanel/icons.js';
import { COLORS, DEFAULT_COLOR_LABEL, colorHex } from '../lib/colors.js';
import { addRevealButtons } from '../lib/secretfield.js';
import { initSettingsSearch } from './search.js';
import { pickVoice, localVoices } from '../lib/meetask.js';
import { GRAMMAR_LANGUAGES } from '../lib/grammar.js';
import { signalStatus, signalLink } from '../lib/signal.js';
import { SKILL_LEVELS, skillLevel, parseSources } from '../lib/codeskills.js';
import { getRoutines, upsertRoutine, removeRoutine, addTemplate, scheduleLabel, ROUTINE_TEMPLATES, TEMPO_ROUTINE, isTempo, getTempoRoutine } from '../lib/routines.js';
import { appsDir, listApps, openApp, stopApp, approvalPatch, shortcutPatch, chooseApp } from '../lib/apps.js';
import { isDevMode, detectSelfDir, selfRepo, chosenSelfDir, chooseSelfDir } from '../lib/selfimprove.js';
import { getWatches, removeWatch, setWatchEvery, watchStatus, everyLabel, WATCH_EVERY } from '../lib/watch.js';
import { speechSettings, speakText, downloadVoice, installedVoices, PIPER_DEFAULTS, PIPER_CATALOG, KOKORO_VOICES } from '../lib/voice.js';
import { acpOneShot, cliOptions, cliEngine, listMcpServers, agentLabel } from '../lib/acp.js';
import { testJira, testConfluence, tempoDays } from '../lib/tools.js';
import { dayKey } from '../lib/dashboard.js';
import { afterTranscript } from '../lib/publish.js';
import { exclusive } from '../lib/lock.js';
import { valueOf as settingValue, findSetting, loadAll, saveAll, changedSettings, resetSetting } from '../lib/settingstool.js';
import { m365Login, m365Logout, m365Status, m365RedirectUri } from '../lib/m365.js';
import { companyDomain, parseSites, parseSenders } from '../lib/guard.js';
import { accessRows } from '../lib/microsoft.js';
import { createTranscriber, encodeWav } from '../lib/transcribe.js';
import { toolsInstaller, devInstallCommand, versionLabel } from '../lib/config.js';
import { restoreSettings, settingsBackup, requestSync, syncProvider, setSyncProvider } from '../lib/sync.js';
import { githubConfigured, githubSyncStatus } from '../lib/githubsync.js';
import { shareOn, catalogsOf, catalogById, newCatalog, syncCatalog, removeCatalog, cachedCatalogs, catalogView, configureCatalog, publishesDirect, migrateSkillsRepo, renameInCatalog } from '../lib/catalog.js';
import { refreshSprint, sprintStatus, teamsReady, findTeams, teamsOfTicket, sameTeam } from '../lib/headinfo.js';
import { openSkillSheet, skillOrigin, lineEditor, sheetDialog } from '../viewer/skillsheet.js';
import { openShareDialog, openUpdateDialog, openConflictDialog, shareChip, openSkillImportDialog, republishes, republishTitle } from '../viewer/share.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

let settings;

function showProvider(provider) {
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.dataset.provider === provider));
  document.querySelectorAll('input[name=provider]').forEach((r) => { r.checked = r.value === provider; });
  paintTaskModels();
}

// Modèle par fonction : « Comme le chat » (« Dernier choisi dans le chat » pour le modèle par défaut, '') puis les modèles du fournisseur actif, avec leur multiplicateur.
const modelLabel = (m) => (m.cost != null ? `${m.name} · ${String(m.cost).replace('.', ',')}×` : m.name);
async function paintTaskModels() {
  if (!settings) return;
  const models = (await listModels().catch(() => [])).filter((m) => m.id);
  for (const task of TASK_MODELS) {
    const select = $(`task-model-${task}`);
    const saved = taskModel(settings, task);
    const list = saved && !models.some((m) => m.id === saved) ? [...models, { id: saved, name: saved }] : models;
    select.replaceChildren(el('option', { value: '', textContent: task === 'default' ? 'Dernier choisi dans le chat' : 'Comme le chat' }), ...list.map((m) => el('option', { value: m.id, textContent: modelLabel(m) })));
    select.value = saved;
  }
  $('task-model-todo-row').hidden = !feature(settings, 'todo');
}

// Champs simples : [id, lecture depuis les réglages, patch à enregistrer]
const FIELDS = [
  ['anthropic-key', (s) => s.anthropic.apiKey, (v) => ({ anthropic: { apiKey: v.trim() } })],
  ['models-pat', (s) => s.models.pat, (v) => ({ models: { pat: v.trim() } })],
  ['models-org', (s) => s.models.org, (v) => ({ models: { org: v.trim() } })],
  ['custom-url', (s) => s.custom.baseUrl, (v) => ({ custom: { baseUrl: v.trim() } })],
  ['custom-key', (s) => s.custom.apiKey, (v) => ({ custom: { apiKey: v.trim() } })],
  ['images-key', (s) => s.images.apiKey, (v) => ({ images: { apiKey: v.trim() } })],
  ['maps-key', (s) => s.maps.apiKey, (v) => ({ maps: { apiKey: v.trim() } })],
  ['images-model', (s) => s.images.model, (v) => ({ images: { model: v.trim() } })],
  ['jira-url', (s) => s.services.jira.baseUrl, (v) => ({ services: { jira: { baseUrl: v.trim().replace(/\/+$/, '') } } })],
  ['confluence-url', (s) => s.services.confluence.baseUrl, (v) => ({ services: { confluence: { baseUrl: v.trim().replace(/\/+$/, '') } } })],
  ['confluence-meetings', (s) => s.services.confluence.meetings, (v) => ({ services: { confluence: { meetings: v.trim() } } })],
  ['confluence-meetings-label', (s) => s.services.confluence.meetingsLabel, (v) => ({ services: { confluence: { meetingsLabel: v.trim() } } })],
  ['publish-notion-page', (s) => s.publish.notion.page, (v) => ({ publish: { notion: { page: v.trim() } } })],
  ['rooms-sites', (s) => s.rooms.sites, (v) => ({ rooms: { sites: v.trim() } })],
  ['share-role', (s) => s.share.role, (v) => ({ share: { role: v.trim() } })],
  ['apps-dir', (s) => s.apps.dir, (v) => ({ apps: { dir: v.trim() } })],
  ['code-sources', (s) => s.code?.skillSources, (v) => ({ code: { skillSources: parseSources(v).join('\n') } })],
  ['code-dir', (s) => s.code?.dir, (v) => ({ code: { dir: v.trim() } })],
  ['dash-lead', (s) => s.dashboard.lead, (v) => ({ dashboard: { lead: Math.min(120, Math.max(1, Math.round(Number(v) || 15))) } })],
  ['dash-min', (s) => s.dashboard.minAttendees, (v) => ({ dashboard: { minAttendees: Math.max(0, Math.round(Number(v) || 0)) } })],
  ['dash-skip', (s) => s.dashboard.skip, (v) => ({ dashboard: { skip: v.trim() } })],
  ['dash-source', (s) => s.dashboard.source, (v) => ({ dashboard: { source: v } })],
  ['tempo-hours', (s) => s.services.tempo.hoursPerDay, (v) => ({ services: { tempo: { hoursPerDay: Math.max(0, Number(v) || 7) } } })],
  ['tempo-token', (s) => s.services.tempo.token, (v) => ({ services: { tempo: { token: v.trim() } } })],
  ['tempo-issue', (s) => s.services.tempo.defaultIssue, (v) => ({ services: { tempo: { defaultIssue: v.trim().toUpperCase() } } })],
  ['tempo-comment', (s) => s.services.tempo.comment, (v) => ({ services: { tempo: { comment: v.trim() } } })],
  ['gitlab-url', (s) => s.services.gitlab.baseUrl, (v) => ({ services: { gitlab: { baseUrl: v.trim().replace(/\/+$/, '') } } })],
  ['gitlab-projects', (s) => s.services.gitlab.projects, (v) => ({ services: { gitlab: { projects: v.trim() } } })],
  ['gitlab-token', (s) => s.services.gitlab.token, (v) => ({ services: { gitlab: { token: v.trim() } } })],
  ['bq-project', (s) => s.services.bigquery.project, (v) => ({ services: { bigquery: { project: v.trim() } } })],
  ['bq-dataset', (s) => s.services.bigquery.dataset, (v) => ({ services: { bigquery: { dataset: v.trim() } } })],
  ['bq-docs', (s) => s.services.bigquery.docs, (v) => ({ services: { bigquery: { docs: v.trim() } } })],
  ['translate-lang', (s) => s.translate.lang, (v) => ({ translate: { lang: v.trim() || 'français' } })],
  ['dd-site', (s) => s.services.datadog.site, (v) => ({ services: { datadog: { site: v.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '') } } })],
  ['dd-api-key', (s) => s.services.datadog.apiKey, (v) => ({ services: { datadog: { apiKey: v.trim() } } })],
  ['dd-app-key', (s) => s.services.datadog.appKey, (v) => ({ services: { datadog: { appKey: v.trim() } } })],
  ['m365-client', (s) => s.services.m365.clientId, (v) => ({ services: { m365: { clientId: v.trim() } } })],
  ['m365-tenant', (s) => s.services.m365.tenant, (v) => ({ services: { m365: { tenant: v.trim() || 'organizations' } } })],
  ['m365-scopes', (s) => s.services.m365.scopes, (v) => ({ services: { m365: { scopes: v.trim() || 'User.Read Mail.Read Chat.Read Calendars.Read' } } })],
  ['usage-token', (s) => s.usage.githubToken, (v) => ({ usage: { githubToken: v.trim() } })],
  ['usage-allowance', (s) => s.usage.copilotAllowance, (v) => ({ usage: { copilotAllowance: Math.max(1, Number(v) || 300) } })],
  ['usage-extension', (s) => s.usage.extensionUrl, (v) => ({ usage: { extensionUrl: extensionPortal(v) || v.trim() } })],
  ['gh-repo', (s) => s.sync.github.repo, (v) => ({ sync: { github: { repo: v.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '') } } })],
  ['gh-branch', (s) => s.sync.github.branch, (v) => ({ sync: { github: { branch: v.trim() } } })],
  ['gh-token', (s) => s.sync.github.token, (v) => ({ sync: { github: { token: v.trim() } } })],
  ['lexicon-text', (s) => formatLexicon(s.transcription.lexicon?.entries), (v) => ({ transcription: { lexicon: { entries: parseLexicon(v) } } })],
  ['instructions', (s) => s.customInstructions, (v) => ({ customInstructions: v })],
  ['user-name', (s) => s.userName, (v) => ({ userName: v.trim() })],
  ['fullpage-width', (s) => s.fullPageWidth, (v) => ({ fullPageWidth: v })],
  ['todo-triggers', (s) => s.todoTriggers, (v) => ({ todoTriggers: v.trim() })],
  // Protection contre les consignes cachées (lib/guard.js) : une entrée par ligne.
  ['guard-sites', (s) => (s.guard?.sites || []).join('\n'), (v) => ({ guard: { sites: parseSites(v) } })],
  ['guard-senders', (s) => (s.guard?.senders || []).join('\n'), (v) => ({ guard: { senders: parseSenders(v) } })],
  ['asr-engine', (s) => s.transcription.engine, (v) => ({ transcription: { engine: v } })],
  ['asr-language', (s) => s.transcription.language, (v) => ({ transcription: { language: v.trim().toLowerCase() } })],
  ['asr-url', (s) => s.transcription.api.baseUrl, (v) => ({ transcription: { api: { baseUrl: v.trim().replace(/\/+$/, '') } } })],
  ['asr-key', (s) => s.transcription.api.apiKey, (v) => ({ transcription: { api: { apiKey: v.trim() } } })],
  ['asr-api-model', (s) => s.transcription.api.model, (v) => ({ transcription: { api: { model: v.trim() || 'whisper-1' } } })],
  ['language', (s) => s.language, (v) => ({ language: v.trim() })],
  ['grammar-server', (s) => s.grammar.server, (v) => ({ grammar: { server: v.trim().replace(/\/+$/, '') } })],
  ['grammar-language', (s) => s.grammar.language || 'auto', (v) => ({ grammar: { language: v } })],
  ['grammar-exclude', (s) => s.grammar.exclude, (v) => ({ grammar: { exclude: v.trim() } })],
  ['grammar-dictionary', (s) => (s.grammar.dictionary || []).join('\n'), (v) => ({ grammar: { dictionary: [...new Set(v.split('\n').map((w) => w.trim()).filter(Boolean))] } })],
];
/** Sources de /todo : le choix de ce profil, sinon celles utilisées tant qu'il n'est pas fait. */
async function paintTodoSources() {
  const { node } = sourcePicker({
    ids: todoSourceIds(settings), sites: settings.todoSources?.sites, seen: await seenSources(), settings,
    onChange: async (chosen) => { settings = await saveSettings(sourcesPatch(settings, chosen)); paintServices(); },
  });
  $('todo-sources').replaceChildren(node);
}
const CHECKS = [
  ['ms-background', 'msBackground'],
  ['nt-todos', 'newTabTodos'],
  ['memory', 'memoryEnabled'],
  ['web-search', 'webSearch'],
  ['bubble', 'selectionBubble'],
  ['sort-fixes', 'sortFixes'],
  ['notify-ask', 'notifyAsk'],
  ['copy-choice', 'copyChoice'],
  ['newtab', 'newTab'],
  ['whats-new', 'whatsNew'],
];

$('open-welcome').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('welcome/welcome.html') }));

$('test').addEventListener('click', async () => {
  const out = $('test-result');
  out.textContent = 'Test en cours…';
  try {
    if (settings.provider === 'copilot-cli') {
      const { text, info, engineVersion } = await acpOneShot({ ...cliOptions(settings), messages: [{ role: 'user', content: 'Réponds uniquement : OK' }], meter: { use: 'test' } });
      out.textContent = `✓ ${agentLabel(info, engineVersion, settings.copilotCli?.engine)} répond « ${text.trim().slice(0, 40)} »`;
      return;
    }
    const models = await listModels({ refresh: true });
    const wanted = defaultModel(settings);
    const model = models.some((m) => m.id === wanted) ? wanted : models[0]?.id || wanted;
    const reply = await chatStream({ model, messages: [{ role: 'user', content: 'Réponds uniquement : OK' }], meter: { use: 'test' } });
    out.textContent = `✓ ${models.length} modèle(s) disponibles — ${model} répond « ${reply.trim().slice(0, 40)} »`;
  } catch (e) {
    out.textContent = `✗ ${e.message}`;
  }
});

// ---------- Liens d'aide : chaque étape de configuration s'ouvre dans un nouvel onglet ----------

const field = (id) => $(id).value.trim().replace(/\/+$/, '');
const LINKS = {
  'gh-token-new': () => 'https://github.com/settings/personal-access-tokens/new',
  'usage-page': () => chrome.runtime.getURL('usage/usage.html'),
  'diagnostic-page': () => chrome.runtime.getURL('diagnostic/diagnostic.html'),
  'topics-page': () => chrome.runtime.getURL('topics/topics.html'),
  'usage-token-new': () => 'https://github.com/settings/personal-access-tokens/new',
  'entra-apps': () => 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
  'jira-open': () => field('jira-url') || ['jira-url'],
  'confluence-open': () => field('confluence-url') || ['confluence-url'],
  'gitlab-open': () => field('gitlab-url') || ['gitlab-url'],
  'gitlab-token': () => (field('gitlab-url') ? `${field('gitlab-url')}/-/user_settings/personal_access_tokens?name=Mia&scopes=read_api` : ['gitlab-url']),
  'dd-open': () => (field('dd-site') ? `https://${field('dd-site').replace(/^https?:\/\//, '')}` : ['dd-site']),
  'dd-api-keys': () => (field('dd-site') ? `https://${field('dd-site').replace(/^https?:\/\//, '')}/organization-settings/api-keys` : ['dd-site']),
  'dd-app-keys': () => (field('dd-site') ? `https://${field('dd-site').replace(/^https?:\/\//, '')}/personal-settings/application-keys` : ['dd-site']),
  'bq-console': () => `https://console.cloud.google.com/bigquery${field('bq-project') ? `?project=${encodeURIComponent(field('bq-project'))}` : ''}`,
  'chrome-extensions': () => 'chrome://extensions',
  'chrome-shortcuts': () => 'chrome://extensions/shortcuts',
};
if (IS_FIREFOX) for (const b of document.querySelectorAll('[data-open="chrome-shortcuts"]')) b.textContent = b.textContent.replace('dans Chrome', 'dans Firefox');
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-open]');
  if (link) {
    e.preventDefault();
    // Firefox n'ouvre pas ses pages internes depuis une extension : fonctions dédiées à la place.
    if (IS_FIREFOX && link.dataset.open === 'chrome-shortcuts') { globalThis.browser.commands.openShortcutSettings(); return; }
    if (IS_FIREFOX && link.dataset.open === 'chrome-extensions') { requestReload(); return; }
    const target = LINKS[link.dataset.open]();
    // Adresse inconnue tant que le champ dont elle dépend est vide : on y place le curseur.
    if (Array.isArray(target)) $(target[0]).focus(); else chrome.tabs.create({ url: target });
  }
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    e.preventDefault();
    navigator.clipboard.writeText($(copy.dataset.copy).textContent);
    copy.textContent = 'Copié ✓';
    setTimeout(() => { copy.textContent = 'Copier'; }, 1500);
  }
});

// ---------- Services connectés ----------

$('gitlab-test').addEventListener('click', async (e) => {
  e.preventDefault();
  const out = $('gitlab-result');
  out.textContent = 'Test en cours…';
  try {
    out.textContent = `✓ Connecté en tant que ${await gitlabUser({ services: { gitlab: { baseUrl: $('gitlab-url').value, token: $('gitlab-token').value.trim(), projects: '' } } })}`;
  } catch (err) {
    out.textContent = `✗ ${err.message}`;
  }
});

// Tempo : jeton demandé avec Jira Cloud seulement ; le test lit la feuille de temps du jour, comme le fera Mia.
const paintTempoToken = () => { $('tempo-token-row').hidden = !tempoCloud({ services: { jira: { baseUrl: $('jira-url').value }, tempo: { token: $('tempo-token').value } } }); };
$('jira-url').addEventListener('input', paintTempoToken);
$('tempo-test').addEventListener('click', async (e) => {
  e.preventDefault();
  const out = $('tempo-result');
  out.textContent = 'Test en cours…';
  try {
    const s = await getSettings();
    const day = dayKey();
    const { days, unread } = await tempoDays({ ...s, services: { ...s.services, jira: { ...s.services.jira, baseUrl: $('jira-url').value }, tempo: { ...s.services.tempo, token: $('tempo-token').value.trim() } } }, day, day);
    if (unread) throw new Error(`horaires lus, mais pas les heures saisies : ${unread}`);
    const today = days.find((d) => d.date === day);
    out.textContent = `✓ Connecté à Tempo. Aujourd'hui : ${today?.work ? `${today.done} h saisies sur ${today.required} h` : 'jour non ouvré'}.`;
  } catch (err) {
    out.textContent = `✗ ${err.message}`;
  }
});

$('dd-test').addEventListener('click', async (e) => {
  e.preventDefault();
  const out = $('dd-result');
  out.textContent = 'Test en cours…';
  try {
    const settings = { services: { datadog: { site: $('dd-site').value, apiKey: $('dd-api-key').value.trim(), appKey: $('dd-app-key').value.trim() } } };
    out.textContent = `✓ Clés acceptées. Moniteurs : ${(await datadogMonitors(settings, {})).split('\n').length} ligne(s) lue(s).`;
  } catch (err) {
    out.textContent = `✗ ${err.message}`;
  }
});

for (const [name, test] of [['jira', testJira], ['confluence', testConfluence]]) {
  $(`${name}-test`).addEventListener('click', async (e) => {
    e.preventDefault();
    const out = $(`${name}-result`);
    out.textContent = 'Test en cours…';
    try {
      // Le champ n'est enregistré qu'à la perte de focus : on teste la valeur affichée.
      out.textContent = `✓ Connecté en tant que ${await test($(`${name}-url`).value)}`;
    } catch (err) {
      out.textContent = `✗ ${err.message}`;
    }
  });
}

async function refreshM365(error) {
  const { connected, account, mode } = await m365Status();
  const status = $('m365-status');
  status.className = `status ${error ? 'err' : connected ? 'ok' : mode === 'session-limited' ? 'warn' : ''}`;
  const how = mode === 'session' ? ' via la session d\'un onglet ouvert' : '';
  const limited = mode === 'session-limited';
  status.textContent = error || (connected ? `✓ Connecté${account ? ` en tant que ${account}` : ''}${how}`
    : limited ? 'Session détectée mais droits insuffisants (annuaire seulement) : Mia lit vos onglets. Pour l\'accès complet (mails, chats, réunions), enregistrez une application ci-dessous.'
      : 'Non connecté (ouvrez un onglet Teams ou Outlook déjà connecté, ou enregistrez une application)');
  $('m365-logout').hidden = mode !== 'app';
  paintMicrosoft({ connected, account, mode });
}

/** Carte « Outlook et Teams » : état de chaque accès, dans l'ordre où Mia les essaie, et celui qui sert. */
const ACCESS_STATES = { ok: 'Utilisable', off: 'Désactivé', no: 'Indisponible' };
function paintMicrosoft(status) {
  const rows = accessRows(settings, status);
  for (const r of rows) {
    const li = document.querySelector(`#ms-access [data-access="${r.id}"]`);
    li.dataset.state = r.state;
    li.querySelector('.ms-state').textContent = ACCESS_STATES[r.state];
    li.querySelector('.ms-detail').textContent = r.detail;
  }
  const used = rows.find((r) => r.state === 'ok');
  $('ms-used').textContent = `Accès utilisé en ce moment : ${used.label}.`;
  for (const li of document.querySelectorAll('#ms-access li')) li.classList.toggle('used', li.dataset.access === used.id);
  $('m365-session').checked = settings.services.m365.session !== false;
  $('cli-workiq-off').closest('label').hidden = settings.provider !== 'copilot-cli';
}
$('m365-session').addEventListener('change', async (e) => { settings = await saveSettings({ services: { m365: { session: e.target.checked } } }); refreshM365(); });
// Une case de la carte change l'état des accès : on le relit une fois le réglage enregistré.
$('ms-card').addEventListener('change', () => setTimeout(async () => { settings = await getSettings(); refreshM365(); }, 150));
$('m365-connect').addEventListener('click', async () => {
  try { await m365Login(); refreshM365(); } catch (e) { refreshM365(e.message); }
});
$('m365-logout').addEventListener('click', async () => { await m365Logout(); refreshM365(); });

// ---------- Synchronisation ----------

// Service de synchronisation : un seul à la fois, choix propre à cet ordinateur.
async function showSyncProvider() {
  const provider = await syncProvider();
  document.querySelectorAll('input[name=sync-provider]').forEach((r) => { r.checked = r.value === provider; });
  $('sync-github-box').hidden = provider !== 'github';
}
document.querySelectorAll('input[name=sync-provider]').forEach((r) => r.addEventListener('change', async () => {
  await setSyncProvider(r.value);
  showSyncProvider();
}));
showSyncProvider();

const fmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
async function refreshSync() {
  const backup = await settingsBackup();
  $('sync-backup').hidden = !backup;
  if (backup) $('sync-backup-at').textContent = `le ${fmt.format(backup.at)}`;
}
// Le raccourci se règle dans la page du navigateur : on affiche celui en vigueur, relu au retour sur les réglages.
async function refreshShortcut() {
  const commands = await chrome.commands.getAll();
  const show = (name, id) => { $(id).textContent = commands.find((c) => c.name === name)?.shortcut || 'aucun'; };
  show(commands.some((c) => c.name === '_execute_sidebar_action') ? '_execute_sidebar_action' : '_execute_action', 'shortcut'); // Firefox : barre latérale
  show('open-todo', 'shortcut-todo');
  show('open-full', 'shortcut-full');
  show('copy-url', 'shortcut-url');
  // Raccourcis perdus (Mia réinstallée : Chrome les efface) : rappel avec le lien vers la page de Chrome.
  const lost = await checkShortcuts().catch(() => []);
  $('shortcuts-lost').hidden = !lost.length;
  $('shortcuts-lost-text').textContent = lost.length ? `Raccourcis perdus (Chrome les efface quand Mia est réinstallée) : ${lost.map((l) => `« ${l.description} »${l.was ? ` (${l.was})` : ''}`).join(', ')}.` : '';
  chrome.runtime.sendMessage({ type: 'mia:shortcuts-changed' }).catch(() => {});
}
$('shortcuts-ignore').addEventListener('click', async () => { await forgetLostShortcuts(); refreshShortcut(); });
refreshShortcut();
window.addEventListener('focus', refreshShortcut);

// Couleur des conversations : pastilles (violet de Mia, puis la palette) ; les chats ouverts suivent aussitôt.
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
function paintChatColor() {
  const current = colorHex(settings.chatColor) ? settings.chatColor : '';
  $('chat-color').replaceChildren(...['', ...Object.keys(COLORS)].map((name) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = b.ariaLabel = name ? COLORS[name][0] : DEFAULT_COLOR_LABEL;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(name === current));
    b.style.setProperty('--sw', colorHex(name, darkScheme.matches) || 'var(--accent)');
    b.addEventListener('click', async () => {
      settings = await saveSettings({ chatColor: name });
      paintChatColor();
      $('chat-color').querySelector('[aria-checked="true"]').focus();
    });
    return b;
  }));
}
darkScheme.addEventListener('change', () => { if (settings) paintChatColor(); });

$('sync-restore').addEventListener('click', async () => { await restoreSettings(); await reloadFromStorage(); refreshSync(); });
// ---------- Synchronisation avec un dépôt GitHub privé ----------
const GH_CHECKS = ['full', 'private', 'agenda', 'voices', 'secrets'];
async function refreshGithubSync(message) {
  const gh = settings.sync.github || {};
  for (const k of GH_CHECKS) $(`gh-${k}`).checked = !!gh[k];
  $('gh-transcripts').checked = gh.transcripts !== false; // cochée par défaut, y compris pour un réglage enregistré avant son ajout
  $('gh-chat-days').value = Number.isFinite(gh.chatDays) && gh.chatDays >= 0 ? gh.chatDays : 60;
  const st = await githubSyncStatus();
  const sizeBox = $('gh-size');
  sizeBox.hidden = !(st.size && st.repo === gh.repo);
  if (!sizeBox.hidden) {
    const mo = (n) => (n < 1e5 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(1).replace('.', ',')} Mo`);
    const names = { conversations: 'chats', 'old-conversations': 'anciens chats', meetings: 'transcriptions', pages: 'pages', crs: 'comptes rendus', topics: 'sujets', apps: 'applications', skills: 'skills', usage: 'consommation', autres: 'réglages' };
    const parts = Object.entries(st.size.groups).filter(([, n]) => n >= 1e3).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${names[g] || g} ${mo(n)}`);
    const repo = st.size.repoKb ? ` · dépôt GitHub avec historique : ${mo(st.size.repoKb * 1024)}` : '';
    sizeBox.textContent = `Taille des données de Mia dans le dépôt : ${mo(st.size.total)} (${parts.join(', ') || 'vide'})${repo}`;
    sizeBox.className = `status${st.size.repoKb > 500e3 ? ' err' : ''}`;
  }
  // Lien vers le dépôt (et sa branche si elle est choisie), pour consulter les données ou leur historique.
  const repo = /^[\w.-]+\/[\w.-]+$/.test(gh.repo || '') ? gh.repo : '';
  $('gh-repo-open').hidden = !repo;
  if (repo) $('gh-repo-open').querySelector('a').href = `https://github.com/${repo}${gh.branch ? `/tree/${encodeURIComponent(gh.branch)}` : ''}`;
  const status = $('gh-sync-status');
  const ready = await githubConfigured();
  const fmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const error = message || st.error;
  status.className = `status ${error ? 'err' : ready && st.lastSync ? 'ok' : ''}`;
  status.textContent = error ? `✗ ${error}`
    : !ready ? 'Non configurée : renseignez le dépôt et le jeton.'
      : st.lastSync && st.repo === gh.repo ? `✓ Synchronisé le ${fmt.format(st.lastSync)} avec ${st.repo}${st.commit ? ` (commit ${st.commit.slice(0, 7)})` : ''}${typeof st.apps === 'number' ? ` · ${st.apps} application${st.apps > 1 ? 's' : ''} locale${st.apps > 1 ? 's' : ''}` : ''}${st.appsError ? ` · applications locales non synchronisées : ${st.appsError}` : ''}` : '✓ Configurée — première synchronisation en attente';
  // Clés non reprises : l'adresse du service a changé sur un autre ordinateur (lib/sync.js, KEY_TARGET).
  const keys = $('gh-sync-keys');
  keys.hidden = !st.keysCleared?.length;
  keys.textContent = keys.hidden ? '' : `Clé à ressaisir sur cet ordinateur (${st.keysCleared.join(', ')}) : l’adresse du service a changé sur un autre ordinateur, l’ancienne clé ne lui a pas été envoyée.`;
  // Applications disparues d'ici : gardées au dépôt tant que l'utilisateur n'a pas répondu (lib/apps.js, planAppsSync).
  const gone = st.appsMissing || [];
  $('gh-sync-apps').hidden = !gone.length;
  $('gh-sync-apps-list').replaceChildren(...gone.map((id) => {
    const answer = (label, choice, title) => {
      const b = el('button', { type: 'button', className: 'small', textContent: label, title });
      b.addEventListener('click', async () => {
        if (choice === 'remove' && !confirm(`Supprimer « ${id} » et ses données de tous vos ordinateurs ? L’historique du dépôt GitHub en garde une copie.`)) return;
        for (const x of $('gh-sync-apps-list').querySelectorAll('button')) x.disabled = true;
        await chooseApp(id, choice);
        try { await requestSync(); refreshGithubSync(); } catch (e) { refreshGithubSync(e.message); }
      });
      return b;
    };
    return el('li', { className: 'app' }, el('span', { textContent: id }), answer('Remettre ici', 'restore', 'Reprendre ses fichiers depuis le dépôt'), answer('Supprimer partout', 'remove', 'La retirer du dépôt et des autres ordinateurs'));
  }));
  $('gh-sync-now').disabled = !ready;
}
$('gh-chat-days').addEventListener('change', async (e) => {
  const n = Math.max(0, Math.min(3650, Math.round(Number(e.target.value) || 0)));
  e.target.value = n;
  settings = await saveSettings({ sync: { github: { chatDays: n } } });
});
$('gh-transcripts').addEventListener('change', async (e) => { settings = await saveSettings({ sync: { github: { transcripts: e.target.checked } } }); });
for (const k of GH_CHECKS) {
  $(`gh-${k}`).addEventListener('change', async (e) => { settings = await saveSettings({ sync: { github: { [k]: e.target.checked } } }); });
}
for (const id of ['gh-repo', 'gh-branch', 'gh-token']) $(id).addEventListener('change', () => setTimeout(() => refreshGithubSync(), 100));
$('gh-sync-now').addEventListener('click', async () => {
  $('gh-sync-status').className = 'status';
  $('gh-sync-status').textContent = 'Synchronisation en cours…';
  try { await requestSync(); await reloadFromStorage(); refreshGithubSync(); } catch (e) { refreshGithubSync(e.message); }
});

// ---------- Mémoire ----------

async function renderMemories() {
  const list = await getMemories();
  $('memories').replaceChildren(...(list.length ? list.map((m) => {
    const del = el('button', { className: 'small', textContent: 'Oublier' });
    del.addEventListener('click', async () => { await deleteMemory(m.id); renderMemories(); });
    const edit = el('button', { className: 'small', textContent: 'Modifier' });
    const row = el('li', {}, el('span', { textContent: m.text }), edit, del);
    edit.addEventListener('click', () => editMemory(row, m));
    return row;
  }) : [el('li', { className: 'empty', textContent: 'Aucun souvenir pour le moment.' })]));
}
// Modification sur place : le texte devient un champ ; Entrée ou « Enregistrer » garde, Échap ou « Annuler » renonce.
// Un texte vidé oublie le souvenir.
function editMemory(row, m) {
  const field = el('textarea', { className: 'memory-edit', value: m.text, rows: 1 });
  const fit = () => { field.style.height = 'auto'; field.style.height = `${field.scrollHeight}px`; };
  const save = el('button', { className: 'small primary', textContent: 'Enregistrer' });
  const cancel = el('button', { className: 'small', textContent: 'Annuler' });
  const done = async (keep) => {
    if (keep) await updateMemory(m.id, field.value);
    renderMemories();
  };
  save.addEventListener('click', () => done(true));
  cancel.addEventListener('click', () => done(false));
  field.addEventListener('input', fit);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); done(true); }
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
  });
  row.classList.add('editing');
  row.replaceChildren(el('span', {}, field), cancel, save);
  requestAnimationFrame(fit);
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}
$('memory-add').addEventListener('click', async () => {
  const v = $('memory-new').value.trim();
  if (!v) return;
  const { full } = await addMemories([v]);
  if (full) return alert('La mémoire de Mia est pleine : effacez des souvenirs avant d’en ajouter.');
  $('memory-new').value = '';
  renderMemories();
});
$('memory-clear').addEventListener('click', async () => {
  if (confirm('Effacer tous les souvenirs ?')) { await clearMemories(); renderMemories(); }
});

// ---------- Skills ----------

// Ligne d'un skill : un clic sur son nom ouvre sa fiche (onView) ; « Modifier » ouvre directement l'éditeur.
const skillRow = (s, onDelete, onEdit, onView) => {
  const label = el('span', {}, `/${s.id} — ${s.name}`, el('small', { textContent: s.description || s.prompt.slice(0, 120) }));
  const row = el('li', {}, label);
  if (onView) {
    label.className = 'skill-open';
    label.title = `Voir le skill « /${s.id} »`;
    label.tabIndex = 0;
    label.setAttribute('role', 'button');
    label.addEventListener('click', onView);
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onView(); } });
  }
  if (onEdit) {
    const edit = el('button', { className: 'small', textContent: 'Modifier', title: `Modifier le skill « /${s.id} »` });
    edit.addEventListener('click', onEdit);
    row.append(edit);
  }
  if (onDelete) {
    const del = el('button', { className: 'small', textContent: 'Supprimer' });
    del.addEventListener('click', onDelete);
    row.append(del);
  }
  return row;
};

// Variables d'environnement des skills : déclarées par un skill (mia-env) ou saisies dans Mia. Une valeur se change en
// quittant le champ ; vidée ou « Oublier » : retirée (Mia la redemandera si l'ordinateur ne la définit pas).
async function renderSkillEnv() {
  const stored = settings.skillEnv || {};
  const users = new Map();
  for (const s of await getAllSkills()) for (const n of s.env || []) users.set(n, [...(users.get(n) || []), `/${s.id}`]);
  const names = [...new Set([...users.keys(), ...Object.keys(stored)])].sort();
  $('skill-env-box').hidden = !names.length;
  // Définies sur l'ordinateur (hôte natif, shell de connexion compris) : elles l'emportent sur Mia.
  let present = [];
  if (names.length) {
    try { present = (await (await import('../lib/host.js')).hostRequest('envCheck', { names }, 10000)).present || []; } catch { /* hôte absent ou ancien */ }
  }
  const save = async (name, value) => {
    const next = { ...(settings.skillEnv || {}) };
    if (value) next[name] = value; else delete next[name];
    settings = await saveSkillEnv(next);
    renderSkillEnv();
  };
  $('skill-env-list').replaceChildren(...names.map((name) => {
    const field = el('input', { type: 'password', value: stored[name] || '', autocomplete: 'off', spellcheck: false, placeholder: present.includes(name) ? 'Sur l’ordinateur' : 'Non saisie', ariaLabel: `Valeur de ${name}` });
    field.addEventListener('change', () => save(name, field.value.trim()));
    const by = users.get(name);
    const row = el('li', {}, el('span', {}, el('code', { textContent: name }), el('small', { textContent: by ? `Pour ${by.join(', ')}` : 'Plus demandée par aucun skill' })), field);
    if (stored[name]) {
      const forget = el('button', { className: 'small', textContent: 'Oublier', title: `Retirer la valeur de ${name} enregistrée dans Mia` });
      forget.addEventListener('click', () => save(name, ''));
      row.append(forget);
    }
    return row;
  }));
  addRevealButtons($('skill-env-list'));
}

// Skill appliqué à la publication d'une transcription, par destination.
async function renderPublishSkills() {
  const skills = await getAllSkills();
  for (const target of ['confluence', 'notion']) {
    const select = $(`publish-${target}-skill`);
    const current = settings.publish?.[target]?.skill || '';
    select.replaceChildren(
      el('option', { value: '', textContent: 'Aucun : compte rendu standard' }),
      ...skills.map((s) => el('option', { value: s.id, textContent: `/${s.id} — ${s.name}` })),
    );
    if (current && !skills.some((s) => s.id === current)) select.append(el('option', { value: current, textContent: `/${current} (introuvable)` }));
    select.value = current;
  }
}
for (const target of ['confluence', 'notion']) {
  $(`publish-${target}-skill`).addEventListener('change', async (e) => {
    settings = await saveSettings({ publish: { [target]: { skill: e.target.value } } });
  });
}
$('publish-after').addEventListener('change', async (e) => { settings = await saveSettings({ publish: { after: e.target.value } }); });

// Skills installés depuis un catalogue, par identifiant (état : à jour, MAJ, conflit…).
const sharedSkills = new Map();
async function renderSkills() {
  renderPublishSkills();
  renderSkillEnv();
  renderCatalogs();
  sharedSkills.clear();
  if (shareOn(settings) && catalogsOf(settings).length) {
    const view = await catalogView(settings).catch(() => ({ installed: [] }));
    for (const i of view.installed) if (i.local.type === 'skill') sharedSkills.set(i.local.id, i);
  }
  const list = await getCustomSkills();
  const overridden = new Set(list.map((s) => s.id));
  // Skills intégrés : un skill perso du même identifiant les remplace ; le supprimer rétablit l'original.
  $('builtin').replaceChildren(...BUILTIN_SKILLS.map((s) => {
    if (!overridden.has(s.id)) return skillRow(s, null, () => editSkill('builtin', s), () => viewSkill('builtin', s));
    const mine = list.find((x) => x.id === s.id);
    const row = skillRow({ ...s, name: `${s.name} · modifié` }, null, () => editSkill('custom', mine), () => viewSkill('custom', mine));
    const restore = el('button', { className: 'small', textContent: 'Rétablir l’original', title: `Supprimer le skill perso « /${s.id} » qui remplace ce skill intégré` });
    restore.addEventListener('click', async () => {
      if (!confirm(`Rétablir le skill intégré « /${s.id} » ? Votre version modifiée sera supprimée.`)) return;
      await saveCustomSkills((await getCustomSkills()).filter((x) => x.id !== s.id));
      renderSkills();
    });
    row.append(restore);
    return row;
  }));
  $('skills').replaceChildren(...(list.length ? list.map((s) => {
    const row = skillRow(BUILTIN_SKILLS.some((b) => b.id === s.id) ? { ...s, name: `${s.name} · remplace l’intégré` } : s, async () => {
      await saveCustomSkills(list.filter((x) => x.id !== s.id));
      if (editing?.id === s.id && editing.kind === 'custom') endSkillEdit();
      renderSkills();
    }, () => editSkill('custom', s), () => viewSkill('custom', s));
    // Partage (catalogues) : repère de version / MAJ pour un skill installé, bouton « Partager ».
    const inst = sharedSkills.get(s.id);
    if (inst) {
      const chip = shareChip(inst);
      if (['update', 'conflict'].includes(inst.state)) {
        const go = el('button', { className: 'small', textContent: inst.state === 'update' ? 'Mettre à jour' : 'Résoudre', title: 'Nouvelle version dans le catalogue' });
        go.addEventListener('click', () => (inst.state === 'update' ? openUpdateDialog : openConflictDialog)(settings, inst, { onDone: renderSkills }));
        row.insertBefore(go, row.lastChild);
      }
      row.firstChild.insertBefore(chip, row.firstChild.querySelector('small'));
    }
    if (shareOn(settings)) {
      const again = republishes(inst);
      const share = el('button', { className: again ? 'small primary' : 'small', textContent: again ? 'Republier' : 'Partager', title: again ? republishTitle(inst) : 'Proposer ce skill à un catalogue (pull request) ou l’exporter en fichier .mia' });
      share.addEventListener('click', () => openShareDialog(settings, { type: 'skill', id: s.id, name: s.name || s.id, data: s, source: s.source || null }, { onDone: renderSkills }));
      row.insertBefore(share, row.lastChild);
    }
    return row;
  }) : [el('li', { className: 'empty', textContent: 'Aucun skill personnalisé.' })]));
}

// Modification d'un skill dans le formulaire : { kind: 'custom' | 'builtin', id, skill }, sinon création.
// Un skill intégré modifié devient un skill perso du même identifiant (« Rétablir l'original » le retire) ; un skill
// du dépôt est réécrit dans le dépôt. L'identifiant (/nom) d'un skill perso se renomme (champ Identifiant), sauf s'il
// remplace un skill intégré ; celui d'un skill de catalogue se renomme dans le catalogue (renameInCatalog), pour tous.
let editing = null;
const promptEditor = lineEditor($('skill-prompt'));
const formHome = document.createComment('formulaire des skills');
$('skill-editing').parentElement.before(formHome);
let editSheet = null;

/** Fiche d'un skill (lecture) : consignes en aperçu ou en source, Modifier, Partager, Supprimer. */
function viewSkill(kind, s) {
  const menu = [];
  if (kind === 'custom' && shareOn(settings)) menu.push({ label: 'Partager…', icon: 'share', run: () => openShareDialog(settings, { type: 'skill', id: s.id, name: s.name || s.id, data: s, source: s.source || null }, { onDone: renderSkills }) });
  if (kind === 'custom' && !BUILTIN_SKILLS.some((b) => b.id === s.id)) {
    menu.push({ label: 'Supprimer', icon: 'trash', danger: true, run: async () => {
      if (!confirm(`Supprimer le skill « /${s.id} » ?`)) return;
      await saveCustomSkills((await getCustomSkills()).filter((x) => x.id !== s.id));
      renderSkills();
    } });
  }
  openSkillSheet(s, { origin: BUILTIN_SKILLS.some((b) => b.id === s.id) && kind === 'custom' ? 'Skill perso · remplace l’intégré' : skillOrigin(s, settings, kind), onEdit: () => editSkill(kind, s), menu });
}

function editSkill(kind, s) {
  if (!s) return;
  editing = { kind, id: s.id, skill: s };
  $('skill-name').value = s.name || s.id;
  $('skill-desc').value = s.description || '';
  $('skill-prompt').value = s.prompt || '';
  $('skill-context').value = ['tabs', 'history'].includes(s.context) ? s.context : '';
  $('skill-env').value = (s.env || []).join(', ');
  const note = { builtin: 'votre version remplacera le skill intégré ; « Rétablir l’original » la retire', custom: '' }[kind];
  $('skill-editing').replaceChildren(el('span', { textContent: `Modifier /${s.id}` }), ...(note ? [el('small', { textContent: note })] : []));
  $('skill-editing').hidden = false;
  // Identifiant : modifiable pour un skill perso ; figé (avec la raison) s'il remplace un intégré ou vient d'un catalogue.
  const cat = kind === 'custom' && s.source?.catalog && shareOn(settings) ? catalogById(settings, s.source.catalog) : null;
  editing.catalog = cat && !s.source.pending ? cat : null;
  // Copie suffixée à l'installation (/x-catalogue, /x existait déjà) : reprendre la commande du catalogue reste local.
  const item = s.source?.item;
  editing.catalogId = kind === 'custom' && s.source && item && item !== s.id && !s.source.pending ? item : null;
  const lock = kind !== 'custom' || BUILTIN_SKILLS.some((b) => b.id === s.id) ? 'Remplace un skill intégré : son identifiant ne change pas.'
    : editing.catalogId && !editing.catalog ? '' // seule /<item> est acceptée (vérifié à l'enregistrement)
      : s.source && !cat ? 'Installé depuis un catalogue qui n’est plus configuré : sa commande ne change pas ici.'
        : s.source?.pending ? 'Proposé au catalogue, en attente de fusion : sa commande se renommera une fois la pull request fusionnée.' : '';
  // Skill de catalogue : la changer renomme le skill dans le catalogue, pour tous (confirmé à l'enregistrement).
  const back = editing.catalogId ? ` Pour reprendre sa commande du catalogue, /${editing.catalogId}, sans rien changer au catalogue : libérez-la, puis tapez-la ici.` : '';
  const idNote = lock || (editing.catalog ? `Vient du catalogue « ${editing.catalog.name} » : changer la commande la renomme dans le catalogue, pour tous.${back}`
    : editing.catalogId ? `Vient d'un catalogue : sa commande ne peut redevenir que /${editing.catalogId}, celle du catalogue (libérez-la d'abord).` : '');
  $('skill-id').value = s.id;
  $('skill-id').readOnly = !!lock;
  $('skill-id').setCustomValidity('');
  $('skill-id-lock').textContent = idNote;
  $('skill-id-lock').hidden = !idNote;
  $('skill-id-row').hidden = false;
  $('skill-add').textContent = 'Enregistrer les modifications';
  $('skill-cancel').hidden = false;
  // Éditeur dans une fenêtre, comme la fiche : le formulaire y est déplacé, et revient sous la liste à la fin.
  if (!editSheet) {
    editSheet = sheetDialog(`Modifier /${s.id}`, { className: 'sk-editing' });
    const form = $('skill-editing').parentElement;
    editSheet.body.append(form);
    editSheet.dlg.addEventListener('close', () => { editSheet = null; formHome.after(form); if (editing) endSkillEdit(); });
  } else editSheet.head.querySelector('h2').textContent = `Modifier /${s.id}`;
  $('skill-prompt').rows = 14;
  promptEditor.sync();
  $('skill-prompt').focus();
  $('skill-prompt').setSelectionRange(0, 0);
  $('skill-prompt').scrollTop = 0;
}
function endSkillEdit() {
  editing = null;
  for (const f of ['skill-name', 'skill-desc', 'skill-prompt', 'skill-env']) $(f).value = '';
  $('skill-context').value = '';
  $('skill-editing').hidden = true;
  $('skill-id-row').hidden = true;
  $('skill-add').textContent = 'Enregistrer le skill';
  $('skill-cancel').hidden = true;
  $('skill-prompt').rows = 3;
  if (editSheet) editSheet.close();
  promptEditor.sync();
}
$('skill-cancel').addEventListener('click', endSkillEdit);
$('skill-add').addEventListener('click', async () => {
  const name = $('skill-name').value.trim();
  const prompt = $('skill-prompt').value.trim();
  const description = $('skill-desc').value.trim();
  const context = $('skill-context').value;
  if (!prompt) return;
  let current = await getCustomSkills();
  let id = editing ? editing.id : slugify(name);
  if (editing?.kind === 'custom' && !$('skill-id').readOnly) {
    const field = $('skill-id');
    const wanted = slugify(field.value.replace(/^\s*\//, ''));
    const taken = wanted !== editing.id && (current.some((x) => x.id === wanted) || BUILTIN_SKILLS.some((b) => b.id === wanted));
    // Commande du catalogue reprise : simple renommage local (retire le suffixe ajouté à l'installation).
    const local = wanted === editing.catalogId;
    const other = editing.skill.source && !editing.catalog && !local && wanted !== editing.id;
    field.setCustomValidity(!wanted ? 'Identifiant vide.'
      : taken ? `/${wanted} existe déjà${local ? ' : renommez ou supprimez ce skill pour reprendre la commande du catalogue' : ''}.`
        : other ? `Seule /${editing.catalogId}, la commande du catalogue, est possible ici.` : '');
    if (!field.reportValidity()) return;
    if (wanted !== editing.id && editing.catalog && !local) {
      // Skill de catalogue : renommé dans le dépôt du catalogue (après confirmation), puis ici.
      const cat = editing.catalog;
      const direct = publishesDirect((await cachedCatalogs())[cat.id]);
      const from = editing.skill.source.item;
      if (!confirm(`Renommer /${from} en /${wanted} dans le catalogue « ${cat.name} » ?\n\nLe dossier skills/${from} devient skills/${wanted}, ${direct ? 'envoyé directement sur la branche principale' : 'par une pull request à faire valider'}. Votre copie prend la nouvelle commande ; ceux qui l'ont installé la prendront à leur prochaine mise à jour.`)) return;
      const btn = $('skill-add');
      btn.disabled = true; btn.textContent = 'Renommage dans le catalogue…';
      try {
        const r = await renameInCatalog(settings, { type: 'skill', id: editing.id, name: editing.skill.name, data: editing.skill, source: editing.skill.source }, wanted);
        if (r.url) chrome.tabs.create({ url: r.url });
      } catch (e) {
        field.setCustomValidity(e.message); field.reportValidity();
        btn.disabled = false; btn.textContent = 'Enregistrer les modifications';
        return;
      }
      btn.disabled = false;
      settings = await getSettings();
      current = await getCustomSkills();
      id = wanted;
    } else if (wanted !== editing.id) {
      // Renommage : même place dans la liste ; l'ancien disparaît (y compris dans mia-data, la liste étant synchronisée
      // en entier) ; le skill de publication des comptes rendus suit.
      current = current.map((x) => (x.id === editing.id ? { ...x, id: wanted } : x));
      const publish = Object.fromEntries(['confluence', 'notion'].filter((t) => settings.publish?.[t]?.skill === editing.id).map((t) => [t, { skill: wanted }]));
      if (Object.keys(publish).length) settings = await saveSettings({ publish });
      id = wanted;
    }
  }
  if (!id) return;
  const at = current.findIndex((x) => x.id === id);
  const { list, skill } = upsertCustomSkill(current, { id, name, description, prompt, context, env: $('skill-env').value });
  if (at >= 0) { list.pop(); list.splice(at, 0, skill); } // une modification garde sa place
  await saveCustomSkills(list);
  endSkillEdit();
  renderSkills();
});
$('skill-id').addEventListener('input', () => $('skill-id').setCustomValidity(''));

// Import depuis le disque : un SKILL.md (ou un .md), ou un dossier (un sous-dossier par skill). Aperçu avant d'enregistrer.
$('skill-import').addEventListener('click', () => $('skill-import-file').click());
$('skill-import-dir').addEventListener('click', () => $('skill-import-folder').click());
for (const input of [$('skill-import-file'), $('skill-import-folder')]) {
  input.addEventListener('change', async () => {
    const picked = [...input.files].filter((f) => /\.md$/i.test(f.name) && f.size < 512 * 1024);
    input.value = '';
    const files = await Promise.all(picked.map(async (f) => ({ path: f.webkitRelativePath || f.name, text: await f.text() })));
    const found = skillsFromFiles(files);
    if (!found.length) { alert('Aucun skill trouvé : il faut un fichier SKILL.md (ou un .md) avec des consignes.'); return; }
    openSkillImportDialog(found, {
      custom: await getCustomSkills(), builtin: BUILTIN_SKILLS,
      onImport: async (chosen) => {
        let list = await getCustomSkills();
        for (const s of chosen) list = upsertCustomSkill(list, { id: s.id, name: s.name, description: s.description, prompt: s.prompt, context: s.context || '', env: s.env || [] }).list;
        await saveCustomSkills(list);
        renderSkills();
      },
    });
  });
}

// ---------- Partage : catalogues ----------

async function renderCatalogs() {
  $('share-enabled').checked = shareOn(settings);
  $('share-opts').hidden = !shareOn(settings);
  $('catalog-open').href = chrome.runtime.getURL('viewer/catalog.html');
  const cache = await cachedCatalogs();
  const cats = catalogsOf(settings);
  $('catalogs').replaceChildren(...(cats.length ? cats.map((c) => {
    const k = cache[c.id];
    const state = !k ? 'jamais lu' : k.error ? `✗ ${k.error}` : `${(k.items || []).length} élément(s) · lu le ${new Date(k.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`;
    const sync = el('button', { className: 'small', textContent: 'Actualiser' });
    sync.addEventListener('click', async () => {
      sync.disabled = true;
      $('catalog-result').textContent = `Lecture de « ${c.name} »…`;
      try { await syncCatalog(c); $('catalog-result').textContent = `✓ « ${c.name} » à jour.`; } catch (e) { $('catalog-result').textContent = `✗ ${e.message}`; }
      renderSkills();
    });
    const del = el('button', { className: 'small danger', textContent: 'Retirer' });
    del.addEventListener('click', async () => {
      if (!confirm(`Retirer le catalogue « ${c.name} » ? Ce que vous en avez installé reste, sans plus recevoir ses mises à jour.`)) return;
      settings = await removeCatalog(settings, c.id);
      renderSkills();
    });
    // Mode de publication : choisi par qui gère le dépôt (écrit dans son mia-catalog.json, sur la branche principale).
    const mode = el('select', { className: 'small', title: 'Comment les partages arrivent dans ce catalogue (réglage du dépôt, pour tous ses membres)' },
      el('option', { value: 'review', textContent: 'Par pull request' }), el('option', { value: 'direct', textContent: 'Publication directe' }));
    mode.value = publishesDirect(k) ? 'direct' : 'review';
    mode.disabled = !k || !!k.error;
    mode.addEventListener('change', async () => {
      const want = mode.value;
      const ok = confirm(want === 'direct'
        ? `Publier directement les partages de « ${c.name} » ? Ils seront poussés sur la branche principale, sans pull request, pour tous les membres. Ce réglage est écrit dans le dépôt (mia-catalog.json) : il faut avoir le droit d'écrire sur sa branche principale.`
        : `Faire passer les partages de « ${c.name} » par une pull request ? Ce réglage est écrit dans le dépôt (mia-catalog.json).`);
      if (!ok) { mode.value = want === 'direct' ? 'review' : 'direct'; return; }
      mode.disabled = true;
      $('catalog-result').textContent = `Réglage de « ${c.name} »…`;
      try {
        await configureCatalog(c, want);
        $('catalog-result').textContent = want === 'direct' ? `✓ « ${c.name} » : partages publiés directement.` : `✓ « ${c.name} » : partages par pull request.`;
      } catch (e) { $('catalog-result').textContent = `✗ ${e.message}`; }
      renderCatalogs();
    });
    return el('li', {}, el('span', {}, c.name, el('small', { textContent: `${c.url} · ${state}` })), el('span', { className: 'cat-acts' }, mode, sync, del));
  }) : [el('li', { className: 'empty', textContent: 'Aucun catalogue.' })]));
}
$('share-enabled').addEventListener('change', async (e) => { settings = await saveSettings({ share: { enabled: e.target.checked } }); renderSkills(); });
$('catalog-add').addEventListener('click', async () => {
  const url = $('catalog-url').value.trim();
  if (!url) return;
  const cat = newCatalog(settings, { name: $('catalog-name').value.trim() || url.replace(/\.git$/, '').split(/[/:]/).pop(), url, forge: $('catalog-forge').value });
  settings = await saveSettings({ share: { catalogs: [...catalogsOf(settings), cat] } });
  for (const f of ['catalog-name', 'catalog-url']) $(f).value = '';
  $('catalog-result').textContent = `Lecture de « ${cat.name} »…`;
  renderCatalogs();
  try {
    await syncCatalog(cat);
    const n = ((await cachedCatalogs())[cat.id]?.items || []).length;
    $('catalog-result').textContent = `✓ « ${cat.name} » ajouté : ${n} élément(s).`;
  } catch (e) { $('catalog-result').textContent = `✗ ${e.message} Le catalogue reste dans la liste : corrigez vos accès puis « Actualiser ».`; }
  renderSkills();
});

// ---------- Expérimental ----------

function paintUsage() {
  $('details').value = settings.details;
  $('usage-detail').hidden = settings.details === 'none';
  $('usage-history').checked = settings.usage?.history !== false;
}
$('details').addEventListener('change', async (e) => { settings = await saveSettings({ details: e.target.value }); paintUsage(); });
$('usage-history').addEventListener('change', async (e) => { settings = await saveSettings({ usage: { history: e.target.checked } }); });
// Jeton changé : la consommation en cache est relue.
$('usage-token').addEventListener('change', () => chrome.storage.local.remove('copilotQuota'));

const CONV_FIRST = ['links', 'todos', 'meetings', 'replies']; // ce qui ouvre une conversation (lib/convcontext.js)
// Repères de l'en-tête : [case, champ de settings.headInfo].
const HEAD_INFO = [['head-time', 'time'], ['head-date', 'date'], ['head-week', 'week'], ['head-sprint', 'sprint'], ['head-goal', 'goal']];
function paintLabs() {
  paintUsage();
  $('exp-propose-access').checked = !!settings.experimental?.proposeAccess;
  $('exp-page-actions').checked = !!settings.experimental?.pageActions;
  $('exp-teams-discuss').checked = !!settings.experimental?.teamsDiscuss;
  $('exp-rooms').checked = !!settings.experimental?.rooms;
  $('exp-focus-timer').checked = !!settings.experimental?.focusTimer;
  paintHeadInfo();
  $('rooms-detail').hidden = !settings.experimental?.rooms;
  $('exp-teams-speaker').checked = !!settings.experimental?.teamsSpeaker;
  $('exp-trial').checked = !!settings.experimental?.trial;
  $('exp-conv-first').checked = !!settings.experimental?.convFirst;
  $('conv-first-detail').hidden = !settings.experimental?.convFirst;
  for (const key of CONV_FIRST) $(`conv-${key}`).checked = !!settings.convFirst?.[key];
  $('exp-open-url').checked = !!settings.experimental?.openUrl;
  $('exp-terminal').checked = !!settings.experimental?.terminal;
  $('exp-code').checked = !!settings.experimental?.code;
  $('code-detail').hidden = !settings.experimental?.code;
  $('code-skills').value = skillLevel(settings); $('code-sources-row').hidden = skillLevel(settings) !== 'community';
  $('exp-split-view').checked = !!settings.experimental?.splitView;
  $('exp-mcp-suggest').checked = !!settings.experimental?.mcpSuggest;
  $('mcp-suggest-detail').hidden = !settings.experimental?.mcpSuggest || !settings.mcpSuggestHidden?.length;
  $('exp-watch').checked = !!settings.experimental?.watch;
  $('exp-signal').checked = !!settings.experimental?.signal;
  $('signal-detail').hidden = !settings.experimental?.signal;
  paintSignal();
  $('exp-routines').checked = !!settings.experimental?.routines;
  $('routines-detail').hidden = !settings.experimental?.routines;
  $('exp-topics').checked = !!settings.experimental?.topics;
  $('topics-detail').hidden = !settings.experimental?.topics;
  $('topics-cadre').value = settings.topicsCadre === 'perso' ? 'perso' : 'pro';
  renderRoutines();
  $('watch-detail').hidden = !settings.experimental?.watch;
  $('exp-self-improve').checked = !!settings.experimental?.selfImprove;
  $('self-improve-detail').hidden = !settings.experimental?.selfImprove;
  chosenSelfDir().then((dir) => { if (document.activeElement !== $('self-improve-dir')) $('self-improve-dir').value = dir; });
  $('exp-apps').checked = !!settings.experimental?.apps;
  $('apps-detail').hidden = !settings.experimental?.apps;
  renderApps();
  renderWatches();
  $('exp-grammar').checked = !!settings.experimental?.grammar;
  $('grammar-detail').hidden = !settings.experimental?.grammar;
  $('exp-dashboard').checked = !!settings.experimental?.dashboard;
  $('exp-favorites').checked = !!settings.experimental?.favorites;
  $('exp-tab-switcher').checked = !!settings.experimental?.tabSwitcher;
  $('meeting-ask-mode').value = settings.meetingAsk?.mode === 'chat' ? 'chat' : 'voice';
  paintSpeech();
  $('favorites-detail').hidden = !settings.experimental?.favorites;
  $('fav-chrome').checked = !!settings.favorites?.chrome;
  paintChromeGrant();
  $('fav-history').checked = !!settings.favorites?.history;
  $('fav-guess').checked = !!settings.favorites?.guess;
  $('fav-mia').checked = settings.favorites?.mia !== false;
  $('fav-google').checked = settings.favorites?.google !== false;
  $('fav-engine').replaceChildren(...Object.entries(SEARCH_ENGINES).map(([value, e]) => el('option', { value, textContent: value === 'chrome' ? `${e.name} (recommandé)` : e.name })));
  $('fav-engine').value = searchEngine(settings);
  paintCtrlEnter();
  $('fav-engine-row').hidden = settings.favorites?.google === false;
  $('fav-chats').checked = !!settings.favorites?.chats;
  $('favorites').hidden = settings.favorites?.mia === false;
  $('dash-ready').value = settingValue(settings, findSetting('dashboard.ready'));
  paintShortcuts();
  $('dash-weekdays').value = settings.dashboard.weekDays === 'work' ? 'work' : 'full';
  renderFavorites();
  renderChromeFolders();
  paintCards();
}
// Boutons du nouvel onglet : proposés seulement quand leur fonction est activée.
function paintShortcuts() {
  for (const f of ['todo', 'dashboard', 'record']) $(`nts-${f}`).checked = !!settings.newTabShortcuts?.[f];
  $('nts-todo-row').hidden = $('nt-todos-row').hidden = !feature(settings, 'todo');
  $('nts-dashboard-row').hidden = !settings.experimental?.dashboard;
}
/** « Modifiés par moi » : ce qui diffère des valeurs par défaut, tous onglets confondus (lib/settingstool.js). */
async function renderChanged() {
  const list = changedSettings(await loadAll());
  $('changed-count').textContent = list.length || '';
  $('changed-open').hidden = !list.length;
  $('changed-list').replaceChildren(...(list.length ? list.map(({ s, now, before }) => {
    const go = el('a', { href: `#${s.tab}/${s.box}`, textContent: s.key === 'experimental.trial' ? 'Fonctions à l’essai' : s.label });
    go.addEventListener('click', (e) => { e.preventDefault(); openSetting(s.box); });
    const back = el('button', { type: 'button', className: 'small', textContent: 'Rétablir', title: `Remettre : ${before}` });
    back.addEventListener('click', async () => { back.disabled = true; await resetSetting(s); await reloadFromStorage(); await renderChanged(); });
    return el('li', {}, el('span', {}, go, el('small', { textContent: now })), back);
  }) : [el('li', { className: 'empty', textContent: 'Rien : tout est réglé par défaut.' })]));
}
let openSetting = () => {}; // posé avec les onglets, en fin de fichier
// Cartes des fonctions et des services : les réglages ne s'affichent que si l'interrupteur est activé.
function paintCards() {
  for (const card of document.querySelectorAll('.svc')) {
    const body = card.querySelector('.svc-body');
    if (body) body.hidden = !card.querySelector('.svc-head input').checked;
  }
}
function paintServices() {
  for (const name of SERVICES) $(`svc-${name}`).checked = serviceOn(settings, name);
  paintCards();
}
for (const name of SERVICES) {
  $(`svc-${name}`).addEventListener('change', async (e) => {
    settings = await saveSettings({ services: { [name]: { enabled: e.target.checked } } });
    paintServices();
  });
}
$('topics-cadre').addEventListener('change', async (e) => { settings = await saveSettings({ topicsCadre: e.target.value }); });
$('dash-weekdays').addEventListener('change', async (e) => { settings = await saveSettings({ dashboard: { weekDays: e.target.value } }); });
$('code-skills').replaceChildren(...SKILL_LEVELS.map(([value, textContent]) => el('option', { value, textContent })));
$('code-skills').addEventListener('change', async (e) => { settings = await saveSettings({ code: { skills: e.target.value } }); paintLabs(); });
$('dash-ready').addEventListener('change', async (e) => { settings = await saveSettings(findSetting('dashboard.ready').patch(e.target.value)); });
// Repères dans l'en-tête (lib/headinfo.js) : ce que Mia a trouvé pour le sprint est dit sous les cases.
let foundTeams = { url: '', list: [] }; // équipes lues dans Jira pour cette adresse, une fois par ouverture des réglages
function teamNote(text) { $('head-team-note').textContent = text; $('head-team-note').hidden = !text; }
async function saveTeams(teams) { settings = await saveSettings({ headInfo: { teams } }); paintHeadInfo(); }
function paintTeams() {
  $('head-teams').hidden = !teamsReady(settings);
  if (!teamsReady(settings)) return;
  const mine = settings.headInfo.teams || [];
  const all = [...mine, ...foundTeams.list.filter((t) => !mine.some((m) => sameTeam(m, t)))].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  $('head-team-list').replaceChildren(...all.map((t) => {
    const box = el('input', { type: 'checkbox', checked: mine.some((m) => sameTeam(m, t)) });
    box.addEventListener('change', () => {
      const others = (settings.headInfo.teams || []).filter((m) => !sameTeam(m, t));
      if (!foundTeams.list.some((x) => sameTeam(x, t))) foundTeams.list.push(t); // décochée, elle reste proposée
      saveTeams(box.checked ? [...others, t] : others);
    });
    return el('label', { className: 'check' }, box, ` ${t.name}`);
  }));
  const url = settings.services.jira.baseUrl;
  if (foundTeams.url === url) return;
  foundTeams = { url, list: [] };
  teamNote('Recherche de vos équipes dans Jira…');
  findTeams(settings).then((list) => {
    if (foundTeams.url !== url) return;
    foundTeams.list = list;
    teamNote(list.length ? '' : 'Aucune équipe sur vos tickets récents.');
    paintTeams();
  }).catch((e) => { if (foundTeams.url === url) teamNote(e.message); });
}
$('head-team-add').addEventListener('click', async () => {
  const field = $('head-team-ticket');
  teamNote('Lecture du ticket…');
  try {
    const more = await teamsOfTicket(settings, field.value);
    const mine = settings.headInfo.teams || [];
    field.value = '';
    teamNote(`Équipe ajoutée : ${more.map((t) => t.name).join(', ')}.`);
    await saveTeams([...mine, ...more.filter((t) => !mine.some((m) => sameTeam(m, t)))]);
  } catch (e) { teamNote(e.message); }
});
$('head-team-ticket').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('head-team-add').click(); });
async function paintHeadInfo() {
  for (const [id, key] of HEAD_INFO) $(id).checked = !!(settings.headInfo?.on && settings.headInfo[key]);
  $('head-detail').hidden = !settings.headInfo?.on;
  const say = async () => {
    const text = sprintStatus(settings, (await chrome.storage.local.get('headSprint')).headSprint);
    $('head-status').textContent = text;
    $('head-status').hidden = !text;
  };
  paintTeams();
  await say();
  await refreshSprint(settings);
  await say();
}
for (const [id, key] of HEAD_INFO) {
  // Affichés dès que l'un est choisi (headInfo.on suit).
  $(id).addEventListener('change', async () => {
    const shown = Object.fromEntries(HEAD_INFO.map(([i, k]) => [k, $(i).checked]));
    settings = await saveSettings({ headInfo: { ...shown, on: Object.values(shown).some(Boolean) } });
    paintHeadInfo();
  });
}
for (const key of CONV_FIRST) {
  $(`conv-${key}`).addEventListener('change', async (e) => { settings = await saveSettings({ convFirst: { [key]: e.target.checked } }); });
}
for (const [id, key] of [['exp-conv-first', 'convFirst'], ['exp-dashboard', 'dashboard'], ['exp-favorites', 'favorites'], ['exp-tab-switcher', 'tabSwitcher'], ['exp-open-url', 'openUrl'], ['exp-terminal', 'terminal'], ['exp-code', 'code'], ['exp-split-view', 'splitView'], ['exp-mcp-suggest', 'mcpSuggest'], ['exp-page-actions', 'pageActions'], ['exp-propose-access', 'proposeAccess'], ['exp-trial', 'trial'], ['exp-teams-speaker', 'teamsSpeaker'], ['exp-teams-discuss', 'teamsDiscuss'], ['exp-rooms', 'rooms'], ['exp-focus-timer', 'focusTimer'], ['exp-grammar', 'grammar'], ['exp-watch', 'watch'], ['exp-signal', 'signal'], ['exp-routines', 'routines'], ['exp-topics', 'topics'], ['exp-apps', 'apps']]) {
  $(id).addEventListener('change', async (e) => {
    // Tout en conversation : (re)coché, Mia part en mode Conversation, même si l'en-tête était resté sur Normal.
    settings = await saveSettings({ experimental: { [key]: e.target.checked }, ...(key === 'convFirst' ? { convFirst: { on: true } } : {}) });
    paintLabs();
  });
}
// Auto-amélioration (expérimental) : proposée seulement en mode développement. Le dossier est vérifié (et rendu
// absolu) par l'hôte natif ; laissé vide, il est détecté à chaque fois et n'est pas enregistré (lib/selfimprove.js).
isDevMode().then((dev) => { $('self-improve-block').hidden = !dev; });
// Mise à jour depuis le dépôt (lib/selfupdate.js) : même condition.
isDevMode().then((dev) => { $('self-update-block').hidden = !dev; });
async function paintSelfUpdate(s) {
  s ||= await updateState();
  const ready = pendingOf(s);
  const when = s.at ? new Date(s.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '';
  $('self-update-status').replaceChildren(ready ? el('a', { href: updatePage(), target: '_blank', textContent: `Mise à jour ${versionLabel(ready.to)} prête : voir et installer` })
    : s.message || (s.at ? `À jour (vérifié le ${when})` : 'Pas encore vérifié'));
}
paintSelfUpdate();
$('self-update').addEventListener('change', async (e) => { settings = await saveSettings({ selfUpdate: { auto: e.target.checked } }); });
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.selfUpdate) paintSelfUpdate(changes.selfUpdate.newValue); });
$('self-update-now').addEventListener('click', async (e) => {
  e.target.disabled = true; $('self-update-status').textContent = 'Vérification…';
  await paintSelfUpdate(await chrome.runtime.sendMessage({ type: 'mia:self-update', op: 'check' }).catch((err) => ({ message: err.message })));
  e.target.disabled = false;
});
async function checkSelfDir(dir) {
  $('self-improve-result').textContent = 'Vérification…';
  try {
    const given = dir && await detectSelfDir(dir);
    if (given) await chooseSelfDir(given.dir);
    const r = given || await selfRepo();
    $('self-improve-dir').value = given ? r.dir : await chosenSelfDir();
    $('self-improve-result').textContent = `✓ Mia ${r.version} · ${r.dir}${r.git ? '' : ' — pas de dépôt git dans ce dossier'}`;
  } catch (e) { $('self-improve-result').textContent = `✗ ${e.message}`; }
}
$('exp-self-improve').addEventListener('change', async (e) => {
  settings = await saveSettings({ experimental: { selfImprove: e.target.checked } });
  paintLabs();
  if (e.target.checked) checkSelfDir('');
});
const autoSelfDir = async () => { await chooseSelfDir(''); $('self-improve-dir').value = ''; return checkSelfDir(''); };
$('self-improve-dir').addEventListener('change', (e) => { const dir = e.target.value.trim(); return dir ? checkSelfDir(dir) : autoSelfDir(); });
$('self-improve-detect').addEventListener('click', autoSelfDir);
$('mcp-suggest-reset').addEventListener('click', async () => { settings = await saveSettings({ mcpSuggestHidden: [] }); paintLabs(); });
// Routines planifiées (expérimental) : liste, activation, lancement immédiat, édition, modèles.
const DAY_LETTERS = [[1, 'L', 'lundi'], [2, 'M', 'mardi'], [3, 'M', 'mercredi'], [4, 'J', 'jeudi'], [5, 'V', 'vendredi'], [6, 'S', 'samedi'], [0, 'D', 'dimanche']];
let editedRoutine = null;
async function renderRoutines() {
  if (!settings.experimental?.routines) return;
  const list = (await getRoutines()).filter((r) => !isTempo(r)); // proposition du soir : réglée sous Tempo
  const fmt = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  $('routines').replaceChildren(...(list.length ? list.map((r) => {
    const on = el('input', { type: 'checkbox', checked: r.enabled, title: r.enabled ? 'Active' : 'Désactivée' });
    on.setAttribute('aria-label', `Activer ${r.name}`);
    on.addEventListener('change', async () => { await upsertRoutine({ id: r.id, enabled: on.checked }); renderRoutines(); });
    const run = el('button', { className: 'small', textContent: 'Lancer', title: 'Lancer maintenant' });
    run.addEventListener('click', async () => {
      run.disabled = true; run.textContent = 'En cours…';
      const res = await chrome.runtime.sendMessage({ type: 'mia:routine-run', id: r.id }).catch((e) => ({ error: e.message }));
      run.disabled = false; run.textContent = 'Lancer';
      if (res?.error) alert(`Routine en échec : ${res.error}`);
      renderRoutines();
    });
    const edit = el('button', { className: 'small', textContent: 'Modifier' });
    edit.addEventListener('click', () => openRoutineForm(r));
    const del = el('button', { className: 'small', textContent: 'Supprimer' });
    del.addEventListener('click', async () => { if (confirm(`Supprimer la routine « ${r.name} » ? Sa conversation est gardée.`)) { await removeRoutine(r.id); renderRoutines(); } });
    const state = r.lastError ? `échec : ${r.lastError}` : r.lastRunAt ? `dernière : ${fmt(r.lastRunAt)}` : 'jamais lancée';
    const conv = el('a', { href: chrome.runtime.getURL(`sidepanel/sidepanel.html?conv=${encodeURIComponent(r.convId)}`), target: '_blank', textContent: r.name });
    return el('li', { className: 'routine' }, on, el('span', {}, conv, el('small', { textContent: `${scheduleLabel(r)} · ${state}` })), run, edit, del);
  }) : [el('li', { className: 'empty', textContent: 'Aucune routine : ajoutez un modèle ci-dessous, ou demandez dans le chat « chaque lundi à 9 h, liste mes PR en attente ».' })]));
  const have = new Set(list.map((r) => r.template).filter(Boolean));
  $('routine-add').replaceChildren(el('option', { value: '', textContent: 'Ajouter une routine…' }),
    ...ROUTINE_TEMPLATES.filter((t) => !have.has(t.template)).map((t) => el('option', { value: t.template, textContent: t.name })),
    el('option', { value: 'blank', textContent: 'Routine vide' }));
}
function openRoutineForm(r) {
  editedRoutine = r;
  $('routine-name').value = r.name || '';
  $('routine-prompt').value = r.prompt || '';
  $('routine-time').value = r.time || '09:00';
  $('routine-days').replaceChildren(...DAY_LETTERS.map(([d, letter, name]) => {
    const box = el('input', { type: 'checkbox', value: String(d), checked: (r.days || [1, 2, 3, 4, 5]).includes(d) });
    box.setAttribute('aria-label', name);
    return el('label', { className: 'day', title: name }, box, el('span', { textContent: letter }));
  }));
  $('routine-form').hidden = false;
  $('routine-name').focus();
}
$('routine-cancel').addEventListener('click', () => { $('routine-form').hidden = true; editedRoutine = null; });
$('routine-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const days = [...$('routine-days').querySelectorAll('input:checked')].map((b) => Number(b.value));
  if (!days.length) { alert('Choisissez au moins un jour.'); return; }
  const fields = { name: $('routine-name').value.trim(), prompt: $('routine-prompt').value.trim(), time: $('routine-time').value, days };
  await upsertRoutine(editedRoutine?.id ? { id: editedRoutine.id, ...fields } : { ...fields, enabled: true });
  $('routine-form').hidden = true; editedRoutine = null;
  renderRoutines();
});
$('routine-add').addEventListener('change', async (e) => {
  const v = e.target.value; e.target.value = '';
  if (v === 'blank') openRoutineForm({ name: '', prompt: '', days: [1, 2, 3, 4, 5], time: '09:00' });
  else if (v) { openRoutineForm(await addTemplate(v)); renderRoutines(); }
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.routines) renderRoutines(); });

// Pages surveillées (expérimental) : fréquence modifiable, dernier changement, arrêt.
async function renderWatches() {
  if (!settings.experimental?.watch) return;
  const list = await getWatches();
  $('watches').replaceChildren(...(list.length ? list.map((w) => {
    const every = el('select', { className: 'small', title: 'Fréquence de vérification' }, ...WATCH_EVERY.map((m) => el('option', { value: String(m), textContent: everyLabel(m) })));
    every.value = String(w.every);
    every.addEventListener('change', async () => { await setWatchEvery(w.id, every.value); renderWatches(); });
    const del = el('button', { className: 'small', textContent: 'Arrêter' });
    del.addEventListener('click', async () => { await removeWatch(w.id); renderWatches(); });
    const info = watchStatus(w).join(' · ');
    const link = el('a', { href: w.url, target: '_blank', rel: 'noopener', textContent: w.title || w.url });
    return el('li', { className: 'watch' }, el('span', {}, link, el('small', { textContent: info })), every, del);
  }) : [el('li', { className: 'empty', textContent: 'Aucune page surveillée : dans le chat, demandez « préviens-moi quand cette page change ».' })]));
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.watches) renderWatches(); });
// Applications locales : liste lue par l'hôte natif, autorisation app par app (empreinte de app.json).
let appsShown = '';
// Signal (expérimental, lib/signal.js) : état de signal-cli sur cet ordinateur, association par QR code.
let signalShown = null; let signalLinking = null;
async function paintSignal(force = false) {
  const on = !!settings.experimental?.signal;
  const changed = signalShown !== on;
  if (changed && signalShown !== null) paintTodoSources(); // la source « Signal » n'est proposée que fonction activée
  signalShown = on;
  if (!on) { signalLinking?.stop(); signalLinking = null; $('signal-qr').hidden = true; return; }
  if (!changed && !force) return;
  const status = $('signal-status');
  status.textContent = 'Vérification de signal-cli…';
  const s = await signalStatus();
  if (!settings.experimental?.signal) return;
  $('signal-link').disabled = !s.installed;
  $('signal-link').textContent = s.account ? 'Associer à nouveau' : 'Associer à mon téléphone';
  status.textContent = s.host === false ? s.error
    : !s.installed ? `signal-cli est introuvable sur cet ordinateur${s.problem ? ` (${s.problem})` : ''}. Installez-le (macOS : brew install signal-cli), puis cliquez sur « Vérifier ».`
      : s.account ? `Associé au compte ${s.account} · signal-cli ${s.version} · ${s.messages} message(s) gardé(s) sur cet ordinateur.`
        : `signal-cli ${s.version} est installé. Il reste à l'associer à votre téléphone.`;
}
/** QR code (lignes de « 0 » et « 1 ») en SVG, toujours sombre sur clair pour rester lisible par un téléphone. */
function qrSvg(rows) {
  const n = rows.length + 8; const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', "QR code d'association Signal");
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', n); bg.setAttribute('height', n); bg.setAttribute('fill', '#fff');
  const dots = document.createElementNS(NS, 'path'); dots.setAttribute('fill', '#000');
  dots.setAttribute('d', rows.map((row, y) => [...row].map((d, x) => (d === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join(''));
  svg.append(bg, dots);
  return svg;
}
$('signal-check').addEventListener('click', () => paintSignal(true));
$('signal-link').addEventListener('click', async () => {
  signalLinking?.stop();
  const status = $('signal-status');
  status.textContent = 'Demande du QR code à signal-cli…';
  const link = signalLinking = signalLink((rows) => {
    if (signalLinking !== link) return;
    $('signal-qr-code').replaceChildren(qrSvg(rows)); $('signal-qr').hidden = false;
    status.textContent = 'En attente du scan sur votre téléphone…';
  });
  try {
    const { account } = await link.promise;
    if (signalLinking !== link) return;
    status.textContent = `Associé au compte ${account}.`;
    $('signal-qr').hidden = true; signalLinking = null;
    paintSignal(true);
  } catch (e) {
    if (signalLinking !== link) return;
    $('signal-qr').hidden = true; signalLinking = null;
    status.textContent = e.message;
  }
});

async function renderApps() {
  if (!settings.experimental?.apps) return;
  const shown = `${appsDir(settings)}|${JSON.stringify(settings.apps?.approved || {})}`;
  if (shown === appsShown) return;
  appsShown = shown;
  $('apps-result').textContent = 'Recherche…';
  let found;
  try { found = await listApps(settings); } catch (e) {
    $('apps-result').textContent = `✗ ${e.message}`; $('apps').replaceChildren(); appsShown = ''; return;
  }
  $('apps-result').textContent = found.apps.length ? '' : `Aucune app (sous-dossier avec app.json) dans ${found.dir}.`;
  // Raccourcis du nouvel onglet : le nom affiché suit celui de l'app.
  const pinned = settings.newTabShortcuts?.apps || {};
  for (const a of found.apps) if (!a.problem && pinned[a.id] && pinned[a.id] !== a.name) settings = await saveSettings(shortcutPatch(a.id, a.name));
  const act = (label, fn, cls = 'small') => {
    const b = el('button', { type: 'button', className: cls, textContent: label });
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { await fn(); } catch (e) { $('apps-result').textContent = `✗ ${e.message}`; }
      appsShown = ''; renderApps();
    });
    return b;
  };
  $('apps').replaceChildren(...found.apps.map((a) => {
    const state = a.problem ? `app.json à corriger : ${a.problem}` : a.changed ? 'app.json modifié depuis votre autorisation : à autoriser de nouveau'
      : !a.approved ? 'non autorisée' : a.running ? `en marche · ${a.url}` : `arrêtée · ${a.url}`;
    const cmd = a.start?.length ? el('code', { className: 'app-cmd', textContent: a.start.join(' ') })
      : a.static ? el('small', { className: 'app-cmd', textContent: 'fichiers servis par Mia' }) : '';
    const buttons = [];
    if (!a.problem && !a.approved) buttons.push(act('Autoriser', async () => { settings = await saveSettings(approvalPatch(a.id, a.hash)); }, 'small primary'));
    if (a.approved) {
      buttons.push(act('Ouvrir', () => openApp(settings, a.id)));
      if (a.running && a.managed) buttons.push(act('Arrêter', () => stopApp(settings, a.id)));
      buttons.push(act('Retirer l’autorisation', async () => { settings = await saveSettings(approvalPatch(a.id, '')); }));
    }
    let pin = '';
    if (a.approved) {
      const box = el('input', { type: 'checkbox', checked: !!pinned[a.id] });
      box.addEventListener('change', async () => { settings = await saveSettings(shortcutPatch(a.id, box.checked ? a.name : '')); });
      pin = el('label', { className: 'check app-pin' }, box, ' Raccourci sur le chat du nouvel onglet');
    }
    return el('li', { className: 'app' }, el('span', {}, `${a.name}`, el('small', { textContent: `${a.id}/ · ${state}` }), cmd, pin), ...buttons);
  }), ...Object.entries(pinned).filter(([id, name]) => name && !found.apps.some((a) => a.id === id)).map(([id, name]) => el('li', { className: 'app' },
    // App supprimée, ou pas encore synchronisée sur cet ordinateur : son raccourci reste, à retirer ici au besoin.
    el('span', {}, name, el('small', { textContent: `${id}/ · absente de cet ordinateur` })),
    act('Retirer le raccourci', async () => { settings = await saveSettings(shortcutPatch(id, '')); }))));
}
$('apps-refresh').addEventListener('click', () => { appsShown = ''; renderApps(); });
$('apps-dir').addEventListener('change', () => setTimeout(() => { appsShown = ''; renderApps(); }, 300));
async function renderFavorites() {
  const list = await getFavorites();
  $('favorites').replaceChildren(...(list.length ? list.map((f) => {
    const ren = el('button', { className: 'small', textContent: 'Renommer' });
    ren.addEventListener('click', async () => {
      const title = prompt('Nouveau titre du favori :', f.title);
      if (title && title.trim()) { await renameFavorite(f.id, title); renderFavorites(); }
    });
    const del = el('button', { className: 'small', textContent: 'Supprimer' });
    del.addEventListener('click', async () => { await removeFavorite(f.id); renderFavorites(); });
    return el('li', {}, el('span', {}, `☆ ${f.title}`, el('small', { textContent: `${f.url}${f.opens ? ` · ouvert ${f.opens} fois` : ''}` })), ren, del);
  }) : [el('li', { className: 'empty', textContent: 'Aucun favori : cliquez sur ☆ dans l’en-tête du panneau de Mia pour ajouter la page affichée.' })]));
}
// Favoris de Chrome : l'autorisation n'est demandée qu'à l'activation de l'option.
$('fav-chrome').addEventListener('change', async (e) => {
  let on = e.target.checked;
  if (on) on = await chrome.permissions.request({ permissions: ['bookmarks'] }).catch(() => false);
  e.target.checked = on;
  settings = await saveSettings({ favorites: { chrome: on } });
  renderChromeFolders(); paintChromeGrant();
});
// Case synchronisée depuis un autre ordinateur : l'autorisation, elle, se donne sur chacun.
async function paintChromeGrant() {
  const missing = !!settings.favorites?.chrome && !(await chrome.permissions.contains({ permissions: ['bookmarks'] }).catch(() => true));
  $('fav-chrome-grant').hidden = !missing;
}
$('fav-chrome-grant-btn').addEventListener('click', async () => {
  if (await chrome.permissions.request({ permissions: ['bookmarks'] }).catch(() => false)) { paintChromeGrant(); renderChromeFolders(); }
});
// Dossiers de Chrome proposés : pastilles des dossiers choisis (sous-dossiers compris) et menu pour en ajouter.
const CLOSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
async function renderChromeFolders() {
  const folders = settings.favorites?.chrome ? await chromeFolders().catch(() => []) : [];
  $('fav-chrome-folders').hidden = !folders.length;
  const keys = new Set(folders.map((f) => f.key));
  const selected = (settings.favorites?.chromeFolders || []).filter((k) => keys.has(k));
  const under = (key, s) => key.startsWith(`${s}/`);
  const save = async (list) => { settings = await saveSettings({ favorites: { chromeFolders: list } }); renderChromeFolders(); };
  const chips = folders.filter((f) => selected.includes(f.key)).map((f) => {
    const del = el('button', { type: 'button', title: `Retirer « ${f.label} »`, innerHTML: CLOSE_ICON });
    del.setAttribute('aria-label', `Retirer ${f.label}`);
    del.addEventListener('click', () => save(selected.filter((k) => k !== f.key)));
    return el('span', { className: 'fav-chip', title: f.label }, el('span', { textContent: f.title }), del);
  });
  $('fav-chrome-folder-list').replaceChildren(...(chips.length ? chips : [el('span', { className: 'fav-chip all', textContent: 'Tous' })]));
  const free = folders.filter((f) => !selected.some((s) => s === f.key || under(f.key, s)));
  $('fav-chrome-add').hidden = !free.length;
  $('fav-chrome-add').replaceChildren(el('option', { value: '', textContent: 'Ajouter un dossier…' }),
    ...free.map((f) => el('option', { value: f.key, textContent: f.label })));
  $('fav-chrome-add').onchange = (e) => {
    const key = e.target.value;
    if (key) save([...selected.filter((s) => !under(s, key)), key]);
  };
}
// ---------- Voix de Mia (lib/voice.js) ----------
let piperCatalog = null; // noms des voix Piper (catalogue en ligne, sinon liste par défaut)
let voicesOnDisk = null; // voix déjà téléchargées (hôte natif), null tant qu'inconnu
let voicesAsked = false;
function paintSpeech() {
  if (!settings) return; // liste des voix arrivée avant les réglages
  const sp = speechSettings(settings);
  if (!voicesAsked && sp.engine !== 'system') { voicesAsked = true; refreshVoicesOnDisk(); }
  $('speech-engine').value = sp.engine;
  $('speech-system-row').hidden = sp.engine !== 'system';
  $('speech-piper-row').hidden = sp.engine !== 'piper';
  $('speech-kokoro-row').hidden = sp.engine !== 'kokoro';
  $('speech-download').hidden = sp.engine === 'system';
  $('speech-speed').value = String([0.9, 1, 1.1, 1.25].includes(sp.speed) ? sp.speed : 1);
  const voices = localVoices(globalThis.speechSynthesis?.getVoices() || [], sp.lang);
  const auto = pickVoice(voices, sp.lang);
  $('speech-system-voice').replaceChildren(
    el('option', { value: '', textContent: auto ? `Automatique (${auto.name})` : 'Aucune voix locale dans cette langue' }),
    ...voices.map((v) => el('option', { value: v.name, textContent: `${v.name} — ${v.lang}` })));
  $('speech-system-voice').value = voices.some((v) => v.name === sp.systemVoice) ? sp.systemVoice : '';
  const onDisk = (name) => (voicesOnDisk?.piper || []).includes(name);
  const piper = [...new Set([sp.piperVoice, ...(piperCatalog || PIPER_DEFAULTS)])];
  const groups = new Map();
  for (const name of piper) { const lang = name.split('-')[0]; if (!groups.has(lang)) groups.set(lang, []); groups.get(lang).push(name); }
  const langs = [...groups.keys()].sort((a, b) => (b.startsWith(sp.lang) - a.startsWith(sp.lang)) || a.localeCompare(b));
  $('speech-piper-voice').replaceChildren(...langs.map((lang) => el('optgroup', { label: lang }, ...groups.get(lang).sort().map((name) =>
    el('option', { value: name, textContent: `${name.split('-').slice(1).join(' · ')}${onDisk(name) ? ' (téléchargée)' : ''}` })))));
  $('speech-piper-voice').value = sp.piperVoice;
  $('speech-kokoro-voice').replaceChildren(...Object.entries(KOKORO_VOICES).map(([value, label]) => el('option', { value, textContent: label })));
  $('speech-kokoro-voice').value = sp.kokoroVoice;
  const ready = sp.engine === 'piper' ? onDisk(sp.piperVoice) : !!voicesOnDisk?.kokoro;
  $('speech-download').disabled = voicesOnDisk !== null && ready;
  $('speech-download').textContent = ready ? 'Voix téléchargée' : sp.engine === 'kokoro' ? 'Télécharger Kokoro (≈ 350 Mo)' : 'Télécharger la voix (≈ 60 Mo)';
}
async function refreshVoicesOnDisk() {
  try { voicesOnDisk = await installedVoices(); } catch (e) { voicesOnDisk = null; if (speechSettings(settings).engine !== 'system') $('speech-status').textContent = e.message; }
  paintSpeech();
}
globalThis.speechSynthesis?.addEventListener?.('voiceschanged', () => paintSpeech());
fetch(PIPER_CATALOG).then((r) => r.json()).then((all) => { piperCatalog = Object.keys(all); paintSpeech(); }).catch(() => {});
const saveSpeech = async (patch) => { settings = await saveSettings({ speech: patch }); $('speech-status').textContent = ''; paintSpeech(); if (patch.engine && patch.engine !== 'system') refreshVoicesOnDisk(); };
$('speech-engine').addEventListener('change', (e) => saveSpeech({ engine: e.target.value }));
$('speech-system-voice').addEventListener('change', (e) => saveSpeech({ systemVoice: e.target.value }));
$('speech-piper-voice').addEventListener('change', (e) => saveSpeech({ piperVoice: e.target.value }));
$('speech-kokoro-voice').addEventListener('change', (e) => saveSpeech({ kokoroVoice: e.target.value }));
$('speech-speed').addEventListener('change', (e) => saveSpeech({ speed: Number(e.target.value) }));
$('speech-download').addEventListener('click', async () => {
  const sp = speechSettings(settings);
  const out = $('speech-status');
  $('speech-download').disabled = true;
  out.textContent = 'Préparation…';
  try {
    await downloadVoice(sp.engine, sp.engine === 'piper' ? sp.piperVoice : sp.kokoroVoice, (text) => { out.textContent = text; });
    out.textContent = '✓ Voix prête';
  } catch (e) { out.textContent = `Téléchargement impossible : ${e.message}`; }
  refreshVoicesOnDisk();
});
let speechTest = null;
$('speech-test').addEventListener('click', () => {
  if (speechTest) { speechTest.stop(); return; }
  $('speech-test').textContent = 'Arrêter';
  speechTest = speakText('Bonjour, je suis Mia. La démo est prévue jeudi à quatorze heures, salle Ada.', settings, {
    onEnd: () => { speechTest = null; $('speech-test').textContent = 'Écouter'; },
    onError: (message) => { if (message) $('speech-status').textContent = message; },
  });
});
$('meeting-ask-mode').addEventListener('change', async (e) => { settings = await saveSettings({ meetingAsk: { mode: e.target.value } }); });
// ⌘ / Ctrl + Entrée dans le chat : l'adresse libre ne se montre que si elle est choisie.
function paintCtrlEnter() {
  const s = findSetting('ctrlEnter.to'); const url = $('ctrl-enter-url');
  if (!$('ctrl-enter').options.length) $('ctrl-enter').replaceChildren(...s.choices().map(([value, textContent]) => el('option', { value, textContent })));
  $('ctrl-enter').value = settingValue(settings, s);
  if (document.activeElement !== url) url.value = settings.ctrlEnter.url;
  $('ctrl-enter-detail').hidden = settings.ctrlEnter.to !== 'custom';
  $('ctrl-enter-status').hidden = !!searchTemplate(settings.ctrlEnter.url);
}
$('ctrl-enter').addEventListener('change', async (e) => { settings = await saveSettings({ ctrlEnter: { to: e.target.value } }); paintCtrlEnter(); if (settings.ctrlEnter.to === 'custom' && !settings.ctrlEnter.url) $('ctrl-enter-url').focus(); });
$('ctrl-enter-url').addEventListener('change', async (e) => {
  const url = searchTemplate(e.target.value) || e.target.value.trim();
  settings = await saveSettings({ ctrlEnter: { url } });
  e.target.value = url; paintCtrlEnter();
});
$('fav-engine').addEventListener('change', async (e) => { settings = await saveSettings({ favorites: { engine: e.target.value } }); });
for (const [id, key] of [['fav-mia', 'mia'], ['fav-history', 'history'], ['fav-guess', 'guess'], ['fav-chats', 'chats'], ['fav-google', 'google']]) {
  $(id).addEventListener('change', async (e) => { settings = await saveSettings({ favorites: { [key]: e.target.checked } }); paintLabs(); });
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.favorites) renderFavorites(); });
// Réglage changé ailleurs (depuis le chat : lib/settingstool.js) pendant que cette page est ouverte : ses cases et ses
// champs suivent (sauf le champ en cours de saisie).
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings || !settings) return;
  const fresh = await getSettings();
  const boxes = SWITCHES.filter((s) => $(s.box) && $(s.box).checked !== switchOn(fresh, s));
  const fields = VALUES.filter((s) => $(s.box) && 'value' in $(s.box) && document.activeElement !== $(s.box) && $(s.box).value !== String(valueOf(fresh, s) ?? ''));
  const combo = fresh.transcription.comboId !== settings.transcription.comboId;
  if (!boxes.length && !fields.length && !combo) return;
  settings = fresh;
  for (const s of boxes) $(s.box).checked = switchOn(fresh, s);
  for (const s of fields) $(s.box).value = String(valueOf(fresh, s) ?? '');
  if (combo) combosUi.refresh(fresh);
  paintLabs();
});
$('dashboard-open').addEventListener('click', (e) => { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('meetings/meetings.html?view=day') }); });

// ---------- Transcription ----------

// Personnes : annuaire (nom complet = identité, nom affiché) et voix apprises rattachées, en une seule liste.
// Nom affiché et nom complet se modifient sur place (Entrée valide, Échap annule) ; une voix sans identité se
// rattache à un nom complet (suggestions de l'agenda) ; oubli d'une voix et retrait d'une personne confirmés sur
// la ligne. Au premier affichage, les voix rangées sous un prénom sont rattachées à l'agenda (autoLink).
const peopleUi = { edit: '', confirm: '', linked: false };
const voiceHue = (name) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const dayFr = (t) => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const iconBtn = (name, title, cls = '') => el('button', { type: 'button', className: `icon-btn ${cls}`.trim(), title, ariaLabel: title }, icon(name));
/** Champ de saisie sur la ligne : Entrée enregistre, Échap annule, quitter le champ enregistre. */
function inlineInput(value, label, onSave, { list } = {}) {
  const input = el('input', { type: 'text', value, className: 'v-rename', ariaLabel: label, autocomplete: 'off' });
  if (list) input.setAttribute('list', list);
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    peopleUi.edit = '';
    if (save && input.value.trim() && input.value.trim() !== value) await onSave(input.value.trim());
    renderPeople();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
  input.addEventListener('blur', () => finish(true));
  setTimeout(() => { input.focus(); input.select(); });
  return input;
}
/** Voix : renommée (fusion confirmée si le nom a déjà une voix). */
async function moveVoice(from, to, voices) {
  if (!voices[from] || sameName(from, to)) return;
  if (voices[to] && !confirm(`« ${to} » a déjà une voix apprise : fusionner les deux voix ?`)) return;
  await renameVoice(from, to);
}
async function renderPeople() {
  if (!peopleUi.linked) {
    peopleUi.linked = true;
    const { renames } = await autoLink().catch(() => ({ renames: [] }));
    if (renames.length) {
      $('people-linked').hidden = false;
      $('people-linked').className = 'status ok';
      $('people-linked').textContent = `✓ ${renames.length} voix rattachée${renames.length > 1 ? 's' : ''} à leur identité : ${renames.map(([a, b]) => `${a} → ${b}`).join(', ')}.`;
    }
  }
  const [dir, voices, known] = await Promise.all([getDirectory(), getVoices(), knownFullNames()]);
  $('person-known').replaceChildren(...known.filter((n) => !dir.some((p) => sameName(p.full, n))).map((n) => el('option', { value: n })));
  const voiceOf = (name) => Object.keys(voices).find((k) => sameName(k, name)) || '';
  const rows = dir.map((p) => ({ person: p, key: voiceOf(p.full) || voiceOf(p.nick) }));
  const orphans = Object.keys(voices).filter((k) => !dir.some((p) => sameName(p.full, k) || sameName(p.nick, k))).map((k) => ({ person: null, key: k }));
  const all = [...rows, ...orphans].sort((a, b) => (a.person?.full || a.key).localeCompare(b.person?.full || b.key, 'fr'));
  $('people-count').textContent = all.length ? `${dir.length} personne${dir.length > 1 ? 's' : ''}${orphans.length ? ` · ${orphans.length} voix sans identité` : ''}` : '';
  $('people-filter').hidden = all.length < 6;
  const q = fold($('people-filter').value.trim());
  const shown = all.filter((r) => !q || [r.person?.full, r.person?.nick, r.key].some((n) => n && fold(n).includes(q)));
  if (!all.length) { $('people-list').replaceChildren(el('li', { className: 'empty', textContent: 'Personne pour le moment : ajoutez quelqu’un ci-dessous, ou des participants depuis l’agenda dans l’enregistreur.' })); return; }
  if (!shown.length) { $('people-list').replaceChildren(el('li', { className: 'empty', textContent: 'Personne ne correspond.' })); return; }
  const save = async (next) => { await saveDirectory(next); };
  $('people-list').replaceChildren(...shown.map(({ person, key }) => {
    const id = person ? `p:${person.full}` : `v:${key}`;
    const v = key ? voices[key] : null;
    const display = person?.nick || key;
    const avatar = el('span', { className: 'v-avatar', textContent: display.slice(0, 1).toUpperCase(), ariaHidden: 'true' });
    avatar.style.setProperty('--h', voiceHue(person?.full || key));
    const voiceInfo = v ? `voix : ${v.n} échantillon${v.n > 1 ? 's' : ''}${v.at ? ` · ${dayFr(v.at)}` : ''}` : 'pas de voix apprise';
    let main;
    // Identité (nom complet) en titre ; nom affiché dans les transcriptions en dessous.
    if (peopleUi.edit === `nick:${id}`) {
      main = el('span', {}, el('span', { className: 'v-name', textContent: person.full }), inlineInput(person.nick, `Nom affiché de ${person.full}`, async (nick) => {
        await save(dir.map((p) => (p === person ? { ...p, nick } : p)));
        // Voix encore rangée sous l'ancien nom affiché : elle passe sous l'identité.
        if (key && key === person.nick) await moveVoice(key, person.full, voices);
      }));
    } else if (peopleUi.edit === `full:${id}`) {
      main = el('span', {}, inlineInput(person.full, `Nom complet de ${person.nick}`, async (full) => {
        if (dir.some((p) => p !== person && sameName(p.full, full))) { alert(`« ${full} » est déjà dans la liste.`); return; }
        await save(dir.map((p) => (p === person ? { ...p, full } : p)));
        if (key) await moveVoice(key, full, voices);
      }, { list: 'person-known' }), el('small', { textContent: `affiché : ${person.nick}` }));
    } else if (peopleUi.edit === `link:${id}`) {
      main = el('span', {}, el('span', { className: 'v-name', textContent: key }), inlineInput('', `Nom complet de ${key}`, async (full) => {
        if (!dir.some((p) => sameName(p.full, full))) await save([...dir, { full, nick: key }]);
        await moveVoice(key, full, voices);
      }, { list: 'person-known' }));
    } else {
      const name = el('button', { type: 'button', className: 'v-name', textContent: person ? person.full : key, title: person ? 'Modifier le nom complet' : 'Rattacher à une personne' });
      name.addEventListener('click', () => { peopleUi.edit = person ? `full:${id}` : `link:${id}`; peopleUi.confirm = ''; renderPeople(); });
      const sub = el('small');
      if (person) {
        const nick = el('button', { type: 'button', className: 'v-full v-nick', textContent: person.nick, title: 'Modifier le nom affiché dans les transcriptions' });
        nick.addEventListener('click', () => { peopleUi.edit = `nick:${id}`; peopleUi.confirm = ''; renderPeople(); });
        sub.append('affiché : ', nick, ` · ${voiceInfo}`);
        if (v && v.n < 3) sub.append(el('span', { className: 'weak', textContent: ' · à renforcer', title: 'Peu d’échantillons : la reconnaissance est moins sûre. Cliquez sur ce prénom pendant un prochain enregistrement.' }));
      } else {
        sub.append(el('span', { className: 'weak', textContent: 'Voix sans identité', title: 'Rangée sous un prénom : rattachez-la au nom complet de la personne' }), ` · ${voiceInfo}`);
      }
      main = el('span', {}, name, sub);
    }
    let actions;
    if (peopleUi.confirm === `voice:${id}` || peopleUi.confirm === `person:${id}`) {
      const forget = peopleUi.confirm.startsWith('voice:');
      const yes = el('button', { type: 'button', className: 'small danger', textContent: forget ? 'Oublier' : 'Retirer' });
      const no = el('button', { type: 'button', className: 'small', textContent: 'Annuler' });
      yes.addEventListener('click', async () => {
        peopleUi.confirm = '';
        if (forget) await forgetVoice(key);
        else await save(dir.filter((p) => p !== person));
        renderPeople();
      });
      no.addEventListener('click', () => { peopleUi.confirm = ''; renderPeople(); });
      actions = el('span', { className: 'v-actions confirm' }, el('span', { className: 'v-ask', textContent: forget ? 'Oublier sa voix ?' : 'Retirer cette personne ?' }), no, yes);
    } else {
      const btns = [];
      if (!person) {
        const link = iconBtn('plug', 'Rattacher à une personne (nom complet)');
        link.addEventListener('click', () => { peopleUi.edit = `link:${id}`; peopleUi.confirm = ''; renderPeople(); });
        btns.push(link);
      } else {
        const ren = iconBtn('pen', 'Modifier le nom affiché');
        ren.addEventListener('click', () => { peopleUi.edit = `nick:${id}`; peopleUi.confirm = ''; renderPeople(); });
        btns.push(ren);
      }
      if (v) {
        const drop = iconBtn('trash', 'Oublier sa voix', 'danger');
        drop.addEventListener('click', () => { peopleUi.confirm = `voice:${id}`; peopleUi.edit = ''; renderPeople(); });
        btns.push(drop);
      }
      if (person) {
        const rm = iconBtn('x', 'Retirer cette personne', 'danger');
        rm.addEventListener('click', () => { peopleUi.confirm = `person:${id}`; peopleUi.edit = ''; renderPeople(); });
        btns.push(rm);
      }
      actions = el('span', { className: 'v-actions' }, ...btns);
    }
    const li = el('li', { className: `voice${person ? '' : ' orphan'}` }, avatar, main, actions);
    li.dataset.name = display;
    if (person) li.dataset.full = person.full;
    return li;
  }));
}
$('people-filter').addEventListener('input', () => renderPeople());
// Ajout d'une personne : nom affiché proposé d'après le nom complet (prénom, ou initiale du nom s'il est déjà pris).
let nickTouched = false;
$('person-nick').addEventListener('input', () => { nickTouched = !!$('person-nick').value.trim(); });
$('person-full').addEventListener('input', async () => {
  if (nickTouched) return;
  const full = $('person-full').value.trim();
  const dir = await getDirectory();
  const { first, last } = nameParts(full);
  $('person-nick').value = full ? (dir.some((p) => sameName(p.nick, first)) && last ? `${first} ${last.charAt(0).toUpperCase()}.` : first) : '';
});
async function addPerson() {
  const full = $('person-full').value.trim();
  const nick = $('person-nick').value.trim() || nameParts(full).first;
  if (!full) { $('person-full').focus(); return; }
  const dir = await getDirectory();
  if (dir.some((p) => sameName(p.full, full))) { $('person-full').setCustomValidity('Déjà dans la liste'); $('person-full').reportValidity(); return; }
  await saveDirectory([...dir, { full, nick }]);
  // Une voix déjà rangée sous ce nom affiché passe sous l'identité.
  const voices = await getVoices();
  if (voices[nick] && !voices[full]) await renameVoice(nick, full);
  $('person-full').value = ''; $('person-nick').value = ''; nickTouched = false;
  renderPeople();
}
// Vider la to-do : confirmation sur la ligne, avec le nombre de tâches.
$('todo-clear').addEventListener('click', async () => {
  const n = (await getTodos()).filter((t) => !t.deleted).length;
  $('todo-clear-result').textContent = '';
  if (!n) { $('todo-clear-result').textContent = 'La to-do list est déjà vide.'; return; }
  $('todo-clear-n').textContent = `${n} tâche${n > 1 ? 's' : ''}`;
  $('todo-clear').hidden = true; $('todo-clear-ask').hidden = false;
});
$('todo-clear-no').addEventListener('click', () => { $('todo-clear-ask').hidden = true; $('todo-clear').hidden = false; });
$('todo-clear-yes').addEventListener('click', async () => {
  const n = await clearTodos();
  $('todo-clear-ask').hidden = true; $('todo-clear').hidden = false;
  $('todo-clear-result').className = 'status ok';
  $('todo-clear-result').textContent = `✓ ${n} tâche${n > 1 ? 's' : ''} vidée${n > 1 ? 's' : ''}.`;
  paintRestore();
});
// Restaurer : annule le dernier vidage (bouton visible tant qu'il reste des tâches vidées).
async function paintRestore() {
  const n = lastCleared(await getTodos()).length;
  $('todo-restore').hidden = !n;
  $('todo-restore').textContent = `Restaurer les ${n} tâche${n > 1 ? 's' : ''} vidée${n > 1 ? 's' : ''}`;
}
$('todo-restore').addEventListener('click', async () => {
  const n = await restoreCleared();
  $('todo-clear-result').className = 'status ok';
  $('todo-clear-result').textContent = `✓ ${n} tâche${n > 1 ? 's' : ''} restaurée${n > 1 ? 's' : ''}.`;
  paintRestore();
});
paintRestore();
$('person-add').addEventListener('click', addPerson);
$('people-import').addEventListener('click', async () => {
  const text = $('people-import-text').value;
  if (!text.trim()) return;
  const { added, voices } = await importPeople(text);
  $('people-import-result').className = 'status ok';
  $('people-import-result').textContent = `✓ ${added} personne${added > 1 ? 's' : ''} ajoutée${added > 1 ? 's' : ''}, ${voices.length} voix rattachée${voices.length > 1 ? 's' : ''}.`;
  $('people-import-text').value = '';
  renderPeople();
});
for (const id of ['person-full', 'person-nick']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addPerson(); } });
$('person-full').addEventListener('input', () => $('person-full').setCustomValidity(''));

const combosUi = mountComboManager({ list: 'asr-combos', catalogue: 'asr-catalogue', name: 'asr-combo-name', model: 'asr-combo-model', language: 'asr-combo-language', add: 'asr-combo-add', error: 'asr-combo-error' },
  (s) => { settings = s; paintDictationCombo(); });

// Combinaison de la dictée du chat : vide = celle par défaut ; une combinaison supprimée y revient.
function paintDictationCombo() {
  const list = combosOf(settings);
  const current = list.some((c) => c.id === settings.transcription.dictationComboId) ? settings.transcription.dictationComboId : '';
  const option = (value, textContent) => Object.assign(document.createElement('option'), { value, textContent, selected: value === current });
  $('asr-dictation').replaceChildren(option('', 'Comme les réunions (combinaison par défaut)'), ...list.map((c) => option(c.id, comboText(c))));
  $('asr-phone').replaceChildren(...PHONE_DICTATION.map(([value, textContent]) => Object.assign(document.createElement('option'), { value, textContent, selected: value === phoneDictation(settings) })));
}
$('asr-phone').addEventListener('change', async (e) => { settings = await saveSettings({ transcription: { phoneDictation: e.target.value } }); });
$('asr-dictation').addEventListener('change', async (e) => { settings = await saveSettings({ transcription: { dictationComboId: e.target.value } }); });

function showAsrEngine() {
  $('asr-local').hidden = false; // toujours utile : l'enregistreur transcrit avec le modèle local, quel que soit le moteur de la dictée
  $('asr-api').hidden = $('asr-engine').value !== 'api';
}
$('asr-engine').addEventListener('change', showAsrEngine);
$('asr-test').addEventListener('click', async () => {
  const result = $('asr-result');
  result.textContent = 'Démarrage du moteur…';
  const transcriber = createTranscriber(withCombo(await getSettings()), (status) => { result.textContent = status; });
  try {
    const info = await transcriber.ready;
    // Une seconde de silence suffit à vérifier que le moteur répond.
    await transcriber.transcribe(encodeWav(new Float32Array(16000)));
    result.textContent = `✓ ${info} : prêt`;
  } catch (e) {
    result.textContent = `✗ ${e.message}`;
  } finally {
    transcriber.close();
  }
});

// ---------- Démarrage ----------

// Génération d'images (lib/imagegen.js) : changer de service efface la clé et le modèle, propres à l'ancien.
function paintImages() {
  $('images-on').checked = !!settings.images.enabled; $('images-detail').hidden = !settings.images.enabled;
  $('images-service').value = settings.images.service; $('images-key').value = settings.images.apiKey; $('images-model').value = settings.images.model;
}
$('images-on').addEventListener('change', async (e) => { settings = await saveSettings({ images: { enabled: e.target.checked } }); paintImages(); });
$('images-service').addEventListener('change', async (e) => { settings = await saveSettings({ images: { service: e.target.value, apiKey: '', model: '' } }); paintImages(); });

let paintPreset = () => {}; // liste « Service » du fournisseur compatible OpenAI

// Réaffiche les valeurs après une synchronisation qui a pu modifier les réglages.
/** Protection contre les consignes cachées : état de l'interrupteur, et domaine du compte Microsoft à ajouter d'un clic. */
async function paintGuard() {
  const on = settings.guard?.enabled !== false;
  $('guard-on').checked = on;
  $('guard-opts').hidden = !on;
  const add = $('guard-add-domain');
  const { account } = serviceOn(settings, 'm365') ? await m365Status().catch(() => ({})) : {};
  const domain = companyDomain(account);
  add.hidden = !domain || (settings.guard?.senders || []).includes(domain);
  if (domain) { add.dataset.domain = domain; add.textContent = `Ajouter ${domain} (votre compte Microsoft)`; }
}

async function reloadFromStorage() {
  settings = await getSettings();
  paintGuard();
  showProvider(settings.provider);
  for (const [id, read] of FIELDS) $(id).value = read(settings);
  paintPreset(); paintImages();
  for (const [id, key] of CHECKS) $(id).checked = settings[key];
  paintTodoSources();
  for (const f of MODULES) $(`feat-${f}`).checked = feature(settings, f);
  paintServices();
  paintChatColor();
  $('publish-after').value = afterTranscript(settings);
  combosUi.refresh(settings);
  paintDictationCombo();
  showAsrEngine();
  paintLabs();
  await Promise.all([renderMemories(), renderSkills(), renderPeople(), refreshGithubSync()]);
}

(async () => {
  $('version').textContent = `v${versionLabel()}`;
  // Clic sur la version : les nouveautés de Mia.
  $('version').title = 'Voir les nouveautés';
  $('version').classList.add('version-link');
  $('version').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('changelog/changelog.html') }));
  $('grammar-language').replaceChildren(...Object.entries(GRAMMAR_LANGUAGES).map(([value, name]) => el('option', { value, textContent: name })));
  settings = await getSettings();
  showProvider(settings.provider);
  $('publish-after').value = afterTranscript(settings);
  document.querySelectorAll('input[name=provider]').forEach((r) => r.addEventListener('change', async () => {
    settings = await saveSettings({ provider: r.value });
    showProvider(r.value);
    $('test-result').textContent = '';
  }));
  for (const [id, read, patch] of FIELDS) {
    $(id).value = read(settings);
    $(id).addEventListener('change', async (e) => { settings = await saveSettings(patch(e.target.value)); });
  }
  // Fournisseur « Compatible OpenAI » : services à offre gratuite préréglés (lib/endpoints.js).
  paintPreset = mountPresets({
    select: $('custom-preset'), note: $('custom-preset-note'), url: $('custom-url'), key: $('custom-key'),
    get: () => settings, save: async (patch) => { settings = await saveSettings(patch); $('test-result').textContent = ''; },
  });
  paintPreset(); paintImages();
  paintTodoSources();
  for (const [id, key] of CHECKS) {
    $(id).checked = settings[key];
    $(id).addEventListener('change', async (e) => { settings = await saveSettings({ [key]: e.target.checked }); });
  }
  // Carte des lieux : la clé Google Maps ne se montre que si la carte est active.
  const paintMaps = () => { $('maps-on').checked = settings.maps.enabled; $('maps-detail').hidden = !settings.maps.enabled; };
  $('maps-on').addEventListener('change', async (e) => { settings = await saveSettings({ maps: { enabled: e.target.checked } }); paintMaps(); });
  paintMaps();
  // Protection contre les consignes cachées : interrupteur, et domaine du compte Microsoft proposé en un clic.
  $('guard-on').addEventListener('change', async (e) => { settings = await saveSettings({ guard: { enabled: e.target.checked } }); paintGuard(); });
  $('guard-add-domain').addEventListener('click', async (e) => {
    settings = await saveSettings({ guard: { senders: [...new Set([...(settings.guard?.senders || []), e.target.dataset.domain])] } });
    $('guard-senders').value = settings.guard.senders.join('\n');
    paintGuard();
  });
  for (const id of ['guard-senders', 'guard-sites']) $(id).addEventListener('change', () => setTimeout(paintGuard, 0));
  paintGuard();
  // Modules de Mia (to-do) et services activés un à un : rien d'activé = socle façon Dia.
  for (const f of MODULES) {
    $(`feat-${f}`).checked = feature(settings, f);
    $(`feat-${f}`).addEventListener('change', async (e) => { settings = await saveSettings({ features: { [f]: e.target.checked } }); paintShortcuts(); paintCards(); paintTaskModels(); });
  }
  for (const task of TASK_MODELS) {
    $(`task-model-${task}`).addEventListener('change', async (e) => {
      settings = await saveSettings({ taskModels: { [task]: { [settings.provider]: e.target.value } } });
    });
  }
  paintServices();
  for (const f of ['todo', 'dashboard', 'record']) {
    $(`nts-${f}`).addEventListener('change', async (e) => { settings = await saveSettings({ newTabShortcuts: { [f]: e.target.checked } }); });
  }
  paintShortcuts();

  // Tempo : case d'activation (réglage imbriqué)
  const paintTempo = () => { $('tempo-enabled').checked = !!settings.services.tempo.enabled; $('tempo-detail').hidden = !settings.services.tempo.enabled; paintTempoToken(); };
  paintTempo();
  $('tempo-enabled').addEventListener('change', async (e) => { settings = await saveSettings({ services: { tempo: { enabled: e.target.checked } } }); paintTempo(); });
  // Proposition du soir : une routine de cet ordinateur (lib/routines.js, lib/tempoday.js).
  const paintEvening = async () => {
    const r = await getTempoRoutine();
    $('tempo-evening').checked = r.enabled;
    $('tempo-evening-detail').hidden = !r.enabled;
    if (document.activeElement !== $('tempo-evening-time')) $('tempo-evening-time').value = r.time;
  };
  await paintEvening();
  // La routine enregistrée garde son heure : seuls les champs absents viennent du modèle.
  const setEvening = async (patch) => { const r = (await getRoutines()).find(isTempo); await upsertRoutine(r ? { id: r.id, ...patch } : { ...TEMPO_ROUTINE, ...patch }); await paintEvening(); };
  $('tempo-evening').addEventListener('change', (e) => setEvening({ enabled: e.target.checked }));
  $('tempo-evening-time').addEventListener('change', (e) => { if (e.target.value) setEvening({ time: e.target.value }); });
  $('tempo-evening-run').addEventListener('click', async () => {
    const [run, out] = [$('tempo-evening-run'), $('tempo-evening-result')];
    run.disabled = true;
    const t0 = Date.now(); const tick = () => { out.textContent = `Mia reconstitue votre journée… ${Math.round((Date.now() - t0) / 1000)} s`; };
    tick(); const timer = setInterval(tick, 1000);
    const r = await getTempoRoutine();
    const res = await chrome.runtime.sendMessage({ type: 'mia:routine-run', id: r.id }).catch((e) => ({ error: e.message }));
    clearInterval(timer); run.disabled = false;
    if (res?.error || res?.quiet) out.textContent = res.error || res.quiet;
    else out.replaceChildren(el('a', { href: chrome.runtime.getURL(`sidepanel/sidepanel.html?conv=${encodeURIComponent(r.convId)}`), target: '_blank', textContent: 'Voir la proposition' }));
  });

  // Connecteurs MCP (mode Copilot CLI) : tous actifs ; « tout autoriser » approuve aussi leurs écritures.
  $('self-update').checked = settings.selfUpdate?.auto !== false;
  $('cli-allow-all').checked = !!settings.copilotCli?.allowAll;
  $('cli-workiq-off').checked = !!settings.copilotCli?.workiqOff;
  $('cli-shell-write').checked = !!settings.copilotCli?.shellWrite;
  $('cli-engine').value = settings.copilotCli?.engine === 'claude' ? 'claude' : 'copilot';
  $('cli-workdir').value = settings.copilotCli?.workdir || '';
  // Work IQ coupé d'un clic : le serveur est repéré dans la liste lue dans la CLI (lue une fois si elle ne l'est pas encore).
  $('cli-workiq-off').addEventListener('change', async (e) => {
    settings = await saveSettings({ copilotCli: { workiqOff: e.target.checked } });
    if (e.target.checked && !(await mcpSeenAt(cliEngine(settings)))) $('mcp-list').click();
  });
  $('cli-allow-all').addEventListener('change', async (e) => { settings = await saveSettings({ copilotCli: { allowAll: e.target.checked } }); });
  // Changer d'agent : les modèles annoncés par l'ancien ne valent plus, on revient au modèle par défaut.
  $('cli-engine').addEventListener('change', async (e) => {
    const reset = Object.fromEntries(TASK_MODELS.map((t) => [t, { 'copilot-cli': '' }]));
    settings = await saveSettings({ copilotCli: { engine: e.target.value }, model: { 'copilot-cli': '' }, taskModels: reset });
    await chrome.storage.session.remove('acpModels');
    paintTaskModels();
  });
  $('cli-shell-write').addEventListener('change', async (e) => { settings = await saveSettings({ copilotCli: { shellWrite: e.target.checked } }); });
  $('cli-long-confirm').checked = settings.copilotCli?.longConfirm !== false;
  $('cli-long-confirm').addEventListener('change', async (e) => { settings = await saveSettings({ copilotCli: { longConfirm: e.target.checked } }); });
  $('cli-long-context').checked = !!settings.copilotCli?.longContext;
  $('cli-long-context').addEventListener('change', async (e) => { settings = await saveSettings({ copilotCli: { longContext: e.target.checked } }); });
  $('cli-workdir').addEventListener('change', async (e) => { settings = await saveSettings({ copilotCli: { workdir: e.target.value.trim() } }); });

  // Serveurs MCP désactivés pour Mia : liste lue dans la CLI (/mcp), décochés = coupés au lancement.
  let mcpServers = null;
  const SOURCES = { user: 'personnel', plugin: 'plugin', connector: 'GitHub', builtin: 'intégré', 'claude.ai': 'claude.ai' };
  // État lu dans /mcp : connecté, à connecter, en erreur… (« err » = la connexion a échoué ou a été annulée).
  const STATES = {
    connected: ['connecté', 'ok'], pending: ['connexion…', ''], disabled: ['désactivé', ''],
    'needs-auth': ['non connecté', 'err'], failed: ['en erreur', 'err'], stopped: ['arrêté', 'err'], not_configured: ['non configuré', 'err'],
  };
  const inError = (r) => STATES[r.status]?.[1] === 'err';
  const paintMcpOff = () => {
    // Copilot : lue par /mcp ; Claude Code : par « claude mcp list » (hôte natif).
    const claude = $('cli-engine').value === 'claude';
    // Aide propre à l'agent : sans id, pour rester repliée derrière le ⓘ du titre.
    document.querySelectorAll('#mcp-off-block .hint[data-engine]').forEach((h) => { h.hidden = (h.dataset.engine === 'claude') !== claude; });
    const off = settings.copilotCli?.mcpOff || [];
    const isOff = (name) => off.some((o) => o.name.toLowerCase() === name.toLowerCase());
    // Avant tout inventaire, on montre au moins les serveurs déjà coupés (pour pouvoir les réactiver).
    const rows = mcpServers || off.map((o) => ({ ...o, source: '', status: '' }));
    $('mcp-servers').replaceChildren(...rows.map((r) => {
      const box = el('input', { type: 'checkbox', checked: !isOff(r.name), title: r.name });
      box.addEventListener('change', async () => {
        const rest = (settings.copilotCli?.mcpOff || []).filter((o) => o.name.toLowerCase() !== r.name.toLowerCase());
        settings = await saveSettings({ copilotCli: { mcpOff: box.checked ? rest : [...rest, { name: r.name, label: r.label || r.name }] } });
        paintMcpOff();
      });
      const src = SOURCES[r.source.toLowerCase()] || r.source;
      const [state, tone] = isOff(r.name) ? ['coupé pour Mia', ''] : STATES[r.status] || [r.status, ''];
      const badge = state ? [el('em', { className: `mcp-state ${tone}`, textContent: state, title: r.error || '' })] : [];
      return el('label', { className: `check${inError(r) && !isOff(r.name) ? ' err' : ''}`, title: r.error ? `${r.name} : ${r.error}` : r.name },
        box, el('span', { textContent: r.label || r.name }), ...badge, el('small', { textContent: src }));
    }));
  };
  paintMcpOff();
  $('cli-engine').addEventListener('change', () => { mcpServers = null; $('mcp-list-status').textContent = ''; paintMcpOff(); });
  $('mcp-list').addEventListener('click', async () => {
    const status = $('mcp-list-status');
    $('mcp-list').disabled = true; status.className = 'status'; status.textContent = 'Lecture… (jusqu’à 30 s si une connexion est en cours)';
    try {
      mcpServers = (await listMcpServers(settings)).sort((x, y) => inError(y) - inError(x));
      await saveMcpSeen(cliEngine(settings), mcpServers);
      const broken = mcpServers.filter((r) => inError(r) && !(settings.copilotCli?.mcpOff || []).some((o) => o.name.toLowerCase() === r.name.toLowerCase()));
      status.className = broken.length ? 'status err' : 'status';
      status.textContent = !mcpServers.length ? 'Aucun serveur MCP dans la CLI.'
        : broken.length ? `${broken.length} en erreur : à décocher` : '';
      paintMcpOff();
    } catch (e) {
      status.className = 'status err'; status.textContent = `✗ ${e.message}`;
    } finally { $('mcp-list').disabled = false; }
  });
  chrome.storage.onChanged.addListener((c) => { if (c.memories) renderMemories(); if (c.customSkills) renderSkills(); });

  $('voices-export').addEventListener('click', async () => {
    const data = await exportVoicesWithPeople();
    const count = Object.keys(data.voices).length;
    if (!count) { $('voices-io').textContent = 'Aucune voix à exporter.'; return; }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `voix-mia-${new Date().toISOString().slice(0, 10)}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    $('voices-io').textContent = `${count} voix exportée(s).`;
  });
  $('voices-import').addEventListener('click', () => $('voices-file').click());
  $('voices-file').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const { added, merged, people } = await importVoicesWithPeople(JSON.parse(await file.text()));
      $('voices-io').textContent = `${added} ajoutée(s), ${merged} fusionnée(s)${people ? `, ${people} personne(s) retrouvée(s)` : ''}.`;
      renderPeople();
    } catch (err) { $('voices-io').textContent = `Import impossible : ${err.message}`; }
  });
  $('acp-install').textContent = devInstallCommand(chrome.runtime.id);
  $('acp-copy').addEventListener('click', () => navigator.clipboard.writeText($('acp-install').textContent));
  $('asr-install').textContent = devInstallCommand(chrome.runtime.id, { transcription: true });
  $('asr-copy').addEventListener('click', () => navigator.clipboard.writeText($('asr-install').textContent));
  // Version distribuée : les outils de Mia s'installent par l'installateur macOS / Windows / Linux, pas par le script.
  const installer = toolsInstaller();
  if (installer) {
    const link = (text) => Object.assign(document.createElement('a'), { href: installer, target: '_blank', rel: 'noopener', textContent: text });
    $('acp-install-intro').textContent = "Chrome ne peut pas lancer un programme local sans les outils de Mia. À installer une fois : ils ajoutent aussi Node.js et la CLI Copilot s'ils manquent.";
    $('acp-install-row').replaceChildren(link('Télécharger les outils de Mia ↗'));
    $('asr-install-intro').textContent = "À installer une fois avec les outils de Mia : lancez l'installateur et acceptez la transcription locale (environ 1 Go). Déjà installés : relancez-le.";
    $('asr-install-row').replaceChildren(link('Télécharger les outils de Mia ↗'));
  }
  paintChatColor();
  renderPeople();
  chrome.storage.onChanged.addListener((c) => { if (c.voices || c.recSettings) renderPeople(); });
  // Participants des réunions : rangés dans recSettings, comme l'enregistreur 🎙 qui les relit.
  const recFields = [['rec-user-name', 'userName', ''], ['rec-first-names', 'firstNames', true], ['rec-keep-audio', 'keepAudioDays', 7]];
  const recStored = async () => (await chrome.storage.local.get('recSettings')).recSettings || {};
  const paintRec = async () => {
    const rec = await recStored();
    for (const [id, key, def] of recFields) {
      const v = rec[key] ?? def;
      if (typeof def === 'boolean') $(id).checked = v; else if (document.activeElement !== $(id)) $(id).value = v;
    }
    $('voices-mode').value = settingValue(await loadAll(), findSetting('voices'));
  };
  await paintRec();
  for (const [id, key] of recFields) $(id).addEventListener('change', async (e) => {
    const t = e.target;
    const value = t.type === 'checkbox' ? t.checked : t.type === 'number' ? Math.max(0, Number(t.value) || 0) : t.value.trim();
    await exclusive(async () => chrome.storage.local.set({ recSettings: { ...await recStored(), [key]: value } }));
  });
  $('voices-mode').addEventListener('change', async (e) => { settings = await saveAll(findSetting('voices').patch(e.target.value)); });
  chrome.storage.onChanged.addListener((c) => { if (c.recSettings || c.settings) paintRec(); });
  chrome.storage.onChanged.addListener((c) => { if (c.recSettings || c.settings) renderChanged(); });
  await renderChanged();
  settings = await ensureCombos();
  combosUi.refresh(settings);
  paintDictationCombo();
  showAsrEngine();
  $('m365-redirect').textContent = m365RedirectUri();
  paintLabs();
  await Promise.all([refreshM365(), refreshSync(), refreshGithubSync(), renderMemories(), renderSkills()]);
  // Lien « Modifier » de la fiche d'un skill (panneau) : #memory/skill=<id> ouvre son éditeur.
  const asked = /(?:^|\/)skill=([\w-]+)$/.exec(decodeURIComponent(location.hash.slice(1)))?.[1];
  if (asked) {
    const mine = (await getCustomSkills()).find((x) => x.id === asked);
    const builtin = BUILTIN_SKILLS.find((b) => b.id === asked);
    if (mine || builtin) editSkill(mine ? 'custom' : 'builtin', mine || builtin);
  }
  // Ancien dépôt de skills : devient un catalogue, ses skills des skills perso.
  migrateSkillsRepo(settings).then(async (r) => {
    if (!r) return;
    settings = await getSettings();
    $('catalog-result').textContent = `✓ Votre dépôt de skills est devenu ${r.catalog ? `le catalogue « ${r.catalog.name} »` : 'des skills perso'} : ${r.installed.length} skill(s) installé(s).`;
    renderSkills();
  }, () => {});
})();


// ---------- Onglets de réglages ----------
(() => {
  const tabs = document.getElementById('toptabs');
  if (!tabs) return;
  const panes = [...document.querySelectorAll('.tabpane')];
  const search = initSettingsSearch({ input: $('settings-search'), empty: $('settings-search-empty'), tabs, panes: panes.filter((p) => p.dataset.tab !== 'changed') });
  const show = (name) => {
    document.body.dataset.pane = name;
    panes.forEach((p) => p.classList.toggle('on', p.dataset.tab === name));
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    if (tabs.querySelector(`[data-tab="${name}"]`)) try { localStorage.setItem('mia-settings-tab', name); } catch { /* localStorage indisponible */ }
  };
  tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.tab); });
  // Lien depuis une autre page : #onglet (#transcription), ou #onglet/élément pour y descendre (#services/apps).
  const [fromLink, target] = location.hash.slice(1).split('/');
  let saved = fromLink || null;
  if (!saved) try { saved = localStorage.getItem('mia-settings-tab'); } catch { /* ignore */ }
  // L'élément visé décide de l'onglet : un lien d'avant un déplacement mène toujours au bon endroit.
  const paneOf = (id) => id && document.getElementById(id)?.closest('.tabpane')?.dataset.tab;
  show(paneOf(target) || (panes.some((p) => p.dataset.tab === saved) ? saved : 'model'));
  openSetting = (id) => { show(paneOf(id)); document.getElementById(id)?.closest('.svc, label, .pills')?.scrollIntoView({ block: 'center' }); };
  $('changed-open').addEventListener('click', () => { search.reset(); show('changed'); });
  $('more-open').addEventListener('click', () => show('more'));
  if (target && !target.startsWith('skill=')) requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: 'center' }));
})();

addRevealButtons(); // avant les ⓘ : ils se placent avant le champ (.secret-field)

// ---------- Explications repliées derrière une icône ⓘ ----------
// Dossiers propres à cet ordinateur (LOCAL_PATHS de lib/sync.js, lib/selfimprove.js) : dit à côté de leur nom.
for (const b of document.querySelectorAll('.badge.local-only')) {
  b.title = 'Ce dossier ne vaut que pour cet ordinateur : il n’est ni envoyé aux autres, ni remplacé par le leur.';
  b.append(icon('laptop'), 'Local, non synchronisé');
}

// Les textes d'aide (.hint) sont masqués ; un clic sur ⓘ, à côté du titre ou du libellé concerné, les affiche.
// Restent visibles : messages dynamiques (avec id), avertissements, liens d'action seuls, aides marquées
// .keep, et celles d'un bloc déjà replié (<details>). Les aides des blocs masqués au chargement (détails d'une
// case à cocher) sont repliées aussi : leur ⓘ apparaît avec le bloc.
(() => {
  const INFO = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.1"/></svg>';
  const isTip = (h) => !h.id && !h.matches('.warn, .keep') && h.parentElement.tagName !== 'DETAILS'
    && [...h.childNodes].some((n) => n.nodeName !== 'A' && n.textContent.replace(/[\s·]/g, ''));
  const tips = [...document.querySelectorAll('.hint')].filter(isTip);
  const groups = new Map(); // ancre → aides qu'elle affiche
  const add = (anchor, h) => { if (!groups.has(anchor)) groups.set(anchor, []); groups.get(anchor).push(h); };
  for (const h of tips) {
    if (h.tagName === 'SPAN' && h.closest('label')) { add(h.closest('label'), h); continue; }
    // Bloc : on remonte les aides voisines jusqu'au titre ou au libellé qui les précède.
    let prev = h.previousElementSibling;
    while (prev && tips.includes(prev)) prev = prev.previousElementSibling;
    add(prev && prev.matches('h2, h3, h4, label') ? prev : h, h);
  }
  for (const [anchor, hints] of groups) {
    const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'info', innerHTML: INFO, title: 'Plus d’informations' });
    btn.setAttribute('aria-label', 'Plus d’informations');
    btn.setAttribute('aria-expanded', 'false');
    hints.forEach((h) => h.classList.add('tip-off'));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      hints.forEach((h) => h.classList.toggle('tip-off', !open));
    });
    if (anchor.matches('h2, h3, h4')) anchor.append(btn);
    else if (anchor.matches('label.check')) {
      // Case à cocher : libellé et ⓘ ensemble (le ⓘ ne part pas seul à la ligne), l'aide ouverte sur sa ligne dessous.
      const text = document.createElement('span');
      text.className = 'check-text';
      text.append(...[...anchor.childNodes].filter((n) => !(n.nodeType === 1 && (n.matches('input, .hint')))), btn);
      anchor.insertBefore(text, anchor.querySelector(':scope > .hint'));
    } else if (anchor.tagName === 'LABEL') {
      // Juste après le libellé, avant le champ (ou en fin de ligne pour une case à cocher).
      const field = [...anchor.children].find((c) => c.matches('input:not([type=checkbox]):not([type=radio]), select, textarea, .row, .secret-field, .hint'));
      anchor.insertBefore(btn, field || null);
    } else {
      // Aide sans titre ni libellé au-dessus : un lien « En savoir plus » à sa place.
      btn.insertAdjacentText('beforeend', ' En savoir plus');
      btn.classList.add('more');
      anchor.before(btn);
    }
  }
})();
