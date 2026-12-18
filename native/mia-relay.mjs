#!/usr/bin/env node
// Relais macOS entre Chrome et l'hôte natif de Mia.
//
// macOS marque « venant de Chrome » (com.apple.quarantine) tout fichier écrit par un programme que Chrome a
// lancé, et par tous ses descendants : paquets Python téléchargés par uvx pour les serveurs MCP de la CLI
// Copilot, Pythons installés par uv… Gatekeeper refuse ensuite d'ouvrir leurs modules compilés (.so).
// Pour sortir de cette lignée, l'hôte (mia-host.mjs) est lancé par launchd (agent com.mia.host installé par
// install.sh, un processus par connexion) ; Chrome ne lance que ce relais, qui n'écrit aucun fichier et
// recopie les trames dans les deux sens par un socket Unix.
//
//   Chrome <— stdio —> mia-relay.mjs <— socket Unix —> launchd —> mia-host.mjs
//
// Usage : mia-relay.mjs <socket> <arguments de l'hôte…>
// Si l'agent launchd est absent (socket introuvable), l'hôte est lancé directement, comme avant.
import { connect } from 'node:net';
import { spawn } from 'node:child_process';

const [socketPath, ...hostArgs] = process.argv.slice(2);

function direct() {
  const host = spawn(process.execPath, hostArgs, { stdio: 'inherit' });
  host.on('exit', (code) => { process.exitCode = code ?? 0; });
}

let connected = false;
const socket = connect(socketPath);
socket.once('connect', () => {
  connected = true;
  process.stdin.pipe(socket); // fin de stdin (Chrome ferme le port) → fin d'écriture : l'hôte s'arrête
  socket.pipe(process.stdout);
  socket.on('close', () => { process.stdin.unpipe(socket); process.stdin.destroy(); });
});
socket.on('error', () => {
  if (!connected) direct();
  else process.stdin.destroy();
});
