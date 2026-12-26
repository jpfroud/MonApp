import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import {
  bpmnContains, bpmnGeometry, bpmnObjectGeometry, bpmnOutlineAnchor, bpmnShapeKinds, bpmnShapeLabels, isBpmnShape,
} from '../../src/bpmn-shape.ts';
import { outsideLabelBounds, shapeLabelArea, shapeLabelInset, withOutsideLabel } from '../../src/shape-geometry.ts';
import { plainCanvasLines } from '../../src/board-rich-text-canvas.ts';
import { connectionEndpoints, connectionGeometry } from '../../src/connection-line.ts';

const symbols = {
  'bpmn-start': ['ellipse', []],
  'bpmn-intermediate': ['ellipse', ['ellipse']],
  'bpmn-end': ['ellipse', []],
  'bpmn-timer': ['ellipse', ['ellipse', 'ellipse', 'polyline']],
  'bpmn-task': ['rounded-rectangle', []],
  'bpmn-user-task': ['rounded-rectangle', ['ellipse', 'polyline']],
  'bpmn-exclusive': ['diamond', ['polyline', 'polyline']],
  'bpmn-parallel': ['diamond', ['polyline', 'polyline']],
};

const epsilon = 1e-9;

function outlineMetric(geometry, point) {
  const { body, center, outline, radius } = geometry;
  const dx = Math.abs(point.x - center.x), dy = Math.abs(point.y - center.y);
  const rx = body.w / 2, ry = body.h / 2;
  if (outline === 'ellipse') return Math.hypot(dx / rx, dy / ry);
  if (outline === 'diamond') return dx / rx + dy / ry;
  return Math.hypot(Math.max(0, dx - rx + radius), Math.max(0, dy - ry + radius)) / radius;
}

function corners({ x, y, w, h }) {
  return [{ x, y }, { x: x + w, y }, { x, y: y + h }, { x: x + w, y: y + h }];
}

function markerPoints(marker) {
  if (marker.kind === 'polyline') return marker.points;
  return Array.from({ length: 16 }, (_, index) => {
    const angle = index * Math.PI / 8;
    return { x: marker.cx + Math.cos(angle) * marker.rx, y: marker.cy + Math.sin(angle) * marker.ry };
  });
}

function center({ x, y, w, h }) {
  return { x: x + w / 2, y: y + h / 2 };
}

function assertAnchored(object, point) {
  const value = outlineMetric(bpmnGeometry(object.shape, object), point);
  assert.ok(Math.abs(value - 1) <= epsilon, `${object.shape} anchor metric ${value}`);
}

test('BPMN raster, SVG and endpoint callers share geometry and observe resized objects', () => {
  const object = { type: 'rect', shape: 'bpmn-parallel', x: 10, y: 20, w: 180, h: 100 };
  const initial = bpmnObjectGeometry(object);
  assert.equal(bpmnObjectGeometry(object), initial);
  object.h = 140;
  const moved = bpmnObjectGeometry(object);
  assert.notEqual(moved, initial);
  assert.deepEqual(moved, bpmnGeometry(object.shape, object));
  assert.equal(bpmnObjectGeometry({ ...object, type: 'sticky' }), undefined);
});

test('a task placed at its default size shows whole label lines, two under the user marker and three without it', () => {
  for (const [shape, lines] of [['bpmn-task', 3], ['bpmn-user-task', 2]]) {
    const object = { id: shape, type: 'rect', shape, x: 40, y: -20, w: 160, h: 96, text: 'Vérifier le dossier' };
    const area = shapeLabelArea(object, bpmnObjectGeometry(object).label);
    const free = area.box.h - 2 * shapeLabelInset(area, 14);
    assert.equal(Math.floor(free / (17 * 1.35)), lines, `${shape} : ${free}`);
  }
});

