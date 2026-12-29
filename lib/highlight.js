// Coloration des blocs de code, sans dépendance : une expression par famille de langages repère commentaires, chaînes,
// nombres et mots-clés ; le reste garde la couleur du texte. Volontairement approximatif (pas d'analyse grammaticale).
// Le texte n'est jamais modifié : chaque morceau est échappé, puis entouré d'un <span class="hl-…"> (lib/highlight.css).

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const span = (cls, s) => (cls ? `<span class="hl-${cls}">${esc(s)}</span>` : esc(s));
const words = (s) => new Set(s.split(' '));
const MAX = 50000; // au-delà, texte brut : la réponse est redessinée à chaque morceau reçu

// Le nom de chaque groupe donne la classe : c commentaire, s chaîne, n nombre ou constante, k mot-clé, f appel, t type ou
// balise, p propriété ou variable, d ligne retirée. « w » (mot) se classe d'après les mots-clés du langage.
const NUM = String.raw`(?<n>\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[a-zA-Z]{0,3}\b)`;
const WORD = String.raw`(?<w>@?[\p{L}_$][\p{L}\d_$]*)`;
const DQ = String.raw`"(?:\\.|[^"\\\n])*"`;
const SQ = String.raw`'(?:\\.|[^'\\\n])*'`;
const SLASH = String.raw`\/\/.*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S]))`;
const rule = (flags, ...parts) => new RegExp(parts.join('|'), `gu${flags}`);

const CONST = words('true false null nullptr NULL undefined NaN Infinity nil None True False this self super it');
const C_LIKE = rule('m', `(?<c>${SLASH})`, String.raw`(?<s>"""[\s\S]*?(?:"""|$(?![\s\S]))|${DQ}|${SQ})`, NUM, WORD);
// C, C++, C# : directives du préprocesseur, et le fichier entre chevrons de #include.
const C_PRE = rule('m', String.raw`(?<k>^[ \t]*#[ \t]*[a-z]+\b)`, C_LIKE.source.replace('(?<s>', String.raw`(?<s>(?<=^[ \t]*#[ \t]*(?:include|import)[ \t]*)<[^>\n]+>|`));
// Expression régulière : seulement là où une division est impossible (après un opérateur, une parenthèse ou return).
const JS = rule('m', `(?<c>${SLASH})`,
  String.raw`(?<s>\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$(?![\s\S]))|${DQ}|${SQ}|(?<=(?:^|[=(,:[!&|?{};>]|\breturn)[ \t]*)\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n[])+\/[a-z]*)`, NUM, WORD);
const PY = rule('m', '(?<c>#.*)', String.raw`(?<s>"""[\s\S]*?(?:"""|$(?![\s\S]))|'''[\s\S]*?(?:'''|$(?![\s\S]))|${DQ}|${SQ})`, NUM, WORD);
const PHP = rule('m', String.raw`(?<c>${SLASH}|#(?!\[).*)`, `(?<s>${DQ}|${SQ})`, String.raw`(?<p>\$\w+)`, NUM, WORD);
const SQL = rule('m', String.raw`(?<c>--.*|\/\*[\s\S]*?(?:\*\/|$(?![\s\S])))`, `(?<s>'(?:''|[^'])*')`, NUM, WORD);

const JS_WORDS = 'as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static switch throw try typeof var void while with yield';
const TS_WORDS = `${JS_WORDS} abstract any boolean declare enum implements interface keyof namespace never number private protected public readonly satisfies string type unknown`;
const JAVA_WORDS = 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public record return sealed short static switch synchronized throw throws transient try var void volatile while';
const C_WORDS = 'alignas auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern float for friend goto if inline int long namespace new operator override private protected public register return short signed sizeof static struct switch template throw try typedef typename union unsigned using virtual void volatile while';
const code = (re, list, more = {}) => ({ re, words: words(list), ...more });

