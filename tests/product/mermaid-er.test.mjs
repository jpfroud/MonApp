import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { connectionGeometry } from '../../src/connection-line.ts';
import { isMermaidEr, mermaidErLimits, parseMermaidEr } from '../../src/mermaid-er.ts';

const svg = new URL('../../src/board-svg.ts', import.meta.url).href;
const layout = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const svgSource = ['./table', './mind-map', './connection-line', './sticky-tag-badge', './shape-geometry', './code-block',
      './board-document-preview', './board-chart-geometry', './board-chart-view', './board-video-tile'].includes(specifier)
      && context.parentURL === svg;
    const layoutSource = specifier === './shape-geometry' && context.parentURL === layout;
    return nextResolve(svgSource || layoutSource ? specifier + '.ts' : specifier, context);
  },
});
const { renderBoardSvg } = await import(svg);
const { mermaidErObjects } = await import(layout);
hook.deregister();

const source = [
  '\uFEFF%% Schéma de livraison',
  'erDiagram %% entité-relation',
  'direction RL',
  'CLIENT ||--o{ COMMANDE : passe',
  'COMMANDE }|..o| CLIENT : "réservée par"',
  'CLIENT |o--|| "Équipe ❤" : "identifiée par"',
  '"Équipe ❤" }o..|{ CLIENT : "enregistre %% au bureau"',
  'CLIENT["Compte client"] {',
  '  uuid *référence FK "clé <b>publique</b> %% commentaire littéral" %% commentaire du code',
  '  string(96)? prénom UK',
  '  string[] contacts',
  '}',
  'COMMANDE {',
  '  int identifiant PK, FK',
  '}',
  'ENTREPÔT[Stock] {}',
  'ÉTAT',
].join('\r\n');

test('erDiagram keeps standalone entities, attributes, and cardinalities as ordered pairs', () => {
  assert.equal(isMermaidEr(source), true);
  assert.equal(isMermaidEr('%% commentaire\nflowchart LR\nA --> erDiagram'), false);
  assert.equal(isMermaidEr('erDiagram syntaxe-inattendue'), true);
  const { direction, entities, relations } = parseMermaidEr(source);
  assert.equal(direction, 'RL');
  assert.deepEqual(entities.map(({ id, label }) => [id, label]), [
    ['CLIENT', 'Compte client'], ['COMMANDE', 'COMMANDE'], ['Équipe ❤', 'Équipe ❤'], ['ENTREPÔT', 'Stock'], ['ÉTAT', 'ÉTAT'],
  ]);
  assert.deepEqual(entities[0].attributes, [
    { type: 'uuid', name: 'référence', keys: ['PK', 'FK'], comment: 'clé <b>publique</b> %% commentaire littéral' },
    { type: 'string(96)?', name: 'prénom', keys: ['UK'] },
    { type: 'string[]', name: 'contacts', keys: [] },
  ]);
  assert.deepEqual(entities[1].attributes, [{ type: 'int', name: 'identifiant', keys: ['PK', 'FK'] }]);
  assert.deepEqual(relations.map(edge => [edge.from, edge.to, edge.fromCardinality, edge.toCardinality, edge.identifying, edge.role]), [
    ['CLIENT', 'COMMANDE', '1', '0..*', true, 'passe'],
    ['COMMANDE', 'CLIENT', '1..*', '0..1', false, 'réservée par'],
    ['CLIENT', 'Équipe ❤', '0..1', '1', true, 'identifiée par'],
    ['Équipe ❤', 'CLIENT', '0..*', '1..*', false, 'enregistre %% au bureau'],
  ]);
});

