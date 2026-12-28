// Garde-fou des tests : `waitForFunction(async …)` n'attend rien (une promesse est déjà une valeur vraie) et rend le test
// instable. Pour une condition asynchrone : `waitFor` de tests/lib.js.
import assert from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../e2e/', import.meta.url);
const bad = readdirSync(dir).filter((f) => f.endsWith('.js') && /waitForFunction\(\s*async\b/.test(readFileSync(new URL(f, dir), 'utf8')));
assert.deepEqual(bad, [], 'waitForFunction(async …) n\'attend rien : utiliser waitFor de tests/lib.js');
console.log('attentes asynchrones : ok');
