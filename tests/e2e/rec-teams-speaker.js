// « Qui parle » d'après l'onglet Teams (expérimental) : une fausse page Teams web (teams.microsoft.com redirigé) affiche
// des sous-titres en direct. Pendant l'enregistrement, Teams désigne la personne qui parle : son nom remplace celui que
// donnerait la voix, elle rejoint les participants. Case décochée : la voix décide, comme avant. Les indices sans
// sous-titres (libellé « en train de parler », contour de niveau de voix) sont vérifiés sur la même page.
const { chromium } = require('playwright');
const https = require('https'); const fs = require('fs'); const path = require('path');
const { EXT, ID, FIX, tmp, certs, shot } = require('../lib');
const check = (label, ok) => { console.log(label, ok); if (!ok) { console.error('ECHEC', label); process.exitCode = 1; } };

const PAGE = `<title>Réunion | Microsoft Teams</title>
<button data-tid="hangup-main-btn" aria-label="Quitter">Quitter</button>
<div id="stage"></div>
<div data-tid="closed-captions-renderer" id="cc"></div>
<script>
  window.mode = 'captions'; window.who = 'Martin, Zoé (Invité)'; let n = 0;
  setInterval(() => {
    const cc = document.getElementById('cc');
    if (window.mode !== 'captions') { cc.replaceChildren(); return; }
    n++;
    cc.innerHTML = '<div class="item"><span data-tid="author">' + window.who + '</span><span data-tid="closed-caption-text">mot '.concat('x '.repeat(n % 40), '</span></div>');
  }, 250);
</script>`;

async function run(on) {
  const srv = https.createServer(certs(), (q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(PAGE); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const profile = tmp('teams-speaker');
  const launcher = path.join(tmp('launcher'), 'host-teams.sh');
  fs.writeFileSync(launcher, `#!/bin/sh\nexport FAKE_VOICES=ab\nexec "${process.execPath}" "${path.join(FIX, 'fake-host.mjs')}"\n`, { mode: 0o755 });
  const dir = path.join(profile, 'NativeMessagingHosts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'com.mia.host.json'), JSON.stringify({ name: 'com.mia.host', description: 'test', path: launcher, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
  const ctx = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${path.join(FIX, 'daily.wav')}`, '--no-proxy-server', `--host-resolver-rules=MAP teams.microsoft.com 127.0.0.1:${port}`, '--ignore-certificate-errors'] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const v = (vec) => ({ vec, n: 6, at: Date.now() });
  await sw.evaluate((s) => chrome.storage.local.set(s), {
    voices: { 'Alice Lebois': v([1, 0, 0]), 'Paul Durand': v([0, 1, 0]) },
    recSettings: { userName: 'Erwan', people: 'Alice\nPaul Durand', firstNames: true, nicknames: 'Alice Lebois = Alice' },
    settings: { experimental: { teamsSpeaker: on } },
  });
  const errors = [];
  const teams = await ctx.newPage(); await teams.goto('https://teams.microsoft.com/v2/');
  const rec = await ctx.newPage(); rec.on('pageerror', (e) => errors.push(e.message));
  await rec.goto(`chrome-extension://${ID}/record/recorder.html?title=Point`);
  await rec.click('#rec-start'); await rec.waitForSelector('#rec-live:not([hidden])');
  let state = ''; const narrow = [];
  if (on) {
    await rec.waitForFunction(() => /Zoé|Martin/.test(document.getElementById('rec-teams').textContent), null, { timeout: 8000 }).catch(() => {});
    state = await rec.textContent('#rec-teams');
    for (const w of [380, 470]) {
      await rec.setViewportSize({ width: w, height: 800 });
      await rec.screenshot({ path: shot(`rec-teams-${w}.png`) });
      narrow.push(await rec.$eval('#rec-teams-row', (r) => r.scrollWidth <= r.clientWidth && r.getBoundingClientRect().height < 40));
    }
    await rec.setViewportSize({ width: 1000, height: 800 });
  }
  const rows = () => rec.$$eval('#rec-transcript p:not(.pending)', (e) => e.length);
  let buttonOn = '', toggle = null, shownLater = null;
  if (on) {
    // Teams désigne Zoé ; puis l'interrupteur est décoché en pleine réunion : la voix reprend la main.
    await rec.waitForFunction(() => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= 2, null, { timeout: 60000 }).catch(() => {});
    buttonOn = await rec.$eval('#rec-speakers', (e) => e.querySelector('button.on')?.textContent || '');
    const before = await rows();
    await rec.uncheck('#rec-teams-on');
    toggle = { checked: await rec.isChecked('#rec-teams-on'), state: await rec.textContent('#rec-teams'), button: await rec.$eval('#rec-speakers', (e) => e.querySelector('button.on')?.textContent || '') };
    await rec.waitForFunction((n) => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= n + 2, before, { timeout: 60000 }).catch(() => {});
  } else {
    // Fonction cochée dans les réglages pendant l'enregistrement : l'interrupteur apparaît, décoché.
    const hiddenAtStart = await rec.$eval('#rec-teams-row', (e) => e.hidden);
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, experimental: { ...settings.experimental, teamsSpeaker: true } } }); });
    await rec.waitForFunction(() => !document.getElementById('rec-teams-row').hidden, null, { timeout: 5000 }).catch(() => {});
    shownLater = { hiddenAtStart, visible: !(await rec.$eval('#rec-teams-row', (e) => e.hidden)), checked: await rec.isChecked('#rec-teams-on') };
    await rec.waitForFunction(() => document.querySelectorAll('#rec-transcript p:not(.pending)').length >= 3, null, { timeout: 60000 }).catch(() => {});
  }
  await rec.click('#rec-stop');
  await rec.waitForTimeout(800);
  const { recMeetings, recSettings } = await sw.evaluate(() => chrome.storage.local.get(['recMeetings', 'recSettings']));
  const segs = recMeetings?.[0]?.segments || [];
  const speakers = [...new Set(segs.map((s) => s.speaker || '—'))].sort();
  const order = segs.map((s) => s.speaker || '—');

  // Indices sans sous-titres, sondés directement dans la page.
  let probes = null;
  if (on) {
    const { teamsSpeakingProbe } = await import('../../lib/teamsspeaker.js');
    const probe = `(${teamsSpeakingProbe.toString()})()`;
    await teams.evaluate(() => { window.mode = 'off'; });
    await teams.waitForTimeout(1700);
    const none = await teams.evaluate(probe);
    await teams.evaluate(() => { document.getElementById('stage').innerHTML = '<div role="group" aria-label="Paul Durand, micro ouvert, en train de parler">P</div><div role="group" aria-label="Alice Lebois, ne parle pas">A</div>'; });
    const labels = await teams.evaluate(probe);
    await teams.evaluate(() => { document.getElementById('stage').innerHTML = '<div data-cid="calling-participant-stream" aria-label="Léa Roux, vidéo"><div data-tid="voice-level-stream-outline" style="border:2px solid rgb(98,100,167);height:10px"></div></div><div data-cid="calling-participant-stream" aria-label="Marc, vidéo"><div data-tid="voice-level-stream-outline" style="border:2px solid transparent;height:10px"></div></div>'; });
    const outline = await teams.evaluate(probe);
    probes = { none, labels, outline };
  }
  await ctx.close(); srv.close();
  return { state, narrow, buttonOn, toggle, shownLater, order, speakers, people: recSettings.people, errors, n: recMeetings?.[0]?.segments?.length || 0, probes };
}

