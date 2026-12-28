import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi, showBoardOptionsGroup } from './support.mjs';

const label = 'Insérer un diagramme Mermaid';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialog = view => view.getByRole('dialog', { name: label, exact: true });
const sourceOf = view => dialog(view).getByRole('textbox', { name: 'Source Mermaid', exact: true });
const submit = view => button(dialog(view), 'Insérer le diagramme');
const flow = 'flowchart LR\nA[Demande] -->|Valider| B[Livraison]';

async function open(view, boardId) {
  await view.goto('/?board=' + boardId);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function snapshot(view, boardId) {
  const response = await view.request.get('/api/boards/' + boardId);
  expect(response.status()).toBe(200);
  return response.json();
}

async function showDialog(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Insérer et importer');
  await button(view, label).click();
  await expect(sourceOf(view)).toBeVisible();
}

function receive(view, boardId) {
  const committed = [];
  view.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/boards/' + boardId + '/live') return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'op' || message.type === 'ops') committed.push(message);
    });
  });
  return committed;
}

test('board insertion keeps the board and publishes native editable shapes in one undoable change', async ({ page, browser, baseURL }) => {
  const viewerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const viewer = await viewerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Éditeur'), registerByApi(viewer, 'Lou Lecteur')]);
    const existing = { id: randomUUID(), type: 'sticky', text: 'Contenu à conserver', x: -210, y: 90, w: 150, h: 100 };
    const made = await page.request.post('/api/boards/import', { data: { name: 'Canevas des livraisons', objects: [existing] } });
    expect(made.status()).toBe(201);
    const { board } = await made.json();
    await grantByApi(page, board.id, email, 'viewer');
    const remoteWrites = receive(viewer, board.id);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([open(page, board.id), open(viewer, board.id)]);
    await button(viewer, 'Options du tableau').click();
    await showBoardOptionsGroup(viewer, 'Insérer et importer');
    await expect(button(viewer, label)).toHaveCount(0);
    await viewer.keyboard.press('Escape');

    await showDialog(page);
    await expect(dialog(page).getByRole('textbox', { name: 'Nom du tableau', exact: true })).toHaveCount(0);
    await sourceOf(page).fill('flowchart LR\n' +
      Array.from({ length: 101 }, (_, index) => 'N' + index).join(' --> '));
    await button(dialog(page), 'Prévisualiser').click();
    await expect(dialog(page).getByRole('alert')).toHaveText(/200 éléments/u);
    await expect(submit(page)).toBeDisabled();
    expect((await snapshot(viewer, board.id)).revision).toBe(0);
    expect(remoteWrites).toHaveLength(0);

    await sourceOf(page).fill(flow);
    await button(dialog(page), 'Prévisualiser').click();
    await expect(dialog(page).getByRole('status')).toHaveText('2 formes, 1 lien');
    await submit(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => remoteWrites.length).toBe(1);
    expect(remoteWrites[0]).toMatchObject({ type: 'ops' });
    expect(remoteWrites[0].operations.map(({ op }) => op.kind)).toEqual(['create', 'create', 'create']);
    const after = await snapshot(viewer, board.id);
    expect(after).toMatchObject({ board: { id: board.id }, revision: 3 });
    expect(after.objects).toHaveLength(4);
    const item = text => after.objects.find(object => object.text === text);
    expect(item(existing.text)).toMatchObject(existing);
    expect(item('Demande')).toMatchObject({ type: 'rect' });
    expect(item('Valider')).toMatchObject({ type: 'connector', fromId: item('Demande').id, toId: item('Livraison').id });

    const undo = button(page, 'Annuler (Ctrl+Z)');
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(() => remoteWrites.length).toBe(2);
    expect(remoteWrites[1].operations.map(({ op }) => op.kind)).toEqual(['delete', 'delete', 'delete']);
    let state = await snapshot(viewer, board.id);
    expect(state).toMatchObject({ revision: 6, objects: [existing] });

    const redo = button(page, 'Rétablir (Ctrl+Maj+Z)');
    await expect(redo).toBeEnabled();
    await redo.click();
    await expect.poll(() => remoteWrites.length).toBe(3);
    expect(remoteWrites[2].operations.map(({ op }) => op.kind)).toEqual(['create', 'create', 'create']);
    state = await snapshot(viewer, board.id);
    expect(state.revision).toBe(9);
    const restored = text => state.objects.find(object => object.text === text);
    expect(restored('Demande').id).not.toBe(item('Demande').id);
    expect(restored('Valider')).toMatchObject({
      fromId: restored('Demande').id, toId: restored('Livraison').id,
    });
    expect(restored(existing.text)).toMatchObject(existing);
    const listing = await (await page.request.get('/api/boards')).json();
    expect(listing.boards.map(item => item.id)).toEqual([board.id]);
  } finally { await viewerContext.close(); }
});

test('a live downgrade closes a pending diagram preview before any disk write', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([registerByApi(page, 'Propriétaire'), registerByApi(editor, 'Éditeur')]);
    const id = await createBoardByApi(page, 'Insertion révoquée');
    await grantByApi(page, id, editorEmail, 'editor');
    await open(editor, id);
    await showDialog(editor);
    await sourceOf(editor).fill(flow);
    await button(dialog(editor), 'Prévisualiser').click();
    await expect(submit(editor)).toBeEnabled();

    await grantByApi(page, id, editorEmail, 'viewer');
    await expect(dialog(editor)).toHaveCount(0);
    // La source collée n’existait que dans cette fenêtre : elle revient à son auteur.
    const returned = editor.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue(flow);
    await button(returned, 'Fermer').last().click();
    await button(editor, 'Options du tableau').click();
    await showBoardOptionsGroup(editor, 'Insérer et importer');
    await expect(button(editor, label)).toHaveCount(0);
    const state = await snapshot(page, id);
    expect(state).toMatchObject({ revision: 0, objects: [] });
  } finally { await editorContext.close(); }
});

