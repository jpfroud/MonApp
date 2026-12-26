import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, expectBoardFocused, grantByApi, registerByApi } from './support.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const button = (where, name) => where.getByRole('button', { name, exact: true });
const objectBar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const formatPanel = page => objectBar(page).getByRole('group', { name: 'Format du texte', exact: true });
const inkButton = page => button(objectBar(page), 'Couleur du texte');
const inkPalette = page => objectBar(page).getByRole('group', { name: 'Couleur du texte', exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

/** Commande du panneau « Format du texte », ouvert au besoin. */
async function textFormat(page, name) {
  const panel = formatPanel(page);
  if (!await panel.isVisible()) await button(objectBar(page), 'Format du texte').click();
  return button(panel, name);
}

/** Échap referme un panneau ouvert, puis termine la saisie en gardant le texte. */
async function finishEditing(page) {
  if (await formatPanel(page).isVisible()) {
    await page.keyboard.press('Escape');
    await expect(formatPanel(page)).toHaveCount(0);
  }
  await editor(page).press('Escape');
}

async function editFromMenu(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Modifier le texte');
}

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
  { name: 'light', fill: '#fff3a5', blueInk: '#174b86', slateInk: '#33404b' },
  { name: 'dark', fill: '#282d37', blueInk: '#aad0ff', slateInk: '#ffffff' },
  { name: 'translucent dark', fill: 'rgba(27, 30, 40, .92)', blueInk: '#aad0ff', slateInk: '#ffffff' },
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
        headers: { 'X-Canevif-Account': user.id }, data: { colors: [ink], revision: 0 },
      })).ok()).toBe(true);
      const label = 'Lire le guide';
      const note = { id: randomUUID(), type: 'rect', text: label, x: -145, y: -70, w: 290, h: 140, fill: '#fff3a5' };
      const created = await page.request.post('/api/boards/import', { data: { name: 'Palette de texte enrichi', objects: [note] } });
      expect(created.status()).toBe(201);
      const { board } = await created.json();
      await grantByApi(page, board.id, email, 'viewer');
      const formats = await observeFormatting(reader, board.id, note.id);
      await Promise.all([page.goto(`/?board=${board.id}#object=${note.id}`), reader.goto(`/?board=${board.id}`)]);
      await Promise.all([live(page), live(reader)]);
      const field = editor(page);
      const partial = mode === 'passage';
      if (partial) {
        await editFromMenu(page);
        await expect(field).toBeFocused();
        await selectPassage(field, label, 'guide');
      }
      const underline = await textFormat(page, 'Souligner');
      await underline.click();
      await expect(underline).toHaveAttribute('aria-pressed', 'true');

      await inkButton(page).click();
      const palette = inkPalette(page);
      const personal = button(palette, 'Appliquer ma couleur #345678');
      await expect(personal).toBeVisible();
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath(`palette-${mode}.png`) });
      if (partial) await expect(field).toBeVisible();
      const bounds = await palette.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
      await personal.click();
      await expect(palette).toHaveCount(0);
      if (partial) await expect(field).toBeFocused();
      else await expectBoardFocused(page);
      await expect(inkButton(page)).toHaveAccessibleDescription('Couleur actuelle #345678.');

      await inkButton(page).press('Enter');
      await expect(personal).toHaveAttribute('aria-pressed', 'true');
      await expect(palette.locator('button:focus')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(palette).toHaveCount(0);
      await expect(inkButton(page)).toBeFocused();
      await inkButton(page).press('Enter');
      await button(palette, 'Appliquer ma couleur #345678').press('Tab');
      await expect(palette).toHaveCount(0);
      await expect(inkButton(page)).toBeFocused();
      await inkButton(page).click();
      await expect(button(palette, 'Appliquer la couleur Glacier')).toBeVisible();
      await button(palette, 'Couleur personnalisée').click();
      const hex = palette.getByRole('textbox', { name: 'Hexadécimal', exact: true });
      await expect(hex).toBeFocused();
      await hex.fill('not-a-color');
      await expect(button(palette, 'Ajouter')).toBeDisabled();
      await hex.fill('#abc');
      await expect(inkButton(page)).toHaveAccessibleDescription('Couleur actuelle #345678.');
      await button(palette, 'Ajouter').click();
      await expect(palette).toHaveCount(0);
      await expect(inkButton(page)).toHaveAccessibleDescription('Couleur actuelle #aabbcc.');
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath(`encre-${mode}.png`) });
      if (partial) {
        await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('guide');
        await finishEditing(page);
      }
      const expected = { version: 1, label: { basis: label, runs: [{ start: partial ? label.indexOf('guide') : 0,
        end: label.length, underline: true, ...(partial && { color: '#aabbcc' }) }] } };
      await expect.poll(() => formats.at(-1)).toEqual(expected);
      // Sans passage choisi, la couleur reste sur l’objet.
      const stored = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0];
      if (partial) expect(await stored()).not.toHaveProperty('textColor');
      else await expect.poll(async () => (await stored()).textColor).toBe('#aabbcc');
      await expect.poll(() => readPaintedInk(reader, '#aabbcc')).toBe((partial ? 'guide' : label).replace(/\s/gu, ''));
      const paletteResponse = await page.request.get('/api/account/color-palette', { headers: { 'X-Canevif-Account': user.id } });
      expect((await paletteResponse.json()).colors).toEqual([ink, '#aabbcc']);
    } finally { await readerContext.close(); }
  });
}

