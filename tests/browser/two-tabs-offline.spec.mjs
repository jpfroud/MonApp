// Le même compte ouvre deux fois un tableau, hors connexion : rien de ce qui s’y écrit ne se perd ni ne se double.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const field = page => page.locator('.canevif-canvas__editor');

/** Deux pages du même navigateur devant les mêmes notes. Le réseau du direct se coupe et revient page par page. */
async function twoTabs(page, objects) {
  const lines = new Map();
  async function line(view) {
    const state = { down: false, live: undefined };
    lines.set(view, state);
    await view.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      if (state.down) { socket.close(); return; }
      state.live = socket;
      socket.connectToServer();
    });
    return view;
  }
  await line(page);
  await registerByApi(page, 'Anne Onglets');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Deux onglets', objects } })).json();
  await openAtStartView(page, id);
  const other = await line(await page.context().newPage());
  await openAtStartView(other, id, undefined, page);
  const at = async (view, x, y) => {
    const box = await view.getByTestId('board-canvas').boundingBox();
    return [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  };
  return { other, id, line,
    texts: async () => (await (await page.context().request.get(`/api/boards/${id}`)).json()).objects.map(({ text }) => text).sort(),
    async cut(view) {
      lines.get(view).down = true;
      await lines.get(view).live.close();
      await expect(view.locator('#connection-status')).not.toContainText('En direct');
    },
    restore(view) { lines.get(view).down = false; },
    /** Ajoute ces mots à la fin de la note placée là, puis referme le champ. */
    async add(view, words, x = 0, y = 0) {
      await view.bringToFront();
      await view.mouse.dblclick(...await at(view, x, y));
      await expect(field(view)).toBeFocused();
      await view.keyboard.press('ControlOrMeta+End');
      await view.keyboard.type(words);
      await view.mouse.click(...await at(view, 0, 330));
      await expect(field(view)).toHaveCount(0);
      await view.waitForTimeout(300);
    } };
}
const note = (x, text) => ({ id: randomUUID(), type: 'sticky', x: x - 90, y: -90, w: 180, h: 180, text, color: '#fff1a5' });

test('la même note écrite hors connexion dans deux onglets garde les deux textes, sans doublon', async ({ page, context }) => {
  const f = await twoTabs(page, [note(0, 'Base')]);
  const { other } = f;
  await f.cut(page);
  await f.cut(other);
  await f.add(page, ' A1');
  await f.add(other, ' B1');
  await f.add(page, ' A2');
  const later = await context.newPage();
  await page.close();
  await other.close();
  await later.goto(`/?board=${f.id}`);
  // La file de chaque onglet part à son tour : la seconde se réunit avec la première après le refus du serveur.
  await expect.poll(async () => (await f.texts())[0], { timeout: 15_000 }).toMatch(/^(?=.*A1)(?=.*A2)(?=.*B1)/u);
  await later.waitForTimeout(800);
  const [text] = await f.texts();
  expect(['A1', 'A2', 'B1'].map(word => text.split(word).length - 1), text).toEqual([1, 1, 1]);
});

for (const online of [false, true]) test(`le texte d’un onglet fermé hors connexion part de l’onglet resté ouvert${online ? ', toujours connecté' : ''}`, async ({ page }) => {
  const f = await twoTabs(page, [note(-200, 'Gauche'), note(200, 'Droite')]);
  if (!online) await f.cut(page);
  await f.cut(f.other);
  await f.add(page, ' ici', -200);
  await f.add(f.other, ' ailleurs', 200);
  await f.other.close();
  await page.waitForTimeout(500);
  f.restore(page);
  await expect.poll(f.texts, { timeout: 20_000 }).toEqual(['Droite ailleurs', 'Gauche ici']);
});
