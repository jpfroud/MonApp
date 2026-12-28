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

test('une échéance tapée chiffre par chiffre ne part qu’entière, et se vide si on le demande', async ({ page, browserName }) => {
  await register(page, 'Marine Dates');
  const object = { id: randomUUID(), type: 'card', text: 'Rendre le dossier', x: 20, y: 40, w: 220, h: 120, cardDueDate: '2026-12-31' };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Dates', objects: [object] } })).json();
  const sent = [];
  page.on('websocket', socket => socket.on('framesent', ({ payload }) => {
    const { op } = JSON.parse(String(payload));
    if (op?.patch && 'cardDueDate' in op.patch) sent.push(op.patch.cardDueDate);
  }));
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await showBoardOptionsGroup(page, 'Vues et présentation');
  await page.getByRole('button', { name: 'Vue Kanban', exact: true }).click();
  const due = page.getByLabel(`Échéance de ${object.text}`, { exact: true });
  const stored = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects[0].cardDueDate ?? null;
  // Le champ a trois parties ; l’année est la dernière en français, dans les trois moteurs.
  const year = async () => {
    await due.focus();
    if (browserName === 'webkit') return due.evaluate(field => field.type);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
  };
  if (browserName === 'webkit') {
    // Ce WebKit n’offre pas de parties au clavier : ses changements successifs sont rejoués, après une vraie touche.
    await due.focus();
    await page.keyboard.press('2');
    for (const value of ['0002-12-31', '0020-12-31', '0202-12-31', '2027-12-31']) await due.evaluate((field, value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  } else {
    await year();
    for (const digit of '2027') { await page.keyboard.press(digit); await page.waitForTimeout(80); }
  }
  await page.waitForTimeout(300);
  expect(sent).toEqual([]);
  await due.blur();
  await expect.poll(stored).toBe('2027-12-31');
  // Firefox annonce parfois l’envoi à l’essai après que le serveur l’a enregistré.
  await expect.poll(() => sent).toEqual(['2027-12-31']);
  await expect(due).toHaveValue('2027-12-31');
  // Une année à moitié tapée n’efface rien.
  if (browserName !== 'webkit') {
    await year();
    await page.keyboard.press('1');
    await due.blur();
    await page.waitForTimeout(300);
    await expect(due).toHaveValue('2027-12-31');
    expect(sent).toHaveLength(1);
  }
  // Vidé ou choisi sans le clavier, comme depuis le calendrier, le changement part aussitôt.
  await due.fill('');
  await expect.poll(stored).toBe(null);
});
