import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApiWithLegacyCanvasLayout as registerByApi, showBoardOptionsGroup } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const controls = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const currentFrame = page => controls(page).getByRole('combobox', { name: 'Cadre présenté', exact: true });

async function freshDeck(page) {
  const frames = ['Ouverture commune', 'Décisions', 'Clôture'].map((text, index) => ({
    id: randomUUID(), type: 'frame', text, x: index * 490, y: 0, w: 350, h: 240,
  }));
  const [opening, decisions, conclusion] = frames;
  const response = await page.request.post('/api/boards/import', { data: { name: 'Présentation avec les membres', objects: frames,
    presentationSequence: [{ id: conclusion.id, omitted: false }, { id: opening.id, omitted: true }, { id: decisions.id, omitted: false }],
  } });
  expect(response.status()).toBe(201);
  return { board: (await response.json()).board, opening, decisions, conclusion };
}

test('a member opts into a common deck, arrives at the current screen and keeps editing separate', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [reader, late] = await Promise.all(contexts.map(context => context.newPage()));
    const [, readEmail, lateEmail] = await Promise.all([
      registerByApi(page, 'Nora Présentation'), registerByApi(reader, 'Camille'), registerByApi(late, 'Malik'),
    ]);
    const { board, opening, decisions, conclusion } = await freshDeck(page);
    await grantByApi(page, board.id, readEmail, 'viewer');
    await grantByApi(page, board.id, lateEmail, 'viewer');
    const url = `/?board=${board.id}`;
    await Promise.all([page.goto(url), reader.goto(url)]);
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    await expect(currentFrame(page).locator('option')).toHaveText([conclusion.text, decisions.text]);
    await expect(currentFrame(page).locator(`option[value="${opening.id}"]`)).toHaveCount(0);
    await expect(reader.getByText('Nora Présentation présente les cadres.', { exact: true })).toBeVisible();
    await expect(controls(reader)).toHaveCount(0);

    await button(reader, 'Masquer l’invitation à présenter').click();
    await expect(reader.getByText('Nora Présentation présente les cadres.', { exact: true })).toHaveCount(0);
    await button(reader, 'Rejoindre la présentation').click();
    await expect(currentFrame(reader)).toHaveValue(conclusion.id);
    await expect(currentFrame(reader)).toBeDisabled();
    await expect(button(reader, 'Cadre suivant')).toBeDisabled();
    await expect(button(reader, 'Notes du présentateur')).toHaveCount(0);
    await button(page, 'Cadre suivant').click();
    await expect(currentFrame(reader)).toHaveValue(decisions.id);
    await expect(controls(reader).getByRole('status')).toHaveText(`Cadre 2 sur 2 · ${decisions.text}`);

    await late.goto(url);
    await expect(late.locator('#connection-status')).toContainText('En direct');
    await expect(controls(late)).toHaveCount(0);
    await button(late, 'Rejoindre la présentation').click();
    await expect(currentFrame(late)).toHaveValue(decisions.id);
    await button(reader, 'Quitter la présentation').click();
    await expect(controls(reader)).toHaveCount(0);
    await button(page, 'Cadre précédent').click();
    await expect(currentFrame(late)).toHaveValue(conclusion.id);
    await expect(controls(reader)).toHaveCount(0);
    await button(reader, 'Rejoindre la présentation').click();
    await expect(currentFrame(reader)).toHaveValue(conclusion.id);

    await button(page, 'Arrêter la présentation commune').click();
    for (const view of [page, reader, late]) await expect(controls(view)).toHaveCount(0);
    await expect(button(reader, 'Rejoindre la présentation')).toHaveCount(0);
    expect((await (await reader.request.get(`/api/boards/${board.id}`)).json()).revision).toBe(0);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});

