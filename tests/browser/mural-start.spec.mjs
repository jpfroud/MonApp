import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { zipSync } from 'fflate';
import { createBoardByApi, registerByApi } from './support.mjs';
import { Sheet, pdfFile, workshopSheet } from '../support/mural-pdf.mjs';
import { denseBoard, iconsBoard } from '../support/pdfkit-board.mjs';

// PDF inventés : aucun ne vient de Mural.
test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const start = page => page.getByRole('dialog', { name: 'Venir de Mural', exact: true });
const pdf = (name, sheets, options) => ({ name, mimeType: 'application/pdf', buffer: pdfFile(sheets, options) });
const field = page => start(page).getByLabel(/^(?:Choisir un fichier exporté de Mural|Ajouter un fichier)/u);
const boards = async page => (await (await page.request.get('/api/boards')).json()).boards;
const scene = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
/** Lâche des fichiers sur un élément, comme depuis le bureau. */
const drop = (page, selector, files) => page.evaluate(async ({ selector, files }) => {
  const data = new DataTransfer();
  for (const { name, type, body } of files) data.items.add(new File([Uint8Array.from(atob(body), letter => letter.charCodeAt(0))], name, { type }));
  const target = document.querySelector(selector), box = target.getBoundingClientRect(), at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, ...at }));
}, { selector, files: files.map(({ name, mimeType, buffer }) => ({ name, type: mimeType, body: buffer.toString('base64') })) });

for (const width of [1440, 390]) test(`un PDF vectoriel devient un tableau modifiable, à ${width} px`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 900 });
  await registerByApi(page, 'Camille Martin');
  const outside = [];
  page.on('request', request => { if (!/^(?:data|blob):/u.test(request.url()) && new URL(request.url()).hostname !== new URL(baseURL).hostname) outside.push(request.url()); });
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await expect(field(page)).toBeFocused();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-depart-${width}.png` });
  const axe = async () => {
    const { violations } = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
  };
  await axe();
  await field(page).setInputFiles(pdf('Atelier de rentrée.pdf', [workshopSheet()], { producer: 'Skia/PDF m140' }));
  const card = start(page).getByRole('list', { name: 'Fichiers', exact: true }).getByRole('listitem');
  // Sans carte graphique, WebKit ne rend que quelques images par seconde : la lecture en attend une par dessin.
  await expect(card.getByLabel('Nom du tableau')).toHaveValue('Atelier de rentrée', { timeout: 30_000 });
  await expect(card).toContainText('4 post-it, 3 textes, 4 formes, 2 traits ou flèches et 1 zone');
  await expect(card).toContainText('1 image reprise à sa place.');
  await expect(card).toContainText('1 dessin non reconnu, gardé en image à sa place.');
  await expect(card.getByRole('button', { name: /^Agrandir l’aperçu de /u })).toBeVisible();
  await axe();
  expect(await boards(page)).toHaveLength(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-apercu-${width}.png` });
  await button(start(page), 'Créer mon tableau').click();
  await expect(card).toContainText('Tableau créé. Vous seul le voyez.');
  const [{ id, name }] = await boards(page);
  expect(name).toBe('Atelier de rentrée');
  const objects = await scene(page, id);
  const named = text => objects.find(object => object.text === text);
  expect(named('Une première idée assez longue')).toMatchObject({ type: 'sticky', x: 80, y: 160, w: 138, h: 138, fill: '#ffe27a', frameParentId: objects.find(({ type }) => type === 'frame').id });
  expect(named('Penché')).toMatchObject({ type: 'sticky', rotationActive: true });
  expect(named('Penché').rotation).toBeCloseTo(12, 1);
  expect(named('Titre de l’atelier')).toMatchObject({ type: 'text', fontSize: 44, fontWeight: 'bold', textColor: '#0b3d91', linkUrl: 'https://exemple.test/page' });
  expect(objects.find(({ type }) => type === 'connector')).toMatchObject({ fromId: named('Départ').id, toId: named('Arrivée').id, lineEndArrow: 'arrow', lineStartArrow: 'none' });
  const pictures = objects.filter(({ type }) => type === 'image');
  expect(pictures).toHaveLength(2);
  // L’image garde ses couleurs et sa place ; rien de la page n’est peint autour d’un dessin non reconnu.
  const [checker, gradient] = await page.evaluate(urls => Promise.all(urls.map(async url => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [0.1, 0.9].map(share => [...context.getImageData(Math.floor(canvas.width * share), Math.floor(canvas.height * 0.1), 1, 1).data]);
  })), pictures.map(({ url }) => url));
  for (const [seen, expected] of [[checker[0], [17, 85, 204]], [checker[1], [204, 85, 17]], [gradient[0], [230, 0, 26]], [gradient[1], [26, 0, 230]]]) {
    for (const [index, value] of expected.entries()) expect(Math.abs(seen[index] - value)).toBeLessThan(22);
  }
  await button(start(page), 'Ouvrir mon tableau').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  if (process.env.SHOTS) { await page.waitForTimeout(3000); await page.screenshot({ path: `${process.env.SHOTS}/mural-tableau-${width}.png` }); }
  expect(outside).toEqual([]);
});

