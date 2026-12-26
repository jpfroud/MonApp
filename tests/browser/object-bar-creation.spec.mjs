import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

// WebKit ferait passer par le service worker les requêtes que ces tests retiennent.
test.use({ serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const typeChoice = (page, name) => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }).getByRole('menuitem', { name, exact: true });

/** Retient les messages du serveur entre `hold` et `release`, comme sur un réseau lent. À appeler avant d’ouvrir la page. */
async function slowServer(page) {
  let held;
  await page.routeWebSocket(/\/live/u, socket => {
    const server = socket.connectToServer();
    server.onMessage(message => { if (held) held.push(() => socket.send(message)); else socket.send(message); });
  });
  return {
    hold: () => { held = []; },
    release: () => { const messages = held; held = undefined; for (const send of messages) send(); },
  };
}

async function openBoard(page, objects) {
  await registerByApi(page, 'Camille Atelier');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Barre des objets', objects } })).json();
  await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const frame = JSON.parse(String(payload));
      if (frame.type === 'view') views.push(frame.view);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)).toMatchObject({ x: 0, y: 0, zoom: 1 });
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
        if (node instanceof Element && (node.matches('.canevif-canvas__rich-toolbar') || node.querySelector('.canevif-canvas__rich-toolbar'))) window.formerBars += 1;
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
      const canvas = [...document.querySelectorAll('.canevif-canvas canvas')].find(item => item.getBoundingClientRect().width > 300);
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
        const bar = document.querySelector('.canevif-canvas__selection-toolbar')?.getBoundingClientRect();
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
  const server = await slowServer(page);
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'sticky', text: 'À convertir', x: -80, y: -80, w: 160, h: 160 }]);
  await page.mouse.click(...at(0, 40));
  const trigger = button(page, 'Changer de type');
  await trigger.click();
  server.hold();
  await typeChoice(page, 'Ellipse').click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(async () => (await read())[0].type).toBe('ellipse');
  await trigger.press('Enter');
  await expect(typeChoice(page, 'Ellipse')).toBeVisible();
  server.release();
  // La forme n’a plus « Ellipse » parmi ses autres types, mais « Post-it ».
  await expect(typeChoice(page, 'Post-it carré')).toBeVisible();
  await expect(typeChoice(page, 'Ellipse')).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
});

test('the other types of a shape are reached and chosen with the keyboard alone', async ({ page }) => {
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'rect', text: 'Forme', x: -120, y: -60, w: 240, h: 120 }]);
  await page.mouse.click(...at(0, 40));
  const trigger = button(page, 'Changer de type');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const sticky = typeChoice(page, 'Post-it carré'), paragraph = typeChoice(page, 'Paragraphe');
  const focused = locator => locator.evaluate(element => element === document.activeElement);
  // Les autres types précèdent les formes : on y remonte depuis la forme actuelle.
  const reach = async (locator, key = 'Shift+Tab') => {
    for (let step = 0; step < 80 && !await focused(locator); step += 1) await page.keyboard.press(key);
    await expect(locator).toBeFocused();
  };
  await reach(sticky);
  // Carré, rectangulaire, rond, puis le paragraphe.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowRight');
  await expect(paragraph).toBeFocused();
  await reach(page.getByRole('group', { name: 'Changer la forme', exact: true }).getByRole('button').last(), 'Tab');
  // Après le dernier choix, le panneau se ferme et rend le clavier à son bouton.
  await page.keyboard.press('Tab');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Enter');
  await reach(sticky);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await read())[0].type).toBe('sticky');
});

test('another type chosen before a color is confirmed waits, then converts the shape', async ({ page }) => {
  const server = await slowServer(page);
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'rect', text: 'Forme', x: -120, y: -60, w: 240, h: 120, fill: '#ffffff' }]);
  await page.mouse.click(...at(0, 40));
  server.hold();
  await button(page, 'Couleur de remplissage').press('Enter');
  await button(page.getByRole('group', { name: 'Couleur de remplissage', exact: true }), 'Appliquer la couleur Menthe').press('Enter');
  await expect.poll(async () => (await read())[0].fill).toBe('#bde9e1');
  await button(page, 'Changer de type').press('Enter');
  await typeChoice(page, 'Post-it carré').press('Enter');
  await expect(button(page, 'Changer de type')).toHaveAttribute('aria-expanded', 'false');
  server.release();
  await expect.poll(async () => (await read())[0].type).toBe('sticky');
});

test('a type chosen during another conversion is announced as not applied', async ({ page }) => {
  const { at, read } = await openBoard(page, [{ id: randomUUID(), type: 'sticky', text: 'À convertir', x: -80, y: -80, w: 160, h: 160 }]);
  let convert;
  const asked = new Promise(resolve => { convert = resolve; });
  await page.route('**/object-conversion/**', async route => { await asked; await route.continue(); });
  await page.mouse.click(...at(0, 40));
  const trigger = button(page, 'Changer de type');
  await trigger.click();
  await typeChoice(page, 'Ellipse').click();
  await trigger.press('Enter');
  await typeChoice(page, 'Paragraphe').press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  convert();
  await expect(page.getByText('Commande non appliquée', { exact: false })).toBeVisible();
  expect((await read())[0].type).toBe('ellipse');
});