test('an editor accepts the host handoff and advances the same deck without resetting the audience', async ({ page, browser, baseURL }) => {
  const [editorContext, viewerContext] = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [editor, viewer] = await Promise.all([editorContext.newPage(), viewerContext.newPage()]);
    const [, editorEmail, viewerEmail] = await Promise.all([
      registerByApi(page, 'Nora Présentation'), registerByApi(editor, 'Malik Coanimation'), registerByApi(viewer, 'Camille'),
    ]);
    const { board, decisions, conclusion } = await freshDeck(page);
    const { user: nextHost } = await (await editor.request.get('/api/auth/me')).json();
    await grantByApi(page, board.id, editorEmail, 'editor');
    await grantByApi(page, board.id, viewerEmail, 'viewer');
    const url = `/?board=${board.id}`;
    await Promise.all([page, editor, viewer].map(view => view.goto(url)));
    for (const view of [page, editor, viewer]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    await button(viewer, 'Rejoindre la présentation').click();
    await button(page, 'Cadre suivant').click();
    await expect(currentFrame(viewer)).toHaveValue(decisions.id);
    await expect(controls(editor)).toHaveCount(0);
    await button(editor, 'Rejoindre la présentation').click();
    await expect(currentFrame(editor)).toHaveValue(decisions.id);
    await expect(currentFrame(editor)).toBeDisabled();
    await button(page, 'Pointeur laser').click();
    await expect(button(page, 'Pointeur laser')).toHaveAttribute('aria-pressed', 'true');

    await button(page, 'Passer la main').click();
    const dialog = page.getByRole('dialog', { name: 'Passer la main', exact: true });
    const chooser = dialog.getByLabel('Éditeur en ligne');
    await expect(chooser.locator(`option[value="${nextHost.id}"]`)).toHaveCount(1);
    await expect(chooser.locator('option')).toHaveCount(2);
    await chooser.selectOption(nextHost.id);
    await button(dialog, 'Proposer le pilotage').click();
    await expect(page.getByText('Proposition de pilotage envoyée.', { exact: true })).toBeVisible();
    await expect(button(editor, 'Accepter le pilotage')).toBeVisible();
    await expect(button(viewer, 'Accepter le pilotage')).toHaveCount(0);
    await button(editor, 'Accepter le pilotage').focus();
    await editor.keyboard.press('Enter');
    await expect(controls(editor)).toBeFocused();

    for (const view of [page, editor, viewer]) {
      await expect(currentFrame(view)).toHaveValue(decisions.id);
      await expect(controls(view).getByText('Malik Coanimation', { exact: true })).toBeVisible();
    }
    await expect(button(page, 'Passer la main')).toHaveCount(0);
    await expect(button(page, 'Pointeur laser')).toHaveCount(0);
    await expect.poll(() => page.getByTestId('board-canvas').evaluate(canvas => canvas.style.cursor)).toBe('grab');
    await expect(currentFrame(page)).toBeDisabled();
    await expect(button(editor, 'Passer la main')).toBeVisible();
    await button(editor, 'Cadre précédent').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    await expect(currentFrame(viewer)).toHaveValue(conclusion.id);
    await button(editor, 'Arrêter la présentation commune').click();
    for (const view of [page, editor, viewer]) await expect(controls(view)).toHaveCount(0);
  } finally {
    await Promise.all([editorContext.close(), viewerContext.close()]);
  }
});

