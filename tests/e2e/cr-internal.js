// CR internes : recherche dans les CR gardés et dans les transcriptions, extraits, rédaction d'un CR à la demande (cr_save).
const { chromium } = require('playwright');
const http = require('http');
// Modèle factice : relecture des actions d'une réunion (recorded_meeting_actions).
const asked = [];
const server = http.createServer((req, res) => { let body = ''; req.on('data', (c) => body += c); req.on('end', () => {
  if (req.url === '/v1/models') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'mock-1' }] })); }
  asked.push(JSON.parse(body)); res.writeHead(200, { 'content-type': 'text/event-stream' });
  const grouped = JSON.stringify(asked.at(-1)).includes('## m3');
  const reply = grouped ? '## m2\n- [18:20] Relire la spec Zeta — demandée par Léa — échéance vendredi\n## m3\n- [00:10] Envoyer le planning OMEGA — demandée par Paul' : '- [18:20] Relire la spec Zeta — demandée par Léa — échéance vendredi';
  res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`); res.end('data: [DONE]\n\n'); }); });
const { EXT, ID, tmp, verify } = require('../lib');
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await chromium.launchPersistentContext(tmp('cr-internal'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
  let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
  const settings = () => ({});
  await sw.evaluate((s) => chrome.storage.local.set({ settings: s, crDocs: [{ id: 'cf-201', title: 'CR 12/03 – Rétro équipe', startedAt: Date.UTC(2026, 2, 12, 10), source: 'confluence', text: 'On migre avant avril. Décision de Sarah.' }], recMeetings: [{ id: 'm1', title: 'Rétro', startedAt: Date.UTC(2026, 10, 25, 9), status: 'done', durationSec: 3600, segments: [{ t: 0, speaker: 'Alice', text: 'Il faut renouveler le contrat Orion.' }, ...Array.from({ length: 400 }, (_, i) => ({ t: 60 + i * 8, speaker: i % 2 ? 'Bob' : 'Alice', text: `Point numéro ${i} sans rapport avec le sujet, discussion longue et détaillée sur autre chose.` })), { t: 3400, speaker: 'Bob', text: 'Pour Orion le budget est validé.' }] }] }), settings(false));
  const page = await ctx.newPage(); await page.goto(`chrome-extension://${ID}/options/options.html`);
  const kit = (name, args, confirm) => page.evaluate(async ([name, args, confirm]) => {
    const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js');
    const k = await getToolkit(await getSettings());
    const c = confirm && await k.confirmation(name, args);
    return confirm ? { card: { title: c.title, rows: c.fields.map((f) => f.show?.(args)).join('\n') } } : { names: k.names.filter((n) => /^cr_|recorded_meeting|import_crs|delete_pages/.test(n)), out: name ? await k.run(name, args) : '' };
  }, [name, args, confirm]);
  verify('recherche, extrait et CR disponibles', (await kit()).names.sort().join() === 'cr_delete,cr_read,cr_save,recorded_meeting_actions,recorded_meeting_excerpt,recorded_meeting_transcript,recorded_meetings,recorded_meetings_search');
  const found = (await kit('recorded_meetings_search', { query: 'migre avril' })).out;
  verify('recherche dans un ancien CR :', /ancien CR Confluence/.test(found) && /Rétro équipe/.test(found));
  verify('recherche dans une transcription :', /Transcription \| id m1 .*\| lien chrome-extension:\/\/\w+\/record\/recorder\.html\?meeting=m1\n/.test((await kit('recorded_meetings_search', { query: 'contrat orion' })).out),
    '| lien aussi dans la liste', /\| chrome-extension:\/\/\w+\/record\/recorder\.html\?meeting=m1$/m.test((await kit('recorded_meetings', { days: 36500 })).out));
  const hit = (await kit('recorded_meetings_search', { query: 'orion budget' })).out;
  verify('passages : réponse courte malgré une réunion de 400 prises de parole', hit.length < 1500, `(${hit.length} car.)`, '| contexte et intervenant', /Bob : Pour Orion le budget est validé/.test(hit) && /56:40/.test(hit));
  const ex = (await kit('recorded_meeting_excerpt', { id: 'm1', from_min: 55, to_min: 60 })).out;
  verify('extrait par minutes : seulement la plage', /budget est validé/.test(ex) && !/contrat Orion/.test(ex), '| hors plage', /Aucune prise de parole/.test((await kit('recorded_meeting_excerpt', { id: 'm1', from_min: 58, to_min: 59 })).out));
  verify('rien trouvé :', /Aucun compte rendu/.test((await kit('recorded_meetings_search', { query: 'inexistant zzz' })).out));
  const saved = (await kit('cr_save', { title: 'Rétro', content: '## Décisions\n- Renouveler Orion', meeting_id: 'm1' })).out;
  verify('cr_save : gardé', /^Compte rendu gardé dans le dépôt \(id cr-m1\)/.test(saved), '| CR trouvé et sa transcription écartée (pas de doublon)', await (async () => { const o = (await kit('recorded_meetings_search', { query: 'orion' })).out; return /CR \| id cr-m1/.test(o) && !/Transcription \| id m1/.test(o); })());
  // Nom mal transcrit : lexique (toutes les transcriptions), pas de CR réécrit.
  const fixed = (await kit('transcript_fix', { wrong: 'Orion', right: 'Oryon' })).out;
  const lex = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings.transcription?.lexicon?.entries || []);
  const read = (await kit('recorded_meetings_search', { query: 'oryon contrat' })).out;
  verify('transcript_fix : lexique', JSON.stringify(lex) === JSON.stringify([{ term: 'Oryon', variants: ['Orion'] }]), '| 2 prises de parole', /2 prise/.test(fixed), '| transcription lue corrigée', /Oryon/.test(read), '| déjà connu', /Déjà dans le lexique/.test((await kit('transcript_fix', { wrong: 'orion', right: 'Oryon' })).out));
  // Précision de sens : gardée avec la réunion, jointe à la transcription et à la recherche.
  const noted = (await kit('meeting_note', { id: 'm1', note: "Ce n'est pas le contrat Orion qui est abandonné, c'est le module Zeta." })).out;
  const full = (await kit('recorded_meeting_transcript', { id: 'm1' })).out;
  const stored = await sw.evaluate(async () => { const m = (await chrome.storage.local.get('recMeetings')).recMeetings[0]; return { n: m.notes?.length, fresh: Date.now() - m.updatedAt < 60000 }; });
  verify('meeting_note : gardée', /Précision gardée/.test(noted) && stored.n === 1 && stored.fresh, '| en tête de la transcription', /Précisions de l'utilisateur sur cette réunion[^]*module Zeta[^]*Il faut renouveler/.test(full),
    '| trouvée par la recherche', /module Zeta/.test((await kit('recorded_meetings_search', { query: 'zeta' })).out), '| réunion inconnue', /introuvable/.test((await kit('meeting_note', { id: 'x', note: 'y' })).out));
  // Actions pour la to-do : passages ciblés (l'utilisateur, ce qui le nomme, les engagements), une seule fois par réunion.
  await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); const { recMeetings } = await chrome.storage.local.get('recMeetings');
    recMeetings.push({ id: 'm2', title: 'Point produit', startedAt: Date.now() - 3600000, status: 'done', durationSec: 1800, notes: [{ text: 'ZETA_NOTE : la spec est celle du module Zeta.', at: 1 }], segments: [{ t: 0, speaker: 'Erwan', text: 'Bonjour à tous.' }, ...Array.from({ length: 200 }, (_, i) => ({ t: 10 + i * 5, speaker: 'Bob', text: `Bavardage numéro ${i} sans intérêt particulier pour la suite.` })), { t: 1100, speaker: 'Léa', text: 'Erwan, tu peux relire la spec ZETA_SPEC ?' }, { t: 1110, speaker: 'Erwan', text: "Oui je m'en occupe d'ici vendredi." }] });
    await chrome.storage.local.set({ settings: { ...settings, userName: 'Erwan' }, recMeetings }); });
  const actLabel = await page.evaluate(async () => { const { getToolkit } = await import('/lib/tools.js'); const { getSettings } = await import('/lib/storage.js'); return (await getToolkit(await getSettings())).label('recorded_meeting_actions', {}); });
  verify('étape parlante', /^Réunions : lecture de \d+ sur \d+ nouvelle/.test(actLabel), actLabel);
  const acts = (await kit('recorded_meeting_actions', {})).out;
  const scanned = await sw.evaluate(async () => (await chrome.storage.local.get('recMeetings')).recMeetings.filter((m) => m.todoScanned).map((m) => m.id).sort().join());
  verify('recorded_meeting_actions : demande et engagement', /Léa : Erwan, tu peux relire la spec ZETA_SPEC/.test(acts) && /je m'en occupe d'ici vendredi/.test(acts),
    '| court malgré 200 prises de parole', acts.length < 6000, `(${acts.length} car.)`, '| sans le bavardage lointain', !/Bavardage numéro 50 /.test(acts),
    '| précisions jointes', /ZETA_NOTE/.test(acts), '| lien de la réunion', /record\/recorder\.html\?meeting=m2/.test(acts),
    '| parcourues marquées (14 jours)', scanned === 'm2', '| pas relues ensuite', /Aucune réunion nouvelle/.test((await kit('recorded_meeting_actions', {})).out),
    '| relues par id', /ZETA_SPEC/.test((await kit('recorded_meeting_actions', { ids: ['m2'] })).out));
  // Relecture par le modèle : actions reformulées, passages et précisions envoyés, sans outils.
  await sw.evaluate(async (base) => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, provider: 'custom', custom: { baseUrl: base }, model: { custom: 'mock-1' } } }); }, `http://127.0.0.1:${server.address().port}/v1`);
  const clean = (await kit('recorded_meeting_actions', { ids: ['m2'] })).out;
  const req = asked.at(-1);
  const sent = (req?.messages || []).map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
  verify('relecture par le modèle : action reformulée', /Relire la spec Zeta — demandée par Léa/.test(clean) && !/Bavardage/.test(clean),
    '| passages et précisions envoyés', /ZETA_SPEC/.test(sent) && /ZETA_NOTE/.test(sent), '| sans outils', !req?.tools?.length);
  // Plusieurs réunions : relues en un seul appel au modèle, réponse répartie par réunion.
  await sw.evaluate(async () => { const { recMeetings } = await chrome.storage.local.get('recMeetings');
    recMeetings.push({ id: 'm3', title: 'Planning', startedAt: Date.now() - 1800000, status: 'done', durationSec: 600, segments: [{ t: 10, speaker: 'Paul', text: 'Erwan, tu peux envoyer le planning OMEGA ?' }, { t: 20, speaker: 'Erwan', text: "D'accord je m'en occupe." }] });
    await chrome.storage.local.set({ recMeetings }); });
  const calls = asked.length;
  const both = (await kit('recorded_meeting_actions', { ids: ['m2', 'm3'] })).out;
  verify('lot relu en un appel', asked.length === calls + 1, '| réparti par réunion', /id m2[^]*Relire la spec Zeta[^]*id m3[^]*Envoyer le planning OMEGA/.test(both));
  // Suppression d'un CR : carte de confirmation avec son titre, puis trace pour la synchronisation.
  const card = (await kit('cr_delete', { id: 'cr-m1' }, true)).card;
  const gone = (await kit('cr_delete', { id: 'cr-m1' })).out;
  const after = await sw.evaluate(async () => { const { crDocs = [], tombstones = {} } = await chrome.storage.local.get(['crDocs', 'tombstones']); return { left: crDocs.some((d) => d.id === 'cr-m1'), tomb: !!tombstones['cr-m1'] }; });
  verify('cr_delete : carte', card.title === 'Supprimer ce compte rendu ?' && /Rétro/.test(card.rows), '| supprimé avec trace', /supprimé/.test(gone) && !after.left && after.tomb, '| introuvable ensuite', /introuvable/.test((await kit('cr_delete', { id: 'cr-m1' })).out));
  await ctx.close(); server.close();
})().catch((e) => { console.error('ECHEC', e); process.exit(1); });
