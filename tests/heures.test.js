import test from 'node:test';
import assert from 'node:assert/strict';
import { duree, total, formater, erreurJour, lendemain, comparer, nbModifications, statut } from '../heures.js';
import { chiffrer, dechiffrer, nouvelAcces, empreinte } from '../store.js';

const jour = (id, debut, fin, pause = 0, date = '2026-12-21') => ({ id, date, debut, fin, pause });

test('durées : journée, passage de minuit, pause', () => {
  assert.equal(duree(jour('a', '05:00', '12:30', 30)), 420);
  assert.equal(duree(jour('a', '22:00', '06:00', 20)), 460);
  assert.equal(duree(jour('a', '16:00', '00:00')), 480);
  assert.equal(duree(jour('a', '', '06:00')), 0);
  assert.equal(total([jour('a', '05:00', '12:00'), jour('b', '22:00', '06:00')]), 900);
});

test('affichage', () => {
  assert.equal(formater(425), '7 h 05');
  assert.equal(formater(-30), '−0 h 30');
  assert.equal(lendemain('2026-12-31'), '2027-01-01');
});

test('saisies refusées', () => {
  assert.equal(erreurJour(jour('a', '05:00', '12:00', 30)), null);
  assert.ok(erreurJour(jour('a', '05:00', '05:00')));
  assert.ok(erreurJour(jour('a', '05:00', '')));
  assert.ok(erreurJour(jour('a', '05:00', '06:00', 60)));
  assert.ok(erreurJour(jour('a', '05:00', '12:00', -5)));
  assert.ok(erreurJour(jour('a', '05:00', '12:00', 0, '')));
});

test('comparaison avant/après', () => {
  const avant = [jour('a', '05:00', '12:00'), jour('b', '05:00', '12:00'), jour('c', '05:00', '12:00')];
  const apres = [jour('a', '05:00', '12:00', '0'), jour('b', '05:00', '11:30'), jour('d', '06:00', '08:00')];
  const types = Object.fromEntries(comparer(avant, apres).map((l) => [(l.avant ?? l.apres).id, l.type]));
  assert.deepEqual(types, { a: 'identique', b: 'modifie', c: 'retire', d: 'ajoute' });
  assert.equal(nbModifications(avant, apres), 3);
});

test('statuts', () => {
  const feuille = { jours: [jour('a', '05:00', '12:00')] };
  const change = { jours: [jour('a', '05:00', '11:00')] };
  assert.equal(statut({ feuille }), 'attente');
  assert.equal(statut({ feuille, reponse: feuille }), 'validee');
  assert.equal(statut({ feuille, reponse: change }), 'averifier');
  assert.equal(statut({ feuille, reponse: change, decision: { accepte: true } }), 'validee');
  assert.equal(statut({ feuille, reponse: change, decision: { accepte: false } }), 'contestee');
});

test('chiffrement', async () => {
  const acces = nouvelAcces();
  const texte = await chiffrer(acces, 'feuille', { nom: 'Zoé' });
  assert.ok(!texte.includes('Zoé'));
  assert.deepEqual(await dechiffrer(acces, 'feuille', texte), { nom: 'Zoé' });
  await assert.rejects(dechiffrer(acces, 'reponse', texte));
  await assert.rejects(dechiffrer({ ...acces, cle: nouvelAcces().cle }, 'feuille', texte));
  assert.equal((await empreinte(acces.secret)).length, 64);
});
