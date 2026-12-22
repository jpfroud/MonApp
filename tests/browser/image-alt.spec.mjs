import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { expectedDownloadFilename, grantByApi, openBoardSearch, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5R2LQAAAAASUVORK5CYII=';
const boardName = 'Image de recette';
const description = 'Schéma "Été" <relais> & d\'essai';
const sectionName = 'Texte alternatif de l’image';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const section = page => page.getByRole('region', { name: sectionName, exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function waitForBoard(page) {
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await showObjectProperties(page);
  await expect(section(page)).toBeVisible();
}

async function expectReader(page, text) {
  const properties = section(page);
  await expect(properties.getByText(text, { exact: true })).toBeVisible();
  await expect(properties.getByRole('combobox')).toHaveCount(0);
  await expect(properties.getByRole('textbox')).toHaveCount(0);
  await expect(properties.getByRole('button')).toHaveCount(0);
  await expect(button(page, 'Remplacer l’image')).toHaveCount(0);
}

async function exportedImage(page, browserName) {
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  const [download] = await Promise.all([
    page.waitForEvent('download'), button(page, 'Exporter en SVG').click(),
  ]);
  expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${boardName}.svg`, browserName));
  const markup = await readFile(await download.path(), 'utf8');
  const image = await page.evaluate(source => {
    const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
    const images = xml.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'image');
    const element = images[0];
    return {
      root: xml.documentElement.localName, count: images.length,
      href: element?.getAttributeNS('http://www.w3.org/1999/xlink', 'href'), role: element?.getAttribute('role'),
      label: element?.getAttribute('aria-label'), hidden: element?.getAttribute('aria-hidden'),
    };
  }, markup);
  expect(image).toMatchObject({ root: 'svg', count: 1, href: png });
  return { markup, image };
}

test('image descriptions are readable and export accessible names or explicit decorative state', async ({ page: owner, browser, baseURL, browserName }) => {
  test.setTimeout(80_000);
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  let writer;
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Noa Édition'), registerByApi(reader, 'Camille Lecture')]);
    const { user } = await json(await owner.request.get('/api/auth/me'));
    const original = { id: randomUUID(), type: 'image', x: 40, y: 60, w: 240, h: 140, url: png, text: 'Légende de l’image' };
    const imported = await owner.request.post('/api/boards/import', {
      headers: { 'X-MonApp-Account': user.id }, data: { name: boardName, importId: randomUUID(), objects: [original] },
    });
    const { board } = await json(imported, 201);
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const boardPath = `/api/boards/${board.id}`;
    const route = `/?board=${board.id}#object=${original.id}`;
    const snapshot = async page => json(await page.request.get(boardPath));
    const stored = async () => (await snapshot(reader)).objects.find(object => object.id === original.id);

    await owner.addInitScript(({ objectId, socketPath }) => {
      const send = WebSocket.prototype.send;
      window.observedImageAltEdits = new Map();
      WebSocket.prototype.send = function (frame) {
        if (typeof frame === 'string' && frame.startsWith('{') && new URL(this.url).pathname === socketPath) {
          const { type, op } = JSON.parse(frame);
          if (type === 'op' && op?.objectId === objectId && Object.hasOwn(op.patch ?? {}, 'imageAlt')) {
            window.observedImageAltEdits.set(op.id, { before: op.expectedImageAlt, after: op.patch.imageAlt });
          }
        }
        return send.call(this, frame);
      };
    }, { objectId: original.id, socketPath: `${boardPath}/live` });
    await Promise.all([owner.goto(route), reader.goto(route)]);
    await Promise.all([waitForBoard(owner), waitForBoard(reader)]);
    expect((await snapshot(owner)).board.role).toBe('owner');
    expect((await snapshot(reader)).board.role).toBe('viewer');
    expect(await stored()).toEqual(original);
    await expectReader(reader, 'Texte alternatif non renseigné.');

    const editor = section(owner);
    const mode = editor.getByRole('combobox', { name: 'Description de l’image', exact: true });
    const input = editor.getByRole('textbox', { name: 'Texte alternatif', exact: true });
    const save = button(editor, 'Enregistrer le texte alternatif');
    await expect(mode).toHaveValue('unset');
    await mode.selectOption('description');
    await input.fill(description.normalize('NFD'));
    await save.click();
    await expect.poll(stored).toEqual({ ...original, imageAlt: description });
    await expect(input).toHaveValue(description);
    await expectReader(reader, description);

    await openBoardSearch(reader);
    const outline = reader.locator('.outline-list');
    const describedItem = button(outline, `${description} Image`);
    await expect(describedItem).toBeVisible();
    await describedItem.focus();
    await describedItem.press('Enter');
    await showObjectProperties(reader);
    await expectReader(reader, description);

    const informative = await exportedImage(owner, browserName);
    expect(informative.markup).toContain('aria-label="Schéma &quot;Été&quot; &lt;relais&gt; &amp; d&apos;essai"');
    expect(informative.markup).not.toContain('<relais>');
    expect(informative.image).toMatchObject({ role: 'img', label: description, hidden: null });

    const otherDescription = 'Description publiée par un autre onglet';
    const kept = 'Description conservée après conflit';
    await input.fill(kept);
    const session = (await owner.context().cookies(baseURL)).find(cookie => cookie.name === 'monapp_session');
    expect(Boolean(session)).toBe(true);
    writer = connectBoard(baseURL, board.id, `${session.name}=${session.value}`);
    await writer.open;
    const { draftScope } = await writer.next(event => event.type === 'snapshot');
    expect(draftScope).toBeTruthy();
    const op = { id: randomUUID(), kind: 'update', objectId: original.id, expectedImageAlt: description, patch: { imageAlt: otherDescription } };
    writer.send({ type: 'op', draftScope, op });
    const committed = await writer.next(event => event.op?.id === op.id || event.opId === op.id);
    expect(committed.type).toBe('op');
    await expect(editor.getByRole('alert')).toHaveText('Le texte alternatif a changé pendant votre saisie.');
    await expect(input).toHaveValue(kept);
    await expect(save).toBeDisabled();
    await expectReader(reader, otherDescription);
    await button(editor, 'Garder ma saisie').click();
    await save.click();
    await expect.poll(stored).toEqual({ ...original, imageAlt: kept });
    await expectReader(reader, kept);

    await mode.selectOption('decorative');
    await save.click();
    await expect.poll(stored).toEqual({ ...original, imageAlt: '' });
    await expectReader(reader, 'Image décorative.');

    await button(owner, 'Annuler (Ctrl+Z)').click();
    await expect.poll(stored).toEqual({ ...original, imageAlt: kept });
    await button(owner, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(stored).toEqual({ ...original, imageAlt: '' });
    await expect.poll(() => owner.evaluate(() => [...window.observedImageAltEdits.values()])).toEqual([
      { before: null, after: description }, { before: otherDescription, after: kept }, { before: kept, after: '' },
      { before: '', after: kept }, { before: kept, after: '' },
    ]);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    await Promise.all([owner.reload(), reader.reload()]);
    await Promise.all([waitForBoard(owner), waitForBoard(reader)]);
    await expect(mode).toHaveValue('decorative');
    await expectReader(reader, 'Image décorative.');
    await openBoardSearch(reader);
    await expect(button(outline, 'Image décorative Image')).toBeVisible();
    const decorative = await exportedImage(owner, browserName);
    expect(decorative.image).toMatchObject({ role: null, label: null, hidden: 'true' });
    expect(decorative.markup).not.toContain(kept);
  } finally { await Promise.all([writer?.close(), readerContext.close()]); }
});
