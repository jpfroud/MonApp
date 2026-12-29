import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const bar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });

async function openSticky(page, appearance = {}) {
  await registerByApi(page, 'Anne Saisie de recette');
  const account = await page.request.get('/api/auth/me');
  expect(account.ok()).toBe(true);
  const { user } = await account.json();
  const headers = { 'X-Canevif-Account': user.id };
  const note = { id: randomUUID(), type: 'sticky', text: 'Post-it de départ', x: 35, y: -50, w: 125, h: 100, fill: '#bde9e1', ...appearance };
  const imported = await page.request.post('/api/boards/import', { headers, data: {
    format: 'canevif-board', version: 2, name: 'Saisie de recette', scene: { objects: [note], textFormats: [] },
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = '/api/boards/' + board.id;
  const startView = await page.request.put(path + '/start-view', { headers, data: { x: 0, y: 0, zoom: 1 } });
  expect(startView.ok()).toBe(true);

  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const close = page.getByRole('button', { name: 'Fermer le volet', exact: true });
  if (await close.isVisible()) await close.click();
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const center = { x: Math.round(box.width / 2 + note.x + note.w / 2), y: Math.round(box.height / 2) };

  async function snapshot() {
    const response = await page.request.get(path, { headers });
    expect(response.ok()).toBe(true);
    const { revision, objects } = await response.json();
    return { revision, objects: objects.sort((a, b) => a.x - b.x) };
  }

  return { boardId: board.id, path, canvas, box, center, note, snapshot };
}

async function expectContinuation(page, fixture, text, revision) {
  await expect.poll(async () => {
    const { revision, objects } = await fixture.snapshot();
    return { revision, texts: objects.map(note => note.text ?? '') };
  }).toEqual({ revision: revision + 2, texts: [text, ''] });
  const { objects: [saved, following] } = await fixture.snapshot();
  expect(saved.id).toBe(fixture.note.id);
  expect(following.id).not.toBe(saved.id);
  expect(following).toMatchObject({ type: 'sticky', y: saved.y, w: saved.w, h: saved.h, fill: saved.fill });
  expect(following.x).toBeGreaterThanOrEqual(saved.x + saved.w);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue('');
  return following;
}

test.describe('touch input', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('Tab on a narrow touch board recenters the new note and returns focus to its editor', async ({ page }) => {
    const fixture = await openSticky(page);
    const { canvas, box, center, note } = fixture;
    await canvas.dblclick({ position: center });
    const field = editor(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(note.text);
    const firstBox = await field.boundingBox();
    expect(firstBox).toBeTruthy();

    const before = await fixture.snapshot();
    const text = 'Idée saisie au toucher';
    await field.fill(text);
    await field.press('Tab');
    const following = await expectContinuation(page, fixture, text, before.revision);
    expect(firstBox.x + following.x - note.x + firstBox.width).toBeGreaterThan(box.x + box.width);

    await expect.poll(async () => field.evaluate((input, canvas) => {
      const fieldBox = input.getBoundingClientRect();
      return Math.abs((fieldBox.left + fieldBox.right) / 2 - canvas.x - canvas.width / 2);
    }, await canvas.boundingBox())).toBeLessThan(3);
    await expect(field).toBeFocused();
  });
});

test('selected text keeps Shift+Tab and Escape available for navigation and IME blocks continuation until composition ends', async ({ page }) => {
  const fixture = await openSticky(page);
  await fixture.canvas.dblclick({ position: fixture.center });
  const field = editor(page);
  await expect(field).toBeFocused();

  const initial = await fixture.snapshot();
  const selectLast = async () => {
    await field.fill('Café prépar');
    await field.press('Shift+ArrowLeft');
    await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('r');
  };
  await selectLast();
  const bold = bar(page).getByRole('button', { name: 'Gras', exact: true });
  await expect(bold).toBeEnabled();
  // La barre précède le texte : Maj+Tab y entre sans fermer la saisie, Tab en revient.
  await page.keyboard.press('Shift+Tab');
  await expect(bar(page).getByRole('button', { name: 'Redimensionner', exact: true })).toBeFocused();
  await expect(field).toHaveValue('Café prépar');
  expect(await fixture.snapshot()).toEqual(initial);
  await page.keyboard.press('Tab');
  await expect(field).toBeFocused();
  // Échap quitte la saisie et l’enregistre, sans enchaîner de post-it. Tab entre alors dans la barre de la note.
  await selectLast();
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(bar(page).locator('button:focus')).toHaveCount(1);
  await expect.poll(fixture.snapshot).toEqual({ revision: initial.revision + 1, objects: [{ ...initial.objects[0], text: 'Café prépar' }] });
  const before = await fixture.snapshot();
  await fixture.canvas.dblclick({ position: fixture.center });
  await expect(field).toBeFocused();

  await field.evaluate(input => {
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  });
  await field.evaluate(input => {
    // Dispatch the composition input ourselves so Playwright does not start a second native composition.
    const value = input.value + 'é';
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setValue.call(input, value);
    input.setSelectionRange(value.length, value.length);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'é', isComposing: true }));
  });
  await expect(bold).toBeDisabled();
  const capturedTab = await field.evaluate(input => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab', isComposing: true });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(capturedTab).toBe(false);
  await expect(field).toBeFocused();
  expect(await fixture.snapshot()).toEqual(before);

  await field.evaluate(input => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'é' })));
  await expect(bold).toBeEnabled();
  await expect(field).toHaveValue('Café préparé');
  await field.evaluate(input => input.setSelectionRange(input.value.length, input.value.length));
  await page.keyboard.press('Tab');
  await expectContinuation(page, fixture, 'Café préparé', before.revision);
});

