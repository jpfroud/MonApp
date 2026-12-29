import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { catalogueChoices, catalogueLimit, colorChoices, colorName, editorChoices, emptySearch, findObjects, hasFilter, isSearching, kindChoices, leadingChoices,
  nextReplaceable, readObjectEditors, replaceableObjects, sceneWithin, searchScene, tagChoices, textQuery, withKind, withoutFilters } = await import('../../src/board-panels/search-filters.ts');
const { canvasBoundsContainCenter } = await import('../../src/canvas-bounds.ts');
const { matchesObjectText, replaceObjectText, textSearchPattern } = await import('../../src/board-find.ts');
hook.deregister();

let created = 0;
const object = (type, fields = {}) => ({ id: `objet-${++created}`, type, x: 0, y: 0, w: 160, h: 120, ...fields });
const note = (text, fields) => object('sticky', { text, ...fields });
const scene = (objects, options = {}) => searchScene({ objects, linkedCopyIds: new Set(), syncedCopies: new Map(), background: 'mist', ...options });
const words = { sticky: 'Note', text: 'Texte', rect: 'Rectangle', ellipse: 'Ellipse', frame: 'Zone', connector: 'Connecteur', pen: 'Tracé', image: 'Image', table: 'Grille' };
const describe = ({ type }) => words[type] ?? '';
/** Objets montrés pour ces filtres, comme dans la liste du volet. */
const found = (shown, filters = {}, editors) => {
  const search = { ...emptySearch, ...filters };
  return findObjects(shown, search, textQuery(search, false), editors, describe);
};
const counts = choices => Object.fromEntries(choices.map(({ label, count }) => [label, count]));
const texts = objects => objects.map(({ text }) => text);

test('each family counts what is on the board, whatever the other filters', () => {
  const branch = object('rect', { text: 'Idée', mindMapParentId: null });
  const shown = scene([note('A'), note('B', { opacity: 0 }), object('rect', { text: 'C' }), object('ellipse', { text: 'D' }), branch,
    object('connector', { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }), object('arrow', { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }),
    object('chart', { text: '' }), object('frame', { text: 'E' })]);
  assert.deepEqual(kindChoices(shown).map(({ key, count }) => [key, count]),
    [['sticky', 2], ['shape', 2], ['connector', 2], ['mindMap', 1], ['frame', 1], ['other', 1]]);
  // Une famille absente n’est pas proposée, sauf si elle est encore choisie : il faut pouvoir l’enlever.
  assert.deepEqual(kindChoices(shown, 'table').find(({ key }) => key === 'table'), { key: 'table', label: 'Tableaux', count: 0 });
  assert.deepEqual(kindChoices(scene([])), []);
});

test('colours are counted one part at a time, named when the grid knows them and ordered like it', () => {
  const shown = scene([note('Jaune par défaut'), note('Jaune écrit', { fill: '#FFF1A5' }), note('Jaune léger', { fill: '#fff1a580' }), note('Libre', { fill: '#123456' }),
    object('rect', { text: 'Blanc', stroke: '#d9413b' }), object('rect', { text: 'Sans contour', fill: '#ffffff', stroke: '#d9413b', strokeWidth: 0 }),
    object('pen', { points: [{ x: 0, y: 0 }], color: '#d9413b' }), object('image', { fill: '#fff1a5' })]);
  const fills = colorChoices(shown, emptySearch);
  assert.deepEqual([fills.part, fills.parts], ['fill', ['fill', 'ink', 'stroke']]);
  assert.deepEqual(fills.choices, [
    { key: '#ffffff', label: 'Blanc', count: 2, hint: '#ffffff' },
    { key: '#fff1a5', label: 'Jaune', count: 2, hint: '#fff1a5' },
    { key: '#123456', label: '#123456', count: 1 },
    { key: '#fff1a580', label: 'Jaune à 50 %', count: 1, hint: '#fff1a580' },
  ]);
  // Une bordure d’épaisseur nulle ne se voit pas ; un dessin n’a que son trait.
  assert.deepEqual(counts(colorChoices(shown, { colorPart: 'stroke' }).choices), { Rouge: 2 });
  assert.deepEqual(colorChoices(shown, { kind: 'pen', colorPart: 'fill' }),
    { parts: ['stroke'], part: 'stroke', choices: [{ key: '#d9413b', label: 'Rouge', count: 1, hint: '#d9413b' }] });
  assert.deepEqual(colorChoices(shown, { kind: 'image', colorPart: 'fill' }).choices, []);
  // La couleur choisie reste visible à zéro, même après le départ du dernier objet qui la porte.
  assert.deepEqual(colorChoices(shown, { kind: 'shape', colorPart: 'fill', color: '#123456' }).choices.map(({ label, count }) => [label, count]),
    [['Blanc', 2], ['#123456', 0]]);
  assert.equal(colorName('#00000000'), 'Transparent');
  assert.equal(colorName('#12345680'), '#123456 à 50 %');
  assert.equal(colorName('oklch(70% .1 200)'), 'oklch(70% .1 200)');
});

