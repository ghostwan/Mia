// Réglages allégés : fonctions toujours actives, réglages réunis déduits des anciens, « Modifiés par moi ».
import assert from 'node:assert';
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => Object.fromEntries([].concat(k ?? Object.keys(store)).filter((x) => x in store).map((x) => [x, structuredClone(store[x])])),
  set: async (o) => { Object.assign(store, structuredClone(o)); },
}, onChanged: { addListener() {} } }, runtime: { id: 'x', getURL: (x) => x, getManifest: () => ({ version: '1' }) } };
const { getSettings, saveSettings, withSimple, TRIAL, DEFAULT_SETTINGS } = await import('../../lib/storage.js');
const { changedSettings, resetSetting, loadAll, findSetting, settingsTools } = await import('../../lib/settingstool.js');
const read = async (settings) => { if (settings) store.settings = settings; else delete store.settings; return getSettings(); };

// Installation neuve : rien de technique, rien à l'essai, et rien d'écrit à la lecture.
let s = await read();
assert.deepStrictEqual([s.details, s.msBackground, s.experimental.trial, s.favorites.guess], ['none', true, false, false]);
assert.ok(TRIAL.every((k) => s.experimental[k] === false));
assert.deepStrictEqual(store, {}, 'aucune écriture à la lecture');
assert.deepStrictEqual(changedSettings(await loadAll()), [], 'rien de modifié');

// Fonctions sans interrupteur : un ancien refus enregistré est ignoré.
s = await read({ visuals: false, liveTables: false, choices: false, drafts: false, quoteBar: false, favorites: { remove: false, confirmRemove: false }, dashboard: { week: false }, experimental: { meetingKit: false }, transcription: { lexicon: { enabled: false, entries: [{ term: 'ZHA', variants: ['ZH'] }] } } });
assert.ok(s.visuals && s.liveTables && s.choices && s.drafts && s.quoteBar && s.favorites.remove && s.favorites.confirmRemove && s.dashboard.week && s.experimental.meetingKit && s.transcription.lexicon.enabled);
assert.strictEqual(s.transcription.lexicon.entries.length, 1, 'lexique gardé');

// À l'essai : activé chez qui se servait déjà de l'une d'elles, puis tout suit l'interrupteur.
s = await read({ experimental: { docs: true } });
assert.ok(s.experimental.trial && TRIAL.every((k) => s.experimental[k]));
s = await saveSettings({ experimental: { trial: false } });
assert.ok(TRIAL.every((k) => !s.experimental[k]) && TRIAL.every((k) => !store.settings.experimental[k]), 'coupé partout, enregistré compris');
assert.strictEqual((await getSettings()).experimental.trial, false);

// Détails techniques : le niveau se déduit des anciennes cases.
for (const [old, want] of [[{ replyTime: true }, 'usage'], [{ usage: { meter: true } }, 'usage'], [{ showDetails: true }, 'all'], [{ experimental: { requestView: true } }, 'all'], [{ userName: 'Camille' }, 'none']]) assert.strictEqual((await read(old)).details, want, JSON.stringify(old));
s = await saveSettings({ details: 'usage' });
assert.deepStrictEqual([s.replyTime, s.replyTokens, s.usage.meter, s.showDetails, s.experimental.requestView], [true, true, true, false, false]);

// Teams et Outlook en arrière-plan : actif, calendrier compris, sauf si la to-do ou les fiches étaient coupées.
s = await read({ dashboard: { openCalendar: false } });
assert.deepStrictEqual([s.msBackground, s.todoTabs, s.dashboard.openCalendar, s.dashboard.openTeams], [true, true, true, true]);
for (const old of [{ todoTabs: false }, { dashboard: { openTeams: false } }]) { s = await read(old); assert.deepStrictEqual([s.msBackground, s.todoTabs, s.dashboard.openCalendar, s.dashboard.openTeams], [false, false, false, false]); }

// Défaut changé (actif) : un refus enregistré est gardé.
assert.strictEqual((await read({ experimental: { focusTimer: false, mcpSuggest: false, teamsDiscuss: false } })).experimental.focusTimer, false);
assert.strictEqual((await read({ userName: 'Camille' })).experimental.focusTimer, true);
// Suivi Teams actif par défaut : il n'allume pas Outlook et Teams chez qui ne s'en sert pas.
assert.strictEqual((await read({ features: { todo: false, services: false }, dashboard: { source: 'google' } })).services.m365.enabled, false);
assert.strictEqual((await read({ features: { todo: false, services: false } })).services.m365.enabled, false);

// Synchronisation : de vieux réglages complétés par les valeurs par défaut gardent leurs choix.
const old = { showDetails: true, todoTabs: false, favorites: { auto: true } };
s = withSimple({ ...DEFAULT_SETTINGS, ...old }, old);
assert.deepStrictEqual([s.details, s.msBackground, s.favorites.guess], ['all', false, true]);

// Repères de l'en-tête : le premier choisi s'affiche seul ; le dernier retiré éteint tout.
await read({ features: { todo: false, services: false }, services: { m365: { session: true } } });
const T = settingsTools((name, description, parameters) => ({ name, description, parameters }));
await T.settings_set.run({ setting: 'headInfo.week', enabled: true });
assert.deepStrictEqual({ ...(await getSettings()).headInfo, teams: undefined }, { on: true, time: false, date: false, week: true, sprint: false, goal: false, teams: undefined });
await T.settings_set.run({ setting: 'headInfo.week', enabled: false });
assert.strictEqual((await getSettings()).headInfo.on, false);

