// Enregistreur : ce qu'une autre page a posé sur une réunion en cours est repris, mais ce qui est retiré ici ne revient pas.
// (Fonctions internes de la page, extraites de son code : elles ne se jouent sinon qu'avec le moteur de transcription.)
import { readFileSync } from 'node:fs';
import lib from '../lib.js';
const src = readFileSync(new URL('../../record/recorder.js', import.meta.url), 'utf8');
const code = src.slice(src.indexOf('const OUTSIDE ='), src.indexOf('const busyHere ='));
const { takeOutside, seeOutside } = new Function(`${code}; return { takeOutside, seeOutside };`)();
const stored = { id: 'm', crUrl: 'https://cr', notes: [{ at: 1, text: 'a' }, { at: 2, text: 'b' }] };
seeOutside(stored);
const mine = { id: 'm', notes: [{ at: 1, text: 'a' }] }; // « b » et le lien viennent d'être retirés ici
takeOutside(mine, stored);
lib.same('retirés ici : ne reviennent pas', mine, { id: 'm', notes: [{ at: 1, text: 'a' }] });
takeOutside(mine, { ...stored, chatId: 'c', notes: [...stored.notes, { at: 3, text: 'du chat' }] });
lib.same('ajoutés ailleurs : repris', [mine.chatId, mine.notes.map((n) => n.at)], ['c', [1, 3]]);
