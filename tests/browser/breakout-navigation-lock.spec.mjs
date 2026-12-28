import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, expectBoardFocused, grantByApi, openAtStartView, openBoardSearch, openFacilitation, openWorkshopEntry, registerByApi, searchChoice, setCanvasWheelMode,
  showBoardOptionsGroup, showObjectProperties } from './support.mjs';
import { announced } from './announcement-support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const lockStatus = page => page.getByText('Navigation limitée à la zone du groupe.', { exact: true });
const canvas = page => page.getByTestId('board-canvas');
const dialog = page => page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });

function observeViews(page, boardId) {
  const views = [], sessions = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'view') views.push(message.view);
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString());
      if (message.type === 'breakout-state') sessions.push(message.session);
    });
  });
  return { views, sessions, latest: () => views.at(-1), session: () => sessions.at(-1) };
}

function axisFits(center, length, origin, size) {
  const excess = Math.max(0, (size - length) / 2);
  return Math.abs(center - (origin + size / 2)) <= excess + 0.6;
}

function viewFits(view, frame, screen) {
  return view && view.zoom > 0
    && axisFits(view.x, screen.width / view.zoom, frame.x, frame.w)
    && axisFits(view.y, screen.height / view.zoom, frame.y, frame.h);
}

async function canvasSize(page) {
  return canvas(page).evaluate(element => ({ width: element.clientWidth, height: element.clientHeight }));
}

/** Le cadrage place l’objet entre les outils, à gauche, et le volet ouvert, à droite. */
async function expectFreeCenter(page, wire, frame) {
  const shift = await canvas(page).evaluate(element => {
    const surface = element.getBoundingClientRect();
    const tools = document.querySelector('.board-toolbar').getBoundingClientRect();
    const panel = document.querySelector('#board-app .side-panel').getBoundingClientRect();
    return (Math.ceil(tools.right - surface.left) - Math.ceil(surface.right - panel.left)) / 2;
  });
  await expect.poll(() => {
    const view = wire.latest();
    return view && view.x + shift / view.zoom;
  }).toBeCloseTo(frame.x + frame.w / 2, 1);
}

async function lockedMove(page, wire, frame, action, changed) {
  const from = wire.views.length;
  await action();
  await expect.poll(() => wire.views.slice(from).some(changed)).toBe(true);
  const size = await canvasSize(page);
  const views = wire.views.slice(from);
  expect(views.length).toBeGreaterThan(0);
  for (const view of views) expect(viewFits(view, frame, size), `view ${JSON.stringify(view)} in ${frame.text}`).toBe(true);
  return views.at(-1);
}

async function centerOfCanvas(page) {
  const bounds = await canvas(page).boundingBox();
  expect(bounds).toBeTruthy();
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function openFromOutline(page, frame) {
  const plan = await openBoardSearch(page);
  await plan.getByRole('button', { name: `${frame.text} Zone`, exact: true }).click();
  const properties = await showObjectProperties(page);
  await expect(properties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(frame.text);
}

function separatedFrames() {
  return [
    { id: randomUUID(), type: 'frame', x: 4_000, y: 1_800, w: 1500, h: 1100, text: 'Idées du matin' },
    { id: randomUUID(), type: 'frame', x: 22_000, y: 6_000, w: 1850, h: 1000, text: 'Décisions du soir' },
  ];
}

async function startLockedGroups(page, editorName, frames) {
  await openFacilitation(page, 'Groupes d’atelier');
  const host = dialog(page);
  for (const frame of frames) await host.getByRole('checkbox', { name: frame.text, exact: true }).check();
  const lock = host.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true });
  await expect(lock).not.toBeChecked();
  await lock.check();
  await host.getByRole('combobox', { name: `Groupe de ${editorName}`, exact: true }).selectOption(frames[0].id);
  await button(host, 'Démarrer les groupes').click();
  return host;
}

