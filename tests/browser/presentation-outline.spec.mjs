import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseOutlineAction, contextCommand, freeAreaCenter, grantByApi, openOutlineActions, outlineActionsTrigger, presentationOutlinePanel, registerByApi, showBoardOptionsGroup } from './support.mjs';
import { connectBoard } from '../product/support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const actions = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
/** Écart à l’écran entre un objet et le centre de la surface visible. */
async function cameraError(page, { x, y, zoom }, center) {
  const free = await freeAreaCenter(page);
  return Math.hypot(x + (free.x - free.width / 2) / zoom - center.x, y + (free.y - free.height / 2) / zoom - center.y) * zoom;
}
const addToOutline = page => contextCommand(actions(page), 'Plan de présentation');
const emptyPlan = 'Aucune étape dans le plan de présentation.';

async function openPlan(page) {
  await button(page, 'Options du tableau').click();
  const views = await showBoardOptionsGroup(page, 'Vues et présentation');
  await button(views, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await expect(plan).toBeVisible();
  return plan;
}

function watchBoard(page, path) {
  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const { type, view: nextView } = JSON.parse(String(payload));
      if (type === 'view') view = nextView;
      if (type === 'op' || type.startsWith('op-batch')) writes.push(type);
    });
  });
  page.on('request', request => {
    if (request.method() === 'PATCH' && new URL(request.url()).pathname === path + '/presentation-outline') {
      writes.push('presentation-outline');
    }
  });
  return { view: () => view, writes };
}