test('un fichier lâché n’importe où sur l’accueil, puis d’autres dans la fenêtre : un tableau par fichier', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await expect(button(page.locator('.library-actions'), 'Venir de Mural')).toBeVisible();
  const one = new Sheet().note(100, 100, '#ffe27a', ['Un']), two = new Sheet().note(100, 100, '#a9e8c1', ['Deux']);
  await drop(page, 'main', [pdf('Premier.pdf', [one])]);
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Premier', { timeout: 30_000 });
  // Le contenu décide, pas l’extension ; deux pages font deux zones d’un même tableau.
  await drop(page, '.mural-drop', [{ ...pdf('Deuxième.bin', [two, one]), mimeType: '' }, { name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('Text,Color\n"Idée, une",#ffb9c9\nIdée deux,#bcd9ff\n') }]);
  await expect(start(page).getByLabel('Nom du tableau')).toHaveCount(3, { timeout: 30_000 });
  await start(page).getByLabel('Nom du tableau').first().fill('Atelier un');
  await button(start(page), 'Créer mes 3 tableaux').click();
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toHaveCount(3);
  const made = await boards(page);
  expect(made.map(({ name }) => name).sort()).toEqual(['Atelier un', 'Deuxième.bin', 'notes']);
  const pages = await scene(page, made.find(({ name }) => name === 'Deuxième.bin').id);
  expect(pages.filter(({ type }) => type === 'frame').map(({ text }) => text)).toEqual(['Page 1', 'Page 2']);
  expect(pages.filter(({ type, frameParentId }) => type === 'sticky' && frameParentId).map(({ text }) => text).sort()).toEqual(['Deux', 'Un']);
  const notes = await scene(page, made.find(({ name }) => name === 'notes').id);
  expect(notes.map(({ text, fill }) => [text, fill])).toEqual([['Idée, une', '#ffb9c9'], ['Idée deux', '#bcd9ff']]);
});

test('un fichier piégé, faux ou annulé ne crée rien, et la fenêtre reste utilisable', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  let alerts = 0;
  page.on('dialog', dialog => { alerts += 1; void dialog.dismiss(); });
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  const list = start(page).getByRole('list', { name: 'Fichiers', exact: true });
  const refuse = async (name, buffer, message) => {
    await field(page).setInputFiles({ name, mimeType: 'application/pdf', buffer });
    await expect(list.getByRole('alert')).toContainText(message);
    await button(list, `Retirer ${name}`).click();
    await expect(list).toHaveCount(0);
  };
  await refuse('page.pdf', Buffer.from('<!doctype html><script>alert(1)</script>'), 'Ce fichier n’est pas un export de Mural.');
  await refuse('coupé.pdf', pdfFile([workshopSheet()]).subarray(0, 400), 'Le document PDF n’a pas pu être lu.');
  await refuse('vide.pdf', pdfFile([new Sheet()]), 'Ce PDF ne montre rien à reprendre.');
  await refuse('archive.zip', Buffer.from('504b0506000000000000000000000000000000000000', 'hex'), 'Ce fichier n’est pas un export de Mural.');
  // Un script, une action à l’ouverture et une adresse externe : rien ne s’exécute, rien n’est demandé.
  const asked = [];
  page.on('request', request => { if (request.url().includes('piege')) asked.push(request.url()); });
  const trap = new Sheet().note(100, 100, '#ffe27a', ['<img src=x onerror=alert\\(1\\)>'], { size: 7 }).link(100, 100, 138, 138, 'javascript:alert\\(1\\)');
  await field(page).setInputFiles(pdf('piege.pdf', [trap], { extra: '/OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >>' }));
  await expect(list.getByLabel('Nom du tableau')).toHaveValue('piege', { timeout: 30_000 });
  await list.getByText('Le résultat ne ressemble pas à l’original ?', { exact: true }).click();
  const diagnostic = await list.getByLabel('Diagnostic', { exact: true }).textContent();
  expect(JSON.parse(diagnostic)).toMatchObject({ format: 'canevif-pdf-diagnostic', pages: 1 });
  expect(diagnostic).not.toMatch(/img|alert|piege/u);
  // Fermer avant de créer : rien n’a été envoyé.
  await button(start(page), 'Annuler').click();
  await expect(start(page)).toHaveCount(0);
  expect(await boards(page)).toHaveLength(0);
  expect([alerts, asked]).toEqual([0, []]);
});

