import { expect, test } from '@playwright/test';
import { iconPaths } from '../../server/icons/library.mjs';
import { renderBoardSvg } from '../../src/board-svg.ts';
import { firstIcon, firstIds, libraryIcon } from '../support/icons.mjs';

test('l’export SVG embarque les pixels et le texte alternatif du pictogramme', async () => {
  for (const url of [firstIcon('star', '#0963ea'), libraryIcon('star', '#0963ea')]) {
    const svg = await renderBoardSvg([{ id: 'icone', type: 'image', imageAlt: 'Étoile', x: 0, y: 0, w: 80, h: 80,
      fill: '#00000000', strokeWidth: 0, url }]).text();
    expect(svg).toContain('xlink:href="' + url + '"');
    expect(svg).toContain('aria-label="Étoile"');
    expect(svg).toContain('fill="#00000000"');
  }
});

test('le navigateur décode chaque pictogramme local avec une encre opaque et un fond transparent', async ({ page }) => {
  const sources = [
    ...firstIds.map(id => ({ id: 'première ' + id, url: firstIcon(id, '#0956ef') })),
    ...[...iconPaths.keys()].map(id => ({ id, url: libraryIcon(id, '#0956ef') })),
  ];
  expect(sources.length).toBeGreaterThan(2_600);
  const invalid = await page.evaluate(async entries => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const failures = [];
    for (const { id, url } of entries) {
      const image = new Image();
      image.src = url;
      await image.decode();
      context.clearRect(0, 0, 192, 192);
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, 192, 192).data;
      let opaque = 0;
      let wrongColor = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] !== 255) continue;
        opaque++;
        if (pixels[i] !== 9 || pixels[i + 1] !== 86 || pixels[i + 2] !== 239) wrongColor++;
      }
      if (image.naturalWidth !== 192 || image.naturalHeight !== 192 || pixels[3] !== 0 || !opaque || wrongColor) {
        failures.push({ id, opaque, wrongColor, cornerAlpha: pixels[3] });
      }
    }
    return failures;
  }, sources);
  expect(invalid).toEqual([]);
});
