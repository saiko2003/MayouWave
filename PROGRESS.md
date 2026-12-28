# Suivi de MayouWave

Version 0.3.1 « Midnight Glass », état du 28 décembre 2026.

## Nouveautés de la 0.3.1

- **Détacher la vidéo du widget** avec un seul écran (widget, réglages, icône de notification) ; « Rattacher au widget » sous la vidéo. La fenêtre reste devant les autres, entière dans la zone utile, et s'écarte du widget.
- `s16-video-detachee.mjs` : le parcours complet sur un écran réel. Le glissé à la souris y est simulé (la fenêtre est placée puis l'événement de fin de déplacement émis).
- Publiée sur GitHub le 28 décembre 2026.

## Nouveautés de la 0.3.0

- **Version Linux** (x64) : paquet `.deb` et AppImage, construits et testés par GitHub Actions (`.github/workflows/linux.yml`).
- **Vidéo mini** : le lecteur officiel peut passer à 200 × 200 px (widget, fenêtre vidéo, fenêtre principale). La vidéo normale reste le réglage par défaut. La vidéo n'est jamais cachée.
- **Corrigé : un extrait de 30 s pouvait jouer** alors que les extraits sont coupés, si la lecture était relancée (ou si le moteur audio finissait de démarrer) pendant la recherche de la version entière. `tests/unit/player.test.ts` le reproduit.
- **Licence d'usage personnel** (`LICENSE`), composants tiers (`THIRD_PARTY_NOTICES.md`), dépôt GitHub.

### Vérification

- `npm run check` : 106 tests unitaires et serveur.
- Windows, application empaquetée : 15 scénarios. `s5` a parfois 1 px d'écart sur la taille du widget (compact ou étendu) et passe à la relance.
- Linux, Ubuntu 24.04 sur une machine GitHub avec écran virtuel : 14 scénarios sur 15 avec le paquet `.deb` installé. `s12` échoue parce que YouTube y refuse une vidéo précise (« réservée à YouTube ») ; la même joue sous Windows en France, et `s13` et `s15` lisent YouTube sous Linux.
- Linux, lancements directs : sous Wayland l'application se relance par XWayland ; bac à sable actif avec le `.deb` ; **absent avec l'AppImage sur un Ubuntu aux réglages d'origine**, et signalé à l'écran.
- **Non testé** : un vrai bureau Linux (GNOME, KDE), une vraie clé YouTube sous Linux, un vrai second écran, l'installation de l'installateur 0.3.0 par-dessus la version en place.

## Nouveautés de la 0.2.4

- **Vidéo YouTube sur un second écran.** Quand la fenêtre principale est réduite et qu'un second écran est branché, le lecteur officiel s'affiche dans sa propre fenêtre, sur cet écran, et y joue. Il reste affiché en permanence : c'est la règle de YouTube (pas de lecture depuis un lecteur qui n'est pas affiché, pas d'audio séparé de la vidéo). La fenêtre garde sa position et sa taille (réglage `videoWindow`).
- **Widget compact** quand la vidéo est sur le second écran : pochette et commandes, sans lecteur. Avec un seul écran, rien ne change : le lecteur reste dans le widget, comme en 0.2.3.
- **Fermer ou réduire la fenêtre vidéo** met la lecture en pause : rien ne joue dans une fenêtre cachée. Lecture, touche média ou bouton du widget la rouvrent.
- **Écran débranché** pendant la lecture : la vidéo disparaît et la lecture passe au widget. **Rebranché** : la vidéo revient.
- Un titre officiel chargé à l'arrêt ne fait rien surgir : la vidéo n'apparaît que lorsque la lecture la demande.

### Vérification

- `s15-ecran-secondaire.mjs` : 15/15. Le PC de test n'a qu'un écran : le processus principal reçoit une zone de bureau supplémentaire, et la fenêtre vidéo s'y affiche réellement sur le vrai écran. **Pas testé sur un vrai second écran.** Le scénario couvre YouTube ; SoundCloud et Mixcloud passent par le même mécanisme, non testés sur un second écran.
- `s13` (un seul écran) : inchangé.
- Tests unitaires : 99 dans 10 fichiers, dont `tests/unit/video.test.ts`.

### Limite connue

- Le widget reste « au-dessus des autres fenêtres » par défaut. S'il est glissé par-dessus la fenêtre vidéo, il recouvre le lecteur, ce que la règle de YouTube interdit. L'application ne l'empêche pas encore.

## Nouveautés de la 0.2.3

Signalement : « quand on minimise, le widget ne se lance pas et la musique ne continue pas ; le widget est mal fait, des trucs dépassent, pas assez de VFX ; vraiment juste les musiques, pas les vidéos ; retrouver les musiques exactes d'une playlist par son lien ».

| Avant | Maintenant |
|---|---|
| Fenêtre réduite : YouTube se mettait en pause, aucun widget | Le widget s'ouvre seul (réglage « S'ouvrir quand MayouWave est réduit ») et accueille le lecteur officiel, qui reprend au même endroit. Au retour, il se range |
| Un titre long élargissait le widget et poussait les boutons dehors | Le titre défile dans sa place. `tient.mjs` vérifie qu'aucun élément ne dépasse ni n'en recouvre un autre, 7 apparences × 3 formats |
| Effets CSS | Un shader WebGL2 par apparence : verre liquide, aurore, vinyle irisé, plasma, chat nocturne, bouclier hexagonal, fil de fumée |
| Clips, réactions et vidéos mêlés aux titres | Musique seulement par défaut : la version audio passe devant le clip ; un clip ne sert que s'il n'existe rien d'autre. Réglage « La musique, pas les clips » |
| Import d'un lien : chaque titre était recherché de nouveau par son nom | Deezer et YouTube : les titres mêmes de la playlist. Un code ISRC ou un lien par ligne désigne l'enregistrement exact |