test('a folded branch is repainted in the common presentation and stays folded on return', async ({ page, browser, baseURL }) => {
  const viewport = { width: 1200, height: 760 };
  const readerContext = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' });
  try {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([
      registerByApi(page, 'Anne Présentation'),
      registerByApi(reader, 'Lou Observation'),
    ]);
    const frame = { id: randomUUID(), type: 'frame', text: 'Cadre de référence', x: 0, y: 0, w: 600, h: 360 };
    const branch = { id: randomUUID(), type: 'rect', shape: 'rectangle', text: 'Branche de référence',
      x: 85, y: 132, w: 170, h: 64, fill: '#3a7568', mindMapParentId: null, frameParentId: frame.id };
    const leaf = { ...branch, id: randomUUID(), text: 'Nœud de détail', x: 330, fill: '#de1c87', mindMapParentId: branch.id };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Présentation de la branche', objects: [frame, branch, leaf] },
    });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    await Promise.all([page, reader].map(view => view.goto('/?board=' + board.id)));
    for (const view of [page, reader]) await expect(view.locator('#connection-status')).toContainText('En direct');

    const plan = reader.getByRole('complementary', { name: 'Plan du tableau', exact: true });
    const leafRow = plan.getByRole('button', { name: /Nœud de détail/ });
    const branchRow = plan.getByRole('button', { name: /Branche de référence/ });
    const canvas = reader.getByTestId('board-canvas');
    async function visibleFills() {
      return canvas.evaluate((surface, colors) => {
        const { width, height } = surface;
        const { data } = surface.getContext('2d').getImageData(0, 0, width, height);
        const hits = [0, 0];
        // Sample opaque interiors across the surface. The two fills give a
        // witness for both presence and a repainted, locally folded scene.
        for (let y = 0; y < height; y += 4) {
          for (let x = 0; x < width; x += 4) {
            const offset = (y * width + x) * 4;
            if (data[offset + 3] < 250) continue;
            for (let index = 0; index < colors.length; index++) {
              if (hits[index] < 12 && colors[index].every((channel, i) => Math.abs(data[offset + i] - channel) <= 3)) {
                hits[index]++;
              }
            }
            if (hits[0] >= 12 && hits[1] >= 12) return { branch: true, leaf: true };
          }
        }
        return { branch: hits[0] >= 12, leaf: hits[1] >= 12 };
      }, [[58, 117, 104], [222, 28, 135]]);
    }

    await expect(leafRow).toBeVisible();
    await expect.poll(visibleFills).toEqual({ branch: true, leaf: true });
    await branchRow.click();
    await button(reader, 'Replier la branche').click();
    await expect(button(reader, 'Déplier la branche (1 nœud masqué)')).toHaveAttribute('aria-expanded', 'false');
    await button(reader, 'Rechercher').click();
    await expect(branchRow).toBeVisible();
    await expect(leafRow).toHaveCount(0);
    await expect.poll(visibleFills).toEqual({ branch: true, leaf: false });

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(frame.id);
    await button(reader, 'Rejoindre la présentation').click();
    await expect(currentFrame(reader)).toHaveValue(frame.id);
    await expect.poll(visibleFills).toEqual({ branch: true, leaf: true });

    await button(reader, 'Quitter la présentation').click();
    await expect(controls(reader)).toHaveCount(0);
    await expect(branchRow).toBeVisible();
    await expect(leafRow).toHaveCount(0);
    await expect.poll(visibleFills).toEqual({ branch: true, leaf: false });
    await branchRow.click();
    await expect(button(reader, 'Déplier la branche (1 nœud masqué)')).toHaveAttribute('aria-expanded', 'false');
    await button(page, 'Arrêter la présentation commune').click();
  } finally { await readerContext.close(); }
});

