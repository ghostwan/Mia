// Icône dessinée par le modèle (lib/convicon.js) : liste blanche du SVG, cas malveillants, et synchronisation.
import { cleanIcon, iconText, ICON_MAX } from '../../lib/convicon.js';
import { mergeState, slimConversation } from '../../lib/sync.js';
import { iconPath } from '../../sidepanel/icons.js';

const ok = (label, cond) => { console.log(label, cond); if (!cond) { console.error('ECHEC', label); process.exitCode = 1; } };
const svg = (inner, attrs = ' viewBox="0 0 24 24"') => `<svg${attrs}>${inner}</svg>`;
const P = '<path d="M12 3v18"/>';

// ---------- Accepté ----------
ok('tracé simple', cleanIcon(svg(P)) === P);
ok('tracé enregistré, sans <svg> : inchangé', cleanIcon(P) === P);
const full = svg(`\n  <path fill="none" stroke='currentColor' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M3 3\n l4 4"></path>\n <circle cx="12" cy="12" r="1.6"/><rect x="3" y="3" width="5" height="5" rx="1"/><ellipse cx="1" cy="1" rx="2" ry="3"/><line x1="1" y1="2" x2="3" y2="4"/><polyline points="1,2 3,4"/><polygon points="1 2 3 4 5 6"/>\n`,
  ' xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"');
const cleaned = cleanIcon(full);
ok('toutes les formes, style retiré', cleaned.startsWith('<path d="M3 3 l4 4"/><circle cx="12" cy="12" r="1.6"/><rect ') && !/fill|stroke|\n/.test(cleaned) && (cleaned.match(/</g) || []).length === 7);
ok('relecture stable', cleanIcon(cleaned) === cleaned);
const solid = '<path d="M3 3h9v9z" fill="currentColor" fill-rule="evenodd" stroke="none"/>';
ok('forme pleine gardée', cleanIcon(svg(solid)) === solid && cleanIcon(solid) === solid);
ok('remplissage hérité du <svg>, blanc = couleur du dessin', cleanIcon(svg(P, ' viewBox="0 0 24 24" fill="white" stroke="none"')) === '<path d="M12 3v18" fill="currentColor" stroke="none"/>');
ok('arcs compacts', !!cleanIcon('<path d="M4 4a2 2 0 012-2h.5-1.5Z"/>'));
for (const name of ['rocket', 'home', 'bug', 'cart', 'palette', 'pages']) ok(`icône du jeu « ${name} » acceptée`, cleanIcon(iconPath(name)) === iconPath(name));

// ---------- Refusé ----------
const bad = {
  'script': svg(`${P}<script>alert(1)</script>`),
  'script seul': '<script>alert(1)</script>',
  'gestionnaire sur <svg>': svg(P, ' viewBox="0 0 24 24" onload="alert(1)"'),
  'gestionnaire sur une forme': svg('<path d="M1 1h2" onclick="alert(1)"/>'),
  'gestionnaire collé par /': svg('<path/onmouseover=alert(1) d="M1 1h2"/>'),
  'gestionnaire en capitales': svg('<path d="M1 1h2" ONCLICK="alert(1)"/>'),
  'foreignObject': svg(`${P}<foreignObject><iframe src="https://x.test"></iframe></foreignObject>`),
  'image externe': svg('<image href="https://x.test/a.png"/>'),
  'use externe': svg('<use href="https://x.test/a.svg#a"/>'),
  'xlink:href': svg('<path d="M1 1h2" xlink:href="javascript:alert(1)"/>'),
  'lien': svg(`<a href="javascript:alert(1)">${P}</a>`),
  'style en élément': svg(`<style>*{background:url(https://x.test)}</style>${P}`),
  'style en attribut': svg('<path d="M1 1h2" style="fill:url(https://x.test)"/>'),
  'classe': svg('<path d="M1 1h2" class="btn"/>'),
  'identifiant': svg('<path d="M1 1h2" id="input"/>'),
  'fill url()': svg('<path d="M1 1h2" fill="url(https://x.test#a)"/>'),
  'couleur propre': svg('<path d="M1 1h2" stroke="#ff0000"/>'),
  'fond propre': svg('<path d="M1 1h2" fill="black"/>'),
  'animation': svg('<path d="M1 1h2"><animate attributeName="d" to="M0 0"/></path>'),
  'set': svg(`${P}<set attributeName="onclick" to="alert(1)"/>`),
  'groupe': svg(`<g>${P}</g>`),
  'transform': svg('<path d="M1 1h2" transform="scale(99)"/>'),
  'texte': svg(`${P}bonjour`),
  'commentaire': svg(`<!-- x -->${P}`),
  'CDATA': svg(`<![CDATA[<script>]]>${P}`),
  'doctype et entité': `<!DOCTYPE svg [<!ENTITY x "y">]>${svg(P)}`,
  'entité dans un attribut': svg('<path d="M1 1h2&#x22; onload=&#x22;x"/>'),
  'sortie de guillemets': svg('<path d="M1 1h2"onload="alert(1)"/>'),
  'chevron dans un attribut': svg('<path d="M1 1><img src=x onerror=alert(1)>"/>'),
  'attribut en double': svg('<path d="M1 1h2" d="M2 2h2"/>'),
  'balise non fermée': svg('<path d="M1 1h2">'),
  'deux svg': svg(P) + svg(P),
  'svg imbriqué': svg(svg(P)),
  'autre espace de noms': svg(P, ' xmlns="http://www.w3.org/1999/xhtml" viewBox="0 0 24 24"'),
  'autre cadre': svg(P, ' viewBox="0 0 512 512"'),
  'nom de prototype': svg('<constructor d="M1 1"/>'),
  'attribut de prototype': svg('<path d="M1 1h2" constructor="x"/>'),
  'tracé sans d': svg('<path/>'),
  'tracé qui ne commence pas par M': svg('<path d="L1 1"/>'),
  'nombre démesuré': svg('<path d="M1 1h999999999"/>'),
  'exposant': svg('<path d="M1 1h1e99"/>'),
  'rayon nul': svg('<circle cx="1" cy="1" r="0"/>'),
  'rayon en pourcentage': svg('<circle cx="1" cy="1" r="50%"/>'),
  'cadre invisible': svg(`<path d="M0 0h24v24H0z" stroke="none" fill="none"/>${P}`),
  'vide': svg(''),
  'trop de formes': svg(P.repeat(17)),
  'trop long': svg(`<path d="M1 1${'h1'.repeat(ICON_MAX / 2)}"/>`),
  'énorme': svg(P.repeat(100000)),
};
for (const [label, value] of Object.entries(bad)) ok(`refusé : ${label}`, cleanIcon(value) === '');
for (const value of [undefined, null, 42, {}, [], ['<path d="M1 1"/>'], '']) ok(`refusé : ${JSON.stringify(value)}`, cleanIcon(value) === '');
const at = Date.now();
cleanIcon(`<path${' '.repeat(5900)}!`); cleanIcon(`<path d="M1 1"${' a'.repeat(2900)}`); cleanIcon('<path '.repeat(990));
ok('entrées tordues : lecture rapide', Date.now() - at < 500);
ok('description : une ligne, bornée', iconText(' une\n  fusée ') === 'une fusée' && iconText('x'.repeat(999)).length === 200 && iconText(null) === '');

