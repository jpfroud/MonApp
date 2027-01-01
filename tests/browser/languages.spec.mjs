import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { button, english, fits, french, reads, shoot } from './languages-support.mjs';
import { createBoardByApi, facilitateByApi, grantByApi, registerByApi } from './support.mjs';

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

  test('a French browser opens every page in French, any other one in English', async ({ browser }) => {
    for (const [locale, language, heading, label] of [['en-US', 'en', 'Create an account', 'Language'], ['en-IE', 'en', 'Create an account', 'Language'],
      ['fr-CA', 'fr', 'Créer un compte', 'Langue (Language)'], ['de-DE', 'en', 'Create an account', 'Language'], ['ja-JP', 'en', 'Create an account', 'Language']]) {
      const context = await browser.newContext({ locale });
      const page = await context.newPage();
      await page.goto('/');
      await expect(button(page, heading), locale).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expect(page.getByRole('combobox', { name: label, exact: true })).toHaveValue(language);
      if (language === 'en') for (const path of ['/', '/visiteur', '/aide']) {
        await page.goto(path);
        await expect(page.locator('html'), path).toHaveAttribute('lang', 'en');
        await expect(page.locator('.loading-page')).toHaveCount(0);
        await reads(page, ['Français']);
        expect(await page.title()).not.toMatch(/Tableau|Aide/u);
      } else {
        // Le choix d’une personne passe avant son navigateur.
        await page.getByRole('combobox', { name: label, exact: true }).selectOption({ label: 'English' });
        await expect(button(page, 'Create an account')).toBeVisible();
      }
      await context.close();
    }
  });

  test('a person picks English before signing in, and keeps it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(button(page, 'Créer un compte')).toBeVisible();
    await page.getByRole('combobox', { name: 'Langue (Language)', exact: true }).selectOption({ label: 'English' });
    await expect(button(page, 'Create an account')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await reads(page, ['Français']);
    await shoot(page, 'connexion');
    await button(page, 'Create an account').click();
    await reads(page, ['Français']);
    await shoot(page, 'compte');
    await page.getByLabel('Name', { exact: true }).fill('Ana Stone');
    await page.getByLabel('Email address').fill(`${randomUUID()}@example.test`);
    await page.getByLabel('Password', { exact: false }).fill('court');
    await button(page, 'Create my account').click();
    await page.getByLabel('Password', { exact: false }).fill(`Qa-${randomUUID()}`);
    await button(page, 'Create my account').click();
    await expect(page.locator('#create-board')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
    await reads(page, ['Ana Stone']);
    await shoot(page, 'accueil-vide');

    await page.goto('/#compte=profil');
    await page.reload();
    const settings = page.getByRole('region', { name: 'Language', exact: true });
    await expect(settings.getByRole('combobox', { name: 'Canevif language' })).toHaveValue('en');
    await settings.getByRole('combobox').selectOption({ label: 'Français' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profil');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  });

  test('home, account settings and sharing read in English from end to end', async ({ page }) => {
    const own = ['Ana Stone', 'Roadmap', 'Français'];
    await registerByApi(page, 'Ana Stone');
    await english(page);
    const boardId = await createBoardByApi(page, 'Roadmap');
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
    await expect(page.getByText('Roadmap').first()).toBeVisible();
    await reads(page, own);
    await shoot(page, 'accueil');
    await page.locator('#create-board').click();
    await reads(page, own, page.getByRole('dialog'));
    await shoot(page, 'nouveau');
    await page.keyboard.press('Escape');
    for (const place of ['profil', 'navigation', 'notifications', 'espaces', 'sessions']) {
      await page.goto(`/#compte=${place}`);
      await page.reload();
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('');
      await reads(page, own);
      await shoot(page, `reglages-${place}`);
    }

    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('Live');
    await reads(page, own);
    await shoot(page, 'tableau');
    await page.locator('#share-board').click();
    const share = page.getByRole('dialog', { name: 'Share “Roadmap”' });
    await expect(share.getByText('1 person has access')).toBeVisible();
    await reads(page, own, page.getByRole('dialog'));
    await shoot(page, 'partage');
    await button(share, 'Advanced settings').click();
    for (const tab of await share.getByRole('tab').all()) {
      await tab.click();
      await reads(page, own, page.getByRole('dialog'));
      await shoot(page, `partage-${await tab.textContent()}`);
    }
    await page.keyboard.press('Escape');
    await expect(share).toHaveCount(0);
  });

  test('the bars and menus of the board read in English', async ({ page }) => {
    const own = ['Ana Stone', 'Roadmap'];
    await registerByApi(page, 'Ana Stone');
    await english(page);
    await page.goto(`/?board=${await createBoardByApi(page, 'Roadmap')}`);
    await expect(page.locator('#connection-status')).toContainText('Live');
    // Ces panneaux restent en français, et l’avis le dit : chacun quitte cette liste avec sa tranche.
    const later = /^(Comments|Photo)\b/u;
    const openers = page.locator('button[aria-haspopup]:visible, button[aria-expanded="false"]:visible');
    const names = (await openers.evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label') ?? button.textContent.trim()))).filter(name => name && !later.test(name));
    expect(names.length).toBeGreaterThan(5);
    for (const name of names) {
      await page.getByRole('button', { name, exact: true }).first().click();
      await expect(page.locator('[role="menu"]:visible, [role="dialog"]:visible, dialog[open], [aria-expanded="true"]:visible').first()).toBeVisible();
      expect.soft(await french(page.locator('body'), own), `« ${name} » ouvert`).toEqual([]);
      await fits(page, page.locator('body'));
      await shoot(page, `menu-${name.replace(/\W+/gu, '-')}`);
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog[open], [role="menu"]:visible')).toHaveCount(0);
    }
  });
});

test('in one room each person reads Canevif in their own language, and the board keeps its words', async ({ browser, page }) => {
  await registerByApi(page, 'Ana Stone');
  await english(page);
  const context = await browser.newContext();
  const other = await context.newPage();
  const email = await registerByApi(other, 'Zoé Lambert');
  const boardId = await createBoardByApi(page, 'Idées à trier');
  await grantByApi(page, boardId, email, 'editor');
  await facilitateByApi(page, boardId, other);
  await Promise.all([page, other].map(view => view.goto(`/?board=${boardId}`)));
  await expect(page.locator('#connection-status')).toContainText('Live');
  await expect(other.locator('#connection-status')).toContainText('En direct');
  await expect(page.getByRole('group', { name: 'Present: 2 people' })).toBeVisible();
  await expect(other.getByRole('group', { name: 'Présence : 2 personnes' })).toBeVisible();
  await expect(page.getByText('Idées à trier').first()).toBeVisible();
  await context.close();
});

test('the fallback set by operations wins over English, and the saved choice over both', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  const { origin } = new URL(test.info().project.use.baseURL);
  const opened = async cookies => {
    await context.clearCookies();
    await context.addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: origin })));
    await page.goto('/');
    await expect(button(page, { fr: 'Créer un compte', en: 'Create an account' }[cookies.canevif_language ?? cookies.canevif_fallback_language ?? 'en'])).toBeVisible();
  };
  await opened({});
  await opened({ canevif_language: 'fr' });
  await opened({ canevif_language: 'en' });
  // Le serveur d’essai n’a pas de réglage et retire ce cookie en donnant la page : il se pose juste après, comme le ferait un serveur réglé.
  await page.addInitScript(() => { document.cookie = 'canevif_fallback_language=fr; Path=/'; });
  await opened({ canevif_fallback_language: 'fr' });
  await opened({ canevif_language: 'en', canevif_fallback_language: 'fr' });
  await context.close();
});

test('without its English texts, the page asks again, then opens in French and says why in English', async ({ browser }) => {
  // Une fenêtre neuve à chaque fois : un fichier déjà reçu viendrait du cache.
  for (const lost of [1, 1000]) {
    const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
    const page = await context.newPage();
    let asked = 0, back = false;
    await page.route(url => /^\/assets\/admin-[^/]+\.js$/u.test(url.pathname), route => { asked += 1; return asked <= lost && !back ? route.abort('connectionreset') : route.continue(); });
    const notice = page.getByRole('status').filter({ hasText: 'could not load its English texts' });
    await page.goto('/');
    if (lost > 1) {
      await expect(notice).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
      await expect(button(page, 'Créer un compte')).toBeVisible();
      back = true;
      await button(notice, 'Reload').click();
    }
    await expect(button(page, 'Create an account')).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect(asked).toBeGreaterThan(1);
    await context.close();
  }
});

test('a refusal of the server reads in the language of the page', async ({ page }) => {
  await english(page);
  await page.goto('/');
  await page.getByLabel('Email address').fill('nobody@example.test');
  await page.getByLabel('Password', { exact: false }).fill(`Qa-${randomUUID()}`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(page.getByRole('alert')).toHaveText('Incorrect email address or password.');
});
