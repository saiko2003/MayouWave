# MayouWave

Lecteur musical de bureau pour Windows 10 et 11 (x64) : fichiers locaux, recherche en ligne avec lecture intégrale quand la source l'autorise, et widget flottant qui continue de piloter la musique quand la fenêtre est fermée.

![Accueil](docs/captures/01-accueil.png)

## Écouter un premier morceau

1. Lance `release/MayouWave-Installation-0.2.4-x64.exe`. L'installateur **n'est pas signé** : Windows peut afficher « Windows a protégé votre ordinateur ». Clique sur « Informations complémentaires », puis « Exécuter quand même ».
2. Appuie sur `Ctrl+F` et tape un titre, un artiste, une playlist, ou colle un lien.
3. Appuie sur `Entrée`, ou clique sur un résultat.
4. Il manque quelque chose ? Au-dessus des résultats, passe sur **YouTube**, **YouTube Music** ou **SoundCloud** : le site officiel s'ouvre dans la fenêtre avec la même recherche, et ce que tu choisis se lit dans MayouWave.

Aucun compte ni aucune clé n'est nécessaire. Si tu avais une version précédente, ferme-la (« Quitter MayouWave ») et installe par-dessus : playlists, favoris et réglages sont conservés. Pour ouvrir le widget : `Ctrl+Alt+W`, le bouton du lecteur ou l'icône près de l'horloge. Réduis la fenêtre : le widget s'ouvre tout seul et la musique continue, YouTube compris. Avec un second écran branché, la vidéo YouTube s'affiche dans sa propre fenêtre, sur cet écran, et reste visible : c'est la règle de YouTube. La croix masque la fenêtre de la même façon. Pour tout arrêter, fais un clic droit sur l'icône, puis « Quitter MayouWave ».

## Raccourcis utiles

| Touches | Action |
|---|---|
| `Ctrl+F` | Rechercher |
| `Ctrl+K` | Palette de commandes |
| `Espace` | Lecture ou pause |
| `Ctrl+←` / `Ctrl+→` | Titre précédent ou suivant |
| `Ctrl+L` / `Ctrl+Q` | Paroles ou file |
| `F11` | Plein écran |
| `Ctrl+Alt+W` | Widget, partout dans Windows |
| `Ctrl+Alt+T` | Activer ou quitter les clics traversants, partout dans Windows |

Tous se modifient dans Réglages → Raccourcis. Si une combinaison globale est déjà prise, MayouWave en choisit une voisine et l'indique dans les réglages.

## Développer

Il faut Node.js 24 ou plus récent. Les tests audio demandent aussi `ffmpeg` dans le PATH.

| Commande | Effet |
|---|---|
| `npm ci` | Installer les dépendances du fichier de verrouillage |
| `npm run dev` | Lancer avec rechargement à chaud |
| `npm run build` puis `npm start` | Construire et lancer sans installateur |
| `npm run check` | Types, traductions, tests unitaires, tests serveur et construction |
| `npm run test:e2e` | Scénarios d'acceptation dans la vraie application (environ 5 minutes, Internet et sortie audio nécessaires) |
| `npm run mesures` | Démarrage, recherche, fluidité, mémoire |
| `npm run dist` | Créer l'installateur dans `release/` |
| `npm run server` | Lancer le service social en local |

Pour tester le programme installé plutôt que les sources, indique son chemin avant de lancer les scénarios :

```powershell
$env:MAYOU_EXE = "$env:LOCALAPPDATA\Programs\MayouWave\MayouWave.exe"
```

```powershell
npm run test:e2e
```

## Où sont mes données

| Contenu | Emplacement |
|---|---|
| Playlists, favoris, réglages, historique | `%APPDATA%\MayouWave` |
| Programme | `%LOCALAPPDATA%\Programs\MayouWave` |
| Musique | Là où elle se trouve déjà. MayouWave ne modifie, ne déplace et ne supprime jamais tes fichiers |

La désinstallation retire le programme et conserve tes données. Pour tout effacer, supprime ensuite `%APPDATA%\MayouWave`.

## Organisation du code

| Dossier | Rôle |
|---|---|
| `src/main` | File, base SQLite, bibliothèque, connecteurs, fenêtres, zone de notification |
| `src/renderer/gfx` | Moteur visuel : huit scènes WebGL2 et profils de rendu |
| `src/engine` | Moteur audio unique, dans une fenêtre invisible |
| `src/renderer`, `src/widget`, `src/lyrics` | Interface principale, Pulse, paroles flottantes |
| `src/preload` | Passerelle minimale entre l'interface et le processus principal |
| `src/shared` | Types, file, recherche tolérante, paroles, formats |
| `server` | Service social facultatif (PostgreSQL, WebSocket) |

## Documentation

- [Table de parité](docs/parite.md)
- [Sources, conditions et confidentialité](docs/sources.md)
- [Formats audio, paroles et playlists](docs/formats.md)
- [Service social](server/README.md)
- [Suivi, preuves et mesures](PROGRESS.md)
