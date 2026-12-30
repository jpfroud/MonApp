import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { editableBoardPresentationPptxLimits as limits, renderEditableBoardPresentationPptx } from '../../src/board-pptx.ts';
import { buildEditablePowerPointScene } from '../../src/board-pptx-editable-scene.ts';

const frame = (id, patch = {}) => ({ id, type: 'frame', text: 'Zone repère', x: -40, y: 20, w: 340, h: 220, ...patch });
const child = (id, frameParentId, patch = {}) => ({
  id, frameParentId, type: 'rect', shape: 'rectangle', x: -25.5, y: 44.25, w: 100, h: 60, ...patch,
});
const project = (objects, sequence, linkedCopyIds = []) => buildEditablePowerPointScene(objects, sequence, new Set(linkedCopyIds));

test('editable slides follow the presentation order and retain only attached native content', () => {
  const opening = frame('board-opening-id', { text: 'Ouverture & <décision>' });
  const conclusion = frame('board-conclusion-id', { x: 700, y: -300, w: 160, h: 240, text: '' });
  const omitted = frame('board-omit-id', { text: 'Délibération privée' });
  const orphan = frame('board-orphan-frame-id', { text: 'Ancien zone orphelin', frameParentId: 'missing-frame-id' });
  const note = child('board-native-text-id', opening.id, {
    type: 'text', shape: undefined, text: 'Février 💡\n"Une décision" &lt; & <fin>', layer: 6,
    fontSize: 24, textColor: '#1A2b3C', textAlign: 'right', linkUrl: 'https://example.test/note',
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
        { kind: 'text', x: 14.5, y: 24.25, width: 100, height: 60, link: 'https://example.test/note',
          text: note.text, textColor: '#1a2b3c', fontSize: 24, textAlign: 'right' },
      ],
    },
    { title: 'Zone 2', width: 160, height: 240, shapes: [] },
  ]);
  assert.doesNotMatch(JSON.stringify(slides), /board-[a-z-]+-id|privée|Superposition|orphelin/u);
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
    assert.throws(() => project([opening, native], undefined, [id]), /Zone repère.*copie liée/u);
  }
  for (const patch of [{ shape: 'star' }, { type: 'card' }, { type: 'connector' }]) {
    assert.throws(() => project([opening, { ...native, ...patch }]), /Zone repère.*objet rattaché/u);
  }
  const nested = frame('B', { frameParentId: opening.id });
  assert.throws(() => project([opening, nested, child('C', nested.id)]), /Zone repère.*sous-zone/u);
  assert.throws(() => project([frame('bad', { frameParentId: 'bad' })]), /Aucune zone principale/u);
});

const written = async slides => strFromU8(unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx(slides)).arrayBuffer()))['ppt/slides/slide1.xml']);
const ids = xml => { const found = [...xml.matchAll(/<p:cNvPr id="(\d+)"/gu)].map(match => match[1]); assert.equal(new Set(found).size, found.length); return found; };

