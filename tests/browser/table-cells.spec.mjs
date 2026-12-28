import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { droppedCommand, openAtStartView, redoReady, registerByApiWithLegacyCanvasLayout as registerByApi, slowReceipts, undoReady } from './support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });

const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
const grid = [['Nom', 'Statut', 'Responsable'], ['Accueil', 'En cours', ''], ['Paiement', '', '']];

async function start(page, fields = {}) {
  await registerByApi(page, 'Camille');
  const object = { id: randomUUID(), type: 'table', x: -240, y: -90, w: 480, h: 180, text: text(grid), ...fields };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableaux', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  await openAtStartView(page, board.id);
  const all = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  const read = async () => (await all()).find(entry => entry.id === object.id);
  return {
    id: object.id, read, all,
    rows: async () => JSON.parse((await read()).text.split('\n').slice(1).join('\n')),
    at: async (row, column, offset = [20, 0]) => {
      const box = await page.getByTestId('board-canvas').boundingBox();
      return [box.x + box.width / 2 - 240 + 160 * column + 80 + offset[0], box.y + box.height / 2 - 90 + 60 * row + 30 + offset[1]];
    },
  };
}

const field = page => page.getByTestId('table-cell-editor');

test('un double-clic écrit dans la cellule, Tab et les flèches passent à la suivante', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(1, 1));
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAccessibleName('Cellule B2');
  await page.keyboard.type(' depuis lundi');
  await page.keyboard.press('Tab');
  await expect(field(page)).toHaveAccessibleName('Cellule C2');
  await page.keyboard.type('Zoé');
  await page.keyboard.press('ArrowDown');
  await expect(field(page)).toHaveAccessibleName('Cellule C3');
  await page.keyboard.type('Malik');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await expect.poll(table.rows).toEqual([grid[0], ['Accueil', 'En cours depuis lundi', 'Zoé'], ['Paiement', '', 'Malik']]);
  // Échap rend la main au tableau : Ctrl+Z annule la dernière cellule écrite.
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table.rows())[2][2]).toBe('');
  await redoReady(page);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await table.rows())[2][2]).toBe('Malik');
  // Suppr dans une cellule n’efface jamais le tableau.
  await page.mouse.dblclick(...await table.at(2, 0));
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.mouse.click(...await table.at(0, 0, [-10, -400 + 170]));
  await expect.poll(async () => (await table.rows())[2][0]).toBe('');
});

test('un double-clic garde la frappe dans la cellule, sans déclencher de raccourci', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(1, 2));
  await expect(field(page)).toHaveAccessibleName('Cellule C2');
  await expect(field(page)).toBeFocused();
  // « N », « O » et « T » choisissent un outil quand le canevas a le focus.
  await page.keyboard.type('NOTE');
  await expect(field(page)).toHaveValue('NOTE');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][2]).toBe('NOTE');
});

test('le bord choisit le tableau, et un glisser depuis une cellule le déplace', async ({ page }) => {
  const table = await start(page);
  await page.mouse.click(...await table.at(1, 0, [-78, 0]));
  await expect(page.getByRole('button', { name: 'Couleur des bordures' })).toBeVisible();
  await expect(field(page)).toHaveCount(0);
  await page.mouse.move(...await table.at(1, 1));
  await page.mouse.down();
  await page.mouse.move(...await table.at(1, 1, [20, 100]), { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await table.read()).y).toBe(10);
  await expect(field(page)).toHaveCount(0);
});

test('Maj étend le choix : fond, fusion, défusion et retour en arrière', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(1, 0));
  await page.keyboard.down('Shift');
  await page.mouse.click(...await table.at(1, 1));
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Fusionner les cellules' }).click();
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Accueil\nEn cours', '', '']);
  await expect.poll(async () => (await table.read()).points).toEqual([{ x: 100, y: -102 }]);
  // La toute première fusion s’annule entière : les textes et les cellules reviennent ensemble.
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table.read()).points).toEqual([]);
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Accueil', 'En cours', '']);
  await redoReady(page);
  await page.keyboard.press('Control+y');
  await expect.poll(async () => (await table.read()).points).toEqual([{ x: 100, y: -102 }]);
  await page.mouse.dblclick(...await table.at(1, 0));
  await page.getByRole('button', { name: 'Couleur de fond' }).click();
  await page.getByRole('radio', { name: 'Ligne' }).click();
  await page.getByRole('button', { name: 'Appliquer la couleur Jaune', exact: true }).click();
  await expect.poll(async () => (await table.read()).points.length).toBe(4);
  await page.getByRole('button', { name: 'Défusionner les cellules' }).click();
  await expect.poll(async () => (await table.read()).points.filter(point => point.y < 0).length).toBe(0);
  await page.keyboard.press('Escape');
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await table.read()).points.filter(point => point.y < 0).length).toBe(1);
});

