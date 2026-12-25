import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { chooseContextCommand, grantByApi, registerByApi } from './support.mjs';

const label = 'Réactions du post-it';

async function openNoteReactions(page, boardId, entry = 'menu') {
  let publishedStartView = false;
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const { type, view } = JSON.parse(String(payload));
      if (type === 'view' && view.x === 0 && view.y === 0 && view.zoom === 1) publishedStartView = true;
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => publishedStartView).toBe(true);
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  const position = { x: bounds.width / 2, y: bounds.height / 2 };
  if (entry === 'toolbar') {
    await canvas.click({ position });
    const trigger = page.getByRole('button', { name: label, exact: true });
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    await trigger.press('Enter');
  } else {
    await canvas.click({ button: 'right', position });
    const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await chooseContextCommand(menu, label);
  }
  return page.getByRole('dialog', { name: label, exact: true });
}

/** Note la place de la réaction « Approuver » peinte sur le canevas. */
function exposeApprovalChip(page) {
  return page.addInitScript(() => {
    const prototype = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = prototype;
    prototype.clearRect = function (...args) {
      clearRect.apply(this, args);
      if (this.canvas.dataset.testid === 'board-canvas') delete this.canvas.dataset.fixtureClickChip;
    };
    prototype.fillText = function (text, x, y, ...args) {
      fillText.call(this, text, x, y, ...args);
      if (this.canvas.dataset.testid === 'board-canvas' && text.startsWith('👍 ')) {
        const { a, b, c, d, e, f } = this.getTransform();
        const ratio = this.canvas.width / this.canvas.getBoundingClientRect().width;
        this.canvas.dataset.fixtureClickChip = JSON.stringify({ text, x: (a * x + c * y + e) / ratio + 3, y: (b * x + d * y + f) / ratio });
      }
    };
  });
}

async function approvalChip(canvas) {
  const { x, y } = JSON.parse(await canvas.getAttribute('data-fixture-click-chip'));
  return { x, y };
}

