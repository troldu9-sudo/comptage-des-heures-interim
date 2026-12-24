import {
  duree, total, formater, erreurJour, trier, lendemain, finitLeLendemain,
  comparer, nbModifications, statut,
} from './heures.js';
import { configure, nouvelAcces, aleatoire, envoyer, lire, repondre, decider } from './store.js';

const app = document.getElementById('app');
const annonce = document.getElementById('annonce');
const STATUTS = {
  brouillon: 'Brouillon',
  attente: 'En attente',
  averifier: 'Modifiée, à vérifier',
  validee: 'Validée',
  contestee: 'Contestée',
};
const ACTUALISATION = 20000;

// --- Outils -----------------------------------------------------------------

/** Crée un élément. Les textes passent toujours par des nœuds texte, jamais par du HTML. */
function h(balise, props = {}, ...enfants) {
  const el = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(props)) {
    if (nom.startsWith('on')) el.addEventListener(nom.slice(2), valeur);
    else if (nom in el) el[nom] = valeur;
    else el.setAttribute(nom, valeur);
  }
  el.append(...enfants.flat().filter((e) => e != null && e !== false));
  return el;
}

const afficher = (...enfants) => app.replaceChildren(...enfants.flat().filter(Boolean));
const champ = (libelle, props) => h('label', {}, libelle, h(props.rows ? 'textarea' : 'input', props));
const badge = (s) => h('span', { className: `badge ${s}` }, STATUTS[s]);
const retour = () => h('a', { href: '#' }, '← Mes feuilles');

