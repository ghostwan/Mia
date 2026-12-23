// Génération d'images (option, décochée par défaut) : Gemini ou OpenAI, avec la clé de l'utilisateur. Seule la description
// validée dans la carte part au service. Les modèles d'images changent souvent de nom : sans choix dans les réglages, Mia
// demande au service ceux qu'il propose et prend le plus récent.
import { fitImage } from './pageimages.js';

export const IMAGE_SERVICES = {
  gemini: { name: 'Google Gemini', host: 'generativelanguage.googleapis.com' },
  openai: { name: 'OpenAI', host: 'api.openai.com' },
};
const TIMEOUT = 180_000;
const FORMATS = { carre: ['1:1', '1024x1024'], paysage: ['3:2', '1536x1024'], portrait: ['2:3', '1024x1536'] };

/** Clé à utiliser : celle des images, sinon celle du fournisseur « Compatible OpenAI » s'il s'agit du même service. */
export function imageKey(settings) {
  const own = settings.images?.apiKey?.trim();
  if (own) return own;
  let host = ''; try { host = new URL(settings.custom?.baseUrl || '').hostname; } catch { /* pas d'adresse */ }
  return host && host === IMAGE_SERVICES[settings.images?.service]?.host ? settings.custom.apiKey?.trim() || '' : '';
}
export const imagesOn = (settings) => !!settings.images?.enabled && !!IMAGE_SERVICES[settings.images.service] && !!imageKey(settings);

async function call(service, path, key, body, signal) {
  const root = `https://${IMAGE_SERVICES[service].host}`;
  const res = await fetch(`${root}${path}`, {
    method: body ? 'POST' : 'GET', credentials: 'omit', signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(signal ? [signal] : [])]),
    headers: { ...(service === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  }).catch((e) => { throw new Error(e.name === 'TimeoutError' ? `${IMAGE_SERVICES[service].name} n'a pas répondu en 3 minutes.` : `${IMAGE_SERVICES[service].name} injoignable (${e.message}).`); });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const why = json.error?.message || '';
    throw new Error(`${IMAGE_SERVICES[service].name} a refusé la demande (${res.status})${/api.?key|unauthori/i.test(why) || res.status === 401 ? ' : clé d\'API refusée, à vérifier dans Réglages → Modèle' : why ? ` : ${why.slice(0, 300)}` : ''}.`);
  }
  return json;
}

const version = (id) => Number(/(\d+(?:\.\d+)?)/.exec(id)?.[1] || 0);
/** Le modèle d'images par défaut parmi ceux du service : stable, courant (ni « pro », ni réduit), le plus récent. */
export function pickImageModel(service, ids) {
  const list = service === 'gemini'
    ? ids.filter((id) => /image|banana/.test(id) && !/preview|exp|pro|lite|imagen/.test(id)).sort((a, b) => /banana/.test(b) - /banana/.test(a) || version(b) - version(a))
    : ids.filter((id) => /^gpt-image-\d/.test(id) && !/mini|\d{4}-\d{2}-\d{2}/.test(id)).sort((a, b) => version(b) - version(a) || /flare/.test(b) - /flare/.test(a));
  return list[0] || '';
}
const known = new Map(); // service et clé → modèle trouvé, pour la session
export async function imageModel(settings, signal) {
  const { service, model } = settings.images;
  if (model?.trim()) return model.trim().replace(/^models\//, '');
  const key = imageKey(settings);
  const id = `${service}|${key}`;
  if (known.has(id)) return known.get(id);
  const json = await call(service, service === 'gemini' ? '/v1beta/models?pageSize=1000' : '/v1/models', key, null, signal);
  const found = pickImageModel(service, service === 'gemini'
    ? (json.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name).replace(/^models\//, ''))
    : (json.data || []).map((m) => m.id));
  if (!found) throw new Error(`aucun modèle d'images trouvé chez ${IMAGE_SERVICES[service].name} pour cette clé : indiquez-en un dans Réglages → Modèle → Images.`);
  known.set(id, found);
  return found;
}

/** @returns {Promise<{ src: string, model: string }>} image réduite, en data: URI */
export async function generateImage(settings, { prompt, format = 'carre' }, signal) {
  const { service } = settings.images;
  const key = imageKey(settings);
  const model = await imageModel(settings, signal);
  const [ratio, size] = FORMATS[format] || FORMATS.carre;
  let data, type = 'image/png';
  if (service === 'gemini') {
    const json = await call(service, `/v1beta/models/${encodeURIComponent(model)}:generateContent`, key,
      { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: ratio } } }, signal);
    const parts = json.candidates?.[0]?.content?.parts || [];
    const image = parts.findLast((p) => p.inlineData?.data && !p.thought)?.inlineData;
    if (!image) throw new Error(`aucune image rendue${parts.find((p) => p.text)?.text ? ` : ${parts.find((p) => p.text).text.slice(0, 300)}` : ` (${json.promptFeedback?.blockReason || json.candidates?.[0]?.finishReason || 'demande refusée'})`}`);
    data = image.data; type = image.mimeType || type;
  } else {
    const json = await call(service, '/v1/images/generations', key, { model, prompt, size, n: 1 }, signal);
    data = json.data?.[0]?.b64_json;
    if (!data) throw new Error('aucune image rendue');
  }
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return { src: await fitImage(new Blob([bytes], { type })), model };
}
