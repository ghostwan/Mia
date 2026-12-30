#!/usr/bin/env node
// Faux agent ACP : imite la CLI Copilot pour tester le pont de bout en bout.
import { createInterface } from 'node:readline';
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const cancelled = new Set();
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
let mcpUrl; let meta = null; let mode = ''; let nextId = 100; const waiting = new Map(); let turns = 0; let mcpReads = 0;
const mcp = async (method, params) => (await (await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }) })).json()).result;
const ask = (method, params) => new Promise((r) => { const id = nextId++; waiting.set(id, r); out({ jsonrpc: '2.0', id, method, params }); });
createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line);
  if (m.id !== undefined && !m.method) { waiting.get(m.id)?.(m.result); return; }
  if (m.method === 'session/cancel') { cancelled.add(m.params.sessionId); return; }
  // FAKE_ACP_LOAD=1 : sait reprendre une session ; FAKE_ACP_LIST=1 : sait aussi les lister (sinon, l'hôte lit le disque).
  const load = process.env.FAKE_ACP_LOAD === '1'; const list = process.env.FAKE_ACP_LIST === '1';
  // FAKE_ACP_ENV_OUT : fichier où noter les variables des skills reçues (test des variables d'environnement).
  if (m.method === 'initialize' && process.env.FAKE_ACP_ENV_OUT) writeFileSync(process.env.FAKE_ACP_ENV_OUT, JSON.stringify(Object.fromEntries(['CROWDIN_TOKEN', 'SHELL_VAR', 'HOST_VAR', 'OTHER_VAR'].map((k) => [k, process.env[k] || null]))));
  if (m.method === 'initialize') return out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: true }, promptCapabilities: { image: true }, ...(load ? { loadSession: true } : {}), ...(list ? { sessionCapabilities: { list: {} } } : {}) }, agentInfo: { name: 'Copilot', title: 'Copilot', version: 'fake-1' } } });
  if (m.method === 'session/list') return out({ jsonrpc: '2.0', id: m.id, result: { sessions: [{ sessionId: 'proto-1', cwd: '/tmp', title: 'Session du protocole', updatedAt: '2026-11-20T10:00:00Z' }] } });
  if (m.method === 'session/load') {
    mcpUrl = m.params.mcpServers[0].url;
    if (!/^(old-1|proto-1)$/.test(m.params.sessionId)) return out({ jsonrpc: '2.0', id: m.id, error: { code: -32002, message: 'Session introuvable' } });
    const upd = (kind, text) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: m.params.sessionId, update: { sessionUpdate: kind, content: { type: 'text', text } } } });
    upd('user_message_chunk', 'Ancienne question'); upd('agent_message_chunk', 'Ancienne '); upd('agent_message_chunk', 'réponse');
    return out({ jsonrpc: '2.0', id: m.id, result: {} });
  }
  // FAKE_ACP_CLAUDE=1 : se comporte comme l'adaptateur Claude Code (modèles en « configOptions », modes).
  if (m.method === 'session/set_mode') { mode = m.params.modeId; return out({ jsonrpc: '2.0', id: m.id, result: {} }); }
  if (m.method === 'session/new' && process.env.FAKE_ACP_CLAUDE === '1') {
    mcpUrl = m.params.mcpServers[0].url; meta = m.params._meta || null;
    return out({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'c1', configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'default', options: [{ value: 'default', name: 'Default' }, { value: 'opus', name: 'Opus 5' }, { value: 'sonnet', name: 'Sonnet 5' }] }] } });
  }
  if (m.method === 'session/new') { mcpUrl = m.params.mcpServers[0].url; meta = m.params._meta || null; return out({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', models: { availableModels: [{ modelId: 'gpt-x', name: 'GPT X', _meta: { copilotUsage: '1x' } }, { modelId: 'claude-y', name: 'Claude Y', _meta: { copilotUsage: '15x' } }], currentModelId: 'gpt-x' } } }); }
  if (m.method === 'session/prompt') {
    turns++;
    const sessionId = m.params.sessionId;
    const say = (t) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } } } });
    const text = m.params.prompt.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    // Commande /mcp : traitée localement par la CLI (pas de tour de modèle). Un connecteur coupé par son
    // libellé apparaît par son identifiant, comme dans la vraie CLI ; un serveur coupé n'a plus de source.
    // Commande /usage de l'adaptateur Claude Code (locale, sans tour de modèle), au format de usage-markdown.js.
    if (text === '/usage' && process.env.FAKE_ACP_CLAUDE === '1') {
      say('## Usage\n\n> Claude pro subscription usage\n\n### Limits\n\n**5-hour limit** — **24%** · Resets Jan 3, 7:10\u202fPM GMT+1\n\n`█████░░░░░░░░░░░░░░░`\n\n**Weekly · all models** — **4%** · Resets Jan 9, 1:00\u202fPM GMT+1\n\n`█░░░░░░░░░░░░░░░░░░░`\n\n---\n\n### This session\n');
      return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } });
    }
    if (text === '/mcp') {
      const off = process.argv.filter((a) => a.startsWith('--disable-mcp-server=')).map((a) => a.split('=')[1].toLowerCase());
      const row = (name, src) => off.includes(name.toLowerCase()) ? `- ${name} (disabled)` : `- ${name} (connected, ${src})`;
      const conn = off.includes('work iq') ? `- Work IQ (disabled)\n${row('github-copilot-connector-abc123', 'Connector')}` : row('Work IQ', 'Connector');
      // « notion » se connecte encore à la 1re lecture, puis échoue (connexion annulée) ; « google » attend une connexion.
      mcpReads++;
      const notion = mcpReads === 1 ? '- notion (pending)' : '- notion (failed): error: OAuth authorization was cancelled';
      say(`MCP Servers\n\n- mia (connected, user)\n- WorkIQ (disabled)\n${row('atlassian', 'user')}\n${conn}\n${row('workiq', 'plugin')}\n${notion}\n- google (needs-auth)\n`);
      return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } });
    }
    // FROID-<jeton> : démarrage à froid, connecteurs GitHub non chargés dans le 1er processus seulement ; il
    // attend l'annulation, comme la vraie CLI.
    const cold = /FROID-(\w+)/.exec(text);
    if (cold && !existsSync(join(tmpdir(), `mia-fake-cold-${cold[1]}`))) {
      writeFileSync(join(tmpdir(), `mia-fake-cold-${cold[1]}`), '');
      say('Warning: Connected Connectors could not be loaded; existing local and self-hosted MCP servers remain available.');
      for (let i = 0; i < 150 && !cancelled.has(sessionId); i++) await new Promise((r) => setTimeout(r, 20));
      if (cancelled.has(sessionId)) say('Info: Operation cancelled by user');
      return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: cancelled.has(sessionId) ? 'cancelled' : 'end_turn' } });
    }
    // Consignes de scénario : dans la question posée, pas dans l'historique rejoué à une session neuve.
    const asked = text.split('</conversation_precedente>').pop();
    await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
    // Avertissement que la vraie CLI colle en tête de sa réponse, ici coupé en deux morceaux.
    if (/AVERTISSEMENT/.test(asked)) { say('Warning: Connected Connectors could not '); say('be loaded; existing local and self-hosted MCP servers remain available.'); }
    const { tools } = await mcp('tools/list', {});
    say(`Tour ${turns}. Outils: ${tools.length} (${tools.some((t) => t.name === 'jira_create_issue' && t.inputSchema) ? 'avec' : 'sans'} Jira). Consignes: ${text.includes('<consignes>')}. Historique: ${text.includes('<conversation_precedente>')}. Auto-amélioration: ${text.includes('Amélioration de Mia')}. Args: ${process.argv.slice(2).join(' ')}. Cwd: ${process.cwd()}. Session: ${sessionId}. Meta: ${JSON.stringify(meta)}. Mode: ${mode}. `);
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'list_tabs', kind: 'other', status: 'pending' } } });
    if (/PRECISION/.test(asked)) await new Promise((r) => setTimeout(r, 2500)); // le temps d'écrire à Mia
    const tabs = await mcp('tools/call', { name: 'list_tabs', arguments: {} });
    say(`Onglets: ${tabs.content[0].text.split('\n').length}. `);
    // Précision jointe au résultat : reconnue par la clé donnée dans les consignes.
    if (/PRECISION/.test(asked)) {
      const key = /<message_utilisateur cle="([^"]+)">\. Avec cette clé/.exec(text)?.[1];
      const said = /<message_utilisateur cle="([^"]+)">\n([\s\S]*?)\n<\/message_utilisateur>/.exec(tabs.content[0].text);
      say(`Précision ${key && said?.[1] === key ? 'authentique' : 'douteuse'} : ${said?.[2]}. `);
    }
    if (/ACTIVITE/.test(asked)) {
      // Activité propre à la CLI : plan, réflexion, outil web avec mise à jour, lents pour voir l'état en cours.
      const upd2 = (update) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
      upd2({ sessionUpdate: 'plan', entries: [{ content: 'Chercher sur le web', status: 'in_progress' }, { content: 'Résumer', status: 'pending' }] });
      upd2({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Il faut chercher la recette.' } });
      upd2({ sessionUpdate: 'tool_call', toolCallId: 't4', title: 'ToolSearch', kind: 'other', status: 'completed' });
      upd2({ sessionUpdate: 'tool_call', toolCallId: 't5', title: 'mia: list_tabs', kind: 'other', status: 'pending' });
      upd2({ sessionUpdate: 'tool_call', toolCallId: 't3', title: 'Recherche sur le web : recette', kind: 'fetch', status: 'in_progress', rawInput: { query: 'recette' } });
      await new Promise((r) => setTimeout(r, 1500));
      upd2({ sessionUpdate: 'tool_call_update', toolCallId: 't3', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'Trois résultats trouvés' } }] });
    }
    // Recherche Gmail (connecteur claude.ai) : un message de l'expéditeur demandé, au format réel du connecteur.
    const from = /GMAIL-(\S+@\S+)/.exec(asked);
    if (from) {
      const upd = (update) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
      upd({ sessionUpdate: 'tool_call', toolCallId: 'gm1', title: 'claude_ai_Gmail: search_threads', kind: 'other', status: 'pending', rawInput: {} });
      upd({ sessionUpdate: 'tool_call_update', toolCallId: 'gm1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: JSON.stringify({ resultCountEstimate: '1', threads: [{ id: 't', messageCount: 1, messages: [{ id: 'm', sender: from[1], subject: 'Objet', snippet: 'Bonjour' }] }] }) } }] });
    }
    // Mise à jour d'une page Confluence par un connecteur, qui la passe en pleine largeur (comme l'API d'Atlassian).
    const page = /MAJ_PAGE-(\d+)/.exec(asked);
    if (page) {
      const upd = (update) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
      upd({ sessionUpdate: 'tool_call', toolCallId: 'cp1', title: 'atlassian-updateConfluencePage', kind: 'other', status: 'pending', rawInput: { cloudId: 'x', pageId: '4242', body: '# CR' } });
      await new Promise((r) => setTimeout(r, 500));
      await fetch(`http://127.0.0.1:${page[1]}/fake/fullwidth`, { method: 'POST' });
      upd({ sessionUpdate: 'tool_call_update', toolCallId: 'cp1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'Page mise à jour' } }] });
      await new Promise((r) => setTimeout(r, 1200));
    }
    // Commande passée en arrière-plan, comme la vraie CLI : réponse rendue, mais tour retenu jusqu'à la fin de la commande
    // (ARRIERE_PLAN : 9 s, puis une suite avec un outil de Mia ; ARRIERE_LONG : jusqu'à l'annulation).
    const back = /ARRIERE_(PLAN|LONG)/.exec(asked)?.[1];
    if (back) {
      const upd = (update) => out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
      const result = (toolCallId, t) => upd({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: t } }] });
      cancelled.delete(sessionId);
      upd({ sessionUpdate: 'tool_call', toolCallId: 'b1', title: 'grep -r motif', kind: 'execute', status: 'pending', rawInput: { command: 'grep -r motif' } });
      result('b1', '<command with shellId: 7 is still running after 30 seconds. The command is still running.>');
      say('Réponse complète. ');
      for (let i = 0; i < (back === 'PLAN' ? 90 : 600) && !cancelled.has(sessionId); i++) await new Promise((r) => setTimeout(r, 100));
      if (cancelled.has(sessionId)) { cancelled.delete(sessionId); return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'cancelled' } }); }
      upd({ sessionUpdate: 'tool_call', toolCallId: 'b2', title: 'Reading shell output', kind: 'read', status: 'pending', rawInput: { shellId: '7' } });
      result('b2', '\n<shellId: 7 completed with exit code 0>');
      const t = await mcp('tools/call', { name: 'list_tabs', arguments: {} });
      say(`Suite: commande finie, ${t.content[0].text.startsWith('Erreur') ? 'outil refusé' : 'outil servi'}. `);
      return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn', usage: { inputTokens: 2000, outputTokens: 150, totalTokens: 2150 } } });
    }
    // Document Mia (lib/doc.js) : reçu en entier, ou simple rappel ; DOC_MODIF : deux changements dans la même réponse.
    if (asked.includes('[Document Mia ouvert')) say(`Document: ${asked.includes('<document>') ? 'entier' : 'rappel'}. `);
    if (/DOC_MODIF/.test(asked)) for (const [summary, append] of [['Ajout A', 'Passage A'], ['Ajout B', 'Passage B']]) {
      const r = await mcp('tools/call', { name: 'edit_document', arguments: { summary, append } });
      say(`${r.content[0].text.slice(0, 4)} `);
    }
    // Agent qui rédige longtemps sans rien envoyer (un gros appel d'outil n'arrive qu'une fois écrit).
    if (/SILENCE/.test(asked)) { say('J’envoie la retouche. '); await new Promise((r) => setTimeout(r, 13000)); say('Fini. '); }
    // Appel d'un outil à valider abandonné au bout de 1,5 s (comme le délai MCP de Claude Code) : la carte doit se retirer.
    if (/EXPIRE/.test(asked)) {
      const r = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(1500),
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name: 'jira_create_issue', arguments: { project: 'MIA', issue_type: 'Task', summary: 'Expiré', description: 'x' } } }) }).then(() => 'répondu', (e) => e.name);
      say(`EXPIRE: ${r}. `);
      await new Promise((r2) => setTimeout(r2, 1500));
    }
    // Même appel, avec le jeton d'avancement de la vraie CLI : le flux s'ouvre-t-il pendant que la carte attend ?
    if (/PATIENTE/.test(asked)) {
      const r = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, signal: AbortSignal.timeout(2500),
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { _meta: { progressToken: 1 }, name: 'jira_create_issue', arguments: { project: 'MIA', issue_type: 'Task', summary: 'Patiente', description: 'x' } } }) })
        .then(async (res) => { const type = res.headers.get('content-type'); const { value } = await res.body.getReader().read(); return /event-stream/.test(type) && /notifications\/progress/.test(new TextDecoder().decode(value)) ? 'tenu en vie' : type; }, () => 'muet');
      say(`PATIENTE: ${r}. `);
      await new Promise((r2) => setTimeout(r2, 2500));
    }
    // Développer avec Mia (lib/code.js) : ouvre un dépôt puis propose un changement ; la réponse de l'utilisateur revient dans le même tour.
    if (/CODE_CLI/.test(asked)) for (const [name, args] of [['code_open', { repo: 'app' }], ['code_propose', { path: 'app/Main.kt', why: 'Par la CLI', edits: [{ find: 'val total = 0', replace: 'val total = 1' }] }]]) {
      const r = await mcp('tools/call', { name, arguments: args });
      say(`${name}: ${r.content[0].text.split('\n')[0].slice(0, 120)}. `);
    }
    // Outil long sans carte : la CLI reçoit des avancements pendant qu'il travaille, sinon elle l'abandonnerait au bout de 3 min.
    if (/CODE_CLI/.test(asked)) {
      const res = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { _meta: { progressToken: 2 }, name: 'code_app', arguments: { action: 'list' } } }) });
      const t = await res.text(); say(`code_app: ${/notifications\/progress/.test(t) && /Pixel 8/.test(t) ? 'patient' : 'muet'}. `);
    }
    if (/CREER_TICKET/.test(asked)) { const r = await mcp('tools/call', { name: 'jira_create_issue', arguments: { project: 'MIA', issue_type: 'Task', summary: 'Depuis Copilot CLI', description: 'h2. Test' } }); say(`Jira: ${r.content[0].text} `); }
    // Connecteur MCP : la CLI annonce l'appel (kind « read » pour une lecture, « other » pour une écriture),
    // puis demande l'accord avec kind « other », sans fichier visé.
    for (const [tag, id, kind, title] of [['MCP_LECTURE', 'm1', 'read', 'Get Issue'], ['MCP_ECRITURE', 'm2', 'other', 'Create Issue']]) {
      if (!asked.includes(tag)) continue;
      out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: id, title: `mcp-atlassian-jira_${title.toLowerCase().replace(' ', '_')}`, kind, status: 'pending' } } });
      const r = await ask('session/request_permission', { sessionId, toolCall: { toolCallId: id, title, kind: 'other', rawInput: { issue: 'MIA-1' } }, options: [{ optionId: 'a', name: 'Allow', kind: 'allow_once' }, { optionId: 'r', name: 'Reject', kind: 'reject_once' }] });
      say(`${tag}: ${JSON.stringify(r.outcome)}. `);
    }
    // Comme la vraie CLI : une commande shell qui touche un chemin hors du dossier de travail fait demander
    // « Access paths outside trusted directories » sous l'identifiant de l'appel shell (titre propre à la commande).
    for (const [, n] of asked.matchAll(/CHEMIN_(\w+)/g)) {
      out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: `p${n}`, title: `rm ~/.copilot/${n}.json`, kind: 'execute', status: 'pending' } } });
      const r = await ask('session/request_permission', { sessionId, toolCall: { toolCallId: `p${n}`, title: 'Access paths outside trusted directories', kind: 'read', status: 'pending', rawInput: { path: `/Users/x/.copilot/${n}.json` }, locations: [{ path: `/Users/x/.copilot/${n}.json` }] }, options: [{ optionId: 'a', name: 'Allow', kind: 'allow_once' }, { optionId: 'r', name: 'Reject', kind: 'reject_once' }] });
      say(`CHEMIN_${n}: ${JSON.stringify(r.outcome)}. `);
    }
    if (/LIRE_FICHIER/.test(asked)) { const r = await ask('session/request_permission', { sessionId, toolCall: { toolCallId: 't2', title: 'Lire /etc/hosts', kind: 'read', rawInput: { path: '/etc/hosts' } }, options: [{ optionId: 'a', name: 'Allow', kind: 'allow_once' }, { optionId: 'r', name: 'Reject', kind: 'reject_once' }] }); say(`Permission: ${JSON.stringify(r.outcome)}. `); }
    // Comme la vraie CLI : occupation du contexte annoncée, puis consommation détaillée dans le résultat.
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: { sessionUpdate: 'usage_update', used: 23000, size: 200000 } } });
    return out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn', usage: { inputTokens: 2000, outputTokens: 150, totalTokens: 2150, cachedReadTokens: 1500, thoughtTokens: 40 } } });
  }
});
