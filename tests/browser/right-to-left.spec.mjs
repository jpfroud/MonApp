// Écriture de droite à gauche : arabe et hébreu, dans un texte ouvert et sur le tableau (A3, A4, A14).
import { expect, test } from '@playwright/test';
import { field, shared } from './writing-support.mjs';

const caret = page => page.locator('.canevif-canvas__caret-layer i').first().evaluate(mark => mark.getBoundingClientRect().x);
const passage = page => page.locator('.canevif-canvas__caret-layer b').evaluateAll(marks => marks.map(mark => { const { x, width } = mark.getBoundingClientRect(); return { x, right: x + width }; }));
const board1 = (page, browser, baseURL, text, formats) => shared(page, browser, baseURL,
  [{ type: 'text', color: undefined, text, x: -200, y: -100, w: 400, h: 60, fontSize: 28 }], formats);

for (const [language, text, added] of [['hébreu', 'שלום עולם', ' טוב'], ['arabe', 'مرحبا بكم', ' هنا']]) {
  test(`${language} : le curseur part de la droite, avance vers la gauche, et un clic vise la bonne lettre`, async ({ page, browser, baseURL }) => {
    const board = await board1(page, browser, baseURL, text);
    try {
      const [left] = board.at(-200), [right] = board.at(200);
      await page.mouse.dblclick(...board.at(150, -80));
      await expect(field(page)).toBeFocused();
      await page.keyboard.press('ControlOrMeta+Home');
      const start = await caret(page);
      expect(start).toBeGreaterThan(right - 12);
      await page.keyboard.press('End');
      const end = await caret(page);
      expect(end).toBeLessThan(start - 60);
      await page.keyboard.type(added);
      await expect(field(page)).toHaveValue(text + added);
      await expect.poll(async () => await caret(page) < end - 25).toBe(true);
      // La valeur du champ devance la peinture : le curseur est lu une fois posé.
      await expect.poll(async () => { const before = await caret(page); await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))); return Math.abs(await caret(page) - before); }).toBeLessThan(0.5);
      const after = await caret(page);
      expect(after).toBeGreaterThan(left);
      // Au-delà du dernier mot, à gauche : la fin du texte. Au bord droit : son début.
      await page.mouse.click(after - 20, board.at(0, -80)[1]);
      expect(await field(page).evaluate(area => area.selectionStart)).toBe(text.length + added.length);
      await page.mouse.click(right - 3, board.at(0, -80)[1]);
      expect(await field(page).evaluate(area => area.selectionStart)).toBe(0);
      // La ligne choisie se montre du bord droit à son dernier mot.
      await page.keyboard.press('Shift+End');
      await expect.poll(async () => (await passage(page)).length).toBe(1);
      const [word] = await passage(page);
      expect(word.right).toBeGreaterThan(right - 12);
      expect(Math.abs(word.x - after)).toBeLessThan(3);
      await page.keyboard.press('Escape');
      await expect.poll(() => board.text()).toBe(text + added);
    } finally { await board.close(); }
  });
}

test('mêlé de latin, un mot en gras garde sa place : le texte mis en forme se peint comme le texte simple', async ({ page, browser, baseURL }) => {
  const text = 'שלום, Canevif 2026 (עולם) 12.5%!';
  const objects = [0, 1].map(index => ({ type: 'text', color: undefined, text, x: -250, y: -150 + index * 150, w: 500, h: 60, fontSize: 28 }));
  // Le même style écrit en clair : seule la voie de peinture change.
  const board = await shared(page, browser, baseURL, objects, [{ version: 1, label: { basis: text, runs: [{ start: 6, end: 13, bold: false, color: '#29263d' }] } }]);
  try {
    const shots = await Promise.all([0, 1].map(async index => (await page.screenshot({ clip: { x: board.at(-250)[0], y: board.at(0, -150 + index * 150)[1], width: 500, height: 50 } })).toString('base64')));
    /** Colonnes d’encre de chaque image : l’ordre des mots y tient tout entier. */
    const inks = await page.evaluate(images => Promise.all(images.map(async data => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
      return Array.from({ length: image.width }, (_, x) => { let ink = 0; for (let y = 0; y < image.height; y++) if (pixels[(y * image.width + x) * 4] < 130) ink++; return ink; });
    })), shots);
    expect(inks[0].reduce((sum, ink) => sum + ink, 0)).toBeGreaterThan(500);
    // Un pixel d’écart au plus sur chaque colonne ou sa voisine, pour l’arrondi de chaque morceau.
    const apart = inks[0].filter((ink, x) => !inks[1].slice(Math.max(0, x - 1), x + 2).some(other => Math.abs(other - ink) <= 4)).length;
    expect(apart).toBeLessThan(8);
  } finally { await board.close(); }
});
