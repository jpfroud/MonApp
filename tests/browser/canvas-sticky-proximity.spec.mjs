import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { choosePaletteCommand, createBoardByApi, registerByApi, showObjectProperties } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function open(page, id, zoom) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText(`${zoom * 100}%`);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  return async (x, y, text, beforeSave) => {
    const position = { x: box.width / 2 + x * zoom, y: box.height / 2 + y * zoom };
    await expect.poll(() => canvas.evaluate((surface, point) => {
      const rect = surface.getBoundingClientRect();
      return document.elementFromPoint(rect.x + point.x, rect.y + point.y) === surface;
    }, position)).toBe(true);
    await canvas.dblclick({ position });
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('');
    await page.keyboard.type(text);
    await expect(editor).toHaveValue(text);
    await beforeSave?.();
    await editor.press('Control+Enter');
    await expect(editor).toHaveCount(0);
    const read = async () => (await json(await page.request.get(`/api/boards/${id}`))).objects.find(note => note.text === text);
    await expect.poll(read).toBeTruthy();
    return read();
  };
}

test('double-click reuses only the nearby paper, with immediate editing and no change to the tool', async ({ page }) => {
  await registerByApi(page, 'Anne Série');
  const source = { id: randomUUID(), type: 'sticky', text: 'Source', x: -210, y: -120, w: 120, h: 120, shape: 'ellipse',
    color: '#bde9e1', fill: '#f5c8d3', tags: ['idée'], fontSize: 22, textColor: '#49236a', strokeWidth: 3 };
  const { board } = await json(await page.request.post('/api/boards/import', { data: {
    name: 'Série de post-it', objects: [source],
  } }), 201);
  const path = `/api/boards/${board.id}`;
  const { objects: originals } = await json(await page.request.get(path));
  expect(originals).toMatchObject([{ ...source, id: originals[0].id }]);
  await json(await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1.5 } }));
  // Hold the first creation to prove that even the first keystroke needs no server reply.
  let releaseCreate;
  await page.routeWebSocket(url => url.pathname === `${path}/live`, route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const { type, op } = JSON.parse(String(message));
      if (!releaseCreate && type === 'op' && op.kind === 'create') {
        releaseCreate = () => server.send(message);
      } else server.send(message);
    });
  });
  const create = await open(page, board.id, 1.5);
  const next = await create(-20, -60, 'Suite', async () => {
    await expect.poll(() => typeof releaseCreate).toBe('function');
    expect((await json(await page.request.get(path))).objects).toEqual(originals);
    releaseCreate();
  });
  expect(next).toMatchObject({ type: 'sticky', shape: 'ellipse', color: source.fill, w: 160, h: 160 });
  expect(next.id).not.toBe(originals[0].id);
  for (const field of ['tags', 'fontSize', 'textColor', 'strokeWidth', 'fill']) expect(next[field]).toBeUndefined();
  const far = await create(-320, 95, 'Autre');
  expect(far).toMatchObject({ type: 'sticky', w: 160, h: 160 });
  expect(far.shape).toBeUndefined();
  expect(far.color).not.toBe(source.fill);
  const { objects } = await json(await page.request.get(path));
  expect(objects).toHaveLength(3);
  expect(objects).toContainEqual(originals[0]);
});

