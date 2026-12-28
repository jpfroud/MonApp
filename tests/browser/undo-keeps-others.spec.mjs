// Annuler et rétablir ne touchent que ce que l’on a fait soi-même : ce qu’une autre personne a changé depuis reste, et la page le dit.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { everythingConfirmed } from './slow-support.mjs';
import { grantByApi, openAtStartView, redoReady, registerByApi, showBoardOptionsGroup, showObjectProperties, slowReceipts, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const note = (x, fields) => ({ id: randomUUID(), type: 'sticky', x, y: -80, w: 160, h: 160, text: 'Note', color: '#fff1a5', ...fields });
const said = page => page.getByText(/Une autre personne a (?:changé cet objet depuis|verrouillé cet objet)/u);

async function pair({ page, browser, baseURL }, objects) {
  await registerByApi(page, 'Anne Annule');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'À deux', objects } })).json();
  const context = await browser.newContext({ baseURL });
  const bruno = await context.newPage();
  await grantByApi(page, board.id, await registerByApi(bruno, 'Bruno Écrit'), 'editor');
  await openAtStartView(page, board.id);
  await bruno.goto('/');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  /** Bruno écrit, et la page d’Anne l’a reçu. */
  const write = async body => {
    await writeAs(bruno, board.id, body);
    await page.waitForTimeout(300);
  };
  return { read, write, at: (x, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y], close: () => context.close(),
    undo: async () => { await undoReady(page); await page.keyboard.press('Control+z'); }, redo: async () => { await redoReady(page); await page.keyboard.press('Control+Shift+z'); } };
}