const LANGS = {
  js: code(JS, JS_WORDS),
  ts: code(JS, TS_WORDS),
  java: code(C_LIKE, JAVA_WORDS),
  kotlin: code(C_LIKE, 'abstract actual annotation as break by catch class companion const constructor continue crossinline data do else enum expect external final finally for fun if import in infix init inline inner interface internal is lateinit noinline object open operator out override package private protected public reified return sealed suspend tailrec throw try typealias val value var vararg when where while'),
  groovy: code(C_LIKE, `${JAVA_WORDS} as def in trait`),
  c: code(C_PRE, C_WORDS),
  csharp: code(C_PRE, `${C_WORDS} abstract as async await base decimal event foreach get in interface internal is lock object out params partial readonly record ref sealed set string var where yield`),
  go: code(JS, 'any bool break byte case chan const continue default defer else error fallthrough float64 for func go goto if import int int64 interface map package range return rune select string struct switch type var'),
  rust: code(rule('m', `(?<c>${SLASH})`, String.raw`(?<s>${DQ}|'(?:\\[^'\n]+|[^'\\\n])')`, NUM, WORD), 'as async await bool break const continue crate dyn else enum extern f32 f64 fn for i32 i64 if impl in let loop match mod move mut pub ref return static str struct trait type u8 u32 u64 unsafe use usize where while'),
  swift: code(C_LIKE, 'actor any as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough fileprivate final for func get guard if import in init inout internal is lazy let mutating open override private protocol public repeat return set some static struct subscript switch throw throws try typealias var weak where while'),
  dart: code(C_LIKE, `${JS_WORDS} abstract bool double dynamic enum factory final implements int late mixin num part required String`),
  php: code(PHP, 'abstract array as bool break case catch class clone const continue declare default do echo else elseif enum extends final finally fn for foreach function global if implements include instanceof int interface match namespace new private protected public readonly require require_once return static string switch throw trait try use var void while yield'),
  python: code(PY, 'and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield'),
  ruby: code(PY, 'alias and begin break case class def defined do else elsif end ensure for if in module next not or raise redo require rescue retry return then undef unless until when while yield'),
  sql: code(SQL, 'add all alter and any as asc begin between by case cascade check column commit constraint create cross default delete desc distinct drop else end except exists foreign from full group having if in index inner insert intersect into is join key left like limit not null offset on or order outer over partition primary references returning right rollback select set table then transaction truncate union unique update using values view when where with bigint boolean char date decimal int integer numeric text timestamp varchar', { fold: true }),
  shell: code(rule('m',
    String.raw`(?<c>(?<=^|\s)#.*)`, String.raw`(?<s>"(?:\\[\s\S]|[^"\\])*"|'[^']*')`,
    String.raw`(?<p>\$(?:\{[^}\n]*\}|\w+|[@#?*!$])|(?<![\w-])[A-Za-z_]\w*(?==)|(?<=\s)--?[A-Za-z][\w-]*)`,
    // Commande : premier mot d'une ligne (« $ » d'invite compris), ou après |, ;, & ou « ( » ; pas la suite d'une ligne coupée par « \ ».
    String.raw`(?<f>(?<=(?:^|[|;&(]|^\$ |\b(?:sudo|then|do|else) )[ \t]*(?:\w+=\S* )?)(?<!\\\n[ \t]*)(?!(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|function|return|export|local)\b)[A-Za-z_.\/~][\w.\/~-]*)`,
    '(?<w>[A-Za-z_][\\w-]*)'), 'if then else elif fi for in while until do done case esac function return export local', { plain: true }),
  json: { re: rule('m', `(?<c>${SLASH})`, String.raw`(?<p>${DQ}(?=\s*:))`, `(?<s>${DQ})`, String.raw`(?<n>-?\b\d[\d.eE+-]*|\b(?:true|false|null)\b)`) },
  yaml: { re: rule('m', String.raw`(?<c>(?<=^|\s)#.*)`, String.raw`(?<p>(?<=^[ \t]*(?:- +)*)(?:${DQ}|[\p{L}_$.\/][^\s:#"']*)(?=:(?:\s|$)))`, `(?<s>${DQ}|${SQ})`, String.raw`(?<n>(?<=[\s[,])(?:-?\d[\d.]*|true|false|null|yes|no)(?=[\s,\]]|$))`) },
  ini: { re: rule('m', '(?<c>(?<=^|\\s)[#;].*)', String.raw`(?<t>^[ \t]*\[.*\])`, String.raw`(?<p>^[ \t]*[\w."-]+(?=[ \t]*=))`, `(?<s>${DQ}|${SQ})`, String.raw`(?<n>\b(?:\d[\d.]*|true|false)\b)`) },
  css: { re: rule('mi', String.raw`(?<c>\/\*[\s\S]*?(?:\*\/|$(?![\s\S]))|(?<=^|\s)\/\/.*)`, `(?<s>${DQ}|${SQ})`, String.raw`(?<k>@[\w-]+|!important)`,
    String.raw`(?<p>(?<![\w-])(?:--|\$)?[a-z][\w-]*(?=\s*:[^{}\n]*(?:[;}]|$)))`, String.raw`(?<n>#[\da-f]{3,8}\b|(?<![\w-])-?(?:\d*\.)?\d+(?:[a-z]+\b|%)?)`, String.raw`(?<t>[.#][a-z_][\w-]*)`, String.raw`(?<f>[a-z][\w-]*(?=\())`) },
  diff: { re: rule('m', String.raw`(?<c>^(?:@@|diff |index |\+\+\+ |--- ).*)`, String.raw`(?<s>^\+.*)`, '(?<d>^-.*)') },
};

