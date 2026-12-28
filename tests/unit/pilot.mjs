// Mode auto (lib/pilot.js) : ce qui passe sans carte dans l'onglet confié, et ce qui reste à valider.
import assert from 'node:assert';
import { irreversible, pilotStop, pilotUrlStop, piloting } from '../../lib/pilot.js';

for (const t of ['Supprimer', 'Envoyer', 'Envoyer le message', 'Publier la page', 'Payer 12 €', 'Valider la commande', 'Delete branch', 'Send', 'btnDelete', 'send-button', 'Annuler l’abonnement', 'Commenter', 'Réinitialiser', 'Déployer', 'Submit', 'Buy now', 'Confirmer']) assert.ok(irreversible(t), `à valider : ${t}`);
for (const t of ['Suivant', 'Rechercher', 'Annuler', 'Fermer', 'Ajouter un niveau', 'Créer', 'Enregistrer', 'Blog posts', 'Payload', 'Trier par date', 'Voir les commentaires', 'Sender', '', undefined]) assert.ok(!irreversible(t), `sans carte : ${t}`);

const origin = 'https://exemple.fr';
const at = (o) => ({ ok: true, text: 'x', origin, kind: 'other', hint: 'Suivant', target: '', submit: '', ...o });
const click = (o) => pilotStop('click', at(o), { origin });
const enter = (o) => pilotStop('key', at({ kind: 'field', hint: 'Message', ...o }), { origin, key: 'Enter' });
assert.strictEqual(click(), '');
assert.match(click({ hint: 'Supprimer' }), /difficile à annuler/);
assert.strictEqual(click({ kind: 'field', hint: 'Message à envoyer' }), '', 'cliquer dans un champ n’envoie rien');
assert.strictEqual(click({ kind: 'link', target: `${origin}/page2` }), '');
for (const target of ['https://autre.fr/', 'https://sous.exemple.fr/', 'http://exemple.fr/', 'mailto:a@exemple.fr']) assert.match(click({ target }), /hors du site/, target);
assert.strictEqual(click({ target: 'javascript:void(0)' }), '');
assert.match(click({ origin: 'https://paiement.test' }), /cadre/);
assert.match(click({ origin: 'null' }), /cadre/);
assert.strictEqual(pilotStop('click', { ok: false }, { origin }), '', 'élément absent : l’action échoue seule');
assert.match(enter(), /Entrée peut envoyer/, 'messagerie : Entrée envoie');
assert.strictEqual(enter({ search: true }), '');
assert.strictEqual(enter({ hint: 'Rechercher un client' }), '');
assert.strictEqual(enter({ submit: 'Suivant' }), '');
assert.match(enter({ submit: 'Envoyer' }), /difficile à annuler/);
assert.match(enter({ search: true, target: 'https://autre.fr/q' }), /hors du site/);
assert.strictEqual(pilotStop('key', at({ kind: 'field' }), { origin, key: ' ' }), '');
assert.match(pilotStop('key', at({ hint: 'Supprimer' }), { origin, key: ' ' }), /difficile/);
assert.strictEqual(pilotStop('key', at({ hint: 'Supprimer' }), { origin, key: 'ArrowDown' }), '');
assert.strictEqual(pilotStop('fill', at({ kind: 'field' }), { origin, value: 'supprimer' }), '');
assert.match(pilotStop('fill', at({ origin: 'https://autre.fr' }), { origin }), /cadre/);
assert.match(pilotStop('select', at(), { origin, value: 'Supprimer la sélection' }), /difficile/);
assert.strictEqual(pilotUrlStop(`${origin}/a?page=2`, origin), '');
assert.match(pilotUrlStop('https://autre.fr/a', origin), /hors du site/);
assert.match(pilotUrlStop(`${origin}/projets/3/delete`, origin), /difficile/);
const grant = { tabId: 4, origin };
assert.ok(piloting(grant, { tabId: 4, origin }));
assert.ok(!piloting(grant, { tabId: 5, origin }) && !piloting(grant, { tabId: 4, origin: 'https://sous.exemple.fr' }) && !piloting(undefined, { tabId: 4, origin }) && !piloting({ tabId: 4, origin: '' }, { tabId: 4, origin: '' }));
console.log('pilot: sans carte dans l’onglet et le site confiés, sauf envoi, publication, suppression, paiement, sortie du site');
