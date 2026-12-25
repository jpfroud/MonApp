import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi, undoReady } from './support.mjs';

const fragmentType = 'application/x-canevif-rich-text+json';

async function selectRange(editor, start, end) {
  await editor.focus();
  await editor.evaluate((input, range) => input.setSelectionRange(...range), [start, end]);
  await editor.press('Shift');
}

/** Souligne le passage depuis la barre d’objet, puis referme le panneau. */
async function underline(page, pressed = true) {
  await withUnderline(page, async mark => {
    await mark.click();
    await expect(mark).toHaveAttribute('aria-pressed', String(pressed));
  });
}

async function withUnderline(page, use) {
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await bar.getByRole('button', { name: 'Format du texte', exact: true }).click();
  const panel = bar.getByRole('group', { name: 'Format du texte', exact: true });
  await use(panel.getByRole('button', { name: 'Souligner', exact: true }));
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

test('a fragment copied from a post-it keeps its selected styles in another post-it', async ({ browserName, page, context, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Le test utilise les permissions de presse-papiers de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  await registerByApi(page, 'Anne Fragment');
  const boardId = await createBoardByApi(page, 'Fragments de post-it');
  const formats = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'op' && Object.hasOwn(message, 'textFormat')) formats.push(message.textFormat);
    });
  });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const editor = page.getByTestId('canvas-text-editor');
  const selected = 'texte souligne';
  await canvas.dblclick({ position: { x: 230, y: 205 } });
  await editor.fill(`Avant ${selected} apres`);
  await selectRange(editor, 6, 6 + selected.length);
  await underline(page);
  await selectRange(editor, 6, 6 + selected.length);
  await editor.press('ControlOrMeta+c');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);

  await canvas.dblclick({ position: { x: 510, y: 270 } });
  await editor.fill('Cible : ');
  await selectRange(editor, 8, 8);
  await editor.press('ControlOrMeta+v');
  const text = `Cible : ${selected}`;
  await expect(editor).toHaveValue(text);
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect.poll(() => formats.find(format => format?.label.basis === text)?.label.runs).toEqual([
    { start: 8, end: text.length, underline: true },
  ]);
  const beforeUndo = formats.length;
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(() => formats.slice(beforeUndo)).toContain(null);
  const beforeRedo = formats.length;
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(() => formats.slice(beforeRedo).find(format => format?.label.basis === text)?.label.runs).toEqual([
    { start: 8, end: text.length, underline: true },
  ]);
});

test('a malformed rich fragment keeps the draft intact', async ({ page }) => {
  await registerByApi(page, 'Anne Fragment invalide');
  const boardId = await createBoardByApi(page, 'Refus atomique du collage');
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByTestId('board-canvas').dblclick({ position: { x: 245, y: 205 } });
  const editor = page.getByTestId('canvas-text-editor');
  await editor.fill('Le brouillon reste intact');
  await selectRange(editor, 3, 12);
  const prevented = await editor.evaluate((input, type) => {
    const data = new DataTransfer();
    data.setData('text/plain', 'mauvais fragment');
    data.setData(type, '{ invalide');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  }, fragmentType);
  expect(prevented).toBe(true);
  await expect(editor).toHaveValue('Le brouillon reste intact');
  await expect(page.getByText('Ce fragment Canevif ne peut pas être collé.', { exact: true })).toBeVisible();
});

