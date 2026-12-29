// Coloration des blocs de code : le texte est toujours rendu intact et échappé, quel que soit le langage.
import assert from 'node:assert';
import { highlightCode, stripHighlight } from '../../lib/highlight.js';
import { renderMarkdown, clipboardHtml } from '../../lib/markdown.js';

const has = (html, cls, text) => assert.ok(html.includes(`<span class="hl-${cls}">${text}</span>`), `${cls} « ${text} » dans ${html}`);
const not = (html, text) => assert.ok(!html.includes(text), `« ${text} » en trop dans ${html}`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let h = highlightCode('function neRienFaire(chose) {\n  const r = `a ${chose}`;\n  return r; // après mûre réflexion\n}', 'js');
has(h, 'k', 'function'); has(h, 'f', 'neRienFaire'); has(h, 'k', 'const'); has(h, 's', '`a ${chose}`'); has(h, 'c', '// après mûre réflexion');
h = highlightCode('const u = "http://x"; const q = a / b / c; s.replace(/"\\/[/]/g, 1)', 'jsx');
has(h, 's', '&quot;http://x&quot;'); has(h, 's', '/&quot;\\/[/]/g'); assert.ok(h.includes('a / b / c'), 'une division n’est pas une expression régulière');
h = highlightCode('@Composable\nsuspend fun lire(id: Int = 42): Flow<String>? = null', 'kotlin');
has(h, 't', '@Composable'); has(h, 'k', 'fun'); has(h, 'f', 'lire'); has(h, 't', 'Int'); has(h, 'n', '42'); has(h, 'n', 'null');
h = highlightCode('def f():\n    """Doc\n    # pas un commentaire"""\n    return None # fin', 'py');
has(h, 's', '&quot;&quot;&quot;Doc\n    # pas un commentaire&quot;&quot;&quot;'); has(h, 'c', '# fin');
h = highlightCode('{ "a": "b", "n": -1.5, "ok": true }', 'json');
has(h, 'p', '&quot;a&quot;'); has(h, 's', '&quot;b&quot;'); has(h, 'n', '-1.5'); has(h, 'n', 'true');
h = highlightCode('$ sudo apt install -y foo | grep "x y" # note\nA=1 curl https://x.fr/#ancre \\\n  suite $HOME', 'bash');
has(h, 'f', 'apt'); has(h, 'f', 'grep'); has(h, 'f', 'curl'); has(h, 'p', '-y'); has(h, 'p', '$HOME'); has(h, 'c', '# note'); not(h, '>suite<'); not(h, '>#ancre');
h = highlightCode("select Nom from t where x = 'it''s' -- fin", 'SQL');
has(h, 'k', 'select'); has(h, 's', "'it''s'"); has(h, 'c', '-- fin');
h = highlightCode('<a href="x" hidden>l\'été</a><script>const a = 1;</script><!-- fin -->', 'html');
has(h, 'k', '&lt;a'); has(h, 'p', 'href'); has(h, 's', '&quot;x&quot;'); has(h, 'p', 'hidden'); has(h, 'k', 'const'); has(h, 'c', '&lt;!-- fin --&gt;');
h = highlightCode('a:hover { color: #fff; margin: 0 4px }', 'css');
has(h, 'p', 'color'); has(h, 'n', '#fff'); has(h, 'n', '4px'); not(h, 'hl-p">a<');
h = highlightCode('# c\nurl: http://x # d\nn: 3\nok: true', 'yml');
has(h, 'p', 'url'); has(h, 'c', '# d'); has(h, 'n', '3'); has(h, 'n', 'true');
h = highlightCode('@@ -1 +1 @@\n-a\n+b\n c', 'diff');
has(h, 'd', '-a'); has(h, 's', '+b');
h = highlightCode("fn f<'a>(x: &'a str) -> char { 'x' }", 'rust');
has(h, 's', "'x'"); has(h, 'k', 'str');

h = highlightCode('#include <stdio.h>\n  # define MAX 10\nif (a <b> c) p = nullptr;', 'c++');
has(h, 'k', '#include'); has(h, 's', '&lt;stdio.h&gt;'); has(h, 'k', '  # define'); has(h, 'n', '10'); has(h, 'n', 'nullptr'); not(h, '>&lt;b&gt;<');
h = highlightCode('guard let a = f("b") else { return nil }', 'swift');
has(h, 'k', 'guard'); has(h, 'f', 'f'); has(h, 'n', 'nil');

// Langage absent, inconnu ou nommé comme une propriété d'objet, bloc très long : texte brut, échappé.
for (const l of ['', undefined, 'text', 'constructor', '__proto__']) assert.strictEqual(highlightCode('if <b> "x"', l), 'if &lt;b&gt; &quot;x&quot;');
assert.ok(!highlightCode('const a;\n'.repeat(9000), 'js').includes('<span'));

// Dans tous les langages : le texte ressort identique, sans HTML actif, même coupé n'importe où (réponse en cours d'écriture).
const tricky = '<img src=x onerror="a()"> & "é\\" \'b `c ${d} /* e\n// f\n# g -- h\n<script>i="</script>"</style>\n@@ "" \'\' """j\n--k: 1px;l=/m/;$n\n+o\n<!-- p';
for (const l of 'js ts java kotlin groovy c csharp go rust swift dart php python ruby sql bash json yaml ini css html diff'.split(' ')) {
  for (let i = 0; i <= tricky.length; i++) {
    const src = tricky.slice(0, i);
    assert.strictEqual(stripHighlight(highlightCode(src, l)), esc(src), `${l}, coupé à ${i}`);
  }
}
// Temps : lignes piégées (guillemets jamais fermés, longues suites) sans emballement.
for (const l of ['js', 'c', 'python', 'bash', 'html', 'css', 'yaml', 'sql', 'json', 'ini']) {
  for (const bit of ['"\\', "'\\", '<a ', '/*', '- ', ' ', 'a:', '<!--', 'a-', '`', '/']) {
    const t = performance.now();
    highlightCode(bit.repeat(Math.floor(20000 / bit.length)), l);
    const ms = performance.now() - t;
    assert.ok(ms < 1500, `${l} « ${bit} » : ${Math.round(ms)} ms`);
  }
}

// Le chat colore ; la copie n'emporte ni classe ni couleur.
assert.ok(renderMarkdown('```js\nconst x = 1;\n```').includes('<span class="hl-k">const</span>'));
assert.ok(clipboardHtml('```js\nconst x = "<b>";\n```').includes('<code>const x = &quot;&lt;b&gt;&quot;;</code>'));
console.log('Coloration du code : OK');
