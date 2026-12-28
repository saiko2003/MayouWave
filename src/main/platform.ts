/** Ce qui diffère entre Windows et Linux, au même endroit. */
import { app, safeStorage } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LINUX = process.platform === 'linux';

/** Linux ne lit pas les fichiers .ico : le logo en PNG les remplace. */
export const iconFile = (ico: string): string => (LINUX ? 'logo.png' : ico);

/** Entrée de démarrage XDG. Le chemin est protégé selon la norme des fichiers .desktop. */
export const autostartEntry = (exe: string): string => {
  const quoted = exe.replace(/[\\"`$]/g, '\\$&').replace(/\\/g, '\\\\').replace(/%/g, '%%');
  return `[Desktop Entry]\nType=Application\nName=MayouWave\nExec="${quoted}" --hidden\nX-GNOME-Autostart-enabled=true\n`;
};

/** Lancement avec la session. Electron ne le gère pas sous Linux : un fichier dans le dossier de démarrage le remplace. */
export function setAutostart(on: boolean): void {
  if (!LINUX) { app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }); return; }
  const dir = path.join(process.env['XDG_CONFIG_HOME'] || path.join(os.homedir(), '.config'), 'autostart'), file = path.join(dir, 'mayouwave.desktop');
  if (!on) { rmSync(file, { force: true }); return; }
  mkdirSync(dir, { recursive: true });
  // Une AppImage tourne depuis un montage temporaire : c'est le fichier lui-même qu'il faut relancer.
  writeFileSync(file, autostartEntry(process.env['APPIMAGE'] || process.execPath));
}

/** Canal local de Discord : tube nommé sous Windows, prise Unix ailleurs (paquet classique, Flatpak ou Snap). */
export function discordPipe(): string {
  if (!LINUX) return '\\\\?\\pipe\\discord-ipc-0';
  const dir = process.env['XDG_RUNTIME_DIR'] || process.env['TMPDIR'] || '/tmp';
  const all = ['', 'app/com.discordapp.Discord', 'snap.discord'].map((d) => path.join(dir, d, 'discord-ipc-0'));
  return all.find((p) => existsSync(p)) ?? all[0]!;
}

/** Vrai si le système chiffre réellement. Sans trousseau, Electron utilise sous Linux un mot de passe connu de tous : rien n'est alors écrit. */
export const canEncrypt = (): boolean => safeStorage.isEncryptionAvailable() && !(LINUX && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()));
