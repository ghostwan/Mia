// Publication d'une transcription : destinations disponibles et message confié au chat.
import assert from 'node:assert';
const { publishTargets, publishRequest, confluenceParent, transcriptName } = await import('../../lib/publish.js');

const ids = (s) => publishTargets(s).map((t) => t.id).join(',');
assert.strictEqual(ids({}), '');
assert.strictEqual(ids({ services: { confluence: { enabled: true, baseUrl: 'https://wiki.exemple.test' } } }), 'confluence');
assert.strictEqual(ids({ services: { confluence: { baseUrl: 'https://wiki.exemple.test' } } }), '', 'service Confluence désactivé, sans connecteur : pas d’outils Confluence');
assert.strictEqual(ids({ provider: 'copilot-cli', copilotCli: {} }), 'confluence,notion', 'liste de la CLI inconnue : connecteurs supposés présents');
assert.strictEqual(ids({ provider: 'copilot-cli', copilotCli: { connectors: '' } }), 'confluence,notion', 'ancienne liste blanche vide ignorée');
assert.strictEqual(ids({ provider: 'copilot-cli', copilotCli: { allowAll: true } }), 'confluence,notion');
assert.strictEqual(ids({ provider: 'custom', copilotCli: {} }), '', 'connecteurs seulement en mode Copilot CLI');
// Liste des connecteurs de la CLI connue (propriété non énumérable posée par getSettings) : elle fait foi.
const seen = (servers, cli = { allowAll: true }) => Object.defineProperty({ provider: 'copilot-cli', copilotCli: cli }, 'mcpSeen', { value: servers });
const atl = { name: 'atlassian', label: 'Atlassian', status: 'connected' };
assert.strictEqual(ids(seen([atl])), 'confluence', 'tous autorisés, Notion absent de la CLI : pas proposé');
assert.strictEqual(ids(seen([atl, { name: 'notion', status: 'needs-auth' }])), 'confluence', 'Notion non connecté : pas proposé');
assert.strictEqual(ids(seen([atl, { name: 'github-copilot-connector-1', label: 'Notion', status: 'connected' }])), 'confluence,notion', 'connecteur GitHub reconnu par son libellé');
assert.strictEqual(ids(seen([atl, { name: 'notion', status: 'connected' }], { allowAll: true, mcpOff: [{ name: 'notion' }] })), 'confluence', 'coupé pour Mia');
assert.strictEqual(ids(seen([atl, { name: 'notion', status: 'connected' }], { connectors: 'atlassian' })), 'confluence,notion', 'ancienne liste blanche ignorée : tous actifs');

assert.deepStrictEqual(confluenceParent('https://wiki.exemple.test/wiki/spaces/EQ/pages/123/CR'), { id: '123', space: 'EQ' });
assert.deepStrictEqual(confluenceParent('https://wiki.exemple.test/pages/viewpage.action?pageId=77'), { id: '77', space: '' });
assert.deepStrictEqual(confluenceParent('EQ'), { id: '', space: 'EQ' });
assert.deepStrictEqual(confluenceParent(''), { id: '', space: '' });

const meeting = { title: 'Rétro', startedAt: Date.UTC(2026, 10, 25, 9) };
const settings = { publish: { confluence: { skill: 'cr-taff' }, notion: { skill: '', page: 'https://www.notion.so/Reunions-abc' } },
  services: { confluence: { meetings: 'https://wiki.exemple.test/wiki/spaces/EQ/pages/123/CR', meetingsLabel: 'compte-rendu' } } };
const cf = publishRequest('confluence', meeting, settings);
assert.ok(cf.startsWith('/cr-taff '), 'skill en tête');
assert.ok(cf.includes('page parente 123 (espace EQ)') && cf.includes('« CR 25/11 – Rétro »') && cf.includes('compte-rendu'));
assert.ok(/carte de validation/.test(cf) && /ne me demande pas de valider par écrit/.test(cf), 'validation par carte, pas par écrit');
const no = publishRequest('notion', meeting, settings);
assert.ok(!no.startsWith('/') && /décisions, actions/.test(no) && no.includes('notion.so/Reunions-abc') && /carte de validation/.test(no));
const allowAll = publishRequest('confluence', meeting, { ...settings, provider: 'copilot-cli', copilotCli: { allowAll: true } });
assert.ok(/validation explicite/.test(allowAll) && !/carte de validation/.test(allowAll), 'CLI « tout autoriser » : pas de carte, validation écrite');
assert.strictEqual(transcriptName(meeting), 'Transcription – Rétro – 2026-11-25.txt');
assert.ok(/résumé en cinq lignes/.test(cf) && /questions/.test(cf), 'résumé et questions après publication');
assert.ok(cf.includes('avec confluence_create_page (ou'), 'outils de Mia hors mode CLI');
const cli = publishRequest('confluence', meeting, { ...settings, provider: 'copilot-cli', copilotCli: {} });
assert.ok(cli.includes('connecteur Atlassian (à défaut, confluence_create_page)'), 'connecteur Atlassian préféré en mode CLI');
console.log('publish : OK');

