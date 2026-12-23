import { expect } from '@playwright/test';
import { presentationOutlinePanel } from './support.mjs';

/** Tableau dont le plan suit `steps`, avec les commandes de masquage et de consigne par l’API. */
export async function plannedBoard(page, objects, steps) {
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Révélations', objects } });
  expect(imported.status()).toBe(201);
  const { id } = (await imported.json()).board;
  return { id, ...await planSteps(page.request, `/api/boards/${id}`, headers, steps) };
}

/** Met `steps` au plan d’un tableau existant. */
export async function planSteps(request, path, headers, steps) {
  const { revision, draftScope } = await (await request.get(path, { headers })).json();
  const patch = async (address, data) => {
    const response = await request.patch(path + address, { headers, data });
    expect(response.status()).toBe(200);
    return response.json();
  };
  let { outline } = await (await request.get(`${path}/presentation-outline`, { headers })).json();
  for (const step of steps) {
    ({ outline } = await patch('/presentation-outline', { action: 'add', kind: step.type, objectId: step.id,
      observedRevision: revision, expectedVersion: outline.version, draftScope }));
  }
  const generation = step => outline.steps.find(item => item.id === step.id).generation;
  return { path, headers, draftScope,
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
  await expect(plan.getByRole('list', { name: 'Repères du plan de présentation' })).toBeVisible();
  return plan;
}