test('a label under an event or a gateway shows every line, and its estimated place covers them all', () => {
  // Largeurs proches de la police du tableau : une capitale occupe plus de place, une espace moins.
  const widthAt = size => value => Array.from(value).reduce((total, letter) =>
    total + (letter === ' ' ? 0.28 : letter === '→' ? 1 : letter === letter.toLowerCase() ? 0.56 : 0.7), 0) * size;
  for (const shape of ['bpmn-start', 'bpmn-timer', 'bpmn-exclusive']) {
    for (const text of ['Valider la commande avec le service juridique', 'VALIDER LA COMMANDE AVEC LE SERVICE', 'Reçu\nVérifié\nSigné',
      'Demande document commande paiement manquant', 'Demande → accord → paiement → envoi']) {
      for (const fontSize of [undefined, 48]) {
        const size = fontSize ?? 17;
        const object = { id: shape, type: 'rect', shape, x: 40, y: -20, w: 88, h: 88, text, ...(fontSize && { fontSize }) };
        const area = shapeLabelArea(object, bpmnObjectGeometry(object).label);
        const inset = shapeLabelInset(area, 14);
        const lines = plainCanvasLines(text, { width: area.box.w - 2 * inset, height: area.box.h - 2 * inset }, size * 1.35, widthAt(size));
        assert.deepEqual(lines.join(' ').split(/\s+/u), text.split(/\s+/u), `${shape} ${size}`);
        assert.ok(lines.length >= 3, `${shape} ${size} : ${lines.length}`);
        const place = outsideLabelBounds(object);
        assert.ok(place.h >= lines.length * size * 1.35, `${shape} ${size} : ${place.h} pour ${lines.length} lignes`);
        const frame = withOutsideLabel(object, object);
        assert.deepEqual([frame.y, frame.y + frame.h >= place.y + place.h, frame.x <= place.x, frame.x + frame.w >= place.x + place.w],
          [object.y, true, true, true]);
      }
    }
  }
  // Mesuré, le libellé se réduit à ses lignes : ce qui l’entoure reste au fond du tableau, quel que soit l’alignement.
  const word = { type: 'rect', shape: 'bpmn-start', x: 40, y: -20, w: 88, h: 88, text: 'Début', fontSize: 36 };
  const width = widthAt(36)('Début');
  for (const [textAlign, x] of [[undefined, 84 - width / 2], ['left', 42], ['right', 126 - width]]) {
    const painted = outsideLabelBounds({ ...word, textAlign }, widthAt(36));
    assert.ok(Math.abs(painted.w - width) < 0.01 && Math.abs(painted.h - 36 * 1.35 - 4) < 0.01, `${textAlign} : ${painted.w} × ${painted.h}`);
    assert.ok(Math.abs(painted.x - x) < 0.01, `${textAlign} : ${painted.x} au lieu de ${x}`);
  }
  // Un mot court ne prend pas les côtés du symbole : le fond du tableau y reste libre.
  const short = { type: 'rect', shape: 'bpmn-end', x: 40, y: -20, w: 88, h: 88, text: 'Fin' };
  assert.deepEqual(withOutsideLabel(short, short).x, 40);
  assert.equal(withOutsideLabel(short, short).w, 88);
  // Une tâche porte son libellé en elle : rien ne dépasse.
  const task = { type: 'rect', shape: 'bpmn-task', x: 0, y: 0, w: 160, h: 96, text: 'Vérifier le dossier' };
  assert.equal(outsideLabelBounds(task), undefined);
  assert.equal(withOutsideLabel(task, task), task);
});

test('eight distinct BPMN symbols keep their labels and markers within the intended regions', () => {
  assert.deepEqual(bpmnShapeKinds, Object.keys(symbols));
  assert.equal(new Set(Object.values(bpmnShapeLabels)).size, 8);
  for (const [shape, [outline, markerKinds]] of Object.entries(symbols)) {
    assert.equal(isBpmnShape(shape), true);
    assert.ok(bpmnShapeLabels[shape]);
    for (const box of [
      { x: -120, y: 24, w: 160, h: 88 },
      { x: 12, y: -72, w: 48, h: 118 },
      { x: -60, y: -32, w: 22, h: 18 },
    ]) {
      const geometry = bpmnGeometry(shape, box);
      const { body, label, markers } = geometry;
      assert.equal(geometry.outline, outline, shape);
      assert.deepEqual(markers.map(marker => marker.kind), markerKinds, shape);
      assert.ok(label.w > 0 && label.h > 0, shape);
      for (const point of corners(label)) {
        assert.ok(point.x >= box.x - epsilon && point.x <= box.x + box.w + epsilon, shape);
        assert.ok(point.y >= box.y - epsilon && point.y <= box.y + box.h + epsilon, shape);
        if (outline === 'rounded-rectangle') assert.ok(outlineMetric(geometry, point) <= 1 + epsilon, shape);
      }
      if (outline === 'rounded-rectangle') assert.ok(geometry.radius > 0, shape);
      else {
        assert.equal(body.w, body.h, shape);
        assert.ok(body.y + body.h < label.y, shape);
      }
      for (const point of markers.flatMap(markerPoints)) {
        assert.ok(outlineMetric(geometry, point) < 1, shape);
        if (shape === 'bpmn-user-task') assert.ok(point.y < label.y, shape);
      }
      assert.equal(bpmnContains(geometry, geometry.center), true, shape);
      assert.equal(bpmnContains(geometry, { x: body.x, y: body.y }), false, shape);
    }
  }
});

