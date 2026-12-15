import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('a paragraph becomes a sticky in place with its styling and conversation intact', async ({ browser, baseURL, page }) => {
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Malo propriétaire'), registerByApi(member, 'Camille édition')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const object = { id: randomUUID(), type: 'text', text: 'Repère de décision', color: '#4e2889',
      linkUrl: 'https://example.test/decisions', x: -110, y: -70, w: 230, h: 140 };
    const format = { version: 1, label: { basis: object.text,
      runs: [{ start: 0, end: 6, underline: true, link: 'https://example.test/repere' }] } };
    const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1' };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Tableau de conversion',
      scene: { objects: [object], textFormats: [{ objectId: object.id, format }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'editor');
    const added = await page.request.post(path + '/comments', { data: { objectId: object.id, text: 'Commentaire conservé' } });
    expect(added.status()).toBe(201);
    const { comment } = await added.json();
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();
    const readArchive = async () => {
      const response = await page.request.get(path + '/native-archive', { headers });
      expect(response.status()).toBe(200);
      return response.json();
    };
    async function open(where) {
      await where.goto(`/?board=${board.id}`);
      await expect(where.locator('#connection-status')).toContainText('En direct');
      const canvas = where.getByTestId('board-canvas');
      const bounds = await canvas.boundingBox();
      return { canvas, point: { x: bounds.width / 2 + object.x + 120, y: bounds.height / 2 + object.y + 48 } };
    }

    const [memberView, ownerView] = await Promise.all([open(member), open(page)]);
    await memberView.canvas.click({ position: memberView.point });
    const toolbar = member.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await button(toolbar, 'Convertir en post-it').click();
    await expect(button(toolbar, 'Déplacer la note')).toBeVisible();
    const sticky = { ...before.objects[0], type: 'sticky', textColor: object.color, fill: '#fff1a5' };
    await expect.poll(async () => (await scene()).objects).toEqual([sticky]);
    expect((await scene()).revision).toBe(before.revision + 1);
    expect((await readArchive()).textFormats).toEqual([{ objectId: object.id, format }]);
    expect((await scene()).comments).toContainEqual(expect.objectContaining({ id: comment.id, objectId: object.id }));

    await ownerView.canvas.click({ button: 'right', position: ownerView.point });
    const ownerMenu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await ownerMenu.getByRole('menuitem', { name: 'Commenter la note', exact: true }).click();
    await expect(page.getByText('Commentaire conservé', { exact: true })).toBeVisible();

    const undo = button(member, 'Annuler (Ctrl+Z)');
    const redo = button(member, 'Rétablir (Ctrl+Maj+Z)');
    await undo.click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await redo.click();
    await expect.poll(async () => (await scene()).objects).toEqual([sticky]);
    await undo.click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await memberView.canvas.click({ button: 'right', position: memberView.point });
    const menu = member.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    await menu.getByRole('menuitem', { name: 'Convertir en post-it', exact: true }).click();
    await expect.poll(async () => (await scene()).objects).toEqual([sticky]);
    expect((await readArchive()).textFormats).toEqual([{ objectId: object.id, format }]);
  } finally { await memberContext.close(); }
});

