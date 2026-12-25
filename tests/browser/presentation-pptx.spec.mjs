import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { grantByApi, registerByApi, openExport, expectedDownloadFilename } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const slideFiles = ['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'];
const imageFiles = ['ppt/media/slide1.jpg', 'ppt/media/slide2.jpg'];
const pageSize = { width: 12_192_000, height: 6_858_000 };

async function downloadDeck(page, name, browserName, outputPath) {
  await button(page, 'Options du tableau').click();
  await openExport(page, 'Exporter les zones en PowerPoint');
  const [file] = await Promise.all([
    page.waitForEvent('download'), button(page, 'Exporter les zones en PowerPoint').click(),
  ]);
  expect(file.suggestedFilename()).toBe(expectedDownloadFilename(`${name}-zones.pptx`, browserName));
  if (outputPath) await file.saveAs(outputPath);
  return unzipSync(await readFile(outputPath ?? await file.path()));
}

async function inspectDeck(page, packageParts, { titleOrder, privateNote, link }) {
  const entries = Object.keys(packageParts);
  expect(entries.filter(name => /^ppt\/slides\/slide\d+\.xml$/u.test(name)).sort()).toEqual(slideFiles);
  expect(entries.filter(name => /^ppt\/media\//u.test(name)).sort()).toEqual(imageFiles);
  expect(entries.some(name => /notesSlide|notesMaster|vbaProject|\.html?$/iu.test(name))).toBe(false);
  const xml = Object.fromEntries(entries.filter(name => /\.(xml|rels)$/u.test(name)).map(name => [name, strFromU8(packageParts[name])]));
  for (const content of Object.values(xml)) {
    expect(content).not.toContain(privateNote);
    expect(content).not.toContain(link);
  }
  const encoded = imageFiles.map(name => {
    const bytes = packageParts[name];
    expect(Array.from(bytes.slice(0, 2))).toEqual([0xff, 0xd8]);
    expect(Array.from(bytes.slice(-2))).toEqual([0xff, 0xd9]);
    return Buffer.from(bytes).toString('base64');
  });

  const deck = await page.evaluate(async ({ xml, encoded, slideFiles }) => {
    const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main';
    const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    const officeRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const roots = Object.fromEntries(Object.entries(xml).map(([name, source]) => {
      const parsed = new DOMParser().parseFromString(source, 'application/xml');
      if (parsed.getElementsByTagName('parsererror').length) throw new Error(`XML illisible dans ${name}`);
      return [name, parsed];
    }));
    const find = (root, namespace, name) => root.getElementsByTagNameNS(namespace, name)[0];
    const attr = (root, name) => Number(root.getAttribute(name));
    function relations(path) {
      return Array.from(roots[path].getElementsByTagNameNS(packageRels, 'Relationship'), node => ({
        id: node.getAttribute('Id'), target: node.getAttribute('Target'), mode: node.getAttribute('TargetMode'),
      }));
    }
    const manifest = roots['ppt/presentation.xml'];
    const size = find(manifest, presentation, 'sldSz');
    const ids = Array.from(manifest.getElementsByTagNameNS(presentation, 'sldId'),
      node => node.getAttributeNS(officeRels, 'id'));
    const order = relations('ppt/_rels/presentation.xml.rels');
    const slides = slideFiles.map((path, index) => {
      const doc = roots[path];
      const body = find(doc, presentation, 'cSld');
      const image = find(doc, presentation, 'pic');
      const description = find(image, presentation, 'cNvPr');
      const blip = find(image, drawing, 'blip');
      const transform = find(image, drawing, 'xfrm');
      const offset = find(transform, drawing, 'off');
      const extent = find(transform, drawing, 'ext');
      return { name: body.getAttribute('name'), imageName: description.getAttribute('name'),
        alt: description.getAttribute('descr'), imageTarget: relations(`ppt/slides/_rels/slide${index + 1}.xml.rels`)
          .find(relation => relation.id === blip.getAttributeNS(officeRels, 'embed'))?.target,
        bounds: { x: attr(offset, 'x'), y: attr(offset, 'y'), width: attr(extent, 'cx'), height: attr(extent, 'cy') } };
    });
    const images = await Promise.all(encoded.map(async data => {
      const image = new Image();
      image.src = `data:image/jpeg;base64,${data}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      const { naturalWidth: width, naturalHeight: height } = image;
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return { width, height, color: Array.from(context.getImageData(width >> 1, height >> 1, 1, 1).data) };
    }));
    return {
      size: { width: attr(size, 'cx'), height: attr(size, 'cy') },
      order: ids.map(id => order.find(relation => relation.id === id)?.target), slides, images,
      external: Object.keys(roots).filter(path => path.endsWith('.rels')).flatMap(relations).some(({ target, mode }) =>
        mode !== null || /^[a-z][a-z\d+.-]*:|^\/\//iu.test(target)),
    };
  }, { xml, encoded, slideFiles });

  expect(deck.size).toEqual(pageSize);
  expect(deck.order).toEqual(['slides/slide1.xml', 'slides/slide2.xml']);
  expect(deck.external).toBe(false);
  for (const [index, slide] of deck.slides.entries()) {
    const expected = titleOrder[index];
    expect(slide).toMatchObject({ name: expected.text, imageName: expected.text, alt: expected.text,
      imageTarget: `../media/slide${index + 1}.jpg` });
    const { x, y, width, height } = slide.bounds;
    expect(Math.abs(2 * x + width - pageSize.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(2 * y + height - pageSize.height)).toBeLessThanOrEqual(1);
    expect(deck.images[index]).toMatchObject({ width: 2 * expected.w, height: 2 * expected.h });
    expect(width / height).toBeCloseTo(expected.w / expected.h, 4);
    deck.images[index].color.forEach((channel, i) => expect(Math.abs(channel - expected.color[i])).toBeLessThan(12));
  }
}

test('PowerPoint exports the two ordered root frames as local slides and leaves presenter notes private', async ({ page, browser, baseURL, browserName }, testInfo) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix'), registerByApi(reader, 'Sam')]);
    const frame = (text, x, w, h) => ({ id: randomUUID(), type: 'frame', text, x, y: 20, w, h });
    const first = frame('Ouverture & contexte', 0, 480, 220);
    const second = frame('Décisions <atelier> "finales"', 650, 260, 390);
    const omitted = frame('Zone omise de la présentation', 1150, 320, 250);
    const nested = { ...frame('Zone secondaire', 30, 88, 60), y: 35, frameParentId: first.id };
    const link = 'https://example.test/recette-pptx-externe';
    const row = (parent, fill, fields = {}) => ({
      id: randomUUID(), type: 'rect', frameParentId: parent.id,
      x: parent.x + parent.w / 4, y: parent.y + parent.h / 4, w: parent.w / 2, h: parent.h / 2, fill, ...fields,
    });
    const name = 'Présentation de la revue';
    const response = await page.request.post('/api/boards/import', { data: {
      name, objects: [first, omitted, second, nested, row(first, '#d12a3a', { linkUrl: link }), row(second, '#294adc')],
      presentationSequence: [second, nested, omitted, first].map(({ id }) => ({ id, omitted: id === omitted.id })),
    } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, email, 'viewer');
    const path = `/api/boards/${board.id}`;
    const notePath = `${path}/presenter-notes/${second.id}`;
    const ownerHeaders = { 'X-Canevif-Account': board.ownerId };
    const before = await page.request.get(notePath, { headers: ownerHeaders });
    expect(before.status()).toBe(200);
    const { note } = await before.json();
    const privateNote = 'AnémoneLilas, repère privé du présentateur.';
    const saved = await page.request.put(notePath, { headers: ownerHeaders,
      data: { text: privateNote, expectedVersion: note.version, frameRevision: note.frameRevision } });
    expect(saved.status()).toBe(200);
    expect((await saved.json()).note.text).toBe(privateNote);
    const { user } = await (await reader.request.get('/api/auth/me')).json();
    const readerNote = await reader.request.get(notePath, { headers: { 'X-Canevif-Account': user.id } });
    expect(readerNote.status()).toBe(200);
    expect((await readerNote.json()).note.text).toBeNull();

    await Promise.all([page, reader].map(async view => {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    const titleOrder = [{ ...second, color: [41, 74, 220, 255] }, { ...first, color: [209, 42, 58, 255] }];
    await Promise.all([page, reader].map(async view => {
      const outputPath = view === page ? testInfo.outputPath('presentation-recette.pptx') : undefined;
      await inspectDeck(view, await downloadDeck(view, name, browserName, outputPath), { titleOrder, privateNote, link });
    }));
    const snapshot = await reader.request.get(path);
    expect(snapshot.status()).toBe(200);
    expect((await snapshot.json()).revision).toBe(0);
  } finally {
    await context.close();
  }
});
