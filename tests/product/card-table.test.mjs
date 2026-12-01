import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const useSource = ['./card-fields', './table'].includes(specifier) && context.parentURL?.endsWith('/src/card-table.ts');
    return nextResolve(useSource ? `${specifier}.ts` : specifier, context);
  },
});
const { projectCardTable, cardTableCsv, cardTablePage, cardTableTitle } = await import('../../src/card-table.ts');
hook.deregister();

const card = (id, values = {}) => ({ id, type: 'card', x: 0, y: 0, w: 228, h: 125, ...values });
const defaultOptions = { query: '', status: '', groupBy: 'none', sort: 'title', direction: 'asc' };
const view = (objects, options) => projectCardTable(objects, { ...defaultOptions, ...options });
const ids = cards => cards.map(({ id }) => id);

test('table filters accents, titles and descriptions while keeping legacy cards and canvas data intact', () => {
  const legacy = Object.freeze(card('legacy', { text: 'Équipe de recette' }));
  const described = Object.freeze(card('described', { cardStatus: 'doing', cardDescription: 'Équipe de correction', cardEstimate: 0 }));
  const done = Object.freeze(card('done', { cardStatus: 'done', text: 'ÉQUIPE terminée' }));
  const sticky = Object.freeze({ ...card('sticky', { text: 'Équipe' }), type: 'sticky' });
  const originals = Object.freeze([sticky, legacy, described, done]);

  assert.deepEqual(ids(view(originals, { query: '  equipe ' }).cards), ['legacy', 'done', 'described']);
  assert.deepEqual(view(originals, { query: 'CORRECTION', status: 'doing' }).cards, [described]);
  assert.deepEqual(view(originals, { query: 'équipe', status: 'todo' }).cards, [legacy]);
  assert.strictEqual(view(originals).cards[0], legacy);
  assert.equal(cardTableTitle(described), 'Carte sans titre');
  assert.deepEqual(ids(originals), ['sticky', 'legacy', 'described', 'done']);
  assert.equal(Object.hasOwn(legacy, 'cardStatus'), false);
});

test('sort keys compare titles, planning values and missing fields with stable id ties', () => {
  const records = [
    card('z', { text: 'Phase 10', cardEstimate: 4, cardStatus: 'done', cardDueDate: '2026-10-01' }),
    card('a', { text: 'Phase 2', cardEstimate: 0, cardStatus: 'doing', cardStartDate: '2026-05-09' }),
    card('m', { text: 'Phase 2', cardEstimate: 4, cardStartDate: '2026-09-01', cardDueDate: '2026-09-02' }),
    card('unplanned', { cardEstimate: null }),
  ];
  assert.deepEqual(ids(view(records).cards), ['a', 'm', 'z', 'unplanned']);
  assert.deepEqual(ids(view(records, { direction: 'desc' }).cards), ['z', 'a', 'm', 'unplanned']);
  assert.deepEqual(ids(view(records, { sort: 'estimate' }).cards), ['a', 'm', 'z', 'unplanned']);
  assert.deepEqual(ids(view(records, { sort: 'estimate', direction: 'desc' }).cards), ['m', 'z', 'a', 'unplanned']);
  assert.deepEqual(ids(view(records, { sort: 'status' }).cards), ['m', 'unplanned', 'a', 'z']);
  assert.deepEqual(ids(view(records, { sort: 'start-date' }).cards), ['a', 'm', 'unplanned', 'z']);
  assert.deepEqual(ids(view(records, { sort: 'due-date', direction: 'desc' }).cards), ['z', 'm', 'a', 'unplanned']);
  assert.equal(records[0].cardDueDate, '2026-10-01');
});