test('arrêter la lecture d’un grand tableau, puis le reprendre en entier', async ({ page }) => {
  test.slow();
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  const sheet = new Sheet(14_000, 9000);
  for (let index = 0; index < 4000; index += 1) sheet.note(20 + index % 80 * 170, 20 + Math.floor(index / 80) * 170, ['#ffe27a', '#a9e8c1', '#ffb9c9'][index % 3], index % 4 ? [`Note ${index}`] : ['Une phrase', 'assez longue pour', 'remplir toute la', 'note, avec des', `mots ${index}`], { shadow: index % 2 === 0, size: index % 4 ? 16 : 20 });
  const file = pdf('Grand.pdf', [sheet]);
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await field(page).setInputFiles(file);
  await button(start(page), 'Retirer Grand.pdf').click();
  await expect(start(page).getByRole('listitem').filter({ hasText: 'Grand.pdf' })).toHaveCount(0);
  const started = Date.now();
  await field(page).setInputFiles(file);
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Grand', { timeout: 60_000 });
  await button(start(page), 'Créer mon tableau').click();
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toBeVisible({ timeout: 60_000 });
  expect(Date.now() - started).toBeLessThan(60_000);
  const [{ id }] = await boards(page);
  expect((await scene(page, id)).filter(({ type }) => type === 'sticky')).toHaveLength(4000);
});

test('sur un tableau ouvert, le PDF reste un fichier et un nouveau tableau est proposé', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  const id = await createBoardByApi(page, 'Déjà là');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await drop(page, 'canvas', [pdf('Atelier.pdf', [workshopSheet()])]);
  const offer = page.locator('.mural-offer');
  await expect(offer).toContainText('Ce PDF ressemble à un tableau exporté.', { timeout: 30_000 });
  await expect.poll(async () => (await scene(page, id)).map(({ type }) => type)).toEqual(['video']);
  const before = JSON.stringify(await scene(page, id));
  await button(offer, 'Voir l’aperçu').click();
  await button(start(page), 'Créer mon tableau').click({ timeout: 30_000 });
  await button(start(page), 'Ouvrir mon tableau').click();
  await expect(page.getByRole('button', { name: /Atelier/u }).first()).toBeVisible();
  const made = (await boards(page)).find(({ name }) => name === 'Atelier');
  expect(made.role).toBe('owner');
  expect(JSON.stringify(await scene(page, id))).toBe(before);
  // Un document ordinaire, déposé en même temps, n’est pas proposé.
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await drop(page, 'canvas', [pdf('Rapport.pdf', [new Sheet(595, 842).text(60, 80, 'Rapport annuel', { size: 24 }).text(60, 120, 'Un paragraphe.')]), pdf('Autre atelier.pdf', [workshopSheet()])]);
  await button(offer, 'Voir l’aperçu').click({ timeout: 30_000 });
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Autre atelier', { timeout: 30_000 });
  await expect(start(page).getByRole('list', { name: 'Fichiers', exact: true }).getByRole('listitem')).toHaveCount(1);
});

