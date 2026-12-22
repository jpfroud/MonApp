import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register, share, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

test('Kanban edits a shared card with keyboard and drag, preserves undo and opens its canvas object', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Léon Picard');
    await register(page, 'Marine Lambert');
    const legacy = { id: randomUUID(), type: 'card', text: 'Planifier la visite', x: 20, y: 40, w: 220, h: 120 };
    const locked = { ...legacy, id: randomUUID(), text: 'Valider le budget', x: 460, locked: true, cardStatus: 'done' };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Suivi de projet', objects: [legacy, locked] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const path = `/api/boards/${board.id}`;
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    async function kanban(view) {
      await view.getByRole('button', { name: 'Options du tableau', exact: true }).click();
      await showBoardOptionsGroup(view, 'Vues et présentation');
      await view.getByRole('button', { name: 'Vue Kanban', exact: true }).click();
      return view.getByRole('dialog', { name: 'Kanban du tableau' });
    }

    const owner = await kanban(page);
    const shared = await kanban(reader);
    const todo = owner.getByRole('region', { name: 'À faire', exact: true });
    const doing = owner.getByRole('region', { name: 'En cours', exact: true });
    const done = owner.getByRole('region', { name: 'Terminé', exact: true });
    const title = owner.getByRole('button', { name: legacy.text, exact: true });
    const status = owner.getByRole('combobox', { name: `État de ${legacy.text}`, exact: true });
    await expect(todo.getByRole('button', { name: legacy.text, exact: true })).toBeVisible();
    await expect(shared.getByRole('combobox', { name: `État de ${legacy.text}` })).toBeDisabled();
    await expect(owner.getByRole('combobox', { name: `État de ${locked.text}` })).toBeDisabled();
    await owner.getByRole('combobox', { name: `Priorité de ${legacy.text}` }).selectOption('high');
    await owner.getByLabel(`Échéance de ${legacy.text}`, { exact: true }).fill('2026-12-18');
    await status.selectOption('doing');
    await expect(doing.getByRole('button', { name: legacy.text, exact: true })).toBeVisible();
    await expect(title).toBeFocused();
    await expect(shared.getByRole('region', { name: 'En cours' }).getByRole('button', { name: legacy.text, exact: true })).toBeVisible();

    const card = doing.locator('article').filter({ hasText: legacy.text });
    await card.dragTo(done.locator('header'), { sourcePosition: { x: 12, y: 12 } });
    await expect(done.getByRole('button', { name: legacy.text, exact: true })).toBeVisible();
    const stored = async () => (await (await page.request.get(path)).json()).objects.find(object => object.id === legacy.id);
    await expect.poll(stored).toMatchObject({ cardStatus: 'done', cardPriority: 'high', cardDueDate: '2026-12-18', x: legacy.x, y: legacy.y });
    await title.click();
    await expect(owner).toHaveCount(0);
    const property = await showObjectProperties(page);
    await expect(property.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(legacy.text);
    await expect(property.getByRole('combobox', { name: 'État', exact: true })).toHaveValue('done');
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(stored).toMatchObject({ cardStatus: 'doing', cardPriority: 'high', cardDueDate: '2026-12-18' });
    await expect(shared.getByRole('region', { name: 'En cours' }).getByRole('button', { name: legacy.text, exact: true })).toBeVisible();

    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await kanban(page);
    await expect(status).toHaveValue('doing');
    await owner.getByRole('button', { name: 'Ajouter une carte · À faire' }).click();
    await expect(todo.getByRole('button', { name: 'Carte', exact: true })).toBeVisible();
  } finally { await context.close(); }
});
