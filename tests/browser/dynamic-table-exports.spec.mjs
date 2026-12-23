import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openExport, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true });

const at = (address, y) => ({ x: address * 256 + 1, y });
const heads = ['Tâche', 'État', 'Qui', 'Vu', 'Le'];
const lines = [['Affiche du salon', 'À faire', 'Lou', '', '2027-03-02'], ['Réserver la salle', 'En cours', 'Noa', '☑', ''], ['Inviter les partenaires et relancer ceux qui n’ont pas répondu', 'À faire', '', '', '']];
// Nom « Équipe », types texte, choix, personne, case et date, vue « Colonnes » ajoutée.
const table = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 900, h: 224, stroke: '#c9ccd8', strokeWidth: 1,
  text: `monapp-table/1\n${JSON.stringify([heads, ...lines])}`, points: [at(9500, 5), at(9511, 17), at(9512, 4), at(9513, 2), at(9514, 3),
    ...[[0xc3, 0x89, 0x71], [0x75, 0x69, 0x70], [0x65, 0, 0]].map(([a, b, c], index) => at(9600 + index, (a << 16) + (b << 8) + c))] };

let saved = 0;
async function exported(page, format) {
  await page.keyboard.press('Escape');
  const dialog = await openExport(page, `Exporter en ${format}`);
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: `Exporter en ${format}`, exact: true }).click()]);
  if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/${++saved}-${file.suggestedFilename()}`);
  return readFile(await file.path());
}

/** Taille de l’image et part de pixels d’une couleur dans un cadre du tableau, l’image commençant à `left`, `top`. */
const colors = (page, bytes, { x, y, w, h }, color, top) => page.evaluate(async ({ source, box, color, top }) => {
  const image = new Image();
  image.src = `data:image/png;base64,${source}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const drawing = canvas.getContext('2d');
  drawing.drawImage(image, 0, 0);
  const scale = image.naturalWidth / (900 + 64);
  const { data } = drawing.getImageData((box.x + 32) * scale, (box.y - top) * scale, box.w * scale, box.h * scale);
  let found = 0;
  for (let index = 0; index < data.length; index += 4) if (color.every((value, part) => Math.abs(value - data[index + part]) < 12)) found++;
  return { ratio: image.naturalHeight / image.naturalWidth, share: found / (data.length / 4) };
}, { source: bytes.toString('base64'), box: { x, y, w, h }, color, top });

test('l’image, le SVG et le PDF portent le nom, le type des colonnes et la vue affichée', async ({ page }) => {
  await registerByApi(page, 'Anne Export');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects: [table, { id: randomUUID(), type: 'sticky', x: 30, y: 70, w: 60, h: 60, text: 'Dessous', color: '#ff0000' }] } });
  const { board: { id } } = await imported.json();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');

  const grid = await exported(page, 'PNG');
  // Nom compris : la page monte de 32 au-dessus du tableau, plus la marge.
  const name = await colors(page, grid, { x: 0, y: -28, w: 60, h: 20 }, [36, 38, 56], -64);
  expect(name.ratio).toBeCloseTo((224 + 32 + 64) / 964, 2);
  expect(name.share).toBeGreaterThan(0.05);
  const icon = await colors(page, grid, { x: 180 - 24, y: 20, w: 16, h: 16 }, [36, 38, 56], -64);
  const svg = (await exported(page, 'SVG')).toString();
  expect(svg).toContain('>Équipe</text>');
  expect(svg.match(/stroke-linecap="round" stroke-linejoin="round"\/>/gu)).toHaveLength(5);
  expect(icon.share + (await colors(page, grid, { x: 180 - 24, y: 20, w: 16, h: 16 }, [93, 96, 117], -64)).share).toBeGreaterThan(0.05);

  await page.getByRole('tab', { name: 'Colonnes' }).click();
  await expect(page.getByTestId('table-lanes')).toBeVisible();
  const lanes = await exported(page, 'PNG');
  expect((await colors(page, lanes, { x: 14, y: 100, w: 6, h: 10 }, [233, 235, 243], -64)).share).toBeGreaterThan(0.9);
  const lanesSvg = (await exported(page, 'SVG')).toString();
  for (const text of ['Équipe', 'À faire', 'En cours', 'Fait', 'Affiche du salon', 'Lou · 2027-03-02', 'Noa · Vu']) expect(lanesSvg).toContain(`>${text}</text>`);
  // Comme à l’écran, la vue couvre le post-it posé sur le tableau.
  expect(lanesSvg.indexOf('Dessous')).toBeLessThan(lanesSvg.indexOf('>Affiche du salon</text>'));
  expect((await colors(page, lanes, { x: 30, y: 70, w: 60, h: 60 }, [255, 0, 0], -64)).share).toBe(0);
  expect(lanesSvg).not.toContain('stroke-linecap="round" stroke-linejoin="round"/>');
  const pdf = await exported(page, 'PDF');
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
});