test('le fichier du tableau part encore : « Ouvrir mon tableau » dit pourquoi il attend, et rien ne se perd', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  const id = await createBoardByApi(page, 'Déjà là');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let waiting = 0;
  await page.route(url => url.pathname.startsWith(`/api/boards/${id}/`), async route => {
    if (route.request().method() === 'GET') return route.fallback();
    waiting += 1;
    await held;
    return route.fallback();
  });
  await drop(page, 'canvas', [pdf('Atelier.pdf', [workshopSheet()])]);
  await button(page.locator('.mural-offer'), 'Voir l’aperçu').click({ timeout: 30_000 });
  await button(start(page), 'Créer mon tableau').click({ timeout: 30_000 });
  expect(waiting, 'l’envoi du fichier est retenu').toBeGreaterThan(0);
  await button(start(page), 'Ouvrir mon tableau').click();
  await expect(start(page)).toHaveCount(0);
  await expect(page.locator('.toast').filter({ hasText: 'avant de quitter le tableau' })).toBeVisible();
  release();
  await expect.poll(async () => (await scene(page, id)).map(({ type }) => type)).toEqual(['video']);
  expect((await boards(page)).map(({ name }) => name).sort()).toEqual(['Atelier', 'Déjà là']);
});

test('un PDF trop chargé pour un coup d’œil reste un simple fichier du tableau, sans gêner la proposition d’un autre', async ({ page }) => {
  // Trente post-it, et vingt-cinq mille petits traits : au-delà de ce que la page regarde sans qu’on le lui demande.
  const sheet = new Sheet(6000, 2000);
  for (let index = 0; index < 30; index += 1) sheet.note(20 + index * 180, 20, '#ffe27a', [`Note ${index}`]);
  for (let index = 0; index < 25_000; index += 1) sheet.rect(20 + index % 500 * 10, 300 + Math.floor(index / 500) * 10, 4, 4, { fill: '#334455' });
  await registerByApi(page, 'Camille Martin');
  const id = await createBoardByApi(page, 'Déjà là');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await drop(page, 'canvas', [pdf('Trop chargé.pdf', [sheet]), pdf('Atelier.pdf', [workshopSheet()])]);
  await button(page.locator('.mural-offer'), 'Voir l’aperçu').click({ timeout: 30_000 });
  const cards = start(page).getByRole('list', { name: 'Fichiers', exact: true }).getByRole('listitem');
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Atelier', { timeout: 30_000 });
  await expect(cards).toHaveCount(1);
});

test('coller les textes copiés dans Mural en fait des post-it', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await expect(field(page)).toBeFocused();
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/html', '<div><p>Idée <b>une</b></p><script>alert(1)</script><img src="https://piege.example/x.png"><p>Idée deux</p></div>');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.activeElement.dispatchEvent(event);
  });
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Collé depuis Mural', { timeout: 30_000 });
  await button(start(page), 'Créer mon tableau').click();
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toBeVisible();
  const [{ id }] = await boards(page);
  expect((await scene(page, id)).map(({ text }) => text)).toEqual(['Idée une', 'Idée deux']);
});

test('lâché à côté du cadre, dans la fenêtre, puis une archive de deux PDF ; l’image suit sa zone', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await expect(field(page)).toBeFocused();
  const sheet = new Sheet().rect(100, 100, 600, 500, { fill: '#eef2f5', stroke: '#8899a6' }).note(150, 150, '#ffe27a', ['Un']).note(350, 150, '#ffe27a', ['Deux']).image(150, 400, 120, 90);
  const archive = Buffer.from(zipSync({ 'un.pdf': pdfFile([sheet]), 'deux.pdf': pdfFile([new Sheet().note(100, 100, '#a9e8c1', ['Autre'])]) }));
  await drop(page, '.mural-steps', [{ name: 'export.zip', mimeType: 'application/zip', buffer: archive }]);
  await expect(start(page).getByLabel('Nom du tableau')).toHaveCount(2, { timeout: 30_000 });
  await button(start(page), 'Créer mes 2 tableaux').click();
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toHaveCount(2);
  const made = await boards(page);
  expect(made.map(({ name }) => name).sort()).toEqual(['deux', 'un']);
  const objects = await scene(page, made.find(({ name }) => name === 'un').id);
  expect(objects.find(({ type }) => type === 'image').frameParentId).toBe(objects.find(({ type }) => type === 'frame').id);
});

