import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { emojiCropOf, emojiIdOf, emojiOriginalOf, encodeEmojiCrop } from '../../server/emojis/image.mjs';
import { bytesOf, chunk, iconCropOf } from '../../server/icons/color.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { encodeCroppedIcon } from '../../server/icons/png.mjs';
import { firstIcon, libraryIcon } from '../support/icons.mjs';
import { grantByApi, openAtStartView, openExport, redoReady, registerByApi, undoReady } from './support.mjs';

const ink = '#243e52';
// Sous WebKit, un service worker ferait les demandes à la place de la page, hors de portée des essais.
test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => { await registerByApi(page, 'Atelier du recadrage'); });

const image = (url, x, y, w, h, more) => ({ id: randomUUID(), type: 'image', imageAlt: 'Repère', x, y, w, h, url, fill: '#00000000', strokeWidth: 0, ...more });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const cropper = page => page.getByTestId('image-cropper');
const bar = page => page.getByRole('group', { name: 'Recadrage', exact: true });

async function open(page, objects, zoom = 1) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Repères', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id, { x: 0, y: 0, zoom });
  const live = async () => (await (await page.request.get('/api/boards/' + id)).json()).objects;
  return { id, live };
}

/** Points d’une ligne de l’écran ou d’une image : ceux à l’encre, et ceux à mi-chemin du fond, qui font un bord flou. */
const softness = (page, bytes, [red, green, blue] = [0x24, 0x3e, 0x52]) => page.evaluate(async ({ source, solidInk }) => {
  const picture = new Image();
  picture.src = source;
  await picture.decode();
  const surface = Object.assign(document.createElement('canvas'), { width: picture.naturalWidth, height: 1 });
  const context = surface.getContext('2d');
  context.drawImage(picture, 0, -Math.floor(picture.naturalHeight / 2));
  const { data } = context.getImageData(0, 0, surface.width, 1);
  let solid = 0, soft = 0;
  for (let at = 0; at < data.length; at += 4) {
    const gap = Math.max(...solidInk.map((value, channel) => Math.abs(data[at + channel] - value)));
    if (gap < 8) solid += 1;
    else if (data[at] < 200 && gap < 160) soft += 1;
  }
  return { solid, soft };
}, { source: 'data:image/png;base64,' + bytes.toString('base64'), solidInk: [red, green, blue] });
/** `y` : hauteur de la ligne, comptée du milieu du tableau. */
async function line(page, y = 0) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return softness(page, await page.screenshot({ clip: { x: box.x + 90, y: Math.floor(box.y + box.height / 2 + y), width: box.width - 180, height: 1 } }));
}
/** Sur la ligne du milieu, bords d’un dessin et points qu’ils occupent : un ou deux par bord net, plusieurs pour une image étirée. */
async function blurred(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  const shot = await page.screenshot({ clip: { x: box.x + 90, y: Math.floor(box.y + box.height / 2), width: box.width - 180, height: 1 } });
  return page.evaluate(async source => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const surface = Object.assign(document.createElement('canvas'), { width: picture.naturalWidth, height: 1 }), context = surface.getContext('2d');
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, surface.width, 1);
    let edges = 0, steps = 0, within = false;
    for (let at = 4; at < data.length; at += 4) {
      const changed = [0, 1, 2].some(channel => Math.abs(data[at + channel] - data[at + channel - 4]) > 14);
      if (changed) steps += 1;
      if (changed && !within) edges += 1;
      within = changed;
    }
    return { edges, steps };
  }, 'data:image/png;base64,' + shot.toString('base64'));
}
const colorBar = page => button(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), 'Couleur du pictogramme');

for (const density of [1, 2]) test.describe(`densité ${density}`, () => {
  test.use({ deviceScaleFactor: density });

  test('une icône recadrée reste nette à 400 %, au bord coupé aussi', async ({ page }) => {
    // Le cadrage coupe le trait gauche de « square » en son milieu : un bord coupé et un bord tracé.
    const crop = { left: 24, top: 60, width: 84, height: 52 };
    for (const [url, region] of [[encodeCroppedIcon('square', iconPaths.get('square'), ink, crop), crop]]) {
      await open(page, [image(url, -42, -26, region.width, region.height)], 4);
      await expect.poll(async () => (await line(page)).solid).toBeGreaterThanOrEqual(30 * density);
      const { solid, soft } = await line(page);
      expect(solid).toBeLessThanOrEqual(33 * density);
      expect(soft).toBeLessThanOrEqual(4);
    }
  });
});

