import { createMonAppServer } from '../../server/index.mjs';
import { publishRollingAssets } from '../../server/rolling-assets.mjs';
import { startRolling } from '../../server/rolling.mjs';

const [dbPath, staticDir] = process.argv.slice(2);
const rollingAsset = await publishRollingAssets(staticDir, dbPath);
const app = createMonAppServer({ dbPath, staticDir, rollingAsset });
let coordinator;
try {
  coordinator = await startRolling(app, { dbPath, host: '127.0.0.1', port: 0 });
} catch (error) {
  await app.close();
  throw error;
}

let stopping;
function stop() {
  stopping ??= (async () => {
    try { await coordinator.stop(); }
    finally {
      await app.close();
      if (process.connected) process.disconnect();
    }
  })().catch(() => { process.exitCode = 1; });
}
process.on('SIGTERM', stop);
process.once('disconnect', stop);
process.send({ port: app.server.address().port });