test('renaming a paragraph step updates both outline views without changing its source text', async ({ browser, baseURL, page: owner }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Sacha Titres'), registerByApi(reader, 'Camille Titres')]);
    const paragraph = { id: randomUUID(), type: 'text', text: 'Présenter la décision', x: -40, y: 30, w: 200, h: 90 };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Titres indépendants', objects: [paragraph] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const outlinePath = `${path}/presentation-outline`;
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Titles': '1' };
    const scene = async () => {
      const { revision, draftScope, objects } = await (await owner.request.get(path)).json();
      return { revision, draftScope, objects };
    };
    const before = await scene();
    const { outline } = await (await owner.request.get(outlinePath, { headers })).json();
    const pinned = await owner.request.patch(outlinePath, { headers, data: {
      action: 'add', kind: 'text', objectId: paragraph.id, observedRevision: before.revision, expectedVersion: outline.version, draftScope: before.draftScope,
    } });
    expect(pinned.status()).toBe(200);
    const url = `/?board=${board.id}`;
    await Promise.all([owner.goto(url), reader.goto(url)]);
    await Promise.all([owner, reader].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    const [editorPlan, readerPlan] = await Promise.all([openPlan(owner), openPlan(reader)]);

    const title = '<b>Décision collective</b>';
    const input = editorPlan.getByRole('textbox', { name: 'Titre de l’étape' });
    const readerActions = await openOutlineActions(readerPlan, paragraph.text);
    await expect(readerActions.getByRole('menuitem', { name: 'Copier le lien', exact: true })).toBeVisible();
    await expect(readerActions.getByRole('menuitem', { name: 'Renommer', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await chooseOutlineAction(editorPlan, paragraph.text, 'Renommer');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(paragraph.text);
    await input.fill(title);
    await input.press('Enter');
    await expect(editorPlan.getByRole('status')).toHaveText('Titre de l’étape enregistré.');
    await expect(outlineActionsTrigger(editorPlan, title)).toBeFocused();
    await expect(button(readerPlan, `Cadrer ${title}`)).toBeVisible();
    await expect(readerPlan.locator('b')).toHaveCount(0);
    expect(await scene()).toEqual(before);

    await button(readerPlan, 'Tuiles').press('Enter');
    const tile = button(readerPlan, `Cadrer ${title}`);
    await expect(tile.locator('.presentation-outline-tile-title')).toHaveText(title);
    await expect(tile.locator('.presentation-outline-paragraph')).toHaveText(paragraph.text);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('titre-personnalise-plan-tuiles.png') });

    const session = (await owner.context().cookies()).find(cookie => cookie.name === 'canevif_session');
    expect(session).toBeTruthy();
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`, [['account', user.id]]);
    await writer.open;
    const { draftScope } = await writer.next(message => message.type === 'snapshot');
    const updatedText = 'Présenter la décision révisée';
    const op = { id: randomUUID(), kind: 'update', objectId: paragraph.id, patch: { text: updatedText } };
    writer.send({ type: 'op', op, draftScope });
    const commit = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(commit.type).toBe('op');
    await expect(tile.locator('.presentation-outline-paragraph')).toHaveText(updatedText);
    await expect(tile.locator('.presentation-outline-tile-title')).toHaveText(title);

    await chooseOutlineAction(editorPlan, title, 'Renommer', 'keyboard');
    await expect(input).toHaveValue(title);
    const { outline: renamed } = await (await owner.request.get(outlinePath, { headers })).json();
    const [step] = renamed.steps;
    const concurrentTitle = 'Décision modifiée ailleurs';
    const concurrent = await owner.request.patch(outlinePath, { headers, data: { action: 'rename', objectId: step.id,
      generation: step.generation, text: concurrentTitle, expectedTitleVersion: step.titleVersion,
      expectedVersion: renamed.version, observedRevision: commit.revision, draftScope: before.draftScope } });
    expect(concurrent.status()).toBe(200);
    await input.fill('Mon brouillon de titre');
    await input.press('Enter');
    await expect(editorPlan.getByRole('alert')).toContainText('Le titre a changé');
    await expect(input).toHaveValue('Mon brouillon de titre');
    await button(editorPlan, 'Remplacer la saisie par le titre actuel').click();
    await expect(input).toHaveValue(concurrentTitle);
    await button(editorPlan, 'Revenir au texte de l’objet').click();
    await expect(editorPlan.getByRole('status')).toHaveText('Titre de l’étape réinitialisé.');
    await expect(button(readerPlan, `Cadrer ${updatedText}`)).toBeVisible();
    await expect(readerPlan.locator('.presentation-outline-tile-title')).toHaveCount(0);
    expect(await scene()).toEqual({ ...before, revision: commit.revision, objects: [{ ...before.objects[0], text: updatedText }] });
  } finally { await writer?.close(); await readerContext.close(); }
});

test('shares plain-text outline instructions with readers and preserves a conflicting editor draft', async ({ browser, baseURL, page: owner }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Sacha Consignes'), registerByApi(reader, 'Camille Consignes')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Étape de préparation', x: 90, y: 30, w: 158, h: 110 };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Consignes de recette', objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const outlinePath = `${path}/presentation-outline`;
    const instructionPath = `${outlinePath}/instructions`;
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const scene = async () => {
      const { revision, draftScope, objects } = await (await owner.request.get(path)).json();
      return { revision, draftScope, objects };
    };
    const before = await scene();
    const { outline } = await (await owner.request.get(outlinePath, { headers })).json();
    const pinned = await owner.request.patch(outlinePath, { headers, data: {
      action: 'add', objectId: note.id, observedRevision: before.revision, expectedVersion: outline.version, draftScope: before.draftScope,
    } });
    expect(pinned.status()).toBe(200);
    const [step] = (await pinned.json()).outline.steps;
    const readPath = `${instructionPath}?objectId=${step.id}&generation=${step.generation}`;
    const outlineEvents = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `${path}/live`) return;
      socket.on('framereceived', ({ payload }) => {
        const event = JSON.parse(String(payload));
        if (event.type.startsWith('presentation-outline')) outlineEvents.push(event);
      });
    });
    const url = `/?board=${board.id}`;
    await Promise.all([owner.goto(url), reader.goto(url)]);
    await Promise.all([owner, reader].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    const [editorPlan, readerPlan] = await Promise.all([openPlan(owner), openPlan(reader)]);

    const editing = editorPlan.getByRole('region', { name: `Consigne · ${note.text}` });
    const reading = readerPlan.getByRole('region', { name: `Consigne · ${note.text}` });
    const readerTrigger = outlineActionsTrigger(readerPlan, note.text);
    const draft = editing.getByRole('textbox', { name: 'Texte de la consigne' });
    const save = button(editing, 'Enregistrer la consigne');
    const firstLine = 'Vérifier ensemble les actions de préparation. '.repeat(5).trim();
    const lastLine = '<b>À confirmer</b> sur https://example.invalid/preparation';
    const text = `${firstLine}\n${lastLine}`;

    const readerActions = await openOutlineActions(readerPlan, note.text);
    await expect(readerActions.getByRole('menuitem', { name: 'Lire la consigne', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await chooseOutlineAction(editorPlan, note.text, 'Ajouter la consigne', 'keyboard');
    await expect(draft).toBeFocused();
    await expect(editing.getByText('Les membres qui peuvent lire le Plan voient cette consigne.')).toBeVisible();
    await draft.fill(text);
    await save.click();
    await expect(editing.getByRole('status')).toHaveText('Consigne enregistrée.');
    await expect.poll(() => outlineEvents).toEqual([{ type: 'presentation-outline-instructions-changed' }]);
    const preview = readerPlan.locator('.presentation-outline-instruction-preview');
    await expect(preview).toHaveText(firstLine.slice(0, 160).trim());
    await expect(button(readerPlan, `Cadrer ${note.text}`)).toHaveAccessibleDescription(firstLine.slice(0, 160).trim());
    await expect(readerPlan.getByText(lastLine, { exact: true })).toHaveCount(0);
    await chooseOutlineAction(readerPlan, note.text, 'Lire la consigne', 'keyboard');
    await expect(reading.getByRole('heading')).toBeFocused();
    await expect(reading.locator('.presentation-outline-instruction-text')).toHaveText(text);
    // Le texte reste du texte : seule l’adresse écrite devient un lien, qui ne dit rien de cette page au site.
    await expect(reading.locator('b, iframe, img')).toHaveCount(0);
    const address = reading.locator('a');
    await expect(address).toHaveCount(1);
    await expect(address).toHaveText('https://example.invalid/preparation');
    await expect(address).toHaveAttribute('href', 'https://example.invalid/preparation');
    await expect(address).toHaveAttribute('target', '_blank');
    await expect(address).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(address).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect(reading.getByRole('textbox')).toHaveCount(0);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('consigne-plan-lecteur.png') });

    const { instruction, outlineVersion } = await (await owner.request.get(readPath, { headers })).json();
    const concurrent = 'Consigne modifiée dans une autre session.';
    const replaced = await owner.request.patch(instructionPath, { headers, data: {
      objectId: step.id, generation: step.generation, text: concurrent, expectedVersion: instruction.version,
      expectedOutlineVersion: outlineVersion, observedRevision: before.revision, draftScope: before.draftScope,
    } });
    expect(replaced.status()).toBe(200);
    await expect(reading.getByText(concurrent, { exact: true })).toBeVisible();
    await button(reading, 'Fermer la consigne').press('Enter');
    await expect(readerTrigger).toBeFocused();
    await draft.fill('Mon brouillon local');
    await save.click();
    await expect(editing.getByRole('alert')).toContainText('La consigne a changé');
    await expect(draft).toHaveText('Mon brouillon local');
    await button(editing, 'Remplacer la saisie par la consigne actuelle').click();
    await expect(draft).toHaveText(concurrent);

    await chooseOutlineAction(editorPlan, note.text, 'Retirer du plan');
    await expect(editing).toHaveCount(0);
    await expect(readerTrigger).toHaveCount(0);
    expect(await scene()).toEqual(before);
  } finally { await readerContext.close(); }
});

async function rightClickNote(page, view, center) {
  const surface = page.getByTestId('board-canvas');
  const bounds = await surface.boundingBox();
  expect(bounds).toBeTruthy();
  await surface.click({ button: 'right', position: {
    x: Math.round(bounds.width / 2 + (center.x - view.x) * view.zoom),
    y: Math.round(bounds.height / 2 + (center.y - view.y) * view.zoom),
  } });
  await expect(actions(page)).toBeVisible();
}

test('a native paragraph joins a sticky note in the outline and can be framed from its thumbnail', async ({ browser, baseURL, page: owner }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Paragraphes'), registerByApi(reader, 'Camille Lecture du paragraphe')]);
    const sticky = { id: randomUUID(), type: 'sticky', text: 'Post-it de décision', x: 90, y: 30, w: 158, h: 110 };
    const paragraph = { id: randomUUID(), type: 'text', text: 'Introduire le sujet\nPuis rappeler les décisions', x: -250, y: 25,
      w: 180, h: 88, textColor: '#1b5f54', fontSize: 24, textAlign: 'left', fontStyle: 'italic' };
    const title = 'Introduire le sujet Puis rappeler les décisions';
    const center = { x: paragraph.x + paragraph.w / 2, y: paragraph.y + paragraph.h / 2 };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Plan mixte', objects: [sticky, paragraph] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const outlinePath = `${path}/presentation-outline`;
    const url = `/?board=${board.id}`;
    await grantByApi(owner, board.id, email, 'viewer');
    expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    const scene = async () => {
      const { revision, draftScope, objects } = await (await owner.request.get(path)).json();
      return { revision, draftScope, objects };
    };
    const before = await scene();
    const { outline } = await (await owner.request.get(outlinePath, { headers })).json();
    expect((await owner.request.patch(outlinePath, { headers, data: {
      action: 'add', objectId: sticky.id, observedRevision: before.revision, expectedVersion: outline.version, draftScope: before.draftScope,
    } })).status()).toBe(200);

    const ownership = watchBoard(owner, path);
    const reading = watchBoard(reader, path);
    await Promise.all([owner.goto(url), reader.goto(url)]);
    await Promise.all([owner, reader].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    await Promise.all([ownership, reading].map(board => expect.poll(board.view).toMatchObject({ x: 0, y: 0, zoom: 1 })));
    await rightClickNote(owner, ownership.view(), center);
    const [added] = await Promise.all([
      owner.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === outlinePath),
      addToOutline(owner).then(command => command.click()),
    ]);
    expect(added.status()).toBe(200);
    expect(added.request().postDataJSON().kind).toBe('text');
    expect((await added.json()).outline.steps.at(-1)).toMatchObject({ id: paragraph.id, kind: 'text' });
    await rightClickNote(reader, reading.view(), center);
    await expect(await addToOutline(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');

    const [editorPlan, readerPlan] = await Promise.all([openPlan(owner), openPlan(reader)]);
    await chooseOutlineAction(editorPlan, title, 'Monter', 'keyboard');
    await expect(readerPlan.getByRole('listitem').first()).toContainText(title);
    await chooseOutlineAction(editorPlan, title, 'Ajouter la consigne');
    await editorPlan.getByRole('textbox', { name: 'Texte de la consigne' }).fill('Présenter le contexte.');
    await button(editorPlan, 'Enregistrer la consigne').click();
    await expect(readerPlan.getByText('Présenter le contexte.')).toBeVisible();

    await button(readerPlan, 'Tuiles').press('Enter');
    const tile = button(readerPlan, `Cadrer ${title}`);
    const thumbnail = tile.locator('.presentation-outline-paragraph');
    await expect(thumbnail).toHaveCSS('color', 'rgb(27, 95, 84)');
    await expect(thumbnail).toHaveCSS('font-style', 'italic');
    expect(await thumbnail.textContent()).toBe(paragraph.text);
    await expect(readerPlan.locator('.presentation-outline-note')).toHaveCount(1);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('plan-paragraphe-et-post-it.png') });
    await tile.press('Enter');
    await expect(readerPlan).toBeVisible();
    await expect(tile).toBeFocused();
    await expect.poll(() => cameraError(reader, reading.view(), center)).toBeLessThan(32);
    expect(await scene()).toEqual(before);
    expect(reading.writes).toEqual([]);
  } finally { await readerContext.close(); }
});

test('a reader can frame a pinned sticky note without changing the board', async ({ browser, baseURL, page: owner }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Sacha Propriétaire'), registerByApi(reader, 'Camille Lecture')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Point de décision', x: 80, y: 40, w: 160, h: 110,
      shape: 'ellipse', fill: '#b6e2d9', stickySketch: [[[200, 200], [600, 350]]] };
    const center = { x: note.x + note.w / 2, y: note.y + note.h / 2 };
    const fixture = await owner.request.post('/api/boards/import', { data: { name: 'Plan de recette', objects: [note] } });
    expect(fixture.status()).toBe(201);
    const { board } = await fixture.json();
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    await grantByApi(owner, board.id, email, 'viewer');
    expect((await owner.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    const scene = async () => {
      const response = await owner.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const initial = await scene();
    const ownership = watchBoard(owner, path);
    const reading = watchBoard(reader, path);
    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await owner.goto(url);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await expect.poll(ownership.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
    const empty = await openPlan(owner);
    await expect(empty.getByRole('status')).toHaveText(emptyPlan);
    await button(empty, 'Fermer le volet').click();

    await rightClickNote(owner, ownership.view(), center);
    const [added] = await Promise.all([
      owner.waitForResponse(response => response.request().method() === 'PATCH'
        && new URL(response.url()).pathname === path + '/presentation-outline', { timeout: 8000 }),
      addToOutline(owner).then(command => command.click()),
    ]);
    expect(added.status()).toBe(200);
    expect((await added.json()).outline.steps).toEqual([{ id: note.id, generation: expect.any(Number) }]);
    expect(await scene()).toEqual(initial);

    await reader.goto(url);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(reading.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
    await rightClickNote(reader, reading.view(), center);
    await expect(await addToOutline(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    const panel = await openPlan(reader);
    const listActions = await openOutlineActions(panel, note.text);
    await expect(listActions.getByRole('menuitem', { name: 'Retirer du plan', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    const frame = button(panel, `Cadrer ${note.text}`);
    await expect(frame).toBeEnabled();
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('plan-de-presentation.png') });
    const list = button(panel, 'Liste');
    const tiles = button(panel, 'Tuiles');
    await expect(list).toHaveAttribute('aria-pressed', 'true');
    await tiles.press('Enter');
    await expect(tiles).toHaveAttribute('aria-pressed', 'true');
    await expect(tiles).toBeFocused();
    const thumbnail = frame.locator('.presentation-outline-note');
    await expect(thumbnail).toHaveCSS('background-color', 'rgb(182, 226, 217)');
    await expect(thumbnail).toHaveCSS('border-radius', '50%');
    await expect(thumbnail.locator('svg polyline')).toHaveCount(1);
    const tileActions = await openOutlineActions(panel, note.text);
    await expect(tileActions.getByRole('menuitem', { name: 'Copier le lien', exact: true })).toBeVisible();
    await expect(tileActions.getByRole('menuitem', { name: 'Retirer du plan', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('tuiles-plan-de-presentation.png') });
    await list.press('Enter');
    await expect(list).toHaveAttribute('aria-pressed', 'true');
    await expect(list).toBeFocused();
    await expect(thumbnail).toHaveCount(0);
    await tiles.press('Enter');
    await reader.keyboard.press('Tab');
    await expect(frame).toBeFocused();
    await frame.press('Enter');
    await expect(panel).toBeVisible();
    await expect(frame).toBeFocused();
    await expect.poll(() => reading.view().zoom).toBeGreaterThan(1.2);
    await expect.poll(() => cameraError(reader, reading.view(), center)).toBeLessThan(32);
    expect(reading.writes).toEqual([]);
    expect(await scene()).toEqual(initial);

    // Le lecteur retrouve l'endroit qu'il venait de cadrer, pas la vue de départ.
    const framed = reading.view();
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(reading.view).toMatchObject({ x: expect.closeTo(framed.x, 1), y: expect.closeTo(framed.y, 1), zoom: framed.zoom });
    const reopened = await openPlan(reader);
    await expect(button(reopened, `Cadrer ${note.text}`)).toBeEnabled();
    const beforeClose = reading.view();
    await reader.evaluate(outlinePath => {
      const fetch = window.fetch.bind(window);
      const probe = window.__presentationOutlineRead = {};
      window.fetch = async function (url, init) {
        if (typeof url !== 'string' || new URL(url, location.href).pathname !== outlinePath || init?.method !== 'GET') {
          return fetch(url, init);
        }
        window.fetch = fetch;
        probe.signal = init.signal;
        const response = await fetch(url, init);
        probe.status = response.status;
        await new Promise(resolve => { probe.release = resolve; });
        probe.released = true;
        return response;
      };
    }, path + '/presentation-outline');
    const readWasCanceled = () => reader.evaluate(() => window.__presentationOutlineRead.signal?.aborted);
    try {
      await button(reopened, `Cadrer ${note.text}`).press('Enter');
      await expect.poll(() => reader.evaluate(() => window.__presentationOutlineRead.status)).toBe(200);
      expect(await readWasCanceled()).toBe(false);
      await button(reopened, 'Fermer le volet').click();
      await expect(reopened).toHaveCount(0);
      await expect.poll(readWasCanceled, { timeout: 2500 }).toBe(true);
    } finally { await reader.evaluate(() => window.__presentationOutlineRead.release?.()); }
    await expect.poll(() => reader.evaluate(() => window.__presentationOutlineRead.released)).toBe(true);
    await expect(button(reader, 'Options du tableau')).toBeFocused();
    expect(reading.view()).toEqual(beforeClose);
    expect(reading.writes).toEqual([]);

    const finalPlan = await openPlan(reader);
    await expect(button(finalPlan, `Cadrer ${note.text}`)).toBeEnabled();
    const editor = await openPlan(owner);
    await chooseOutlineAction(editor, note.text, 'Retirer du plan');
    await expect(editor.getByRole('status')).toHaveText(emptyPlan);
    await expect(finalPlan.getByRole('status')).toHaveText(emptyPlan);
    expect(await scene()).toEqual(initial);
    expect(reading.writes).toEqual([]);
  } finally { await readerContext.close(); }
});

test('reorders pinned notes by keyboard and projects the same order to the reader and tiles', async ({ browser, baseURL, page: owner }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  const delayedRead = Promise.withResolvers();
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Sacha Ordre'), registerByApi(reader, 'Camille Lecture du plan')]);
    const labels = ['Repère Alpha', 'Repère Bêta', 'Repère Gamma'];
    const notes = labels.map((text, index) => ({
      id: randomUUID(), type: 'sticky', text, x: (index - 1) * 195, y: 30, w: 158, h: 110,
    }));
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Ordre des repères', objects: notes } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = '/api/boards/' + board.id;
    const url = '/?board=' + board.id;
    const outlinePath = path + '/presentation-outline';
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    const pin = { 'X-Canevif-Account': user.id };
    async function scene() {
      const response = await owner.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects, draftScope } = await response.json();
      return { revision, objects, draftScope };
    }
    const before = await scene();
    const initial = await owner.request.get(outlinePath, { headers: pin });
    expect(initial.status()).toBe(200);
    let { outline } = await initial.json();
    for (const note of notes) {
      const added = await owner.request.patch(outlinePath, { headers: pin, data: {
        action: 'add', expectedVersion: outline.version, observedRevision: before.revision, objectId: note.id, draftScope: before.draftScope,
      } });
      expect(added.status()).toBe(200);
      ({ outline } = await added.json());
    }

    const editing = watchBoard(owner, path);
    const reading = watchBoard(reader, path);
    await owner.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([owner.goto(url), reader.goto(url)]);
    await Promise.all([owner, reader].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    const [editorPlan, readerPlan] = await Promise.all([openPlan(owner), openPlan(reader)]);

    async function expectOrder(plan, expected) {
      const rows = plan.getByRole('list', { name: 'Étapes du plan de présentation' });
      const entries = rows.getByRole('button', { name: /^Cadrer / });
      await expect(entries).toHaveCount(expected.length);
      for (const [index, label] of expected.entries()) await expect(entries.nth(index)).toHaveAccessibleName('Cadrer ' + label);
    }

    await Promise.all([editorPlan, readerPlan].map(plan => expectOrder(plan, labels)));
    await expect(button(editorPlan, 'Liste')).toHaveAttribute('aria-pressed', 'true');
    const firstActions = await openOutlineActions(editorPlan, labels[0]);
    await expect(firstActions.getByRole('menuitem', { name: 'Monter', exact: true })).toBeDisabled();
    await owner.keyboard.press('Escape');
    const lastActions = await openOutlineActions(editorPlan, labels[2]);
    await expect(lastActions.getByRole('menuitem', { name: 'Descendre', exact: true })).toBeDisabled();
    await owner.keyboard.press('Escape');
    const readerActions = await openOutlineActions(readerPlan, labels[0]);
    await expect(readerActions.getByRole('menuitem', { name: /^(Monter|Descendre|Retirer du plan)$/ })).toHaveCount(0);
    await reader.keyboard.press('Escape');

    await owner.route(`**${outlinePath}`, async route => {
      if (route.request().method() === 'GET') await delayedRead.promise;
      await route.continue();
    });

    const down = outlineActionsTrigger(editorPlan, labels[0]);
    await chooseOutlineAction(editorPlan, labels[0], 'Descendre', 'keyboard');
    const movedDown = [labels[1], labels[0], labels[2]];
    await expect(editorPlan.getByRole('status').filter({ hasText: 'Étape descendue dans le plan.' })).toBeVisible();
    await Promise.all([editorPlan, readerPlan].map(plan => expectOrder(plan, movedDown)));
    await expect(down).toBeFocused();

    const up = outlineActionsTrigger(editorPlan, labels[2]);
    const moveActions = await openOutlineActions(editorPlan, labels[2], 'keyboard');
    await moveActions.getByRole('menuitem', { name: 'Monter', exact: true }).press('Space');
    const movedUp = [labels[1], labels[2], labels[0]];
    await expect(editorPlan.getByRole('status').filter({ hasText: 'Étape montée dans le plan.' })).toBeVisible();
    await Promise.all([editorPlan, readerPlan].map(plan => expectOrder(plan, movedUp)));
    await expect(up).toBeFocused();
    delayedRead.resolve();

    for (const plan of [editorPlan, readerPlan]) {
      const tiles = button(plan, 'Tuiles');
      await tiles.press('Enter');
      await expect(tiles).toHaveAttribute('aria-pressed', 'true');
      await expectOrder(plan, movedUp);
    }
    const editorTileActions = await openOutlineActions(editorPlan, labels[2]);
    await expect(editorTileActions.getByRole('menuitem', { name: 'Monter', exact: true })).toBeEnabled();
    await expect(editorTileActions.getByRole('menuitem', { name: 'Descendre', exact: true })).toBeEnabled();
    await owner.keyboard.press('Escape');
    const readerTileActions = await openOutlineActions(readerPlan, labels[2]);
    await expect(readerTileActions.getByRole('menuitem', { name: /^(Monter|Descendre)$/ })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    const current = await owner.request.get(outlinePath, { headers: pin });
    expect(current.status()).toBe(200);
    expect((await current.json()).outline.steps.map(({ id }) => id)).toEqual([notes[1].id, notes[2].id, notes[0].id]);
    expect(await scene()).toEqual(before);
    expect(editing.writes).toEqual(['presentation-outline', 'presentation-outline']);
    expect(reading.writes).toEqual([]);
  } finally {
    delayedRead.resolve();
    await owner.unrouteAll({ behavior: 'wait' });
    await readerContext.close();
  }
});

test('un lecteur zone toute une zone depuis son unique repère et le retrait préserve le tableau', async ({ browser, baseURL, page }, testInfo) => {
  const reader = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  try {
    await registerByApi(page, 'Anne Plan');
    const objects = ['Destination', 'Étape suivante'].map((text, index) => ({
      id: randomUUID(), type: 'sticky', text, x: -375 + index * 240, y: 30, w: 152, h: 128,
    }));
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Coordination atelier', objects } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const path = '/api/boards/' + id;
    const url = '/?board=' + id;
    expect((await page.request.put(path + '/start-view', { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    await grantByApi(page, id, await registerByApi(reader, 'Camille Lecture'), 'viewer');
    const reading = watchBoard(reader, path);
    await page.goto(url);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    await canvas.press('Control+a');
    await canvas.press('Shift+F10');
    await (await contextCommand(actions(page), 'Zone')).press('Enter');
    const title = page.getByTestId('canvas-text-editor');
    await title.fill('Trajet du visiteur');
    await title.press('Enter');
    await expect(title).toHaveCount(0);
    const snapshot = async () => {
      const { revision, objects } = await (await page.request.get(path)).json();
      return { revision, objects };
    };
    await expect.poll(async () => (await snapshot()).objects.length).toBe(3);
    await expect.poll(async () => (await snapshot()).objects.find(object => object.type === 'frame').text).toBe('Trajet du visiteur');
    const initial = await snapshot();
    const area = initial.objects.find(object => object.type === 'frame');
    expect(initial.objects.filter(object => object.frameParentId === area.id)).toHaveLength(2);
    await expect(button(page, 'Couleur du fond de la zone')).toBeVisible();
    await canvas.press('Shift+F10');
    await expect(await addToOutline(page)).toBeVisible();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PATCH' && new URL(r.url()).pathname === path + '/presentation-outline'),
      addToOutline(page).then(command => command.press('Enter')),
    ]);
    expect(response.status()).toBe(200);
    expect(response.request().headers()['x-canevif-outline-frames']).toBe('1');
    expect((await response.json()).outline).toMatchObject({ framesSupported: true,
      steps: [{ id: area.id, generation: expect.any(Number), kind: 'frame' }] });
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const editor = await openPlan(page);
    const editorActions = await openOutlineActions(editor, area.text);
    await expect(editorActions.getByRole('menuitem', { name: 'Renommer', exact: true })).toBeVisible();
    await expect(editorActions.getByRole('menuitem', { name: 'Ajouter la consigne', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await reader.goto(url);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(reading.view).toMatchObject({ x: 0, y: 0, zoom: 1 });
    const panel = await openPlan(reader);
    const target = button(panel, 'Cadrer ' + area.text);
    await expect(target).toBeVisible();
    const readerActions = await openOutlineActions(panel, area.text);
    await expect(readerActions.getByRole('menuitem', { name: 'Retirer du plan', exact: true })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await button(panel, 'Tuiles').press('Enter');
    await expect(target.locator('.presentation-outline-area rect')).toHaveCount(2);
    await expect(target.locator('.presentation-outline-tile-title')).toHaveText(area.text);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('plan-zone.png') });
    await target.press('Enter');
    await expect(target).toBeFocused();
    await expect.poll(() => cameraError(reader, reading.view(), { x: area.x + area.w / 2, y: area.y + area.h / 2 })).toBeLessThan(32);
    const box = await reader.getByTestId('board-canvas').boundingBox();
    expect(area.w * reading.view().zoom).toBeLessThanOrEqual(box.width);
    expect(area.h * reading.view().zoom).toBeLessThanOrEqual(box.height);
    expect(reading.writes).toEqual([]);
    await chooseOutlineAction(editor, area.text, 'Retirer du plan');
    await expect(editor).toContainText(emptyPlan);
    await expect(await openPlan(reader)).toContainText(emptyPlan);
    expect(await snapshot()).toEqual(initial);
  } finally { await reader.close(); }
});

// Depuis la 1.0.6, l’étape suit la zone que le journal remet ; une autre zone du même identifiant n’en hérite pas.
for (const same of [true, false]) test(same ? 'une zone supprimée puis restaurée retrouve son étape, malgré un plan reçu en retard'
  : 'un plan reçu en retard ne réattribue pas le repère à une autre zone du même identifiant', async ({ browser, baseURL, page }) => {
  const reader = await browser.newPage({ baseURL, serviceWorkers: 'block' });
  let writer, release;
  try {
    await registerByApi(page, 'Anne Plan');
    const frame = { id: randomUUID(), type: 'frame', text: 'Étape initiale', x: -180, y: -70, w: 360, h: 140 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Plan partagé', objects: [frame] } });
    expect(imported.status()).toBe(201);
    const { board: { id } } = await imported.json();
    const path = '/api/boards/' + id;
    const plan = path + '/presentation-outline';
    await grantByApi(page, id, await registerByApi(reader, 'Camille Lecture'), 'viewer');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Paragraphs': '1' };
    const { revision, draftScope } = await (await page.request.get(path)).json();
    const { outline } = await (await page.request.get(plan, { headers })).json();
    expect((await page.request.patch(plan, { headers, data: {
      action: 'add', kind: 'frame', objectId: frame.id, observedRevision: revision, expectedVersion: outline.version, draftScope,
    } })).status()).toBe(200);
    const session = (await page.context().cookies()).find(cookie => cookie.name === 'canevif_session');
    writer = connectBoard(baseURL, id, `${session.name}=${session.value}`, [['account', user.id]]);
    await writer.open;
    await writer.next(message => message.type === 'snapshot');
    let applied = 0;
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== path + '/live') return;
      socket.on('framereceived', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'op') applied = message.revision;
      });
    });
    await reader.goto('/?board=' + id);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    let fetched = false;
    const wait = new Promise(resolve => { release = resolve; });
    await reader.route('**' + plan, async route => {
      const result = await route.fetch();
      fetched = true;
      await wait;
      await route.fulfill({ response: result });
    }, { times: 1 });
    const panel = await openPlan(reader);
    await expect.poll(() => fetched).toBe(true);
    const op = { id: randomUUID(), kind: 'delete', objectId: frame.id };
    writer.send({ type: 'op', op, draftScope });
    const deletion = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    expect(deletion.type).toBe('op');
    if (same) {
      const restored = await page.request.post(path + '/history/' + deletion.revision, { headers,
        data: { operationId: randomUUID(), draftScope } });
      expect(restored.status()).toBe(200);
    } else {
      const creation = { id: randomUUID(), kind: 'create', object: { ...frame, text: 'Autre zone' } };
      writer.send({ type: 'op', op: creation, draftScope });
      expect((await writer.next(message => message.op?.id === creation.id || message.opId === creation.id)).type).toBe('op');
    }
    await expect.poll(() => applied).toBe(deletion.revision + 1);
    release();
    if (same) await expect(button(panel, 'Cadrer ' + frame.text)).toBeEnabled();
    else {
      await expect(panel).toContainText(emptyPlan);
      for (const name of [frame.text, 'Autre zone']) await expect(button(panel, 'Cadrer ' + name)).toHaveCount(0);
    }
  } finally { release?.(); await writer?.close(); await reader.close(); }
});
