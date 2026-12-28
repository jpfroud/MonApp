import { chooseCellCommand, slowReceipts } from './support.mjs';
import { expect, test } from '@playwright/test';
import { areaBoard, item } from './area-board-support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
const grid = (rows, columns, fill = () => '') => Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => fill(row, column)));
/** Colonnes de 200, lignes de 120. */
const tableOf = (x, y, rows, fields = {}) => item('table', text(rows), x, y, rows[0].length * 200, rows.length * 120, fields);
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(500).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const view = { x: 0, y: 0, zoom: 1 };

/** Place de chaque objet par son texte, le tableau sous « Tableau ». */
const places = async board => Object.fromEntries((await board.contents()).map(([name, x, y, parent]) => [name, [x, y, ...(parent ? [parent] : [])]]));

async function drag(page, board, from, to) {
  await page.mouse.move(...await board.point(from));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }), { steps: 5 });
  await page.mouse.move(...await board.point(to), { steps: 5 });
  await page.mouse.up();
}

/** Lots de zone envoyés par la page : un geste ne doit en faire partir qu’un. */
function countBatches(page) {
  const sent = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (/^op/u.test(message.type)) sent.push(message);
  }));
  return sent;
}

test('déplacer un tableau emporte ce qui est posé dessus, en un envoi et une annulation', async ({ page }) => {
  const sent = countBatches(page);
  const objects = [tableOf(-500, -250, grid(3, 3)), item('sticky', 'Idée', -480, -240, 80, 80), item('sticky', 'Règle', -280, -120, 80, 80, { locked: true }),
    item('rect', 'Forme', -80, 0, 100, 60), item('sticky', 'Dehors', 200, -240, 80, 80), item('frame', 'Zone', 180, -120, 500, 500)];
  const board = await areaBoard(page, { objects }, view);
  const start = await places(board);
  await page.keyboard.press('Escape');
  await drag(page, board, { x: -350, y: 60 }, { x: -320, y: 100 });
  const moved = { ...start, Tableau: [-470, -210], Idée: [-450, -200], Règle: [-250, -80], Forme: [-50, 40] };
  await expect.poll(() => places(board)).toEqual(moved);
  await expect.poll(() => sent.map(({ type, operations }) => [type, operations?.length])).toEqual([['op-batch-area', 4]]);
  await shot(page, 'suivre');
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await board.redo();
  await expect.poll(() => places(board)).toEqual(moved);
  // Au clavier aussi, et l’objet glissé seul sort du tableau.
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(async () => (await places(board)).Règle).toEqual([-260, -80]);
  await page.keyboard.press('Escape');
  await drag(page, board, { x: -420, y: -160 }, { x: -420, y: 220 });
  await expect.poll(async () => (await places(board)).Idée).toEqual([-460, 180]);
  await page.keyboard.press('Escape');
  await drag(page, board, { x: -350, y: 100 }, { x: -340, y: 100 });
  await expect.poll(async () => (await places(board)).Forme).toEqual([-50, 40]);
  expect((await places(board)).Idée).toEqual([-460, 180]);
});

test('le tableau garni entre dans une zone avec son contenu, et la suit', async ({ page }) => {
  const objects = [item('frame', 'Zone', 0, -300, 600, 600), tableOf(-500, -250, grid(2, 2)), item('sticky', 'Idée', -480, -240, 80, 80),
    item('sticky', 'Règle', -280, -120, 80, 80, { locked: true })];
  const board = await areaBoard(page, { objects }, view);
  const start = await places(board);
  await page.keyboard.press('Escape');
  await drag(page, board, { x: -350, y: -60 }, { x: 250, y: 40 });
  const inside = { ...start, Tableau: [100, -150, 'Zone'], Idée: [120, -140, 'Zone'], Règle: [320, -20, 'Zone'] };
  await expect.poll(() => places(board)).toEqual(inside);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await board.redo();
  await expect.poll(() => places(board)).toEqual(inside);
});

