import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs, so the built `dist/` folder works from any sub-path.
  base: './',
  build: {
    target: 'es2022',
    // three.js alone is a little over 500 kB minified; that's expected here.
    chunkSizeWarningLimit: 900,
  },
});
