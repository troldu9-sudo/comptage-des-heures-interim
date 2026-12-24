// Chiffrement dans le navigateur + lecture/écriture Firestore par REST.
// Firestore ne voit que du texte chiffré : la clé reste dans le lien, après le #.
import { PROJET } from './config.js';

export const configure = Boolean(PROJET);

const RACINE = `projects/${PROJET}/databases/(default)/documents`;
const URL_API = `https://firestore.googleapis.com/v1/${RACINE}`;

const versB64 = (octets) => {
  let s = '';
  for (const o of octets) s += String.fromCharCode(o);
  return btoa(s);
};
const depuisB64 = (texte) => Uint8Array.from(atob(texte), (c) => c.charCodeAt(0));
const versB64Url = (octets) =>
  versB64(octets).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const depuisB64Url = (texte) => depuisB64(texte.replaceAll('-', '+').replaceAll('_', '/'));

export const aleatoire = (octets = 16) => versB64Url(crypto.getRandomValues(new Uint8Array(octets)));

const importer = (cle) =>
  crypto.subtle.importKey('raw', depuisB64Url(cle), 'AES-GCM', false, ['encrypt', 'decrypt']);

// Le contexte lie le texte à sa feuille et à sa partie : impossible de les intervertir.
const contexte = (acces, partie) => new TextEncoder().encode(`${acces.id}/${partie}`);

export async function chiffrer(acces, partie, valeur) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const clair = new TextEncoder().encode(JSON.stringify(valeur));
  const chiffre = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: contexte(acces, partie) }, await importer(acces.cle), clair);
  return `${versB64(iv)}.${versB64(new Uint8Array(chiffre))}`;
}

export async function dechiffrer(acces, partie, texte) {
  const [iv, chiffre] = texte.split('.').map(depuisB64);
  const clair = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: contexte(acces, partie) }, await importer(acces.cle), chiffre);
  return JSON.parse(new TextDecoder().decode(clair));
}

export const nouvelAcces = () => ({ id: aleatoire(), cle: aleatoire(), secret: aleatoire() });

export async function empreinte(secret) {
  const octets = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(octets), (o) => o.toString(16).padStart(2, '0')).join('');
}

async function requete(chemin, options) {
  let reponse;
  try {
    reponse = await fetch(URL_API + chemin, { cache: 'no-store', ...options });
  } catch {
    throw new Error('Pas de connexion. Rien n\'a été perdu : réessayer une fois le réseau revenu.');
  }
  if (reponse.status === 404) return null;
  if (!reponse.ok) throw new Error(`Le service a refusé la demande (code ${reponse.status}).`);
  return reponse.json();
}

async function ecrire(acces, champs, horodatage, existe) {
  const fields = Object.fromEntries(
    Object.entries(champs).map(([nom, valeur]) => [nom, { stringValue: valeur }]));
  const resultat = await requete(':commit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      writes: [{
        update: { name: `${RACINE}/feuilles/${acces.id}`, fields },
        updateMask: { fieldPaths: Object.keys(champs) },
        updateTransforms: [{ fieldPath: horodatage, setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: existe },
      }],
    }),
  });
  if (!resultat) throw new Error('Feuille ou base introuvable.');
}

export async function lire(acces) {
  const doc = await requete(`/feuilles/${acces.id}`);
  if (!doc) return null;
  const f = doc.fields;
  const partie = (nom) => (f[nom] ? dechiffrer(acces, nom, f[nom].stringValue) : null);
  try {
    const [feuille, reponse, decision] =
      await Promise.all([partie('feuille'), partie('reponse'), partie('decision')]);
    return {
      feuille, reponse, decision,
      creeLe: f.creeLe?.timestampValue,
      reponseLe: f.reponseLe?.timestampValue,
      decisionLe: f.decisionLe?.timestampValue,
    };
  } catch {
    throw new Error('Lien incomplet ou abîmé : il faut le recevoir à nouveau.');
  }
}

/**
 * Écrit une partie. Si notre envoi avait déjà abouti (coupure réseau), ce n'est pas une
 * erreur ; si quelqu'un d'autre a répondu entre-temps, c'en est une.
 */
async function ecrireUneFois(acces, partie, valeur, action) {
  try {
    await action();
  } catch (erreur) {
    const etat = await lire(acces).catch(() => null);
    if (!etat?.[partie]) throw erreur;
    if (partie !== 'feuille' && JSON.stringify(etat[partie]) !== JSON.stringify(valeur)) {
      throw new Error('Une réponse a déjà été enregistrée pour cette feuille. Recharger la page pour la voir.');
    }
  }
  return lire(acces);
}

export const envoyer = (acces, feuille) => ecrireUneFois(acces, 'feuille', feuille, async () =>
  ecrire(acces, {
    feuille: await chiffrer(acces, 'feuille', feuille),
    verrou: await empreinte(acces.secret),
  }, 'creeLe', false));

export const repondre = (acces, reponse) => ecrireUneFois(acces, 'reponse', reponse, async () =>
  ecrire(acces, { reponse: await chiffrer(acces, 'reponse', reponse) }, 'reponseLe', true));

export const decider = (acces, decision) => ecrireUneFois(acces, 'decision', decision, async () =>
  ecrire(acces, {
    decision: await chiffrer(acces, 'decision', decision),
    preuve: acces.secret,
  }, 'decisionLe', true));
