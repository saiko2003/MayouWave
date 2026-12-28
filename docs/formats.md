# Formats pris en charge

## Audio

Lecture vérifiée dans l'application installée, avec de vrais fichiers créés par ffmpeg (scénario `s2`).

| Format | Extensions | Décodage |
|---|---|---|
| MP3 | `.mp3` | Chromium |
| FLAC | `.flac` | Chromium |
| WAV | `.wav` | Chromium |
| Ogg Vorbis | `.ogg`, `.oga` | Chromium |
| Opus | `.opus`, `.ogg` | Chromium |
| AAC | `.m4a`, `.m4b`, `.mp4`, `.aac` | Chromium |
| ALAC | `.m4a` | Décodeur MayouWave ([alac.ts](../src/main/library/alac.ts)), identique au bit près à ffmpeg sur les fichiers de test : 16 et 24 bits, mono et stéréo |

Les fichiers protégés par DRM ne sont pas lus. WMA, AIFF, APE et DSD ne sont pas pris en charge.

## Paroles

LRC, Enhanced LRC (mot à mot), SRT, TTML, texte simple et paroles intégrées aux tags. Un fichier voisin portant le même nom que le morceau est pris en priorité. Export en LRC.

## Playlists

Un import ne copie que des informations, jamais de fichier audio. L'ordre et les doublons sont conservés. Encodage UTF-8.

### M3U, M3U8 et PLS

`#EXTINF` (durée, « Artiste - Titre »), `#EXTALB`, puis un chemin, une adresse `file://` ou `https://`. Pour PLS : `FileN`, `TitleN`, `LengthN`.

### CSV

Séparateur virgule, point-virgule ou tabulation, détecté sur la première ligne. Seule la colonne du titre est obligatoire.

| Donnée | Noms de colonne reconnus (exemples) |
|---|---|
| Titre | `title`, `titre`, `Track Name`, `name` |
| Artiste | `artist`, `artiste`, `Artist Name(s)` |
| Album | `album`, `Album Name` |
| ISRC | `isrc` |
| Durée | `Track Duration (ms)`, `duration` (secondes ou `3:42`), `length` |
| Adresse | `url`, `lien`, `Track URI`, `Spotify ID` |

### JSON

```json
{
  "name": "Ma playlist",
  "tracks": [
    { "title": "Titre", "artist": "Artiste", "album": "Album", "durationMs": 215000, "isrc": "FRXXX2400001", "url": "https://…" }
  ]
}
```

`title` suffit, le reste améliore la correspondance. Une liste directe de titres est aussi acceptée, de même que les fichiers `Playlist1.json` de l'export de données fourni par Spotify (`playlists` → `items` → `track`).
