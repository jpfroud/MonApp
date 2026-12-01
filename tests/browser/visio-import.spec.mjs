import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { visioFixture, visioFixtureText, visioFixtureTitles, visioMetricPage } from './fixtures/visio.mjs';
import { grantByApi, registerByApi } from './support.mjs';

const importPath = '/api/boards/import';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const preview = dialog => dialog.getByRole('img', { name: 'Aperçu du dessin', exact: true });
const titles = dialog => dialog.locator('.office-import-preview').getByRole('listitem');
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const xPosition = page => properties(page).getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const label = page => properties(page).getByRole('textbox', { name: 'Texte', exact: true });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

async function openImporter(page) {
  await button(page, 'Importer un dessin').click();
  return page.getByRole('dialog', { name: 'Importer un dessin Visio', exact: true });
}

async function chooseFile(dialog, name, options) {
  await dialog.getByLabel('Fichier Visio', { exact: true }).setInputFiles({
    name, mimeType: 'application/vnd.ms-visio.drawing', buffer: Buffer.from(visioFixture(options)),
  });
}

async function expectPreview(dialog) {
  await expect(preview(dialog)).toBeVisible();
  await expect.poll(() => preview(dialog).evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(dialog.getByRole('heading', { name: 'Ordre des pages', exact: true })).toBeVisible();
  await expect(titles(dialog)).toHaveText(visioFixtureTitles);
}

async function svgConnectionStart(view) {
  await button(view, 'Options du tableau').click();
  const [download] = await Promise.all([view.waitForEvent('download'), button(view, 'Exporter en SVG').click()]);
  const xml = await readFile(await download.path(), 'utf8');
  return view.evaluate(source => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    const paths = [...svg.querySelectorAll('path[stroke]')];
    const [, x, y] = /^M ([\d.-]+) ([\d.-]+)/u.exec(paths[0]?.getAttribute('d') ?? '') ?? [];
    return svg.documentElement.localName === 'svg' && paths.length === 1 && x !== undefined ? { x: Number(x), y: Number(y) } : null;
  }, xml);
}