test('a reader receives the note chain live and Tab on its empty note only moves focus', async ({ page, browser, baseURL }) => {
  const appearance = { fontWeight: 'bold', fontSize: 24, textColor: '#123456' };
  const fixture = await openSticky(page, appearance);
  const initial = await fixture.snapshot();
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const email = await registerByApi(reader, 'Luc Lecture de recette');
    await grantByApi(page, fixture.boardId, email, 'viewer');
    const account = await reader.request.get('/api/auth/me');
    expect(account.ok()).toBe(true);
    const { user } = await account.json();
    const headers = { 'X-Canevif-Account': user.id };
    const commits = [];
    await reader.exposeFunction('captureCanevifStickyCommit', commit => { commits.push(commit); });
    await reader.addInitScript(path => {
      const NativeWebSocket = window.WebSocket;
      window.WebSocket = class extends NativeWebSocket {
        constructor(...args) {
          super(...args);
          if (new URL(this.url).pathname !== path + '/live') return;
          this.addEventListener('message', ({ data }) => {
            if (typeof data !== 'string') return;
            const frame = JSON.parse(data);
            const operations = frame.type === 'ops' ? frame.operations : frame.type === 'op' ? [frame] : [];
            for (const { revision, op } of operations) void window.captureCanevifStickyCommit({ revision, op });
          });
        }
      };
    }, fixture.path);
    await reader.goto('/?board=' + fixture.boardId);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    await fixture.canvas.dblclick({ position: fixture.center });
    const field = editor(page);
    await expect(field).toBeFocused();
    const first = 'Première idée partagée';
    const second = 'Deuxième idée partagée';
    await field.fill(first);
    await field.press('Tab');
    const following = await expectContinuation(page, fixture, first, initial.revision);
    await field.fill(second);
    await field.press('Tab');
    const texts = [first, second, ''];
    await expect.poll(async () => (await fixture.snapshot()).objects.map(note => note.text ?? '')).toEqual(texts);
    const complete = await fixture.snapshot();
    expect(complete.revision).toBe(initial.revision + 4);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');

    const [, , last] = complete.objects;
    const styleAndGeometry = { ...appearance, type: 'sticky', y: fixture.note.y,
      w: fixture.note.w, h: fixture.note.h, fill: fixture.note.fill };
    await expect.poll(() => commits).toMatchObject([
      { revision: initial.revision + 1, op: { kind: 'update', objectId: fixture.note.id, patch: { text: first } } },
      { revision: initial.revision + 2, op: { kind: 'create', object: { ...styleAndGeometry, id: following.id, x: following.x } } },
      { revision: initial.revision + 3, op: { kind: 'update', objectId: following.id, patch: { text: second } } },
      { revision: initial.revision + 4, op: { kind: 'create', object: { ...styleAndGeometry, id: last.id, x: last.x } } },
    ]);
    const readerBoard = await reader.request.get(fixture.path, { headers });
    expect(readerBoard.ok()).toBe(true);
    const { revision, objects } = await readerBoard.json();
    expect({ revision, objects: objects.sort((a, b) => a.x - b.x) }).toEqual(complete);

    await field.press('Tab');
    await expect(page.getByRole('button', { name: 'Sélection (V)', exact: true })).toBeFocused();
    await expect(field).toHaveCount(0);
    expect(await fixture.snapshot()).toEqual(complete);
  } finally { await readerContext.close(); }
});

