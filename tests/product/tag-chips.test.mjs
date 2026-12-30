import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { stickyTagLimit } from '../../server/sticky-tags.mjs';
import { boardTagChoices, boardTagLimit, choosesTagColor, crowdsNote, editsTag, leadWithBoardTags, projectBoardTags, readBoardTags, readTagColors, registersTag,
  tagColorsOf } from '../../src/board-tags.ts';
import { colorContrast } from '../../src/canvas-object-style.ts';
import { stickyTagBadge, stickyTagChips, stickyTagsAt, tagChipStyle } from '../../src/sticky-tag-badge.ts';

// Le rendu SVG et la palette gardent les imports sans extension de Vite.
const hook = registerHooks({
  resolve: (specifier, context, nextResolve) => nextResolve(/\/src\/[^/]+\.ts$/u.test(context.parentURL ?? '') && /^\.\/[\w-]+$/u.test(specifier)
    ? `${specifier}.ts` : specifier, context),
});
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { colorGrid } = await import('../../src/color-grid.ts');
hook.deregister();

const red = '#d9413b';
const blue = '#2f66e8';
const sticky = (tags, settings = {}) => ({ id: 'note', type: 'sticky', text: 'Idée', x: 40, y: 20, w: 180, h: 140, tags, ...settings });
const update = (id, settings) => ({ id, kind: 'update', objectId: 'note', patch: { tags: [] }, expectedTags: [], ...settings });

test('every palette colour keeps its label readable', () => {
  for (const { value, label } of [...colorGrid, { value: '#767676', label: 'gris moyen' }, { value: '#777777', label: 'gris voisin' }]) {
    const { fill, ink } = tagChipStyle(value);
    assert.equal(fill, value);
    assert.ok(colorContrast(ink, fill) >= 4.5, `${label} : ${colorContrast(ink, fill)}`);
  }
  const { fill, ink } = tagChipStyle();
  assert.ok(colorContrast(ink, fill) >= 4.5);
});

test('labels share one strip, whole or counted, each as wide as its name', () => {
  const colors = tagColorsOf([{ label: 'Urgent', color: red }, { label: 'Idée', color: '#ffd166' }]);
  for (const settings of [{}, { shape: 'ellipse' }, { w: 600, h: 500 }]) {
    const [alone, ...others] = stickyTagChips(sticky(['Client'], settings), colors);
    assert.equal(others.length, 0);
    assert.ok(alone.w < stickyTagBadge(sticky(['Client'], settings)).w * 0.6, 'a single label does not stretch over the note');
    assert.deepEqual([alone.label, alone.fill], ['Client', tagChipStyle().fill]);
  }
  assert.equal(stickyTagChips(sticky([]), colors), undefined);
  assert.equal(stickyTagChips(sticky(['Urgent'], { h: 50 }), colors), undefined, 'too small to show labels');
  assert.equal(stickyTagChips({ ...sticky(['Urgent']), type: 'rect' }, colors), undefined);

  const mixed = stickyTagChips(sticky(['urgent', 'Client']), colors);
  assert.deepEqual(mixed.map(({ label, fill }) => [label, fill]), [['urgent', red], ['Client', tagChipStyle().fill]]);
  const crowded = Array.from({ length: stickyTagLimit }, (_, index) => index ? `Étiquette ${index}` : 'Urgent');
  for (const settings of [{}, { w: 72, h: 64 }, { w: 90, h: 90 }, { w: 600 }, { shape: 'ellipse' }, { shape: 'ellipse', w: 80, h: 80 }]) {
    for (const tags of [['Urgent'], ['Urgent', 'Idée', 'Client'], ['Urgent'.repeat(5), 'Idée'], crowded, ['Un nom de trente-deux signes, là', 'Urgent']]) {
      const object = sticky(tags, settings);
      const strip = stickyTagBadge(object);
      const chips = stickyTagChips(object, colors);
      const place = JSON.stringify({ settings, tags: tags.length, chips });
      for (const [index, chip] of chips.entries()) {
        assert.ok(chip.w > 0 && chip.x >= strip.x - 0.01 && chip.x + chip.w <= strip.x + strip.w + 0.01, place);
        assert.ok(!index || chip.x >= chips[index - 1].x + chips[index - 1].w, place);
        assert.deepEqual([chip.y, chip.h], [strip.y, strip.h]);
      }
      const counter = /^\+(\d+)$/u.exec(chips.at(-1).label);
      const shown = chips.length - Number(Boolean(counter));
      assert.ok(shown >= 1, place);
      if (counter) assert.equal(shown + Number(counter[1]), tags.length, place);
    }
  }
  const once = sticky(['Urgent']);
  assert.equal(stickyTagChips(once, colors), stickyTagChips(once, colors), 'panning reuses the layout');
  assert.notEqual(stickyTagChips(once, colors), stickyTagChips(once, tagColorsOf([{ label: 'Urgent', color: blue }])));
});

