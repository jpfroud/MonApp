import AxeBuilder from './axe.mjs';
import { expect } from '@playwright/test';
import { startFakeLlm, sortedByFirstWord } from '../product/fake-llm.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

export const texts = ['Prix trop haut', 'Prix flou', 'Prix réduit pour les associations', 'Livraison en retard', 'Livraison sans suivi'];
export const summary = 'Deux sujets reviennent.\n- Le prix freine [1, 2]\n- La livraison tarde [4]';
export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const panel = page => page.getByRole('complementary', { name: 'IA', exact: true });
export const canvas = page => page.locator('canvas[data-testid="board-canvas"]');

export async function installation(browser, { answer = body => body.response_format ? sortedByFirstWord(body) : summary, ai = true, env = {}, viewport = { width: 1440, height: 900 } }, execute) {
  const database = await temporaryDatabase();
  const llm = await startFakeLlm({ answer });
  let app;
  let context;
  try {
    app = await startServer(database.path, { aiOptions: { log() {}, env: ai ? { CANEVIF_AI_BASE_URL: llm.url, CANEVIF_AI_MODEL: 'petit-modele', CANEVIF_AI_LABEL: 'Assistant maison', ...env } : {} } });
    context = await browser.newContext({ baseURL: app.url, viewport });
    const page = await context.newPage();
    await registerByApi(page, 'Camille Martin');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const create = async (objects = texts.map((text, index) => ({ id: `n${index}`, type: 'sticky', text, x: index * 190 - 480, y: -80, w: 160, h: 160 }))) => {
      const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Idées', objects } })).json();
      await page.goto(`/?board=${board.id}`);
      await expect(page.locator('#connection-status')).toContainText('En direct');
      return { board, objects: async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects };
    };
    await execute({ page, llm, user, create, url: app.url });
  } finally {
    await context?.close();
    await app?.close();
    await llm.close();
    await database.close();
  }
}
export async function ask(page, feature) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await button(page, 'Demander à l’IA').click();
  await page.getByRole('menuitem', { name: feature, exact: true }).click();
}
export async function accessible(page) {
  const { violations } = await new AxeBuilder({ page }).include('.side-panel').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
}
