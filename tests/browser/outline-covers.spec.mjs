import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { certificates, secureApp } from './secure-app.mjs';
import { armTool, chooseOutlineAction, grantByApi, openBoardSearch, presentationOutlinePanel, registerByApi } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });
const curtains = page => page.getByRole('img', { name: 'Étape masquée', exact: true });
const selectionMenu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const scene = () => {
  const area = { id: randomUUID(), type: 'frame', text: 'Décision', x: 0, y: 0, w: 420, h: 300 };
  return { area, inside: { id: randomUUID(), type: 'sticky', text: 'On garde le pilote', x: 60, y: 80, w: 140, h: 140, frameParentId: area.id },
    answer: { id: randomUUID(), type: 'sticky', text: 'Réponse 42', x: 520, y: 0, w: 140, h: 140 },
    question: { id: randomUUID(), type: 'sticky', text: 'Question libre', x: 520, y: 200, w: 140, h: 140 } };
};

/** Tableau dont la zone et la réponse sont des étapes du plan, avec une commande de masquage par l’API. */
async function plannedBoard(page, objects, steps) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Révélations', objects } });
  expect(imported.status()).toBe(201);
  const { id } = (await imported.json()).board;
  const path = `/api/boards/${id}`;
  const { revision, draftScope } = await (await page.request.get(path)).json();
  const patch = async (address, data) => {
    const response = await page.request.patch(path + address, { headers, data });
    expect(response.status()).toBe(200);
    return response.json();
  };
  let { outline } = await (await page.request.get(`${path}/presentation-outline`, { headers })).json();
  for (const step of steps) {
    ({ outline } = await patch('/presentation-outline', { action: 'add', kind: step.type, objectId: step.id,
      observedRevision: revision, expectedVersion: outline.version, draftScope }));
  }
  return { id, path, headers, draftScope, cover: (action, step) => patch('/presentation-outline/covers', { action, objectId: step.id,
    generation: outline.steps.find(item => item.id === step.id).generation, draftScope }) };
}

async function openPlan(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await button(page, 'Plan de présentation').click();
  const plan = presentationOutlinePanel(page);
  await expect(plan.getByRole('list', { name: 'Repères du plan de présentation' })).toBeVisible();
  return plan;
}

test('the owner hides a step for everyone, from the first image, until it is revealed', async ({ browser, baseURL, page: owner }) => {
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL, reducedMotion: 'reduce' })));
  try {
    const [editor, reader] = await Promise.all(contexts.map(context => context.newPage()));
    const [, editorEmail, readerEmail] = await Promise.all([registerByApi(owner, 'Lou Animation'), registerByApi(editor, 'Jo Édition'), registerByApi(reader, 'Ari Lecture')]);
    const { area, inside, answer, question } = scene();
    const board = await plannedBoard(owner, [area, inside, answer, question], [area, answer]);
    await grantByApi(owner, board.id, editorEmail, 'editor');
    await grantByApi(owner, board.id, readerEmail, 'viewer');
    const [ownerPlan, readerPlan] = await Promise.all([openPlan(owner, board.id), openPlan(reader, board.id)]);
    await expect(readerPlan.getByRole('button', { name: /^(Masquer|Révéler) / })).toHaveCount(0);

    await button(ownerPlan, 'Masquer Décision').click();
    await button(ownerPlan, 'Masquer Réponse 42').click();
    await expect(button(ownerPlan, 'Révéler Réponse 42')).toHaveAttribute('aria-pressed', 'true');
    for (const page of [owner, reader]) await expect(curtains(page)).toHaveCount(2);
    // Le nom d’une zone reste lisible ; le texte d’un post-it en est le contenu, il disparaît aussi du plan.
    await expect(readerPlan.getByRole('listitem')).toContainText(['Décision', 'Étape masquée']);
    await expect(readerPlan.getByText('Réponse 42')).toHaveCount(0);
    await button(readerPlan, 'Tuiles').click();
    await expect(readerPlan.getByText('Réponse 42')).toHaveCount(0);

    // Une personne qui arrive après coup voit le rideau, et rien ne trahit son contenu.
    await openPlan(editor, board.id);
    await expect(curtains(editor)).toHaveCount(2);
    const search = await openBoardSearch(editor);
    await expect(search.getByRole('button', { name: /Question libre/u })).toBeVisible();
    await expect(search.getByText(/pilote|Réponse 42/u)).toHaveCount(0);
    const covered = await curtains(editor).first().boundingBox();
    const inner = { x: covered.x + covered.width * .3, y: covered.y + covered.height * .5 };
    await editor.mouse.dblclick(inner.x, inner.y);
    await expect(selectionMenu(editor)).toHaveCount(0);
    await expect(editor.getByRole('textbox', { name: /Texte/u })).toHaveCount(0);
    await armTool(editor, 'n');
    await editor.mouse.click(inner.x, inner.y);
    await expect(editor.getByText('Rien ne peut être ajouté ici tant que cette étape est masquée.')).toBeVisible();

    // L’éditeur organise le plan, sans pouvoir dévoiler l’étape en la retirant.
    const editorPlan = await openPlan(editor, board.id);
    await chooseOutlineAction(editorPlan, 'Décision', 'Retirer du plan');
    await expect(editor.getByText('Cette étape est masquée. Seul le propriétaire peut la révéler ou la retirer du plan.')).toBeVisible();
    await expect(curtains(editor)).toHaveCount(2);

    await button(ownerPlan, 'Révéler Décision').click();
    for (const page of [owner, reader, editor]) await expect(curtains(page)).toHaveCount(1);
    await button(ownerPlan, 'Révéler Réponse 42').click();
    for (const page of [owner, reader, editor]) await expect(curtains(page)).toHaveCount(0);
    await expect(readerPlan.getByRole('listitem')).toContainText(['Décision', 'Réponse 42']);
    await expect((await openBoardSearch(editor)).getByRole('button', { name: /On garde le pilote/u })).toBeVisible();
    expect((await (await owner.request.get(board.path)).json()).objects).toHaveLength(4);
  } finally { await Promise.all(contexts.map(context => context.close())); }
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
      await visitor.goto(`/visiteur#visiteur=${token}${role === 'contribute' ? '&contribution=1' : ''}`);
      await button(visitor, role === 'contribute' ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule').click();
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
    await board.cover('reveal', area);
    await expect(curtains(visitor)).toHaveCount(0);
  });
});