test('réponse perdue : le second essai retrouve le tableau déjà créé, sans double', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await field(page).setInputFiles(pdf('Atelier.pdf', [new Sheet().note(100, 100, '#ffe27a', ['Un'])]));
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Atelier', { timeout: 30_000 });
  let lost = 0;
  await page.route('**/api/boards/import', async route => {
    if (lost++) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await button(start(page), 'Créer mon tableau').click();
  await expect(start(page).getByRole('alert')).toContainText('La réponse du serveur est indisponible.');
  await expect(start(page).getByLabel('Nom du tableau')).toBeDisabled();
  await button(start(page), 'Créer mon tableau').click();
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toBeVisible();
  expect(await boards(page)).toHaveLength(1);
});

test('le parcours en anglais, jusqu’au compte rendu', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, locale: 'en-US', reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Camille Martin');
    await page.goto('/');
    await button(page.locator('.library-actions'), 'Move from Mural').click();
    const dialog = page.getByRole('dialog', { name: 'Move from Mural', exact: true });
    await dialog.getByLabel(/^Choose a file exported from Mural/u).setInputFiles(pdf('Workshop.pdf', [workshopSheet()]));
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Editable' })).toContainText('4 sticky notes, 3 texts, 4 shapes, 2 lines or arrows, and 1 area', { timeout: 30_000 });
    await button(dialog, 'Create my board').click();
    await expect(button(dialog, 'Open my board')).toBeVisible();
  } finally { await context.close(); }
});

test('l’image d’un dessin non reconnu ne montre que ce que la page montre', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  const sheet = new Sheet();
  // Une lettre découpe un texte ; un disque peint découpe aussi une photo ; un motif suit des mots ordinaires.
  sheet.write('q', 'BT 7 Tr /F1 60 Tf 1 0 0 1 100 800 Tm (O) Tj ET', 'BT 0 Tr /F1 30 Tf 1 0 0 1 100 810 Tm (MMMMMMMMMMMM) Tj ET', 'Q');
  sheet.write('q', '0.8 0.9 0.8 rg', '300 500 m 300 555 255 600 200 600 c 145 600 100 555 100 500 c 100 445 145 400 200 400 c 255 400 300 445 300 500 c h W f').image(100, 400, 200, 200).write('Q');
  sheet.write('BT 0 0 0 rg /F1 30 Tf 1 0 0 1 600 800 Tm (Bonjour ) Tj /Pattern cs /P0 scn (Motif) Tj ET');
  // Un masque cache le second mot, pas le premier.
  sheet.write('q /Masked gs BT 0 0 0 rg /F1 30 Tf 1 0 0 1 400 500 Tm (Montré) Tj ET BT 1 0 0 1 700 500 Tm (Secret) Tj ET Q'.replace('é', '\\351'));
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await field(page).setInputFiles(pdf('Découpes.pdf', [sheet]));
  await button(start(page), 'Créer mon tableau').click({ timeout: 30_000 });
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toBeVisible();
  const [{ id }] = await boards(page), objects = await scene(page, id);
  expect(objects.filter(({ text }) => text).map(({ text }) => text)).toEqual(['Bonjour']);
  /** Étendue de l’encre d’une image, dans l’unité du tableau, et ses quatre coins. */
  const inked = image => page.evaluate(async ({ url, x, y, w, h }) => {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [picture.naturalWidth, picture.naturalHeight];
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    let left = width, right = 0;
    for (let index = 3; index < data.length; index += 4) if (data[index] > 40) { const at = (index >> 2) % width; left = Math.min(left, at); right = Math.max(right, at); }
    return { left: x + left / width * w, right: x + (right + 1) / width * w, y, corner: data[(Math.floor(height * 0.04) * width + Math.floor(width * 0.04)) * 4 + 3] };
  }, image);
  const pictures = await Promise.all(objects.filter(({ type }) => type === 'image').map(inked));
  // Selon la police, la lettre découpe un morceau du texte ou le cache en entier : jamais plus que sa largeur.
  for (const { right } of pictures.filter(({ left, y }) => left < 500 && y < 260)) expect(right).toBeLessThan(150);
  const shown = pictures.filter(({ left, y }) => left >= 390 && y > 450 && y < 540);
  expect(shown).toHaveLength(1);
  expect(shown[0].right).toBeLessThan(600);
  const photo = pictures.find(({ y }) => y > 350), motif = pictures.find(({ left }) => left > 600);
  expect(photo && motif).toBeTruthy();
  expect(photo.corner).toBeLessThan(10);
  expect(motif.left).toBeGreaterThan(700);
  expect(motif.right).toBeLessThan(800);
});

