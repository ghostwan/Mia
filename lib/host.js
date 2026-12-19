// Hôte natif de Mia (com.mia.host) : échange de messages depuis l'extension.

const HOST = 'com.mia.host';
const INSTALL = "L'hôte natif de Mia n'est pas installé : installez les outils de Mia (Réglages → Modèle → Copilot CLI / Claude Code : installateur ou script native/install.sh).";

/** Échange unique avec l'hôte natif : message { [kind]: req }, réponse { [kind + 'Result']: … }. */
export function hostRequest(kind, req, timeout = 60000) {
  return new Promise((resolve, reject) => {
    let port;
    try { port = chrome.runtime.connectNative(HOST); } catch (e) { reject(new Error(`${INSTALL} (${e.message})`)); return; }
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); try { port.disconnect(); } catch { /* déjà fermé */ } fn(v); };
    const timer = setTimeout(() => finish(reject, new Error("L'hôte natif ne répond pas.")), timeout);
    port.onMessage.addListener((m) => {
      const r = m[`${kind}Result`];
      if (!r) return;
      if (r.ok) finish(resolve, r); else finish(reject, new Error(r.error));
    });
    port.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message || '';
      finish(reject, new Error(/not found|forbidden/i.test(reason) ? INSTALL : `Liaison avec l'hôte natif interrompue. ${reason}`.trim()));
    });
    port.postMessage({ [kind]: req });
  });
}
