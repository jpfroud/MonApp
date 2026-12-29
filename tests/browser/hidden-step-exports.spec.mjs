import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { openPdf } from './pdf-support.mjs';
import { continueAsEditor, plannedBoard } from './planned-board.mjs';
import { choosePaletteCommand, openExport, registerByApi, selectFromSearch, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', actionTimeout: 10_000 });

const secret = 'Verdict gardé', stepTitle = 'Titre gardé', link = 'https://garde.example.test/verdict';
const kept = /gardé|garde\.example/u;
const object = (type, text, x, y, w, h, fields) => ({ id: randomUUID(), type, text, x, y, w, h, ...fields });

/** Une zone masquée ; une autre zone reste visible, avec un post-it masqué dedans. */
async function hiddenBoard(page, browser) {
  await registerByApi(page, 'Lou Animation');
  const hidden = object('frame', stepTitle, -500, -200, 300, 300), open = object('frame', 'Zone ouverte', 0, -200, 400, 300);
  const inside = object('rect', secret, -460, -120, 160, 100, { frameParentId: hidden.id, linkUrl: link, fill: '#ff00aa', shape: 'rectangle' });
  const nested = object('sticky', `${secret} aussi`, 30, -120, 120, 120, { frameParentId: open.id, color: '#ff00aa' });
  const beside = object('rect', 'Voisin', 220, -120, 120, 90, { frameParentId: open.id, shape: 'rectangle' });
  const board = await plannedBoard(page, [hidden, inside, open, nested, beside], [hidden, nested]);
  for (const step of [hidden, nested]) await board.cover('hide', step);
  const email = `${randomUUID()}@example.test`;
  const context = await browser.newContext({ baseURL: new URL((await page.request.get('/')).url()).origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  expect((await context.request.post('/api/auth/register', { data: { name: 'Noa Édition', email, password: randomUUID() } })).status()).toBe(201);
  expect((await page.request.post(`${board.path}/share`, { data: { email, role: 'editor' } })).status()).toBe(200);
  const editor = await context.newPage();
  for (const view of [page, editor]) {
    await view.goto(`/?board=${board.id}`);
    await expect(view.locator('#connection-status')).toContainText('En direct');
  }
  return { editor, close: () => context.close() };
}
async function save(page, command) {
  const dialog = await openExport(page, command);
  const note = await dialog.innerText();
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: command, exact: true }).click()]);
  return { bytes: await readFile(await file.path()), note };
}
/** Vrai si l’image porte la couleur du contenu masqué. */
const shows = (page, bytes, mime) => page.evaluate(async ({ data, mime }) => {
  const image = new Image();
  image.src = `data:${mime};base64,${data}`;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }), context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
  for (let at = 0; at < pixels.length; at += 4) if (pixels[at] > 235 && pixels[at + 1] < 30 && Math.abs(pixels[at + 2] - 170) < 25) return true;
  return false;
}, { data: Buffer.from(bytes).toString('base64'), mime });
const texts = async (browser, bytes, pages) => {
  const pdf = await openPdf(browser, bytes);
  try {
    let all = '';
    for (let page = 1; page <= pages; page++) all += (await pdf.texts(page)).map(({ text }) => text).join(' ');
    return all;
  } finally { await pdf.close(); }
};
const parts = bytes => Object.entries(unzipSync(new Uint8Array(bytes)));
const written = bytes => parts(bytes).filter(([name]) => /\.(xml|rels)$/u.test(name)).map(([, body]) => strFromU8(body)).join('\n');

/** Format → commande, et ce qui dit si le contenu masqué est dans le fichier. */
const formats = {
  PNG: ['Exporter en PNG', ({ page, bytes }) => shows(page, bytes, 'image/png')],
  SVG: ['Exporter en SVG', ({ bytes }) => kept.test(bytes.toString('utf8'))],
  CSV: ['Exporter en CSV', ({ bytes }) => kept.test(bytes.toString('utf8'))],
  PDF: ['Exporter en PDF', async ({ browser, bytes }) => kept.test(await texts(browser, bytes, 1) + bytes.toString('latin1'))],
  'PDF par zone': ['Exporter les zones en PDF', async ({ browser, bytes }) => kept.test(await texts(browser, bytes, 2) + bytes.toString('latin1'))],
  PowerPoint: ['Exporter en PowerPoint', async ({ page, bytes }) => {
    for (const [name, body] of parts(bytes)) if (/media\/.*\.(png|jpe?g)$/u.test(name) && await shows(page, body, name.endsWith('png') ? 'image/png' : 'image/jpeg')) return true;
    return kept.test(written(bytes));
  }],
  'PowerPoint par zone': ['Exporter les zones en PowerPoint', async ({ page, bytes }) => {
    for (const [name, body] of parts(bytes)) if (/media\/.*\.(png|jpe?g)$/u.test(name) && await shows(page, body, name.endsWith('png') ? 'image/png' : 'image/jpeg')) return true;
    return kept.test(written(bytes));
  }],
  'PowerPoint modifiable': ['Exporter en PowerPoint modifiable', ({ bytes }) => kept.test(written(bytes))],
};
for (const [format, [command, holds]] of Object.entries(formats)) {
  test(`${format} : une étape masquée ne sort que pour qui peut la révéler`, async ({ page, browser }) => {
    const { editor, close } = await hiddenBoard(page, browser);
    try {
      const mine = await save(page, command), theirs = await save(editor, command);
      expect(await holds({ page, browser, bytes: mine.bytes }), 'qui anime obtient le contenu').toBe(true);
      expect(await holds({ page: editor, browser, bytes: theirs.bytes }), 'les autres n’ont que le rideau').toBe(false);
      expect(mine.note).toContain('ce fichier contiendra leur contenu');
      expect(theirs.note).toContain('Une étape masquée sort sous un rideau');
      if (['SVG', 'CSV'].includes(format)) expect(theirs.bytes.toString('utf8').replace(/<[^>]+>/gu, ' ')).toMatch(/Étape\s+masquée/u);
      if (format === 'PowerPoint modifiable') expect(written(theirs.bytes)).toMatch(/Étape masquée/u);
    } finally { await close(); }
  });
}