test('classification protects selected text and clears a copied style held by the composer', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  const member = await memberContext.newPage();
  async function json(response, status = 200) {
    expect(response.status()).toBe(status);
    return response.json();
  }
  try {
    await registerByApi(page, 'Anne Propriétaire');
    await registerByApi(member, 'Camille Édition');
    const { user } = await json(await page.request.get('/api/auth/me'));
    const { user: editorUser } = await json(await member.request.get('/api/auth/me'));
    const headers = { 'X-Canevif-Account': user.id };
    const { organization } = await json(await page.request.post('/api/organizations', { headers, data: { name: 'Équipe Fragment' } }), 201);
    const root = `/api/organizations/${organization.id}`;
    const ordinary = { id: 'ordinary', name: 'Interne', description: '', color: 'blue', guidelineUrl: null };
    const restricted = { id: 'restricted', name: 'Restreint', description: '', color: 'red', guidelineUrl: null, restrictReplication: true };
    const { state: draft } = await json(await page.request.put(`${root}/classification`, { headers,
      data: { expectedVersion: 0, catalog: { labels: [ordinary, restricted], defaultId: ordinary.id } },
    }));
    await json(await page.request.post(`${root}/classification/publish`, { headers, data: { expectedVersion: draft.version } }));
    const { space } = await json(await page.request.post(`${root}/spaces`, { headers, data: { name: 'Atelier' } }), 201);
    const { token } = await json(await page.request.post(`${root}/invites`, { headers }), 201);
    await json(await member.request.post('/api/organization-invites/redeem', { data: { token } }));
    await json(await page.request.put(`/api/spaces/${space.id}/members/${editorUser.id}`, { headers, data: { role: 'editor' } }));
    const { board } = await json(await page.request.post('/api/boards', { headers, data: { name: 'Tableau restreint', spaceId: space.id } }), 201);
    await member.goto(`/?board=${board.id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await member.getByTestId('board-canvas').dblclick({ position: { x: 230, y: 205 } });
    const editor = member.getByTestId('canvas-text-editor');
    await editor.fill('Exemple synthétique');
    await selectRange(editor, 0, 7);
    await underline(member);
    await editor.press('ControlOrMeta+Alt+c');
    await expect(member.getByText('Style du texte copié.', { exact: true })).toBeVisible();
    const applyCopiedStyle = async applied => {
      await selectRange(editor, 8, 19);
      await editor.press('ControlOrMeta+Alt+v');
      await withUnderline(member, mark => expect(mark).toHaveAttribute('aria-pressed', String(applied)));
    };
    await applyCopiedStyle(true);
    await underline(member, false);
    const boardPath = `/api/boards/${board.id}`;
    async function classify(labelId) {
      const { draftScope } = await json(await page.request.get(boardPath, { headers }));
      const { classification } = await json(await page.request.get(`${boardPath}/classification`, { headers }));
      await json(await page.request.put(`${boardPath}/classification`, { headers, data: {
        draftScope, expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId,
        reason: 'Changement vérifié dans la recette du composeur.',
      } }));
    }
    const boardLabel = member.getByRole('banner').locator('.board-classification');
    await classify(restricted.id);
    await expect(boardLabel).toHaveText('Restreint');
    await applyCopiedStyle(false);
    for (const type of ['copy', 'cut']) {
      const observed = await editor.evaluate((input, name) => {
        const data = new DataTransfer();
        const event = new ClipboardEvent(name, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'clipboardData', { value: data });
        input.dispatchEvent(event);
        return { prevented: event.defaultPrevented, types: data.types };
      }, type);
      expect(observed).toEqual({ prevented: true, types: [] });
    }
    await expect(editor).toHaveValue('Exemple synthétique');
    await expect(member.getByText('La classification réserve la copie du contenu au propriétaire du tableau.', { exact: true })).toBeVisible();
    await classify(ordinary.id);
    await expect(boardLabel).toHaveText('Interne');
    await applyCopiedStyle(false);

    await editor.press('Escape');
    await expect(editor).toHaveCount(0);
    async function readArchive() {
      return json(await page.request.get(`${boardPath}/native-archive`, { headers: {
        ...headers, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1',
      } }));
    }
    const saved = await readArchive();
    const note = saved.objects.find(object => object.text === 'Exemple synthétique');
    const savedFormat = saved.textFormats.find(entry => entry.objectId === note.id);
    expect(savedFormat.format.label.runs[0]).toMatchObject({ start: 0, end: 7, underline: true });
    await classify(restricted.id);
    await expect(boardLabel).toHaveText('Restreint');
    const canvas = member.getByTestId('board-canvas');
    await canvas.press('Delete');
    await expect.poll(async () => (await readArchive()).objects.some(object => object.id === note.id)).toBe(false);
    await undoReady(member);
    await canvas.press('ControlOrMeta+z');
    await expect.poll(async () => (await readArchive()).textFormats.find(entry => entry.objectId === note.id)).toEqual(savedFormat);
  } finally { await memberContext.close(); }
});
