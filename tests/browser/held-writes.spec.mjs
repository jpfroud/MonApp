// Ce qu’une personne fait pendant une coupure n’efface plus ce qu’une autre a fait entre-temps, et ne se perd plus sans un mot.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { pdfFile, Sheet } from '../support/mural-pdf.mjs';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, undoReady, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const note = (x, fields) => ({ id: randomUUID(), type: 'sticky', x, y: -80, w: 160, h: 160, text: 'Note', color: '#fff1a5', ...fields });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });

async function pair({ page, browser, baseURL }, objects) {
  const link = await slowReceipts(page);
  await registerByApi(page, 'Olga Propriétaire');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Coupure', objects } })).json();
  const context = await browser.newContext({ baseURL });
  const bob = await context.newPage();
  const email = await registerByApi(bob, 'Bob Direct');
  await grantByApi(page, board.id, email, 'editor');
  await openAtStartView(page, board.id);
  await bob.goto('/');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y = 0) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const read = async () => (await (await bob.request.get(`/api/boards/${board.id}`)).json()).objects;
  return { board, link, bob, email, at, read, write: body => writeAs(bob, board.id, body), close: () => context.close(),
    async drag(from, dx, dy) { await page.mouse.move(...at(...from)); await page.mouse.down(); await page.mouse.move(...at(from[0] + dx, from[1] + dy), { steps: 5 }); await page.mouse.up(); },
    async back() { link.up(); await live(page); } };
}

for (const [moment, wait] of [['à l’instant où une autre note s’ouvre', 0], ['pendant qu’une autre note attend sa première lettre', 2500]]) {
  test(`texte refusé, sa fenêtre s’ouvre ${moment} : les lettres suivantes ne se perdent pas`, async ({ page, browser, baseURL }) => {
    const refused = note(-500);
    const f = await pair({ page, browser, baseURL }, [refused]);
    const editor = page.getByTestId('canvas-text-editor'), given = page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u });
    try {
      f.link.hold();
      await f.write({ kind: 'delete', objectId: refused.id });
      await page.mouse.dblclick(...f.at(-420));
      await expect(editor).toBeFocused();
      await page.keyboard.press('Control+End');
      await page.keyboard.type(' refusé');
      await page.mouse.click(...f.at(0, 300));
      await expect.poll(() => f.link.waiting('error')).toBe(1);
      await page.mouse.dblclick(...f.at(200, -100));
      await expect(editor).toBeFocused();
      await page.waitForTimeout(wait);
      f.link.resume();
      if (wait) await expect(given).toBeVisible();
      else await page.waitForTimeout(150);
      await page.keyboard.type('Suite', { delay: 30 });
      await expect(given.getByRole('textbox')).toHaveValue(wait ? 'Note refusé\n\nSuite' : /^Note refusé/u);
      // Machine lente : la fenêtre a pu s’ouvrir au milieu du mot. Chaque lettre est alors d’un côté ou de l’autre, jamais nulle part.
      const suite = (await given.getByRole('textbox').inputValue()).slice('Note refusé'.length).trim();
      await given.getByRole('button', { name: 'Fermer', exact: true }).last().click();
      await expect.poll(async () => { await page.keyboard.press('Escape'); return (await f.read()).map(({ text }) => text ?? '').join('') + suite; }).toBe('Suite');
    } finally { await f.close(); }
  });
}

test('trois post-it supprimés hors ligne : celui qu’une autre personne a récrit reste, et la page le dit', async ({ page, browser, baseURL }) => {
  const notes = [note(-300), note(-100), note(100)];
  const f = await pair({ page, browser, baseURL }, notes);
  try {
    await f.link.down();
    await page.mouse.click(...f.at(-220));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await f.write({ kind: 'update', objectId: notes[1].id, patch: { text: 'Récrit par Bob' }, expectedText: 'Note' });
    await f.back();
    await expect(page.getByText('Cet objet a changé depuis votre geste', { exact: false })).toBeVisible();
    await expect.poll(async () => (await f.read()).map(({ text }) => text)).toEqual(['Récrit par Bob']);
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await f.read()).map(({ text }) => text).sort()).toEqual(['Note', 'Note', 'Récrit par Bob']);
  } finally { await f.close(); }
});

