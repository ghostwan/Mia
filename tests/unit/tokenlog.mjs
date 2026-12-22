// Historique de consommation (lib/tokenlog.js) : comptage, composition de l'entrée, périodes, pistes d'économie.
import assert from 'node:assert';

let store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => { await new Promise((r) => setTimeout(r, 1)); return Object.fromEntries([].concat(k ?? Object.keys(store)).filter((x) => x in store).map((x) => [x, structuredClone(store[x])])); },
  set: async (o) => { Object.assign(store, structuredClone(o)); },
} } };
const { recordUsage, readUsage, messageParts, contextTokens, shareInput, periods, flatten, total, groupBy, savings, usageFromSync, usageToSync, keptMonths, tokensOf } = await import('../../lib/tokenlog.js');
const test = async (label, fn) => { await fn(); console.log('✓', label); };
const at = new Date(2026, 11, 22, 10).getTime();
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

await test('réglages d’avant (sans usage.history) : compté ; décoché : rien', async () => {
  store = { settings: { usage: { meter: false } } };
  await recordUsage({ use: 'chat', engine: 'custom', model: 'm', conv: 'c1', usage: { input: 1000, output: 100, cached: 400 }, at });
  assert.deepStrictEqual(Object.values(store['tokenUsage-2026-12'].rows), [{ n: 1, in: 1000, out: 100, hit: 400 }]);
  store = { settings: { usage: { history: false } } };
  await recordUsage({ use: 'chat', engine: 'custom', usage: { input: 1000, output: 100 }, at });
  assert.deepStrictEqual(Object.keys(store), ['settings']);
});

await test('appels simultanés : aucun compteur perdu', async () => {
  store = {};
  await Promise.all(Array.from({ length: 20 }, () => recordUsage({ use: 'watch', engine: 'custom', model: 'm', usage: { input: 10, output: 1 }, at })));
  const { own } = await readUsage(at);
  assert.strictEqual(own.length, 1);
  assert.deepStrictEqual(own[0].rows['22|watch|custom|m'], { n: 20, in: 200, out: 20 });
});

await test('jamais de texte stocké, estimation signalée si le fournisseur ne dit rien', async () => {
  store = {};
  const messages = [{ role: 'system', content: 'SECRET '.repeat(100) }, { role: 'user', content: 'SECRET question' }];
  await recordUsage({ use: 'chat', engine: 'custom', model: 'm', parts: messageParts(messages), output: 'SECRET réponse', at });
  assert(!JSON.stringify(store).includes('SECRET'));
  const [cell] = Object.values(store['tokenUsage-2026-12'].rows);
  assert(cell.est === 1 && cell.in > 190 && cell.out > 0);
});

await test('composition : page jointe séparée du texte tapé, total égal à l’entrée rapportée', () => {
  const conv = [{ role: 'user', text: 'Résume', api: `${'page '.repeat(720)}Résume` }];
  const ctx = contextTokens(conv);
  assert.strictEqual(ctx, 1000);
  const parts = messageParts([{ role: 'system', content: 'x'.repeat(360) }, { role: 'user', content: conv[0].api }, { role: 'tool', content: 'y'.repeat(720) }], [], ctx);
  assert.deepStrictEqual(parts, { sys: 100, tools: 0, chat: 2, ctx: 1000, res: 200 });
  const shared = shareInput(parts, 2604);
  assert(Math.abs(sum(shared) - 2604) <= 2 && shared.ctx === 2000);
});

await test('agent local : ce que Mia n’a pas envoyé lui revient', () => {
  assert.deepStrictEqual(shareInput({ sys: 1000, tools: 2000 }, 40000, { agent: true, used: 10000 }), { sys: 4000, tools: 8000, agent: 28000 });
});

await test('requêtes premium : multiplicateur annoncé par la CLI Copilot', async () => {
  store = { cliModels: { copilot: [{ id: 'gros', cost: 3 }] } };
  await recordUsage({ use: 'chat', engine: 'copilot', model: 'gros', usage: { input: 10, output: 1 }, at });
  await recordUsage({ use: 'chat', engine: 'claude', model: 'gros', usage: { input: 10, output: 1 }, at });
  assert.strictEqual(total(flatten((await readUsage(at)).own, 'day').rows).prem, 3);
});

await test('jour, mois, trimestre : mêmes totaux, passage d’année compris', () => {
  const items = [['2026-12', '22'], ['2026-12', '01'], ['2026-10', '05'], ['2025-12', '31']].map(([month, d]) => ({ id: `${month}-${d}`, month, rows: { [`${d}|chat|custom|m`]: { n: 1, in: 100 } } }));
  const by = (unit) => Object.fromEntries(groupBy(flatten(items, unit).rows, (r) => r.bucket).map((g) => [g.key, g.cell.in]));
  assert.deepStrictEqual(by('day'), { '2026-12-22': 100, '2026-12-01': 100, '2026-10-05': 100, '2025-12-31': 100 });
  assert.deepStrictEqual(by('month'), { '2026-12': 200, '2026-10': 100, '2025-12': 100 });
  assert.deepStrictEqual(by('quarter'), { '2026-T4': 300, '2025-T4': 100 });
  assert.strictEqual(periods('day', at).at(-1).key, '2026-12-22');
  assert.strictEqual(periods('day', at).length, 30);
  assert.deepStrictEqual(periods('month', new Date(2026, 0, 31).getTime()).slice(-2).map((p) => p.key), ['2025-12', '2026-01']);
  assert.deepStrictEqual(periods('quarter', new Date(2026, 1, 1).getTime()).slice(-2).map((p) => p.key), ['2025-T4', '2026-T1']);
});

await test('pistes : les plus gros enjeux d’abord, rien si l’usage est faible', () => {
  const row = (use, family, cell) => ({ bucket: 'x', use, family, engine: 'custom', model: 'm', cell });
  assert.deepStrictEqual(savings({ rows: [row('chat', 'chat', { n: 1, in: 1000, tools: 900 })], convs: [] }), []);
  const rows = [row('chat', 'chat', { n: 4, in: 400000, out: 1000, tools: 150000 }), row('watch', 'bg', { n: 90, in: 200000 })];
  const tips = savings({ rows, convs: [{ bucket: 'x', conv: 'c1', cell: { n: 4, in: 400000 } }] });
  assert.deepStrictEqual(tips.map((t) => t.id), ['conv', 'bg', 'tools']);
  assert.strictEqual(tips[0].value, 100000);
  const cr = [row('cr', 'cr', { n: 2, in: 100000 })];
  assert.deepStrictEqual(savings({ rows: cr, convs: [] }, { provider: 'custom' }).map((t) => t.id), ['task']);
  assert.deepStrictEqual(savings({ rows: cr, convs: [] }, { provider: 'custom', taskModels: { cr: { custom: 'mini' } } }), []);
});

await test('synchronisation : les mois des autres sont rangés à part, les miens jamais écrasés ; 36 mois gardés', async () => {
  store = {};
  await recordUsage({ use: 'chat', engine: 'custom', usage: { input: 500, output: 0 }, at });
  const [mine] = await usageToSync(at);
  const other = { id: '2026-12-autre', month: '2026-12', device: 'autre', updatedAt: 1, rows: { '22|chat|custom|': { n: 1, in: 7 } }, convs: {} };
  await usageFromSync([{ ...mine, rows: {} }, other]);
  assert.strictEqual(tokensOf(total(flatten(await usageToSync(at), 'day').rows)), 507);
  assert.deepStrictEqual(keptMonths([other, { month: '2020-01' }], at), [other]);
});
