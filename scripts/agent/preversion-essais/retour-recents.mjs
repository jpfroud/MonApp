// Retour à l'ancienne version avec les contenus arrivés après e45dd7c, puis remise à niveau.
//   node scripts/agent/preversion-essais/retour-recents.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Documents en tuiles, étiquette d'une branche, libellé glissé, croquis groupé, objets tournés, texte de 256, couleur translucide, planificateur,
// silhouette, bouts et courbe d'une liaison, tableau de cellules à première ligne et première colonne figées, dont une ligne est masquée.
import { randomUUID } from 'node:crypto';
import { newPlanner } from '../../../server/planner.mjs';
import { gridAreaPlan } from '../../../src/grid-area.ts';
import { answer, bench, expectSame, note, pixel, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-recents.mjs <ancienne image> <nouvelle image> <dossier>');

const node = (text, parent, x, y, more = {}) => ({ id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text, mindMapParentId: parent?.id ?? null, x, y, w: 176, h: 56, ...more });
const root = node('Projet', null, -640, -320);
const branch = node('Budget', root, -340, -320, { mindMapBranchLabel: { text: 'parce que', labelPosition: 0.3 } });
const link = { id: randomUUID(), type: 'connector', text: 'libellé glissé', x: -640, y: -200, w: 400, h: 100, points: [{ x: 0, y: 0 }, { x: 400, y: 100 }], labelPosition: 0.2 };
const groupId = randomUUID();
const strokes = [0, 1, 2].map(index => ({ id: randomUUID(), type: 'pen', groupId, x: -640, y: 40 + index * 30, w: 200, h: 0, strokeWidth: 6, color: '#c62828', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }] }));
const turnedShape = { id: randomUUID(), type: 'rect', shape: 'triangle', text: 'Tourné', x: 80, y: -320, w: 160, h: 100, rotation: 30, turned: true };
const turnedImage = { id: randomUUID(), type: 'image', url: pixel, text: '', x: 300, y: -320, w: 120, h: 80, rotation: 30, turned: true };
const large = { id: randomUUID(), type: 'text', text: 'Grand', x: 80, y: -160, w: 700, h: 320, fontSize: 256 };
const pale = sticky('Translucide', -200, 40, { color: '#ffd54f80' });
const tableText = `monapp-table/1\n${JSON.stringify([['Quoi', 'Qui'], ['Salle', 'Luc'], ['Repas', 'Zoé']])}`;
const tableView = [{ x: 9201 * 256 + 1, y: 1 }, { x: 9202 * 256 + 1, y: 1 }, { x: 9401 * 256 + 1, y: 1 }];
const table = { id: randomUUID(), type: 'table', x: -340, y: -200, w: 300, h: 160, text: tableText, points: tableView };
const cylinder = { id: randomUUID(), type: 'rect', shape: 'rectangle', figure: 'cylinder', text: 'Base', x: 480, y: -120, w: 140, h: 120 };
const curved = { id: randomUUID(), type: 'connector', text: '', x: 480, y: 40, w: 200, h: 60, points: [{ x: 0, y: 0 }, { x: 200, y: 60 }], lineRoute: 'curve', bend: { x: 0.2, y: 0.4 },
  linePattern: 'dashed', dashGap: 'wide', lineStartArrow: 'arrow', startTip: 'circle', lineEndArrow: 'arrow', endTip: 'diamond' };
const task = sticky('Tâche', 480, -320);
const planner = newPlanner({ x: -640, y: 220 }, randomUUID);

