import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // Both are overridable so the e2e suite can run a second copy of the app
    // beside the development one, pointed at its own API and database.
    port: Number(process.env.PMDESK_WEB_PORT ?? 5173),
    // The API is called through this proxy in development, which keeps the app
    // and the API same-origin so the refresh cookie behaves exactly as it will
    // in production behind nginx.
    proxy: {
      '/api': {
        target: process.env.PMDESK_API_TARGET ?? 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