test('200 post-it suivent un grand tableau en un seul envoi', async ({ page }) => {
  const sent = countBatches(page);
  const notes = Array.from({ length: 200 }, (_, index) => item('sticky', `N${index}`, -1190 + index % 20 * 100, -590 + Math.floor(index / 20) * 100, 60, 60));
  const board = await areaBoard(page, { objects: [item('table', text(grid(10, 24)), -1200, -600, 2400, 1200), ...notes] }, { x: 0, y: 0, zoom: .5 });
  await page.keyboard.press('Escape');
  const slowest = await page.evaluateHandle(() => {
    const seen = { worst: 0 }; let last = performance.now();
    const tick = now => { seen.worst = Math.max(seen.worst, now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    return seen;
  });
  // Au milieu d’une cellule : un trait de colonne se tirerait à la place du tableau.
  await drag(page, board, { x: 1050, y: 540 }, { x: 1150, y: 580 });
  await expect.poll(async () => (await places(board)).N199).toEqual([810, 350]);
  await expect.poll(() => sent.map(({ type, operations }) => [type, operations?.length])).toEqual([['op-batch-area', 201]]);
  test.info().annotations.push({ type: 'image la plus lente (ms)', description: String(await slowest.evaluate(({ worst }) => Math.round(worst))) });
  await board.undo();
  await expect.poll(async () => (await places(board)).N199).toEqual([710, 310]);
});

const menuItem = (page, name) => page.getByRole('menuitem', { name, exact: true });
async function cellCommand(page, board, at, name) {
  await page.mouse.click(...await board.point(at), { button: 'right' });
  await chooseCellCommand(page, name);
  await expect(menuItem(page, name)).toHaveCount(0);
}
const filled = () => [tableOf(-500, -250, grid(3, 3)), item('sticky', 'Haut', -480, -240, 80, 80), item('sticky', 'Milieu', -280, -110, 80, 80),
  item('sticky', 'Fixe', -80, -110, 80, 80, { locked: true }), item('rect', 'Bas', -480, 10, 100, 60)];

test('insérer, déplacer, agrandir ou supprimer une ligne garde chaque objet dans sa cellule', async ({ page }) => {
  const sent = countBatches(page);
  const board = await areaBoard(page, { objects: filled() }, view);
  const start = await places(board);
  await page.keyboard.press('Escape');
  await cellCommand(page, board, { x: -150, y: -50 }, 'Insérer une ligne au-dessus');
  await expect.poll(async () => (await places(board)).Bas?.[1]).toBeGreaterThan(20);
  const inserted = await places(board);
  const step = inserted.Bas[1] - start.Bas[1];
  expect(inserted).toEqual({ ...start, Milieu: [-280, -110 + step], Fixe: [-80, -110 + step], Bas: [-480, 10 + step] });
  await expect.poll(() => sent.map(({ type, operations }) => [type, operations?.length])).toEqual([['op-batch-area', 4]]);
  await shot(page, 'ligne-inseree');
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await board.redo();
  await expect.poll(() => places(board)).toEqual(inserted);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);

  // Garder les objets d’une ligne supprimée les pose sous le tableau, le verrouillé compris.
  await cellCommand(page, board, { x: -330, y: -60 }, 'Supprimer la ligne');
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette ligne ?' });
  await expect(dialog).toContainText('Gardés, ils se posent sous le tableau.');
  await shot(page, 'ligne-fenetre');
  await dialog.getByRole('button', { name: 'Ligne seule' }).click();
  await expect.poll(async () => (await places(board)).Bas).toEqual([-480, -110]);
  const kept = await places(board);
  expect(kept.Milieu[1]).toBeGreaterThan(-10);
  expect(kept.Fixe[1]).toBe(kept.Milieu[1]);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);

  // Avec un objet verrouillé, le contenu reste et un message le dit ; ailleurs, il part avec la ligne.
  await cellCommand(page, board, { x: -330, y: -60 }, 'Supprimer la ligne');
  await dialog.getByRole('button', { name: 'Ligne et son contenu' }).click();
  await expect(page.getByText('Déverrouillez les objets de cette partie du tableau')).toBeVisible();
  expect(await places(board)).toEqual(start);
  await cellCommand(page, board, { x: -330, y: -180 }, 'Supprimer la ligne');
  await dialog.getByRole('button', { name: 'Ligne et son contenu' }).click();
  await expect.poll(async () => (await places(board)).Bas).toEqual([-480, -110]);
  expect((await places(board)).Haut).toBeUndefined();
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await cellCommand(page, board, { x: -330, y: -180 }, 'Masquer la ligne');
  await expect(page.getByText('Déplacez d’abord les objets posés à cet endroit')).toBeVisible();
  expect(await places(board)).toEqual(start);
});

