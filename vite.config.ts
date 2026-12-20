import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Renderer is served inside Electron from the okb://app/ custom scheme.
// base './' keeps asset URLs relative so okb://app/index.html resolves them.
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../../build/renderer',
    emptyOutDir: true,
  },
});