test('déplacé hors ligne : la dernière place donnée l’emporte, un objet verrouillé reste, un texte récrit suit le déplacement', async ({ page, browser, baseURL }) => {
  const [moved, locked, written] = [note(-500), note(-100), note(300)];
  const f = await pair({ page, browser, baseURL }, [moved, locked, written]);
  try {
    await f.link.down();
    for (const { x } of [moved, locked, written]) { await f.drag([x + 80, 0], 20, 200); await page.keyboard.press('Escape'); }
    await f.write({ kind: 'update', objectId: moved.id, patch: { x: -480, y: -320 } });
    await f.write({ kind: 'update', objectId: locked.id, patch: { locked: true } });
    await f.write({ kind: 'update', objectId: written.id, patch: { text: 'Bob' }, expectedText: 'Note' });
    await f.back();
    await expect(page.getByText('Une autre personne a verrouillé cet objet depuis votre geste', { exact: false })).toBeVisible();
    const places = async () => Object.fromEntries((await f.read()).map(({ id, y, text }) => [id, [Math.sign(y), text]]));
    await expect.poll(places).toEqual({ [moved.id]: [1, 'Note'], [locked.id]: [-1, 'Note'], [written.id]: [1, 'Bob'] });
  } finally { await f.close(); }
});

test('supprimé hors ligne, verrouillé entre-temps : l’objet reste', async ({ page, browser, baseURL }) => {
  const target = note(-80);
  const f = await pair({ page, browser, baseURL }, [target]);
  try {
    await f.link.down();
    await page.mouse.click(...f.at(0));
    await page.keyboard.press('Delete');
    await f.write({ kind: 'update', objectId: target.id, patch: { locked: true } });
    await f.back();
    await expect(page.getByText('Une autre personne a verrouillé cet objet depuis votre geste', { exact: false })).toBeVisible();
    expect((await f.read()).length).toBe(1);
  } finally { await f.close(); }
});

test('droit de modifier retiré pendant une coupure : un simple déplacement perdu se dit', async ({ browser, page, baseURL }) => {
  const f = await pair({ page: await (await browser.newContext({ baseURL })).newPage(), browser, baseURL }, [note(-80)]);
  const link = await slowReceipts(page);
  const email = await registerByApi(page, 'Camille Lectrice');
  const owner = f.bob;
  try {
    const { board } = await (await owner.request.post('/api/boards/import', { data: { name: 'Droits', objects: [note(-80)] } })).json();
    await grantByApi(owner, board.id, email, 'editor');
    await openAtStartView(page, board.id, undefined, owner);
    const box = await page.getByTestId('board-canvas').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await link.down();
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 80, { steps: 5 }); await page.mouse.up();
    await grantByApi(owner, board.id, email, 'viewer');
    link.up();
    await expect(page.getByText('Certaines modifications n’ont pas été enregistrées', { exact: false })).toBeVisible({ timeout: 20_000 });
  } finally { await f.close(); }
});