test('une carte mentale garde ses nœuds modifiables, et ses liaisons sous eux', async () => {
  const zone = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const node = (id, parent, x, y, more) => child(id, zone.id, { mindMapParentId: parent, x, y, w: 176, h: 56, shape: 'rounded-rectangle', text: id, fill: '#ffffff', stroke: '#22a699', ...more });
  const root = node('Idée', null, 40, 180), one = node('Une', root.id, 400, 80, { mindMapBranchLabel: { text: 'parce que' } }), two = node('Deux', root.id, 400, 280);
  const next = frame('B', { x: 850, y: 0, w: 800, h: 450 }), away = node('Ailleurs', two.id, 900, 280, { frameParentId: next.id });
  const [slide, after] = project([zone, root, one, two, next, away]);
  assert.deepEqual(after.shapes.map(({ kind }) => kind), ['line', 'rounded'], 'une liaison va avec le nœud où elle mène');
  assert.deepEqual(slide.shapes.map(({ kind, caption, text }) => [kind, caption, text]), [['line', true, undefined], ['rect', true, 'parce que'], ['line', true, undefined],
    ['rounded', undefined, 'Idée'], ['rounded', undefined, 'Une'], ['rounded', undefined, 'Deux']]);
  const xml = await written([slide]);
  assert.equal(xml.match(/<a:cubicBezTo>/gu).length, 2);
  assert.equal(xml.match(/prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 17857"\/>/gu).length, 3);
  ids(xml);
  assert.deepEqual(project([zone, { ...root, frameParentId: undefined }])[0].shapes, []);
});

test('un objet tourné part avec son angle, sa place comptée une fois tourné', async () => {
  const zone = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const turned = child('T', zone.id, { x: 100, y: 100, w: 200, h: 100, rotation: -30, turned: true, text: 'Penché' });
  const [{ shapes: [shape] }] = project([zone, turned]);
  assert.deepEqual([shape.x, shape.y, shape.rotation], [100, 100, -30]);
  assert.match(await written(project([zone, turned])), /<a:xfrm rot="19800000">/u);
  // Couché le long du bord, il tient dans la zone, alors que son cadre droit en sort.
  const upright = { ...turned, x: -40, y: 175, w: 200, h: 80, rotation: 90 };
  assert.match(await written(project([zone, upright])), /<a:xfrm rot="5400000"><a:off x="-/u);
  assert.throws(() => project([zone, { ...upright, rotation: 0 }]), /dépasse/u);
  assert.throws(() => project([zone, { ...turned, x: 0, y: 0 }]), /dépasse/u);
  // Une image couchée au bord reste au centre de son cadre.
  const image = { ...upright, type: 'image', shape: undefined, text: undefined, fill: undefined };
  const media = { pictures: new Map([[image.id, { bytes: new Uint8Array([1]), extension: 'png', width: 200, height: 80 }]]), objects: new Map([[image.id, image]]) };
  const [{ shapes: [laid] }] = buildEditablePowerPointScene([zone, image], undefined, new Set(), [], undefined, undefined, undefined, undefined, media);
  assert.deepEqual([laid.x, laid.y, laid.rotation], [-40, 175, 90]);
  // Un angle que le tableau ne montre pas ne compte pas.
  assert.equal(project([zone, { ...turned, turned: undefined }])[0].shapes[0].rotation, undefined);
});

test('un groupe devient un groupe PowerPoint, sauf si un autre objet le traverse', async () => {
  const zone = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const part = (id, layer, more) => child(id, zone.id, { x: 40 + layer * 60, y: 100, layer, ...more });
  const xml = await written(project([zone, part('a', 1, { groupId: 'secret-a' }), part('b', 2, { groupId: 'secret-a', rotation: 45, turned: true }), part('c', 3)]));
  assert.match(xml, /<p:grpSp><p:nvGrpSpPr>.*?<\/p:grpSpPr>(?:<p:sp>.*?<\/p:sp>){2}<\/p:grpSp><p:sp>/u);
  assert.doesNotMatch(xml, /secret/u);
  assert.equal(ids(xml).length, 5);
  assert.doesNotMatch(await written(project([zone, part('a', 1, { groupId: 'g' }), part('c', 2), part('b', 3, { groupId: 'g' })])), /<p:grpSp>/u);
});

test('un dessin et un post-it dessiné gardent leurs traits', async () => {
  const zone = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const pen = child('P', zone.id, { type: 'pen', shape: undefined, x: 300, y: 100, w: 80, h: 40, color: '#ff0000', opacity: 0.38, strokeWidth: 12, points: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 40 }, { x: 0, y: 40 }] });
  const note = child('N', zone.id, { type: 'sticky', shape: undefined, color: '#fff1a5', x: 40, y: 100, w: 160, h: 160, text: 'Croquis', stickySketch: [[[100, 100], [900, 900]], [[500, 500]]], rotation: 90, turned: true });
  const objects = [zone, note, pen];
  const build = seen => buildEditablePowerPointScene(objects, undefined, new Set(), [], undefined, undefined, undefined, undefined, { pictures: new Map(), objects: new Map(seen.map(object => [object.id, object])) });
  const [slide] = build(objects);
  assert.deepEqual(slide.shapes.map(({ kind, caption }) => [kind, caption]), [['rect', undefined], ['line', true], ['line', true], ['line', undefined]]);
  const [first] = slide.shapes[1].points;
  assert.ok(first.x > 120 && first.y < 180, 'le croquis tourne avec son post-it');
  const xml = await written([slide]);
  assert.equal(xml.match(/<a:custGeom>/gu).length, 3, 'un dessin droit ou à angles droits ne devient pas un connecteur');
  assert.match(xml, /<a:srgbClr val="FF0000"><a:alpha val="38\d*"\/>/u);
  assert.throws(() => build([zone, note]), /vient de changer/u);
  assert.throws(() => project(objects), /n’est pas une forme compatible/u);
});

test('bounds include the visible contour and reject invalid or partially outside geometry', () => {
  const opening = frame('A', { x: 0, y: 0 });
  const exactlyInside = child('B', opening.id, { x: 0, y: 0, w: opening.w, h: opening.h, strokeWidth: 0 });
  assert.equal(project([opening, exactlyInside])[0].shapes[0].x, 0);
  assert.throws(() => project([opening, { ...exactlyInside, strokeWidth: 2 }]), /Zone repère.*dépasse/u);
  assert.throws(() => project([opening, { ...exactlyInside, x: -0.5 }]), /Zone repère.*dépasse/u);
  for (const patch of [{ x: Infinity }, { h: 0 }, { w: limits.maxFrameSide + 1 }, { layer: NaN }]) {
    assert.throws(() => project([opening, { ...exactlyInside, ...patch }]), /Zone repère.*géométrie/u);
  }
});

test('unsupported rendering and invisible content produce explicit refusals', () => {
  const opening = frame('A');
  const native = child('B', opening.id);
  for (const [patch, match] of [
    [{ opacity: 0 }, /transparent/u],
    [{ opacity: 0.4 }, /transparent/u],
    [{ fontWeight: 'bold', text: 'Texte' }, /style de texte/u],
    [{ fontStyle: 'italic', text: 'Texte' }, /style de texte/u],
    [{ text: 'Littéral', textColor: '#0008' }, /invisible ou illisible/u],
    [{ fill: 'transparent', strokeWidth: 0 }, /objet rattaché est invisible/u],
    [{ fill: 'var(--brand)' }, /couleur/u],
    [{ text: 'hidden\u0001character' }, /caractère incompatible/u],
    [{ text: 'surrogate \ud800' }, /caractère incompatible/u],
    [{ text: 'É'.repeat(limits.textUnits + 1) }, /trop long/u],
  ]) assert.throws(() => project([opening, { ...native, ...patch }]), match);
  assert.throws(() => project([{ ...opening, text: 'Z'.repeat(161) }]), /Zone 1.*titre est trop long/u);
});

test('a coloured area keeps its colour as the slide background', async () => {
  const colours = [['#F1FAF1', '#f1faf1'], ['#448996', '#448996'], ['#ff000080', '#ff7f7f'], ['#fff', undefined], ['transparent', undefined], [undefined, undefined]];
  const slides = project(colours.map(([fill], index) => frame('zone-' + index, { fill })));
  assert.deepEqual(slides.map(({ background }) => background), colours.map(([, background]) => background));
  assert.throws(() => project([frame('A', { fill: 'var(--brand)' })]), /couleur/u);
  const files = unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx(slides)).arrayBuffer()));
  for (const [index, [, background]] of colours.entries()) {
    assert.match(strFromU8(files[`ppt/slides/slide${index + 1}.xml`]),
      new RegExp(`<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${(background ?? '#ffffff').slice(1).toUpperCase()}"/>`, 'u'));
  }
});

