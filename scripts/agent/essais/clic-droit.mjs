// Clic droit sur des post-its à des places fractionnaires, avec la vraie image. Dans la 1.0.0, une place sur cinq cents environ figeait la page.
//   node scripts/agent/essais/clic-droit.mjs <image> <dossier des captures>     MOTEUR=firefox ou webkit pour un autre moteur
// Code de sortie 1 si une page se fige : sur la 1.0.0, c’est le résultat attendu.
import { join } from 'node:path';
import { bench, note, sticky } from './banc.mjs';

const [image, out] = process.argv.slice(2);
if (!out) throw new Error('Usage : clic-droit.mjs <image> <captures>');
// La première fige la 1.0.0 à coup sûr ; les autres sont tirées au sort, comme en donne un déplacement à un zoom autre que 100 %.
const places = [-100.7125321742965, ...Array.from({ length: 6 }, () => -400 + Math.random() * 500)];
let frozen = 0;
for (const [rank, x] of places.entries()) {
  const w = 160;
  await bench({ first: image, out: join(out, String(rank)), names: ['Camille Essai'], objects: [sticky('Ici', x, -80, { w, h: 160 })] }, async ({ people: [who], open }) => {
    await open(who, 'avant');
    const { page } = who, box = await page.getByTestId('board-canvas').boundingBox();
    const click = page.mouse.click(box.x + box.width / 2 + x + w / 2, box.y + box.height / 2, { button: 'right' }).catch(() => {});
    const alive = await Promise.race([page.getByRole('menuitem', { name: 'Ajouter à', exact: true }).waitFor({ timeout: 8000 }).then(() => page.evaluate(() => 2), () => 0), new Promise(resolve => { setTimeout(resolve, 9000, 0); })]);
    note(`x = ${x}`, alive ? 'le menu s’ouvre, la page répond' : 'PAGE FIGÉE');
    if (alive) { await click; await page.screenshot({ path: join(out, String(rank), 'menu.png') }); return; }
    frozen += 1;
    // Une page figée ne se ferme pas d’elle-même.
    await page.context().browser().close();
  }).catch(error => { if (!frozen) throw error; });
}
note('pages figées', frozen);
process.exit(frozen ? 1 : 0);