test('the SVG export draws the same colours and leaves uncoloured notes untouched', async () => {
  const colors = tagColorsOf([{ label: 'Urgent', color: red }]);
  const [plain, coloured] = [sticky(['Client', 'Terrain']), sticky(['Urgent', 'Client <b>'], { id: 'other', x: 400 })];
  assert.equal(await renderBoardSvg([plain], { tagColors: colors }).text(), await renderBoardSvg([plain]).text());
  const svg = await renderBoardSvg([plain, coloured], { tagColors: colors }).text();
  assert.match(svg, new RegExp(`fill="${red}"`, 'u'));
  assert.match(svg, />Client &lt;b&gt;<\/text>/u);
});

test('a damaged or missing list is ignored rather than guessed', () => {
  for (const value of [undefined, null, 'x', [], {}, { version: 1 }, { version: '1', tags: [] }, { version: 1, tags: [{ label: '' }] }, { version: 1, tags: [{ label: 'A', color: 'red' }] }]) {
    assert.equal(readBoardTags(value), undefined, JSON.stringify(value));
  }
  assert.deepEqual(readBoardTags({ version: 3, tags: [{ label: 'Urgent', color: red }] }), { version: 3, tags: [{ label: 'Urgent', color: red }] });
  assert.equal(readTagColors(undefined).size, 0);
  assert.equal(readTagColors('x').size, 0);
  assert.equal(readTagColors([{ label: 'Urgent', color: red }]).get('urgent'), red);
});

test('pending changes show at once, and the picker offers labels only found on notes', () => {
  const registry = { version: 2, tags: [{ label: 'Urgent', color: red }] };
  assert.equal(projectBoardTags(registry, [], () => []), registry.tags);
  assert.deepEqual(projectBoardTags(undefined, [update('a', { boardTags: { expected: [], next: [{ label: 'Idée' }] } })], () => []), []);
  const pending = [update('a', { boardTags: { expected: [{ label: 'Urgent', color: red }], next: [{ label: 'Urgent', color: blue }] } }), update('b')];
  assert.deepEqual(projectBoardTags(registry, pending, () => []), [{ label: 'Urgent', color: blue }]);
  const stale = [update('a', { boardTags: { expected: [{ label: 'Urgent' }], next: [{ label: 'Priorité' }] } })];
  assert.equal(projectBoardTags(registry, stale, () => []), registry.tags, 'a change the server will refuse is not shown');
  assert.deepEqual(boardTagChoices(registry.tags, [sticky(['urgent', 'Client']), sticky(undefined)]), [{ label: 'Client' }, { label: 'Urgent', color: red }]);
});

test('the list change follows the author’s gesture', () => {
  const urgent = { label: 'Urgent', color: red };
  const team = { label: 'Équipe', color: blue };
  assert.equal(registersTag([urgent], { label: 'URGENT' }, true), undefined, 'already listed');
  assert.deepEqual(registersTag([urgent], team, true), { expected: [], next: [team] });
  const full = Array.from({ length: boardTagLimit }, (_, index) => ({ label: `Étiquette ${index}` }));
  assert.equal(registersTag(full, { label: 'Ancienne' }, false), undefined, 'a legacy label still applies when the list is full');
  assert.deepEqual(registersTag(full, { label: 'Nouvelle' }, true), { expected: [], next: [{ label: 'Nouvelle' }] }, 'the server answers with its limit');

  assert.deepEqual(editsTag([urgent, team], urgent, null), { expected: [urgent], next: [] });
  assert.deepEqual(editsTag([urgent, team], urgent, { label: 'urgent', color: red }), { expected: [urgent], next: [{ label: 'urgent', color: red }] });
  assert.deepEqual(editsTag([urgent, team], urgent, { label: 'équipe', color: red }), { expected: [urgent, team], next: [team] }, 'the label that stays keeps its colour');
  assert.deepEqual(editsTag([urgent, team], urgent, { label: 'équipe', color: '#2f9e5b' }), { expected: [urgent, team], next: [{ label: 'Équipe', color: '#2f9e5b' }] });

  const change = { expected: [], next: [urgent] };
  const batch = [update('a'), update('b'), update('c', { boardTags: change })];
  const led = leadWithBoardTags(batch);
  assert.deepEqual(led.map(({ id, boardTags }) => [id, boardTags]), [['a', change], ['b', undefined], ['c', undefined]]);
  assert.equal(leadWithBoardTags(led), led);
  assert.equal('boardTags' in led[2], false);
});

