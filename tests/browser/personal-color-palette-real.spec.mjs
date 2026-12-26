import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const properties = page => page.getByRole('complementary', { name: 'Propriétés', exact: true });
const personal = view => view.getByRole('group', { name: 'Mes couleurs', exact: true });

async function importBoard(page, object) {
  const imported = await page.request.post('/api/boards/import', { data: { name: `Palette réelle ${randomUUID()}`, objects: [object] } });
  expect(imported.status()).toBe(201);
  const id = (await imported.json()).board.id;
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
  return id;
}

async function openSelection(page, id, object) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByTestId('board-canvas').press('Control+f');
  await page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill(object.text);
  await page.getByRole('complementary', { name: 'Rechercher', exact: true })
    .getByRole('button', { name: new RegExp(`^${object.text}`) }).click();
  await showObjectProperties(page);
  await expect(properties(page).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
}

async function readPalette(page) {
  const identity = await (await page.request.get('/api/auth/me')).json();
  const response = await page.request.get('/api/account/color-palette', { headers: { 'X-Canevif-Account': identity.user.id } });
  expect(response.status()).toBe(200);
  return response.json();
}

async function boardState(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBe(true);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

test('real account palettes synchronize across sessions and boards without editing their objects', async ({ browser, page, baseURL }) => {
  const partnerContext = await browser.newContext({ baseURL });
  const otherContext = await browser.newContext({ baseURL });
  try {
    const partner = await partnerContext.newPage();
    const other = await otherContext.newPage();
    const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
    expect((await page.request.post('/api/auth/register', { data: { ...credentials, name: 'Palette réelle' } })).status()).toBe(201);
    expect((await partner.request.post('/api/auth/login', { data: credentials })).ok()).toBe(true);
    const otherEmail = await registerByApi(other, 'Palette indépendante');
    const note = { id: randomUUID(), type: 'sticky', text: 'Choix de teinte', x: -90, y: -70, w: 180, h: 140, fill: '#fff1a5' };
    const ellipse = { id: randomUUID(), type: 'ellipse', text: 'Forme de recette', x: -90, y: -70, w: 180, h: 140, fill: '#ffffff', stroke: '#186957' };
    const first = await importBoard(page, note), second = await importBoard(page, ellipse);
    await grantByApi(page, first, otherEmail, 'editor');
    const before = await boardState(page, first);
    await openSelection(page, first, note);
    const noteBar = toolbar(page);
    await button(noteBar, 'Couleur du post-it').press('Enter');
    await button(noteBar, 'Couleur personnalisée').press('Enter');
    await noteBar.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#345');
    await button(noteBar, 'Ajouter').click();
    await expect.poll(async () => (await boardState(page, first)).objects[0].fill).toBe('#334455');
    expect(await readPalette(page)).toEqual({ colors: ['#334455'], revision: 1 });
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await boardState(page, first)).objects).toEqual(before.objects);
    await button(noteBar, 'Couleur du post-it').press('Enter');
    await expect(button(personal(noteBar), 'Appliquer ma couleur #334455')).toBeVisible();

    await openSelection(partner, second, ellipse);
    const partnerProperties = properties(partner);
    const partnerColor = button(partnerProperties, 'Couleur');
    await partnerColor.press('Enter');
    await button(personal(partnerProperties), 'Appliquer ma couleur #334455').click();
    await expect.poll(async () => (await boardState(partner, second)).objects[0]).toMatchObject({ fill: '#334455', stroke: '#186957' });
    await button(partner, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await boardState(partner, second)).objects[0]).toMatchObject({ fill: '#ffffff', stroke: '#186957' });
    await partnerColor.press('Enter');
    await expect(button(personal(partnerProperties), 'Appliquer ma couleur #334455')).toBeVisible();

    await button(personal(noteBar), 'Gérer mes couleurs').click();
    await button(personal(noteBar), 'Sélectionner la couleur #334455').click();
    await button(personal(noteBar), 'Modifier la couleur #334455').click();
    await noteBar.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#112233');
    await button(noteBar, 'Enregistrer').click();
    await expect(button(personal(noteBar), 'Sélectionner la couleur #112233')).toBeVisible();

    await button(personal(partnerProperties), 'Gérer mes couleurs').click();
    await button(personal(partnerProperties), 'Sélectionner la couleur #334455').click();
    await button(personal(partnerProperties), 'Modifier la couleur #334455').click();
    await partnerProperties.getByRole('textbox', { name: 'Hexadécimal', exact: true }).fill('#778899');
    const conflict = partner.waitForResponse(response => response.url().endsWith('/api/account/color-palette') && response.request().method() === 'PUT');
    await button(partnerProperties, 'Enregistrer').click();
    expect((await conflict).status()).toBe(409);
    await expect(partnerProperties.getByRole('status')).toContainText('Vos couleurs ont changé');
    expect(await readPalette(partner)).toEqual({ colors: ['#112233'], revision: 2 });

    await button(personal(noteBar), 'Gérer mes couleurs').click();
    await button(personal(noteBar), 'Appliquer ma couleur #112233').click();
    await expect.poll(async () => (await boardState(page, first)).objects[0].fill).toBe('#112233');
    await openSelection(other, first, note);
    expect(await readPalette(other)).toEqual({ colors: [], revision: 0 });
    await button(toolbar(other), 'Couleur du post-it').press('Enter');
    await expect(personal(toolbar(other))).toBeVisible();
    await expect(personal(toolbar(other)).getByRole('button', { name: /ma couleur/u })).toHaveCount(0);

    await openSelection(partner, second, ellipse);
    await armTool(partner, 'n');
    const creation = personal(partner.getByRole('group', { name: 'Créer un post-it', exact: true }));
    await button(creation, 'Post-it #112233').click();
    await partner.getByTestId('canvas-text-editor').press('Escape');
    await expect.poll(async () => (await boardState(partner, second)).objects.map(object => object.fill ?? object.color))
      .toEqual(['#ffffff', '#112233']);
    const stableFirst = await boardState(page, first), stableSecond = await boardState(partner, second);

    await openSelection(page, second, ellipse);
    await button(toolbar(page), 'Couleur de remplissage').press('Enter');
    await button(personal(toolbar(page)), 'Gérer mes couleurs').click();
    await button(personal(toolbar(page)), 'Sélectionner la couleur #112233').click();
    await button(personal(toolbar(page)), 'Retirer la couleur #112233').click();
    await expect(personal(toolbar(page)).getByRole('button', { name: /couleur #/u })).toHaveCount(0);
    expect(await readPalette(page)).toEqual({ colors: [], revision: 3 });
    expect(await boardState(page, first)).toEqual(stableFirst);
    expect(await boardState(partner, second)).toEqual(stableSecond);
  } finally { await Promise.all([partnerContext.close(), otherContext.close()]); }
});
