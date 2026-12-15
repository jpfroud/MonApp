import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const origin = 'https://rich-text-recipe.example.test';

async function observeFormats(page, boardId, objectId) {
  const formats = [];
  await page.exposeFunction('captureCanevifLinkFormat', format => { formats.push(format); });
  await page.addInitScript(({ boardId, objectId }) => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        if (new URL(this.url).pathname !== `/api/boards/${boardId}/live`) return;
        this.addEventListener('message', ({ data }) => {
          if (typeof data !== 'string') return;
          const message = JSON.parse(data);
          if (message.type === 'op' && message.op?.objectId === objectId && Object.hasOwn(message, 'textFormat')) {
            void window.captureCanevifLinkFormat(message.textFormat);
          }
        });
      }
    };
  }, { boardId, objectId });
  return formats;
}

async function selectedRange(field, text, passage) {
  const start = text.indexOf(passage);
  expect(start).toBeGreaterThanOrEqual(0);
  const range = { start, end: start + passage.length };
  await field.focus();
  await field.evaluate((input, { start, end }) => input.setSelectionRange(start, end), range);
  await field.press('Shift');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(passage);
  return range;
}

test('a reader opens a linked passage deliberately and removing it keeps the other two destinations', async ({ page, browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL });
  const capture = process.env.CANEVIF_RICH_TEXT_CAPTURE === '1' && testInfo.project.name === 'chromium';
  try {
    const reader = await context.newPage();
    const requested = [];
    for (const [actor, target] of [['author', page.context()], ['reader', context]]) {
      await target.route(`${origin}/**`, async route => {
        const request = route.request();
        requested.push({ actor, url: request.url(), method: request.method(), referer: (await request.allHeaders()).referer });
        await route.fulfill({ contentType: 'text/html; charset=utf-8',
          body: '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>Destination de recette</title>' });
      });
    }
    await registerByApi(page, 'Anne Liens');
    const email = await registerByApi(reader, 'Camille Lecture des liens');
    const text = 'Consulter le guide et le bilan de réunion';
    const note = { id: randomUUID(), type: 'sticky', text, x: -94, y: -80, w: 188, h: 160 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Liens dans une note', objects: [note] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, email, 'viewer');
    const formats = await observeFormats(reader, board.id, note.id);
    const linkToNote = `${origin}/objet`;
    const guide = `${origin}/guide`;
    const minutes = `${origin}/bilan`;
    const focusedBoard = `/?board=${board.id}#object=${note.id}`;
    await Promise.all([page.goto(focusedBoard), reader.goto(focusedBoard)]);
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');

    const properties = await showObjectProperties(page, 'Étiquettes, liens et actions');
    const destination = properties.getByRole('region', { name: 'Lien associé', exact: true });
    await destination.getByRole('textbox', { name: 'Lien associé', exact: true }).fill(linkToNote);
    await button(destination, 'Enregistrer le lien').click();
    const readerProperties = await showObjectProperties(reader, 'Étiquettes, liens et actions');
    const objectLink = readerProperties.getByRole('link', { name: /^Ouvrir le lien associé/u });
    await expect(objectLink).toHaveAttribute('href', linkToNote);

    const field = page.getByTestId('canvas-text-editor');
    const textToolbar = page.getByRole('group', { name: 'Mise en forme du texte', exact: true });
    await button(page, 'Modifier le texte').click();
    await expect(field).toBeFocused();
    async function apply(passage, url) {
      const range = await selectedRange(field, text, passage);
      await button(textToolbar, 'Lien du texte').click();
      await page.getByRole('textbox', { name: 'Adresse du lien', exact: true }).fill(url);
      if (capture && passage === 'bilan') await page.screenshot({ path: testInfo.outputPath('lien-de-selection.png') });
      await button(page, 'Appliquer le lien').click();
      await expect(page.getByRole('textbox', { name: 'Adresse du lien', exact: true })).toHaveCount(0);
      return { ...range, link: url };
    }
    const first = await apply('guide', guide);
    const second = await apply('bilan', minutes);
    await button(textToolbar, 'Terminer').click();
    await expect(field).toHaveCount(0);
    await expect.poll(() => formats.at(-1)).toEqual({ version: 1, label: { basis: text, runs: [first, second] } });
    expect(requested).toEqual([]);

    const openLinks = button(reader, 'Liens du texte');
    await openLinks.press('Enter');
    const guideLink = reader.getByRole('link', { name: 'guide', exact: true });
    const minutesLink = reader.getByRole('link', { name: 'bilan', exact: true });
    await expect(guideLink).toHaveAttribute('href', guide);
    await expect(guideLink).toHaveAttribute('target', '_blank');
    await expect(guideLink).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(minutesLink).toHaveAttribute('href', minutes);
    if (capture) await reader.screenshot({ path: testInfo.outputPath('liens-du-texte.png') });
    await expect(guideLink).toBeFocused();
    await reader.keyboard.press('ArrowDown');
    await expect(minutesLink).toBeFocused();
    await reader.keyboard.press('ArrowUp');
    await expect(guideLink).toBeFocused();
    expect(requested).toEqual([]);
    const [opened] = await Promise.all([reader.waitForEvent('popup'), reader.keyboard.press('Enter')]);
    await expect(opened).toHaveTitle('Destination de recette');
    expect(await opened.evaluate(() => Boolean(window.opener))).toBe(false);
    await opened.close();
    expect(requested).toEqual([{ actor: 'reader', url: guide, method: 'GET', referer: undefined }]);

    await button(page, 'Modifier le texte').click();
    await selectedRange(field, text, 'guide');
    await button(textToolbar, 'Lien du texte').click();
    // The properties panel owns a separate, similarly named removal button for the object's link.
    await button(textToolbar, 'Retirer le lien').click();
    await button(textToolbar, 'Terminer').click();
    await expect(field).toHaveCount(0);
    await expect.poll(() => formats.at(-1)).toEqual({ version: 1, label: { basis: text, runs: [second] } });
    if (!(await minutesLink.isVisible())) await openLinks.press('Enter');
    await expect(guideLink).toHaveCount(0);
    await expect(minutesLink).toHaveAttribute('href', minutes);
    await expect(objectLink).toHaveAttribute('href', linkToNote);
    const durable = await page.request.get(path);
    expect(durable.ok()).toBe(true);
    const { objects } = await durable.json();
    expect(objects).toHaveLength(1);
    expect(objects[0]).toMatchObject({ ...note, linkUrl: linkToNote });
    expect(requested).toHaveLength(1);
  } finally { await context.close(); }
});