- **Confirmé par l'utilisateur** : la vraie clé YouTube fonctionne.
- **Non testé avec la vraie clé** : le choix « version audio d'abord ». Il est vérifié avec un Google simulé.
- Corrigé avant livraison : l'ouverture automatique rouvrait un widget pendant « Quitter », et l'application ne se terminait plus. Le banc d'essai échoue désormais si une application ne quitte pas d'elle-même.

## Nouveautés de la 0.2.2

Signalement : « arrête de me ramener sur YouTube à chaque clic ».

- Aucun clic sur un titre n'ouvre plus YouTube. Un titre introuvable est signalé sur place, et une playlist passe au suivant.
- Recherche YouTube intégrée par l'API officielle : un clic trouve et joue la vidéo dans l'application. Il faut une clé gratuite, avec une activation guidée en trois étapes.
- Les cinq premiers résultats sont vérifiés d'avance, pour démarrer sans attente.
- Google est simulé dans les tests ; la vraie clé a été confirmée depuis par l'utilisateur.
- **Écarté** : lire YouTube Music sans clé, par son interface privée. Ses conditions interdisent l'accès automatisé.

## Nouveautés de la 0.2.1

Signalement : « toutes les musiques font 30 secondes et les playlists sont introuvables ».

| Avant | Maintenant |
|---|---|
| Un titre Deezer sans équivalent libre se jouait en extrait de 30 s | Aucun extrait par défaut : version entière cherchée (sources libres, puis vidéo officielle via TheAudioDB et Wikidata), sinon YouTube s'ouvre sur le titre et le choix est retenu |
| Playlists tout en bas des résultats, sans source ni nombre de titres | Rangée Playlists juste sous les titres, onglet en 3ᵉ position avec le nombre de résultats, accès aux playlists de YouTube et SoundCloud |

Mesuré : 20 titres très connus sur 25 trouvés sans clic (`entiers.mjs`). Les mesures de performance et le classement de recherche ci-dessous datent de la 0.2.0 et n'ont pas été refaits.

## Résultats

| Vérification | Résultat |
|---|---|
| Types, traductions (986 textes), construction | Passent |
| Tests unitaires et serveur | 99 sur 99 (10 fichiers, dont `video.test.ts`) |
| Scénarios dans le programme compilé (0.2.4) | Deux suites complètes : 12 scénarios sur 15 verts à la première passe, 14 sur 15 à la seconde. Les échecs changent d'une passe à l'autre : `s3` a dépassé sa durée une fois sans vérification, `s5` a manqué deux tailles de 1 px, `s7` une ligne active, `s9` une mise en page à 1024 px. Relancés seuls, `s7` passe 9/9, `s5` 19/19 et `s3` 11/11 ; `s9` échoue 2 fois sur 3. `s15` passe 15/15 aux deux passes. Cause non établie : vérifications à délais fixes, et l'application installée tourne sur ce PC pendant les essais |
| Recherches réelles | Bon résultat au rang 1 dans 14 cas sur 14 |
| Titres annoncés « entiers » | 42 adresses ouvertes sur 42 (Audius, hearthis.at, Internet Archive, Radio Browser) |
| Mise à jour d'une base 0.1.0 | 59 titres et l'historique de recherche conservés, sur une copie |
| Installateur | `release/MayouWave-Installation-0.2.4-x64.exe`, 122 Mo, **non signé** |

