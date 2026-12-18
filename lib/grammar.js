// Correcteur d'orthographe et de grammaire pendant la saisie (expérimental : experimental.grammar).
// Moteur : un serveur LanguageTool, le service public par défaut ou un serveur installé sur l'ordinateur.
// Le service worker interroge le serveur pour le script de page content/grammar.js.

export const LT_PUBLIC = 'https://api.languagetool.org';
export const GRAMMAR_LANGUAGES = { auto: 'Automatique', fr: 'Français', 'en-US': 'Anglais (États-Unis)', 'en-GB': 'Anglais (Royaume-Uni)', es: 'Espagnol', it: 'Italien' };
const MAX_TEXT = 20000; // limite du service public (20 Ko par requête)

/** Adresse de base du serveur : « http://localhost:8081/v2/check » ou « …/v2 » ramenés à « http://localhost:8081 ». */
export function grammarServer(settings) {
  const raw = (settings?.grammar?.server || '').trim().replace(/\/+$/, '').replace(/\/v2(\/check)?$/, '');
  return raw || LT_PUBLIC;
}

/** Nature d'une faute pour la couleur du soulignement : orthographe, grammaire ou style. */
export function kindOf(match) {
  const cat = match.rule?.category?.id || '';
  if (match.rule?.issueType === 'misspelling' || cat === 'TYPOS') return 'spelling';
  if (/STYLE|TYPOGRAPHY|REDUNDANCY|PLAIN_ENGLISH|CASING|PUNCTUATION/.test(cat) || ['style', 'typographical', 'whitespace'].includes(match.rule?.issueType)) return 'style';
  return 'grammar';
}

/** Mot du dictionnaire personnel (comparaison sans tenir compte de la casse). */
const inDictionary = (dictionary, word) => (dictionary || []).some((w) => w && w.toLowerCase() === word.toLowerCase());

/** Réponse de LanguageTool → fautes simplifiées, sans les mots du dictionnaire personnel. */
export function simplify(data, text, settings) {
  const dictionary = settings?.grammar?.dictionary;
  return {
    language: data?.language?.detectedLanguage?.code || data?.language?.code || '',
    matches: (data?.matches || []).map((m) => ({
      offset: m.offset,
      length: m.length,
      word: text.slice(m.offset, m.offset + m.length),
      message: m.message || '',
      title: m.shortMessage || m.rule?.category?.name || '',
      kind: kindOf(m),
      rule: m.rule?.id || '',
      replacements: (m.replacements || []).slice(0, 5).map((r) => r.value).filter((v) => v != null),
    })).filter((m) => m.length > 0 && !(m.kind === 'spelling' && inDictionary(dictionary, m.word))),
  };
}

let pausedUntil = 0; // service public saturé : on attend avant de le solliciter de nouveau
const cache = new Map(); // texte vérifié → réponse brute (les retouches rapides ne relancent pas la requête)

/** Vérifie `text` auprès du serveur LanguageTool choisi. */
export async function checkGrammar(text, settings, fetchImpl = fetch) {
  if (!settings?.experimental?.grammar) throw new Error('Correcteur désactivé');
  const body = String(text || '').slice(0, MAX_TEXT);
  if (!body.trim()) return { language: '', matches: [] };
  const server = grammarServer(settings);
  const language = settings.grammar?.language && settings.grammar.language !== 'auto' ? settings.grammar.language : 'auto';
  const key = `${server}|${language}|${body}`;
  let data = cache.get(key);
  if (!data) {
    if (Date.now() < pausedUntil) throw new Error('Limite du service LanguageTool atteinte : nouvelle vérification dans un instant.');
    const params = new URLSearchParams({ text: body, language });
    if (language === 'auto') params.set('preferredVariants', 'en-US');
    let res;
    try {
      res = await fetchImpl(`${server}/v2/check`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: params });
    } catch {
      throw new Error(`Serveur LanguageTool injoignable (${server}).`);
    }
    if (res.status === 429) { pausedUntil = Date.now() + 60000; throw new Error('Limite du service LanguageTool atteinte : nouvelle vérification dans une minute.'); }
    if (!res.ok) throw new Error(`LanguageTool a refusé la vérification (${res.status}).`);
    data = await res.json();
    cache.set(key, data);
    if (cache.size > 40) cache.delete(cache.keys().next().value);
  }
  return simplify(data, body, settings);
}