// ---------- Synchronisation ----------
const icon = { glyph: 'perso', glyphSvg: P, glyphText: 'un trait' };
const conv = (id, updatedAt, extra = {}) => ({ id, title: id, updatedAt, messages: [{ role: 'user', text: 'Bonjour', api: 'page brute', images: ['x'] }], ...extra });
const slim = slimConversation(conv('a', 10, icon));
ok('conversation allégée : icône gardée, contenu brut retiré', slim.glyphSvg === P && slim.glyph === 'perso' && slim.glyphText === 'un trait' && !slim.messages[0].api);
const old = conv('b', 10);
let m = mergeState({ conversations: [conv('a', 20, icon), old] }, { conversations: [slimConversation(conv('a', 10)), slimConversation(old)] }, 100);
const sent = JSON.parse(JSON.stringify(m.remote.conversations));
ok('envoyée avec la conversation (allégée)', sent.find((c) => c.id === 'a').glyphSvg === P && !sent.find((c) => c.id === 'a').messages[0].api);
ok('conversation d\'avant : aucun champ ajouté', !Object.keys(sent.find((c) => c.id === 'b')).some((k) => k.startsWith('glyph')) && m.local.conversations.find((c) => c.id === 'b') === old);
m = mergeState({ conversations: [conv('a', 10)] }, { conversations: sent }, 200);
ok('reçue sur un autre ordinateur', cleanIcon(m.local.conversations.find((c) => c.id === 'a').glyphSvg) === P);
m = mergeState({ conversations: [conv('a', 30, { ...icon, glyph: null })] }, { conversations: sent }, 300);
ok('étoile reprise ici : gagne', m.remote.conversations.find((c) => c.id === 'a').glyph === null);
m = mergeState({ conversations: [] }, { conversations: [conv('x', 10, { glyph: 'perso', glyphSvg: bad.script })] }, 100);
ok('icône piégée venue du dépôt : refusée à la lecture', cleanIcon(m.local.conversations[0].glyphSvg) === '');

// ---------- Icônes récentes (lib/recenticons.js) ----------
const store = {};
globalThis.chrome = { storage: { local: {
  get: async (k) => Object.fromEntries([k].flat().filter((x) => x in store).map((x) => [x, structuredClone(store[x])])),
  set: async (o) => { Object.assign(store, structuredClone(o)); },
} } };
const { getRecentIcons, rememberIcon, RECENT_ICONS_MAX } = await import('../../lib/recenticons.js');
const { LOCAL_KEYS } = await import('../../lib/sync.js');
const nth = (n) => `<path d="M${n} 3v18"/>`;
ok('récentes : aucune au départ', (await getRecentIcons()).length === 0);
await Promise.all(Array.from({ length: RECENT_ICONS_MAX + 4 }, (_, n) => rememberIcon({ svg: nth(n), text: `trait ${n}` })));
let recent = await getRecentIcons();
ok('récentes : bornées, la dernière en tête', recent.length === RECENT_ICONS_MAX && recent[0].text === `trait ${RECENT_ICONS_MAX + 3}`);
await rememberIcon({ svg: nth(10), text: 'trait 10', color: 'vert' });
recent = await getRecentIcons();
ok('   reprise : remonte sans doublon, avec sa couleur', recent[0].color === 'vert' && recent.filter((i) => i.svg === nth(10)).length === 1);
await rememberIcon({ svg: nth(30), text: 'corrigé' }, nth(10));
recent = await getRecentIcons();
ok('   version corrigée : remplace la première', recent[0].svg === nth(30) && !recent.some((i) => i.svg === nth(10)));
await rememberIcon({ svg: bad.script });
ok('   tracé refusé : jamais retenu', (await getRecentIcons())[0].svg === nth(30));
store.recentIcons.unshift({ svg: bad.script }, null);
ok('   tracé piégé du stockage : écarté', (await getRecentIcons())[0].svg === nth(30));
ok('   propres à cet ordinateur : hors synchronisation', !LOCAL_KEYS.includes('recentIcons'));
