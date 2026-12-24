// Règles Firestore, à lancer avec l'émulateur (voir README).
import assert from 'node:assert/strict';
import { nouvelAcces, empreinte } from '../store.js';

const HOTE = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/`;
const RACINE = 'projects/demo-heures/databases/(default)/documents';

async function ecrire(id, champs, horodatage, options = {}) {
  const fields = Object.fromEntries(Object.entries(champs).map(([k, v]) => [k, { stringValue: v }]));
  const r = await fetch(`${HOTE}${RACINE}:commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [options.supprimer ? { delete: `${RACINE}/feuilles/${id}` } : {
        update: { name: `${RACINE}/${options.collection ?? 'feuilles'}/${id}`, fields },
        updateMask: { fieldPaths: Object.keys(champs) },
        ...(horodatage && { updateTransforms: [{ fieldPath: horodatage, setToServerValue: 'REQUEST_TIME' }] }),
      }],
    }),
  });
  return r.status;
}
async function verifier(nom, attendu, action) {
  assert.equal(await action, attendu, nom);
  console.log(`ok - ${nom}`);
}
const statut = async (chemin) => (await fetch(`${HOTE}${RACINE}${chemin}`)).status;

const { id, secret } = nouvelAcces();
const verrou = await empreinte(secret);
await verifier('création sans horodatage refusée', 403, ecrire(id, { feuille: 'x', verrou }));
await verifier('création avec réponse déjà remplie refusée', 403, ecrire(id, { feuille: 'x', verrou, reponse: 'r' }, 'creeLe'));
await verifier('identifiant court refusé', 403, ecrire('court', { feuille: 'x', verrou }, 'creeLe'));
await verifier('texte trop long refusé', 403, ecrire(id, { feuille: 'x'.repeat(200001), verrou }, 'creeLe'));
await verifier('autre collection refusée', 403, ecrire(id, { feuille: 'x', verrou }, 'creeLe', { collection: 'autre' }));
await verifier('création', 200, ecrire(id, { feuille: 'x', verrou }, 'creeLe'));
await verifier('lecture avec identifiant', 200, statut(`/feuilles/${id}`));
await verifier('identifiant inconnu', 404, statut(`/feuilles/${nouvelAcces().id}`));
await verifier('liste refusée', 403, statut('/feuilles'));
await verifier('heures d\'origine non modifiables', 403, ecrire(id, { feuille: 'y' }, 'creeLe'));
await verifier('verrou non modifiable', 403, ecrire(id, { verrou: await empreinte('pirate') }));
await verifier('décision avant signature refusée', 403, ecrire(id, { decision: 'd', preuve: secret }, 'decisionLe'));
await verifier('signature + heures changées refusées', 403, ecrire(id, { reponse: 'r', feuille: 'y' }, 'reponseLe'));
await verifier('signature sans horodatage refusée', 403, ecrire(id, { reponse: 'r' }));
await verifier('signature', 200, ecrire(id, { reponse: 'r' }, 'reponseLe'));
await verifier('seconde signature refusée', 403, ecrire(id, { reponse: 'r2' }, 'reponseLe'));
await verifier('décision sans code refusée', 403, ecrire(id, { decision: 'd' }, 'decisionLe'));
await verifier('décision avec mauvais code refusée', 403, ecrire(id, { decision: 'd', preuve: 'pirate' }, 'decisionLe'));
await verifier('décision', 200, ecrire(id, { decision: 'd', preuve: secret }, 'decisionLe'));
await verifier('seconde décision refusée', 403, ecrire(id, { decision: 'd2', preuve: secret }, 'decisionLe'));
await verifier('suppression refusée', 403, ecrire(id, {}, null, { supprimer: true }));

// Le bon code doit passer à tous les coups, quelle que soit son empreinte.
await Promise.all(Array.from({ length: 30 }, async () => {
  const a = nouvelAcces();
  assert.equal(await ecrire(a.id, { feuille: 'x', verrou: await empreinte(a.secret) }, 'creeLe'), 200);
  assert.equal(await ecrire(a.id, { reponse: 'r' }, 'reponseLe'), 200);
  assert.equal(await ecrire(a.id, { decision: 'd', preuve: a.secret }, 'decisionLe'), 200);
}));
console.log('ok - 30 codes différents acceptés');
