# Relevé d'heures intérim

Page web mobile : l'intérimaire note ses heures, envoie un lien, le responsable vérifie, corrige ou commente, puis signe au doigt. La réponse revient automatiquement. Aucun compte ni téléchargement pour le responsable.

## Mise en service (une seule fois)

1. **Firebase** : sur <https://console.firebase.google.com>, créer un projet (offre gratuite Spark, Google Analytics inutile).
2. Dans **Firestore Database**, créer une base : nom `(default)`, région européenne (ex. `eur3`), mode **production**.
3. Onglet **Règles** : remplacer tout le contenu par celui de [`firestore.rules`](firestore.rules), puis **Publier**.
4. **Paramètres du projet** : copier l'**ID du projet** dans [`config.js`](config.js).
5. **GitHub** : Settings → General → Danger Zone → rendre le dépôt public.
6. Settings → Pages → « Deploy from a branch », choisir la branche et le dossier `/ (root)`.

## Fonctionnement

- Les heures sont chiffrées dans le navigateur (AES-GCM). La clé est dans le lien, après le `#` : ni Firebase ni GitHub ne la reçoivent. **Toute personne ayant le lien peut lire la feuille, et la signer tant qu'elle ne l'est pas.**
- Heures d'origine, réponse du responsable et décision de l'intérimaire sont écrites une seule fois chacune, à l'heure du serveur.
- Accepter ou contester exige un code gardé sur le téléphone de l'intérimaire. Le « lien de secours » le contient : ne pas le partager. Le conserver est utile, car Safari peut effacer les données d'un site non visité depuis 7 jours.
- Pour effacer une feuille en ligne : console Firebase → Firestore → `feuilles`.

## Limites

- Signature électronique simple, sans vérification d'identité : vérifier que l'agence d'intérim l'accepte.
- Les changements d'heure été/hiver ne sont pas pris en compte (une nuit de mars et une d'octobre).

## Tests

```sh
npm test                 # calculs et chiffrement
node tests/regles.mjs    # règles, émulateur Firestore lancé sur 127.0.0.1:8080
node tests/e2e.cjs       # parcours complet, émulateur lancé et Playwright installé
```

Lancer l'émulateur avec les règles du dépôt : `java -jar cloud-firestore-emulator-*.jar --port 8080 --rules firestore.rules`
