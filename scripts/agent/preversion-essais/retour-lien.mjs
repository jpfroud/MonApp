// Lien visiteur dont le droit a changé sans changer d'adresse, puis retour à l'ancienne image et remise à niveau.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/retour-lien.mjs <ancienne image> <nouvelle image> <dossier des captures>
import { bench, answer, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-lien.mjs <ancienne image> <nouvelle image> <dossier>');
const env = { MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' };

await bench({ first: newer, out, secure: true, env, names: ['Camille Martin'], objects: [sticky('Idée', -100, -100)] }, async ({ people: [owner], path, serve, call }) => {
  const visit = async token => {
    const context = await owner.page.context().browser().newContext({ locale: 'fr-FR', baseURL: new URL(owner.page.url()).origin, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      let seen = 'aucun tableau reçu';
      page.on('response', response => { if (response.url().endsWith('/api/visitors/board')) seen = response.status(); });
      await page.goto(`/visiteur#visiteur=${token}`);
      await page.getByRole('button', { name: /Entrer en visiteur|Ouvrir pour contribuer|Ouvrir le tableau|Ouvrir en lecture/u }).first().click({ timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(2000);
      return seen;
    } finally { await context.close(); }
  };
  for (const [from, to] of [['contribute', 'read'], ['read', 'contribute']]) {
    await serve(newer);
    const { link, token } = (await call(owner, 'POST', `${path}/visitor-link`, { durationHours: 24, role: from })).body;
    note(`${from} devient ${to}`, answer(await call(owner, 'PATCH', `${path}/visitor-link/${link.id}`, { role: to })));
    const states = [await visit(token)];
    await serve(older);
    states.push(await visit(token));
    await serve(newer);
    states.push(await visit(token));
    note(`${from} devenu ${to} : nouvelle, ancienne, nouvelle`, states);
    if (states[0] !== 200 || states[2] !== 200) process.exitCode = 1;
    await call(owner, 'DELETE', `${path}/visitor-link/${link.id}`);
  }
});
