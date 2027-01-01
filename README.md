# Puce

Un carnet de notes à puces, simple et personnel, pour PC et téléphone.

- `index.html`, `style.css`, `app.js` : l'application, sans étape de construction
- `map.js` : War Map (année, mois, jours, périodes)
- `sync.js` : synchronisation et partage avec Supabase
- `sw.js` : ouverture sans réseau
- `supabase/schema.sql` : base de données et règles d'accès
- `dev/` : serveur d'essai local et tests

Le dépôt ne contient aucune note. Elles vivent dans le navigateur et dans une base privée, limitée à un seul compte.

Avant de publier, `node dev/stamp.mjs` inscrit la nouvelle version dans les fichiers (fait aussi par `dev/run.sh`).

## Tester

```
cd dev && npm install && cd ..
node dev/sql-test.mjs
SHOTS=. bash dev/run.sh 4751 dev/sync-test.mjs
PORT=4760 node dev/update-test.mjs
```
