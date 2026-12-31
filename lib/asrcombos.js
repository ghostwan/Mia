// Combinaisons modèle + langue de la transcription locale, communes aux réglages, à la page Sprint et à
// l'enregistreur 🎙. Rangées dans settings.transcription : combos [{ id, name, model, language }] et comboId
// (celle par défaut, la dernière choisie avant d'enregistrer). transcription.model / language recopient la
// combinaison par défaut : le code qui ne connaît pas les combinaisons (dictée, ancienne version synchronisée)
// garde le bon réglage.
import { getSettings, saveSettings } from './storage.js';

export const DEFAULT_MODEL = 'nemo-parakeet-tdt-0.6b-v3';

// Modèles proposés, tous exécutés sur cet ordinateur par onnx-asr (téléchargés une fois au premier usage).
export const CATALOGUE = [
  { model: 'nemo-parakeet-tdt-0.6b-v3', language: '', name: 'Rapide, langue automatique', title: 'NVIDIA Parakeet TDT v3', size: '≈ 650 Mo',
    pros: 'Le plus rapide ; très bon en français et dans 24 autres langues européennes ; ponctuation et majuscules.',
    cons: 'Devine la langue à chaque prise de parole : une phrase courte ou truffée de mots anglais peut sortir en anglais. Impossible d\'imposer la langue.' },
  { model: 'nemo-canary-1b-v2', language: 'fr', name: 'Français imposé', title: 'NVIDIA Canary 1B v2', size: '≈ 1 Go',
    pros: 'Langue imposée : plus de bascule en anglais. Précision au niveau de Parakeet, voire meilleure en français. 25 langues européennes.',
    cons: 'Environ deux fois plus lent que Parakeet. Une seule langue par réunion : en réunion bilingue, les passages dans l\'autre langue sont mal transcrits, voire traduits.' },
  { model: 'nemo-canary-1b-v2', language: 'en', name: 'Anglais imposé (Canary)', title: 'NVIDIA Canary 1B v2, en anglais', size: '≈ 1 Go',
    pros: 'Pour les réunions entièrement en anglais, avec un accent marqué : la langue ne change pas en cours de route.',
    cons: 'Plus lent que Parakeet ; le français y est mal transcrit, voire traduit.' },
  { model: 'nemo-parakeet-tdt-0.6b-v2', language: '', name: 'Anglais seulement (Parakeet v2)', title: 'NVIDIA Parakeet TDT v2', size: '≈ 650 Mo',
    pros: 'Le plus précis en anglais, et rapide.',
    cons: 'Anglais uniquement : le français est inutilisable.' },
  { model: 'whisper-base', language: 'fr', name: 'Léger (Whisper base)', title: 'OpenAI Whisper base', size: '≈ 150 Mo',
    pros: 'Petit et léger : pour un ordinateur peu puissant ou peu de place disque. 99 langues, langue imposable.',
    cons: 'Nettement moins précis que Parakeet et Canary ; peut inventer des phrases pendant les silences.' },
];

export const comboKey = (c) => `${(c.model || '').trim()}|${(c.language || '').trim().toLowerCase()}`;
// Identifiant tiré du couple modèle + langue : la migration donne le même résultat où qu'elle tourne.
export function newCombo({ name, model, language }) {
  const c = { model: (model || '').trim(), language: (language || '').trim().toLowerCase() };
  return { id: comboKey(c), name: (name || '').trim() || c.model, ...c };
}
export const comboText = (c) => `${c.name} — ${c.model}${c.language ? ` (${c.language})` : ''}`;

/**
 * Première liste de combinaisons, à partir de l'ancien format : Parakeet et Canary en français, celles de
 * l'enregistreur 🎙 (recSettings.combos, jusqu'à la 1.25), et l'ancien réglage unique modèle + langue, qui
 * devient celle par défaut. Renvoie null si la liste existe déjà.
 */
export function migrateCombos(transcription = {}, recSettings = null) {
  if (Array.isArray(transcription.combos) && transcription.combos.length) return null;
  const combos = CATALOGUE.slice(0, 2).map(newCombo);
  const keep = (c, name) => combos.find((x) => x.id === comboKey(c)) || (combos.push(newCombo({ ...c, name })), combos.at(-1));
  for (const c of recSettings?.combos || []) if (c?.model) keep(c, c.name);
  const current = keep({ model: transcription.model || DEFAULT_MODEL, language: transcription.language || '' }, 'Mon réglage');
  return { combos, ...asDefault(current) };
}

/** Champs à écrire dans settings.transcription pour faire d'une combinaison celle par défaut. */
export const asDefault = (c) => ({ comboId: c.id, model: c.model, language: c.language });

/** Joue la migration si besoin ; renvoie les réglages à jour. */
export async function ensureCombos() {
  const { settings: stored, recSettings } = await chrome.storage.local.get(['settings', 'recSettings']);
  // Première installation : rien à migrer (combosOf calcule la liste à la volée). Ne rien écrire ici évite
  // d'écraser des réglages enregistrés au même moment par une autre page (lecture puis réécriture complète).
  if (!stored && !recSettings) return getSettings();
  const settings = await getSettings();
  const migrated = migrateCombos(settings.transcription, recSettings);
  return migrated ? saveSettings({ transcription: migrated }) : settings;
}

