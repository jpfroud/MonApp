import { createHash, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi, openExport, showBoardOptionsGroup } from './support.mjs';

const coverTitle = 'Couverture du tableau';
const pickerLabel = 'Zone de sélection de la couverture';
const jpegPrefix = 'data:image/jpeg;base64,';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const green = [35, 172, 88];
const blue = [36, 90, 220];
const red = [214, 32, 50];

const markers = [
  { x: 0, w: 240, fill: '#23ac58', rgb: green },
  { x: 240, w: 240, fill: '#245adc', rgb: blue },
  { x: 540, w: 240, fill: '#d62032', rgb: red },
];

function boardViewObserver(page, boardPath) {
  let view;
  const writes = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `${boardPath}/live`) return;
    socket.on('framesent', frame => {
      const message = JSON.parse(frame.payload.toString());
      if (message.type === 'view') view = message.view;
      if (message.type === 'op' || message.type.startsWith('op-batch')) writes.push(message.type);
    });
  });
  return { view: () => view, writes };
}

async function locateBoardScene(canvas, lastView) {
  let confirmed;
  await expect.poll(async () => {
    const box = await canvas.boundingBox();
    const view = lastView();
    if (!box || !(view?.zoom > 0)) return false;
    const relative = (x, y) => ({ x: box.width / 2 + (x - view.x) * view.zoom, y: box.height / 2 + (y - view.y) * view.zoom });
    const points = markers.map(marker => ({ ...relative(marker.x + marker.w / 2, 135), color: marker.rgb }));
    if (points.some(point => point.x <= 0 || point.y <= 0 || point.x >= box.width || point.y >= box.height)) return false;
    const positioned = await canvas.evaluate((node, controls) => {
      const context = node.getContext('2d');
      const rect = node.getBoundingClientRect();
      return controls.every(({ x, y, color }) => {
        const { data } = context.getImageData(Math.floor(x * node.width / rect.width), Math.floor(y * node.height / rect.height), 1, 1);
        return color.every((channel, index) => Math.abs(data[index] - channel) < 8);
      });
    }, points);
    if (positioned) confirmed = {
      zoom: view.zoom,
      position(x, y) { const point = relative(x, y); return { x: box.x + point.x, y: box.y + point.y }; },
    };
    return positioned;
  }, { message: 'Les trois repères correspondent à la vue publique du canevas.' }).toBe(true);
  return confirmed;
}

async function previewPixels(image) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
  return image.evaluate(node => {
    const canvas = document.createElement('canvas');
    canvas.width = node.naturalWidth;
    canvas.height = node.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(node, 0, 0);
    const size = [canvas.width, canvas.height];
    const { data } = context.getImageData(0, 0, ...size);
    let redPixels = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index] > 160 && data[index] > data[index + 1] + 70 && data[index] > data[index + 2] + 70) redPixels++;
    }
    const pixels = [[60, 55], [420, 215]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]);
    return { size, redPixels, pixels };
  });
}

function expectColor(pixel, expected) {
  for (const [index, channel] of expected.entries()) expect(Math.abs(pixel[index] - channel)).toBeLessThan(18);
  expect(pixel[3]).toBe(255);
}

async function boundsOf(locator) {
  const bounds = await locator.boundingBox();
  expect(bounds).not.toBeNull();
  return bounds;
}

