// Réglages → Fonctions & services : une carte par service, réglages masqués tant qu'il est désactivé, migration des
// réglages d'avant les interrupteurs. Fonctions expérimentales réparties (tableau de bord, favoris) : désactivées par
// défaut, réglages du tableau de bord, liste des favoris.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, verify, waitFor } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('labs'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1000, height: 1100 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ favorites: [{ id: 'f1', title: 'Grafana', url: 'https://grafana.exemple.test/', addedAt: 1, opens: 3, lastOpened: 1 }] }));
  const errors = [];
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message)); o.on('dialog', (d) => d.accept('Grafana prod'));
  // Favoris de Chrome simulés (l'autorisation facultative ne peut pas être accordée en test).
  await o.addInitScript(() => {
    chrome.permissions.request = async () => true;
    chrome.bookmarks = { getTree: async () => [{ id: '0', children: [
      { id: '1', title: 'Barre de favoris', children: [{ id: '20', title: 'Pro', children: [{ id: '22', title: 'Équipe', children: [] }] }] },
      { id: '2', title: 'Autres favoris', children: [] }] }] };
  });
  await o.goto(`chrome-extension://${ID}/options/options.html`);
  await o.click('button[data-tab="services"]');
  const svcs = ['jira', 'confluence', 'm365', 'gitlab', 'bigquery', 'datadog'];
  const off = await o.evaluate((l) => l.every((n) => !document.getElementById(`svc-${n}`).checked), svcs);
  verify('services désactivés par défaut:', off, '| réglages masqués', await o.isHidden('#jira-url') && await o.isHidden('#m365-connect') && await o.isHidden('#dd-site'), '| plus d\'onglet Expérimental', !(await o.$('button[data-tab="labs"]')));
  await o.check('#svc-jira');
  await o.waitForSelector('#jira-url', { state: 'visible' });
  let st = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;
  verify('   Jira activé: réglages affichés, enregistré', st.services.jira.enabled === true, '| Tempo masqué', await o.isHidden('#tempo-detail'), '| Confluence toujours masqué', await o.isHidden('#confluence-url'));
  await o.screenshot({ path: shot('settings-services.png'), fullPage: true });
  await o.uncheck('#svc-jira');
  await o.waitForSelector('#jira-url', { state: 'hidden' });
  verify('désactivées par défaut:', !(await o.isChecked('#exp-dashboard')) && !(await o.isChecked('#exp-favorites')), '| détails masqués', await o.isHidden('#dashboard-detail') && await o.isHidden('#favorites-detail'));
  await o.check('#exp-dashboard');
  await o.waitForSelector('#dashboard-detail', { state: 'visible' });
  verify('tableau de bord: valeurs par défaut', await o.inputValue('#dash-lead') === '15' && await o.inputValue('#dash-min') === '1');
  verify('   agenda automatique, ouverture et notification cochées:', await o.inputValue('#dash-source') === 'auto' && await o.isChecked('#dash-open') && await o.isChecked('#dash-notify'), '| semaine cochée', await o.isChecked('#dash-week'));
  await o.selectOption('#dash-source', 'google'); await o.uncheck('#dash-open'); await o.uncheck('#dash-week');
  await o.fill('#dash-lead', '10'); await o.press('#dash-lead', 'Tab');
  await o.fill('#dash-skip', 'déjeuner, 1:1 perso'); await o.press('#dash-skip', 'Tab');
  await o.waitForTimeout(300);
  let s = (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings;
  verify('   enregistré:', s.experimental.dashboard === true && s.dashboard.lead === 10 && s.dashboard.skip === 'déjeuner, 1:1 perso', '| Google, sans ouverture auto', s.dashboard.source === 'google' && s.dashboard.autoOpen === false && s.dashboard.notify === true, '| semaine décochée', s.dashboard.week === false);
  const alarm = await sw.evaluate(async () => { for (let i = 0; i < 20; i++) { const a = await chrome.alarms.get('mia-dashboard'); if (a) return a.periodInMinutes; await new Promise((r) => setTimeout(r, 100)); } return null; });
  verify('   vérification toutes les 5 min programmée:', alarm === 5);

  // Bouton agenda dans l'en-tête du chat, seulement quand le tableau de bord est activé.
  const panel = await ctx.newPage(); panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${ID}/sidepanel/sidepanel.html`); await panel.waitForSelector('#btn-dash:not([hidden])', { timeout: 3000 }).catch(() => {});
  verify('   bouton tableau de bord dans le chat:', await panel.isVisible('#btn-dash'));
  await o.bringToFront();
  await o.click('button[data-tab="perso"]');
  await o.check('#exp-favorites');
  await o.waitForSelector('#favorites li');
  verify('sources par défaut: Mia et Google cochés', await o.isChecked('#fav-mia') && await o.isChecked('#fav-google') && !(await o.isChecked('#fav-chrome')) && !(await o.isChecked('#fav-history')));
  await o.uncheck('#fav-google');
  await waitFor(sw, async () => (await chrome.storage.local.get('settings')).settings.favorites.google === false);
  verify('   Google décoché enregistré', (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.favorites.google)) === false);
  verify('   dossiers de Chrome masqués tant que l\'option est décochée', await o.isHidden('#fav-chrome-folders'));
  await o.check('#fav-chrome');
  await o.waitForSelector('#fav-chrome-folders', { state: 'visible' });
  const options = await o.$$eval('#fav-chrome-add option', (l) => l.map((x) => x.textContent));
  verify('   tous les dossiers par défaut, menu avec chemins', (await o.textContent('#fav-chrome-folder-list')) === 'Tous' && options.length === 5 && options.includes('Barre de favoris › Pro › Équipe'));
  await o.selectOption('#fav-chrome-add', { label: 'Barre de favoris › Pro' });
  await o.waitForSelector('#fav-chrome-folder-list .fav-chip button');
  const chosen = (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.favorites.chromeFolders));
  const left = await o.$$eval('#fav-chrome-add option', (l) => l.map((x) => x.textContent));
  verify('   dossier Pro choisi, sous-dossier retiré du menu', JSON.stringify(chosen) === '["1/Pro"]' && (await o.textContent('#fav-chrome-folder-list')) === 'Pro' && left.length === 3 && !left.some((t) => t.includes('Équipe')));
  await o.screenshot({ path: shot('settings-fav-folders.png'), fullPage: true });
  await o.click('#fav-chrome-folder-list .fav-chip button');
  await o.waitForFunction(() => document.getElementById('fav-chrome-folder-list').textContent === 'Tous');
  verify('   retiré: tous les dossiers', (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.favorites.chromeFolders)).length === 0);
  verify('favoris listés:', (await o.textContent('#favorites')).includes('Grafana') && (await o.textContent('#favorites')).includes('ouvert 3 fois'));
  await o.click('#favorites li button:has-text("Renommer")');
  await o.waitForFunction(() => document.getElementById('favorites').textContent.includes('Grafana prod'));
  await o.screenshot({ path: shot('settings-labs.png'), fullPage: true });
  await o.click('#favorites li button:has-text("Supprimer")');
  await o.waitForFunction(() => /Aucun favori/.test(document.getElementById('favorites').textContent));
  verify('   renommé puis supprimé:', (await sw.evaluate(async () => (await chrome.storage.local.get('favorites')).favorites.length)) === 0);
  await o.click('button[data-tab="services"]');
  await o.uncheck('#exp-dashboard');
  const cleared = await sw.evaluate(async () => { for (let i = 0; i < 20; i++) { if (!(await chrome.alarms.get('mia-dashboard'))) return true; await new Promise((r) => setTimeout(r, 100)); } return false; });
  await panel.waitForSelector('#btn-dash', { state: 'hidden', timeout: 3000 }).catch(() => {});
  verify('désactivé: vérification arrêtée', cleared, '| bouton du chat masqué', await panel.isHidden('#btn-dash'));

  // Réglages d'avant les interrupteurs : un service configuré reste actif si les services de travail l'étaient,
  // calculé à la lecture sans rien écrire .
  const legacy = async (services) => o.evaluate(async (work) => {
    const old = { features: { sprint: false, todo: false, services: work }, services: { jira: { baseUrl: 'https://jira.exemple.test' } } };
    await chrome.storage.local.set({ settings: old });
    const { getSettings, serviceOn, feature } = await import('/lib/storage.js');
    const { getToolkit } = await import('/lib/tools.js');
    const s = await getSettings(); const k = await getToolkit(s);
    const stored = (await chrome.storage.local.get('settings')).settings;
    return { jira: serviceOn(s, 'jira'), confluence: serviceOn(s, 'confluence'), m365: serviceOn(s, 'm365'), work: feature(s, 'services'),
      jiraTool: k.names.includes('jira_search'), untouched: !stored.services.jira.enabled && !('enabled' in (stored.services.m365 || {})) };
  }, services);
  let m = await legacy(true);
  verify('migration (services activés): Jira et Outlook/Teams actifs', m.jira && m.m365 && m.work && m.jiraTool, '| Confluence non configuré inactif', !m.confluence, '| rien écrit', m.untouched);
  m = await legacy(false);
  verify('migration (services désactivés): Jira inactif', !m.jira && !m.m365 && !m.work && !m.jiraTool);
  verify('aucune erreur de page', !errors.length, errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
