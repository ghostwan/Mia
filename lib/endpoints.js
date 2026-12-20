// Préréglages du fournisseur « Compatible OpenAI » : services à offre gratuite (ou locale) pour qui n'a pas
// d'abonnement payant. Rien de nouveau n'est stocké : le préréglage se déduit de custom.baseUrl.

export const ENDPOINT_PRESETS = [
  {
    id: 'gemini', name: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey', note: 'Offre gratuite avec une clé Google AI Studio (quotas par minute et par jour).',
    rank: (id) => (/flash/.test(id) && !/lite|image|tts|live/.test(id) ? 0 : /flash/.test(id) ? 1 : 2),
  },
  {
    id: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/settings/keys', note: 'Les modèles marqués « gratuit » ne coûtent rien (quotas journaliers).',
    rank: (id) => (id.endsWith(':free') ? 0 : 1), free: (id) => id.endsWith(':free'),
  },
  {
    id: 'groq', name: 'Groq', url: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys', note: 'Offre gratuite limitée, réponses très rapides.',
  },
  {
    id: 'mistral', name: 'Mistral', url: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys', note: 'Offre gratuite « Experiment » (quotas limités).',
  },
  {
    id: 'ollama', name: 'Ollama (local)', url: 'http://localhost:11434/v1',
    keyUrl: '', note: 'Gratuit et sans clé : les modèles tournent sur cet ordinateur (ollama.com).',
  },
];

const norm = (url) => (url || '').trim().replace(/\/+$/, '').toLowerCase();

// Préréglage correspondant à une URL de base, sinon null (« Personnalisé »).
export const presetOf = (url) => ENDPOINT_PRESETS.find((p) => norm(p.url) === norm(url)) || null;

// Réglages à enregistrer au choix d'un préréglage ('' = personnalisé : rien ne change). La clé d'un autre
// service est effacée : une clé n'est jamais envoyée ailleurs qu'à son propre service.
export function presetPatch(settings, id) {
  const p = ENDPOINT_PRESETS.find((x) => x.id === id);
  if (!p) return null;
  const same = presetOf(settings.custom.baseUrl)?.id === id;
  return { custom: { baseUrl: p.url, apiKey: same ? settings.custom.apiKey : '' } };
}

// Modèles d'un préréglage : ceux qui ne servent pas au chat sont retirés, les gratuits (ou conseillés) passent en tête.
const NOT_CHAT = /embed|tts|whisper|imagen|veo|aqa|moderation|guard|transcribe|ocr/i;
export function sortPresetModels(url, models) {
  const p = presetOf(url);
  if (!p) return models;
  const kept = models.filter((m) => !NOT_CHAT.test(m.id));
  const list = p.free ? kept.map((m) => (p.free(m.id) ? { ...m, name: `${m.name} · gratuit` } : m)) : kept;
  if (!p.rank) return list;
  return list.map((m, i) => ({ m, i, r: p.rank(m.id) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.m);
}

// Liste « Service » des réglages et de l'assistant : remplit l'URL (et efface la clé d'un autre service), affiche
// l'aide du service avec le lien vers sa clé gratuite. get() rend les réglages à jour, save(patch) les enregistre.
export function mountPresets({ select, note, url, key, get, save }) {
  select.replaceChildren(...[{ id: '', name: 'Personnalisé' }, ...ENDPOINT_PRESETS].map((p) => {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.name;
    return o;
  }));
  const paint = () => {
    const p = presetOf(url.value);
    select.value = p?.id || '';
    note.hidden = !p;
    note.replaceChildren();
    if (!p) return;
    note.append(p.note);
    if (p.keyUrl) {
      const a = Object.assign(document.createElement('a'), { href: p.keyUrl, target: '_blank', rel: 'noopener', textContent: 'Obtenir une clé gratuite ↗' });
      note.append(' ', a);
    }
  };
  select.addEventListener('change', async () => {
    const patch = presetPatch(get(), select.value);
    if (!patch) { url.focus(); return; }
    await save(patch);
    url.value = patch.custom.baseUrl;
    key.value = patch.custom.apiKey;
    paint();
  });
  url.addEventListener('input', paint);
  url.addEventListener('change', paint);
  return paint;
}