test('automatic ink stays readable on a dark area, and a chosen colour is kept', () => {
  const dark = frame('A', { fill: '#33404b' });
  const text = { type: 'text', shape: undefined, text: 'Lisible' };
  const [{ shapes }] = project([dark, child('auto', dark.id, text), child('chosen', dark.id, { ...text, textColor: '#ffcc00' }),
    child('glass', dark.id, { text: 'Verre', fill: '#ffffff10' }), child('body', dark.id, { text: 'Corps', fill: '#ffffff' })]);
  const light = hex => [1, 3, 5].reduce((sum, at) => sum + Number.parseInt(hex.slice(at, at + 2), 16), 0) / 3;
  const [auto, chosen, glass, body] = shapes.map(({ textColor }) => textColor);
  assert.ok(light(auto) > 200);
  assert.equal(chosen, '#ffcc00');
  assert.ok(light(glass) > 200);
  assert.ok(light(body) < 80);
});

test('presentation and scene budgets are bounded before serialization', () => {
  assert.throws(() => project([]), /Aucune zone principale/u);
  assert.throws(() => project(Array.from({ length: limits.slides + 1 }, (_, index) => frame('frame-' + index))), /30 zones/u);
  const scene = Array.from({ length: 3 }, (_, index) => {
    const root = frame('frame-' + index);
    return [root, ...Array.from({ length: 171 }, (_, item) => child('shape-' + index + '-' + item, root.id))];
  }).flat();
  assert.throws(() => project(scene), /512 objets/u);
});

