// Croquis de post-it qui se referme sans son auteur : manche privée, enregistrement refusé ou coupure. Aucun trait ne se perd, aucun ne se montre.
import { expect, test } from '@playwright/test';
import { atelier, bar, button, drawings, ends, held, near, note, tools } from './sketch-support.mjs';
import { grantByApi, privateModeRead, writeAs } from './support.mjs';

test.use({ actionTimeout: 10_000 });

test('une manche commence pendant un croquis : ses traits deviennent des dessins privés, à leur place, puis se révèlent', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { host, member, saved, received, objects, mine, open, draw, round, reveal, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    // Le second trait est encore sous le doigt.
    await draw([200, 800], [700, 800], false);
    await round(true);
    await expect(tools(member)).toHaveCount(0);
    await member.mouse.up();
    await expect(member.getByText('les traits de votre croquis sont devenus des dessins privés', { exact: false })).toBeVisible();
    await expect.poll(async () => drawings(await mine()).length).toBe(2);
    const kept = (await mine()).map(ends).sort((a, b) => a[0][1] - b[0][1]);
    expect(near(kept[0], [[200, 300], [700, 300]]), JSON.stringify(kept)).toBe(true);
    expect(near(kept[1], [[200, 800], [700, 800]]), JSON.stringify(kept)).toBe(true);
    // Rien ne s’en montre aux autres, et le croquis commun n’a pas bougé.
    expect(await objects()).toEqual([saved]);
    expect(received.filter(text => /"type":"pen"/u.test(text))).toEqual([]);
    // Gardés par le serveur : la page peut se recharger.
    await member.reload();
    await expect(member.getByRole('group', { name: /^Mon dessin privé/u })).toHaveCount(2);
    await reveal();
    await expect.poll(async () => drawings(await objects()).length).toBe(2);
    expect((await objects()).find(({ id }) => id === note.id)).toEqual(saved);
    await expect(host.locator('#connection-status')).toContainText('En direct');
  } finally { await close(); }
});

test('sans auteurs, les traits quittent ensemble le post-it, qui dirait leur auteur', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, mine, open, draw, round, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    await draw([200, 800], [700, 800]);
    await round();
    await expect(member.getByText('posés ailleurs', { exact: false })).toBeVisible();
    await expect.poll(async () => drawings(await mine()).length).toBe(2);
    const [one, two] = (await mine()).sort((a, b) => a.y - b.y);
    // Hors du post-it, et toujours l’un sous l’autre.
    expect(one.x + one.object.w < note.x || one.x > note.x + note.w || two.y + two.object.h < note.y || one.y > note.y + note.h, JSON.stringify([one, two])).toBe(true);
    expect(Math.abs(two.x - one.x)).toBeLessThan(6);
    expect(Math.abs(two.y - one.y - 100)).toBeLessThan(6);
    // L’encre et l’épaisseur d’un stylo neuf : celles du croquis diraient d’où viennent ces traits.
    for (const { object } of [one, two]) expect([object.color, object.strokeWidth]).toEqual(['#33404b', 2.5]);
  } finally { await close(); }
});

test('un croquis enregistré alors que la manche a déjà commencé, refusé, devient privé', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, live, saved, objects, mine, open, draw, round, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    live.hold();
    await round(true);
    await button(tools(member), 'Terminer le croquis').click();
    await expect(button(tools(member), 'Terminer le croquis')).toBeDisabled();
    live.resume();
    await expect(tools(member)).toHaveCount(0);
    await expect.poll(async () => drawings(await mine()).length).toBe(1);
    // Le refus du serveur ne cache pas ce que sont devenus les traits.
    await member.waitForTimeout(500);
    await expect(member.getByText('les traits de votre croquis sont devenus des dessins privés', { exact: false })).toBeVisible();
    expect(await objects()).toEqual([saved]);
    await expect(held(member)).toHaveCount(0);
  } finally { await close(); }
});

