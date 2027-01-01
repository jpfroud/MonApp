import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openAtStartView, registerByApi, showBoardOptionsGroup, undoReady } from './support.mjs';

// Sous WebKit, un service worker cache les requêtes à la coupure simulée.
test.use({ serviceWorkers: 'block' });

const canvasOf = page => page.getByTestId('board-canvas');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const uploads = page => page.getByRole('list', { name: 'Fichiers en cours d’ajout', exact: true });
const sceneOf = async (page, id) => (await page.request.get(`/api/boards/${id}`)).json();
const tilesOf = async (page, id) => (await sceneOf(page, id)).objects.filter(({ type }) => type === 'video');

/** Un PDF de plusieurs pages, une couleur par page. */
function pdf(pages = 1, trailer = '') {
  const kids = Array.from({ length: pages }, (_, index) => `${3 + index * 2} 0 R`).join(' ');
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages} /Kids [${kids}] >>`];
  for (let index = 0; index < pages; index += 1) {
    const drawing = `${index % 2 ? '0.14 0.32 0.75' : '0.75 0.16 0.26'} rg 0 0 240 360 re f`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 360] /Contents ${4 + index * 2} 0 R /Resources << >> >>`,
      `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`);
  }
  let data = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = data.length;
    data += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const start = data.length;
  data += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${data}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer}>>\nstartxref\n${start}\n%%EOF\n`);
}

/** Un dixième de seconde de silence. */
function wav() {
  const head = Buffer.alloc(44);
  head.write('RIFF'); head.writeUInt32LE(36 + 1600, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24); head.writeUInt32LE(16_000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(1600, 40);
  return Buffer.concat([head, Buffer.alloc(1600)]);
}

/** Dépose ou colle des fichiers ; `at` est une part de la surface. */
function send(page, type, files, at = { x: 0.5, y: 0.5 }) {
  return canvasOf(page).evaluate((surface, { type, files, at }) => {
    const data = new DataTransfer();
    for (const [name, content, mime = ''] of files) data.items.add(new File([Uint8Array.from(atob(content), sign => sign.charCodeAt(0))], name, { type: mime }));
    const box = surface.getBoundingClientRect();
    const event = type === 'drop'
      ? new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width * at.x, clientY: box.y + box.height * at.y })
      : new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    if (type === 'paste') Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
  }, { type, at, files: files.map(([name, content, mime]) => [name, Buffer.from(content).toString('base64'), mime]) });
}

async function boardWith(page, name) {
  await registerByApi(page, name);
  const id = await createBoardByApi(page, 'Documents');
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 1 });
  return id;
}

/** Point de l’écran au centre d’une tuile, vue centrée en 0, 0 à 100 %. */
async function centerOf(page, tile) {
  const box = await canvasOf(page).boundingBox();
  return { x: box.x + box.width / 2 + tile.x + tile.w / 2, y: box.y + box.height / 2 + tile.y + tile.h / 2 };
}

async function openTile(page, tile) {
  const { x, y } = await centerOf(page, tile);
  await page.mouse.dblclick(x, y);
}

test('des documents déposés ensemble font des tuiles côte à côte, que les autres voient et ouvrent', async ({ page, browser, baseURL }) => {
  const id = await boardWith(page, 'Lou Documents');
  const files = [['Plan.pdf', pdf(2)], ['Coupe.pdf', pdf(1)], ['Lisez-moi.txt', 'Bonjour'], ['Annonce.wav', wav()]];
  await send(page, 'drop', files, { x: 0.12, y: 0.5 });
  await expect.poll(async () => (await tilesOf(page, id)).length).toBe(4);
  await expect(uploads(page)).toBeHidden();
  const tiles = await tilesOf(page, id);
  expect(tiles.map(({ text }) => text)).toEqual(files.map(([name]) => name));
  for (const [index, a] of tiles.entries()) for (const b of tiles.slice(index + 1)) {
    expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  }

  // Les deux premières pages sont gardées, même dessinées pendant l’envoi des suivants.
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  for (const tile of tiles.slice(0, 2)) {
    await expect.poll(async () => (await page.request.get(`/api/boards/${id}/attachment-previews/${tile.attachmentId}`, { headers })).status()).toBe(200);
  }

  const context = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Sam Lecture');
    await grantByApi(page, id, email, 'viewer');
    const views = [];
    reader.on('request', request => { if (new URL(request.url()).pathname.includes('/attachment-previews/')) views.push(request.method()); });
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect.poll(() => views).toEqual(['GET', 'GET']);

    await openTile(reader, tiles[0]);
    const viewer = reader.getByRole('dialog', { name: 'Document PDF', exact: true });
    await expect(viewer).toContainText('Plan.pdf');
    await expect(viewer.getByText('Page 1 sur 2')).toBeVisible();
    await reader.keyboard.press('ArrowRight');
    await expect(viewer.getByText('Page 2 sur 2')).toBeVisible();
    await expect(button(viewer, 'Extraire les pages')).toHaveCount(0);
    const [download] = await Promise.all([reader.waitForEvent('download'), button(viewer, 'Télécharger').click()]);
    expect(download.suggestedFilename()).toBe('Plan.pdf');
    await reader.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(canvasOf(reader)).toBeFocused();
  } finally { await context.close(); }

  await openTile(page, tiles[2]);
  const text = page.getByRole('dialog', { name: 'Fichier', exact: true });
  await expect(text).toContainText('Lisez-moi.txt');
  await expect(text).toContainText('7 o');
  await page.keyboard.press('Escape');
  await openTile(page, tiles[3]);
  const sound = page.getByRole('dialog', { name: 'Son', exact: true });
  await expect(sound.locator('audio')).toBeVisible();
  await expect.poll(() => sound.locator('audio').evaluate(audio => audio.duration)).toBeCloseTo(0.1, 1);
  await expect(sound.getByRole('alert')).toHaveCount(0);
});

test('les pages d’un PDF se posent à droite de sa tuile, s’annulent et se rétablissent en une fois', async ({ page }) => {
  const id = await boardWith(page, 'Lou Pages');
  await send(page, 'paste', [['Dossier.pdf', pdf(5)]]);
  await expect.poll(async () => (await tilesOf(page, id)).length).toBe(1);
  const [tile] = await tilesOf(page, id);
  const { x, y } = await centerOf(page, tile);
  await page.mouse.click(x, y);
  await page.keyboard.press('Enter');
  const viewer = page.getByRole('dialog', { name: 'Document PDF', exact: true });
  await button(viewer, 'Extraire les pages').click();
  const range = page.getByLabel('Pages à placer', { exact: true });
  await expect(range).toHaveValue('1-5');
  await range.fill('2-4');
  await button(page, 'Placer les pages').click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(7);
  const frames = (await sceneOf(page, id)).objects.filter(({ type }) => type === 'frame');
  expect(frames.map(({ text }) => text)).toEqual(['Page 2', 'Page 3', 'Page 4']);
  for (const frame of frames) expect(frame.x).toBeGreaterThanOrEqual(tile.x + tile.w);

  await undoReady(page);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.map(({ type }) => type)).toEqual(['video']);
  await page.getByRole('button', { name: /^Rétablir/u }).click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.length).toBe(7);
});

for (const [device, viewport] of [['un grand écran'], ['un téléphone', { width: 390, height: 844 }]]) {
  test(`les boutons d’un document gardent leur place quand son contenu arrive, sur ${device}`, async ({ page }) => {
    const id = await boardWith(page, 'Lou Place');
    await send(page, 'drop', [['Dossier.pdf', pdf(5)], ['Annonce.wav', wav()]]);
    await expect.poll(async () => (await tilesOf(page, id)).length).toBe(2);
    const tiles = await tilesOf(page, id);
    if (viewport) await page.setViewportSize(viewport);
    for (const [name, title, arrived] of [
      ['Dossier.pdf', 'Document PDF', viewer => viewer.getByText('Page 1 sur 5')],
      ['Annonce.wav', 'Son', viewer => viewer.locator('audio')],
    ]) {
      // Le fichier n’arrive qu’une fois la place des boutons relevée.
      const held = Promise.withResolvers();
      await page.route(/\/attachments\/[^/?]+/u, async route => { await held.promise; await route.continue(); });
      await openAtStartView(page, id, { x: 0, y: 0, zoom: 1 });
      const tile = tiles.find(({ text }) => text === name);
      if (viewport) await openAtStartView(page, id, { x: tile.x + tile.w / 2, y: tile.y + tile.h / 2, zoom: 1 });
      const area = await canvasOf(page).boundingBox();
      const spot = viewport ? { x: area.x + area.width / 2, y: area.y + area.height / 2 } : await centerOf(page, tile);
      await page.mouse.dblclick(spot.x, spot.y);
      const viewer = page.getByRole('dialog', { name: title, exact: true });
      await expect(viewer.getByText('Ouverture du fichier…')).toBeVisible();
      const places = () => Promise.all([...title === 'Son' ? [] : [button(viewer, 'Extraire les pages')], button(viewer, 'Télécharger')].map(found => found.boundingBox()));
      const before = await places();
      held.resolve();
      await expect(arrived(viewer)).toBeVisible();
      expect(await places()).toEqual(before);
      if (title === 'Document PDF') {
        await button(viewer, 'Page suivante').click();
        await expect(viewer.getByText('Page 2 sur 5')).toBeVisible();
        expect(await places()).toEqual(before);
      }
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}

test('chaque refus se lit sur place, avec le nom et la raison, sans rien écrire', async ({ page }) => {
  const id = await boardWith(page, 'Lou Refus');
  const sent = [];
  page.on('request', request => { if (request.method() === 'PUT') sent.push(new URL(request.url()).pathname); });
  await send(page, 'drop', [['Programme.exe', 'MZ'], ['Ancien.doc', 'x'], ['Vide.pdf', '']]);
  const list = uploads(page);
  const card = name => list.getByRole('listitem').filter({ hasText: name });
  await expect(card('Programme.exe').getByRole('alert')).toContainText('refusé');
  await expect(card('Ancien.doc').getByRole('alert')).toContainText('.docx');
  await expect(card('Vide.pdf').getByRole('alert')).toContainText('vide');
  expect(sent).toEqual([]);
  for (const name of ['Programme.exe', 'Ancien.doc', 'Vide.pdf']) await button(list, `Fermer ${name}`).click();
  await expect(list).toBeHidden();

  // Renommé, un programme ne passe pas : le serveur regarde le contenu.
  await send(page, 'drop', [['Facture.pdf', 'MZ un programme renommé']]);
  await expect(card('Facture.pdf').getByRole('alert')).toBeVisible();
  await expect(button(list, 'Réessayer')).toHaveCount(0);
  await button(list, 'Fermer Facture.pdf').click();

  const limit = 8 * 1024 ** 2;
  await canvasOf(page).evaluate((surface, limit) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(limit + 1).fill(97)], 'Trop lourd.txt'));
    data.items.add(new File([new Uint8Array(limit).fill(97)], 'Juste.txt'));
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + 500, clientY: box.y + 300 }));
  }, limit);
  await expect(card('Trop lourd.txt').getByRole('alert')).toContainText('dépasse la limite de 8 Mio');
  await expect.poll(async () => (await tilesOf(page, id)).map(({ text }) => text)).toEqual(['Juste.txt']);
});

test('un envoi coupé se réessaie sur place, sans doublon', async ({ page }) => {
  const id = await boardWith(page, 'Lou Coupure');
  let cuts = 0;
  await page.route(`**/api/boards/${id}/attachments/*`, async route => {
    if (route.request().method() !== 'PUT' || cuts) return route.continue();
    cuts += 1;
    await route.fetch();
    return route.abort('failed');
  });
  await send(page, 'drop', [['Notes.txt', 'Relevé'], ['Suite.txt', 'Fin']]);
  const list = uploads(page);
  await expect(list.getByRole('alert')).toContainText('coupée');
  await expect.poll(async () => (await tilesOf(page, id)).map(({ text }) => text)).toEqual(['Suite.txt']);
  await button(list, 'Réessayer').click();
  await expect.poll(async () => (await tilesOf(page, id)).map(({ text }) => text)).toEqual(['Suite.txt', 'Notes.txt']);
  await expect(list).toBeHidden();
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { files } = await (await page.request.get(`/api/boards/${id}/attachments`, { headers: { 'X-Canevif-Account': user.id } })).json();
  expect(files).toHaveLength(2);
});

test('coupée puis recollée avant que la liste des fichiers soit relue, une tuile tout juste déposée garde son fichier', async ({ page }) => {
  const id = await boardWith(page, 'Lou Rapide');
  // La liste ne répond pas : seule la page qui a envoyé le fichier peut le connaître.
  await page.route(url => url.pathname === `/api/boards/${id}/attachments`, () => {});
  await send(page, 'drop', [['Contrat.txt', 'Texte']]);
  const tileFiles = async () => (await tilesOf(page, id)).map(({ attachmentId }) => attachmentId);
  await expect.poll(async () => (await tileFiles()).length).toBe(1);
  const [file] = await tileFiles();
  // Le serveur connaît la tuile avant l’écran : « Tout sélectionner » ne prend que ce qui est affiché.
  await undoReady(page);
  const clip = await canvasOf(page).evaluateHandle(() => new DataTransfer());
  const clipboard = type => canvasOf(page).evaluate((surface, { type, data }) => {
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
  }, { type, data: clip });
  await page.keyboard.press('Control+a');
  await clipboard('cut');
  await expect.poll(tileFiles).toEqual([]);
  await clipboard('paste');
  await expect.poll(tileFiles).toEqual([file]);
});

test('supprimer la tuile garde le fichier ; la liste dit lesquels sont posés et sait les reposer', async ({ page }) => {
  const id = await boardWith(page, 'Lou Liste');
  await send(page, 'drop', [['Contrat.txt', 'Texte']]);
  await expect.poll(async () => (await tilesOf(page, id)).length).toBe(1);
  const [tile] = await tilesOf(page, id);
  const { x, y } = await centerOf(page, tile);
  await page.mouse.click(x, y);
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await tilesOf(page, id)).map(({ attachmentId }) => attachmentId)).toEqual([tile.attachmentId, tile.attachmentId]);
  // Le serveur connaît la copie avant l’écran : « Tout sélectionner » ne prend que ce qui est affiché.
  await undoReady(page);
  // Coupée ou copiée, la tuile garde son fichier sur son tableau ; ailleurs, un message dit qu’il n’a pas suivi.
  const tileFiles = async () => (await tilesOf(page, id)).map(({ attachmentId }) => attachmentId);
  const clip = await canvasOf(page).evaluateHandle(() => new DataTransfer());
  const clipboard = type => canvasOf(page).evaluate((surface, { type, data }) => {
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
  }, { type, data: clip });
  await page.keyboard.press('Control+a');
  await clipboard('cut');
  await expect.poll(tileFiles).toEqual([]);
  await clipboard('paste');
  await expect.poll(tileFiles).toEqual([tile.attachmentId, tile.attachmentId]);
  const other = await createBoardByApi(page, 'Ailleurs');
  const kept = await clip.evaluate(data => data.types.map(type => [type, data.getData(type)]));
  await openAtStartView(page, other);
  await canvasOf(page).evaluate((surface, kept) => {
    const data = new DataTransfer();
    for (const [type, value] of kept) data.setData(type, value);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    surface.dispatchEvent(event);
  }, kept);
  await expect(page.getByText('Le fichier n’a pas suivi', { exact: false })).toBeVisible();
  await expect.poll(async () => (await tilesOf(page, other)).map(({ attachmentId }) => attachmentId)).toEqual([null, null]);
  await openAtStartView(page, id);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await tilesOf(page, id)).length).toBe(0);

  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Fichiers du tableau').click();
  const files = page.getByRole('dialog', { name: 'Fichiers du tableau', exact: true });
  await expect(files.getByText('Contrat.txt', { exact: true })).toBeVisible();
  await expect(files.getByText('Posé sur le tableau')).toHaveCount(0);
  await button(files, 'Placer sur le tableau Contrat.txt').click();
  await expect.poll(async () => (await tilesOf(page, id)).length).toBe(1);
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Fichiers du tableau').click();
  await expect(files.getByText('Posé sur le tableau')).toBeVisible();
});

test('une image et un document lâchés ensemble se posent tous les deux, l’un en image, l’autre en tuile', async ({ page }) => {
  const id = await boardWith(page, 'Lou Mélange');
  const png = Buffer.from(await page.evaluate(() => {
    const sample = document.createElement('canvas');
    sample.width = 120;
    sample.height = 80;
    sample.getContext('2d').fillRect(0, 0, 120, 80);
    return sample.toDataURL('image/png').split(',')[1];
  }), 'base64');
  const both = [['photo.png', png, 'image/png'], ['Notice.pdf', pdf(1)]];
  const types = async () => (await sceneOf(page, id)).objects.map(({ type }) => type).sort();
  await send(page, 'drop', both, { x: 0.5, y: 0.3 });
  await expect.poll(types).toEqual(['image', 'video']);
  await send(page, 'paste', both);
  await expect.poll(types).toEqual(['image', 'image', 'video', 'video']);
});

test('un long PDF s’extrait par plage, un PDF protégé garde son icône et se télécharge', async ({ page }) => {
  const id = await boardWith(page, 'Lou Long');
  // Suite d’octets sans valeur : le PDF n’a besoin que d’un champ de cette longueur.
  const filler = '5a'.repeat(32);
  const locked = pdf(1, `/ID [<${filler.slice(0, 32)}> <${filler.slice(0, 32)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${filler}> /U <${filler}> >> `);
  await send(page, 'drop', [['Long.pdf', pdf(200)], ['Protégé.pdf', locked]]);
  await expect.poll(async () => (await tilesOf(page, id)).length).toBe(2);
  const [long, closed] = await tilesOf(page, id);

  await openTile(page, closed);
  const viewer = page.getByRole('dialog', { name: 'Document PDF', exact: true });
  await expect(viewer.getByRole('alert')).toContainText('protégé');
  await expect(button(viewer, 'Télécharger')).toBeEnabled();
  await page.keyboard.press('Escape');

  await openTile(page, long);
  await expect(viewer.getByText('Page 1 sur 200')).toBeVisible();
  await button(viewer, 'Extraire les pages').click();
  const range = page.getByLabel('Pages à placer', { exact: true });
  await expect(range).toHaveValue('');
  await expect(page.getByText('Jusqu’à 30 pages', { exact: false })).toBeVisible();
  await range.fill('1-31');
  await button(page, 'Placer les pages').click();
  await expect(page.getByRole('alert')).toContainText('30');
  await range.fill('171-200');
  await button(page, 'Placer les pages').click();
  await expect.poll(async () => (await sceneOf(page, id)).objects.filter(({ type }) => type === 'frame').length, { timeout: 30_000 }).toBe(30);
});
