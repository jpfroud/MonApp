// Fichiers et fenêtres face à une liaison lente, une coupure, un verrou, ou un fichier peu courant.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { powerPointFixture } from './fixtures/powerpoint.mjs';
import { chooseContextCommand, chooseLibraryImport, openAtStartView, openExport, registerByApi, showBoardOptionsGroup, showObjectProperties, showVersion, writeAs } from './support.mjs';
import { strToU8, unzipSync, strFromU8, zipSync } from 'fflate';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const canvasOf = page => page.getByTestId('board-canvas');
const live = page => expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 30_000 });
const objectsOf = async (page, id) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;

/** Une liaison en direct que l’essai coupe et rend. */
async function cuttable(page) {
  let cut = false;
  let current;
  await page.routeWebSocket(/\/live(?:\?|$)/u, socket => {
    if (cut) { void socket.close(); return; }
    current = socket;
    socket.connectToServer();
  });
  return { async cut() { cut = true; await current.close(); await expect(page.locator('#connection-status')).not.toContainText('En direct'); },
    async back() { cut = false; await live(page); } };
}
async function open(page, objects = []) {
  await registerByApi(page, 'Anne Reçue');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Reçus', objects } })).json();
  await openAtStartView(page, board.id);
  return board.id;
}
const drawn = (page, width, height) => page.evaluate(([w, h]) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const context = canvas.getContext('2d');
  for (const [index, color] of ['red', 'green', 'blue', 'orange'].entries()) { context.fillStyle = color; context.fillRect(index * w / 4, 0, w / 4, h); }
  return canvas.toDataURL('image/png');
}, [width, height]);

/** PDF d’une page de 300 × 400 : objets à partir du 4, à la suite du contenu. */
function onePage({ content = '', resources = '', page = '', catalog = '', more = [] }) {
  const objects = [`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`, '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << ${resources} >> ${page} >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, ...more].map(value => Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1'));
  const parts = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  let size = parts[0].length;
  const add = part => { parts.push(part); size += part.length; };
  for (const [index, object] of objects.entries()) { offsets.push(size); add(Buffer.from(`${index + 1} 0 obj\n`)); add(object); add(Buffer.from('\nendobj\n')); }
  const start = size;
  add(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`));
  return Buffer.concat(parts);
}
async function pdfPixel(page, buffer, x, y) {
  await registerByApi(page, 'Léa Pages');
  await page.goto('/');
  await chooseLibraryImport(page, 'PDF');
  const dialog = page.getByRole('dialog', { name: 'Importer un PDF', exact: true });
  await dialog.getByLabel('Fichier PDF', { exact: true }).setInputFiles({ name: 'page.pdf', mimeType: 'application/pdf', buffer });
  const preview = dialog.getByRole('img', { name: 'Aperçu de la première page', exact: true });
  await expect.poll(() => preview.evaluate(image => image.complete && image.naturalWidth > 0), { timeout: 20_000 }).toBe(true);
  return preview.evaluate((image, [left, top]) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(Math.floor(canvas.width * left), Math.floor(canvas.height * top), 1, 1).data.slice(0, 3)];
  }, [x, y]);
}

test('G19 · une page numérisée à 600 points par pouce n’est pas blanche', async ({ page }) => {
  const pixels = deflateSync(Buffer.alloc(620 * 7016));
  const image = Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 4960 /Height 7016 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /Length ${pixels.length} >>\nstream\n`), pixels, Buffer.from('\nendstream')]);
  const buffer = onePage({ content: 'q 300 0 0 400 0 0 cm /Scan Do Q', resources: '/XObject << /Scan 5 0 R >>', more: [image] });
  expect((await pdfPixel(page, buffer, 0.5, 0.5))[0]).toBeLessThan(40);
});

test('G20 · la réponse d’un formulaire PDF se voit', async ({ page }) => {
  const answer = '0.1 0.2 0.8 rg 0 0 100 100 re f';
  const buffer = onePage({ page: '/Annots [5 0 R]', catalog: '/AcroForm << /Fields [5 0 R] >>', more: [
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Nom) /V (Anne) /F 4 /Rect [100 150 200 250] /P 3 0 R /AP << /N 6 0 R >> >>',
    `<< /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << >> /Length ${answer.length} >>\nstream\n${answer}\nendstream`] });
  const [red, , blue] = await pdfPixel(page, buffer, 0.5, 0.5);
  expect(blue - red).toBeGreaterThan(100);
});

