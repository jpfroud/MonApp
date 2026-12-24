import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { english, fits, french, overdue, shoot } from './languages-support.mjs';
import { registerByApi } from './support.mjs';

// 80 × 60 points, d’une seule couleur : assez pour le recadrage.
const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAAA8CAIAAAB+RarbAAAAVklEQVR42u3PgRAAAAgEsDcKKLdYM0ig3U1gqelXIiwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLHxZBaOvPMaGOe8AAAAASUVORK5CYII=';
const box = { x: 0, y: 0, w: 260, h: 160 };
const root = randomUUID();
const samples = {
  sticky: [{ ...box, type: 'sticky', text: 'First idea', tags: ['Launch'], linkUrl: 'https://example.test/guide' }],
  text: [{ ...box, type: 'text', text: 'Plain words' }],
  shape: [{ ...box, type: 'rect', text: 'Step one' }],
  area: [{ ...box, type: 'frame', text: 'Plan', w: 420, h: 300 }],
  card: [{ ...box, type: 'card', text: 'Launch', cardStartDate: '2032-03-05', cardDueDate: '2032-03-20' }],
  image: [{ ...box, type: 'image', url: picture }],
  line: [{ ...box, type: 'line', h: 0, text: 'Route' }],
  code: [{ ...box, type: 'code', text: 'const answer = 42;' }],
  document: [{ ...box, type: 'document', h: 300, text: encodeBoardDocument({ title: 'Summary', blocks: [{ id: 'a', kind: 'heading', text: 'Goal' }, { id: 'b', kind: 'checklist', text: 'Ship', checked: true }] }) }],
  chart: [{ ...box, type: 'chart', h: 260, text: encodeBoardChart({ kind: 'bar', title: 'Sales', series: 'Units', unit: 'k', rows: [{ label: 'North', value: 3 }, { label: 'South', value: 5 }] }) }],
  table: [{ ...box, type: 'table', w: 580, h: 240, text: serializeTableText([['Project', 'Start', 'End', 'Team'], ['Alpha', '2032-03-05', '2032-03-20', 'Design'], ['Beta', '2032-03-12', '', 'Build']]) }],
  'mind map': [{ ...box, id: root, type: 'rect', shape: 'rounded-rectangle', text: 'Topic', w: 176, h: 56, mindMapParentId: null },
    { ...box, type: 'rect', shape: 'rounded-rectangle', text: 'Branch', mindMapParentId: root, x: 300, w: 176, h: 56 }],
};
const own = ['Ana Stone', 'Roadmap', 'https://example.test/guide'];

async function open(page, objects, extra = {}) {
  await registerByApi(page, 'Ana Stone');
  await english(page);
  const seeded = objects.map(object => ({ id: randomUUID(), ...object }));
  const response = await page.request.post('/api/boards/import', { data: { name: 'Roadmap', objects: seeded, ...extra } });
  expect(response.status(), await response.text()).toBe(201);
  const { board } = await response.json();
  await page.goto(`/?board=${board.id}#object=${seeded[0].id}`);
  await expect(page.locator('#connection-status')).toContainText('Live');
  return { id: board.id, seeded };
}

