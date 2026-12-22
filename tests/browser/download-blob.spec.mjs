import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { expectedDownloadFilename, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function openExportBoard(page) {
  await registerByApi(page, 'Export différé');
  const frame = { id: randomUUID(), type: 'frame', text: 'Atelier', x: 0, y: 0, w: 400, h: 250 };
  const response = await page.request.post('/api/boards/import', { data: {
    name: 'Export différé', objects: [frame, { id: randomUUID(), type: 'sticky', text: 'Décisions',
      frameParentId: frame.id, x: 80, y: 80, w: 188, h: 160, color: '#f9e1a9' }],
    presentationSequence: [{ id: frame.id, omitted: false }],
  } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto('/?board=' + board.id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function revoked(page, index) {
  return page.evaluate(index => window.revokedDownloadUrls.has(window.deferredDownloads[index].url), index);
}

async function svgAvailable(page, index) {
  return page.evaluate(async index => {
    const image = new Image();
    image.src = window.deferredDownloads[index].url;
    try { await image.decode(); return true; } catch { return false; }
  }, index);
}

test('export blobs survive delayed browser consumption and are released separately', async ({ page, browserName }) => {
  await page.clock.install();
  await openExportBoard(page);
  // Hold the real browser click until the URL would formerly have expired. Keep application timers under
  // the simulated clock so the regression does not depend on scheduler delays or the OS save dialog.
  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    const revoke = URL.revokeObjectURL;
    window.deferredDownloads = [];
    window.revokedDownloadUrls = new Set();
    URL.revokeObjectURL = function (url) {
      window.revokedDownloadUrls.add(url);
      return revoke.call(this, url);
    };
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download || !this.href.startsWith('blob:')) return click.call(this);
      window.deferredDownloads.push({ anchor: this, url: this.href, createdAt: Date.now() });
      if (window.rejectNextDownload) throw new Error('Clic de téléchargement refusé');
    };
    window.consumeDownload = index => click.call(window.deferredDownloads[index].anchor);
  });

  async function deferredExport(command, extension, index) {
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Exporter');
    await button(page, command).click();
    await expect.poll(() => page.evaluate(() => window.deferredDownloads.length)).toBe(index + 1);
    expect(await revoked(page, index)).toBe(false);
    await page.clock.fastForward(2_000);
    if (extension === 'svg') expect(await svgAvailable(page, index)).toBe(true);
    expect(await revoked(page, index)).toBe(false);
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.evaluate(index => window.consumeDownload(index), index),
    ]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename('Export différé.' + extension, browserName));
    expect(await download.failure()).toBeNull();
    return readFile(await download.path());
  }

  const svg = await deferredExport('Exporter en SVG', 'svg', 0);
  expect(svg.toString('utf8')).toContain('Décisions');
  const deck = await deferredExport('Exporter en PowerPoint', 'pptx', 1);
  expect(strFromU8(unzipSync(deck)['ppt/slides/slide1.xml'])).toContain('Export différé');

  await page.evaluate(() => { window.rejectNextDownload = true; });
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Exporter');
  await button(page, 'Exporter en SVG').click();
  await expect(page.getByText('Clic de téléchargement refusé', { exact: true })).toBeVisible();
  expect(await revoked(page, 2)).toBe(true);
  expect(await revoked(page, 0)).toBe(false);
  expect(await revoked(page, 1)).toBe(false);

  const firstExpiry = await page.evaluate(() => window.deferredDownloads[0].createdAt + 5 * 60_000);
  await page.clock.pauseAt(firstExpiry + 100);
  expect(await revoked(page, 0)).toBe(true);
  expect(await revoked(page, 1)).toBe(false);
  const secondExpiry = await page.evaluate(() => window.deferredDownloads[1].createdAt + 5 * 60_000 - Date.now());
  await page.clock.fastForward(Math.max(0, secondExpiry + 100));
  expect(await revoked(page, 1)).toBe(true);
});
