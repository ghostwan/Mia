// Mia à distance — pont exécuté dans une page de l'extension, dans le Chrome distant (évalué par
// native/remote/server.mjs à travers le protocole de débogage). Il exécute pour chaque téléphone les appels
// chrome.* que sa copie du panneau lui envoie, et lui renvoie résultats et événements par __miaEmit, dans
// l'ordre où Chrome les produit (c'est ce qui garde le cache de chrome.storage du téléphone cohérent).
(() => {
  if (globalThis.__miaBridge) return 'déjà';
  const emit = (o) => globalThis.__miaEmit(JSON.stringify(o));
  const ports = new Map(); // « client:id » → Port
  const listeners = new Map(); // « client:chemin » → [événement, écouteur]
  const fetches = new Map(); // « client:id » → AbortController
  // Empreintes vocales (données biométriques) : elles ne quittent pas cet ordinateur. Le téléphone ne les
  // reçoit pas et ne peut pas les réécrire (il ne ferait qu'effacer celles qu'il n'a pas vues).
  const PRIVATE = ['voices'];
  const withoutPrivate = (o) => { if (!o || typeof o !== 'object' || Array.isArray(o)) return o; const out = { ...o }; for (const k of PRIVATE) delete out[k]; return out; };

  /** Fonction ou événement de chrome.* désigné par son chemin (« tabs.query », « tabs.onUpdated »). */
  function lookup(path) {
    const parts = String(path).split('.');
    let parent = chrome;
    for (const p of parts.slice(0, -1)) parent = parent?.[p];
    return [parent, parent?.[parts.at(-1)]];
  }

  function b64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** Requête vers un autre site, faite ici avec les droits de l'extension ; la réponse part par morceaux. */
  async function proxyFetch(c, op) {
    const key = `${c}:${op.id}`;
    const ctl = new AbortController();
    fetches.set(key, ctl);
    const send = (m) => emit({ c, t: 'fetch', id: op.id, ...m });
    try {
      const i = op.init || {};
      const body = i.body == null ? undefined : Uint8Array.from(atob(i.body), (ch) => ch.charCodeAt(0));
      const res = await fetch(op.url, { method: i.method, headers: i.headers, body, credentials: i.credentials, redirect: i.redirect, cache: i.cache, signal: ctl.signal });
      send({ ev: 'head', status: res.status, statusText: res.statusText, headers: [...res.headers], url: res.url, redirected: res.redirected });
      const reader = res.body?.getReader();
      for (;reader;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value?.length) send({ ev: 'chunk', b: b64(value) });
      }
      send({ ev: 'end' });
    } catch (e) {
      send({ ev: 'error', e: String(e?.message || e), name: e?.name });
    } finally {
      fetches.delete(key);
    }
  }

  function openPort(c, op) {
    const key = `${c}:${op.id}`;
    const send = (m) => emit({ c, t: 'port', id: op.id, ...m });
    let port;
    try { port = op.native ? chrome.runtime.connectNative(...op.args) : chrome.runtime.connect(...op.args); } catch (e) { send({ ev: 'close', e: String(e?.message || e) }); return; }
    ports.set(key, port);
    port.onMessage.addListener((m) => send({ ev: 'msg', m }));
    port.onDisconnect.addListener(() => { ports.delete(key); send({ ev: 'close', e: chrome.runtime.lastError?.message }); });
  }

  /** Copie d'un espace de chrome.storage, émise dès sa lecture : les changements qui suivent s'y appliquent. */
  async function snapshot(c, area) {
    const v = await chrome.storage[area].get(null);
    emit({ c, t: 'snap', area, v: area === 'local' ? withoutPrivate(v) : v });
  }

  function start(c, op) {
    const done = (v) => emit({ c, t: 'res', id: op.id, v });
    const fail = (e) => emit({ c, t: 'res', id: op.id, e: String(e?.message || e) });
    try {
      if (op.k === 'call') {
        const [parent, fn] = lookup(op.path);
        if (typeof fn !== 'function') throw new Error(`chrome.${op.path} n'existe pas dans ce navigateur`);
        let args = op.args || [];
        if (op.path === 'storage.local.set') args = [withoutPrivate(args[0])];
        if (op.path === 'storage.local.remove') args = [[].concat(args[0]).filter((k) => !PRIVATE.includes(k))];
        Promise.resolve(fn.apply(parent, args)).then((v) => done(op.path === 'storage.local.get' ? withoutPrivate(v) : v), fail);
      } else if (op.k === 'sub') {
        const key = `${c}:${op.path}`;
        if (listeners.has(key)) return;
        const [, event] = lookup(op.path);
        if (!event?.addListener) throw new Error(`chrome.${op.path} n'est pas un événement`);
        const fn = (...args) => { emit({ c, t: 'ev', path: op.path, args: args.filter((a) => typeof a !== 'function') }); };
        listeners.set(key, [event, fn]);
        event.addListener(fn);
      } else if (op.k === 'unsub') {
        const key = `${c}:${op.path}`;
        const l = listeners.get(key);
        if (l) { l[0].removeListener(l[1]); listeners.delete(key); }
      } else if (op.k === 'port.open') openPort(c, op);
      else if (op.k === 'port.post') ports.get(`${c}:${op.id}`)?.postMessage(op.m);
      else if (op.k === 'port.close') { ports.get(`${c}:${op.id}`)?.disconnect(); ports.delete(`${c}:${op.id}`); }
      else if (op.k === 'fetch') proxyFetch(c, op);
      else if (op.k === 'fetch.abort') fetches.get(`${c}:${op.id}`)?.abort();
      else if (op.k === 'snapshot') { snapshot(c, 'local'); snapshot(c, 'session'); }
      else throw new Error(`opération inconnue : ${op.k}`);
    } catch (e) {
      if (op.id != null) fail(e);
    }
  }

  globalThis.__miaBridge = {
    /** Copie des deux espaces de chrome.storage, jointe à la page servie (elle n'a pas à l'attendre du flux). */
    snapshots: async () => JSON.stringify({ local: withoutPrivate(await chrome.storage.local.get(null)), session: await chrome.storage.session.get(null) }),
    /** Lance les opérations d'un téléphone, dans l'ordre reçu (sans attendre la fin de chacune). */
    ops(c, list) { for (const op of list) start(c, op); return list.length; },
    /** Téléphone parti : ses ports, écouteurs et requêtes sont libérés. */
    drop(c) {
      const mine = (map, fn) => { for (const [key, v] of map) if (key.startsWith(`${c}:`)) { try { fn(v); } catch { /* déjà fermé */ } map.delete(key); } };
      mine(ports, (p) => p.disconnect());
      mine(listeners, ([event, fn]) => event.removeListener(fn));
      mine(fetches, (ctl) => ctl.abort());
    },
  };
  // Changements de chrome.storage : diffusés à tous les téléphones (ils tiennent leur cache à jour).
  chrome.storage.onChanged.addListener((changes, area) => {
    const shown = area === 'local' ? withoutPrivate(changes) : changes;
    if (Object.keys(shown).length) emit({ t: 'storage', area, changes: shown });
  });
  return 'prêt';
})();