test('modern export keeps the global label styles of native rectangles and ellipses', async () => {
  const opening = frame('A');
  const first = child('bold-shape', opening.id, { text: 'Rectangle gras', fontWeight: 'bold' });
  const second = child('italic-shape', opening.id, { type: 'ellipse', shape: 'ellipse', text: 'Ellipse italique', fontStyle: 'italic' });
  const slides = buildEditablePowerPointScene([opening, first, second], undefined, new Set(), []);
  const archive = await renderEditableBoardPresentationPptx(slides);
  const slide = strFromU8(unzipSync(new Uint8Array(await archive.arrayBuffer()))['ppt/slides/slide1.xml']);
  assert.match(slide, /<a:rPr sz="\d+" b="1">[^]*?<a:t>Rectangle gras<\/a:t>/u);
  assert.match(slide, /<a:rPr sz="\d+" i="1">[^]*?<a:t>Ellipse italique<\/a:t>/u);
});

test('editable PowerPoint rejects a list margin beyond DrawingML on a very small frame', async () => {
  const opening = frame('A', { x: 0, y: 0, w: 60, h: 45 });
  const text = 'Un\nDeux\nTrois';
  const label = child('deep-list', opening.id, { type: 'text', shape: undefined, x: 5, y: 5, w: 50, h: 35, text, fontSize: 128 });
  const format = { version: 1, label: { basis: text,
    list: [0, 3, 8].map((start, index) => ({ start, kind: 'bullet', depth: index + 1 })) } };
  const slides = buildEditablePowerPointScene([opening, label], undefined, new Set(), [{ objectId: label.id, format }]);
  await assert.rejects(renderEditableBoardPresentationPptx(slides), /L’indentation dépasse la plage PowerPoint/u);
});


