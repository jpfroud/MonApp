import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const controls = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const currentFrame = page => controls(page).getByRole('combobox', { name: 'Cadre présenté', exact: true });

test('the audience can edit or leave a live canvas interlude before the new host restores the same frame', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [editor, viewer] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, viewerEmail] = await Promise.all([
      registerByApi(page, 'Nora Présentation'), registerByApi(editor, 'Sacha Interlude'), registerByApi(viewer, 'Camille'),
    ]);
    const frames = ['Introduction', 'Décisions', 'Conclusion'].map((text, index) => ({
      id: randomUUID(), type: 'frame', x: 490 * index, y: 0, w: 350, h: 240, text,
    }));
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Présentation et édition en direct', objects: frames },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const { user: nextHost } = await (await editor.request.get('/api/auth/me')).json();
    await Promise.all([
      grantByApi(page, board.id, editorEmail, 'editor'), grantByApi(page, board.id, viewerEmail, 'viewer'),
    ]);
    const path = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    await Promise.all([page, editor, viewer].map(view => view.goto(url)));
    for (const view of [page, editor, viewer]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(frames[0].id);
    await button(editor, 'Rejoindre la présentation').click();
    await button(viewer, 'Rejoindre la présentation').click();
    await button(page, 'Cadre suivant').click();
    for (const view of [page, editor, viewer]) await expect(currentFrame(view)).toHaveValue(frames[1].id);
    await expect(button(editor, 'Ouvrir le canevas')).toHaveCount(0);
    await expect(button(viewer, 'Ouvrir le canevas')).toHaveCount(0);

    await button(page, 'Ouvrir le canevas').click();
    await expect(button(page, 'Revenir aux cadres')).toBeVisible();
    await expect(button(editor, 'Quitter la présentation')).toBeVisible();
    await expect(button(viewer, 'Quitter la présentation')).toBeVisible();
    for (const view of [editor, viewer]) {
      await expect(currentFrame(view)).toHaveCount(0);
      await expect(button(view, 'Revenir aux cadres')).toHaveCount(0);
      await expect(button(view, 'Passer la main')).toHaveCount(0);
    }
    await expect(button(viewer, 'Note (N)')).toBeDisabled();
    await button(editor, 'Note (N)').click();
    await editor.getByTestId('board-canvas').click({ position: { x: 350, y: 230 } });
    const note = editor.getByTestId('canvas-text-editor');
    await expect(note).toBeVisible();
    const contribution = 'Point ajouté pendant l’interlude';
    await note.fill(contribution);
    await note.press('Control+Enter');
    await expect.poll(async () => {
      const response = await viewer.request.get(path);
      expect(response.ok()).toBeTruthy();
      const { objects } = await response.json();
      return objects.filter(object => object.type === 'sticky').map(object => object.text);
    }).toEqual([contribution]);

    await button(page, 'Passer la main').click();
    const dialog = page.getByRole('dialog', { name: 'Passer la main', exact: true });
    await dialog.getByLabel('Éditeur en ligne').selectOption(nextHost.id);
    await button(dialog, 'Proposer le pilotage').click();
    await expect(button(viewer, 'Accepter le pilotage')).toHaveCount(0);
    await button(editor, 'Accepter le pilotage').click();
    await expect(button(editor, 'Revenir aux cadres')).toBeVisible();
    await expect(button(page, 'Revenir aux cadres')).toHaveCount(0);
    await expect(button(page, 'Quitter la présentation')).toBeVisible();
    await button(viewer, 'Quitter la présentation').click();
    await expect(button(viewer, 'Quitter la présentation')).toHaveCount(0);
    await expect(button(viewer, 'Options du tableau')).toBeVisible();

    await button(editor, 'Revenir aux cadres').click();
    await expect(currentFrame(editor)).toHaveValue(frames[1].id);
    await expect(currentFrame(page)).toHaveValue(frames[1].id);
    await expect(currentFrame(page)).toBeDisabled();
    await expect(currentFrame(viewer)).toHaveCount(0);
    await expect(button(viewer, 'Options du tableau')).toBeVisible();
    await button(editor, 'Cadre suivant').click();
    await expect(currentFrame(page)).toHaveValue(frames[2].id);
    await expect(currentFrame(viewer)).toHaveCount(0);
    await button(editor, 'Arrêter la présentation commune').click();
    for (const view of [page, editor, viewer]) await expect(controls(view)).toHaveCount(0);
    await expect(button(viewer, 'Rejoindre la présentation')).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
