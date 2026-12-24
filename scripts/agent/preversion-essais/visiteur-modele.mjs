// Visiteurs avec les réglages que le modèle OpenShift donne sans rien préciser, puis coupés par ses deux paramètres.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/visiteur-modele.mjs <image> <modèle OpenShift> <dossier des captures>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { answer, bench, note, sticky } from './banc.mjs';

const [image, template, out] = process.argv.slice(2);
if (!image || !template || !out) throw new Error('Usage : visiteur-modele.mjs <image> <modèle> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen)?.slice(0, 300)}`); if (!right) process.exitCode = 1; };
const { parameters, objects } = JSON.parse(readFileSync(template, 'utf8'));
const { env: declared } = objects.find(({ kind }) => kind === 'Deployment').spec.template.spec.containers[0];
/** Les réglages du conteneur, paramètres laissés à leur valeur par défaut sauf ceux donnés. */
const rendered = given => Object.fromEntries(declared.filter(({ name, value }) => /^MONAPP_(?!DB|PUBLIC_ORIGIN|TRUSTED)/u.test(name) && value !== undefined)
  .map(({ name, value }) => [name, value.replace(/\$\{(\w+)\}/gu, (_, key) => given[key] ?? parameters.find(parameter => parameter.name === key)?.value ?? '')]));
note('réglages rendus', rendered({}));

await bench({ first: image, out, secure: true, env: rendered({}), names: ['Camille Martin'], objects: [sticky('Idée', -100, -100)] }, async ({ people: [owner], path, serve, call, read, open }) => {
  const visit = async (token, name, writing) => {
    const context = await owner.page.context().browser().newContext({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR', baseURL: new URL(owner.page.url()).origin, ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      let seen = 'aucun tableau reçu';
      page.on('response', response => { if (response.url().endsWith('/api/visitors/board')) seen = response.status(); });
      page.on('pageerror', error => owner.errors.push(error.message));
      await page.goto(`/visiteur#visiteur=${token}`);
      await page.getByRole('button', { name: /Entrer en visiteur|Ouvrir pour contribuer|Ouvrir le tableau|Ouvrir en lecture/u }).first().click({ timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(2000);
      if (writing && seen === 200) {
        await page.keyboard.press('n');
        await page.mouse.click(800, 550);
        await page.keyboard.type(writing);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(1500);
      }
      await page.screenshot({ path: join(out, `visiteur-${name}.png`) });
      return seen;
    } finally { await context.close(); }
  };
  const link = role => call(owner, 'POST', `${path}/visitor-link`, { durationHours: 24, role });
  const texts = async () => (await read()).objects.map(({ text }) => text);

  const given = await link('contribute');
  note('par défaut : lien qui permet de modifier', answer(given));
  check('par défaut : le visiteur entre', await visit(given.body.token, 'defaut', 'Mot du visiteur') === 200);
  check('par défaut : son post-it est enregistré', (await texts()).includes('Mot du visiteur'), await texts());
  await open(owner, 'visiteur-defaut-proprietaire');

  await serve(image, rendered({ MONAPP_VISITOR_CONTRIBUTION: '0' }));
  await visit(given.body.token, 'lecture', 'Ne doit pas passer');
  check('modification coupée : rien d’écrit', !(await texts()).includes('Ne doit pas passer'), await texts());
  const refused = await link('contribute');
  check('modification coupée : ce lien est refusé', refused.status >= 400, answer(refused));

  await serve(image, rendered({ MONAPP_VISITOR_LINKS: '0', MONAPP_VISITOR_CONTRIBUTION: '0' }));
  const seen = await visit(given.body.token, 'coupe', 'Ne doit pas passer');
  check('liens coupés : le visiteur ne reçoit rien', seen !== 200, seen);
  const none = await link('read');
  check('liens coupés : aucun lien ne se crée', none.status >= 400, answer(none));

  await serve(image);
  check('réglages rendus : le lien rouvre', await visit(given.body.token, 'rendu') === 200);
});
