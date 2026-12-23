// Mia à distance — notifications du téléphone (Web Push), sans dépendance. Le message poussé est vide : rien de la
// conversation ne passe par le service de notifications du navigateur. Réveillé, le téléphone demande le texte à
// ce serveur (GET /__mia/push/last, derrière la clé), puis affiche la notification.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const b64 = (buf) => Buffer.from(buf).toString('base64url');

/**
 * @param {object} o
 * @param {string} o.dir dossier privé du serveur (clé de signature et abonnements, propres à cette machine)
 * @param {(...a: any[]) => void} o.log
 */
export function createPush({ dir, log }) {
  const keyFile = path.join(dir, 'push-cle.pem');
  const subsFile = path.join(dir, 'push.json');
  // Paire de clés du serveur (VAPID) : le service de notifications n'accepte que les envois signés par elle.
  if (!existsSync(keyFile)) writeFileSync(keyFile, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const privateKey = createPrivateKey(readFileSync(keyFile));
  const jwk = createPublicKey(privateKey).export({ format: 'jwk' });
  const publicKey = b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));

  let subs = [];
  try { subs = JSON.parse(readFileSync(subsFile, 'utf8')); } catch { /* aucun abonnement */ }
  const save = () => writeFileSync(subsFile, JSON.stringify(subs), { mode: 0o600 });
  let last = null; // dernière notification, lue par le téléphone à son réveil

  /** Abonnement d'un appareil : seule l'adresse du service de notifications est gardée. */
  function subscribe(endpoint, device) {
    let url;
    try { url = new URL(String(endpoint)); } catch { throw new Error('Abonnement illisible'); }
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Abonnement refusé');
    subs = subs.filter((s) => s.endpoint !== url.href);
    subs.push({ endpoint: url.href, device, at: Date.now() });
    if (subs.length > 20) subs = subs.slice(-20);
    save();
    log(`Notifications activées : ${device}`);
  }

  function header(endpoint) {
    const part = (o) => b64(JSON.stringify(o));
    const data = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://github.com/ghostwan/Mia' })}`;
    return `vapid t=${data}.${b64(sign('sha256', Buffer.from(data), { key: privateKey, dsaEncoding: 'ieee-p1363' }))}, k=${publicKey}`;
  }

  /** Réveille les appareils abonnés ; un abonnement résilié est oublié. */
  async function notify(title, body) {
    last = { title, body, at: Date.now() };
    if (!subs.length) return 0;
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        const r = await fetch(s.endpoint, { method: 'POST', headers: { authorization: header(s.endpoint), ttl: '3600', urgency: 'high', 'content-length': '0' }, signal: AbortSignal.timeout(10000) });
        if (r.status === 404 || r.status === 410) { subs = subs.filter((x) => x !== s); save(); } else if (r.ok) sent++;
        else log(`Notification refusée (${r.status}) pour ${s.device}`);
      } catch (e) { log(`Notification non envoyée à ${s.device} : ${e.cause?.code || e.message}`); }
    }));
    return sent;
  }

  return { publicKey, subscribe, notify, get last() { return last; }, get count() { return subs.length; } };
}
