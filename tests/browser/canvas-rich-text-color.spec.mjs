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

for (const mode of ['passage', 'libellé']) {
  test(`personal and custom colors apply to the ${mode} while retaining its formatting`, async ({ page, browser, baseURL }, testInfo) => {
    const readerContext = await browser.newContext({ baseURL });
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await registerByApi(page, 'Encre de palette personnelle');
      const reader = await readerContext.newPage();
      const email = await registerByApi(reader, 'Lecture de l’encre personnelle');
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const ink = '#345678';
      expect((await page.request.put('/api/account/color-palette', {
        headers: { 'X-MonApp-Account': user.id }, data: { colors: [ink], revision: 0 },
      })).ok()).toBe(true);
      const label = 'Lire le guide';
      const note = { id: randomUUID(), type: 'sticky', text: label, x: -145, y: -70, w: 290, h: 140, fill: '#fff3a5' };
      const created = await page.request.post('/api/boards/import', { data: { name: 'Palette de texte enrichi', objects: [note] } });
      expect(created.status()).toBe(201);
      const { board } = await created.json();
      await grantByApi(page, board.id, email, 'viewer');
      const formats = await observeFormatting(reader, board.id, note.id);
      await Promise.all([page.goto(`/?board=${board.id}#object=${note.id}`), reader.goto(`/?board=${board.id}`)]);
      await Promise.all([live(page), live(reader)]);
      await button(page.getByRole('complementary', { name: 'Propriétés', exact: true }), 'Fermer le volet').click();
      const selection = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
      await button(selection, 'Format du texte').click();
      const field = editor(page);
      const partial = mode === 'passage';
      if (partial) {
        await button(selection, 'Modifier le texte').click();
        await expect(field).toBeFocused();
        await selectPassage(field, label, 'guide');
      }
      await button(toolbar(page), 'Souligner').click();
      await expect(button(toolbar(page), 'Souligner')).toHaveAttribute('aria-pressed', 'true');
      if (!partial) await expect(color(page)).not.toHaveAttribute('aria-disabled', 'true');

      await color(page).selectOption('palette');
      const palette = toolbar(page).getByRole('group', { name: 'Couleur du texte', exact: true });
      const personal = button(palette, 'Appliquer ma couleur #345678');
      await expect(personal).toBeVisible();
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath(`palette-${mode}.png`) });
      if (partial) await expect(field).toBeVisible();
      const bounds = await palette.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      await personal.click();
      await expect(palette).toHaveCount(0);
      await expect(color(page)).toBeFocused();
      await expect(color(page)).toHaveValue('current');
      await expect(color(page).locator('option[value="current"]')).toHaveText('Couleur #345678');
      if (!partial) await expect(color(page)).not.toHaveAttribute('aria-disabled', 'true');

      await color(page).selectOption('palette');
      await color(page).focus();
      await color(page).press('Escape');
      await expect(palette).toHaveCount(0);
      await expect(color(page)).toBeFocused();
      await color(page).selectOption('palette');
      await color(page).focus();
      await color(page).press('Tab');
      await expect(palette).toHaveCount(0);
      await color(page).selectOption('palette');
      await button(palette, 'Plus de couleurs').click();
      await expect(button(palette, 'Appliquer la couleur Glacier')).toBeVisible();
      await button(palette, 'Couleur personnalisée').click();
      const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
      await expect(hex).toBeFocused();
      await hex.fill('not-a-color');
      await expect(button(palette, 'Appliquer')).toBeDisabled();
      await hex.fill('#abc');
      if (partial) await button(palette, 'Appliquer').click();
      else {
        await button(palette, 'Mémoriser dans mes couleurs').click();
        await expect(button(palette, 'Appliquer ma couleur #aabbcc')).toBeVisible();
        await expect(color(page).locator('option[value="current"]')).toHaveText('Couleur #345678');
        await button(palette, 'Appliquer ma couleur #aabbcc').click();
      }
      await expect(palette).toHaveCount(0);
      await expect(color(page).locator('option[value="current"]')).toHaveText('Couleur #aabbcc');
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath(`encre-${mode}.png`) });
      if (partial) {
        await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('guide');
        await button(toolbar(page), 'Terminer').click();
      }
      const expected = { version: 1, label: { basis: label, runs: [{ start: partial ? label.indexOf('guide') : 0,
        end: label.length, underline: true, color: '#aabbcc' }] } };
      await expect.poll(() => formats.at(-1)).toEqual(expected);
      await expect.poll(() => readPaintedInk(reader, '#aabbcc')).toBe((partial ? 'guide' : label).replace(/\s/gu, ''));
      const paletteResponse = await page.request.get('/api/account/color-palette', { headers: { 'X-MonApp-Account': user.id } });
      expect((await paletteResponse.json()).colors).toEqual(partial ? [ink] : [ink, '#aabbcc']);
    } finally { await readerContext.close(); }
  });
}

