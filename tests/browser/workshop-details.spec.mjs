import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { plannedBoard } from './planned-board.mjs';
import { acknowledgePrivateMode, armTool, chooseContextCommand, createBoardByApi, facilitateByApi, grantByApi, openAtStartView, openFacilitation, presentTogether,
  privateModeRead, registerByApi } from './support.mjs';

// Un essai par défaut relevé pendant un atelier : chacun échoue sans sa correction.
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const region = (page, name) => page.getByRole('region', { name, exact: true });
const privateBar = page => region(page, 'Mode privé en cours');
const object = (type, text, x, more) => ({ id: randomUUID(), type, text, x, y: -80, w: 160, h: 160, ...more });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');
test.use({ actionTimeout: 10_000 });

async function room(browser, baseURL, objects = [], { steps, viewport = { width: 1440, height: 900 } } = {}) {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', locale: 'fr-FR', serviceWorkers: 'block' })));
  // Une présentation reste dans la fenêtre : le plein écran n’est pas l’objet de ces essais.
  for (const context of contexts) await context.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false }));
  await acknowledgePrivateMode(contexts[1]);
  const [host, member] = await Promise.all(contexts.map(context => context.newPage()));
  await registerByApi(host, 'Camille Atelier');
  const email = await registerByApi(member, 'Noa Contribution');
  const plan = objects.length ? await plannedBoard(host, objects, steps ?? []) : undefined;
  const board = plan?.id ?? await createBoardByApi(host, 'Atelier');
  await grantByApi(host, board, email, 'editor');
  await openAtStartView(host, board);
  await openAtStartView(member, board, undefined, host);
  for (const page of [host, member]) await live(page);
  const account = async page => ({ 'X-Canevif-Account': (await (await page.request.get('/api/auth/me')).json()).user.id });
  const post = async (page, path, data) => page.request.post(`/api/boards/${board}/${path}`, { headers: await account(page), data });
  const get = async (page, path = '') => (await page.request.get(`/api/boards/${board}${path}`, { headers: await account(page) })).json();
  const startVote = async (more = {}) => {
    const id = randomUUID();
    expect((await post(host, 'voting', { action: 'start', id, name: 'Priorités', votes: 2, closers: 'owner', kinds: ['sticky', 'shape'], objectIds: null, ...more })).status()).toBe(200);
    return id;
  };
  const at = async (page, x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
  return { host, member, email, board, plan, contexts, post, get, at, startVote, closeVote: id => post(host, 'voting', { action: 'close', id }) };
}
/** Lance la manche ; qui l’a lancée valide son explication. */
async function startRound(f) {
  await openFacilitation(f.host, 'Mode privé');
  await button(f.host, 'Lancer le mode privé').click();
  await expect(privateBar(f.host)).toBeVisible();
  await privateModeRead(f.member);
}
async function endRound({ host, get, post }) {
  const { round } = await get(host, '/private-workshop');
  expect((await post(host, 'private-workshop', { action: 'close', roundId: round.id })).status()).toBe(200);
}
const scenario = (name, objects, run, options) => test(name, async ({ browser, baseURL }) => {
  const f = await room(browser, baseURL, objects?.(), options?.());
  try { await run(f); } finally { await Promise.all(f.contexts.map(context => context.close())); }
});
const joinVote = async page => { await button(page, 'Commencer à voter').click(); return region(page, 'Vote en cours'); };

scenario('E64 · un texte privé à reprendre ne cache pas le vote suivant', () => [object('sticky', 'Idée', 300)], async f => {
  await startRound(f);
  await f.member.route(url => url.pathname.endsWith('/private-workshop'), route => route.request().method() === 'POST' ? route.abort() : route.continue());
  await armTool(f.member, 'n');
  await f.member.mouse.click(...await f.at(f.member, -200, 0));
  await f.member.keyboard.type('Jamais parti');
  await f.member.keyboard.press('Escape');
  await endRound(f);
  await expect(f.member.getByText(/^Texte non confirmé/u)).toBeVisible();
  await f.startVote();
  await expect(region(f.member, 'Vote en cours')).toBeVisible();
  await expect(f.member.getByText(/^Texte non confirmé/u)).toBeVisible();
});