test('dans une zone libre, un double-clic près d’un post-it en reprend aussi la couleur', async ({ page }) => {
  await registerByApi(page, 'Anne Zone');
  const headers = { 'X-Canevif-Account': (await json(await page.request.get('/api/auth/me'))).user.id };
  const area = { id: randomUUID(), type: 'frame', text: 'Ce qui nous a freinés', x: -300, y: -200, w: 700, h: 400 };
  const source = { id: randomUUID(), type: 'sticky', text: 'Source', x: -260, y: -120, w: 160, h: 160, fill: '#f5c8d3', frameParentId: area.id };
  const { board } = await json(await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Bilan', scene: { objects: [area, source], textFormats: [] } } }), 201);
  await json(await page.request.put(`/api/boards/${board.id}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } }));
  const create = await open(page, board.id, 1);
  expect(await create(-40, -40, 'Suite')).toMatchObject({ type: 'sticky', color: source.fill, frameParentId: area.id });
});

test('confirmed size wins over the adjacent round paper and is not changed by proximity', async ({ page }) => {
  await registerByApi(page, 'Anne Dimensions');
  const source = { id: randomUUID(), type: 'sticky', text: 'Repère', x: -220, y: -120, w: 160, h: 160, shape: 'ellipse', color: '#cbdcfa' };
  const { board } = await json(await page.request.post('/api/boards/import', { data: { name: 'Dimensions', objects: [source] } }), 201);
  const { user } = await json(await page.request.get('/api/auth/me'));
  const size = { w: 215, h: 128 };
  await page.addInitScript(({ userId, id, size }) => {
    localStorage.setItem(`canevif.sticky-size.v1:${JSON.stringify([userId, id])}`, JSON.stringify(size));
  }, { userId: user.id, id: board.id, size });
  await json(await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
  const create = await open(page, board.id, 1);
  const next = await create(-20, -60, 'Suite');
  expect(next).toMatchObject({ color: source.color, shape: 'ellipse', ...size });
  expect(await create(-350, 130, 'Autre')).toMatchObject({ color: '#fff1a5', ...size });
});

test('a double-click can follow a round grid note only within its own grid', async ({ page }) => {
  await registerByApi(page, 'Anne Grille');
  const id = await createBoardByApi(page, 'Apparence en grille');
  await json(await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } }));
  const create = await open(page, id, 1);
  await choosePaletteCommand(page, 'Zone en grille');
  await showObjectProperties(page, 'Disposition et position');
  await expect(page.getByRole('spinbutton', { name: 'Largeur', exact: true })).toHaveValue('420');
  await page.getByTestId('board-canvas').press('Control+Alt+KeyX');
  const field = page.getByTestId('canvas-text-editor');
  await expect(field).toBeFocused();
  await field.press('Escape');
  const { objects } = await json(await page.request.get(`/api/boards/${id}`));
  const first = objects.find(item => item.type === 'sticky');
  expect(first).toMatchObject({ shape: 'ellipse', w: 160, h: 160, frameParentId: expect.any(String) });
  const next = await create(first.x + 200, first.y + 75, 'Dans la grille');
  expect(next).toMatchObject({ shape: 'ellipse', w: 160, h: 160, frameParentId: first.frameParentId });
  const free = await create(first.x - 55, first.y + 95, 'Libre');
  expect(free).toMatchObject({ w: 160, h: 160 });
  expect(free.frameParentId).toBeUndefined();
  expect(free.shape).toBeUndefined();
});

test('a live replication restriction stops automatic paper reuse without blocking creation', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    await Promise.all([registerByApi(page, 'Anne Propriétaire'), registerByApi(member, 'Camille Édition')]);
    const { user } = await json(await page.request.get('/api/auth/me'));
    const { user: editor } = await json(await member.request.get('/api/auth/me'));
    const headers = { 'X-Canevif-Account': user.id };
    const { organization } = await json(await page.request.post('/api/organizations', { headers, data: { name: 'Équipe Post-it' } }), 201);
    const root = `/api/organizations/${organization.id}`;
    const ordinary = { id: 'ordinary', name: 'Interne', description: '', color: 'blue', guidelineUrl: null };
    const restricted = { ...ordinary, id: 'restricted', name: 'Restreint', color: 'red', restrictReplication: true };
    const { state } = await json(await page.request.put(`${root}/classification`, { headers,
      data: { expectedVersion: 0, catalog: { labels: [ordinary, restricted], defaultId: ordinary.id } },
    }));
    await json(await page.request.post(`${root}/classification/publish`, { headers, data: { expectedVersion: state.version } }));
    const { space } = await json(await page.request.post(`${root}/spaces`, { headers, data: { name: 'Salle' } }), 201);
    const { token } = await json(await page.request.post(`${root}/invites`, { headers }), 201);
    await json(await member.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editor.id}`, { headers, data: { role: 'editor' } }));
    const { board } = await json(await page.request.post('/api/boards', { headers, data: { name: 'Série', spaceId: space.id } }), 201);
    const path = `/api/boards/${board.id}`;
    await json(await page.request.put(`${path}/start-view`, { headers, data: { x: 0, y: 0, zoom: 1 } }));
    const create = await open(member, board.id, 1);
    await member.getByTestId('board-canvas').press('Control+Alt+KeyX');
    const field = member.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await field.press('Escape');
    expect(await create(120, 0, 'Autorisé')).toMatchObject({ shape: 'ellipse', w: 160, h: 160 });

    const { draftScope } = await json(await page.request.get(path, { headers }));
    const { classification } = await json(await page.request.get(`${path}/classification`, { headers }));
    await json(await page.request.put(`${path}/classification`, { headers, data: {
      draftScope, expectedVersion: classification.version, catalogVersion: classification.catalogVersion,
      labelId: restricted.id, reason: 'Vérifier le retrait du droit de copie.',
    } }));
    await expect(member.getByRole('banner').locator('.board-classification')).toHaveText('Restreint');
    const after = await create(-30, 120, 'Restreint');
    expect(after).toMatchObject({ w: 160, h: 160 });
    expect(after.shape).toBeUndefined();
  } finally { await context.close(); }
});
