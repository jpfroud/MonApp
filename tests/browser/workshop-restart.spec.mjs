/** Une mise à jour du service, ou un pod qui tombe, pendant un atelier : chacun retrouve sa place sans geste, et le voile ne se lève pas. */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from '@playwright/test';
import { startServer, temporaryDatabase } from '../product/support.mjs';
import { chooseBarCommand, grantByApi, openFacilitation, presentTogether, registerByApi } from './support.mjs';

test.use({ screenshot: 'off' });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const controls = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const currentFrame = page => controls(page).getByRole('combobox', { name: 'Zone présentée', exact: true });
const status = (view, text) => view.getByRole('status').filter({ hasText: text });
const live = view => expect(view.locator('#connection-status')).toContainText('En direct', { timeout: 15_000 });
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

/** Un tableau de trois zones, ouvert par la personne qui anime et par chaque personne invitée, l’une d’elles sur un téléphone. */
async function meeting(browser, guests) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const { port } = new URL(app.url);
  const contexts = [];
  const close = async () => { await Promise.all(contexts.map(context => context.close())); await app.close(); await database.close(); };
  try {
    const pages = [];
    const emails = [];
    for (const [index, name] of ['Anne Pilote', ...guests].entries()) {
      const context = await browser.newContext({ baseURL: app.url, locale: 'fr-FR', reducedMotion: 'reduce', viewport: index === 2 ? { width: 390, height: 844 } : { width: 1440, height: 844 } });
      contexts.push(context);
      const page = await context.newPage();
      emails.push(await registerByApi(page, name));
      pages.push(page);
    }
    const frames = ['Ouverture', 'Budget réservé', 'Clôture'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 490, y: 0, w: 350, h: 240 }));
    const { board } = await (await pages[0].request.post('/api/boards/import', { data: { name: 'Atelier', objects: frames } })).json();
    for (const email of emails.slice(1)) await grantByApi(pages[0], board.id, email, 'editor');
    for (const page of pages) { await page.goto(`/?board=${board.id}`); await live(page); }
    return { pages, frames, close,
      async restart(between = () => {}) {
        await app.close();
        const db = new DatabaseSync(database.path);
        try { between(db); } finally { db.close(); }
        for (const page of pages) await expect(page.locator('#connection-status')).not.toContainText('En direct');
        // Le même port, dès qu’il se libère : c’est la même adresse pour les pages.
        const { createCanevifServer } = await import('../../server/index.mjs');
        const next = createCanevifServer({ dbPath: database.path, authRateLimit: false });
        await next.desksReady;
        next.server.listen(Number(port), '127.0.0.1');
        await once(next.server, 'listening');
        app = next;
        for (const page of pages) await live(page);
      } };
  } catch (error) { await close(); throw error; }
}

test('la présentation en pause traverse un redémarrage sans se montrer, puis reprend sans geste', async ({ browser }) => {
  const room = await meeting(browser, ['Émile Relecteur', 'Lila Lectrice']);
  try {
    const [host, guest, phone] = room.pages;
    await presentTogether(host);
    for (const view of [guest, phone]) await button(view, 'Rejoindre la présentation').click();
    await chooseBarCommand(host, 'Mettre la projection en pause');
    const veiled = view => expect(view.locator('.canvas-area')).toHaveAttribute('data-projection-veiled', 'true');
    for (const view of [guest, phone]) await veiled(view);
    await currentFrame(host).selectOption(room.frames[1].id);
    await expect(currentFrame(guest)).toHaveValue(room.frames[1].id);
    const uncovered = await Promise.all([guest, phone].map(view => view.evaluateHandle(() => {
      const seen = { times: 0 };
      const look = () => { if (!document.querySelector('.canvas-area')?.hasAttribute('data-projection-veiled')) seen.times++; };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true });
      return seen;
    })));
    await room.restart();
    for (const view of [guest, phone]) {
      await expect(currentFrame(view)).toHaveValue(room.frames[1].id);
      await expect(currentFrame(view)).toBeDisabled();
      await veiled(view);
    }
    await shot(host, 'voile-anime-1440'); await shot(guest, 'voile-1440'); await shot(phone, 'voile-390');
    for (const seen of uncovered) expect((await seen.jsonValue()).times, 'le voile s’est levé pendant la coupure').toBe(0);
    await button(host, 'Révéler la projection').click();
    for (const view of [guest, phone]) await expect(view.locator('.canvas-area')).not.toHaveAttribute('data-projection-veiled', 'true');
    await button(host, 'Zone suivante').click();
    await expect(currentFrame(guest)).toHaveValue(room.frames[2].id);
    await shot(guest, 'reprise-1440'); await shot(phone, 'reprise-390');
    await button(host, 'Terminer la présentation').click();
    for (const view of room.pages) await expect(controls(view)).toHaveCount(0);
  } finally { await room.close(); }
});