test('un texte en cours part avant la commande de la barre', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(2, 1));
  await page.keyboard.type('Bientôt');
  await page.getByRole('button', { name: 'Lignes et colonnes' }).click();
  await page.getByRole('menuitem', { name: 'Insérer une ligne au-dessus' }).click();
  await expect.poll(async () => (await table.rows()).slice(2)).toEqual([['', '', ''], ['Paiement', 'Bientôt', '']]);
});

test('la barre ajoute et retire des lignes et des colonnes, les fonds suivent', async ({ page }) => {
  // Le fond rouge de A3 doit rester avec « Paiement ».
  const table = await start(page, { points: [{ x: 200 * 256 + 255, y: 0xff0000 }] });
  await page.mouse.dblclick(...await table.at(1, 0));
  await page.getByRole('button', { name: 'Lignes et colonnes' }).click();
  await page.getByRole('menuitem', { name: 'Insérer une ligne au-dessous' }).click();
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Accueil', '', 'Paiement']);
  await expect.poll(async () => (await table.read()).points).toEqual([{ x: 300 * 256 + 255, y: 0xff0000 }]);
  await page.mouse.dblclick(...await table.at(0, 1, [20, -10]));
  await page.getByRole('button', { name: 'Lignes et colonnes' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer la colonne' }).click();
  await expect.poll(async () => (await table.rows())[0]).toEqual(['Nom', 'Responsable']);
});

test.describe('pendant une réponse lente', () => {
  const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const command = (page, name) => bar(page).getByRole('button', { name, exact: true });
  async function paint(page, control, color, scope) {
    await command(page, control).click();
    if (scope) await bar(page).getByRole('radio', { name: scope, exact: true }).click();
    const palette = bar(page).getByRole('group', { name: 'Palette', exact: true });
    await palette.getByRole('button', { name: `Appliquer la couleur ${color}`, exact: true }).click();
    await expect(palette).toHaveCount(0);
  }
  async function structure(page, name) {
    await command(page, 'Lignes et colonnes').click();
    await bar(page).getByRole('menuitem', { name, exact: true }).click();
  }
  /** Un premier réglage part, sa réponse reste retenue : les suivants attendent. */
  async function busy(page, receipts, table) {
    receipts.hold();
    await paint(page, 'Couleur des bordures', 'Menthe');
    await expect.poll(async () => (await table.read()).stroke).toBe('#bde9e1');
  }

  test('une commande retenue ne passe jamais à la cellule choisie ensuite', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const table = await start(page);
    await page.mouse.dblclick(...await table.at(1, 0));
    await expect(field(page)).toHaveAccessibleName('Cellule A2');
    await busy(page, receipts, table);
    await structure(page, 'Supprimer la ligne');
    await expect(bar(page)).toHaveAttribute('aria-busy', 'true');
    await expect(droppedCommand(page)).toHaveCount(0);
    await page.mouse.dblclick(...await table.at(2, 0));
    await expect(field(page)).toHaveAccessibleName('Cellule A3');
    await expect(droppedCommand(page)).toBeVisible();
    receipts.resume();
    // La commande suivante part seule : aucune ligne n’a disparu avant elle.
    await structure(page, 'Insérer une ligne au-dessous');
    await expect.poll(table.rows).toEqual([...grid, ['', '', '']]);
  });

  test('deux lignes demandées de suite sont ajoutées toutes les deux', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const table = await start(page);
    await page.mouse.click(...await table.at(1, 0, [-78, 0]));
    await expect(command(page, 'Couleur des bordures')).toBeVisible();
    await expect(field(page)).toHaveCount(0);
    await busy(page, receipts, table);
    await structure(page, 'Ajouter une ligne');
    await structure(page, 'Ajouter une ligne');
    await expect(bar(page)).toHaveAttribute('aria-busy', 'true');
    receipts.resume();
    await expect.poll(table.rows).toEqual([...grid, ['', '', ''], ['', '', '']]);
    await expect(bar(page)).not.toHaveAttribute('aria-busy');
    await expect(droppedCommand(page)).toHaveCount(0);
  });

  test('une ligne insérée referme la cellule : la seconde demande est annoncée, pas oubliée', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const table = await start(page);
    await page.mouse.dblclick(...await table.at(1, 0));
    await expect(field(page)).toHaveAccessibleName('Cellule A2');
    await busy(page, receipts, table);
    await structure(page, 'Insérer une ligne au-dessous');
    await structure(page, 'Insérer une ligne au-dessous');
    receipts.resume();
    await expect(droppedCommand(page)).toBeVisible();
    await expect.poll(table.rows).toEqual([grid[0], grid[1], ['', '', ''], grid[2]]);
    await structure(page, 'Ajouter une ligne');
    await expect.poll(table.rows).toEqual([grid[0], grid[1], ['', '', ''], grid[2], ['', '', '']]);
  });

  test('un fond retenu garde la portée choisie avec lui', async ({ page }) => {
    const receipts = await slowReceipts(page);
    const table = await start(page);
    await page.mouse.dblclick(...await table.at(1, 0));
    await expect(field(page)).toHaveAccessibleName('Cellule A2');
    await busy(page, receipts, table);
    await paint(page, 'Couleur de fond', 'Menthe', 'Ligne');
    await paint(page, 'Couleur de fond', 'Bleu', 'Cellules');
    receipts.resume();
    const fills = async () => Object.fromEntries(((await table.read()).points ?? []).map(({ x, y }) => [Math.floor(x / 256), y.toString(16)]));
    await expect.poll(fills).toEqual({ 100: 'cbdcfa', 101: 'bde9e1', 102: 'bde9e1' });
    await expect(droppedCommand(page)).toHaveCount(0);
  });
});