test('recadrer une icône à l’écran : aperçu net, couleur gardée, une annulation par geste, icône entière', async ({ page }, info) => {
  const { live } = await open(page, [image(firstIcon('house', ink), -48, -48, 96, 96)], 4);
  const canvas = page.getByTestId('board-canvas');
  await canvas.click({ position: await canvas.boundingBox().then(({ width, height }) => ({ x: width / 2, y: height / 2 })) });
  const before = (await live())[0];
  await button(page, 'Recadrer l’image').click();
  await expect(bar(page).getByText('192 × 192 px')).toBeVisible();
  await expect(cropper(page).locator('img').first()).toHaveAttribute('src', /^data:image\/svg\+xml,/u);
  await expect(cropper(page).locator('img').last()).toHaveAttribute('src', /^data:image\/svg\+xml,/u);
  await button(page, 'Bord droit').focus();
  for (let step = 0; step < 9; step += 1) await page.keyboard.press('Shift+ArrowLeft');
  await button(page, 'Bord haut').focus();
  for (let step = 0; step < 7; step += 1) await page.keyboard.press('Shift+ArrowDown');
  await expect(bar(page).getByText('102 × 122 px')).toBeVisible();
  await page.screenshot({ path: info.outputPath('apercu.png') });
  await page.keyboard.press('Enter');
  await expect(cropper(page)).toHaveCount(0);
  await expect.poll(async () => iconCropOf((await live())[0].url)).toEqual({ id: 'house', left: 0, top: 70, width: 102, height: 122 });
  const kept = (await live())[0];
  await page.screenshot({ path: info.outputPath('recadree.png') });

  await colorBar(page).click();
  await button(page, 'Appliquer la couleur #2664d7').or(button(page, 'Appliquer la couleur Bleu')).first().click();
  await expect.poll(async () => (await live())[0].url).not.toBe(kept.url);
  const painted = (await live())[0];
  expect(iconCropOf(painted.url)).toEqual(iconCropOf(kept.url));
  expect({ ...painted, url: '' }).toEqual({ ...kept, url: '' });
  await page.keyboard.press('Escape');
  for (const expected of [kept, before]) {
    await undoReady(page);
    await canvas.press('Control+z');
    await expect.poll(async () => (await live())[0]).toEqual(expected);
  }
  for (const expected of [kept, painted]) {
    await redoReady(page);
    await canvas.press('Control+Shift+z');
    await expect.poll(async () => (await live())[0]).toEqual(expected);
  }

  for (const expected of [kept, before]) { await undoReady(page); await canvas.press('Control+z'); await expect.poll(async () => (await live())[0]).toEqual(expected); }
  for (const expected of [kept, painted]) { await redoReady(page); await canvas.press('Control+Shift+z'); await expect.poll(async () => (await live())[0]).toEqual(expected); }

  // Un nouveau recadrage repart de l’icône entière, dans sa nouvelle couleur.
  await canvas.click({ position: await canvas.boundingBox().then(({ width, height }) => ({ x: width / 2 - 20, y: height / 2 + 20 })) });
  await button(page, 'Recadrer l’image').click();
  await expect(bar(page).getByText('102 × 122 px')).toBeVisible();
  await button(bar(page), 'Image entière').click();
  await button(bar(page), 'Valider').click();
  await expect(cropper(page)).toHaveCount(0);
  await expect.poll(async () => { const { x, y, w, h } = (await live())[0]; return { x, y, w, h }; }).toEqual({ x: -48, y: -48, w: 96, h: 96 });
  await expect(colorBar(page)).toBeVisible();
  for (const expected of [painted, kept]) { await undoReady(page); await canvas.press('Control+z'); await expect.poll(async () => (await live())[0]).toEqual(expected); }
});

