// Les liens posés par un membre sous les mots d’un tableau, dans les mains d’un visiteur.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { gainsWordLinks, textHash, writeTableExtras } from '../../server/table-extras.mjs';
import { accepted, create, visitorWorkshop } from '../support/visitor-guests.mjs';

const phrase = 'Voir le guide';
const linked = (href, more) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 640, h: 224, stroke: '#c9ccd8', strokeWidth: 1,
  text: `canevif/table\n${JSON.stringify([['Tâche'], [phrase]])}`, points: writeTableExtras({ w: [[1, 0, textHash(phrase), [[8, 13, 3, '', href]]]] }), ...more });

test('un visiteur coupe puis recolle un tableau avec ses liens, seul ou dans une zone, et n’en forge aucun', { timeout: 20_000 }, async t => {
  const zone = { id: randomUUID(), type: 'frame', x: 1000, y: 0, w: 800, h: 400, text: 'Zone' };
  const alone = linked('https://exemple.fr/a'), inside = linked('https://exemple.fr/b', { x: 1050, y: 60, frameParentId: zone.id });
  const { guest, scene } = await visitorWorkshop(t, [alone, zone, inside]);
  const forged = linked('https://ailleurs.exemple/');
  assert.equal((await guest.edit([create(forged)])).status, 409);
  const cut = async objects => accepted(guest.edit(await Promise.all(objects.map(async ({ id }) => ({ kind: 'delete', objectId: id, createdRevision: await guest.generation(id) })))));
  await cut([alone]);
  await accepted(guest.edit([create({ ...alone, id: randomUUID(), y: 300 })]));
  await cut([inside]);
  await accepted(guest.edit([create({ ...inside, id: randomUUID(), x: 1080 })]));
  const tables = (await scene()).objects.filter(({ type }) => type === 'table');
  assert.deepEqual(tables.map(({ points }) => points).sort(), [alone.points, inside.points].sort());
  assert.equal((await guest.edit([create({ ...forged, id: randomUUID() })])).status, 409);
});

test('un geste rétabli n’ajoute pas de lien à un tableau', () => {
  const [plain, first, second] = [{ ...linked('https://exemple.fr/a'), points: [] }, linked('https://exemple.fr/a'), linked('https://exemple.fr/b')];
  assert.deepEqual([[plain, first], [first, second], [first, first], [first, plain]].map(([before, after]) => gainsWordLinks(before, after)), [true, true, false, false]);
});