test('a palette opened before a concurrent formatting edit applies without overwriting it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const partner = await context.newPage();
    await registerByApi(page, 'Encre de la sélection');
    const email = await registerByApi(partner, 'Format concurrent');
    const note = { id: randomUUID(), type: 'rect', text: 'Lire le guide', x: -145, y: -70, w: 290, h: 140 };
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
    await inkButton(page).click();
    const palette = inkPalette(page);
    await button(palette, 'Couleur personnalisée').click();
    await palette.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345678');
    await (await textFormat(partner, 'Souligner')).click();
    await expect.poll(async () => (await snapshot()).revision).toBe(before.revision + 1);
    await expect(palette.getByRole('textbox', { name: 'Hexadécimal', exact: true })).toHaveValue('#345678');
    await button(palette, 'Ajouter').click();
    await expect(palette).toHaveCount(0);
    const [object] = before.objects;
    await expect.poll(snapshot).toMatchObject({ revision: before.revision + 2, objects: [{ ...object, textColor: '#345678' }] });
    for (const actor of [page, partner]) await expect(await textFormat(actor, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
    await inkButton(page).click();
    await button(palette, 'Appliquer la couleur Menthe').click();
    await expect.poll(snapshot).toMatchObject({ revision: before.revision + 3, objects: [{ ...object, textColor: '#bde9e1' }] });
    for (const actor of [page, partner]) await expect(await textFormat(actor, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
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
        headers: { 'X-Canevif-Account': user.id }, data: { colors, revision: 0 },
      })).ok()).toBe(true);
      const note = { id: randomUUID(), type: 'rect', text: 'Lire le guide', x: -90, y: -50, w: 180, h: 100 };
      const created = await page.request.post('/api/boards/import', { data: { name: 'Palette sur petit écran', objects: [note] } });
      expect(created.status()).toBe(201);
      await page.goto(`/?board=${(await created.json()).board.id}#object=${note.id}`);
      await live(page);
      if (compose) {
        await editFromMenu(page);
        await selectPassage(editor(page), note.text, 'guide');
      }
      await inkButton(page).tap();
      const palette = inkPalette(page);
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
      // Le compte garde déjà 24 couleurs : la nuance s’applique sans être mémorisée.
      await button(palette, 'Appliquer').tap();
      await expect(palette).toHaveCount(0);
      await expect(inkButton(page)).toHaveAccessibleDescription('Couleur actuelle #345678.');
      if (compose) await expect(editor(page)).toBeVisible();
    });
  }
});

for (const { name, fill, blueInk, slateInk } of stickyPalettes) {
  test('sets and resets the ink of a selected passage on a ' + name + ' sticky while preserving emphasis and link', async ({ page, browser, baseURL }, testInfo) => {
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
        await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
        await editFromMenu(page);
        await expect(field).toBeFocused();
      }

      await openEditor();
      const range = await selectPassage(field, label, 'guide');
      const bold = button(objectBar(page), 'Gras');
      await bold.click();
      await button(objectBar(page), 'Lien du texte').click();
      const link = 'https://example.test/guide';
      await page.getByRole('textbox', { name: 'Adresse du lien', exact: true }).fill(link);
      await button(objectBar(page), 'Appliquer').click();
      await expect(bold).toHaveAttribute('aria-pressed', 'true');
      const blue = await textFormat(page, 'Appliquer la couleur Bleu');
      const slate = button(formatPanel(page), 'Appliquer la couleur Ardoise');
      // L’encre automatique n’est aucune des encres proposées.
      await expect(slate).toHaveAttribute('aria-pressed', 'false');
      await blue.click();
      await expect(blue).toHaveAttribute('aria-pressed', 'true');
      await expect(slate).toHaveAttribute('aria-pressed', 'false');
      await expect(bold).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe('guide');
      if (name === 'light' && testInfo.project.name === 'chromium') {
        await page.screenshot({ path: testInfo.outputPath('couleur-texte-selection.png') });
      }
      await finishEditing(page);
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
      await expect(await textFormat(page, 'Appliquer la couleur Bleu')).toHaveAttribute('aria-pressed', 'true');
      await slate.click();
      await expect(slate).toHaveAttribute('aria-pressed', 'true');
      await finishEditing(page);
      await expect(field).toHaveCount(0);

      await expect.poll(() => formats.at(-1)).toEqual({ version: 1, label: { basis: label, runs: [{ ...marks, color: slateInk }] } });
      await expect.poll(() => readPaintedInk(reader, blueInk)).toBe('');
      await expect.poll(() => reader.evaluate(() => window.__canevifInk.map(draw => draw.text).join(''))).toContain('guide');
    } finally { await readerContext.close(); }
  });
}

