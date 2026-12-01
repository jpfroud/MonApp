import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { atomicLifecycleOperations } from '../../server/validation.mjs';

const layoutSource = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './shape-geometry' && context.parentURL === layoutSource
      ? './shape-geometry.ts' : specifier, context);
  },
});
const { boardSelectionOrgChartCsv, orgChartCsvByteLimit, orgChartFromCsv, orgChartPreviewLabels } = await import('../../src/org-chart-csv.ts');

const header = 'PersonID,SupervisorID,Name,Title\n';

test('an org chart uses native attached objects independent of CSV row order', () => {
  const csv = '\uFEFFNom;Fonction;Responsable;Identifiant\r\n'
    + '"Léa, R.";Analyste;chef;poste1\r\n"Côme ""C""";Coordination;;chef\r\nNassim;;poste1;poste2\r\n';
  let id = 0;
  const { people, objects } = orgChartFromCsv(csv, () => 'object-' + (++id));
  const [lead, analyst, report, ...links] = objects;
  assert.deepEqual(people.map(person => person.name), ['Côme "C"', 'Léa, R.', 'Nassim']);
  assert.equal(lead.text, 'Côme "C"\nCoordination');
  assert.equal(analyst.text, 'Léa, R.\nAnalyste');
  assert.ok(lead.y < analyst.y && analyst.y < report.y);
  assert.deepEqual(links.map(link => [link.type, link.fromId, link.toId]), [
    ['connector', lead.id, analyst.id], ['connector', analyst.id, report.id],
  ]);
  assert.equal(atomicLifecycleOperations(objects.map((object, index) => ({
    kind: 'create', id: 'operation-' + index, object,
  })), 'create').length, 5);
});

test('CSV layout keeps branches separate when their lines are interleaved', () => {
  const csv = header + [
    'A1,A,A1,', 'B1,B,B1,', 'A2,A,A2,', 'B2,B,B2,',
    'S1,S,S1,', 'A,R,A,', 'B,R,B,', 'R,,R,', 'S,,S,',
  ].join('\n');
  const { people, objects } = orgChartFromCsv(csv);
  const shapes = objects.filter(object => object.type === 'rect');
  const byName = new Map(shapes.map(object => [object.text, object]));
  const branchA = ['A1', 'A2'].map(name => byName.get(name));
  const branchB = ['B1', 'B2'].map(name => byName.get(name));
  assert.equal(new Set([...branchA, ...branchB].map(object => object.y)).size, 1);
  assert.ok(Math.max(...branchA.map(object => object.x + object.w)) < Math.min(...branchB.map(object => object.x)),
    'the horizontal intervals of branches A and B must be disjoint at their common level');
  assert.deepEqual(people.map(person => person.id), ['R', 'A', 'A1', 'A2', 'B', 'B1', 'B2', 'S', 'S1']);
  const namesById = new Map(shapes.map(object => [object.id, object.text]));
  const links = objects.filter(object => object.type === 'connector');
  assert.deepEqual(links.map(link => [namesById.get(link.fromId), namesById.get(link.toId)]), [
    ['R', 'A'], ['A', 'A1'], ['A', 'A2'], ['R', 'B'], ['B', 'B1'], ['B', 'B2'], ['S', 'S1'],
  ]);
});

test('preview labels distinguish homonyms and leave native shape text unchanged', () => {
  const { people, objects } = orgChartFromCsv(header + 'a,,Alex,\nb,a,Alex,\nc,b,Lina,');
  const labels = orgChartPreviewLabels(people);
  assert.deepEqual(people.map(person => [labels.get(person.id), labels.get(person.managerId)]), [
    ['Alex (a)', undefined], ['Alex (b)', 'Alex (a)'], ['Lina', 'Alex (b)'],
  ]);
  assert.deepEqual(objects.filter(object => object.type === 'rect').map(object => object.text), ['Alex', 'Alex', 'Lina']);
});

test('the 100-person bound keeps the native batch valid', () => {
  const rows = Array.from({ length: 100 }, (_, index) =>
    'p' + index + ',' + (index ? 'p' + (index - 1) : '') + ',Personne ' + index + ',');
  const { objects } = orgChartFromCsv(header + rows.join('\n'));
  assert.equal(objects.length, 199);
  assert.throws(() => orgChartFromCsv(header + [...rows, 'p100,p99,Personne 100,'].join('\n')), /100 personnes/u);
  assert.equal(orgChartFromCsv('Work Email,Manager Email Address,Name,Job title\nlina@example.test,,Lina,').objects.length, 1);
});