(async () => {
  const on = await run(true);
  console.log('   activé:', JSON.stringify(on));
  check('état affiché : la personne vue dans Teams', /^Zoé Martin parle \(sous-titres\)$/.test(on.state.trim()));
  check('ligne Teams sur une ligne, sans débordement à 380 et 470 px', on.narrow.length === 2 && on.narrow.every(Boolean));
  check('bouton « qui parle » désigné par Teams', on.buttonOn === 'Zoé');
  check('passages attribués à la personne de Teams, pas aux voix', on.order[0] === 'Zoé' && on.order[1] === 'Zoé');
  check('interrupteur décoché en pleine réunion : arrêté, personne désignée', on.toggle && !on.toggle.checked && /Désactivé/.test(on.toggle.state) && on.toggle.button === '');
  check('   passages suivants : la voix décide', on.order.slice(2).length >= 1 && on.order.slice(-1)[0] !== 'Zoé' && on.order.slice(2).some((s) => s === 'Alice' || s === 'Paul Durand'));
  check('personne de Teams ajoutée aux participants', on.people.split('\n').includes('Zoé'));
  check('sans sous-titres ni indice : personne', on.probes.none.call === true && on.probes.none.speakers.length === 0);
  check('libellé « en train de parler »', JSON.stringify(on.probes.labels.speakers) === '["Paul Durand"]' && on.probes.labels.via === 'labels');
  check('contour de niveau de voix visible', JSON.stringify(on.probes.outline.speakers) === '["Léa Roux"]' && on.probes.outline.via === 'outline');
  const off = await run(false);
  console.log('   décoché:', JSON.stringify(off));
  check('fonction cochée en cours d’enregistrement : interrupteur affiché, décoché', off.shownLater.hiddenAtStart && off.shownLater.visible && !off.shownLater.checked);
  check('case décochée : la voix décide, participants inchangés', off.n >= 2 && !off.speakers.includes('Zoé') && off.speakers.some((s) => s === 'Alice' || s === 'Paul Durand') && off.people === 'Alice\nPaul Durand');
  check('aucune erreur de page', !on.errors.length && !off.errors.length);
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
