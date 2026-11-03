import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';

function stage8Entry(): Plugin {
  return {name: 'stage8-static-entry', configurePreviewServer(server) {
    server.middlewares.use((request, response, next) => {
      if (request.url === '/' || request.url?.startsWith('/?')) {
        response.writeHead(302, {Location: '/stage8.html'});
        response.end();
        return;
      }
      if (request.url?.startsWith('/api/')) {
        response.writeHead(404, {'Content-Type': 'text/plain'});
        response.end('Stage 8 has no API routes.');
        return;
      }
      next();
    });
  }};
}

// Static UI only: deliberately no company API or live-model middleware.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), stage8Entry()],
  server: {host: '127.0.0.1', port: 4174, strictPort: true, hmr: false},
  preview: {host: '127.0.0.1', port: 4174, strictPort: true},
  build: {rollupOptions: {input: fileURLToPath(new URL('./stage8.html', import.meta.url))}},
});
