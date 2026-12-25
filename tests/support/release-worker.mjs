/** Un Canevif d’une version donnée, arrêté comme le vrai : SIGTERM, dernière réponse sur chaque connexion gardée, puis fermeture. Arguments : dossier `dist`, puis celui d’avant. */
import { createMonAppServer } from '../../server/index.mjs';

const [staticDir, previousStaticDir] = process.argv.slice(2);
const app = createMonAppServer({ dbPath: ':memory:', staticDir, previousStaticDir, authRateLimit: false });
await app.desksReady;
app.server.listen(0, '127.0.0.1', () => process.send({ port: app.server.address().port }));
process.once('SIGTERM', async () => {
  await app.leave();
  await app.drain();
  const closed = app.close();
  app.server.closeAllConnections();
  await closed;
  process.disconnect();
});
