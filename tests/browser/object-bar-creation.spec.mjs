import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });

async function openBoard(page, objects) {
  await registerByApi(page, 'Camille Atelier');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Barre des objets', objects } })).json();
  await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.waitForTimeout(500);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return {
    at: (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y],
    read: async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects,
  };
}

test('a new text or sticky opens with its own bar, without a glimpse of the former one', async ({ page }) => {
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'text', text: 'Déjà là', x: -500, y: -250, w: 200, h: 50 }]);
  await page.evaluate(() => {
    window.formerBars = 0;
    new MutationObserver(changes => {
      for (const { addedNodes } of changes) for (const node of addedNodes) {
        if (node instanceof Element && (node.matches('.monapp-canvas__rich-toolbar') || node.querySelector('.monapp-canvas__rich-toolbar'))) window.formerBars += 1;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  const editor = page.getByTestId('canvas-text-editor');
  for (const [key, text, x, y] of [['t', 'Un texte', -200, -100], ['n', 'Une note', 60, 40]]) {
    await page.keyboard.press(key);
    await page.mouse.click(...at(x, y));
    await expect(editor).toBeFocused();
    await expect(button(page, 'Format du texte')).toBeVisible();
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await read()).some(object => object.text === text)).toBe(true);
    await page.keyboard.press('Escape');
  }
  expect(await page.evaluate(() => window.formerBars)).toBe(0);
});

test('closing the text editor neither blanks the object nor shifts its bar', async ({ page }) => {
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'text', text: 'Déjà là', x: -500, y: -250, w: 200, h: 50 }]);
  const editor = page.getByTestId('canvas-text-editor');
  for (const [key, text, x, y] of [['t', 'Un texte', -200, -100], ['n', 'Une note', 160, 60]]) {
    await page.keyboard.press(key);
    await page.mouse.click(...at(x, y));
    await expect(editor).toBeFocused();
    await page.keyboard.type(text);
    await expect(button(page, 'Lien du texte')).toBeVisible();
    const [left, top] = at(x, y);
    // À chaque image, jusqu’à une demi-seconde après la fermeture : la place de la barre, son bouton de lien et l’encre du texte.
    const frames = page.evaluate(({ left, top }) => new Promise(resolve => {
      const seen = new Set();
      const canvas = [...document.querySelectorAll('.monapp-canvas canvas')].find(item => item.getBoundingClientRect().width > 300);
      const box = canvas.getBoundingClientRect();
      const scale = canvas.width / box.width;
      const inked = () => {
        const { data } = canvas.getContext('2d').getImageData((left - box.left - 100) * scale, (top - box.top - 60) * scale, 260 * scale, 140 * scale);
        let dark = 0;
        for (let index = 0; index < data.length; index += 4) if (data[index] + data[index + 1] + data[index + 2] < 300 && data[index + 3] > 200) dark += 1;
        return dark > 40;
      };
      let closed;
      const step = now => {
        const editing = Boolean(document.querySelector('[data-testid="canvas-text-editor"]'));
        const bar = document.querySelector('.monapp-canvas__selection-toolbar')?.getBoundingClientRect();
        seen.add(JSON.stringify({ x: Math.round(bar?.x), w: Math.round(bar?.width), link: Boolean(document.querySelector('[aria-label="Lien du texte"]')), text: editing || inked() }));
        if (!editing) closed ??= now;
        if (closed !== undefined && now - closed > 500) resolve([...seen].map(item => JSON.parse(item)));
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }), { left, top });
    await page.keyboard.press('Control+Enter');
    const states = await frames;
    expect(states).toEqual([{ x: expect.any(Number), w: expect.any(Number), link: true, text: true }]);
    await expect.poll(async () => (await read()).some(object => object.text === text)).toBe(true);
    await page.keyboard.press('Escape');
  }
});