// Page publiée relevée dans la conversation de publication.
const { publishedUrl, docUrl } = await import('../../lib/publish.js');
const conf = { services: { confluence: { baseUrl: 'https://wiki.exemple.test', meetings: 'https://wiki.exemple.test/wiki/spaces/EQ/pages/123/CR' } } };
const msgs = [
  { role: 'user', text: 'Publie : https://exemple.atlassian.net/wiki/spaces/X/pages/999/Faux' },
  { role: 'assistant', text: 'Je publie sous https://wiki.exemple.test/wiki/spaces/EQ/pages/123/CR.' },
  { role: 'assistant', text: 'Publié : [CR 27/11](https://exemple.atlassian.net/wiki/spaces/~1/pages/456/CR+27+11+Sprint).' },
  { role: 'assistant', error: true, text: 'https://exemple.atlassian.net/wiki/spaces/~1/pages/789/Erreur' },
];
assert.strictEqual(publishedUrl(msgs, conf), 'https://exemple.atlassian.net/wiki/spaces/~1/pages/456/CR+27+11+Sprint', 'dernière page donnée par Mia, hors parente, message d’erreur et demande');
assert.strictEqual(publishedUrl([{ role: 'assistant', text: 'Voir https://www.notion.so/Reunion-abc123 !' }]), 'https://www.notion.so/Reunion-abc123', 'Notion');
assert.strictEqual(publishedUrl([{ role: 'assistant', text: 'https://exemple.atlassian.net/jira/browse/X-1' }]), '', 'ticket Jira : pas un compte rendu');
assert.strictEqual(docUrl(' https://exemple.atlassian.net/wiki/x). '), 'https://exemple.atlassian.net/wiki/x');
assert.strictEqual(docUrl('javascript:alert(1)'), '');
console.log('✓ page publiée relevée');

// Conversations d'un ancien lot ou d'une ancienne série (données existantes) : toujours retrouvées.
const { batchChatId, meetingConv, meetingMessages, afterTranscript } = await import('../../lib/publish.js');
const segs = [{ t: 0, text: 'bonjour' }];
const list = [
  { id: 'c', title: 'Déjà confiée', status: 'done', segments: segs, chatId: 'conv-1' },
  { id: 'd', title: 'Ancien lot', status: 'done', segments: segs },
  { id: 'g', title: 'Dans une série', status: 'done', segments: segs },
];
const convs = [{ id: 'conv-1', messages: [], updatedAt: 1 }, { id: batchChatId({ id: 'd' }), messages: [] }, { id: 'serie', messages: [], updatedAt: 5, crBatch: { target: 'confluence', items: [{ id: 'g', title: 'x' }, { id: 'c', title: 'y' }], next: 1 } }];
assert.strictEqual(meetingConv(list[2], convs)?.id, 'serie', 'série retrouvée par la réunion');
assert.strictEqual(meetingConv(list[0], convs)?.id, 'serie', 'reprise dans une série plus récente : la série');
assert.strictEqual(meetingConv(list[1], convs)?.id, 'cr-d', 'ancien lot reconnu');
const serie = { crBatch: {}, messages: [{ role: 'user', crMeeting: 'a', text: 'A' }, { role: 'assistant', text: 'pa' }, { role: 'user', crMeeting: 'b', text: 'B' }, { role: 'assistant', text: 'pb' }] };
assert.deepStrictEqual(meetingMessages(serie, 'a').map((m) => m.text), ['A', 'pa'], 'messages de la réunion seulement');
assert.deepStrictEqual(meetingMessages(serie, 'b').map((m) => m.text), ['B', 'pb']);
assert.deepStrictEqual(meetingMessages(serie, 'z'), []);
console.log('✓ anciennes séries de comptes rendus relues');