test('a tag written with other capitals is the same tag, counted once per note', () => {
  const shown = scene([note('A', { tags: ['À valider', 'Lot 10'] }), note('B', { tags: ['à VALIDER', 'À valider'] }), note('C', { tags: ['Lot 9'] }), object('text', { text: 'D' })]);
  assert.deepEqual(tagChoices(shown, {}).map(({ label, count }) => [label, count]), [['À valider', 2], ['Lot 9', 1], ['Lot 10', 1]]);
  assert.deepEqual(texts(found(shown, { tag: 'à valider' })), ['A', 'B']);
  assert.deepEqual(tagChoices(shown, { kind: 'text', tag: 'À valider' }), [{ key: 'à valider', label: 'À valider', count: 0 }]);
  assert.deepEqual(tagChoices(shown, { kind: 'text' }), []);
  // Son nom ne change pas sous les yeux de qui l’a choisie, même si la première note qui la portait la perd.
  assert.deepEqual(tagChoices(scene(shown.objects.slice(1)), { tag: 'À valider' })[0], { key: 'à valider', label: 'À valider', count: 1 });
});

test('changing the type keeps the filters it can carry and drops the others', () => {
  const editor = { key: 'e1', name: 'Malo', person: true };
  const search = { ...emptySearch, text: 'bilan', colorPart: 'fill', color: '#fff1a5', tag: 'Lot 9', editor };
  // Seul ce qui change est rendu : un auteur choisi que le volet ne peut pas montrer reste choisi.
  assert.deepEqual(withKind(search, 'shape'), { kind: 'shape' });
  assert.deepEqual(withKind(search, 'text'), { kind: 'text', color: undefined, colorPart: 'fill' });
  assert.deepEqual(withKind({ ...search, colorPart: 'stroke' }, 'pen'), { kind: 'pen', editor: undefined });
  assert.deepEqual(withKind(search, 'image'), { kind: 'image', color: undefined, colorPart: 'fill', editor: undefined });
  assert.deepEqual(withKind({ ...search, kind: 'shape' }), { kind: undefined });
  assert.deepEqual({ ...search, kind: 'shape', matchCase: true, wholeWord: true, ...withoutFilters }, { ...emptySearch, text: 'bilan' });
  // Respecter la casse sans rien chercher n’écarte aucun objet, mais reste un réglage à effacer.
  assert.deepEqual([isSearching(emptySearch), isSearching({ ...emptySearch, matchCase: true }), hasFilter({ ...emptySearch, matchCase: true })], [false, false, true]);
  assert.deepEqual([isSearching({ ...emptySearch, text: '  ' }), hasFilter({ ...emptySearch, text: 'bilan' })], [false, false]);
});

