// Usage d'un tour ACP : Claude Code (convention Anthropic) n'inclut pas le cache dans inputTokens, Copilot CLI si.
import { acpUsage } from '../../lib/acp.js';
const check = (label, ok) => { console.log(label, ok); if (!ok) process.exitCode = 1; };
// Claude Code : entrée hors cache 300, 4 000 lus, 2 000 écrits, total = somme.
const claude = acpUsage({ input: 300, output: 573, cached: 4000, written: 2000, total: 6873 });
check('Claude Code : cache ajouté à l\'entrée', claude.input === 6300 && claude.cached === 4000 && claude.written === 2000 && claude.output === 573);
// Copilot CLI : entrée 2 000 dont 1 500 en cache, total = entrée + sortie.
const copilot = acpUsage({ input: 2000, output: 150, cached: 1500, thought: 40, total: 2150 });
check('Copilot CLI : entrée laissée telle quelle', copilot.input === 2000 && copilot.cached === 1500 && copilot.thought === 40);
// Sans total : cache plus grand que l'entrée = forcément à part.
check('sans total, cache à part', acpUsage({ input: 100, output: 10, cached: 5000 }).input === 5100);
check('sans cache', acpUsage({ input: 100, output: 10 }).input === 100);