scenario('E10 · les résultats d’un vote attendent la fin du mode privé', () => [object('sticky', 'Idée', 0)], async f => {
  const id = await f.startVote();
  await button(f.member, 'Plus tard').click();
  await presentInMember(f.member);
  await f.post(f.member, 'voting', { action: 'vote', id, expectedVersion: 0, votes: [(await f.get(f.host)).objects[0].id] });
  await f.closeVote(id);
  const round = await f.post(f.host, 'private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false });
  expect(round.status()).toBe(200);
  await button(region(f.member, 'Commandes de présentation'), 'Terminer la présentation').click();
  await expect(privateBar(f.member)).toBeVisible();
  await f.member.waitForTimeout(1_500);
  await expect(f.member.getByRole('dialog', { name: 'Résultats des votes', exact: true })).toHaveCount(0);
  await endRound(f);
  await expect(f.member.getByRole('dialog', { name: 'Résultats des votes', exact: true })).toBeVisible();
});
const presentInMember = async page => { await button(page, 'Présenter').click(); await expect(region(page, 'Commandes de présentation')).toBeVisible(); };

test('E5 · une voix sur un objet masqué ensuite se reprend sans rien montrer de lui', async ({ browser, baseURL }) => {
  const [secret, known] = [object('sticky', 'Le lauréat', -300), object('sticky', 'Budget', 200)];
  const f = await room(browser, baseURL, [secret, known], { steps: [secret] });
  try {
    await f.startVote();
    const bar = await joinVote(f.member);
    await button(bar, 'Voter depuis une liste').click();
    await button(f.member, 'Voter pour « Le lauréat »').click();
    await expect(bar).toContainText('1 vote restant');
    await f.member.keyboard.press('Escape');
    await f.plan.cover('hide', secret);
    await expect(f.member.getByRole('img', { name: 'Étape masquée', exact: true })).toBeVisible();
    await button(bar, 'Voter depuis une liste').click();
    await expect(f.member.getByText('Le lauréat')).toHaveCount(0);
    await button(f.member, 'Retirer un vote à « Contenu masqué »').click();
    await expect(bar).toContainText('2 votes restants');
  } finally { await Promise.all(f.contexts.map(context => context.close())); }
});

scenario('E1 · le texte d’une copie liée n’entre jamais dans le vote', () => [object('sticky', 'Idée', 300)], async f => {
  const secret = object('sticky', 'Salaires de la direction', 0);
  const source = (await (await f.host.request.post('/api/boards/import', { data: { name: 'Ailleurs', objects: [secret] } })).json()).board.id;
  const { draftScope } = await f.get(f.host);
  expect((await f.post(f.host, 'synced-copies', { id: randomUUID(), sourceBoardId: source, sourceObjectId: secret.id, draftScope, x: -200, y: -80 })).status()).toBe(201);
  const id = await f.startVote();
  const bar = await joinVote(f.host);
  await button(bar, 'Voter depuis une liste').click();
  await button(f.host, 'Voter pour « Copie liée 1 »').click();
  await expect(bar).toContainText('1 vote restant');
  await f.host.keyboard.press('Escape');
  await expect.poll(async () => (await f.get(f.host, '/voting')).active.mine.votes.length).toBe(1);
  await f.closeVote(id);
  expect(JSON.stringify(await f.get(f.host, `/voting/${id}`))).not.toContain('Salaires');
  const results = f.host.getByRole('dialog', { name: 'Résultats des votes', exact: true });
  await expect(results.getByText('Contenu d’un autre tableau, non gardé par le vote')).toBeVisible();
  await expect(results).not.toContainText('Salaires');
  await expect(results.getByText('Forme', { exact: true })).toHaveCount(0);
});

scenario('E6 · « tous vos votes » ne survit pas à la fin du vote', () => [object('sticky', 'Idée', -100)], async f => {
  const id = await f.startVote({ votes: 1 });
  const bar = await joinVote(f.member);
  const target = await f.at(f.member, -20, 0);
  await f.member.mouse.click(...target);
  await expect(bar).toContainText('Tous vos votes sont placés');
  await f.member.mouse.click(target[0] - 30, target[1] - 30);
  await expect(bar.getByRole('alert')).toContainText('Vous avez utilisé tous vos votes');
  await f.closeVote(id);
  await expect(bar).toHaveCount(0);
  await f.startVote();
  await expect(region(f.member, 'Vote en cours')).toBeVisible();
  await expect(region(f.member, 'Vote en cours').getByRole('alert')).toHaveCount(0);
});

scenario('E61 · un lancement qui aboutit sans réponse ne demande pas de réessayer', () => [object('sticky', 'Idée', 0)], async f => {
  let lost = false;
  await f.host.route(url => url.pathname.endsWith('/voting'), async route => {
    if (lost || route.request().method() !== 'POST') return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await button(f.host, 'Animer').click();
  await chooseContextCommand(f.host.getByRole('menu', { name: 'Animer', exact: true }), 'Lancer un vote', 'Vote');
  await button(f.host, 'Lancer le vote').click();
  await expect(region(f.host, 'Vote en cours')).toBeVisible();
  await f.host.waitForTimeout(500);
  await expect(f.host.getByText('Action interrompue. Réessayez.')).toHaveCount(0);
});

scenario('K21 · les types se choisissent aussi pour une sélection', () => [object('sticky', 'Un', -300), object('sticky', 'Deux', -100), object('text', 'Titre', 200)], async f => {
  await f.host.getByTestId('board-canvas').focus();
  await f.host.keyboard.press('Control+a');
  await button(f.host, 'Animer').click();
  await chooseContextCommand(f.host.getByRole('menu', { name: 'Animer', exact: true }), 'Lancer un vote', 'Vote');
  const setup = f.host.getByRole('dialog', { name: 'Lancer un vote', exact: true });
  await expect(setup.getByLabel('La sélection (3)')).toBeChecked();
  await setup.getByRole('checkbox', { name: /^Texte/u }).uncheck();
  // Une autre portée repart de tous ses types.
  await setup.getByLabel('Tout le tableau').check();
  await setup.getByLabel('La sélection (3)').check();
  await expect(setup.getByRole('checkbox', { name: /^Texte/u })).toBeChecked();
  await setup.getByRole('checkbox', { name: /^Texte/u }).uncheck();
  await button(setup, 'Lancer le vote').click();
  await expect.poll(async () => (await f.get(f.host, '/voting')).active?.objectIds?.length).toBe(2);
});

scenario('E27 · « 0 réponse » au singulier', undefined, async f => {
  const id = randomUUID();
  await f.post(f.host, 'activities', { action: 'start', id, kind: 'text', prompt: 'Un mot ?', settings: {} });
  await f.post(f.host, 'activities', { action: 'close', id });
  await openFacilitation(f.host, 'Activités');
  await expect(region(f.host, 'Résultats de l’activité').getByText('0 réponse', { exact: true })).toBeVisible();
});

scenario('H124 · un double clic sur « Démarrer les groupes » ne laisse pas d’erreur', () => [object('frame', 'Nord', -500, { w: 400, h: 300 }), object('frame', 'Sud', 0, { w: 400, h: 300 })], async f => {
  await openFacilitation(f.host, 'Groupes d’atelier');
  const dialog = f.host.getByRole('dialog', { name: 'Groupes d’atelier' });
  for (const name of ['Nord', 'Sud']) await dialog.getByRole('checkbox', { name, exact: true }).check();
  await button(dialog, 'Démarrer les groupes').evaluate(node => { node.click(); node.click(); });
  await expect(button(dialog, 'Démarrer les groupes')).toHaveCount(0);
  await f.host.waitForTimeout(600);
  await expect(f.host.getByText('Un atelier en sous-groupes est déjà ouvert.')).toHaveCount(0);
});

scenario('E34 · un nom de groupe ne coupe pas un émoji', () => [object('frame', `${'a'.repeat(77)}👩‍💻`, -500, { w: 400, h: 300 }), object('frame', 'Sud', 0, { w: 400, h: 300 })], async f => {
  await openFacilitation(f.host, 'Groupes d’atelier');
  const dialog = f.host.getByRole('dialog', { name: 'Groupes d’atelier' });
  await dialog.getByRole('checkbox', { name: /^aaa/u }).check();
  await expect(dialog.getByRole('textbox', { name: /^Nom du groupe pour « aaa/u })).toHaveValue('a'.repeat(77));
});

test('E35 · une zone masquée n’est pas proposée comme groupe', async ({ browser, baseURL }) => {
  const zones = ['Nord', 'Surprise', 'Sud'].map((text, index) => object('frame', text, index * 450 - 600, { w: 400, h: 300 }));
  const f = await room(browser, baseURL, zones, { steps: zones });
  try {
    await f.plan.cover('hide', zones[1]);
    await expect(f.host.getByRole('img', { name: 'Étape masquée', exact: true })).toBeVisible();
    await openFacilitation(f.host, 'Groupes d’atelier');
    const dialog = f.host.getByRole('dialog', { name: 'Groupes d’atelier' });
    await expect(dialog.getByRole('checkbox', { name: 'Nord', exact: true })).toBeVisible();
    await expect(dialog.getByText('Surprise')).toHaveCount(0);
    await expect(dialog.getByRole('group', { name: 'Zones des groupes' }).getByRole('checkbox')).toHaveCount(2);
  } finally { await Promise.all(f.contexts.map(context => context.close())); }
});

test('E13 · qui n’a pas rejoint une présentation supprime encore une zone remplie', async ({ browser, baseURL }) => {
  const zone = object('frame', 'Idées', -300, { y: -200, w: 500, h: 400 });
  const f = await room(browser, baseURL, [zone, object('sticky', 'Dedans', -200, { frameParentId: zone.id })]);
  try {
    await presentTogether(f.host);
    await button(f.member, 'Masquer l’invitation à présenter').click();
    await f.member.mouse.click(...await f.at(f.member, 150, 150));
    await f.member.keyboard.press('Delete');
    await button(f.member.getByRole('dialog', { name: 'Supprimer la zone « Idées » ?' }), 'Zone et son contenu').click();
    await expect.poll(async () => (await f.get(f.member)).objects.length).toBe(0);
  } finally { await Promise.all(f.contexts.map(context => context.close())); }
});

scenario('E48 · la fin se dit quand la personne qui présente perd son droit', () => [object('frame', 'Accueil', -200, { w: 400, h: 300 })], async f => {
  await presentTogether(f.member);
  await button(f.host, 'Rejoindre la présentation').click();
  await expect(region(f.host, 'Commandes de présentation')).toBeVisible();
  await grantByApi(f.host, f.board, f.email, 'viewer');
  await expect(region(f.host, 'Commandes de présentation')).toHaveCount(0);
  await expect(f.host.getByText('La présentation est terminée.', { exact: true })).toBeVisible();
});

scenario('E22 · la bande du vote ne couvre pas l’étape présentée', () => [object('frame', 'Ouverture', -450, { y: -300, w: 900, h: 600 })], async f => {
  const zone = (await f.get(f.host)).objects[0].id;
  const id = await f.startVote({ kinds: ['frame'] });
  expect((await f.post(f.host, 'voting', { action: 'vote', id, expectedVersion: 0, votes: [zone] })).status()).toBe(200);
  await f.host.reload();
  await live(f.host);
  await presentInMember(f.host);
  const bar = region(f.host, 'Vote en cours');
  await button(bar, 'Reprendre').click();
  const mark = f.host.locator(`[data-testid="canvas-vote-mark"][data-object-id="${zone}"]`);
  await expect(mark).toBeVisible();
  await f.host.waitForTimeout(600);
  const [band, corner] = await Promise.all([bar.boundingBox(), mark.boundingBox()]);
  expect(corner.y).toBeGreaterThan(band.y + band.height);
});

scenario('E28 · supprimer une étape du plan prévient que sa consigne part aussi', () => [object('sticky', 'Étape', 0)], async f => {
  const note = (await f.get(f.host)).objects[0];
  await f.plan.pin(note);
  await f.host.reload();
  await live(f.host);
  await button(f.host, 'Plan de présentation').click();
  await expect(f.host.getByRole('list', { name: 'Étapes du plan de présentation' })).toContainText('Étape');
  await f.host.mouse.click(...await f.at(f.host, 80, 0));
  await f.host.keyboard.press('Delete');
  await expect(f.host.getByText(/^L’objet a aussi quitté le plan/u)).toBeVisible();
});

scenario('K8 · H tenu depuis un bouton de la barre donne le laser, sans armer la main', undefined, async f => {
  const sent = [];
  f.host.on('websocket', socket => socket.on('framesent', ({ payload }) => sent.push(String(payload))));
  await f.host.reload();
  await live(f.host);
  await f.host.getByTestId('board-canvas').hover();
  await button(f.host, 'Animer').focus();
  await f.host.keyboard.down('h');
  await f.host.waitForTimeout(500);
  await f.host.mouse.move(500, 400, { steps: 4 });
  await expect.poll(() => sent.some(text => text.startsWith('{"type":"laser"'))).toBe(true);
  await f.host.keyboard.up('h');
  await expect(button(f.host, 'Déplacer la vue (H)')).not.toHaveAttribute('aria-pressed', 'true');
});

scenario('K9 · un verrou de l’animation s’explique à un participant', () => [object('sticky', 'Règles', -80)], async f => {
  await f.host.mouse.click(...await f.at(f.host, 0, 0), { button: 'right' });
  await chooseContextCommand(f.host.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Seuls les animateurs peuvent déverrouiller', 'Verrouiller');
  await expect.poll(async () => (await f.get(f.host)).objects[0].locked).toBe(true);
  await f.member.mouse.click(...await f.at(f.member, 0, 0), { button: 'right' });
  await chooseContextCommand(f.member.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Déverrouiller', 'Contenu');
  await expect(f.member.getByText('Seules les personnes qui animent le tableau peuvent lever ce verrou.')).toBeVisible();
  await expect(f.member.getByText('Le verrou d’animation se gère dans les propriétés.')).toHaveCount(0);
});

scenario('K35 · la case des outils nomme aussi les modèles', undefined, async f => {
  await openFacilitation(f.host, 'Outils des participants');
  await expect(f.host.getByRole('dialog', { name: 'Outils des participants', exact: true }).getByRole('checkbox', { name: 'Bibliothèque de contenu et modèles', exact: true })).toBeAttached();
});

scenario('E24 · le rôle d’animation retiré rend le clavier au tableau', undefined, async f => {
  await facilitateByApi(f.host, f.board, f.member);
  await button(f.member, 'Animer').focus();
  await facilitateByApi(f.host, f.board, f.member, false);
  await expect(button(f.member, 'Animer')).toHaveCount(0);
  await expect.poll(() => f.member.evaluate(() => document.activeElement.tagName)).toBe('CANVAS');
});

scenario('K36 · en privé, « Dessiner » garde sa place en fin de barre', undefined, async f => {
  await startRound(f);
  const [draw, tables] = await Promise.all(['Dessiner (D)', 'Tableaux et zones'].map(name => button(f.member, name).boundingBox()));
  expect(draw.y).toBeGreaterThan(tables.y);
});

scenario('K68 · qui lance le mode privé en reçoit aussi l’explication', undefined, async f => {
  await button(f.host, 'Animer').click();
  await f.host.getByRole('menu', { name: 'Animer', exact: true }).getByRole('menuitem', { name: 'Mode privé', exact: true }).click();
  await button(f.host, 'Lancer le mode privé').click();
  await button(f.host.getByRole('dialog', { name: 'Mode privé', exact: true }), 'J’ai compris').click();
});

scenario('E9 · une cellule privée ouverte à la révélation ne propose pas un second tableau', undefined, async f => {
  await startRound(f);
  await button(f.member, 'Tableaux et zones').click();
  await f.member.getByRole('button', { name: /^Tableau(?!x)/u }).last().click();
  const table = f.member.getByRole('group', { name: /^Mon tableau privé/u });
  await expect(table).toBeVisible();
  await expect.poll(async () => (await f.get(f.member, '/private-workshop')).notes.length).toBe(1);
  const box = await table.boundingBox();
  await f.member.mouse.dblclick(box.x + 30, box.y + 20);
  await f.member.keyboard.type('Budget');
  await endRound(f);
  await expect.poll(async () => (await f.get(f.member)).objects.filter(({ type }) => type === 'table').length).toBe(1);
  await expect(f.member.getByText(/^Texte non confirmé/u)).toBeVisible();
  await expect(f.member.getByRole('button', { name: /^Poser/u })).toHaveCount(0);
});

scenario('un tableau privé enregistré revient en entier quand le droit d’écrire disparaît pendant une coupure', undefined, async f => {
  await startRound(f);
  await button(f.member, 'Tableaux et zones').click();
  await f.member.getByRole('button', { name: /^Tableau(?!x)/u }).last().click();
  const table = f.member.getByRole('group', { name: /^Mon tableau privé/u });
  await expect(table).toBeVisible();
  const box = await table.boundingBox();
  await f.member.mouse.dblclick(box.x + 30, box.y + 20);
  await f.member.keyboard.type('Déjà rangé');
  await f.member.keyboard.press('Tab');
  await expect.poll(async () => JSON.stringify(await f.get(f.member, '/private-workshop'))).toContain('"type":"table"');
  await f.member.waitForTimeout(1_500);
  await f.contexts[1].setOffline(true);
  await f.member.keyboard.type('Écrit sans liaison');
  await f.member.keyboard.press('Tab');
  await f.member.waitForTimeout(500);
  await grantByApi(f.host, f.board, f.email, 'viewer');
  await f.contexts[1].setOffline(false);
  await expect(f.member.getByText(/^Votre tableau attend/u)).toBeVisible({ timeout: 20_000 });
  await expect(f.member.getByText(/^Texte non confirmé/u)).toBeVisible();
  await f.member.evaluate(() => { window.copied = []; navigator.clipboard.writeText = async text => { window.copied.push(text); }; });
  await f.member.getByRole('button', { name: /^Copier/u }).first().click();
  expect(await f.member.evaluate(() => window.copied)).toEqual(['Déjà rangé\nÉcrit sans liaison']);
});

scenario('D38 · une note privée supprimée dans un autre onglet rend ce que l’on y écrivait', undefined, async f => {
  await startRound(f);
  const other = await f.contexts[1].newPage();
  await other.goto(`/?board=${f.board}`);
  await expect(privateBar(other)).toBeVisible();
  await armTool(f.member, 'n');
  await f.member.mouse.click(...await f.at(f.member, 0, 0));
  await f.member.keyboard.type('Une longue idée');
  const twin = other.getByRole('group', { name: /^Mon post-it privé/u });
  await expect(twin).toHaveAttribute('aria-label', /Une longue idée/u);
  await twin.focus();
  await other.keyboard.press('Delete');
  await expect(f.member.getByText(/^Texte non confirmé/u)).toBeVisible();
});

scenario('à la révélation, la frappe commencée dans une note encore vide revient à son auteur', undefined, async f => {
  await startRound(f);
  await armTool(f.member, 'n');
  await f.member.mouse.click(...await f.at(f.member, 0, 0));
  await expect(f.member.getByRole('textbox', { name: 'Texte du post-it privé', exact: true })).toBeFocused();
  await expect.poll(async () => (await f.get(f.member, '/private-workshop')).notes.length).toBe(1);
  await f.member.waitForTimeout(1_700);
  await endRound(f);
  await expect(privateBar(f.member)).toHaveCount(0);
  await f.member.keyboard.type('mon avis', { delay: 60 });
  await expect(f.member.getByText(/^Texte non confirmé/u)).toBeVisible();
  expect((await f.get(f.host)).objects.filter(({ text }) => /avis/u.test(text ?? ''))).toEqual([]);
});

test('résultats ouverts : le texte d’un objet masqué ne reparaît pas quand on le supprime', async ({ browser, baseURL }) => {
  const [secret, known] = [object('sticky', 'Le lauréat', -300), object('sticky', 'Budget', 200)];
  const f = await room(browser, baseURL, [secret, known], { steps: [secret] });
  try {
    const id = await f.startVote();
    expect((await f.post(f.host, 'voting', { action: 'vote', id, expectedVersion: 0, votes: [secret.id, known.id] })).status()).toBe(200);
    await button(f.member, 'Plus tard').click();
    await f.closeVote(id);
    const results = f.member.getByRole('dialog', { name: 'Résultats des votes', exact: true });
    await expect(results).toContainText('Le lauréat');
    await f.plan.cover('hide', secret);
    await expect(results).toContainText('Contenu masqué');
    await expect(results).not.toContainText('Le lauréat');
    await f.member.evaluate(() => new MutationObserver(() => { if (document.body.textContent.includes('Le lauréat')) document.documentElement.dataset.leaked = 'oui'; })
      .observe(document.body, { childList: true, subtree: true, characterData: true }));
    await f.host.evaluate(({ board, objectId }) => new Promise(resolve => {
      const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${board}/live`);
      socket.onmessage = ({ data }) => {
        const { type, draftScope } = JSON.parse(data);
        if (type === 'snapshot') { socket.send(JSON.stringify({ type: 'op', draftScope, op: { id: crypto.randomUUID(), kind: 'delete', objectId } })); setTimeout(resolve, 300); }
      };
    }), { board: f.board, objectId: secret.id });
    await expect.poll(async () => (await f.get(f.host)).objects.length).toBe(1);
    await f.member.waitForTimeout(800);
    await expect(results).toContainText('Contenu masqué');
    await expect(f.member.locator('html')).not.toHaveAttribute('data-leaked', 'oui');
    await expect(results).not.toContainText('Le lauréat');
  } finally { await Promise.all(f.contexts.map(context => context.close())); }
});

scenario('un quiz dont le temps est écoulé n’invite plus à répondre', undefined, async f => {
  let left = 0;
  const invited = f.member.getByText('Activité ouverte : Quel jour ?');
  await f.member.route(url => url.pathname.endsWith('/activities'), route => route.request().method() !== 'GET' ? route.continue()
    : route.fulfill({ json: { activity: { id: randomUUID(), kind: 'quiz', prompt: 'Quel jour ?', active: true, myResponse: null, settings: {}, results: null, timing: { serverNow: 1_000, endsAt: 1_000 + left } } } }));
  const announce = () => f.member.reload().then(() => live(f.member));
  await announce();
  await f.member.waitForTimeout(1_500);
  await expect(invited).toHaveCount(0);
  left = 5_000;
  await announce();
  await expect(invited).toBeVisible();
  await expect(invited).toHaveCount(0, { timeout: 8_000 });
});

scenario('« Démarrer les groupes » repart aussitôt après un refus', () => [object('frame', 'Un', -300), object('frame', 'Deux', 100)], async f => {
  const starts = [];
  await f.host.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    socket.onMessage(wire => {
      if (JSON.parse(String(wire)).type !== 'breakout-start') return server.send(wire);
      starts.push(wire);
      if (starts.length > 1) return server.send(wire);
      socket.send(JSON.stringify({ type: 'error', code: 'breakout_editor_unavailable', message: 'Une personne est partie.' }));
    });
  });
  await f.host.reload();
  await live(f.host);
  await openFacilitation(f.host, 'Groupes d’atelier');
  const groups = f.host.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
  for (const name of ['Un', 'Deux']) await groups.getByRole('checkbox', { name, exact: true }).check();
  const start = button(groups, 'Démarrer les groupes');
  await start.click();
  await expect(groups.getByText('Une personne est partie.', { exact: true })).toBeVisible();
  await start.click();
  await expect.poll(() => starts.length, { timeout: 1_500 }).toBe(2);
  await expect(button(groups, 'Terminer les groupes')).toBeVisible();
});
