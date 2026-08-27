# Registre de Stock — plateforme multi-utilisateurs

Application web complète pour gérer les entrées et sorties d'articles :
- base de données réelle (SQLite, fichier `data/stock.db`) partagée par tous les utilisateurs ;
- montants en **Francs CFA (FCFA)** ;
- génération d'un **ticket PDF** téléchargeable pour chaque sortie ;
- accès protégé par mot de passe partagé (utilisable par plusieurs personnes en même temps).

## 1. Utilisation en local (pour tester avant de déployer)

Prérequis : [Node.js](https://nodejs.org) version 18 ou plus.

```bash
cd stock-app
npm install
cp .env.example .env
# ouvrez .env et changez APP_PASSWORD et SESSION_SECRET
npm start
```

Ouvrez ensuite `http://localhost:3000`, connectez-vous avec le mot de passe défini dans `.env`.
La base de données se crée automatiquement dans `data/stock.db` au premier démarrage.

## 2. Déployer comme vrai site web accessible à plusieurs personnes

Trois options simples, de la plus facile à la plus autonome.

### Option A — Railway ou Render (le plus simple, gratuit pour démarrer)

1. Créez un dépôt Git avec ce dossier (`git init && git add . && git commit -m "init"`) et poussez-le sur GitHub.
2. Sur [Railway](https://railway.app) ou [Render](https://render.com) : « New Web Service » → connectez le dépôt GitHub.
3. Configurez les variables d'environnement dans leur interface (onglet *Environment* / *Variables*) :
   - `APP_PASSWORD` = votre mot de passe d'accès
   - `SESSION_SECRET` = une longue chaîne aléatoire
   - `TRUST_PROXY` = `1`
   - `NODE_ENV` = `production`
4. Build command : `npm install` — Start command : `npm start`.
5. **Important** : ajoutez un « volume persistant » (Railway : *Volume* ; Render : *Disk*) monté sur `/app/data`, sinon la base de données sera effacée à chaque redéploiement.
6. Une fois déployé, la plateforme est accessible via l'URL fournie par la plateforme (ex. `https://votre-app.up.railway.app`), pour tous ceux à qui vous donnez le mot de passe.

### Option B — Un VPS (serveur privé, ex. OVH, Contabo, DigitalOcean) avec Docker

```bash
# sur le serveur, après avoir copié le dossier stock-app
cp .env.example .env
nano .env    # changez APP_PASSWORD et SESSION_SECRET

docker build -t registre-stock .
docker run -d --name registre-stock \
  --env-file .env \
  -p 3000:3000 \
  -v $(pwd)/data:/app/data \
  --restart unless-stopped \
  registre-stock
```

Placez ensuite un reverse proxy devant (Nginx ou Caddy) pour servir le site en HTTPS sur votre nom de domaine. Exemple minimal avec **Caddy** (gère le certificat HTTPS automatiquement) :

```
votre-domaine.com {
    reverse_proxy localhost:3000
}
```

Avec un reverse proxy HTTPS, mettez `TRUST_PROXY=1` dans `.env`.

### Option C — VPS sans Docker, avec PM2

```bash
npm install -g pm2
cd stock-app
npm install --omit=dev
cp .env.example .env && nano .env
pm2 start server.js --name registre-stock
pm2 save
pm2 startup   # pour redémarrer automatiquement au reboot du serveur
```

## 3. Sécurité — points à vérifier avant d'ouvrir l'accès

- **Changez `APP_PASSWORD` et `SESSION_SECRET`** dans `.env` — ne gardez jamais les valeurs par défaut.
- **Servez toujours le site en HTTPS** en production (Railway/Render le font automatiquement ; sur un VPS, utilisez Caddy ou Nginx + Let's Encrypt). Sans HTTPS, le mot de passe circule en clair.
- Le modèle d'accès actuel est un **mot de passe unique partagé** par toute l'équipe (simple et suffisant pour un usage interne). Si vous avez besoin de comptes individuels avec des droits différents (ex. certains peuvent seulement enregistrer des sorties, d'autres gèrent aussi le stock), c'est une évolution possible — dites-le-moi.
- Pensez à **sauvegarder régulièrement** le fichier `data/stock.db` (copie simple du fichier, ou script de sauvegarde automatique).

## 4. Structure du projet

```
stock-app/
├── server.js          # serveur Express : API, authentification, génération PDF
├── db.js              # initialisation de la base SQLite
├── package.json
├── Dockerfile
├── .env.example        # variables à copier vers .env
├── data/                # base de données SQLite (créée automatiquement)
└── public/
    ├── login.html       # page de connexion
    ├── index.html        # page principale
    ├── style.css          # habillage visuel
    └── app.js              # logique de l'interface (appels API, écrans)
```

## 5. Sauvegarde et export

La base est un unique fichier `data/stock.db`. Pour la sauvegarder : copiez simplement ce fichier régulièrement (ex. tâche planifiée `cron` qui le copie vers un stockage distant). Pour la restaurer, remplacez le fichier et redémarrez le serveur.
