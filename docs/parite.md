# Table de parité

Références consultées en décembre 2026 : [tryliner.tech](https://tryliner.tech/), le [README](https://github.com/tryliner/desktop) et les [notes de version](https://github.com/tryliner/desktop/releases) de Liner, plus trois captures publiques (accueil, album, paroles). Les notes de version sont presque vides et les réponses de la FAQ n'ont pas pu être lues. Spotify Desktop a servi de modèle pour ses usages connus : aucune mesure n'y a été prise.

**Statuts**

- **Vérifié** : un test automatique le prouve dans la vraie application ou sur le vrai serveur.
- **Vu** : contrôlé sur capture d'écran, sans test automatique dédié.
- **Écrit, non testé** : le code existe, mais il manque un compte, une clé ou un matériel.
- **Partiel** ou **Absent** : expliqué dans la ligne.

Les scénarios `s1` à `s11` sont dans `tests/e2e`, les tests unitaires dans `tests/unit`.

## Fonctions observées chez Liner

| Référence | Équivalent MayouWave | Dépendances | Statut | Preuve |
|---|---|---|---|---|
| Accueil « My Wave » | « Ma vague », avec curseur familiarité/découverte et raison de chaque suggestion | Audius ou bibliothèque locale | Vu | capture 01 |
| Mixes quotidiens | « Mix du jour » par genre | Audius | Vu | capture 01 |
| Recherche d'artistes, titres, albums | Recherche locale et en ligne simultanée, progressive, tolérante aux fautes, défilement sans fin | Voir [sources.md](sources.md) | Vérifié : bon résultat au rang 1 dans 14 recherches réelles sur 14 | `s1`, `recherche.mjs`, `refonte.test` |
| Collage d'un lien | YouTube, YouTube Music, Spotify, Deezer, Audius, SoundCloud, Mixcloud, hearthis.at, adresse audio | Services concernés | Vérifié pour YouTube Music, Spotify et adresse directe. Les autres sont écrits | `recherche.mjs`, `s4` |
| Catalogue de streaming | Audius, hearthis.at et Internet Archive en entier, Mixcloud et YouTube dans leur lecteur officiel, extraits Deezer | Conditions de chaque service | Vérifié. Les grands titres commerciaux s'écoutent en entier par YouTube, pas en fichier audio | `audit.mjs`, `relier.mjs` |
| Repli YouTube | Lecteur officiel visible, site intégré à la recherche, lien retenu entre un titre et sa vidéo | YouTube | Vérifié. Le son n'est jamais séparé de la vidéo, donc pas d'écoute fenêtre fermée | `relier.mjs`, `essai-yt.mjs` |
| Qualité Opus 160, AAC 128, Auto | Automatique ou manuelle, selon ce que la source propose | Source | Partiel : Audius ne fournit qu'un flux MP3 | — |
| Fichiers locaux | Indexation incrémentale, surveillance, relocalisation | — | Vérifié | `s2` |
| Paroles syllabe par syllabe | Mot ou syllabe si les horodatages existent, sinon ligne, sinon texte | Fichiers, LRCLIB | Vérifié | `s7`, `lyrics.test` |
| Neuf sources de paroles et Genius | Local, personnel, tags et LRCLIB | LRCLIB | **Partiel : une seule source en ligne.** Genius ne fournit pas le texte par son API | [sources.md](sources.md) |
| Choix du fournisseur, score, décalage | Autres versions, mémorisation, pas de 50 ms | — | Vérifié | `s7` |
| Visualiseurs et plein écran WebGL | Huit scènes, réglables une par une | — | Vu | captures 12 |
| Lecteur flottant | MayouWave Pulse 2.0, sept apparences et trois formats | — | Vérifié | `s5`, `s3`, captures 10 |
| Import Spotify | Compte (PKCE), CSV ou export officiel | Client ID | Fichiers vérifiés. Compte écrit, **non testé** | `s6`, `formats.test` |
| Import SoundCloud | Reconnaissance d'un lien de titre, CSV | API SoundCloud sur accord | Partiel : pas d'import direct de playlist | — |
| Partage de playlists | Lien public, page web et `mayouwave://` | Serveur | Vérifié côté serveur | `server.test` |
| Salons | Synchronisation, rôles, votes, suggestions | Serveur | Vérifié à deux clients sur un même PC | `s8` |
| Réactions et autocollants | Réactions, autocollants animés, coupure par l'hôte | Serveur | Vérifié | `s8` |
| Comptes e-mail, Google, Discord | Les trois | Serveur, identifiants | E-mail vérifié. Google et Discord **non testés** | `server.test`, `s8` |
| Profil standard | Pseudo, bio, couleurs, titres épinglés, visibilité par module | Serveur | Vérifié côté serveur | `server.test` |
| Discord Rich Presence | Désactivé par défaut, muet en écoute privée | Discord, Client ID | Écrit, **non testé** | — |
| Liens profonds | `mayouwave://`, validation stricte | — | Vérifié : transmis à l'instance déjà ouverte, lien invalide ignoré | `s10` |
| Thèmes clair et sombre | Sombre, contraste élevé, thèmes de couleurs importables | — | Partiel : pas de thème clair fourni | `security.test` |
| 11 langues | Français et anglais. Quelques messages d'erreur rares restent en français | — | Partiel | `npm run i18n` |
| Aperçu natif lors de l'ancrage Windows | Ancrage Windows standard | — | Absent | — |
| Mises à jour automatiques | Réinstallation manuelle | Un hébergement serait nécessaire | Absent | — |
| macOS et Linux | Windows x64 seulement | — | Hors demande | — |
| Sans publicité, télémétrie désactivée | Aucune publicité, aucune télémétrie | — | Vérifié par lecture du code | [sources.md](sources.md) |
| Limites (50 playlists, 1 000 favoris…) | Aucune limite sur les données locales | — | Vérifié sur 10 000 titres | `mesures` |

### Fonctions Liner Plus, gratuites ici

| Référence | Équivalent MayouWave | Statut | Preuve |
|---|---|---|---|
| Avatar et bannière animés | GIF, PNG, JPEG et WebP, contenu réel du fichier contrôlé | Refus d'une fausse image vérifié. Affichage animé non testé | `server.test` |
| Cadres d'avatar | Cadres au choix | Écrit, sans test dédié | — |
| Badge Plus | Sans objet, tout est gratuit | Absent, volontairement | — |
| Éditeur de profil et modules | Modules réorganisables, visibilité par module | Vérifié côté serveur | `server.test` |
| Salon de 50 amis | Hôte et 50 invités | Vérifié par **charge simulée** sur une seule machine | `server.test` |
| Autocollants animés | Inclus | Vérifié | `s8` |

## Usages repris de Spotify Desktop

| Usage | Statut | Preuve |
|---|---|---|
| Bibliothèque à gauche, panneau de lecture à droite, lecteur en bas | Vu à cinq tailles, de 960×500 à 200 % jusqu'à 1920×1040 | captures 01 à 07 |
| File manuelle séparée de la suite automatique | Vérifié | `s2`, `queue.test` |
| Aléatoire sans répétition, retour sur l'historique réel | Vérifié | `queue.test` |
| Listes denses, en-tête teinté, indicateur animé | Vu | capture 03 |
| Glisser-déposer vers une playlist, réordonner, annuler | Vérifié avec de vrais gestes de souris | `s10` |
| Lecture et déplacement au clavier dans une liste | Vérifié | `s10` |
| Sélection Ctrl/Maj, menu contextuel | Écrit, sans test dédié | — |
| Fondu, égaliseur, normalisation | Vérifié en lecture, sans mesure du rendu sonore | `s9` |

## Ajouts demandés

| Fonction | Statut | Preuve |
|---|---|---|
| Musique qui continue fenêtre fermée, zone de notification | Vérifié pendant plus de deux minutes, signal mesuré par Windows | `s3` |
| Touches multimédias et contrôles Windows | Commandes **simulées**. À essayer avec un vrai clavier et un vrai casque | `s3` |
| Pause quand le casque se déconnecte | **Simulée** | `s3` |
| Oreilles Pulse, spectre réel, retombée au silence | Vérifié pour la retombée, vu pour le rendu | `s5`, captures 10 |
| Clics traversants avec double sortie | Vérifié | `s5` |
| Mode jeu à 30 images/s | Vérifié hors jeu. Pas essayé au-dessus d'un jeu | `mesures` |
| Widget sur un second écran | Disparition d'écran **simulée** : un seul écran branché | `s5` |
| Vidéo YouTube sur un second écran | Écran **simulé** : une zone de bureau ajoutée dans le processus principal, son réel mesuré. Un vrai second écran n'a pas été testé | `s15` |
| Paroles flottantes | Vu | — |
| Import avec rapport, correction, interruption et reprise | Vérifié | `s6` |
| Boucle A/B, égaliseur, balance, changement de sortie | Vérifié | `s9` |
| Marqueurs, vitesse, minuteur | Vérifié | `s10` |
| Scènes Jeu et Nuit | Vérifié : la lecture n'est pas interrompue | `s5` |
| Playlists intelligentes, dossiers imbriqués, exclusions | Vérifié | `s10` |
| Statistiques en temps réellement écouté, récapitulatif exportable | Vu | capture 05 |
| Sauvegarde et restauration avec conflits | Vérifié, fichier sans clé ni chemin | `s10` |
| Synchronisation facultative de la bibliothèque | Vérifié côté serveur | `server.test` |
| Isolation, CSP, commandes refusées, adresses internes bloquées | Vérifié | `s9`, `security.test` |
| Clavier, lecteur d'écran, animations réduites | Partiel : libellés et navigation présents, aucun essai avec un lecteur d'écran | — |