test('a shared projection stays veiled while navigating and handing off, and the board remains accessible', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL });
  try {
    const editor = await editorContext.newPage();
    const [, editorEmail] = await Promise.all([
      registerByApi(page, 'Nora Présentation'), registerByApi(editor, 'Malik Coanimation'),
    ]);
    const { board, decisions, conclusion } = await freshDeck(page);
    const { user: nextHost } = await (await editor.request.get('/api/auth/me')).json();
    await grantByApi(page, board.id, editorEmail, 'editor');
    const path = '/api/boards/' + board.id;
    const snapshot = async view => {
      const response = await view.request.get(path);
      expect(response.status()).toBe(200);
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    const before = await snapshot(editor);
    const views = [page, editor];
    await Promise.all(views.map(view => view.goto('/?board=' + board.id)));
    for (const view of views) await expect(view.locator('#connection-status')).toContainText('En direct');

    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    await button(editor, 'Rejoindre la présentation').click();
    await expect(currentFrame(editor)).toHaveValue(conclusion.id);
    for (const view of views) await expect(view.getByTestId('board-canvas')).toBeVisible();

    const veilToggle = view => button(view, 'Voile de projection');
    const veil = view => view.locator('.presentation__veil');
    const status = view => controls(view).getByRole('status');
    await expect(veilToggle(editor)).toHaveCount(0);
    await expect(veilToggle(page)).toHaveAttribute('aria-pressed', 'false');
    await veilToggle(page).press('Space');
    await expect(veilToggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'Ouvrir le canevas')).toBeDisabled();
    for (const view of views) {
      await expect(veil(view)).toBeVisible();
      await expect(view.getByTestId('board-canvas')).toHaveCSS('visibility', 'hidden');
      await expect(status(view)).toHaveText('Projection en pause.');
      await expect(controls(view)).not.toContainText(conclusion.text);
    }

    // Sample both animation frames and DOM updates, including in an unfocused context.
    const probes = await Promise.all(views.map(view => view.evaluateHandle(() => {
      const area = document.querySelector('.canvas-area');
      let samples = 0;
      let uncovered = 0;
      let frame;
      const sample = () => {
        samples++;
        const canvas = area.querySelector('[data-testid="board-canvas"]');
        const cover = area.querySelector('.presentation__veil');
        if (!canvas || getComputedStyle(canvas).visibility !== 'hidden' || !cover || !cover.getClientRects().length) uncovered++;
      };
      const tick = () => { sample(); frame = requestAnimationFrame(tick); };
      const observer = new MutationObserver(sample);
      observer.observe(area, { attributes: true, childList: true, subtree: true });
      tick();
      return () => {
        observer.disconnect();
        cancelAnimationFrame(frame);
        return { samples, uncovered };
      };
    })));
    await controls(page).press('ArrowRight');
    for (const view of views) {
      await expect(currentFrame(view)).toHaveValue(decisions.id);
      await expect(controls(view)).not.toContainText(decisions.text);
    }

    await button(page, 'Passer la main').press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Passer la main', exact: true });
    await dialog.getByLabel('Éditeur en ligne').selectOption(nextHost.id);
    await button(dialog, 'Proposer le pilotage').click();
    await button(editor, 'Accepter le pilotage').press('Enter');
    await expect(controls(editor)).toBeFocused();
    await expect(veilToggle(page)).toHaveCount(0);
    await expect(veilToggle(editor)).toHaveAttribute('aria-pressed', 'true');
    await expect(button(editor, 'Ouvrir le canevas')).toBeDisabled();
    for (const view of views) {
      await expect(currentFrame(view)).toHaveValue(decisions.id);
      await expect(veil(view)).toBeVisible();
      await expect(view.getByTestId('board-canvas')).toHaveCSS('visibility', 'hidden');
    }
    for (const probe of probes) {
      const { samples, uncovered } = await probe.evaluate(stop => stop());
      await probe.dispose();
      expect(samples).toBeGreaterThan(1);
      expect(uncovered).toBe(0);
    }

    await controls(page).press('Escape');
    await expect(controls(page)).toHaveCount(0);
    await expect(page.getByTestId('board-canvas')).toBeVisible();
    await expect(veil(editor)).toBeVisible();
    expect(await snapshot(page)).toEqual(before);
    await button(page, 'Rejoindre la présentation').click();
    await expect(veil(page)).toBeVisible();
    await expect(page.getByTestId('board-canvas')).toHaveCSS('visibility', 'hidden');

    await veilToggle(editor).press('Space');
    await expect(veilToggle(editor)).toHaveAttribute('aria-pressed', 'false');
    await expect(button(editor, 'Ouvrir le canevas')).toBeEnabled();
    for (const view of views) {
      await expect(currentFrame(view)).toHaveValue(decisions.id);
      await expect(veil(view)).toHaveCount(0);
      await expect(view.getByTestId('board-canvas')).toBeVisible();
      await expect(status(view)).toHaveText('Cadre 2 sur 2 · ' + decisions.text);
    }
    expect(await snapshot(editor)).toEqual(before);
  } finally {
    await editorContext.close();
  }
});


