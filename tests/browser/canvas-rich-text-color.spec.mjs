import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const button = (where, name) => where.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme du texte', exact: true });
const color = page => toolbar(page).getByRole('combobox', { name: 'Couleur du texte', exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

async function observeFormatting(page, boardId, objectId) {
  const formats = [];
  await page.exposeFunction('captureCanevifTextColor', format => { formats.push(format); });
  await page.addInitScript(({ boardId, objectId }) => {
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        if (new URL(this.url).pathname !== '/api/boards/' + boardId + '/live') return;
        this.addEventListener('message', ({ data }) => {
          if (typeof data !== 'string') return;
          const message = JSON.parse(data);
          if (message.type === 'op' && message.op?.objectId === objectId && Object.hasOwn(message, 'textFormat')) {
            void window.captureCanevifTextColor(message.textFormat);
          }
          if (message.type === 'snapshot') {
            const found = message.textFormats?.find(item => item.objectId === objectId);
            if (found) void window.captureCanevifTextColor(found.format);
          }
        });
      }
    };
    window.__canevifInk = [];
    const context = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = context;
    context.clearRect = function (...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') window.__canevifInk = [];
      return Reflect.apply(clearRect, this, args);
    };
    context.fillText = function (text, ...args) {
      if (this.canvas.dataset?.testid === 'board-canvas') {
        window.__canevifInk.push({ text, ink: this.fillStyle });
      }
      return Reflect.apply(fillText, this, [text, ...args]);
    };
  }, { boardId, objectId });
  return formats;
}

async function selectPassage(field, label, passage) {
  const start = label.indexOf(passage);
  expect(start).toBeGreaterThanOrEqual(0);
  const target = { start, end: start + passage.length };
  await field.focus();
  await field.evaluate((input, { start, end }) => input.setSelectionRange(start, end), target);
  await field.press('Shift');
  await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(passage);
  return target;
}

function readPaintedInk(page, expectedInk) {
  return page.evaluate(ink => window.__canevifInk
    .filter(draw => draw.ink === ink).map(draw => draw.text).join('').replace(/\s/gu, ''), expectedInk);
}

const stickyPalettes = [
  { name: 'light', fill: '#fff3a5', blueInk: '#174b86' },
  { name: 'dark', fill: '#282d37', blueInk: '#aad0ff' },
  { name: 'translucent dark', fill: 'rgba(27, 30, 40, .92)', blueInk: '#aad0ff' },
];

for (const { name, fill, blueInk } of stickyPalettes) {
  test('sets and clears the ink of a selected passage on a ' + name + ' sticky while preserving emphasis and link', async ({ page, browser, baseURL }, testInfo) => {
    const readerContext = await browser.newContext({ baseURL });
    try {
      const reader = await readerContext.newPage();
      const [, readerEmail] = await Promise.all([
        registerByApi(page, 'Anne Encre'), registerByApi(reader, 'Camille Lecture Encre'),
      ]);
      const label = 'Lire le guide et le bilan';
      const note = { id: randomUUID(), type: 'sticky', text: label, x: -180, y: -70, w: 360, h: 140,
        fill, fontSize: 24 };
      const created = await page.request.post('/api/boards/import', {
        data: { name: 'Encre de sélection', objects: [note] },
      });
      expect(created.status()).toBe(201);
      const { board } = await created.json();
      await grantByApi(page, board.id, readerEmail, 'viewer');
      const formats = await observeFormatting(reader, board.id, note.id);
      const authorURL = '/?board=' + board.id + '#object=' + note.id;
      const readerURL = '/?board=' + board.id;
      await Promise.all([page.goto(authorURL), reader.goto(readerURL)]);
      await Promise.all([live(page), live(reader)]);
      const field = editor(page);

      async function openEditor() {
        const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
        if (await properties.isVisible()) await button(properties, 'Fermer le volet').click();
        const selected = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
        await button(selected, 'Format du texte').press('Enter');
        await button(selected, 'Modifier le texte').click();
        await expect(field).toBeFocused();
      }

      await openEditor();
      const range = await selectPassage(field, label, 'guide');
      await button(toolbar(page), 'Gras').click();
      await button(toolbar(page), 'Lien du texte').click();
      const link = 'https://example.test/guide';
      await page.getByRole('textbox', { name: 'Adresse du lien', exact: true }).fill(link);
      await button(toolbar(page), 'Appliquer le lien').click();
      await expect(button(toolbar(page), 'Gras')).toHaveAttribute('aria-pressed', 'true');
      await expect(color(page)).toHaveValue('');
      await color(page).selectOption({ label: 'Bleu' });
      await expect(color(page)).toHaveValue(blueInk);
      await expect(button(toolbar(page), 'Gras')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('guide');
      if (name === 'light' && testInfo.project.name === 'chromium') {
        await page.screenshot({ path: testInfo.outputPath('couleur-texte-selection.png') });
      }
      await button(toolbar(page), 'Terminer').click();
      await expect(field).toHaveCount(0);

      const marks = { ...range, bold: true, link };
      const format = { version: 1, label: { basis: label, runs: [{ ...marks, color: blueInk }] } };
      await expect.poll(() => formats.at(-1)).toEqual(format);
      await expect.poll(() => readPaintedInk(reader, blueInk)).toBe('guide');

      const beforeReload = formats.length;
      await Promise.all([page.goto(authorURL), reader.reload()]);
      await Promise.all([live(page), live(reader)]);
      await expect.poll(() => formats.slice(beforeReload)).toContainEqual(format);
      await openEditor();
      await selectPassage(field, label, 'guide');
      await expect(color(page)).toHaveValue(blueInk);
      await color(page).selectOption({ label: 'Par défaut' });
      await expect(color(page)).toHaveValue('');
      await button(toolbar(page), 'Terminer').click();
      await expect(field).toHaveCount(0);

      await expect.poll(() => formats.at(-1)).toEqual({ version: 1, label: { basis: label, runs: [marks] } });
      await expect.poll(() => readPaintedInk(reader, blueInk)).toBe('');
      await expect.poll(() => reader.evaluate(() => window.__canevifInk.map(draw => draw.text).join(''))).toContain('guide');
    } finally { await readerContext.close(); }
  });
}
