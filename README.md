# Centrale d’achat Polytech

Le site CAP publie le catalogue et suit les réservations, les commandes, les demandes de pennes et de pins personnalisés. Le comité gère les stocks, les prix et les profils CAP. Les règles métier restent locales. Authentik authentifie les personnes.

Une commande en attente peut être annulée depuis « Mes commandes » après
confirmation. Le serveur conserve la commande et ses lignes. Le stock reste
inchangé. Une commande archivée ne peut être modifiée que si le comité la
restaure. La consultation en lecture seule interdit toute annulation.

Le code reprend la version utilisée sur la VM, notamment les ajustements de quantités sur les commandes expédiées et l’archivage des demandes. Le dépôt d’origine réserve l’utilisation associative. Une redistribution exige de vérifier les droits.

## Exécution

- Depuis `frontend/`, lancer `npm ci` puis `npm run build` avec Node 22 ou plus récent. Servir `dist/` comme site statique avec les index par répertoire. Les fichiers de la VM ne font jamais partie du build.
- Depuis `backend/`, installer `python -m pip install -r requirements.txt` sous Python 3.11. Exécuter le bootstrap avant la première requête, puis `gunicorn --bind 0.0.0.0:8000 wsgi:app`.
- Envoyer `/api/`, `/uploads/` et `/verify` au backend en conservant le Host, le schéma HTTPS et l’en-tête Origin original. Le proxy doit fixer le schéma lui-même et interdire l’accès direct au backend. Ne pas journaliser la query string, notamment pour le callback OIDC et la vérification des cartes.
- Tester `GET /api/health` pour la vivacité, `GET /api/ready` pour le catalogue et le volume. Le processus doit avoir accès en écriture à `DATA_DIR/uploads/`. Le répertoire entier reste privé. Seul le backend délivre les images référencées.

| Variable | Contrat |
|---|---|
| `PUBLIC_BASE_URL` | Origine HTTPS sans slash final, à fournir aussi au build Astro |
| `OIDC_ISSUER` | Issuer Authentik exact de cet environnement avec slash final |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Client confidentiel individuel. Scopes openid, email, profile. Code avec PKCE S256 et signature asymétrique |
| `SECRET_KEY` | Clé aléatoire dédiée par environnement d’au moins 32 caractères. Sert aussi aux QR |
| `DATABASE_URL` | Connexion PostgreSQL dédiée, avec SSL en environnement déployé |
| `DATA_DIR` | Chemin absolu du volume, par défaut `/data` |
| `CAP_VALIDATION` | Actif par défaut. Fournir `false` uniquement après validation, au build frontend et au backend |

Le callback exact est `PUBLIC_BASE_URL/api/auth/oidc/callback`. Restreindre les deux clients temporaires aux testeurs autorisés. Le mode validation produit un catalogue fictif sur base vide et signale les essais à l’écran. Il ne rend pas les écritures fictives dans une base de production, d’où l’obligation d’isoler les bases. L’application n’effectue aucun envoi SMTP ni appel d’administration Authentik.

## Initialisation et import

`python -m app.bootstrap` crée les tables et un exemple de catalogue sur une cible de validation vierge. Le bootstrap ne crée aucun compte. Sur une cible déjà initialisée, il vérifie la présence des cinq documents et du répertoire uploads.

Pour rejouer la migration, préparer une **autre base et un autre volume**, restaurer la sauvegarde PostgreSQL cohérente des quatre tables métier et leurs dépendances, puis copier les fichiers de la même fenêtre. Placer `pins.json`, `categories.json`, `committee.json`, `penne_requests.json`, `pins_requests.json` à la racine du volume et le contenu du dossier d’images sous `uploads/`. Vérifier les sommes de contrôle des fichiers avant l’import.

```sh
python -m app.bootstrap --import-legacy --dry-run
python -m app.bootstrap --import-legacy
python -m app.bootstrap --import-legacy --dry-run
```

Le contrôle refuse un schéma incomplet, une image référencée manquante, des demandes sans profil ou une cible déjà initialisée avec des données divergentes. Les cinq documents deviennent les lignes de `cap_document` dans PostgreSQL. Les JSON d’origine restent intacts et ne sont plus relus à chaque requête. Seules les images restent sur le volume. Sauvegarder la base et le volume ensemble, après suspension des écritures pour la synchronisation finale. Les migrations Alembic historiques ne constituent pas une chaîne complète de création de schéma.

## Rapprochement

Un login sans association ne crée aucun profil. Une demande explicite est enregistrée en attente dans `cap_identity`. Après contrôle humain, le comité peut approuver un nouveau membre. Un rattachement à un ancien compte se fait avec l’outil suivant sous le contrôle des administrateurs, y compris pour le premier administrateur déjà présent dans la base.

Le CSV privé doit avoir pour en-tête `user_id,issuer,subject,reviewed,privileged_reviewed`. Utiliser l’UUID CAP et le couple issuer/subject attesté par Authentik pour ce provider. Mettre `yes` uniquement après validation individuelle de l’identité et une seconde validation explicite pour les administrateurs et vérificateurs. Ne jamais associer sur la seule adresse e-mail. Garder les CSV chiffrés hors de Git et les fournir sur l’entrée standard.

```sh
python -m app.identities < "$MAPPING"
# Seulement après approbation du rapport et sauvegarde
python -m app.identities --apply < "$MAPPING"
python -m app.identities < "$MAPPING"
```

Un conflit ou une validation manquante bloque le lot entier. Le rapport contient des compteurs. L’outil ne modifie ni les données utilisateur, ni leurs rôles, ni leurs statuts. Les anciens mots de passe et liens de récupération restent inutilisables dans CAP. Les sessions locales expirent au plus tard à l’expiration de l’ID token ou après trente minutes. La déconnexion ferme la session CAP sans imposer une déconnexion des autres services.

Avant une bascule, vérifier les effectifs par table et rôle, les documents et les images, les permissions et des commandes historiques. Conserver l’ancienne instance et la sauvegarde. En cas de retour arrière, geler les écritures et réconcilier d’abord les écarts, y compris les documents réimportés et les images ajoutées. Ne jamais remplacer une base active par la sauvegarde de la recette.

## Tests

Depuis `backend/`, lancer `python -m unittest discover -s tests -v`. Les identités et clés de signature sont synthétiques. Le fournisseur OIDC simulé est joint via le client réel avec découverte, PKCE, validation de signature, d’issuer, d’audience et de nonce. Le test par défaut utilise SQLite en mémoire. Pour PostgreSQL, définir `CAP_TEST_DATABASE_URL` vers une base dédiée dont le nom finit par `_test`. Le jeu crée et retire son propre schéma temporaire.

### Consulter une copie des données de la VM

Sur MAIN protégé uniquement, `CAP_REVIEW_DATABASE=site_cap_review_YYYYMMDD`
et `DATA_DIR=/data/review-YYYYMMDD` sélectionnent le lot déjà importé.
Le rôle applicatif doit avoir uniquement SELECT sur les tables de cette base.
Monter le volume en lecture seule. La copie refuse toute commande, demande
ou inscription. Seule la déconnexion peut être soumise. Le site en service
reste la destination des commandes réelles. Un article sans prix est conservé
dans le catalogue et ne peut pas être réservé.
