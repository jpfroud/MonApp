import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { areaBoard, item } from './area-board-support.mjs';
import { openPdf } from './pdf-support.mjs';
import { openExport } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block', actionTimeout: 10_000 });

async function exported(page, command) {
  const dialog = await openExport(page, command);
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: command, exact: true }).click()]);
  return readFile(await file.path());
}
const words = lines => lines.map(({ text }) => text.trim()).join(' ').replace(/\s+/gu, ' ');

test('le texte d’un PDF se cherche et se copie, sans livrer ce qu’un objet recouvre', async ({ page, browser }) => {
  const objects = [
    item('sticky', 'L’été à Orléans', -500, -200, 160, 160), item('text', 'Привет, équipe', -300, -200, 260, 40),
    item('rect', 'Décision', -300, -100, 200, 80, { rotation: 30, rotationActive: true }),
    item('table', 'canevif/table\n[["Nom","Statut"],["Accueil","Fini"]]', 0, -200, 300, 120),
    item('code', `const court = 1;\nconst long = '${'x'.repeat(60)} jeton lointain';`, -500, 20, 300, 160),
    item('text', 'Nom barré', -500, 220, 160, 40), { ...item('line', undefined, -510, 232, 200, 0), points: [{ x: 0, y: 0 }, { x: 200, y: 0 }], strokeWidth: 32 },
    item('text', 'Réponse cachée', 0, 40, 200, 40), item('rect', 'Devant', -10, 30, 260, 70, { fill: '#ffd400' }),
  ];
  const board = await areaBoard(page, { objects }, { x: 0, y: 0, zoom: 1 });
  expect((await board.contents()).length).toBe(9);
  const pdf = await openPdf(browser, await exported(page, 'Exporter en PDF'));
  try {
    const lines = await pdf.texts(1), text = words(lines);
    for (const word of ['L’été à', 'Orléans', 'Привет, équipe', 'Décision', 'Nom', 'Statut', 'Accueil', 'Fini', 'Devant', 'const court = 1;', 'const long']) expect(text).toContain(word);
    expect(text).not.toMatch(/cachée|Réponse|barré|jeton|lointain/u);
    // Les textes gardent entre eux leurs distances du tableau : la sélection du lecteur tombe sur les lettres.
    const [name, state] = ['Nom', 'Statut'].map(word => lines.find(line => line.text.startsWith(word)));
    // Deux colonnes de 150 unités, à deux pixels par unité et 96 pixels par pouce.
    expect(state.x - name.x).toBeCloseTo(150 * 2 * 0.75, 0);
  } finally { await pdf.close(); }
});

test('un PDF par zone ne porte que les textes de sa page', async ({ page, browser }) => {
  const zones = [item('frame', 'Première', -500, -200, 300, 300), item('frame', 'Seconde', 0, -200, 300, 300)];
  await areaBoard(page, { objects: [...zones, item('sticky', 'Ici', -450, -150, 120, 120, { frameParentId: zones[0].id }),
    item('sticky', 'Là', 50, -150, 120, 120, { frameParentId: zones[1].id }), item('sticky', 'Dehors', -170, -150, 120, 120),
    item('text', 'Texte à cheval sur le bord droit', -330, 40, 240, 40)] }, { x: 0, y: 0, zoom: 1 });
  const pdf = await openPdf(browser, await exported(page, 'Exporter les zones en PDF'));
  try {
    const pages = [words(await pdf.texts(1)), words(await pdf.texts(2))];
    expect(pages[0]).toContain('Ici');
    expect(pages[1]).toContain('Là');
    expect(pages[0]).not.toMatch(/Là|Dehors|cheval|droit/u);
    expect(pages[1]).not.toMatch(/Ici|Dehors/u);
  } finally { await pdf.close(); }
});
