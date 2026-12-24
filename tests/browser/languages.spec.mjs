import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, facilitateByApi, grantByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const shots = process.env.MONAPP_SHOTS;
const shoot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-${page.viewportSize().width}-${name}.png` }); };

/** Textes visibles et noms accessibles qui se lisent comme du français, hors du contenu écrit par les personnes (`own`). */
async function french(scope, own = []) {
  return scope.evaluate((root, own) => {
    const words = /[àâçèêëîïôùûœ«»]|\b(le|la|les|un|une|des|du|de|et|ou|pour|dans|avec|votre|vos|vous|ce|cette|mon|mes|aucune?|tableaux?|salons?|espaces?|compte|partager|annuler|fermer|ajouter|choisir|retour|rechercher|nouveau|nouvelle|accueil|zones?|lien|personnes?|hier|voir|droit|droite|gauche|haut|bas|touche|maj|suppr|échap|entrée)\b|\p{L}’(?!(s|t|re|ll|ve|d|m)\b)\p{L}/iu;
    const found = new Set();
    const add = (text, from) => {
      let rest = text;
      for (const name of own) rest = rest.replaceAll(name, '');
      if (words.test(rest)) found.add(`${from}: ${text.trim().replace(/\s+/gu, ' ')}`);
    };
    const shown = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: false });
    for (const element of [root, ...root.querySelectorAll('*')]) {
      if (!shown(element) || element.closest('[lang="fr"], .monapp-canvas, .canvas-host, script, style')) continue;
      for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-roledescription', 'aria-valuetext']) if (element.hasAttribute(name)) add(element.getAttribute(name), name);
      for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE && node.data.trim()) add(node.data, element.tagName.toLowerCase());
    }
    return [...found];
  }, own);
}
/** Rien ne dépasse de la page, aucun bouton ne coupe son texte. */
async function fits(page, scope) {
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} déborde`).toBeLessThanOrEqual(0);
  expect.soft(await scope.evaluate(root => [...root.querySelectorAll('button, a, label, h1, h2, h3, [role="tab"], [role="menuitem"]')]
    .filter(element => element.checkVisibility({ visibilityProperty: true }) && element.clientWidth > 24 && element.scrollWidth > element.clientWidth + 1
      && getComputedStyle(element).textOverflow !== 'ellipsis' && getComputedStyle(element).overflowX !== 'visible')
    .map(element => `${element.className} « ${element.textContent.trim().slice(0, 60)} » ${element.scrollWidth}/${element.clientWidth}`)), 'textes coupés').toEqual([]);
}
const english = async page => { await page.context().addCookies([{ name: 'canevif_language', value: 'en', url: test.info().project.use.baseURL }]); };
const reads = async (page, own, scope = page.locator('body')) => { expect.soft(await french(scope, own), `${page.url()} en anglais`).toEqual([]); await fits(page, scope); };

for (const width of [1440, 390]) test.describe(`${width} px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

  test('a person picks English before signing in, is told it is unfinished, and keeps it', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(button(page, 'Créer un compte')).toBeVisible();
    await page.getByRole('combobox', { name: 'Langue (Language)', exact: true }).selectOption({ label: 'English (in progress)' });
    await expect(button(page, 'Create an account')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByText(/^English is in progress\./u)).toBeVisible();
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
    const later = /^(Actions|Comments|Icons|Images|Content library|Photo)\b/u;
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

test('a refusal of the server reads in the language of the page', async ({ page }) => {
  await english(page);
  await page.goto('/');
  await page.getByLabel('Email address').fill('nobody@example.test');
  await page.getByLabel('Password', { exact: false }).fill(`Qa-${randomUUID()}`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await expect(page.getByRole('alert')).toHaveText('Incorrect email address or password.');
});