test('native ER objects keep editable text, distinct attached routes, and literal SVG labels', async () => {
  const diagram = parseMermaidEr(source + '\nCLIENT ||..|| CLIENT : référence');
  const scene = mermaidErObjects(diagram).map(boardObjectInput);
  const [client, order] = scene;
  const [places, booked, , , loop] = scene.slice(diagram.entities.length);
  assert.equal(client.type, 'rect');
  assert.equal(client.textAlign, 'left');
  assert.match(client.text, /^E1 · Compte client\n\nuuid référence · PK, FK — clé <b>publique<\/b>/u);
  assert.equal(order.text, 'E2 · COMMANDE\n\nint identifiant · PK, FK');
  assert.deepEqual([places.fromId, places.toId], [client.id, order.id]);
  assert.deepEqual([booked.fromId, booked.toId], [order.id, client.id]);
  assert.equal(places.lineEndArrow, 'none');
  assert.equal(places.linePattern, 'solid');
  assert.equal(booked.linePattern, 'dashed');
  assert.equal(places.text, 'E1:1 ↔ E2:0..* · passe');
  assert.equal(booked.text, 'E2:1..* ↔ E1:0..1 · réservée par');
  assert.deepEqual([loop.fromId, loop.toId], [client.id, client.id]);
  const index = new Map(scene.map(object => [object.id, object]));
  const before = connectionGeometry(places, index);
  const reverse = connectionGeometry(booked, index);
  assert.notDeepEqual(before.labelCenter, reverse.labelCenter);
  assert.equal(before.heads.length, 0);
  assert.equal(reverse.dash.length, 2);
  const moved = new Map(index).set(client.id, { ...client, x: client.x + 300 });
  assert.notDeepEqual(connectionGeometry(places, moved).path, before.path);
  const rendered = await renderBoardSvg(scene).text();
  assert.match(rendered, /&lt;b&gt;publique&lt;\/b&gt;/u);
  assert.match(rendered, /E2:1\.\.\* ↔ E1:0\.\.1/u);
  assert.doesNotMatch(rendered, /<b>/u);
  assert.match(rendered, /stroke-dasharray="/u);
});

test('ER syntax errors identify the source line and reject unsupported instructions', () => {
  const examples = [
    ['erDiagram\nA ||--|o B : erreur', /Ligne 2 — .*cardinalités symboliques/u],
    ['erDiagram\nA 1 to 0+ B : texte', /Ligne 2 — .*cardinalités symboliques/u],
    ['erDiagram\nA {\n uuid ID PK PK\n}', /Ligne 3 — .*attribut/u],
    ['erDiagram\nA {\n int id\n uuid id FK\n}', /Ligne 4 — .*existe déjà/u],
    ['erDiagram\nA {\n int id PK', /Ligne 2 — Fermez/u],
    ['erDiagram\nA[Alpha]\nA[Oméga]', /Ligne 3 — .*alias/u],
    ['erDiagram\nA {}\nA {\n}', /Ligne 3 — .*bloc/u],
    ['erDiagram\nA\n%%{init: {"theme":"dark"}}%%', /Ligne 3 — Les directives/u],
    ['erDiagram\nsubgraph groupe\nA\nend', /Ligne 2/u],
    ['erDiagram\nA\nclick A "https://example.test/"', /Ligne 3/u],
    ['erDiagram\nA ||--|| B : ""', /Ligne 2 — Le rôle/u],
    ['erDiagram\nA {}\ndirection BT\ndirection LR', /Ligne 4 — .*direction/u],
    ['erDiagram\n%% vide', /Ajoutez au moins une entité/u],
  ];
  for (const [invalid, error] of examples) assert.throws(() => parseMermaidEr(invalid), error);
});

test('ER bounds constrain source bytes, objects, attributes and parallel relations', () => {
  const { attributes, attributesPerEntity, entities, relations, relationsPerPair } = mermaidErLimits;
  const limit = 'erDiagram\nÉTAT\n%%';
  assert.throws(() => parseMermaidEr(limit + 'é'.repeat(32_768)), /Ligne 1 — .*64 Kio/u);
  const make = (count, item) => Array.from({ length: count }, (_value, index) => item(index)).join('\n');
  const names = make(entities, index => 'E' + index);
  assert.equal(parseMermaidEr('erDiagram\n' + names).entities.length, entities);
  assert.throws(() => parseMermaidEr('erDiagram\n' + names + '\nSURPLUS'), /80 entités/u);
  const rows = make(attributesPerEntity, index => 'uuid id' + index);
  assert.equal(parseMermaidEr('erDiagram\nR {\n' + rows + '\n}').entities[0].attributes.length, attributesPerEntity);
  assert.throws(() => parseMermaidEr('erDiagram\nR {\n' + rows + '\n uuid surplus\n}'), /16 attributs/u);
  const allRows = make(attributes / attributesPerEntity, index => 'E' + index + ' {\n' + rows + '\n}');
  assert.throws(() => parseMermaidEr('erDiagram\n' + allRows + '\nSURPLUS {\n uuid surplus\n}'), /320 par diagramme/u);
  const repeated = make(relationsPerPair, index => 'A ||--o{ B : rôle ' + index);
  assert.equal(parseMermaidEr('erDiagram\n' + repeated).relations.length, relationsPerPair);
  assert.throws(() => parseMermaidEr('erDiagram\n' + repeated + '\nB }o..|| A : inversion'), /8 relations/u);
  const pairs = make(relations + 1, index => 'A' + Math.floor(index / 20) + ' ||--|| B' + index % 20 + ' : rôle');
  assert.throws(() => parseMermaidEr('erDiagram\n' + pairs), /140 relations/u);
});
