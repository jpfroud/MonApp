// Un fichier de la page n’arrive pas, le temps d’un pod remplacé : la page le dit, et réessayer rouvre le même tableau ou le même lien.
import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi, slowReceipts } from './support.mjs';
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

test('le programme manque, puis le serveur revient : la page s’ouvre seule, à la même adresse', async ({ page }) => {
  test.setTimeout(90_000);
  await registerByApi(page, 'Anne Reprise');
  const board = await createBoardByApi(page, 'Reprise seule');
  let loads = 0;
  page.on('request', request => { if (request.isNavigationRequest()) loads++; });
  const back = await missing(page, 'index');
  const down = route => route.abort('connectionreset');
  await page.route('**/api/health', down);
  await page.goto(`/?board=${board}`);
  await expect(page.getByText('Canevif tarde à s’ouvrir.', { exact: false })).toBeVisible({ timeout: 15_000 });
  // Tant que le serveur manque, la page reste là : elle ne tourne pas en rond.
  await page.waitForTimeout(5000);
  expect(loads).toBe(1);
  back();
  await page.unroute('**/api/health', down);
  await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 45_000 });
  expect(new URL(page.url()).searchParams.get('board')).toBe(board);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('canevif.reprise'))).toBeNull();
});

test('un texte écrit pendant la coupure est là quand la page, longtemps impossible à rouvrir, s’ouvre enfin', async ({ page }) => {
  test.setTimeout(90_000);
  const live = await slowReceipts(page);
  await registerByApi(page, 'Anne Coupure');
  const board = await createBoardByApi(page, 'Écrit avant la coupure');
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const texts = async () => (await (await page.request.get(`/api/boards/${board}`)).json()).objects.map(({ text }) => text);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => (await texts()).length).toBe(1);
  await live.down();
  await page.keyboard.type('Écrit juste avant');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await texts()).toEqual(['']);
  page.on('dialog', dialog => void dialog.accept());
  const back = await missing(page, 'index');
  await page.reload();
  await expect(page.getByText('Canevif tarde à s’ouvrir.', { exact: false })).toBeVisible({ timeout: 15_000 });
  live.up();
  back();
  await expect.poll(texts, { timeout: 50_000 }).toEqual(['Écrit juste avant']);
  await expect(page.locator('#connection-status')).toContainText('En direct');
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

test('un programme lancé, mais dont la suite tarde, ne recharge pas la page d’un visiteur : son lien, déjà retiré de l’adresse, serait perdu', async ({ browser }) => {
  test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');
  const board = await visitorBoard(browser);
  try {
    const { address } = await board.link();
    const guest = await board.open({ serviceWorkers: 'block', locale: 'en-US' });
    // En anglais, les textes se téléchargent avant le premier affichage : eux aussi tardent.
    let go;
    const held = new Promise(resolve => { go = resolve; });
    let waiting = 0, loads = 0;
    await guest.route(url => /^\/assets\/(?:common|server|facilitation)-[^/]+\.js$/u.test(url.pathname), async route => { waiting++; await held; await route.continue(); });
    guest.on('request', request => { if (request.isNavigationRequest()) loads++; });
    await guest.clock.install();
    await guest.goto(address, { waitUntil: 'commit' });
    await expect.poll(() => waiting).toBeGreaterThan(0);
    await expect.poll(() => new URL(guest.url()).hash).toBe('');
    await expect(guest.locator('#root .tarde')).toHaveCount(1);
    for (let minute = 0; minute < 8; minute++) await guest.clock.runFor(60_000);
    expect(loads).toBe(1);
    go();
    await guest.getByRole('button', { name: /^(?:Enter as a visitor|Join as a visitor|Entrer en visiteur)$/u }).click();
    await expect(guest.locator('canvas').first()).toBeVisible();
  } finally { await board.close(); }
});