test('a participant opens only the revealed frame comments and keeps the ordinary board composer separate', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix Animation'), registerByApi(viewer, 'Camille Lecture')]);
    const [frame, other] = ['Cadre consigne', 'Cadre bilan'].map((text, index) => ({
      id: randomUUID(), type: 'frame', text, x: index * 480, y: 0, w: 360, h: 270,
    }));
    const object = (text, x, frameParentId) => ({
      id: randomUUID(), type: 'sticky', text, x, y: 30, w: 120, h: 80, ...(frameParentId && { frameParentId }),
    });
    const nested = object('Support rattaché', 20, frame.id);
    const floating = object('Objet libre en bordure', 170);
    const result = await page.request.post('/api/boards/import', {
      data: { name: 'Recette commentaires de cadre', objects: [frame, other, nested, floating],
        presentationSequence: [frame, other].map(({ id }) => ({ id, omitted: false })) },
    });
    expect(result.status()).toBe(201);
    const { board } = await result.json();
    await grantByApi(page, board.id, email, 'viewer');
    async function comment(data) {
      const response = await page.request.post(`/api/boards/${board.id}/comments`, { data });
      expect(response.status()).toBe(201);
      return (await response.json()).comment.id;
    }
    await comment({ objectId: frame.id, text: 'Repère du cadre courant' });
    const root = await comment({ objectId: nested.id, text: 'Fil du support rattaché' });
    await comment({ parentId: root, text: 'Réponse au fil rattaché' });
    await comment({ objectId: other.id, text: 'Commentaire du bilan' });
    await comment({ objectId: floating.id, text: 'Commentaire sans rattachement au cadre' });
    await comment({ text: 'Commentaire général du tableau' });

    const follows = [];
    viewer.on('request', request => {
      if (new URL(request.url()).pathname.includes('/comment-follows')) follows.push(request.method());
    });
    const url = `/?board=${board.id}`;
    await Promise.all([page.goto(url), viewer.goto(url)]);
    for (const view of [page, viewer]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(frame.id);
    await button(viewer, 'Rejoindre la présentation').click();
    const gate = button(page, 'Commentaires des participants');
    const open = button(viewer, 'Commentaires du cadre');
    const panel = viewer.getByRole('region', { name: 'Commentaires du cadre', exact: true });
    await expect(button(viewer, 'Commentaires des participants')).toHaveCount(0);
    await expect(open).toHaveCount(0);
    await gate.click();
    await open.click();
    await expect(panel).toBeFocused();
    for (const text of ['Repère du cadre courant', 'Fil du support rattaché', 'Réponse au fil rattaché']) {
      await expect(panel.getByText(text, { exact: true })).toBeVisible();
    }
    for (const text of ['Commentaire du bilan', 'Commentaire sans rattachement au cadre', 'Commentaire général du tableau']) {
      await expect(panel.getByText(text, { exact: true })).toHaveCount(0);
    }
    await expect(panel.getByRole('textbox')).toHaveCount(0);

    await viewer.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(open).toBeFocused();
    await open.click();
    await button(page, 'Voile de projection').click();
    await expect(panel).toHaveCount(0);
    await expect(open).toHaveCount(0);
    await expect(viewer.getByText('Fil du support rattaché', { exact: true })).toHaveCount(0);
    await button(page, 'Voile de projection').click();
    await expect(gate).toHaveAttribute('aria-pressed', 'false');
    await expect(open).toHaveCount(0);
    await gate.click();
    await open.click();
    await button(page, 'Cadre suivant').click();
    await expect(currentFrame(viewer)).toHaveValue(other.id);
    await expect(open).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await gate.click();
    await open.click();
    await expect(panel.getByText('Commentaire du bilan', { exact: true })).toBeVisible();
    expect(follows).toEqual([]);

    await button(viewer, 'Quitter la présentation').click();
    await button(viewer, 'Ouvrir les commentaires').click();
    await expect(viewer.getByText('Commentaire général du tableau', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});


test('a participant with comment rights posts to the revealed frame and loses an unsent draft under the veil', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const participant = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix Animation'), registerByApi(participant, 'Camille Commentaires')]);
    const { board, conclusion } = await freshDeck(page);
    await grantByApi(page, board.id, email, 'commenter');
    await Promise.all([page.goto(`/?board=${board.id}`), participant.goto(`/?board=${board.id}`)]);
    for (const view of [page, participant]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    await button(participant, 'Rejoindre la présentation').click();
    const gate = button(page, 'Commentaires des participants');
    const open = button(participant, 'Commentaires du cadre');
    const panel = participant.getByRole('region', { name: 'Commentaires du cadre', exact: true });
    const text = panel.getByRole('textbox', { name: 'Nouveau commentaire ancré au cadre' });

    await gate.click();
    await open.click();
    await text.fill('Commentaire envoyé pendant la présentation');
    await button(panel, 'Publier').click();
    await expect(panel.getByText('Commentaire publié.', { exact: true })).toBeVisible();
    await expect(panel.getByText('Commentaire envoyé pendant la présentation', { exact: true })).toBeVisible();
    await text.fill('Brouillon qui doit être effacé');
    await button(page, 'Voile de projection').click();
    await expect(panel).toHaveCount(0);
    await button(page, 'Voile de projection').click();
    await expect(gate).toHaveAttribute('aria-pressed', 'false');
    await gate.click();
    await open.click();
    await expect(text).toHaveValue('');

    const { comments } = await (await participant.request.get(`/api/boards/${board.id}`)).json();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ objectId: conclusion.id, parentId: null, text: 'Commentaire envoyé pendant la présentation' });
  } finally { await context.close(); }
});


