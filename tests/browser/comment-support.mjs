import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi } from './support.mjs';

export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const panel = view => view.getByRole('complementary', { name: 'Commentaires', exact: true });
export const card = view => view.getByRole('dialog', { name: /^Fil de /u });
export const bubble = view => view.getByRole('dialog', { name: /^Nouveau commentaire/u });
export const field = scope => scope.getByRole('textbox', { name: 'Commentaire', exact: true });
export const answer = scope => scope.getByRole('textbox', { name: 'Votre réponse', exact: true });
export const pins = view => view.getByTestId('canvas-comment-pin');
export const pin = (view, comment) => pins(view).and(view.locator(`[data-comment-id="${comment.id}"]`));
export const message = (scope, text) => scope.locator('.comment-message').filter({ hasText: text });
export const boardActions = view => view.getByRole('menu', { name: 'Actions du tableau', exact: true });
export const objectActions = view => view.getByRole('menu', { name: 'Actions de la sélection', exact: true });
export const viewport = { width: 1280, height: 800 };
/** Vrai quand le navigateur demanderait de confirmer la fermeture de la page. */
export const unloadHeld = view => view.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

/** Un tableau avec un post-it et une zone vide, une personne qui l’anime, et les autres avec leur rôle. */
export async function workshop(page, others = [], extra = []) {
  await registerByApi(page, 'Camille Martin');
  const note = { id: randomUUID(), type: 'sticky', text: 'Préparer l’accueil', x: -330, y: -190, w: 160, h: 130 };
  const zone = { id: randomUUID(), type: 'frame', text: 'À décider', x: 160, y: -200, w: 300, h: 240 };
  const created = await page.request.post('/api/boards/import', { data: { name: 'Atelier produit', objects: [note, zone, ...extra] } });
  expect(created.status()).toBe(201);
  const { board } = await created.json();
  const path = `/api/boards/${board.id}`;
  for (const { view, name, role } of others) {
    const email = await registerByApi(view, name);
    if (role) await grantByApi(page, board.id, email, role);
  }
  const comments = async () => {
    const response = await page.request.get(path);
    expect(response.ok()).toBe(true);
    return (await response.json()).comments;
  };
  const post = async (view, data) => {
    const response = await view.request.post(`${path}/comments`, { data });
    expect(response.status()).toBe(201);
    return (await response.json()).comment;
  };
  const open = (...views) => Promise.all(views.map(view => openAtStartView(view, board.id, undefined, page)));
  return { id: board.id, path, note, zone, comments, post, open };
}

/** Point du tableau à l’écran : la vue de départ est centrée sur l’origine, à 100 %. */
export async function screenPoint(view, { x, y }) {
  const box = await view.getByTestId('board-canvas').boundingBox();
  return { x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y };
}

/** La pointe d’une pastille, en bas à gauche, désigne sa place. */
export async function expectTip(view, comment, point) {
  const expected = await screenPoint(view, point);
  await expect.poll(async () => {
    const box = await pin(view, comment).boundingBox();
    return box ? Math.max(Math.abs(box.x - expected.x), Math.abs(box.y + box.height - expected.y)) : Infinity;
  }).toBeLessThanOrEqual(1.5);
}

export async function expectAccessible(view) {
  const { violations } = await new AxeBuilder({ page: view }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
}

export async function drag(view, source, to) {
  const box = await source.boundingBox();
  await view.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await view.mouse.down();
  await view.mouse.move(to.x, to.y, { steps: 8 });
  await view.mouse.up();
}
