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