test('la liaison tombe pendant un croquis : ses traits attendent dans la page, puis se posent à la demande', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, live, saved, objects, open, draw, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    await live.down();
    await expect(tools(member)).toHaveCount(0);
    await expect(held(member)).toContainText('Votre dessin n’a pas été confirmé.');
    live.up();
    await expect(member.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    expect(await objects()).toEqual([saved]);
    await button(member, 'Poser mon dessin').click();
    await expect.poll(async () => drawings(await objects()).length).toBe(1);
    await expect(held(member)).toHaveCount(0);
  } finally { await close(); }
});

test('annuler un croquis, ou l’enregistrer, ne laisse rien derrière lui', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, objects, open, draw, round, mine, close } = await atelier(browser, baseURL);
  try {
    await open();
    // Rien n’est dessiné : rien ne retient la page. Un trait la retient.
    const retained = () => member.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    expect(await retained()).toBe(false);
    await draw([200, 300], [700, 300]);
    expect(await retained()).toBe(true);
    await button(tools(member), 'Annuler le croquis').click();
    await expect(tools(member)).toHaveCount(0);
    await expect(held(member)).toHaveCount(0);
    expect(await retained()).toBe(false);
    await member.waitForTimeout(500);
    await open();
    await draw([200, 800], [700, 800]);
    await button(tools(member), 'Terminer le croquis').click();
    await expect(tools(member)).toHaveCount(0);
    await expect.poll(async () => (await objects())[0].stickySketch.length).toBe(2);
    await expect(held(member)).toHaveCount(0);
    await round(true);
    await privateModeRead(member);
    expect(await mine()).toEqual([]);
  } finally { await close(); }
});

test('un dessin privé jamais enregistré quand la manche finit reste à son auteur, qui peut le poser', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { member, objects, open, draw, round, reveal, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    await member.route('**/private-workshop', route => route.request().method() === 'POST' ? route.abort('failed') : route.continue());
    await round(true);
    await expect(member.getByRole('group', { name: /^Mon dessin privé/u })).toHaveCount(1);
    await expect(bar(member).getByText(/Connexion interrompue/u)).toBeVisible();
    await reveal();
    await expect(held(member)).toContainText('Votre dessin n’a pas été confirmé. Regardez le tableau avant de le reposer.');
    expect(drawings(await objects())).toEqual([]);
    await button(member, 'Poser mon dessin').click();
    await expect.poll(async () => drawings(await objects()).length).toBe(1);
  } finally { await close(); }
});

