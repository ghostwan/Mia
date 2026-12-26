// Faux signal-cli pour les tests : mêmes commandes et mêmes sorties JSON que le vrai, état dans FAKE_SIGNAL_DIR
// (accounts.json : comptes associés ; queue.jsonl : messages à relever ; sent.jsonl : messages envoyés ;
// calls.log : lignes de commande reçues).
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_SIGNAL_DIR;
const args = process.argv.slice(2);
const file = (n) => join(dir, n);
appendFileSync(file('calls.log'), `${args.join(' ')}\n`);
const cmd = ['link', 'listAccounts', 'receive', 'listContacts', 'listGroups', 'send'].find((c) => args.includes(c));

if (args.includes('--version')) console.log('signal-cli 0.13.99');
else if (cmd === 'listAccounts') console.log(existsSync(file('accounts.json')) ? readFileSync(file('accounts.json'), 'utf8') : '[]');
else if (cmd === 'link') {
  console.log('sgnl://linkdevice?uuid=AbCdEfGh0123456789_-xy&pub_key=BQ%2Fz0123456789abcdefghijklmnopqrstuvwxyzABCDEF%3D');
  await new Promise((r) => setTimeout(r, Number(process.env.FAKE_SIGNAL_LINK_MS) || 400));
  writeFileSync(file('accounts.json'), '[{"number":"+33600000001"}]');
  console.log('Associated with: +33600000001');
} else if (cmd === 'receive') {
  console.error('INFO  SignalAccount - journal sans intérêt');
  if (existsSync(file('queue.jsonl'))) { process.stdout.write(readFileSync(file('queue.jsonl'), 'utf8')); writeFileSync(file('queue.jsonl'), ''); }
} else if (cmd === 'listContacts') {
  console.log(JSON.stringify([
    { number: '+33611111111', uuid: '11111111-1111-4111-8111-111111111111', name: 'Léa Martin', isBlocked: false },
    { number: null, uuid: '22222222-2222-4222-8222-222222222222', name: '', profile: { givenName: 'Tom', familyName: 'Durand' }, isBlocked: false },
  ]));
} else if (cmd === 'listGroups') console.log(JSON.stringify([{ id: 'R3JvdXBlRmFtaWxsZQ==', name: 'Famille', isMember: true }]));
else if (cmd === 'send') {
  let text = '';
  for await (const d of process.stdin) text += d;
  if (text.includes('ECHEC')) { console.error('Failed to send message: Unregistered user'); process.exit(2); }
  appendFileSync(file('sent.jsonl'), `${JSON.stringify({ args, text })}\n`);
  console.log(String(Date.now()));
} else { console.error(`commande inconnue : ${args.join(' ')}`); process.exit(1); }