test('a sticky becomes a paragraph from the context menu and history restores its exact appearance', async ({ page }) => {
  await registerByApi(page, 'Malo post-it');
  const note = { id: randomUUID(), type: 'sticky', text: 'Repère à transformer', color: '#fce27d',
    shape: 'ellipse', fontSize: 24, tags: [], x: -110, y: -70, w: 230, h: 140 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Tableau de conversion', objects: [note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const scene = async () => (await page.request.get(path)).json();
  const before = await scene();
  const { color, tags, ...kept } = before.objects[0];
  expect(color).toBe(note.color);
  expect(tags).toEqual([]);
  const paragraph = { ...kept, type: 'text' };
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const bounds = await canvas.boundingBox();
  const point = { x: bounds.width / 2 + note.x + note.w / 2, y: bounds.height / 2 + note.y + note.h / 2 };
  await canvas.click({ button: 'right', position: point });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await menu.getByRole('menuitem', { name: 'Convertir en paragraphe', exact: true }).click();
  await expect(button(page, 'Convertir en post-it')).toBeVisible();
  await expect.poll(async () => (await scene()).objects).toEqual([paragraph]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
  const more = button(page, 'Plus d’actions pour la note');
  await more.press('Enter');
  await expect(menu.getByRole('menuitem', { name: 'Convertir en paragraphe', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
  await expect(button(page, 'Convertir en post-it')).toBeVisible();
  await expect.poll(async () => (await scene()).objects).toEqual([paragraph]);
  await canvas.focus();
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await scene()).objects.map(({ type }) => type)).toEqual(['text', 'text']);
});

for (const [type, target] of [['rect', 'sticky'], ['ellipse', 'sticky'], ['rect', 'text'], ['ellipse', 'text']]) {
  const name = target === 'sticky' ? 'sticky' : 'paragraph';
  test(`a simple ${type} becomes a ${name} and history restores its native outline and label`, async ({ page }) => {
    await registerByApi(page, 'Noa forme');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const object = { id: randomUUID(), type, text: 'Repère à transformer', color: '#5739a5', linkUrl: 'https://example.test/forme',
      strokeWidth: 3, x: -110, y: -70, w: 230, h: 140,
      ...(target === 'text' && type === 'rect' && { shape: 'rounded-rectangle', fill: '#ffffff', stroke: '#111111',
        fontSize: 21, textColor: '#0b6d77', textAlign: 'center', fontStyle: 'italic' }) };
    const format = { version: 1, label: { basis: object.text,
      runs: [{ start: 0, end: 6, underline: true, link: 'https://example.test/repere' }] } };
    const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1',
      'X-MonApp-Native-Archive-Shape-Labels': '1' };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Tableau de conversion',
      scene: { objects: [object], textFormats: [{ objectId: object.id, format }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();
    const { color, stroke, strokeWidth, fill, shape, ...label } = before.objects[0];
    const converted = target === 'sticky'
      ? { ...before.objects[0], type: 'sticky', textAlign: 'left', fill: '#fff1a5', stroke: color,
        ...(type === 'ellipse' && { shape: 'ellipse' }) }
      : { ...label, type: 'text', fontSize: object.fontSize ?? 17, textColor: object.textColor ?? '#29263d' };
    const archive = async () => {
      const request = await page.request.get(path + '/native-archive', { headers });
      expect(request.status()).toBe(200);
      return request.json();
    };
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const point = { x: bounds.width / 2 + object.x + object.w / 2, y: bounds.height / 2 + object.y + object.h / 2 };
    const action = target === 'sticky' ? 'Convertir en post-it' : 'Convertir en paragraphe';
    const other = target === 'sticky' ? 'Convertir en paragraphe' : 'Convertir en post-it';
    if (type === 'rect') {
      await canvas.click({ position: point });
      await expect(button(page, other)).toBeVisible();
      await button(page, action).click();
    } else {
      await canvas.click({ button: 'right', position: point });
      const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      await expect(menu.getByRole('menuitem', { name: other, exact: true })).toBeVisible();
      await menu.getByRole('menuitem', { name: action, exact: true }).click();
    }
    if (target === 'sticky') {
      await button(page, 'Plus d’actions pour la note').press('Enter');
      const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      await expect(menu.getByRole('menuitem', { name: 'Convertir en forme', exact: true })).toBeVisible();
      await expect(menu.getByRole('menuitem', { name: other, exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      await expect(button(page, 'Convertir en forme')).toBeVisible();
      await expect(button(page, other)).toBeVisible();
    }
    await expect.poll(async () => (await scene()).objects).toEqual([converted]);
    expect((await scene()).revision).toBe(before.revision + 1);
    expect((await archive()).textFormats).toEqual([{ objectId: object.id, format }]);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect(button(page, action)).toBeVisible();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    expect((await archive()).textFormats).toEqual([{ objectId: object.id, format }]);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual([converted]);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    await canvas.focus();
    await page.keyboard.press('Control+d');
    await expect.poll(async () => (await scene()).objects.map(({ type }) => type)).toEqual([type, type]);
  });
}

for (const [source, target] of [['text', 'rect'], ['sticky', 'ellipse']]) {
  test(`a ${source} can become a ${target} through the two-choice menu and revert exactly`, async ({ page }) => {
    await registerByApi(page, 'Malo conversion');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const text = 'Repère à transformer';
    const color = source === 'text' ? '#5739a5' : '#fce27d';
    const object = { id: randomUUID(), type: source, text, color, x: -110, y: -70, w: 230, h: 140,
      linkUrl: 'https://example.test/forme', ...(source === 'sticky' && { tags: [] }) };
    const format = { version: 1, label: { basis: text, runs: [{ start: 0, end: 6, underline: true, link: 'https://example.test/repere' }] } };
    const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1',
      'X-MonApp-Native-Archive-Shape-Labels': '1' };
    const imported = await page.request.post('/api/boards/import', { headers, data: {
      format: 'canevif-board', version: 2, name: 'Tableau de conversion',
      scene: { objects: [object], textFormats: [{ objectId: object.id, format }] },
    } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    const scene = async () => (await page.request.get(path)).json();
    const before = await scene();
    const { color: originalColor, tags, ...kept } = before.objects[0];
    expect(originalColor).toBe(color);
    expect(tags).toEqual(source === 'sticky' ? [] : undefined);
    const expected = source === 'sticky'
      ? { ...kept, type: 'ellipse', shape: 'ellipse', fill: color, stroke: '#25244614', strokeWidth: 1, textAlign: 'center' }
      : { ...kept, type: 'rect', shape: 'rectangle', textColor: color };

    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const point = { x: bounds.width / 2 + object.x + object.w / 2, y: bounds.height / 2 + object.y + object.h / 2 };
    if (source === 'text') {
      await canvas.click({ position: point });
      await expect(button(page, 'Convertir en post-it')).toBeVisible();
      const trigger = button(page, 'Convertir en forme');
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    } else {
      await canvas.click({ button: 'right', position: point });
      const actions = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      await expect(actions.getByRole('menuitem', { name: 'Convertir en paragraphe', exact: true })).toBeVisible();
      await actions.getByRole('menuitem', { name: 'Convertir en forme', exact: true }).click();
    }
    const chooser = page.getByRole('menu', { name: 'Convertir en forme', exact: true });
    await expect(chooser.getByRole('menuitem', { name: 'Rectangle', exact: true })).toBeVisible();
    await expect(chooser.getByRole('menuitem', { name: 'Ellipse', exact: true })).toBeVisible();
    await chooser.getByRole('menuitem', { name: target === 'rect' ? 'Rectangle' : 'Ellipse', exact: true }).click();
    await expect(button(page, 'Convertir en post-it')).toBeVisible();
    await expect.poll(async () => (await scene()).objects).toEqual([expected]);
    const archive = async () => (await page.request.get(path + '/native-archive', { headers })).json();
    expect((await archive()).textFormats).toEqual([{ objectId: object.id, format }]);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual(before.objects);
    if (source === 'sticky') {
      await button(page, 'Plus d’actions pour la note').press('Enter');
      const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      await expect(menu.getByRole('menuitem', { name: 'Convertir en forme', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
    } else await expect(button(page, 'Convertir en forme')).toBeVisible();
    expect((await archive()).textFormats).toEqual([{ objectId: object.id, format }]);
    await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(async () => (await scene()).objects).toEqual([expected]);
  });
}
