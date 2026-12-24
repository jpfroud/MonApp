import AxeBuilder from './axe.mjs';
import { expect, test } from '@playwright/test';
import { contentsOf, startFakeLlm, sortedByFirstWord } from '../product/fake-llm.mjs';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { registerByApi } from './support.mjs';

const texts = ['Prix trop haut', 'Prix flou', 'Prix réduit pour les associations', 'Livraison en retard', 'Livraison sans suivi'];
const summary = 'Deux sujets reviennent.\n- Le prix freine [1, 2]\n- La livraison tarde [4]';
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panel = page => page.getByRole('complementary', { name: 'IA', exact: true });
const canvas = page => page.locator('canvas[data-testid="board-canvas"]');

test.use({ serviceWorkers: 'block', actionTimeout: 10_000 });

async function installation(browser, { answer = body => body.response_format ? sortedByFirstWord(body) : summary, ai = true, viewport = { width: 1440, height: 900 } }, execute) {
  const database = await temporaryDatabase();
  const llm = await startFakeLlm({ answer });
  let app;
  let context;
  try {
    app = await startServer(database.path, { aiOptions: { log() {}, env: ai ? { MONAPP_AI_BASE_URL: llm.url, MONAPP_AI_MODEL: 'petit-modele', MONAPP_AI_LABEL: 'Assistant maison' } : {} } });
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
    await execute({ page, llm, user, create });
  } finally {
    await context?.close();
    await app?.close();
    await llm.close();
    await database.close();
  }
}
async function ask(page, feature) {
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await button(page, 'Demander à l’IA').click();
  await page.getByRole('menuitem', { name: feature, exact: true }).click();
}
async function accessible(page) {
  const { violations } = await new AxeBuilder({ page }).include('.side-panel').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
}

test('sans réglage, la barre de la sélection ne parle pas d’IA', async ({ browser }) => {
  await installation(browser, { ai: false }, async ({ page, create }) => {
    await create();
    await canvas(page).focus();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.getByRole('toolbar', { name: 'Mise en forme de la sélection' }).or(button(page, 'Déplacer la sélection')).first()).toBeVisible();
    await expect(button(page, 'Demander à l’IA')).toHaveCount(0);
  });
});

test('résumer : avis une seule fois, proposition corrigée, posée puis annulée d’un geste', async ({ browser }) => {
  await installation(browser, {}, async ({ page, llm, create }) => {
    const board = await create();
    await ask(page, 'Résumer');
    await expect(panel(page)).toContainText('Assistant maison');
    await accessible(page);
    expect(llm.calls).toHaveLength(0);
    await button(panel(page), 'Envoyer').click();
    const text = panel(page).getByRole('textbox', { name: 'Résumé proposé, modifiable' });
    await expect(text).toHaveValue('Deux sujets reviennent.\n• Le prix freine\n• La livraison tarde');
    await accessible(page);
    await text.fill('Le prix freine, la livraison tarde.');
    await panel(page).getByText('3 objets cités').click();
    await expect(button(panel(page), 'Montrer « Livraison en retard » sur le tableau')).toBeVisible();
    expect(await board.objects()).toHaveLength(texts.length);
    await button(panel(page), 'Poser sur le tableau').click();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(async () => (await board.objects()).filter(({ id, type, text: written }) => id.startsWith('ia-') && type === 'text' && written === 'Le prix freine, la livraison tarde.').length).toBe(1);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await board.objects()).length).toBe(texts.length);
    // L’avis lu ne revient pas.
    await ask(page, 'Résumer');
    await expect(button(panel(page), 'Poser sur le tableau')).toBeVisible();
  });
});

test('regrouper : titres et places corrigés, une annulation rend le tableau d’avant', async ({ browser }) => {
  await installation(browser, {}, async ({ page, create }) => {
    const board = await create();
    const before = await board.objects();
    await ask(page, 'Regrouper par thème');
    await button(panel(page), 'Envoyer').click();
    await panel(page).getByRole('textbox', { name: 'Titre du groupe 1' }).fill('Prix et remises');
    await panel(page).getByText('3 post-it', { exact: true }).click();
    await panel(page).getByRole('combobox', { name: 'Groupe de « Prix flou »' }).selectOption('Laisser à sa place');
    await expect(panel(page)).toContainText('1 post-it restera à sa place');
    await accessible(page);
    await button(panel(page), 'Regrouper sur le tableau').click();
    await expect(page.getByText('Post-it regroupés par thème.')).toBeVisible();
    const after = await board.objects();
    const frames = after.filter(({ type }) => type === 'frame');
    expect(frames.map(({ text }) => text).sort()).toEqual(['Livraison', 'Prix et remises']);
    expect(after.find(({ id }) => id === 'n1').frameParentId ?? null).toBeNull();
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await board.objects()).length).toBe(before.length);
    const places = objects => objects.map(({ id, x, y }) => [id, x, y]).sort();
    expect(places(await board.objects())).toEqual(places(before));
  });
});

