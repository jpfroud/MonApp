import { parentPort, workerData } from 'node:worker_threads';
import { startServer } from '../tests/product/support.mjs';

const app = await startServer(workerData.dbPath);
parentPort.postMessage(app.url);
parentPort.once('message', async () => {
  await app.close();
  parentPort.close();
});