test('G61 · un PowerPoint avec un graphique s’importe et dit que le graphique manque', async ({ page }) => {
  await registerByApi(page, 'Ida Chiffres');
  await page.goto('/');
  await chooseLibraryImport(page, 'PowerPoint');
  const dialog = page.getByRole('dialog', { name: 'Importer une présentation PowerPoint', exact: true });
  const parts = unzipSync(new Uint8Array(powerPointFixture()));
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const edit = (path, from, to) => { const text = strFromU8(parts[path]); expect(text).toContain(from); parts[path] = strToU8(text.replace(from, to)); };
  edit('ppt/slides/slide1.xml', '</p:spTree>', '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="Ventes"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="900000" cy="900000"/></p:xfrm>'
    + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame></p:spTree>');
  edit('[Content_Types].xml', '</Types>', '<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/><Override PartName="/ppt/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>');
  parts['ppt/charts/chart1.xml'] = strToU8('<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>');
  parts['ppt/charts/_rels/chart1.xml.rels'] = strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/package" Target="../embeddings/Microsoft_Excel_Sheet1.xlsx"/></Relationships>`);
  parts['ppt/embeddings/Microsoft_Excel_Sheet1.xlsx'] = strToU8('jamais lu');
  await dialog.getByLabel('Fichier PowerPoint', { exact: true }).setInputFiles({ name: 'ventes.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: Buffer.from(zipSync(parts)) });
  await expect(dialog.getByText('1 graphique n’est pas repris. Pour l’avoir sur le tableau, collez-le en image depuis PowerPoint.')).toBeVisible();
  await expect(button(dialog, 'Créer le tableau')).toBeEnabled();
});

test('G27 · recadrer une grande image centrée dans son cadre ne garde pas la marge', async ({ page }) => {
  await registerByApi(page, 'Ola Cadre');
  const image = { id: randomUUID(), type: 'image', url: await drawn(page, 2000, 1000), x: -150, y: -150, w: 300, h: 300 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Marge', objects: [image] } })).json();
  await openAtStartView(page, board.id);
  const box = await canvasOf(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await button(page, 'Recadrer l’image').click();
  await expect(page.getByTestId('image-cropper')).toBeVisible();
  await button(page, 'Bord gauche').focus();
  for (let step = 0; step < 100; step += 1) await page.keyboard.press('Shift+ArrowRight');
  await expect(page.getByRole('group', { name: 'Recadrage', exact: true }).getByText('1000 × 1000 px')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(async () => { const [{ x, y, w, h }] = await objectsOf(page, board.id); return [x, y, w, h].map(Math.round); }).toEqual([0, -75, 150, 150]);
});

test('G38 · en mode privé, « Récupérer » dit pourquoi il est éteint', async ({ page }) => {
  const id = await open(page, [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'Commun' }]);
  expect((await page.request.post(`/api/boards/${id}/versions`, { data: { name: 'Avant' } })).status()).toBe(201);
  expect((await page.request.post(`/api/boards/${id}/private-workshop`, { data: { action: 'start', anonymous: true, allowOthersToClose: false } })).status()).toBe(200);
  const history = await showVersion(page, 'Avant');
  const frozen = history.getByRole('region', { name: 'Canevas de la version', exact: true });
  await expect(frozen).toHaveAttribute('aria-busy', 'false');
  await frozen.getByTestId('board-canvas').press('Control+a');
  await expect(button(history, 'Récupérer')).toHaveAttribute('title', 'Terminez le mode privé pour récupérer des objets.');
});

test('G60 · un gras que la police n’a pas se voit aussi à l’écran', async ({ page }) => {
  const words = { type: 'text', text: '日本語', y: -40, w: 240, h: 70, fontSize: 48 };
  await open(page, [{ ...words, id: randomUUID(), x: -300 }, { ...words, id: randomUUID(), x: 60, fontWeight: 'bold' }]);
  const inks = () => canvasOf(page).evaluate(canvas => {
    const scale = canvas.width / canvas.clientWidth;
    return [-300, 60].map(left => {
      const { data } = canvas.getContext('2d').getImageData(canvas.width / 2 + left * scale, canvas.height / 2 - 40 * scale, 240 * scale, 70 * scale);
      let ink = 0;
      for (let index = 0; index < data.length; index += 4) if (data[index + 3] > 128 && data[index] < 128) ink += 1;
      return ink;
    });
  });
  await expect.poll(async () => (await inks())[0]).toBeGreaterThan(100);
  const [plain, bold] = await inks();
  // Un canevas hors de la page, comme celui des exports : les deux doivent peser pareil.
  const exported = await page.evaluate(() => {
    const count = weight => {
      const context = Object.assign(document.createElement('canvas'), { width: 480, height: 140 }).getContext('2d');
      context.font = `${weight} 48px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif`;
      context.fillText('日本語', 10, 110);
      return context.getImageData(0, 0, 480, 140).data.filter((value, index) => index % 4 === 3 && value > 128).length;
    };
    return count(700) / count(550);
  });
  expect(Math.abs(bold / plain - exported)).toBeLessThan(0.2);
  if (page.context().browser().browserType().name() !== 'webkit') expect(bold / plain).toBeGreaterThan(1.1);
});

test('G65 · un fichier demandé pendant que d’autres passent finit par s’ouvrir', async ({ page }) => {
  const id = await open(page);
  await canvasOf(page).evaluate(surface => {
    const data = new DataTransfer();
    data.items.add(new File(['Compte rendu du lundi'], 'notes.txt', { type: 'text/plain' }));
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }));
  });
  await expect.poll(async () => (await objectsOf(page, id))[0]?.attachmentId ?? null, { timeout: 20_000 }).not.toBeNull();
  let refusals = 0;
  await page.route(/\/attachments\/[^/?]+$/u, route => {
    if (route.request().method() !== 'GET' || refusals >= 2) return route.continue();
    refusals += 1;
    return route.fulfill({ status: 429, json: { code: 'attachment_transfer_busy', message: 'Trop de fichiers sont en cours de transfert. Réessayez.' } });
  });
  const [tile] = await objectsOf(page, id);
  const box = await canvasOf(page).boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2 + tile.x + tile.w / 2, box.y + box.height / 2 + tile.y + tile.h / 2);
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), button(page.getByRole('dialog', { name: 'Fichier', exact: true }), 'Télécharger').click()]);
  expect(await readFile(await download.path(), 'utf8')).toBe('Compte rendu du lundi');
  expect(refusals).toBe(2);
});

