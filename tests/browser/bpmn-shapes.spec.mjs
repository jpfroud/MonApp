import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { armTool, createBoardByApi, grantByApi, openBoardSearch, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const properties = view => view.getByRole('complementary', { name: 'Propriétés', exact: true });
const outline = view => view.getByRole('complementary', { name: 'Rechercher', exact: true });
const position = view => properties(view).getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const symbolLabel = 'Événement intermédiaire';
const stepLabel = 'Revu & signé';

async function draw(page, bounds, start, end) {
  await page.mouse.move(bounds.x + start.x, bounds.y + start.y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + end.x, bounds.y + end.y, { steps: 8 });
  await page.mouse.up();
}

async function showOutline(view) {
  if (await outline(view).isVisible()) return;
  await openBoardSearch(view);
  await expect(outline(view)).toBeVisible();
}

async function downloadSvg(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Exporter');
  const [download] = await Promise.all([view.waitForEvent('download'), button(view, 'Exporter en SVG').click()]);
  expect(download.suggestedFilename()).toMatch(/\.svg$/u);
  const xml = await readFile(await download.path(), 'utf8');
  return view.evaluate(({ xml, stepLabel }) => {
    const svg = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const number = (node, attribute) => Number(node.getAttribute(attribute));
    const rings = [...svg.querySelectorAll('ellipse')].map(ring => ({
      x: number(ring, 'cx'), y: number(ring, 'cy'), rx: number(ring, 'rx'), ry: number(ring, 'ry'), fill: ring.getAttribute('fill'),
    })).sort((a, b) => b.rx - a.rx);
    const text = [...svg.querySelectorAll('text')].find(node => node.textContent === stepLabel);
    const span = text?.querySelector('tspan');
    const clipId = /^url\(#([\w-]+)\)$/u.exec(text?.getAttribute('clip-path') ?? '')?.[1];
    const clip = clipId && svg.getElementById(clipId)?.querySelector('rect');
    const paths = [...svg.querySelectorAll('path[stroke]')];
    const [, x1, y1, x2, y2] = /^M ([\d.-]+) ([\d.-]+) L ([\d.-]+) ([\d.-]+)/u.exec(paths[0]?.getAttribute('d') ?? '') ?? [];
    return {
      root: svg.documentElement.localName,
      rings,
      text: span && clip ? { content: text.textContent, alignment: text.getAttribute('text-anchor'),
        x: number(span, 'x'), y: number(span, 'y'), clipY: number(clip, 'y'), clipHeight: number(clip, 'height') } : null,
      pathCount: paths.length,
      connector: x1 === undefined ? null : { start: { x: Number(x1), y: Number(y1) }, end: { x: Number(x2), y: Number(y2) } },
    };
  }, { xml, stepLabel });
}

function expectSymbolInSvg(svg, object) {
  expect(svg.root).toBe('svg');
  expect(svg.rings).toHaveLength(2);
  const [outer, inner] = svg.rings;
  expect(outer.x).toBeCloseTo(object.x + object.w / 2, 3);
  expect(outer.rx).toBeCloseTo(outer.ry, 3);
  expect(inner).toMatchObject({ x: outer.x, y: outer.y, fill: 'none' });
  expect(inner.rx).toBeGreaterThan(0);
  expect(inner.rx).toBeLessThan(outer.rx);
  expect(svg.text).toMatchObject({ content: stepLabel, alignment: 'middle' });
  expect(svg.text.x).toBeCloseTo(outer.x, 3);
  expect(svg.text.clipY).toBeGreaterThan(outer.y + outer.ry);
  expect(svg.text.y).toBeGreaterThan(svg.text.clipY);
  expect(svg.text.y).toBeLessThan(svg.text.clipY + svg.text.clipHeight);
  expect(svg.pathCount).toBe(1);
  expect(svg.connector).not.toBeNull();
  const { start } = svg.connector;
  expect(Math.hypot((start.x - outer.x) / outer.rx, (start.y - outer.y) / outer.ry)).toBeCloseTo(1, 3);
}

test('a BPMN symbol keeps its label and outlined connection on the board and in the SVG', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Maëlle'), registerByApi(reader, 'Sacha')]);
    const id = await createBoardByApi(page, 'Processus de validation');
    await grantByApi(page, id, email, 'viewer');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page, reader].map(async view => {
      await view.goto(`/?board=${id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    const canvas = page.getByTestId('board-canvas');
    const snapshot = async view => {
      const response = await view.request.get(`/api/boards/${id}`);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    await showOutline(page);
    await showOutline(reader);
    await button(page, 'Formes et connecteurs').click();
    const picker = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
    await picker.locator('summary').getByText('Processus BPMN', { exact: true }).click();
    const symbols = picker.getByRole('group', { name: 'Processus BPMN', exact: true });
    await expect(symbols.getByRole('button')).toHaveCount(8);
    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    const x = Math.round(bounds.width / 2);
    const y = Math.round(bounds.height / 2);
    await button(symbols, symbolLabel).scrollIntoViewIfNeeded();
    const source = await button(symbols, symbolLabel).boundingBox();
    await draw(page, { x: 0, y: 0 }, { x: source.x + source.width / 2, y: source.y + source.height / 2 },
      { x: bounds.x + x - 150, y: bounds.y + y - 55 });
    await expect(picker).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page)).revision).toBe(1);
    const [symbol] = (await snapshot(page)).objects;
    expect(symbol).toMatchObject({ type: 'rect', shape: 'bpmn-intermediate', w: 88, h: 88 });
    await expect(canvas).toBeFocused();
    await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
    await expect(outline(reader).getByRole('button', { name: /^Événement intermédiaire/u })).toBeVisible();

    await armTool(page, 'r');
    await draw(page, bounds, { x: x + 65, y: y - 65 }, { x: x + 205, y: y + 35 });
    await expect.poll(async () => (await snapshot(page)).revision).toBe(2);
    const target = (await snapshot(page)).objects.find(object => object.id !== symbol.id);
    expect(target).toMatchObject({ type: 'rect', shape: 'rounded-rectangle' });
    await armTool(page, 'l');
    await draw(page, bounds, { x: x - 150, y: y - 73 }, { x: x + 135, y: y - 15 });
    await expect.poll(async () => (await snapshot(page)).revision).toBe(3);
    const connector = (await snapshot(page)).objects.find(object => object.type === 'connector');
    expect(connector).toMatchObject({ fromId: symbol.id, toId: target.id, lineAnchors: 'outline' });

    await showOutline(page);
    await outline(page).getByRole('button', { name: /^Événement intermédiaire/u }).click();
    const field = (await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true });
    await field.fill(stepLabel);
    await field.blur();
    await expect.poll(async () => (await snapshot(reader)).objects.find(object => object.id === symbol.id)).toMatchObject({
      id: symbol.id, shape: 'bpmn-intermediate', text: stepLabel,
    });
    await expect(button(reader, 'Sélection (V)')).toBeVisible();
    await expect(button(reader, 'Formes et connecteurs')).toHaveCount(0);
    await outline(reader).getByRole('button', { name: /^Revu & signé/u }).click();
    const viewerText = (await showObjectProperties(reader)).getByRole('textbox', { name: 'Texte', exact: true });
    await expect(viewerText).toHaveValue(stepLabel);
    await expect(viewerText).not.toBeEditable();
    await expect(position(reader)).toBeDisabled();
    const before = await downloadSvg(reader);
    expectSymbolInSvg(before, symbol);

    const nextX = Math.round(symbol.x) - 80;
    await position(page).fill(String(nextX));
    await position(page).blur();
    await expect(position(reader)).toHaveValue(String(nextX));
    const after = await downloadSvg(reader);
    expectSymbolInSvg(after, { ...symbol, x: nextX });
    expect(after.connector.start.x).toBeLessThan(before.connector.start.x - 60);
    const final = await snapshot(reader);
    expect(final.revision).toBe(5);
    expect(final.objects).toHaveLength(3);
    expect(final.objects.find(object => object.id === connector.id)).toMatchObject({ fromId: symbol.id, toId: target.id, lineAnchors: 'outline' });
  } finally {
    await context.close();
  }
});
