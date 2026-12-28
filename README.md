# MayouWave

Lecteur musical de bureau pour Windows 10 et 11 et pour Linux (x64) : fichiers locaux, recherche en ligne avec lecture intégrale quand la source l'autorise, et widget flottant qui continue de piloter la musique quand la fenêtre est fermée.

![Accueil](docs/captures/01-accueil.png)

## Télécharger

Les fichiers sont sur la page **[Releases](https://github.com/saiko2003/MayouWave/releases/latest)**.

| Système | Fichier | Installation |
|---|---|---|
| Windows 10 et 11 | `MayouWave-Installation-…-x64.exe` | Double-clic. L'installateur **n'est pas signé** : si Windows affiche « Windows a protégé votre ordinateur », clique sur « Informations complémentaires », puis « Exécuter quand même » |
| Ubuntu, Debian et dérivés | `MayouWave-…-linux-amd64.deb` | `sudo apt install ./MayouWave-*-linux-amd64.deb` (recommandé) |
| Autres distributions | `MayouWave-…-linux-x86_64.AppImage` | `chmod +x MayouWave-*.AppImage`, puis double-clic |

### Sous Linux

La version Linux est testée automatiquement sur Ubuntu 24.04, avec un écran virtuel. Elle n'a pas encore été essayée sur un vrai bureau.

- **Wayland** : l'application se relance par XWayland, sinon le widget et la vidéo ne pourraient pas choisir leur place.
- **Widget** : la marge transparente autour de lui ne laisse pas passer les clics, sauf en mode « clics traversants ».
- **Clé YouTube** : sans trousseau (GNOME Keyring ou KWallet), elle n'est pas écrite sur le disque et il faut la ressaisir à chaque démarrage.
- **Icône de notification** : sur GNOME hors Ubuntu, il faut une extension « AppIndicator ».
- **AppImage et bac à sable** : sur Ubuntu 23.10 et plus récent avec ses réglages d'origine, l'AppImage tourne **sans** le bac à sable de sécurité de Chromium (elle te le signale). Sur Ubuntu et Debian, prends le paquet `.deb`, qui le garde actif.

## Écouter un premier morceau

1. Installe MayouWave (voir ci-dessus) et lance-le.
2. Appuie sur `Ctrl+F` et tape un titre, un artiste, une playlist, ou colle un lien.
3. Appuie sur `Entrée`, ou clique sur un résultat.
4. Il manque quelque chose ? Au-dessus des résultats, passe sur **YouTube**, **YouTube Music** ou **SoundCloud** : le site officiel s'ouvre dans la fenêtre avec la même recherche, et ce que tu choisis se lit dans MayouWave.

Aucun compte ni aucune clé n'est nécessaire. Si tu avais une version précédente, ferme-la (« Quitter MayouWave ») et installe par-dessus : playlists, favoris et réglages sont conservés. Pour ouvrir le widget : `Ctrl+Alt+W`, le bouton du lecteur ou l'icône près de l'horloge. Réduis la fenêtre : le widget s'ouvre tout seul et la musique continue, YouTube compris. Avec un second écran branché, la vidéo YouTube s'affiche dans sa propre fenêtre, sur cet écran, et reste visible : c'est la règle de YouTube. La croix masque la fenêtre de la même façon. Pour tout arrêter, fais un clic droit sur l'icône, puis « Quitter MayouWave ».

**Sortir la vidéo du widget :** le petit bouton au bout de la ligne de progression la met dans sa propre fenêtre, que tu poses où tu veux à l'écran ; « Rattacher au widget », sous la vidéo, la remet. Elle reste entière à l'écran et devant les autres fenêtres.

**La vidéo prend trop de place ?** Le bouton « Vidéo mini » (barre de lecture, widget, réglages ou icône près de l'horloge) la réduit à 200 × 200 px, le plus petit format que YouTube autorise. Elle reste affichée : YouTube interdit de garder le son en cachant l'image.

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
| `npm run dist` | Créer l'installateur Windows dans `release/` |
| `npm run dist:linux` | Sous Linux : créer le `.deb` et l'AppImage |
| `npm run notices` | Régénérer la liste des composants tiers |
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

Sous Linux, les données sont dans `~/.config/MayouWave`. Le paquet se retire avec `sudo apt remove mayouwave` ; une AppImage se supprime comme un fichier ordinaire.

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

## Licence

MayouWave est sous [licence d'usage personnel](LICENSE). Ce n'est pas une licence « open source » au sens habituel.

- **Permis** : le télécharger depuis cette page, l'installer, l'utiliser, lire le code et le modifier pour toi.
- **Interdit** : le vendre ou faire payer quoi que ce soit autour, et le donner à télécharger ailleurs (copie, installateur, version modifiée).

GitHub permet à tout le monde de consulter et de « forker » un dépôt public ; la licence dit ce qu'il est permis de faire ensuite. Les composants tiers gardent leurs propres licences : voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

MayouWave utilise le lecteur officiel et, avec ta clé, l'API YouTube. En utilisant ces fonctions, tu acceptes les [conditions d'utilisation de YouTube](https://www.youtube.com/t/terms) et la [politique de confidentialité de Google](https://policies.google.com/privacy).
