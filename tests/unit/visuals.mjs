// Visuels des réponses : repères, extrait retrouvé mot pour mot, graphiques, modèle d'images, secret jamais synchronisé.
import assert from 'node:assert/strict';
import { placeVisuals, plainVisuals, findPassage, passageUrl, docsOf, parseChart, drawChart, ticks, chartMarkdown, visualMark } from '../../lib/visuals.js';
import { renderMarkdown } from '../../lib/markdown.js';
import { pickImageModel, imageKey, imagesOn } from '../../lib/imagegen.js';
import { renderContextBlocks } from '../../lib/context.js';
import { slimConversation, mergeState } from '../../lib/sync.js';
import { DEFAULT_SETTINGS } from '../../lib/storage.js';

// Repères : seuls sur leur ligne ; oubliés, ils vont à la fin ; sans visuel, rien ne change.
const v = { id: 'abc12345', kind: 'excerpt', title: 'Guide [v2]', url: 'https://ex.com/g', text: 'Ligne un\nLigne deux' };
const visuals = { [v.id]: v };
const mark = visualMark(v);
assert.equal(mark, '![Guide v2](mia-visuel:abc12345)');
assert.equal(placeVisuals('Bonjour', undefined), 'Bonjour');
assert.equal(placeVisuals('Bonjour', visuals), `Bonjour\n\n${mark}`);
assert.equal(placeVisuals('', visuals), mark);
assert.equal(placeVisuals(`Voici ${mark} et la suite`, visuals), `Voici \n\n${mark}\n\n et la suite`);
assert.equal(placeVisuals(`A\n\n${mark}\n\nB`, visuals), `A\n\n${mark}\n\nB`);
// Affichage : une figure vide à remplir dans le chat, le titre ailleurs.
assert.match(renderMarkdown(mark, { visuals: true }), /^<figure class="visual" data-kind="ref" data-title="Guide v2" data-id="abc12345"><\/figure>$/);
assert.equal(renderMarkdown(mark), '<p><em>Guide v2</em></p>');
const evil = '```svg\n<svg onload="alert(1)"><script>x</script></svg>\n```';
assert.ok(!/<svg|<script/.test(renderMarkdown(evil, { visuals: true })));
assert.match(renderMarkdown('```svg\n<svg>', { visuals: true }), /data-kind="drawing".*data-open="1"/);
assert.ok(!/data-open/.test(renderMarkdown(evil, { visuals: true })));
assert.match(renderMarkdown('```xml\n<svg/>\n```', { visuals: true }), /class="code"/);
assert.match(renderMarkdown('```graphique\n{}\n```'), /class="code"/);
assert.match(renderMarkdown(`Texte\n\n${mark}\n\n- [ ] a`, { visuals: true, tasks: true }), /data-line="4"/);