test('les droits changent pendant qu’un croquis remplace un texte : ses traits restent, et le tableau se quitte', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { id, guest, host, member, live, objects, open, draw, close } = await atelier(browser, baseURL, { text: 'Écrit avant', stickySketch: undefined });
  try {
    await member.evaluate(async () => { const { user } = await (await fetch('/api/auth/me')).json(); localStorage.setItem(`canevif.sticky-content-notice.v1:${JSON.stringify([user.id, 'sketch'])}`, '1'); });
    await open('Passer au croquis');
    await draw([200, 300], [700, 300]);
    live.hold();
    await button(tools(member), 'Terminer le croquis').click();
    await expect.poll(() => live.waiting()).toBeGreaterThan(0);
    await live.down();
    await grantByApi(host, id, guest, 'viewer');
    live.resume();
    live.up();
    await expect(member.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await expect(tools(member)).toHaveCount(0);
    // Ce sont ses droits qui ont changé, pas le post-it.
    await expect(member.getByText('Les post-it ont changé.', { exact: false })).toHaveCount(0);
    // Le serveur l’avait enregistré : rien à reposer, et plus rien ne retient la page.
    expect((await objects())[0].stickySketch.length).toBe(1);
    await expect(held(member)).toHaveCount(0);
    await expect.poll(() => member.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(false);
  } finally { await close(); }
});

test('un croquis enregistré dont la réponse se perd, puis des droits changés : ses traits ne reviennent pas en double', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const { id, guest, host, member, live, objects, open, draw, close } = await atelier(browser, baseURL);
  try {
    await open();
    await draw([200, 300], [700, 300]);
    live.hold();
    await button(tools(member), 'Terminer le croquis').click();
    await expect.poll(async () => (await objects())[0].stickySketch.length).toBe(2);
    await live.down();
    await grantByApi(host, id, guest, 'viewer');
    await grantByApi(host, id, guest, 'editor');
    live.resume();
    live.up();
    await expect(member.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    await expect(tools(member)).toHaveCount(0);
    await member.waitForTimeout(500);
    await expect(held(member)).toHaveCount(0);
  } finally { await close(); }
});

for (const [name, key, type] of [['un trait', 'd', 'pen'], ['un rectangle', 'r', 'rect']]) {
  test(`${name} commencé pendant la manche et lâché après sa fin reste à son auteur, qui choisit de le poser`, async ({ browser, baseURL }) => {
    test.setTimeout(90_000);
    const { member, received, objects, round, reveal, close } = await atelier(browser, baseURL);
    try {
      await round();
      await privateModeRead(member);
      const box = await member.getByTestId('board-canvas').boundingBox();
      await member.getByTestId('board-canvas').focus();
      await member.keyboard.press(key);
      if (type === 'pen') await expect(member.getByRole('toolbar', { name: 'Outils de dessin', exact: true })).toBeVisible();
      await member.mouse.move(box.x + 300, box.y + 500);
      await member.mouse.down();
      await member.mouse.move(box.x + 420, box.y + 560, { steps: 4 });
      await reveal();
      await expect(bar(member)).toHaveCount(0);
      await member.mouse.move(box.x + 500, box.y + 620, { steps: 4 });
      await member.mouse.up();
      await expect(held(member)).toBeVisible();
      await member.waitForTimeout(400);
      expect((await objects()).filter(object => object.type === type)).toEqual([]);
      expect(received.filter(text => text.includes(`"type":"${type}"`))).toEqual([]);
      await member.getByRole('button', { name: /^Poser m/u }).click();
      await expect.poll(async () => (await objects()).filter(object => object.type === type).length).toBe(1);
    } finally { await close(); }
  });
}

test('le post-it change à l’instant où le doigt se lève : le trait en cours reste à son auteur', async ({ browser, baseURL }) => {
  const f = await atelier(browser, baseURL);
  try {
    await f.open();
    await f.draw([200, 500], [800, 500], false);
    // Le doigt se lève juste après l’arrivée du changement, avant que la page ait refermé le croquis.
    await f.member.evaluate(() => {
      const dispatch = EventTarget.prototype.dispatchEvent;
      EventTarget.prototype.dispatchEvent = function (event) {
        const result = dispatch.call(this, event);
        if (event.type === 'message' && String(event.data).includes('#a7d8f0') && !window.lifted) {
          window.lifted = true;
          const canvas = document.querySelector('[data-testid="board-canvas"]');
          const { x, y } = window.finger;
          dispatch.call(canvas, new PointerEvent('pointerup', { bubbles: true, pointerId: window.finger.id, isPrimary: true, pointerType: 'mouse', clientX: x, clientY: y }));
        }
        return result;
      };
      window.addEventListener('pointermove', ({ pointerId, clientX, clientY }) => { window.finger = { id: pointerId, x: clientX, y: clientY }; }, true);
    });
    await f.member.mouse.move(...f.at([802, 500]));
    await writeAs(f.host, f.id, { kind: 'update', objectId: note.id, patch: { color: '#a7d8f0' } });
    await expect.poll(() => f.member.evaluate(() => window.lifted)).toBe(true);
    await expect(tools(f.member)).toHaveCount(0);
    await f.member.mouse.up();
    await button(f.member, 'Poser mon dessin').click();
    await expect.poll(async () => drawings(await f.objects()).length).toBe(1);
    const [[from], [to]] = ends(drawings(await f.objects())[0]);
    expect(Math.abs(to - from - 602)).toBeLessThan(25);
  } finally { await f.close(); }
});