test('the last editor filter counts only the rows it shows and never names a hidden author', () => {
  const notes = { malo: note('De Malo'), malo2: note('Encore de Malo'), hidden: note('Écrite en mode privé'), old: note('Importée') };
  const natives = { text: object('text', { text: 'Texte de Malo' }), faded: object('rect', { text: 'Transparent', opacity: 0 }),
    outside: object('ellipse', { text: 'Hors du canevas', x: 9_000 }), copy: object('rect', { text: 'Copie liée' }), frame: object('frame', { text: 'Zone' }) };
  const objects = [...Object.values(notes), ...Object.values(natives)];
  const linkedCopyIds = new Set([natives.copy.id]);
  const shown = scene(objects, { linkedCopyIds, syncedCopies: new Map([[natives.copy.id, { type: 'sticky', text: 'Original' }]]) });
  const named = ({ id }, name = 'Malo Édition', key = 'm1') => ({ objectId: id, kind: 'member', key, name });
  const snapshot = { revision: 4, nativeObjects: true, editors: [named(notes.malo), named(notes.malo2), { objectId: notes.hidden.id, kind: 'anonymous' },
    // Même envoyés par erreur, ces auteurs ne sont ni comptés ni nommés.
    named(natives.text), named(natives.faded), named(natives.outside), named(natives.copy, 'Auteur de l’original', 'm2'), named(natives.frame)] };
  const bounds = { x: -500, y: -500, w: 1_000, h: 1_000 };
  const editors = readObjectEditors(snapshot, objects, { linkedCopyIds, bounds });
  const choices = editorChoices(shown, editors, {});
  assert.deepEqual(choices.map(({ label, count, person }) => [label, count, person]),
    [['Malo Édition', 3, true], ['Anonyme', 1, false], ['Attribution indisponible', 1, false]]);
  for (const { key, label, person, count } of choices) {
    const rows = found(shown, { editor: { key, name: label, person } }, editors);
    assert.equal(rows.length, count, label);
    if (label !== 'Anonyme') assert.ok(!rows.includes(notes.hidden), `${label} ne désigne pas la note anonyme`);
  }
  assert.deepEqual(texts(found(shown, { editor: { key: 'anonymous', name: 'Anonyme', person: false } }, editors)), [notes.hidden.text]);
  assert.ok(!JSON.stringify([...editors.values()]).includes('Auteur de l’original'));

  // Sans lecture du serveur (mode privé, accès retiré, échec) il n’y a ni choix ni nombre, et un auteur retenu n’écarte rien.
  assert.deepEqual(editorChoices(shown, new Map(), {}), []);
  const malo = { key: 'm1', name: 'Malo Édition', person: true };
  assert.deepEqual(found(shown, { editor: malo }, undefined), shown.objects);
  assert.deepEqual(texts(found(shown, { kind: 'text', editor: malo }, undefined)), [natives.text.text]);
  // Un tableau sans auteur connu ne propose pas « Attribution indisponible » toute seule.
  const nobody = readObjectEditors({ revision: 1, nativeObjects: true, editors: [] }, objects, { linkedCopyIds });
  assert.deepEqual(editorChoices(shown, nobody, {}), []);
  assert.deepEqual(editorChoices(shown, nobody, { editor: malo }).map(({ label, count }) => [label, count]),
    [['Malo Édition', 0], ['Attribution indisponible', 6]]);
  // Une réponse qui ne porte que sur les notes ne dit rien des autres objets.
  assert.deepEqual([...readObjectEditors({ revision: 1, editors: [named(natives.text)] }, objects, { linkedCopyIds }).keys()], Object.values(notes).map(({ id }) => id));
});

test('a synced copy is searched as its original, and an unreadable one is neither counted nor described', () => {
  const [copy, lost] = [object('rect', { text: 'Copie liée' }), object('rect', { text: 'Copie liée' })];
  const shown = scene([copy, lost, note('Bilan')], { linkedCopyIds: new Set([copy.id, lost.id]),
    syncedCopies: new Map([[copy.id, { type: 'sticky', text: 'Bilan partagé', fill: '#d9413b' }]]) });
  assert.deepEqual([...shown.unavailable], [lost.id]);
  assert.deepEqual(counts(kindChoices(shown)), { 'Post-it': 2 });
  assert.deepEqual(counts(colorChoices(shown, emptySearch).choices), { Jaune: 1, Rouge: 1 });
  assert.deepEqual(texts(found(shown, { text: 'bilan' })), ['Bilan partagé', 'Bilan']);
  assert.deepEqual(texts(found(shown, { kind: 'sticky', color: '#d9413b' })), ['Bilan partagé']);
  assert.deepEqual(found(shown, { kind: 'shape' }), []);
  // Son intitulé neutre se cherche encore ; le type de la forme qui la porte, non.
  assert.deepEqual(found(shown, { text: 'copie liée' }).map(({ id }) => id), [lost.id]);
  assert.deepEqual(found(shown, { text: 'rectangle' }), []);
});

