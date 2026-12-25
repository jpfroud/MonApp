// Séance à deux sur l'image : Camille lit Canevif en français, Ana en anglais, sans rien régler. Une visite et un changement de langue la terminent.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/deux-langues.mjs <image> <dossier des captures> <largeur de Camille> <largeur d'Ana>
// Les captures se regardent : ce programme ne juge que les faits, et le français resté dans une page anglaise.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { bench, note, sticky } from './banc.mjs';
import { french } from './francais-visible.mjs';

const [image, out, wide = '1440', other = '390'] = process.argv.slice(2);
if (!image || !out) throw new Error('Usage : deux-langues.mjs <image> <dossier> [<largeur> <largeur>]');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen)?.slice(0, 700)}`); if (!right) process.exitCode = 1; };
const size = width => ({ width: Number(width), height: width === '390' ? 844 : 900 });
const own = ['Camille Martin', 'Ana Stone', 'Séance à deux', 'Essai de retour', 'Budget 2027', 'Prix clair', 'Fast delivery', 'Projet', 'Équipe', 'Français', 'Idées du groupe', 'Secret de Camille'];
const node = (text, parent, x, y) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text, mindMapParentId: parent?.id ?? null, x, y, w: 110, h: 46 });
const root = node('Projet', null, -160, -200), branch = node('Équipe', root, 10, -200);

await bench({ first: image, out, names: ['Camille Martin', 'Ana Stone'], secure: true, objects: [root, branch, sticky('Budget 2027', -160, -120, { w: 110, h: 110 })],
  env: { CANEVIF_VISITOR_LINKS: 1, CANEVIF_VISITOR_CONTRIBUTION: 1 }, pages: [{ locale: 'fr-FR', viewport: size(wide) }, { locale: 'en-US', viewport: size(other) }] }, async ({ people, path, call, read, visit }) => {
  const [camille, ana] = people.map(({ page }) => page), [owner] = people;
  const id = path.split('/').at(-1);
  const shot = async (page, name) => { await page.waitForTimeout(500); await page.screenshot({ path: join(out, `${name}.png`) }); };
  const faults = [];
  /** Une page anglaise : la capture, puis ce qui s'y lit encore en français. */
  const english = async (page, name) => { await shot(page, name); for (const text of await french(page.locator('body'), own)) faults.push(`${name} · ${text}`); };
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const live = (page, word) => page.locator('#connection-status').filter({ hasText: word }).waitFor({ timeout: 15_000 });
  const run = async (page, name) => {
    await page.getByTestId('board-canvas').press('ControlOrMeta+/');
    const actions = page.getByRole('dialog', { name: 'Actions', exact: true });
    await actions.getByRole('searchbox').or(actions.getByRole('textbox')).first().fill(name);
    await button(actions, name).first().click();
  };
  const point = async (page, x, y) => { const box = await page.getByTestId('board-canvas').boundingBox(); return [box.x + box.width / 2 + x, box.y + box.height / 2 + y]; };
  const write = async (page, x, y, text) => {
    await page.getByTestId('board-canvas').press('n');
    await page.mouse.click(...await point(page, x, y));
    await page.keyboard.type(text, { delay: 25 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  };
  const wait = async (label, probe) => { for (let tries = 0; tries < 60; tries += 1) { if (await probe()) return check(label, true); await camille.waitForTimeout(150); } check(label, false, (await read()).objects.map(({ type, text }) => `${type} ${text}`)); };
  const holds = text => async () => (await read()).objects.some(object => object.text.includes(text));

  // 1. L'accueil, puis le tableau.
  await camille.goto('/');
  await camille.locator('#create-board').waitFor();
  await shot(camille, '01-accueil-fr');
  await ana.goto('/');
  await ana.locator('#create-board').waitFor();
  check('Ana : la page s’annonce en anglais', await ana.locator('html').getAttribute('lang') === 'en');
  await english(ana, '01-accueil-en');
  await camille.goto(`/?board=${id}`); await live(camille, 'En direct');
  await ana.goto(`/?board=${id}`); await live(ana, 'Live');
  await english(ana, '02-tableau-en');

  // 2. Chacune écrit ; une zone dessinée par Camille prend tout.
  await Promise.all([write(camille, -90, 60, 'Prix clair'), write(ana, 80, 60, 'Fast delivery')]);
  await wait('écrit en même temps : les deux textes', async () => await holds('Prix clair')() && await holds('Fast delivery')());
  note('fonds des post-it', (await read()).objects.filter(({ type }) => type === 'sticky').map(({ text, fill }) => `${text} ${fill}`));
  await shot(camille, '03-ecrit-fr');
  await english(ana, '03-ecrit-en');
  if (wide !== '390') {
    await camille.getByTestId('board-canvas').press('f');
    await camille.mouse.move(...await point(camille, -200, -260));
    await camille.mouse.down();
    await camille.mouse.move(...await point(camille, 0, 0), { steps: 6 });
    await camille.mouse.move(...await point(camille, 200, 240), { steps: 6 });
    await camille.mouse.up();
    await camille.waitForTimeout(900);
    await camille.keyboard.press('Escape'); await camille.keyboard.press('Escape');
    const { objects } = await read(), zone = objects.find(({ type }) => type === 'frame');
    check('zone de Camille : elle prend tout', zone && objects.filter(({ id }) => id !== zone.id).every(({ frameParentId }) => frameParentId === zone.id), objects.map(({ text, frameParentId }) => [text, Boolean(frameParentId)]));
    await shot(camille, '04-zone-fr');
    await english(ana, '04-zone-en');
  }

  // 3. Mode privé, puis vote : chacune lit l'annonce dans sa langue.
  await run(camille, 'Mode privé');
  await shot(camille, '05-prive-reglage-fr');
  await button(camille, 'Lancer le mode privé').or(button(camille, 'Commencer le mode privé')).or(button(camille, 'Commencer')).or(button(camille, 'Lancer')).first().click();
  await button(ana, 'Got it').waitFor({ timeout: 8000 });
  await english(ana, '05-prive-annonce-en');
  await button(ana, 'Got it').click();
  const known = button(camille, 'J’ai compris');
  if (await known.count()) await known.click();
  await write(camille, -90, 170, 'Secret de Camille');
  await camille.waitForTimeout(800);
  check('mode privé : Ana ne lit pas Camille', !(await ana.locator('body').innerText()).includes('Secret de Camille') && !JSON.stringify((await call(people[1], 'GET', path)).body).includes('Secret de Camille'));
  await shot(camille, '06-prive-fr');
  await english(ana, '06-prive-en');
  await button(camille, 'Tout révéler').first().click();
  const confirm = camille.getByRole('dialog');
  if (await confirm.count()) await confirm.getByRole('button').filter({ hasText: /Révéler/u }).last().click();
  await wait('mode privé révélé', async () => JSON.stringify((await call(people[1], 'GET', path)).body).includes('Secret de Camille'));
  await english(ana, '07-revele-en');
  await run(camille, 'Lancer un vote');
  await button(camille, 'Lancer le vote').click();
  await button(ana, 'Start voting').waitFor({ timeout: 8000 });
  await english(ana, '08-vote-annonce-en');
  await button(ana, 'Start voting').click();
  // L'animatrice est invitée comme les autres. Sa voix reste sur l'objet une fois la page des résultats fermée, chez les deux.
  await button(camille, 'Commencer à voter').click();
  const mark = page => page.locator('[data-testid="canvas-vote-mark"]');
  await camille.mouse.click(...await point(camille, -105, -65)); // « Budget 2027 », que la vue ait bougé ou non.
  await mark(camille).first().waitFor({ timeout: 8000 });
  await english(ana, '08-vote-en');
  await shot(camille, '08-vote-fr');
  await button(camille.getByRole('region', { name: 'Vote en cours', exact: true }), 'Terminer').click();
  // Ana n'a pas voté : la question est posée.
  await button(camille.getByRole('dialog', { name: 'Terminer le vote ?', exact: true }), 'Terminer').click();
  const results = [[camille, camille.getByRole('dialog', { name: 'Résultats des votes', exact: true }), 'Fermer'], [ana, ana.getByRole('dialog', { name: 'Voting session results', exact: true }), 'Close']];
  for (const [, page] of results) await page.waitFor({ timeout: 8000 });
  await shot(camille, '09-vote-fini-fr');
  await english(ana, '09-vote-fini-en');
  for (const [page, dialog, close] of results) { await button(dialog, close).click(); await mark(page).first().waitFor({ timeout: 8000 }); }
  check('page des résultats fermée : la voix reste, chez les deux', await mark(camille).count() === 1 && await mark(ana).count() === 1);
  await shot(camille, '09-voix-gardees-fr');
  await english(ana, '09-voix-gardees-en');
  await camille.keyboard.press('Escape'); await ana.keyboard.press('Escape');

  // 4. Un refus du serveur se lit dans la langue de la personne ; le clavier retrouve sa place après Échap.
  const refused = await call(people[1], 'POST', '/api/boards', { name: 'x'.repeat(500) });
  note('refus du serveur, texte français et phrase à part', { status: refused.status, message: refused.body.message, phrase: Boolean(refused.body.phrase) });
  await run(ana, 'Keyboard shortcuts');
  await ana.getByRole('heading', { name: 'Keyboard shortcuts', exact: true }).first().waitFor({ timeout: 8000 });
  await english(ana, '10-raccourcis-en');
  await ana.keyboard.press('Escape');
  check('après Échap, le clavier est dans la page', await ana.evaluate(() => document.activeElement && document.activeElement !== document.body), 'body');

  // 5. Un visiteur anglais entre par le lien, puis passe au français : le lien reste.
  const link = await call(owner, 'POST', `${path}/visitor-link`, { durationHours: 24, role: 'contribute' });
  note('lien visiteur', link.status);
  const guest = await visit({ locale: 'en-US', viewport: size(other) });
  // Sans HTTPS, les liens visiteurs n'existent pas.
  if (link.status < 300) {
    const { token, url } = link.body.link ? { ...link.body, ...link.body.link } : link.body;
    await guest.goto(url ?? `/visiteur#visiteur=${token}`);
    await button(guest, 'Enter as a visitor').waitFor({ timeout: 10_000 });
    await english(guest, '11-visiteur-entree-en');
    await guest.getByRole('combobox', { name: 'Language', exact: true }).selectOption({ label: 'Français' });
    await button(guest, 'Entrer en visiteur').waitFor({ timeout: 10_000 });
    check('changer de langue : l’adresse ne porte pas le lien', new URL(guest.url()).hash === '');
    await shot(guest, '11-visiteur-entree-fr');
    await button(guest, 'Entrer en visiteur').click();
    await live(guest, 'En direct');
    await shot(guest, '12-visiteur-fr');
  }

  // 6. Ana choisit le français dans son compte, puis revient à l'anglais.
  await ana.goto('/'); await ana.locator('#create-board').waitFor();
  await ana.goto('/#compte=profil'); await ana.reload();
  const chooser = ana.getByRole('combobox', { name: 'Canevif language', exact: true });
  await chooser.waitFor({ timeout: 8000 });
  await english(ana, '13-compte-ouvert-en');
  await chooser.selectOption({ label: 'Français' });
  await ana.waitForFunction(() => document.documentElement.lang === 'fr');
  await shot(ana, '14-compte-fr');
  await ana.goto(`/?board=${id}`); await live(ana, 'En direct');
  check('Ana lit le tableau en français', true);
  check('aucun français dans les pages anglaises', !faults.length, faults);
});
