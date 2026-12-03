import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const boardUrl = id => `/?board=${id}`;

async function openBoard(view, id, frameId) {
  await view.goto(`${boardUrl(id)}${frameId ? `#prototype=${frameId}` : ''}`);
  await expect(view.locator('#connection-status')).toContainText('En direct');
}

function checkbox(view, name) {
  return view.getByRole('region', { name: 'Lecteur du prototype', exact: true })
    .locator('.prototype-player__screen').getByRole('checkbox', { name, exact: true });
}

async function downloadNativeBoard(view) {
  await button(view, 'Options du tableau').click();
  const options = await showBoardOptionsGroup(view, 'Exporter');
  const [download] = await Promise.all([
    view.waitForEvent('download'), button(options, 'Exporter le tableau (JSON)').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.monapp\.json$/u);
  return readFile(await download.path());
}

function transfer(canvas, action, entries = []) {
  return canvas.evaluate((surface, { action, entries }) => {
    const data = new DataTransfer();
    for (const [mime, content] of entries) data.setData(mime, content);
    const event = new ClipboardEvent(action, { bubbles: true, cancelable: true });
    // Firefox discards clipboardData passed to the constructor for synthetic events.
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
    return { handled: event.defaultPrevented, entries: Array.from(data.types, mime => [mime, data.getData(mime)]) };
  }, { action, entries });
}

async function boardState(view, id) {
  const response = await view.request.get(`/api/boards/${id}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

test('pasting a prototype checkbox keeps its definition and native exports omit reading choices', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const sourceReader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([
      registerByApi(page, 'Propriétaire de la maquette'), registerByApi(sourceReader, 'Lectrice de la maquette'),
    ]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Préférences', x: 0, y: 0, w: 400, h: 220 };
    const control = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Recevoir un rappel',
      prototypeControl: 'checkbox', frameParentId: frame.id, x: 52, y: 68, w: 174, h: 58 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Original transportable', objects: [frame, control] } });
    expect(imported.status()).toBe(201);
    const { board: source } = await imported.json();
    const destinationId = await createBoardByApi(page, 'Copie indépendante');
    await grantByApi(page, source.id, readerEmail, 'viewer');
    await grantByApi(page, destinationId, readerEmail, 'viewer');

    await openBoard(page, source.id);
    const sourceBefore = await downloadNativeBoard(page);
    expect(JSON.parse(sourceBefore)).toMatchObject({ objects: [frame, control] });
    await openBoard(sourceReader, source.id, frame.id);
    const original = checkbox(sourceReader, control.text);
    await expect(original).toBeVisible();
    await expect(original).not.toBeChecked();
    await original.press('Space');
    await expect(original).toBeChecked();
    const sourceAfter = await downloadNativeBoard(page);
    expect(sourceAfter.equals(sourceBefore)).toBe(true);

    const canvas = page.getByTestId('board-canvas');
    await canvas.press('Control+a');
    const copied = await transfer(canvas, 'copy');
    expect(copied.handled).toBe(true);
    const text = copied.entries.find(([mime]) => mime === 'text/plain')?.[1];
    const prefix = 'MonApp/1\n';
    expect(text?.startsWith(prefix)).toBe(true);
    const definitions = JSON.parse(text.slice(prefix.length));
    expect(definitions).toEqual(expect.arrayContaining([expect.objectContaining(frame), expect.objectContaining(control)]));
    expect(definitions).toHaveLength(2);

    await openBoard(page, destinationId);
    // Use the portable text representation consumed when the custom clipboard type is unavailable.
    expect((await transfer(canvas, 'paste', [['text/plain', text]])).handled).toBe(true);
    await expect.poll(async () => (await boardState(page, destinationId)).objects.length).toBe(2);
    const destination = await boardState(page, destinationId);
    const copiedFrame = destination.objects.find(object => object.type === 'frame');
    const copiedControl = destination.objects.find(object => object.type === 'rect');
    expect(copiedFrame).toMatchObject({ text: frame.text, w: frame.w, h: frame.h });
    expect(copiedControl).toMatchObject({ text: control.text, prototypeControl: 'checkbox', shape: 'rectangle',
      frameParentId: copiedFrame.id, w: control.w, h: control.h });
    expect([copiedFrame.id, copiedControl.id]).not.toContain(frame.id);
    expect([copiedFrame.id, copiedControl.id]).not.toContain(control.id);
    expect(copiedControl.x - copiedFrame.x).toBeCloseTo(control.x - frame.x);
    expect(copiedControl.y - copiedFrame.y).toBeCloseTo(control.y - frame.y);

    const destinationBefore = await downloadNativeBoard(page);
    expect(JSON.parse(destinationBefore)).toMatchObject(destination);
    const destinationReader = await readerContext.newPage();
    await openBoard(destinationReader, destinationId, copiedFrame.id);
    const pasted = checkbox(destinationReader, control.text);
    await expect(pasted).toBeVisible();
    await expect(pasted).not.toBeChecked();
    await expect(original).toBeChecked();
    await pasted.click();
    await expect(pasted).toBeChecked();
    const destinationAfter = await downloadNativeBoard(page);
    expect(destinationAfter.equals(destinationBefore)).toBe(true);
    const unchangedSource = await boardState(page, source.id);
    expect(JSON.parse(sourceAfter)).toMatchObject(unchangedSource);
  } finally { await readerContext.close(); }
});
