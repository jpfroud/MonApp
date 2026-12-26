import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi, sharingView } from './support.mjs';

const sharing = page => page.getByRole('dialog', { name: /^Partager « /u });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const accountOf = async page => (await (await page.request.get('/api/auth/me')).json()).user.id;

// Sous WebKit, une réponse tenue par la page ne passe pas devant le service worker.
test.use({ serviceWorkers: 'block' });

async function openSharing(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('#share-board').click();
  return sharing(page);
}

async function recordCopies(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) { window.copiedBoardLink = text; } } });
  });
}

test('the board link is private, people are invited with their own right and invitation options open from the keyboard', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  try {
    const member = await memberContext.newPage();
    const memberEmail = await registerByApi(member, 'Noa Atelier');
    await registerByApi(page, 'Sam Organisation');
    const boardId = await createBoardByApi(page, 'Atelier privé');
    await page.setViewportSize({ width: 414, height: 800 });
    await recordCopies(page);

    const dialog = await openSharing(page, boardId);
    const copy = button(dialog, 'Copier le lien');
    await expect(copy).toHaveAccessibleDescription('Seules les personnes ajoutées au tableau peuvent l’ouvrir.');
    const anyone = dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const visitorUnavailable = 'Fermé : les liens sans compte demandent HTTPS, et ce Canevif s’ouvre en HTTP. La personne qui l’exploite peut l’installer en HTTPS.';
    await expect(anyone.getByText(visitorUnavailable, { exact: true })).toBeVisible();
    await expect(anyone.getByRole('combobox')).toHaveCount(0);
    await copy.click();
    await expect(button(dialog, 'Lien copié')).toBeVisible();
    const copied = await page.evaluate(() => window.copiedBoardLink);
    expect(copied).toBe(new URL(`/?board=${boardId}`, baseURL).href);
    await member.goto(copied);
    await expect(member.getByRole('alert')).toContainText('Tableau introuvable');

    const direct = dialog.getByRole('region', { name: 'Inviter des personnes', exact: true });
    const role = direct.getByRole('combobox', { name: 'Rôle', exact: true });
    await role.selectOption({ label: 'Peut commenter' });
    const advanced = button(dialog, 'Réglages avancés');
    const createInvitation = button(dialog, 'Créer un lien d’invitation');
    await expect(createInvitation).toHaveCount(0);
    await advanced.press('Enter');
    const invitationRole = dialog.getByRole('combobox', { name: 'Rôle de l’invitation', exact: true });
    await expect(button(dialog, 'Retour')).toBeFocused();
    // Trois onglets, au clavier comme à la souris ; un seul montre ses réglages.
    const tab = name => dialog.getByRole('tab', { name, exact: true });
    await expect(dialog.getByRole('tab')).toHaveText(['Lien visiteur', 'Invitations', 'Tableau']);
    await expect(invitationRole).toHaveCount(0);
    await tab('Lien visiteur').press('ArrowLeft');
    await expect(tab('Tableau')).toBeFocused();
    await expect(dialog.getByRole('heading', { name: 'Propriété du tableau', exact: true })).toBeVisible();
    await tab('Tableau').press('ArrowLeft');
    await expect(tab('Invitations')).toHaveAttribute('aria-selected', 'true');
    await expect(invitationRole).toHaveValue('editor');
    await invitationRole.selectOption('viewer');
    await createInvitation.press('Enter');
    const invitation = dialog.getByRole('textbox', { name: 'Invitation · Peut voir', exact: true });
    await expect(invitation).toHaveValue(/#invite=[a-f0-9]{64}$/u);
    await expect(invitation).toBeFocused();
    await button(dialog, 'Retour').press('Enter');
    await expect(createInvitation).toHaveCount(0);
    await expect(advanced).toBeFocused();
    await expect(role).toHaveValue('commenter');

    await direct.getByLabel('Adresse e-mail').fill(memberEmail);
    await direct.getByLabel('Adresse e-mail').press('Enter');
    await expect(dialog.getByText('Noa Atelier a maintenant accès au tableau.', { exact: true })).toBeVisible();
    await sharingView(dialog, 'people');
    await expect(dialog.getByText(memberEmail, { exact: true })).toBeVisible();
    await member.goto(copied);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await member.locator('#share-board').click();
    const memberDialog = sharing(member);
    await expect(memberDialog.getByText('Votre rôle Commentateur', { exact: true })).toBeVisible();
    await expect(button(memberDialog, 'Copier le lien')).toBeVisible();
    await expect(memberDialog.getByText(visitorUnavailable, { exact: true })).toHaveCount(0);
    await expect(memberDialog.getByText('Réglages avancés', { exact: true })).toHaveCount(0);
    await expect(button(memberDialog, 'Inviter')).toHaveCount(0);
    await expect(memberDialog.getByRole('combobox', { name: /^Droit/u })).toHaveCount(0);
  } finally { await memberContext.close(); }
});

