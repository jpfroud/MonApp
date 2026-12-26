import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { droppedCommand, openAtStartView, redoReady, registerByApi, undoReady } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const red = '#d9413b';
const blue = '#2f66e8';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const field = (where, name) => where.getByRole('textbox', { name, exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');
const colourRefused = page => page.getByText('Action abandonnée : ce serveur ne gère pas les couleurs des étiquettes.', { exact: true });
const note = (text, x, tags) => ({ id: randomUUID(), type: 'sticky', text, x, y: -75, w: 150, h: 150, ...(tags && { tags }) });

/**
 * Lien entre la page et le serveur : il peut perdre ce que la page envoie, perdre ou retenir les réponses, se couper,
 * et se comporter comme la version d’avant les couleurs, qui ignore la liste des étiquettes et ne l’annonce pas.
 */
async function relay(page) {
  const late = [];
  const link = { writes: [], losesWrites: false, replies: 'direct', older: false, cut: undefined, release() {
    link.replies = 'direct';
    late.splice(0).forEach(deliver => deliver());
  } };
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    link.cut = async () => {
      await socket.close({ code: 4001, reason: 'Lien de recette interrompu' });
      await server.close();
    };
    socket.onMessage(wire => {
      const message = JSON.parse(String(wire));
      const operations = message.operations ?? (message.op ? [message.op] : []);
      if (operations.length) link.writes.push(operations.map(({ id }) => id));
      if (operations.length && link.losesWrites) return;
      if (link.older) for (const operation of operations) delete operation.boardTags;
      server.send(JSON.stringify(message));
    });
    server.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (link.older) {
        if (message.type === 'board-tags') return;
        delete message.boardTags;
      }
      const deliver = () => socket.send(JSON.stringify(message));
      if (link.replies === 'direct') deliver();
      else if (link.replies === 'held') late.push(deliver);
    });
  });
  return link;
}

