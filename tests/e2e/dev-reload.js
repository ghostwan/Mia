// Mode développement : menu « Recharger Mia » sur l'icône et badge « MAJ » quand le manifest.json du dossier
// annonce une autre version (après un git pull). Mia est chargée depuis une copie du dépôt, modifiée en cours de test.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { EXT, tmp } = require('../lib');
(async () => {
  const copy = tmp('dev-reload-ext');
  const skip = new Set(['.git', 'tests', 'native', 'mia-lite', 'release', 'dist', 'node_modules']);
  fs.cpSync(EXT, copy, { recursive: true, filter: (src) => !skip.has(path.basename(src)) || path.dirname(src) !== EXT });
  const ctx = await chromium.launchPersistentContext(tmp('dev-reload'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const running = await sw.evaluate(() => chrome.runtime.getManifest().version);
  console.log('mode développement:', await sw.evaluate(() => chrome.management.getSelf().then((s) => s.installType)) === 'development');
  // Le menu existe : en recréer un du même identifiant échoue.
  const dup = await sw.evaluate(() => new Promise((r) => setTimeout(() => chrome.contextMenus.create({ id: 'mia-reload', title: 'x', contexts: ['action'] }, () => r(chrome.runtime.lastError?.message || '')), 500)));
  console.log('menu « Recharger Mia » présent:', /duplicate/i.test(dup));
  let st = await sw.evaluate(() => checkDiskVersion());
  console.log('même version: pas de badge', st.stale === false && await sw.evaluate(() => chrome.action.getBadgeText({})) === '');

  // git pull simulé : nouvelle version sur le disque.
  const mf = path.join(copy, 'manifest.json');
  const next = running.replace(/\d+$/, (n) => String(+n + 1));
  fs.writeFileSync(mf, fs.readFileSync(mf, 'utf8').replace(`"version": "${running}"`, `"version": "${next}"`));
  st = await sw.evaluate(() => checkDiskVersion());
  console.log('nouvelle version lue sur le disque:', st.disk === next && st.stale === true);
  console.log('   badge MAJ:', await sw.evaluate(() => chrome.action.getBadgeText({})) === 'MAJ', '| info-bulle:', (await sw.evaluate(() => chrome.action.getTitle({}))).includes(`Version ${next}`));

  // Le rechargement lui-même (chrome.runtime.reload) ne se teste pas ici : l'extension ne revient pas dans le
  // Chromium de Playwright. Il est à vérifier en réel (PASSATION.md).
  await ctx.close();

  // Zip publié (même identifiant, DEV_COPY à false par release/build.sh) : chargé lui aussi non empaqueté, mais sans menu ni badge.
  const cfg = path.join(copy, 'lib', 'config.js');
  fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace('export const DEV_COPY = true;', 'export const DEV_COPY = false;'));
  const rel = await chromium.launchPersistentContext(tmp('dev-reload-rel'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`] });
  let [rsw] = rel.serviceWorkers(); if (!rsw) rsw = await rel.waitForEvent('serviceworker');
  const relDup = await rsw.evaluate(() => new Promise((r) => setTimeout(() => chrome.contextMenus.create({ id: 'mia-reload', title: 'x', contexts: ['action'] }, () => r(chrome.runtime.lastError?.message || '')), 500)));
  console.log('zip publié: pas de menu', !/duplicate/i.test(relDup), '| pas de vérification', await rsw.evaluate(() => checkDiskVersion()) === null);
  await rel.close();
  fs.rmSync(copy, { recursive: true, force: true });
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