test('tableau large et dense : aucun texte coupé, aucun mot brisé, un nom propre et un aperçu lisible', async ({ page }) => {
  // Le dessin de l’aperçu dit ce que chaque forme montre vraiment, ligne à ligne.
  await page.addInitScript(() => {
    const make = URL.createObjectURL.bind(URL);
    window.drawings = [];
    URL.createObjectURL = blob => { if (blob.type?.startsWith('image/svg')) window.drawings.push(blob.text()); return make(blob); };
  });
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await field(page).setInputFiles({ name: 'Bilan_de_la_rentrée_2026-12-31_10-20-30.pdf', mimeType: 'application/pdf', buffer: denseBoard().file() });
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Bilan de la rentrée', { timeout: 30_000 });
  await expect(start(page).getByRole('listitem')).toContainText('pour se voir en entier dans leur forme');
  const preview = start(page).getByRole('button', { name: /^Agrandir l’aperçu de /u }), small = await preview.boundingBox();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-large.png` });
  expect(small.width).toBeGreaterThan(700);
  await preview.focus();
  await page.keyboard.press('Enter');
  expect((await start(page).getByRole('button', { name: /^Réduire l’aperçu de /u }).boundingBox()).width).toBeGreaterThan(small.width * 1.8);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mural-large-grand.png` });
  const drawn = await page.evaluate(async () => {
    const page = new DOMParser().parseFromString((await Promise.all(window.drawings)).at(-1), 'image/svg+xml');
    return [...page.querySelectorAll('text')].map(text => { const lines = [...text.querySelectorAll('tspan')].map(line => line.textContent); return lines.length ? lines : [text.textContent]; });
  });
  await button(start(page), 'Créer mon tableau').click();
  await expect(start(page).getByText('Tableau créé. Vous seul le voyez.')).toBeVisible();
  const objects = await scene(page, (await boards(page))[0].id), plain = text => text.replace(/\s+/gu, ' ').replace(/(\p{L}-) /gu, '$1').trim(); // « rendez- | vous » : une coupure permise
  const shown = drawn.map(lines => plain(lines.join(' ')));
  const written = objects.filter(({ text }) => text);
  expect(written).toHaveLength(85);
  for (const { text, type, w, h } of written) expect(shown, `${type} ${w} × ${h}`).toContain(plain(text));
  // Aucune citation ne finit sur un guillemet seul, et chaque boîte a la hauteur de toutes ses lignes.
  for (const lines of drawn) if (lines.length > 1) expect(lines.at(-1).trim()).toMatch(/[\p{L}\p{N}]/u);
  // Les mêmes mots reviennent à plusieurs largeurs : le dessin et le tableau se comparent dans leur ordre.
  const quoted = lines => /^[«“"]/u.test(plain(lines)), quotes = written.filter(({ text }) => quoted(text)), quoteLines = drawn.filter(lines => quoted(lines.join(' ')));
  expect([quotes.length, quoteLines.length]).toEqual([12, 12]);
  for (const [index, { text, h, fontSize }] of quotes.entries()) {
    expect(h, text).toBeGreaterThanOrEqual(Math.floor(quoteLines[index].length * fontSize * 1.35));
    // Plus petites de 20 % au plus, pour s’arrêter où elles s’arrêtaient.
    expect(fontSize, text).toBeGreaterThanOrEqual(24);
  }
  // Un chiffre qui remplissait son post-it le remplit encore.
  for (const [index, size] of [82, 90, 100, 100, 130].entries()) {
    const digit = objects.find(({ text, type }) => type === 'sticky' && text === String(index + 1)).fontSize ?? 0;
    expect(digit, `chiffre ${index + 1}`).toBeGreaterThanOrEqual(Math.min(size, 110) * 0.7);
    // Et son bas reste dans la note, marges comprises.
    expect(digit * 1.2, `bas du chiffre ${index + 1}`).toBeLessThan(138 - 20);
  }
  // Un corps de plusieurs lignes s’arrête au-dessus du nombre écrit sous lui.
  const long = objects.find(({ type, text, fontSize }) => type === 'text' && text.length > 60 && fontSize <= 26 && fontSize > 5 && !/^[«“"]/u.test(text)), count = objects.find(({ text }) => text === '73');
  const longLines = Math.round(long.h / (long.fontSize * 1.35));
  expect(long.y + longLines * long.fontSize * 1.35 - long.fontSize * 0.35).toBeLessThanOrEqual(count.y + count.h / 2 - 180 * 0.35 + 1);
  // Le titre reste au-dessus du nombre, sur sa propre ligne d’écriture.
  const [title, score] = ['Total', '42'].map(value => objects.find(({ text }) => text === value));
  expect(title.y + 24 * 1.35).toBeLessThan(score.y + score.h / 2 - 216 * 0.4);
  // La carte garde son grand nombre et son petit titre, chacun à sa taille ; le trait sans longueur n’existe pas.
  expect(objects.find(({ text }) => text === '42')).toMatchObject({ type: 'text', fontSize: 216 });
  expect(objects.find(({ text }) => text === 'Total')).toMatchObject({ type: 'text', fontSize: 24, fontWeight: 'bold', textColor: '#2458a6' });
  expect(objects.find(({ w, h }) => w === 530 && h === 330)).toMatchObject({ type: 'rect', fill: '#ffffff', stroke: '#cccccc' });
  expect(objects.filter(({ points }) => points)).toHaveLength(0);
  if (process.env.SHOTS) { await button(start(page), 'Ouvrir mon tableau').click(); await expect(page.locator('#connection-status')).toContainText('En direct'); await page.waitForTimeout(3000); await page.screenshot({ path: `${process.env.SHOTS}/mural-dense.png` }); }
});

test('un fichier choisi à l’instant même où la fenêtre s’ouvre est lu', async ({ page }) => {
  // Dès que le champ entre dans la page, avant que la fenêtre ait fini de s’installer.
  await page.addInitScript(body => new MutationObserver((_, observer) => {
    const input = document.querySelector('.mural-drop input');
    if (!input) return;
    observer.disconnect();
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(body), letter => letter.charCodeAt(0))], 'Aussitôt.pdf'));
    input.files = data.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }).observe(document, { childList: true, subtree: true }), pdfFile([new Sheet().note(100, 100, '#ffe27a', ['Un'])]).toString('base64'));
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Aussitôt', { timeout: 30_000 });
});