test('a group kept in its area finds, counts and rewrites only what is centred there', () => {
  const area = { x: 0, y: 0, w: 1_000, h: 600 };
  const inside = [note('Même texte', { tags: ['Lot'] }), note('Même texte', { x: -80, y: 540 }), object('rect', { text: 'Même texte', x: 920 })];
  const outside = [note('Même texte', { x: -81, tags: ['Lot', 'Ailleurs'] }), object('text', { text: 'Même texte', x: 2_000 }), object('ellipse', { text: 'Même texte', y: 541, fill: '#d9413b' })];
  const [near, far] = [object('rect', { text: 'Copie liée' }), object('rect', { text: 'Copie liée', x: 5_000 })];
  const whole = scene([...inside, ...outside, near, far], { linkedCopyIds: new Set([near.id, far.id]) });
  const shown = sceneWithin(whole, item => canvasBoundsContainCenter(area, item));
  assert.deepEqual(shown.objects, [...inside, near]);
  assert.deepEqual([...shown.unavailable], [near.id]);
  assert.deepEqual(counts(kindChoices(shown)), { 'Post-it': 2, Formes: 1 });
  assert.deepEqual(counts(colorChoices(shown, emptySearch).choices), { Blanc: 1, Jaune: 2 });
  assert.deepEqual(counts(tagChoices(shown, {})), { Lot: 1 });
  const results = found(shown, { text: 'même texte' });
  assert.deepEqual(results, inside);
  assert.deepEqual(replaceableObjects(results, new Set([near.id, far.id])), inside);
  assert.equal(found(whole, { text: 'même texte' }).length, 6);
});

test('text search ignores accents and reads names and tags, unless the exact text is wanted', () => {
  const table = object('table', { text: 'Échéance\tÉtat\nLundi\tPrêt' });
  const shown = scene([note('Échéance du lot'), note('Reste', { tags: ['Échéance'] }), object('image', { imageAlt: 'Frise des échéances' }), table, object('pen', { points: [{ x: 0, y: 0 }] })]);
  assert.equal(found(shown, { text: ' echeance ' }).length, 4);
  assert.equal(found(shown, { text: 'trace' }).length, 1);
  const exact = (filters, replacing) => {
    const search = { ...emptySearch, ...filters };
    return findObjects(shown, search, textQuery(search, replacing), undefined, describe).length;
  };
  // Remplacer ne vise que le texte écrit, accents compris.
  assert.deepEqual([exact({ text: 'echeance' }, true), exact({ text: 'échéance' }, true)], [0, 3]);
  assert.deepEqual([exact({ text: 'échéance', matchCase: true }), exact({ text: 'échéance', wholeWord: true })], [1, 3]);
  assert.equal(found(shown).length, 5);
});

test('a number always equals the rows its choice shows', () => {
  let seed = 7;
  const pick = values => values[(seed = seed * 16_807 % 2_147_483_647) % values.length];
  const colors = ['#fff1a5', '#FFF', '#d9413b', '#12345680', 'transparent', 'rgba(1,2,3,0)', undefined];
  const objects = Array.from({ length: 400 }, (_, index) => {
    const type = pick(['sticky', 'sticky', 'text', 'rect', 'ellipse', 'frame', 'connector', 'pen', 'image', 'table']);
    return object(type, { text: pick(['', `Point ${index}`]), fill: pick(colors), stroke: pick(colors), textColor: pick(colors), opacity: pick([undefined, undefined, 0, .5]),
      strokeWidth: pick([undefined, 0, 3]), points: [{ x: 0, y: 0 }, { x: 40, y: 20 }], x: pick([0, 0, 4_000]), ...(type === 'sticky' && { tags: pick([undefined, ['Un'], ['un', 'Deux']]) }) });
  });
  const copies = objects.filter(({ type }) => type === 'rect').slice(0, 12).map(({ id }) => id);
  const linkedCopyIds = new Set(copies);
  const shown = scene(objects, { linkedCopyIds, syncedCopies: new Map(copies.slice(0, 6).map(id => [id, { type: 'sticky', text: 'Original', fill: '#d9413b' }])) });
  const editors = readObjectEditors({ revision: 1, nativeObjects: true, editors: objects.map(({ id }) => ({ objectId: id,
    ...pick([{ kind: 'anonymous' }, { kind: 'unknown' }, { kind: 'member', key: 'a', name: 'Ada' }, { kind: 'visitor', key: 'b', name: 'Bruno' }]) })) },
  objects, { linkedCopyIds, bounds: { x: -1_000, y: -1_000, w: 2_000, h: 2_000 } });
  let checked = 0;
  const agree = (filters, { label, count }) => {
    checked++;
    assert.equal(found(shown, filters, editors).length, count, `${label} ${JSON.stringify(filters)}`);
  };
  for (const { key: kind } of [{ key: undefined }, ...kindChoices(shown)]) {
    if (kind) agree({ kind }, kindChoices(shown).find(({ key }) => key === kind));
    for (const colorPart of ['fill', 'ink', 'stroke']) {
      const { part, choices } = colorChoices(shown, { kind, colorPart });
      for (const choice of choices) agree({ kind, colorPart: part, color: choice.key }, choice);
    }
    for (const choice of tagChoices(shown, { kind })) agree({ kind, tag: choice.label }, choice);
    for (const choice of editorChoices(shown, editors, { kind })) agree({ kind, editor: { key: choice.key, name: choice.label, person: choice.person } }, choice);
  }
  assert.ok(checked > 60, `${checked} choix comparés`);
});