async function fixture(page, objects, stickyTags) {
  await registerByApi(page, 'Camille');
  const response = await page.request.post('/api/boards/import', { data: { name: 'Couleurs et réseau', objects, ...(stickyTags && { stickyTags }) } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const link = await relay(page);
  await openAtStartView(page, board.id);
  await live(page);
  return { board, link, scene: async () => {
    const { objects, boardTags } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return { notes: Object.fromEntries(objects.map(object => [object.text, object.tags ?? []])), tags: boardTags.tags };
  } };
}

async function select(page, ...notes) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  for (const [index, { x, y, w, h }] of notes.entries()) {
    await page.mouse.click(box.x + box.width / 2 + x + w / 2, box.y + box.height / 2 + y + h / 2);
    if (index === 0 && notes.length > 1) await page.keyboard.down('Shift');
  }
  if (notes.length > 1) await page.keyboard.up('Shift');
  await button(page, notes.length > 1 ? 'Étiquettes de la sélection' : 'Étiquettes du post-it').click();
}

async function pickColor(page, name) {
  await page.getByRole('button', { name: /^Couleur de l’étiquette/u }).click();
  await button(page.getByRole('group', { name: 'Palette', exact: true }), `Appliquer la couleur ${name}`).click();
}

async function create(page, label, color) {
  if (color) await pickColor(page, color);
  await field(page, 'Nouvelle étiquette').fill(label);
  await field(page, 'Nouvelle étiquette').press('Enter');
  // Le champ se vide sans attendre la réponse : le nom suivant se tape aussitôt.
  await expect(field(page, 'Nouvelle étiquette')).toHaveValue('');
  await expect(button(page, label)).toHaveAttribute('aria-pressed', 'true');
}

test('sans connexion, les étiquettes attendent dans le brouillon, couleur comprise', async ({ page }) => {
  const first = note('Un', -300);
  const { link, scene } = await fixture(page, [first]);
  await select(page, first);
  link.losesWrites = true;
  await create(page, 'Urgent', 'Rouge');
  await create(page, 'Client');
  // Un envoi ne part qu’une fois son brouillon écrit.
  await expect.poll(() => link.writes.length).toBe(2);
  expect(await scene()).toEqual({ notes: { Un: [] }, tags: [] });

  link.losesWrites = false;
  await page.reload();
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent', 'Client'] }, tags: [{ label: 'Urgent', color: red }, { label: 'Client' }] });
  await live(page);
  await select(page, first);
  await expect(button(page, 'Urgent').locator('.tag-chip')).toHaveCSS('background-color', 'rgb(217, 65, 59)');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('sur un serveur revenu à la version précédente, les noms passent et seule une couleur nouvelle est refusée', async ({ page }) => {
  const first = note('Un', -300);
  const { link, scene } = await fixture(page, [first]);
  const listed = [{ label: 'Urgent', color: red }];
  await select(page, first);
  // Enregistrée, mais la réponse se perd et le serveur redémarre dans la version précédente.
  link.replies = 'lost';
  await create(page, 'Urgent', 'Rouge');
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent'] }, tags: listed });
  link.replies = 'direct';
  link.older = true;
  await link.cut();
  await expect.poll(() => link.writes.length).toBe(2);
  expect(link.writes[1]).toEqual(link.writes[0]);
  await live(page);
  await expect(colourRefused(page)).toHaveCount(0);

  // Ce qui a été posé avant s’annule ; le reposer avec sa couleur est impossible, et le dit.
  await undoReady(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(scene).toEqual({ notes: { Un: [] }, tags: listed });
  await redoReady(page);
  await page.keyboard.press('Control+Shift+z');
  await expect(colourRefused(page).first()).toBeVisible();
  expect(link.writes).toHaveLength(3);

  // Un nom seul s’enregistre comme avant les couleurs.
  await select(page, first);
  await expect(page.getByRole('button', { name: /^Couleur de l’étiquette/u })).toHaveCount(0);
  await create(page, 'Client');
  await expect.poll(scene).toEqual({ notes: { Un: ['Client'] }, tags: listed });
});

for (const [late, when] of [[false, ''], [true, ', même si le dessin tarde']]) {
  test(`un refus rend le nom saisi avec sa couleur, et Entrée le renvoie${when}`, async ({ page, baseURL }) => {
    const first = note('Un', -300);
    const { board, link, scene } = await fixture(page, [first]);
    const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
    const peer = connectBoard(baseURL, board.id, `canevif_session=${session.value}`);
    try {
      await peer.open;
      const { draftScope } = await peer.next(message => message.type === 'snapshot');
      await select(page, first);
      link.replies = 'held';
      const op = { id: randomUUID(), kind: 'update', objectId: first.id, patch: { tags: ['Client'] }, expectedTags: [] };
      peer.send({ type: 'op', op, draftScope });
      expect(await peer.next(event => event.op?.id === op.id || event.opId === op.id)).toMatchObject({ type: 'op' });
      await create(page, 'Urgent', 'Rouge');
      await expect.poll(() => link.writes.length).toBe(1);
      if (late) await page.evaluate(() => {
        const schedule = window.requestAnimationFrame.bind(window);
        const held = [];
        window.requestAnimationFrame = callback => held.push(callback);
        window.releaseFrames = () => {
          window.requestAnimationFrame = schedule;
          held.forEach(callback => schedule(callback));
        };
      });
      link.release();
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(field(page, 'Nouvelle étiquette')).toHaveValue('Urgent');
      await expect(button(page, 'Créer « Urgent »')).toBeVisible();
      await field(page, 'Nouvelle étiquette').press('Enter');
      await expect.poll(scene).toEqual({ notes: { Un: ['Client', 'Urgent'] }, tags: [{ label: 'Urgent', color: red }] });
      if (late) await page.evaluate(() => window.releaseFrames());
      await expect(button(page, 'Urgent')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('alert')).toHaveCount(0);
    } finally { await peer.close(); }
  });
}

for (const [closing, name] of [[false, 'ne perd aucun clic'], [true, 'ne perd aucun clic, même panneau fermé']]) {
  test(`étiqueter vite plusieurs post-it sur un réseau lent ${name}`, async ({ page }) => {
    const notes = [note('Un', -400), note('Deux', -200)];
    const stickyTags = ['Urgent', 'Client', 'Idée'].map(label => ({ label }));
    const { link, scene } = await fixture(page, notes, stickyTags);
    await select(page, ...notes);
    link.replies = 'held';
    for (const { label } of stickyTags) await button(page, label).click();
    // Le premier clic part ; les suivants attendent sa réponse.
    await expect.poll(() => link.writes.length).toBe(1);
    if (closing) {
      await page.keyboard.press('Escape');
      await expect(field(page, 'Nouvelle étiquette')).toHaveCount(0);
    }
    link.release();
    const all = stickyTags.map(({ label }) => label);
    await expect.poll(scene).toEqual({ notes: { Un: all, Deux: all }, tags: stickyTags });
    expect(link.writes).toHaveLength(3);
  });
}

test('le panneau d’une sélection ouvert pendant un enregistrement prend les demandes', async ({ page }) => {
  const notes = [note('Un', -400, ['Urgent']), note('Deux', -200)];
  const { link, scene } = await fixture(page, notes, [{ label: 'Urgent', color: red }]);
  await select(page, ...notes);
  link.replies = 'held';
  await button(page, 'Couleur des post-it').click();
  await button(page.getByRole('group', { name: 'Palette', exact: true }), 'Appliquer la couleur Menthe').click();
  await expect.poll(() => link.writes.length).toBe(1);
  await button(page, 'Étiquettes de la sélection').click();
  await button(page, 'Urgent').click();
  await field(page, 'Nouvelle étiquette').fill('Client');
  await field(page, 'Nouvelle étiquette').press('Enter');
  link.release();
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent', 'Client'], Deux: ['Urgent', 'Client'] }, tags: [{ label: 'Urgent', color: red }, { label: 'Client' }] });
  await expect(field(page, 'Nouvelle étiquette')).toHaveValue('');
});

test('des post-it qu’on vient de déplacer s’étiquettent aussitôt', async ({ page }) => {
  const notes = [note('Un', -400), note('Deux', -200)];
  const { link, scene } = await fixture(page, notes, [{ label: 'Urgent' }]);
  await select(page, ...notes);
  await page.keyboard.press('Escape');
  const box = await page.getByTestId('board-canvas').boundingBox();
  const [x, y] = [box.x + box.width / 2 - 325, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 60, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => link.writes.length).toBeGreaterThan(0);
  await undoReady(page);
  await button(page, 'Étiquettes de la sélection').click();
  await button(page, 'Urgent').click();
  await field(page, 'Nouvelle étiquette').fill('Client');
  await field(page, 'Nouvelle étiquette').press('Enter');
  await expect.poll(async () => (await scene()).notes).toEqual({ Un: ['Urgent', 'Client'], Deux: ['Urgent', 'Client'] });
});

for (const count of [1, 2]) {
  test(`${count > 1 ? 'des post-it dupliqués s’étiquettent' : 'un post-it dupliqué s’étiquette'} avant la réponse à leur création`, async ({ page }) => {
    const notes = [note('Un', -400), note('Deux', -200)].slice(0, count);
    const { board, link } = await fixture(page, notes, [{ label: 'Urgent' }]);
    await select(page, ...notes);
    await page.keyboard.press('Escape');
    link.replies = 'held';
    await page.keyboard.press('Control+d');
    await expect.poll(() => link.writes.length).toBe(count);
    await button(page, count > 1 ? 'Étiquettes de la sélection' : 'Étiquettes du post-it').click();
    // Rien ne bouge encore à l’écran : un second clic ne redemande pas la même chose.
    await button(page, 'Urgent').dblclick();
    await field(page, 'Nouvelle étiquette').fill('Client');
    await field(page, 'Nouvelle étiquette').press('Enter');
    link.release();
    const originals = new Set(notes.map(({ id }) => id));
    await expect.poll(async () => {
      const { objects } = await (await page.request.get(`/api/boards/${board.id}`)).json();
      return objects.map(object => [originals.has(object.id), object.tags ?? []]).sort();
    }).toEqual([...notes.map(() => [false, ['Urgent', 'Client']]), ...notes.map(() => [true, []])]);
    expect(link.writes).toHaveLength(count + 2);
  });
}

test('un post-it pris dans un changement groupé s’étiquette sans attendre la réponse', async ({ page }) => {
  const notes = [note('Un', -400), note('Deux', -200)];
  const { link, scene } = await fixture(page, notes, [{ label: 'Client' }, { label: 'Urgent' }]);
  await select(page, ...notes);
  link.replies = 'held';
  await button(page, 'Urgent').click();
  await expect.poll(() => link.writes.length).toBe(1);
  // Le vide du tableau ferme le panneau et désélectionne.
  await page.getByTestId('board-canvas').click({ position: { x: 1000, y: 650 } });
  await select(page, notes[0]);
  await button(page, 'Client').click();
  link.release();
  await expect.poll(async () => (await scene()).notes).toEqual({ Un: ['Urgent', 'Client'], Deux: ['Urgent'] });
});

test('une demande restée trop longtemps en attente est annoncée et rend le nom saisi', async ({ page }) => {
  const notes = [note('Un', -400), note('Deux', -200)];
  const { link, scene } = await fixture(page, notes, [{ label: 'Urgent' }]);
  await select(page, ...notes);
  link.replies = 'held';
  await button(page, 'Urgent').click();
  await expect.poll(() => link.writes.length).toBe(1);
  for (const label of ['Client', 'Idée']) {
    await field(page, 'Nouvelle étiquette').fill(label);
    await field(page, 'Nouvelle étiquette').press('Enter');
    await expect(field(page, 'Nouvelle étiquette')).toHaveValue('');
  }
  // La barre abandonne au bout de huit secondes : le panneau nomme ce qui manque et rend le premier nom.
  await expect(droppedCommand(page)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('alert')).toHaveText('Non enregistré : Client, Idée. Réessayez.');
  await expect(field(page, 'Nouvelle étiquette')).toHaveValue('Client');
  link.release();
  await expect(page.getByRole('region', { name: 'Étiquettes de la sélection' })).not.toHaveAttribute('aria-busy');
  await field(page, 'Nouvelle étiquette').press('Enter');
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent', 'Client'], Deux: ['Urgent', 'Client'] }, tags: [{ label: 'Urgent' }, { label: 'Client' }] });
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('une suppression impossible à son tour se dit, même panneau fermé', async ({ page }) => {
  const [tagged, locked] = [note('Un', -400, ['Urgent']), { ...note('Deux', -200, ['Urgent']), locked: true }];
  const { link, scene } = await fixture(page, [tagged, locked], [{ label: 'Urgent', color: red }]);
  await select(page, tagged);
  link.replies = 'held';
  await create(page, 'Client');
  await expect.poll(() => link.writes.length).toBe(1);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Supprimer').click();
  await button(page, 'Supprimer').click();
  await button(page, 'Couleur du post-it').click();
  await expect(button(page, 'Supprimer')).toHaveCount(0);
  link.release();
  await expect(page.getByText('Un post-it verrouillé ou lié porte cette étiquette. Déverrouillez-le ou détachez-le, puis réessayez.', { exact: true })).toBeVisible();
  expect(await scene()).toEqual({ notes: { Un: ['Urgent', 'Client'], Deux: ['Urgent'] }, tags: [{ label: 'Urgent', color: red }, { label: 'Client' }] });
});

test('« Annuler » arrête une suppression qui attend son tour, un double-clic n’en envoie qu’une', async ({ page }) => {
  const tagged = note('Un', -300, ['Urgent']);
  const { link, scene } = await fixture(page, [tagged], [{ label: 'Urgent', color: red }]);
  await select(page, tagged);
  link.replies = 'held';
  await create(page, 'Client');
  await expect.poll(() => link.writes.length).toBe(1);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Supprimer').click();
  await button(page, 'Supprimer').click();
  await expect(button(page, 'Supprimer')).toHaveAttribute('aria-disabled', 'true');
  await button(page, 'Annuler').click();
  link.release();
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent', 'Client'] }, tags: [{ label: 'Urgent', color: red }, { label: 'Client' }] });

  link.replies = 'held';
  await create(page, 'Idée');
  // La suppression abandonnée n’est jamais partie.
  await expect.poll(() => link.writes.length).toBe(2);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Supprimer').click();
  await button(page, 'Supprimer').dblclick();
  link.release();
  await expect.poll(scene).toEqual({ notes: { Un: ['Client', 'Idée'] }, tags: [{ label: 'Client' }, { label: 'Idée' }] });
  await expect(field(page, 'Nouvelle étiquette')).toBeFocused();
  expect(link.writes).toHaveLength(3);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Échap arrête aussi un « Enregistrer » qui attend son tour', async ({ page }) => {
  // À l’écart du panneau, qui recouvrirait le second.
  const [tagged, other] = [note('Un', -400, ['Urgent']), note('Deux', 350)];
  const { link, scene } = await fixture(page, [tagged, other], [{ label: 'Urgent', color: red }]);
  await select(page, tagged);
  link.replies = 'held';
  await create(page, 'Client');
  await expect.poll(() => link.writes.length).toBe(1);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Modifier').click();
  await field(page, 'Nom de l’étiquette').fill('Pressé');
  await button(page, 'Enregistrer').click();
  await page.keyboard.press('Escape');
  await expect(field(page, 'Nouvelle étiquette')).toBeVisible();
  // Une demande retirée n’est pas annoncée comme perdue. Lu une fois : l’avis s’effacerait de lui-même.
  await select(page, other);
  expect(await droppedCommand(page).count()).toBe(0);
  link.release();
  await button(page, 'Client').click();
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent', 'Client'], Deux: ['Client'] }, tags: [{ label: 'Urgent', color: red }, { label: 'Client' }] });
});

test('quitter une modification déjà envoyée le dit, et elle se défait', async ({ page }) => {
  const tagged = note('Un', -300, ['Urgent']);
  const { link, scene } = await fixture(page, [tagged], [{ label: 'Urgent', color: red }]);
  const sent = page.getByText('Le changement était déjà envoyé. Le bouton Annuler du tableau le défait.', { exact: true });
  await select(page, tagged);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Modifier').click();
  await field(page, 'Nom de l’étiquette').fill('Pressé');
  link.replies = 'held';
  await button(page, 'Enregistrer').click();
  await expect.poll(() => link.writes.length).toBe(1);
  // Ce qu’on taperait maintenant serait perdu à la réponse.
  await expect(field(page, 'Nom de l’étiquette')).toHaveJSProperty('readOnly', true);
  await button(page, 'Retour aux étiquettes').click();
  await expect(sent).toBeVisible();
  link.release();
  await expect.poll(scene).toEqual({ notes: { Un: ['Pressé'] }, tags: [{ label: 'Pressé', color: red }] });
  await undoReady(page);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(scene).toEqual({ notes: { Un: ['Urgent'] }, tags: [{ label: 'Urgent', color: red }] });
});

test('la réponse d’une modification ne ferme pas celle qu’on vient d’ouvrir', async ({ page }) => {
  const tagged = note('Un', -300, ['Client', 'Urgent']);
  const { link, scene } = await fixture(page, [tagged], [{ label: 'Urgent', color: red }, { label: 'Client' }]);
  await select(page, tagged);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Modifier').click();
  await pickColor(page, 'Bleu roi');
  link.replies = 'held';
  await button(page, 'Enregistrer').click();
  await expect.poll(() => link.writes.length).toBe(1);
  await button(page, 'Retour aux étiquettes').click();
  await button(page, 'Modifier ou supprimer l’étiquette Client').click();
  await button(page, 'Modifier').click();
  await field(page, 'Nom de l’étiquette').fill('Cliente');
  link.release();
  await expect.poll(async () => (await scene()).tags).toEqual([{ label: 'Urgent', color: blue }, { label: 'Client' }]);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(field(page, 'Nom de l’étiquette')).toHaveValue('Cliente');
  await button(page, 'Enregistrer').click();
  await expect.poll(scene).toEqual({ notes: { Un: ['Cliente', 'Urgent'] }, tags: [{ label: 'Urgent', color: blue }, { label: 'Cliente' }] });
});

test('un double-clic sur « Enregistrer » n’envoie qu’une modification', async ({ page }) => {
  const tagged = note('Un', -300, ['Urgent']);
  const { link, scene } = await fixture(page, [tagged], [{ label: 'Urgent', color: red }]);
  await select(page, tagged);
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await button(page, 'Modifier').click();
  await pickColor(page, 'Bleu roi');
  link.replies = 'held';
  await button(page, 'Enregistrer').dblclick();
  await expect.poll(() => link.writes.length).toBe(1);
  link.release();
  await button(page, 'Urgent').click();
  await expect.poll(scene).toEqual({ notes: { Un: [] }, tags: [{ label: 'Urgent', color: blue }] });
  expect(link.writes).toHaveLength(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
