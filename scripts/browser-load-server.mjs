import { once } from 'node:events';
import { parentPort, workerData } from 'node:worker_threads';
import { createCanevifServer } from '../server/index.mjs';

const app = createCanevifServer({ dbPath: workerData.dbPath, staticDir: workerData.staticDir, authRateLimit: false });
app.server.listen(workerData.port ?? 0, '127.0.0.1');
await once(app.server, 'listening');
parentPort.postMessage(`http://127.0.0.1:${app.server.address().port}`);
parentPort.once('message', async () => {
  await app.close();
  parentPort.close();
});