test('bulk sticky notes and their redo stay attached to the assigned locked workshop frame', async ({ page, browser, baseURL }) => {
  test.setTimeout(75_000);
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const editorName = 'Lina Notes';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Animation'), registerByApi(editor, editorName)]);
    const frames = separatedFrames();
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Notes du groupe', objects: frames } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([page, editor].map(async participant => {
      await participant.goto(`/?board=${board.id}`);
      await expect(participant.locator('#connection-status')).toContainText('En direct');
    }));
    const host = await startLockedGroups(page, editorName, frames);
    await expect(lockStatus(editor)).toBeVisible();

    await button(editor, 'Post-it (N)').press('Enter');
    await button(editor, 'Ajouter des post-it en série').press('Enter');
    const batch = editor.getByRole('dialog', { name: 'Ajouter des post-it en série', exact: true });
    await batch.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill('Préparer\nPartager');
    await button(batch, 'Créer les post-it').click();
    await expect(batch).toHaveCount(0);

    async function notes() {
      const response = await page.request.get(`/api/boards/${board.id}`);
      expect(response.status()).toBe(200);
      return (await response.json()).objects.filter(object => object.type === 'sticky');
    }
    const assigned = frames[0];
    function inside(note) {
      return note.frameParentId === assigned.id && note.x >= assigned.x && note.y >= assigned.y &&
        note.x + note.w <= assigned.x + assigned.w && note.y + note.h <= assigned.y + assigned.h;
    }
    const created = await notes();
    expect(created.map(note => note.text)).toEqual(['Préparer', 'Partager']);
    expect(created.every(inside)).toBe(true);
    await button(editor, 'Annuler (Ctrl+Z)').click();
    await expect.poll(notes).toHaveLength(0);
    await button(editor, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(notes).toHaveLength(2);
    const redone = await notes();
    expect(redone.every(inside)).toBe(true);
    expect(redone.map(note => note.id).every(id => !created.some(note => note.id === id))).toBe(true);
    await expect(lockStatus(editor)).toBeVisible();
    await button(host, 'Terminer les groupes').click();
  } finally { await context.close(); }
});