test('aggregates use filtered cards and distinguish missing estimates from zero', () => {
  const records = [
    card('0', { text: 'Projet A', cardEstimate: 0, cardPriority: 'low' }),
    card('1', { text: 'Projet B', cardEstimate: 2, cardPriority: 'high' }),
    card('2', { text: 'Projet C', cardEstimate: 3, cardPriority: 'high' }),
    card('3', { text: 'Projet D', cardEstimate: 7, cardStatus: 'done' }),
    card('4', { text: 'Projet E', cardEstimate: null, cardStatus: 'done' }),
    card('5', { text: 'Exclue', cardEstimate: 99 }),
  ];
  const grouped = view(records, { query: 'Projet', groupBy: 'priority' });
  assert.deepEqual(grouped.stats, { count: 5, estimated: 4, sum: 12, mean: 3, minimum: 0, maximum: 7, median: 2.5 });
  assert.deepEqual(grouped.groups.map(({ key, label }) => [key, label]), [['low', 'Faible'], ['normal', 'Normale'], ['high', 'Haute']]);
  assert.deepEqual(ids(grouped.cards), ['0', '3', '4', '1', '2']);
  assert.deepEqual(grouped.groups[0].stats, { count: 1, estimated: 1, sum: 0, mean: 0, minimum: 0, maximum: 0, median: 0 });
  assert.deepEqual(view(records.slice(0, 3)).stats, { count: 3, estimated: 3, sum: 5, mean: 5 / 3, minimum: 0, maximum: 3, median: 2 });
  assert.deepEqual(view([records[4]]).stats, { count: 1, estimated: 0, sum: 0, mean: null, minimum: null, maximum: null, median: null });
  assert.deepEqual(view(records, { groupBy: 'status', query: 'Projet' }).groups.map(group => group.key), ['todo', 'done']);
});

test('pagination fits 24 cards across groups and retains each full group summary', () => {
  const records = Array.from({ length: 53 }, (_, index) => card(String(index).padStart(2, '0'), {
    text: 'Titre identique', cardStatus: index >= 15 ? 'doing' : 'todo', cardEstimate: 1,
  }));
  const projection = view(records, { groupBy: 'status' });
  const page = cardTablePage(projection, 1);
  assert.equal(page.pageCount, 3);
  assert.deepEqual(page.groups.map(group => [group.key, group.cards.length, group.stats.sum]), [['todo', 15, 15], ['doing', 9, 38]]);
  assert.deepEqual(ids(cardTablePage(projection, 2).groups[0].cards), ids(projection.cards.slice(24, 48)));
  assert.deepEqual(ids(cardTablePage(projection, 100).groups[0].cards), ids(projection.cards.slice(48)));
  assert.equal(cardTablePage(projection, Number.NaN).page, 1);
  assert.deepEqual(cardTablePage(view([]), 3), { page: 1, pageCount: 1, groups: [] });
});

test('CSV exports filtered display order rather than the current page, and treats formulas as literals', () => {
  const assigned = card('private-system-id', {
    text: '  =CALCUL()', cardDescription: '\t"Formule", à vérifier\nSuite', cardEstimate: 0, cardStatus: 'doing',
    cardDueDate: '2026-11-30', cardAssigneeId: 'private-assignee-id',
  });
  const first = card('first-object', { text: 'Plan appliqué', cardDescription: '\u200B＠FORMULE', cardEstimate: null });
  const all = [assigned, first, ...Array.from({ length: 25 }, (_, i) => card(`another-${i}`, { text: `Travail ${i}`, cardStatus: 'done' })),
    card('excluded', { text: 'Autre' })];
  const filtered = view(all.filter(object => object.id !== 'excluded'), { groupBy: 'status' });
  const csv = cardTableCsv(filtered);
  assert.ok(csv.startsWith('\uFEFF"Titre","Description","État","Priorité","Début","Échéance","Estimation"\r\n'));
  const première = `"Plan appliqué","'\u200B＠FORMULE","À faire","Normale","","",""\r\n`;
  const seconde = `"'  =CALCUL()","'\t""Formule"", à vérifier\nSuite","En cours","Normale","","2026-11-30","0"\r\n`;
  assert.ok(csv.includes(première + seconde));
  assert.ok(csv.includes('"Travail 24"'));
  assert.doesNotMatch(csv, /Autre|private-|first-object|another-/u);
  assert.equal(csv.slice(1).includes('\uFEFF'), false);
  assert.equal(cardTablePage(filtered, 1).groups.reduce((sum, group) => sum + group.cards.length, 0), 24);
});

test('CSV rejects oversized output based on encoded bytes', () => {
  const title = '界'.repeat(8192);
  const many = Array.from({ length: 350 }, (_, index) => card(String(index), { text: title }));
  assert.throws(() => cardTableCsv(view(many, { sort: 'status' })), /8 Mio/u);
});
