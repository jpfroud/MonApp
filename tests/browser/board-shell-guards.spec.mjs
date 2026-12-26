import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });

const button = (container, name) => container.getByRole('button', { name, exact: true });
const surface = page => page.getByTestId('board-canvas');

async function install(page, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Coquille du tableau', objects } });
  expect(response.status()).toBe(201);
  const { board: { id } } = await response.json();
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  return id;
}

async function open(page, id) {
  await page.goto('/?board=' + id);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
}

async function scene(page, id) {
  return (await page.request.get('/api/boards/' + id)).json();
}

async function at(page, x, y) {
  const { x: left, y: top, width, height } = await surface(page).boundingBox();
  return { x: left + width / 2 + x, y: top + height / 2 + y };
}

test('le tableau s’ouvre clavier sur le canevas, et un panneau d’outil se referme de quatre façons', async ({ page }) => {
  await registerByApi(page, 'Autrice de la coquille');
  const id = await install(page, []);
  await open(page, id);
  await expect(surface(page)).toBeFocused();
  // Aucun clic : le raccourci de l’outil agit déjà.
  await page.keyboard.press('n');
  await expect(surface(page)).toHaveCSS('cursor', 'crosshair');
  await page.keyboard.press('Escape');

  const trigger = button(page, 'Formes et connecteurs');
  const panel = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
  const search = panel.getByRole('searchbox', { name: 'Rechercher une forme', exact: true });
  await trigger.press('Enter');
  await expect(panel).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await search.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');

  await trigger.click();
  await button(panel, 'Fermer le panneau Formes et connecteurs').click();
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await expect(panel).toBeVisible();
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await expect(panel).toBeVisible();
  const free = await at(page, 240, 180);
  await page.mouse.click(free.x, free.y);
  await expect(panel).toHaveCount(0);
  expect((await scene(page, id)).objects).toEqual([]);
});

test('un membre trace depuis le panneau un connecteur attaché aux deux formes', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Propriétaire du schéma');
  const shape = (x, text) => ({ id: randomUUID(), type: 'rect', x, y: -50, w: 140, h: 100, text });
  const [from, to] = [shape(-150, 'Départ'), shape(180, 'Arrivée')];
  const id = await install(page, [from, to]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    await grantByApi(page, id, await registerByApi(member, 'Membre du schéma'), 'editor');
    await open(member, id);
    await button(member, 'Formes et connecteurs').click();
    await button(member.getByRole('group', { name: 'Formes et connecteurs', exact: true }), 'Flèche droite').click();
    const [start, end] = [await at(member, -80, 0), await at(member, 250, 0)];
    await member.mouse.move(start.x, start.y);
    await member.mouse.down();
    await member.mouse.move(end.x, end.y, { steps: 8 });
    await member.mouse.up();
    await expect.poll(async () => (await scene(page, id)).objects.find(object => object.type === 'connector'))
      .toMatchObject({ fromId: from.id, toId: to.id, lineRoute: 'straight', lineEndArrow: 'arrow' });
    await button(member, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await scene(page, id)).objects.map(object => object.id).sort()).toEqual([from.id, to.id].sort());
  } finally { await context.close(); }
});

