import { expect, test } from '@playwright/test';
import { button } from './comment-support.mjs';
import { openAtStartView, registerByApi, undoReady } from './support.mjs';

for (const [label, width, height] of [['ordinateur', 1440, 900], ['téléphone', 390, 844]]) {
  test(`formes, zones et post-it prennent un thème en un geste, sur ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await registerByApi(page, 'Lou Harmonies');
    const objects = [
      { id: 'zone', type: 'frame', shape: 'rectangle', text: 'Atelier', x: -170, y: -200, w: 340, h: 260, fill: '#ffffff' },
      { id: 'forme', type: 'rect', shape: 'rounded-rectangle', text: 'Étape', x: -150, y: -120, w: 130, h: 80, fill: '#cbdcfa80', frameParentId: 'zone' },
      { id: 'ovale', type: 'ellipse', shape: 'ellipse', text: 'Fin', x: 10, y: -120, w: 130, h: 80, fill: '#cbdcfa', frameParentId: 'zone' },
      { id: 'note', type: 'sticky', text: 'Idée', x: -60, y: 90, w: 120, h: 120, fill: '#fff1a5' },
    ];
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Harmonies', objects } })).json();
    const fills = async () => {
      const { objects: saved } = await (await page.request.get(`/api/boards/${board.id}`)).json();
      return [['Atelier'], ['Étape'], ['Fin'], ['Idée']].map(([text]) => saved.find(object => object.text === text).fill);
    };
    const before = await fills();
    await openAtStartView(page, board.id);
    const canvas = page.getByTestId('board-canvas');
    await canvas.focus();
    await page.keyboard.press('ControlOrMeta+a');
    const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await button(bar, 'Couleur de remplissage').click();
    await expect(bar.getByRole('group', { name: 'Thèmes de couleurs' })).toBeVisible();
    if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/themes-${width}.png` }));
    await button(bar, 'Thème Froid').click();
    // Trois couleurs de départ, trois teintes : les deux formes bleues restent assorties, et la première garde sa transparence.
    await expect.poll(async () => (await fills()).some(fill => before.includes(fill))).toBe(false);
    const after = await fills();
    expect(new Set(after.map(fill => fill.slice(0, 7))).size).toBe(3);
    expect(after[1].slice(0, 7)).toBe(after[2]);
    expect(after[1]).toHaveLength(9);
    await page.keyboard.press('Escape');
    if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/themes-poses-${width}.png` }));
    await undoReady(page);
    await canvas.press('ControlOrMeta+z');
    await expect.poll(fills).toEqual(before);
  });
}
