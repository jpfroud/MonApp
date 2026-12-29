import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, armTool, chooseContextCommand, copyText, createBoardByApi, facilitateByApi, grantByApi, openAtStartView, openFacilitation, presentInWindow, presentTogether, privateModeRead, registerByApi } from './support.mjs';

// Ce qui arrive aux autres quand une présentation, un vote, un minuteur ou une manche privée s’interrompt.
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const region = (page, name) => page.getByRole('region', { name, exact: true });
const presentation = page => region(page, 'Commandes de présentation');
test.use({ actionTimeout: 10_000 });

const object = (type, text, x, more) => ({ id: crypto.randomUUID(), type, text, x, y: 0, w: 320, h: 220, ...more });

async function room(browser, baseURL, objects = [object('frame', 'Ouverture', 0), object('frame', 'Bilan', 500)], viewport = { width: 1440, height: 900 }) {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', locale: 'fr-FR', serviceWorkers: 'block' })));
  await Promise.all(contexts.map(acknowledgePrivateMode));
  const [host, member] = await Promise.all(contexts.map(context => context.newPage()));
  await registerByApi(host, 'Camille Atelier');
  const email = await registerByApi(member, 'Noa Contribution');
  const imported = objects.length ? await host.request.post('/api/boards/import', { data: { name: 'Atelier', objects } }) : undefined;
  const board = imported ? (await imported.json()).board.id : await createBoardByApi(host, 'Atelier');
  await grantByApi(host, board, email, 'editor');
  for (const page of [host, member]) {
    await page.goto(`/?board=${board}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
  }
  return { host, member, board, email, contexts, close: () => Promise.all(contexts.map(context => context.close())) };
}
const startRound = async page => {
  await openFacilitation(page, 'Mode privé');
  await button(page, 'Lancer le mode privé').click();
  await expect(region(page, 'Mode privé en cours')).toBeVisible();
};

const presentedTo = async (host, member) => {
  await presentTogether(host);
  await button(member, 'Rejoindre la présentation').click();
  await expect(presentation(member)).toContainText('1 / 2');
  if (await host.evaluate(() => document.fullscreenElement !== null)) await host.evaluate(() => document.exitFullscreen());
};

test('E46 · Échap ferme les notes avant la présentation', async ({ browser, baseURL }) => {
  const { host, member, close } = await room(browser, baseURL);
  try {
    await presentedTo(host, member);
    const command = button(presentation(host), 'Notes du présentateur');
    if (!await command.count()) await button(host, 'Autres commandes de présentation').click();
    await command.or(host.getByRole('menuitemcheckbox', { name: 'Notes du présentateur', exact: true })).click();
    const notes = region(host, 'Notes du présentateur');
    await notes.getByRole('textbox').fill('Rappeler la date');
    await button(notes, 'Enregistrer les notes').click();
    await expect(notes.getByText('Notes enregistrées.')).toBeAttached();
    await host.keyboard.press('Escape');
    await expect(notes).toHaveCount(0);
    await expect(presentation(host)).toBeVisible();
    await expect(presentation(member)).toBeVisible();
  } finally { await close(); }
});

test('E30 · une coupure brève annoncée par le navigateur garde la présentation de tous', async ({ browser, baseURL }) => {
  const { host, member, close } = await room(browser, baseURL);
  try {
    await presentedTo(host, member);
    await host.evaluate(() => window.dispatchEvent(new Event('offline')));
    await host.waitForTimeout(400);
    await expect(presentation(member)).toBeVisible();
    await host.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(host.locator('#connection-status')).toContainText('En direct');
    await button(presentation(host), 'Zone suivante').click();
    await expect(presentation(member)).toContainText('2 / 2');
  } finally { await close(); }
});

test('E15 · recharger la page qui présente dit aux membres que c’est fini', async ({ browser, baseURL }) => {
  const { host, member, close } = await room(browser, baseURL);
  try {
    await presentedTo(host, member);
    await host.reload();
    await expect(presentation(member)).toHaveCount(0);
    await expect(member.getByText('La présentation est terminée.', { exact: true })).toBeVisible();
  } finally { await close(); }
});

test('une présentation arrêtée par le mode privé ne s’annonce pas comme terminée', async ({ browser, baseURL }) => {
  const { host, member, board, close } = await room(browser, baseURL);
  try {
    await presentedTo(host, member);
    // La fin et la manche arrivent l’une après l’autre : le message ne doit pas passer entre les deux.
    await member.evaluate(() => new MutationObserver(() => { if (document.body.textContent.includes('La présentation est terminée.')) document.documentElement.dataset.said = 'oui'; })
      .observe(document.body, { childList: true, subtree: true, characterData: true }));
    const account = { 'X-Canevif-Account': (await (await host.request.get('/api/auth/me')).json()).user.id };
    expect((await host.request.post(`/api/boards/${board}/private-workshop`, { headers: account, data: { action: 'start', anonymous: true, allowOthersToClose: false } })).status()).toBe(200);
    await expect(region(member, 'Mode privé en cours')).toBeVisible();
    await member.waitForTimeout(800);
    await expect(member.locator('html')).not.toHaveAttribute('data-said', 'oui');
  } finally { await close(); }
});

test('E12 · qui n’a pas rejoint une présentation range encore ses post-it', async ({ browser, baseURL }) => {
  const { host, member, board, close } = await room(browser, baseURL, [object('frame', 'Ouverture', 0, { h: 600 }), object('frame', 'Bilan', 500, { h: 600 })]);
  try {
    await presentTogether(host);
    await button(member, 'Masquer l’invitation à présenter').click();
    const canvas = await member.getByTestId('board-canvas').boundingBox();
    await member.keyboard.press('0');
    await member.waitForTimeout(500);
    const scale = Number.parseInt(await member.getByRole('button', { name: /^Niveau de zoom/u }).textContent(), 10) / 100;
    await armTool(member, 'n');
    // Le milieu de la première zone, à 250 unités du milieu du tableau.
    await member.mouse.click(canvas.x + canvas.width / 2 - 250 * scale, canvas.y + canvas.height / 2);
    await member.keyboard.type('Rangé');
    await member.keyboard.press('Escape');
    await expect.poll(async () => {
      const { objects } = await (await member.request.get(`/api/boards/${board}`)).json();
      const note = objects.find(({ text }) => text === 'Rangé');
      return note && objects.find(({ id }) => id === note.frameParentId)?.text;
    }).toBe('Ouverture');
  } finally { await close(); }
});

test('E14 · la vue d’avant la présentation revient à sa fin', async ({ browser, baseURL }) => {
  const { host, close } = await room(browser, baseURL);
  try {
    await host.keyboard.press('+');
    await host.waitForTimeout(500);
    const zoom = host.getByRole('button', { name: /^Niveau de zoom/u });
    const before = await zoom.textContent();
    await presentInWindow(host);
    await button(presentation(host), 'Terminer la présentation').click();
    await expect(zoom).toHaveText(before);
  } finally { await close(); }
});

test('E43 · une activité qui s’ouvre invite à répondre, sans redemander ensuite', async ({ browser, baseURL }) => {
  const { host, member, close } = await room(browser, baseURL);
  try {
    await openFacilitation(host, 'Activités');
    const panel = region(host, 'Activités');
    await button(panel, 'Créer une activité').click();
    await panel.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('poll');
    await panel.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill('Quel jour ?');
    await panel.getByRole('textbox', { name: 'Choix 1', exact: true }).fill('Le premier lundi du mois');
    await panel.getByRole('textbox', { name: 'Choix 2', exact: true }).fill('Le dernier vendredi du mois');
    await panel.getByRole('combobox', { name: 'Choix maximum par réponse', exact: true }).selectOption('2');
    await button(panel, 'Démarrer l’activité').click();

    await expect(member.getByText('Activité ouverte : Quel jour ?')).toBeVisible();
    await button(member, 'Répondre').click();
    const answers = region(member, 'Activités');
    const box = answers.getByRole('checkbox').first();
    await box.check();
    await button(answers, 'Envoyer ma réponse').click();
    await expect(answers.getByText('Votre réponse a été enregistrée.')).toBeVisible();
    await button(member, 'Fermer le volet').click();
    await expect(member.getByText('Activité ouverte : Quel jour ?')).toHaveCount(0);
  } finally { await close(); }
});

test('E29 · les cases d’un sondage laissent la place à leurs libellés', async ({ browser, baseURL }) => {
  const { host, board, close } = await room(browser, baseURL);
  try {
    const account = { 'X-Canevif-Account': (await (await host.request.get('/api/auth/me')).json()).user.id };
    expect((await host.request.post(`/api/boards/${board}/activities`, { headers: account, data: { action: 'start', id: crypto.randomUUID(), kind: 'poll', prompt: 'Quel jour ?',
      settings: { options: ['Le premier lundi du mois', 'Le dernier vendredi du mois'], maxSelections: 2 } } })).status()).toBe(200);
    await openFacilitation(host, 'Activités');
    const box = region(host, 'Activités').getByRole('checkbox').first();
    expect((await box.boundingBox()).width).toBeLessThan(40);
  } finally { await close(); }
});

test('E47 · en privé, un collage trop long se dit', async ({ browser, baseURL }) => {
  const { host, member, board, close } = await room(browser, baseURL, []);
  try {
    await startRound(host);
    await privateModeRead(member);
    await armTool(member, 'n');
    await member.mouse.click(700, 450);
    const field = member.getByRole('textbox', { name: 'Texte du post-it privé', exact: true });
    await expect(field).toBeFocused();
    await copyText(member, 'a'.repeat(1_047));
    await field.press('ControlOrMeta+v');
    await expect(member.getByText(/^Collage coupé : 47 caractères/u)).toBeVisible();
    await field.fill('Mon idée');
    await member.waitForTimeout(900);
    await expect(member.getByText(/^Collage coupé/u)).toBeVisible();
    await member.keyboard.press('Escape');
    await expect(member.getByText(/^Collage coupé/u)).toHaveCount(0);

    // Depuis la liste aussi, et le message ne passe pas à la manche suivante.
    await button(region(member, 'Mode privé en cours'), 'Mes objets en liste').click();
    const listed = member.getByRole('textbox', { name: 'Texte du post-it 1', exact: true });
    await listed.press('ControlOrMeta+v');
    await expect(member.getByText(/^Collage coupé/u)).toBeVisible();
    await member.keyboard.press('Escape');
    await expect(listed).toHaveCount(0);
    await expect(member.getByText(/^Collage coupé/u)).toHaveCount(0);
    const account = { 'X-Canevif-Account': (await (await host.request.get('/api/auth/me')).json()).user.id };
    const path = `/api/boards/${board}/private-workshop`;
    await member.getByRole('group', { name: /^Mon post-it privé/u }).press('Enter');
    await field.press('ControlOrMeta+v');
    await expect(member.getByText(/^Collage coupé/u)).toBeVisible();
    const { round } = await (await host.request.get(path, { headers: account })).json();
    expect((await host.request.post(path, { headers: account, data: { action: 'close', roundId: round.id } })).status()).toBe(200);
    await expect(region(member, 'Mode privé en cours')).toHaveCount(0);
    expect((await host.request.post(path, { headers: account, data: { action: 'start', anonymous: true, allowOthersToClose: false } })).status()).toBe(200);
    await expect(region(host, 'Mode privé en cours')).toBeVisible();
    await member.waitForTimeout(800);
    await expect(member.getByText(/^Collage coupé/u)).toHaveCount(0);
  } finally { await close(); }
});

test('K69 · le mode privé se termine à droite de sa bande, comme un vote', async ({ browser, baseURL }) => {
  const { host, close } = await room(browser, baseURL, []);
  try {
    await startRound(host);
    const bar = region(host, 'Mode privé en cours');
    const end = await button(bar, 'Terminer').boundingBox();
    expect(end.x + end.width).toBeGreaterThan(1400);
  } finally { await close(); }
});

test('en présentant pour soi, le début du mode privé se dit', async ({ browser, baseURL }) => {
  const { host, member, close } = await room(browser, baseURL);
  try {
    await presentInWindow(member);
    await startRound(host);
    await expect(member.getByText('Le mode privé a commencé. Terminez votre présentation pour y participer.')).toBeVisible();
  } finally { await close(); }
});

test('E11, D48 · un membre coupé voit la fin du minuteur', async ({ browser, baseURL }) => {
  const { host, member, board, close } = await room(browser, baseURL);
  try {
    const account = { 'X-Canevif-Account': (await (await host.request.get('/api/auth/me')).json()).user.id };
    const send = data => host.request.post(`/api/boards/${board}/workshop`, { headers: account, data });
    expect((await send({ action: 'timer-start', durationSeconds: 4 })).status()).toBe(200);
    const timer = member.getByRole('timer', { name: 'Temps restant de l’atelier', exact: true });
    await expect(timer).toBeVisible();
    // Une vraie coupure, qui dure jusqu’après la fin.
    await member.context().setOffline(true);
    await expect(member.locator('#connection-status')).not.toContainText('En direct');
    await expect(timer).toBeVisible();
    // Affiché dix secondes après quatre de compte : une page figée un instant le montre plus tard, mais le montre.
    await expect(member.getByText('Temps écoulé', { exact: true })).toBeVisible({ timeout: 14_000 });
  } finally { await close(); }
});

test('E19 · changer le son n’efface pas « Temps écoulé »', async ({ browser, baseURL }) => {
  const { host, member, board, close } = await room(browser, baseURL);
  try {
    const account = { 'X-Canevif-Account': (await (await host.request.get('/api/auth/me')).json()).user.id };
    const send = data => host.request.post(`/api/boards/${board}/workshop`, { headers: account, data });
    expect((await send({ action: 'timer-start', durationSeconds: 4 })).status()).toBe(200);
    await expect(member).toHaveURL(/board=/u);
    await expect(host.getByText('Temps écoulé', { exact: true })).toBeVisible();
    expect((await send({ action: 'timer-sound', sound: 'none' })).status()).toBe(200);
    await host.waitForTimeout(500);
    await expect(host.getByText('Temps écoulé', { exact: true })).toBeVisible();
  } finally { await close(); }
});

test('le rôle d’animation retiré garde le vote en préparation, et rend le clavier au tableau', async ({ browser, baseURL }) => {
  const { host, member, board, close } = await room(browser, baseURL, [object('sticky', 'Idée', 0), object('sticky', 'Autre', 400)]);
  try {
    await facilitateByApi(host, board, member);
    await button(member, 'Animer').click();
    await chooseContextCommand(member.getByRole('menu', { name: 'Animer', exact: true }), 'Lancer un vote', 'Vote');
    const setup = member.getByRole('dialog').filter({ has: member.getByRole('textbox', { name: 'Nom du vote' }) });
    await setup.getByRole('textbox', { name: 'Nom du vote' }).fill('Priorités');
    await facilitateByApi(host, board, member, false);
    await expect(member.getByText(/^Vous n’animez plus ce tableau/u)).toBeVisible();
    await facilitateByApi(host, board, member);
    await expect(setup.getByRole('textbox', { name: 'Nom du vote' })).toHaveValue('Priorités');
  } finally { await close(); }
});

test('un tracé commencé quand le droit d’écrire est retiré ne se pose pas, et cela se dit', async ({ browser, baseURL }) => {
  const { host, member, board, email, close } = await room(browser, baseURL, []);
  try {
    await armTool(member, 'r');
    await member.mouse.move(500, 350);
    await member.mouse.down();
    await member.mouse.move(700, 500, { steps: 5 });
    await grantByApi(host, board, email, 'viewer');
    await expect(member.getByText(/^Votre tracé n’a pas été gardé/u)).toBeVisible();
    await member.mouse.up();
    expect((await (await host.request.get(`/api/boards/${board}`)).json()).objects).toEqual([]);
  } finally { await close(); }
});