const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const dateLongue = (date) => majuscule(new Date(`${date}T12:00:00`)
  .toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
const dateCourte = (date) => new Date(`${date}T12:00:00`)
  .toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const instant = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const horaires = (j) =>
  `${j.debut} → ${j.fin}${finitLeLendemain(j) ? ' (lendemain)' : ''}, ${Number(j.pause) ? `pause ${Number(j.pause)} min` : 'sans pause'}`;
const aujourdhui = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
function periode(jours) {
  if (!jours.length) return 'Aucun jour';
  const dates = jours.map((j) => j.date).filter(Boolean).sort();
  if (!dates.length) return 'Aucune date';
  const [debut, fin] = [dates[0], dates.at(-1)];
  return debut === fin ? dateCourte(debut) : `Du ${dateCourte(debut)} au ${dateCourte(fin)}`;
}

let minuteur;
function annoncer(texte) {
  clearTimeout(minuteur);
  annonce.textContent = texte;
  minuteur = setTimeout(() => { annonce.textContent = ''; }, 3500);
}

/** Exécute une action réseau en bloquant le bouton ; l'erreur s'affiche dans `zone`. */
async function pendant(bouton, texte, zone, action) {
  const initial = bouton.textContent;
  bouton.disabled = true;
  bouton.textContent = texte;
  zone.textContent = '';
  try {
    await action();
  } catch (e) {
    zone.textContent = e.message;
    bouton.disabled = false;
    bouton.textContent = initial;
  }
}

// --- Stockage sur le téléphone ----------------------------------------------

const CLE = 'releve-heures';
function charger() {
  try {
    return { profil: {}, feuilles: [], ...JSON.parse(localStorage.getItem(CLE)) };
  } catch {
    return { profil: {}, feuilles: [] };
  }
}
const donnees = charger();
function sauver() {
  try {
    localStorage.setItem(CLE, JSON.stringify(donnees));
  } catch {
    annoncer('Ce navigateur ne peut pas enregistrer : quitte la navigation privée.');
  }
}

const base = () => location.href.split('#')[0];
const lienPartage = (a) => `${base()}#${a.id}.${a.cle}`;
const lienPersonnel = (a) => `${lienPartage(a)}.${a.secret}`;

// --- Accueil ----------------------------------------------------------------

function accueil() {
  const remplir = () => {
    listeFeuilles.replaceChildren(...[...donnees.feuilles].reverse().map((f) =>
      h('a', { className: 'carte', href: `#/feuille/${f.ref}` },
        h('div', { className: 'ligne' },
          h('span', { className: 'fort' }, f.boulangerie || 'Boulangerie à préciser'),
          badge(f.envoyee ? f.statut : 'brouillon')),
        h('div', { className: 'ligne discret' },
          h('span', {}, periode(f.jours)),
          h('span', { className: 'nombre' }, formater(total(f.jours)))))));
  };
  const listeFeuilles = h('div', { className: 'pile' });
  remplir();
  afficher(
    h('h1', {}, 'Mes heures'),
    !configure && avertissementConfig(),
    h('button', { className: 'principal', onclick: () => ouvrir(creer()) }, 'Nouvelle feuille'),
    donnees.feuilles.length
      ? listeFeuilles
      : h('p', { className: 'discret' }, 'Une feuille par mission : note tes jours, envoie le lien, le responsable signe sur son téléphone.'),
  );
  return async () => {
    const suivies = donnees.feuilles.filter((f) => f.envoyee && ['attente', 'averifier'].includes(f.statut));
    await Promise.all(suivies.map(async (f) => {
      const etat = await lire(f.acces).catch(() => null);
      if (etat) f.statut = statut(etat);
    }));
    if (!suivies.length) return;
    sauver();
    remplir();
  };
}

const avertissementConfig = () => h('div', { className: 'carte alerte' },
  h('p', { className: 'fort' }, 'Mise en service à terminer'),
  h('p', {}, 'Tu peux saisir tes heures, mais pas encore les envoyer : il manque l\'identifiant du projet Firebase.'));

const jourVide = () => ({ id: aleatoire(6), date: aujourdhui(), debut: '', fin: '', pause: '0' });

function creer(modele) {
  const f = {
    ref: aleatoire(6),
    nom: modele?.nom ?? donnees.profil.nom ?? '',
    boulangerie: modele?.boulangerie ?? donnees.profil.boulangerie ?? '',
    jours: modele ? modele.jours.map((j) => ({ ...j, id: aleatoire(6) })) : [jourVide()],
    envoyee: false,
  };
  donnees.feuilles.push(f);
  sauver();
  navigator.storage?.persist?.().catch(() => {});
  return f;
}
const ouvrir = (f) => { location.hash = `/feuille/${f.ref}`; };

// --- Saisie des heures ------------------------------------------------------

/** Champs début / fin / pause reliés à l'objet `jour`. */
const champsHeures = (jour, surChangement) => {
  const lier = (nom) => (e) => { jour[nom] = e.target.value; surChangement(); };
  return h('div', { className: 'heures' },
    champ('Début', { type: 'time', value: jour.debut, oninput: lier('debut') }),
    champ('Fin', { type: 'time', value: jour.fin, oninput: lier('fin') }),
    champ('Pause (min)', { type: 'text', inputMode: 'numeric', value: jour.pause, oninput: lier('pause') }));
};

const resumeDuree = (j) =>
  `${formater(duree(j))}${finitLeLendemain(j) ? ', fin le lendemain' : ''}`;

function saisie(f) {
  const totalEl = h('span', { className: 'nombre' });
  const zone = h('p', { className: 'erreur', role: 'alert' });
  const jours = h('div', { className: 'pile' });
  const cartes = new Map();

  const changer = () => {
    totalEl.textContent = formater(total(f.jours));
    zone.textContent = '';
    sauver();
  };

  const carteJour = (jour) => {
    const dureeEl = h('span', { className: 'fort nombre' }, resumeDuree(jour));
    const erreur = h('p', { className: 'erreur' });
    const maj = () => { dureeEl.textContent = resumeDuree(jour); erreur.textContent = ''; changer(); };
    const carte = h('section', { className: 'carte' },
      champ('Date', { type: 'date', value: jour.date, oninput: (e) => { jour.date = e.target.value; maj(); } }),
      champsHeures(jour, maj),
      erreur,
      h('div', { className: 'ligne' }, dureeEl,
        h('button', {
          className: 'lien danger',
          onclick: () => {
            f.jours = f.jours.filter((j) => j !== jour);
            cartes.delete(jour);
            carte.remove();
            changer();
          },
        }, 'Supprimer')));
    cartes.set(jour, { carte, erreur });
    return carte;
  };

  const ajouter = (jour) => {
    f.jours.push(jour);
    const carte = carteJour(jour);
    jours.append(carte);
    changer();
    carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const envoi = h('button', {
    className: 'principal',
    disabled: !configure,
    onclick: () => {
      let premiere;
      for (const jour of f.jours) {
        const { carte, erreur } = cartes.get(jour);
        erreur.textContent = erreurJour(jour) ?? '';
        if (erreur.textContent) premiere ??= carte;
      }
      if (premiere) {
        zone.textContent = 'Corrige les jours signalés en rouge.';
        premiere.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (!f.nom.trim() || !f.boulangerie.trim()) { zone.textContent = 'Indique ton nom et la boulangerie.'; return; }
      if (!f.jours.length) { zone.textContent = 'Ajoute au moins un jour.'; return; }
      pendant(envoi, 'Création du lien…', zone, async () => {
        f.acces ??= nouvelAcces();
        sauver();
        const contenu = {
          nom: f.nom.trim(),
          boulangerie: f.boulangerie.trim(),
          jours: trier(f.jours).map((j) => ({ ...j, pause: Number(j.pause) })),
        };
        const etat = await envoyer(f.acces, contenu);
        Object.assign(f, etat.feuille, { envoyee: true, statut: statut(etat) });
        donnees.profil = { nom: f.nom, boulangerie: f.boulangerie };
        sauver();
        naviguer();
      });
    },
  }, 'Créer le lien à signer');

  jours.append(...f.jours.map(carteJour));
  afficher(
    retour(),
    h('h1', {}, 'Feuille d\'heures'),
    !configure && avertissementConfig(),
    h('section', { className: 'carte' },
      champ('Ton nom', { value: f.nom, autocomplete: 'name', maxLength: 80, oninput: (e) => { f.nom = e.target.value; changer(); } }),
      champ('Boulangerie', { value: f.boulangerie, maxLength: 80, oninput: (e) => { f.boulangerie = e.target.value; changer(); } })),
    h('h2', {}, 'Jours travaillés'),
    jours,
    h('div', { className: 'boutons' },
      h('button', { onclick: () => ajouter(jourVide()) }, 'Ajouter un jour'),
      h('button', {
        onclick: () => {
          const dernier = f.jours.at(-1);
          if (!dernier) { ajouter(jourVide()); return; }
          ajouter({ ...dernier, id: aleatoire(6), date: dernier.date ? lendemain(dernier.date) : '' });
        },
      }, 'Dupliquer le dernier jour')),
    h('div', { className: 'carte total ligne' }, h('span', {}, 'Total'), totalEl),
    zone,
    envoi,
    h('p', { className: 'discret' }, 'Une fois le lien créé, tes heures sont figées. Pour corriger, tu feras une nouvelle version.'),
    h('button', {
      className: 'lien danger',
      onclick: () => {
        if (!confirm('Supprimer ce brouillon ?')) return;
        donnees.feuilles = donnees.feuilles.filter((x) => x !== f);
        sauver();
        location.hash = '';
      },
    }, 'Supprimer ce brouillon'));
  changer();
}

// --- Signature --------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';
function dessin(traits = []) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 600 240');
  svg.setAttribute('class', 'signature');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Signature');
  const tracer = (points) => {
    const path = document.createElementNS(SVG, 'path');
    svg.append(path);
    const maj = () => {
      const p = points.map(([x, y]) => `${Number(x)} ${Number(y)}`);
      path.setAttribute('d', `M${p[0]}L${p.join('L')}`);
    };
    maj();
    return maj;
  };
  traits.forEach(tracer);
  return { svg, tracer };
}

function zoneSignature() {
  const traits = [];
  const { svg, tracer } = dessin();
  svg.classList.add('active');
  let trait, maj, pointeur;
  const point = (e) => {
    const r = svg.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) / r.width * 600), Math.round((e.clientY - r.top) / r.height * 240)];
  };
  svg.addEventListener('pointerdown', (e) => {
    if (trait) return;
    e.preventDefault();
    pointeur = e.pointerId;
    svg.setPointerCapture(pointeur);
    trait = [point(e)];
    traits.push(trait);
    maj = tracer(trait);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!trait || e.pointerId !== pointeur) return;
    const p = point(e);
    const d = trait.at(-1);
    if (Math.hypot(p[0] - d[0], p[1] - d[1]) < 3) return;
    trait.push(p);
    maj();
  });
  const finir = (e) => { if (e.pointerId === pointeur) trait = null; };
  svg.addEventListener('pointerup', finir);
  svg.addEventListener('pointercancel', finir);
  return {
    svg,
    traits,
    effacer() { traits.length = 0; trait = null; svg.replaceChildren(); },
    // Un simple point ou un effleurement ne compte pas comme une signature.
    vide: () => traits.reduce((n, t) => n + t.length, 0) < 8,
  };
}