test('after losing the frame comment receipt a participant explicitly verifies the original request on a new socket', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const participant = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix Animation'), registerByApi(participant, 'Camille Commentaires')]);
    const { board, conclusion } = await freshDeck(page);
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'commenter');
    const body = 'Publication durable dont la confirmation est perdue';
    const writes = [];
    let firstSocket;
    let sockets = 0;
    let didCommit;
    const committed = new Promise(resolve => { didCommit = resolve; });
    await participant.routeWebSocket(url => url.pathname === path + '/live', downstream => {
      const first = ++sockets === 1;
      if (first) firstSocket = downstream;
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        const input = JSON.parse(String(wire));
        if (input.type === 'shared-presentation-comment-post') writes.push(input);
        upstream.send(wire);
      });
      upstream.onMessage(wire => {
        const data = JSON.parse(String(wire));
        if (first && data.type === 'comment' && data.comment.text === body) return;
        if (first && data.type === 'shared-presentation-comment-result' && data.accepted) { didCommit(); return; }
        downstream.send(wire);
      });
    });

    await Promise.all([page.goto(`/?board=${board.id}`), participant.goto(`/?board=${board.id}`)]);
    for (const view of [page, participant]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    const join = button(participant, 'Rejoindre la présentation');
    const open = button(participant, 'Commentaires du cadre');
    const panel = participant.getByRole('region', { name: 'Commentaires du cadre', exact: true });
    const text = panel.getByRole('textbox', { name: 'Nouveau commentaire ancré au cadre' });
    await join.click();
    await button(page, 'Commentaires des participants').click();
    await open.click();
    await text.fill(body);
    await button(panel, 'Publier').click();
    await committed;
    const { comments } = await (await page.request.get(path)).json();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ objectId: conclusion.id, text: body });

    await firstSocket.close({ code: 4001, reason: 'Lien de recette interrompu' });
    await expect(panel).toHaveCount(0);
    await expect.poll(() => sockets).toBeGreaterThan(1);
    await expect(participant.locator('#connection-status')).toContainText('En direct');
    await expect(join).toBeVisible();
    expect(writes).toHaveLength(1);
    const saved = await page.request.patch(`${path}/comments/${comments[0].id}`, { data: { resolved: true } });
    expect(saved.status()).toBe(200);

    await join.click();
    await expect(currentFrame(participant)).toHaveValue(conclusion.id);
    await expect(panel).toHaveCount(0);
    await open.click();
    await expect(text).toHaveValue(body);
    await expect(text).not.toBeEditable();
    expect(writes).toHaveLength(1);
    await button(panel, 'Vérifier la publication').click();
    await expect(panel.getByText('Le fil a déjà été publié et a changé depuis.', { exact: true })).toBeVisible();
    expect(writes).toEqual([writes[0], writes[0]]);
    await expect(text).toHaveValue('');
    await expect(button(panel, 'Publier')).toBeDisabled();
    const { comments: after } = await (await page.request.get(path)).json();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: comments[0].id, resolved: true, text: body });
  } finally { await context.close(); }
});