test('ligne supprimée avec son contenu : un post-it que quelqu’un vient de changer reste, et la ligne aussi', async ({ page, request, baseURL }) => {
  const network = await slowReceipts(page);
  const objects = filled().filter(({ locked }) => !locked);
  const board = await areaBoard(page, { objects }, view);
  const guest = await board.guest(request, baseURL);
  const start = await places(board);
  await page.keyboard.press('Escape');
  await cellCommand(page, board, { x: -330, y: -180 }, 'Supprimer la ligne');
  network.hold();
  const high = objects.find(({ text }) => text === 'Haut');
  await guest.change({ kind: 'update', objectId: high.id, patch: { color: '#bde9e1' } });
  await page.getByRole('dialog', { name: 'Supprimer cette ligne ?' }).getByRole('button', { name: 'Ligne et son contenu' }).click();
  await expect.poll(network.waiting).toBeGreaterThan(1);
  network.resume();
  await expect(page.getByText('Rien n’a été modifié : une partie de la sélection a changé', { exact: false })).toBeVisible();
  // Une reprise du geste aurait le temps de partir.
  await page.waitForTimeout(800);
  expect(await places(board)).toEqual(start);
  await guest.close();
});

test('dupliquer, couper et coller un tableau garni ; le supprimer seul ou avec son contenu', async ({ page }) => {
  const objects = filled().filter(({ locked }) => !locked);
  const board = await areaBoard(page, { objects }, view);
  const start = await places(board);
  const count = async () => (await board.contents()).length;
  const pick = async () => { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.mouse.click(...await board.point({ x: -330, y: 60 })); };
  await pick();
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(count).toBe(8);
  const twins = (await board.contents()).filter(([name]) => name === 'Tableau' || name === 'Haut').map(([, x, y]) => [x, y]);
  // Chaque copie garde sa place dans sa cellule.
  const [first, second] = [twins.slice(0, 2), twins.slice(2)];
  expect([second[1][0] - first[1][0], second[1][1] - first[1][1]]).toEqual([second[0][0] - first[0][0], second[0][1] - first[0][1]]);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);

  await pick();
  await page.keyboard.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Supprimer ce tableau ?' });
  await shot(page, 'tableau-fenetre');
  await dialog.getByRole('button', { name: 'Tableau seul' }).click();
  await expect.poll(count).toBe(3);
  await board.undo();
  await expect.poll(count).toBe(4);
  await pick();
  await page.keyboard.press('Delete');
  await dialog.getByRole('button', { name: 'Tableau et son contenu' }).click();
  await expect.poll(count).toBe(0);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  // Revenu avant ses objets, le tableau les emporte encore.
  await page.keyboard.press('Escape');
  await drag(page, board, { x: -330, y: 60 }, { x: -310, y: 60 });
  await expect.poll(async () => (await places(board)).Haut).toEqual([-460, -240]);
});

const sizeOf = async board => { const { objects } = await board.archive(); const table = objects.find(({ type }) => type === 'table'); return [table.w, table.h]; };
const boxOf = async (board, name) => { const { objects } = await board.archive(); const { x, y, w, h } = objects.find(({ text }) => text === name); return { x, y, w, h }; };

