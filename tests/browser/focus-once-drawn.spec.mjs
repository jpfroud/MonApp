import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openVersionDetails, registerByApi, showObjectProperties, slow, slowDrawing } from './support.mjs';

// Une réponse du serveur redessine le panneau : le clavier y revient une fois le panneau redessiné, même sur une machine chargée.
// À la souris, rien d’autre ne le rattrape ; au clavier, `keep-focus.ts` ne trouverait qu’un voisin.
test.use({ serviceWorkers: 'block' });

const button = (view, name) => view.getByRole('button', { name, exact: true });

async function openBoard(page, objects) {
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Clavier rendu', objects } })).json();
  await page.goto(`/?board=${board.id}#object=${objects[0].id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return board.id;
}

test('couleur personnelle : enregistrée, le clavier revient à « Modifier » ; retirée, au bouton « + »', async ({ page }) => {
  await slowDrawing(page);
  await registerByApi(page, 'Clavier des couleurs');
  let palette = { colors: ['#123456', '#654321'], revision: 1 };
  await page.route('**/api/account/color-palette', async route => {
    if (route.request().method() === 'PUT') palette = { colors: route.request().postDataJSON().colors, revision: palette.revision + 1 };
    await route.fulfill({ json: palette });
  });
  await openBoard(page, [{ id: randomUUID(), type: 'sticky', text: 'Note', x: -90, y: -70, w: 180, h: 140, fill: '#fff1a5' }]);
  await showObjectProperties(page);
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await button(bar, 'Couleur du post-it').press('Enter');
  await button(bar, 'Gérer mes couleurs').click();
  await button(bar, 'Sélectionner la couleur #123456').click();
  await button(bar, 'Modifier la couleur #123456').click();
  await bar.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#112233');
  await slow(page);
  await button(bar, 'Enregistrer').press('Enter');
  await expect(button(bar, 'Modifier la couleur #112233')).toBeFocused();
  await button(bar, 'Retirer la couleur #112233').press('Enter');
  await expect(button(bar, 'Retirer la couleur #112233')).toHaveCount(0);
  await expect(button(bar, 'Couleur personnalisée')).toBeFocused();
});

test('couleur retirée sur un serveur lent : le clavier revient au bouton « + », pas au tableau', async ({ page }) => {
  await registerByApi(page, 'Serveur lent');
  await page.route('**/api/account/color-palette', async route => {
    if (route.request().method() !== 'PUT') return route.fulfill({ json: { colors: ['#123456', '#654321'], revision: 1 } });
    // Le temps de la réponse, `keep-focus.ts` confie le clavier à ce qui entoure le bouton éteint.
    await page.waitForFunction(() => document.activeElement !== document.body && !document.activeElement.matches(':disabled'));
    return route.fulfill({ json: { colors: route.request().postDataJSON().colors, revision: 2 } });
  });
  await openBoard(page, [{ id: randomUUID(), type: 'sticky', text: 'Note', x: -90, y: -70, w: 180, h: 140, fill: '#fff1a5' }]);
  await showObjectProperties(page);
  const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
  await button(bar, 'Couleur du post-it').press('Enter');
  await button(bar, 'Gérer mes couleurs').click();
  await button(bar, 'Sélectionner la couleur #123456').click();
  await button(bar, 'Retirer la couleur #123456').press('Enter');
  await expect(button(bar, 'Retirer la couleur #123456')).toHaveCount(0);
  await expect(button(bar, 'Couleur personnalisée')).toBeFocused();
});

test('lien de relecture créé pendant que la personne est ailleurs : le clavier y reste', async ({ page }) => {
  await registerByApi(page, 'Ailleurs entre-temps');
  const id = await openBoard(page, [{ id: randomUUID(), type: 'frame', text: 'Cadrage', x: 0, y: 0, w: 370, h: 250 }]);
  expect((await page.request.post(`/api/boards/${id}/versions`, { data: { name: 'Avant' } })).status()).toBe(201);
  let answer;
  const asked = new Promise(resolve => { answer = resolve; });
  await page.route(`**/api/boards/${id}/replays`, async route => {
    if (route.request().method() === 'POST') await asked;
    await route.continue();
  });
  const details = await openVersionDetails(page, 'Avant');
  const elsewhere = details.getByText('Partager la relecture', { exact: true });
  await elsewhere.click();
  await button(details, 'Créer un lien de relecture').click();
  await button(details, 'Confirmer le partage').click();
  await elsewhere.focus();
  answer();
  await expect(details.getByText('Lien de relecture créé.', { exact: true })).toBeVisible();
  await expect(elsewhere).toBeFocused();
});

test('lien de relecture : créé, le clavier va au lien ; retiré, au bouton qui en crée un', async ({ page }) => {
  await slowDrawing(page);
  await registerByApi(page, 'Clavier des relectures');
  const id = await openBoard(page, [{ id: randomUUID(), type: 'frame', text: 'Cadrage', x: 0, y: 0, w: 370, h: 250 }]);
  expect((await page.request.post(`/api/boards/${id}/versions`, { data: { name: 'Avant' } })).status()).toBe(201);
  const details = await openVersionDetails(page, 'Avant');
  await details.getByText('Partager la relecture', { exact: true }).click();
  await button(details, 'Créer un lien de relecture').click();
  await slow(page);
  await button(details, 'Confirmer le partage').click();
  await expect(details.getByRole('textbox', { name: 'Lien de relecture', exact: true })).toBeFocused();
  await button(details, 'Retirer le lien de relecture').press('Enter');
  await button(details, 'Confirmer le retrait').click();
  await expect(button(details, 'Créer un lien de relecture')).toBeFocused();
});

test('participation sans compte quittée : le clavier revient au champ du code', async ({ page }) => {
  await slowDrawing(page);
  const index = await (await page.request.get('/')).text();
  await page.route('**/participer', route => route.fulfill({ contentType: 'text/html', body: index }));
  await page.route('**/api/audience/**', async route => {
    if (route.request().method() === 'DELETE') await route.fulfill({ json: { ok: true } });
    else await route.fulfill({ status: 503, json: { error: 'Indisponible' } });
  });
  await page.addInitScript(scope => sessionStorage.setItem('canevif-audience-session', scope), randomUUID());
  await page.goto('/participer');
  // Ce message descend les boutons : cliqués pendant qu’il arrive, ils seraient manqués.
  await expect(page.getByText('Les activités sont momentanément indisponibles.', { exact: true })).toBeVisible();
  await slow(page);
  await button(page, 'Quitter la participation').click();
  await expect(page.getByRole('textbox', { name: 'Code de participation', exact: true })).toBeFocused();
});