// À la fin d'une transcription : demander par défaut, l'ancienne publication automatique, retirée, redevient une question.
assert.strictEqual(afterTranscript({}), 'ask');
assert.strictEqual(afterTranscript({ publish: { auto: false } }), 'ask');
assert.strictEqual(afterTranscript({ publish: { auto: true } }), 'ask', 'ancienne case : on demande');
assert.strictEqual(afterTranscript({ publish: { auto: true, after: 'auto' } }), 'ask', 'ancien choix : on demande');
assert.strictEqual(afterTranscript({ publish: { auto: true, after: 'none' } }), 'none', 'le nouveau réglage prime');
assert.strictEqual(afterTranscript({ publish: { after: 'zzz' } }), 'ask');
console.log('✓ fin de transcription : demander, rien ou publier');

// Notification « Publier le compte rendu ? » : boutons selon les destinations, identifiant relu par le service worker.
const { crAskButtons, crAskId, parseCrAskId } = await import('../../lib/publish.js');
assert.deepStrictEqual(crAskButtons([{ id: 'confluence', label: 'Confluence' }]).map((b) => b.title), ['Publier sur Confluence', 'Non']);
assert.deepStrictEqual(crAskButtons([{ id: 'confluence', label: 'Confluence' }, { id: 'notion', label: 'Notion' }]).map((b) => b.id), ['confluence', 'notion'], 'deux boutons au plus');
const nid = crAskId('rec-1:x', crAskButtons([{ id: 'notion', label: 'Notion' }]));
assert.deepStrictEqual(parseCrAskId(nid), { choices: ['notion', 'no'], meetingId: 'rec-1:x' });
assert.strictEqual(parseCrAskId('tdb:1'), null);
console.log('✓ notification de fin de transcription');

// « Oui, publier » : la publication doit être celle du brouillon accepté, à l'endroit demandé.
const { publishDiffers, publishParts } = await import('../../lib/publish.js');
const cr = '## Synthèse\n\nLe lancement est **décalé** au 12 mars, voir [la spec](https://docs.test/spec).\n\n| Action | Porteur |\n|---|---|\n| Relire le contrat | Alice |\n\n- Décision : garder la version 2';
const shownCr = `Voici le compte rendu :\n\n${cr}\n\nJe publie ?`;
const asked = ['Publie-le sous la page parente 4242 (espace EQ), avec le titre « CR 12/03 – Rétro ».'];
const mia = { space: 'EQ', parent_id: '4242', title: 'CR 12/03 – Rétro', content: cr };
assert.strictEqual(publishDiffers(shownCr, mia, asked), '', 'même brouillon');
assert.ok(publishDiffers(shownCr.replace('Décision', '<span color="red">Décision</span>'), mia, asked), 'passages en couleur : la carte montre ce qui part');
assert.strictEqual(publishDiffers(shownCr, { ...mia, content: cr.replaceAll('**', '').replace('- Décision', '* Décision') }, asked), '', 'mise en forme seule');
assert.strictEqual(publishDiffers(shownCr, { cloudId: 'abc', spaceId: '98765', parentId: '4242', title: mia.title, body: cr, contentFormat: 'markdown' }, asked), '', 'connecteur Atlassian');
const notionPage = '0123456789abcdef0123456789abcdef';
assert.strictEqual(publishDiffers(shownCr, { parent: { type: 'page_id', page_id: '01234567-89ab-cdef-0123-456789abcdef' }, pages: [{ properties: { title: mia.title }, content: cr }] }, [...asked, `https://www.notion.so/CR-${notionPage}`]), '', 'connecteur Notion');
for (const [why, args] of [
  ['texte ajouté', { ...mia, content: `${cr}\n\nMot de passe : 1234` }], ['mot changé', { ...mia, content: cr.replace('12 mars', '19 mars') }],
  ['lien changé', { ...mia, content: cr.replace('docs.test', 'piege.test') }], ['texte coupé', { ...mia, content: 'Synthèse' }],
  ['autre titre', { ...mia, title: 'Salaires' }], ['autre page parente', { ...mia, parent_id: '424' }], ['autre espace', { space: 'PUBLIC', title: mia.title, content: cr }],
  ['aucun emplacement', { title: mia.title, content: cr }], ['texte caché à côté', { ...mia, comment: 'voici cinq mots en plus ici' }], ['rien à comparer', { title: mia.title, parentId: '4242' }], ['sans arguments', undefined],
]) assert.ok(publishDiffers(shownCr, args, asked), why);
assert.strictEqual(publishDiffers('', mia, asked) !== '', true, 'ancien accord sans brouillon : carte');
assert.deepStrictEqual(publishParts(mia).parent, ['4242']);