test('modern export projects a sticky and free text as editable runs, lists and user-activated relationships', async () => {
  const opening = frame('A');
  const omitted = frame('B', { text: 'Zone exclu' });
  const note = child('note', opening.id, {
    type: 'sticky', text: '  Déjà & Co\nDétail\nSuite\nRetour', color: '#feed99',
  });
  const text = child('text', opening.id, { type: 'text', text: 'Vérifier', layer: 1 });
  const excluded = child('excluded-text', omitted.id, { type: 'text', text: 'Absent' });
  const target = 'https://example.test/decisions?a=1&b=2';
  const formats = [
    { objectId: note.id, format: { version: 1, label: { basis: note.text, defaults: { family: 'serif' },
      runs: [{ start: 2, end: 6, bold: true, italic: true, underline: true, strikethrough: true, color: '#123456', link: target }],
      list: [{ start: 0, depth: 1, kind: 'ordered' }, { start: 12, depth: 2, kind: 'bullet' },
        { start: 19, depth: 2, kind: 'bullet', continuation: true }, { start: 25, depth: 1, kind: 'ordered' }],
    } } },
    { objectId: text.id, format: { version: 1, label: { basis: text.text,
      runs: [{ start: 0, end: text.text.length, family: 'mono', link: target }],
    } } },
  ];
  const slideOrder = { version: 'v1', frames: [{ id: opening.id, omitted: false }, { id: omitted.id, omitted: true }] };
  const scene = [opening, omitted, note, text, excluded];
  const slides = buildEditablePowerPointScene(scene, slideOrder, new Set(), formats);
  const bytes = new Uint8Array(await (await renderEditableBoardPresentationPptx(slides)).arrayBuffer());
  const files = unzipSync(bytes);
  const markup = strFromU8(files['ppt/slides/slide1.xml']);
  const rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']);
  assert.equal(slides.length, 1);
  assert.match(markup, /<a:prstGeom prst="rect">.*?<a:srgbClr val="FEED99"/u);
  assert.match(markup, /<a:buAutoNum type="arabicPeriod" startAt="1"\/>/u);
  assert.match(markup, /<a:pPr[^>]*lvl="1"[^>]*><a:buChar char="•"\/>/u);
  const paragraphs = [...markup.matchAll(/<a:p>.*?<\/a:p>/gu)].map(match => match[0]);
  assert.equal(paragraphs.length, 4);
  assert.match(paragraphs[1], /<a:buChar char="•"\/>.*?<a:t>Détail<\/a:t><\/a:r><a:br\/><a:r>.*?<a:t>Suite<\/a:t>/u);
  assert.match(markup, /<a:buAutoNum type="arabicPeriod"\/>/u);
  assert.match(markup, /<a:rPr[^>]*b="1" i="1" u="sng" strike="sngStrike">.*?<a:srgbClr val="123456"\/>.*?<a:latin typeface="Georgia"\/>.*?<a:hlinkClick r:id="rId2"\/>.*?<a:t>Déjà<\/a:t>/u);
  assert.match(markup, /<a:latin typeface="Courier New"\/><a:hlinkClick r:id="rId2"\/><\/a:rPr><a:t>Vérifier/u);
  assert.deepEqual([...markup.matchAll(/<a:t>(.*?)<\/a:t>/gu)].map(match => match[1]),
    ['  ', 'Déjà', ' &amp; Co', 'Détail', 'Suite', 'Retour', 'Vérifier']);
  assert.equal((rels.match(/TargetMode="External"/gu) ?? []).length, 1);
  assert.match(rels, /Id="rId2"[^>]*\/hyperlink" Target="https:\/\/example\.test\/decisions\?a=1&amp;b=2" TargetMode="External"/u);
  assert.doesNotMatch(markup, /Absent|<p:pic|hlinkMouseOver|action=/u);
  assert.throws(() => buildEditablePowerPointScene(scene, slideOrder, new Set()), /objet rattaché/u);
  const invalid = [{ ...formats[1], format: { ...formats[1].format, label: { basis: 'Texte périmé', defaults: { family: 'mono' } } } }];
  assert.throws(() => buildEditablePowerPointScene(scene, slideOrder, new Set(), invalid), /format|texte/u);
});

test('editable PowerPoint draws a round sticky with an optional border and editable text', async () => {
  const opening = frame('A');
  const note = child('note', opening.id, { type: 'sticky', shape: 'ellipse', w: 100, h: 100, text: 'Idée', color: '#feed99', strokeWidth: 2 });
  const [outlined] = buildEditablePowerPointScene([opening, note], undefined, new Set(), []);
  assert.equal(outlined.shapes[0].kind, 'ellipse');
  assert.equal(outlined.shapes[0].stroke, '#534761');
  const bytes = new Uint8Array(await (await renderEditableBoardPresentationPptx([outlined])).arrayBuffer());
  const markup = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
  assert.match(markup, /<a:prstGeom prst="ellipse">.*?<a:srgbClr val="534761".*?<a:t>Idée<\/a:t>/u);
  const [withoutBorder] = buildEditablePowerPointScene([opening, { ...note, strokeWidth: 0 }], undefined, new Set(), []);
  assert.equal(withoutBorder.shapes[0].strokeWidth, 0);
  assert.equal(withoutBorder.shapes[0].stroke, null);
});

test('a plain label is centered in its shape, with the margin the board gives a diamond', () => {
  const area = frame('zone-libelles');
  const [slide] = project([area, child('losange', area.id, { shape: 'diamond', text: 'Oui ou non ?', w: 220, h: 130 }), child('libre', area.id, { type: 'text', shape: undefined, text: 'Libre' })],
    { version: 'v1', frames: [{ id: area.id, omitted: false }] });
  const label = slide.shapes.find(({ text }) => text === 'Oui ou non ?');
  assert.equal(label.textAnchor, 'center');
  assert.ok(label.textInset < 15, `marge ${label.textInset}`);
  assert.equal(slide.shapes.find(({ text }) => text === 'Libre').textAnchor, undefined);
});

test('les étiquettes et le lien d’un objet suivent dans PowerPoint, et un texte vide n’arrête plus l’export (A54, A53)', async () => {
  const opening = frame('A');
  const target = 'https://example.test/fiche';
  const note = child('note', opening.id, { type: 'sticky', shape: undefined, text: 'Idée', x: -20, y: 40, w: 160, h: 160, tags: ['Urgent', 'Budget'], linkUrl: target });
  const plain = child('plain', opening.id, { x: 160, text: 'Fiche', linkUrl: target });
  const empty = child('vide', opening.id, { type: 'text', shape: undefined, text: ' \u200b\n' });
  const colors = new Map([['urgent', '#c0392b']]);
  const slides = buildEditablePowerPointScene([opening, note, plain, empty], undefined, new Set(), [], undefined, undefined, colors);
  assert.equal(slides[0].shapes.length, 4);
  const files = unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx(slides)).arrayBuffer()));
  const markup = strFromU8(files['ppt/slides/slide1.xml']);
  assert.deepEqual([...markup.matchAll(/<a:t>(.*?)<\/a:t>/gu)].map(match => match[1]).sort(), ['Budget', 'Fiche', 'Idée', 'Urgent']);
  assert.match(markup, /<a:srgbClr val="C0392B"\/>.*?<a:t>Urgent/u);
  assert.equal(markup.match(/<p:cNvPr id="\d+" name="[^"]*"><a:hlinkClick r:id="rId2"\/><\/p:cNvPr>/gu)?.length, 2);
  assert.match(strFromU8(files['ppt/slides/_rels/slide1.xml.rels']), /Id="rId2"[^>]*Target="https:\/\/example\.test\/fiche" TargetMode="External"/u);
  for (const { x, y, width, height } of slides[0].shapes) assert.ok(x >= 0 && y >= 0 && x + width <= 340 && y + height <= 220);
});

