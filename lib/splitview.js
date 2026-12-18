// Écran partagé (expérimental, réglage experimental.splitView) : quand Mia tourne dans un onglet en pleine page, le
// site qu'elle ouvre pour le montrer s'affiche à côté d'elle, en vue scindée de Chrome (API tabs, Chrome 155 et plus),
// au lieu d'un nouvel onglet, à sa gauche. Déjà scindée avec une page qu'elle a ouverte : cette page est remplacée (deux côtés au plus).
// Chrome plus ancien, panneau latéral ou service worker : nouvel onglet, comme avant.

import { getSettings } from './storage.js';

const OPENED = 'miaSplitTabs'; // chrome.storage.session : onglets ouverts par Mia à côté d'elle

/** Onglet Mia en pleine page d'où vient l'appel, sinon null. */
async function miaTab() {
  const t = await chrome.tabs?.getCurrent?.().catch(() => null);
  return t?.url?.startsWith(chrome.runtime.getURL('sidepanel/')) ? t : null;
}

/** Ouvre `url` à côté de l'onglet Mia si possible ; rend { tab, split }. */
export async function openBeside(url, { active = true } = {}) {
  const s = await getSettings().catch(() => null);
  const self = s?.experimental?.splitView ? await miaTab() : null;
  if (self) {
    try {
      const { [OPENED]: opened = [] } = await chrome.storage.session.get(OPENED);
      if (self.splitViewId != null && self.splitViewId !== -1) {
        // Déjà scindé : on ne remplace que la page que Mia y a mise, jamais celle de l'utilisateur.
        const other = (await chrome.tabs.query({ windowId: self.windowId })).find((t) => t.splitViewId === self.splitViewId && t.id !== self.id);
        if (other && opened.includes(other.id)) return { tab: await chrome.tabs.update(other.id, { url }), split: true };
      } else {
        const tab = await chrome.tabs.create({ url, splitWithTabId: self.id, windowId: self.windowId, index: self.index }); // à gauche de Mia
        await chrome.storage.session.set({ [OPENED]: [...opened.slice(-20), tab.id] });
        return { tab, split: true };
      }
    } catch { /* Chrome sans vue scindée (avant 155) : nouvel onglet */ }
  }
  return { tab: await chrome.tabs.create({ url, active }), split: false };
}