test('une icône recadrée par une version précédente redevient nette quand on valide de nouveau son cadrage', async ({ page }) => {
  const { id, live } = await open(page, [image(libraryIcon('square', ink), -96, -96, 192, 192)]);
  const object = (await live())[0];
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get('/api/boards/' + id)).json();
  const path = `/api/boards/${id}/image-crops/${object.id}`, headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Draft-Scope': draftScope };
  const { proof } = await (await page.request.get(path, { headers })).json();
  const crop = { left: 24, top: 60, width: 84, height: 52 };
  const old = await page.evaluate(async ({ url, left, top, width, height }) => {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    canvas.getContext('2d').drawImage(picture, left, top, width, height, 0, 0, width, height);
    return canvas.toDataURL();
  }, { url: object.url, ...crop });
  expect((await page.request.put(path, { headers, data: { requestId: randomUUID(), proof, crop, outputUrl: old } })).status()).toBe(200);
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 1 });
  const canvas = page.getByTestId('board-canvas'), box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width / 2 - 40, y: box.height / 2 } });
  expect((await live())[0].url).toBe(old);
  await expect(colorBar(page)).toHaveCount(0);
  await button(page, 'Recadrer l’image').click();
  await button(bar(page), 'Valider').click();
  await expect.poll(async () => iconCropOf((await live())[0].url)).toEqual({ id: 'square', ...crop });
  await expect(colorBar(page)).toBeVisible();
});

test('un émoji recadré reste net et retrouve son image entière, à l’écran et dans une copie', async ({ page }, info) => {
  const { live } = await open(page, []);
  await button(page, 'Images').click();
  await page.getByRole('button', { name: 'Fusée', exact: true }).first().click();
  await expect.poll(async () => (await live()).length).toBe(1);
  const whole = (await live())[0].url;
  const board = await open(page, [image(whole, -36, -36, 72, 72)], 4);
  const canvas = page.getByTestId('board-canvas');
  const middle = await canvas.boundingBox().then(({ width, height }) => ({ x: width / 2, y: height / 2 }));
  await canvas.click({ position: middle });
  await button(page, 'Recadrer l’image').click();
  await expect(cropper(page).locator('img').first()).toHaveAttribute('src', /^data:image\/svg\+xml,/u);
  await button(page, 'Bord gauche').focus();
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('Shift+ArrowRight');
  await button(page, 'Bord bas').focus();
  for (let step = 0; step < 5; step += 1) await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Enter');
  await expect(cropper(page)).toHaveCount(0);
  await expect.poll(async () => emojiCropOf((await board.live())[0].url)).toEqual({ id: '1f680', left: 40, top: 0, width: 104, height: 94 });
  const { url } = (await board.live())[0];
  expect(emojiOriginalOf(url)).toBe(whole);
  await page.keyboard.press('Escape');
  await page.screenshot({ path: info.outputPath('emoji.png') });
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter en SVG');
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Exporter en SVG').click()]);
  expect(decodeURIComponent(await readFile(await file.path(), 'utf8'))).toMatch(/viewBox="9\.11\d* -2 28\.8\d* 26\.1\d*"/u);

  // Au même endroit, sans son dessin, l’image étirée sert de repère flou.
  await page.route('**/api/emojis?*', route => route.abort());
  await open(page, [(await board.live())[0]], 4);
  await expect.poll(async () => (await blurred(page)).edges).toBeGreaterThan(1);
  await page.screenshot({ path: info.outputPath('etire.png') });
  const stretched = await blurred(page);
  await page.unroute('**/api/emojis?*');
  await openAtStartView(page, board.id, { x: 0, y: 0, zoom: 4 });
  await expect.poll(async () => (await blurred(page)).edges).toBeGreaterThan(1);
  await expect.poll(async () => (await blurred(page)).steps, { message: 'des bords nets' }).toBeLessThan(stretched.steps * .7);
  await page.screenshot({ path: info.outputPath('emoji-net.png') });

  // Une copie n’a pas d’original enregistré : l’image recadrée suffit à le rendre.
  const copy = await open(page, [image(url, -52, -47, 104, 94)]);
  await canvas.click({ position: middle });
  await button(page, 'Recadrer l’image').click();
  await expect(bar(page).getByText('104 × 94 px')).toBeVisible();
  await button(bar(page), 'Image entière').click();
  await button(bar(page), 'Valider').click();
  await expect.poll(async () => (await copy.live())[0].url).toBe(whole);

  // Une autre image glissée à la place de l’émoji entier n’est jamais proposée : seule l’image visible se recadre.
  const other = await page.evaluate(() => {
    const surface = Object.assign(document.createElement('canvas'), { width: 144, height: 144 }), context = surface.getContext('2d');
    context.fillStyle = '#b00020';
    context.fillRect(0, 0, 144, 144);
    return surface.toDataURL('image/png');
  });
  const bytes = Buffer.from(other.split(',')[1], 'base64');
  const hidden = 'data:image/png;base64,' + Buffer.concat([bytes.subarray(0, 33), chunk('tEXt', bytesOf('Emoji\x001f680')), bytes.subarray(33)]).toString('base64');
  expect(emojiIdOf(hidden)).toBe('1f680');
  const forged = encodeEmojiCrop(url, hidden, { left: 40, top: 0, width: 104, height: 94 });
  expect(emojiOriginalOf(forged)).toBe(hidden);
  const trapped = await open(page, [image(forged, -52, -47, 104, 94)]);
  await canvas.click({ position: middle });
  await button(page, 'Recadrer l’image').click();
  await expect(cropper(page)).toBeVisible();
  await expect(cropper(page).locator('img').first()).toHaveAttribute('src', forged);
  await button(page, 'Bord gauche').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await trapped.live())[0].w).toBe(94);
  expect(emojiCropOf((await trapped.live())[0].url)).toBeUndefined();
});