// Extrait : espaces, guillemets et casse indifférents ; c'est le texte de la source qui est rendu.
const src = 'Article 4.\n\nLe  client peut résilier « à tout moment »,\nsous réserve d’un préavis de 30 jours. Fin.';
assert.equal(findPassage(src, 'le client peut résilier "à tout moment", sous réserve d\'un préavis'), 'Le client peut résilier « à tout moment »,\nsous réserve d’un préavis');
assert.equal(findPassage(src, 'Le client peut résilier sous 15 jours'), null);
assert.equal(findPassage(src, 'Article 4. […] préavis de 30 jours'), 'Article 4. […] préavis de 30 jours');
assert.equal(findPassage(src, 'préavis de 30 jours […] Article 4.'), null);
assert.equal(findPassage('İstanbul est belle au printemps', 'est belle au printemps'), 'est belle au printemps'); // minuscule plus longue
assert.equal(passageUrl('https://ex.com/a', 'court passage-clé'), 'https://ex.com/a#:~:text=court%20passage%2Dcl%C3%A9');
assert.match(passageUrl('https://ex.com/a#s2', 'un deux trois quatre cinq six\nsept huit'), /#s2:~:text=un%20deux%20trois%20quatre%20cinq,sept%20huit$/);
const api = renderContextBlocks({ tabs: [{ tabId: 3, title: 'Un > deux', url: 'https://ex.com/p', text: 'Corps' }], files: [{ name: 'contrat.pdf', text: 'Texte\ndu contrat' }] });
assert.deepEqual(docsOf([{ role: 'user', api: [{ type: 'text', text: `${api}\n\nQuestion` }] }, { role: 'assistant', api: 'x' }, { role: 'user', text: 'sans api' }]),
  [{ kind: 'onglet', title: 'Un > deux', url: 'https://ex.com/p', text: 'Corps' }, { kind: 'fichier', title: 'contrat.pdf', url: '', text: 'Texte\ndu contrat' }]);

// Graphiques.
const chart = (o) => parseChart(JSON.stringify(o));
for (const bad of ['', '{', '[]', '{"type":"radar","series":[{"valeurs":[1]}]}', '{"series":[]}', '{"series":[{"valeurs":[null]}]}', '{"type":"secteurs","series":[{"valeurs":[1,-1]}]}']) assert.throws(() => parseChart(bad), /illisible|inconnu|aucune|négative/);
const c = chart({ type: 'barres', titre: 'Ventes', unite: '€', categories: ['T1', 'T2', 'T3'], series: [{ nom: 'France', valeurs: [1200, '15,5', null] }, { nom: '<b>', valeurs: [3] }] });
assert.deepEqual(c.series[0].values, [1200, 15.5, null]);
assert.deepEqual(c.series[1].values, [3, null, null]);
assert.match(chartMarkdown(c), /\| T2 \| 15,5\u00a0€ \| – \|/);
assert.ok(!drawChart(c, 380).includes('<b>'));
assert.deepEqual(ticks(0, 97), [0, 25, 50, 75, 100]);
assert.deepEqual(ticks(-3, 8), [-5, 0, 5, 10]);
assert.deepEqual(ticks(0, 0), [0, 0.25, 0.5, 0.75, 1]);
// Toutes les formes, à toutes les largeurs, valeurs extrêmes comprises : jamais de coordonnée invalide.
const sets = [[5], [0, 0], [-4, 6, null], [-3, -1], [1e9, 2e9], [0.001, 0.002], Array.from({ length: 60 }, (_, i) => i), [7, 7, 7]];
for (const type of ['barres', 'barres-horizontales', 'courbe', 'aire', 'secteurs']) for (const valeurs of sets) for (const empile of [false, true]) for (const width of [0, 340, 860]) {
  const o = { type, empile, titre: 'Titre '.repeat(20), unite: 'k€', categories: valeurs.map((_, i) => `Catégorie numéro ${i}`), series: [{ nom: 'A', valeurs }, { nom: 'B', valeurs: [...valeurs].reverse() }] };
  if (type === 'secteurs' && !(valeurs.every((x) => x === null || x >= 0) && valeurs.some((x) => x > 0))) continue;
  const svg = drawChart(chart(o), width);
  assert.ok(!/NaN|Infinity|undefined|(?:width|height|r)="-/.test(svg), `${type} ${valeurs.slice(0, 4)} ${width}`);
}
const parts = chart({ type: 'secteurs', categories: [...'abcdefghij'], series: [{ valeurs: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }] });
assert.equal(parts.categories.length, 8); assert.equal(parts.series[0].values.at(-1), 6);
const many = chart({ type: 'courbe', series: Array.from({ length: 10 }, () => ({ valeurs: [1, 2] })) });
assert.match(drawChart(many, 400), /2 autres séries/); assert.equal(chartMarkdown(many).split('\n')[0].split('|').length, 13);

// Sans visuel (copie, Confluence, voix).
const reply = `Avant\n\n\`\`\`graphique\n{"titre":"Ventes","categories":["T1"],"series":[{"valeurs":[3]}]}\n\`\`\`\n\n${mark}\n\n\`\`\`svg\n<svg><title>Plan</title></svg>\n\`\`\``;
const plain = plainVisuals(reply, visuals);
assert.match(plain, /\| T1 \| 3 \|/); assert.match(plain, /> Ligne un\n> Ligne deux\n>\n> — \[Guide \[v2\]\]\(https:\/\/ex\.com\/g\)/); assert.match(plain, /\*\[Dessin : Plan\]\*/);
assert.ok(!/```|mia-visuel/.test(plain));
assert.ok(!/[{|]/.test(plainVisuals(reply, visuals, { speech: true })));
assert.equal(plainVisuals('```js\nx\n```'), '```js\nx\n```');

// Génération d'images : modèle courant le plus récent, clé du bon service, désactivée par défaut.
assert.equal(pickImageModel('gemini', ['gemini-3.1-flash-image', 'gemini-nano-banana-2.1', 'gemini-3-pro-image', 'gemini-3-flash', 'gemini-nano-banana-3-preview']), 'gemini-nano-banana-2.1');
assert.equal(pickImageModel('openai', ['gpt-image-2', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-flare-2026-09-08', 'gpt-image-1-mini', 'gpt-5']), 'gpt-image-2.6-flare');
assert.equal(pickImageModel('openai', ['gpt-5']), '');
assert.equal(imagesOn(DEFAULT_SETTINGS), false); assert.equal(DEFAULT_SETTINGS.visuals, true);
const custom = { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: 'g' };
assert.equal(imageKey({ images: { service: 'gemini', apiKey: '' }, custom }), 'g');
assert.equal(imageKey({ images: { service: 'openai', apiKey: '' }, custom }), '');
// Synchronisation : les visuels suivent la conversation.
assert.deepEqual(slimConversation({ id: 'c', messages: [{ role: 'assistant', text: 'x', api: 'y', visuals }] }).messages[0], { role: 'assistant', text: 'x', visuals });
// La clé des images ne quitte pas l'appareil, sauf option ; celle d'ici survit à la réception de réglages.
const st = (apiKey, settingsUpdatedAt) => ({ settings: { ...DEFAULT_SETTINGS, images: { ...DEFAULT_SETTINGS.images, enabled: true, apiKey } }, settingsUpdatedAt });
for (const [mine, theirs] of [[2, 1], [1, 2]]) {
  const m = mergeState(st('ici', mine), st('', theirs));
  assert.ok(!JSON.stringify(m.remote).includes('"ici"')); assert.equal((m.local.settings || st('ici').settings).images.apiKey, 'ici');
}
assert.ok(JSON.stringify(mergeState(st('ici', 2), st('', 1), Date.now(), { extras: { secrets: true } }).remote).includes('"ici"'));
console.log('visuels : OK');
