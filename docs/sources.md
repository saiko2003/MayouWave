# Sources, conditions et confidentialité

Vérifié le 28 décembre 2026. Ces services peuvent changer leurs conditions à tout moment : relis-les avant toute diffusion publique de l'application.

## Ce qui fonctionne sans rien configurer

| Source | Ce que tu entends | Limites connues |
|---|---|---|
| Fichiers locaux | Titre entier | — |
| [Audius](https://docs.audius.co/api/) | Titre entier | Les titres payants s'ouvrent dans le service. Le PDF des conditions d'API n'a pas pu être lu |
| [hearthis.at](https://hearthis.at/) | Titre entier | Surtout remixes, sets et musique indépendante |
| [Internet Archive](https://archive.org/developers/) | Titre et album entiers | Licence propre à chaque document |
| [Openverse](https://api.openverse.org/) | Titre entier, licences libres | **10 recherches par jour** sans compte, puis pause annoncée dans l'application |
| [Radio Browser](https://www.radio-browser.info/) | Direct | Pas de déplacement dans un direct |
| Mixcloud | Mix entier, dans son lecteur officiel | Lecteur toujours visible |
| YouTube et YouTube Music | Titre entier, dans le lecteur officiel | Lecteur toujours affiché : fenêtre réduite, il continue sur un second écran, ou dans le widget s'il n'y en a qu'un. Recherche par le site intégré |
| SoundCloud | Titre entier, dans le lecteur officiel | Même principe. Recherche par le site intégré |
| [Deezer](https://developers.deezer.com/) | **Aucun extrait par défaut** : le catalogue sert à trouver les titres, joués en entier ailleurs. Les extraits de 30 s se réactivent dans Réglages → Sources | 300 résultats par catégorie. Playlists jusqu'à 2 000 titres |
| Apple Music, MusicBrainz, ccMixter | Rien : ce sont des **fiches**, étiquetées « Fiche » | ccMixter refuse l'écoute hors de son site |

Quand un titre n'existe qu'en extrait ou en fiche, MayouWave cherche le même enregistrement en entier dans les sources libres, puis la vidéo officielle notée par deux bases ouvertes :

| Base | Ce qui est envoyé | Limites |
|---|---|---|
| [TheAudioDB](https://www.theaudiodb.com/) | Titre et artiste du morceau lancé | 30 demandes par minute, clé publique de test |
| [Wikidata](https://www.wikidata.org/) (CC0) | Titre et artiste du morceau lancé | Une demande à la fois, réponse parfois lente |

S'il ne trouve rien, il le dit sur place. **Aucun site ne s'ouvre tout seul** : tu peux activer la recherche YouTube intégrée, ou choisir toi-même la vidéo, qui est alors retenue pour ce titre. Dans une playlist, les titres introuvables sont passés. Sur 25 titres très connus, 20 sont trouvés seuls (`node tests/e2e/entiers.mjs`) ; la part est plus faible pour les titres récents ou de niche. Avec une clé YouTube Data API gratuite, le titre est cherché sur YouTube et joué dans l'application en un clic. La recherche compte (100 par jour) ; les vidéos d'une chaîne d'artiste déjà connue se lisent sans la consommer. La vraie clé fonctionne chez l'utilisateur ; les tests automatiques utilisent un serveur Google simulé.

Par défaut, seule la **musique** est montrée : la version audio publiée par l'artiste passe devant son clip, et les réactions, interviews ou tutoriels sont écartés. Un titre qui n'existe qu'en clip reste trouvable. Le réglage « La musique, pas les clips » se coupe dans Réglages → Sources.

Une version différente (remix, reprise, Slowed) n'est jamais substituée.

## Ce qui demande une configuration

À saisir dans Réglages → Sources. Seule la clé YouTube a été confirmée avec un vrai compte.

| Accès | Ce qu'il ajoute |
|---|---|
| Clé YouTube Data API | Vidéos directement dans les résultats et lecture en un clic (100 recherches par jour). Bouton « Activer pas à pas » |
| Identifiants d'application SoundCloud | Titres SoundCloud directement dans les résultats |
| Client ID Spotify | Import de tes playlists et favoris, recherche de fiches. Aucun son |
| `client_id` Jamendo | Recherche et lecture entière |
| Client ID Discord | Titre en cours sur ton profil |

### Connecter Spotify

1. Crée une application sur [developer.spotify.com](https://developer.spotify.com/dashboard).
2. Ajoute l'adresse de retour `http://127.0.0.1:43879/callback`.
3. Copie le **Client ID** (pas le secret) dans Réglages → Sources, puis clique sur « Connecter ».

Sans compte développeur, un export CSV ou l'export officiel de tes données Spotify s'importe comme un fichier. Voir [formats.md](formats.md).

## Coller le lien d'une playlist

| Lien | Résultat |
|---|---|
| Deezer | Les titres exacts, dans l'ordre |
| YouTube, YouTube Music | Les titres exacts, dans l'ordre. Sans clé, la liste vient du lecteur officiel (200 titres au plus) ; avec ta clé, jusqu'à 500 |
| Spotify | Les titres exacts si Spotify est connecté, puis la version entière est cherchée ailleurs. Sans connexion, exporte la playlist en CSV |
| SoundCloud | Lecture dans son lecteur. Pour l'importer, passe par un fichier CSV |

Dans un fichier CSV, une colonne ISRC ou un lien par ligne désigne l'enregistrement exact. Les mix automatiques de YouTube (« RD… ») n'ont pas de liste publique.

## « Toute la musique »

Aucune application légale ne possède tous les titres du monde. La barre de recherche réunit donc les catalogues ouverts **et** les sites complets de YouTube, YouTube Music et SoundCloud. Un titre absent de ces sites, retiré ou bloqué dans ton pays reste introuvable.

## Paroles

Ordre de recherche : ton choix mémorisé, tes paroles personnelles, un fichier voisin, les tags du morceau, puis [LRCLIB](https://lrclib.net/docs), seule source en ligne.

## Ce qui sort de ton ordinateur

| Moment | Destinataire | Contenu |
|---|---|---|
| Recherche en ligne | Sources activées | Les mots tapés |
| Lecture en ligne | Source du titre | L'identifiant du titre |
| Site intégré | YouTube ou SoundCloud | Comme dans un navigateur, avec leurs cookies selon ton choix |
| Paroles absentes en local | LRCLIB | Titre, artiste, album, durée du morceau en cours |
| Accueil | Catalogues activés | Genres et artistes dominants, pour les nouveautés |
| Serveur social, si configuré | Ton serveur | Ce que tu publies ou synchronises |
| Discord, si activé | Discord sur ton ordinateur | Titre en cours, jamais en écoute privée |

Aucune télémétrie. La bibliothèque complète n'est jamais envoyée à une source musicale. Les jetons sont chiffrés par Windows (`safeStorage`). Les journaux exportés masquent les chemins et les jetons.

## Licences à respecter

- Liner est publié sous licence restrictive (usage non commercial, forks concurrents interdits). MayouWave n'en reprend ni code, ni illustration, ni service.
- Electron et Chromium : `LICENSE.electron.txt` et `LICENSES.chromium.html` sont installés avec l'application.
- sharp embarque libvips (LGPL-3.0-or-later), en bibliothèque séparée et remplaçable.
- Lucide (ISC) et Geologica (SIL OFL 1.1).