// --- Écran du responsable ---------------------------------------------------

function ecranSignature(acces, etat) {
  const { feuille } = etat;
  // État de travail : la version du responsable, plus ses commentaires.
  const lignes = feuille.jours.map((origine) =>
    ({ origine, jour: { ...origine }, commentaire: '', retire: false, ouvert: false }));
  const version = () => lignes.filter((l) => !l.retire).map((l) => ({ ...l.jour, pause: Number(l.jour.pause) }));
  const nb = () => nbModifications(feuille.jours, version());

  const totalEl = h('span', { className: 'nombre' });
  const ecart = h('p', { className: 'discret' });
  const zone = h('p', { className: 'erreur', role: 'alert' });
  const jours = h('div', { className: 'pile' });
  const signature = zoneSignature();
  const nom = h('input', { autocomplete: 'name', maxLength: 80 });
  const general = h('textarea', { rows: 3, maxLength: 2000 });

  const envoi = h('button', { className: 'principal' });
  const maj = () => {
    const apres = total(version());
    const n = nb();
    totalEl.textContent = formater(apres);
    ecart.textContent = n ? `Total envoyé par ${feuille.nom} : ${formater(total(feuille.jours))}` : '';
    envoi.textContent = n ? `Signer avec ${n} modification${n > 1 ? 's' : ''}` : 'Valider et signer';
    zone.textContent = '';
  };

  const carte = (l) => {
    const el = h('section', { className: 'carte' });
    const rendre = () => {
      const [diff] = l.origine ? comparer([l.origine], l.retire ? [] : [l.jour]) : [{ type: 'ajoute' }];
      el.classList.toggle('modif', diff.type !== 'identique');
      const bascule = (valeurs) => () => { Object.assign(l, valeurs); rendre(); maj(); };
      if (l.retire) {
        el.replaceChildren(
          h('p', { className: 'etiquette' }, 'Jour retiré'),
          h('p', { className: 'barre' }, `${dateLongue(l.jour.date)}, ${horaires(l.jour)}`),
          l.commentaire ? h('p', { className: 'commentaire' }, l.commentaire) : '',
          h('button', { className: 'lien', onclick: bascule({ retire: false }) }, 'Rétablir ce jour'));
      } else if (l.ouvert) {
        const d = h('p', { className: 'fort nombre' }, resumeDuree(l.jour));
        const erreur = h('p', { className: 'erreur' });
        const changer = () => { d.textContent = resumeDuree(l.jour); erreur.textContent = ''; maj(); };
        el.replaceChildren(
          l.origine
            ? h('p', { className: 'fort' }, dateLongue(l.jour.date))
            : champ('Date', { type: 'date', value: l.jour.date, oninput: (e) => { l.jour.date = e.target.value; changer(); } }),
          champsHeures(l.jour, changer), d,
          champ('Commentaire (facultatif)', { rows: 2, maxLength: 1000, value: l.commentaire, oninput: (e) => { l.commentaire = e.target.value; } }),
          erreur,
          h('div', { className: 'boutons' },
            h('button', {
              className: 'danger',
              onclick: () => {
                if (l.origine) { bascule({ retire: true, ouvert: false, jour: { ...l.origine } })(); return; }
                lignes.splice(lignes.indexOf(l), 1);
                el.remove();
                maj();
              },
            }, 'Retirer ce jour'),
            h('button', {
              onclick: () => {
                erreur.textContent = erreurJour(l.jour) ?? '';
                if (!erreur.textContent) bascule({ ouvert: false })();
              },
            }, 'Terminé')));
      } else {
        el.replaceChildren(
          diff.type === 'modifie' ? h('p', { className: 'etiquette' }, 'Modifié') : '',
          diff.type === 'ajoute' ? h('p', { className: 'etiquette' }, 'Jour ajouté') : '',
          h('div', { className: 'ligne' },
            h('span', { className: 'fort' }, dateLongue(l.jour.date)),
            h('span', { className: 'fort nombre' }, formater(duree(l.jour)))),
          diff.type === 'modifie' ? h('p', { className: 'discret barre' }, horaires(l.origine)) : '',
          h('p', { className: 'discret' }, horaires(l.jour)),
          l.commentaire.trim() ? h('p', { className: 'commentaire' }, l.commentaire) : '',
          h('button', { className: 'lien', onclick: bascule({ ouvert: true }) }, 'Corriger ou commenter'));
      }
    };
    rendre();
    return el;
  };

  envoi.addEventListener('click', () => {
    const fautive = lignes.find((l) => !l.retire && erreurJour(l.jour));
    if (fautive) { zone.textContent = `Un jour est incomplet : ${erreurJour(fautive.jour)}`; return; }
    if (!nom.value.trim()) { zone.textContent = 'Indiquez votre nom.'; nom.focus(); return; }
    if (signature.vide()) { zone.textContent = 'Signez dans le cadre.'; return; }
    pendant(envoi, 'Envoi…', zone, async () => {
      await repondre(acces, {
        nom: nom.value.trim(),
        signature: signature.traits,
        jours: trier(version()),
        commentaire: general.value.trim(),
        commentaires: Object.fromEntries(lignes
          .filter((l) => l.commentaire.trim())
          .map((l) => [l.jour.id, l.commentaire.trim()])),
      });
      await naviguer();
      scrollTo(0, 0);
      annoncer('Signature enregistrée.');
    });
  });

  jours.append(...lignes.map(carte));
  afficher(
    h('h1', {}, `Heures de ${feuille.nom}`),
    h('p', { className: 'discret' }, `${feuille.boulangerie}. ${periode(feuille.jours)}. Vérifiez les heures, corrigez si besoin, puis signez en bas.`),
    jours,
    h('button', {
      onclick: () => {
        const l = { origine: null, jour: jourVide(), commentaire: '', retire: false, ouvert: true };
        lignes.push(l);
        jours.append(carte(l));
        maj();
      },
    }, 'Ajouter un jour oublié'),
    h('div', { className: 'carte total ligne' }, h('span', {}, 'Total'), totalEl),
    ecart,
    h('section', { className: 'carte' },
      h('label', {}, 'Commentaire général (facultatif)', general),
      h('label', {}, 'Votre nom', nom),
      h('div', { className: 'ligne' },
        h('span', { className: 'discret' }, 'Signez avec le doigt'),
        h('button', { className: 'lien', onclick: () => signature.effacer() }, 'Effacer')),
      signature.svg,
      zone,
      envoi,
      h('p', { className: 'discret' }, 'Votre nom, votre signature et la date seront visibles par toute personne ayant ce lien.')));
  maj();
}