test('G74 · une image verrouillée pendant le choix du fichier n’est pas remplacée', async ({ page }) => {
  await registerByApi(page, 'Eve Verrou');
  const image = { id: randomUUID(), type: 'image', url: await drawn(page, 40, 40), x: -80, y: -80, w: 160, h: 160 };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Verrou', objects: [image] } })).json();
  await openAtStartView(page, board.id);
  const box = await canvasOf(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const properties = await showObjectProperties(page);
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button(properties, 'Remplacer l’image').click()]);
  await writeAs(page, board.id, { kind: 'update', objectId: image.id, patch: { locked: true } });
  await expect(button(properties, 'Remplacer l’image')).toHaveCount(0);
  await picker.setFiles({ name: 'autre.png', mimeType: 'image/png', buffer: Buffer.from((await drawn(page, 60, 30)).split(',')[1], 'base64') });
  await expect(page.getByText('Cette image vient d’être verrouillée : elle n’a pas été remplacée.')).toBeVisible();
  expect((await objectsOf(page, board.id))[0].url).toBe(image.url);
});

test('G90 · un export dont le module ne se charge pas le dit en français', async ({ page }) => {
  await open(page, [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'Page' }]);
  await page.route(/\/assets\/board-pdf[^/]*\.js/u, route => route.abort());
  const dialog = await openExport(page, 'Exporter en PDF');
  await button(dialog, 'Exporter en PDF').click();
  await expect(page.getByText('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.')).toBeVisible();
});

