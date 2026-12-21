import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

export function expectedDownloadFilename(filename, browserName) {
  // Linux WebKit converts spaces to underscores in its suggested download name.
  return browserName === 'webkit' && process.platform === 'linux' ? filename.replace(/ /gu, '_') : filename;
}

export async function register(page, name, entry = '/', landing = '#create-board') {
  const email = `${randomUUID()}@example.test`;
  await page.goto(entry);
  await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
  await page.getByLabel('Nom', { exact: true }).fill(name);
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: false }).fill(`Qa-${randomUUID()}`);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.locator(landing)).toBeVisible();
  return email;
}

export async function registerByApi(page, name) {
  const email = `${randomUUID()}@example.test`;
  const response = await page.request.post('/api/auth/register', { data: { name, email, password: `Qa-${randomUUID()}` } });
  expect(response.status()).toBe(201);
  return email;
}

// Some established scenarios exercise the initial Plan, or use coordinates measured
// with the horizontal dock. Give those accounts the real, explicit local preferences.
export async function useLegacyCanvasLayout(page) {
  const response = await page.request.get('/api/auth/me');
  expect(response.ok()).toBe(true);
  const { user } = await response.json();
  expect(user?.id).toBeTruthy();
  const preferences = { origin: new URL(response.url()).origin, userId: user.id };
  const seed = ({ origin, userId }) => {
    if (location.origin !== origin) return;
    for (const [key, value] of [
      [`monapp.canvas-dock-placement.v1:${userId}`, 'bottom'],
      [`monapp.canvas-startup-panel.v1:${userId}`, 'outline'],
    ]) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }
  };
  await page.addInitScript(seed, preferences);
  if (new URL(page.url()).origin === preferences.origin) await page.evaluate(seed, preferences);
}

export async function registerByApiWithLegacyCanvasLayout(page, name) {
  const email = await registerByApi(page, name);
  await useLegacyCanvasLayout(page);
  return email;
}

export async function registerWithLegacyCanvasLayout(page, name, entry = '/', landing = '#create-board') {
  const email = await register(page, name, entry, landing);
  await useLegacyCanvasLayout(page);
  return email;
}

export async function grantByApi(page, boardId, email, role) {
  const response = await page.request.post(`/api/boards/${boardId}/share`, { data: { email, role } });
  expect(response.ok()).toBe(true);
}

export async function createBoardByApi(page, name) {
  const response = await page.request.post('/api/boards', { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

export async function replaceThroughMember(page, boardId, object) {
  return page.evaluate(async ({ boardId, object }) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = 'wss:';
    const socket = new WebSocket(url);
    const remove = { id: crypto.randomUUID(), kind: 'delete', objectId: object.id };
    const insert = { id: crypto.randomUUID(), kind: 'create', object };
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Member replacement timed out')), 5000);
        const finish = (error, revision) => {
          clearTimeout(timer);
          if (error) reject(error);
          else resolve(revision);
        };
        let draftScope;
        const send = op => socket.send(JSON.stringify({ type: 'op', draftScope, op }));
        socket.addEventListener('error', () => finish(new Error('Member connection interrupted')), { once: true });
        socket.addEventListener('message', ({ data }) => {
          const entry = JSON.parse(data);
          if (entry.type === 'snapshot') { draftScope = entry.draftScope; send(remove); return; }
          if (entry.type === 'error' && [remove.id, insert.id].includes(entry.opId)) {
            finish(new Error(`Member replacement refused: ${entry.code}`));
            return;
          }
          const operations = entry.type === 'ops' ? entry.operations : entry.type === 'op' ? [entry] : [];
          for (const { op, revision } of operations) {
            if (op.id === remove.id) send(insert);
            if (op.id === insert.id) finish(undefined, revision);
          }
        });
      });
    } finally { socket.close(); }
  }, { boardId, object });
}

export async function showObjectProperties(page, section) {
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  if (!await properties.isVisible()) {
    const views = page.getByRole('group', { name: 'Vues du tableau', exact: true });
    if (!await views.isVisible()) await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await views.getByRole('button', { name: 'Propriétés', exact: true }).click();
  }
  if (section) {
    const title = properties.locator('summary').getByText(section, { exact: true });
    if (!await title.evaluate(element => element.closest('details').open)) await title.click();
  }
  return properties;
}

export async function chooseLibraryImport(page, format) {
  await page.getByRole('button', { name: 'Importer', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Choisir un format d’import', exact: true });
  await chooser.getByRole('button', { name: format, exact: true }).click();
}

export async function setCanvasWheelMode(page, mode) {
  await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  await page.getByRole('button', { name: 'Navigation du canevas', exact: true }).click();
  await page.getByRole('combobox', { name: 'Périphérique de navigation' }).selectOption(mode);
  await page.getByRole('button', { name: 'Terminé', exact: true }).click();
}

export async function showBoardOptionsGroup(view, name, input = 'click') {
  const panel = view.locator('#board-options-panel');
  await expect(panel).toBeVisible();
  const current = await panel.getAttribute('aria-label');
  if (current === name) return panel;
  if (current !== 'Options du tableau') {
    await panel.getByRole('button', { name: 'Retour aux options du tableau', exact: true }).click();
  }
  const group = panel.getByRole('button', { name, exact: true });
  if (input === 'keyboard') await group.press('Enter');
  else if (input === 'touch') await group.tap();
  else await group.click();
  await expect(panel).toHaveAttribute('aria-label', name);
  return panel;
}

export function outlineActionsTrigger(plan, label) {
  return plan.getByRole('button', { name: `Actions pour ${label}`, exact: true });
}

export function presentationOutlinePanel(page) {
  return page.getByRole(page.viewportSize().width < 840 ? 'dialog' : 'complementary', { name: 'Plan de présentation', exact: true });
}

export async function openOutlineActions(plan, label, input = 'click') {
  const trigger = outlineActionsTrigger(plan, label);
  if (input === 'keyboard') await trigger.press('Enter');
  else await trigger.click();
  return plan.page().getByRole('menu', { name: `Actions pour ${label}`, exact: true });
}

export async function chooseOutlineAction(plan, label, action, input = 'click') {
  const menu = await openOutlineActions(plan, label, input);
  const item = menu.getByRole('menuitem', { name: action, exact: true });
  if (input === 'keyboard') await item.press('Enter');
  else await item.click();
}

export async function makeBoard(page, name) {
  await page.locator('#create-board').click();
  await page.getByLabel('Nom du tableau').fill(name);
  await page.getByRole('button', { name: 'Créer le tableau', exact: true }).click();
  await expect(page.locator('#board-app')).toBeVisible();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const id = new URL(page.url()).searchParams.get('board');
  expect(id).toBeTruthy();
  return id;
}

export async function share(page, email, role) {
  await page.locator('#share-board').click();
  const dialog = page.getByRole('dialog', { name: 'Partager le tableau' });
  await dialog.getByLabel('Adresse e-mail').fill(email);
  await dialog.locator('select[name="role"]').selectOption(role);
  await dialog.getByRole('button', { name: 'Donner accès' }).click();
  await expect(dialog.getByText(email)).toBeVisible();
  await dialog.getByRole('button', { name: 'Terminé', exact: true }).click();
}

export async function openBoardHistory(page) {
  const options = page.locator('#board-options-panel');
  if (!await options.isVisible()) await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
  const back = options.getByRole('button', { name: 'Retour aux options du tableau', exact: true });
  if (await back.isVisible()) await back.click();
  await options.getByRole('button', { name: 'Historique', exact: true }).click();
}