// --- Feuille envoyée (lecture) ----------------------------------------------

function ligneLecture(l, commentaires) {
  const j = l.apres ?? l.avant;
  const titres = { modifie: 'Modifié', ajoute: 'Jour ajouté', retire: 'Jour retiré' };
  const modifie = l.type === 'modifie';
  return h('section', { className: `carte ${l.type === 'identique' ? '' : 'modif'}` },
    titres[l.type] && h('p', { className: 'etiquette' }, titres[l.type]),
    h('div', { className: 'ligne' },
      h('span', { className: `fort ${l.type === 'retire' ? 'barre' : ''}` }, dateLongue(j.date)),
      h('span', { className: 'fort nombre' }, modifie && duree(l.avant) !== duree(l.apres)
        ? `${formater(duree(l.avant))} → ${formater(duree(l.apres))}`
        : formater(duree(j)))),
    modifie
      ? [h('p', { className: 'discret' }, 'Avant : ', h('span', { className: 'barre' }, horaires(l.avant))),
        h('p', {}, `Après : ${horaires(l.apres)}`)]
      : h('p', { className: `discret ${l.type === 'retire' ? 'barre' : ''}` }, horaires(j)),
    commentaires[j.id] && h('p', { className: 'commentaire' }, commentaires[j.id]));
}

