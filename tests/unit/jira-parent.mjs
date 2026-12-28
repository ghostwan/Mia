// Création d'un ticket sous une epic : « parent » dans Jira Cloud, « Epic Link » en Data Center, rien d'écrit si la clé est illisible.
import lib from '../lib.js';
const { verify, same } = lib;
const store = { settings: { features: { services: true }, services: { jira: { enabled: true, baseUrl: 'https://j.test' } } } };
globalThis.chrome = { runtime: { getURL: (p = '') => p, getManifest: () => ({ version: '1' }) }, storage: { local: { get: async () => store, set: async () => {} }, session: { get: async () => ({}), set: async () => {} }, onChanged: { addListener() {} } } };
let cloud = true, epicField = true, calls = [];
globalThis.fetch = async (url, opt = {}) => {
  const path = new URL(url).pathname;
  calls.push([opt.method || 'GET', path, opt.body && JSON.parse(opt.body).fields]);
  const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (path.endsWith('/serverInfo')) return json({ deploymentType: cloud ? 'Cloud' : 'Server' });
  if (path.endsWith('/issuetype')) return json([{ name: 'Story', subtask: false }, { name: 'Sous-tâche', subtask: true }]);
  if (path.endsWith('/field')) return json([{ id: 'summary' }, ...(epicField ? [{ id: 'customfield_10008', schema: { custom: 'com.pyxis.greenhopper.jira:gh-epic-link' } }] : [])]);
  return json({ key: 'SEC-9' });
};
const { getToolkit } = await import('../../lib/tools.js');
const { getSettings } = await import('../../lib/storage.js');
const kit = await getToolkit(await getSettings(), {});
const create = async (args) => {
  calls = [];
  const said = await kit.run('jira_create_issue', { project: 'sec', issue_type: 'Story', summary: 'T', description: '', ...args }).catch((e) => `Erreur : ${e.message}`);
  const { project, issuetype, summary, description, ...rest } = calls.find((c) => c[0] === 'POST')?.[2] || {};
  return { said: String(said?.text ?? said), rest, wrote: calls.some((c) => c[0] === 'POST'), reads: calls.filter((c) => c[0] === 'GET').length };
};
const card = await kit.confirmation('jira_create_issue', { parent: 'SEC-1' });
verify('le parent se corrige dans la carte', card.fields.some((f) => f.key === 'parent' && !f.show));
for (const parent of [undefined, '', '  ']) { const r = await create({ parent }); same('sans parent : comme avant, sans lecture de plus', [r.rest, r.wrote, r.reads], [{}, true, 0]); }
same('Cloud', (await create({ parent: ' sec-1 ' })).rest, { parent: { key: 'SEC-1' } });
same('Cloud, adresse collée', (await create({ parent: 'https://j.test/browse/SEC-1?focus=2' })).rest, { parent: { key: 'SEC-1' } });
const bad = await create({ parent: 'mon epic' });
verify('clé illisible : dite, rien d’écrit', /« mon epic » illisible/.test(bad.said), !bad.wrote);
cloud = false;
same('Data Center : Epic Link', (await create({ parent: 'SEC-1' })).rest, { customfield_10008: 'SEC-1' });
same('Data Center, sous-tâche : parent', (await create({ parent: 'SEC-1', issue_type: 'sous-tâche' })).rest, { parent: { key: 'SEC-1' } });
epicField = false;
const none = await create({ parent: 'SEC-1' });
verify('Data Center sans Epic Link : dit, rien d’écrit', /pas de champ « Epic Link »/.test(none.said), !none.wrote);
