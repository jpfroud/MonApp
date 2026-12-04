import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const nextNote = page => page.getByRole('button', { name: 'Enregistrer et ajouter le suivant', exact: true });

async function openSticky(page) {
  await registerByApi(page, 'Anne Saisie de recette');
  const account = await page.request.get('/api/auth/me');
  expect(account.ok()).toBe(true);
  const { user } = await account.json();
  const headers = { 'X-MonApp-Account': user.id };
  const note = { id: randomUUID(), type: 'sticky', text: 'Post-it de départ', x: 35, y: -50, w: 125, h: 100, fill: '#bde9e1' };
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

  return { canvas, box, center, note, snapshot };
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

  test('tapping next on a narrow board recenters the new note and returns focus to its editor', async ({ page }) => {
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
    await nextNote(page).tap();
    const following = await expectContinuation(page, fixture, text, before.revision);
    expect(firstBox.x + following.x - note.x + firstBox.width).toBeGreaterThan(box.x + box.width);

    await expect.poll(async () => field.evaluate((input, canvas) => {
      const fieldBox = input.getBoundingClientRect();
      return Math.abs((fieldBox.left + fieldBox.right) / 2 - canvas.x - canvas.width / 2);
    }, await canvas.boundingBox())).toBeLessThan(3);
    await expect(field).toBeFocused();
  });
});

test('selected text keeps Tab available for navigation and IME blocks continuation until composition ends', async ({ page }) => {
  const fixture = await openSticky(page);
  await fixture.canvas.dblclick({ position: fixture.center });
  const field = editor(page);
  await expect(field).toBeFocused();

  const before = await fixture.snapshot();
  await field.fill('Café prépar');
  await field.press('Shift+ArrowLeft');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('r');
  const family = page.getByRole('combobox', { name: 'Police', exact: true });
  await expect(family).toBeEnabled();
  await page.keyboard.press('Tab');
  await expect(family).toBeFocused();
  expect(await fixture.snapshot()).toEqual(before);
  await page.keyboard.press('Shift+Tab');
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
  await expect(nextNote(page)).toBeDisabled();
  const capturedTab = await field.evaluate(input => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab', isComposing: true });
    input.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(capturedTab).toBe(false);
  await expect(field).toBeFocused();
  expect(await fixture.snapshot()).toEqual(before);

  await field.evaluate(input => input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'é' })));
  await expect(nextNote(page)).toBeEnabled();
  await expect(field).toHaveValue('Café préparé');
  await field.evaluate(input => input.setSelectionRange(input.value.length, input.value.length));
  await page.keyboard.press('Tab');
  await expectContinuation(page, fixture, 'Café préparé', before.revision);
});