test('a rich palette opened before a concurrent formatting edit cannot overwrite it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const partner = await context.newPage();
    await registerByApi(page, 'Encre de la sélection');
    const email = await registerByApi(partner, 'Format concurrent');
    const note = { id: randomUUID(), type: 'sticky', text: 'Lire le guide', x: -145, y: -70, w: 290, h: 140 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Concurrence de la palette', objects: [note] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'editor');
    const path = `/api/boards/${board.id}`;
    const snapshot = async () => (await (await page.request.get(path)).json());
    const before = await snapshot();
    const entry = `/?board=${board.id}#object=${note.id}`;
    await Promise.all([page.goto(entry), partner.goto(entry)]);
    await Promise.all([live(page), live(partner)]);
    for (const actor of [page, partner]) {
      await button(actor.getByRole('complementary', { name: 'Propriétés', exact: true }), 'Fermer le volet').click();
      await button(actor.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), 'Format du texte').click();
    }
    await color(page).selectOption('palette');
    const palette = toolbar(page).getByRole('group', { name: 'Couleur du texte', exact: true });
    await button(palette, 'Couleur personnalisée').click();
    await palette.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345678');
    await button(toolbar(partner), 'Souligner').click();
    await expect(button(toolbar(page), 'Souligner')).toHaveAttribute('aria-pressed', 'true');
    await button(palette, 'Appliquer').click();
    await expect(palette).toHaveCount(0);
    await expect(toolbar(page).getByRole('status')).toHaveText('La sélection ou le texte a changé. Sélectionnez de nouveau le passage.');
    expect(await snapshot()).toMatchObject({ revision: before.revision + 1, objects: before.objects });
    await color(page).selectOption('palette');
    await button(palette, 'Appliquer la couleur Menthe').click();
    await expect(button(toolbar(page), 'Souligner')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 2);
  } finally { await context.close(); }
});

test.describe('a shallow touch viewport', () => {
  test.use({ hasTouch: true });

  for (const compose of [false, true]) {
    test(`rich ${compose ? 'passage' : 'label'} color controls scroll the focused custom field into view`, async ({ page }) => {
      await page.setViewportSize({ width: 414, height: 320 });
      await registerByApi(page, 'Palette tactile');
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const colors = Array.from({ length: 24 }, (_, i) => '#' + (0x123400 + i).toString(16));
      expect((await page.request.put('/api/account/color-palette', {
        headers: { 'X-MonApp-Account': user.id }, data: { colors, revision: 0 },
      })).ok()).toBe(true);
      const note = { id: randomUUID(), type: 'sticky', text: 'Lire le guide', x: -90, y: -50, w: 180, h: 100 };
      const created = await page.request.post('/api/boards/import', { data: { name: 'Palette sur petit écran', objects: [note] } });
      expect(created.status()).toBe(201);
      await page.goto(`/?board=${(await created.json()).board.id}#object=${note.id}`);
      await live(page);
      await button(page.getByRole('complementary', { name: 'Propriétés', exact: true }), 'Fermer le volet').click();
      const selection = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
      await button(selection, 'Format du texte').tap();
      if (compose) {
        await button(selection, 'Modifier le texte').tap();
        await expect(editor(page)).toBeFocused();
      }
      await color(page).selectOption('palette');
      const palette = toolbar(page).getByRole('group', { name: 'Couleur du texte', exact: true });
      await button(palette, 'Plus de couleurs').tap();
      await button(palette, 'Couleur personnalisée').tap();
      const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
      await expect(hex).toBeFocused();
      const canvas = page.getByTestId('board-canvas');
      await expect.poll(async () => {
        const [control, surface] = await Promise.all([hex.boundingBox(), canvas.boundingBox()]);
        return Boolean(control && surface && control.y >= surface.y && control.y + control.height <= surface.y + surface.height);
      }).toBe(true);
      await expect.poll(() => hex.evaluate(input => {
        const bounds = input.getBoundingClientRect();
        return input.ownerDocument.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === input;
      })).toBe(true);
      await hex.fill('#345678');
      await button(palette, 'Appliquer').tap();
      await expect(palette).toHaveCount(0);
      await expect(color(page).locator('option[value="current"]')).toHaveText('Couleur #345678');
      if (compose) await expect(editor(page)).toBeVisible();
    });
  }
});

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
