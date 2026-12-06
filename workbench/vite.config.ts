import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

const SIDECAR = process.env.SB_SIDECAR_URL || 'http://127.0.0.1:5178';

/** 前端只跟 /api 说话；dev 与 preview 都把 /api 代理到本机 sidecar。 */
const proxy = {
  '/api': {
    target: SIDECAR,
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/api/, ''),
  },
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { host: '127.0.0.1', port: Number(process.env.SB_WEB_PORT || 5173), proxy },
  preview: { host: '127.0.0.1', port: Number(process.env.SB_WEB_PREVIEW_PORT || 4173), proxy },
});
