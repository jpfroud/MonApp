import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openPlan, plannedBoard } from './planned-board.mjs';
import { certificates, secureApp } from './secure-app.mjs';
import {
  armTool, chooseOutlineAction, contextCommand, facilitateByApi, grantByApi, openBoardSearch, openExport, openOutlineActions, presentationOutlinePanel, registerByApi, slowReceipts,
} from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const curtains = page => page.getByRole('img', { name: 'Étape masquée', exact: true });
const selectionMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const scene = () => {
  const area = { id: randomUUID(), type: 'frame', text: 'Décision', x: 0, y: 0, w: 420, h: 300 };
  return { area, inside: { id: randomUUID(), type: 'sticky', text: 'On garde le pilote', x: 60, y: 80, w: 140, h: 140, frameParentId: area.id },
    answer: { id: randomUUID(), type: 'sticky', text: 'Réponse 42', x: 520, y: 0, w: 140, h: 140 },
    question: { id: randomUUID(), type: 'sticky', text: 'Question libre', x: 520, y: 200, w: 100, h: 100 } };
};

test('whoever facilitates hides a step for everyone, from the first image, until it is revealed', async ({ browser, baseURL, page: owner }) => {
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce' })));
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, readerEmail] = await Promise.all([registerByApi(owner, 'Lou Animation'), registerByApi(editor, 'Jo Édition'), registerByApi(reader, 'Ari Lecture')]);
    const { area, inside, answer, question } = scene();
    const board = await plannedBoard(owner, [area, inside, answer, question], [area, answer]);
    const instruction = 'Comparez le pilote et l’abandon.';
    await board.instruct(area, instruction);
    await grantByApi(owner, board.id, editorEmail, 'editor');
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const [ownerPlan, readerPlan] = await Promise.all([openPlan(owner, board.id), openPlan(reader, board.id)]);
    await expect(readerPlan.getByRole('button', { name: /^(Masquer|Révéler) / })).toHaveCount(0);
    await chooseOutlineAction(readerPlan, 'Décision', 'Lire la consigne');
    await expect(readerPlan.locator('.presentation-outline-instruction-text')).toHaveText(instruction);

    await button(ownerPlan, 'Masquer Décision').click();
    await button(ownerPlan, 'Masquer Réponse 42').click();
    await expect(button(ownerPlan, 'Révéler Réponse 42')).toHaveAttribute('aria-pressed', 'true');
    await expect(ownerPlan.getByText('les membres et les visiteurs qui peuvent modifier la reçoivent')).toBeVisible();
    for (const page of [owner, reader]) await expect(curtains(page)).toHaveCount(2);
    // Le nom d’une zone reste lisible ; le texte d’un post-it en est le contenu, il disparaît aussi du plan.
    await expect(readerPlan.getByRole('listitem')).toContainText(['Décision', 'Étape masquée']);
    await expect(readerPlan.getByText('Réponse 42')).toHaveCount(0);
    // La consigne se tait avec l’étape, même ouverte. Le propriétaire la garde, pour la préparer.
    await expect(readerPlan.getByText(instruction)).toHaveCount(0);
    const actions = await openOutlineActions(readerPlan, 'Décision');
    await expect(actions.getByRole('menuitem', { name: 'Copier le lien', exact: true })).toBeVisible();
    await expect(actions.getByRole('menuitem', { name: /consigne/u })).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await expect(ownerPlan.getByText(instruction, { exact: true })).toBeVisible();
    await button(readerPlan, 'Tuiles').click();
    await expect(readerPlan.getByText('Réponse 42')).toHaveCount(0);
    // Un clic y mène, sur le rideau, sans rien sélectionner de ce qu’il cache.
    await readerPlan.getByRole('button', { name: /^Cadrer / }).last().click();
    const surface = await reader.getByTestId('board-canvas').boundingBox();
    await expect.poll(async () => {
      const box = await curtains(reader).last().boundingBox();
      return box && box.width > 200 && box.x > surface.x && box.x + box.width < surface.x + surface.width && box.y > surface.y && box.y + box.height < surface.y + surface.height;
    }).toBe(true);
    await expect(selectionMenu(reader)).toHaveCount(0);

    // Une personne qui arrive après coup voit le rideau, et rien ne trahit son contenu.
    const sent = [];
    editor.on('websocket', socket => socket.on('framesent', ({ payload }) => { if (String(payload).startsWith('{"type":"op')) sent.push(String(payload)); }));
    await openPlan(editor, board.id);
    await expect(curtains(editor)).toHaveCount(2);
    const search = await openBoardSearch(editor);
    await expect(search.getByRole('button', { name: /Question libre/u })).toBeVisible();
    await expect(search.getByText(/pilote|Réponse 42/u)).toHaveCount(0);
    const covered = await curtains(editor).first().boundingBox();
    // À côté du panneau des post-it, qui recevrait le clic, et assez loin du bord pour que le post-it naisse sous le rideau.
    const inner = { x: covered.x + covered.width * .65, y: covered.y + covered.height * .5 };
    const closed = 'Rien ne peut être ajouté ici tant que cette étape est masquée.';
    await editor.mouse.dblclick(inner.x, inner.y);
    await expect(selectionMenu(editor)).toHaveCount(0);
    await expect(editor.getByRole('textbox', { name: /Texte/u })).toHaveCount(0);
    await armTool(editor, 'n');
    await editor.mouse.click(inner.x, inner.y);
    await expect(editor.getByText(closed, { exact: true })).toBeVisible();
    const count = async () => (await (await owner.request.get(board.path)).json()).objects.length;
    expect(await count()).toBe(4);

    // L’éditeur suit le plan sans y toucher. Désigné animateur, il révèle aussitôt l’étape pour tout le monde.
    const editorPlan = await openPlan(editor, board.id);
    await expect(editorPlan.getByRole('listitem')).toContainText(['Décision', 'Étape masquée']);
    await expect(editorPlan.getByRole('button', { name: /^(Masquer|Révéler) / })).toHaveCount(0);
    await facilitateByApi(owner, board.id, editor);
    await expect(button(editorPlan, 'Révéler Décision')).toBeVisible();
    // Personne ne glisse un objet sous un rideau, zone ou post-it : il disparaîtrait. Rien ne part au serveur.
    const curtain = await curtains(editor).first().boundingBox();
    const at = (x, y) => [curtain.x + x * curtain.width / area.w, curtain.y + y * curtain.height / area.h];
    for (const to of [[210, 150], [answer.x + 70, answer.y + 70]]) {
      await editor.mouse.move(...at(question.x + 50, question.y + 50));
      await editor.mouse.down();
      await editor.mouse.move(...at(...to), { steps: 8 });
      await editor.mouse.up();
      await expect(editor.getByText(closed, { exact: true })).toBeVisible();
    }
    expect(sent).toEqual([]);
    expect((await (await owner.request.get(board.path)).json()).objects.find(({ id }) => id === question.id)).toMatchObject({ x: question.x, y: question.y });
    await button(editorPlan, 'Révéler Décision').click();
    for (const page of [owner, reader, editor]) await expect(curtains(page)).toHaveCount(1);
    await button(ownerPlan, 'Révéler Réponse 42').click();
    for (const page of [owner, reader, editor]) await expect(curtains(page)).toHaveCount(0);
    await expect(readerPlan.getByRole('listitem')).toContainText(['Décision', 'Réponse 42']);
    await button(readerPlan, 'Liste').click();
    await expect(readerPlan.getByText(instruction, { exact: true })).toBeVisible();
    await expect((await openBoardSearch(editor)).getByRole('button', { name: /On garde le pilote/u })).toBeVisible();
    expect(await count()).toBe(4);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('the tile of a step inside a hidden area shows the curtain, not its content', async ({ browser, baseURL, page: owner }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, readerEmail] = await Promise.all([registerByApi(owner, 'Lou Animation'), registerByApi(reader, 'Ari Lecture')]);
    const { area, inside } = scene();
    const board = await plannedBoard(owner, [area, inside], [area, inside]);
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const [ownerPlan, readerPlan] = await Promise.all([openPlan(owner, board.id), openPlan(reader, board.id)]);
    for (const plan of [ownerPlan, readerPlan]) await button(plan, 'Tuiles').click();
    const tile = plan => plan.locator('.presentation-outline-tile').last();
    await expect(tile(readerPlan)).toContainText(inside.text);
    await button(ownerPlan, 'Masquer Décision').click();
    await expect(tile(readerPlan).locator('.outline-tile-cover')).toBeVisible();
    await expect(tile(readerPlan)).toHaveText('Étape masquée');
    await expect(tile(ownerPlan), 'qui anime garde sa vignette').toContainText(inside.text);
  } finally { await context.close(); }
});

