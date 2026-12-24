// Parcours complet sur mobile, contre l'émulateur (voir README). Captures dans $CAPTURES.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const EMULATEUR = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}`;
const RACINE = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const serveur = http.createServer((req, res) => {
  const nom = path.basename(req.url === '/' ? 'index.html' : req.url);
  if (nom === 'config.js') { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); res.end("export const PROJET = 'demo-heures';"); return; }
  const f = path.join(RACINE, nom);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(nom)] });
  res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${serveur.address().port}/`;
  const nav = await chromium.launch();
  const erreurs = [];

  const telephone = async (appareil) => {
    const ctx = await nav.newContext({ ...devices[appareil], locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    // La page appelle la vraie adresse Firestore (la CSP est donc testée), redirigée vers l'émulateur.
    await ctx.route('https://firestore.googleapis.com/**', async (route) => {
      const r = route.request();
      const rep = await fetch(r.url().replace('https://firestore.googleapis.com', EMULATEUR),
        { method: r.method(), body: r.postData() ?? undefined, headers: { 'Content-Type': 'application/json' } });
      await route.fulfill({ status: rep.status, body: await rep.text(), headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => erreurs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/40[34]/.test(m.text())) erreurs.push(m.text()); });
    page.on('dialog', (d) => d.accept());
    return page;
  };
  const photo = async (page, nom) => {
    const large = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(large, false, `débordement horizontal : ${nom}`);
    if (process.env.CAPTURES) await page.screenshot({ path: path.join(process.env.CAPTURES, `${nom}.png`), fullPage: true });
  };
  const bouton = (page, name) => page.getByRole('button', { name, exact: true });
  const badge = (page, texte) => page.locator('.badge', { hasText: texte }).first().waitFor();
  const signer = async (page) => {
    const z = page.locator('.signature.active');
    await z.scrollIntoViewIfNeeded();
    const b = await z.boundingBox();
    await page.mouse.move(b.x + 40, b.y + 70);
    await page.mouse.down();
    for (let i = 1; i < 30; i++) await page.mouse.move(b.x + 40 + i * 7, b.y + 65 + 30 * Math.sin(i / 2));
    await page.mouse.up();
  };

  const moi = await telephone('iPhone 13');
  const nouvelle = async () => {
    await moi.goto(url);
    await bouton(moi, 'Nouvelle feuille').click();
    await moi.getByLabel('Ton nom').fill('Camille Durand');
    await moi.getByLabel('Boulangerie').fill('Au Bon Levain');
    await bouton(moi, 'Créer le lien à signer').click();
    await moi.getByText('Le début ou la fin manque.').waitFor();
    await moi.getByLabel('Date').fill('2026-12-21');
    await moi.getByLabel('Début').fill('22:00');
    await moi.getByLabel('Fin').fill('06:00');
    await moi.getByLabel('Pause (min)').fill('30');
    await bouton(moi, 'Dupliquer le dernier jour').click();
    assert.equal(await moi.getByLabel('Date').nth(1).inputValue(), '2026-12-22');
    assert.equal(await moi.locator('.total .nombre').textContent(), '15 h 00');
    await photo(moi, '1-saisie');
    await bouton(moi, 'Créer le lien à signer').click();
    await badge(moi, 'En attente');
    await photo(moi, '2-envoyee');
    const f = await moi.evaluate(() => JSON.parse(localStorage.getItem('releve-heures')).feuilles.at(-1));
    return { lien: `${url}#${f.acces.id}.${f.acces.cle}`, secret: f.acces.secret };
  };
  const reveiller = () => moi.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

  // 1. Signature simple, avec commentaire
  let { lien } = await nouvelle();
  let chef = await telephone('Pixel 7');
  await chef.goto(lien);
  await bouton(chef, 'Valider et signer').click();
  await chef.getByText('Indiquez votre nom.').waitFor();
  await chef.getByLabel('Votre nom').fill('Dominique Martin');
  await bouton(chef, 'Valider et signer').click();
  await chef.getByText('Signez dans le cadre.').waitFor();
  await chef.getByLabel('Commentaire général').fill('Merci <b>beaucoup</b>');
  await signer(chef);
  const rival = await telephone('Pixel 7');
  await rival.goto(lien);
  await rival.getByLabel('Votre nom').fill('Autre');
  await signer(rival);
  await bouton(chef, 'Valider et signer').click();
  await badge(chef, 'Validée');
  await bouton(rival, 'Valider et signer').click();
  await rival.getByText('Une réponse a déjà été enregistrée').waitFor();
  await reveiller();
  await badge(moi, 'Validée');
  await moi.getByText('Merci <b>beaucoup</b>').waitFor();
  console.log('ok - signature simple, mise à jour automatique, double signature signalée');

  // 2 et 3. Modifications acceptées puis contestées
  for (const accepte of [true, false]) {
    let secret;
    ({ lien, secret } = await nouvelle());
    chef = await telephone('Pixel 7');
    await chef.goto(lien);
    await bouton(chef, 'Corriger ou commenter').first().click();
    await chef.getByLabel('Fin').fill('05:30');
    await chef.getByLabel('Commentaire (facultatif)').fill('Parti à 5 h 30');
    await bouton(chef, 'Terminé').click();
    await bouton(chef, 'Corriger ou commenter').nth(1).click();
    await bouton(chef, 'Retirer ce jour').click();
    await bouton(chef, 'Ajouter un jour oublié').click();
    await chef.getByLabel('Date').fill('2026-12-23');
    await chef.getByLabel('Début').fill('05:00');
    await chef.getByLabel('Fin').fill('09:00');
    await bouton(chef, 'Terminé').click();
    await chef.getByLabel('Votre nom').fill('Dominique Martin');
    await signer(chef);
    await photo(chef, '3-responsable');
    await bouton(chef, 'Signer avec 3 modifications').click();
    await badge(chef, 'Modifiée, à vérifier');
    assert.equal(await bouton(chef, 'J\'accepte').count(), 0);
    await moi.goto(url);
    await badge(moi, 'Modifiée, à vérifier');
    await photo(moi, '4-accueil');
    await moi.locator('a.carte').first().click();
    await moi.getByText('Parti à 5 h 30').waitFor();
    await moi.getByText('Total d\'origine : 15 h 00 (écart −4 h 00).').waitFor();
    await photo(moi, '5-modifications');
    if (accepte) {
      await bouton(moi, 'J\'accepte').click();
      await badge(moi, 'Validée');
    } else {
      await bouton(moi, 'Je conteste').click();
      await moi.getByText('Explique pourquoi tu contestes.').waitFor();
      await moi.getByLabel('Motif').fill('J\'étais là mardi');
      await bouton(moi, 'Je conteste').click();
      await badge(moi, 'Contestée');
      await photo(moi, '6-contestee');
    }
    await chef.reload();
    await badge(chef, accepte ? 'Validée' : 'Contestée');
    const secours = await telephone('iPhone SE');
    await secours.goto(`${lien}.${secret}`);
    await badge(secours, accepte ? 'Validée' : 'Contestée');
    await bouton(secours, 'Faire une nouvelle version').click();
    await bouton(secours, 'Créer le lien à signer').waitFor();
    await photo(secours, '7-petit-ecran');
    console.log(`ok - modifications ${accepte ? 'acceptées' : 'contestées'}, lien de secours, nouvelle version`);
  }

  await chef.goto('about:blank');
  await chef.goto(`${lien.slice(0, -3)}AAA`);
  await chef.getByText('Lien incomplet ou abîmé').waitFor();
  console.log('ok - mauvaise clé');
  assert.deepEqual(erreurs, []);
  console.log('ok - aucune erreur console');
  await nav.close();
  serveur.close();
})().catch((e) => { console.error(e); process.exit(1); });
