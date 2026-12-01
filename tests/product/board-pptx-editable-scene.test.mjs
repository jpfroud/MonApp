import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editableBoardPresentationPptxLimits as limits } from '../../src/board-pptx.ts';
import { buildEditablePowerPointScene } from '../../src/board-pptx-editable-scene.ts';

const frame = (id, patch = {}) => ({ id, type: 'frame', text: 'Cadre repère', x: -40, y: 20, w: 340, h: 220, ...patch });
const child = (id, frameParentId, patch = {}) => ({
  id, frameParentId, type: 'rect', shape: 'rectangle', x: -25.5, y: 44.25, w: 100, h: 60, ...patch,
});
const project = (objects, sequence, linkedCopyIds = []) => buildEditablePowerPointScene(objects, sequence, new Set(linkedCopyIds));

test('editable slides follow the presentation order and retain only attached native content', () => {
  const opening = frame('board-opening-id', { text: 'Ouverture & <décision>' });
  const conclusion = frame('board-conclusion-id', { x: 700, y: -300, w: 160, h: 240, text: '' });
  const omitted = frame('board-omit-id', { text: 'Délibération privée' });
  const orphan = frame('board-orphan-frame-id', { text: 'Ancien cadre orphelin', frameParentId: 'missing-frame-id' });
  const note = child('board-native-text-id', opening.id, {
    type: 'text', shape: undefined, text: 'Février 💡\n"Une décision" &lt; & <fin>', layer: 6,
    fontSize: 24, textColor: '#1A2b3C', textAlign: 'right', linkUrl: 'https://example.test/secret-note',
  });
  const rect = child('board-native-shape-id', opening.id, { layer: 2, fill: '#BFD', stroke: '#ABCDEFff', strokeWidth: 3 });
  const tie = child('board-native-ellipse-id', opening.id, { layer: 2, type: 'ellipse', shape: undefined });
  const irrelevant = child('board-geometrical-overlap-id', undefined, { type: 'sticky', text: 'Superposition seule' });
  opening.privateSpeakerNotes = 'Notes privées';
  const sequence = { version: 'v1', frames: [
    { id: opening.id, omitted: false }, { id: omitted.id, omitted: true },
    { id: orphan.id, omitted: false }, { id: conclusion.id, omitted: false },
  ] };

  const slides = project([
    conclusion, omitted, note, opening, rect, tie, irrelevant, orphan,
    child('nested-board-object-id', omitted.id, { type: 'table' }),
  ], sequence, [omitted.id, irrelevant.id]);
  assert.deepEqual(slides, [
    {
      title: 'Ouverture & <décision>', width: 340, height: 220, shapes: [
        { kind: 'rect', x: 14.5, y: 24.25, width: 100, height: 60, fill: '#bbffdd', stroke: '#abcdef', strokeWidth: 3 },
        { kind: 'ellipse', x: 14.5, y: 24.25, width: 100, height: 60, fill: '#ffffff', stroke: '#8065e9', strokeWidth: 1.8 },
        { kind: 'text', x: 14.5, y: 24.25, width: 100, height: 60,
          text: note.text, textColor: '#1a2b3c', fontSize: 24, textAlign: 'right' },
      ],
    },
    { title: 'Cadre 2', width: 160, height: 240, shapes: [] },
  ]);
  assert.doesNotMatch(JSON.stringify(slides), /board-[a-z-]+-id|example\.test|privée|Superposition|orphelin/u);
});

test('native fill alpha, no-fill, no-stroke and effective shape types are represented', () => {
  const root = frame('A', { fill: '#FFF' });
  const shapes = [
    child('shape-fill', root.id, { stroke: '#8065e9', fill: '#8065e920' }),
    child('shape-outline', root.id, { type: 'ellipse', shape: 'triangle', fill: '#abc0', stroke: '#abcdef20', strokeWidth: 4 }),
    child('shape-label', root.id, { shape: 'diamond', fill: '#ABC8', stroke: 'TRANSPARENT', text: 'Oui', textAlign: 'center' }),
    child('shape-no-outline', root.id, { shape: 'ellipse', strokeWidth: 0, stroke: '#000' }),
    child('default-text', root.id, { type: 'text', shape: undefined, color: '#123', text: 'Décision' }),
  ];
  const [slide] = project([root, ...shapes]);
  assert.deepEqual(slide.shapes.map(({ kind, fill, stroke, strokeWidth, fontSize, textColor, textAlign }) =>
    [kind, fill, stroke, strokeWidth, fontSize, textColor, textAlign]), [
    ['rect', '#8065e920', '#8065e9', 1.8, undefined, undefined, undefined],
    ['triangle', null, '#abcdef20', 4, undefined, undefined, undefined],
    ['diamond', '#aabbcc88', null, 0, 17, '#29263d', 'center'],
    ['ellipse', '#ffffff', null, 0, undefined, undefined, undefined],
    ['text', undefined, undefined, undefined, 23, '#112233', 'left'],
  ]);
});