for (const [name, make] of [
  ['dupliqué', async (page, f) => { await page.mouse.click(...f.at(-300)); await page.keyboard.press('Control+d'); }],
  ['copié et collé', async (page, f) => { await page.mouse.click(...f.at(-300)); await page.keyboard.press('Control+c'); await page.mouse.move(...f.at(300, 200)); await page.keyboard.press('Control+v'); }],
  ['tiré avec Alt', async (page, f) => {
    await page.keyboard.down('Alt'); await page.mouse.move(...f.at(-300)); await page.mouse.down(); await page.mouse.move(...f.at(200, 100), { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Alt');
  }],
]) test(`un post-it ${name}, puis écrit par quelqu’un d’autre, ne disparaît pas quand on annule`, async ({ page, browser, baseURL }) => {
  const first = note(-380);
  const f = await pair({ page, browser, baseURL }, [first]);
  try {
    await make(page, f);
    await expect.poll(async () => (await f.read()).length).toBe(2);
    const copy = (await f.read()).find(({ id }) => id !== first.id);
    await f.write({ kind: 'update', objectId: copy.id, patch: { text: 'Écrit par Bruno' }, expectedText: 'Note' });
    await f.undo();
    await expect(said(page)).toBeVisible();
    await page.waitForTimeout(400);
    expect((await f.read()).map(({ text }) => text).sort()).toEqual(['Note', 'Écrit par Bruno'].sort());
  } finally { await f.close(); }
});

test('annuler un déplacement ne reprend pas l’objet qu’une autre personne a déplacé ou verrouillé depuis', async ({ page, browser, baseURL }) => {
  const [moved, locked] = [note(-380), note(100)];
  const f = await pair({ page, browser, baseURL }, [moved, locked]);
  const place = async id => { const { x, y } = (await f.read()).find(object => object.id === id); return [Math.round(x), Math.round(y)]; };
  try {
    for (const [target, change, kept] of [[moved, { x: -100, y: 200 }, [-100, 200]], [locked, { locked: true }]]) {
      const from = target.x + 80;
      await page.mouse.move(...f.at(from));
      await page.mouse.down();
      await page.mouse.move(...f.at(from + 60, 80), { steps: 5 });
      await page.mouse.up();
      await expect.poll(() => place(target.id)).not.toEqual([target.x, target.y]);
      const dropped = await place(target.id);
      await f.write({ kind: 'update', objectId: target.id, patch: change });
      await f.undo();
      await expect(said(page)).toBeVisible();
      await page.waitForTimeout(300);
      expect(await place(target.id)).toEqual(kept ?? dropped);
      await page.keyboard.press('Escape');
      await expect(said(page)).toHaveCount(0, { timeout: 10_000 });
    }
    // Déverrouillé, l’objet peut reprendre sa place.
    await f.write({ kind: 'update', objectId: locked.id, patch: { locked: false } });
    await f.undo();
    await expect.poll(() => place(locked.id)).toEqual([locked.x, locked.y]);
  } finally { await f.close(); }
});

test('ce qu’une autre personne change ailleurs, ou sur un autre réglage, n’empêche pas d’annuler ni de rétablir', async ({ page, browser, baseURL }) => {
  const [mine, other] = [note(-380), note(100)];
  const f = await pair({ page, browser, baseURL }, [mine, other]);
  const place = async () => { const { x, y } = (await f.read()).find(({ id }) => id === mine.id); return [Math.round(x), Math.round(y)]; };
  try {
    await page.mouse.move(...f.at(-300));
    await page.mouse.down();
    await page.mouse.move(...f.at(-240, 80), { steps: 5 });
    await page.mouse.up();
    await expect.poll(place).not.toEqual([mine.x, mine.y]);
    const dropped = await place();
    await f.write({ kind: 'update', objectId: other.id, patch: { x: 300 } });
    await f.write({ kind: 'update', objectId: mine.id, patch: { text: 'Complétée' }, expectedText: 'Note' });
    await f.undo();
    await expect.poll(place).toEqual([mine.x, mine.y]);
    await f.redo();
    await expect.poll(place).toEqual(dropped);
    expect((await f.read()).find(({ id }) => id === mine.id).text).toBe('Complétée');
    await expect(said(page)).toHaveCount(0);
  } finally { await f.close(); }
});

test('une suppression annulée, puis complétée par quelqu’un d’autre, ne se rétablit plus', async ({ page, browser, baseURL }) => {
  const target = note(-380);
  const f = await pair({ page, browser, baseURL }, [target]);
  const texts = async () => (await f.read()).map(({ text }) => text);
  try {
    await page.mouse.click(...f.at(-300));
    await page.keyboard.press('Delete');
    await expect.poll(texts).toEqual([]);
    await f.undo();
    await expect.poll(texts).toEqual(['Note']);
    await f.write({ kind: 'update', objectId: target.id, patch: { text: 'Repris par Bruno' }, expectedText: 'Note' });
    await f.redo();
    await expect(said(page)).toBeVisible();
    await page.waitForTimeout(300);
    expect(await texts()).toEqual(['Repris par Bruno']);
  } finally { await f.close(); }
});

test('annuler une création garde l’objet si une autre personne n’en a changé que la mise en forme', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, []);
  const context = await browser.newContext({ baseURL, viewport: { width: 1300, height: 840 } });
  try {
    await page.mouse.dblclick(...f.at(0));
    await expect.poll(async () => (await f.read()).length).toBe(1);
    await page.keyboard.type('Titre');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await f.read())[0].text).toBe('Titre');
    const { board } = await (await page.request.get(`/api/boards/${new URL(page.url()).searchParams.get('board')}`)).json();
    const third = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(third, 'Chloé Gras'), 'editor');
    await openAtStartView(third, board.id, undefined, page);
    await third.mouse.dblclick(...f.at(0));
    await third.keyboard.press('Control+a');
    await third.keyboard.press('Control+b');
    await third.keyboard.press('Escape');
    await page.waitForTimeout(1500);
    await f.undo();
    await page.waitForTimeout(600);
    await f.undo().catch(() => {});
    await page.waitForTimeout(600);
    expect((await f.read()).map(({ text }) => text)).toEqual(['Titre']);
  } finally { await context.close(); await f.close(); }
});

