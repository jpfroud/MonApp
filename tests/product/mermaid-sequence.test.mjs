import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { connectionGeometry, connectionStyle } from '../../src/connection-line.ts';
import { mermaidSourceLimit } from '../../src/mermaid-flowchart.ts';
import { mermaidSequenceObjects } from '../../src/mermaid-sequence-layout.ts';
import { isMermaidSequence, mermaidSequenceLimits, parseMermaidSequence } from '../../src/mermaid-sequence.ts';

const outline = '\uFEFF' + [
  '%% Suivi d’une demande',
  'sequenceDiagram',
  'actor client as "Léa<br/>Support"',
  'autonumber',
  'client ->> svc: <b>Préparer & traiter</b>',
  'participant svc as Services',
  'Note right of svc: Pièce<br />jointe',
  'svc -->> svc: Relire %%{ texte littéral',
  'Note over client,svc: Ensemble',
  'svc --> client: Retour sans pointe',
  'client -> svc: Liaison directe',
  'Note left of client: Rappel',
].join('\r\n');

function numberedIds() {
  let next = 0;
  return () => 'sequence-object-' + next++;
}

test('sequence parsing accepts BOM and CRLF and keeps aliases, line breaks and labels literal', () => {
  assert.equal(isMermaidSequence(outline), true);
  assert.equal(isMermaidSequence('\uFEFF%% Commentaire\r\nflowchart LR\r\nA-->B'), false);
  assert.deepEqual(parseMermaidSequence(outline), {
    participants: [
      { id: 'client', label: 'Léa\nSupport', type: 'actor' },
      { id: 'svc', label: 'Services', type: 'participant' },
    ],
    autonumber: true,
    events: [
      { kind: 'message', from: 'client', to: 'svc', label: '<b>Préparer & traiter</b>', style: 'solid', arrow: true },
      { kind: 'note', position: 'right', participants: ['svc'], label: 'Pièce\njointe' },
      { kind: 'message', from: 'svc', to: 'svc', label: 'Relire %%{ texte littéral', style: 'dashed', arrow: true },
      { kind: 'note', position: 'over', participants: ['client', 'svc'], label: 'Ensemble' },
      { kind: 'message', from: 'svc', to: 'client', label: 'Retour sans pointe', style: 'dashed', arrow: false },
      { kind: 'message', from: 'client', to: 'svc', label: 'Liaison directe', style: 'solid', arrow: false },
      { kind: 'note', position: 'left', participants: ['client'], label: 'Rappel' },
    ],
  });
});

test('configuration directives and unsupported statements are reported on their own line', () => {
  for (const statement of [
    '%%{init: {"theme":"neutral"}}%%', '---', 'activate A', 'loop Répéter',
    'Note left of A,B: Deux participants', 'Note over A,A: Participant répété', 'participant A as "Sans fin',
  ]) {
    assert.throws(() => parseMermaidSequence('sequenceDiagram\r\nparticipant A\r\n' + statement), /^Error: Ligne 3 — /u, statement);
  }
  assert.throws(() => parseMermaidSequence('sequenceDiagram\nA->>B: Fin\nautonumber'), /Ligne 3/u);
  assert.throws(() => parseMermaidSequence('sequenceDiagram\nparticipant A as Premier\nactor A as Autre'), /Ligne 3/u);
  assert.throws(() => parseMermaidSequence('sequenceDiagram\n%% sans participant'), /au moins un participant/u);
});

test('sequence parsing bounds participant count, events, labels and encoded source bytes', () => {
  const { participants, events, label } = mermaidSequenceLimits;
  const declarations = Array.from({ length: participants }, (_, index) => 'participant P' + index);
  const messages = Array.from({ length: events }, (_, index) => 'P0->>P1: Échange ' + index);
  const source = ['sequenceDiagram', ...declarations, ...messages].join('\n');
  const full = parseMermaidSequence(source);
  assert.equal(full.participants.length, participants);
  assert.equal(full.events.length, events);
  assert.throws(() => parseMermaidSequence(source + '\nP0->>P-extra: Nouveau'), /participants/u);
  assert.throws(() => parseMermaidSequence(source + '\nNote over P0: Un événement de trop'), /événements/u);

  const boundaryLabel = 'é'.repeat(label);
  assert.equal(parseMermaidSequence('sequenceDiagram\nA->B:' + boundaryLabel).events[0].label, boundaryLabel);
  assert.throws(() => parseMermaidSequence('sequenceDiagram\nA->B:' + boundaryLabel + 'é'), /caractères/u);
  const comment = 'sequenceDiagram\nparticipant A\n%%';
  const atLimit = comment + 'x'.repeat(mermaidSourceLimit - Buffer.byteLength(comment));
  assert.equal(parseMermaidSequence(atLimit).participants.length, 1);
  assert.throws(() => parseMermaidSequence(atLimit + 'x'), /64 Kio/u);
  assert.throws(() => parseMermaidSequence(comment + 'é'.repeat(mermaidSourceLimit / 2)), /64 Kio/u);
});

