import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'vite';
import { createCanevifServer } from '../server/index.mjs';

// Sans adresse donnée, la base de développement de cette machine (scripts/dev-database.sh).
const dbPath = process.env.CANEVIF_DB ?? execFileSync('scripts/dev-database.sh', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const app = createCanevifServer({ dbPath });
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