test('changing a participant to viewer and back restores posting without advancing the frame', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const participant = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix Animation'), registerByApi(participant, 'Camille Commentaires')]);
    const { board, conclusion } = await freshDeck(page);
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'commenter');
    const before = 'Première publication dont le reçu est masqué';
    const after = 'Nouveau fil après rétablissement du droit';
    const writes = [];
    let didCommit;
    const committed = new Promise(resolve => { didCommit = resolve; });
    const project = [];
    await participant.routeWebSocket(url => url.pathname === path + '/live', downstream => {
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        const input = JSON.parse(String(wire));
        if (input.type === 'shared-presentation-comment-post') writes.push(input);
        upstream.send(wire);
      });
      upstream.onMessage(wire => {
        const data = JSON.parse(String(wire));
        if (data.type === 'shared-presentation') project.push(data.presentation);
        if (data.type === 'shared-presentation-comment-result' && data.accepted && data.requestId === writes[0]?.requestId) {
          didCommit();
          return;
        }
        downstream.send(wire);
      });
    });

    await Promise.all([page.goto(`/?board=${board.id}`), participant.goto(`/?board=${board.id}`)]);
    for (const view of [page, participant]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    await button(participant, 'Rejoindre la présentation').click();
    await button(page, 'Commentaires des participants').click();
    await button(participant, 'Commentaires du cadre').click();
    const panel = participant.getByRole('region', { name: 'Commentaires du cadre', exact: true });
    const text = panel.getByRole('textbox', { name: 'Nouveau commentaire ancré au cadre' });
    await text.fill(before);
    await button(panel, 'Publier').click();
    await committed;
    expect(writes).toHaveLength(1);
    await expect(text).toHaveValue(before);
    await expect(text).not.toBeEditable();
    const count = project.length;

    await grantByApi(page, board.id, email, 'viewer');
    await expect(panel.getByText('Lecture seule pendant la présentation.', { exact: true })).toBeVisible();
    await expect(text).toHaveCount(0);
    await grantByApi(page, board.id, email, 'commenter');
    await expect(currentFrame(participant)).toHaveValue(conclusion.id);
    await expect(text).toHaveValue('');
    await expect(button(panel, 'Vérifier la publication')).toHaveCount(0);
    await expect(text).toBeEditable();
    await text.fill(after);
    await button(panel, 'Publier').click();
    await expect(panel.getByText('Commentaire publié.', { exact: true })).toBeVisible();
    expect(project).toHaveLength(count);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({ id: writes[0].id, step: writes[0].step, frameId: conclusion.id });
    expect(writes[1].requestId).not.toBe(writes[0].requestId);
    const { comments } = await (await page.request.get(path)).json();
    expect(comments.map(comment => comment.text).sort()).toEqual([after, before].sort());
    expect(comments.every(comment => comment.objectId === conclusion.id && comment.parentId === null)).toBe(true);
  } finally { await context.close(); }
});


