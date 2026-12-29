import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { presentationOutlinePanel } from './support.mjs';

/** Tableau dont le plan suit `steps`, avec les commandes d’ajout, de masquage et de consigne par l’API. */
export async function plannedBoard(page, objects, steps) {
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Révélations', objects } });
  expect(imported.status()).toBe(201);
  return planBoard(page, (await imported.json()).board.id, steps);
}

/** Les mêmes commandes sur un tableau qui existe déjà. */
export async function planBoard(page, id, steps) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' };
  const path = `/api/boards/${id}`;
  const { revision, draftScope } = await (await page.request.get(path)).json();
  const patch = async (address, data) => {
    const response = await page.request.patch(path + address, { headers, data });
    expect(response.status()).toBe(200);
    return response.json();
  };
  let { outline } = await (await page.request.get(`${path}/presentation-outline`, { headers })).json();
  const pin = async step => {
    ({ outline } = await patch('/presentation-outline', { action: 'add', kind: step.type, objectId: step.id,
      observedRevision: revision, expectedVersion: outline.version, draftScope }));
  };
  for (const step of steps) await pin(step);
  const generation = step => outline.steps.find(item => item.id === step.id).generation;
  return { id, path, headers, draftScope, pin,
    cover: (action, step) => patch('/presentation-outline/covers', { action, objectId: step.id, generation: generation(step), draftScope }),
    instruct: (step, text) => patch('/presentation-outline/instructions', { objectId: step.id, generation: generation(step), text,
      expectedVersion: null, expectedOutlineVersion: outline.version, observedRevision: revision, draftScope }) };
}

export async function openPlan(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  // Sous 840 px, le plan se range dans « Plus de commandes ».
  if (page.viewportSize().width < 840) {
    await page.getByRole('button', { name: /^Plus de commandes/u }).click();
    await page.getByRole('menuitem', { name: 'Plan de présentation', exact: true }).click();
  } else await page.getByRole('button', { name: 'Plan de présentation', exact: true }).click();
  const plan = presentationOutlinePanel(page);
  await expect(plan.getByRole('list', { name: 'Étapes du plan de présentation' })).toBeVisible();
  return plan;
}

/** La même page passe à une personne qui modifie sans animer : elle ne peut pas révéler une étape masquée. Rouvre le tableau à sa vue de départ. */
export async function continueAsEditor(page, id) {
  const credentials = { email: `${randomUUID()}@example.test`, password: randomUUID() };
  const guest = await page.context().browser().newContext({ baseURL: new URL(page.url()).origin, ignoreHTTPSErrors: true });
  try { expect((await guest.request.post('/api/auth/register', { data: { name: 'Noa Édition', ...credentials } })).status()).toBe(201); }
  finally { await guest.close(); }
  expect((await page.request.post(`/api/boards/${id}/share`, { data: { email: credentials.email, role: 'editor' } })).status()).toBe(200);
  expect((await page.request.post('/api/auth/login', { data: credentials })).status()).toBe(200);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}
