// Rendu Markdown : bloc de code clôturé en retrait sous une puce de liste (affiché comme un bloc, dans la puce),
// sans déplacer les numéros de ligne des cases à cocher ni toucher aux blocs en début de ligne.
import assert from 'node:assert';
import { renderMarkdown, stripStyles, clipboardHtml } from '../../lib/markdown.js';
import { stripHighlight } from '../../lib/highlight.js';

const count = (html, re) => (html.match(re) || []).length;
const src = [
  'Lance l’une de ces commandes :',
  '',
  '- **Lier un appareil** (le plus simple) :',
  '  ```bash',
  '  signal-cli link -n "MacBook"',
  '    --verbose <x>',
  '  ```',
  '  La commande affiche un lien.',
  '- **Enregistrer un numéro** : `signal-cli register`.',
  '',
  'Fin.',
].join('\n');
let html = renderMarkdown(src);
assert.ok(!html.includes('```'), 'aucune clôture affichée en texte');
assert.strictEqual(count(html, /<div class="code shell">/g), 1, 'bloc de commandes repéré (bouton « Lancer » du chat)');
assert.ok(!renderMarkdown('```js\nx\n```').includes('shell'), 'un autre langage n’est pas une commande');
assert.ok(html.includes('<span>bash</span>') && html.includes('copy-code'), 'langage et bouton Copier');
assert.ok(stripHighlight(html).includes('<pre><code>signal-cli link -n &quot;MacBook&quot;\n  --verbose &lt;x&gt;</code></pre>'), 'retrait de l’ouverture retiré, le reste gardé, contenu échappé');
assert.strictEqual(count(html, /<ul>/g), 1, 'une seule liste : le bloc ne la coupe pas');
assert.strictEqual(count(html, /<li>/g), 2);
assert.ok(/<li><strong>Lier un appareil<\/strong>[^]*<div class="code shell">[^]*<\/div>La commande affiche un lien\.<\/li>/.test(html), 'bloc dans la puce, suivi de sa ligne de texte');
assert.ok(html.endsWith('<p>Fin.</p>'));

// Contenu qui ressemble à du Markdown : jamais interprété.
html = renderMarkdown('1. Étape\n   ```\n   - pas une puce\n   # pas un titre\n   | a | b |\n   ```\n2. Suite');
assert.ok(html.includes('<code>- pas une puce\n# pas un titre\n| a | b |</code>') && !/<h1|<table/.test(html));
assert.strictEqual(count(html, /<ol>/g), 1, 'la numérotation continue après le bloc');
assert.strictEqual(count(html, /<li>/g), 2);

// Réponse en cours d'écriture (bloc pas encore fermé) et bloc en retrait hors liste.
html = renderMarkdown('- a\n  ```sh\n  ls');
assert.ok(stripHighlight(html).includes('<code>ls</code>') && !html.includes('```'));
html = renderMarkdown('Texte\n\n  ```\n  x\n  ```\n\nAprès');
assert.ok(html.includes('<p>Texte</p><div class="code">') && html.includes('<code>x</code>') && html.endsWith('<p>Après</p>'));

// Cases à cocher : leur numéro de ligne dans le texte d'origine ne bouge pas.
html = renderMarkdown('- [ ] un\n  ```\n  code\n  ```\n- [x] deux\n\n```js\nz\n```\n\n- [ ] trois', { tasks: true });
assert.deepStrictEqual([...html.matchAll(/data-line="(\d+)"/g)].map((m) => m[1]), ['0', '4', '10']);
assert.strictEqual(count(html, /<div class="code">/g), 2);

// Blocs en début de ligne : inchangés ; un bloc en retrait ne devient jamais un graphique ou un widget.
assert.ok(renderMarkdown('```js\nconst a = 1;\n```').includes('<span>js</span>'));
html = renderMarkdown('- voir\n  ```graphique\n  {"type":"barres"}\n  ```', { visuals: true });
assert.ok(!html.includes('<figure') && html.includes('<span>graphique</span>'));
// Liens vers les pages de Mia : jamais un détour vers une autre page (Chrome normaliserait le chemin).
const page = `chrome-extension://${'a'.repeat(32)}/`;
assert.ok(renderMarkdown(`[To-do](${page}todo/todo.html?tab=a..b)`).includes(`href="${page}todo/todo.html`));
for (const path of ['todo/../sidepanel/sidepanel.html?ctx=link', 'viewer/%2e%2e/record/recorder.html?people=x', 'viewer/.%2E/options/options.html', 'todo/..\\sidepanel/sidepanel.html']) {
  html = renderMarkdown(`[Ouvrir ma to-do](${page}${path})`);
  assert.ok(!html.includes('<a ') && html.includes('Ouvrir ma to-do'), path);
}
// Conversation de Mia : ?conv= seul ; un autre paramètre du chat (demande à lancer) reste du texte.
assert.ok(renderMarkdown(`[monthly](${page}sidepanel/sidepanel.html?conv=7b9f864a-dac1-4db6)`).includes(`href="${page}sidepanel/sidepanel.html?conv=7b9f864a-dac1-4db6"`));
for (const q of ['', '?ctx=link&ref=x', '?conv=a&ctx=link', '?ctx=link&conv=a', '?conv=a#x', '?conv=']) assert.ok(!renderMarkdown(`[x](${page}sidepanel/sidepanel.html${q})`).includes('<a '), q);
// Souligné et couleurs : noms de la liste seulement, jamais un autre attribut ; le code et le texte ordinaire ne bougent pas.
html = renderMarkdown('<u>a</u> <span color="red">**b** <u>c</u></span> <b>d</b>e <i>f</i>');
assert.ok(html.includes('<u>a</u>') && /<span data-color="red" style="color:var\(--c-red,#c92a2a\)"><strong>b<\/strong> <u>c<\/u><\/span>/.test(html) && html.includes('<strong>d</strong>e <em>f</em>'));
for (const bad of ['<span color="red;x">a</span>', '<span color="red" onclick="x">a</span>', '<span style="x">a</span>', '<u onclick="x">a</u>', '<img src=x>', '<u>seul']) assert.ok(!/<(span|u|img)/.test(renderMarkdown(bad)), bad);
assert.ok(renderMarkdown('`<u>a</u>`').includes('<code>&lt;u&gt;a&lt;/u&gt;</code>'));
assert.ok(renderMarkdown('<u>https://a.test/x</u>').includes('<u><a href="https://a.test/x"'));
assert.ok(clipboardHtml('<span color="blue">a</span>').includes('<span style="color:#1c64c8">a</span>'));
assert.strictEqual(stripStyles('<u>a</u> <span color="red">b</span> `<u>c</u>`'), 'a b `<u>c</u>`');
console.log('markdown OK');
