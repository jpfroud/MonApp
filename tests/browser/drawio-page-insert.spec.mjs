import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { cyclicDrawioFixture, drawioDocumentationUrl, drawioPage, groupedDrawioFixture, linkedGroupedDrawioFixture } from './fixtures/drawio.mjs';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi, showBoardOptionsGroup } from './support.mjs';

const label = 'Insérer une page Draw.io';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = view => view.getByRole('dialog', { name: label, exact: true });
const fileInput = view => dialog(view).getByLabel('Fichier Draw.io', { exact: true });
const submit = view => button(dialog(view), 'Insérer la page');
const livePath = id => `/api/boards/${id}/live`;
const sourceFile = contents => ({ name: 'dessin.DRAWIO', mimeType: 'application/vnd.jgraph.mxfile', buffer: Buffer.from(contents) });
const cell = (id, label, width = 50) => `<mxCell id="${id}" vertex="1" parent="1" value="${label}"><mxGeometry x="20" y="30" width="${width}" height="35" as="geometry"/></mxCell>`;
const firstPage = drawioPage(cell('first-shape', 'PremierTemoin', 200));
const twoPages = `<mxfile><diagram name="Circuit">${firstPage}</diagram><diagram name="Circuit">${linkedGroupedDrawioFixture}</diagram></mxfile>`;