test('drawing a cover crop isolates its scene and preserves the draft on escape', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerByApi(page, 'Nora Cadrage');
  const objects = markers.map(({ x, w, fill }) => ({
    id: randomUUID(), type: 'rect', shape: 'rectangle', x, y: 0, w, h: 270, fill, strokeWidth: 0,
  }));
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Cadrage synthétique', objects } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const coverPath = `${path}/cover`;
  const snapshot = async () => {
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    return response.json();
  };
  const before = await snapshot();
  const observer = boardViewObserver(page, path);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await expect(canvas).toBeVisible();
  const scene = await locateBoardScene(canvas, observer.view);
  const selectable = scene.position(120, 135);
  await page.mouse.click(selectable.x, selectable.y);
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter la sélection en CSV');
  await page.keyboard.press('Escape');
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Affichage');
  await button(page, coverTitle).click();

  const dialog = page.getByRole('dialog', { name: coverTitle, exact: true });
  const image = dialog.getByRole('img', { name: 'Aperçu de la couverture', exact: true });
  const source = dialog.getByRole('combobox', { name: 'Zone du tableau', exact: true });
  await expect(source).toHaveValue('view');
  await button(dialog, 'Capturer l’aperçu').click();
  await expect(image).toHaveAttribute('src', /^data:image\/jpeg;base64,/u);
  const wholeView = await previewPixels(image);
  expect(wholeView.size).toEqual([480, 270]);
  expect(wholeView.redPixels).toBeGreaterThan(1_000);
  const priorDraft = await image.getAttribute('src');

  const picker = page.getByRole('region', { name: 'Sélection de la zone de couverture', exact: true });
  const surface = picker.getByLabel(pickerLabel, { exact: true });
  const selection = picker.locator('.board-cover-selection');
  async function beginSelection() {
    await button(dialog, 'Sélectionner une zone').click();
    await expect(dialog).toHaveCount(0);
    await expect(surface).toBeFocused();
    await expect(selection).toBeVisible();
  }

  await beginSelection();
  const initialSelection = await boundsOf(selection);
  expect(initialSelection.width / initialSelection.height).toBeCloseTo(16 / 9, 2);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await boundsOf(selection)).x).toBeCloseTo(initialSelection.x + 16, 1);
  await page.keyboard.press('Shift+Equal');
  await expect.poll(async () => (await boundsOf(selection)).width).toBeCloseTo(initialSelection.width + 24, 1);
  const wider = await boundsOf(selection);
  expect(wider.width / wider.height).toBeCloseTo(16 / 9, 2);
  await page.keyboard.press('Minus');
  await expect.poll(async () => (await boundsOf(selection)).width).toBeCloseTo(initialSelection.width, 1);
  await page.keyboard.press('Control+d');
  await expect(surface).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(image).toHaveAttribute('src', priorDraft);
  await expect(button(dialog, 'Enregistrer la couverture')).toBeEnabled();
  expect(observer.writes).toEqual([]);
  expect((await snapshot()).revision).toBe(before.revision);

  await beginSelection();
  const oldBounds = await boundsOf(surface);
  await page.setViewportSize({ width: 1100, height: 740 });
  await expect.poll(async () => (await boundsOf(surface)).width).toBeLessThan(oldBounds.width);
  await expect.poll(async () => {
    return surface.evaluate(node => {
      const stage = node.getBoundingClientRect();
      const area = node.querySelector('.board-cover-selection')?.getBoundingClientRect();
      return area ? Math.max(stage.left - area.left, stage.top - area.top, area.right - stage.right, area.bottom - stage.bottom,
        Math.abs(stage.left + stage.width / 2 - area.left - area.width / 2), Math.abs(stage.top + stage.height / 2 - area.top - area.height / 2)) : Infinity;
    });
  }, { message: 'La sélection reste centrée dans la surface à un pixel CSS d’arrondi près.' }).toBeLessThanOrEqual(1);
  const resizedSelection = await boundsOf(selection);
  expect(resizedSelection.width / resizedSelection.height).toBeCloseTo(16 / 9, 2);
  const resized = await boundsOf(surface);

  const current = await locateBoardScene(canvas, observer.view);
  const start = current.position(0, 0);
  const end = current.position(480, 270);
  expect(start.x).toBeGreaterThan(resized.x);
  expect(start.y).toBeGreaterThan(resized.y);
  expect(end.x).toBeLessThan(resized.x + resized.width);
  expect(end.y).toBeLessThan(resized.y + resized.height);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await boundsOf(selection)).width - 480 * current.zoom)).toBeLessThan(3);
  const drawn = await boundsOf(selection);
  expect(drawn.width / drawn.height).toBeCloseTo(16 / 9, 2);
  await button(picker, 'Utiliser cette zone').click();
  await expect(picker).toHaveCount(0);
  await expect(source).toHaveValue('area');
  await expect(image).not.toHaveAttribute('src', priorDraft);
  await expect(image).toHaveAttribute('src', /^data:image\/jpeg;base64,/u);
  const cropped = await previewPixels(image);
  expect(cropped.size).toEqual([480, 270]);
  expect(cropped.redPixels).toBe(0);
  expectColor(cropped.pixels[0], green);
  expectColor(cropped.pixels[1], blue);
  const selectedDraft = await image.getAttribute('src');
  expect((await page.request.get(coverPath)).status()).toBe(404);

  const [write] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === coverPath && response.request().method() === 'PUT'),
    button(dialog, 'Enregistrer la couverture').click(),
  ]);
  expect(write.status()).toBe(200);
  await expect(dialog).toHaveCount(0);
  const stored = await page.request.get(coverPath);
  expect(stored.status()).toBe(200);
  expect(stored.headers()['content-type']).toBe('image/jpeg');
  const bytes = await stored.body();
  expect(bytes.subarray(0, 2).toString('hex')).toBe('ffd8');
  expect(bytes.subarray(-2).toString('hex')).toBe('ffd9');
  expect(bytes.equals(Buffer.from(selectedDraft.slice(jpegPrefix.length), 'base64'))).toBe(true);
  const tag = createHash('sha256').update(bytes).digest('hex');
  expect((await write.json()).cover).toMatchObject({ tag, width: 480, height: 270, byteLength: bytes.length });
  const after = await snapshot();
  expect(after.board.coverTag).toBe(tag);
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
  expect(observer.writes).toEqual([]);
});
