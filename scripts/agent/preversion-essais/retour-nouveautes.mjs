// Retour à l'ancienne version avec ce que seule la nouvelle sait écrire, puis remise à niveau.
//   node scripts/agent/preversion-essais/retour-nouveautes.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Étiquettes, grille, animateurs, outils masqués, son commun, bibliothèque, icône, version, archive. À compléter à chaque préversion.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { answer, bench, expectSame, note, pixel, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-nouveautes.mjs <ancienne image> <nouvelle image> <dossier>');

const many = Array.from({ length: 12 }, (_, index) => `Étiquette ${index + 1}`);
const loose = sticky('Libre', -100, -360);
const cells = [0, 1, 2, 3].map(index => sticky(`G${index + 1}`, -640 + index * 180, 20));
const objects = [sticky('Rouge', -640, -360, { tags: ['Urgent'] }), sticky('Bleu', -460, -360, { tags: ['Urgent', 'Équipe'] }), sticky('Chargé', -280, -360), loose, ...cells];
const list = board => board?.objects?.map(object => `${object.text || object.type}${object.tags?.length ? ` (${object.tags.length})` : ''}`).join(', ');

await bench({ first: newer, out, names: ['Camille Martin', 'Noa Petit', 'Lou Girard'], objects }, async bed => {
  const { people: [owner, animator, editor], path, serve, call, read, live, find, update, create, erase, open } = bed;
  const button = name => owner.page.getByRole('button', { name, exact: true }).first();
  const retag = (object, tags, boardTags) => update(owner, object, { tags }, { expectedTags: object.tags ?? [], ...(boardTags && { boardTags }) });
  const color = (label, value) => ({ expected: [{ label }], next: [{ label, color: value }] });
  const tools = (who, change) => call(who, change ? 'PATCH' : 'GET', `${path}/workshop/tools?participantTools=1`, change);
  // Le son commun ne figure que dans l'état envoyé par la liaison en direct.
  const sound = async () => (await live(editor)).workshopTimer?.sound ?? 'aucun';
  const facilitators = board => board.members.filter(member => member.facilitator).map(member => member.name);
  const recover = async objectId => {
    const { history = [] } = (await call(owner, 'GET', `${path}/history?kind=deleted`)).body;
    const entry = history.find(item => item.objectId === objectId);
    if (!entry) return 'absent des suppressions récupérables';
    return answer(await call(owner, 'POST', `${path}/history/${entry.revision}`, { operationId: randomUUID(), draftScope: (await read()).draftScope }));
  };
  const reopen = async version => {
    const copy = await call(owner, 'POST', `${path}/versions/${version}`, {});
    return copy.status === 201 ? list((await call(owner, 'GET', `/api/boards/${copy.body.board.id}`)).body) : answer(copy);
  };

  // 1. La nouvelle version écrit.
  note('couleur d’« Urgent »', await retag(await find('Rouge'), ['Urgent'], color('Urgent', '#ffb3ba')));
  note('couleur d’« Équipe »', await retag(await find('Bleu'), ['Urgent', 'Équipe'], color('Équipe', '#bfe3f2')));
  note('12 étiquettes', await retag(await find('Chargé'), many));
  const scene = await read();
  const placed = cells.map(cell => scene.objects.find(object => object.id === cell.id));
  note('zone en grille', (await call(owner, 'POST', `${path}/grid-areas`, { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
    areas: [{ id: randomUUID(), expected: null, next: { x: -660, y: -40, w: 700, text: 'Grille', noteIds: placed.map(({ id }) => id) } }],
    notes: placed.map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })) })).status);
  note('Noa anime', (await call(owner, 'PUT', `${path}/facilitators/${animator.user.id}`, { facilitator: true })).status);
  note('outils masqués', (await tools(animator, { draftScope: (await read(animator)).draftScope, expectedVersion: 0, active: true, hidden: ['sticky', 'icons', 'import'] })).status);
  note('Lou pose un post-it', await create(editor, { text: 'Lou avant' }));
  note('son commun', (await call(animator, 'POST', `${path}/workshop`, { action: 'timer-sound', sound: 'bell' })).status);
  note('minuteur', (await call(animator, 'POST', `${path}/workshop`, { action: 'timer-start', durationSeconds: 900 })).status);
  note('bibliothèque', (await call(owner, 'PUT', `/api/content-library/${randomUUID()}`, { name: 'Persona', boardId: path.split('/').pop(), scene: { objects: [sticky('Persona', 0, 0)] } })).status);
  await open(owner, 'nouveautes-1-nouvelle');
  await button('Icônes').click();
  await button('Ampoule').click();
  await delay(1500);
  note('icône posée', (await read()).objects.some(object => object.type === 'image'));
  const saved = await call(owner, 'POST', `${path}/versions`, { name: 'Avant le retour' });
  note('version enregistrée', saved.status);
  await open(owner, 'nouveautes-1-version');
  const box = await owner.page.getByTestId('board-canvas').boundingBox();
  const cell = await find('G3');
  await owner.page.mouse.click(box.x + box.width / 2 + cell.x + cell.w / 2, box.y + box.height / 2 + cell.y + cell.h / 2);
  await owner.page.keyboard.press('Delete');
  await delay(1200);
  note('post-it de grille supprimé à l’écran', !(await find('G3')));
  // L'archive avec ses couleurs est composée par la page.
  await button('Options du tableau').click();
  await owner.page.locator('#board-options-panel').getByRole('button', { name: /^Exporter/u }).click();
  const dialog = owner.page.getByRole('dialog', { name: 'Exporter', exact: true });
  await dialog.getByRole('radio', { name: 'JSON', exact: true }).check();
  const [file] = await Promise.all([owner.page.waitForEvent('download'), dialog.getByRole('button', { name: 'Exporter le tableau (JSON)', exact: true }).click()]);
  const archive = JSON.parse(readFileSync(await file.path(), 'utf8'));
  note('post-it libre supprimé', await erase(owner, loose));
  const before = await read();
  note('couleurs', before.boardTags);

  // 2. L'ancienne version lit et modifie.
  await serve(older);
  const old = await read();
  expectSame('ancienne : relu à l’identique', old, before);
  note('ancienne : couleurs, animateurs', [old.boardTags ?? 'aucune', facilitators(old)]);
  note('ancienne : Noa lance un minuteur', answer(await call(animator, 'POST', `${path}/workshop`, { action: 'timer-start', durationSeconds: 60 })));
  note('ancienne : Lou pose un post-it', await create(editor, { text: 'Lou après' }));
  note('ancienne : Lou pose une image', await create(editor, { type: 'image', url: pixel }));
  note('ancienne : bibliothèque', answer(await call(owner, 'GET', '/api/content-library')));
  const heavy = await find('Chargé');
  note('ancienne : « Chargé », déplacer', await update(owner, heavy, { x: heavy.x + 10 }));
  note('ancienne : « Chargé », retirer une étiquette', await retag(heavy, many.slice(1)));
  note('ancienne : « Chargé », dupliquer', await create(owner, { text: 'Copie', tags: many }));
  note('ancienne : version rouverte en copie', await reopen(saved.body.version.id));
  note('ancienne : tableau dupliqué', answer(await call(owner, 'POST', `${path}/duplicate`, {})));
  note('ancienne : archive importée', answer(await call(owner, 'POST', '/api/boards/import', archive)));
  note('ancienne : « Chargé », supprimer', await erase(owner, heavy));
  note('ancienne : « Chargé », récupérer', await recover(heavy.id));
  note('ancienne : post-it de grille, récupérer', await recover(cell.id));
  note('ancienne : post-it libre, récupérer', await recover(loose.id));
  note('ancienne : « Équipe » renommée', await retag(await find('Bleu'), ['Urgent', 'Groupe']));
  await open(owner, 'nouveautes-2-ancienne');
  const middle = await read();

  // 3. La nouvelle version revient.
  await serve(newer);
  const after = await read();
  expectSame('nouvelle : relu à l’identique', after, middle);
  note('nouvelle : couleurs, animateurs', [after.boardTags, facilitators(after)]);
  note('nouvelle : outils masqués', (await tools(animator)).body.workshopTools);
  note('nouvelle : son commun', await sound());
  note('nouvelle : bibliothèque', (await call(owner, 'GET', '/api/content-library')).body.items?.map(item => item.name));
  note('nouvelle : « Chargé », récupérer', await recover(heavy.id));
  note('nouvelle : post-it de grille, récupérer', await recover(cell.id));
  note('nouvelle : version rouverte en copie', await reopen(saved.body.version.id));
  await open(owner, 'nouveautes-3-nouvelle');
});
