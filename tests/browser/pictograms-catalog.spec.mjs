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
    // Un logiciel de dessin ne lit pas toujours une couleur à huit chiffres : la transparence s’écrit à part.
    expect(svg).toMatch(/fill="#000000" fill-opacity="0"/u);
  }
});

test('chaque icône posée a son encre, un fond transparent et le dessin montré dans le panneau', async ({ page }) => {
  test.setTimeout(120_000); // Plus de cinq mille images à décoder.
  const sources = [
    ...firstIds.map(id => ({ id: 'première ' + id, url: firstIcon(id, '#0956ef') })),
    ...[...iconPaths].map(([id, path]) => ({ id, path, url: libraryIcon(id, '#0956ef') })),
  ];
  expect(sources.length).toBeGreaterThan(2_600);
  const invalid = await page.evaluate(async entries => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const read = async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      context.clearRect(0, 0, 192, 192);
      context.drawImage(image, 0, 0);
      return { image, pixels: context.getImageData(0, 0, 192, 192).data };
    };
    // Le même SVG que le bouton du panneau.
    const button = path => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 24 24" '
      + `fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`);
    const failures = [];
    for (const { id, path, url } of entries) {
      const { image, pixels } = await read(url);
      const drawn = path ? (await read(button(path))).pixels : pixels;
      let opaque = 0;
      let wrongColor = 0;
      let different = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        // Le lissage des bords varie un peu d’un navigateur à l’autre, jamais de la moitié.
        if (Math.abs(pixels[i + 3] - drawn[i + 3]) > 128) different++;
        if (pixels[i + 3] !== 255) continue;
        opaque++;
        if (pixels[i] !== 9 || pixels[i + 1] !== 86 || pixels[i + 2] !== 239) wrongColor++;
      }
      if (image.naturalWidth !== 192 || image.naturalHeight !== 192 || pixels[3] !== 0 || !opaque || wrongColor || different > 10) {
        failures.push({ id, opaque, wrongColor, different, cornerAlpha: pixels[3] });
      }
    }
    return failures;
  }, sources);
  expect(invalid).toEqual([]);
});