// Réglages de l'enregistreur (recSettings), depuis le chat.
store.recSettings = { keepAudioDays: 3 };
await T.settings_set.run({ setting: 'rec.firstNames', enabled: false });
await T.settings_set.run({ setting: 'voices', value: 'participants' });
assert.deepStrictEqual(store.recSettings, { keepAudioDays: 3, firstNames: false, voicesAll: false });

// « Modifiés par moi » : les écarts au défaut, et « Rétablir ».
await saveSettings({ selectionBubble: false, copilotCli: { allowAll: true } });
let changed = changedSettings(await loadAll());
assert.deepStrictEqual(changed.map((c) => c.s.key).sort(), ['copilotCli.allowAll', 'rec.firstNames', 'selectionBubble', 'voices']);
assert.deepStrictEqual(changed.filter((c) => c.s.key === 'selectionBubble').map((c) => [c.now, c.before]), [['désactivé', 'activé']]);
for (const c of changed) await resetSetting(c.s);
assert.deepStrictEqual(changedSettings(await loadAll()), []);
assert.ok(findSetting('experimental.trial') && !findSetting('experimental.docs'));

// ⌘ / Ctrl + Entrée : absent des anciens réglages = envoyer à Mia ; l'adresse libre ne se change pas depuis le chat.
{
  const { ctrlEnterTo, ctrlEnterUrl, searchTemplate } = await import('../../lib/favorites.js');
  assert.strictEqual(ctrlEnterTo(await read({ userName: 'Camille' })), 'mia');
  const go = (to, url = '') => ({ ctrlEnter: { to, url } });
  assert.strictEqual(ctrlEnterUrl('météo & vent', go('google')), 'https://www.google.com/search?q=m%C3%A9t%C3%A9o%20%26%20vent');
  assert.strictEqual(ctrlEnterTo(go('chrome')), 'chrome'); assert.strictEqual(ctrlEnterUrl('a', go('chrome')), '', 'moteur de Chrome : par son API');
  assert.strictEqual(ctrlEnterUrl('$& b', go('custom', 'wiki.test/s?q=%s&l=fr')), 'https://wiki.test/s?q=%24%26%20b&l=fr');
  for (const bad of ['', 'https://wiki.test/', 'https://%s.test/', 'https://%s/x', 'javascript://x/%s', 'pas une adresse %s']) {
    assert.strictEqual(searchTemplate(bad), '', bad); assert.strictEqual(ctrlEnterTo(go('custom', bad)), 'mia', bad);
  }
  assert.strictEqual(ctrlEnterTo(go('inconnu')), 'mia');
  const { settings_set: set } = settingsTools((name) => name);
  await read();
  assert.match(await set.run({ setting: 'ctrlEnter.to', value: 'google' }), /Chercher avec Google/);
  assert.match(await set.run({ setting: 'ctrlEnter.to', value: 'custom' }), /manque encore l’adresse/);
  await assert.rejects(set.check({ setting: 'ctrlEnter.url', value: 'https://x.test/%s' }), /ne se change pas depuis le chat/);
  await saveSettings({ ctrlEnter: { url: 'https://x.test/%s' } });
  assert.deepStrictEqual(changedSettings(await loadAll()).map((c) => c.s.key), ['ctrlEnter.to', 'ctrlEnter.url']);
  for (const k of changedSettings(await loadAll())) await resetSetting(k.s);
  assert.deepStrictEqual((await getSettings()).ctrlEnter, { to: 'mia', url: '' });
}
// Portail d'extension du budget Copilot : absent des anciens réglages, à la main seulement, crédits du forfait sous 1 000.
{
  const { extensionPortal, extensionUrl } = await import('../../lib/usage.js');
  assert.strictEqual((await read({ usage: { copilotAllowance: 500 } })).usage.extensionUrl, '');
  assert.strictEqual(extensionPortal('portail.test'), 'https://portail.test/');
  for (const bad of ['', 'http://portail.test/', 'javascript:alert(1)', 'javascript://x/', 'pas une adresse']) assert.strictEqual(extensionPortal(bad), '', bad);
  const s = { provider: 'copilot-cli', copilotCli: { engine: 'copilot' }, usage: { extensionUrl: 'portail.test' } };
  const q = (left) => ({ used: 90000 - left, limit: 90000, plan: 'business' });
  assert.strictEqual(extensionUrl(s, q(999)), 'https://portail.test/');
  assert.strictEqual(extensionUrl(s, q(-20)), 'https://portail.test/', 'budget dépassé');
  assert.strictEqual(extensionUrl(s, q(1000)), '');
  assert.strictEqual(extensionUrl(s, { used: 210, limit: 300 }), '', 'requêtes premium, pas des crédits');
  assert.strictEqual(extensionUrl(s, { error: 'x' }), ''); assert.strictEqual(extensionUrl(s, null), '');
  assert.strictEqual(extensionUrl({ ...s, usage: {} }, q(10)), '');
  assert.strictEqual(extensionUrl({ ...s, copilotCli: { engine: 'claude' } }, q(10)), ''); assert.strictEqual(extensionUrl({ ...s, provider: 'anthropic' }, q(10)), '');
  const { settings_set: set } = settingsTools((name) => name);
  await assert.rejects(set.check({ setting: 'usage.extensionUrl', value: 'https://x.test/' }), /ne se change pas depuis le chat/);
}
console.log('settings-simple : OK');
