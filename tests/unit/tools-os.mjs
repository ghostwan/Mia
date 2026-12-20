// Installateur des outils et commande de développement selon le système (lib/config.js), Windows compris.
import assert from 'node:assert';
import { toolsOs, devInstallCommand, toolsInstaller, TOOLS_INSTALLERS } from '../../lib/config.js';

const nav = (platform, userAgent = '') => ({ userAgentData: { platform }, userAgent });
assert.equal(toolsOs(nav('macOS')), 'mac');
assert.equal(toolsOs(nav('Windows')), 'win');
assert.equal(toolsOs({ platform: 'Win32', userAgent: '' }), 'win');
assert.equal(toolsOs(nav('Linux')), 'linux');
assert.equal(toolsOs({ platform: 'Linux x86_64', userAgent: 'CrOS' }), '');
assert.equal(toolsOs(nav('Android', 'Android')), '');

const id = 'abcdefghijklmnopabcdefghijklmnop';
assert.equal(devInstallCommand(id, {}, 'win'), `powershell -ExecutionPolicy Bypass -File native\\install.ps1 ${id}`);
assert.equal(devInstallCommand(id, { transcription: true }, 'win'), `powershell -ExecutionPolicy Bypass -File native\\install.ps1 ${id} -Transcription`);
assert.equal(devInstallCommand(id, { transcription: true }, 'mac'), `sh native/install.sh ${id} --transcription`);
// Firefox : son identifiant (mia@…) n'est pas passé, l'installateur écrit son manifeste de toute façon.
assert.equal(devInstallCommand('mia@ghostwan.github.io', {}, 'mac'), 'sh native/install.sh');
assert.equal(devInstallCommand('mia@ghostwan.github.io', { transcription: true }, 'win'), 'powershell -ExecutionPolicy Bypass -File native\\install.ps1 -Transcription');

// Lien de l'installateur : version distribuée seulement.
Object.defineProperty(globalThis, 'navigator', { value: nav('Windows'), configurable: true });
assert.equal(toolsInstaller(false), TOOLS_INSTALLERS.win);
assert.ok(TOOLS_INSTALLERS.win.endsWith('/Mia-Outils-Windows.exe'));
assert.equal(toolsInstaller(), '', 'copie du dépôt (DEV_COPY) : le script');
console.log('tools-os : ok');