test('a reader sees the confirmed count as another board member adds and removes a note reaction', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL });
  let collaborator;
  try {
    const viewer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noa Atelier'), registerByApi(viewer, 'Camille Lecture')]);
    const noteId = randomUUID();
    const seeded = await page.request.post('/api/boards/import', { data: { name: 'Post-it à réagir', objects: [
      { id: noteId, type: 'sticky', text: 'Préparer la décision', x: -100, y: -70, w: 200, h: 140 },
    ] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const start = await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
    expect(start.status()).toBe(200);
    await grantByApi(page, board.id, email, 'viewer');
    const author = await openNoteReactions(page, board.id, 'toolbar');
    await expect(author.getByRole('status')).toHaveText('0 réactions');
    await expect(author.getByText('Les membres du tableau voient qui a réagi.', { exact: true })).toBeVisible();
    await expect(author).toHaveClass('sticky-reaction-picker');
    await expect(author.getByRole('listitem')).toHaveCount(6);
    const reader = await openNoteReactions(viewer, board.id);
    const approve = author.getByRole('button', { name: /^Approuver/u });
    await expect(reader.getByRole('status')).toHaveText('0 réactions');
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await approve.press('Enter');
    await expect(approve).toHaveAttribute('aria-pressed', 'true');
    await expect(reader.getByRole('status')).toHaveText('1 réaction');
    await expect(reader.getByRole('listitem').getByText('Approuver', { exact: true })).toBeVisible();
    await expect(reader.getByRole('button', { name: /^Approuver/u })).toHaveCount(0);
    await approve.click();
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await expect(reader.getByRole('status')).toHaveText('0 réactions');
    await page.keyboard.press('Escape');
    await expect(author).toHaveCount(0);
    const trigger = page.getByRole('button', { name: label, exact: true });
    await expect(trigger).toBeFocused();

    await trigger.press('Enter');
    await expect(author.getByRole('status')).toHaveText('0 réactions');
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    collaborator = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await collaborator.open;
    const { draftScope } = await collaborator.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: noteId, patch: { x: 16_000 } };
    collaborator.send({ type: 'op', draftScope, op });
    await collaborator.next(message => message.type === 'op' && message.op.id === op.id);
    await expect(page.locator('.canevif-canvas__selection-toolbar')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(author).toHaveCount(0);
    await expect(page.getByTestId('board-canvas')).toBeFocused();
  } finally {
    collaborator?.close();
    await context.close();
  }
});

test('confirmed reaction chips are painted on visible notes before opening the accessible panel', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });
  try {
    const viewer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Malo Atelier'), registerByApi(viewer, 'Camille Lecture')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Préparer un retour', x: -110, y: -70, w: 220, h: 140 };
    const distant = { ...note, id: randomUUID(), text: 'Autre partie du tableau', x: 15_000 };
    const seeded = await page.request.post('/api/boards/import', { data: { name: 'Réactions visibles', objects: [note, distant] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const boardPath = `/api/boards/${board.id}`;
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    expect((await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, email, 'viewer');
    async function setReaction(objectId, kind, present = true) {
      const path = `${boardPath}/sticky-reactions/${objectId}`;
      const current = await page.request.get(`${path}?revision=0`, { headers });
      expect(current.status()).toBe(200);
      const { createdRevision } = await current.json();
      expect((await page.request.put(path, { headers, data: { kind, createdRevision, present } })).status()).toBe(200);
    }
    await setReaction(note.id, 'approve');
    await setReaction(distant.id, 'think');
    await viewer.addInitScript(() => {
      const prototype = CanvasRenderingContext2D.prototype;
      const { clearRect, fillText } = prototype;
      prototype.clearRect = function (...args) {
        clearRect.apply(this, args);
        if (this.canvas.dataset.testid === 'board-canvas') this.canvas.dataset.fixtureReactionPaint = '[]';
      };
      prototype.fillText = function (text, ...args) {
        fillText.call(this, text, ...args);
        if (this.canvas.dataset.testid !== 'board-canvas' || !/^[👍🎉🤔] \d+$/u.test(text)) return;
        const values = JSON.parse(this.canvas.dataset.fixtureReactionPaint ?? '[]');
        this.canvas.dataset.fixtureReactionPaint = JSON.stringify([...values, text]);
      };
    });
    const viewportRequests = [];
    viewer.on('websocket', socket => {
      socket.on('framesent', ({ payload }) => {
        const frame = JSON.parse(String(payload));
        if (frame.type === 'sticky-reaction-counts-watch' && frame.objectIds.length) viewportRequests.push(frame.objectIds);
      });
    });
    await viewer.bringToFront();
    await viewer.goto(`/?board=${board.id}`);
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    const canvas = viewer.getByTestId('board-canvas');
    const paint = (value) => expect(canvas).toHaveAttribute('data-fixture-reaction-paint', JSON.stringify(value));
    await paint(['👍 1']);
    expect(viewportRequests.at(-1)).toEqual([note.id]);
    await setReaction(note.id, 'celebrate');
    await paint(['👍 1', '🎉 1']);
    await setReaction(note.id, 'approve', false);
    await paint(['🎉 1']);

    const position = await canvas.boundingBox();
    await canvas.click({ position: { x: position.width / 2, y: position.height / 2 } });
    const accessible = viewer.getByRole('button', { name: label, exact: true });
    await expect(accessible).toHaveAttribute('aria-description', 'Célébrer 1');
    await accessible.press('Enter');
    const panel = viewer.getByRole('dialog', { name: label, exact: true });
    await expect(panel.getByRole('status')).toHaveText('1 réaction');
    await viewer.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    await accessible.press('Enter');
    await expect(panel.getByRole('status')).toHaveText('1 réaction');
    await expect(panel.getByRole('button', { name: /^Célébrer/u })).toHaveCount(0);

    const workshop = `${boardPath}/private-workshop`;
    const started = await page.request.post(workshop, { headers, data: { action: 'start', anonymous: true, allowOthersToClose: false } });
    expect(started.status()).toBe(200);
    await paint([]);
    await expect(accessible).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await expect(canvas).toBeFocused();
    const { round } = await started.json();
    expect((await page.request.post(workshop, { headers, data: { action: 'close', roundId: round.id } })).status()).toBe(200);
    await paint(['🎉 1']);
  } finally { await context.close(); }
});

test('the compact selection picker stays near the trigger and supports touch, outside dismissal and personal counts', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Ciel Atelier');
    const note = { id: randomUUID(), type: 'sticky', text: 'Choisir une réaction', x: -84, y: -64, w: 168, h: 128 };
    const seeded = await page.request.post('/api/boards/import', { data: { name: 'Réactions tactiles', objects: [note] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const boardPath = `/api/boards/${board.id}`;
    expect((await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const centre = { x: bounds.width / 2, y: bounds.height / 2 };
    await canvas.tap({ position: centre });
    const trigger = page.getByRole('button', { name: label, exact: true });
    await expect(trigger).toBeVisible();
    await trigger.tap();
    const panel = page.getByRole('dialog', { name: label, exact: true });
    await expect(panel.getByRole('status')).toHaveText('0 réactions');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => {
      const box = await panel.boundingBox();
      const anchor = await trigger.boundingBox();
      return Math.min(Math.abs(box.y + box.height - anchor.y), Math.abs(anchor.y + anchor.height - box.y));
    }).toBeLessThanOrEqual(10);
    const box = await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(7);
    expect(box.x + box.width).toBeLessThanOrEqual(383);
    expect(box.y).toBeGreaterThanOrEqual(7);
    expect(box.y + box.height).toBeLessThanOrEqual(837);
    const love = panel.getByRole('button', { name: /^J’adore/u });
    await love.tap();
    await expect(love).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('status')).toHaveText('1 réaction');
    expect((await love.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await canvas.tap({ position: { x: 25, y: bounds.height / 2 + 112 } });
    await expect(panel).toHaveCount(0);
    await canvas.tap({ position: centre });
    await trigger.tap();
    await expect(panel.getByRole('status')).toHaveText('1 réaction');
    await expect(love).toHaveAttribute('aria-pressed', 'true');
    await love.tap();
    await expect(panel.getByRole('status')).toHaveText('0 réactions');
    // Le panneau de la barre n’a pas de croix : son bouton le referme.
    await trigger.tap();
    await expect(panel).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  } finally { await context.close(); }
});

test('a painted emoji toggles directly and the keyboard panel preserves the same personal choice', async ({ browser, baseURL, page }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Malo Origine'), registerByApi(editor, 'Lou Édition')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Préparer un retour', x: -110, y: -70, w: 220, h: 140 };
    const seeded = await page.request.post('/api/boards/import', { data: { name: 'Clic sur les réactions', objects: [note] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const boardPath = `/api/boards/${board.id}`;
    const reactionPath = `${boardPath}/sticky-reactions/${note.id}`;
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const headers = { 'X-Canevif-Account': user.id };
    expect((await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, email, 'editor');
    const { createdRevision } = await (await page.request.get(`${reactionPath}?revision=0`, { headers })).json();
    expect((await page.request.put(reactionPath, { headers, data: { kind: 'approve', createdRevision, present: true } })).status()).toBe(200);

    await exposeApprovalChip(editor);
    const methods = [];
    editor.on('request', request => {
      // Survoler lit les noms ; seules les écritures changent une réaction.
      if (new URL(request.url()).pathname === reactionPath && request.method() !== 'GET') methods.push(request.method());
    });
    await editor.bringToFront();
    await editor.goto(`/?board=${board.id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const canvas = editor.getByTestId('board-canvas');
    await expect(canvas).toHaveAttribute('data-fixture-click-chip', /👍 1/u);
    const chip = () => approvalChip(canvas);
    const first = await chip();
    await canvas.hover({ position: first });
    await expect(canvas).toHaveCSS('cursor', 'pointer');
    const bounds = await canvas.boundingBox();
    await editor.mouse.down();
    await editor.mouse.move(bounds.x + first.x + 52, bounds.y + first.y + 5, { steps: 4 });
    await editor.mouse.up();
    expect(methods).toEqual([]);
    await canvas.click({ position: await chip() });
    await expect(canvas).toHaveAttribute('data-fixture-click-chip', /👍 2/u);
    await canvas.click({ position: await chip() });
    await expect(canvas).toHaveAttribute('data-fixture-click-chip', /👍 1/u);
    expect(methods).toEqual(['PATCH', 'PATCH']);
    await expect(editor.getByRole('dialog', { name: label, exact: true })).toHaveCount(0);

    const centre = { x: bounds.width / 2, y: bounds.height / 2 };
    await canvas.click({ position: centre });
    await editor.getByRole('button', { name: label, exact: true }).press('Enter');
    const panel = editor.getByRole('dialog', { name: label, exact: true });
    const approve = panel.getByRole('button', { name: /^Approuver/u });
    await expect(approve).toHaveAttribute('aria-pressed', 'false');
    await approve.press('Enter');
    await expect(approve).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('status')).toHaveText('2 réactions');
    await editor.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    await canvas.dblclick({ position: centre });
    await expect(editor.getByTestId('canvas-text-editor')).toBeVisible();
    await editor.keyboard.press('Escape');
    const readBoard = async () => await (await editor.request.get(boardPath)).json();
    await editor.mouse.move(bounds.x + centre.x, bounds.y + centre.y);
    await editor.mouse.down();
    await editor.mouse.move(bounds.x + centre.x + 55, bounds.y + centre.y - 20, { steps: 4 });
    await editor.mouse.up();
    await expect.poll(async () => (await readBoard()).objects.find(object => object.id === note.id).x).toBe(note.x + 55);
    expect(methods.filter(method => method === 'PATCH')).toHaveLength(3);
    await canvas.dblclick({ position: { x: centre.x - 245, y: centre.y + 60 } });
    await expect(editor.getByTestId('canvas-text-editor')).toBeVisible();
  } finally { await context.close(); }
});

test('survoler une réaction nomme les personnes sans ajouter la sienne, au clavier aussi, et un atelier privé n’en dit rien', async ({ browser, baseURL, page }) => {
  const contexts = await Promise.all(['Ana Martin', 'Karim Petit'].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce' })));
  try {
    const [reader, editor] = await Promise.all(contexts.map(context => context.newPage()));
    const [, readerEmail, editorEmail] = await Promise.all([registerByApi(page, 'Malo Origine'), registerByApi(reader, 'Ana Martin'), registerByApi(editor, 'Karim Petit')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Choisir une date', x: -110, y: -70, w: 220, h: 140 };
    const seeded = await page.request.post('/api/boards/import', { data: { name: 'Noms des réactions', objects: [note] } });
    expect(seeded.status()).toBe(201);
    const { board } = await seeded.json();
    const boardPath = `/api/boards/${board.id}`;
    const reactionPath = `${boardPath}/sticky-reactions/${note.id}`;
    expect((await page.request.put(`${boardPath}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await grantByApi(page, board.id, editorEmail, 'editor');
    for (const actor of [page, editor]) {
      const { user } = await (await actor.request.get('/api/auth/me')).json();
      const headers = { 'X-Canevif-Account': user.id };
      const { createdRevision } = await (await actor.request.get(`${reactionPath}?revision=0`, { headers })).json();
      expect((await actor.request.put(reactionPath, { headers, data: { kind: 'approve', createdRevision, present: true } })).status()).toBe(200);
    }

    const writes = [];
    for (const actor of [reader, editor]) {
      actor.on('request', request => {
        if (new URL(request.url()).pathname === reactionPath && request.method() !== 'GET') writes.push(request.method());
      });
      await exposeApprovalChip(actor);
      await actor.goto(`/?board=${board.id}`);
      await expect(actor.locator('#connection-status')).toContainText('En direct');
      await expect(actor.getByTestId('board-canvas')).toHaveAttribute('data-fixture-click-chip', /👍 2/u);
    }
    const names = actor => actor.getByRole('tooltip');
    const surface = editor.getByTestId('board-canvas');
    await surface.hover({ position: await approvalChip(surface) });
    await expect(names(editor)).toHaveText('👍 Vous et Malo Origine');
    const chip = await approvalChip(surface);
    const area = await surface.boundingBox();
    const bubble = await names(editor).boundingBox();
    expect(bubble.y).toBeGreaterThan(area.y + chip.y);
    await names(editor).hover();
    await expect(names(editor)).toBeVisible();
    await editor.keyboard.press('Escape');
    await expect(names(editor)).toHaveCount(0);

    const readerCanvas = reader.getByTestId('board-canvas');
    await readerCanvas.hover({ position: await approvalChip(readerCanvas) });
    await expect(names(reader)).toHaveText('👍 Karim Petit et Malo Origine');
    await expect(readerCanvas).not.toHaveCSS('cursor', 'pointer');
    const { user: author } = await (await page.request.get('/api/auth/me')).json();
    const authorReacts = async present => {
      const headers = { 'X-Canevif-Account': author.id };
      const { createdRevision } = await (await page.request.get(`${reactionPath}?revision=0`, { headers })).json();
      expect((await page.request.put(reactionPath, { headers, data: { kind: 'approve', createdRevision, present } })).status()).toBe(200);
    };
    await authorReacts(false);
    await expect(names(reader), 'un nom retiré quitte la bulle sans bouger le pointeur').toHaveText('👍 Karim Petit');
    await authorReacts(true);
    await expect(names(reader)).toHaveText('👍 Karim Petit et Malo Origine');
    await readerCanvas.hover({ position: { x: 300, y: 200 } });
    await expect(names(reader)).toHaveCount(0);
    expect(writes).toEqual([]);

    await surface.click({ position: { x: area.width / 2, y: area.height / 2 } });
    await editor.getByRole('button', { name: label, exact: true }).press('Enter');
    const palette = editor.getByRole('dialog', { name: label, exact: true });
    const approve = palette.getByRole('button', { name: /^Approuver/u });
    await expect(approve).toHaveAccessibleDescription('Vous et Malo Origine');
    await expect(palette.getByText('Vous et Malo Origine', { exact: true })).toBeVisible();
    await expect(palette.getByText('Les membres du tableau voient qui a réagi.', { exact: true })).toHaveCount(0);
    await approve.press('Enter');
    await expect(approve).toHaveAccessibleDescription('Malo Origine');
    await editor.keyboard.press('Escape');
    await expect(readerCanvas).toHaveAttribute('data-fixture-click-chip', /👍 1/u);
    await readerCanvas.click({ position: { x: area.width / 2, y: area.height / 2 } });
    await reader.getByRole('button', { name: label, exact: true }).press('Enter');
    const consulted = reader.getByRole('dialog', { name: label, exact: true });
    await expect(consulted.getByText('Malo Origine', { exact: true })).toBeVisible();
    await expect(consulted.getByRole('button')).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await readerCanvas.hover({ position: await approvalChip(readerCanvas) });
    await expect(names(reader)).toHaveText('👍 Malo Origine');

    const round = await page.request.post(`${boardPath}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } });
    expect(round.status()).toBe(200);
    await expect(readerCanvas).not.toHaveAttribute('data-fixture-click-chip', /👍/u);
    await expect(names(reader)).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
