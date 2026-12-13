import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { agentFiles } from './agent-files.js';

const backend = process.env['VITE_API_TARGET'] ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react(), agentFiles()],
  server: {
    proxy: { '/api': { target: backend, ws: true }, '/healthz': backend, '/readyz': backend },
  },
});
