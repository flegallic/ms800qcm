# QCM technique — Azure Static Web Apps

Plateforme de QCM pour les tests techniques de recrutement, avec :

- **Interface admin** (`/admin/`), réservée à votre compte Microsoft :
  - ajout et modification des questions, avec un **aperçu en direct de ce que voit le candidat** ;
  - catégories, difficulté, temps par question, points, extrait de code, choix unique ou multiple ;
  - import et export JSON (un exemple est fourni dans l'admin) ;
  - invitation d'un candidat, qui génère un **lien unique** à usage unique avec une date d'expiration ;
  - suivi : statut, score, réponses détaillées, temps passé par question, **alertes de comportement**.
- **Page candidat** (`/?t=…`) :
  - les bonnes réponses **ne quittent jamais le serveur** ;
  - un **chronomètre par question, vérifié côté serveur** (recharger la page ne le remet pas à zéro) ;
  - **pas de retour arrière** ;
  - les questions sont tirées au hasard et les réponses mélangées pour chaque candidat ;
  - plein écran, copier-coller et clic droit désactivés, filigrane au nom du candidat (dissuade les photos d'écran) ;
  - le serveur enregistre les sorties de fenêtre, changements d'onglet, sorties du plein écran et tentatives de copie.

> ⚠️ Aucun outil web ne peut empêcher à 100 % un candidat d'utiliser son téléphone. Le système rend la triche **lente, risquée et visible**. Pour les profils retenus, complétez par un court échange oral sur 2 ou 3 réponses.

---

## Structure

```
web/                      → site (HTML/CSS/JS, sans étape de build)
  index.html              → page candidat
  admin/                  → interface d'administration
  js/render.js            → rendu des questions (partagé candidat / aperçu admin)
  staticwebapp.config.json→ sécurité : rôle "admin", en-têtes, runtime Node 20
api/                      → Azure Functions (Node.js, modèle v4)
  src/functions/index.js  → déclaration des routes
  src/lib/                → logique (questions, sessions, stockage Table)
```

Stockage : **Azure Table Storage** (2 tables créées automatiquement : `questions` et `sessions`).

---

## Déploiement (≈ 15 minutes)

### 1. Pousser le code sur GitHub

```bash
cd qcm-technique
git init && git add . && git commit -m "QCM technique"
git branch -M main
git remote add origin https://github.com/<votre-org>/qcm-technique.git
git push -u origin main
```

Un dépôt **privé** est recommandé.

### 2. Créer un compte de stockage (pour les questions et les résultats)

Portail Azure → **Comptes de stockage** → **Créer** :
- Performances : **Standard**, Redondance : **LRS** (le moins cher, quelques centimes par mois pour cet usage)
- Une fois créé : **Sécurité + mise en réseau → Clés d'accès** → copiez la **Chaîne de connexion** (key1).

### 3. Créer la Static Web App

Portail Azure → **Static Web Apps** → **Créer** :
- Type de plan : **Gratuit**
- Source : **GitHub** → choisissez votre organisation, le dépôt et la branche `main`
- Détails de build :
  - Préréglages de build : **Custom**
  - Emplacement de l'application : `web`
  - Emplacement de l'API : `api`
  - Emplacement de sortie : *(laisser vide)*

Azure ajoute automatiquement un workflow GitHub Actions à votre dépôt. Chaque `git push` redéploie le site (2 à 3 minutes).

### 4. Brancher le stockage

Static Web App → **Paramètres → Variables d'environnement** → **Ajouter** :

| Nom | Valeur |
|---|---|
| `STORAGE_CONNECTION_STRING` | la chaîne de connexion copiée à l'étape 2 |

Enregistrez.

### 5. Vous donner le rôle admin

Static Web App → **Paramètres → Gestion des rôles** → **Inviter** :
- Fournisseur d'authentification : **Microsoft Entra ID**
- Utilisateur invité : votre adresse e-mail Microsoft
- Rôle : `admin`  ← exactement ce mot
- **Générer**, puis ouvrez le lien d'invitation et acceptez.

Faites de même pour chaque collègue recruteur (jusqu'à 25 personnes avec le plan gratuit).

### 6. C'est prêt

- Admin : `https://<votre-site>.azurestaticapps.net/admin/`
- Commencez par **Importer** → « Télécharger un exemple » pour voir le format, ou créez vos questions une par une.
- Onglet **Candidats** → saisissez le nom → **Générer le lien du test** → envoyez le lien.

---

## Utilisation au quotidien

**Ajouter une question** : Questions → *+ Nouvelle question*. Le panneau de droite montre exactement ce que verra le candidat. Cochez « Montrer les bonnes réponses » pour vérifier votre corrigé.

**Écrire du code dans l'énoncé** : entourez-le de `backticks` pour l'afficher en police code. Pour un bloc de plusieurs lignes, utilisez le champ « Extrait de code ».

**Désactiver une question** sans la supprimer : interrupteur « Active ». Elle ne sera plus tirée dans les nouveaux tests.

**Lire les alertes** :
| Alerte | Signification |
|---|---|
| Perte de focus de la fenêtre | le candidat a cliqué hors du navigateur (autre application, 2ᵉ écran…) |
| Onglet / fenêtre masqué | changement d'onglet ou fenêtre réduite |
| Sortie du plein écran | touche Échap ou sortie du plein écran |
| Tentative de copie / collage | Ctrl+C / Ctrl+V bloqués, mais tentés |
| Ouverture outils développeur | F12 ou Ctrl+Maj+I |

Le détail d'un candidat indique sur **quelle question** chaque alerte a eu lieu, avec le temps passé. Une bonne réponse obtenue juste après une sortie de fenêtre est un signal fort.

### Conseils pour des questions résistantes à l'IA
- Des **chronos courts** : 20 à 45 s pour une question de connaissance. Recopier la question dans une IA prend du temps.
- Des **extraits de votre propre code ou contexte** plutôt que des questions « de manuel ».
- Une **banque de questions plus grande** que le nombre tiré (par exemple 60 questions pour un test de 20). Chaque candidat a ainsi un test différent.

---

## Format d'import JSON

```json
[
  {
    "text": "Que renvoie `typeof null` ?",
    "code": "",
    "codeLang": "",
    "type": "single",
    "options": [
      { "text": "\"null\"" },
      { "text": "\"object\"", "correct": true }
    ],
    "category": "JavaScript",
    "difficulty": "facile",
    "timeLimit": 30,
    "points": 1,
    "active": true
  }
]
```

- `type` : `single` (une seule bonne réponse) ou `multiple` (le candidat doit cocher toutes les bonnes réponses, et seulement elles)
- `difficulty` : `facile`, `moyen` ou `difficile`
- `timeLimit` : de 10 à 1800 secondes
- 2 à 10 réponses par question

L'import **ajoute** les questions, il ne remplace pas les existantes. Si une seule question est invalide, rien n'est importé et la liste des erreurs s'affiche.

---

## Développement local (facultatif)

```bash
npm install -g @azure/static-web-apps-cli azure-functions-core-tools@4 azurite
azurite-table --location ./.azurite &          # émulateur de stockage
cp api/local.settings.example.json api/local.settings.json
cd api && npm install && cd ..
swa start web --api-location api
```

Ouvrez http://localhost:4280/admin/. L'émulateur de connexion de la SWA CLI vous permet de saisir le rôle `admin`.

---

## Sécurité, en résumé

- `/admin/*` et `/api/manage/*` exigent le rôle `admin` (règle SWA). L'API **revérifie** le rôle à chaque appel.
- Le lien candidat est un jeton aléatoire de 144 bits. Il expire, et une fois le test terminé il ne permet plus de répondre.
- Les réponses sont validées uniquement côté serveur. L'ordre d'affichage mélangé est reconverti côté serveur.
- Les écritures concurrentes (une réponse et une alerte envoyées en même temps) sont protégées par ETag.
- En-têtes stricts : CSP, anti-iframe, pas de cache.

## Coûts

- Static Web Apps, plan **Gratuit** : 0 €
- Azure Functions intégrées : incluses
- Table Storage : quelques centimes par mois pour quelques centaines de candidats
