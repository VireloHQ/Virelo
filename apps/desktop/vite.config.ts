import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export default defineConfig({
  root: source('./web'),
  resolve: {
    alias: {
      '@edition/i18n': source('../server/web/src/i18n'),
      '@edition': source('./web/src')
    }
  },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: source('./dist'), emptyOutDir: true, target: 'es2022', sourcemap: false,
    rollupOptions: { input: { main:source('./web/index.html'), tv:source('./web/tv.html'), pip:source('./web/pip.html') } }
  },
  server: { fs: { allow: [source('../../')] }, watch: { ignored: ['**/src-tauri/**', '**/.runtime/**'] } }
});
