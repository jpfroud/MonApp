import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { contextCommand, grantByApi, registerByApi, searchChoice, searchFamily } from './support.mjs';

test('a reader combines the latest confirmed editor and color filters without an author for imported notes', async ({ browser, page, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  const editorContext = await browser.newContext({ baseURL });
  const sockets = [];
  try {
    const reader = await readerContext.newPage();
    const editor = await editorContext.newPage();
    await reader.addInitScript(() => {
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...coordinates) {
        fillText.call(this, text, ...coordinates);
        if (text === 'Édition · Jules Propriétaire') document.documentElement.dataset.fixtureNoteEditorPainted = '1';
      };
    });
    const [, readerEmail, editorEmail] = await Promise.all([
      registerByApi(page, 'Jules Propriétaire'), registerByApi(reader, 'Camille Lecture'), registerByApi(editor, 'Malo Édition'),
    ]);
    const note = (text, x, color) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 230, h: 180, ...(color && { color }) });
    const edited = note('À actualiser', 0, '#ff0000');
    const imported = note('Note issue d’une archive', 260, '#ff0000');
    const other = note('La note jaune', 520);
    const response = await page.request.post('/api/boards/import', {
      data: { name: 'Dernier éditeur', objects: [edited, imported, other] },
    });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, readerEmail, 'viewer');
    await grantByApi(page, board.id, editorEmail, 'editor');
    async function connect(actor) {
      const session = (await actor.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
      expect(session).toBeTruthy();
      const live = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
      sockets.push(live);
      await live.open;
      const { draftScope } = await live.next(frame => frame.type === 'snapshot');
      return async (objectId, patch, expectedFrameLayout) => {
        const op = { id: randomUUID(), kind: 'update', objectId, patch, ...(expectedFrameLayout && { expectedFrameLayout }) };
        live.send({ type: 'op', draftScope, op });
        const result = await live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
        expect(result.type, result.message).toBe('op');
        return result.revision;
      };
    }
    const write = await connect(editor);
    const writeAsOwner = await connect(page);
    await write(edited.id, { text: 'Nouvelle idée' });
    await write(other.id, { text: 'Idée distincte' });
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.bringToFront();
    await reader.getByTestId('board-canvas').press('ControlOrMeta+f');
    const plan = reader.getByRole('complementary', { name: 'Rechercher', exact: true });
    const lastEditor = searchFamily(plan, 'Dernière modification par');
    const [unknown, malo, jules] = ['Attribution indisponible', 'Malo Édition', 'Jules Propriétaire'].map(name => searchChoice(plan, 'Dernière modification par', name));
    const rows = plan.locator('.outline-list li');
    await expect(unknown).toHaveAccessibleName('Attribution indisponible, 1 objet');
    await unknown.click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(imported.text);
    await expect(malo).toHaveAccessibleName('Malo Édition, 2 objets');
    await malo.click();
    await expect(malo).toHaveAttribute('aria-pressed', 'true');
    await expect(unknown).toHaveAttribute('aria-pressed', 'false');
    await expect(rows).toHaveCount(2);
    await searchChoice(plan, 'Couleur', '#ff0000').click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Nouvelle idée');
    await writeAsOwner(edited.id, { x: 8 });
    await expect(malo).toHaveAccessibleName('Malo Édition, 2 objets');
    const shapeRevision = await writeAsOwner(edited.id, { shape: 'ellipse' });
    await expect(malo).toHaveAccessibleName('Malo Édition, 1 objet');
    await expect(rows).toHaveCount(0);
    await write(edited.id, { stickySketch: [[[200, 320], [800, 570]]] }, {
      x: 8, y: 0, parentId: null, stickySketch: { observedRevision: shapeRevision, strokes: null },
    });
    await expect(malo).toHaveAccessibleName('Malo Édition, 2 objets');
    await expect(rows).toHaveCount(1);
    await writeAsOwner(edited.id, { text: 'Idée révisée' });
    await expect(malo).toHaveAccessibleName('Malo Édition, 1 objet');
    await expect(rows).toHaveCount(0);
    await expect(jules).toHaveAccessibleName('Jules Propriétaire, 1 objet');
    await jules.click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Idée révisée');

    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.bringToFront();
    const canvas = page.getByTestId('board-canvas');
    await canvas.press('ControlOrMeta+f');
    const ownerRows = page.getByRole('complementary', { name: 'Rechercher', exact: true }).locator('.outline-list li');
    await ownerRows.filter({ hasText: 'Idée révisée' }).getByRole('button').first().click();
    await canvas.press('Shift+F10');
    const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
    const setting = name => contextCommand(menu, name);
    const ownerRevision = (await (await page.request.get(`/api/boards/${board.id}`)).json()).revision;
    await (await setting('Afficher le dernier éditeur')).press('Enter');
    const badge = rows.first().getByText('Dernier éditeur : Jules Propriétaire', { exact: true });
    await expect(badge).toBeVisible();
    await expect(reader.locator('html')).toHaveAttribute('data-fixture-note-editor-painted', '1');
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.bringToFront();
    await reader.getByTestId('board-canvas').press('ControlOrMeta+f');
    await expect(rows.filter({ hasText: 'Idée révisée' }).getByText('Dernier éditeur : Jules Propriétaire', { exact: true })).toBeVisible();
    await expect(reader.locator('html')).toHaveAttribute('data-fixture-note-editor-painted', '1');
    await page.bringToFront();
    await canvas.press('Shift+F10');
    await (await setting('Masquer le dernier éditeur')).press('Enter');
    await expect(rows.filter({ hasText: 'Idée révisée' }).getByText('Dernier éditeur : Jules Propriétaire', { exact: true })).toHaveCount(0);
    expect((await (await page.request.get(`/api/boards/${board.id}`)).json()).revision).toBe(ownerRevision);
    const revoke = await page.request.delete(`/api/boards/${board.id}/share?email=${encodeURIComponent(readerEmail)}`);
    expect(revoke.ok()).toBe(true);
    await expect(lastEditor).toHaveCount(0);
  } finally { await Promise.all([...sockets.map(socket => socket.close()), readerContext.close(), editorContext.close()]); }
});