test('Visio imports foreground pages in order with metric positions, editable shapes, and glued connectors', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Noémie'), registerByApi(reader, 'Robin')]);
    const { user: owner } = await json(await page.request.get('/api/auth/me'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const dialog = await openImporter(page);
    await chooseFile(dialog, 'revue-des-dossiers.vsdx');
    await expectPreview(dialog);
    const name = 'Dessin de suivi importé';
    await dialog.getByRole('textbox', { name: 'Nom du tableau', exact: true }).fill(name);
    const create = button(dialog, 'Créer le tableau');
    await expect(create).toBeEnabled();
    const matchingBoards = async () => (await json(await page.request.get('/api/boards'))).boards.filter(board => board.name === name);
    expect(await matchingBoards()).toEqual([]);

    // Drop the first real response after the commit, including on WebKit where aborting the route is less reliable.
    await page.evaluate(path => {
      const fetchOriginal = window.fetch.bind(window);
      window.visioReceipts = [];
      window.fetch = async (url, init) => {
        const response = await fetchOriginal(url, init);
        if (init?.method !== 'POST' || new URL(url, location.href).pathname !== path) return response;
        const { name, importId } = JSON.parse(init.body);
        window.visioReceipts.push({ name, importId, status: response.status, result: await response.clone().json(),
          account: new Headers(init.headers).get('X-MonApp-Account') });
        if (window.visioReceipts.length === 1) throw new TypeError('Réponse perdue dans la recette.');
        return response;
      };
    }, importPath);
    const previewUrl = await preview(dialog).getAttribute('src');
    await create.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(create).toBeEnabled();
    await expect(preview(dialog)).toHaveAttribute('src', previewUrl);
    const receipts = () => page.evaluate(() => window.visioReceipts);
    const [written, extra] = await receipts();
    expect(extra).toBeUndefined();
    expect(written).toMatchObject({ name, status: 201, account: owner.id,
      importId: expect.stringMatching(/^[\da-f-]{36}$/iu), result: { board: { name, role: 'owner' } } });
    const { id } = written.result.board;
    expect(written.result.board.organizationId).toBeUndefined();
    const path = `/api/boards/${id}`;
    const relative = `/?board=${id}`;
    expect((await reader.request.get(path)).status()).toBe(404);
    await create.click();
    await expect(page).toHaveURL(new RegExp(`[?&]board=${id}(?:&|$)`, 'u'));
    expect(await receipts()).toEqual([written, written]);
    expect((await matchingBoards()).map(board => board.id)).toEqual([id]);
    await expect(page.locator('#connection-status')).toContainText('En direct');

    const snapshot = await json(await page.request.get(path));
    expect(snapshot.revision).toBe(0);
    const frames = snapshot.objects.filter(object => object.type === 'frame');
    expect(frames.map(frame => frame.text)).toEqual(visioFixtureTitles);
    const [first, second] = frames;
    expect(first.w / first.h).toBeCloseTo(210 / 297, 2);
    expect(second.w / second.h).toBeCloseTo(11 / 8.5, 2);
    const locate = text => snapshot.objects.find(object => object.text === text);
    const source = locate('Dossier reçu');
    const target = locate('Valider le dossier');
    const line = locate('Décision à suivre');
    expect(source).toMatchObject({ type: 'rect', shape: 'rectangle', frameParentId: first.id });
    expect(target).toMatchObject({ type: 'rect', shape: 'diamond', frameParentId: first.id });
    expect(locate('Jalon hérité')).toMatchObject({ shape: 'ellipse', frameParentId: first.id,
      fill: expect.stringMatching(/^#79dec7$/iu), stroke: expect.stringMatching(/^#168170$/iu) });
    expect(locate(visioFixtureText)).toMatchObject({ type: 'text', frameParentId: first.id });
    expect(locate('Suivi en cours')).toMatchObject({ type: 'rect', frameParentId: second.id });
    expect(line).toMatchObject({ type: 'connector', frameParentId: first.id, fromId: source.id, toId: target.id });
    expect(snapshot.objects).toHaveLength(9);
    for (const omitted of ['FicheConfidentielle', 'CoucheConfidentielle', 'FondConfidentiel']) {
      expect(JSON.stringify(snapshot.objects)).not.toContain(omitted);
    }
    const scale = first.w / visioMetricPage.w;
    expect(Math.abs(source.x - first.x - 0.8 * scale)).toBeLessThan(2);
    expect(Math.abs(source.y - first.y - (visioMetricPage.h - 7.6) * scale)).toBeLessThan(2);
    expect(Math.abs(source.w - 2 * scale)).toBeLessThan(2);

    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`${relative}#object=${source.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(label(reader)).toHaveValue('Dossier reçu');
    await expect(xPosition(reader)).toBeDisabled();
    const original = await svgConnectionStart(reader);
    expect(original).not.toBeNull();
    await page.goto(`${relative}#object=${source.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(label(page)).toHaveValue('Dossier reçu');
    await expect(label(page)).toBeEditable();
    const nextX = Math.round(source.x) + 64;
    await xPosition(page).fill(String(nextX));
    await xPosition(page).blur();
    await expect(xPosition(reader)).toHaveValue(String(nextX));
    const moved = await svgConnectionStart(reader);
    expect(moved).not.toBeNull();
    expect(moved.x - original.x).toBeCloseTo(nextX - source.x, 2);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(xPosition(page)).toHaveValue(String(nextX));
    const latest = await json(await reader.request.get(path));
    expect(latest.revision).toBe(1);
    expect(latest.objects.find(object => object.id === line.id)).toEqual(line);
    expect(latest.objects.find(object => object.id === source.id)).toMatchObject({ frameParentId: first.id, x: nextX });
  } finally {
    await readerContext.close();
  }
});

test('a blocked Visio package clears the previous preview and does not write or request external content', async ({ page }) => {
  await registerByApi(page, 'Léo');
  await page.goto('/');
  const posts = [];
  const external = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'POST' && url.pathname === importPath) posts.push(url.pathname);
    if (url.hostname === 'example.test') external.push(url.pathname);
  });
  const dialog = await openImporter(page);
  await chooseFile(dialog, 'dessin.vsdx');
  await expectPreview(dialog);
  const create = button(dialog, 'Créer le tableau');
  await expect(create).toBeEnabled();
  for (const [filename, options, error] of [
    ['lien-externe.vsdx', { external: true }, /externes/u],
    ['contenu-actif.vsdx', { activePart: true }, /macros|actif|actives/u],
    ['declaration.vsdx', { dtd: true }, /déclarations XML actives/u],
    ['trop-de-pages.vsdx', { count: 31 }, /30 pages/u],
  ]) {
    await chooseFile(dialog, filename, options);
    await expect(dialog.getByRole('alert')).toContainText(error);
    await expect(preview(dialog)).toHaveCount(0);
    await expect(create).toBeDisabled();
  }
  expect(posts).toEqual([]);
  expect(external).toEqual([]);
  expect((await json(await page.request.get('/api/boards'))).boards).toEqual([]);
});
