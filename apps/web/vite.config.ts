import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { agentFiles } from './agent-files.js';

const backend = process.env['VITE_API_TARGET'] ?? 'http://localhost:8080';
// What nginx does in a deployment; only used once someone joins a voice channel.
const voice = process.env['VITE_LIVEKIT_TARGET'] ?? 'http://127.0.0.1:7880';

export default defineConfig({
  plugins: [react(), agentFiles()],
  server: {
    proxy: {
      '/api': { target: backend, ws: true },
      '/healthz': backend,
      '/readyz': backend,
      '/livekit/rtc': {
        target: voice,
        ws: true,
        rewrite: (path) => path.replace('/livekit', ''),
      },
    },
  },
});