test('un trait dessiné hors ligne, puis refusé, se copie et se colle sur un autre tableau', async ({ browser, page, context, baseURL, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const ownerContext = await browser.newContext({ baseURL });
  const owner = await ownerContext.newPage();
  const link = await slowReceipts(page);
  await registerByApi(owner, 'Olga Propriétaire');
  const email = await registerByApi(page, 'Camille Dessine');
  try {
    const { board } = await (await owner.request.post('/api/boards/import', { data: { name: 'Droits', objects: [note(-480)] } })).json();
    await grantByApi(owner, board.id, email, 'editor');
    await openAtStartView(page, board.id, undefined, owner);
    const box = await page.getByTestId('board-canvas').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await link.down();
    await page.keyboard.press('d');
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 60, y + 80, { steps: 5 }); await page.mouse.move(x + 160, y + 20, { steps: 5 }); await page.mouse.up();
    await grantByApi(owner, board.id, email, 'viewer');
    link.up();
    await page.getByRole('button', { name: 'Copier l’objet', exact: true }).click({ timeout: 20_000 });
    await expect(page.getByText('Objet copié.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Abandonner', exact: true }).click();
    const { board: own } = await (await page.request.post('/api/boards/import', { data: { name: 'Le sien', objects: [note(-480)] } })).json();
    await openAtStartView(page, own.id);
    await page.mouse.click(x, y);
    await page.keyboard.press('Control+v');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${own.id}`)).json()).objects.map(({ type }) => type).sort()).toEqual(['pen', 'sticky']);
  } finally { await ownerContext.close(); }
});

test('la file d’un onglet fermé est reprise par l’autre, sans passer sur un travail plus récent', async ({ page, context }) => {
  const link = await slowReceipts(page);
  await registerByApi(page, 'Anne Onglets');
  const [repris, seul] = [note(-300), note(100)];
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Deux onglets', objects: [repris, seul] } })).json();
  await openAtStartView(page, board.id);
  const second = await context.newPage();
  await openAtStartView(second, board.id);
  const read = async () => Object.fromEntries((await (await second.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ id, y }) => [id, Math.sign(y)]));
  const box = await page.getByTestId('board-canvas').boundingBox();
  const drag = async (view, x, dy, from = 0) => {
    const [left, top] = [box.x + box.width / 2 + x, box.y + box.height / 2 + from];
    await view.mouse.move(left, top); await view.mouse.down(); await view.mouse.move(left, top + dy, { steps: 5 }); await view.mouse.up(); await view.keyboard.press('Escape');
  };
  await page.bringToFront();
  await link.down();
  await drag(page, -220, 220);
  // Un second geste sur le même objet ne se fie pas au premier.
  await drag(page, -220, 60, 220);
  await drag(page, 180, 220);
  await page.waitForTimeout(600);
  await second.bringToFront();
  await drag(second, -220, -220);
  await expect.poll(read).toEqual({ [repris.id]: -1, [seul.id]: -1 });
  await second.waitForTimeout(300);
  const before = (await (await second.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === repris.id).y;
  await page.close();
  await expect.poll(read, { timeout: 15_000 }).toEqual({ [repris.id]: -1, [seul.id]: 1 });
  await expect(second.getByText('Cet objet a changé depuis votre geste', { exact: false })).toBeVisible();
  expect((await (await second.request.get(`/api/boards/${board.id}`)).json()).objects.find(({ id }) => id === repris.id).y).toBe(before);
});

const many = (count, fields) => Array.from({ length: count }, (_, index) => ({ id: randomUUID(), type: 'rect', x: -600 + index % 50 * 24, y: -300 + Math.floor(index / 50) * 24, w: 20, h: 20, ...fields }));

test('mille objets déplacés ensemble partent en quelques secondes, et chacun arrive', async ({ page, browser, baseURL }) => {
  const objects = many(1000);
  const f = await pair({ page, browser, baseURL }, objects);
  try {
    await page.keyboard.press('Control+a');
    const started = Date.now();
    await f.drag([-590, -290], 0, 60);
    const moved = async () => {
      const now = new Map((await f.read()).map(({ id, y }) => [id, y]));
      return objects.filter(({ id, y }) => now.get(id) === y + 60).length;
    };
    await expect.poll(moved, { timeout: 30_000, intervals: [250] }).toBe(1000);
    const took = Date.now() - started;
    console.log(`1 000 objets : ${took} ms`);
    expect(took).toBeLessThan(9000);
  } finally { await f.close(); }
});

test('plus de 600 objets avec une zone : le refus se dit, rien ne bouge en silence', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, [...many(605), { id: randomUUID(), type: 'frame', x: -600, y: 60, w: 200, h: 160, text: 'Zone' }]);
  try {
    await page.keyboard.press('Control+a');
    await f.drag([-590, -290], 0, 60);
    await expect(page.getByText('Déplacez au plus 600 objets à la fois, zones comprises.')).toBeVisible();
  } finally { await f.close(); }
});

test('hors ligne, Tab garde le post-it et ouvre le suivant : les mots d’après n’y restent pas collés', async ({ page, browser, baseURL }) => {
  const f = await pair({ page, browser, baseURL }, [note(-300, { text: '' })]);
  try {
    await f.link.down();
    await page.mouse.dblclick(...f.at(-220));
    await page.keyboard.type('Premier', { delay: 20 });
    await page.keyboard.press('Tab');
    await page.keyboard.type('Second', { delay: 20 });
    await page.keyboard.press('Tab');
    await page.keyboard.type('Troisième', { delay: 20 });
    await page.keyboard.press('Escape');
    await f.back();
    await expect.poll(async () => (await f.read()).sort((a, b) => a.x - b.x).map(({ text }) => text)).toEqual(['Premier', 'Second', 'Troisième']);
  } finally { await f.close(); }
});

test('récrit puis supprimé hors ligne, page fermée : le texte écrit entre-temps par une autre personne reste à la réouverture', async ({ page, context, browser, baseURL }) => {
  const target = note(-80);
  const f = await pair({ page, browser, baseURL }, [target]);
  try {
    await f.link.down();
    await page.mouse.dblclick(...f.at(0));
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Camille', { delay: 20 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.mouse.click(...f.at(0));
    await page.keyboard.press('Delete');
    await page.waitForTimeout(600);
    await page.close();
    await f.write({ kind: 'update', objectId: target.id, patch: { text: 'Récrit par Bob' }, expectedText: 'Note' });
    const again = await context.newPage();
    await again.goto(`/?board=${f.board.id}`);
    await live(again);
    // La fenêtre rend à Camille son texte et dit qu’une autre personne a changé l’objet.
    await expect(again.getByRole('dialog', { name: 'Texte non ajouté' }).getByLabel('Votre texte')).toHaveValue('Camille');
    await again.waitForTimeout(500);
    expect((await f.read()).map(({ text }) => text)).toEqual(['Récrit par Bob']);
  } finally { await f.close(); }
});

test('texte refusé pendant qu’un export de Mural se prépare : le texte est rendu, l’import continue', async ({ page, browser, baseURL }) => {
  const refused = note(-500);
  const f = await pair({ page, browser, baseURL }, [refused]);
  const editor = page.getByTestId('canvas-text-editor'), given = page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u }), start = page.getByRole('dialog', { name: 'Venir de Mural', exact: true });
  try {
    f.link.hold();
    await f.write({ kind: 'delete', objectId: refused.id });
    await page.mouse.dblclick(...f.at(-420));
    await expect(editor).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' refusé');
    await page.mouse.click(...f.at(0, 300));
    await expect.poll(() => f.link.waiting('error')).toBe(1);
    const sheet = new Sheet();
    for (let index = 0; index < 3; index += 1) sheet.note(100 + index * 200, 100, '#ffe27a', [`Un ${index}`]);
    await page.evaluate(body => {
      const data = new DataTransfer(), target = document.querySelector('canvas'), { x, y, width, height } = target.getBoundingClientRect();
      data.items.add(new File([Uint8Array.from(atob(body), letter => letter.charCodeAt(0))], 'Atelier.pdf', { type: 'application/pdf' }));
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: x + width / 2, clientY: y + height / 2 }));
    }, pdfFile([sheet]).toString('base64'));
    await page.getByRole('button', { name: 'Voir l’aperçu', exact: true }).click({ timeout: 30_000 });
    const name = start.getByLabel('Nom du tableau');
    await expect(name).toHaveValue('Atelier', { timeout: 30_000 });
    await name.fill('Atelier repris');
    f.link.resume();
    await expect(given.getByRole('textbox')).toHaveValue(/^Note refusé/u);
    await given.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(name).toHaveValue('Atelier repris');
    await start.getByRole('button', { name: 'Créer mon tableau', exact: true }).click();
    await expect(start.getByText('Tableau créé. Vous seul le voyez.')).toBeVisible();
    const { boards } = await (await page.request.get('/api/boards')).json();
    expect(boards.map(board => board.name).sort()).toEqual(['Atelier repris', 'Coupure']);
  } finally { await f.close(); }
});