function ecranLecture(acces, etat, locale) {
  const { feuille, reponse, decision } = etat;
  const s = statut(etat);
  const mienne = Boolean(acces.secret);
  const avant = total(feuille.jours);
  const apres = reponse ? total(reponse.jours) : avant;
  const zone = h('p', { className: 'erreur', role: 'alert' });

  const messages = {
    attente: 'Envoie le lien au responsable. Cette page se met à jour dès qu\'il a signé.',
    averifier: mienne
      ? 'Le responsable a signé avec des modifications. Vérifie-les, puis accepte ou conteste.'
      : `Signée. ${feuille.nom} doit encore accepter les modifications.`,
    validee: decision ? `Modifications acceptées par ${feuille.nom} le ${instant(etat.decisionLe ?? etat.reponseLe)}.` : 'Signée sans modification.',
    contestee: `${feuille.nom} conteste les modifications.`,
  };

  const partager = () => {
    const url = lienPartage(acces);
    const texte = `Bonjour, voici mes heures à ${feuille.boulangerie} (${periode(feuille.jours)}). ${reponse ? 'Feuille signée :' : 'Merci de vérifier et signer ici :'}`;
    if (navigator.share) navigator.share({ text: `${texte} ${url}` }).catch(() => {});
    else window.open(`https://wa.me/?text=${encodeURIComponent(`${texte} ${url}`)}`, '_blank', 'noopener');
  };
  const copier = (url, message) => async () => {
    try {
      await navigator.clipboard.writeText(url);
      annoncer(message);
    } catch {
      prompt('Copie ce lien :', url);
    }
  };

  const actionDecision = () => {
    const motif = h('textarea', { rows: 3, maxLength: 1000 });
    const trancher = (accepte) => (e) => {
      if (!accepte && !motif.value.trim()) { zone.textContent = 'Explique pourquoi tu contestes.'; motif.focus(); return; }
      if (accepte && !confirm(`Accepter les modifications ? Total : ${formater(apres)}. Ce choix est définitif.`)) return;
      pendant(e.currentTarget, 'Envoi…', zone, async () => {
        await decider(acces, { accepte, motif: motif.value.trim() });
        await naviguer();
        scrollTo(0, 0);
      });
    };
    return h('section', { className: 'carte' },
      h('p', { className: 'fort' }, 'Ta réponse'),
      h('label', {}, 'Motif (obligatoire pour contester)', motif),
      zone,
      h('div', { className: 'boutons' },
        h('button', { className: 'danger', onclick: trancher(false) }, 'Je conteste'),
        h('button', { className: 'principal', onclick: trancher(true) }, 'J\'accepte')));
  };

  afficher(
    mienne && retour(),
    h('div', { className: 'ligne' }, h('h1', {}, mienne ? feuille.boulangerie : `Heures de ${feuille.nom}`), badge(s)),
    h('p', { className: 'discret' }, `${mienne ? feuille.nom : feuille.boulangerie}. ${periode(feuille.jours)}`),
    h('p', {}, messages[s]),
    mienne && s === 'attente' && h('button', { className: 'principal', onclick: partager }, 'Envoyer au responsable'),
    mienne && s === 'attente' && h('button', { onclick: copier(lienPartage(acces), 'Lien copié.') }, 'Copier le lien'),
    decision?.motif && h('p', { className: 'commentaire' }, `${feuille.nom} : ${decision.motif}`),
    comparer(feuille.jours, reponse?.jours ?? feuille.jours).map((l) => ligneLecture(l, reponse?.commentaires ?? {})),
    h('div', { className: 'carte total ligne' }, h('span', {}, 'Total'), h('span', { className: 'nombre' }, formater(apres))),
    apres !== avant && h('p', { className: 'discret' }, `Total d'origine : ${formater(avant)} (écart ${apres > avant ? '+' : ''}${formater(apres - avant)}).`),
    reponse && h('section', { className: 'carte' },
      reponse.commentaire && [h('p', { className: 'fort' }, 'Commentaire du responsable'), h('p', { className: 'commentaire' }, reponse.commentaire)],
      h('p', {}, `Signé par ${reponse.nom} le ${instant(etat.reponseLe)}`),
      dessin(reponse.signature).svg),
    mienne && s === 'averifier' && actionDecision(),
    mienne && reponse && h('button', { onclick: partager }, 'Partager la feuille signée'),
    mienne && h('button', {
      onclick: () => ouvrir(creer(feuille)),
    }, 'Faire une nouvelle version'),
    mienne && h('details', { className: 'discret' },
      h('summary', {}, 'Lien de secours'),
      h('p', {}, 'Garde-le pour toi : il permet de retrouver cette feuille si ton navigateur efface ses données, et d\'accepter ou contester à ta place.'),
      h('button', { className: 'lien', onclick: copier(lienPersonnel(acces), 'Lien de secours copié. Ne l\'envoie à personne.') }, 'Copier mon lien de secours')),
    mienne && locale && h('button', {
      className: 'lien danger',
      onclick: () => {
        if (!confirm('Retirer cette feuille de ta liste ? Le lien envoyé restera valable.')) return;
        donnees.feuilles = donnees.feuilles.filter((f) => f !== locale);
        sauver();
        location.hash = '';
      },
    }, 'Retirer de ma liste'));
}

