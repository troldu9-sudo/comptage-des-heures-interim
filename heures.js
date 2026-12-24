// Calculs purs. Un jour : { id, date: 'AAAA-MM-JJ', debut: 'HH:MM', fin: 'HH:MM', pause: minutes }

const enMinutes = (heure) => {
  const m = /^(\d\d):(\d\d)$/.exec(heure ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Minutes travaillées, pause déduite. Une fin avant le début = le lendemain. */
export function duree({ debut, fin, pause }) {
  const d = enMinutes(debut);
  const f = enMinutes(fin);
  if (Number.isNaN(d) || Number.isNaN(f) || d === f) return 0;
  return Math.max(0, (f - d + 1440) % 1440 - (Number(pause) || 0));
}

export const finitLeLendemain = ({ debut, fin }) => enMinutes(fin) < enMinutes(debut);

export const total = (jours) => jours.reduce((somme, jour) => somme + duree(jour), 0);

export function formater(minutes) {
  const abs = Math.abs(minutes);
  return `${minutes < 0 ? '−' : ''}${Math.floor(abs / 60)} h ${String(abs % 60).padStart(2, '0')}`;
}

/** Message d'erreur pour un jour, ou null s'il est correct. */
export function erreurJour(jour) {
  if (!/^\d{4}-\d\d-\d\d$/.test(jour.date ?? '')) return 'La date manque.';
  const d = enMinutes(jour.debut);
  const f = enMinutes(jour.fin);
  if (Number.isNaN(d) || Number.isNaN(f)) return 'Le début ou la fin manque.';
  if (d === f) return 'Le début et la fin sont identiques.';
  const pause = Number(jour.pause);
  if (!Number.isInteger(pause) || pause < 0) return 'La pause doit être un nombre de minutes.';
  if (duree(jour) === 0) return 'La pause est plus longue que la journée.';
  return null;
}

export const trier = (jours) =>
  [...jours].sort((a, b) => `${a.date} ${a.debut}`.localeCompare(`${b.date} ${b.debut}`));

export function lendemain(date) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const CHAMPS = ['date', 'debut', 'fin', 'pause'];

/** Une ligne par jour : { type: 'identique'|'modifie'|'ajoute'|'retire', avant, apres, champs } */
export function comparer(avant, apres) {
  const nouveaux = new Map(apres.map((jour) => [jour.id, jour]));
  const lignes = avant.map((jour) => {
    const nouveau = nouveaux.get(jour.id);
    nouveaux.delete(jour.id);
    if (!nouveau) return { type: 'retire', avant: jour, apres: null, champs: [] };
    const champs = CHAMPS.filter((c) => String(jour[c]) !== String(nouveau[c]));
    return { type: champs.length ? 'modifie' : 'identique', avant: jour, apres: nouveau, champs };
  });
  for (const jour of nouveaux.values()) {
    lignes.push({ type: 'ajoute', avant: null, apres: jour, champs: [] });
  }
  const cle = (l) => { const j = l.avant ?? l.apres; return `${j.date} ${j.debut}`; };
  return lignes.sort((a, b) => cle(a).localeCompare(cle(b)));
}

export const nbModifications = (avant, apres) =>
  comparer(avant, apres).filter((l) => l.type !== 'identique').length;

/** attente | validee | averifier | contestee */
export function statut({ feuille, reponse, decision }) {
  if (!reponse) return 'attente';
  if (!nbModifications(feuille.jours, reponse.jours)) return 'validee';
  if (!decision) return 'averifier';
  return decision.accepte ? 'validee' : 'contestee';
}
