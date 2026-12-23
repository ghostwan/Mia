// Mia à distance — écran d'un onglet du Chromium distant, montré sur le téléphone (se connecter à Outlook ou
// Teams, par exemple : Mia relit ensuite la session de cet onglet). L'onglet est filmé par le protocole de
// débogage (Page.startScreencast) ; les touchers et la saisie du téléphone y sont rejoués.

const KEYS = {
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
};
const DESKTOP_WIDTH = 1100; // « vue ordinateur » : la page est filmée large, puis réduite sur le téléphone

/** Adresse saisie → adresse complète (https par défaut) ; null si ce n'est pas une page web. */
export function webUrl(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null;
  } catch { return null; }
}

/**
 * @param {{ cdp: Function, handlers: Function[], hidden: (targetId: string) => boolean }} deps
 *   cdp : envoi d'une commande ; handlers : rappels des événements ; hidden : onglets à ne pas montrer (le pont).
 */
export function createScreens({ cdp, handlers, hidden }) {
  const views = new Map(); // targetId → { session, res }
  const openers = new Map(); // fenêtre → page qui l'a ouverte
  const bySession = (sessionId) => [...views.values()].find((v) => v.session === sessionId);
  const say = (v, event, data) => v.res?.write(`event: ${event}\ndata: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`);

  handlers.push((msg) => {
    if (msg.method === 'Page.screencastFrame') {
      const v = bySession(msg.sessionId);
      if (!v) return;
      cdp('Page.screencastFrameAck', { sessionId: msg.params.sessionId }, v.session).catch(() => {});
      if (v.res && v.res.writableLength < 2e6) say(v, 'frame', msg.params.data); // téléphone en retard : image sautée
    } else if (msg.method === 'Page.frameNavigated' && !msg.params.frame.parentId) {
      const v = bySession(msg.sessionId);
      if (v) say(v, 'page', { url: msg.params.frame.url });
    } else if (msg.method === 'Target.targetCreated') {
      // Fenêtre ouverte par la page affichée (connexion, choix d'un compte) : l'écran la suit.
      const t = msg.params.targetInfo;
      if (t.type !== 'page' || !t.openerId || hidden(t.targetId)) return;
      openers.set(t.targetId, t.openerId);
      const v = views.get(t.openerId);
      if (v) say(v, 'opened', { id: t.targetId });
    } else if (msg.method === 'Target.targetDestroyed') {
      const id = msg.params.targetId;
      const back = openers.get(id);
      openers.delete(id);
      const v = views.get(id);
      // Fenêtre refermée (connexion terminée) : retour à la page qui l'avait ouverte.
      if (v) { say(v, 'closed', back ? { back } : {}); v.res?.end(); views.delete(id); }
    }
  });

  /** Onglets web ouverts dans le Chromium distant (ni le pont, ni les pages internes). */
  async function list() {
    const { targetInfos } = await cdp('Target.getTargets');
    return targetInfos.filter((t) => t.type === 'page' && !hidden(t.targetId) && /^https?:/.test(t.url)).map((t) => ({ id: t.targetId, title: t.title, url: t.url }));
  }

  /** Ouvre une adresse dans une fenêtre à elle (elle reste affichée, donc filmée, quoi que fasse Mia ailleurs). */
  async function open(text) {
    const url = webUrl(text);
    if (!url) throw new Error('Adresse invalide');
    return (await cdp('Target.createTarget', { url, newWindow: true })).targetId;
  }

  /** Flux d'images d'un onglet vers un téléphone, à la taille de son écran. */
  async function watch(req, res, { id, width, height, scale, desktop }) {
    // Un onglet tout juste ouvert n'a pas encore son adresse : seuls son type et le pont sont vérifiés.
    const { targetInfos } = await cdp('Target.getTargets');
    if (hidden(id) || !targetInfos.some((t) => t.targetId === id && t.type === 'page')) { res.writeHead(404); res.end(); return; }
    let v = views.get(id);
    if (!v) {
      const { sessionId } = await cdp('Target.attachToTarget', { targetId: id, flatten: true });
      v = { session: sessionId, res: null };
      views.set(id, v);
      await cdp('Page.enable', {}, sessionId);
    }
    v.res?.end();
    v.res = res;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
    v.desktop = desktop; v.scale = scale;
    const { w, h } = await resize(v, width, height);
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 }, v.session);
    // Sans le focus de sa fenêtre, une page ignore les touches (Entrée, retour arrière) : or une seule fenêtre
    // du navigateur l'a à la fois, et Mia en ouvre d'autres. L'onglet affiché se comporte comme s'il l'avait.
    await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }, v.session).catch(() => {});
    // Clé d'accès (passkey) : ce navigateur n'en a aucune et la page attendrait sans fin une fenêtre du système.
    // Un authentificateur vide fait échouer la demande aussitôt : le site propose alors une autre méthode.
    await cdp('WebAuthn.enable', { enableUI: false }, v.session)
      .then(() => cdp('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }, v.session)).catch(() => {}); // déjà posé pour cet onglet
    await cdp('Page.bringToFront', {}, v.session).catch(() => {});
    const { result } = await cdp('Runtime.evaluate', { expression: 'location.href' }, v.session);
    say(v, 'page', { url: result?.value, width: w, height: h });
    await cdp('Page.startScreencast', { format: 'jpeg', quality: 70, everyNthFrame: 1 }, v.session);
    req.on('close', () => {
      if (v.res !== res) return;
      v.res = null;
      // Téléphone parti : l'onglet reste ouvert pour Mia, à sa taille d'ordinateur. Pas tout de suite : une
      // reconnexion (réseau, vue ordinateur) arrive juste après la coupure, et les frappes en cours doivent passer.
      setTimeout(() => { if (!v.res && views.get(id) === v) leave(id, v); }, 3000);
    });
  }
  /** Taille de la page distante : celle de la zone d'affichage du téléphone, ou large en « vue ordinateur ». */
  async function resize(v, width, height) {
    const w = v.desktop ? DESKTOP_WIDTH : width;
    const h = Math.round(height * (w / width));
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: v.desktop ? 1 : Math.min(v.scale, 2), mobile: false }, v.session);
    return { w, h };
  }
  function leave(id, v) {
    {
      views.delete(id);
      const s = v.session;
      cdp('Page.stopScreencast', {}, s).catch(() => {});
      cdp('Emulation.setTouchEmulationEnabled', { enabled: false }, s).catch(() => {});
      cdp('Emulation.setFocusEmulationEnabled', { enabled: false }, s).catch(() => {});
      cdp('Emulation.clearDeviceMetricsOverride', {}, s).then(() => cdp('Target.detachFromTarget', { sessionId: s })).catch(() => {});
    }
  }

  /** Rejoue dans l'onglet, dans l'ordre, ce que le téléphone a fait. */
  async function input(id, events) {
    const v = views.get(id);
    if (!v) throw new Error('Onglet non affiché');
    const s = v.session;
    for (const e of events) {
      if (e.k === 'touch' && /^touch(Start|Move|End|Cancel)$/.test(e.type)) {
        await cdp('Input.dispatchTouchEvent', { type: e.type, touchPoints: (e.points || []).slice(0, 2).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: p.id })) }, s);
      } else if (e.k === 'size' && e.width >= 200 && e.height >= 100) {
        // Clavier du téléphone ouvert, écran tourné : la page suit, sans rien couper.
        const { w, h } = await resize(v, Math.round(e.width), Math.round(e.height));
        say(v, 'page', { width: w, height: h });
      } else if (e.k === 'text' && typeof e.text === 'string') await cdp('Input.insertText', { text: e.text }, s);
      else if (e.k === 'key' && KEYS[e.key]) {
        const key = KEYS[e.key];
        await cdp('Input.dispatchKeyEvent', { type: key.text ? 'keyDown' : 'rawKeyDown', ...key }, s);
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key, text: undefined }, s);
      } else if (e.k === 'nav') {
        if (e.to === 'back' || e.to === 'forward') await cdp('Runtime.evaluate', { expression: `history.${e.to}()` }, s);
        else if (e.to === 'reload') await cdp('Page.reload', {}, s);
        else { const url = webUrl(e.to); if (url) await cdp('Page.navigate', { url }, s); }
      } else if (e.k === 'close') await cdp('Target.closeTarget', { targetId: id });
    }
  }

  return { list, open, watch, input, reset: () => { for (const v of views.values()) v.res?.end(); views.clear(); } };
}