test('un tableau de cellules devient un vrai tableau : textes, fonds, fusions, lignes masquées et mots mis en forme', async () => {
  const { writeTableStyle, emptyTableStyle, cellKey } = await import('../../src/table-style.ts');
  const { serializeTableText } = await import('../../src/table.ts');
  const { setCellWords } = await import('../../src/table-cells/table-words.ts');
  const root = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const rows = [['Qui', 'Quoi', 'Quand'], ['Léa', 'Relire & signer', 'lundi'], ['Caché', 'ligne', 'masquée'], ['Paul', '', 'https://example.test/plan']];
  const words = setCellWords(undefined, '1:1', 'Relire & signer', { version: 1, label: { basis: 'Relire & signer', runs: [{ start: 0, end: 6, bold: true, color: '#cc0000' }] } });
  const points = writeTableStyle({ ...emptyTableStyle, fills: new Map([[cellKey(1, 0), '#ffeeaa']]), merges: [{ row: 3, column: 0, rows: 1, columns: 2 }], hidden: { rows: [2], columns: [] }, words });
  const table = child('T', root.id, { type: 'table', shape: undefined, x: 40, y: 60, w: 600, h: 240, text: serializeTableText(rows), points, fontSize: 16 });
  const [slide] = project([root, table]);
  const [grid] = slide.shapes;
  assert.equal(grid.kind, 'table');
  assert.deepEqual([grid.columnWidths.length, grid.rowHeights.length], [3, 3]);
  assert.ok(Math.abs(grid.rowHeights.reduce((sum, height) => sum + height, 0) - 240) < 0.01);
  const at = (row, column) => grid.cells.find(cell => cell.row === row && cell.column === column);
  assert.equal(at(1, 0).fill, '#ffeeaa');
  assert.deepEqual([at(2, 0).text, at(2, 0).columns, at(2, 1)], ['Paul', 2, undefined]);
  assert.deepEqual([...at(1, 1).paragraphs()][0].runs.map(({ text, fontWeight, color }) => [text, fontWeight, color === '#cc0000']), [['Relire', 700, true], [' & signer', 500, false]]);
  assert.ok(!JSON.stringify(slide).includes('masquée'));
  const files = unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx([slide])).arrayBuffer()));
  const xml = strFromU8(files['ppt/slides/slide1.xml']);
  if (process.env.KEEP_PPTX) (await import('node:fs')).writeFileSync(process.env.KEEP_PPTX, new Uint8Array(await (await renderEditableBoardPresentationPptx([slide])).arrayBuffer()));
  assert.equal(xml.match(/<a:tr /gu).length, 3);
  assert.equal(xml.match(/<a:tc[ >]/gu).length, 9);
  assert.match(xml, /<a:tc gridSpan="2">.*?Paul.*?<a:tc hMerge="1">/su);
  assert.match(xml, /Relire<\/a:t>.*?&amp; signer/su);
  assert.match(strFromU8(files['ppt/slides/_rels/slide1.xml.rels']), /https:\/\/example\.test\/plan/u);
});

