import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { certificates, secureApp } from './secure-app.mjs';
import { createBoardByApi, registerByApi, sharingView } from './support.mjs';

test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const live = view => expect(view.locator('#connection-status')).toContainText('En direct');
/** Sur un tableau, la cloche et le profil sont dans le menu du compte. */
async function accountCommand(view, name) {
  await view.getByRole('button', { name: /^Mon compte/ }).click();
  await view.getByRole('menuitem', { name }).click();
}
const activity = view => view.getByRole('button', { name: /^Activité/ });

async function json(response, status = 200) {
  expect(response.status()).toBe(status);
  return response.json();
}

/** Un espace de travail, son propriétaire et les autres personnes, membres. */
async function workspace(owner, colleagues) {
  const { organization } = await json(await owner.request.post('/api/organizations', { data: { name: 'Studio' } }), 201);
  for (const colleague of colleagues) {
    const { token } = await json(await owner.request.post(`/api/organizations/${organization.id}/invites`), 201);
    await json(await colleague.request.post('/api/organization-invites/redeem', { data: { token } }));
  }
  const { space } = await json(await owner.request.post(`/api/organizations/${organization.id}/spaces`, { data: { name: 'Projets' } }), 201);
  return { organization, space };
}

test('a workspace member is proposed by name and enters at once, with the keyboard alone', async ({ browser }) => {
  await secureApp(browser, 3, async ([owner, zoe, luc]) => {
    const [ownEmail, , lucEmail] = await Promise.all([registerByApi(owner, 'Nour Haddad'), registerByApi(zoe, 'Zoé Lambert'), registerByApi(luc, 'Luc Petit')]);
    const { space } = await workspace(owner, [zoe, luc]);
    const { board } = await json(await owner.request.post('/api/boards', { data: { name: 'Plan de printemps', spaceId: space.id } }), 201);
    await owner.goto(`/?board=${board.id}`);
    await live(owner);
    await owner.locator('#share-board').click();
    const dialog = owner.getByRole('dialog', { name: /^Partager « /u });
    const field = dialog.getByRole('combobox', { name: 'Nom ou adresse e-mail', exact: true });
    const choices = dialog.getByRole('listbox', { name: 'Membres de l’espace' });

    await field.fill('zoe');
    await expect(choices.getByRole('option')).toHaveText([/^Zoé Lambert/]);
    await field.press('Escape');
    await expect(choices).toBeHidden();
    await expect(dialog).toBeVisible();
    await field.fill('zoé');
    await expect(choices.getByRole('option')).toHaveCount(1);
    await field.press('Enter');
    await expect(dialog.getByText('Zoé Lambert a maintenant accès au tableau.', { exact: true })).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await sharingView(dialog, 'people');
    await expect(dialog.getByRole('combobox', { name: 'Droit de Zoé Lambert', exact: true })).toHaveValue('editor');
    await sharingView(dialog, 'share');
    await zoe.goto(`/?board=${board.id}`);
    await live(zoe);

    // L’adresse complète d’un membre vaut son nom : aucun lien n’est préparé.
    await field.fill(lucEmail);
    await expect(choices.getByRole('option')).toHaveCount(1);
    await choices.getByRole('option').click();
    await sharingView(dialog, 'people');
    await expect(dialog.getByRole('combobox', { name: 'Droit de Luc Petit', exact: true })).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Invitations en attente' })).toHaveCount(0);
    await sharingView(dialog, 'share');

    // Une adresse contenue dans celle d’un membre reste celle d’une autre personne : Entrée l’invite, elle.
    const nearly = lucEmail.slice(1);
    await field.fill(nearly);
    await field.press('Enter');
    const pending = dialog.getByRole('group', { name: 'Invitations en attente' });
    await expect(pending.getByRole('listitem')).toHaveCount(1);
    await expect(pending).toContainText(nearly);

    // Une personne déjà présente se dit, même quand la page ne connaît pas son adresse ; aucun second lien n’est préparé.
    await field.fill(lucEmail);
    await expect(choices.getByRole('option')).toHaveCount(1);
    await field.press('Escape');
    await button(dialog, 'Inviter').click();
    await expect(dialog.getByRole('alert')).toHaveText('Luc Petit a déjà accès. Changez son droit dans la liste.');
    await expect(pending.getByRole('listitem')).toHaveCount(1);

    await field.fill(ownEmail);
    await button(dialog, 'Inviter').click();
    await expect(dialog.getByRole('alert')).toHaveText('Cette adresse est la vôtre.');
    await field.fill('Personne');
    await button(dialog, 'Inviter').click();
    await expect(dialog.getByRole('alert')).toContainText('ni une personne proposée, ni une adresse');
  });
});

