import assert from 'node:assert/strict';
import { test } from 'node:test';
import { operationInput } from '../../server/validation.mjs';
import { csvFileByteLimit, parseTableCsv, parseTableText, tableFromCsv, tableToCsv, tableViewRowIndices } from '../../src/table.ts';

test('table sorting compares large and fractional cell numbers exactly and keeps equal rows stable', () => {
  const rows = ['Montant', '9007199254740993', '9007199254740992', '-9007199254740992', '-9007199254740993',
    '0,1000', '.10000000000000000000000001', '0.1', `1${'0'.repeat(400)}`, '-0', 'Témoin'].map(value => [value]);
  const view = { query: '', filterColumn: null, sortColumn: 0 };
  assert.deepEqual(tableViewRowIndices(rows, { ...view, sortDirection: 'asc' }), [0, 4, 3, 9, 5, 7, 6, 2, 1, 8, 10]);
  assert.deepEqual(tableViewRowIndices(rows, { ...view, sortDirection: 'desc' }), [0, 10, 8, 1, 2, 6, 5, 7, 9, 3, 4]);
});

test('CSV preserves escaped quotes, quoted newlines, whitespace and empty cells', () => {
  const csv = '\uFEFF"Nom";"Remarque";"Valeur"\r\n"Paris, centre";"Il a dit ""oui""\r\npuis est parti.";12,50\r\n  Lyon  ;\r';
  assert.deepEqual(parseTableCsv(csv), [
    ['Nom', 'Remarque', 'Valeur'],
    ['Paris, centre', 'Il a dit "oui"\r\npuis est parti.', '12,50'],
    ['  Lyon  ', '', ''],
  ]);
  assert.deepEqual(parseTableCsv('a\tb\n\nc\t'), [['a', 'b'], ['', ''], ['c', '']]);
  assert.deepEqual(parseTableCsv('"\uFEFFCellule"\r\n'), [['\uFEFFCellule']]);
});

test('CSV stays literal on import and keeps formula defenses on export', () => {
  const columns = ['Texte', 'Valeur'];
  const original = [columns, ['  =1+2', '\t@A1'], ['Avec une virgule, et un "mot"', 'Texte']];
  const input = '\uFEFF"Texte","Valeur"\r\n"  =1+2","\t@A1"\r\n"Avec une virgule, et un ""mot""","Texte"\r\n';
  assert.deepEqual(parseTableCsv(input), original);
  const exported = tableToCsv(parseTableCsv(input));
  assert.equal(exported, '\uFEFF"Texte","Valeur"\r\n"\'  =1+2","\'\t\'@A1"\r\n"Avec une virgule, et un ""mot""","Texte"\r\n');
  // Relu tel quel, l’export de Canevif rend le texte d’origine ; retouché ailleurs, il garde ses apostrophes.
  assert.deepEqual(parseTableCsv(exported), original);
  assert.deepEqual(parseTableCsv(exported.replaceAll('\r\n', '\n')), [columns, ["'  =1+2", "'\t'@A1"], original[2]]);
  assert.deepEqual(parseTableCsv("Texte,Valeur\r\n'=1+2,5\r\n"), [columns, ["'=1+2", '5']]);
  assert.deepEqual(parseTableCsv(tableToCsv([['Note'], ["l'été"], ["'cité'"], ['-5 %'], ['+33 1'], ["'=x"], ["''=x"]])), [['Note'], ["l'été"], ["'cité'"], ['-5 %'], ['+33 1'], ["'=x"], ["''=x"]]);
});

test('CSV rejects malformed quoting and the same limits as the grid', () => {
  for (const invalid of ['a,"fermeture manquante', 'a,b"c', '"a"suite,"b"']) {
    assert.throws(() => parseTableCsv(invalid), /guillemets du CSV/);
  }
  assert.throws(() => parseTableCsv('\uFEFF'), /vide/);
  assert.throws(() => parseTableCsv(Array(101).fill('x').join('\n')), /100 lignes/);
  assert.throws(() => parseTableCsv(Array(27).fill('x').join(',')), /26 colonnes/);
  assert.throws(() => parseTableCsv('x'.repeat(1025)), /1024 caractères/);
  assert.throws(() => parseTableCsv(Array(63).fill('x'.repeat(1024)).join('\n')), /texte total/);
});

test('a UTF-8 CSV file becomes one editable, centered grid', async () => {
  const file = new File(['\uFEFFPrénom,Équipe\r\nAna,Développement\r\n'], 'contacts.csv', { type: 'text/csv' });
  const boardObject = await tableFromCsv(file, { x: 320, y: 200 });
  assert.match(boardObject.id, /^[\da-f-]{36}$/i);
  assert.equal(boardObject.type, 'table');
  assert.equal(boardObject.x + boardObject.w / 2, 320);
  assert.equal(boardObject.y + boardObject.h / 2, 200);
  assert.deepEqual(parseTableText(boardObject.text), [['Prénom', 'Équipe'], ['Ana', 'Développement']]);
  const validated = operationInput({ id: 'csv-import', kind: 'create', object: boardObject });
  assert.deepEqual(validated.object, boardObject);
  await assert.rejects(tableFromCsv(new File([new Uint8Array([0xc3, 0xa9, 0xc3, 0x28])], 'invalid.csv'), { x: 0, y: 0 }), /UTF-8/);
  await assert.rejects(tableFromCsv(new File([new Uint8Array(csvFileByteLimit + 1)], 'too-large.csv'), { x: 0, y: 0 }), /256 Kio/);
});

test('la ligne « sep=; » d’Excel annonce le séparateur sans devenir une donnée', () => {
  assert.deepEqual(parseTableCsv('\uFEFFsep=;\r\nNom;Prix\r\nPain, beurre;1,20\r\n'), [['Nom', 'Prix'], ['Pain, beurre', '1,20']]);
  assert.deepEqual(parseTableCsv('"sep=|"\nNom|Prix\nPain|2'), [['Nom', 'Prix'], ['Pain', '2']]);
  assert.deepEqual(parseTableCsv('sep=;\nseul'), [['seul']]);
  assert.throws(() => parseTableCsv('sep=;\r\n'), /vide/);
  assert.deepEqual(parseTableCsv('sep=long;b\nc;d'), [['sep=long', 'b'], ['c', 'd']]);
});

test('un point-virgule l’emporte sur la virgule d’un nombre ou d’un nom', () => {
  assert.deepEqual(parseTableCsv('Paris;2,5\nLyon;3,1\nNice;4,7'), [['Paris', '2,5'], ['Lyon', '3,1'], ['Nice', '4,7']]);
  assert.deepEqual(parseTableCsv('Nom, prénom;Montant\nDupont, Jean;12'), [['Nom, prénom', 'Montant'], ['Dupont, Jean', '12']]);
  assert.deepEqual(parseTableCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  // Sans ligne de titres, un point-virgule par ligne ne l’emporte pas sur de vraies virgules de séparation.
  assert.deepEqual(parseTableCsv('1,Ana,rouge;bleu\n2,Bob,vert;noir'), [['1', 'Ana', 'rouge;bleu'], ['2', 'Bob', 'vert;noir']]);
});

test('an imported table is born tall enough for its longest cell', async () => {
  const words = 'Préparer la grande salle du rez-de-chaussée '.repeat(6).trim();
  const read = async text => tableFromCsv(new File([`Tâche,Qui\n${text},Lou\n`], 'suivi.csv'), { x: 320, y: 200 });
  const short = await read('Accueil'), long = await read(words);
  assert.equal(short.h, 185);
  assert.ok(long.h > short.h);
  assert.equal(long.y + long.h / 2, 200);
});
