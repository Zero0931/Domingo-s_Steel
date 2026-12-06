/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    react(),
    legacy({ modernPolyfills: true, targets: ['defaults', 'chrome >= 64', 'safari >= 12', 'ios >= 12', 'samsung >= 9'] }),
  ],
  build: { target: 'es2017', sourcemap: false },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