test('un objet lâché dans une cellule l’éclaire et l’agrandit ; une seule annulation le rend', async ({ page }) => {
  const board = await areaBoard(page, { objects: [tableOf(-500, -250, grid(3, 3)), item('sticky', 'Voisin', -80, -240, 80, 80), item('sticky', 'Dessous', -80, 0, 80, 80), item('sticky', 'Idée', 300, -250, 160, 160)] }, view);
  await page.keyboard.press('Escape');
  await page.mouse.move(...await board.point({ x: 380, y: -100 }));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 100, y: -120 }), { steps: 5 });
  await page.mouse.move(...await board.point({ x: -200, y: -60 }), { steps: 5 });
  await shot(page, 'cellule-eclairee');
  const start = await places(board);
  await page.mouse.up();
  // La ligne du milieu grandit autour du post-it, à 8 unités de ses bords.
  await expect.poll(() => sizeOf(board)).toEqual([600, 120 + 176 + 120]);
  await expect.poll(() => boxOf(board, 'Idée').then(({ y }) => y)).toBe(-250 + 120 + 8);
  await shot(page, 'cellule-agrandie');
  const seated = await places(board);
  expect(seated.Dessous).toEqual([-80, 56]);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  expect(await sizeOf(board)).toEqual([600, 360]);
  await board.redo();
  await expect.poll(() => places(board)).toEqual(seated);
  expect(await sizeOf(board)).toEqual([600, 416]);
});

test('un post-it plus ancien que le tableau passe devant lui, seul ou à plusieurs ; une seule annulation le rend', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('sticky', 'Un', 300, -250, 80, 80), item('sticky', 'Deux', 300, -100, 80, 80), item('sticky', 'Trois', 400, -100, 80, 80),
    tableOf(-500, -250, grid(3, 3))] }, view);
  const layers = async () => Object.fromEntries((await board.archive()).objects.filter(({ type }) => type === 'sticky').map(({ text, layer }) => [text, layer ?? 0]));
  // Le jaune du papier au centre du post-it, ou le blanc du tableau qui le cache.
  const paper = async point => { const [x, y] = await board.point(point); return page.evaluate(({ x, y }) => {
    const canvas = document.querySelector('canvas[data-testid="board-surface"], canvas'), box = canvas.getBoundingClientRect(), ratio = canvas.width / box.width;
    return [...canvas.getContext('2d').getImageData((x - box.x) * ratio, (y - box.y) * ratio, 1, 1).data].slice(0, 3);
  }, { x, y }); };
  const start = await places(board);
  await page.keyboard.press('Escape');
  await page.mouse.move(...await board.point({ x: 340, y: -210 }));
  await page.mouse.down();
  await page.mouse.move(...await board.point({ x: 0, y: -200 }), { steps: 5 });
  await page.mouse.move(...await board.point({ x: -400, y: -190 }), { steps: 5 });
  await shot(page, 'ancien-pendant');
  await expect.poll(async () => (await paper({ x: -430, y: -220 }))[2]).toBeLessThan(200);
  await page.mouse.up();
  await expect.poll(layers).toEqual({ Un: 1, Deux: 0, Trois: 0 });
  await shot(page, 'ancien-lache');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await paper({ x: -430, y: -220 }))[2]).toBeLessThan(200);
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await expect.poll(layers).toEqual({ Un: 0, Deux: 0, Trois: 0 });
  // Deux post-it choisis ensemble.
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point({ x: 340, y: -60 }));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await board.point({ x: 440, y: -60 }));
  await page.keyboard.up('Shift');
  await drag(page, board, { x: 340, y: -60 }, { x: -240, y: -60 });
  await expect.poll(layers).toEqual({ Un: 0, Deux: 1, Trois: 1 });
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await expect.poll(layers).toEqual({ Un: 0, Deux: 0, Trois: 0 });
  // Un autre geste glissé avant la réponse : chaque annulation ne défait que le sien, puis tout se rétablit.
  await drag(page, board, { x: 340, y: -60 }, { x: -240, y: -60 });
  await drag(page, board, { x: 340, y: -210 }, { x: 340, y: 190 });
  await expect.poll(layers).toEqual({ Un: 0, Deux: 1, Trois: 1 });
  await expect.poll(async () => (await places(board)).Un).not.toEqual(start.Un);
  const both = await places(board);
  await board.undo();
  await expect.poll(async () => (await places(board)).Un).toEqual(start.Un);
  expect((await places(board)).Deux).toEqual(both.Deux);
  expect(await layers()).toEqual({ Un: 0, Deux: 1, Trois: 1 });
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await expect.poll(layers).toEqual({ Un: 0, Deux: 0, Trois: 0 });
  await board.redo();
  await expect.poll(async () => (await places(board)).Deux).toEqual(both.Deux);
  await expect.poll(layers).toEqual({ Un: 0, Deux: 1, Trois: 1 });
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point({ x: 340, y: -60 }));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await board.point({ x: 440, y: -60 }));
  await page.keyboard.up('Shift');
  // Annulé aussitôt lâché, avant toute réponse : rien ne remonte après coup.
  await drag(page, board, { x: 340, y: -60 }, { x: -240, y: -60 });
  await page.keyboard.press('ControlOrMeta+z');
  // Le dépôt, le niveau et la cellule se défont l’un après l’autre : le temps dépend du réseau, le résultat non. Il doit ensuite tenir.
  await expect(async () => {
    for (const pause of [0, 1500]) {
      await page.waitForTimeout(pause);
      expect(await places(board)).toEqual(start);
      expect(await layers()).toEqual({ Un: 0, Deux: 0, Trois: 0 });
    }
  }).toPass({ timeout: 15000 });
});

