import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { newPlanner } from '../../server/planner.mjs';
import { gridAreaPlan } from '../../src/grid-area.ts';
import { openAtStartView, openExport, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });

test('un planificateur s’exporte en PowerPoint modifiable avec ses colonnes et ses post-it', async ({ page }) => {
  const id = await registerByApi(page, 'Anne Export').then(async () => {
    const notes = ['Maquette', 'Relecture'].map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: 3000 + index * 200, y: 0, w: 160, h: 160, fill: '#fff1a5' }));
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Suivi', objects: notes } })).json();
    const path = `/api/boards/${board.id}`, headers = { 'X-Canevif-Account': board.ownerId };
    const read = async () => (await page.request.get(path)).json();
    const { zone, columns } = newPlanner({ x: -300, y: -250 }, randomUUID);
    const laid = await page.request.post(path + '/scene-placements', { headers, data: { id: randomUUID(), draftScope: (await read()).draftScope, action: 'place', scene: {
      objects: [zone, ...columns].map(({ gridArea, ...object }) => object), gridAreas: columns.map(column => ({ objectId: column.id, noteIds: [] })) } } });
    expect(laid.status()).toBe(201);
    for (const [index, note] of notes.entries()) {
      const { objects, revision, draftScope } = await read();
      const byId = new Map(objects.map(object => [object.id, object]));
      const moved = await page.request.post(path + '/grid-areas', { headers, data: { id: randomUUID(), draftScope,
        ...gridAreaPlan(byId, revision, { kind: 'note', source: byId.get(note.id), destination: { areaId: columns[index].id, index: 0 } }) } });
      expect(moved.status()).toBe(200);
    }
    return board.id;
  });
  await openAtStartView(page, id);
  const dialog = await openExport(page, 'Exporter en PowerPoint modifiable');
  const [file] = await Promise.all([page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Exporter en PowerPoint modifiable', exact: true }).click()]);
  const output = test.info().outputPath('planificateur.pptx');
  await file.saveAs(output);
  if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/planificateur.pptx`);
  const parts = unzipSync(await readFile(output));
  expect(Object.keys(parts).filter(name => /^ppt\/slides\/slide\d+\.xml$/u.test(name))).toHaveLength(1);
  const slide = strFromU8(parts['ppt/slides/slide1.xml']);
  for (const text of ['Planificateur', 'À faire', 'En cours', 'Fait', 'Maquette', 'Relecture']) expect(slide).toContain(text);
  // Les fonds des colonnes : F1F3F9, E8F0FE et E7F6EC.
  for (const fill of ['F1F3F9', 'E8F0FE', 'E7F6EC']) expect(slide.toUpperCase()).toContain(fill);
  expect(slide).not.toMatch(/<p:pic\b/u);
  await expect(page.getByText(/restent? en dehors du fichier/u)).toHaveCount(0);
});
