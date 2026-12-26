// Refait les captures du README, en français et en anglais : node scripts/agent/captures.mjs [dossier]
// Serveur jetable de scripts/agent/serve.sh. Personnes, adresses et contenus inventés.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = new URL('../../', import.meta.url);
const folder = process.argv[2] ?? fileURLToPath(new URL('docs/images/', root));
const baseURL = process.env.BASE ?? 'http://127.0.0.1:4300';
const installed = '/opt/pw-browsers/chromium';

const words = {
  fr: {
    locale: 'fr-FR', live: 'En direct', board: 'Fête du quartier',
    title: 'Fête du quartier : par où commencer ?', question: 'Comment pourrions-nous faire venir tous les voisins ?',
    steps: ['Lisez la question ensemble.', 'Huit minutes en silence, une idée par post-it.', 'Rapprochez les idées voisines.', 'Votez, puis gardez trois pistes.'],
    ideas: ['Un grand repas où chacun apporte un plat', 'Des jeux en bois devant l’école', 'Une fanfare qui passe dans chaque rue', 'Des affiches dessinées par les enfants', 'Une scène ouverte le soir',
      'Un atelier pour réparer les vélos', 'Un coin calme à l’ombre', 'Prêter les tables du gymnase', 'Un troc de plantes', 'Une photo de tout le quartier',
      'Une visite du jardin partagé', 'Des invitations sous chaque porte', 'Un concours de gâteaux', 'Une chorale d’un jour', 'Un film en plein air'],
    themes: [['Manger', 'Un stand par rue', 'De l’eau partout', 'Une carte des plats'], ['Jouer', 'Un tournoi de pétanque', 'Une chasse au trésor', 'Un mur à peindre'], ['Accueillir', 'Un point d’accueil', 'Des badges prénom', 'Un plan pour les poussettes']],
    all: 'Toutes les idées', kept: 'Nos trois pistes', tracks: ['Le grand repas, une table par rue', 'La fanfare, de rue en rue', 'Les affiches des enfants'], vote: 'Quelles idées garder ?', diagram: 'Une demande, de bout en bout',
  },
  en: {
    locale: 'en-US', live: 'Live', board: 'Street party',
    title: 'Street party: where do we start?', question: 'How might we get every neighbor to come?',
    steps: ['Read the question together.', 'Eight quiet minutes, one idea per sticky note.', 'Move similar ideas together.', 'Vote, then keep three leads.'],
    ideas: ['One big meal, everyone brings a dish', 'Wooden games by the school', 'A brass band down every street', 'Posters drawn by the children', 'An open stage in the evening',
      'A bike repair workshop', 'A quiet corner in the shade', 'Borrow the sports hall tables', 'A plant swap', 'A photo of the whole street',
      'A tour of the shared garden', 'An invitation under every door', 'A cake contest', 'A choir for a day', 'An outdoor film'],
    themes: [['Eat', 'One stall per street', 'Water everywhere', 'A map of the dishes'], ['Play', 'A pétanque contest', 'A treasure hunt', 'A wall to paint'], ['Welcome', 'A welcome desk', 'First-name badges', 'A map for strollers']],
    all: 'All the ideas', kept: 'Our three leads', tracks: ['The big meal, one table per street', 'The band, street by street', 'The children’s posters'], vote: 'Which ideas do we keep?', diagram: 'A request, end to end',
  },
};

/** Le modèle « Remue-méninges », rempli : les identifiants sont neufs, les places et les couleurs restent celles du modèle. */
function filledScene(text) {
  const { objects, gridAreas } = JSON.parse(readFileSync(new URL('server/templates/remue-meninges.json', root), 'utf8')).scene;
  const ids = new Map(objects.map(({ id }) => [id, randomUUID()]));
  const written = [text.title, null, '1', text.steps[0], '2', text.steps[1], '3', text.steps[2], '4', text.steps[3], text.question, text.all, ...text.ideas,
    ...text.themes.flat(), text.kept, ...text.tracks];
  const renewed = value => JSON.parse(JSON.stringify(value), (key, item) => ids.get(item) ?? item);
  return { gridAreas: renewed(gridAreas), objects: renewed(objects).map((object, index) => ({ ...object, text: written[index] ?? '' }))
    .filter(({ text, type }) => text || type !== 'text') };
}