test('un post-it s’ajoute dans la cellule choisie, par la barre, le clic droit ou Alt+double-clic', async ({ page }) => {
  const board = await areaBoard(page, { objects: [tableOf(-500, -250, grid(3, 3))] }, view);
  await page.keyboard.press('Escape');
  const notes = async () => (await board.archive()).objects.filter(({ type }) => type === 'sticky');
  const write = async text => { await page.keyboard.type(text); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); };
  await page.mouse.click(...await board.point({ x: -400, y: -190 }), { button: 'right' });
  await menuItem(page, 'Ajouter un post-it dans la cellule').click();
  await write('Menu');
  await expect.poll(async () => (await notes()).map(({ text }) => text)).toEqual(['Menu']);
  await expect.poll(async () => (await sizeOf(board))[1]).toBeGreaterThan(360);
  const { y, h } = await boxOf(board, 'Menu');
  expect([y, y + h]).toEqual([-242, -250 + h + 8]);
  await page.keyboard.down('Alt');
  await page.mouse.dblclick(...await board.point({ x: -200, y: -200 }));
  await page.keyboard.up('Alt');
  await write('Alt');
  await expect.poll(async () => (await notes()).map(({ text }) => text).sort()).toEqual(['Alt', 'Menu']);
  const alt = await boxOf(board, 'Alt');
  expect(alt.x).toBeGreaterThanOrEqual(-292);
  expect(alt.x + alt.w).toBeLessThanOrEqual(-108);
  // Par la barre, une fois la cellule choisie.
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point({ x: 0, y: -200 }));
  await page.mouse.click(...await board.point({ x: 0, y: -200 }));
  await page.getByRole('button', { name: 'Ajouter un post-it dans la cellule', exact: true }).click();
  await write('Barre');
  await expect.poll(async () => (await notes()).map(({ text }) => text).sort()).toEqual(['Alt', 'Barre', 'Menu']);
  expect((await boxOf(board, 'Barre')).x).toBeGreaterThan(-100);
  await shot(page, 'cellules-garnies');
});

test('aligner un tableau emporte son contenu', async ({ page }) => {
  const board = await areaBoard(page, { objects: [tableOf(-400, -200, grid(2, 2)), item('sticky', 'Idée', -380, -190, 80, 80), item('rect', 'Repère', -500, 150, 100, 60)] }, view);
  const start = await places(board);
  await page.mouse.click(...await board.point({ x: -100, y: -20 }));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await board.point({ x: -450, y: 180 }));
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Aligner la sélection', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Aligner à gauche', exact: true }).or(page.getByRole('button', { name: 'Aligner à gauche', exact: true })).click();
  await expect.poll(() => places(board)).toEqual({ ...start, Tableau: [-500, -200], Idée: [-480, -190] });
  await board.undo();
  await expect.poll(() => places(board)).toEqual(start);
});

