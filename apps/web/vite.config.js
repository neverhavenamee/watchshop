import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // The app always calls /api on its own origin, so one build works everywhere.
    // In development Vite forwards those calls; later nginx or the ingress does.
    proxy: {
      '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:3000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './tests/setup.js',
  },
});
