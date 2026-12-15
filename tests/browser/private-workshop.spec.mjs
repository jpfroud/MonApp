import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

async function json(request, status = 200) {
  const response = await request;
  expect(response.status()).toBe(status);
  return response.json();
}

async function register(page, name) {
  const email = `${randomUUID()}@example.test`;
  await json(page.request.post('/api/auth/register', {
    data: { name, email, password: `Qa-${randomUUID()}` },
  }), 201);
  return email;
}

async function openWorkshop(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Atelier', exact: true }).click();
  const workshop = page.getByRole('region', { name: 'Contributions privées' });
  await expect(workshop.getByText('Fermé', { exact: true })).toBeVisible();
  return workshop;
}

test('private workshop retains a committed draft after a lost reply and publishes it anonymously only on confirmation', async ({ page, browser, baseURL }) => {
  const editorContext = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  try {
    const editor = await editorContext.newPage();
    const [, email] = await Promise.all([register(page, 'Camille Atelier'), register(editor, 'Noa Contribution')]);
    const { board } = await json(page.request.post('/api/boards', { data: { name: 'Réflexion privée' } }), 201);
    const boardPath = `/api/boards/${board.id}`;
    const draftPath = `${boardPath}/private-workshop`;
    await json(page.request.post(`${boardPath}/share`, { data: { email, role: 'editor' } }));

    const hostFrames = [];
    page.on('websocket', ws => {
      if (new URL(ws.url()).pathname === `${boardPath}/live`) {
        ws.on('framereceived', ({ payload }) => hostFrames.push(payload.toString()));
      }
    });
    const [hostWorkshop, editorWorkshop] = await Promise.all([openWorkshop(page, board.id), openWorkshop(editor, board.id)]);
    const revision = (await json(page.request.get(boardPath))).revision;
    await expect(hostWorkshop.getByRole('checkbox', { name: 'Publier sans nom d’auteur' })).toBeChecked();
    await hostWorkshop.getByRole('button', { name: 'Ouvrir le tour privé', exact: true }).click();
    await expect(editorWorkshop.getByText('En cours', { exact: true })).toBeVisible();
    await expect(editorWorkshop.getByText(/La publication est anonyme/)).toBeVisible();

    const note = 'Réserver une piste à l’équipe d’accueil.';
    const attempts = [];
    let committedStatus;
    await editor.route(`**${draftPath}`, async route => {
      const request = route.request();
      const action = request.method() === 'POST' ? request.postDataJSON() : null;
      if (action?.action !== 'save-note') return route.continue();
      attempts.push(action);
      if (attempts.length > 1) return route.continue();
      // The real server commits before the browser loses its first response.
      committedStatus = (await route.fetch()).status();
      await route.abort('failed');
    });

    const editorInput = editorWorkshop.getByRole('textbox', { name: 'Votre note privée', exact: true });
    const save = editorWorkshop.getByRole('button', { name: 'Enregistrer la note privée', exact: true });
    await editorInput.fill(note);
    await save.click();
    await expect(editorWorkshop.getByRole('alert')).toContainText('Votre texte est conservé');
    await expect(editorInput).toHaveValue(note);
    expect(committedStatus).toBe(200);
    expect(attempts).toHaveLength(1);
    const first = attempts[0];
    expect(first.noteId).toMatch(/^[\da-f-]{36}$/i);
    const privateNotes = editorWorkshop.getByRole('list', { name: 'Vos notes privées' });
    await expect(privateNotes.getByText(note, { exact: true })).toBeVisible();

    await save.click();
    await expect(editorInput).toHaveValue('');
    await expect(privateNotes.getByRole('listitem')).toHaveCount(1);
    expect(attempts).toEqual([first, first]);
    const saved = await json(editor.request.get(draftPath));
    expect(saved.notes).toEqual([{ id: first.noteId, text: note, x: first.x, y: first.y }]);
    expect((await json(page.request.get(draftPath))).notes).toEqual([]);
    await expect(hostWorkshop.getByText(note, { exact: true })).toHaveCount(0);
    await expect(hostWorkshop.getByRole('textbox', { name: 'Votre note privée' })).toHaveValue('');
    await expect(editorWorkshop.getByRole('button', { name: 'Publier mes notes' })).toHaveCount(0);

    const close = hostWorkshop.getByRole('button', { name: 'Clore le tour', exact: true });
    await close.click();
    const confirmation = hostWorkshop.getByRole('group', { name: /^Clore le tour et publier/ });
    const cancel = confirmation.getByRole('button', { name: 'Annuler', exact: true });
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');
    await expect(confirmation).toHaveCount(0);
    await expect(close).toBeFocused();
    expect(await json(page.request.get(boardPath))).toMatchObject({ revision, privateRoundActive: true, objects: [] });
    expect(await json(editor.request.get(boardPath))).toMatchObject({ revision, privateRoundActive: true, objects: [] });
    expect((await json(page.request.get(`${boardPath}/history`))).history).toEqual([]);
    expect(hostFrames.some(frame => frame.includes('private-workshop-changed'))).toBe(true);
    expect(hostFrames.some(frame => frame.includes(note) || frame.includes(first.noteId))).toBe(false);

    await close.click();
    await confirmation.getByRole('button', { name: 'Confirmer la publication', exact: true }).click();
    await expect(hostWorkshop.getByText('Fermé', { exact: true })).toBeVisible();
    await expect(editorWorkshop.getByText('Fermé', { exact: true })).toBeVisible();
    const published = await json(editor.request.get(boardPath));
    expect(published).toMatchObject({ revision: revision + 1, privateRoundActive: false, objects: [{ type: 'sticky', text: note }] });
    expect(published.objects[0].id).not.toBe(first.noteId);
    expect((await json(page.request.get(`${boardPath}/history`))).history).toMatchObject([
      { revision: revision + 1, authorName: 'Participant anonyme', userId: 'private-workshop' },
    ]);

    await editor.getByRole('group', { name: 'Vues du tableau' }).getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(editor.locator('.outline-list').getByText(note, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Autres vues', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Historique', exact: true }).click();
    await expect(page.locator('.history-list').getByText(/Participant anonyme/)).toBeVisible();
  } finally {
    await editorContext.close();
  }
});
