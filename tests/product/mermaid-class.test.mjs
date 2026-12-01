import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { connectionGeometry } from '../../src/connection-line.ts';
import { isMermaidClass, mermaidClassLimits, parseMermaidClass } from '../../src/mermaid-class.ts';

const layout = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './shape-geometry' && context.parentURL === layout ? specifier + '.ts' : specifier, context);
  },
});
const { mermaidClassObjects } = await import(layout);
hook.deregister();

const source = [
  '\uFEFF%% Service comptable',
  'classDiagram %% classes',
  'direction LR',
  'Compte <|.. Épargne : confirme',
  'Compte "1" *-- "0..*" Épargne : contient',
  'Compte o--> Journal : publie',
  'Journal <.. Compte : suit',
  'Compte--orange',
  'class Compte["Compte %% client"] {',
  '  -Money solde',
  '  +debit(montant) Résultat %% commentaire',
  '}',
  'Épargne : +calculer(taux)*',
  'class Service-bancaire {}',
].join('\r\n');

test('classDiagram keeps Unicode classes, literal members, multiplicities and each relation end', () => {
  assert.equal(isMermaidClass(source), true);
  assert.equal(isMermaidClass('flowchart LR\nA --> classDiagram'), false);
  assert.equal(isMermaidClass('classDiagram LR'), true);
  const { direction, classes, relations } = parseMermaidClass(source);
  assert.equal(direction, 'LR');
  assert.deepEqual(classes, [
    { id: 'Compte', label: 'Compte %% client', members: ['-Money solde', '+debit(montant) Résultat'] },
    { id: 'Épargne', label: 'Épargne', members: ['+calculer(taux)*'] },
    { id: 'Journal', label: 'Journal', members: [] },
    { id: 'orange', label: 'orange', members: [] },
    { id: 'Service-bancaire', label: 'Service-bancaire', members: [] },
  ]);
  assert.deepEqual(relations, [
    { from: 'Compte', to: 'Épargne', fromEnd: 'triangle', dashed: true, role: 'confirme' },
    { from: 'Compte', to: 'Épargne', fromEnd: 'composition', dashed: false, fromMultiplicity: '1', toMultiplicity: '0..*', role: 'contient' },
    { from: 'Compte', to: 'Journal', fromEnd: 'aggregation', toEnd: 'arrow', dashed: false, role: 'publie' },
    { from: 'Journal', to: 'Compte', fromEnd: 'arrow', dashed: true, role: 'suit' },
    { from: 'Compte', to: 'orange', dashed: false },
  ]);
  assert.equal(parseMermaidClass('classDiagram\nA --o B').relations[0].toEnd, 'aggregation');
});

test('native class cards keep editability, attached connectors and an explicit distinction between relation types', () => {
  const diagram = parseMermaidClass(source + '\nJournal --> Journal : synchronise\nCompte <|-- orange');
  const scene = mermaidClassObjects(diagram).map(boardObjectInput);
  const [account, savings] = scene;
  const [realization, composition, aggregation, dependency, plain, loop, inheritance] = scene.slice(diagram.classes.length);
  assert.equal(account.text, 'C1 · Compte %% client\n-Money solde\n+debit(montant) Résultat');
  assert.equal(account.textAlign, 'left');
  assert.deepEqual([realization.fromId, realization.toId, realization.lineStartArrow, realization.lineEndArrow],
    [account.id, savings.id, 'arrow', 'none']);
  assert.equal(realization.linePattern, 'dashed');
  assert.equal(realization.text, 'C1 Réalisation ↔ C2 · confirme');
  assert.equal(composition.text, 'C1 1 Composition ↔ C2 0..* · contient');
  assert.equal(composition.linePattern, 'solid');
  assert.equal(aggregation.text, 'C1 Agrégation ↔ C3 Association · publie');
  assert.equal(dependency.text, 'C3 Dépendance ↔ C1 · suit');
  assert.equal(plain.lineStartArrow, 'none');
  assert.equal(plain.lineEndArrow, 'none');
  assert.equal(loop.fromId, loop.toId);
  assert.equal(inheritance.text, 'C1 Héritage ↔ C4');
  const index = new Map(scene.map(object => [object.id, object]));
  const first = connectionGeometry(realization, index);
  const second = connectionGeometry(composition, index);
  assert.notDeepEqual(first.path, second.path);
  assert.ok(connectionGeometry(loop, index).loopRight);
});

test('classDiagram rejects unsupported instructions, incomplete input and excess before import', () => {
  const parse = lines => parseMermaidClass(['classDiagram', ...lines].join('\n'));
  assert.throws(() => parse(['class A', 'click A href "https://example.test/"']), /Ligne 3 — Indiquez une classe/u);
  assert.throws(() => parse(['class A %%{config}%%']), /directives Mermaid/u);
  assert.throws(() => parse(['class A {', ' x']), /Ligne 2 — Fermez/u);
  assert.throws(() => parse(['A "plusieurs" *-- B']), /multiplicité numérique/u);
  assert.throws(() => parse(['class A["Titre"]', 'class A["Autre"]']), /autre titre/u);
  assert.throws(() => parse(['class A', 'A : \u0001']), /caractères valides/u);
  assert.throws(() => parse(['direction LR', 'direction RL', 'class A']), /une seule direction/u);
  assert.throws(() => parse(['class A {', ...Array(mermaidClassLimits.membersPerClass + 1).fill('+m()'), '}']), /membres par classe/u);
  assert.throws(() => parse(Array(mermaidClassLimits.relationsPerPair + 1).fill('A <-- B')), /relations entre les mêmes classes/u);
  assert.throws(() => parse(Array.from({ length: mermaidClassLimits.classes + 1 }, (_, index) => 'class C' + index)), /dépasse 80 classes/u);
  assert.throws(() => parse(['%%' + 'é'.repeat(32768), 'class A']), /64 Kio/u);
});