test('les exports d’une icône recadrée portent son tracé, coupé au cadre', async ({ page }) => {
  const crop = { left: 24, top: 60, width: 84, height: 52 };
  await open(page, [image(encodeCroppedIcon('square', iconPaths.get('square'), ink, crop), -420, -260, 840, 520)]);
  const download = async command => {
    const dialog = await openExport(page, command);
    const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, command).click()]);
    return readFile(await file.path());
  };
  const svg = (await download('Exporter en SVG')).toString();
  expect(svg).toContain('<path d="' + iconPaths.get('square'));
  expect(svg).toMatch(/<g clip-path="url\(#[^"]+\)"[^>]*><g transform="translate\(-660 -860\) scale\(80\)">/u);
  expect(svg).not.toContain('<image');
  const pdf = (await download('Exporter en PDF')).toString('latin1');
  expect(pdf.match(/^S$/gmu)).toHaveLength(1);
  expect(pdf).toMatch(/^W$/mu);
  const png = await softness(page, await download('Exporter en PNG'));
  expect(png.solid).toBeGreaterThan(60);
  expect(png.soft).toBeLessThanOrEqual(4);
});

/** Écart moyen entre l’image recadrée et la même partie de l’original, point par point. */
const drift = (page, original, cropped, left) => page.evaluate(async ({ sources, offset }) => {
  const [a, b] = await Promise.all(sources.map(async source => { const picture = new Image(); picture.src = source; await picture.decode(); return picture; }));
  const pixels = (picture, x) => {
    const surface = Object.assign(document.createElement('canvas'), { width: b.naturalWidth, height: b.naturalHeight }), context = surface.getContext('2d');
    context.drawImage(picture, -x, 0);
    return context.getImageData(0, 0, surface.width, surface.height).data;
  };
  const [first, second] = [pixels(a, offset), pixels(b, 0)];
  let total = 0;
  for (let at = 0; at < first.length; at += 1) total += (first[at] - second[at]) ** 2;
  return { width: b.naturalWidth, height: b.naturalHeight, error: Math.sqrt(total / first.length) };
}, { sources: [original, cropped], offset: left });