async function open(view, id) {
  await view.goto(`/?board=${id}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function showDialog(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Insérer et importer');
  await button(view, label).click();
  await expect(fileInput(view)).toBeFocused();
}

async function snapshot(view, id) {
  const response = await view.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function importBoard(view, name, objects) {
  const response = await view.request.post('/api/boards/import', { data: { name, objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

function observe(view, id, type, direction = 'framereceived') {
  const messages = [];
  view.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== livePath(id)) return;
    socket.on(direction, ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === type) messages.push(message);
    });
  });
  return messages;
}

function geometry(objects, pageTitle, externalParent) {
  const find = text => objects.find(object => object.text === text);
  const frame = find(pageTitle);
  const [a, b, c, d, e] = ['Forme A', 'Forme B', 'Forme C', 'Forme D', 'Forme E'].map(find);
  const inside = find('Lien interne');
  const across = find('Lien entre groupes');
  expect(frame).toMatchObject({ type: 'frame' });
  expect(frame.frameParentId).toBe(externalParent);
  expect([a, b, c, d, e, inside, across].map(object => object.frameParentId)).toEqual(Array(7).fill(frame.id));
  expect([b.x - a.x, b.y - a.y]).toEqual([60, 34]);
  expect(a.groupId).toEqual(expect.any(String));
  expect([b, c, inside].map(object => object.groupId)).toEqual(Array(3).fill(a.groupId));
  expect(d.groupId).toEqual(expect.any(String));
  expect(d.groupId).not.toBe(a.groupId);
  expect(e.groupId).toBe(d.groupId);
  expect(inside).toMatchObject({ type: 'connector', fromId: a.id, toId: b.id });
  expect(across).toMatchObject({ type: 'connector', fromId: a.id, toId: d.id });
  expect(across.groupId).toBeUndefined();
  return { frame, a, across };
}

test('a duplicate page title still selects one native Draw.io scene with atomic undo and redo', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Éditeur'), registerByApi(reader, 'Lou Lecture')]);
    const existing = { id: randomUUID(), type: 'sticky', text: 'Contenu à conserver', x: -210, y: 90, w: 150, h: 100 };
    const id = await importBoard(page, 'Dessins du projet', [existing]);
    await grantByApi(page, id, email, 'viewer');
    const published = observe(reader, id, 'ops');
    const writes = observe(page, id, 'op-batch-create', 'framesent');
    const destinationRequests = [];
    await page.route(drawioDocumentationUrl, route => {
      destinationRequests.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(() => {
      const create = URL.createObjectURL.bind(URL);
      window.drawioPreviews = new Map();
      URL.createObjectURL = blob => {
        const url = create(blob);
        if (blob.type === 'image/svg+xml') window.drawioPreviews.set(url, blob);
        return url;
      };
    });
    await Promise.all([open(page, id), open(reader, id)]);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Insérer et importer');
    await expect(button(reader, label)).toHaveCount(0);

    await page.getByTestId('board-canvas').press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill('Draw.io');
    await button(palette, label).click();
    await expect(fileInput(page)).toBeFocused();
    await fileInput(page).setInputFiles(sourceFile(twoPages));
    const choice = dialog(page).getByRole('combobox', { name: 'Page du dessin', exact: true });
    const preview = dialog(page).getByRole('img', { name: 'Aperçu de la page Draw.io', exact: true });
    const svg = () => preview.evaluate(node => window.drawioPreviews.get(node.getAttribute('src')).text());
    await expect(choice.locator('option')).toHaveText(['1. Circuit', '2. Circuit']);
    await expect.poll(svg).toContain('PremierTemoin');
    await choice.selectOption('1');
    // Le libellé « Forme A » est coupé en plusieurs lignes dans ces petites formes.
    await expect.poll(svg).toContain('>For<');
    expect(await svg()).not.toContain('PremierTemoin');
    expect(await svg()).not.toContain(drawioDocumentationUrl);
    expect(await svg()).not.toMatch(/<a[\s>]/u);
    expect(writes).toHaveLength(0);
    expect((await snapshot(reader, id)).revision).toBe(0);

    await submit(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => published.length).toBe(1);
    expect(published[0].operations.map(({ op }) => op.kind)).toEqual(Array(8).fill('create'));
    expect(writes).toHaveLength(1);
    const first = await snapshot(reader, id);
    expect(first).toMatchObject({ board: { id }, revision: 8 });
    expect(first.objects).toHaveLength(9);
    expect(first.objects.some(object => object.text === 'PremierTemoin')).toBe(false);
    const inserted = geometry(first.objects, 'Circuit');
    expect(inserted.a.linkUrl).toBe(drawioDocumentationUrl);
    expect(first.objects.find(object => object.id === existing.id)).toMatchObject(existing);

    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => published.length).toBe(2);
    expect(published[1].operations.map(({ op }) => op.kind)).toEqual(Array(8).fill('delete'));
    expect(await snapshot(reader, id)).toMatchObject({ revision: 16, objects: [existing] });

    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(() => published.length).toBe(3);
    expect(published[2].operations.map(({ op }) => op.kind)).toEqual(Array(8).fill('create'));
    await open(reader, id);
    const final = await snapshot(reader, id);
    const restored = geometry(final.objects, 'Circuit');
    expect(restored.a.linkUrl).toBe(drawioDocumentationUrl);
    expect(final.revision).toBe(24);
    expect(restored.frame.id).not.toBe(inserted.frame.id);
    expect(restored.a.groupId).not.toBe(inserted.a.groupId);
    expect(restored.across.fromId).not.toBe(inserted.across.fromId);
    expect(destinationRequests).toEqual([]);
    expect((await (await page.request.get('/api/boards')).json()).boards.map(board => board.id)).toEqual([id]);
  } finally { await readerContext.close(); }
});

test('invalid, oversized or downgraded Draw.io previews never send an insertion', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Propriétaire'), registerByApi(editor, 'Éditeur délégué')]);
    const id = await createBoardByApi(page, 'Dessins contrôlés');
    await grantByApi(page, id, email, 'editor');
    const writes = observe(editor, id, 'op-batch-create', 'framesent');
    await open(editor, id);
    await showDialog(editor);
    await fileInput(editor).setInputFiles(sourceFile(cyclicDrawioFixture));
    await expect(dialog(editor).getByRole('alert')).toContainText('cycle');
    await expect(submit(editor)).toBeDisabled();

    const oversized = drawioPage(Array.from({ length: 190 }, (_, index) => cell(`shape-${index}`, '漢'.repeat(1_024))).join(''));
    await fileInput(editor).setInputFiles(sourceFile(oversized));
    await submit(editor).click();
    await expect(dialog(editor).getByRole('alert')).toContainText('512 Kio');
    expect(writes).toHaveLength(0);

    await fileInput(editor).setInputFiles(sourceFile(twoPages));
    await expect(submit(editor)).toBeEnabled();
    await grantByApi(page, id, email, 'viewer');
    await expect(dialog(editor)).toHaveCount(0);
    await button(editor, 'Options du tableau').click();
    await showBoardOptionsGroup(editor, 'Insérer et importer');
    await expect(button(editor, label)).toHaveCount(0);
    expect(writes).toHaveLength(0);
    expect(await snapshot(page, id)).toMatchObject({ revision: 0, objects: [] });
  } finally { await editorContext.close(); }
});

test('workshop Draw.io insertion nests a page, then rolls back a full branch without publication', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const editorName = 'Lina Atelier';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Atelier'), registerByApi(editor, editorName)]);
    const assigned = { id: randomUUID(), type: 'frame', x: 120, y: 180, w: 900, h: 600, text: 'Zone de livraison' };
    const other = { id: randomUUID(), type: 'frame', x: 1400, y: 120, w: 530, h: 380, text: 'Groupe voisin' };
    const members = Array.from({ length: 589 }, (_, index) => ({ id: randomUUID(), type: 'sticky', text: `Note ${index + 1}`,
      x: 150 + index % 30 * 28, y: 200 + Math.floor(index / 30) * 28, w: 24, h: 24, frameParentId: assigned.id }));
    const id = await importBoard(page, 'Dessins en groupes', [assigned, other, ...members]);
    await grantByApi(page, id, email, 'editor');
    const published = observe(page, id, 'ops');
    const writes = observe(editor, id, 'op-batch-create', 'framesent');
    await Promise.all([open(page, id), open(editor, id)]);
    await openFacilitation(page, 'Groupes d’atelier');
    const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const frame of [assigned, other]) await groups.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de ' + editorName, exact: true }).selectOption(assigned.id);
    await button(groups, 'Démarrer les groupes').click();
    await expect(editor.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();

    await showDialog(editor);
    await fileInput(editor).setInputFiles(sourceFile(drawioPage(cell('too-wide', 'Trop large', 1_100))));
    await submit(editor).click();
    await expect(dialog(editor).getByRole('alert')).toContainText('zone d’atelier déverrouillée');
    expect(writes).toHaveLength(0);
    expect((await snapshot(page, id)).revision).toBe(0);

    await fileInput(editor).setInputFiles(sourceFile(groupedDrawioFixture));
    await submit(editor).click();
    await expect(dialog(editor)).toHaveCount(0);
    await expect.poll(() => published.length).toBe(1);
    const accepted = await snapshot(page, id);
    const inserted = geometry(accepted.objects, 'Page 1', assigned.id);
    expect(inserted.frame.x).toBeGreaterThanOrEqual(assigned.x);
    expect(inserted.frame.x + inserted.frame.w).toBeLessThanOrEqual(assigned.x + assigned.w);
    expect(inserted.frame.y).toBeGreaterThanOrEqual(assigned.y);
    expect(inserted.frame.y + inserted.frame.h).toBeLessThanOrEqual(assigned.y + assigned.h);
    expect(accepted.revision).toBe(8);

    await showDialog(editor);
    await fileInput(editor).setInputFiles(sourceFile(groupedDrawioFixture));
    await submit(editor).click();
    await expect(dialog(editor).getByRole('alert')).toContainText('Une zone et son contenu réunissent jusqu’à 600 objets');
    expect(writes).toHaveLength(2);
    expect(published).toHaveLength(1);
    expect(await snapshot(page, id)).toMatchObject({ revision: 8, objects: accepted.objects });

    await button(dialog(editor), 'Annuler').click();
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(() => published.length).toBe(2);
    expect(published[1].operations.map(({ op }) => op.kind)).toEqual(Array(8).fill('delete'));
    const undone = await snapshot(page, id);
    expect(undone.revision).toBe(16);
    expect(undone.objects.map(object => object.id).sort()).toEqual([assigned.id, other.id, ...members.map(object => object.id)].sort());

    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(() => published.length).toBe(3);
    expect(published[2].operations.map(({ op }) => op.kind)).toEqual(Array(8).fill('create'));
    const final = await snapshot(page, id);
    const restored = geometry(final.objects, 'Page 1', assigned.id);
    expect(final.revision).toBe(24);
    expect(restored.frame.id).not.toBe(inserted.frame.id);
    expect(restored.a.groupId).not.toBe(inserted.a.groupId);
    expect(restored.across.fromId).not.toBe(inserted.across.fromId);
    expect(restored.across.toId).not.toBe(inserted.across.toId);
    expect(final.objects.find(object => object.id === assigned.id)).toMatchObject(assigned);
  } finally { await editorContext.close(); }
});

test('a lost Draw.io confirmation replays the same batch and preserves the committed group IDs', async ({ page }) => {
  await registerByApi(page, 'Noa Reconnexion');
  const id = await createBoardByApi(page, 'Dessin à confirmer');
  let generation = 0;
  const sent = [];
  const committed = [];
  await page.routeWebSocket(url => url.pathname === livePath(id), route => {
    const socket = ++generation;
    const server = route.connectToServer();
    route.onMessage(message => {
      const event = JSON.parse(message.toString());
      if (event.type === 'op-batch-create') sent.push(event);
      server.send(message);
    });
    server.onMessage(message => {
      const event = JSON.parse(message.toString());
      if (socket === 1 && ['ops', 'op', 'ack'].includes(event.type)) {
        if (event.type === 'ops') committed.push(event.operations);
        return;
      }
      route.send(message);
    });
  });
  await open(page, id);
  await showDialog(page);
  await fileInput(page).setInputFiles(sourceFile(groupedDrawioFixture));
  await submit(page).click();
  await expect(dialog(page).getByText('Insertion de la page…', { exact: true })).toBeVisible();
  await expect.poll(() => committed.length).toBe(1);
  const before = await snapshot(page, id);
  expect(before.revision).toBe(8);
  geometry(before.objects, 'Page 1');
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(await snapshot(page, id)).toMatchObject({ revision: 8, objects: before.objects });
  await expect(dialog(page)).toHaveCount(0);
});