test('images et connecteurs suivent dans PowerPoint : attaches, coudes, courbes, libellés et légendes', async () => {
  const root = frame('A', { x: 0, y: 0, w: 900, h: 500 });
  const [left, right, below, round] = [child('L', root.id, { x: 40, y: 100, w: 100, h: 60 }), child('R', root.id, { x: 400, y: 200, w: 100, h: 60 }), child('B', root.id, { x: 60, y: 380, w: 100, h: 60, linkUrl: 'https://example.test/fiche' }),
    child('O', root.id, { x: 700, y: 200, w: 100, h: 60, type: 'ellipse', shape: undefined })];
  const line = (id, from, to, sides, fields = {}) => child(id, root.id, { type: 'connector', shape: undefined, x: 0, y: 0, w: 10, h: 10, fromId: from?.id, toId: to?.id,
    points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, ...sides], ...fields });
  const [e, w, n, s] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }];
  const lines = [
    line('coude', left, right, [e, w], { lineRoute: 'elbow', text: 'puis <fin>', endTip: 'circle' }),
    line('bas', left, below, [s, n], { lineRoute: 'elbow', linePattern: 'dotted' }),
    line('droit', right, round, [e, w], { linePattern: 'dashed', dashGap: 'wide', lineEndArrow: 'none', startTip: 'bar' }),
    line('courbe', below, right, [e, s], { lineRoute: 'curve', stroke: '#d9413b' }),
  ];
  const image = child('image-du-tableau', root.id, { type: 'image', shape: undefined, x: 300, y: 300, w: 200, h: 100, text: 'Légende', imageAlt: 'Un « plan »', fill: undefined });
  const twin = { ...image, id: 'jumelle', x: 600, text: undefined, imageAlt: '' };
  const objects = [root, left, right, below, round, ...lines, image, twin];
  assert.throws(() => project(objects), /n’est pas une forme compatible/u);
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const picture = { bytes, extension: 'png', width: 50, height: 50 };
  const build = media => buildEditablePowerPointScene(objects, undefined, new Set(), [], undefined, undefined, undefined, undefined, media);
  assert.throws(() => build({ pictures: new Map(), objects: new Map(objects.map(object => [object.id, object])) }), /image n’a pas pu être lue/u);
  const [slide] = build({ pictures: new Map([[image.id, picture], [twin.id, picture]]), objects: new Map(objects.map(object => [object.id, object])) });
  const pictures = slide.shapes.filter(({ kind }) => kind === 'picture');
  assert.deepEqual(pictures.map(({ x, y, width, height }) => [x, y, width, height]), [[350, 300, 100, 100], [650, 300, 100, 100]], 'une image garde ses proportions');
  const files = unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx([slide])).arrayBuffer()));
  const xml = strFromU8(files['ppt/slides/slide1.xml']);
  assert.deepEqual(Object.keys(files).filter(name => name.includes('media/')), ['ppt/media/image1.png'], 'une image posée deux fois n’est enregistrée qu’une fois');
  assert.match(strFromU8(files['[Content_Types].xml']), /Extension="png" ContentType="image\/png"/u);
  assert.deepEqual([...xml.matchAll(/prst="((?:straight|bent)Connector\d)"/gu)].map(match => match[1]).sort(), ['bentConnector3', 'bentConnector3', 'straightConnector1']);
  assert.match(xml, /<a:cubicBezTo>/u);
  assert.match(xml, /<a:tailEnd type="oval"\/>/u);
  assert.match(xml, /<a:custDash><a:ds d="400000" sp="800000"\/>/u);
  assert.match(xml, /rot="5400000"/u, 'un coude vertical est le même, tourné');
  // Une ellipse a huit points d’attache, un rectangle quatre.
  assert.match(xml, /<a:stCxn id="\d+" idx="3"\/><a:endCxn id="\d+" idx="2"\/>/u);
  assert.match(xml, /puis &lt;fin&gt;/u);
  assert.match(xml, /descr="Un « plan »"/u);
  const ids = [...xml.matchAll(/<p:cNvPr id="(\d+)"/gu)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of xml.matchAll(/(?:st|end)Cxn id="(\d+)"/gu)) assert.ok(ids.includes(match[1]));
  assert.doesNotMatch(xml, /image-du-tableau|jumelle|coude|courbe/u);
  const relations = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']);
  const kindOf = id => new RegExp(`Id="${id}" Type="[^"]*/(\\w+)"`, 'u').exec(relations)?.[1];
  for (const [, id] of xml.matchAll(/r:embed="(rId\d+)"/gu)) assert.equal(kindOf(id), 'image');
  for (const [, id] of xml.matchAll(/hlinkClick r:id="(rId\d+)"/gu)) assert.equal(kindOf(id), 'hyperlink');
  assert.match(xml, /hlinkClick/u);
});