test('native org chart CSV keeps local IDs and preserves labels and hierarchy on reimport', () => {
  const csv = header + 'a,,Camille,Direction\nb,a,Camille,Support\nc,b,Noémie,"Équipe ""Sud"", France"';
  let id = 0;
  const source = orgChartFromCsv(csv, () => 'local-' + (++id)).objects;
  const decorated = source.map(object => object.type === 'rect'
    ? { ...object, linkUrl: 'https://excluded.example.test/', fill: '#112233' } : object);
  const output = boardSelectionOrgChartCsv([...decorated].reverse());
  assert.equal(output, boardSelectionOrgChartCsv(decorated));
  assert.match(output, /^\uFEFF"PersonID","SupervisorID","Name","Title"\r\n/u);
  assert.doesNotMatch(output, /local-[45]|excluded\.example\.test|112233/u);
  const imported = orgChartFromCsv(output, () => 'new-' + (++id));
  assert.deepEqual(imported.people, [
    { id: 'local-1', managerId: '', name: 'Camille', title: 'Direction' },
    { id: 'local-2', managerId: 'local-1', name: 'Camille', title: 'Support' },
    { id: 'local-3', managerId: 'local-2', name: 'Noémie', title: 'Équipe "Sud", France' },
  ]);
  const [manager, intermediary, report, ...links] = imported.objects;
  assert.ok(imported.objects.every(object => object.id.startsWith('new-')));
  assert.deepEqual(links.map(link => [link.fromId, link.toId]), [[manager.id, intermediary.id], [intermediary.id, report.id]]);
  assert.equal(report.text, 'Noémie\nÉquipe "Sud", France');
});

test('native org chart export refuses ambiguous, incomplete and unsafe selections', () => {
  const box = (id, text) => ({ id, type: 'rect', text, x: 0, y: 0, w: 100, h: 60 });
  const edge = (id, fromId, toId) => ({ id, type: 'connector', fromId, toId, x: 0, y: 0, w: 100, h: 40 });
  const first = box('a', 'Alix');
  const second = box('b', 'Noa');
  const link = edge('ab', 'a', 'b');
  const invalidCases = [
    [[first, link], /deux rectangles/u],
    [[first, first], /en double/u],
    [[first, second, link, edge('duplicate', 'a', 'b')], /seul lien/u],
    [[first, second, box('c', 'Léa'), link, edge('cb', 'c', 'b')], /seul lien/u],
    [[first, second, link, edge('ba', 'b', 'a')], /cycle/u],
    [[first, edge('aa', 'a', 'a')], /cycle/u],
    [[first, second, { ...link, text: 'Mentorat' }], /sans libellé/u],
    [[first, second, { ...link, linePattern: 'dashed' }], /trait continu/u],
    [[first, second, { ...link, lineStartArrow: 'arrow' }], /orientés/u],
    [[{ ...first, mindMapParentId: null }], /rectangles/u],
    [[box('a', 'Alix\nPilotage\nNote')], /seconde/u],
    [[box('a', 'Alix\n')], /seconde/u],
    [[box('a', 'Alix\n+Equipe')], /formule de tableur/u],
    [[box('a', '＝Nom')], /formule de tableur/u],
    [Array.from({ length: 101 }, (_, index) => box('a-' + index, 'Alix')), /100 personnes/u],
    [Array.from({ length: 100 }, (_, index) => box('a-' + 'x'.repeat(110) + '-' + index, '界'.repeat(100) + '\n' + '語'.repeat(100))), /64 Kio/u],
  ];
  for (const [selection, message] of invalidCases) assert.throws(() => boardSelectionOrgChartCsv(selection), message);
});

test('org chart validation rejects malformed, oversize and inconsistent hierarchies', () => {
  const invalidCases = [
    [header + 'a,,A,\na,,A bis,', /unique/u],
    [header + 'a,b,A,', /responsable indiqué/u],
    [header + 'a,a,A,', /cycle/u],
    [header + 'a,b,A,\nb,c,B,\nc,a,C,', /cycle/u],
    [header + 'a,,A', /mêmes colonnes/u],
    [header + 'a,,"A,', /guillemets/u],
    ['PersonID,Work Email,SupervisorID,Name\na,a@example.test,,A', /en-têtes/u],
    ['PersonID,SupervisorID,Name,Hiring\na,,A,Yes', /en-têtes/u],
    [header + 'a b,,A,', /identifiants sans espaces/u],
    [header + 'a,,"A\nB",', /sur une ligne/u],
    [header + 'a,,A,' + 'x'.repeat(101), /100 caractères/u],
    [header + 'a,,A,' + 'é'.repeat(orgChartCsvByteLimit / 2), /64 Kio/u],
  ];
  for (const [csv, message] of invalidCases) assert.throws(() => orgChartFromCsv(csv), message);
});
