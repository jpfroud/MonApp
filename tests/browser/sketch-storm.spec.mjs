/**
 * Croquis et outils glissés pendant que tout bouge : manche qui commence ou finit, liaison coupée ou lente, post-it changé par quelqu’un d’autre, touche au mauvais moment.
 * Règle unique : chaque trait dessiné se retrouve une fois et une seule, dans le croquis, dans un dessin privé ou dans ce que la page garde pour son auteur.
 *   CROQUIS_GRAINES="1 2 3" CROQUIS_TOURS=20 scripts/agent/browser-suite.sh sketch-storm
 */
import { expect, test } from '@playwright/test';
import { dice } from './random-play.mjs';
import { atelier, button, drawings, held, note, tools } from './sketch-support.mjs';
import { writeAs } from './support.mjs';

test.use({ actionTimeout: 10_000 });
const seeds = (process.env.CROQUIS_GRAINES ?? '1').split(/\s+/u).map(Number), turns = Number(process.env.CROQUIS_TOURS ?? 5);

for (const seed of seeds) test(`croquis au hasard, graine ${seed} : chaque trait se retrouve une fois et une seule`, async ({ browser, baseURL }) => {
  test.setTimeout(60_000 + turns * 30_000);
  const { id, at: spot, host, member, live, received, objects, open, read, close } = await atelier(browser, baseURL);
  const errors = [];
  member.on('pageerror', error => errors.push(error.message));
  const { user: { id: account } } = await (await host.request.get('/api/auth/me')).json();
  const round = async data => {
    const answer = await host.request.post(`/api/boards/${id}/private-workshop`, { headers: { 'X-Canevif-Account': account }, data });
    expect(answer.ok(), await answer.text()).toBe(true);
  };
  const running = async () => (await read(host, '/private-workshop')).round;
  const lines = [];
  // Le croquis de départ porte un trait.
  let expected = 1, colour = 0;
  try {
    for (let turn = 0; turn < turns; turn++) {
      const roll = dice(Math.imul(seed, 7919) + turn);
      const tell = what => lines.push(`${turn} ${what}`);
      const publicPens = () => received.filter(text => /"type":"pen"/u.test(text)).length;
      await open();
      const accident = roll.pick(['manche', 'manche', 'manche sans auteurs', 'coupure', 'couleur', 'lenteur et manche', 'aucun']);
      const ending = roll.pick(['terminer', 'terminer', 'laisser', 'annuler']);
      const strokes = roll.whole(1, 4), at = roll.whole(1, strokes), inHand = roll.chance(0.4);
      tell(`${strokes} traits, ${accident} au ${at}e${inHand ? ', doigt posé' : ''}, puis ${ending}`);
      const seen = publicPens();
      let drawn = 0, started = false;
      const strike = async () => {
        if (accident === 'lenteur et manche') live.hold();
        if (/manche/u.test(accident)) { started = true; await round({ action: 'start', anonymous: accident !== 'manche', allowOthersToClose: false }); }
        if (accident === 'coupure') await live.down();
        if (accident === 'couleur') await writeAs(host, id, { kind: 'update', objectId: note.id, patch: { color: ['#a7d8f0', '#f4d284'][colour++ % 2] } });
      };
      for (let stroke = 1; stroke <= strokes; stroke++) {
        if (!await tools(member).isVisible()) break;
        const y = 60 + stroke * 170 + roll.whole(-20, 20), hand = stroke === at && inHand;
        await member.mouse.move(...spot([roll.whole(150, 300), y]));
        await member.mouse.down();
        // Le croquis a pu se fermer juste avant ce doigt : le trait n’y est jamais entré.
        if (await tools(member).isVisible()) drawn++;
        else { await member.mouse.up(); break; }
        await member.mouse.move(...spot([500, y + 10]), { steps: 3 });
        await member.mouse.move(...spot([roll.whole(600, 850), y]), { steps: 3 });
        if (!hand) await member.mouse.up();
        if (stroke === at) {
          const wait = roll.pick([0, 0, 40, 400]);
          await strike();
          await member.waitForTimeout(wait);
          if (hand) await member.mouse.up();
        }
      }
      let cancelled = false;
      if (await tools(member).isVisible() && ending !== 'laisser') {
        const name = ending === 'terminer' ? 'Terminer le croquis' : 'Annuler le croquis';
        cancelled = await button(tools(member), name).click({ timeout: 1500 }).then(() => ending === 'annuler', () => false);
      }
      await member.waitForTimeout(roll.pick([0, 100, 800]));
      live.resume(); live.up();
      await expect(member.locator('#connection-status')).toContainText('En direct', { timeout: 30_000 });
      if (await tools(member).isVisible() && accident !== 'coupure' && !cancelled) await button(tools(member), 'Terminer le croquis').click({ timeout: 1500 }).catch(() => {});
      await expect(tools(member)).toHaveCount(0, { timeout: 15_000 });
      if (started) {
        await member.waitForTimeout(600);
        expect(publicPens(), `${lines.at(-1)} : dessin montré pendant la manche`).toBe(seen);
        await round({ action: 'close', roundId: (await running()).id });
        await expect.poll(async () => Boolean(await running())).toBe(false);
      }
      await member.waitForTimeout(500);
      const place = member.getByRole('button', { name: /^Poser m(?:on|es) /u });
      if (await place.isVisible()) { tell('dessin gardé, puis posé'); await place.click(); }
      await expect(held(member)).toHaveCount(0);
      const total = async () => { const all = await objects(); return all.find(object => object.id === note.id).stickySketch.length + drawings(all).length; };
      // Un croquis annulé perd ses traits, sauf si l’accident l’avait déjà fermé.
      const wanted = cancelled ? [expected, expected + drawn] : [expected + drawn];
      let now;
      await expect.poll(async () => wanted.includes(now = await total()), { message: `${lines.join('\n')}\nattendu ${wanted}` , timeout: 8000 }).toBe(true).catch(error => { throw new Error(`${error.message}\ntrouvé ${now}`); });
      await member.waitForTimeout(300);
      expect(await total(), `${lines.at(-1)} : compte stable`).toBe(now);
      // Les dessins posés couvriraient le post-it du tour suivant.
      for (const { id: pen } of drawings(await objects())) await writeAs(host, id, { kind: 'delete', objectId: pen });
      await expect.poll(async () => drawings(await objects()).length).toBe(0);
      expected = (await objects())[0].stickySketch.length;
      // Douze traits au plus par croquis.
      if (expected > 8) break;
      // La vue a pu suivre les dessins posés ailleurs : elle revient sur le post-it, seul objet du tableau.
      await member.getByTestId('board-canvas').locator('canvas').first().focus().catch(() => {});
      await member.keyboard.press('Escape');
      await member.keyboard.press('Alt+1');
      await member.waitForTimeout(600);
    }
    expect(errors).toEqual([]);
  } finally { console.log(lines.join('\n')); await close(); }
});
