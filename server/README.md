# Service social MayouWave

Facultatif. Il gère les comptes, les profils, les amis, les liens de partage, les salons et la synchronisation. Le lecteur fonctionne entièrement sans lui. Rien n'est déployé automatiquement.

## Essayer en local

```powershell
npm run server
```

Le service écoute sur `http://127.0.0.1:8787` avec une base PostgreSQL embarquée, enregistrée dans `server/.data`. Dans MayouWave, ouvre Réglages → Social et saisis cette adresse.

## Mettre en production

1. Copie `server/.env.example` en `server/.env`, puis remplace `CHANGE_MOI` par un mot de passe long, **identique** dans `DATABASE_URL` et `POSTGRES_PASSWORD`.
2. Indique ton adresse publique dans `PUBLIC_URL`.
3. Lance `docker compose up -d --build` depuis `server`.
4. Place un proxy HTTPS (Caddy ou nginx) devant `127.0.0.1:8787`, avec le passage des WebSockets sur `/v1/ws`.

Les migrations de `server/migrations` s'appliquent au démarrage. La configuration Docker **n'a pas été exécutée** : Docker n'est pas installé sur la machine de développement. Le service a été testé avec PGlite, un PostgreSQL embarqué.

## Google et Discord

Crée une application chez chaque fournisseur, puis renseigne l'identifiant et le secret dans `server/.env`. Les adresses de retour sont :

- `PUBLIC_URL/v1/auth/google/callback`
- `PUBLIC_URL/v1/auth/discord/callback`

Les secrets restent sur le serveur. Ces deux connexions n'ont pas été testées, faute d'identifiants.

## Capacité

Un salon accepte l'hôte et 50 invités. Le test simule 50 invités sur une seule machine : une commande de l'hôte les atteint tous. Aucune mesure n'a été faite entre des ordinateurs distants ni avec plusieurs salons pleins.

Pas encore prévu : réinitialisation de mot de passe par e-mail, vérification d'adresse et répartition sur plusieurs instances.
