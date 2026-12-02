import { defineConfig } from 'vite';

// base './' so the same build works on GitHub Pages (sub-path) and inside the Android app.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2019', chunkSizeWarningLimit: 900 },
});
