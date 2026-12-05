import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register } from './support.mjs';

test('opening a saved version shows its frozen objects in a read-only canvas before restore', async ({ page }) => {
  await page.addInitScript(() => {
    window.versionSketchPaints = 0;
    const stroke = CanvasRenderingContext2D.prototype.stroke;
    CanvasRenderingContext2D.prototype.stroke = function (...args) {
      const result = Reflect.apply(stroke, this, args);
      if (this.strokeStyle === '#23475a' && this.canvas.closest('.version-preview-canvas')) window.versionSketchPaints++;
      return result;
    };
  });
  await register(page, 'Maya Legros');
  const memo = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 210, h: 145, color: '#f9e1a9', text: 'Compte rendu initial',
    stickySketch: [[[200, 300], [720, 340]], [[640, 800]]] };
  const guide = { id: randomUUID(), type: 'text', x: -300, y: 0, w: 190, h: 80, text: 'Préparation de la revue' };
  const importResult = await page.request.post('/api/boards/import', { data: { name: 'Versions de revue', objects: [memo, guide] } });
  expect(importResult.status()).toBe(201);
  const { board } = await importResult.json();
  const boardPath = `/api/boards/${board.id}`;
  const saved = await page.request.post(`${boardPath}/versions`, { data: { name: 'Avant la relecture' } });
  expect(saved.status()).toBe(201);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('.outline-list').getByRole('button', { name: /^Compte rendu initial/ }).click();
  const label = page.getByRole('textbox', { name: 'Texte', exact: true });
  await label.fill('Compte rendu corrigé');
  await label.blur();
  await expect.poll(async () => {
    const response = await page.request.get(boardPath);
    return (await response.json()).objects.find(object => object.id === memo.id).text;
  }).toBe('Compte rendu corrigé');

  await page.getByRole('button', { name: 'Historique', exact: true }).click();
  const opener = page.getByRole('button', { name: 'Aperçu de la version Avant la relecture' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Avant la relecture' });
  await expect(dialog.getByText(/Révision 0.*2 objets.*Lecture seule/)).toBeVisible();
  const canvas = dialog.getByRole('region', { name: 'Canevas de la version' }).getByTestId('board-canvas');
  expect((await canvas.boundingBox())?.height ?? 0).toBeGreaterThan(100);
  await expect.poll(() => page.evaluate(() => window.versionSketchPaints)).toBeGreaterThan(0);
  await expect(dialog.getByText('Compte rendu corrigé', { exact: true })).toHaveCount(0);
  const filter = dialog.getByRole('searchbox', { name: 'Rechercher dans la version' });
  await filter.fill('compte rendu');
  const original = dialog.getByRole('button', { name: 'Compte rendu initial' });
  await original.click();
  await expect(original).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Préparation de la revue' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Augmenter le zoom de la version' }).click();
  await canvas.dblclick();
  await expect(dialog.getByTestId('canvas-text-editor')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: 'Restaurer en copie privée', exact: true }).click();
  const restore = page.getByRole('dialog', { name: 'Restaurer en copie privée' });
  await expect(restore.getByLabel('Nom de la copie')).toHaveValue('Avant la relecture (copie)');
  await restore.getByRole('button', { name: 'Annuler' }).click();
  const unchanged = await page.request.get(boardPath);
  expect((await unchanged.json()).objects.find(object => object.id === memo.id).text).toBe('Compte rendu corrigé');
});