test('several addresses are invited at once, an unknown one stays to correct, then a right changes and an access ends on its own line', async ({ page, browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  try {
    const [first, second] = await Promise.all(contexts.map(context => context.newPage()));
    const [firstEmail, secondEmail] = await Promise.all([registerByApi(first, 'Alix Terrain'), registerByApi(second, 'Bao Support')]);
    await registerByApi(page, 'Charlie Propriété');
    const boardId = await createBoardByApi(page, 'Atelier partagé');
    const dialog = await openSharing(page, boardId);
    const unknown = `${randomUUID()}@example.test`;
    const addresses = dialog.getByLabel('Adresse e-mail');
    await addresses.fill(`${firstEmail}, ${unknown}, ${secondEmail}`);
    await button(dialog, 'Inviter').click();
    await expect(dialog.getByRole('alert')).toHaveText(`Non ajoutée : ${unknown}. Aucun compte accessible ne correspond à cette adresse.`);
    await expect(addresses).toHaveValue(unknown);
    await sharingView(dialog, 'people');
    await expect(dialog.getByText(firstEmail, { exact: true })).toBeVisible();
    await expect(dialog.getByText(secondEmail, { exact: true })).toBeVisible();

    await first.goto(`/?board=${boardId}`);
    await expect(first.locator('#connection-status')).toContainText('En direct');
    const tools = first.getByRole('button', { name: /^Post-it/u }).first();
    await expect(tools).toBeEnabled();
    await dialog.getByRole('combobox', { name: 'Droit de Alix Terrain', exact: true }).selectOption({ label: 'Peut voir' });
    await expect(dialog.getByText('Droit de Alix Terrain modifié.', { exact: true })).toBeVisible();
    await first.locator('#share-board').click();
    await expect(sharing(first).getByText('Votre rôle Lecteur', { exact: true })).toBeVisible();

    // « Peut animer » donne d’un geste le droit de modifier et l’animation ; un autre choix les retire tous les deux.
    const right = dialog.getByRole('combobox', { name: 'Droit de Alix Terrain', exact: true });
    const animates = first.getByRole('button', { name: 'Animer', exact: true });
    await right.selectOption({ label: 'Peut animer' });
    await expect(right.locator('option:checked')).toHaveText('Peut animer');
    await expect(sharing(first).getByText('Votre rôle Animateur', { exact: true })).toBeVisible();
    await sharing(first).getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(animates).toBeVisible();
    await expect(tools).toBeEnabled();
    await expect(right).toBeEnabled();
    await right.selectOption({ label: 'Peut commenter' });
    await expect(right.locator('option:checked')).toHaveText('Peut commenter');
    await expect(animates).toHaveCount(0);
    await first.locator('#share-board').click();
    await expect(sharing(first).getByText('Votre rôle Commentateur', { exact: true })).toBeVisible();

    await button(dialog, 'Retirer l’accès de Bao Support').click();
    const confirmation = dialog.getByRole('group', { name: 'Retirer l’accès de Bao Support ?', exact: true });
    await button(confirmation, 'Annuler').click();
    await expect(confirmation).toHaveCount(0);
    await button(dialog, 'Retirer l’accès de Bao Support').click();
    await button(confirmation, 'Retirer l’accès').click();
    await expect(dialog.getByText(secondEmail, { exact: true })).toHaveCount(0);
    expect((await second.request.get(`/api/boards/${boardId}`)).status()).toBe(404);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('a right changed elsewhere is refused and reported without overwriting it', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const email = await registerByApi(member, 'Dany Essai');
    const memberId = await accountOf(member);
    await registerByApi(page, 'Eden Propriété');
    const boardId = await createBoardByApi(page, 'Atelier concurrent');
    const path = `/api/boards/${boardId}/share`;
    expect((await page.request.post(path, { data: { email, role: 'editor' } })).status()).toBe(200);
    const headers = { 'X-Canevif-Account': await accountOf(page) };
    const dialog = await openSharing(page, boardId);
    const right = dialog.getByRole('combobox', { name: 'Droit de Dany Essai', exact: true });
    await sharingView(dialog, 'people');
    await expect(right).toHaveValue('editor');
    // Un autre onglet du propriétaire répond juste avant : la fenêtre ne doit pas écraser ce choix.
    await page.route(`**${path}`, async route => {
      expect((await page.request.patch(path, { headers, data: { userId: memberId, role: 'viewer', expectedRole: 'editor' } })).status()).toBe(200);
      await route.continue();
    }, { times: 1 });
    await right.selectOption('commenter');
    await expect(dialog.getByRole('alert')).toHaveText('Cet accès a changé entre-temps. Vérifiez la liste, puis recommencez.');
    await expect(right).toHaveValue('viewer');
  } finally { await context.close(); }
});

test('from the home page, a right that takes two steps tells how far it went, and lowering it takes only one', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const email = await registerByApi(member, 'Dany Essai');
    const memberId = await accountOf(member);
    await registerByApi(page, 'Eden Propriété');
    const boardId = await createBoardByApi(page, 'Atelier partagé');
    await grantByApi(page, boardId, email, 'viewer');
    const kept = async () => {
      const { role, facilitator = false } = (await (await page.request.get(`/api/boards/${boardId}?metadata=1`)).json()).members.find(item => item.userId === memberId);
      return { role, facilitator };
    };
    await page.goto('/');
    await button(page, 'Actions de « Atelier partagé »').click();
    await page.getByRole('menuitem', { name: 'Partager', exact: true }).click();
    const dialog = sharing(page);
    const right = dialog.getByRole('combobox', { name: 'Droit de Dany Essai', exact: true });
    await sharingView(dialog, 'people');
    await expect(right).toHaveValue('viewer');

    const designation = `**/api/boards/${boardId}/facilitators/${memberId}`;
    const refusal = 'Un tableau accepte 50 animateurs au plus.';
    await page.route(designation, route => route.fulfill({ status: 409, json: { code: 'facilitator_limit', message: refusal } }), { times: 1 });
    await right.selectOption('facilitator');
    await expect(dialog.getByText('Dany Essai peut maintenant modifier le tableau.', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveText(refusal);
    await expect(right).toHaveValue('editor');
    expect(await kept()).toEqual({ role: 'editor', facilitator: false });

    const changed = dialog.getByText('Droit de Dany Essai modifié.', { exact: true });
    await right.selectOption('facilitator');
    await expect(changed).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(right).toHaveValue('facilitator');
    expect(await kept()).toEqual({ role: 'editor', facilitator: true });

    // Perdre le droit de modifier retire l’animation du même coup : rien ne peut rester à moitié fait.
    const designations = [];
    page.on('request', request => { if (request.url().includes('/facilitators/')) designations.push(request.method()); });
    await right.selectOption('commenter');
    await expect(right).toHaveValue('commenter');
    await expect(changed).toBeVisible();
    expect(await kept()).toEqual({ role: 'commenter', facilitator: false });
    expect(designations).toEqual([]);

    // La réponse se perd, le changement est fait : la liste le montre au lieu de l’ancien droit.
    await page.route(`**/api/boards/${boardId}/share`, async route => {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    }, { times: 1 });
    await right.selectOption('viewer');
    await expect(dialog.getByRole('alert')).toHaveText('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.');
    await expect(right).toHaveValue('viewer');
  } finally { await context.close(); }
});

test('someone who edits through their salon can be asked to facilitate, and goes back to editing', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const email = await registerByApi(member, 'Dany Essai');
    const memberId = await accountOf(member);
    await registerByApi(page, 'Eden Propriété');
    const send = async (view, method, path, data) => {
      const response = await view.request.fetch(`/api${path}`, { method, ...(data && { data }) });
      expect(response.ok(), path).toBe(true);
      return response.json();
    };
    const { organization } = await send(page, 'POST', '/organizations', { name: 'Atelier commun' });
    const { space } = await send(page, 'POST', `/organizations/${organization.id}/spaces`, { name: 'Conception' });
    const { token } = await send(page, 'POST', `/organizations/${organization.id}/invites`);
    await send(member, 'POST', '/organization-invites/redeem', { token });
    await send(page, 'PUT', `/spaces/${space.id}/members/${memberId}`, { role: 'editor' });
    const { board } = await send(page, 'POST', '/boards', { name: 'Tableau du salon', spaceId: space.id });

    const dialog = await openSharing(page, board.id);
    const right = dialog.getByRole('combobox', { name: 'Droit de Dany Essai', exact: true });
    await sharingView(dialog, 'people');
    await expect(dialog.getByText('Salon · Éditeur', { exact: true })).toBeVisible();
    await expect(right.getByRole('option')).toHaveText(['Peut animer', 'Peut modifier']);
    await expect(right).toHaveValue('editor');
    for (const [choice, facilitator] of [['facilitator', true], ['editor', undefined]]) {
      await right.selectOption(choice);
      await expect(right).toHaveValue(choice);
      await expect(dialog.getByText('Droit de Dany Essai modifié.', { exact: true })).toBeVisible();
      const { members } = await send(page, 'GET', `/boards/${board.id}?metadata=1`);
      expect(members.find(({ userId }) => userId === memberId).facilitator).toBe(facilitator);
    }

    // Un droit donné en propre s’ajoute à celui du salon : l’abaisser retire l’animation en une seule fois.
    await grantByApi(page, board.id, email, 'editor');
    await openSharing(page, board.id);
    await sharingView(dialog, 'people');
    const direct = dialog.getByRole('combobox', { name: 'Droit direct de Dany Essai', exact: true });
    const changes = [];
    page.on('request', request => {
      const [, change] = /\/(share|facilitators)(?:\/|$)/u.exec(new URL(request.url()).pathname) ?? [];
      if (change && request.method() !== 'GET') changes.push(change);
    });
    for (const [choice, facilitator, sent] of [['facilitator', true, ['facilitators']], ['commenter', undefined, ['share']],
      ['facilitator', true, ['facilitators']], ['editor', undefined, ['facilitators', 'share']]]) {
      changes.length = 0;
      await direct.selectOption(choice);
      await expect(direct).toHaveValue(choice);
      await expect(dialog.getByText('Droit de Dany Essai modifié.', { exact: true })).toBeVisible();
      const { members } = await send(page, 'GET', `/boards/${board.id}?metadata=1`);
      expect(members.find(({ userId }) => userId === memberId).facilitator).toBe(facilitator);
      expect(changes).toEqual(sent);
    }
  } finally { await context.close(); }
});

