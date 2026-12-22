import path from 'path';
import { existsSync } from 'fs';
import type { IncomingMessage, ServerResponse } from 'http';
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';

const readBody = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

/**
 * Serves api/<name>.ts at /api/<name> during `npm run dev`, the way Vercel does in production,
 * so local work needs no Vercel CLI and never touches the live project.
 */
const localApi = (): Plugin => ({
  name: 'hue-local-api',
  apply: 'serve',
  configureServer(server: ViteDevServer) {
    server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const match = /^\/api\/([a-z-]+)(?:[/?]|$)/.exec(req.url ?? '');
      const file = match && path.resolve(__dirname, 'api', `${match[1]}.ts`);
      if (!file || !existsSync(file)) return next();
      try {
        const handler = (await server.ssrLoadModule(file)).default as { fetch: (request: Request) => Promise<Response> };
        const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === 'string') headers.set(key, value);
        }
        headers.set('x-real-ip', req.socket.remoteAddress ?? '127.0.0.1');
        const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body });
        const response = await handler.fetch(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        server.config.logger.error(`API error: ${error instanceof Error ? error.message : String(error)}`);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: 'Local API failed.' }));
      }
    });
  },
});

export default defineConfig(({ command, mode }) => {
  if (command === 'serve') {
    // The local API reads server settings from the env files. .env.development.local wins over .env.local.
    Object.assign(process.env, loadEnv(mode, __dirname, ''));
  }
  return {
    server: {
      port: Number(process.env.PORT) || 3000,
      strictPort: true,
      // This machine only: the dev server also runs the API with whatever keys the env files hold.
      host: 'localhost',
    },
    plugins: [react(), localApi()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