test('native branches reject a linked marker, incompatible attachment or nested frame with the frame name', () => {
  const opening = frame('A');
  const native = child('native', opening.id);
  for (const id of [opening.id, native.id]) {
    assert.throws(() => project([opening, native], undefined, [id]), /Cadre repère.*copie liée/u);
  }
  for (const patch of [{ shape: undefined }, { shape: 'star' }, { type: 'table' }, { type: 'connector' }]) {
    assert.throws(() => project([opening, { ...native, ...patch }]), /Cadre repère.*objet rattaché/u);
  }
  const nested = frame('B', { frameParentId: opening.id });
  assert.throws(() => project([opening, nested, child('C', nested.id)]), /Cadre repère.*sous-cadre/u);
  assert.throws(() => project([frame('bad', { frameParentId: 'bad' })]), /Aucun cadre principal/u);
});

test('editable slides reject both root and child mind-map nodes even when they use a supported shape', () => {
  const opening = frame('A');
  const root = child('root', opening.id, { mindMapParentId: null });
  const branch = child('branch', opening.id, { mindMapParentId: root.id, shape: 'ellipse' });
  for (const attached of [root, branch]) {
    assert.throws(() => project([opening, attached]), /Cadre repère.*nœud de carte mentale/u);
  }
  assert.deepEqual(project([opening, { ...root, frameParentId: undefined }])[0].shapes, []);
});

test('bounds include the visible contour and reject invalid or partially outside geometry', () => {
  const opening = frame('A', { x: 0, y: 0 });
  const exactlyInside = child('B', opening.id, { x: 0, y: 0, w: opening.w, h: opening.h, strokeWidth: 0 });
  assert.equal(project([opening, exactlyInside])[0].shapes[0].x, 0);
  assert.throws(() => project([opening, { ...exactlyInside, strokeWidth: 2 }]), /Cadre repère.*dépasse/u);
  assert.throws(() => project([opening, { ...exactlyInside, x: -0.5 }]), /Cadre repère.*dépasse/u);
  for (const patch of [{ x: Infinity }, { h: 0 }, { w: limits.maxFrameSide + 1 }, { layer: NaN }]) {
    assert.throws(() => project([opening, { ...exactlyInside, ...patch }]), /Cadre repère.*géométrie/u);
  }
});

test('unsupported rendering and invisible content produce explicit refusals', () => {
  const opening = frame('A');
  const native = child('B', opening.id);
  for (const [patch, match] of [
    [{ groupId: 'cohort' }, /groupé/u],
    [{ rotation: 30 }, /rotation/u],
    [{ opacity: 0 }, /opacité/u],
    [{ opacity: 0.4 }, /opacité/u],
    [{ fontWeight: 'bold', text: 'Texte' }, /style de texte/u],
    [{ fontStyle: 'italic', text: 'Texte' }, /style de texte/u],
    [{ text: 'Littéral', textColor: '#0008' }, /invisible ou illisible/u],
    [{ type: 'text', shape: undefined, text: ' \u200b\n' }, /objet texte est vide/u],
    [{ fill: 'transparent', strokeWidth: 0 }, /objet rattaché est invisible/u],
    [{ fill: 'var(--brand)' }, /couleur/u],
    [{ text: 'hidden\u0001character' }, /caractère incompatible/u],
    [{ text: 'surrogate \ud800' }, /caractère incompatible/u],
    [{ text: 'É'.repeat(limits.textUnits + 1) }, /trop long/u],
  ]) assert.throws(() => project([opening, { ...native, ...patch }]), match);
  assert.throws(() => project([{ ...opening, fill: '#448996' }]), /arrière-plan n’est pas blanc/u);
  assert.throws(() => project([{ ...opening, text: 'Z'.repeat(161) }]), /Cadre 1.*titre est trop long/u);
});

test('presentation and scene budgets are bounded before serialization', () => {
  assert.throws(() => project([]), /Aucun cadre principal/u);
  assert.throws(() => project(Array.from({ length: limits.slides + 1 }, (_, index) => frame('frame-' + index))), /30 cadres/u);
  const scene = Array.from({ length: 3 }, (_, index) => {
    const root = frame('frame-' + index);
    return [root, ...Array.from({ length: 171 }, (_, item) => child('shape-' + index + '-' + item, root.id))];
  }).flat();
  assert.throws(() => project(scene), /512 objets/u);
});

