import { parentPort, workerData } from 'node:worker_threads';
import { startServer } from '../tests/product/support.mjs';

// Un pod parmi d’autres (load.mjs --pods) : ses réglages viennent avec lui.
const { podEnv } = workerData;
if (podEnv) process.env.CANEVIF_KEYS = podEnv.CANEVIF_KEYS;
const app = await startServer(workerData.dbPath, podEnv && { podEnv });
parentPort.postMessage(app.url);
parentPort.once('message', async () => {
  await app.close();
  parentPort.close();
});