test('locked breakout navigation clamps the editor viewport until leaving and does not constrain the reader', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce' })));
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, readerEmail] = await Promise.all([
      registerByApi(page, 'Nora Animation'), registerByApi(editor, 'Lina Édition'), registerByApi(reader, 'Sacha Lecture'),
    ]);
    const [first, second] = separatedFrames();
    const otherType = { id: randomUUID(), type: 'sticky', text: 'Note de l’autre groupe', frameParentId: second.id,
      x: second.x + 120, y: second.y + 120, w: 150, h: 100 };
    const created = await page.request.post('/api/boards/import', { data: {
      name: 'Atelier à navigation limitée', objects: [first, second, otherType],
    } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const relative = `/?board=${board.id}`;
    const wire = observeViews(editor, board.id);
    const readerWire = observeViews(reader, board.id);
    await Promise.all([
      grantByApi(page, board.id, editorEmail, 'editor'), grantByApi(page, board.id, readerEmail, 'viewer'),
    ]);
    await Promise.all([page, editor, reader].map(async view => {
      await view.goto(relative);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    await setCanvasWheelMode(editor, 'trackpad');
    const host = await startLockedGroups(page, 'Lina Édition', [first, second]);
    await expect(lockStatus(editor)).toBeVisible();
    await expect.poll(() => wire.session()?.frameId).toBe(first.id);
    expect(wire.session().lockNavigation).toBe(true);
    const initialScreen = await canvasSize(editor);
    await expect.poll(() => viewFits(wire.latest(), first, initialScreen)).toBe(true);
    const fitZoom = wire.latest().zoom;

    await expect(lockStatus(reader)).toHaveCount(0);
    await expect(button(reader, 'Animer')).toHaveCount(0);
    const workshop = await showBoardOptionsGroup(reader, 'Atelier');
    await expect(button(workshop, 'Activités')).toBeVisible();
    await expect(button(workshop, 'Groupes d’atelier')).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await reader.keyboard.press('Escape');
    await expect(workshop).toHaveCount(0);
    await openFromOutline(reader, second);
    await expectFreeCenter(reader, readerWire, second);
    expect(readerWire.sessions).toEqual([]);

    const plan = await openBoardSearch(editor);
    const assigned = plan.getByRole('button', { name: first.text + ' Zone', exact: true });
    const outside = plan.getByRole('button', { name: second.text + ' Zone', exact: true });
    await canvas(editor).press('Alt+End');
    await expect(assigned).toHaveClass('is-selected');
    await expect(outside).not.toHaveClass('is-selected');
    await canvas(editor).press('Alt+ArrowRight');
    await expect(assigned).toHaveClass('is-selected');
    await canvas(editor).press('Alt+ArrowDown');
    await expect(assigned).toHaveClass('is-selected');
    await canvas(editor).press('Alt+KeyD');
    await expect(editor.getByTestId('canvas-object-announcement')).toHaveText(announced('Zone', first.text));
    await expect(canvas(editor)).toBeFocused();
    expect(viewFits(wire.latest(), first, initialScreen)).toBe(true);
    // La première fois, Échap rend tous les types au parcours ; la seconde, il désélectionne.
    await canvas(editor).press('Escape');
    await expect(assigned).toHaveClass('is-selected');
    await canvas(editor).press('Escape');
    await expect(assigned).not.toHaveClass('is-selected');
    const point = await centerOfCanvas(editor);
    const zoomed = await lockedMove(editor, wire, first, async () => {
      await editor.mouse.move(point.x, point.y);
      await editor.keyboard.down('Control');
      try { for (let notch = 0; notch < 9; notch++) await editor.mouse.wheel(0, -100); }
      finally { await editor.keyboard.up('Control'); }
    }, view => view.zoom > fitZoom * 5.3);
    const keyboardView = await lockedMove(editor, wire, first, () => canvas(editor).press('Shift+ArrowRight'), view => view.x > zoomed.x + 30);
    expect(keyboardView.zoom).toBe(zoomed.zoom);
    const edge = await lockedMove(editor, wire, first, () => editor.mouse.wheel(5200, 4800), view => view.x > keyboardView.x + 30 && view.x > zoomed.x + 100);
    expect(edge.x + initialScreen.width / (2 * edge.zoom)).toBeCloseTo(first.x + first.w, 1);
    expect(edge.y + initialScreen.height / (2 * edge.zoom)).toBeCloseTo(first.y + first.h, 1);
    await button(editor, 'Déplacer la vue (H)').click();
    await lockedMove(editor, wire, first, async () => {
      await editor.mouse.move(point.x, point.y);
      await editor.mouse.down();
      await editor.mouse.move(point.x + 150, point.y + 105, { steps: 6 });
      await editor.mouse.up();
    }, view => view.x < edge.x - 30 && view.y < edge.y - 20);

    await lockedMove(editor, wire, first, () => openFromOutline(editor, second), view => view.zoom < zoomed.zoom / 2);
    await canvas(editor).press('Alt+KeyD');
    await expect(editor.getByTestId('canvas-object-announcement')).toHaveText('Aucun objet accessible sélectionné.');
    await lockedMove(editor, wire, first, async () => {
      await editor.getByRole('button', { name: /^Niveau de zoom/u }).click();
      await editor.getByRole('menuitemradio', { name: '100 % · Taille réelle', exact: true }).click();
    }, view => view.zoom === 1);
    await lockedMove(editor, wire, first, () => button(editor, 'Augmenter le zoom').click(), view => view.zoom > 1);
    await lockedMove(editor, wire, first, () => button(editor, 'Réduire le zoom').click(), view => Math.abs(view.zoom - 1) < 0.001);
    await lockedMove(editor, wire, first, () => button(editor, 'Tout afficher (0)').click(), view => Math.abs(view.zoom - fitZoom) < 0.005);
    await lockedMove(editor, wire, first, () => button(editor, 'Augmenter le zoom').click(), view => view.zoom > fitZoom);
    await lockedMove(editor, wire, first, async () => {
      await editor.getByRole('button', { name: /^Niveau de zoom/u }).click();
      await editor.getByRole('menuitemradio', { name: '25 %', exact: true }).click();
    }, view => Math.abs(view.zoom - fitZoom) < 0.005);
    await expect(editor.getByRole('button', { name: /^Niveau de zoom/u })).toHaveText(Math.round(fitZoom * 100) + '%');
    const resized = await lockedMove(editor, wire, first, () => editor.setViewportSize({ width: 1480, height: 920 }), view => view.zoom > fitZoom + 0.1);
    expect(resized.zoom).toBeGreaterThan(fitZoom);

    await openWorkshopEntry(editor, 'Groupes d’atelier');
    await button(dialog(editor), `Rejoindre ${second.text}`).click();
    await expect(dialog(editor)).toHaveCount(0);
    await expect.poll(() => wire.session()?.frameId).toBe(second.id);
    const largerScreen = await canvasSize(editor);
    await expect.poll(() => viewFits(wire.latest(), second, largerScreen)).toBe(true);
    await button(editor, 'Quitter mon groupe').click();
    await expect(lockStatus(editor)).toHaveCount(0);
    await expect.poll(() => wire.session()?.frameId).toBeNull();
    await openFromOutline(editor, first);
    await expectFreeCenter(editor, wire, first);
    expect(viewFits(wire.latest(), second, largerScreen)).toBe(false);

    await openWorkshopEntry(editor, 'Groupes d’atelier');
    await button(dialog(editor), `Rejoindre ${second.text}`).click();
    await expect(lockStatus(editor)).toBeVisible();
    await expect.poll(() => viewFits(wire.latest(), second, largerScreen)).toBe(true);
    await button(host, 'Terminer les groupes').click();
    await expect(lockStatus(editor)).toHaveCount(0);
    await expect.poll(wire.session).toBeNull();
    await openFromOutline(editor, first);
    await expectFreeCenter(editor, wire, first);
    expect(readerWire.sessions).toEqual([]);
    const snapshot = await (await reader.request.get(`/api/boards/${board.id}`)).json();
    expect(snapshot.revision).toBe(0);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('un texte en cours de frappe revient à son auteur quand son groupe commence', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const [, member] = await Promise.all([registerByApi(page, 'Nora Animation'), registerByApi(editor, 'Lina Édition')]);
    const frames = separatedFrames();
    const idea = { id: randomUUID(), type: 'sticky', text: 'Idée', x: -75, y: -75, w: 150, h: 150 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Texte et groupes', objects: [...frames, idea] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, member, 'editor');
    await openAtStartView(page, board.id);
    await openAtStartView(editor, board.id, undefined, page);
    const { x, y, width, height } = await canvas(editor).boundingBox();
    await editor.mouse.dblclick(x + width / 2, y + height / 2);
    await expect(editor.locator('.canevif-canvas__editor')).toBeFocused();
    await editor.keyboard.press('ControlOrMeta+a');
    await editor.keyboard.type('Une idée à garder');
    await startLockedGroups(page, 'Lina Édition', frames);
    await expect(lockStatus(editor)).toBeVisible();
    const returned = editor.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue('Une idée à garder');
    const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    expect(objects.find(({ id }) => id === idea.id).text).toBe('Idée');
  } finally { await context.close(); }
});

test('compact Plan keeps the assigned camera scope when a result lies outside it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const editorName = 'Lina Recherche';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Animation'), registerByApi(editor, editorName)]);
    const frames = separatedFrames();
    const [assigned, outside] = frames;
    const inside = { id: randomUUID(), type: 'sticky', text: 'Repère du groupe', frameParentId: assigned.id,
      x: assigned.x + 250, y: assigned.y + 250, w: 200, h: 130 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Recherche dans la zone du groupe', objects: [...frames, inside] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const wire = observeViews(editor, board.id);
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([page, editor].map(async view => {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    await startLockedGroups(page, editorName, frames);
    await expect(lockStatus(editor)).toBeVisible();
    const screen = await canvasSize(editor);
    await expect.poll(() => viewFits(wire.latest(), assigned, screen)).toBe(true);

    await openBoardSearch(editor);
    const plan = editor.getByRole('complementary', { name: 'Rechercher', exact: true });
    const search = plan.getByRole('searchbox', { name: 'Rechercher un objet' });
    await search.fill('zone');
    await expect(button(plan, 'Tout sélectionner')).toBeDisabled();
    await expect(plan.getByRole('navigation', { name: 'Résultats de recherche' })).toHaveCount(0);
    await search.clear();
    const outgoing = wire.views.length;
    await button(plan, `Afficher ${outside.text} sur le canevas`).click();
    await expect(plan).toBeVisible();
    await expect(editor.getByText('Cet objet est en dehors de la zone de votre groupe.', { exact: true })).toBeVisible();

    await button(plan, `Afficher ${inside.text} sur le canevas`).click();
    await expect(plan).toHaveCount(0);
    await expectBoardFocused(editor);
    await expect(lockStatus(editor)).toBeVisible();
    await expect.poll(() => wire.views.length).toBeGreaterThan(outgoing);
    await expect.poll(() => wire.latest()?.x).toBeCloseTo(inside.x + inside.w / 2, 1);
    expect(wire.views.slice(outgoing).every(view => viewFits(view, assigned, screen))).toBe(true);
    const snapshot = await (await editor.request.get(`/api/boards/${board.id}`)).json();
    expect(snapshot.revision).toBe(0);
  } finally { await context.close(); }
});

test('a group held in its area finds, counts and rewrites nothing outside it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'fr-FR' });
  try {
    const editor = await context.newPage();
    const editorName = 'Lina Remplacement';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Animation'), registerByApi(editor, editorName)]);
    const frames = separatedFrames();
    const [assigned, outside] = frames;
    const note = (area, text, dx, fields) => ({ id: randomUUID(), type: 'sticky', text, frameParentId: area.id, x: area.x + dx, y: area.y + 250, w: 200, h: 130, ...fields });
    const inside = [note(assigned, 'Carte du groupe', 250), note(assigned, 'Carte du groupe, suite', 600)];
    const other = note(outside, 'Carte du groupe', 250, { fill: '#cbdcfa' });
    const alone = { ...inside[0], id: randomUUID(), frameParentId: undefined, x: 10_000 };
    // Enregistrée au départ de la zone, cette liaison est surtout dessinée dehors.
    const link = { id: randomUUID(), type: 'connector', text: 'Carte du groupe', fromId: inside[0].id, toId: other.id, x: inside[0].x, y: inside[0].y, w: 0, h: 0 };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Remplacer dans la zone du groupe', objects: [...frames, ...inside, other, alone, link] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([page, editor].map(async view => {
      await view.goto(`/?board=${board.id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    const host = await startLockedGroups(page, editorName, frames);
    await expect(lockStatus(editor)).toBeVisible();

    const plan = await openBoardSearch(editor);
    const search = plan.getByRole('searchbox', { name: 'Rechercher un objet' });
    const rows = plan.locator('.outline-list li');
    const [notes, links] = ['Post-it', 'Lignes et connecteurs'].map(name => searchChoice(plan, 'Type', name));
    const blue = searchChoice(plan, 'Couleur', 'Bleu');
    // La liste sans recherche reste entière ; les nombres ne disent que ce que le groupe peut atteindre.
    await expect(plan.getByText('7 éléments', { exact: true })).toBeVisible();
    await expect(rows).toHaveCount(7);
    await expect(notes).toHaveAccessibleName('Post-it, 2 objets');
    await expect(searchChoice(plan, 'Type', 'Zones')).toHaveAccessibleName('Zones, 1 objet');
    await expect(links).toHaveCount(0);
    await expect(blue).toHaveCount(0);
    await search.fill('carte du groupe');
    await expect(plan.getByText('2 résultats', { exact: true })).toBeVisible();
    await expect(rows).toHaveCount(2);

    const texts = async () => {
      const { objects } = await (await editor.request.get(`/api/boards/${board.id}`)).json();
      return Object.fromEntries(objects.map(({ id, text }) => [id, text]));
    };
    const untouched = Object.fromEntries([...frames, other, alone, link].map(({ id, text }) => [id, text]));
    await button(plan, 'Remplacer du texte').click();
    await plan.getByRole('textbox', { name: 'Remplacer par', exact: true }).fill('Fiche');
    await search.fill('carte');
    const place = plan.locator('.search-results');
    const replace = button(plan.getByRole('form', { name: 'Remplacer', exact: true }), 'Remplacer');
    await replace.click();
    await expect(place).toContainText('Résultat 1 sur 2');
    await replace.click();
    await expect(place).toContainText('Résultat 1 sur 1');
    await expect.poll(texts).toEqual({ ...untouched, [inside[0].id]: 'Fiche du groupe', [inside[1].id]: inside[1].text });
    await button(plan, 'Tout remplacer').click();
    await expect(place).toContainText('Aucun objet correspondant.');
    await expect.poll(texts).toEqual({ ...untouched, [inside[0].id]: 'Fiche du groupe', [inside[1].id]: 'Fiche du groupe, suite' });

    // Une fois le groupe libéré, la même recherche porte sur tout le tableau.
    await button(host, 'Terminer les groupes').click();
    await expect(lockStatus(editor)).toHaveCount(0);
    await expect(place).toContainText('3 résultats');
    await expect(notes).toHaveAccessibleName('Post-it, 4 objets');
    await expect(links).toHaveAccessibleName('Lignes et connecteurs, 1 objet');
    await expect(blue).toHaveAccessibleName('Bleu, 1 objet');
  } finally { await context.close(); }
});

test('two real touches keep a locked anchor and single-touch editing resumes after recentering', async ({ page, browser, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Native multi-touch is injected via the Chromium DevTools Protocol.');
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', hasTouch: true });
  try {
    const editor = await context.newPage();
    const editorName = 'Lina Tactile';
    const [, email] = await Promise.all([registerByApi(page, 'Nora Animation'), registerByApi(editor, editorName)]);
    const frames = separatedFrames();
    const [frame] = frames;
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Atelier tactile', objects: frames },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const relative = `/?board=${board.id}`;
    const snapshot = async () => (await (await editor.request.get(`/api/boards/${board.id}`)).json());
    const wire = observeViews(editor, board.id);
    await grantByApi(page, board.id, email, 'editor');
    await Promise.all([page, editor].map(async view => {
      await view.goto(relative);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    await startLockedGroups(page, editorName, frames);
    await expect(lockStatus(editor)).toBeVisible();
    const screen = await canvasSize(editor);
    await expect.poll(() => viewFits(wire.latest(), frame, screen)).toBe(true);
    const before = wire.latest();
    const viewportScale = await editor.evaluate(() => visualViewport.scale);
    const center = await centerOfCanvas(editor);
    const middle = { x: Math.round(center.x), y: Math.round(center.y) - 40 };
    const touches = (span, dx = 0, dy = 0) => [
      { id: 1, x: middle.x + dx - span / 2, y: middle.y + dy },
      { id: 2, x: middle.x + dx + span / 2, y: middle.y + dy },
    ];
    const cdp = await context.newCDPSession(editor);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    const touch = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    const pinched = await lockedMove(editor, wire, frame, async () => {
      await touch('touchStart', touches(100));
      await touch('touchMove', touches(250, 45, 16));
      await touch('touchEnd');
    }, view => Math.abs(view.zoom - before.zoom * 2.5) < 0.005);
    const anchor = { x: before.x + (middle.x - center.x) / before.zoom, y: before.y + (middle.y - center.y) / before.zoom };
    expect(pinched.x + (middle.x + 45 - center.x) / pinched.zoom).toBeCloseTo(anchor.x, 0);
    expect(pinched.y + (middle.y + 16 - center.y) / pinched.zoom).toBeCloseTo(anchor.y, 0);
    expect(await editor.evaluate(() => visualViewport.scale)).toBe(viewportScale);

    await lockedMove(editor, wire, frame, () => button(editor, 'Tout afficher (0)').click(), view => Math.abs(view.zoom - before.zoom) < 0.005);
    expect((await snapshot()).revision).toBe(0);
    await armTool(editor, 'r');
    await touch('touchStart', [{ id: 1, x: middle.x, y: middle.y }]);
    await touch('touchEnd');
    await expect.poll(async () => (await snapshot()).revision).toBe(1);
    const rectangle = (await snapshot()).objects.find(object => object.type === 'rect');
    expect(rectangle.x).toBeGreaterThan(frame.x);
    expect(rectangle.x + rectangle.w).toBeLessThan(frame.x + frame.w);
    expect(rectangle.y).toBeGreaterThan(frame.y);
    expect(rectangle.y + rectangle.h).toBeLessThan(frame.y + frame.h);
    await expect(lockStatus(editor)).toBeVisible();
  } finally {
    await context.close();
  }
});