test('losing edit rights while the first save is held ends the note sequence', async ({ page, browser, baseURL }) => {
  const fixture = await openSticky(page);
  const initial = await fixture.snapshot();
  const editableContext = await browser.newContext({ baseURL });
  try {
    const editable = await editableContext.newPage();
    const email = await registerByApi(editable, 'Lou Édition de recette');
    await grantByApi(page, fixture.boardId, email, 'editor');
    let heldSaves = 0;
    let sentCreations = 0;
    await editable.routeWebSocket(url => url.pathname === fixture.path + '/live', route => {
      const server = route.connectToServer();
      route.onMessage(wire => {
        const { type, op, operations } = JSON.parse(String(wire));
        if (type === 'op-rich-text' && op.objectId === fixture.note.id) {
          heldSaves += 1;
          return;
        }
        sentCreations += (operations ?? [op]).filter(operation => operation?.kind === 'create').length;
        server.send(wire);
      });
    });
    await editable.goto('/?board=' + fixture.boardId);
    await expect(editable.locator('#connection-status')).toContainText('En direct');
    const close = editable.getByRole('button', { name: 'Fermer le volet', exact: true });
    if (await close.isVisible()) await close.click();
    const canvas = editable.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const position = {
      x: Math.round(box.width / 2 + fixture.note.x + fixture.note.w / 2),
      y: Math.round(box.height / 2 + fixture.note.y + fixture.note.h / 2),
    };
    await canvas.dblclick({ position });
    const field = editor(editable);
    await expect(field).toBeFocused();
    await field.fill('Idée tenue avant le retrait du droit');
    await field.press('Tab');
    await expect.poll(() => heldSaves).toBe(1);
    expect(await fixture.snapshot()).toEqual(initial);

    await grantByApi(page, fixture.boardId, email, 'viewer');
    await expect(editable.getByRole('banner').getByText('Lecture seule', { exact: true })).toBeVisible();
    await expect(field).toHaveCount(0);
    await expect(bar(editable)).toHaveCount(0);
    await expect(editable.locator('#connection-status')).toContainText('En direct');
    // Le texte retenu revient à la personne, une fois ; rien d’autre ne s’ouvre ensuite.
    const returned = editable.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Idée tenue avant le retrait du droit');
    await returned.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(returned).toHaveCount(0);
    await canvas.dblclick({ position });
    await expect(field).toHaveCount(0);
    expect(heldSaves).toBe(1);
    expect(sentCreations).toBe(0);
    expect(await fixture.snapshot()).toEqual(initial);
  } finally { await editableContext.close(); }
});