test('the backup window says whether hidden steps leave with the file, to whoever facilitates and to others', async ({ browser, baseURL, page: owner }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const [, editorEmail] = await Promise.all([registerByApi(owner, 'Lou Animation'), registerByApi(editor, 'Ari Modification')]);
    const { area, inside } = scene();
    const board = await plannedBoard(owner, [area, inside], [area, inside]);
    await grantByApi(owner, board.id, editorEmail, 'editor');
    await button(await openPlan(owner, board.id), 'Masquer Décision').click();
    await expect(curtains(owner)).toHaveCount(1);
    await editor.goto(`/?board=${board.id}`);
    await expect(curtains(editor)).toHaveCount(1);
    for (const [page, kept] of [[owner, true], [editor, false]]) {
      const dialog = await openExport(page, 'Exporter le tableau (JSON)');
      await expect(dialog.getByText('Une étape masquée ne sera pas copiée.', { exact: true })).toHaveCount(kept ? 0 : 1);
      await expect(dialog.getByText('Vous pouvez révéler les étapes masquées : ce fichier contiendra leur contenu.', { exact: true })).toHaveCount(kept ? 1 : 0);
    }
  } finally { await context.close(); }
});

test('une archive faite sans connexion garde les masques du plan', async ({ page }) => {
  const receipts = await slowReceipts(page);
  await registerByApi(page, 'Lou Animation');
  const { area, inside, answer } = scene();
  const board = await plannedBoard(page, [area, inside, answer], [area, answer]);
  await board.cover('hide', answer);
  await page.goto(`/?board=${board.id}`);
  await expect(curtains(page)).toHaveCount(1);
  // La fenêtre et ses programmes se chargent en ligne.
  const dialog = await openExport(page, 'Exporter le tableau (JSON)');
  await receipts.down();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Exporter le tableau (JSON)', exact: true }).click()]);
  const archive = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(archive.scene.hiddenSteps).toEqual([answer.id]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const imported = await page.request.post('/api/boards/import', { headers: { 'X-Canevif-Account': user.id }, data: archive });
  expect(imported.status()).toBe(201);
  receipts.up();
  await page.goto(`/?board=${(await imported.json()).board.id}`);
  await expect(curtains(page)).toHaveCount(1);
});

test('copies leave out what the plan hides, and an area that hides something cannot be cut', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const { area, inside, answer } = scene();
  const beside = { ...inside, id: randomUUID(), text: 'Budget 2027', x: 240 };
  const board = await plannedBoard(page, [area, inside, beside, answer], [inside]);
  await board.cover('hide', inside);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(curtains(page)).toHaveCount(1);
  const canvas = page.getByTestId('board-canvas');
  const texts = async () => (await (await page.request.get(board.path)).json()).objects.map(({ text }) => text).sort();
  const before = ['Budget 2027', 'Décision', 'On garde le pilote', 'Réponse 42'];

  await canvas.press('ControlOrMeta+a');
  await canvas.press('ControlOrMeta+x');
  await expect(page.getByText('Le plan masque une partie de la zone. Faites-la révéler avant de la couper.', { exact: true })).toBeVisible();
  expect(await texts()).toEqual(before);
  await canvas.press('ControlOrMeta+d');
  await expect(page.getByText('Zone dupliquée sans le contenu que le plan masque.', { exact: true })).toBeVisible();
  const twice = ['Budget 2027', 'Budget 2027', 'Décision', 'Décision', 'On garde le pilote', 'Réponse 42', 'Réponse 42'];
  await expect.poll(texts).toEqual(twice);
  await expect(curtains(page)).toHaveCount(1);

  await canvas.press('ControlOrMeta+z');
  await expect.poll(texts).toEqual(before);
  await canvas.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(texts).toEqual(twice);

  // La bibliothèque laisse la même chose de côté, et le dit avant d’enregistrer.
  await canvas.press('ControlOrMeta+z');
  await expect.poll(texts).toEqual(before);
  await canvas.press('ControlOrMeta+a');
  await page.keyboard.press('Shift+F10');
  await (await contextCommand(selectionMenu(page), 'Bibliothèque de contenu')).press('Enter');
  const naming = page.getByRole('dialog', { name: 'Ajouter à la bibliothèque', exact: true });
  const left = naming.getByText('Le contenu que le plan masque n’est pas enregistré.', { exact: true });
  await expect(left).toBeVisible();
  // La fenêtre ouverte suit le plan : ce qu’elle annonce est ce qu’elle enregistrera.
  await board.cover('reveal', inside);
  await expect(left).toHaveCount(0);
  await board.cover('hide', inside);
  await expect(left).toBeVisible();
  await button(naming, 'Enregistrer').click();
  await expect(naming).toHaveCount(0);
  const library = async (suffix = '') => (await page.request.get(`/api/content-library${suffix}`, { headers: { 'X-Canevif-Account': board.headers['X-Canevif-Account'] } })).json();
  const { items: [{ id }] } = await library();
  expect((await library(`/${id}`)).scene.objects.map(({ text }) => text).sort()).toEqual(['Budget 2027', 'Décision', 'Réponse 42']);

  // Un contenu de la bibliothèque ne se pose pas davantage sous un rideau.
  await button(page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Bibliothèque de contenu').click();
  const held = page.locator('[data-library-item]');
  await expect(held.locator('img')).toBeVisible();
  const [from, to] = [await held.boundingBox(), await curtains(page).boundingBox()];
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 3);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await expect(page.getByTestId('placement-preview')).toBeVisible();
  await page.mouse.up();
  await expect(page.getByText('Rien ne peut être ajouté ici tant que cette étape est masquée.', { exact: true })).toBeVisible();
  expect(await texts()).toEqual(before);
});