/** Lance une commande par la fenêtre d’actions, au clavier. */
async function command(page, name) {
  await page.getByTestId('board-canvas').focus();
  await page.keyboard.press('Control+/');
  const palette = page.getByRole('dialog', { name: 'Actions', exact: true });
  await palette.getByRole('searchbox').fill(name);
  await palette.getByRole('button', { name, exact: true }).first().click();
  await expect(palette).toHaveCount(0);
}
/** Rien en français, rien qui dépasse, à l’endroit nommé. */
async function reads(page, name) {
  const found = await french(page.locator('body'), own);
  expect.soft(overdue(found), name).toEqual([]);
  if (process.env.DISCOVER) console.log(name, JSON.stringify(found));
  await fits(page, page.locator('body'));
  await shoot(page, name.replace(/\W+/gu, '-'));
}

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

  for (const [name, objects] of Object.entries(samples)) test(`the bar of a ${name} and its panels read in English`, async ({ page }) => {
    await open(page, objects);
    const bar = page.locator('.object-bar').first();
    await expect(bar).toBeVisible();
    expect.soft(overdue(await french(bar, own)), 'barre').toEqual([]);
    await fits(page, bar);
    await shoot(page, `barre-${name}`);
    const openers = bar.locator('.object-bar__line button[aria-haspopup]:visible:enabled, .object-bar__line button[aria-expanded]:visible:enabled');
    const names = await openers.evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label') ?? button.textContent.trim()));
    expect(names.length).toBeGreaterThan(0);
    for (const opener of names) {
      await bar.getByRole('button', { name: opener, exact: true }).first().click();
      const panel = page.locator('.object-bar__panel:visible, dialog[open], [role="dialog"]:visible, [role="menu"]:visible, .image-crop-bar').first();
      await expect(panel).toBeVisible();
      expect.soft(overdue(await french(page.locator('body'), own)), `« ${opener} » ouvert`).toEqual([]);
      await fits(page, page.locator('body'));
      await shoot(page, `${name}-${opener.replace(/\W+/gu, '-')}`);
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }
    await command(page, 'Object properties');
    const side = page.getByRole('complementary', { name: 'Properties', exact: true });
    await expect(side).toBeVisible();
    await side.evaluate(root => { for (const details of root.querySelectorAll('details')) details.open = true; });
    expect.soft(overdue(await french(side, own)), 'propriétés').toEqual([]);
    await shoot(page, `proprietes-${name}`);
  });

  test('the card table, timeline and Kanban read in English', async ({ page }) => {
    const card = (text, index, rest = {}) => ({ ...box, type: 'card', text, x: index * 300, ...rest });
    await open(page, [card('Launch', 0, { cardStartDate: '2032-03-05', cardDueDate: '2032-03-20' }), card('Train', 1, { cardStatus: 'done', cardPriority: 'high' }), card('Budget', 2)]);
    for (const view of ['Card table', 'Board timeline', 'Kanban view']) {
      await command(page, view);
      const dialog = page.getByRole('dialog').first();
      await expect(dialog).toBeVisible();
      await dialog.evaluate(root => { for (const details of root.querySelectorAll('details')) details.open = true; });
      await reads(page, view);
      if (view === 'Card table') await dialog.getByRole('button', { name: /^Edit the title of Launch/u }).click();
      if (view === 'Board timeline') await dialog.getByRole('button', { name: 'Budget', exact: true }).click();
      await reads(page, `${view} edit`);
      await page.keyboard.press('Escape');
      if (await dialog.isVisible()) await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('board appearance, the accessibility check, notes in bulk and Excel import read in English', async ({ page }) => {
    const note = (text, index) => ({ ...box, w: 160, type: 'sticky', text, x: index * 200, tags: ['Launch'] });
    await open(page, [note('Client call', 0), note('Client visit', 1), { ...box, type: 'image', url: picture, y: 300 }, { ...box, type: 'frame', text: '', x: 300, y: 300 }]);
    for (const view of ['Board appearance', 'Add notes in bulk', 'Import an Excel workbook']) {
      await command(page, view);
      await expect(page.getByRole('dialog').first()).toBeVisible();
      await reads(page, view);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await command(page, 'Check accessibility');
    await page.getByRole('dialog').getByRole('button', { name: 'Check the board', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Check results', exact: true })).toBeVisible();
    await reads(page, 'Accessibility');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('grouping and summarizing notes read in English', async ({ page }) => {
    await open(page, ['Client call', 'Client visit'].map((text, index) => ({ ...box, w: 160, type: 'sticky', text, x: index * 200, tags: ['Launch'] })));
    await page.getByTestId('board-canvas').focus();
    await page.keyboard.press('Control+a');
    for (const [action, choices] of [['Group into an area', true], ['Summarize the selection', false]]) {
      await command(page, action);
      const dialog = page.getByRole('dialog').first();
      await expect(dialog).toBeVisible();
      await reads(page, action);
      if (choices) for (const way of await dialog.getByRole('radio').all()) { await way.check(); await reads(page, `${action} ${await way.getAttribute('value')}`); }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('the data of a table read in English as a grid, a Kanban and a timeline', async ({ page }) => {
    const table = { ...samples.table[0], id: randomUUID() };
    await open(page, [table], { tableFields: [{ objectId: table.id, fields: ['text', 'date', 'date', 'text'].map(kind => ({ id: randomUUID(), kind })) }] });
    await command(page, 'Object properties');
    const data = page.getByRole('region', { name: 'Table data', exact: true });
    await expect(data.getByRole('table', { name: 'Table cells', exact: true })).toBeVisible();
    for (const mode of ['Grid', 'Kanban', 'Timeline']) {
      await data.getByRole('button', { name: mode, exact: true }).click();
      await data.evaluate(root => { for (const details of root.querySelectorAll('details')) details.open = true; });
      await data.scrollIntoViewIfNeeded();
      await reads(page, `Table data ${mode}`);
    }
  });

  test('a row added to a lane of a table lands in that lane', async ({ page }) => {
    const at = (address, y) => ({ x: address * 256 + 1, y });
    const { id } = await open(page, [{ ...box, type: 'table', w: 960, h: 168, points: [at(9500, 5), at(9511, 17), at(9512, 4), at(9513, 2)],
      text: `monapp-table/1\n${JSON.stringify([['Task', 'Status', 'Who', 'Seen'], ['Plan', 'To do', '', ''], ['Ship', 'Done', '', '']])}` }]);
    await page.getByRole('tab', { name: 'Columns', exact: true }).click();
    await page.getByTestId('table-lanes').getByRole('button', { name: 'Add a row to “Done”', exact: true }).click();
    const rows = async () => JSON.parse((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].text.split('\n')[1]);
    await expect.poll(rows).toContainEqual(['New row', 'Done', '', '']);
    await reads(page, 'Table lanes');
  });

  for (const name of ['code', 'document', 'chart']) test(`the editor of a ${name} reads in English`, async ({ page }) => {
    await open(page, samples[name]);
    // Le nom de ce bouton vient de src/App.tsx, encore en français.
    await command(page, 'Object properties');
    await page.getByRole('complementary', { name: 'Properties', exact: true }).getByRole('button', { name: /^(Modifier|Edit) (le|the) /u }).first().click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
    await reads(page, `${name} editor`);
  });
});
