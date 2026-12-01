import { resolve } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'vite';
import { createMonAppServer } from '../server/index.mjs';

const app = createMonAppServer({ dbPath: resolve(process.env.MONAPP_DB ?? '.local/monapp.sqlite') });
let vite;

try {
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  vite = await createServer({
    server: {
      host: '127.0.0.1',
      port: Number(process.env.PORT ?? 5173),
      proxy: {
        '/api': { target: `http://127.0.0.1:${app.server.address().port}`, ws: true },
      },
    },
  });
  await vite.listen();
  vite.printUrls();
} catch (error) {
  await vite?.close();
  await app.close();
  throw error;
}

let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  await app.close();
  await vite.close();
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