/** Colonnes texte, date et texte : une date invalide est refusée. */
async function typeDates(page, id) {
  await page.evaluate(async id => {
    const board = new URL(location.href).searchParams.get('board');
    const state = await (await fetch(`/api/boards/${board}/table-fields/${id}`)).json();
    const { objects } = await (await fetch(`/api/boards/${board}`)).json();
    const { text } = objects.find(object => object.id === id);
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${board}/live`);
    await new Promise((resolve, reject) => {
      socket.addEventListener('message', ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op: { id: crypto.randomUUID(), kind: 'update', objectId: id,
          patch: { text, tableFields: ['text', 'date', 'text'].map(kind => ({ id: crypto.randomUUID(), kind })) }, expectedText: text, expectedTableFields: state } }));
        else if (message.type === 'error') reject(new Error(message.code));
        else if (message.type === 'op' || message.type === 'ops') resolve();
      });
    });
    socket.close();
  }, id);
}

test('une colonne de dates garde sa règle pendant la saisie en place', async ({ page }) => {
  const table = await start(page, { text: text([['Nom', 'Échéance', 'Note'], ['Accueil', '2026-12-24', ''], ['Paiement', '', '']]) });
  await typeDates(page, table.id);
  await page.mouse.dblclick(...await table.at(2, 1));
  await page.keyboard.type('bientôt');
  await page.keyboard.press('Tab');
  // Le texte refusé revient dans sa cellule au lieu de disparaître.
  await expect(field(page)).toHaveAccessibleName('Cellule B3');
  await expect(field(page)).toHaveValue('bientôt');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('2027-01-08');
  await page.keyboard.press('Tab');
  await page.keyboard.type('à confirmer');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[2]).toEqual(['Paiement', '2027-01-08', 'à confirmer']);
  await page.mouse.dblclick(...await table.at(1, 1));
  await page.keyboard.press('Control+a');
  await page.keyboard.type('demain');
  await page.keyboard.press('Tab');
  await expect(field(page)).toHaveValue('demain');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await expect.poll(async () => (await table.rows())[1][1]).toBe('2026-12-24');
});

test('un texte refusé tardivement revient, sans effacer ce qui s’écrit ailleurs', async ({ page }) => {
  const table = await start(page, { text: text([['Nom', 'Échéance', 'Note'], ['Accueil', '2026-12-24', ''], ['Paiement', '', '']]) });
  await typeDates(page, table.id);
  // Les règles de colonnes arrivent après le changement de cellule : le refus croise un autre rendu.
  let release;
  const open = new Promise(resolve => { release = resolve; });
  await page.route('**/table-fields/**', async route => { await open; await route.continue(); });
  await page.mouse.dblclick(...await table.at(2, 1));
  await page.keyboard.type('bientôt');
  await page.keyboard.press('Tab');
  await expect(field(page)).toHaveAccessibleName('Cellule C3');
  await page.keyboard.type('à confirmer');
  release();
  await expect(field(page)).toHaveAccessibleName('Cellule B3');
  await expect(field(page)).toHaveValue('bientôt');
  // Un aller-retour vers une autre fenêtre ne perd pas le texte.
  await field(page).evaluate(input => input.blur());
  await field(page).evaluate(input => input.focus());
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(field(page)).toHaveValue('bientôt');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[2]).toEqual(['Paiement', '', 'à confirmer']);
});

test('un texte refusé suit sa ligne quand une autre personne en insère une au-dessus', async ({ page, context }) => {
  const table = await start(page, { text: text([['Nom', 'Échéance', 'Note'], ['Accueil', '2026-12-24', ''], ['Paiement', '2026-12-31', '']]) });
  await typeDates(page, table.id);
  const peer = await context.newPage();
  await openAtStartView(peer, new URL(page.url()).searchParams.get('board'));
  // Le refus vient du serveur : la réponse attend que la ligne soit arrivée.
  let release;
  const open = new Promise(resolve => { release = resolve; });
  await page.route('**/table-fields/**', async route => { await open; await route.continue(); });
  await page.mouse.dblclick(...await table.at(2, 1));
  await page.keyboard.press('Control+a');
  await page.keyboard.type('bientôt');
  await page.keyboard.press('Tab');
  await peer.mouse.dblclick(...await table.at(1, 0));
  await peer.getByRole('button', { name: 'Lignes et colonnes' }).click();
  await peer.getByRole('menuitem', { name: 'Insérer une ligne au-dessous' }).click();
  await expect.poll(async () => (await table.rows()).map(row => row[0])).toEqual(['Nom', 'Accueil', '', 'Paiement']);
  release();
  await expect(field(page)).toHaveAccessibleName('Cellule B4');
  await expect(field(page)).toHaveValue('bientôt');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows()).map(row => row[1])).toEqual(['Échéance', '2026-12-24', '', '2026-12-31']);
});

test('un clic choisit le tableau, le suivant une cellule, un troisième l’ouvre', async ({ page }) => {
  const table = await start(page);
  await page.mouse.click(...await table.at(1, 1));
  await expect(page.getByRole('button', { name: 'Lignes et colonnes' })).toBeVisible();
  await expect(field(page)).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.mouse.click(...await table.at(1, 1));
  await expect(field(page)).toHaveAccessibleName('Cellule B2');
  await expect(field(page)).toHaveAttribute('data-several');
  // Les flèches changent de cellule ; la première lettre remplace le texte, Suppr l’efface.
  await page.keyboard.press('ArrowLeft');
  await expect(field(page)).toHaveAccessibleName('Cellule A2');
  await page.keyboard.type('Porte');
  await expect(field(page)).not.toHaveAttribute('data-several');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Porte', 'En cours', '']);
  await page.mouse.click(...await table.at(1, 1));
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Porte', '', '']);
  await page.waitForTimeout(600);
  await page.mouse.click(...await table.at(1, 1));
  await expect(field(page)).not.toHaveAttribute('data-several');
  await page.keyboard.type('ouvert');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1]).toEqual(['Porte', 'ouvert', '']);
});

test('Ctrl+clic ajoute des cellules, Suppr les vide toutes', async ({ page }) => {
  const table = await start(page);
  await page.mouse.click(...await table.at(0, 0));
  await page.keyboard.down('Control');
  await page.mouse.click(...await table.at(0, 0));
  await page.mouse.click(...await table.at(1, 1));
  await page.mouse.click(...await table.at(2, 0));
  await page.keyboard.up('Control');
  await expect(page.locator('.table-cells__outline')).toHaveCount(3);
  await page.keyboard.press('Delete');
  await expect.poll(table.rows).toEqual([['', 'Statut', 'Responsable'], ['Accueil', '', ''], ['', '', '']]);
});

test('Ctrl+D double le tableau quand une cellule est ouverte, après avoir enregistré son texte', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(2, 1));
  await page.keyboard.type('Bientôt');
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await table.all()).map(({ text: value }) => value.includes('Bientôt'))).toEqual([true, true]);
});

test('dans une cellule où rien n’est écrit, « Rétablir » au clavier refait la dernière étape, comme « Annuler » la défait', async ({ page }) => {
  const table = await start(page);
  await page.mouse.dblclick(...await table.at(1, 2));
  await page.keyboard.type('Zoé');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][2]).toBe('Zoé');
  for (const keys of ['Control+Shift+z', 'Control+y']) {
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await table.rows())[1][2]).toBe('');
    await redoReady(page);
    await page.mouse.dblclick(...await table.at(2, 1));
    await expect(field(page)).toBeFocused();
    await page.keyboard.press(keys);
    await expect.poll(async () => (await table.rows())[1][2]).toBe('Zoé');
  }
});
