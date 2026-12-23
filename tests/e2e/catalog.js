// Catalogues partagés : ajout d'un catalogue (dépôt git local) dans les réglages, catalogue (installer un skill,
// une page), nouvelle version avec changelog et mise à jour, modification des deux côtés fusionnée avec Mia (faux
// modèle), partage d'un skill (branche poussée), données sensibles bloquantes, outils du chat, désactivation.
const { chromium } = require('playwright');
const { EXT, ID, tmp, shot, waitFor } = require('../lib');
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const fails = [];
const check = (label, ok) => { console.log(`${label}:`, !!ok); if (!ok) fails.push(label); };
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();
const ident = ['-c', 'user.name=Alice', '-c', 'user.email=alice@exemple.test'];

// Faux modèle : fusion (balises <ma_version>) et résumé de changelog.
const asked = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'mock' }] })); return; }
    const j = JSON.parse(body || '{}');
    const all = (j.messages || []).map((m) => (typeof m.content === 'string' ? m.content : (m.content || []).map((x) => x.text || '').join(''))).join('\n');
    asked.push(all);
    const reply = /<ma_version>/.test(all) ? 'Résume en 3 puces.\nAjoute les tickets bloqués.\nTermine par les absences du jour.' : '- Résumé automatique des changements';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const root = tmp('catalog');
  const home = path.join(root, 'home'); fs.mkdirSync(home);
  const remote = path.join(root, 'equipe.git');
  sh(root, 'init', '-q', '--bare', '-b', 'main', remote);
  const seed = path.join(root, 'seed');
  sh(root, 'clone', '-q', remote, seed);
  const put = (p, t) => { fs.mkdirSync(path.dirname(path.join(seed, p)), { recursive: true }); fs.writeFileSync(path.join(seed, p), t); };
  const commit = (msg) => { sh(seed, 'add', '-A'); sh(seed, ...ident, 'commit', '-qm', msg); sh(seed, 'push', '-q', 'origin', 'main'); };
  const skillMd = (ver, body) => `---\nname: "Standup"\ndescription: "Point du matin"\nmia-version: "${ver}"\nmia-roles: "PM"\nmia-tags: "réunions"\n---\n\n${body}\n`;
  put('mia-catalog.json', JSON.stringify({ name: 'Équipe', roles: ['PM', 'Dev'], tags: ['réunions', 'Jira'] }));
  put('.github/skills/standup/SKILL.md', skillMd('1.2.0', 'Résume en 3 puces.'));
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  put('.github/skills/standup/README.md', '# Standup\n\nPrépare le **point du matin** en trois puces.\n');
  put('.github/skills/standup/screenshots/exemple.png', PNG);
  put('skills/revue/SKILL.md', '---\nname: "Revue"\ndescription: "Relire une PR"\nmia-roles: "Dev"\nmia-tags: "code"\n---\n\nRelis la PR.\n');
  put('pages/comparatif/page.json', JSON.stringify({ title: 'Comparatif', summary: 'Trois offres', recipe: 'Compare les offres ouvertes', roles: ['PM'] }));
  put('pages/comparatif/page.html', '<h1>COMPARATIF_PARTAGE</h1>');
  put('apps/suivi/app.json', JSON.stringify({ name: 'Suivi', description: 'Suivi d’équipe', static: true, version: '0.1.0' }));
  put('apps/suivi/index.html', '<h1>APP_SUIVI</h1>');
  commit('Catalogue initial');

  // Hôte natif réel, HOME temporaire (clones dans <HOME>/.mia/catalogues, sans identité git : repli « Utilisateur de Mia »).
  const profile = tmp('catalog-profile');
  const launcher = path.join(tmp('catalog-launcher'), 'launcher.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport HOME="${home}"\nexec "${process.execPath}" "${EXT}/native/mia-host.mjs"\n`, { mode: 0o755 });
  fs.mkdirSync(path.join(profile, 'NativeMessagingHosts'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'NativeMessagingHosts', 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`], viewport: { width: 1100, height: 900 } });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  await sw.evaluate((b) => chrome.storage.local.set({ settings: { provider: 'custom', custom: { baseUrl: `${b}/v1` }, model: { custom: 'mock' }, experimental: { apps: true } },
    customSkills: [{ id: 'retro', name: 'Rétro', description: 'Animer la rétro', prompt: 'Anime la rétrospective.' }] }), base);
  const errors = [];
  const store = (key) => sw.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k]), key);

  // Réglages : partage activé par défaut, ajout du catalogue.
  const opt = await ctx.newPage(); opt.on('pageerror', (e) => errors.push(e.message));
  opt.on('dialog', (d) => d.accept());
  await opt.goto(`chrome-extension://${ID}/options/options.html#memory`);
  await opt.waitForFunction(() => document.getElementById('catalog-open').href.includes('catalog.html'));
  check('partage activé par défaut', await opt.isChecked('#share-enabled'));
  await opt.fill('#catalog-name', 'Équipe');
  await opt.fill('#catalog-url', remote);
  await opt.click('#catalog-add');
  await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('catalog-result').textContent), null, { timeout: 30000 });
  console.log('  ', await opt.textContent('#catalog-result'));
  check('catalogue ajouté et lu (4 éléments)', /✓.*4 élément/.test(await opt.textContent('#catalog-result')));
  const cat = (await store('settings')).share.catalogs[0];
  check('catalogue dans les réglages (synchronisés), sans jeton', cat.id === 'equipe' && cat.url === remote && Object.keys(cat).every((k) => ['id', 'name', 'url', 'forge'].includes(k)));

  // Catalogue : filtre métier, installation d'un skill et d'une page.
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(`chrome-extension://${ID}/viewer/catalog.html`);
  await page.waitForSelector('.item');
  check('quatre éléments listés', (await page.$$('#items .item')).length === 4);
  check('filtre tags : ceux du catalogue et des éléments', (await page.$$eval('#tag-filter option', (o) => o.map((x) => x.value))).join('|') === '|code|Jira|réunions');
  await page.selectOption('#tag-filter', 'réunions');
  await page.waitForFunction(() => document.querySelectorAll('#items .item').length === 1);
  check('filtre tag « réunions » : seul le standup', (await page.textContent('#items')).includes('/standup'));
  await page.selectOption('#tag-filter', '');
  await page.click('.item:has-text("/revue") button.tag:has-text("code")');
  await page.waitForFunction(() => document.querySelectorAll('#items .item').length === 1);
  check('clic sur un tag : filtre sur ce tag', (await page.textContent('#items')).includes('/revue') && (await page.inputValue('#tag-filter')) === 'code');
  await page.click('.item:has-text("/revue") button.tag.on');
  await page.waitForFunction(() => document.querySelectorAll('#items .item').length === 4);
  await page.fill('#filter', 'reunions');
  await page.waitForFunction(() => document.querySelectorAll('#items .item').length === 1);
  check('recherche dans les tags (sans accent)', (await page.textContent('#items')).includes('/standup'));
  await page.fill('#filter', '');
  await page.selectOption('#role-filter', 'PM');
  await page.waitForFunction(() => document.querySelectorAll('#items .item').length === 3);
  check('filtre métier PM : la revue (Dev) masquée', !(await page.textContent('#items')).includes('/revue'));
  await waitFor(page, async () => (await chrome.storage.local.get('settings')).settings.share?.role === 'PM');
  check('métier retenu comme filtre par défaut', (await store('settings')).share.role === 'PM');
  // Clic sur la carte : la fiche (descriptif rendu, capture, consignes), d'où l'on installe.
  await page.click('.item:has-text("/standup") .desc');
  await page.waitForSelector('dialog.mia-dlg button.primary:not([disabled])');
  check('fiche : commande /standup affichée', (await page.textContent('dialog.mia-dlg .dlg-cmd code')) === '/standup');
  await page.waitForSelector('dialog.mia-dlg .sk-card .sk-md');
  await page.click('dialog.mia-dlg .sk-card button[aria-label="Source"]');
  check('fiche : consignes en aperçu, source = SKILL.md du catalogue numéroté', await page.evaluate(() => { const l = [...document.querySelectorAll('dialog.mia-dlg .sk-src li')].map((x) => x.textContent); return l[0] === '---' && l.some((x) => x.includes('mia-version: "1.2.0"')) && l.some((x) => x.includes('Résume en 3 puces.')); }));
  await page.click('dialog.mia-dlg .sk-card button[aria-label="Aperçu"]');
  check('fiche : descriptif rendu en Markdown', (await page.textContent('dialog.mia-dlg .dlg-readme strong')) === 'point du matin');
  await page.waitForSelector('dialog.mia-dlg .dlg-shots img');
  check('fiche : capture affichée', (await page.$$('dialog.mia-dlg .dlg-shots img')).length === 1);
  check('installation : consignes montrées', (await page.textContent('dialog.mia-dlg')).includes('Résume en 3 puces.'));
  await page.click('dialog.mia-dlg button.primary');
  await page.waitForFunction(() => /Installé/.test(document.querySelector('dialog.mia-dlg .dlg-status')?.textContent || ''));
  let skill = (await store('customSkills')).find((s) => s.id === 'standup');
  check('skill installé avec sa provenance', skill?.prompt === 'Résume en 3 puces.' && skill.source?.catalog === 'equipe' && skill.source.version === '1.2.0' && /^[0-9a-f]{40}$/.test(skill.source.tree));
  await page.click('dialog.mia-dlg .dlg-head button');
  await page.waitForFunction(() => !document.querySelector('dialog.mia-dlg'));
  await page.waitForSelector('#items .item:has-text("/standup") .acts .done'); // liste relue après l'installation
  await page.click('#items .item:has-text("/standup") .desc');
  await page.waitForSelector('dialog.mia-dlg .dlg-foot .acts');
  check('fiche d’un élément installé : son état au pied', /À jour/.test(await page.textContent('dialog.mia-dlg .dlg-foot')));
  await page.click('dialog.mia-dlg .dlg-head button');
  await page.click('.item:has-text("Comparatif") button:has-text("Installer")');
  await page.waitForSelector('dialog.mia-dlg button.primary:not([disabled])');
  check('page : recette montrée', (await page.textContent('dialog.mia-dlg')).includes('Compare les offres ouvertes'));
  let shown = false;
  for (let i = 0; i < 50 && !shown; i++) {
    for (const f of page.frames()) if (f.url().includes('sandbox.html')) shown ||= await f.evaluate(() => document.body.textContent.includes('COMPARATIF_PARTAGE')).catch(() => false);
    if (!shown) await page.waitForTimeout(100);
  }
  check('page : aperçu vivant dans la fiche', shown);
  await page.click('dialog.mia-dlg button.primary');
  await page.waitForFunction(() => /Installé/.test(document.querySelector('dialog.mia-dlg .dlg-status')?.textContent || ''));
  const pages = await store('pages');
  check('page installée dans « Mes pages »', pages.some((p) => p.html.includes('COMPARATIF_PARTAGE') && p.source?.item === 'comparatif'));
  await page.click('dialog.mia-dlg .dlg-head button');
  await page.click('.item:has-text("Suivi") button:has-text("Installer")');
  await page.waitForSelector('dialog.mia-dlg button.primary:not([disabled])');
  check('app : avertissement et « servie par Mia »', /exécute du code/.test(await page.textContent('dialog.mia-dlg')) && /Servie par Mia/.test(await page.textContent('dialog.mia-dlg')));
  await page.click('dialog.mia-dlg button.primary');
  await page.waitForFunction(() => /Installé|✗/.test(document.querySelector('dialog.mia-dlg .dlg-status')?.textContent || ''), null, { timeout: 30000 });
  const appJson = JSON.parse(fs.readFileSync(path.join(home, '.mia/applications/local/suivi/app.json'), 'utf8'));
  const approved = (await store('settings')).apps.approved.suivi;
  check('app installée, autorisée, avec sa provenance et un port local', appJson.source?.item === 'suivi' && /^http:\/\/localhost:\d+$/.test(appJson.url) && !!approved
    && fs.readFileSync(path.join(home, '.mia/applications/local/suivi/index.html'), 'utf8').includes('APP_SUIVI'));
  await page.click('dialog.mia-dlg .dlg-head button');

  // Nouvelle version : repérée sans numéro de version, changelog, mise à jour.
  put('.github/skills/standup/SKILL.md', skillMd('1.2.0', 'Résume en 3 puces.\nTermine par les absences du jour.'));
  commit('Update SKILL.md');
  put('.github/skills/standup/SKILL.md', skillMd('1.3.0', 'Résume en 3 puces.\nTermine par les absences du jour.\n'));
  commit('Standup : ajoute les absences du jour');
  await page.click('#refresh');
  await page.waitForSelector('#updates .item', { timeout: 30000 });
  check('mise à jour proposée : 1.2.0 → 1.3.0', (await page.textContent('#updates')).includes('1.2.0 → 1.3.0'));
  await page.click('#updates button:has-text("Mettre à jour")');
  await page.waitForFunction(() => /absences du jour/.test(document.querySelector('dialog.mia-dlg .dlg-log')?.textContent || ''));
  await page.waitForFunction(() => /Résumé automatique des changements/.test(document.querySelector('dialog.mia-dlg')?.textContent || ''), null, { timeout: 20000 });
  const log = await page.textContent('dialog.mia-dlg .dlg-log');
  check('changelog : notes du commit et résumé automatique du commit sans description', log.includes('Standup : ajoute les absences du jour') && log.includes('Modification sans description') && log.includes('Résumé automatique des changements'));
  await page.click('dialog.mia-dlg button.primary');
  await page.waitForFunction(() => !document.querySelector('dialog.mia-dlg'));
  skill = (await store('customSkills')).find((s) => s.id === 'standup');
  check('skill mis à jour en 1.3.0', skill.prompt.includes('absences du jour') && skill.source.version === '1.3.0');
  await page.waitForFunction(() => !document.querySelector('#updates .item'));

  // Modifié des deux côtés : fusion avec Mia, relue avant d'être enregistrée.
  await sw.evaluate(() => chrome.storage.local.get('customSkills').then(({ customSkills }) => chrome.storage.local.set({ customSkills: customSkills.map((s) => (s.id === 'standup' ? { ...s, prompt: 'Résume en 3 puces.\nAjoute les tickets bloqués.\nTermine par les absences du jour.' } : s)) })));
  put('.github/skills/standup/SKILL.md', skillMd('1.4.0', 'Résume en 3 puces, sans jargon.\nTermine par les absences du jour.'));
  commit('Standup : sans jargon');
  await page.click('#refresh');
  await page.waitForSelector('#updates button:has-text("Résoudre")', { timeout: 30000 });
  check('conflit repéré', (await page.textContent('#updates')).includes('1.3.0 → 1.4.0'));
  await page.click('#updates button:has-text("Résoudre")');
  await page.waitForSelector('dialog.mia-dlg .dlg-choices');
  check('quatre choix', (await page.$$eval('dialog.mia-dlg .dlg-choices button', (b) => b.map((x) => x.textContent))).join('|').match(/Garder.*Prendre.*Fusionner.*Proposer/) !== null);
  await page.click('dialog.mia-dlg .dlg-choices button:has-text("Fusionner avec Mia")');
  await page.waitForSelector('dialog.mia-dlg textarea', { timeout: 30000 });
  check('fusion proposée par le modèle, modifiable', (await page.inputValue('dialog.mia-dlg textarea')).includes('tickets bloqués'));
  check('le modèle a reçu les deux versions et l’original', asked.some((a) => a.includes('<original>') && a.includes('tickets bloqués') && a.includes('sans jargon')));
  await page.click('dialog.mia-dlg button:has-text("Enregistrer la fusion")');
  await page.waitForFunction(() => !document.querySelector('dialog.mia-dlg'));
  skill = (await store('customSkills')).find((s) => s.id === 'standup');
  check('fusion enregistrée, suivie en 1.4.0, « modifié » (à proposer)', skill.prompt.includes('absences du jour') && skill.source.version === '1.4.0');
  await page.waitForSelector('.item:has-text("/standup") button:has-text("Proposer ma version")');

  // Partage depuis les réglages : branche poussée, sans toucher à main.
  await opt.reload();
  await opt.waitForSelector('#skills li:has-text("/retro") button:has-text("Partager")');
  // standup, fusionné, diffère de la version du catalogue : repère « Modifié » et « Republier » à la place de « Partager ».
  const standupRow = await opt.textContent('#skills li:has-text("/standup")');
  check('skill modifié depuis sa publication : repère « Modifié » et bouton « Republier »', standupRow.includes('Modifié') && standupRow.includes('Republier') && !standupRow.includes('Partager'));
  await opt.click('#skills li:has-text("/retro") button:has-text("Partager")');
  await opt.waitForSelector('dialog.mia-dlg');
  check('aperçu exact du SKILL.md', (await opt.textContent('dialog.mia-dlg pre')).includes('Anime la rétrospective.'));
  check('version facultative : vide pour un nouvel élément', (await opt.inputValue('dialog.mia-dlg input[placeholder^="Facultative"]')) === '');
  check('tags proposés par le catalogue', (await opt.textContent('dialog.mia-dlg .dlg-tags')).includes('Jira'));
  await opt.click('dialog.mia-dlg .dlg-tags button:has-text("Jira")');
  await opt.waitForFunction(() => /mia-tags: "Jira"/.test(document.querySelector('dialog.mia-dlg pre')?.textContent || ''));
  check('tag ajouté d’un clic, écrit dans le SKILL.md', !(await opt.textContent('dialog.mia-dlg .dlg-tags')).includes('Jira'));
  await opt.fill('dialog.mia-dlg input[maxlength="120"]', 'Un skill pour animer la rétro');
  await opt.fill('dialog.mia-dlg textarea[placeholder^="Facultatif (Markdown)"]', '# Rétro\n\nAnime une rétro en 30 minutes.');
  await opt.setInputFiles('dialog.mia-dlg .dlg-shot-pick input[type=file]', { name: 'retro.png', mimeType: 'image/png', buffer: PNG });
  await opt.waitForSelector('dialog.mia-dlg .dlg-shot-pick figure img');
  const shareText = await opt.textContent('dialog.mia-dlg');
  check('partage : descriptif et capture dans ce qui sera écrit', shareText.includes('===== README.md') && shareText.includes('screenshots/capture-1.webp') && shareText.includes('données personnelles'));
  await opt.click('dialog.mia-dlg button:has-text("Proposer au catalogue")');
  await opt.waitForFunction(() => /^[✓✗]/.test(document.querySelector('dialog.mia-dlg .dlg-status')?.textContent || ''), null, { timeout: 30000 });
  console.log('  ', await opt.textContent('dialog.mia-dlg .dlg-status'));
  const branches = sh(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads');
  const branch = branches.split('\n').find((b) => b.startsWith('mia/skill-retro-'));
  check('branche mia/skill-retro-… poussée', !!branch);
  check('commit : « ce qui change » en titre', branch && sh(remote, 'log', '-1', '--format=%s', branch) === 'Un skill pour animer la rétro');
  check('main intacte', !sh(remote, 'ls-tree', '-r', '--name-only', 'main').includes('retro'));
  const tree = branch ? sh(remote, 'ls-tree', '-r', '--name-only', branch) : '';
  check('descriptif et capture poussés', tree.includes('skills/retro/README.md') && tree.includes('skills/retro/screenshots/capture-1.webp') && !tree.includes('.github/skills/retro'));
  const retro = (await store('customSkills')).find((s) => s.id === 'retro');
  check('skill partagé : en attente de fusion', retro.source?.pending === true && retro.source.catalog === 'equipe');
  await opt.click('dialog.mia-dlg .dlg-head button');

  // Pull request fusionnée (simulée) : le skill partagé devient suivi.
  sh(seed, 'pull', '-q', 'origin', branch); sh(seed, 'push', '-q', 'origin', 'HEAD:main');
  await page.click('#refresh');
  await page.waitForFunction(() => /\/retro/.test(document.getElementById('items').textContent), null, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('.item[data-key="equipe:skill:retro"] .done')?.textContent.includes('À jour'), null, { timeout: 15000 }).catch(() => {});
  const retro2 = (await store('customSkills')).find((s) => s.id === 'retro');
  check('après fusion : suivi et à jour', !retro2.source?.pending && /^[0-9a-f]{40}$/.test(retro2.source?.tree || ''));

  // Jeton dans le contenu : partage bloqué.
  await sw.evaluate(() => chrome.storage.local.get('customSkills').then(({ customSkills }) => chrome.storage.local.set({ customSkills: [...customSkills, { id: 'secret', name: 'Secret', description: '', prompt: 'Utilise ghp_abcdefghijklmnopqrstuvwxyz0123456789 pour appeler l’API.' }] })));
  await opt.reload();
  await opt.click('#skills li:has-text("/secret") button:has-text("Partager")');
  await opt.waitForSelector('dialog.mia-dlg .dlg-find.danger');
  check('jeton repéré : « Proposer » désactivé', await opt.isDisabled('dialog.mia-dlg button:has-text("Proposer au catalogue")'));
  await opt.click('dialog.mia-dlg .dlg-head button');

  // Mode de publication du catalogue : publication directe, réglée dans les réglages (écrite dans le dépôt).
  check('mode par défaut : pull request', (await opt.inputValue('#catalogs li select')) === 'review');
  await opt.selectOption('#catalogs li select', 'direct');
  await opt.waitForFunction(() => /^[✓✗]/.test(document.getElementById('catalog-result').textContent), null, { timeout: 30000 });
  check('publication directe réglée et écrite dans le dépôt', /✓/.test(await opt.textContent('#catalog-result')) && JSON.parse(sh(remote, 'show', 'main:mia-catalog.json')).publish === 'direct');
  await sw.evaluate(() => chrome.storage.local.get('customSkills').then(({ customSkills }) => chrome.storage.local.set({ customSkills: [...customSkills.filter((x) => x.id !== 'secret'), { id: 'bilan', name: 'Bilan', description: 'Bilan de sprint', prompt: 'Fais le bilan du sprint.' }] })));
  await opt.reload();
  await opt.click('#skills li:has-text("/bilan") button:has-text("Partager")');
  await opt.waitForSelector('dialog.mia-dlg button:has-text("Publier dans le catalogue")');
  check('fenêtre de partage : « Publier », visible dès l’envoi', /visible de tous dès l’envoi/.test(await opt.textContent('dialog.mia-dlg')));
  await opt.fill('dialog.mia-dlg input[maxlength="120"]', 'Bilan de sprint en 5 lignes');
  await opt.click('dialog.mia-dlg button:has-text("Publier dans le catalogue")');
  await opt.waitForFunction(() => /^[✓✗]/.test(document.querySelector('dialog.mia-dlg .dlg-status')?.textContent || ''), null, { timeout: 30000 });
  check('publié directement sur main', /visible dans le catalogue/.test(await opt.textContent('dialog.mia-dlg .dlg-status')) && sh(remote, 'log', '-1', '--format=%s', 'main') === 'Bilan de sprint en 5 lignes');
  const bilan = (await store('customSkills')).find((x) => x.id === 'bilan').source;
  check('publié : suivi à la version publiée, pas en attente', !bilan?.pending && bilan?.tree === sh(remote, 'rev-parse', 'main:skills/bilan'));
  await opt.click('dialog.mia-dlg .dlg-head button');

  // App installée puis retouchée sur le disque : « Republier » à la place de l'icône Partager.
  fs.writeFileSync(path.join(home, '.mia/applications/local/suivi/index.html'), '<h1>APP_SUIVI v2</h1>');
  // « Mes pages » : bouton Partager, lien vers le catalogue.
  const gallery = await ctx.newPage(); gallery.on('pageerror', (e) => errors.push(e.message));
  await gallery.goto(`chrome-extension://${ID}/viewer/pages.html`);
  await gallery.waitForSelector('#catalog:not([hidden])');
  await gallery.waitForSelector('.app:has-text("Suivi") button.republish', { timeout: 20000 });
  check('app retouchée : repère « Modifié » et bouton « Republier »', /Modifié/.test(await gallery.textContent('.app:has-text("Suivi")')) && (await gallery.textContent('.app:has-text("Suivi") button.republish')).includes('Republier'));
  for (const w of [380, 470]) {
    await gallery.setViewportSize({ width: w, height: 900 });
    check(`${w} px : carte d'app avec « Republier » sans débordement`, await gallery.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.app')].every((a) => a.scrollWidth <= a.clientWidth + 1)));
    await gallery.locator('.app:has-text("Suivi")').screenshot({ path: shot(`catalog-republish-${w}.png`) });
  }
  await gallery.setViewportSize({ width: 1100, height: 900 });
  check('Mes pages : lien Catalogue et bouton Partager', !!(await gallery.$('.card .tools button[aria-label="Partager"]')));
  check('page du catalogue : « Refaire avec mes données »', !!(await gallery.$('.card .tools button[aria-label="Refaire avec mes données"]')));

  // Outils du chat : présents avec un catalogue, recherche.
  const kit = await gallery.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const s = await getSettings();
    const k = await getToolkit(s);
    const none = await getToolkit({ ...s, share: { ...s.share, enabled: false } });
    const saved = await k.run('skill_save', { id: 'standup', name: 'Standup', prompt: 'Résume en 3 puces.\nTermine par les absences du jour.\nSans jargon.' });
    return { names: k.names.filter((n) => n.startsWith('catalog_')), confirm: !!k.confirmation('catalog_share') && !!k.confirmation('catalog_install'), off: none.names.some((n) => n.startsWith('catalog_')), search: await k.run('catalog_search', { query: 'standup' }), saved };
  });
  check('outils catalog_search / install / share, écriture validée', kit.names.join(',') === 'catalog_search,catalog_install,catalog_share' && kit.confirm);
  check('recherche : version et état', kit.search.includes('/standup') && kit.search.includes('1.4.0'));
  check('partage désactivé : aucun outil', !kit.off);
  check('chat : skill partagé retouché, Mia propose de le republier', /partagé dans le catalogue/.test(kit.saved) && /catalog_share, type skill, id standup/.test(kit.saved));

  // App retouchée puis republiée directement : à jour, sans faux conflit, toujours autorisée.
  const republished = await gallery.evaluate(async () => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const { catalogView } = await import('/lib/catalog.js'); const { listApps } = await import('/lib/apps.js');
    const said = await (await getToolkit(await getSettings())).run('catalog_share', { type: 'app', id: 'suivi', changes: 'Suivi : deuxième version' });
    const s = await getSettings();
    const inst = (await catalogView(s)).installed.find((i) => i.local.type === 'app' && i.local.id === 'suivi');
    const app = (await listApps(s)).apps.find((a) => a.id === 'suivi');
    return { said, state: inst.state, tree: inst.local.source.tree, approved: s.apps.approved.suivi === app.hash };
  });
  check('app republiée directement : à jour, sans conflit', /Publié directement/.test(republished.said) && republished.state === 'uptodate' && republished.tree === sh(remote, 'rev-parse', 'main:apps/suivi'));
  check('app republiée : autorisation gardée', republished.approved);
  if (republished.state !== 'uptodate') console.log(republished);

  // Désactivation : plus de bouton ni de lien.
  await sw.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, share: { ...settings.share, enabled: false } } })));
  await gallery.reload();
  await gallery.waitForSelector('.card');
  await gallery.waitForTimeout(300);
  check('désactivé : ni Partager ni Catalogue', !(await gallery.$('.card .tools button[aria-label="Partager"]')) && await gallery.isHidden('#catalog'));

  check('aucune erreur de page', !errors.length);
  if (errors.length) console.log('ERRORS:', errors);
  await ctx.close();
  server.close();
  if (fails.length) { console.error('ECHEC', fails); process.exit(1); }
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