test('a long family shows its most used choices first and always keeps the active one', () => {
  const choices = Array.from({ length: 300 }, (_, index) => ({ key: `cle-${index}`, label: `Étiquette ${index}`, count: index % 50, ...(index === 40 && { hint: '#abcdef' }) }));
  const leading = leadingChoices(choices, 4, 'cle-0');
  assert.deepEqual(leading.map(({ key }) => key), ['cle-0', 'cle-49', 'cle-99', 'cle-149']);
  const short = choices.slice(0, 4);
  assert.equal(leadingChoices(short, 4), short);
  const all = catalogueChoices(choices, '', 'cle-299');
  assert.deepEqual([all.length, all.at(-1).key], [catalogueLimit, 'cle-299']);
  assert.deepEqual(catalogueChoices(choices, 'ETIQUETTE 29').map(({ key }) => key).slice(0, 2), ['cle-29', 'cle-290']);
  assert.deepEqual(catalogueChoices(choices, '#ABC').map(({ key }) => key), ['cle-40']);
  // La clé interne d’une personne ne se cherche pas.
  assert.deepEqual(catalogueChoices(choices, 'cle-'), []);
});

test('replacing goes from one rewritable result to the next and leaves protected text alone', () => {
  const [first, locked, styled, copy, table, last] = [note('un'), note('un', { locked: true }), note('un'), object('rect', { text: 'un' }), object('table', { text: 'un' }), note('un')];
  const results = [first, locked, styled, copy, table, last];
  const replaceable = replaceableObjects(results, new Set([copy.id]), new Map([[styled.id, {}]]));
  assert.deepEqual(replaceable, [first, last]);
  assert.equal(nextReplaceable(results, replaceable, -1), first);
  assert.equal(nextReplaceable(results, replaceable, 0), last);
  assert.equal(nextReplaceable(results, replaceable, 5), first);
  assert.equal(nextReplaceable(results, [first], 0), first);
  assert.equal(nextReplaceable(results, [], 0), undefined);

  const { pattern } = textQuery({ ...emptySearch, text: 'lot' }, true);
  assert.equal(replaceObjectText('Lot un, lot deux, pilote', pattern, '$& €'), '$& € un, $& € deux, pi$& €e');
  const { pattern: word } = textQuery({ ...emptySearch, text: 'lot', wholeWord: true, matchCase: true }, true);
  assert.equal(replaceObjectText('Lot un, lot deux, pilote', word, 'phase'), 'Lot un, phase deux, pilote');
  // Une espace trouve l’insécable, mais deux lignes ne se réunissent pas.
  const { pattern: spaced } = textQuery({ ...emptySearch, text: 'Paris Lyon' }, true);
  assert.equal(replaceObjectText('Paris\nLyon, Paris\u00a0Lyon', spaced, 'Paris-Lyon'), 'Paris\nLyon, Paris-Lyon');
});

test('an exact search still reads both apostrophes and any space, and a case-sensitive one reads every field', () => {
  assert.ok(textSearchPattern('l\'école est', true, false).test('à l’école\u00a0est'));
  assert.ok(textSearchPattern('l\'école', false, false).test('l’école'.normalize('NFD')), 'un accent écrit à part');
  assert.equal(textSearchPattern('l\'École', true, false).test('l’école'), false);
  const card = { type: 'card', text: 'Titre', cardDescription: 'Voir Zébulon', tags: ['Urgent'], mindMapBranchLabel: { text: 'Mène à' } };
  for (const text of ['Zébulon', 'Urgent', 'Mène']) {
    assert.ok(matchesObjectText(card, textSearchPattern(text, true, false)));
    assert.equal(matchesObjectText(card, textSearchPattern(text, true, false), true), false);
  }
});
