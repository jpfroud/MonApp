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

for (const [label, width, height] of [['ordinateur', 1440, 900], ['téléphone', 390, 844]]) {
  test(`des textes mêlés à d’autres objets prennent un thème en un geste, sur ${label}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await registerByApi(page, 'Lou Harmonies');
    const objects = [
      { id: 'titre', type: 'text', text: 'Titre', x: -150, y: -200, w: 130, h: 60 },
      { id: 'sous-titre', type: 'text', text: 'Suite', x: 10, y: -200, w: 130, h: 60 },
      { id: 'forme', type: 'rect', shape: 'rounded-rectangle', text: 'Étape', x: -150, y: -100, w: 130, h: 80, fill: '#cbdcfa80' },
      { id: 'note', type: 'sticky', text: 'Idée', x: 10, y: -100, w: 120, h: 120, fill: '#fff1a5' },
    ];
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Harmonies', objects } })).json();
    const batches = [];
    const singles = [];
    let backgrounds = {};
    page.on('websocket', socket => {
      socket.on('framesent', ({ payload }) => {
        const message = String(payload).startsWith('{') ? JSON.parse(payload) : {};
        if (message.type === 'op-batch-colors') batches.push(message);
        else if (message.type?.startsWith('op')) singles.push(message);
      });
      socket.on('framereceived', ({ payload }) => {
        const message = String(payload).startsWith('{') ? JSON.parse(payload) : {};
        for (const { op, textBackground } of message.operations ?? []) if (textBackground !== undefined) backgrounds = { ...backgrounds, [op.objectId]: textBackground };
      });
    });
    const scene = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
    const before = await scene();
    const id = text => before.find(object => object.text === text).id;
    const fills = async () => {
      const saved = await scene();
      return ['Étape', 'Idée'].map(text => saved.find(object => object.text === text).fill);
    };
    await openAtStartView(page, board.id);
    const canvas = page.getByTestId('board-canvas');
    await canvas.focus();
    await page.keyboard.press('ControlOrMeta+a');
    const bar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await button(bar, 'Couleur de remplissage').click();
    await button(bar, 'Thème Froid').click();
    await expect.poll(() => Object.keys(backgrounds).length).toBe(2);
    // Les deux textes, sans fond au départ, prennent la même teinte ; la forme garde sa transparence.
    const tint = backgrounds[id('Titre')];
    expect(tint).toMatch(/^#[\da-f]{6}$/u);
    expect(backgrounds[id('Suite')]).toBe(tint);
    const [step, idea] = await fills();
    expect(step).toHaveLength(9);
    expect(new Set([tint, step.slice(0, 7), idea]).size).toBe(3);
    expect(batches).toHaveLength(1);
    expect(singles).toHaveLength(0);
    await page.keyboard.press('Escape');
    if (process.env.SHOTS) await page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/themes-textes-${width}.png` }));
    await undoReady(page);
    await canvas.press('ControlOrMeta+z');
    await expect.poll(fills).toEqual(['#cbdcfa80', '#fff1a5']);
    await expect.poll(() => backgrounds).toEqual({ [id('Titre')]: null, [id('Suite')]: null });
    expect(await scene()).toEqual(before);
    await canvas.press('ControlOrMeta+Shift+z');
    await expect.poll(() => backgrounds).toEqual({ [id('Titre')]: tint, [id('Suite')]: tint });
    expect(batches).toHaveLength(3);
  });
}