test('a refused curtain replaces the last message of the plan', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Lou Animation');
    const { answer, question } = scene();
    const board = await plannedBoard(page, [answer, question], [answer, question]);
    const plan = await openPlan(page, board.id);
    await chooseOutlineAction(plan, 'Réponse 42', 'Descendre');
    await expect(plan.getByRole('listitem')).toContainText(['Question libre', 'Réponse 42']);
    const message = 'Cette étape a changé. Vérifiez le plan, puis réessayez.';
    await page.route(/\/presentation-outline\/covers$/u, route => route.fulfill({ status: 409, json: { code: 'presentation_outline_object_changed', message } }), { times: 1 });
    await button(plan, 'Masquer Réponse 42').click();
    await expect(plan.getByText(message, { exact: true })).toBeVisible();
    await expect(curtains(page)).toHaveCount(0);
    await button(plan, 'Masquer Réponse 42').click();
    await expect(curtains(page)).toHaveCount(1);
    await expect(plan.getByText(message, { exact: true })).toHaveCount(0);

    // Un accès remis plus tôt lit encore l’étape : la personne qui la masque l’apprend.
    const elsewhere = plan.getByText('Masquée ici. Un jeton ou une version publiée plus tôt la montre encore.', { exact: true });
    await expect(elsewhere).toHaveCount(0);
    expect((await page.request.post(`${board.path}/read-grants`, { headers: board.headers, data: { label: 'Export du soir', lifetime: '1h' } })).status()).toBe(201);
    const list = plan.getByRole('list', { name: 'Étapes du plan de présentation', exact: true });
    const top = (await list.boundingBox()).y;
    await button(plan, 'Masquer Question libre').click();
    await expect(elsewhere).toBeVisible();
    // Le message tient dans sa ligne : la liste ne bouge pas sous le pointeur.
    expect((await list.boundingBox()).y).toBe(top);
    await button(plan, 'Révéler Question libre').click();
    await expect(elsewhere).toHaveCount(0);
  } finally { await context.close(); }
});

