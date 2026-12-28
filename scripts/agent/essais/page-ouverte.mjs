// Une page ouverte pendant la mise à jour : celle de la version d’avant continue sur le serveur neuf, puis l’inverse après un retour.
//   node scripts/agent/essais/page-ouverte.mjs <image d’avant> <image neuve> <dossier des captures>
// Deux personnes restent sur le tableau, jamais rechargé. Après chaque changement de serveur, l’une déplace un post-it, l’autre doit le voir bouger puis se poser.
import { join } from 'node:path';
import { bench, docker, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!out) throw new Error('Usage : page-ouverte.mjs <image d’avant> <image neuve> <captures>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen).slice(0, 600)}`); if (!right) process.exitCode = 1; };
const live = page => page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 60_000 });

for (const [label, from, to] of [['page d’avant, serveur neuf', older, newer], ['page neuve, serveur d’avant', newer, older]]) {
  await bench({ first: from, out: join(out, label.startsWith('page d') ? 'aller' : 'retour'), names: ['Camille Essai', 'Ana Essai'], objects: [sticky('Repère', -75, -75)] }, async ({ people: [mover, watcher], open, serve, find }) => {
    await open(mover, 'avant-1');
    await open(watcher, 'avant-2');
    const paths = [mover, watcher].map(({ page }) => page.url());
    // Le banc quitte les pages avant d’arrêter un serveur : ici elles restent, comme chez une personne qui n’a rien fermé.
    for (const { page } of [mover, watcher]) page.goto = async () => {};
    await serve(to);
    // Entre la 1.0.3 et la 1.0.4, le témoin de session change de nom : la page demande de se reconnecter, et la personne le fait sans la recharger.
    const asked = [];
    await Promise.all([mover, watcher].map(async ({ page, account }) => {
      const field = page.getByLabel('Mot de passe');
      await page.locator('#connection-status').filter({ hasText: 'En direct' }).or(field).first().waitFor({ timeout: 60_000 });
      if (await field.isVisible()) {
        asked.push(account.email);
        await page.getByLabel('Adresse e-mail').fill(account.email);
        await field.fill(account.password);
        await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
      }
      await live(page);
    }));
    note(`${label} : personnes qui ont dû se reconnecter`, asked.length);
    check(`${label} : les deux pages reviennent sans rechargement`, [mover, watcher].every(({ page }, rank) => page.url() === paths[rank]));
    const box = await mover.page.getByTestId('board-canvas').boundingBox();
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const places = [];
    for (const step of [120, 60]) {
      const at = await find('Repère');
      const start = { x: middle.x + at.x + at.w / 2, y: middle.y + at.y + at.h / 2 };
      await mover.page.mouse.move(start.x, start.y);
      await mover.page.mouse.down();
      await mover.page.mouse.move(start.x + step, start.y + 40, { steps: 12 });
      await mover.page.mouse.up();
      await mover.page.waitForTimeout(1500);
      const after = await find('Repère');
      places.push([at.x, after.x]);
    }
    check(`${label} : deux déplacements enregistrés`, places.every(([before, after]) => after > before + 30), places);
    const picture = async ({ page }) => { await page.mouse.move(5, 895); await page.keyboard.press('Escape'); await page.waitForTimeout(400); return page.screenshot({ clip: { x: middle.x - 200, y: middle.y - 20, width: 520, height: 300 } }); };
    await mover.page.waitForTimeout(6000);
    // Un aperçu resté chez l’autre personne se verrait ici : les deux images doivent être identiques.
    const [one, two] = [await picture(mover), await picture(watcher)];
    check(`${label} : les deux pages montrent la même chose`, one.equals(two));
    await watcher.page.screenshot({ path: join(out, `${label.startsWith('page d') ? 'aller' : 'retour'}.png`) });
  });
}
note('images', [older, newer].map(image => docker('image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.version"}}', image)));