test('pendant la saisie, un clic place le curseur là où le texte peint est visé', async ({ page }) => {
  await registerByApi(page, 'Autrice du texte');
  const text = { id: randomUUID(), type: 'text', x: -200, y: -20, w: 400, h: 36, text: 'Préparer la feuille de route', textAlign: 'left', fontSize: 24 };
  const id = await install(page, [text]);
  // Abscisse, en pixels d’écran, de chaque intervalle entre deux caractères tels que le canevas les peint.
  await page.addInitScript(label => {
    const paint = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (value, x, y, ...rest) {
      if (this.canvas.dataset.testid === 'board-canvas' && value === label) {
        const matrix = this.getTransform(), { left } = this.canvas.getBoundingClientRect();
        const width = this.measureText(value).width;
        const start = x - (this.textAlign === 'center' ? width / 2 : this.textAlign === 'right' || this.textAlign === 'end' ? width : 0);
        window.paintedStops = Array.from({ length: value.length + 1 }, (_, index) =>
          left + (matrix.a * (start + this.measureText(value.slice(0, index)).width) + matrix.e) / devicePixelRatio);
      }
      return paint.call(this, value, x, y, ...rest);
    };
  }, text.text);
  await open(page, id);
  const editor = page.getByTestId('canvas-text-editor');
  const center = await at(page, 0, -2);
  await page.mouse.click(center.x, center.y);
  await surface(page).press('Enter');
  await expect(editor).toBeFocused();
  const caret = () => editor.evaluate(({ selectionStart, selectionEnd }) => [selectionStart, selectionEnd]);
  const click = async x => {
    const point = await at(page, x, -2);
    await page.mouse.click(point.x, point.y);
    return caret();
  };
  // Le texte est peint par le canevas : ses positions, et non celles du champ transparent, font foi.
  const positions = [];
  for (const x of [-199, -120, -40, 40, 195]) {
    const [start, end] = await click(x);
    expect(end).toBe(start);
    positions.push(start);
    // Le curseur va à l’intervalle peint le plus proche du clic.
    const target = (await at(page, x, 0)).x;
    const stops = await page.evaluate(() => window.paintedStops);
    expect(stops).toHaveLength(text.text.length + 1);
    const nearest = stops.reduce((best, stop, index) => Math.abs(stop - target) < Math.abs(stops[best] - target) ? index : best, 0);
    expect(start, `clic à ${x}`).toBe(nearest);
  }
  expect(positions[0]).toBe(0);
  expect(positions.at(-1)).toBe(text.text.length);
  expect(new Set(positions).size).toBe(positions.length);
  expect([...positions].sort((one, other) => one - other)).toEqual(positions);
  await click(195);
  await page.keyboard.type(' 2027');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await scene(page, id)).objects[0].text).toBe('Préparer la feuille de route 2027');
});

test('un lien validé avant de refermer son panneau est appliqué sans reprendre le clavier', async ({ page }) => {
  await registerByApi(page, 'Autrice du lien');
  const note = { id: randomUUID(), type: 'sticky', x: -90, y: -90, w: 180, h: 180, text: 'Feuille de route' };
  const id = await install(page, [note]);
  let release;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${id}/live`, route => {
    const server = route.connectToServer();
    route.onMessage(raw => {
      if (!release && String(raw).includes('https://example.test/plan')) release = () => server.send(raw);
      else server.send(raw);
    });
  });
  await open(page, id);
  const center = await at(page, 0, 0);
  await page.mouse.click(center.x, center.y);
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  const form = page.getByRole('form', { name: 'Modifier le lien du texte', exact: true });
  await button(bar, 'Lien du texte').press('Enter');
  await form.getByRole('textbox', { name: 'Adresse du lien', exact: true }).fill('https://example.test/plan');
  await button(form, 'Appliquer').press('Enter');
  await expect.poll(() => typeof release).toBe('function');
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  const size = bar.getByRole('spinbutton', { name: 'Taille du texte de la note', exact: true });
  await size.focus();
  release();
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  // L’ouverture suivante relit le lien confirmé ; la réponse n’a ni déplacé le clavier ni rouvert le panneau.
  await expect(size).toBeFocused();
  await expect(form).toHaveCount(0);
  await button(bar, 'Lien du texte').press('Enter');
  await expect(form.getByRole('textbox', { name: 'Adresse du lien', exact: true })).toHaveValue('https://example.test/plan');
});

test('le menu d’une personne partie se ferme et ne revient pas avec elle', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Propriétaire présente');
  const id = await install(page, []);
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    await grantByApi(page, id, await registerByApi(peer, 'Camille Passage'), 'editor');
    await open(page, id);
    await open(peer, id);
    const avatar = page.locator('.board-presence').getByRole('button', { name: /^Camille Passage/u });
    await avatar.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: /Camille Passage/u });
    await expect(menu).toBeVisible();
    await peer.goto('about:blank');
    await expect(avatar).toHaveCount(0);
    await expect(menu).toHaveCount(0);
    await open(peer, id);
    await expect(avatar).toBeVisible();
    await expect(avatar).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toHaveCount(0);
  } finally { await context.close(); }
});
