// Dépôt distant pour les tests de « Développer avec Mia » : adresse ssh d'une fausse forge, servie depuis un dossier par un faux ssh.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const URL_SSH = 'git@gitlab.exemple.test:mobile/app.git';
export const TEMPLATE = '## Pourquoi\n<!-- le contexte -->\n\n## Tests\n- [ ] Testé sur un appareil\n\n/label ~mobile\n';
// Aucun vrai serveur ne doit être joint, quelle que soit la configuration git de la machine : certaines redirigent git@github.com vers
// https avec un vrai compte (vu dans un conteneur : le faux projet avait été envoyé sur le vrai dépôt).
for (const k of Object.keys(process.env)) if (/^GIT_(CONFIG|SSH|ASKPASS|DIR|WORK_TREE)/.test(k)) delete process.env[k];
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'ssh:file' });
export const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Projet dans `app` (branche main, envoyée), dépôt distant sous `root`/distant ; auteur réglé dans le dépôt. */
/** `url` : autre adresse que celle de la fausse forge. Un fichier « lecture-seule » dans `root` y refuse les envois (pas sur les autres dépôts). */
export function fakeRemote({ root, app, url = URL_SSH }) {
  const path = url.split(':')[1]; const bare = join(root, 'distant', path); mkdirSync(dirname(bare), { recursive: true }); mkdirSync(join(app, '.gitlab/merge_request_templates'), { recursive: true });
  const ssh = join(root, 'ssh.sh'); writeFileSync(ssh, `#!/bin/sh\nfor last; do :; done\ncase "$last" in git-receive-pack*${path}*) [ -f "${root}/lecture-seule" ] && { echo "ERROR: Permission to ${path} denied." >&2; exit 1; };; esac\ncd "${root}/distant" && exec sh -c "$last"\n`, { mode: 0o755 });
  writeFileSync(join(app, '.gitlab/merge_request_templates/Default.md'), TEMPLATE); writeFileSync(join(app, 'a.kt'), 'val a = 1\n'); writeFileSync(join(app, 'b.kt'), 'val b = 1\n'); writeFileSync(join(app, 'vieux.kt'), 'val v = 1\n');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(app, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 'Alice Martin'], ['user.email', 'alice@exemple.fr'], ['commit.gpgsign', 'false'], ['core.sshCommand', ssh], ['ssh.variant', 'ssh']]) git(app, 'config', k, v);
  git(app, 'add', '-A'); git(app, 'commit', '-qm', 'Départ'); git(app, 'remote', 'add', 'origin', url);
  if (git(app, 'remote', 'get-url', '--push', 'origin') !== url) throw new Error('la configuration git de cette machine redirige la fausse adresse : test arrêté avant tout envoi.');
  git(app, 'push', '-q', '-u', 'origin', 'main');
  return { bare };
}
