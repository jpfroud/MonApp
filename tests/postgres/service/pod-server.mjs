/** Un pod d’essai dont le relais a d’autres délais que ceux du service (POD_LIMITS). */
import { createMonAppServer } from '../../../server/index.mjs';

const app = createMonAppServer({ podLimits: JSON.parse(process.env.POD_LIMITS) });
await app.desksReady;
await app.relay.listen();
app.server.listen(0, '127.0.0.1', () => console.log(`MonApp · http://127.0.0.1:${app.server.address().port}`));