test('à deux : un objet arrivé entre-temps se redemande, et une annulation refusée ne bloque pas les précédentes', async ({ page, request, baseURL }) => {
  const objects = filled().filter(({ text: name }) => name !== 'Fixe');
  const board = await areaBoard(page, { objects }, view);
  const guest = await board.guest(request, baseURL);
  await page.keyboard.press('Escape');
  await cellCommand(page, board, { x: -330, y: -180 }, 'Supprimer la ligne');
  const dialog = page.getByRole('dialog', { name: 'Supprimer cette ligne ?' });
  await expect(dialog).toBeVisible();
  await guest.change({ kind: 'create', object: item('sticky', 'Arrivé', -80, -240, 80, 80) });
  await expect.poll(async () => (await places(board)).Arrivé).toEqual([-80, -240]);
  await dialog.getByRole('button', { name: 'Ligne et son contenu' }).click();
  await expect(dialog).toBeVisible();
  expect((await places(board)).Haut).toEqual([-480, -240]);
  await dialog.getByRole('button', { name: 'Annuler' }).click();

  const start = await places(board);
  await drag(page, board, { x: -250, y: -60 }, { x: -230, y: -60 });
  await expect.poll(async () => (await places(board)).Milieu).toEqual([-260, -110]);
  await page.keyboard.press('Escape');
  await cellCommand(page, board, { x: -30, y: -30 }, 'Insérer une ligne au-dessous');
  await expect.poll(async () => (await places(board)).Bas[1]).toBeGreaterThan(10);
  const table = (await board.archive()).objects.find(({ type }) => type === 'table');
  await guest.change({ kind: 'update', objectId: table.id, patch: { text: table.text.replace('""', '"Relu"') }, expectedText: table.text });
  await expect.poll(async () => (await board.archive()).objects.find(({ type }) => type === 'table').text).toContain('Relu');
  await board.undo();
  await expect(page.getByRole('status').or(page.getByRole('alert')).filter({ hasText: /./ }).first()).toBeVisible();
  await board.undo();
  await expect.poll(async () => (await places(board)).Milieu).toEqual(start.Milieu);
  expect((await board.archive()).objects.find(({ type }) => type === 'table').text).toContain('Relu');
  guest.close();
});

test('un tableau posé sur un fond, supprimé seul puis rendu, reste entre le fond et ses objets', async ({ page }) => {
  const board = await areaBoard(page, { objects: [item('rect', 'Fond', -600, -300, 700, 500), tableOf(-500, -200, grid(2, 2)), item('sticky', 'Idée', -480, -190, 80, 80)] }, view);
  await page.keyboard.press('Escape');
  await page.mouse.click(...await board.point({ x: -200, y: -10 }));
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Tableau seul' }).click();
  await expect.poll(async () => Object.keys(await places(board)).sort()).toEqual(['Fond', 'Idée']);
  await board.undo();
  const order = async () => (await board.archive()).objects.map((object, index) => [object.type, object.layer ?? 0, index]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([type]) => type);
  await expect.poll(order).toEqual(['rect', 'table', 'sticky']);
  await shot(page, 'fond');
});

test.describe('sur téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('la commande de cellule et la fenêtre de suppression tiennent dans l’écran', async ({ page }) => {
    const board = await areaBoard(page, { objects: [tableOf(-150, -200, grid(2, 1)), item('sticky', 'Idée', -90, -190, 100, 100)] }, view);
    await page.keyboard.press('Escape');
    await page.mouse.click(...await board.point({ x: -50, y: -20 }));
    await page.mouse.click(...await board.point({ x: -50, y: -20 }));
    const add = page.getByRole('button', { name: 'Ajouter un post-it dans la cellule', exact: true });
    await add.scrollIntoViewIfNeeded();
    await shot(page, 'telephone-barre');
    await add.click();
    await page.keyboard.type('Second');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await board.contents()).map(([name]) => name).sort()).toEqual(['Idée', 'Second', 'Tableau']);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.mouse.click(...await board.point({ x: 40, y: -190 }));
    await page.keyboard.press('Delete');
    const dialog = page.getByRole('dialog', { name: 'Supprimer ce tableau ?' });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await shot(page, 'telephone-fenetre');
  });
});