for (const [name, change, kept, unanswered] of [
  ['verrouillé', { locked: true }, 'verrouillé cet objet'],
  ['agrandi', { w: 240, h: 240 }, 'changé cet objet'],
  // Le serveur l’avait, mais la page n’a jamais reçu sa réponse : elle ne connaît l’objet que par ce qu’elle montre.
  ['dont l’enregistrement est resté sans réponse, agrandi', { w: 240, h: 240 }, 'changé cet objet', true],
]) test(`un post-it ${name} par quelqu’un d’autre pendant ma coupure le reste quand j’annule`, async ({ page, browser, baseURL }) => {
  const live = await slowReceipts(page);
  const first = note(-380);
  const f = await pair({ page, browser, baseURL }, [first]);
  try {
    const from = first.x + 80;
    if (change.locked) {
      await page.mouse.move(...f.at(from)); await page.mouse.down(); await page.mouse.move(...f.at(from + 60, 80), { steps: 5 }); await page.mouse.up();
      await expect.poll(async () => (await f.read())[0].x).not.toBe(first.x);
    } else {
      await page.mouse.click(...f.at(from));
      if (unanswered) live.hold();
      await page.keyboard.press('Control+d');
      await expect.poll(async () => (await f.read()).length).toBe(2);
      // Sans quoi la réponse peut se perdre dans la coupure : c’est l’autre essai.
      if (!unanswered) await everythingConfirmed(page);
    }
    const target = (await f.read()).at(-1);
    await live.down();
    // La page doit avoir vu la coupure : sinon « En direct », plus bas, serait encore celui d’avant.
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await f.write({ kind: 'update', objectId: target.id, patch: change });
    if (unanswered) live.resume();
    live.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    const before = await f.read();
    await f.undo();
    await expect(page.getByText(kept, { exact: false }).first()).toBeVisible();
    await page.waitForTimeout(400);
    expect(await f.read()).toEqual(before);
  } finally { await f.close(); }
});

