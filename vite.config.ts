import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: 'src/pages', base: '/', publicDir: '../../assets/public',
  plugins: [react(), { // Les pages pointent vers des dossiers voisins : le serveur de développement a besoin du chemin complet.
    name: 'pages-voisines', apply: 'serve', transformIndexHtml: { order: 'pre', handler: (h) => h.replaceAll('src="../', `src="/@fs/${path.resolve('src').replaceAll('\\', '/')}/`) },
  }],
  resolve: { alias: { '@shared': path.resolve('src/shared') } },
  build: { outDir: '../../dist/renderer', emptyOutDir: true, target: 'chrome146', assetsInlineLimit: 0, chunkSizeWarningLimit: 900, rollupOptions: { input: Object.fromEntries(['index', 'widget', 'lyrics', 'engine', 'official', 'video'].map((n) => [n, path.resolve(`src/pages/${n}.html`)])) } },
  server: { port: 5199, strictPort: true, fs: { allow: ['../..'] } },
});