// --- Navigation -------------------------------------------------------------

/** Affiche une feuille envoyée. Renvoie sa fonction d'actualisation, si utile. */
async function feuilleEnvoyee(acces, locale, encoreActif) {
  afficher(h('p', { className: 'discret' }, 'Chargement…'));
  let etat;
  try {
    etat = await lire(acces);
    if (!etat) throw new Error('Cette feuille est introuvable. Vérifie que le lien est complet.');
  } catch (e) {
    if (encoreActif()) {
      afficher(locale && retour(), h('h1', {}, 'Impossible d\'ouvrir la feuille'), h('p', {}, e.message),
        h('button', { onclick: naviguer }, 'Réessayer'));
    }
    return null;
  }
  if (!encoreActif()) return null;
  const memoriser = () => { if (locale) { locale.statut = statut(etat); sauver(); } };
  memoriser();
  // Le responsable : pas d'actualisation, pour ne jamais effacer ce qu'il saisit.
  if (!acces.secret && !etat.reponse) { ecranSignature(acces, etat); return null; }
  ecranLecture(acces, etat, locale);
  return async () => {
    if (etat.decision || (etat.reponse && acces.secret)) return;
    const nouvel = await lire(acces).catch(() => null);
    if (!nouvel || !encoreActif() || statut(nouvel) === statut(etat)) return;
    etat = nouvel;
    memoriser();
    ecranLecture(acces, etat, locale);
  };
}

