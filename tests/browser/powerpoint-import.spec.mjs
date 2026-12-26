import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { powerPointFixture } from './fixtures/powerpoint.mjs';
import { grantByApi, registerByApi, openExport, chooseLibraryImport } from './support.mjs';

const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const importPath = '/api/boards/import';
const expectedTitles = ['Ordre & décisions', 'Retours d’équipe'];
const expectedText = 'Décider ensemble\nPremière ligne.\nSeconde édition.';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const chooseFile = dialog => dialog.getByLabel('Fichier PowerPoint', { exact: true });
const preview = dialog => dialog.getByRole('img', { name: 'Aperçu de la présentation', exact: true });
const titleField = dialog => dialog.getByRole('textbox', { name: 'Nom du tableau', exact: true });
const titleList = dialog => dialog.getByRole('listitem');

async function openImport(page) {
  await chooseLibraryImport(page, 'PowerPoint');
  return page.getByRole('dialog', { name: 'Importer une présentation PowerPoint', exact: true });
}

async function load(deck, name, bytes) {
  await chooseFile(deck).setInputFiles({ name, mimeType: mime, buffer: Buffer.from(bytes) });
}

async function previewReady(dialog) {
  await expect(preview(dialog)).toBeVisible();
  await expect.poll(() => preview(dialog).evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(titleList(dialog)).toHaveText(expectedTitles);
}

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

test('a PowerPoint imports editable frames, preserves its slide order and retries a lost receipt without duplication', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(page, 'Nora'), registerByApi(reader, 'Sam')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    await page.goto('/');
    const deck = await openImport(page);
    const name = 'Compte rendu importé';
    await load(deck, 'diapositives-strict.pptx', powerPointFixture({ strict: true }));
    await previewReady(deck);
    await titleField(deck).fill(name);
    const previewUrl = await preview(deck).getAttribute('src');
    const matchingBoards = async () => (await json(await page.request.get('/api/boards')))
      .boards.filter(board => board.name === name).map(board => board.id);
    expect(await matchingBoards()).toEqual([]);
    await page.evaluate(path => {
      const regularFetch = window.fetch.bind(window);
      window.powerPointReceipts = [];
      window.fetch = async (url, init) => {
        const response = await regularFetch(url, init);
        if (init?.method !== 'POST' || new URL(url, location.href).pathname !== path) return response;
        const account = new Headers(init.headers).get('X-Canevif-Account');
        window.powerPointReceipts.push({ account, request: JSON.parse(init.body), status: response.status, result: await response.clone().json() });
        if (window.powerPointReceipts.length === 1) throw new TypeError('Réponse perdue dans la recette.');
        return response;
      };
    }, importPath);
    const create = button(deck, 'Créer le tableau');
    await create.click();
    await expect(deck.getByRole('alert')).toBeVisible();
    await expect(create).toBeEnabled();
    await expect(preview(deck)).toHaveAttribute('src', previewUrl);
    const receipts = () => page.evaluate(() => window.powerPointReceipts);
    const [written, other] = await receipts();
    expect(other).toBeUndefined();
    expect(written).toMatchObject({ account: owner.id, status: 201,
      request: { name, importId: expect.stringMatching(/^[\da-f-]{36}$/iu) },
      result: { board: { name, role: 'owner' } },
    });
    const { id } = written.result.board;
    expect(written.result.board.organizationId).toBeUndefined();
    expect(await matchingBoards()).toEqual([id]);
    const path = `/api/boards/${id}`;
    expect((await reader.request.get(path)).status()).toBe(404);
    await create.click();
    await expect(page).toHaveURL(new RegExp(`[?&]board=${id}(?:&|$)`, 'u'));
    expect(await receipts()).toEqual([written, written]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await matchingBoards()).toEqual([id]);

    const committed = await json(await page.request.get(path));
    expect(committed.revision).toBe(0);
    expect(committed.objects).toHaveLength(7);
    expect(JSON.stringify(committed.objects)).not.toContain('TopazePapyrus');
    const frames = committed.objects.filter(object => object.type === 'frame');
    expect(frames.map(frame => frame.text)).toEqual(expectedTitles);
    const [first, second] = frames;
    expect(first.w / first.h).toBeCloseTo(16 / 9, 4);
    const items = frame => committed.objects.filter(object => object.frameParentId === frame.id);
    expect(items(first).map(item => item.type)).toEqual(['text', 'rect', 'image']);
    expect(items(second).map(item => item.type)).toEqual(['text', 'image']);
    expect(items(first)[0]).toMatchObject({ text: expectedText, fontSize: 32, textColor: '#204060' });
    expect(items(first)[1]).toMatchObject({ shape: 'rounded-rectangle', text: 'Jalon de l’atelier', fill: '#79dec7', stroke: '#168170' });
    const scale = second.w / 9_144_000;
    expect(items(second)[0]).toMatchObject({ text: expectedTitles[1], x: second.x + Math.round(710_000 * scale),
      y: second.y + Math.round(470_000 * scale) });
    const images = frames.map(frame => items(frame).find(object => object.type === 'image').url);
    for (const url of images) expect(url).toMatch(/^data:image\/(?:png|jpeg|webp);base64,/u);
    const pixels = await page.evaluate(async urls => Promise.all(urls.map(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return { width: canvas.width, height: canvas.height,
        rgba: Array.from(context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data) };
    })), images);
    expect(pixels.map(({ width, height }) => [width, height])).toEqual([[32, 24], [24, 18]]);
    for (const [index, expected] of [[37, 88, 221, 255], [226, 51, 82, 255]].entries()) {
      pixels[index].rgba.forEach((channel, n) => expect(Math.abs(channel - expected[n])).toBeLessThan(16));
    }
    await testInfo.attach('images-importees.json', { body: JSON.stringify(pixels, null, 2), contentType: 'application/json' });

    await grantByApi(page, id, readerEmail, 'viewer');
    const readerSnapshot = await json(await reader.request.get(path));
    expect(readerSnapshot.board.role).toBe('viewer');
    expect(readerSnapshot.objects).toEqual(committed.objects);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await json(await page.request.get(path))).objects).toEqual(committed.objects);
    await page.locator('#present-board').click();
    await expect(page.getByRole('combobox', { name: 'Zone présentée', exact: true }).locator('option')).toHaveText(expectedTitles);
    await button(page, 'Terminer la présentation').click();

    await button(page, 'Options du tableau').click();
    await openExport(page, 'Exporter les zones en PowerPoint');
    const [roundtrip] = await Promise.all([
      page.waitForEvent('download'), button(page, 'Exporter les zones en PowerPoint').click(),
    ]);
    const exported = await readFile(await roundtrip.path());
    await page.goto('/');
    const reimport = await openImport(page);
    await load(reimport, roundtrip.suggestedFilename(), exported);
    await previewReady(reimport);
    await button(reimport, 'Annuler').click();
    expect(await matchingBoards()).toEqual([id]);
  } finally {
    await readerContext.close();
  }
});

test('an unsafe or oversized PowerPoint clears the previous preview without writing a board', async ({ page }) => {
  await registerByApi(page, 'Alix');
  await page.goto('/');
  const posts = [];
  const external = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'POST' && url.pathname === importPath) posts.push(url.pathname);
    if (url.hostname === 'example.test') external.push(url.pathname);
  });
  const deck = await openImport(page);
  await load(deck, 'diapositives.pptx', powerPointFixture());
  await previewReady(deck);
  const create = button(deck, 'Créer le tableau');
  await expect(create).toBeEnabled();
  for (const [file, options, message] of [
    ['image-externe.pptx', { external: true }, /liens externes/u],
    ['declaration-xml.pptx', { dtd: true }, /déclarations XML actives/u],
    ['trente-et-une-diapos.pptx', { count: 31 }, /entre 1 et 30 diapositives/u],
  ]) {
    await load(deck, file, powerPointFixture(options));
    await expect(deck.getByRole('alert')).toContainText(message);
    await expect(preview(deck)).toHaveCount(0);
    await expect(create).toBeDisabled();
  }
  expect(posts).toEqual([]);
  expect(external).toEqual([]);
  expect((await json(await page.request.get('/api/boards'))).boards).toEqual([]);
});