for (const mode of ['passage', 'libellé']) {
  test(`a sticky ${mode} takes personal and free colors, then returns to its original ink`, async ({ page, browser, baseURL }, testInfo) => {
    const readerContext = await browser.newContext({ baseURL });
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await registerByApi(page, 'Encres du post-it');
      const reader = await readerContext.newPage();
      const email = await registerByApi(reader, 'Lecture des encres');
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const headers = { 'X-Canevif-Account': user.id };
      expect((await page.request.put('/api/account/color-palette', { headers, data: { colors: ['#345678'], revision: 0 } })).ok()).toBe(true);
      const label = 'Lire le guide';
      const note = { id: randomUUID(), type: 'sticky', text: label, x: -110, y: -70, w: 220, h: 140, fill: '#fff3a5' };
      const created = await page.request.post('/api/boards/import', { data: { name: 'Encres du post-it', objects: [note] } });
      expect(created.status()).toBe(201);
      const { board } = await created.json();
      await grantByApi(page, board.id, email, 'viewer');
      const formats = await observeFormatting(reader, board.id, note.id);
      await Promise.all([page.goto(`/?board=${board.id}#object=${note.id}`), reader.goto(`/?board=${board.id}`)]);
      await Promise.all([live(page), live(reader)]);
      const field = editor(page);
      const partial = mode === 'passage';
      const painted = (partial ? 'guide' : label).replace(/\s/gu, '');
      if (partial) {
        await editFromMenu(page);
        await selectPassage(field, label, 'guide');
      }
      const saved = async color => {
        // Le lecteur ne voit un passage qu’une fois la saisie terminée.
        if (partial) await finishEditing(page);
        await expect.poll(() => readPaintedInk(reader, color)).toBe(painted);
        if (partial) {
          await editFromMenu(page);
          await selectPassage(field, label, 'guide');
        }
      };
      const more = await textFormat(page, 'Plus de couleurs');
      const palette = formatPanel(page).getByRole('group', { name: 'Toutes les couleurs du texte', exact: true });
      await more.click();
      await expect(button(palette, 'Automatique')).toHaveAttribute('aria-pressed', 'true');
      if (testInfo.project.name === 'chromium') await page.screenshot({ path: testInfo.outputPath(`encres-post-it-${mode}.png`) });
      await button(palette, 'Appliquer ma couleur #345678').click();
      await expect(palette).toHaveCount(0);
      if (partial) await expect(field).toBeFocused();
      await saved('#345678');

      await (await textFormat(page, 'Plus de couleurs')).click();
      await expect(button(palette, 'Appliquer ma couleur #345678')).toHaveAttribute('aria-pressed', 'true');
      await button(palette, 'Couleur personnalisée').click();
      await palette.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#abcdef');
      await button(palette, 'Ajouter').click();
      await expect(palette).toHaveCount(0);
      if (partial) await selectPassage(field, label, 'guide');
      await saved('#abcdef');
      expect((await (await page.request.get('/api/account/color-palette', { headers })).json()).colors).toEqual(['#345678', '#abcdef']);

      await (await textFormat(page, 'Plus de couleurs')).press('Enter');
      await button(palette, 'Automatique').press('Enter');
      await expect(palette).toHaveCount(0);
      await expect(button(formatPanel(page), 'Plus de couleurs')).toBeFocused();
      if (partial) await finishEditing(page);
      await expect.poll(() => readPaintedInk(reader, '#29263d')).toBe(label.replace(/\s/gu, ''));
      expect(await readPaintedInk(reader, '#abcdef')).toBe('');
      const [stored] = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
      if (partial) expect(stored).not.toHaveProperty('textColor');
      else expect(stored.textColor).toBe('#29263d');
      if (partial) expect(formats.length).toBeGreaterThan(0);
      expect((formats.at(-1)?.label.runs ?? []).some(run => run.color)).toBe(false);
      if (partial) {
        // Une couleur portée par toute la note ne doit pas reparaître sous le passage remis à l’origine.
        await (await textFormat(page, 'Plus de couleurs')).click();
        await button(palette, 'Appliquer ma couleur #345678').click();
        await expect.poll(() => readPaintedInk(reader, '#345678')).toBe(label.replace(/\s/gu, ''));
        await editFromMenu(page);
        await selectPassage(field, label, 'guide');
        await (await textFormat(page, 'Plus de couleurs')).click();
        await button(palette, 'Automatique').click();
        await finishEditing(page);
        await expect.poll(() => readPaintedInk(reader, '#29263d')).toBe('guide');
      }
    } finally { await readerContext.close(); }
  });
}
