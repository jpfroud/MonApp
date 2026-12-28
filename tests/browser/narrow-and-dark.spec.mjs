import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { acknowledgePrivateMode, openAtStartView, openBoardMenu, openFacilitation, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', actionTimeout: 10_000, reducedMotion: 'reduce' });
const canvas = page => page.getByTestId('board-canvas');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function board(page, objects = [], background) {
  await registerByApi(page, 'Anne Affichage');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Affichage', objects, ...(background && { background }) } })).json();
  if (background) {
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const { draftScope } = await (await page.request.get(`/api/boards/${id}`)).json();
    const answer = await page.request.patch(`/api/boards/${id}/appearance`, { headers: { 'X-Canevif-Account': user.id }, data: { background, draftScope } });
    expect(answer.ok(), await answer.text()).toBe(true);
  }
  await openAtStartView(page, id);
  return { id, objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects };
}
const channels = hex => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
const luminance = rgb => rgb.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
const contrast = (first, second) => { const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b); return (high + .05) / (low + .05); };
const papers = { slate: '#394453', graphite: '#282d37', night: '#171b23' };

for (const [name, paper] of Object.entries(papers)) test(`fond ${name} : trait, connecteur et contour de sélection se voient (H31, H75)`, async ({ page }) => {
  const { objects } = await board(page, [{ id: randomUUID(), type: 'rect', x: -300, y: -60, w: 160, h: 120, text: '', fill: '#ffffff' }], name);
  const box = await canvas(page).boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  await canvas(page).focus();
  await page.keyboard.press('p');
  await page.mouse.move(...at(0, 0));
  await page.mouse.down();
  await page.mouse.move(...at(80, 60), { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await objects()).length).toBe(2);
  await page.keyboard.press('Escape');
  await canvas(page).focus();
  await page.keyboard.press('Control+Alt+l');
  await expect.poll(async () => (await objects()).length).toBe(3);
  const drawn = (await objects()).filter(({ type }) => type !== 'rect');
  for (const object of drawn) expect(contrast(channels(object.stroke ?? object.color), channels(paper)), object.type).toBeGreaterThan(3);
  await page.keyboard.press('Escape');
  await page.mouse.click(...at(-220, 0));
  await expect(page.locator('.object-bar')).toBeVisible();
  // Le long du bord gauche, sur le fond : la couleur la plus éloignée du papier est celle du contour.
  await expect.poll(async () => {
    const pixels = await canvas(page).evaluate((surface, [x, y]) => {
      const ratio = surface.width / surface.getBoundingClientRect().width;
      const { data } = surface.getContext('2d').getImageData(Math.round((x - 9) * ratio), Math.round(y * ratio), Math.round(9 * ratio), 1);
      return Array.from({ length: data.length / 4 }, (_, index) => [...data.slice(index * 4, index * 4 + 3)]);
    }, [box.width / 2 - 300, box.height / 2 + 30]);
    return Math.max(...pixels.map(pixel => contrast(pixel, channels(paper))));
  }).toBeGreaterThan(3);
});

test('un document posé sur le tableau revient à la ligne (H76)', async ({ page }) => {
  const long = 'Un paragraphe assez long pour dépasser la largeur de la carte, qui doit continuer à la ligne suivante au lieu d’être coupé en pleine lettre.';
  const text = encodeBoardDocument({ title: 'Compte rendu', blocks: [{ id: randomUUID(), kind: 'paragraph', text: long }] });
  const document = { id: randomUUID(), type: 'document', x: -200, y: -150, w: 405, h: 300, text };
  const { id } = await board(page, [document]);
  await expect(canvas(page)).toBeVisible();
  const lines = await page.evaluate(async () => {
    const seen = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (value, x, ...rest) { seen.push([value, this.measureText(value).width]); return fillText.call(this, value, x, ...rest); };
    window.dispatchEvent(new Event('resize'));
    document.querySelector('[data-testid="board-canvas"]').focus();
    return seen;
  });
  const painted = page.evaluate(() => new Promise(done => {
    const seen = [];
    const { fillText } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.fillText = function (value, ...rest) { seen.push([value, this.measureText(value).width]); return fillText.call(this, value, ...rest); };
    setTimeout(() => done(seen), 900);
  }));
  await page.keyboard.press('+');
  const words = [...lines, ...await painted].filter(([value]) => long.includes(value) && value.length > 12);
  expect(words.length).toBeGreaterThan(1);
  for (const [value, width] of words) expect(width, value).toBeLessThanOrEqual(405 - 44 + 2);
  expect(id).toBeTruthy();
});