test('JSON : une étape masquée ne part que pour qui peut la révéler, et la fenêtre le dit', async ({ page, browser }) => {
  const { editor, close } = await hiddenBoard(page, browser);
  try {
    for (const [view, said, holds] of [[page, 'ce fichier contiendra leur contenu', true], [editor, /étapes? masquées? ne ser(?:a|ont) pas copiée/u, false]]) {
      await choosePaletteCommand(view, 'Exporter le tableau (JSON)');
      const dialog = view.getByRole('dialog').filter({ hasText: said });
      await expect(dialog).toBeVisible();
      const [file] = await Promise.all([view.waitForEvent('download'), dialog.getByRole('button', { name: /JSON/u }).last().click()]);
      expect(kept.test(await readFile(await file.path(), 'utf8'))).toBe(holds);
    }
  } finally { await close(); }
});

test('la table des cartes ne montre ni n’exporte une carte masquée à qui ne peut pas la révéler', async ({ page }) => {
  await registerByApi(page, 'Lou Cartes');
  const area = object('frame', stepTitle, -500, -200, 300, 300);
  const source = object('card', secret, -460, -120, 200, 120, { frameParentId: area.id, cardDescription: `${secret} en détail` });
  // Son double visible n’est pas une carte de plus, même vide.
  const board = await plannedBoard(page, [area, source, object('card', undefined, 300, -120, 200, 120, { cardMirrorOf: source.id }), object('card', 'Carte ouverte', 0, -120, 200, 120)], [area]);
  await board.cover('hide', area);
  const table = async () => {
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await page.getByRole('button', { name: 'Table des cartes', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Table des cartes', exact: true });
    await expect(dialog).toContainText('Carte ouverte');
    const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Exporter les cartes en CSV', exact: true }).click()]);
    return { shown: await dialog.innerText(), csv: await readFile(await file.path(), 'utf8') };
  };
  const mine = await table();
  expect(mine.csv).toMatch(kept);
  expect(mine.shown).toContain('ce fichier contiendra leur contenu');
  await continueAsEditor(page, board.id);
  const theirs = await table();
  expect(theirs.csv).toContain('Carte ouverte');
  expect(theirs.csv).not.toMatch(kept);
  expect(theirs.shown).not.toMatch(kept);
  expect(theirs.csv.trim().split('\r\n')).toHaveLength(2);
  await page.keyboard.press('Escape');
  await choosePaletteCommand(page, 'Vue Kanban');
  const kanban = page.getByRole('dialog', { name: 'Kanban du tableau', exact: true });
  await expect(kanban).toContainText('Carte ouverte');
  expect(await kanban.innerText()).not.toMatch(kept);
});

test('une zone choisie sort avec le rideau de l’étape qu’elle contient, en JPEG, SVG, PDF et CSV', async ({ page, browser }) => {
  const { editor, close } = await hiddenBoard(page, browser);
  try {
    await selectFromSearch(editor, 'Zone ouverte Zone');
    const properties = await showObjectProperties(editor, 'Exporter la zone');
    const save = async (scope, name) => {
      const [file] = await Promise.all([editor.waitForEvent('download'), scope.getByRole('button', { name, exact: true }).click()]);
      return readFile(await file.path());
    };
    const svg = (await save(properties, 'Exporter la zone en SVG')).toString('utf8');
    expect(svg).toContain('Voisin');
    // Un rideau étroit abrège son nom, comme toute zone son titre.
    expect(svg.replace(/<[^>]+>/gu, ' ')).toMatch(/Étape\s+mas/u);
    expect(svg).not.toMatch(kept);
    expect(await shows(editor, await save(properties, 'Exporter la zone en JPEG'), 'image/jpeg')).toBe(false);
    const pdf = await save(await openExport(editor, 'Exporter les zones sélectionnées en PDF'), 'Exporter les zones sélectionnées en PDF');
    const text = await texts(browser, pdf, 1);
    expect(text).toContain('Voisin');
    expect(text).not.toMatch(kept);
    const csv = (await save(await openExport(editor, 'Exporter la sélection en CSV'), 'Exporter la sélection en CSV')).toString('utf8');
    expect(csv).toContain('Voisin');
    expect(csv).toContain('Étape masquée');
    expect(csv).not.toMatch(kept);
  } finally { await close(); }
});