let passage = 0;
let actualiser = null;

async function naviguer() {
  const numero = ++passage;
  const encoreActif = () => numero === passage;
  actualiser = null;
  const route = location.hash.slice(1);
  let suite = null;

  const local = /^\/feuille\/(.+)$/.exec(route);
  const partage = /^([\w-]{20,})\.([\w-]{20,})(?:\.([\w-]{20,}))?$/.exec(route);
  if (local) {
    const f = donnees.feuilles.find((x) => x.ref === local[1]);
    if (!f) { location.hash = ''; return; }
    if (f.envoyee) suite = await feuilleEnvoyee(f.acces, f, encoreActif);
    else saisie(f);
  } else if (partage) {
    const [, id, cle, secret] = partage;
    let f = donnees.feuilles.find((x) => x.envoyee && x.acces.id === id);
    if (!f && secret) f = await restaurer({ id, cle, secret });
    if (!encoreActif()) return;
    suite = await feuilleEnvoyee(f?.acces ?? { id, cle, secret }, f, encoreActif);
  } else if (route && !route.startsWith('/')) {
    afficher(h('h1', {}, 'Lien incomplet'), h('p', {}, 'Il faut recevoir le lien à nouveau et l\'ouvrir en entier.'));
  } else {
    suite = accueil();
  }
  if (!encoreActif()) return;
  actualiser = suite;
  if (route.startsWith('/') || !route) actualiser?.();
}

/** Remet dans la liste une feuille ouverte avec son lien de secours. */
async function restaurer(acces) {
  const etat = await lire(acces).catch(() => null);
  if (!etat) return null;
  const f = { ref: aleatoire(6), ...etat.feuille, acces, envoyee: true, statut: statut(etat) };
  donnees.feuilles.push(f);
  sauver();
  return f;
}

addEventListener('hashchange', () => { scrollTo(0, 0); naviguer(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) actualiser?.(); });
setInterval(() => { if (!document.hidden) actualiser?.(); }, ACTUALISATION);
naviguer();