test('BPMN event rings and gateway glyphs distinguish each status geometrically', () => {
  const box = { x: 13, y: -5, w: 168, h: 100 };
  const start = bpmnGeometry('bpmn-start', box);
  const intermediate = bpmnGeometry('bpmn-intermediate', box);
  const end = bpmnGeometry('bpmn-end', box);
  const timer = bpmnGeometry('bpmn-timer', box);
  assert.deepEqual(intermediate.body, start.body);
  assert.deepEqual(end.body, start.body);
  assert.equal(intermediate.strokeFactor, start.strokeFactor);
  assert.ok(end.strokeFactor > start.strokeFactor);
  for (const ring of [intermediate.markers[0], ...timer.markers.slice(0, 2)]) {
    assert.deepEqual({ x: ring.cx, y: ring.cy }, start.center);
    assert.equal(ring.rx, ring.ry);
    assert.ok(ring.rx > 0 && ring.rx < start.body.w / 2);
  }
  assert.ok(timer.markers[0].rx > timer.markers[1].rx);
  assert.deepEqual(timer.markers[2].points[1], start.center);

  const exclusive = bpmnGeometry('bpmn-exclusive', box);
  const parallel = bpmnGeometry('bpmn-parallel', box);
  for (const symbol of [exclusive, parallel]) {
    for (const { points: [a, b] } of symbol.markers) assert.deepEqual(center({ ...a, w: b.x - a.x, h: b.y - a.y }), symbol.center);
  }
  assert.ok(exclusive.markers.every(({ points: [a, b] }) => a.x !== b.x && a.y !== b.y));
  const [[horizontalA, horizontalB], [verticalA, verticalB]] = parallel.markers.map(marker => marker.points);
  assert.equal(horizontalA.y, horizontalB.y);
  assert.equal(verticalA.x, verticalB.x);
});

test('native JSON objects and edits preserve exact BPMN shape names and ordinary styling', () => {
  for (const [index, shape] of bpmnShapeKinds.entries()) {
    const object = {
      id: `node-${index}`, type: 'rect', shape, x: -45, y: 52.5, w: 136, h: 91,
      text: `${bpmnShapeLabels[shape]}\nÉtape « À revoir »`, fill: '#e7effb', stroke: '#172332', strokeWidth: 2.5,
    };
    assert.deepEqual(boardObjectInput(JSON.parse(JSON.stringify(object))), object);
    assert.deepEqual(operationInput({ id: `edit-${index}`, kind: 'update', objectId: object.id, patch: { shape } }).patch, { shape });
  }
  assert.equal(isBpmnShape('bpmn-signal'), false);
  assert.throws(() => boardObjectInput({ id: 'unknown', type: 'rect', shape: 'bpmn-signal', x: 0, y: 0, w: 100, h: 70 }),
    { status: 400, code: 'invalid_request' });
});

test('outlined connectors stay on the BPMN bodies after a move and legacy center anchors stay unchanged', () => {
  const from = { id: 'depart', type: 'rect', shape: 'bpmn-start', x: -110, y: -45, w: 160, h: 100 };
  const to = { id: 'passerelle', type: 'rect', shape: 'bpmn-exclusive', x: 142, y: 176, w: 100, h: 114 };
  const base = { id: 'liaison', type: 'connector', x: 0, y: 0, w: 0, h: 0, fromId: from.id, toId: to.id };
  const outline = boardObjectInput({ ...base, lineAnchors: 'outline', lineRoute: 'straight' });
  const objects = new Map([[from.id, from], [to.id, to]]);
  const before = connectionGeometry(outline, objects);
  assertAnchored(from, before.start);
  assertAnchored(to, before.end);
  assert.deepEqual(before.path.points, [before.start, before.end]);
  assert.deepEqual(connectionEndpoints(base, objects), [center(from), center(to)]);
  assert.deepEqual(connectionEndpoints({ ...base, lineAnchors: 'center' }, objects), [center(from), center(to)]);

  const moved = { ...to, x: 228, y: -197 };
  objects.set(moved.id, moved);
  const after = connectionGeometry(outline, objects);
  assertAnchored(from, after.start);
  assertAnchored(moved, after.end);
  assert.notDeepEqual(before.start, after.start);
  assert.notDeepEqual(before.end, after.end);
  assert.equal(outline.fromId, from.id);
  assert.equal(outline.toId, moved.id);
  assert.deepEqual(connectionEndpoints(base, objects), [center(from), center(moved)]);

  const task = bpmnGeometry('bpmn-task', { x: -27, y: 15, w: 38, h: 30 });
  const diagonal = { x: task.center.x + task.body.w, y: task.center.y + task.body.h };
  const corner = bpmnOutlineAnchor(task, diagonal);
  assert.ok(Math.abs(outlineMetric(task, corner) - 1) <= epsilon);
  assert.ok(corner.x < task.body.x + task.body.w);
  assert.ok(corner.y < task.body.y + task.body.h);
});
