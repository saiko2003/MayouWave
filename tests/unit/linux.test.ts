import { describe, expect, it } from 'vitest';
import { parseM3u } from '@shared/playlistFormats';
import { redact } from '../../src/main/log';
import { autostartEntry } from '../../src/main/platform';

describe('chemins et démarrage hors de Windows', () => {
  it('lit les adresses file:// Linux sans les transformer en chemins Windows', () => {
    const [a, b] = parseM3u('#EXTM3U\nfile:///home/zoe/Musique/%C3%89t%C3%A9.mp3\nfile:///C:/Musique/nuit.mp3\n');
    expect(a!.path).toBe('/home/zoe/Musique/Été.mp3');
    expect(b!.path).toBe('C:\\Musique\\nuit.mp3');
  });
  it('retire les chemins Linux des journaux sans abîmer les adresses web', () => {
    for (const p of ['/home/zoe/Musique/a.mp3', '/media/zoe/USB/a.mp3', 'file:///home/zoe/a.mp3', '/run/media/zoe/disque/a.mp3']) expect(redact(`lecture ${p}`)).not.toContain('zoe');
    expect(redact('GET https://exemple.org/home/page')).toBe('GET https://exemple.org/home/page');
  });
  it('protège le chemin dans le fichier de démarrage avec la session', () => {
    expect(autostartEntry('/opt/MayouWave/mayouwave')).toContain('Exec="/opt/MayouWave/mayouwave" --hidden\n');
    expect(autostartEntry('/home/a b/$x/100%.AppImage')).toContain('Exec="/home/a b/\\\\$x/100%%.AppImage" --hidden\n');
  });
});
