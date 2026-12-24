import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { blankBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { areaBoard, item } from './area-board-support.mjs';
import { english, fits, french, shoot } from './languages-support.mjs';
import { createBoardByApi, registerByApi, withoutGuides } from './support.mjs';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const catalogue = JSON.parse(readFileSync(new URL('../../src/i18n/en/canvas.json', import.meta.url), 'utf8'));
/** Les phrases françaises de App.tsx, telles que l’écran les montrerait : chaque trou accepte n’importe quel texte. */
const phrases = Object.entries(catalogue).flatMap(([key, value]) => {
  const forms = key.split(' | '), translated = typeof value === 'string' ? [value] : Object.values(value);
  return forms.map(form => form.replace(/ ⟦[^⟧]*⟧$/u, '')).filter(form => !translated.includes(form));
}).map(form => `^${form.split(/\{\w+\}/u).map(part => part.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&')).join('.+')}$`).filter(source => /\p{L}{2}/u.test(source));

/** Textes et noms accessibles montrés en ce moment. */
const texts = page => page.evaluate(() => {
  const found = new Set();
  const shown = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: false });
  for (const element of document.body.querySelectorAll('*')) {
    if (!shown(element) || element.closest('[lang="fr"], script, style')) continue;
    for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'data-tooltip']) if (element.hasAttribute(name)) found.add(element.getAttribute(name));
    const own = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.data).join('');
    if (own.trim()) for (const text of [own, element.textContent]) found.add(text.trim().replace(/\s+/gu, ' '));
  }
  return [...found];
});
const pattern = new RegExp(phrases.join('|'), 'u');
// Un même mot écrit dans un fichier qui attend sa traduction reste français jusqu’à elle : l’exception tombe quand le fichier quitte la liste.
const waiting = Object.keys(JSON.parse(readFileSync(new URL('../../src/i18n/pending.json', import.meta.url), 'utf8'))).filter(name => name.startsWith('src/'))
  .map(name => readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8')).join('\n');
const late = text => [["'", "'"], ['"', '"'], ['`', '`'], ['>', '<']].some(([start, end]) => waiting.includes(start + text + end));
// Ce que « late » ne reconnaît pas : phrases à trous et libellés coupés de TableEditor.tsx (tranche B), puis un refus de server/connector-step-layout.mjs. À retirer avec leur tranche.
const later = [/^(Afficher|Monter|Descendre|Nom de|Type de|Calcul de) la (colonne|nouvelle vue)( [A-Z])?$/u, /^Sélectionner la ligne \d+$/u,
  /^(Vue enregistrée|Sens du tri|Colonne du (tri|filtre)|Grouper les lignes|Filtrer les lignes|Combiner les filtres|Colonne à modifier dans le tableau)$/u,
  /^Choisissez un connecteur attaché à deux formes distinctes\.$/u];
const seen = new Set();
async function reads(page, where) {
  const shown = await texts(page);
  for (const text of shown) seen.add(text);
  expect.soft(shown.filter(text => text !== 'Zones de recette' && pattern.test(text) && !late(text)), `${where} : textes de App.tsx restés en français`).toEqual([]);
  const others = (await french(page.locator('body'), ['Zones de recette'])).map(found => found.replace(/^[^:]+: /u, ''));
  expect.soft(others.filter(text => !late(text) && !later.some(form => form.test(text))), `${where} : français sans fichier en attente`).toEqual([]);
  await fits(page, page.locator('body'));
}

const spot = (column, row) => [-460 + column * 190, -240 + row * 170];
function everything() {
  const at = (type, text, column, row, fields = {}, w = 130, h = 110) => item(type, text, ...spot(column, row), w, h, fields);
  const line = { stroke: '#283350', strokeWidth: 6, points: [{ x: 0, y: 0 }, { x: 120, y: 80 }] };
  const root = at('rect', 'Topic', 0, 3, { mindMapParentId: null }, 130, 50);
  const objects = {
    shape: at('rect', 'Box', 0, 0), sticky: at('sticky', 'Idea', 1, 0), text: at('text', 'Words', 2, 0), image: at('image', 'Picture', 3, 0, { url: pixel }),
    card: at('card', 'Task', 4, 0), table: at('table', serializeTableText([['Stage', 'Owner'], ['Draft', 'Ana']]), 0, 1), connector: at('connector', '', 1, 1, line, 120, 80),
    pen: at('pen', '', 2, 1, line, 120, 80), document: at('document', encodeBoardDocument({ title: 'Notes', blocks: [{ id: 'one', kind: 'paragraph', text: 'Hello' }] }), 3, 1),
    code: at('code', 'const code = 1;', 4, 1), chart: at('chart', encodeBoardChart({ ...blankBoardChart(), title: 'Sales', kind: 'bar', rows: [{ label: 'A', value: 2 }] }), 0, 2),
    locked: at('sticky', 'Fixed', 1, 2, { locked: true }), area: at('frame', 'Area', 2, 2, {}, 150, 130), rotated: at('sticky', 'Turned', 4, 2, { rotation: 30, rotationActive: true }, 90, 90),
    topic: root,
  };
  return { ...objects, child: at('rect', 'Branch', 1, 3, { mindMapParentId: root.id }, 130, 50) };
}

const center = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
const first = page => page.getByRole('menu').first();
const kinds = everything(), names = Object.keys(kinds);
const open = page => areaBoard(page, { objects: Object.values(kinds) }, { x: 0, y: 32, zoom: page.viewportSize().width === 390 ? 0.375 : 1 });
/** Le menu à cet endroit, puis chacun de ses sous-menus. */
async function menus(page, board, place, name) {
  await page.mouse.click(...await board.point(place), { button: 'right' });
  await expect(first(page)).toBeVisible();
  await reads(page, `menu ${name}`);
  await shoot(page, `menu-${name}`);
  for (const entry of await first(page).locator('[aria-haspopup="menu"]:enabled').all()) {
    await entry.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menu')).toHaveCount(2);
    await reads(page, `menu ${name}, « ${await entry.getAttribute('aria-label')} »`);
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('menu')).toHaveCount(1);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}
async function objectMenus(page, chosen) {
  const board = await open(page);
  for (const name of chosen) {
    await board.select(center(kinds[name]));
    await reads(page, `barre ${name}`);
    await menus(page, board, center(kinds[name]), name);
  }
}
async function properties(page, chosen) {
  const board = await open(page);
  const panel = page.locator('.properties-panel');
  for (const name of chosen) {
    await board.select(center(kinds[name]));
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog', { name: 'Actions', exact: true }).getByRole('searchbox').fill('Object properties');
    await page.getByRole('button', { name: 'Object properties', exact: true }).click();
    await expect(panel).toBeVisible();
    await page.locator('details:visible').evaluateAll(all => { for (const details of all) details.open = true; });
    await reads(page, `propriétés ${name}`);
    await shoot(page, `proprietes-${name}`);
    await page.getByRole('button', { name: /^Close the .*panel$/u }).click();
    await expect(panel).toHaveCount(0);
  }
}

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: 'reduce', actionTimeout: 6_000 });
  test.setTimeout(60_000);
  test.beforeEach(async ({ page }) => { seen.clear(); await withoutGuides(page); await english(page); });
  test.afterEach(() => { if (process.env.MONAPP_TEXTS) console.log(`TEXTS${JSON.stringify([...seen])}`); });

  test('the menus of notes, shapes, media and tables read in English', ({ page }) => objectMenus(page, names.slice(0, 8)));

  test('the menus of drawings, blocks, areas and mind maps read in English', ({ page }) => objectMenus(page, names.slice(8)));

  test('the properties of notes, shapes, media and tables read in English', ({ page }) => properties(page, names.slice(0, 8)));

  test('the properties of drawings, blocks, areas and mind maps read in English', ({ page }) => properties(page, names.slice(8)));

  test('several objects, the empty board and the Actions window read in English', async ({ page }) => {
    const board = await open(page);
    for (const [name, chosen] of Object.entries({ pair: ['shape', 'sticky'], trio: ['shape', 'sticky', 'text'], mixed: ['shape', 'locked'] })) {
      await board.select(...chosen.map(kind => center(kinds[kind])));
      await reads(page, `barre ${name}`);
      await menus(page, board, center(kinds.shape), name);
    }
    await board.select(...['shape', 'sticky', 'text'].map(kind => center(kinds[kind])));
    await page.keyboard.press('Control+k');
    const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
    await expect(actions).toBeVisible();
    await reads(page, 'fenêtre Actions');
    await shoot(page, 'actions');
    for (const words of ['align', 'aligner', 'lock']) {
      await actions.getByRole('searchbox').fill(words);
      await reads(page, `Actions, « ${words} »`);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await menus(page, board, { x: 420, y: 290 }, 'empty');
  });
});

test('a copy left without a name is named in the language of the person', async ({ page }) => {
  await english(page);
  await registerByApi(page, 'Ana Stone');
  await createBoardByApi(page, 'Roadmap');
  await page.goto('/');
  await page.getByRole('button', { name: /^Actions .*Roadmap|Roadmap.* actions$/u }).first().click();
  await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
  const copy = page.getByRole('dialog', { name: 'Duplicate board', exact: true });
  await expect(copy.getByLabel('Board name')).toHaveValue('Roadmap (copy)');
  await copy.getByLabel('Board name').fill('');
  await copy.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(copy).toHaveCount(0);
  const { boards } = await (await page.request.get('/api/boards')).json();
  expect(boards.map(({ name }) => name).sort()).toEqual(['Roadmap', 'Roadmap (copy)']);
});
