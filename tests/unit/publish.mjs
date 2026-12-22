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