test('a failed board sign-out leaves the same frame writable and discards the previous publication attempt', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  let releaseLogout;
  const fault = new Promise(resolve => { releaseLogout = resolve; });
  try {
    const participant = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Alix Animation'), registerByApi(participant, 'Camille Commentaires')]);
    const { board, conclusion } = await freshDeck(page);
    const path = `/api/boards/${board.id}`;
    await grantByApi(page, board.id, email, 'commenter');
    const before = 'Publication antérieure avec reçu perdu';
    const after = 'Publication après la déconnexion refusée';
    const writes = [];
    let didCommit;
    let didRequestLogout;
    const committed = new Promise(resolve => { didCommit = resolve; });
    const requestedLogout = new Promise(resolve => { didRequestLogout = resolve; });
    let presentationChanges = 0;
    await participant.routeWebSocket(url => url.pathname === path + '/live', downstream => {
      const upstream = downstream.connectToServer();
      downstream.onMessage(wire => {
        const input = JSON.parse(String(wire));
        if (input.type === 'shared-presentation-comment-post') writes.push(input);
        upstream.send(wire);
      });
      upstream.onMessage(wire => {
        const data = JSON.parse(String(wire));
        if (data.type === 'shared-presentation') presentationChanges++;
        if (data.type === 'shared-presentation-comment-result' && data.accepted && data.requestId === writes[0]?.requestId) {
          didCommit();
          return;
        }
        downstream.send(wire);
      });
    });
    const error = 'Déconnexion interrompue en recette.';
    await participant.route(url => url.pathname === '/api/auth/logout', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      didRequestLogout();
      await fault;
      await route.fulfill({ status: 503, json: { code: 'unavailable', message: error } });
    });

    await Promise.all([page.goto(`/?board=${board.id}`), participant.goto(`/?board=${board.id}`)]);
    for (const view of [page, participant]) await expect(view.locator('#connection-status')).toContainText('En direct');
    await button(page, 'Options du tableau').click();
    await showBoardOptionsGroup(page, 'Vues et présentation');
    await button(page, 'Lancer une présentation commune').click();
    await expect(currentFrame(page)).toHaveValue(conclusion.id);
    const join = button(participant, 'Rejoindre la présentation');
    const open = button(participant, 'Commentaires du cadre');
    const panel = participant.getByRole('region', { name: 'Commentaires du cadre', exact: true });
    const draft = panel.getByRole('textbox', { name: 'Nouveau commentaire ancré au cadre' });

    await join.click();
    await button(page, 'Commentaires des participants').click();
    await open.click();
    await draft.fill(before);
    await button(panel, 'Publier').click();
    await committed;
    const seen = presentationChanges;
    await button(participant, 'Quitter la présentation').click();
    await button(participant, 'Options du tableau').click();
    await button(participant, 'Se déconnecter').click();
    await requestedLogout;

    await join.click();
    await expect(currentFrame(participant)).toHaveValue(conclusion.id);
    await expect(open).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    expect(writes).toHaveLength(1);

    const rejectedLogout = participant.waitForResponse(response =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/logout');
    releaseLogout();
    expect((await rejectedLogout).status()).toBe(503);
    await expect(open).toBeVisible();
    await open.click();
    await expect(draft).toHaveValue('');
    await expect(button(panel, 'Vérifier la publication')).toHaveCount(0);
    await draft.fill(after);
    await button(panel, 'Publier').click();
    await expect(panel.getByText('Commentaire publié.', { exact: true })).toBeVisible();
    expect(presentationChanges).toBe(seen);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({ id: writes[0].id, step: writes[0].step, frameId: conclusion.id });
    expect(writes[1].requestId).not.toBe(writes[0].requestId);
    const { comments } = await (await participant.request.get(path)).json();
    expect(comments.map(comment => comment.text).sort()).toEqual([after, before].sort());
  } finally {
    releaseLogout();
    await context.close();
  }
});