test('icônes, notes peintes deux fois et liens partiels : un objet chacun, et une longue ligne reste dans sa boîte', async ({ page }) => {
  await registerByApi(page, 'Camille Martin');
  await page.goto('/');
  await button(page.locator('.library-actions'), 'Venir de Mural').click();
  await field(page).setInputFiles({ name: 'Icônes.pdf', mimeType: 'application/pdf', buffer: iconsBoard().file() });
  await expect(start(page).getByLabel('Nom du tableau')).toHaveValue('Icônes', { timeout: 30_000 });
  await button(start(page), 'Créer mon tableau').click();
  await expect(start(page)).toContainText('Tableau créé');
  const [{ id }] = await boards(page), objects = await scene(page, id);
  expect(objects.filter(({ type }) => type === 'image')).toHaveLength(7);
  // Un texte de plusieurs lignes ne sort pas de son cadre transparent.
  for (const [word, y] of [['point', 700], ['vers', 1100]]) {
    const verse = objects.find(({ type, text }) => type === 'text' && text?.startsWith(`Premier ${word}`)), card = objects.find(({ type, x, y: top }) => type === 'rect' && x === 2700 && top === y);
    expect(verse.x + verse.w).toBeLessThanOrEqual(card.x + card.w + 1);
    expect(verse.fontSize).toBeGreaterThanOrEqual(19);
  }
  expect(objects.filter(({ text }) => /^Note \d$/u.test(text ?? ''))).toHaveLength(6);
  expect(objects.filter(({ type, text }) => type === 'sticky' && !text)).toHaveLength(2);
  const long = objects.find(({ text }) => text?.startsWith('Une longue phrase'));
  // À peine plus large, même quand la police du navigateur l’est beaucoup plus.
  expect(long.w).toBeLessThan(1300);
  expect(long.h).toBeLessThan(45);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { textFormats } = await (await page.request.get(`/api/boards/${id}/native-archive`, { headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Native-Archive-Version': '2', 'X-Canevif-Native-Archive-Links': '1' } })).json();
  const note = objects.find(({ text }) => text?.startsWith('Voir le guide'));
  expect(textFormats.find(({ objectId }) => objectId === note.id).format.label.runs).toEqual([expect.objectContaining({ start: 0, end: 13, link: 'https://exemple.test/guide' })]);
});
