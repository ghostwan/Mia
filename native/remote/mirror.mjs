// Mia à distance — chat tenu par le Chrome distant. La vraie page du chat de Mia y est ouverte en permanence
// (le « pilote ») : la conversation, ses outils et ses confirmations y vivent, que le téléphone soit éveillé ou
// non. Le téléphone n'en reçoit que la description (mirror-agent.js) et y renvoie les gestes de l'utilisateur.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * @param {object} o
 * @param {(method: string, params?: object, sessionId?: string) => Promise<any>} o.cdp
 * @param {Array<(msg: object) => void>} o.handlers gestionnaires des messages du navigateur
 * @param {string} o.extensionId
 * @param {(...a: any[]) => void} o.log
 */
export function createMirror({ cdp, handlers, extensionId, log, onNotify }) {
  const PAGE = `chrome-extension://${extensionId}/sidepanel/sidepanel.html`;
  let driver = null; // { targetId, session, ready: Promise }
  const viewers = new Map(); // identifiant → { res, ready, size }
  let seq = 0;
  const say = (v, m) => v.res.write(`data: ${m}\n\n`);
  const tell = (m) => (driver ? cdp('Runtime.evaluate', { expression: `globalThis.__miaMirrorIn?.(${JSON.stringify(JSON.stringify(m))})`, returnByValue: true }, driver.session) : Promise.resolve(null));

  handlers.push((msg) => {
    if (!driver) return;
    if (msg.method === 'Runtime.bindingCalled' && msg.sessionId === driver.session && msg.params.name === '__miaMirror') {
      const payload = msg.params.payload;
      // Réponse terminée ou validation attendue : notification si aucun appareil n'affiche le chat.
      if (payload.startsWith('{"t":"notify"')) { if (![...viewers.values()].some((v) => v.visible)) { const n = JSON.parse(payload); onNotify?.(n.title, n.body); } return; }
      // Arbre complet demandé par un téléphone : pour lui seul ; les changements, pour ceux qui ont leur arbre.
      const to = /^\{"t":"full"/.test(payload) ? /,"to":"([\w-]+)"\}$/.exec(payload)?.[1] : null;
      if (to) { const v = viewers.get(to); if (v) { v.ready = true; say(v, payload); } return; }
      for (const v of viewers.values()) if (v.ready || payload.startsWith('{"t":"full"')) { v.ready = true; say(v, payload); }
    } else if (msg.method === 'Page.javascriptDialogOpening' && msg.sessionId === driver.session) {
      // Question bloquante de la page (prompt) : posée sur le téléphone ; sans téléphone, annulée.
      if (!viewers.size) { cdp('Page.handleJavaScriptDialog', { accept: false }, driver.session).catch(() => {}); return; }
      const m = JSON.stringify({ t: 'dialog', kind: msg.params.type, message: msg.params.message, value: msg.params.defaultPrompt || '' });
      for (const v of viewers.values()) say(v, m);
    } else if (msg.method === 'Page.domContentEventFired' && msg.sessionId === driver.session) {
      // Page du chat rechargée ou partie vers une autre conversation : chaque téléphone reçoit le nouvel arbre.
      for (const [id, v] of viewers) { v.ready = false; hello(id, v); }
    } else if (msg.method === 'Target.targetDestroyed' && msg.params.targetId === driver.targetId) {
      driver = null;
      for (const v of viewers.values()) { v.ready = false; say(v, '{"t":"gone"}'); }
    }
  });

  /** Demande l'arbre complet pour un téléphone ; la page peut encore se charger : nouvel essai jusqu'à sa réponse. */
  async function hello(id, v) {
    for (let i = 0; i < 100 && viewers.get(id) === v && !v.ready; i++) {
      const r = await tell({ t: 'hello', to: id, watchers: viewers.size }).catch(() => null);
      if (r?.result?.value === 'ok') return;
      await new Promise((ok) => setTimeout(ok, 150));
    }
  }

  /** Ouvre le pilote s'il ne l'est pas : la page du chat, avec l'agent injecté avant ses scripts. */
  function ensure(search = '') {
    if (driver) return driver.ready;
    const d = { targetId: null, session: null, ready: null };
    driver = d;
    d.ready = (async () => {
      d.targetId = (await cdp('Target.createTarget', { url: 'about:blank', newWindow: true })).targetId;
      d.session = (await cdp('Target.attachToTarget', { targetId: d.targetId, flatten: true })).sessionId;
      await cdp('Page.enable', {}, d.session);
      await cdp('Runtime.enable', {}, d.session);
      await cdp('Runtime.addBinding', { name: '__miaMirror' }, d.session);
      await cdp('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(path.join(HERE, 'mirror-agent.js'), 'utf8') }, d.session);
      await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }, d.session).catch(() => {});
      await cdp('Page.navigate', { url: PAGE + search }, d.session);
      log('Chat distant ouvert dans le navigateur du serveur.');
    })().catch((e) => { if (driver === d) driver = null; throw e; });
    return d.ready;
  }

  /** Taille et thème du téléphone : la page du chat se met en page comme lui. */
  async function fit(size) {
    if (!driver || !(size?.w >= 200 && size?.h >= 200)) return;
    await cdp('Emulation.setDeviceMetricsOverride', { width: Math.round(size.w), height: Math.round(size.h), deviceScaleFactor: 1, mobile: false }, driver.session).catch(() => {});
    // Heures affichées et calculées par Mia : celles du téléphone, pas celles de la machine (souvent en UTC).
    if (/^[\w+\-/]{1,64}$/.test(size.tz || '')) await cdp('Emulation.setTimezoneOverride', { timezoneId: size.tz }, driver.session).catch(() => {});
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: size.dark ? 'dark' : 'light' }] }, driver.session).catch(() => {});
  }

  /** Flux d'un téléphone : l'arbre complet d'abord, puis les changements. */
  async function watch(req, res, { search, size }) {
    await ensure(search);
    if (res.destroyed || req.socket.destroyed) return; // parti pendant l'ouverture du chat
    const id = `v${++seq}`;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
    res.write('retry: 1000\n\n');
    const v = { res, ready: false, visible: true };
    viewers.set(id, v);
    say(v, JSON.stringify({ t: 'you', id }));
    res.on('close', () => { viewers.delete(id); tell({ t: 'watchers', watchers: viewers.size }).catch(() => {}); });
    // Adresse avec paramètres (conversation à ouvrir, contexte) : le pilote s'y rend, puis décrit la page.
    if (search && driver) {
      const { result } = await cdp('Runtime.evaluate', { expression: 'location.search', returnByValue: true }, driver.session);
      if (result?.value !== search) await cdp('Page.navigate', { url: PAGE + search }, driver.session);
    }
    await fit(size);
    await hello(id, v);
  }

  /** Gestes d'un téléphone, dans l'ordre. */
  async function input(body) {
    if (!driver) throw new Error('Chat distant fermé');
    if (typeof body.visible === 'boolean') { const v = viewers.get(String(body.me)); if (v) v.visible = body.visible; }
    if (body.size) await fit(body.size);
    if (body.dialog) await cdp('Page.handleJavaScriptDialog', { accept: !!body.dialog.accept, promptText: String(body.dialog.value ?? '') }, driver.session).catch(() => {});
    if (Array.isArray(body.events) && body.events.length) await tell({ t: 'events', events: body.events });
  }

  return { ensure, watch, input, reset() { driver = null; for (const v of viewers.values()) v.res.end(); viewers.clear(); }, get targetId() { return driver?.targetId; } };
}
