import { randomBytes, randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { areaBoard, gridOf, item } from './area-board-support.mjs';
import { slowReceipts } from './support.mjs';

test.use({ reducedMotion: 'reduce', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });

const view = { x: 0, y: 0, zoom: 1 };
const bold = basis => ({ version: 1, label: { basis, runs: [{ start: 0, end: basis.length, bold: true }] } });
const updated = (object, patch) => ({ kind: 'update', objectId: object.id, patch });
const removed = object => ({ kind: 'delete', objectId: object.id });

/** Un post-it libre « Avant » et une grille « Idées » de cinq post-it, sur trois colonnes. */
function scene() {
  const grid = gridOf('Idées', -400, -250, 568, ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq']);
  const before = item('sticky', 'Avant', 300, -250, 160, 160);
  return { objects: [before, ...grid.objects], gridAreas: [grid.area], before, notes: Object.fromEntries(grid.objects.map(object => [object.text, object])) };
}
const slot = index => [-380 + index % 3 * 184, -230 + Math.floor(index / 3) * 184];
const gridWith = (...texts) => [['Idées', -400, -250, null, texts], ...texts.map((text, index) => [text, ...slot(index), 'Idées'])];
const border = { x: -390, y: -200 };

/** Le serveur a refusé l’envoi de cette page. Compter les messages ne suffit pas : le changement de l’autre personne en donne déjà deux. */
const refused = network => expect.poll(() => network.waiting('batch-error')).toBeGreaterThan(0);

async function removeArea(page, board, place, choice) {
  await board.select(place);
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: /^Supprimer/ });
  await dialog.getByRole('button', { name: choice, exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('une grille retirée seule revient avec ce que personne n’a changé, et les annulations d’avant restent possibles', async ({ page, request, baseURL }) => {
  const { before, notes, ...content } = scene();
  const board = await areaBoard(page, content, view);
  const rows = await board.contents();
  await board.select({ x: 380, y: -170 });
  await page.keyboard.press('Delete');
  await board.expectContents(rows.filter(([name]) => name !== 'Avant'));
  await removeArea(page, board, border, 'Zone seule');
  const free = Object.keys(notes).filter(name => name !== 'Idées').map((name, index) => [name, ...slot(index), null]);
  await board.expectContents(free);

  // L’une déplace un post-it, en groupe deux autres et en supprime un ; seul « Un » n’a pas changé.
  const guest = await board.guest(request, baseURL);
  await guest.change(updated(notes.Deux, { x: 500, y: 100 }));
  const groupId = randomUUID();
  await guest.change(updated(notes.Trois, { groupId }));
  await guest.change(updated(notes.Quatre, { groupId }));
  await guest.change(removed(notes.Cinq));
  const kept = [['Deux', 500, 100, null], ['Trois', ...slot(2), null], ['Quatre', ...slot(3), null]];
  await board.expectContents([['Un', ...slot(0), null], ...kept]);

  await board.undo();
  await board.expectContents([...gridWith('Un'), ...kept]);
  await expect(page.getByText('4 objets changés depuis sont restés hors de la zone.')).toBeVisible();
  await board.redo();
  await board.expectContents([['Un', ...slot(0), null], ...kept]);
  await board.undo();
  await board.expectContents([...gridWith('Un'), ...kept]);
  await board.undo();
  await board.expectContents([['Avant', 300, -250, null], ...gridWith('Un'), ...kept]);
  await guest.close();
});

test('« Zone seule » et son annulation repartent de la grille à jour quand quelqu’un la change au même moment', async ({ page, request, baseURL }) => {
  const network = await slowReceipts(page);
  const { before, notes, ...content } = scene();
  const board = await areaBoard(page, content, view);
  const guest = await board.guest(request, baseURL);

  // La page ignore encore la suppression de « Deux », qui a resserré la grille.
  network.hold();
  await guest.change(removed(notes.Deux));
  await removeArea(page, board, border, 'Zone seule');
  await refused(network);
  network.resume();
  const rest = ['Un', 'Trois', 'Quatre', 'Cinq'];
  const avant = ['Avant', 300, -250, null];
  await board.expectContents([avant, ...rest.map((name, index) => [name, ...slot(index), null])]);

  network.hold();
  await guest.change(updated(notes.Trois, { x: 500, y: 100 }));
  await board.undo();
  await refused(network);
  network.resume();
  await board.expectContents([avant, ...gridWith('Un', 'Quatre', 'Cinq'), ['Trois', 500, 100, null]]);
  await guest.close();
});

test('annuler des copies retire celles qui restent, même si quelqu’un en a déjà supprimé une', async ({ page, request, baseURL }) => {
  const { before, notes, ...content } = scene();
  const board = await areaBoard(page, content, view);
  const rows = await board.contents();
  await board.select({ x: 380, y: -170 });
  await page.keyboard.press('Delete');
  const without = rows.filter(([name]) => name !== 'Avant');
  await board.expectContents(without);
  await board.select({ x: -300, y: -110 }, { x: -116, y: -110 });
  await page.keyboard.press('Control+d');
  await board.expectContents(gridWith('Un', 'Deux', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq'));

  const guest = await board.guest(request, baseURL);
  const { objects } = await board.archive();
  await guest.change(removed(objects.find(object => object.text === 'Deux' && object.id !== notes.Deux.id)));
  await board.expectContents(gridWith('Un', 'Deux', 'Un', 'Trois', 'Quatre', 'Cinq'));
  await board.undo();
  await board.expectContents(without);
  await board.undo();
  await board.expectContents(rows);
  await guest.close();
});

test('annuler puis rétablir : une copie que quelqu’un vient de récrire ou de verrouiller reste, et la page le dit', async ({ page, request, baseURL }) => {
  const network = await slowReceipts(page);
  const { before, notes, ...content } = scene();
  const board = await areaBoard(page, content, view);
  const guest = await board.guest(request, baseURL);
  await board.select({ x: -300, y: -110 }, { x: -116, y: -110 });
  await page.keyboard.press('Control+d');
  await board.expectContents([...gridWith('Un', 'Deux', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq'), ['Avant', 300, -250, null]]);
  const { objects } = await board.archive();
  const copy = text => objects.find(object => object.text === text && object.id !== notes[text].id);

  // La page ignore encore ce que l’autre vient d’écrire.
  network.hold();
  await guest.change({ ...updated(copy('Deux'), { text: 'Récrit' }), expectedText: 'Deux' });
  await board.undo();
  await refused(network);
  network.resume();
  await expect(page.getByText('Cet objet a changé depuis votre geste : il reste tel quel.')).toBeVisible();
  await board.expectContents([...gridWith('Un', 'Deux', 'Récrit', 'Trois', 'Quatre', 'Cinq'), ['Avant', 300, -250, null]]);

  // Même règle pour rétablir une suppression.
  await board.select({ x: -300, y: -110 }, { x: -116, y: -110 });
  await page.keyboard.press('Delete');
  await board.expectContents([...gridWith('Récrit', 'Trois', 'Quatre', 'Cinq'), ['Avant', 300, -250, null]]);
  await board.undo();
  await board.expectContents([...gridWith('Un', 'Deux', 'Récrit', 'Trois', 'Quatre', 'Cinq'), ['Avant', 300, -250, null]]);
  network.hold();
  await guest.change(updated(notes.Deux, { locked: true }));
  await board.redo();
  await refused(network);
  network.resume();
  // Deux annonces rapprochées se réunissent.
  await expect(page.getByText(/a verrouillé cet objet depuis votre geste|2 objets ont changé depuis votre geste/u)).toBeVisible();
  await board.expectContents([...gridWith('Deux', 'Récrit', 'Trois', 'Quatre', 'Cinq'), ['Avant', 300, -250, null]]);
  await guest.close();
});

/** Zone de `count` petits post-it libres, en colonnes de dix. */
function crowd(name, x, count) {
  const zone = item('frame', name, x, -300, 20 + 30 * Math.ceil(count / 10), 330);
  return { zone, objects: [zone, ...Array.from({ length: count }, (_, index) => item('sticky', `${name} ${index + 1}`, x + 10 + 30 * Math.floor(index / 10),
    -290 + 30 * (index % 10), 24, 24, { frameParentId: zone.id }))] };
}

test('deux grandes suppressions mises en forme reviennent entières, même quand le serveur n’en garde plus qu’une partie', async ({ page }) => {
  const [first, second] = [crowd('Alpha', -500, 60), crowd('Bêta', 100, 55)];
  const [, start] = first.objects;
  const end = first.objects.at(-1);
  const textFormats = [start, end, second.objects[1]].map(({ id, text }) => ({ objectId: id, format: bold(text) }));
  const board = await areaBoard(page, { objects: [...first.objects, ...second.objects], textFormats }, view);
  const rows = await board.contents();
  await removeArea(page, board, { x: -495, y: 20 }, 'Zone et son contenu');
  await board.expectContents(rows.filter(([name]) => !name.startsWith('Alpha')));
  await removeArea(page, board, { x: 105, y: 20 }, 'Zone et son contenu');
  await board.expectContents([]);

  // Quelqu’un reprend un premier post-it depuis l’historique, sans sa zone.
  const history = await (await page.request.get(`/api/boards/${board.id}/history?kind=deleted`)).json();
  const { draftScope } = await (await page.request.get(`/api/boards/${board.id}`)).json();
  const taken = first.objects[2];
  const { revision } = history.history.find(({ objectId }) => objectId === taken.id);
  expect((await page.request.post(`/api/boards/${board.id}/history/${revision}`, { data: { operationId: randomUUID(), draftScope } })).status()).toBe(200);
  await board.expectContents([[taken.text, taken.x, taken.y, null]]);

  await board.undo();
  await board.expectContents([[taken.text, taken.x, taken.y, null], ...rows.filter(([name]) => name.startsWith('Bêta'))]);
  await board.undo();
  await board.expectContents(rows.map(row => row[0] === taken.text ? [taken.text, taken.x, taken.y, null] : row));
  await expect(page.getByText('Contenu rétabli. Une partie des textes a perdu sa mise en forme : le serveur ne la gardait plus.')).toBeVisible();
  // Retiré en premier, le dernier post-it était sorti de la réserve : son texte revient, sans son gras.
  expect((await board.archive()).textFormats.map(({ objectId }) => objectId).sort()).toEqual([start.id, second.objects[1].id].sort());
});

/** Une image qui ne se comprime pas, d’environ 700 Ko une fois encodée. */
function noise(side) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: side }, () => Buffer.concat([Buffer.alloc(1), randomBytes(side * 3)])));
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

test('un post-it de grille se duplique avec une photo lourde, et tout s’annule en une fois', async ({ page }) => {
  const { before, notes, ...content } = scene();
  const photo = item('image', 'Photo', 300, 0, 200, 200, { url: noise(410) });
  const board = await areaBoard(page, { ...content, objects: [...content.objects, photo] }, view);
  const rows = await board.contents();
  await board.select({ x: -300, y: -110 }, { x: -116, y: -110 }, { x: 400, y: 100 });
  await page.keyboard.press('Control+d');
  // À droite de toute la sélection, post-it de la grille compris.
  const across = photo.x + photo.w - Math.min(...rows.filter(([name]) => name === 'Un').map(([, x]) => x)) + 24;
  await board.expectContents([['Avant', 300, -250, null], ...gridWith('Un', 'Deux', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq'), ['Photo', 300, 0, null], ['Photo', 300 + across, 0, null]]);
  await board.undo();
  await board.expectContents(rows);
});

test('une zone et son contenu au-delà de la limite : le refus donne le nombre d’objets', async ({ page }) => {
  const zone = item('frame', 'Vaste', -600, -400, 1200, 800);
  const loose = Array.from({ length: 460 }, (_, index) => item('sticky', `L${index}`, -590 + 24 * (index % 23), -390 + 24 * Math.floor(index / 23), 20, 20, { frameParentId: zone.id }));
  const grid = gridOf('Idées', 0, -380, 560, Array.from({ length: 150 }, (_, index) => `G${index}`), { size: 10 });
  const board = await areaBoard(page, { objects: [zone, ...loose, ...grid.objects], gridAreas: [grid.area] }, view);
  const rows = await board.contents();
  await removeArea(page, board, { x: -400, y: 390 }, 'Zone et son contenu');
  await expect(page.getByText('La sélection et son contenu réunissent 612 objets ; une suppression en accepte 600. Supprimez d’abord une partie du contenu.')).toBeVisible();
  await board.expectContents(rows);
});

test('un post-it de grille déplacé, commenté puis supprimé avec elle retrouve tout en deux annulations', async ({ page }) => {
  const { before, notes, ...content } = scene();
  const board = await areaBoard(page, content, view);
  const rows = await board.contents();
  const comment = await page.request.post(`/api/boards/${board.id}/comments`, { data: { text: 'À garder', objectId: notes.Deux.id } });
  expect(comment.status()).toBe(201);
  // « Avant » entre dans la grille par un glisser, à la fin.
  await page.mouse.move(...await board.point({ x: 380, y: -120 }));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 100, y: 60 }), { steps: 8 });
  await page.mouse.up();
  const full = gridWith('Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Avant');
  await board.expectContents(full);
  await removeArea(page, board, border, 'Zone et son contenu');
  await board.expectContents([]);
  await board.undo();
  await board.expectContents(full);
  await board.undo();
  await board.expectContents(rows);
  const { comments } = await (await page.request.get(`/api/boards/${board.id}`)).json();
  expect(comments.map(({ text, objectId }) => [text, objectId])).toEqual([['À garder', notes.Deux.id]]);
});