test('access requests reach the bell within five seconds, are settled there, and the answer reaches the applicant', async ({ browser }) => {
  await secureApp(browser, 3, async ([owner, accepted, refused]) => {
    await Promise.all([registerByApi(owner, 'Nour Haddad'), registerByApi(accepted, 'Zoé Lambert'), registerByApi(refused, 'Luc Petit')]);
    const boardId = await createBoardByApi(owner, 'Atelier du port');
    await owner.goto('/');
    await expect(activity(owner)).toBeVisible();

    const ask = async (person, role) => {
      const { user } = await json(await person.request.get('/api/auth/me'));
      const response = await person.request.post(`/api/boards/${boardId}/access-requests`, { headers: { 'X-Canevif-Account': user.id }, data: { role } });
      expect(response.ok()).toBe(true);
    };
    await Promise.all([ask(accepted, 'editor'), ask(refused, 'viewer')]);
    await expect(activity(owner)).toHaveAccessibleName(/2/, { timeout: 5000 });

    await owner.goto(`/?board=${boardId}`);
    await live(owner);
    await expect(owner.locator('#share-board')).toHaveAccessibleName('Partager (demande d’accès en attente)');
    await accepted.goto('/');
    await expect(activity(accepted)).toBeVisible();

    await accountCommand(owner, /^Activité \(2 /);
    const inbox = owner.getByRole('dialog', { name: 'Activité' });
    const requests = inbox.getByRole('region', { name: 'Demandes d’accès' }).getByRole('listitem');
    await expect(requests).toHaveCount(2);
    await expect(requests.first()).toContainText('Atelier du port');
    await button(inbox, 'Refuser la demande de Luc Petit').click();
    await expect(requests).toHaveCount(1);
    await button(inbox, 'Accepter la demande de Zoé Lambert').click();
    await expect(inbox.getByRole('status').filter({ hasText: 'Zoé Lambert a maintenant accès à « Atelier du port ».' })).toBeVisible();
    await expect(requests).toHaveCount(0);
    await expect(owner.locator('#share-board')).toHaveAccessibleName('Partager');

    await expect(activity(accepted)).toHaveAccessibleName(/1/, { timeout: 5000 });
    await activity(accepted).click();
    await accepted.getByRole('dialog', { name: 'Activité' }).getByRole('button', { name: /^Atelier du port.*Votre demande est acceptée/ }).click();
    await live(accepted);
    await accepted.goto('/');
    await expect(activity(accepted)).toHaveAccessibleName('Activité');
    expect((await refused.request.get(`/api/boards/${boardId}`)).status()).toBe(404);
  });
});

test('a person changes their name for everyone, then their password, which ends their other sessions', async ({ browser }) => {
  await secureApp(browser, 3, async ([person, other, colleague]) => {
    const email = `${randomUUID()}@example.test`;
    const [former, next] = [`Qa-${randomUUID()}`, `Qa-${randomUUID()}`];
    await json(await person.request.post('/api/auth/register', { data: { name: 'Zoé Lambert', email, password: former } }), 201);
    await json(await other.request.post('/api/auth/login', { data: { email, password: former } }));
    await registerByApi(colleague, 'Luc Petit');
    const boardId = await createBoardByApi(person, 'Carnet');
    const { token } = await json(await person.request.post(`/api/boards/${boardId}/invite`, { data: { role: 'editor' } }), 201);
    await json(await colleague.request.post('/api/invites/redeem', { data: { token } }));
    await Promise.all([person, colleague].map(view => view.goto(`/?board=${boardId}`)));
    await Promise.all([person, colleague].map(live));

    await accountCommand(person, 'Mon profil');
    const profile = person.getByRole('dialog', { name: 'Mon profil' });
    await profile.getByLabel('Nom', { exact: true }).fill('Zoé Lambert-Roy');
    await button(profile, 'Enregistrer le nom').click();
    await expect(profile.getByRole('status')).toHaveText('Nom enregistré.');
    await expect(colleague.getByLabel(/Zoé Lambert-Roy/).first()).toBeVisible();

    const type = async (current, wanted, again = wanted) => {
      await profile.getByLabel('Mot de passe actuel').fill(current);
      await profile.getByLabel('Nouveau mot de passe').fill(wanted);
      await profile.getByLabel('Répétez le nouveau').fill(again);
      await button(profile, 'Changer le mot de passe').click();
    };
    await type(former, 'court');
    await expect(profile.getByRole('alert')).toContainText('au moins 8 caractères');
    await type(former, next, former);
    await expect(profile.getByRole('alert')).toContainText('diffèrent');
    await type('Mauvais-mot-de-passe', next);
    await expect(profile.getByRole('alert')).toContainText('incorrect');
    expect((await json(await other.request.get('/api/auth/me'))).user.email).toBe(email);
    await type(former, next);
    await expect(profile.getByRole('status')).toHaveText('Mot de passe changé. Votre autre session est fermée.');
    expect((await other.request.get('/api/boards')).status()).toBe(401);
    expect((await other.request.post('/api/auth/login', { data: { email, password: former } })).status()).toBe(401);
    await json(await other.request.post('/api/auth/login', { data: { email, password: next } }));
  });
});