test('une demande lente s’annule, une panne se réessaie, le tableau ne bouge pas', async ({ browser }) => {
  const turns = [() => new Promise(() => {}), () => ({ status: 500, body: { error: { message: 'sk-secret' } } }), () => summary];
  await installation(browser, { answer: () => (turns.length > 1 ? turns.shift() : turns[0])(), viewport: { width: 390, height: 844 } }, async ({ page, llm, create }) => {
    const board = await create();
    await ask(page, 'Résumer');
    await button(panel(page), 'Envoyer').click();
    await expect.poll(() => llm.calls.length).toBe(1);
    await button(panel(page), 'Annuler').click();
    await expect(panel(page).getByRole('alert')).toHaveText('Demande annulée. Rien n’a changé sur le tableau.');
    await expect.poll(() => llm.calls[0].closed).toBe(true);
    await button(panel(page), 'Réessayer').click();
    await expect(panel(page).getByRole('alert')).toContainText('L’IA ne répond pas');
    await expect(panel(page)).not.toContainText('sk-secret');
    await button(panel(page), 'Réessayer').click();
    await expect(button(panel(page), 'Poser sur le tableau')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(await board.objects()).toHaveLength(texts.length);
  });
});

test('le propriétaire coupe l’IA de son espace depuis l’administration', async ({ browser }) => {
  await installation(browser, {}, async ({ page, user }) => {
    const { organization } = await (await page.request.post('/api/organizations', { data: { name: 'Studio Horizon' } })).json();
    await page.goto(`/#administration=${organization.id}&rubrique=donnees`);
    const block = page.getByRole('region', { name: 'IA', exact: true });
    await expect(block).toBeVisible();
    await block.getByRole('checkbox', { name: 'Permettre l’IA dans cet espace' }).uncheck();
    await button(block, 'Enregistrer').click();
    await expect(block.getByText('Réglage enregistré.')).toBeVisible();
    const { policy } = await (await page.request.get(`/api/organizations/${organization.id}/ai-policy`, { headers: { 'X-MonApp-Account': user.id } })).json();
    expect(policy.enabled).toBe(false);
    if (process.env.SHOTS) { await block.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/ia-espace.png` }); }
  });
});

test('traduire : langue choisie, textes corrigés ou écartés, remplacés puis rendus d’un geste', async ({ browser }) => {
  const answer = body => JSON.stringify({ textes: contentsOf(body).map(({ n, texte }) => ({ n, texte: n === 5 ? texte : `EN ${texte}` })) });
  await installation(browser, { answer }, async ({ page, llm, create }) => {
    const board = await create();
    await ask(page, 'Traduire…');
    await button(panel(page), 'Continuer').click();
    await panel(page).getByRole('combobox', { name: 'Traduire en' }).selectOption('Allemand');
    await accessible(page);
    await button(panel(page), 'Traduire').click();
    const first = panel(page).getByRole('textbox', { name: 'Nouveau texte 1, modifiable' });
    await expect(first).toHaveValue('EN Prix trop haut');
    expect(llm.calls[0].body.messages[1].content).toContain('allemand');
    await expect(panel(page)).toContainText('Un autre texte reste tel quel.');
    await accessible(page);
    if (process.env.SHOTS) for (const width of [1440, 390]) { await page.setViewportSize({ width, height: 844 }); await page.screenshot({ path: `${process.env.SHOTS}/ia-traduire-${width}.png` }); }
    await page.setViewportSize({ width: 1440, height: 900 });
    await first.fill('Preis zu hoch');
    await panel(page).getByRole('checkbox', { name: 'Remplacer le texte 2' }).uncheck();
    await button(panel(page), 'Remplacer 3 textes').click();
    const written = async () => (await board.objects()).sort((left, right) => left.id < right.id ? -1 : 1).map(({ text }) => text);
    await expect.poll(written).toEqual(['Preis zu hoch', texts[1], `EN ${texts[2]}`, `EN ${texts[3]}`, texts[4]]);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(written).toEqual(texts);
  });
});

test('un titre proposé nomme la zone choisie', async ({ browser }) => {
  await installation(browser, { answer: () => '{"titres":["Prix et livraison","Retours des clients"]}' }, async ({ page, create }) => {
    const board = await create([{ id: 'zone', type: 'frame', text: 'Zone', x: -300, y: -200, w: 600, h: 400 }, { id: 'n', type: 'sticky', text: 'Prix flou', x: -80, y: -60, w: 160, h: 160, frameParentId: 'zone' }]);
    await canvas(page).focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Escape');
    const box = await canvas(page).boundingBox();
    await page.mouse.click(box.x + box.width / 2 - 250, box.y + box.height / 2 + 150);
    await button(page, 'Demander à l’IA').click();
    await page.getByRole('menuitem', { name: 'Proposer un titre', exact: true }).click();
    await button(panel(page), 'Envoyer').click();
    await button(panel(page), 'Retours des clients').click();
    await accessible(page);
    await button(panel(page), 'Nommer la zone').click();
    await expect.poll(async () => (await board.objects()).find(({ id }) => id === 'zone').text).toBe('Retours des clients');
  });
});