const ALIASES = {
  js: 'javascript jsx mjs cjs node', ts: 'typescript tsx', kotlin: 'kt kts', groovy: 'gradle', c: 'cpp c++ cc h hpp objc objective-c',
  csharp: 'cs c#', go: 'golang', rust: 'rs', python: 'py python3', ruby: 'rb', shell: 'bash sh zsh fish console terminal', json: 'json5 jsonc jsonl',
  yaml: 'yml', ini: 'toml properties conf env dotenv', css: 'scss less sass', html: 'xml svg vue svelte xhtml', diff: 'patch', sql: 'postgresql postgres mysql sqlite plsql',
};
const BY_NAME = new Map(Object.keys({ ...LANGS, html: 1 }).map((k) => [k, k]));
for (const [k, list] of Object.entries(ALIASES)) for (const a of list.split(' ')) BY_NAME.set(a, k);

function wordClass(w, lang, text, end) {
  const key = lang.fold ? w.toLowerCase() : w;
  if (lang.words.has(key)) return 'k';
  if (lang.plain) return '';
  if (CONST.has(w)) return 'n';
  if (w[0] === '@') return 't';
  if (text[end] === '(') return 'f';
  return /^\p{Lu}/u.test(w) && !lang.fold ? 't' : '';
}

function paint(text, lang) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(lang.re)) {
    const [cls, s] = Object.entries(m.groups).find(([, v]) => v !== undefined);
    const end = m.index + s.length;
    out += esc(text.slice(last, m.index)) + span(cls === 'w' ? wordClass(s, lang, text, end) : cls, s);
    last = end;
  }
  return out + esc(text.slice(last));
}

// Balises : le nom, puis les attributs ; le contenu de <script> et <style> suit son propre langage.
const TAG = /(<!--[\s\S]*?(?:-->|$))|(<[/?!]?[A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)(>?)/g;
const ATTR = /([^\s=/"'?]+)(?=\s*=|\s|\/|\?|$)|("[^"]*"|'[^']*')/g;
function paintMarkup(text) {
  let out = '';
  let last = 0;
  TAG.lastIndex = 0;
  for (let m; (m = TAG.exec(text));) {
    out += esc(text.slice(last, m.index));
    last = TAG.lastIndex;
    if (m[1]) { out += span('c', m[1]); continue; }
    let at = 0;
    let attrs = '';
    for (const a of m[3].matchAll(ATTR)) { attrs += esc(m[3].slice(at, a.index)) + span(a[1] ? 'p' : 's', a[0]); at = a.index + a[0].length; }
    out += span('k', m[2]) + attrs + esc(m[3].slice(at)) + (m[4] && span('k', m[4]));
    const inner = m[4] && !m[3].endsWith('/') && /^<(script|style)$/i.exec(m[2]);
    if (inner) {
      const close = text.slice(last).search(new RegExp(`</${inner[1]}`, 'i'));
      const end = close < 0 ? text.length : last + close;
      out += paint(text.slice(last, end), inner[1].toLowerCase() === 'style' ? LANGS.css : LANGS.js);
      TAG.lastIndex = last = end;
    }
  }
  return out + esc(text.slice(last));
}

/** HTML (échappé) d'un bloc de code ; `info` = ce qui suit ``` (« js », « kotlin title=… »). Langage inconnu ou absent : texte brut. */
export function highlightCode(text, info) {
  const name = BY_NAME.get(/^[\w+#-]*/.exec(String(info || '').trim().toLowerCase())[0]);
  if (!name || text.length > MAX) return esc(text);
  return name === 'html' ? paintMarkup(text) : paint(text, LANGS[name]);
}

/** Retire la coloration d'un HTML rendu : le texte copié dans Teams ou Word n'emporte pas les couleurs de Mia. */
export const stripHighlight = (html) => html.replace(/<span class="hl-\w">([^<]*)<\/span>/g, '$1');
