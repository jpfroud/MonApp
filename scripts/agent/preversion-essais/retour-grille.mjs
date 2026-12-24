// Carte mentale et zone libre rangées dans une zone en grille, nouveautés d'après c0af0de1 : retour à une image qui les en écartait.
//   node scripts/agent/preversion-essais/retour-grille.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Les gestes passent par la page de chaque version. Un refus de l'ancienne est normal, une perte ne l'est pas.
import { randomUUID } from 'node:crypto';
import { layoutGridArea } from '../../../server/grid-area-layout.mjs';
import { answer, bench, expectSame, note } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-grille.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen)?.slice(0, 400)}`); if (!right) process.exitCode = 1; };

const item = (type, text, x, y, w, h, fields = {}) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });
const frame = item('frame', 'Idées', -600, -350, 412, 1);
const notes = ['Un', 'Deux', 'Trois', 'Quatre'].map(text => item('sticky', text, 0, 0, 100, 100, { frameParentId: frame.id }));
const node = (text, x, y, parent) => item('rect', text, x, y, 120, 50, { shape: 'rounded-rectangle', mindMapParentId: parent?.id ?? null, frameParentId: frame.id });
const root = node('Projet', -570, -32, null);
const free = item('frame', 'Libre', -570, 110, 260, 200, { fill: '#fdf1dc', frameParentId: frame.id });
const blocks = [root, node('Idée', -410, -82, root), node('Suite', -410, 18, root), free, item('sticky', 'Dedans', -550, 160, 100, 100, { frameParentId: free.id })];
const { h, placements } = layoutGridArea(frame, notes, blocks.filter(({ frameParentId }) => frameParentId === frame.id));
const objects = [{ ...frame, h }, ...notes.map((one, index) => ({ ...one, x: placements[index].x, y: placements[index].y })), ...blocks];
const archive = { format: 'canevif-board', version: 3, name: 'Essai de retour', scene: { objects, textFormats: [], tableTextFormats: [], gridAreas: [{ objectId: frame.id, noteIds: notes.map(({ id }) => id) }] } };

await bench({ first: newer, out, names: ['Camille Martin'], archive }, async ({ people: [owner], path, serve, call, read, open }) => {
  const page = owner.page;
  const named = async () => new Map((await read()).objects.map(object => [object.text, object]));
  const homes = async () => { const all = await named(), titles = new Map([...all.values()].map(({ id, text }) => [id, text])); return Object.fromEntries(blocks.map(({ text }) => [text, titles.get(all.get(text)?.frameParentId) ?? null])); };
  const at = async (x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
  const drag = async (from, by) => {
    await page.keyboard.press('Escape');
    await page.mouse.move(...await at(...from));
    await page.mouse.down();
    await page.mouse.move(...await at(from[0] + by[0] / 2, from[1] + by[1] / 2), { steps: 6 });
    await page.mouse.move(...await at(from[0] + by[0], from[1] + by[1]), { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(1200);
  };
  /** Ce qu'un geste a déplacé, et de combien ; rien si l'ancienne version l'a refusé. */
  const moved = async (label, gesture) => {
    const before = await named();
    await gesture();
    const after = await named(), seen = {};
    for (const [text, { x, y }] of before) { const now = after.get(text); const by = now ? `${Math.round(now.x - x)},${Math.round(now.y - y)}` : 'supprimé'; if (by !== '0,0') (seen[by] ??= []).push(text); }
    note(label, seen);
    note(`${label}, message`, (await page.locator('[role="alert"], [role="status"]').allInnerTexts()).filter(text => text.trim()).join(' | ').slice(0, 300));
    return seen;
  };
  const handle = async () => { const { x, y, h: high } = (await named()).get('Idées'); return [x + 8, y + high - 30]; };
  const erase = async text => {
    const { x, y } = (await named()).get(text);
    await page.keyboard.press('Escape');
    await page.mouse.click(...await at(x + 50, y + 50));
    await page.keyboard.press('Delete');
    await page.waitForTimeout(1500);
  };
  const rows = Object.keys(await homes()).length;
  const start = { Projet: 'Idées', Idée: 'Idées', Suite: 'Idées', Libre: 'Idées', Dedans: 'Libre' };

  // 1. La nouvelle version tient la carte et la zone dans la grille, et l'emporte entière.
  await open(owner, 'grille-1-nouvelle');
  check('nouvelle : tout est rangé', JSON.stringify(await homes()) === JSON.stringify(start) && rows === 5, await homes());
  const whole = await moved('nouvelle : tirer la grille', async () => drag(await handle(), [40, 0]));
  check('nouvelle : la grille emporte tout', Object.values(whole).length === 1 && Object.values(whole)[0].length === objects.length, whole);
  const before = await read();

  // 2. L'ancienne version relit, puis tente les gestes courants.
  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  await open(owner, 'grille-2-ancienne');
  await moved('ancienne : tirer la grille', async () => drag(await handle(), [0, 40]));
  await moved('ancienne : tirer la carte par son sujet', async () => { const { x, y } = (await named()).get('Projet'); await drag([x + 10, y + 10], [20, 0]); });
  await moved('ancienne : tirer la zone libre', async () => { const { x, y } = (await named()).get('Libre'); await drag([x + 200, y + 180], [20, 0]); });
  await moved('ancienne : supprimer un post-it de la grille', () => erase('Quatre'));
  note('ancienne : dupliquer le tableau', answer(await call(owner, 'POST', `${path}/duplicate`, {})));
  note('ancienne : zones de chacun', await homes());
  await open(owner, 'grille-2-ancienne-apres');
  const middle = await read();
  check('ancienne : aucun objet de la carte ni de la zone perdu', blocks.every(({ id }) => middle.objects.some(object => object.id === id)));

  // 3. La nouvelle version revient et reprend la main.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  await open(owner, 'grille-3-nouvelle');
  let again = await moved('nouvelle, de retour : tirer la grille', async () => drag(await handle(), [40, 0]));
  // Sous 21e63d8, y supprimer un post-it range la grille autrement : elle reste bloquée jusqu'à la suppression d'un autre.
  if (!Object.keys(again).length) {
    await moved('nouvelle, de retour : supprimer un autre post-it', () => erase('Trois'));
    again = await moved('nouvelle, de retour : tirer la grille débloquée', async () => drag(await handle(), [40, 0]));
  }
  check('nouvelle, de retour : la grille se déplace', Object.values(again).flat().includes('Idées'), again);
  await open(owner, 'grille-3-apres');
});