Les scénarios tournent sur `release/win-unpacked`, le contenu exact de l'installateur. L'installateur 0.2.4 lui-même n'a **pas** été exécuté, pour ne pas remplacer la version déjà installée sur ce PC. Celui de la 0.1.0, bâti avec la même configuration, avait été installé puis désinstallé avec succès.

## Recherche

| Cas | Rang du bon résultat | Premier résultat lisible en entier | Premiers résultats |
|---|---|---|---|
| Populaire avec fautes (« blinding ligths weeknd ») | 1 | 3 | 0,9 s |
| Mod FNF obscur (« fnf hypno lullaby monochrome ») | 1 | aucun dans les dix | 0,4 s |
| Mod FNF, titre (« ballistic whitty ») | 1 | aucun dans les dix | 0,3 s |
| OST de fangame Undertale (« megalo strike back ») | 1 | 5 | 0,4 s |
| Remix surtout sur YouTube (« megalovania phonk remix ») | 1 | 1 | 0,4 s |
| Japonais (« 夜に駆ける ») | 1 | aucun dans les dix | 0,3 s |
| Romaji (« gurenge lisa ») | 1 | 2 | 0,3 s |
| Slowed + reverb (« after dark mr kitty ») | 1 | 2 | 0,3 s |
| Nightcore | 1 | 1 | 0,4 s |
| Homonymes (« nova ») | 1 | 2 | 0,4 s |
| Lien YouTube Music | 1 | 1 (lecteur officiel) | 0,1 s |
| Lien Spotify | 1 | 5 | 0,1 s |
| Phonk (« murder in my mind kordhell ») | 1 | 2 | 0,3 s |
| Hardstyle (« headhunterz dragonborn ») | 1 | 3 | 0,3 s |

La pertinence est jugée par des règles sur le titre et l'artiste (`tests/e2e/recherche.mjs`), pas à l'oreille. Quand aucun des dix premiers n'est entier, l'onglet YouTube de la recherche prend le relais.

## Performances

Matériel réel : Intel Core i7-4790, NVIDIA **RTX 3060 Ti** (et non RTX 4060), 32 Go de RAM, Windows 10 Pro 19045, un écran à 60 Hz.

| Mesure | 0.1.0 | 0.2.0 |
|---|---|---|
| Démarrage | 0,85 à 1,1 s | 1,1 s |
| Recherche locale, 10 000 titres | 14 à 71 ms | 15 à 64 ms |
| Widget | 61 images/s, 30 en mode jeu | 60 images/s, 30 en mode jeu |

Charge, mesurée le même jour avec le même outil (`tests/e2e/comparer.mjs`). La carte graphique ralentit au repos : sa charge est donc ramenée à sa fréquence maximale.

| Situation | Processeur 0.1.0 → 0.2.0 | Carte graphique 0.1.0 → 0.2.0 | Mémoire privée 0.1.0 → 0.2.0 |
|---|---|---|---|
| Fenêtre principale | 5 → 7 % | 2 → 4 % | 408 → 534 Mo |
| Plein écran | 9 → 14 % | 2 → 7 à 15 % selon le relevé | 573 → 741 Mo |
| Widget seul | 4 → 5 % | 1 → 2 % | 436 → 723 Mo |
| Tout masqué | 1 → 1 % | 0 → 0 % | 432 → 614 Mo |

**La 0.2.0 consomme donc plus que la 0.1.0** quand elle est affichée : c'est le prix des nouveaux effets. Le profil Gaming ramène le plein écran à environ 3 % de la carte. Masquée, elle ne coûte rien de plus en calcul.