/** L’affichage peut prendre 300 ms de retard sur la réponse du serveur, comme sur une machine chargée. */
async function slowDisplay(page) {
  await page.addInitScript(() => {
    const native = window.requestAnimationFrame.bind(window);
    window.delay = 0;
    window.requestAnimationFrame = call => window.delay ? window.setTimeout(() => native(call), window.delay) : native(call);
    // React programme ses rendus avec un MessageChannel.
    const { postMessage } = MessagePort.prototype;
    MessagePort.prototype.postMessage = function (...message) {
      if (window.delay) window.setTimeout(() => postMessage.apply(this, message), window.delay); else postMessage.apply(this, message);
    };
  });
  return () => page.evaluate(() => { window.delay = 300; });
}

test('a color chosen before the screen shows an undo is applied, not refused', async ({ page }) => {
  const slowDown = await slowDisplay(page);
  const zone = { id: randomUUID(), type: 'frame', text: 'Zone', x: -180, y: -100, w: 360, h: 220, fill: '#ffffff', strokeWidth: 1 };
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
  await slowDown();
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(color, { intervals: [10] }).toBe('#ffffff');
  await choose('Menthe');
  await expect.poll(color).toBe('#bde9e1');
  // Un choix de liste attend de la même façon.
  const width = async () => (await read())[0].strokeWidth;
  const chooseWidth = async name => {
    await button(page, 'Épaisseur du contour').press('Enter');
    await page.getByRole('menuitemradio', { name, exact: true }).press('Enter');
  };
  await expect(fill.locator('.color-chip')).toHaveCSS('background-color', 'rgb(189, 233, 225)');
  await chooseWidth('4 px');
  await expect.poll(width).toBe(4);
  await button(page, 'Épaisseur du contour').press('Enter');
  await expect(page.getByRole('menuitemradio', { name: '4 px', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(width, { intervals: [10] }).toBe(1);
  await chooseWidth('8 px');
  await expect.poll(width).toBe(8);
  await expect(page.getByText('L’apparence de la zone a changé.', { exact: false })).toHaveCount(0);
});

/** Deux post-it choisis, avec de quoi lire et changer leurs verrous depuis le serveur. */
async function twoSelectedNotes(page) {
  const notes = [-170, 10].map(x => ({ id: randomUUID(), type: 'sticky', text: 'Consigne', x, y: -80, w: 160, h: 160 }));
  const { at } = await openBoard(page, notes);
  const board = `/api/boards/${new URL(page.url()).searchParams.get('board')}`;
  const account = async request => ({ 'X-Canevif-Account': (await (await request.get('/api/auth/me')).json()).user.id });
  const headers = await account(page.request);
  await page.mouse.click(...at(0, 200));
  await page.keyboard.press('Control+a');
  await expect(button(page, 'Verrouiller les post-it')).toBeVisible();
  return {
    expectLocks: mode => expect.poll(() => Promise.all(notes.map(async ({ id }) =>
      (await (await page.request.get(`${board}/object-lock/${id}`, { headers })).json()).mode))).toEqual([mode, mode]),
    lockAs: async request => {
      await grantByApi(page, board.split('/').at(-1), await registerByApi({ request }, 'Édition simultanée'), 'editor');
      const { draftScope, revision } = await (await request.get(board)).json();
      expect((await request.post(`${board}/object-lock`, { headers: await account(request), data: { selection: true, requestId: randomUUID(), draftScope,
        observedRevision: revision, items: notes.map(({ id }) => ({ objectId: id, expectedLocked: false, locked: true })) } })).status()).toBe(201);
    },
  };
}

test('a lock shortcut pressed before the screen shows the former one is applied, not refused', async ({ page }) => {
  const server = await slowServer(page);
  const slowDown = await slowDisplay(page);
  const { expectLocks } = await twoSelectedNotes(page);
  server.hold();
  await page.keyboard.press('Control+Shift+l');
  await expectLocks('ordinary');
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  // Le nouvel état des notes suit la confirmation du verrou ; la touche arrive avant son affichage.
  await slowDown();
  server.release();
  await page.keyboard.press('Control+Shift+s');
  await expectLocks('facilitator');
  await expect(page.getByText('La sélection a changé.', { exact: false })).toHaveCount(0);
});

test('a lock shortcut never removes the lock another member has just put, not shown yet', async ({ page, request }) => {
  const server = await slowServer(page);
  const slowDown = await slowDisplay(page);
  const { expectLocks, lockAs } = await twoSelectedNotes(page);
  server.hold();
  await lockAs(request);
  await expectLocks('ordinary');
  await slowDown();
  server.release();
  await page.keyboard.press('Control+Shift+l');
  await expect(button(page, 'Déverrouiller les post-it')).toBeVisible();
  await page.waitForTimeout(500);
  await expectLocks('ordinary');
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
  await expect(page.locator('.canevif-canvas__editor')).toBeFocused();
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