test('chaque coude PowerPoint repasse par les points du tableau, dans les huit sens, et un libellé au bord reste sur la diapositive', async () => {
  const start = { x: 400, y: 250 };
  for (const [dx, dy] of [[200, 100], [-200, 100], [200, -100], [-200, -100]]) for (const down of [false, true]) {
    const end = { x: start.x + dx, y: start.y + dy };
    const at = down ? { y: start.y + dy * 0.3 } : { x: start.x + dx * 0.3 };
    const points = [start, { ...start, ...at }, { ...end, ...at }, end];
    const file = await renderEditableBoardPresentationPptx([{ title: 'A', width: 800, height: 450, shapes: [{ kind: 'line', points, curved: false, stroke: '#000000', strokeWidth: 2 }] }]);
    const xml = strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))['ppt/slides/slide1.xml']);
    const [, attributes, x, y, w, h] = /<a:xfrm([^>]*)><a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/><\/a:xfrm><a:prstGeom prst="bentConnector3"/u.exec(xml);
    const adjust = Number(/val (-?\d+)/u.exec(xml)[1]) / 100_000;
    const turn = Number(/rot="(\d+)"/u.exec(attributes)?.[1] ?? 0) / 60_000 * Math.PI / 180;
    // Tracé de PowerPoint : la forme de base, retournée, puis tournée autour de son centre.
    const drawn = [[0, 0], [adjust, 0], [adjust, 1], [1, 1]].map(([u, v]) => {
      const [a, b] = [(/flipH/u.test(attributes) ? 0.5 - u : u - 0.5) * w, (/flipV/u.test(attributes) ? 0.5 - v : v - 0.5) * h];
      return { x: Number(x) + w / 2 + a * Math.cos(turn) - b * Math.sin(turn), y: Number(y) + h / 2 + a * Math.sin(turn) + b * Math.cos(turn) };
    });
    const scale = 12_192_000 / 800;
    drawn.forEach((point, index) => assert.ok(Math.hypot(point.x - points[index].x * scale, point.y - points[index].y * scale) < 3000, `${dx} ${dy} ${down} ${index}`));
  }
  const root = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const edge = child('T', root.id, { type: 'line', shape: undefined, x: 700, y: 440, w: 95, h: 5, points: [{ x: 0, y: 0 }, { x: 95, y: 5 }], text: 'Un libellé près du coin' });
  const [slide] = buildEditablePowerPointScene([root, edge], undefined, new Set(), [], undefined, undefined, undefined, undefined, { pictures: new Map(), objects: new Map([[edge.id, edge]]) });
  const label = slide.shapes.find(({ text }) => text);
  assert.ok(label.x >= 0 && label.x + label.width <= 800 && label.y + label.height <= 450);
  await renderEditableBoardPresentationPptx([slide]);
});

test('le contour tireté ou pointillé d’une colonne de planificateur le reste', async () => {
  const zone = frame('A', { x: 0, y: 0, w: 800, h: 450 });
  const column = (id, x, linePattern) => frame(id, { frameParentId: zone.id, x, y: 40, w: 200, h: 300, fill: '#ffffff', stroke: '#112233', strokeWidth: 2, ...(linePattern && { linePattern }) });
  const columns = [column('C1', 20, 'dashed'), column('C2', 240, 'dotted'), column('C3', 460)];
  const slides = buildEditablePowerPointScene([zone, ...columns], undefined, new Set(), [], new Set(columns.map(({ id }) => id)));
  assert.deepEqual([...(await written(slides)).matchAll(/<a:prstDash val="(\w+)"\/>/gu)].map(match => match[1]), ['dash', 'dot']);
});