test('native sequence objects preserve grouping, numbering, connector styles and self loops', () => {
  const sequence = parseMermaidSequence(outline);
  const objects = mermaidSequenceObjects(sequence, numberedIds());
  assert.deepEqual(mermaidSequenceObjects(sequence, numberedIds()), objects);
  assert.equal(objects.length, 18);
  assert.equal(new Set(objects.map(object => object.id)).size, objects.length);
  const snapshot = JSON.parse(JSON.stringify({ name: 'Séquence de suivi', objects }));
  const native = snapshot.objects.map(boardObjectInput);
  assert.ok(native.every(({ x, y, w, h }) => [x, y, w, h].every(Number.isFinite)));

  const actor = native.find(object => object.text === 'Léa\nSupport');
  const service = native.find(object => object.text === 'Services');
  assert.ok(actor && service && actor.x < service.x);
  const rails = native.filter(object => object.type === 'line');
  assert.deepEqual(new Set(rails.map(rail => rail.groupId)), new Set([actor.id, service.id]));
  assert.equal(rails.length, 2);
  for (const header of [actor, service]) assert.equal(header.groupId, header.id);
  for (const rail of rails) {
    assert.equal(rail.layer, -3);
    assert.equal(connectionStyle(rail).linePattern, 'dashed');
  }

  const anchors = native.filter(object => object.opacity === 0);
  assert.equal(anchors.length, 7);
  const anchorById = new Map(anchors.map(object => [object.id, object]));
  const messages = native.filter(object => object.type === 'connector');
  assert.equal(messages.length, 4);
  const [forward, loop, response, plain] = messages;
  assert.deepEqual(messages.map(object => object.text), [
    '1. <b>Préparer & traiter</b>', '2. Relire %%{ texte littéral', '3. Retour sans pointe', '4. Liaison directe',
  ]);
  assert.deepEqual(messages.map(message => [anchorById.get(message.fromId)?.groupId, anchorById.get(message.toId)?.groupId]),
    [[actor.id, service.id], [service.id, service.id], [service.id, actor.id], [actor.id, service.id]]);
  assert.deepEqual(messages.map(message => {
    const style = connectionStyle(message);
    return [style.linePattern, style.lineEndArrow];
  }), [['solid', 'arrow'], ['dashed', 'arrow'], ['dashed', 'none'], ['solid', 'none']]);
  assert.notEqual(forward.fromId, forward.toId);
  assert.notEqual(response.fromId, response.toId);
  assert.notEqual(plain.fromId, plain.toId);
  assert.equal(loop.fromId, loop.toId);
  const geometry = connectionGeometry(loop, new Map(native.map(object => [object.id, object])));
  assert.equal(geometry.path.kind, 'polyline');
  assert.ok(geometry.bounds.w > geometry.strokeWidth && geometry.bounds.h > geometry.strokeWidth);
  assert.ok(geometry.path.points.length > 2);

  const note = text => native.find(item => item.text === text);
  const center = item => item.x + item.w / 2;
  const left = note('Rappel');
  const right = note('Pièce\njointe');
  const over = note('Ensemble');
  assert.ok([left, right, over].every(item => item?.type === 'rect'));
  assert.ok(center(left) < center(actor) && center(right) > center(service));
  assert.ok(center(over) >= center(actor) && center(over) <= center(service));
});

test('the full valid sequence projects bounded participant groups for native import', () => {
  const { participants, events } = mermaidSequenceLimits;
  const declarations = Array.from({ length: participants }, (_, index) => 'participant P' + index);
  const diagram = parseMermaidSequence(['sequenceDiagram', ...declarations,
    ...Array.from({ length: events }, (_, index) => 'P0->>P1: Message ' + index)].join('\n'));
  const objects = mermaidSequenceObjects(diagram, numberedIds()).map(boardObjectInput);
  assert.equal(objects.length, participants * 2 + events * 3);
  const groupSizes = new Map();
  for (const { groupId } of objects) {
    if (groupId) groupSizes.set(groupId, (groupSizes.get(groupId) ?? 0) + 1);
  }
  assert.equal(groupSizes.size, participants);
  assert.equal(Math.max(...groupSizes.values()), events + 2);
  assert.equal(objects.find(object => object.type === 'connector').text, 'Message 0');
});
