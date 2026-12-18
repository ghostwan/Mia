// Nouvel onglet : Mia s'ouvre en pleine page (chat global) ; réglage décoché → page Nouvel onglet de Chrome.
// Raccourci « Mia en pleine page » déclaré.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot } = require('../lib');
(async () => {
  const ctx = await chromium.launchPersistentContext(tmp('newtab'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };
  const errors = [];
  let p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto('chrome://newtab').catch(() => {});
  await p.waitForURL(`chrome-extension://${ID}/sidepanel/sidepanel.html`, { timeout: 10000 });
  await p.waitForFunction(() => document.body.classList.contains('full'));
  check('nouvel onglet → Mia en pleine page :', p.url().endsWith('/sidepanel/sidepanel.html'));
  await p.screenshot({ path: shot('newtab-mia.png') });
  const cmd = await sw.evaluate(async () => (await chrome.commands.getAll()).find((c) => c.name === 'open-full'));
  // Panneau par onglet : fermé par défaut, ouvert au clic sur l'icône, retrouvé en revenant sur l'onglet.
  const panel = await sw.evaluate(async () => {
    const wait = () => new Promise((r) => setTimeout(r, 400));
    const opt = async (tabId) => (await chrome.sidePanel.getOptions({ tabId })).enabled !== false;
    // Headless n'affiche pas de panneau : on simule sa réponse pour ne pas basculer en fenêtre compagne.
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = (m, ...rest) => (m?.type === 'mia:panel?' ? Promise.resolve({ panel: true }) : send.call(chrome.runtime, m, ...rest));
    const a = await chrome.tabs.create({ url: 'about:blank' }); await wait();
    const r = { closed: await opt(a.id), global: (await chrome.sidePanel.getOptions({})).enabled };
    chrome.action.onClicked.dispatch(a); await wait();
    r.opened = await opt(a.id);
    const nt = await chrome.tabs.create({ url: 'chrome://newtab/' }); await wait();
    r.newTab = await opt(nt.id);
    await chrome.tabs.update(a.id, { active: true }); await wait();
    r.back = await opt(a.id);
    await chrome.tabs.update(nt.id, { active: true }); await wait();
    r.backNew = await opt(nt.id);
    await chrome.tabs.update(a.id, { active: true }); await wait();
    r.path = (await chrome.sidePanel.getOptions({ tabId: a.id })).path;
    chrome.action.onClicked.dispatch(a); await wait();
    r.toggled = (await chrome.storage.session.get('panelTabs')).panelTabs.includes(a.id);
    await chrome.tabs.remove([a.id, nt.id]);
    chrome.runtime.sendMessage = send;
    return r;
  });
  check('panneau global (manifeste) coupé :', panel.global === false);
  check('panneau fermé par défaut sur un onglet :', panel.closed === false);
  check("panneau ouvert au clic sur l'icône :", panel.opened === true);
  check('panneau fermé sur un nouvel onglet :', panel.newTab === false);
  check("retour sur l'onglet où il était ouvert → panneau :", panel.back === true);
  check("retour sur l'onglet où il était fermé → pas de panneau :", panel.backNew === false);
  check('panneau propre à l\'onglet (chemin ?tab=) :', /\?tab=\d+$/.test(String(panel.path)));
  check('second appui (raccourci ⌘E) → panneau refermé sur cet onglet :', panel.toggled === false);
  check(`raccourci « Mia en pleine page » déclaré (${cmd?.shortcut || 'non attribué'}) :`, !!cmd);

  // Réglage décoché depuis la page des réglages.
  const o = await ctx.newPage(); o.on('pageerror', (e) => errors.push(e.message));
  await o.goto(`chrome-extension://${ID}/options/options.html`);
  await o.waitForSelector('#newtab', { state: 'attached' });
  check('case cochée par défaut :', await o.isChecked('#newtab'));
  await o.evaluate(() => { const c = document.getElementById('newtab'); c.checked = false; c.dispatchEvent(new Event('change')); });
  await o.waitForTimeout(300);
  check('réglage enregistré :', (await sw.evaluate(() => chrome.storage.local.get('settings'))).settings.newTab === false);
  p = await ctx.newPage();
  await p.goto('chrome://newtab').catch(() => {});
  await p.waitForURL((u) => !u.href.startsWith('chrome-extension://'), { timeout: 10000 }).catch(() => {});
  check(`réglage décoché → page Nouvel onglet de Chrome (${p.url()}) :`, p.url().startsWith('chrome://new-tab-page') || p.url().startsWith('chrome-search://'));
  check('erreurs de page :', errors.length === 0 || errors);
  await ctx.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
