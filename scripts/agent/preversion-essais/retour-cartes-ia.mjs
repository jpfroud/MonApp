// Nouveautés d'après 7d206f30 : carte mentale rangée dans une zone, objets posés par l'IA, dernier éditeur de tout objet, fonds de texte.
//   node scripts/agent/preversion-essais/retour-cartes-ia.mjs <ancienne image> <nouvelle image> <dossier des captures>
import { randomUUID } from 'node:crypto';
import { answer, bench, expectSame, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-cartes-ia.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen)?.slice(0, 400)}`); if (!right) process.exitCode = 1; };

const node = (text, parent, x, y) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text, mindMapParentId: parent?.id ?? null, x, y, w: 160, h: 56 });
const root = node('Projet', null, -480, -150);
const branches = [node('Budget', root, -240, -200), node('Équipe', root, -240, -100)];
const map = [root, ...branches];
const fromAi = sticky('Un parrain', 260, -200, { id: `ia-${randomUUID()}` });
const title = { id: randomUUID(), type: 'text', text: 'Titre', x: 260, y: 40, w: 160, h: 60 };

await bench({ first: newer, out, names: ['Camille Martin'], objects: [...map, fromAi, title] }, async bed => {
  const { people: [owner], path, serve, call, read, update, erase, open } = bed;
  const page = owner.page;
  const find = async id => (await read()).objects.find(object => object.id === id);
  const at = async (x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
  const drag = async (from, to) => {
    await page.mouse.move(...await at(...from));
    await page.mouse.down();
    await page.mouse.move(...await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 5 });
    await page.mouse.move(...await at(...to), { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(900);
  };
  const inside = async zone => (await read()).objects.filter(object => object.mindMapParentId !== undefined && object.frameParentId === zone.id).length;
  const editors = async query => (await call(owner, 'GET', `${path}/note-last-editors${query}`)).body?.editors?.length ?? 'refus';

  // 1. La nouvelle version range la carte dans une zone dessinée par-dessus.
  await open(owner, 'cartes-1-avant');
  await page.keyboard.press('f');
  await drag([-520, -240], [-40, 0]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const zone = (await read()).objects.find(({ type }) => type === 'frame');
  check('zone dessinée : la carte entière est dedans', await inside(zone) === 3, await inside(zone));
  const { revision, draftScope } = await read();
  note('dernier éditeur affiché', answer(await call(owner, 'PUT', `${path}/note-last-editors`, { ids: [root.id, title.id, fromAi.id], show: true, observedRevision: revision, draftScope })));
  const shown = await editors('?badges=all');
  check('dernier éditeur : trois objets', shown === 3, shown);
  await open(owner, 'cartes-1-nouvelle');
  const before = await read();

  // 2. L'ancienne version relit, déplace la zone et modifie les objets.
  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  await open(owner, 'cartes-2-ancienne');
  const start = await find(root.id);
  await drag([-300, -20], [-300, 100]);
  const moved = await find(zone.id);
  note('ancienne : zone déplacée de', moved.y - zone.y);
  note('ancienne : carte déplacée de', (await find(root.id)).y - start.y);
  check('ancienne : la carte garde ses branches', (await read()).objects.filter(({ mindMapParentId }) => mindMapParentId === root.id).length === 2);
  note('ancienne : objet de l’IA, réécrire', await update(owner, fromAi, { text: 'Un parrain par équipe' }));
  note('ancienne : objet de l’IA, supprimer', await erase(owner, fromAi));
  const { history = [] } = (await call(owner, 'GET', `${path}/history?kind=deleted`)).body;
  note('ancienne : objet de l’IA, récupérer', answer(await call(owner, 'POST', `${path}/history/${history.find(({ objectId }) => objectId === fromAi.id)?.revision}`, { operationId: randomUUID(), draftScope: (await read()).draftScope })));
  await open(owner, 'cartes-2-ancienne-apres');
  const middle = await read();

  // 3. La nouvelle version revient.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  check('nouvelle : objet de l’IA toujours là', (await find(fromAi.id))?.text === 'Un parrain par équipe');
  note('nouvelle : dernier éditeur affiché', await editors('?badges=all'));
  await open(owner, 'cartes-3-nouvelle');
  const [zoneNow, rootNow, count] = [await find(zone.id), await find(root.id), await inside(zone)];
  note('nouvelle : nœuds dans la zone', count);
  const foot = [zoneNow.x + 220, zoneNow.y + zoneNow.h - 20];
  await drag(foot, [foot[0], foot[1] - 60]);
  const [zoneThen, rootThen] = [await find(zone.id), await find(root.id)];
  check('nouvelle : la zone emporte la carte', zoneThen.y !== zoneNow.y && rootThen.y - rootNow.y === zoneThen.y - zoneNow.y, [zoneThen.y - zoneNow.y, rootThen.y - rootNow.y]);
  await open(owner, 'cartes-3-deplacee');
});