test('droit d’écrire retiré pendant une coupure : la page dit que les traits sont perdus', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Propriétaire');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Droit', objects: [note(-380)] } })).json();
  const context = await browser.newContext({ baseURL });
  try {
    const bruno = await context.newPage();
    const live = await slowReceipts(bruno);
    const email = await registerByApi(bruno, 'Bruno Dessine');
    await grantByApi(page, board.id, email, 'editor');
    await openAtStartView(bruno, board.id, undefined, page);
    await live.down();
    const box = await bruno.getByTestId('board-canvas').boundingBox();
    await bruno.keyboard.press('p');
    await bruno.mouse.move(box.x + 700, box.y + 300); await bruno.mouse.down(); await bruno.mouse.move(box.x + 820, box.y + 380, { steps: 8 }); await bruno.mouse.up();
    await undoReady(bruno);
    await grantByApi(page, board.id, email, 'viewer');
    live.up();
    await expect(bruno.getByText('Certaines modifications n’ont pas été enregistrées', { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  } finally { await context.close(); }
});

const pasteText = (page, text) => page.getByTestId('board-canvas').evaluate((canvas, text) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  // Firefox vide le presse-papiers d’un collage construit par la page.
  canvas.dispatchEvent(Object.defineProperty(new ClipboardEvent('paste', { bubbles: true, cancelable: true }), 'clipboardData', { value: clipboardData }));
}, text);
// Un objet neuf, ou plusieurs d’un coup : tout ce qui se crée passe par la même garde.
for (const [name, make, rewrite = () => 'Écrit par Bruno'] of [
  ['un texte collé', page => pasteText(page, 'Collé par Anne')],
  ['une liste collée en plusieurs post-it', async page => { await pasteText(page, 'Un\nDeux\nTrois'); await page.getByRole('button', { name: /post-it/iu }).filter({ hasText: /^Coller/u }).first().click(); }],
  ['un post-it coupé puis collé', async (page, f) => {
    await page.mouse.click(...f.at(-300)); await page.keyboard.press('Control+x');
    await expect.poll(async () => (await f.read()).length).toBe(0);
    await page.mouse.move(...f.at(200, 100)); await page.keyboard.press('Control+v');
  }],
  ['cent post-it ajoutés en série', async (page, f) => {
    await page.keyboard.press('n');
    await page.getByRole('button', { name: 'Ajouter des post-it en série', exact: true }).click();
    const batch = page.getByRole('dialog', { name: 'Ajouter des post-it en série', exact: true });
    await batch.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill(Array.from({ length: 100 }, (_, at) => `Idée ${at + 1}`).join('\n'));
    await batch.getByRole('button', { name: /^Créer les/u }).click();
    await expect.poll(async () => (await f.read()).length, { timeout: 20_000 }).toBe(101);
  }],
  ['un CSV importé', async (page, f) => {
    await showBoardOptionsGroup(page, 'Insérer et importer');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importer un CSV', exact: true }).click()]);
    await picker.setFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from('Nom;État\r\nAna;Prêt\r\n') });
    await expect.poll(async () => (await f.read()).length).toBe(2);
  }, text => text.replace('Ana', 'Écrit par Bruno')],
  ['une carte mentale', async (page, f) => {
    await page.getByRole('button', { name: 'Carte mentale', exact: true }).click();
    await page.mouse.click(...f.at(200, 100));
    await expect.poll(async () => (await f.read()).length).toBe(2);
    await page.keyboard.press('Escape');
  }],
  ['un connecteur', async (page, f) => {
    await page.getByTestId('board-canvas').press('l');
    await page.mouse.move(...f.at(100, 150)); await page.mouse.down(); await page.mouse.move(...f.at(320, 220), { steps: 6 }); await page.mouse.up();
    await expect.poll(async () => (await f.read()).length).toBe(2);
    await page.keyboard.press('Escape');
  }],
]) test(`${name}, puis changé par quelqu’un d’autre : annuler laisse son travail`, async ({ page, browser, baseURL }) => {
  const first = note(-380);
  const f = await pair({ page, browser, baseURL }, [first]);
  try {
    await make(page, f);
    const made = async () => (await f.read()).filter(({ id, x }) => id !== first.id || x !== first.x);
    await expect.poll(async () => (await made()).length).toBeGreaterThan(0);
    await page.waitForTimeout(400);
    const target = (await made())[0];
    const text = rewrite(target.text);
    expect(text).not.toBe(target.text);
    await f.write({ kind: 'update', objectId: target.id, patch: { text }, expectedText: target.text ?? null });
    await f.undo();
    await page.waitForTimeout(700);
    expect((await f.read()).find(({ id }) => id === target.id)?.text).toBe(text);
  } finally { await f.close(); }
});

test('une image remplacée par moi, puis par quelqu’un d’autre : annuler garde la sienne', async ({ page, browser, baseURL }) => {
  const png = data => `data:image/png;base64,${data}`;
  const [first, theirs] = ['iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='].map(png);
  const mine = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
  const image = { id: randomUUID(), type: 'image', x: -380, y: -80, w: 160, h: 160, url: first };
  const f = await pair({ page, browser, baseURL }, [image]);
  const url = async () => (await f.read())[0].url;
  try {
    await page.mouse.click(...f.at(-300));
    const properties = await showObjectProperties(page);
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), properties.getByRole('button', { name: 'Remplacer l’image', exact: true }).click()]);
    await picker.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(mine, 'base64') });
    await expect.poll(url).not.toBe(first);
    await f.write({ kind: 'update', objectId: image.id, patch: { url: theirs } });
    expect(await url()).toBe(theirs);
    await undoReady(page);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await page.waitForTimeout(700);
    expect(await url()).toBe(theirs);
  } finally { await f.close(); }
});