test('from the library, a right changed elsewhere is read again, then the keyboard applies one right at a time', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const email = await registerByApi(member, 'Dany Essai');
    const memberId = await accountOf(member);
    await registerByApi(page, 'Eden Propriété');
    const boardId = await createBoardByApi(page, 'Atelier rangé');
    const path = `/api/boards/${boardId}/share`;
    expect((await page.request.post(path, { data: { email, role: 'editor' } })).status()).toBe(200);
    const headers = { 'X-Canevif-Account': await accountOf(page) };
    const roleOf = async () => (await (await page.request.get(`/api/boards/${boardId}?metadata=1`)).json()).members.find(item => item.userId === memberId).role;
    await page.goto('/');
    await button(page, 'Actions de « Atelier rangé »').click();
    await page.getByRole('menuitem', { name: 'Partager', exact: true }).click();
    const dialog = sharing(page);
    const right = dialog.getByRole('combobox', { name: 'Droit de Dany Essai', exact: true });
    await sharingView(dialog, 'people');
    await expect(right).toHaveValue('editor');
    expect((await page.request.patch(path, { headers, data: { userId: memberId, role: 'viewer', expectedRole: 'editor' } })).status()).toBe(200);
    await right.selectOption('commenter');
    await expect(dialog.getByRole('alert')).toHaveText('Cet accès a changé entre-temps. Vérifiez la liste, puis recommencez.');
    await expect(right).toHaveValue('viewer');

    await right.focus();
    await right.press('ArrowUp');
    await expect(dialog.getByText('Entrée pour appliquer', { exact: true })).toBeVisible();
    await right.press('ArrowUp');
    await expect(right).toHaveValue('editor');
    expect(await roleOf()).toBe('viewer');
    await right.press('Enter');
    await expect(dialog.getByText('Droit de Dany Essai modifié.', { exact: true })).toBeVisible();
    await expect(right).toBeFocused();
    expect(await roleOf()).toBe('editor');
  } finally { await context.close(); }
});