mkdirSync(folder, { recursive: true });
const browser = await chromium.launch(existsSync(installed) ? { executablePath: installed } : {});
try {
  for (const [language, text] of Object.entries(words)) {
    const person = async (name, options = {}) => {
      const context = await browser.newContext({ baseURL, locale: text.locale, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, ...options });
      const page = await context.newPage();
      const email = `${randomUUID()}@example.test`;
      const response = await page.request.post('/api/auth/register', { data: { name, email, password: randomUUID() } });
      if (!response.ok()) throw new Error(`Inscription refusée : ${response.status()}`);
      const { user } = await (await page.request.get('/api/auth/me')).json();
      return { page, email, headers: { 'X-Canevif-Account': user.id } };
    };
    const call = async (who, path, data) => {
      const response = await who.page.request.post(path, { data, headers: { ...who.headers, ...(language !== 'fr' && { 'X-Canevif-Language': language }) } });
      if (!response.ok()) throw new Error(`${path} : ${response.status()} ${await response.text()}`);
      return response.json();
    };
    const open = async (who, id) => {
      await who.page.goto(`/?board=${id}`);
      await who.page.locator('#connection-status').filter({ hasText: text.live }).waitFor({ timeout: 10_000 });
    };
    // La grande image en double densité ; les deux petites, affichées à demi-largeur, en densité simple.
    const shot = (page, name) => page.screenshot({ path: `${folder}/${name}.${language}.png`, scale: name === 'tableau' ? 'device' : 'css' });

    const owner = await person('Camille');
    const others = await Promise.all(['Noé', 'Inès', 'Sacha'].map(name => person(name, { deviceScaleFactor: 1 })));
    const everyone = [owner, ...others];
    const { board } = await call(owner, '/api/boards/import', { format: 'canevif-board', version: 3, name: text.board, importId: randomUUID(), scene: { textFormats: [], ...filledScene(text) } });
    for (const { email } of others) await call(owner, `/api/boards/${board.id}/share`, { email, role: 'editor' });
    await Promise.all(everyone.map(who => open(who, board.id)));

    // Trois personnes montrent ce qu’elles lisent.
    const places = [[560, 440], [905, 520], [1010, 700]];
    await owner.page.waitForTimeout(1000);
    await Promise.all(others.map(async ({ page }, index) => {
      await page.mouse.move(places[index][0] - 30, places[index][1] - 20);
      await page.mouse.move(...places[index], { steps: 6 });
    }));
    await owner.page.waitForTimeout(600);
    await shot(owner.page, 'tableau');

    // Toutes votent, puis le vote se ferme : les totaux paraissent sur les post-it.
    const read = await (await owner.page.request.get(`/api/boards/${board.id}`)).json();
    const byText = new Map((read.board.objects ?? read.objects).map(object => [object.text, object.id]));
    const vote = randomUUID(), voting = `/api/boards/${board.id}/voting`;
    await call(owner, voting, { action: 'start', id: vote, name: text.vote, votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
    const ballots = [[0, 2, 3], [0, 2, 14], [0, 3, 9], [0, 2, 5]];
    await Promise.all(everyone.map((who, index) => call(who, voting,
      { action: 'vote', id: vote, expectedVersion: 0, votes: ballots[index].map(number => byText.get(text.ideas[number])) })));
    await call(owner, voting, { action: 'close', id: vote });
    await owner.page.waitForTimeout(800);
    await owner.page.keyboard.press('Escape');
    await owner.page.keyboard.press('0');
    await owner.page.waitForTimeout(800);
    await shot(owner.page, 'vote');

    const { board: diagram } = await call(owner, '/api/templates/canevif.processus-couloirs/boards', { name: text.diagram });
    await open(owner, diagram.id);
    await owner.page.waitForTimeout(1000);
    await shot(owner.page, 'schema');
    await Promise.all(everyone.map(({ page }) => page.context().close()));
  }
} finally { await browser.close(); }