test('G10 · l’archive JSON d’un tableau lourd passe sur une liaison lente, à l’export comme à l’import', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'Lourd' }]);
  await page.route(/\/native-archive$/u, async route => { await new Promise(resolve => setTimeout(resolve, 6_500)); await route.continue(); });
  const dialog = await openExport(page, 'Exporter le tableau (JSON)');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 12_000 }), button(dialog, 'Exporter le tableau (JSON)').click()]);
  const file = await download.path();
  await page.route(/\/api\/boards\/import$/u, async route => { await new Promise(resolve => setTimeout(resolve, 16_500)); await route.continue(); });
  await page.goto('/');
  await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
  const choice = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
  await choice.getByTestId('board-import-file').setInputFiles(file);
  await button(choice, 'Importer').click();
  await expect(page).toHaveURL(/board=/u, { timeout: 25_000 });
});

test('G80 · la fenêtre « Importer un document Word » survit à une coupure', async ({ page }) => {
  const link = await cuttable(page);
  await open(page);
  await button(page, 'Options du tableau').click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  await button(page, 'Importer un document Word').click();
  const dialog = page.getByRole('dialog', { name: 'Importer un document Word', exact: true });
  await expect(dialog.getByLabel('Fichier Word', { exact: true })).toBeVisible();
  await link.cut();
  await page.waitForTimeout(300);
  await expect(dialog).toBeVisible();
  await link.back();
  await expect(dialog).toBeVisible();
});

test('G72 · un recadrage enregistré dont la réponse se perd s’annule après le retour', async ({ page }) => {
  const link = await cuttable(page);
  await registerByApi(page, 'Ugo Reçu');
  const image = { id: randomUUID(), type: 'image', url: await drawn(page, 400, 200), x: -200, y: -100, w: 400, h: 200 };
  const note = { id: randomUUID(), type: 'sticky', x: 260, y: -75, w: 150, h: 150, text: 'Ailleurs' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Réponse perdue', objects: [image, note] } })).json();
  await openAtStartView(page, board.id);
  const box = await canvasOf(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await button(page, 'Recadrer l’image').click();
  await button(page, 'Bord gauche').focus();
  for (let step = 0; step < 10; step += 1) await page.keyboard.press('Shift+ArrowRight');
  let lost = true;
  await page.route(/\/image-crops\//u, async route => {
    if (!lost || route.request().method() !== 'PUT') return route.continue();
    const answer = await route.fetch();
    expect(answer.status()).toBe(200);
    lost = false;
    await link.cut();
    await route.abort();
  });
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await objectsOf(page, board.id))[0].w).toBe(300);
  await expect.poll(() => lost).toBe(false);
  // Un geste fait pendant la coupure s’annule avant le recadrage, qui le précède.
  await expect(page.getByTestId('image-cropper')).toHaveCount(0);
  await page.mouse.click(box.x + box.width / 2 + 335, box.y + box.height / 2);
  await page.keyboard.press('ArrowRight');
  await link.back();
  const undo = button(page, 'Annuler (Ctrl+Z)');
  const placed = async () => { const scene = await objectsOf(page, board.id); return [scene.find(({ id }) => id === note.id).x > note.x, scene.find(({ id }) => id === image.id).w]; };
  await expect.poll(placed).toEqual([true, 300]);
  await page.waitForTimeout(1_000);
  await undo.click();
  await expect.poll(placed).toEqual([false, 300]);
  await expect(undo).toBeEnabled({ timeout: 15_000 });
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect.poll(async () => { const [{ w, url }] = await objectsOf(page, board.id); return [w, url === image.url]; }).toEqual([400, true]);
});

for (const place of ['fenêtre', 'Propriétés']) test(`G88 · une adresse en cours de frappe n’est pas perdue si l’objet est verrouillé (${place})`, async ({ page }) => {
  const shape = { id: randomUUID(), type: place === 'fenêtre' ? 'rect' : 'sticky', x: -80, y: -80, w: 160, h: 160, text: 'Lien' };
  const id = await open(page, [shape]);
  const box = await canvasOf(page).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const typed = 'exemple.test/dossier-du-projet';
  if (place === 'fenêtre') {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Lien associé');
    await page.getByRole('dialog', { name: 'Lien associé à l’objet', exact: true }).getByRole('textbox').pressSequentially(typed);
  } else await (await showObjectProperties(page, 'Étiquettes, liens et actions')).getByRole('textbox', { name: 'Lien associé', exact: true }).pressSequentially(typed);
  await writeAs(page, id, { kind: 'update', objectId: shape.id, patch: { locked: true } });
  const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
  await expect(returned).toBeVisible();
  await expect(returned).toContainText(typed);
});
