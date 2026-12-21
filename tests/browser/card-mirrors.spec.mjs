import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const plan = page => page.getByRole('complementary', { name: 'Plan du tableau', exact: true });
const label = scope => scope.getByRole('textbox', { name: 'Texte', exact: true });
const horizontal = scope => scope.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const place = scope => button(scope, 'Poser une carte synchronisée');
const goToSource = scope => button(scope, 'Aller à la carte source');

test('editing a synchronized card writes to its source while its position and the planning row stay independent', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 850 } });
  try {
    await page.setViewportSize({ width: 1280, height: 850 });
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Nora'), registerByApi(reader, 'Sam')]);
    const source = {
      id: randomUUID(), type: 'card', x: 40, y: 60, w: 228, h: 125, text: 'Préparer la validation',
      cardDescription: 'Vérifier les chiffres.', cardStatus: 'doing', cardEstimate: 4,
    };
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Suivi de la validation', objects: [source] },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'viewer');
    const boardPath = `/api/boards/${board.id}`;
    const url = `/?board=${board.id}`;
    const snapshot = async () => {
      const response = await reader.request.get(boardPath);
      expect(response.status()).toBe(200);
      return response.json();
    };
    await Promise.all([page.goto(`${url}#object=${source.id}`), reader.goto(url)]);
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');
    const authorProps = properties(page);
    await expect(label(authorProps)).toHaveValue(source.text);
    const initialRevision = (await snapshot()).revision;
    await place(authorProps).press('Enter');
    await expect(authorProps.getByText('Carte synchronisée', { exact: true })).toBeVisible();
    await expect(goToSource(authorProps)).toBeVisible();
    await expect.poll(async () => (await snapshot()).revision).toBe(initialRevision + 1);
    const withMirror = await snapshot();
    expect(withMirror.objects).toHaveLength(2);
    const mirror = withMirror.objects.find(object => object.cardMirrorOf === source.id);
    expect(mirror).toMatchObject({ type: 'card', cardMirrorOf: source.id });
    expect(mirror.id).not.toBe(source.id);
    expect(mirror.x).not.toBe(source.x);
    expect(mirror.text).toBeUndefined();

    await expect(button(plan(reader), `${source.text} Carte`)).toBeVisible();
    await button(plan(reader), `${source.text} Carte synchronisée`).click();
    const readerProps = properties(reader);
    await expect(readerProps.getByText('Carte synchronisée', { exact: true })).toBeVisible();
    await expect(label(readerProps)).toHaveValue(source.text);
    await expect(label(readerProps)).not.toBeEditable();
    await expect(place(readerProps)).toHaveCount(0);

    const updatedText = 'Validation commune confirmée';
    await page.evaluate(path => {
      const sendOriginal = WebSocket.prototype.send;
      window.cardMirrorOperations = [];
      WebSocket.prototype.send = function (payload) {
        if (typeof payload === 'string' && new URL(this.url).pathname === path) {
          const event = JSON.parse(payload);
          if (event.type === 'op') window.cardMirrorOperations.push(event.op);
          if (event.type === 'op-batch') window.cardMirrorOperations.push(...event.operations);
        }
        return sendOriginal.call(this, payload);
      };
    }, `${boardPath}/live`);
    await label(authorProps).fill(updatedText);
    await label(authorProps).blur();
    await expect(label(readerProps)).toHaveValue(updatedText);
    const sent = await page.evaluate(() => window.cardMirrorOperations);
    const updates = sent.filter(op => op.kind === 'update' && op.patch.text === updatedText);
    expect(updates).toContainEqual(expect.objectContaining({
      objectId: source.id, patch: { text: updatedText }, expectedText: source.text,
    }));
    expect(updates.every(op => op.objectId === source.id)).toBe(true);
    const edited = await snapshot();
    expect(edited.revision).toBe(initialRevision + 2);
    expect(edited.objects.find(object => object.id === source.id)).toEqual({ ...source, text: updatedText });
    expect(edited.objects.find(object => object.id === mirror.id)).toEqual(mirror);

    await showObjectProperties(page, 'Disposition et position');
    await showObjectProperties(reader, 'Disposition et position');
    const newX = mirror.x + 140;
    await horizontal(authorProps).fill(String(newX));
    await horizontal(authorProps).blur();
    await expect(horizontal(readerProps)).toHaveValue(String(newX));
    await expect(horizontal(readerProps)).toBeDisabled();
    const moved = await snapshot();
    expect(moved.revision).toBe(initialRevision + 3);
    expect(moved.objects.find(object => object.id === mirror.id)).toEqual({ ...mirror, x: newX });
    expect(moved.objects.find(object => object.id === source.id)).toEqual({ ...source, text: updatedText });

    await goToSource(readerProps).click();
    await expect(label(readerProps)).toHaveValue(updatedText);
    await showObjectProperties(reader, 'Disposition et position');
    await expect(horizontal(readerProps)).toHaveValue(String(source.x));
    await expect(label(readerProps)).toHaveValue(updatedText);
    await expect(goToSource(readerProps)).toHaveCount(0);
    await expect(place(readerProps)).toHaveCount(0);
    await button(reader, 'Options du tableau').click();
    await showBoardOptionsGroup(reader, 'Vues et présentation');
    await button(reader, 'Table des cartes').click();
    const table = reader.getByRole('dialog', { name: 'Table des cartes', exact: true })
      .getByRole('table', { name: 'Cartes du tableau', exact: true });
    await expect(table.getByRole('rowheader')).toHaveText([updatedText]);
  } finally {
    await readerContext.close();
  }
});
