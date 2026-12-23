// Mia à distance — description de l'appareil d'une requête, pour le journal du serveur : on y reconnaît son
// téléphone ou son ordinateur, et on repère un appareil qui n'est pas à soi.

const BROWSERS = [[/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'], [/(?:EdgA?|EdgiOS)\/(\d+)/, 'Edge'], [/SamsungBrowser\/(\d+)/, 'Samsung Internet'], [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'], [/Version\/(\d+).*Safari/, 'Safari']];
const SYSTEMS = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Macintosh|Mac OS X/, 'Mac'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Linux|X11/, 'Linux']];

/**
 * « téléphone, Chrome 142 sur Android (Pixel 8), 203.0.113.7 ». Le modèle vient de l'en-tête Sec-CH-UA-Model
 * (demandé par Accept-CH), sinon de l'agent utilisateur, où Chrome le remplace par « K ».
 * @param {Record<string, string|undefined>} headers en-têtes de la requête (noms en minuscules)
 * @param {string} [address] adresse de la connexion, si aucun relais ne donne celle du client
 */
export function device(headers = {}, address = '') {
  const ua = String(headers['user-agent'] || '');
  const hint = (name) => String(headers[name] || '').replace(/^"|"$/g, '');
  const found = BROWSERS.map(([re, name]) => [re.exec(ua), name]).find(([m]) => m);
  const browser = found ? `${found[1]} ${found[0][1]}` : (ua.split(/[\s/]/)[0] || 'navigateur inconnu');
  const system = SYSTEMS.find(([re]) => re.test(ua))?.[1] || hint('sec-ch-ua-platform') || 'système inconnu';
  const fromUa = /Android [\d.]+; ([^;)]+?)(?: Build|[;)])/.exec(ua)?.[1];
  const model = hint('sec-ch-ua-model') || (fromUa && !/^(K|Mobile|Tablet)$/.test(fromUa) ? fromUa : '');
  const kind = hint('sec-ch-ua-mobile') === '?1' || /Mobile|iPhone/.test(ua) ? 'téléphone' : /iPad|Tablet/.test(ua) ? 'tablette' : 'ordinateur';
  const ip = String(headers['x-forwarded-for'] || address || '').split(',')[0].trim().replace(/^::ffff:/, '');
  // Ces textes viennent du client : rien d'autre que des caractères affichables dans le journal.
  return `${kind}, ${browser} sur ${system}${model ? ` (${model})` : ''}${ip ? `, ${ip}` : ''}`.replace(/[^\x20-\x7e\u00a0-\u024f]/g, '?').slice(0, 160);
}
