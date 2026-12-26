import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { presentInWindow, openExport, expectedDownloadFilename, sharingView } from './support.mjs';
import { showHome } from './home-support.mjs';

async function register(page, name) {
  const email = `${randomUUID()}@example.test`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
  await page.getByLabel('Nom', { exact: true }).fill(name);
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(`Qa-${randomUUID()}`);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.locator('#create-board')).toBeVisible();
  return email;
}

async function createBoard(page, name) {
  await page.locator('#create-board').click();
  await page.getByLabel('Nom du tableau').fill(name);
  await page.getByRole('button', { name: 'Créer le tableau', exact: true }).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

async function openExample(page) {
  await page.goto('/');
  await page.locator('#demo-entry').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('#present-board')).toBeVisible();
}

test('board favorites persist and stay private to each account', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const email = await register(reader, 'Camille Bernard');
    await register(page, 'Lou Marin');
    const sharedName = 'Atelier des favoris';
    const otherName = 'Tableau de suivi';
    await createBoard(page, otherName);
    await page.locator('.home-mark').click();
    await createBoard(page, sharedName);

    await page.locator('#share-board').click();
    const sharing = page.getByRole('dialog');
    await sharing.getByLabel('Adresse e-mail').fill(email);
    await sharing.getByRole('combobox', { name: 'Rôle', exact: true }).selectOption('viewer');
    await sharing.getByRole('button', { name: 'Inviter', exact: true }).click();
    await sharingView(sharing, 'people');
    await expect(sharing.getByText(email)).toBeVisible();
    await sharing.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.locator('.home-mark').click();

    const favorite = (library, name) => library.getByRole('button', { name: `Favori « ${name} »`, exact: true });
    // « Favoris » est une page de l’accueil : elle annonce la page ouverte et le nombre de tableaux gardés.
    const filter = library => library.getByRole('button', { name: 'Favoris', exact: true });
    const showFavorites = async library => {
      await showHome(library, 'Favoris');
      await expect(filter(library)).toHaveAttribute('aria-current', 'page');
    };
    const ownerStar = favorite(page, sharedName);
    await expect(ownerStar).toHaveAttribute('aria-pressed', 'false');
    await ownerStar.click();
    await expect(ownerStar).toHaveAttribute('aria-pressed', 'true');
    await expect(favorite(page, otherName)).toBeVisible();
    await showFavorites(page);
    await expect(ownerStar).toBeVisible();
    await expect(favorite(page, otherName)).toHaveCount(0);

    await page.reload();
    await expect(ownerStar).toHaveAttribute('aria-pressed', 'true');
    await showFavorites(page);
    await reader.reload();
    const readerStar = favorite(reader, sharedName);
    await expect(readerStar).toHaveAttribute('aria-pressed', 'false');
    await readerStar.click();
    await expect(readerStar).toHaveAttribute('aria-pressed', 'true');
    await showFavorites(reader);
    await expect(readerStar).toHaveAttribute('aria-pressed', 'true');

    await ownerStar.click();
    await expect(ownerStar).toHaveCount(0);
    await expect(page.getByText('Aucun favori pour l’instant', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Aucun favori pour l’instant', exact: true })).toBeVisible();
    await reader.reload();
    await showFavorites(reader);
    await expect(readerStar).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await readerContext.close();
  }
});

test('the minimap pans without zooming and returns after presentation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openExample(page);
  const toggle = page.getByRole('button', { name: 'Vue d’ensemble', exact: true });
  const minimap = page.getByRole('group', { name: 'Mini-carte du tableau' });
  const zoom = page.locator('.zoom-percent');
  const zoomLevel = await zoom.innerText();
  const canvasImage = () => page.getByTestId('board-canvas').evaluate(canvas => canvas.toDataURL());
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(minimap).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(minimap).toBeVisible();
  await expect(minimap).toHaveAccessibleDescription(/flèches/);

  const originalView = await canvasImage();
  await minimap.press('ArrowRight');
  await expect(minimap).toBeFocused();
  await expect.poll(canvasImage).not.toBe(originalView);
  await expect(zoom).toHaveText(zoomLevel);

  const keyboardView = await canvasImage();
  await minimap.click({ position: { x: 24, y: 24 } });
  await expect.poll(canvasImage).not.toBe(keyboardView);
  await expect(zoom).toHaveText(zoomLevel);

  await presentInWindow(page);
  await expect(page.getByRole('region', { name: 'Commandes de présentation' })).toBeVisible();
  await expect(minimap).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(minimap).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(minimap).toHaveCount(0);
});

test('the board menu downloads the example on one PDF page, or one page per frame on request', async ({ browserName, page }, testInfo) => {
  await openExample(page);
  const boardName = await page.getByRole('heading', { level: 1 }).innerText();
  for (const [command, suffix, pages] of [['Exporter en PDF', '', 1], ['Exporter les zones en PDF', '-zones', 3]]) {
    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await openExport(page, command);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: command, exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(expectedDownloadFilename(`${boardName}${suffix}.pdf`, browserName));
    expect(await download.failure()).toBeNull();
    const path = testInfo.outputPath(`tableau-export${suffix}.pdf`);
    await download.saveAs(path);
    const pdf = await readFile(path, 'latin1');
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(pages);
    await testInfo.attach(`tableau-export${suffix}`, { path, contentType: 'application/pdf' });
  }
});