Widget de la 0.2.3 (WebGL), mesuré seul en format compact : 7,7 % du processeur, 0,8 % de la carte, 596 Mo. Il coûte donc plus de processeur que celui de la 0.2.0 (5 %). Aucune image n'est dessinée en pause. Après 100 ouvertures, la mémoire passe de 606 à 642 Mo, avec un pic à 709.

Corrigé pendant la passe 0.2.0 : la mémoire du widget montait jusqu'à 289 Mo en 45 s et plafonne maintenant à 109 Mo ; la fenêtre principale créait 2,2 Mo d'objets par seconde, contre 0,3 ; l'accueil caché derrière le plein écran continuait de se dessiner.

## Scénarios

| Test | Ce qui est réel | Ce qui est simulé |
|---|---|---|
| `s1` recherche et son | Audius, signal mesuré par Windows, titre suivant | — |
| `s2` dossier hors ligne | Fichiers, codecs, fichier corrompu, redémarrage | — |
| `s3` fenêtre fermée deux minutes | Son mesuré, widget, icône, arrêt complet | Touche multimédia, débranchement du casque |
| `s4` clics rapides, coupure, lien expiré | Moteur et reprise | Serveur de test local pour les pannes |
| `s5` widget | Fenêtres, formats, verrou, clics traversants, 20 ouvertures | Disparition du second écran |
| `s6` import | Interruption et reprise | — |
| `s7` paroles | Ligne, mot, absence, décalage | — |
| `s8` salon | Deux applications et le vrai serveur | Les deux clients sont sur le même PC |
| `s13` fenêtre réduite | Vraie vidéo YouTube, son mesuré avant et après le passage au widget | — |
| `s14` liens de playlist | Playlists Deezer et YouTube réelles, code ISRC | Recherche Google avec clé |
| `s15` écran secondaire | Vraie vidéo YouTube sur un second écran simulé : affichage, son, pause, relance, débranchement, rebranchement | Vrai second écran (le PC de test n'en a qu'un) |
| `s9`, `s10`, `s11` | Isolation, sauvegarde, souris, clavier, effets sonores | Boîtes de choix de fichier |

Outils complémentaires, à lancer à la main : `recherche.mjs` (pertinence), `etendue.mjs` (nombre de résultats), `audit.mjs` (lecture réelle), `relier.mjs` (titre relié à une vidéo YouTube), `comparer.mjs` (charge), `voir.mjs` (captures).

## Reste à vérifier

- Version audio d'abord avec la vraie clé YouTube ; identifiants SoundCloud, Spotify, Jamendo, Discord et Google : il faut tes accès.
- Openverse en fin de passe : quota du jour épuisé.
- Touches multimédias, casque Bluetooth, un vrai second écran (`s15` en simule un), écran à plus de 60 Hz.
- Widget au-dessus d'un vrai jeu.
- Autre PC, compte Windows neuf, Windows 11, salon entre deux ordinateurs, lecteur d'écran.

## Problèmes connus

- L'installateur n'est pas signé. Il faut un certificat payant.
- Les scénarios seuls (`s3`, `s5`, `s9`, `s10`, `s11`, `s13`, `s15`) doivent tourner seuls : lancés en parallèle, ils peuvent échouer.
- Scénarios à délais fixes (`s3`, `s5`, `s7`, `s9`) : une vérification échoue parfois dans une suite complète, puis passe seule. À reprendre : attendre l'état voulu au lieu d'un délai fixe, et refaire les essais l'application installée fermée.
- YouTube et Mixcloud s'arrêtent si leur lecteur n'est plus visible : c'est leur règle. Le lecteur passe alors sur un second écran s'il y en a un, sinon dans le widget ; fermer la fenêtre vidéo ou le widget le met en pause.
- Le widget reste au-dessus des autres fenêtres par défaut. Glissé sur la fenêtre vidéo, il recouvre le lecteur, ce que la règle de YouTube interdit. Rien ne l'empêche encore.
- Passage de la fenêtre au widget : le lecteur officiel se recharge, d'où une courte coupure.
- Lien de playlist Spotify : il faut connecter Spotify. SoundCloud : import par fichier CSV.
- Une seule source de paroles en ligne.
- Pas de mise à jour automatique ni de réinitialisation de mot de passe.
- Les conditions officielles de l'API Audius n'ont pas pu être lues.
