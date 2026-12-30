// Dépôt distant pour les tests de « Développer avec Mia » : adresse ssh d'une fausse forge, servie depuis un dossier par un faux ssh.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const URL_SSH = 'git@gitlab.exemple.test:mobile/app.git';
export const TEMPLATE = '## Pourquoi\n<!-- le contexte -->\n\n## Tests\n- [ ] Testé sur un appareil\n\n/label ~mobile\n';
export const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Projet dans `app` (branche main, envoyée), dépôt distant sous `root`/distant ; auteur réglé dans le dépôt. */
export function fakeRemote({ root, app }) {
  const bare = join(root, 'distant/mobile/app.git'); mkdirSync(dirname(bare), { recursive: true }); mkdirSync(join(app, '.gitlab/merge_request_templates'), { recursive: true });
  const ssh = join(root, 'ssh.sh'); writeFileSync(ssh, `#!/bin/sh\nfor last; do :; done\ncd "${root}/distant" && exec sh -c "$last"\n`, { mode: 0o755 });
  writeFileSync(join(app, '.gitlab/merge_request_templates/Default.md'), TEMPLATE); writeFileSync(join(app, 'a.kt'), 'val a = 1\n'); writeFileSync(join(app, 'b.kt'), 'val b = 1\n'); writeFileSync(join(app, 'vieux.kt'), 'val v = 1\n');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]); git(app, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 'Alice Martin'], ['user.email', 'alice@exemple.fr'], ['commit.gpgsign', 'false'], ['core.sshCommand', ssh], ['ssh.variant', 'ssh']]) git(app, 'config', k, v);
  git(app, 'add', '-A'); git(app, 'commit', '-qm', 'Départ'); git(app, 'remote', 'add', 'origin', URL_SSH); git(app, 'push', '-q', '-u', 'origin', 'main');
  return { bare };
}