test('the private version preview paints the saved range formatting', async ({ page }) => {
  await page.addInitScript(() => {
    window.versionLabels = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...coordinates) {
      if (text === 'Atelier' && this.canvas.closest('.version-preview-canvas')) {
        window.versionLabels.push(this.fillStyle);
      }
      return Reflect.apply(fillText, this, [text, ...coordinates]);
    };
  });
  await register(page, 'Kim Formats');
  const identity = await page.request.get('/api/auth/me');
  const { user } = await identity.json();
  const headers = { 'X-MonApp-Account': user.id };
  const note = { id: randomUUID(), type: 'sticky', text: 'Atelier', x: -110, y: -70, w: 220, h: 140 };
  const format = { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 7, color: '#6238a6' }] } };
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    name: 'Historique des formats', format: 'canevif-board', version: 2,
    scene: { objects: [note], textFormats: [{ objectId: note.id, format }] },
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}/versions`;
  const saved = await page.request.post(path, { headers, data: { name: 'Palette de l’atelier' } });
  expect(saved.status()).toBe(201);
  const { version } = await saved.json();

  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const updated = { version: 1, label: { basis: note.text, runs: [{ start: 0, end: 7, italic: true }] } };
  await page.evaluate(({ boardId, account, note, saved, updated }) => new Promise((resolve, reject) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams({ account, richText: '1', richTextLists: '1', richTextLinks: '1' }).toString();
    const live = new WebSocket(url);
    const id = 'format-version-preview';
    live.onerror = () => reject(new Error('Connexion de recette indisponible.'));
    live.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.type === 'snapshot') live.send(JSON.stringify({ type: 'op-rich-text', draftScope: message.draftScope,
        op: { id, kind: 'update', objectId: note.id, observedRevision: message.revision, expectedText: note.text,
          expectedTextFormat: saved, textFormat: updated, patch: {} } }));
      if (message.op?.id === id || message.opId === id) {
        live.close();
        if (message.type === 'op') resolve();
        else reject(new Error(message.code));
      }
    };
  }), { boardId: board.id, account: user.id, note, saved: format, updated });
  await page.getByRole('button', { name: 'Historique', exact: true }).click();
  const [preview] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === `${path}/${version.id}`),
    page.getByRole('button', { name: 'Aperçu de la version Palette de l’atelier' }).click(),
  ]);
  expect((await preview.request().allHeaders())['x-monapp-version-text-formats']).toBe('1');
  expect((await preview.json()).textFormats).toEqual([{ objectId: note.id, format }]);
  const dialog = page.getByRole('dialog', { name: 'Palette de l’atelier' });
  await expect(dialog.getByTestId('board-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.versionLabels)).toContain('#6238a6');
  await dialog.getByRole('button', { name: 'Comparer au tableau actuel' }).click();
  await expect(dialog.getByText('Mise en forme modifiée')).toBeVisible();
  await dialog.getByRole('button', { name: 'Rétablir le texte', exact: true }).click();
  const [restored] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === `${path}/${version.id}`),
    dialog.getByRole('button', { name: 'Confirmer le rétablissement' }).click(),
  ]);
  expect(restored.status()).toBe(200);
  expect(restored.request().postDataJSON().expectedTextFormat).toEqual(updated);
  await expect(dialog.getByText('Texte de la note rétabli.')).toBeVisible();
});

test('a private version paints a saved ellipse label and reports when shape styles cannot be compared', async ({ page }) => {
  await page.addInitScript(() => {
    window.versionShapeColors = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...coordinates) {
      if (text === 'Étiquette' && this.canvas.closest('.version-preview-canvas')) window.versionShapeColors.push(this.fillStyle);
      return Reflect.apply(fillText, this, [text, ...coordinates]);
    };
    const network = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!window.readLegacyVersion || !new Headers(init?.headers).has('X-MonApp-Version-Shape-Labels')) return network(input, init);
      const headers = new Headers(init.headers);
      headers.delete('X-MonApp-Version-Shape-Labels');
      return network(input, { ...init, headers });
    };
  });
  await register(page, 'Kim Version de forme');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id };
  const shape = { id: randomUUID(), type: 'ellipse', text: 'Étiquette', x: -110, y: -70, w: 220, h: 140 };
  const textFormats = [{ objectId: shape.id, format: { version: 1, label: { basis: shape.text,
    runs: [{ start: 0, end: shape.text.length, color: '#6238a6' }],
  } } }];
  const imported = await page.request.post('/api/boards/import', {
    headers: { ...headers, 'X-MonApp-Native-Archive-Shape-Labels': '1' },
    data: { name: 'Historique de forme', format: 'canevif-board', version: 2, scene: { objects: [shape], textFormats } },
  });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const name = 'Palette de la forme';
  const saved = await page.request.post(`/api/boards/${board.id}/versions`, { headers, data: { name } });
  expect(saved.status()).toBe(201);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Historique', exact: true }).click();
  const open = page.getByRole('button', { name: `Aperçu de la version ${name}`, exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect.poll(() => page.evaluate(() => window.versionShapeColors)).toContain('#6238a6');
  const compare = dialog.getByRole('button', { name: 'Comparer au tableau actuel', exact: true });
  await compare.click();
  await expect(dialog.getByText('Aucun changement d’objet.', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();

  await page.evaluate(() => { window.readLegacyVersion = true; });
  await open.click();
  await compare.click();
  await expect(dialog.getByText('La comparaison des styles des libellés de forme est indisponible sur ce serveur.', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Aucun changement d’objet.', { exact: true })).toBeVisible();
});