export const combosOf = (settings) => {
  const t = settings.transcription;
  return t.combos?.length ? t.combos : migrateCombos(t).combos;
};
export const defaultCombo = (settings) => {
  const list = combosOf(settings);
  const t = settings.transcription;
  return list.find((c) => c.id === t.comboId) || list.find((c) => c.id === comboKey(t)) || list[0];
};
/** Combinaison de la dictée du chat : celle choisie dans les réglages, sinon (vide ou supprimée) celle par défaut. */
export const dictationCombo = (settings) => combosOf(settings).find((c) => c.id === settings.transcription.dictationComboId) || defaultCombo(settings);
/** Combinaison pour le son d'un téléphone : celle choisie pour la dictée, sinon Parakeet (jamais celle des réunions, peut-être en anglais). */
export const phoneCombo = (settings) => combosOf(settings).find((c) => c.id === settings.transcription.dictationComboId) || { model: DEFAULT_MODEL, language: '' };
/** Moyen de la dictée du téléphone (Mia à distance) : [valeur, libellé], communs aux réglages et au chat. */
export const PHONE_DICTATION = [['machine', 'Moteur de Mia, sinon le navigateur'], ['browser', 'Navigateur du téléphone']];
export const phoneDictation = (settings) => (settings.transcription.phoneDictation === 'browser' ? 'browser' : 'machine');
/** Langue écoutée par la reconnaissance vocale du téléphone : celle choisie pour la dictée, sinon le français (jamais celle du téléphone). */
export const dictationLang = (settings) => combosOf(settings).find((c) => c.id === settings.transcription.dictationComboId)?.language || 'fr';
export const comboById = (settings, id) => combosOf(settings).find((c) => c.id === id) || defaultCombo(settings);
/** Nom de la combinaison si elle est enregistrée, sinon « modèle (langue) ». */
export const comboLabel = (settings, c) => combosOf(settings).find((x) => x.id === comboKey(c))?.name || `${c.model}${c.language ? ` (${c.language})` : ''}`;
/** Réglages à passer au moteur : le modèle et la langue de la combinaison (moteur local seulement). */
export const withCombo = (settings, combo = defaultCombo(settings)) => (settings.transcription.engine === 'api' ? settings
  : { ...settings, transcription: { ...settings.transcription, model: combo.model, language: combo.language } });

export const setDefaultCombo = (combo) => saveSettings({ transcription: asDefault(combo) });

/** Remplit une liste déroulante avec les combinaisons, celle voulue sélectionnée. */
export function fillComboSelect(select, settings, selectedId = defaultCombo(settings).id) {
  select.replaceChildren(...combosOf(settings).map((c) => Object.assign(document.createElement('option'), { value: c.id, textContent: comboText(c), selected: c.id === selectedId })));
}

const h = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

/**
 * Gestion des combinaisons : liste (choix de celle par défaut, suppression), formulaire d'ajout et modèles
 * proposés. `ids` : { list, catalogue, name, model, language, add, error } ; onChange(settings) après chaque
 * modification.
 */
export function mountComboManager(ids, onChange = () => {}) {
  const $ = (k) => document.getElementById(ids[k]);
  let settings = null;
  const save = async (patch) => { settings = await saveSettings({ transcription: patch }); render(); onChange(settings); };
  function render() {
    const list = combosOf(settings);
    const current = defaultCombo(settings).id;
    $('list').replaceChildren(...list.map((c) => {
      const pick = h('input', { type: 'radio', name: `${ids.list}-default`, checked: c.id === current, title: 'Combinaison par défaut' });
      pick.addEventListener('change', () => save(asDefault(c)));
      const drop = h('button', { type: 'button', className: 'small danger', textContent: 'Supprimer', disabled: list.length < 2 });
      drop.addEventListener('click', () => {
        const rest = list.filter((x) => x.id !== c.id);
        save({ combos: rest, ...(current === c.id ? asDefault(rest[0]) : {}) });
      });
      return h('div', { className: 'combo' }, h('label', { className: 'check' }, pick, h('strong', { textContent: c.name })), ' ',
        h('code', { textContent: c.model }), ' ', h('span', { className: 'muted small', textContent: c.language ? `langue ${c.language}` : 'langue automatique' }), ' ', drop);
    }));
    $('catalogue').replaceChildren(...CATALOGUE.map((m) => {
      const saved = list.some((c) => c.id === comboKey(m));
      const add = h('button', { type: 'button', className: 'small', textContent: saved ? 'Déjà enregistré' : 'Ajouter', disabled: saved });
      add.addEventListener('click', () => save({ combos: [...list, newCombo(m)] }));
      return h('div', { className: 'model' },
        h('div', { className: 'row' }, h('strong', { textContent: m.title }), h('span', { className: 'muted small', textContent: `${m.language ? `langue ${m.language}` : 'langue automatique'} · ${m.size}` }), h('span', { className: 'spacer' }), add),
        h('p', { className: 'small', textContent: `✓ ${m.pros}` }),
        h('p', { className: 'small muted', textContent: `✗ ${m.cons}` }));
    }));
  }
  $('add').addEventListener('click', async () => {
    const model = $('model').value.trim();
    if (!model) { $('model').focus(); return; }
    const combo = newCombo({ name: $('name').value, model, language: $('language').value });
    if (combosOf(settings).some((c) => c.id === combo.id)) { $('error').textContent = 'Cette combinaison est déjà enregistrée.'; return; }
    $('error').textContent = '';
    for (const k of ['name', 'model', 'language']) $(k).value = '';
    await save({ combos: [...combosOf(settings), combo] });
  });
  return { refresh(s) { settings = s; render(); } };
}