test('diagram insertion in a workshop respects its assigned frame and preserves its connector links', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await editorContext.newPage();
    const editorName = 'Lina Atelier';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Atelier'), registerByApi(editor, editorName)]);
    const assigned = { id: randomUUID(), type: 'frame', x: 120, y: 180, w: 340, h: 330, text: 'Zone de livraison' };
    const other = { id: randomUUID(), type: 'frame', x: 1000, y: 120, w: 530, h: 380, text: 'Groupe voisin' };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Diagrammes en groupes', objects: [assigned, other] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'editor');
    const remoteWrites = receive(page, board.id);
    await Promise.all([open(page, board.id), open(editor, board.id)]);
    await openFacilitation(page, 'Groupes d’atelier');
    const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const frame of [assigned, other]) await groups.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de ' + editorName, exact: true }).selectOption(assigned.id);
    await button(groups, 'Démarrer les groupes').click();
    await expect(editor.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();

    await showDialog(editor);
    await sourceOf(editor).fill(flow);
    await button(dialog(editor), 'Prévisualiser').click();
    await submit(editor).click();
    await expect(dialog(editor).getByRole('alert')).toHaveText('Le diagramme doit tenir dans la zone d’atelier déverrouillée.');
    expect((await snapshot(page, board.id)).revision).toBe(0);
    expect(remoteWrites).toHaveLength(0);

    await sourceOf(editor).fill('stateDiagram-v2\ndirection TB\nA: Demande\nB: Livraison\nA --> B: Valider');
    await button(dialog(editor), 'Prévisualiser').click();
    await submit(editor).click();
    await expect(dialog(editor)).toHaveCount(0);
    await expect.poll(() => remoteWrites.length).toBe(1);
    expect(remoteWrites[0].operations).toHaveLength(3);
    const state = await snapshot(page, board.id);
    expect(state.revision).toBe(3);
    const inserted = state.objects.filter(object => object.frameParentId === assigned.id);
    expect(inserted).toHaveLength(3);
    const get = text => inserted.find(object => object.text === text);
    expect(get('Valider')).toMatchObject({ type: 'connector', fromId: get('Demande').id, toId: get('Livraison').id });
    for (const object of inserted) {
      expect(object.x).toBeGreaterThanOrEqual(assigned.x);
      expect(object.y).toBeGreaterThanOrEqual(assigned.y);
      expect(object.x + object.w).toBeLessThanOrEqual(assigned.x + assigned.w);
      expect(object.y + object.h).toBeLessThanOrEqual(assigned.y + assigned.h);
    }
    await button(groups, 'Terminer les groupes').click();
  } finally { await editorContext.close(); }
});


test('diagram insertion resumes the same batch after a lost connection acknowledgement', async ({ page }) => {
  await registerByApi(page, 'Noa Reconnexion');
  const id = await createBoardByApi(page, 'Diagramme à confirmer');
  let generation = 0;
  let rejected;
  const accepted = [];
  const sends = [];
  await page.routeWebSocket(url => url.pathname === '/api/boards/' + id + '/live', route => {
    const socket = ++generation;
    const server = route.connectToServer();
    route.onMessage(message => {
      const event = JSON.parse(message.toString());
      if (event.type === 'op-batch-create') {
        if (socket === 1 && !rejected) {
          rejected = event.id;
          event.operations.at(-1).object.x = 'invalide';
          server.send(JSON.stringify(event));
          return;
        }
        sends.push(event);
      }
      server.send(message);
    });
    server.onMessage(message => {
      const event = JSON.parse(message.toString());
      if (socket === 1 && ['ops', 'op', 'ack'].includes(event.type)) {
        if (event.type === 'ops') accepted.push(event.operations);
        return;
      }
      route.send(message);
    });
  });
  await open(page, id);
  await showDialog(page);
  await sourceOf(page).fill(flow);
  await button(dialog(page), 'Prévisualiser').click();
  await submit(page).click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await expect(sourceOf(page)).toHaveValue(flow);
  await expect(submit(page)).toBeEnabled();
  expect(await snapshot(page, id)).toMatchObject({ revision: 0, objects: [] });

  await submit(page).click();
  await expect(dialog(page).getByText('Insertion du diagramme…', { exact: true })).toBeVisible();
  await expect.poll(() => accepted.length).toBe(1);
  const committed = await snapshot(page, id);
  expect(committed.revision).toBe(3);
  const find = text => committed.objects.find(object => object.text === text);
  expect(find('Valider')).toMatchObject({ fromId: find('Demande').id, toId: find('Livraison').id });
  expect(sends).toHaveLength(1);
  expect(sends[0].id).not.toBe(rejected);

  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => sends.length).toBe(2);
  expect(sends[1]).toEqual(sends[0]);
  const recovered = await snapshot(page, id);
  expect(recovered).toMatchObject({ revision: 3, objects: committed.objects });
  await expect(dialog(page)).toHaveCount(0);
});