/** Un PDF d'une page, et un fichier Word réduit à son annuaire. */
function pdf() {
  const drawing = '0.14 0.32 0.75 rg 0 0 240 360 re f';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 360] /Contents 4 0 R /Resources << >> >>', `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`];
  let data = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => { const offset = data.length; data += `${index + 1} 0 obj\n${object}\nendobj\n`; return offset; });
  const start = data.length;
  data += `xref\n0 5\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${data}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
}
function docx() {
  const locals = [], directory = [];
  let offset = 0;
  for (const [name, text] of [['[Content_Types].xml', '<a/>'], ['word/document.xml', '<a/>']]) {
    const label = Buffer.from(name), body = Buffer.from(text), local = Buffer.alloc(30), central = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(body.length, 22); local.writeUInt16LE(label.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(label.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, label, body); directory.push(central, label);
    offset += 30 + label.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(Buffer.concat(directory).length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...directory, end]);
}

await bench({ first: newer, out, names: ['Camille Martin', 'Noa Petit'], objects: [root, branch, link, ...strokes, turnedShape, turnedImage, large, pale, table, cylinder, curved, task], options: { strokeCuts: 1 } }, async bed => {
  const { people: [owner, member], path, serve, call, read, update, create, erase, open } = bed;
  const drop = files => owner.page.getByTestId('board-canvas').evaluate((surface, files) => {
    const data = new DataTransfer();
    for (const [name, content] of files) data.items.add(new File([Uint8Array.from(atob(content), sign => sign.charCodeAt(0))], name));
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width * 0.6, clientY: box.y + box.height * 0.7 }));
  }, files.map(([name, content]) => [name, Buffer.from(content).toString('base64')]));
  const byId = async ({ id }) => (await read()).objects.find(object => object.id === id);
  const tiles = async () => (await read()).objects.filter(({ type }) => type === 'video');
  const files = async () => {
    const answers = [];
    for (const tile of await tiles()) answers.push(`${tile.text?.split('\n')[0]} ${(await owner.page.request.get(`${path}/attachments/${tile.attachmentId}`, { headers: { 'X-MonApp-Account': owner.user.id } })).status()}`);
    return answers;
  };
  const recover = async objectId => {
    const { history = [] } = (await call(owner, 'GET', `${path}/history?kind=deleted`)).body;
    const entry = history.find(item => item.objectId === objectId);
    return entry ? answer(await call(owner, 'POST', `${path}/history/${entry.revision}`, { operationId: randomUUID(), draftScope: (await read()).draftScope })) : 'absent des suppressions récupérables';
  };
  const special = async () => [(await byId(branch))?.mindMapBranchLabel ?? null, (await byId(link))?.labelPosition ?? null, (await read()).objects.filter(object => object.groupId === groupId).length];

  const looks = async () => [(await byId(turnedShape))?.turned ?? null, (await byId(turnedImage))?.rotation ?? null, (await byId(large))?.fontSize ?? null, (await byId(pale))?.color ?? null, JSON.stringify((await byId(table))?.points) === JSON.stringify(tableView) ? 'tableau figé' : 'tableau sans réglage'];
  const drawn = async () => [(await byId(cylinder))?.figure ?? null, ...await byId(curved).then(line => [line?.startTip, line?.endTip, line?.dashGap, JSON.stringify(line?.bend)])];
  const toColumn = async index => {
    const { objects, revision, draftScope } = await read();
    const objectsById = new Map(objects.map(object => [object.id, object]));
    const plan = gridAreaPlan(objectsById, revision, { kind: 'note', source: objectsById.get(task.id), destination: { areaId: planner.columns[index].id, index: 0 } });
    return answer(await call(owner, 'POST', `${path}/grid-areas`, { id: randomUUID(), draftScope, ...plan }));
  };
  const inPlanner = async () => {
    const found = await byId(task);
    return [planner.columns.find(({ id }) => id === found?.frameParentId)?.text ?? 'aucune colonne', found?.tags ?? []];
  };

  // 1. La nouvelle version écrit.
  const { draftScope } = await read();
  note('planificateur', answer(await call(owner, 'POST', `${path}/scene-placements`, { id: randomUUID(), draftScope, action: 'place', scene: {
    objects: [planner.zone, ...planner.columns].map(({ gridArea, ...object }) => object), gridAreas: planner.columns.map(({ id }) => ({ objectId: id, noteIds: [] })) } })));
  note('post-it rangé « À faire »', await toColumn(0));
  await open(owner, 'recents-1-avant');
  await drop([['Plan.pdf', pdf()], ['Compte rendu.docx', docx()]]);
  for (let tries = 0; tries < 40 && (await tiles()).length < 2; tries += 1) await owner.page.waitForTimeout(250);
  note('tuiles posées', (await tiles()).map(({ text }) => text));
  // Le temps que la première page du PDF soit dessinée et gardée.
  await owner.page.waitForTimeout(2500);
  note('fichiers', await files());
  const saved = await call(owner, 'POST', `${path}/versions`, { name: 'Avant le retour' });
  note('version', saved.status);
  await open(owner, 'recents-1-nouvelle');
  const before = await read();
  const written = await special();
  note('étiquette, libellé, traits du croquis', written);
  const styled = await looks();
  note('tourné, angle de l’image, taille, couleur, tableau', styled);
  const looked = await drawn();
  note('silhouette, bouts, tirets, courbe', looked);
  if (looked.join() !== 'cylinder,circle,diamond,wide,{"x":0.2,"y":0.4}') process.exitCode = 1;
  note('planificateur : colonne et étiquette', await inPlanner());
  if (styled.join() !== 'true,30,256,#ffd54f80,tableau figé' || (await inPlanner()).flat().join() !== 'À faire,À faire') process.exitCode = 1;
  if (written[0]?.text !== 'parce que' || written[1] !== 0.2 || written[2] !== 3 || (await tiles()).length !== 2) process.exitCode = 1;

  // 2. L'ancienne version lit et modifie.
  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  await open(owner, 'recents-2-ancienne');
  await open(member, 'recents-2-ancienne-membre');
  note('ancienne : fichiers', await files());
  for (const [label, object] of [['branche', branch], ['liaison', link], ['trait du croquis', strokes[0]], ['forme tournée', turnedShape], ['texte de 256', large], ['post-it translucide', pale], ['silhouette', cylinder], ['liaison courbe', curved], ['tuile', (await tiles())[0]]]) {
    note(`ancienne : ${label}, déplacer`, await update(owner, object, { x: object.x + 12 }));
  }
  note('ancienne : étiquette, libellé, traits', await special());
  note('ancienne : liaison à libellé glissé, copier', await create(owner, { ...link, id: randomUUID() }));
  note('ancienne : branche étiquetée, copier', await create(owner, { ...branch, id: randomUUID(), text: 'Copie' }));
  note('ancienne : forme tournée, copier', await create(owner, { ...turnedShape, id: randomUUID() }));
  note('ancienne : texte de 256, copier', await create(owner, { ...large, id: randomUUID() }));
  note('ancienne : texte de 256, réécrire', await update(owner, large, { text: 'Grand et réécrit' }));
  note('ancienne : cellule réécrite', await update(owner, table, { text: tableText.replace('Zoé', 'Ana') }, { expectedText: tableText }));
  note('ancienne : tableau figé, copier', await create(owner, { ...table, id: randomUUID() }));
  note('ancienne : tourné, angle de l’image, taille, couleur, tableau', await looks());
  note('ancienne : silhouette, copier', await create(owner, { ...cylinder, id: randomUUID() }));
  note('ancienne : liaison courbe, copier', await create(owner, { ...curved, id: randomUUID() }));
  note('ancienne : silhouette, bouts, tirets, courbe', await drawn());
  note('ancienne : post-it rangé « En cours »', await toColumn(1));
  note('ancienne : planificateur, colonne et étiquette', await inPlanner());
  note('ancienne : tableau dupliqué', answer(await call(owner, 'POST', `${path}/duplicate`, {})));
  const copy = await call(owner, 'POST', `${path}/versions/${saved.body.version.id}`, {});
  note('ancienne : version rouverte', copy.status === 201 ? (await call(owner, 'GET', `/api/boards/${copy.body.board.id}`)).body.objects.length : answer(copy));
  for (const [label, object] of [['branche', branch], ['liaison', link], ['forme tournée', turnedShape], ['texte de 256', large], ['tableau figé', table], ['silhouette', cylinder], ['liaison courbe', curved], ['tuile Word', (await tiles()).find(({ text }) => text?.includes('Compte')) ?? (await tiles())[1]]]) {
    note(`ancienne : ${label}, supprimer`, await erase(owner, object));
    note(`ancienne : ${label}, récupérer`, await recover(object.id));
  }
  const middle = await read();

  // 3. La nouvelle version revient.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  note('nouvelle : étiquette, libellé, traits', await special());
  note('nouvelle : tourné, angle de l’image, taille, couleur, tableau', await looks());
  note('nouvelle : silhouette, bouts, tirets, courbe', await drawn());
  note('nouvelle : post-it rangé « Fait »', await toColumn(2));
  note('nouvelle : planificateur, colonne et étiquette', await inPlanner());
  for (const [label, object] of [['branche', branch], ['liaison', link], ['forme tournée', turnedShape], ['texte de 256', large], ['tableau figé', table], ['silhouette', cylinder], ['liaison courbe', curved]]) if (!await byId(object)) note(`nouvelle : ${label}, récupérer`, await recover(object.id));
  note('nouvelle : fichiers', await files());
  await open(owner, 'recents-3-nouvelle');
});