test('la vue gardée, puis les groupes, reviennent pour chacun après un redémarrage', async ({ browser }) => {
  const room = await meeting(browser, ['Émile Relecteur', 'Lila Lectrice']);
  try {
    const [host, guest, phone] = room.pages;
    await button(host, 'Anne Pilote (vous)').click();
    await host.getByRole('menu', { name: 'Vos options de présence', exact: true }).getByRole('menuitem', { name: 'Rassembler les participants ici', exact: true }).click();
    await expect(status(guest, 'Vous suivez Anne Pilote')).toBeVisible();
    await button(host, 'Garder les vues avec moi').click();
    await expect(status(guest, 'Anne Pilote guide votre vue')).toBeVisible();
    await room.restart();
    await expect(status(guest, 'Anne Pilote guide votre vue')).toBeVisible();
    await expect(status(host, 'suivent votre vue')).toBeVisible();
    await button(host, 'Augmenter le zoom').click();
    const [zoom] = await host.locator('.zoom-percent').allInnerTexts();
    await expect(guest.locator('.zoom-percent')).toHaveText(zoom);
    await shot(guest, 'suivi-1440'); await shot(phone, 'suivi-390');

    await openFacilitation(host, 'Groupes d’atelier');
    const dialog = host.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const frame of room.frames.slice(0, 2)) await dialog.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await dialog.getByRole('combobox', { name: 'Groupe de Émile Relecteur', exact: true }).selectOption(room.frames[1].id);
    await dialog.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await button(dialog, 'Démarrer les groupes').click();
    await expect(button(dialog, 'Terminer les groupes')).toBeVisible();
    const mine = view => button(view, 'Quitter mon groupe');
    await expect(mine(guest)).toBeVisible();
    await room.restart();
    await expect(mine(guest)).toBeVisible();
    await expect(button(dialog, 'Terminer les groupes')).toBeVisible();
    await shot(host, 'groupes-anime-1440'); await shot(guest, 'groupes-1440'); await shot(phone, 'groupes-390');
    await button(dialog, 'Terminer les groupes').click();
    await expect(mine(guest)).toHaveCount(0);
  } finally { await room.close(); }
});

test('l’animateur parti pendant une pause, l’écran reste couvert jusqu’à ce que chacun quitte', async ({ browser }) => {
  const room = await meeting(browser, ['Émile Relecteur', 'Lila Lectrice']);
  try {
    const [host, guest, phone] = room.pages;
    await presentTogether(host);
    for (const view of [guest, phone]) await button(view, 'Rejoindre la présentation').click();
    await chooseBarCommand(host, 'Mettre la projection en pause');
    const covered = view => expect(view.locator('.canvas-area')).toHaveAttribute('data-projection-veiled', 'true');
    for (const view of [guest, phone]) await covered(view);
    await host.goto('about:blank');
    const interrupted = 'Présentation interrompue. Quittez-la pour revoir le tableau.';
    for (const view of [guest, phone]) {
      await expect(status(controls(view), interrupted)).toHaveCount(1);
      await covered(view);
    }
    await shot(guest, 'interrompue-1440'); await shot(phone, 'interrompue-390');
    // Une autre présentation n’ouvre pas l’écran d’elle-même : elle s’offre une fois la première quittée.
    await controls(guest).getByRole('button', { name: /^Quitter/u }).click();
    await expect(guest.locator('.canvas-area')).not.toHaveAttribute('data-projection-veiled', 'true');
    await presentTogether(guest);
    await expect(status(controls(phone), interrupted)).toHaveCount(1);
    await covered(phone);
    await controls(phone).getByRole('button', { name: /^Quitter/u }).click();
    await button(phone, 'Rejoindre la présentation').click();
    await expect(currentFrame(phone)).toBeVisible();
    await expect(phone.locator('.canvas-area')).not.toHaveAttribute('data-projection-veiled', 'true');
  } finally { await room.close(); }
});

test('une pause oubliée par une panne se repose d’elle-même, sans découvrir personne', async ({ browser }) => {
  const room = await meeting(browser, ['Émile Relecteur']);
  try {
    const [host, guest] = room.pages;
    await presentTogether(host);
    await button(guest, 'Rejoindre la présentation').click();
    await chooseBarCommand(host, 'Mettre la projection en pause');
    const area = guest.locator('.canvas-area');
    await expect(area).toHaveAttribute('data-projection-veiled', 'true');
    const seen = await guest.evaluateHandle(() => {
      const record = { uncovered: 0 };
      new MutationObserver(() => { if (!document.querySelector('.canvas-area')?.hasAttribute('data-projection-veiled')) record.uncovered++; })
        .observe(document.body, { subtree: true, childList: true, attributes: true });
      return record;
    });
    const read = db => { const { state } = db.prepare("SELECT state FROM live_workshops WHERE kind = 'presentation'").get(); return JSON.parse(state); };
    // Le serveur est tombé avant d’enregistrer la pause : la base garde l’étape d’avant.
    await room.restart(db => {
      const { step, ...state } = read(db);
      expect(state.veiled).toBe(true);
      db.prepare("UPDATE live_workshops SET state = ? WHERE kind = 'presentation'").run(JSON.stringify({ ...state, veiled: false, step: step - 1 }));
    });
    // Une page neuve voit la pause : le serveur la connaît de nouveau.
    const late = await guest.context().newPage();
    await late.goto(guest.url());
    await live(late);
    await button(late, 'Rejoindre la présentation').click();
    await expect(late.locator('.canvas-area')).toHaveAttribute('data-projection-veiled', 'true');
    expect((await seen.jsonValue()).uncovered).toBe(0);
    await button(host, 'Révéler la projection').click();
    for (const view of [guest, late]) await expect(view.locator('.canvas-area')).not.toHaveAttribute('data-projection-veiled', 'true');
  } finally { await room.close(); }
});