test('only what an earlier version can read enters the shared drafts', () => {
  const nine = Array.from({ length: 9 }, (_, index) => `Étiquette ${index}`);
  assert.equal(crowdsNote(update('a')), false);
  assert.equal(crowdsNote(update('a', { patch: { x: 4 }, expectedTags: undefined })), false);
  assert.equal(crowdsNote(update('a', { patch: { tags: null } })), false);
  assert.equal(crowdsNote(update('a', { patch: { tags: nine.slice(1) } })), false);
  assert.equal(crowdsNote(update('a', { patch: { tags: nine } })), true);
  assert.equal(crowdsNote(update('a', { patch: { tags: nine.slice(1) }, expectedTags: nine })), true);
  assert.equal(crowdsNote(update('a', { boardTags: { expected: [], next: [{ label: 'Urgent', color: red }] } })), false, 'an earlier tab ignores the field it does not know');
  assert.equal(crowdsNote({ id: 'a', kind: 'create', object: sticky(nine) }), true);
  assert.equal(crowdsNote({ id: 'a', kind: 'create', object: sticky(nine.slice(1)) }), false);
  assert.equal(crowdsNote({ id: 'a', kind: 'delete', objectId: 'note' }), false);
});

test('an earlier server can record names, never a new colour', () => {
  const coloured = { label: 'Urgent', color: red };
  assert.equal(choosesTagColor({ expected: [], next: [{ label: 'Urgent' }] }), false);
  assert.equal(choosesTagColor({ expected: [], next: [coloured] }), true);
  assert.equal(choosesTagColor({ expected: [coloured], next: [] }), false);
  assert.equal(choosesTagColor({ expected: [coloured], next: [{ label: 'urgent', color: red }] }), false, 'the case of a name is not a colour');
  assert.equal(choosesTagColor({ expected: [coloured], next: [{ label: 'Urgent' }] }), true, 'removing a colour is a choice too');
  assert.equal(choosesTagColor({ expected: [coloured], next: [{ label: 'Pressé', color: red }] }), true);
});

test('each place of the strip names in full what it shortens or counts', () => {
  const tags = ['Entretiens avec les clients', 'Urgent', 'Équipe'];
  const colors = tagColorsOf([{ label: 'Urgent', color: red }, { label: 'Entretiens avec les clients', color: blue }]);
  const middle = ({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 });
  const names = (note, point, zoom = 1) => stickyTagsAt(note, colors, zoom, point)?.names;
  const coloured = sticky(tags);
  const chips = stickyTagChips(coloured, colors);
  const counter = chips.at(-1);
  assert.match(counter.label, /^\+\d$/u);
  assert.deepEqual(chips.flatMap(chip => chip.names), tags, 'no label is left out');
  for (const chip of chips) assert.deepEqual(names(coloured, middle(chip)), chip.names);
  for (const [index, chip] of chips.slice(1).entries()) {
    const between = (chips[index].x + chips[index].w + chip.x) / 2;
    for (const x of [between - 1, between + 1]) assert.ok(names(coloured, { x, y: chip.y + 4 }), 'no hole between two chips');
  }
  assert.equal(names(coloured, { x: counter.x + counter.w + 6, y: counter.y + 4 }), undefined, 'beside the last chip');
  assert.equal(names(coloured, { x: chips[0].x + 4, y: chips[0].y - 4 }), undefined, 'above the strip');

  // Les étiquettes suivent l’échelle du post-it : étroit ou immense, il montre et nomme les mêmes.
  for (const scale of [0.5, 3]) {
    const pulled = sticky(tags, { w: coloured.w * scale, h: coloured.h * scale });
    const same = stickyTagChips(pulled, colors);
    assert.deepEqual(same.map(chip => chip.label), chips.map(chip => chip.label));
    for (const chip of same) assert.deepEqual(names(pulled, middle(chip), 1 / scale), chip.names);
  }

  // Sans couleur, chaque étiquette a aussi sa puce. De loin, seules les couleurs se voient encore.
  const plain = sticky(['Atelier', 'Mardi']);
  for (const chip of stickyTagChips(plain)) {
    assert.deepEqual(names(plain, middle(chip)), chip.names);
    assert.equal(names(plain, middle(chip), 0.4), undefined);
  }
  const far = sticky(['Urgent', 'Atelier']);
  const [urgent, workshop] = stickyTagChips(far, colors);
  assert.deepEqual(names(far, middle(urgent), 0.4), ['Urgent']);
  assert.equal(names(far, middle(workshop), 0.4), undefined);
});
