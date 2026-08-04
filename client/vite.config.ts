import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base path: served under /pixel-agents/ via Cloudflare Tunnel
export default defineConfig({
  plugins: [react()],
  base: '/pixel-agents/',
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      // Dev-time proxy to the WS proxy server (which talks to gateway)
      '/ws': {
        target: 'ws://localhost:3400',
        ws: true
      },
      '/api': {
        target: 'http://localhost:3400'
      }
    }
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets'
  }
});