test('the type list stays open with fresh choices while a slow conversion ends', async ({ page }) => {
  // Une réponse du serveur retardée de 600 ms, comme sur un réseau lent.
  await page.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    server.onMessage(message => setTimeout(() => socket.send(message), 600));
  });
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'sticky', text: 'À convertir', x: -80, y: -80, w: 160, h: 160 }]);
  await page.mouse.click(...at(0, 40));
  const trigger = button(page, 'Changer de type');
  const choice = name => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }).getByRole('menuitem', { name, exact: true });
  await trigger.click();
  await choice('Ellipse').click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.press('Enter');
  await expect(choice('Paragraphe')).toBeVisible();
  await expect.poll(async () => (await read())[0].type).toBe('ellipse');
  // La forme n’a plus « Ellipse » parmi ses autres types, mais « Post-it ».
  await expect(choice('Post-it')).toBeVisible();
  await expect(choice('Ellipse')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

test('a color chosen before the screen shows an undo is applied, not refused', async ({ page }) => {
  // L’affichage peut prendre 300 ms de retard sur la réponse du serveur, comme sur une machine chargée.
  await page.addInitScript(() => {
    const native = window.requestAnimationFrame.bind(window);
    window.delay = 0;
    window.requestAnimationFrame = call => window.delay ? window.setTimeout(() => native(call), window.delay) : native(call);
  });
  const zone = { id: randomUUID(), type: 'frame', text: 'Zone', x: -180, y: -100, w: 360, h: 220, fill: '#ffffff' };
  const { at, read } = await openBoard(page, [zone]);
  const color = async () => (await read())[0].fill;
  await page.mouse.click(...at(0, 0));
  const fill = button(page, 'Couleur du fond de la zone');
  const choose = async name => {
    await fill.press('Enter');
    await button(page.getByRole('group', { name: 'Couleur du fond de la zone', exact: true }), `Appliquer la couleur ${name}`).press('Enter');
  };
  await choose('Bleu');
  await expect.poll(color).not.toBe('#ffffff');
  await expect(fill.locator('.color-chip')).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.evaluate(() => { window.delay = 300; });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(color, { intervals: [10] }).toBe('#ffffff');
  await choose('Menthe');
  await expect.poll(color).toBe('#bde9e1');
  await expect(page.getByText('L’apparence de la zone a changé.', { exact: false })).toHaveCount(0);
});

test('a zone title keeps the font of the canvas while it is edited', async ({ page }) => {
  // Une police reconnaissable prend la place de la première du canevas : le champ doit la suivre, quel que soit le poste.
  await page.addInitScript(() => {
    const face = new FontFace('Inter', 'url(/fonts/NotoSerif-VF.woff2)', { weight: '100 900' });
    document.fonts.add(face);
    window.face = face.load().then(() => true);
  });
  const { at } = await openBoard(page, [{
    id: randomUUID(), type: 'frame', text: 'HHHHHH', x: -300, y: -100, w: 600, h: 300, fontSize: 40, stroke: '#00000000', strokeWidth: 0, fill: '#ffffff',
  }]);
  expect(await page.evaluate(() => window.face)).toBe(true);
  const [x, y] = at(-292, -158);
  // Largeur de l’encre dans la bande du titre.
  const width = async () => {
    const shot = await page.screenshot({ clip: { x, y, width: 560, height: 48 } });
    return page.evaluate(async data => {
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))]));
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      const columns = [];
      for (let column = 0; column < image.width; column++) for (let row = 4; row < image.height - 4; row++) {
        if (pixels[4 * (row * image.width + column)] < 170) { columns.push(column); break; }
      }
      return columns.at(-1) - columns[0];
    }, shot.toString('base64'));
  };
  // Un clic à côté fait repeindre le canevas, la police étant chargée.
  await page.mouse.click(...at(0, 280));
  const painted = await width();
  expect(painted).toBeGreaterThan(120);
  await page.mouse.dblclick(...at(-240, -130));
  await expect(page.locator('.monapp-canvas__editor')).toBeFocused();
  await page.keyboard.press('End');
  expect(Math.abs(await width() - painted)).toBeLessThanOrEqual(2);
});

test('a mind map grows and folds from the bar of a node, and keeps the text being typed', async ({ page }) => {
  const root = { id: randomUUID(), type: 'rect', mindMapParentId: null, shape: 'rounded-rectangle', text: 'Projet central', x: -300, y: -40, w: 176, h: 56,
    fill: '#dff8f5', stroke: '#438b87', strokeWidth: 1.5 };
  const child = { ...root, id: randomUUID(), mindMapParentId: root.id, text: 'Piste', x: 0, y: -100, fill: '#ffffff' };
  const { at, read } = await openBoard(page, [root, child]);
  /** Chaque nœud avec le texte de son parent : l’import donne de nouveaux identifiants. */
  const parents = async () => {
    const objects = await read();
    return Object.fromEntries(objects.map(({ text, mindMapParentId }) => [text ?? '', objects.find(({ id }) => id === mindMapParentId)?.text ?? null]));
  };
  const editor = page.getByTestId('canvas-text-editor');

  await page.mouse.click(...at(-212, -12));
  await expect(button(page, 'Ajouter un nœud enfant')).toBeVisible();
  // Le centre d’une carte n’a pas de voisin.
  await expect(button(page, 'Ajouter un nœud voisin')).toHaveCount(0);
  // La barre du centre recouvre son voisin : la fermer d’abord.
  await page.keyboard.press('Escape');
  await expect(button(page, 'Ajouter un nœud enfant')).toHaveCount(0);

  await page.mouse.click(...at(88, -72));
  await button(page, 'Ajouter un nœud enfant').click();
  await expect(editor).toBeFocused();
  await page.keyboard.type('Détail');
  await button(page, 'Ajouter un nœud voisin').click();
  await expect(editor).toHaveValue('');
  await page.keyboard.type('Second détail');
  await page.keyboard.press('Escape');
  await expect.poll(parents).toEqual({ 'Projet central': null, Piste: 'Projet central', Détail: 'Piste', 'Second détail': 'Piste' });

  await page.keyboard.press('Escape');
  await page.mouse.click(...at(88, -72));
  await button(page, 'Masquer les nœuds enfants').click();
  await button(page, 'Afficher les nœuds enfants (2)').click();
  await expect(button(page, 'Masquer les nœuds enfants')).toBeVisible();
});

test('several plain stickies leave the text format button unmarked until a style is set', async ({ page }) => {
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -80, w: 160, h: 160, color: '#fff1a5' });
  await openBoard(page, [note('Un', -240), note('Deux', 40)]);
  await page.keyboard.press('Control+a');
  const format = button(page, 'Format du texte');
  await expect(format).toBeVisible();
  await expect(format).not.toHaveClass(/object-bar__button--set/u);
  await format.click();
  await page.getByRole('group', { name: 'Police', exact: true }).getByRole('button').nth(1).click();
  await expect(format).toHaveClass(/object-bar__button--set/u);
});
