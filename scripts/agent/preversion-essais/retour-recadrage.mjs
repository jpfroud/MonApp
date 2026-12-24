// Nouveautés d'après c2e490e9 : icône recadrée puis recolorée, suite d'un post-it créée d'un clic, tableau né d'un modèle livré, modèle publié dans une catégorie neuve, dernière vue.
//   node scripts/agent/preversion-essais/retour-recadrage.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Retour à une image qui les ignore, un geste là-bas, puis remise à niveau.
import { randomUUID } from 'node:crypto';
import { iconCropOf, pictogramColor } from '../../../server/icons/color.mjs';
import { firstIcon } from '../../../tests/support/icons.mjs';
import { answer, bench, expectSame, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-recadrage.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen)?.slice(0, 400)}`); if (!right) process.exitCode = 1; };

const icon = { id: randomUUID(), type: 'image', imageAlt: 'Maison', x: -348, y: -48, w: 96, h: 96, url: firstIcon('house', '#243e52'), fill: '#00000000', strokeWidth: 0 };
const idea = sticky('Idée', 0, -75);
await bench({ first: newer, out, names: ['Camille Martin'], objects: [icon, idea] }, async ({ people: [owner], path, serve, call, read, open }) => {
  const { page } = owner;
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const at = async (x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
  const picture = async () => (await read()).objects.find(({ id }) => id === icon.id);
  const until = async (label, test) => { for (let tries = 0; tries < 40; tries += 1) { if (await test()) return check(label, true); await page.waitForTimeout(200); } check(label, false, (await read()).objects.map(({ type, text, x, y }) => [type, text, x, y])); };
  const cropped = async () => { const { url } = await picture(); return JSON.stringify([iconCropOf(url), pictogramColor(url)]); };
  const whole = async () => { const { x, y, w, h, url } = await picture(); return !iconCropOf(url) && w === 96 && h === 96 && [x, y, pictogramColor(url)]; };

  // 1. La nouvelle version écrit ce qu'elle seule sait écrire.
  await open(owner, 'recadrage-1-depart');
  await page.mouse.click(...await at(-300, 0));
  await button('Recadrer l’image').click();
  await button('Bord droit').focus();
  for (let step = 0; step < 9; step += 1) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Enter');
  await until('nouvelle : icône recadrée, encore reconnue', async () => iconCropOf((await picture()).url)?.width === 102);
  const former = pictogramColor((await picture()).url);
  await button('Couleur du pictogramme', page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).click();
  await button('Appliquer la couleur #2664d7').or(button('Appliquer la couleur Bleu')).first().click();
  await until('nouvelle : recolorée sans perdre son cadrage', async () => { const { url } = await picture(); return iconCropOf(url)?.width === 102 && pictogramColor(url) !== former; });
  const drawn = await cropped();
  await page.keyboard.press('Escape');
  await page.mouse.click(...await at(75, 0));
  await page.waitForTimeout(400);
  await page.mouse.click(...await at(150 + 16, 0));
  await until('nouvelle : un clic sur un point crée la suite, reliée', async () => {
    const { objects } = await read(), line = objects.find(({ type }) => type === 'connector');
    return objects.length === 4 && line?.fromId === idea.id && objects.some(({ id, type }) => id === line.toId && type === 'sticky');
  });
  const model = await call(owner, 'POST', '/api/templates/canevif.swot/boards', { name: 'Analyse' });
  check('nouvelle : tableau né du modèle SWOT', model.status === 201, answer(model));
  const swot = `/api/boards/${model.body.board.id}`, analysis = (await call(owner, 'GET', swot)).body;
  const published = await call(owner, 'POST', '/api/templates', { requestId: randomUUID(), boardId: path.split('/').at(-1), name: 'Le nôtre', category: 'agile' });
  check('nouvelle : modèle publié en « Agile »', published.status === 201, answer(published));
  await page.keyboard.press('Escape');
  await page.mouse.move(...await at(0, 250));
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(800);
  await open(owner, 'recadrage-1-nouvelle');
  const before = await read();

  // 2. L'ancienne version relit tout, et déplace l'icône.
  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  expectSame('ancienne : tableau du modèle relu à l’identique', (await call(owner, 'GET', swot)).body, analysis);
  await open(owner, 'recadrage-2-ancienne');
  await page.goto(`/?board=${swot.split('/').at(-1)}`);
  await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 15_000 });
  await page.screenshot({ path: `${out}/recadrage-2-swot.png` });
  const listed = (await call(owner, 'GET', '/api/templates')).body;
  const ours = listed?.templates?.find(({ name }) => name === 'Le nôtre');
  check('ancienne : le modèle publié reste dans la liste', Boolean(ours), listed);
  const used = await call(owner, 'POST', `/api/templates/${ours?.id}/boards`, { name: 'Depuis le nôtre' });
  check('ancienne : il crée encore un tableau', used.status === 201, answer(used));
  await open(owner, 'recadrage-2-encore');
  await page.mouse.move(...await at(-310, 0));
  await page.mouse.down();
  await page.mouse.move(...await at(-310, -60), { steps: 6 });
  await page.mouse.move(...await at(-310, -120), { steps: 6 });
  await page.mouse.up();
  await until('ancienne : l’icône se déplace', async () => (await picture()).y !== icon.y);
  check('ancienne : elle garde son cadrage et sa couleur', await cropped() === drawn, await cropped());
  const middle = await read();

  // 3. La nouvelle version revient : l'icône est toujours une icône, et se retrouve entière.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  await open(owner, 'recadrage-3-nouvelle');
  check('nouvelle, de retour : icône reconnue', await cropped() === drawn, await cropped());
  const { templates } = (await call(owner, 'GET', '/api/templates')).body;
  check('nouvelle, de retour : modèle toujours en « Agile »', templates.find(({ name }) => name === 'Le nôtre')?.category === 'agile', templates.map(({ name, category }) => [name, category]));
  const scrolled = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('monapp:last-views:')).map(([, value]) => JSON.parse(value)));
  note('nouvelle, de retour : dernière vue gardée par le navigateur', scrolled.length === 1);
  const [view] = scrolled.map(views => views[path.split('/').at(-1)]);
  const { x, y, w, h } = await picture();
  const [left, top] = await at(0, 0);
  await page.mouse.click(left + (x + w / 2 - view[0]) * view[2], top + (y + h / 2 - view[1]) * view[2]);
  await button('Recadrer l’image').click();
  const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
  await button('Image entière', bar).click();
  await button('Valider', bar).click();
  await until('nouvelle, de retour : « Image entière » rend l’icône, dans sa couleur', async () => { const seen = await whole(); return seen && seen[2] !== former; });
  await page.screenshot({ path: `${out}/recadrage-3-entiere.png` });
});