test('undoing a move can send an object back under a curtain, and says where it went', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Lou Animation');
  const { area, question } = scene();
  const note = { ...question, x: 40, y: 60 };
  const board = await plannedBoard(page, [area, note], [area]);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const place = async () => (await (await page.request.get(board.path)).json()).objects.find(({ id }) => id === note.id);
  const canvas = page.getByTestId('board-canvas');
  await (await openBoardSearch(page)).getByRole('button', { name: /Question libre/u }).click();
  await expect.poll(async () => {
    for (let step = 0; step < 5; step += 1) await canvas.press('Shift+ArrowUp');
    return (await place()).y;
  }).toBeLessThan(-60);
  await board.cover('hide', area);
  await expect(curtains(page)).toHaveCount(1);
  const returned = page.getByText('Un contenu est passé sous une étape masquée.', { exact: true });
  await expect(returned).toHaveCount(0);
  await expect.poll(async () => {
    for (let step = 0; step < 5; step += 1) await canvas.press('ControlOrMeta+z');
    return (await place()).y;
  }).toBe(note.y);
  await expect(returned).toBeVisible();
});

test('a visitor sees the curtain too, and a read-only link never receives what it hides', async ({ browser }) => {
  test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  await secureApp(browser, 2, async ([owner, visitor], baseURL) => {
    await registerByApi(owner, 'Lou Animation');
    const { area, inside, answer, question } = scene();
    const board = await plannedBoard(owner, [area, inside, answer, question], [area, answer]);
    await board.cover('hide', area);
    const link = async role => {
      const response = await owner.request.post(`${board.path}/visitor-link`, { headers: { ...board.headers, Origin: baseURL }, data: { role, durationHours: 1 } });
      expect(response.status()).toBe(201);
      return response.json();
    };
    const enter = async (token, role) => {
      const received = visitor.waitForResponse(response => new URL(response.url()).pathname === '/api/visitors/board' && response.status() === 200);
      await visitor.goto(`/visiteur#visiteur=${token}`);
      await button(visitor, 'Entrer en visiteur').click();
      return (await received).text();
    };

    const reading = await link('read');
    const first = await enter(reading.token, 'read');
    expect(first).toContain('Étape masquée');
    expect(first).toContain('Question libre');
    expect(first).not.toMatch(/pilote|Décision/u);
    const later = visitor.waitForResponse(async response => new URL(response.url()).pathname === '/api/visitors/board'
      && response.status() === 200 && (await response.text()).includes('pilote'), { timeout: 15_000 });
    await board.cover('reveal', area);
    expect(await (await later).text()).not.toContain('Étape masquée');

    await owner.request.delete(`${board.path}/visitor-link/${reading.link.id}`, { headers: { ...board.headers, Origin: baseURL } });
    await visitor.goto('about:blank');
    await enter((await link('contribute')).token, 'contribute');
    await expect(visitor.getByText('En direct', { exact: true })).toBeVisible();
    await expect(curtains(visitor)).toHaveCount(0);
    await board.cover('hide', area);
    await expect(curtains(visitor)).toHaveCount(1);

    // Le rideau reste sur sa zone à tout zoom : rien ne s’ajoute dessous, de coin à coin, et un post-it se pose juste à côté.
    const settled = async () => {
      let last;
      await expect.poll(async () => {
        const [former, box] = [last, await curtains(visitor).boundingBox()];
        last = box;
        return JSON.stringify(former) === JSON.stringify(box);
      }).toBe(true);
      return last;
    };
    const natural = await settled();
    await button(visitor, 'Augmenter le zoom').click();
    await expect.poll(async () => (await curtains(visitor).boundingBox()).width).toBeGreaterThan(natural.width * 1.1);
    const covered = await settled();
    const added = async () => (await (await owner.request.get(board.path)).json()).objects.filter(({ id }) => ![area, inside, answer, question].some(object => object.id === id));
    const refusal = visitor.getByText('Rien ne peut être ajouté ici tant que cette étape est masquée.', { exact: true });
    // Un double-clic centre le post-it sur le pointeur ; le rideau laisse passer le geste au tableau.
    await visitor.mouse.dblclick(covered.x + covered.width * .1, covered.y - covered.height * .3);
    await expect.poll(async () => (await added()).length).toBe(1);
    await expect(visitor.getByTestId('canvas-text-editor')).toBeFocused();
    await expect(refusal).toHaveCount(0);
    // Sa barre, tant qu’il est choisi, recouvrirait le coin voisin.
    await visitor.getByTestId('board-canvas').press('Escape');
    await expect(visitor.locator('.object-bar')).toHaveCount(0);
    for (const corner of [.06, .94]) {
      await visitor.mouse.dblclick(covered.x + covered.width * corner, covered.y + covered.height * corner);
      await expect(refusal).toBeVisible();
      // Le message s’efface seul, comme celui des membres : le suivant sera bien un nouveau refus.
      await expect(refusal).toHaveCount(0, { timeout: 10_000 });
    }
    // Sa propre note n’y glisse pas non plus : elle revient à sa place.
    await armTool(visitor, 'v');
    const [{ x, y, w, h }] = await added();
    const zoom = covered.width / area.w;
    await visitor.mouse.move(covered.x + (x + w / 2) * zoom, covered.y + (y + h / 2) * zoom);
    await visitor.mouse.down();
    await visitor.mouse.move(covered.x + covered.width / 2, covered.y + covered.height / 2, { steps: 8 });
    await visitor.mouse.up();
    await expect(refusal).toBeVisible();
    expect((await added()).map(note => [note.x, note.y])).toEqual([[x, y]]);

    // Posée sur la zone pendant qu’elle est ouverte, la note se masque avec elle : l’annulation ne l’en sort pas, et dit pourquoi.
    await board.cover('reveal', area);
    await expect(curtains(visitor)).toHaveCount(0);
    await visitor.mouse.move(covered.x + (x + w / 2) * zoom, covered.y + (y + h / 2) * zoom);
    await visitor.mouse.down();
    await visitor.mouse.move(covered.x + covered.width * .7, covered.y + covered.height * .6, { steps: 8 });
    await visitor.mouse.up();
    await expect.poll(async () => (await added())[0].y).toBeGreaterThan(y);
    const [laid] = await added();
    await board.cover('hide', area);
    await expect(curtains(visitor)).toHaveCount(1);
    await visitor.getByTestId('board-canvas').press('ControlOrMeta+z');
    await expect(visitor.getByText(/^Une étape est masquée ici\./u)).toBeVisible();
    expect((await added())[0]).toMatchObject({ x: laid.x, y: laid.y });
    await board.cover('reveal', area);
    await expect(curtains(visitor)).toHaveCount(0);
  });
});
