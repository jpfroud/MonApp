import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { openPdf } from './pdf-support.mjs';
import { expectedDownloadFilename, registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const green = '#1f9d55';
const blue = '#2459d8';
const red = '#d83a3a';
const purple = '#8a3fd1';
const block = (fill, x, y, extra) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', x, y, w: 120, h: 120, fill, strokeWidth: 0, ...extra });
const middle = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const near = (color, hex) => [1, 3, 5].every((offset, index) => Math.abs(color[index] - Number.parseInt(hex.slice(offset, offset + 2), 16)) < 12);

async function openScene(page, name, objects) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.post('/api/boards/import-batch', {
    headers: { 'X-MonApp-Account': user.id }, data: { importId: randomUUID(), boards: [{ name, objects }] },
  });
  expect(response.status()).toBe(201);
  const { boards: [board] } = await response.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

async function exportBoard(page, command) {
  await button(page, 'Options du tableau').click();
  const menu = await showBoardOptionsGroup(page, 'Exporter');
  const [file] = await Promise.all([page.waitForEvent('download'), button(menu, command).click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

// La page d’un tableau suit son contenu, avec 32 unités de marge et 35 au-dessus d’une zone pour son titre, à 1,5 point par unité.
function boardPoints(objects, targets) {
  const left = Math.min(...objects.map(object => object.x)) - 32;
  const top = Math.min(...objects.map(object => object.y - (object.type === 'frame' ? 35 : 0))) - 32;
  return targets.map(target => [(middle(target).x - left) * 1.5, (middle(target).y - top) * 1.5]);
}

function mixedScene() {
  const first = { id: randomUUID(), type: 'frame', text: 'Idées', x: 0, y: 0, w: 600, h: 400 };
  const second = { id: randomUUID(), type: 'frame', text: 'Décisions', x: 0, y: 600, w: 600, h: 400 };
  const nested = { id: randomUUID(), type: 'frame', text: 'Détail', x: 300, y: 100, w: 250, h: 250, frameParentId: first.id };
  const inside = block(green, 60, 80, { frameParentId: first.id });
  const deep = block(purple, 360, 160, { frameParentId: nested.id });
  const beside = block(blue, 900, 300);
  const across = block(red, 540, 700);
  return { first, second, nested, inside, deep, beside, across, objects: [first, second, nested, inside, deep, beside, across] };
}

test('le PDF et le PowerPoint du tableau contiennent aussi ce qui est posé hors des zones', async ({ page, browser, browserName }) => {
  const scene = mixedScene();
  await registerByApi(page, 'Inès Export');
  await openScene(page, 'Exports complets', scene.objects);

  // Un message ne reste que quelques secondes : relever tous ceux qui passent.
  await page.evaluate(() => {
    window.shownMessages = [];
    new MutationObserver(() => {
      if (document.body.innerText.includes('en dehors du fichier. L’export')) window.shownMessages.push(document.body.innerText);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const pdf = await exportBoard(page, 'Exporter en PDF');
  expect(pdf.name).toBe(expectedDownloadFilename('Exports complets.pdf', browserName));
  const reader = await openPdf(browser, pdf.bytes);
  try {
    expect(reader.pages).toEqual([{ width: 1626, height: 1648.5 }]);
    const placed = [scene.inside, scene.deep, scene.beside, scene.across];
    const colors = await reader.colors(1, boardPoints(scene.objects, placed));
    for (const [index, object] of placed.entries()) expect(near(colors[index], object.fill), `${object.fill} → ${colors[index]}`).toBe(true);
  } finally { await reader.close(); }

  const deck = unzipSync((await exportBoard(page, 'Exporter en PowerPoint')).bytes);
  expect(await page.evaluate(() => window.shownMessages)).toEqual([]);
  const slides = Object.keys(deck).filter(name => /^ppt\/slides\/slide\d+\.xml$/u.test(name));
  expect(slides).toHaveLength(1);
  const inks = await page.evaluate(async ({ jpeg, fills }) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${jpeg}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const wanted = fills.map(fill => [1, 3, 5].map(offset => Number.parseInt(fill.slice(offset, offset + 2), 16)));
    const counts = fills.map(() => 0);
    for (let i = 0; i < data.length; i += 4) wanted.forEach((color, index) => {
      if (color.every((value, channel) => Math.abs(data[i + channel] - value) < 12)) counts[index]++;
    });
    const scale = canvas.width / 1084;
    return counts.map(count => Math.round(100 * count / (120 * scale) ** 2));
  }, { jpeg: Buffer.from(deck['ppt/media/slide1.jpg']).toString('base64'), fills: [green, purple, blue, red] });
  for (const share of inks) expect(share).toBeGreaterThan(95);
});

test('l’export par zone annonce ce qu’il laisse de côté, avant puis après le téléchargement', async ({ page, browser, browserName }) => {
  const scene = mixedScene();
  await registerByApi(page, 'Inès Zones');
  await openScene(page, 'Exports par zone', scene.objects);
  await button(page, 'Options du tableau').click();
  const menu = await showBoardOptionsGroup(page, 'Exporter');
  await expect(menu.getByText('Par zone : 2 objets restent en dehors du fichier.', { exact: true })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), button(menu, 'Exporter les zones en PDF').click()]);
  expect(file.suggestedFilename()).toBe(expectedDownloadFilename('Exports par zone-zones.pdf', browserName));
  await expect(page.getByText('Zones exportées : 2 objets restent en dehors du fichier. L’export du tableau entier contient tout.', { exact: true })).toBeVisible();

  const reader = await openPdf(browser, await readFile(await file.path()));
  try {
    expect(reader.pages).toEqual([{ width: 900, height: 600 }, { width: 900, height: 600 }]);
    const [inside, deep] = await reader.colors(1, [[180, 210], [630, 330]]);
    expect(near(inside, green) && near(deep, purple), `${inside} ${deep}`).toBe(true);
    // Le rectangle à cheval est coupé au bord de la deuxième page.
    expect(near((await reader.colors(2, [[870, 240]]))[0], red)).toBe(true);
  } finally { await reader.close(); }

  const deck = unzipSync((await exportBoard(page, 'Exporter les zones en PowerPoint')).bytes);
  expect(Object.keys(deck).filter(name => name.startsWith('ppt/media/'))).toHaveLength(2);
});

test('un tableau de cent vingt objets tient sur une page nette, sans raccord visible', async ({ page, browser }) => {
  const band = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: 0, y: 5400, w: 7200, h: 300, fill: blue, strokeWidth: 0 };
  const column = { ...band, id: randomUUID(), x: 6880, y: 0, w: 280, h: 5000 };
  const notes = Array.from({ length: 118 }, (_, index) => ({ id: randomUUID(), type: 'sticky', text: '', fill: '#ffe066',
    x: (index % 15) * 480, y: Math.floor(index / 15) * 640, w: 160, h: 160 }));
  await registerByApi(page, 'Inès Netteté');
  await openScene(page, 'Grand tableau', [band, column, ...notes]);
  const { bytes } = await exportBoard(page, 'Exporter en PDF');

  const images = [...bytes.toString('latin1').matchAll(/\/Subtype \/Image\s+\/Width (\d+)\s+\/Height (\d+)/gu)].map(([, width, height]) => [Number(width), Number(height)]);
  expect(images.length).toBeGreaterThan(20);
  for (const size of images) expect(Math.max(...size)).toBeLessThanOrEqual(2048);
  const pixels = images.reduce((sum, [width, height]) => sum + width * height, 0);
  // Au moins deux pixels par unité dans chaque sens, sur les 7 264 × 5 764 unités de la page.
  expect(pixels).toBeGreaterThanOrEqual(4 * 7264 * 5764);

  const reader = await openPdf(browser, bytes);
  try {
    expect(reader.pages).toEqual([{ width: 10896, height: 8646 }]);
    const [first, ...rest] = await reader.colors(1, boardPoints([band, column, ...notes], notes), 0.12);
    expect(first[2]).toBeLessThan(140);
    expect(rest.filter(color => Math.abs(color[0] - first[0]) + Math.abs(color[1] - first[1]) + Math.abs(color[2] - first[2]) < 12)).toHaveLength(117);
    // Les deux aplats traversent toutes les images d’une rangée et d’une colonne : un raccord y laisserait un trait clair.
    const row = Array.from({ length: 1200 }, (_, index) => [60 + index * 8.95, (5550 + 32) * 1.5]);
    const fall = Array.from({ length: 830 }, (_, index) => [(7020 + 32) * 1.5, 60 + index * 8.95]);
    expect((await reader.colors(1, [...row, ...fall], 0.12)).filter(color => !near(color, blue))).toEqual([]);
  } finally { await reader.close(); }

  // La diapositive du tableau entier garde au moins un pixel pour deux unités : 2 048 pixels rendaient le texte flou.
  const deck = unzipSync((await exportBoard(page, 'Exporter en PowerPoint')).bytes);
  const [width, height, corner] = await page.evaluate(async jpeg => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${jpeg}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const scale = image.naturalWidth / 7264;
    canvas.getContext('2d').drawImage(image, 112 * scale, 112 * scale, 1, 1, 0, 0, 1, 1);
    return [image.naturalWidth, image.naturalHeight, [...canvas.getContext('2d').getImageData(0, 0, 1, 1).data]];
  }, Buffer.from(deck['ppt/media/slide1.jpg']).toString('base64'));
  expect(width).toBeGreaterThanOrEqual(4096);
  expect(Math.abs(width / height - 7264 / 5764)).toBeLessThan(0.01);
  expect(corner[0]).toBeGreaterThan(240);
  expect(corner[2]).toBeLessThan(140);
});

test('un grand titre de zone entre dans la page, un objet transparent ne l’agrandit pas', async ({ page, browser }) => {
  const area = { id: randomUUID(), type: 'frame', text: 'MMMM', fontSize: 96, x: 0, y: 0, w: 600, h: 400 };
  const forgotten = block(blue, 40_000, 40_000, { opacity: 0 });
  await registerByApi(page, 'Inès Titre');
  await openScene(page, 'Grand titre', [area, forgotten]);
  const reader = await openPdf(browser, (await exportBoard(page, 'Exporter en PDF')).bytes);
  try {
    // Le titre occupe 129 unités, 4 au-dessus du bord : (400 + 133 + 64) × 1,5.
    expect(reader.pages).toEqual([{ width: 996, height: 895.5 }]);
    // Le haut des lettres est là : de l’encre dans la première moitié de la ligne du titre.
    const line = Array.from({ length: 400 }, (_, index) => [62 + index, (32 + 40) * 1.5]);
    expect((await reader.colors(1, line)).filter(color => color[0] < 190).length).toBeGreaterThan(20);
  } finally { await reader.close(); }
});
