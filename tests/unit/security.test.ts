import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isPrivateAddress, parseHttpUrl, request } from '../../src/main/net';
import { schemas } from '@shared/api';
import { themeSchema, BUILTIN_THEMES } from '../../src/main/services/settings';

let srv: http.Server, port = 0;
beforeAll(async () => { srv = http.createServer((_q, r) => r.end('secret')); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); port = (srv.address() as AddressInfo).port; });
afterAll(() => { srv.close(); });
describe('sécurité', () => {
  it('reconnaît les adresses internes', () => { for (const a of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) expect(isPrivateAddress(a), a).toBe(true); for (const a of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) expect(isPrivateAddress(a), a).toBe(false); });
  it('refuse d’appeler un service interne', async () => { for (const h of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, `http://2130706433:${port}/`, `http://0x7f.1:${port}/`]) await expect(request(h), h).rejects.toThrow(); });
  it('n’accepte que http et https sans identifiants', () => { for (const u of ['file:///c:/x', 'ftp://x/y', 'javascript:alert(1)', 'http://user:pw@ex.org/']) expect(() => parseHttpUrl(u), u).toThrow(); expect(parseHttpUrl('https://ex.org/a.mp3').hostname).toBe('ex.org'); });
  it('valide chaque message des fenêtres', () => {
    expect(schemas['player.cmd'].safeParse({ type: 'volume', v: 4 }).success).toBe(false); expect(schemas['player.cmd'].safeParse({ type: 'exec', cmd: 'x' }).success).toBe(false);
    expect(schemas['app.open'].safeParse({ url: 'pas une url' }).success).toBe(false); expect(schemas['player.play'].safeParse({ refs: [{ id: 'x' }], index: 0, context: { kind: 'mix', id: '', name: '' } }).success).toBe(false);
  });
  it('un thème importé ne peut contenir que des couleurs', () => { expect(themeSchema.safeParse(BUILTIN_THEMES[0]).success).toBe(true); expect(themeSchema.safeParse({ ...BUILTIN_THEMES[0], bg: 'url(https://x)' }).success).toBe(false); expect(themeSchema.safeParse({ ...BUILTIN_THEMES[0], css: '*{}' }).success).toBe(false); });
});