for (const [kind, width, height] of [['une photo de 1 400 pixels', 1_400, 900], ['un grand dessin de 2 880 pixels', 2_880, 1_600]]) {
  test(`recadrer deux fois ${kind} garde sa définition`, async ({ page }, info) => {
    const url = await page.evaluate(([w, h]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), context = canvas.getContext('2d');
      const data = context.createImageData(w, h), wave = w / 156;
      for (let y = 0, at = 0; y < h; y += 1) for (let x = 0; x < w; x += 1, at += 4) {
        data.data.set([128 + 90 * Math.sin(x / wave + y / 31), 128 + 90 * Math.sin(y / wave), 128 + 90 * Math.sin((x + y) / wave / 2), 255], at);
      }
      context.putImageData(data, 0, 0);
      return [.84, .6, .4, .2].map(quality => canvas.toDataURL('image/webp', quality)).find(encoded => encoded.length < 700_000);
    }, [width, height]);
    expect(url).toBeTruthy();
    const { live } = await open(page, [image(url, -350, -200, 700, 700 * height / width)]);
    const canvas = page.getByTestId('board-canvas');
    for (const left of [100, 200]) {
      const { url: previous } = (await live())[0];
      await canvas.click({ position: await canvas.boundingBox().then(box => ({ x: box.width / 2 + 60, y: box.height / 2 })) });
      await button(page, 'Recadrer l’image').click();
      await button(page, 'Bord gauche').focus();
      for (let step = 0; step < 10; step += 1) await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Enter');
      await expect(cropper(page)).toHaveCount(0);
      await expect.poll(async () => (await live())[0].url).not.toBe(previous);
      const measured = await drift(page, url, (await live())[0].url, left);
      info.annotations.push({ type: 'écart', description: `${left} : ${measured.error.toFixed(2)}` });
      expect([measured.width, measured.height]).toEqual([width - left, height]);
      expect(measured.error).toBeLessThan(3);
    }
  });
}

test('à 390 px, une icône se recadre et garde sa couleur à portée', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { live } = await open(page, [image(libraryIcon('rocket', ink), -80, -80, 160, 160)]);
  const canvas = page.getByTestId('board-canvas');
  await canvas.click({ position: await canvas.boundingBox().then(({ width, height }) => ({ x: width / 2, y: height / 2 })) });
  await button(page, 'Recadrer l’image').click();
  const box = await cropper(page).boundingBox();
  await page.mouse.move(box.x + box.width, box.y + box.height);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * .6, { steps: 6 });
  await page.mouse.up();
  await page.screenshot({ path: info.outputPath('recadrage-390.png') });
  const confirm = await button(bar(page), 'Valider').boundingBox();
  expect(confirm.x + confirm.width).toBeLessThanOrEqual(390);
  await button(bar(page), 'Valider').click();
  await expect.poll(async () => iconCropOf((await live())[0].url)?.id).toBe('rocket');
  await expect(colorBar(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath('recadree-390.png') });
});

test('double et membre en lecture montrent le tracé, comme l’icône entière', async ({ page, browser, baseURL }) => {
  const crop = { left: 24, top: 60, width: 84, height: 52 };
  const zone = { id: 'zone', type: 'frame', x: -500, y: -320, w: 1_000, h: 640, text: 'Zone' };
  const { id, live } = await open(page, [zone, image(encodeCroppedIcon('square', iconPaths.get('square'), ink, crop), -210, -130, 420, 260, { frameParentId: 'zone' })]);
  const net = async view => {
    await expect.poll(async () => (await line(view)).solid).toBeGreaterThan(30);
    await expect.poll(async () => (await line(view)).soft).toBeLessThanOrEqual(6);
  };
  await net(page);
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lectrice');
    await grantByApi(page, id, email, 'viewer');
    await reader.goto('/?board=' + id);
    await net(reader);
  } finally { await context.close(); }
  const canvas = page.getByTestId('board-canvas');
  await canvas.click({ position: await canvas.boundingBox().then(({ width, height }) => ({ x: width / 2, y: height / 2 })) });
  await canvas.press('Control+d');
  await expect.poll(async () => (await live()).filter(({ type }) => type === 'image').length).toBe(2);
  const [first, second] = (await live()).filter(({ type }) => type === 'image');
  expect(second.url).toBe(first.url);
  await expect(colorBar(page)).toBeVisible();
});