test('un nœud de carte mentale décalé quand quelqu’un en ajoute un autre : annuler son ajout le retire', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, []);
  try {
    await page.getByRole('button', { name: 'Carte mentale', exact: true }).click();
    await page.mouse.click(...f.at(-200, 0));
    await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
    await page.keyboard.type('Sujet');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('canvas-text-editor')).toHaveValue('');
    await page.keyboard.press('Escape');
    const child = async () => (await f.read()).find(({ mindMapParentId }) => mindMapParentId);
    await expect.poll(child).toBeTruthy();
    const { id, x, y } = await child();
    await f.write({ kind: 'update', objectId: id, patch: { x, y: y + 60 } });
    await f.undo();
    await expect.poll(child).toBeUndefined();
    expect((await f.read()).map(({ text }) => text)).toEqual(['Sujet']);
  } finally { await f.close(); }
});

test('une branche accrochée par quelqu’un d’autre retient le nœud dont on annule l’ajout', async ({ page, browser, baseURL }) => {
  const root = { ...note(-300), type: 'rect', w: 160, h: 60, text: 'Racine', mindMapParentId: null };
  const f = await pair({ page, browser, baseURL }, [root]);
  try {
    await page.mouse.click(...f.at(-220, -50));
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await f.read()).length).toBe(2);
    await page.keyboard.press('Escape');
    const mine = (await f.read()).find(({ id }) => id !== root.id);
    await f.write({ kind: 'create', object: { ...root, id: randomUUID(), x: 300, text: 'Sous Bruno', mindMapParentId: mine.id } });
    await f.undo();
    await expect(said(page)).toBeVisible();
    expect((await f.read()).length).toBe(3);
  } finally { await f.close(); }
});

for (const [name, change] of [['déplacé', id => ({ kind: 'update', objectId: id, patch: { y: 200 } })], ['supprimé', id => ({ kind: 'delete', objectId: id })]]) {
  test(`la couleur d’un lot s’annule quand quelqu’un a ${name} un des post-it`, async ({ page, browser, baseURL }) => {
    const notes = [-480, -200, 80].map(x => note(x));
    const f = await pair({ page, browser, baseURL }, notes);
    const grey = async () => (await f.read()).filter(({ fill }) => fill === '#c9d3e1').length;
    try {
      await page.mouse.click(...f.at(-400));
      await page.keyboard.press('Control+a');
      await page.getByRole('button', { name: 'Couleur du post-it', exact: true }).or(page.getByRole('button', { name: 'Couleur des post-it', exact: true })).first().click();
      await page.getByRole('button', { name: 'Appliquer la couleur Gris', exact: true }).click();
      await expect.poll(grey).toBe(3);
      await f.write(change(notes[1].id));
      await f.undo();
      await expect.poll(grey).toBe(0);
    } finally { await f.close(); }
  });
}

test('un nœud de carte mentale que quelqu’un a rangé depuis reste où il est quand on annule son déplacement', async ({ page, browser, baseURL }) => {
  const root = { ...note(-400), type: 'rect', w: 160, h: 60, text: 'Racine', mindMapParentId: null };
  const branch = { ...root, id: randomUUID(), x: 0, text: 'Nœud', mindMapParentId: root.id };
  const f = await pair({ page, browser, baseURL }, [root, branch]);
  const y = async () => Math.round((await f.read()).find(({ id }) => id === branch.id).y);
  try {
    await page.mouse.move(...f.at(80, -50));
    await page.mouse.down();
    await page.mouse.move(...f.at(80, 100), { steps: 6 });
    await page.mouse.up();
    await expect.poll(y).not.toBe(-80);
    await f.write({ kind: 'update', objectId: branch.id, patch: { x: 200, y: -200 } });
    await f.undo();
    await page.waitForTimeout(600);
    expect(await y()).toBe(-200);
    await expect(page.getByText(/a changé/u).first()).toBeVisible();
    await page.waitForTimeout(300);
    await f.undo().catch(() => {});
    expect(await y()).toBe(-200);
  } finally { await f.close(); }
});
