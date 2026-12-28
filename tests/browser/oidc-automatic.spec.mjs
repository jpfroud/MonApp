import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseAccountCommand } from './home-support.mjs';
import { runWithProvider as run } from './oidc-support.mjs';

const home = page => page.getByRole('heading', { name: 'Accueil', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const local = page => button(page, 'Se connecter');
const manual = page => button(page, 'Se connecter avec mon organisation');
const email = 'personne@example.test';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function who(page) {
  return (await (await page.request.get('/api/auth/me')).json()).user;
}

test('ouverture directe, session existante, déconnexion volontaire et nouvelle arrivée', async ({ browser }) => {
  await run(browser, async ({ tab, state, origin }) => {
    const page = await tab();
    await page.goto('/');
    await expect(home(page)).toBeVisible();
    const first = await who(page);
    expect(first.email).toBe(email);
    expect(state.automatic).toBe(true);
    expect(state.starts).toBe(1);
    expect(page.url()).toBe(origin + '/');
    await page.reload();
    await expect(home(page)).toBeVisible();
    expect(state.attempts).toBe(1);
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(local(page)).toBeVisible();
    await expect(manual(page)).toBeVisible();
    await page.reload();
    await expect(manual(page)).toBeVisible();
    expect(await who(page)).toBeNull();
    expect(state.starts).toBe(1);
    state.claims = { ...state.claims, email: 'changement@example.test' };
    const next = await tab();
    await next.goto('/');
    await expect(home(next)).toBeVisible();
    expect(await who(next)).toEqual(first);
    expect(state.attempts).toBe(2);
  });
});

test('association explicite après collision, tableaux inchangés, deux méthodes de connexion', async ({ browser }) => {
  await run(browser, async ({ tab, post, state }) => {
    const owner = await tab();
    const password = randomUUID();
    const { user } = await post(owner, '/auth/register', { email, password, name: 'Compte local' });
    const name = 'Tableau de la première équipe';
    await post(owner, '/boards', { name }, user.id);
    const page = await tab();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/');
    const confirm = button(page, 'Associer et se connecter');
    await expect(confirm).toBeVisible();
    expect(await who(page)).toBeNull();
    await button(page, 'Annuler').click();
    await expect(local(page)).toBeVisible();
    await page.reload();
    await expect(manual(page)).toBeVisible();
    expect(state.starts).toBe(1);
    await manual(page).click();
    await expect(confirm).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    const field = page.getByLabel('Mot de passe', { exact: true });
    await field.fill(randomUUID());
    await confirm.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(field).toHaveValue('');
    expect(await who(page)).toBeNull();
    await field.fill(password);
    await confirm.click();
    await expect(home(page)).toBeVisible();
    expect(await who(page)).toEqual(user);
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    const returning = await tab();
    await returning.goto('/');
    await expect(home(returning)).toBeVisible();
    expect(await who(returning)).toEqual(user);
    const other = await tab();
    await other.goto('/?login=local');
    await expect(manual(other)).toBeVisible();
    await other.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    await other.getByLabel('Mot de passe', { exact: true }).fill(password);
    await local(other).click();
    await expect(home(other)).toBeVisible();
    expect(await who(other)).toEqual(user);
    expect(state.attempts).toBe(3);
  });
});

test('l’identité associée se signale, se voit dans « Mon compte » et se retire en fermant les autres sessions', async ({ browser }, testInfo) => {
  await run(browser, async ({ tab, post, state }) => {
    const owner = await tab();
    const password = randomUUID();
    await post(owner, '/auth/register', { email, password, name: 'Compte local' });
    const linked = await tab();
    await linked.goto('/');
    await linked.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    await linked.getByLabel('Mot de passe', { exact: true }).fill(password);
    await button(linked, 'Associer et se connecter').click();
    await expect(home(linked)).toBeVisible();

    await owner.goto('/');
    const notice = owner.getByText(/a été associée à votre compte le/u);
    await expect(notice).toBeVisible();
    await owner.screenshot({ path: testInfo.outputPath('avis.png') });
    await button(owner, 'C’est bien moi').click();
    await expect(notice).toBeHidden();
    await owner.reload();
    await expect(home(owner)).toBeVisible();
    await expect(notice).toBeHidden();

    await owner.goto('/#compte=profil');
    await expect(owner.getByRole('checkbox', { name: /Retirer aussi l’identité/u })).toBeChecked();
    const section = owner.getByRole('region', { name: 'Identité d’organisation associée' });
    await expect(section).toContainText('associée le');
    await owner.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => owner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await owner.screenshot({ path: testInfo.outputPath('compte.png'), fullPage: true });
    await section.getByLabel('Votre mot de passe, pour la retirer').fill(randomUUID());
    await button(section, 'Retirer cette identité').click();
    await expect(section.getByRole('alert')).toBeVisible();
    await section.getByLabel('Votre mot de passe, pour la retirer').fill(password);
    await button(section, 'Retirer cette identité').click();
    await expect(owner.getByText(/Identité retirée\..*autre session est fermée/u)).toBeVisible();
    await expect(section).toBeHidden();
    expect(await who(linked)).toBeNull();
    expect((await who(owner)).email).toBe(email);
    // La même identité ne rentre plus sans le mot de passe.
    const back = await tab();
    await back.goto('/');
    await expect(button(back, 'Associer et se connecter')).toBeVisible();
    expect(await who(back)).toBeNull();
    expect(state.attempts).toBe(2);
  });
});

test('annulation, signature refusée et panne de démarrage reviennent au formulaire sans relance', async ({ browser }) => {
  await run(browser, async ({ tab, state }) => {
    for (const [index, reason] of ['cancel', 'failed', 'network'].entries()) {
      state.cancel = reason === 'cancel';
      state.failed = reason === 'failed';
      const page = await tab();
      if (reason === 'network') await page.route('**/api/auth/oidc/start', route => route.abort());
      await page.goto('/');
      await expect(manual(page)).toBeVisible();
      await expect(local(page)).toBeVisible();
      expect(await who(page)).toBeNull();
      await page.reload();
      await expect(manual(page)).toBeVisible();
      expect(state.starts).toBe(Math.min(index + 1, 2));
      expect(state.attempts).toBe(state.starts);
    }
  });
});

test('lien invité ouvert directement en lecture sans passer chez le fournisseur', async ({ browser }) => {
  await run(browser, async ({ tab, post, state }) => {
    const owner = await tab();
    await owner.goto('/');
    await expect(home(owner)).toBeVisible();
    const user = await who(owner);
    const name = 'Atelier visiteurs';
    const { board } = await post(owner, '/boards', { name }, user.id);
    const grant = await post(owner, '/boards/' + board.id + '/visitor-link', { durationHours: 1 }, user.id);
    const visitor = await tab();
    await visitor.goto('/visiteur#visiteur=' + grant.token);
    await button(visitor, 'Entrer en visiteur').click();
    await expect(visitor.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(await who(visitor)).toBeNull();
    expect(state.attempts).toBe(1);
    expect(state.starts).toBe(1);
  });
});

test('un fournisseur sans indicateur de vérification doit reconfirmer le sujet avant l’association locale', async ({ browser }) => {
  await run(browser, async ({ tab, state, post }) => {
    const owner = await tab();
    const password = randomUUID();
    const { user } = await post(owner, '/auth/register', { email, password, name: 'Compte local' });
    state.claims = { name: 'Camille Essai', email };
    const page = await tab();
    await page.goto('/');
    const confirm = button(page, 'Associer et se connecter');
    await expect(confirm).toBeVisible();
    await expect(page.getByText('Camille Essai', { exact: true })).toBeVisible();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    await expect(page.getByText(/^https:\/\/127\.0\.0\.1:[0-9]+\/realm$/)).toBeVisible();
    expect(state.attempts).toBe(2);
    expect(state.automatic).toBe(false);
    expect(await who(page)).toBeNull();
    await page.getByLabel('Adresse e-mail', { exact: true }).fill(email);
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await confirm.click();
    await expect(home(page)).toBeVisible();
    expect(await who(page)).toEqual(user);
  });
});
