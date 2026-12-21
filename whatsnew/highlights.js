// Points forts d'une version, présentés par la page « Quoi de neuf » (whatsnew.html) qui s'ouvre une fois
// après le passage à une nouvelle version (pas à un simple build). Moins d'éléments, mieux choisis : 3 à 5 par
// version ; le détail complet reste dans CHANGELOG.md.
//
// version : 'next' tant que la version n'est pas publiée ; la release officielle lui donne son numéro (x.y.z).
// Élément :
//   icon     : nom d'icône de sidepanel/icons.js
//   art      : vignette dessinée par whatsnew.js (ART), sinon grande icône
//   tint     : couleur d'accent de la vignette
//   setting  : { path: 'experimental.requestView', experimental?: true } → interrupteur « Activer » sur la carte
//   settings : 'onglet' ou 'onglet/id' des réglages → bouton « Voir dans les réglages »
// Pas de DOM ici : le service worker importe ce fichier.
export const HIGHLIGHTS = [
  {
    version: 'next',
    tagline: 'Des skills plus lisibles, des conversations qu’on distingue d’un coup d’œil, et un regard sur ce que Mia envoie au modèle.',
    items: [
      {
        icon: 'eye', art: 'request', tint: '#6d3df5',
        title: 'Voir ce que Mia a envoyé au modèle',
        text: 'Un clic sur les tokens d’une réponse montre tout ce qui est parti : consignes, page jointe, historique, outils et leurs résultats, catégorie par catégorie. Gardé sur cet ordinateur, pour les 30 dernières réponses.',
        setting: { path: 'experimental.requestView', experimental: true },
        settings: 'perso/exp-request-view',
      },
      {
        icon: 'book', art: 'skill', tint: '#0f9d76',
        title: 'Fiche d’un skill',
        text: 'Ses consignes mises en forme, ou son SKILL.md numéroté et coloré. Modifier ouvre un éditeur en fenêtre, avec aperçu.',
        settings: 'memory',
      },
      {
        icon: 'palette', art: 'colors', tint: '#e8710a',
        title: 'Une couleur par conversation',
        text: 'Menu ⋯ → pastilles : l’onglet et l’accent de la page prennent la couleur, sur tous vos ordinateurs.',
      },
      {
        icon: 'plug', art: 'env', tint: '#1a73e8',
        title: 'Jetons des skills sans terminal',
        text: 'Un skill déclare ses variables d’environnement ; au lancement, Mia demande seulement celles qui manquent et les garde comme un jeton.',
        settings: 'memory',
      },
      {
        icon: 'globe', tint: '#d6336c',
        title: 'Mia dans Firefox (bêta)',
        text: 'Un fichier .xpi signé par Mozilla accompagne chaque version et se met à jour tout seul. Mia s’ouvre dans la barre latérale (⌥M sur Mac, Alt+M ailleurs).',
      },
    ],
  },
];

const num = (v) => String(v).split('.').slice(0, 3).map(Number);
/** Compare deux versions sur leurs trois premiers nombres (le build est ignoré). */
export function cmpVersion(a, b) {
  const [x, y] = [num(a), num(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
/** Version publiée (trois nombres) d'une version de manifeste. */
export const baseVersion = (v) => String(v).split('.').slice(0, 3).join('.');

/**
 * Groupes de points forts à présenter quand on passe de `from` à `current` (versions du manifeste), du plus
 * récent au plus ancien. 'next' vaut pour la version installée : un build (ce qui n'est pas encore publié,
 * `upcoming`), ou une release dont le numéro n'a pas encore été reporté ici. Sans `from` : ceux de la version
 * installée.
 */
export function highlightsFor(current, from = '', list = HIGHLIGHTS) {
  const base = baseVersion(current);
  const build = String(current).split('.').length > 3;
  const known = list.filter((g) => g.version !== 'next' && cmpVersion(g.version, base) <= 0)
    .sort((a, b) => cmpVersion(b.version, a.version));
  const next = list.find((g) => g.version === 'next');
  const groups = next && (build || !known.some((g) => cmpVersion(g.version, base) === 0))
    ? [{ ...next, version: base, upcoming: build }, ...known] : known;
  if (!from) return groups.filter((g) => cmpVersion(g.version, base) === 0).slice(0, 1);
  return groups.filter((g) => cmpVersion(g.version, from) > 0);
}
