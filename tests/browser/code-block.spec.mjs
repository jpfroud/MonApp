import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const dialogFor = view => view.getByRole('dialog', { name: 'Bloc de code', exact: true });
const code = view => view.getByRole('textbox', { name: 'Code', exact: true });
const save = view => button(view, 'Enregistrer le code');

async function openBoard(view, boardId, objectId) {
  await view.goto(`/?board=${boardId}${objectId ? `#object=${objectId}` : ''}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

async function openFromProperties(view, label = 'Modifier le code') {
  await button(view.getByRole('complementary', { name: 'Propriétés', exact: true }), label).click();
  const dialog = dialogFor(view);
  await expect(code(dialog)).toBeFocused();
  return dialog;
}

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function download(view, exportLabel) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Exporter');
  const [file] = await Promise.all([view.waitForEvent('download'), button(view, exportLabel).click()]);
  return readFile(await file.path(), 'utf8');
}

test('a code block preserves literal source through keyboard edits, undo and portable exports', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Lina Développeuse'), registerByApi(reader, 'Noé Lecteur')]);
    const boardId = await createBoardByApi(page, 'Notes techniques');
    await grantByApi(page, boardId, readerEmail, 'viewer');
    await openBoard(page, boardId);
    const canvas = page.getByTestId('board-canvas');
    await canvas.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Palette de commandes', exact: true });
    await palette.getByRole('searchbox', { name: 'Rechercher une commande', exact: true }).fill('Bloc de code');
    await button(palette, 'Bloc de code').click();
    const area = await canvas.boundingBox();
    expect(area).toBeTruthy();
    await canvas.click({ position: { x: Math.round(area.width * .22), y: Math.round(area.height * .23) } });
    const editor = dialogFor(page);
    const input = code(editor);
    await expect(input).toBeFocused();
    await expect.poll(async () => (await snapshot(page, boardId)).objects).toMatchObject([{ type: 'code', text: '' }]);

    const line = '  const texte = "<marqueur>&";';
    const next = 'afficher("Équipe");';
    const source = `${line}\n\t${next}\n`;
    await input.fill(line);
    await input.press('End');
    await input.press('Enter');
    await expect(input).toHaveValue(`${line}\n`);
    await input.fill(source);
    await input.press('Control+Enter');
    await expect(editor).toHaveCount(0);
    const committed = await snapshot(page, boardId);
    expect(committed.objects).toMatchObject([{ type: 'code', text: source }]);
    const [block] = committed.objects;

    await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
    await canvas.press('Control+z');
    await expect.poll(() => snapshot(page, boardId)).toMatchObject({ revision: committed.revision + 1, objects: [{ ...block, text: '' }] });
    await expect(button(page, 'Rétablir (Ctrl+Maj+Z)')).toBeEnabled();
    await canvas.press('Control+Shift+z');
    await expect.poll(() => snapshot(page, boardId)).toMatchObject({ revision: committed.revision + 2, objects: [block] });

    await openBoard(reader, boardId, block.id);
    const readonly = await openFromProperties(reader, 'Lire le code');
    await expect(code(readonly)).toHaveValue(source);
    await expect(code(readonly)).not.toBeEditable();
    await expect(save(readonly)).toHaveCount(0);

    const portable = JSON.parse(await download(page, 'Exporter le tableau (JSON)'));
    expect(portable).toMatchObject({ revision: committed.revision + 2, objects: [{ id: block.id, type: 'code', text: source }] });
    const svg = await download(page, 'Exporter en SVG');
    expect(svg).toContain('&lt;marqueur&gt;&amp;');
    const scene = await page.evaluate(markup => {
      const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
      const source = [...document.querySelectorAll('text')].find(node => node.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'space') === 'preserve');
      return {
        parsed: !document.querySelector('parsererror'),
        markup: document.querySelectorAll('marqueur, script, foreignObject').length,
        clip: source?.getAttribute('clip-path'),
        lines: [...(source?.querySelectorAll('tspan') ?? [])].map(node => node.textContent),
      };
    }, svg);
    expect(scene).toEqual({ parsed: true, markup: 0, clip: expect.stringMatching(/^url\(#/u), lines: [line, `    ${next}`, ''] });
  } finally {
    await context.close();
  }
});

test('a concurrent code edit keeps the local draft until the editor chooses which text to use', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const [, peerEmail] = await Promise.all([registerByApi(page, 'Lina Développeuse'), registerByApi(peer, 'Mika Éditeur')]);
    const block = { id: randomUUID(), type: 'code', x: 10, y: 20, w: 410, h: 236, text: '  const initial = 0;' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Relecture de code', objects: [block] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, peerEmail, 'editor');
    const before = await snapshot(page, board.id);
    await Promise.all([openBoard(page, board.id, block.id), openBoard(peer, board.id, block.id)]);
    const [mine, theirs] = await Promise.all([openFromProperties(page), openFromProperties(peer)]);
    await expect(code(mine)).toHaveValue(block.text);
    await expect(code(theirs)).toHaveValue(block.text);

    async function commitPeer(text) {
      await code(theirs).fill(text);
      await save(theirs).click();
      await expect(theirs).toHaveCount(0);
    }

    async function expectConflict(draft) {
      await expect(mine.getByText('Le code a changé sur le tableau. Votre texte est encore dans l’éditeur.', { exact: true })).toBeVisible();
      await expect(code(mine)).toHaveValue(draft);
      await expect(save(mine)).toBeDisabled();
    }

    const discarded = '  const proposition = 1;';
    const current = '\tconst partagé = 2;';
    await code(mine).fill(discarded);
    await commitPeer(current);
    await expectConflict(discarded);
    await button(mine, 'Charger la version actuelle').click();
    await expect(code(mine)).toHaveValue(current);
    await expect(save(mine)).toBeDisabled();

    const kept = '  const proposition = 3;\n\tvalider(proposition);';
    const remote = '  const partagé = 4;';
    await code(mine).fill(kept);
    await openFromProperties(peer);
    await commitPeer(remote);
    await expectConflict(kept);
    await button(mine, 'Conserver mon texte').click();
    await expect(code(mine)).toHaveValue(kept);
    await expect(save(mine)).toBeEnabled();
    expect(await snapshot(page, board.id)).toMatchObject({ revision: before.revision + 2, objects: [{ ...block, text: remote }] });

    await save(mine).click();
    await expect(mine).toHaveCount(0);
    expect(await snapshot(page, board.id)).toMatchObject({ revision: before.revision + 3, objects: [{ ...block, text: kept }] });
    const updated = await openFromProperties(peer);
    await expect(code(updated)).toHaveValue(kept);
  } finally {
    await context.close();
  }
});
