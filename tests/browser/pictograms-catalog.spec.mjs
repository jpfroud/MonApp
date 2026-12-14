import { expect, test } from '@playwright/test';
import { renderBoardSvg } from '../../src/board-svg.ts';
import { pictograms, pictogramUrl } from '../../src/pictograms.ts';

test('l’export SVG embarque les pixels et le texte alternatif du pictogramme', async () => {
  const icon = pictograms[0];
  const url = pictogramUrl(icon, '#0963ea');
  const svg = await renderBoardSvg([{ id: 'icone', type: 'image', imageAlt: icon.label, x: 0, y: 0, w: 80, h: 80,
    fill: '#00000000', strokeWidth: 0, url }]).text();
  expect(svg).toContain('xlink:href="' + url + '"');
  expect(svg).toContain('aria-label="' + icon.label + '"');
  expect(svg).toContain('fill="#00000000"');
});

test('le navigateur décode chaque pictogramme local avec une encre opaque et un fond transparent', async ({ page }) => {
  const sources = pictograms.map(icon => ({ id: icon.id, url: pictogramUrl(icon, '#0956ef') }));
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
