// Un fichier de la page n’arrive pas, le temps d’un pod remplacé : la page le dit, et réessayer rouvre le même tableau ou le même lien.
import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';
import { visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.use({ serviceWorkers: 'block' });
const retry = page => page.getByRole('button', { name: 'Réessayer', exact: true });
/** Ce fichier manque jusqu’à l’appel rendu : la page le demande deux fois, en avance puis pour de bon. */
async function missing(page, name) {
  let away = true;
  await page.route(url => new RegExp(`^/assets/${name}-[^/]+\\.js$`, 'u').test(url.pathname), route => away ? route.abort('connectionreset') : route.continue());
  return () => { away = false; };
}

test('sans son programme, la page ne reste pas blanche', async ({ page }) => {
  const back = await missing(page, 'index');
  await page.goto('/');
  const late = page.getByText('Canevif tarde à s’ouvrir.', { exact: false });
  await expect(late).toBeHidden();
  await expect(late).toBeVisible({ timeout: 15_000 });
  back();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Se connecter', exact: true })).toBeVisible();
  await expect(late).toHaveCount(0);
});

test('l’application qui n’a pas pu venir rouvre le tableau demandé', async ({ page }) => {
  await registerByApi(page, 'Anne Relance');
  const board = await createBoardByApi(page, 'Même tableau');
  const back = await missing(page, 'App');
  await page.goto(`/?board=${board}`);
  await expect(page.getByRole('alert')).toHaveText('Canevif n’a pas pu être chargé.');
  back();
  await retry(page).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(new URL(page.url()).searchParams.get('board')).toBe(board);
});

test('un visiteur garde son lien quand sa page n’a pas pu venir', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser);
  try {
    const { address } = await board.link();
    const guest = await board.open({ serviceWorkers: 'block' });
    const back = await missing(guest, 'VisitorBoard');
    await guest.goto(address);
    await expect(guest.getByRole('alert')).toHaveText('La visite n’a pas pu être chargée.');
    back();
    await retry(guest).click();
    await guest.getByRole('button', { name: 'Entrer en visiteur', exact: true }).click();
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
  } finally { await board.close(); }
});