test('au plus étroit, rien ne dépasse : dessin, réactions, versions (H22, H32, H86)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await board(page, [{ id: randomUUID(), type: 'sticky', x: -80, y: -80, w: 160, h: 160, text: 'Note' }]);
  await canvas(page).focus();
  await page.keyboard.press('p');
  for (const size of [{ width: 320, height: 640 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(size);
    const bar = page.locator('.draw-bar');
    await expect(bar).toBeVisible();
    const outer = await bar.boundingBox();
    expect(outer.x >= 0 && outer.x + outer.width <= size.width).toBe(true);
    for (const one of await bar.getByRole('button').all()) {
      const box = await one.boundingBox();
      if (box) expect(box.x >= outer.x - .5 && box.x + box.width <= outer.x + outer.width + .5, await one.getAttribute('aria-label')).toBe(true);
    }
  }
  await page.setViewportSize({ width: 320, height: 640 });
  await page.keyboard.press('Escape');
  const menu = await openBoardMenu(page);
  await button(menu, 'Historique des versions').or(menu.getByRole('button', { name: /^Historique/u })).first().click();
  const history = page.getByRole('dialog', { name: 'Historique des versions', exact: true });
  const back = history.getByRole('button', { name: 'Revenir au tableau', exact: true });
  const [title, leave] = [await history.getByRole('heading', { level: 2 }).first().evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().right; }), await back.boundingBox()];
  expect(title).toBeLessThanOrEqual(leave.x + 1);
  await page.setViewportSize({ width: 320, height: 256 });
  expect(await back.evaluate(element => { const { x, y, width, height } = element.getBoundingClientRect(); return [.1, .5, .9].every(part => element.contains(document.elementFromPoint(x + width * part, y + height * .85))); })).toBe(true);
});

test('une tablette tenue droite garde l’écran d’un ordinateur, un téléphone couché le sien (K33)', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await board(page);
  const tools = page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
  for (const [width, height, side] of [[744, 1133, 'vertical'], [820, 1180, 'vertical'], [743, 1000, 'horizontal'], [800, 360, 'horizontal']]) {
    await page.setViewportSize({ width, height });
    await expect(tools, `${width} × ${height}`).toHaveAttribute('aria-orientation', side);
    const [title, undo] = await Promise.all([page.locator('.board-title button').boundingBox(), page.getByRole('button', { name: /^Annuler/u }).first().boundingBox()]);
    if (undo && title) expect(title.x + title.width, `${width} × ${height}`).toBeLessThanOrEqual(undo.x + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('terminer le mode privé sans objet ne parle pas d’objets (H54)', async ({ page }) => {
  await acknowledgePrivateMode(page.context());
  await board(page);
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  const bar = page.getByRole('region', { name: 'Mode privé en cours', exact: true });
  await button(bar, 'Terminer').click();
  const asked = page.getByRole('dialog', { name: 'Terminer le mode privé ?', exact: true });
  await expect(asked).toContainText('Vous n’avez aucun objet à montrer.');
  await expect(asked).not.toContainText('0 objet');
});

test('un tableau introuvable a un titre, et le clavier y est (H43)', async ({ page }) => {
  await registerByApi(page, 'Anne Perdue');
  await page.goto(`/?board=${randomUUID()}`);
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText(/introuvable/u);
  await expect(title).toBeFocused();
});

test('valider un mot japonais ne lance pas l’action, sous Safari (H87, émulé)', async ({ page }) => {
  await board(page);
  await canvas(page).focus();
  await page.keyboard.press('Control+/');
  const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
  const field = actions.getByRole('searchbox');
  await field.fill('commentaires');
  await field.evaluate(input => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, which: 229, bubbles: true, cancelable: true })));
  await page.waitForTimeout(200);
  await expect(actions).toBeVisible();
  await field.press('Enter');
  await expect(actions).toHaveCount(0);
});
