import assert from 'node:assert/strict';
import test from 'node:test';
import { csvCell, csvLiteral, csvOriginal } from '../../server/csv-text.mjs';
import { boardChartCsv } from '../../server/board-chart.mjs';
import { tableToCsv } from '../../src/table.ts';
import { peopleCsv } from '../../src/people/people-csv.ts';

/** Coupe une ligne comme un tableur réglé sur un autre séparateur : un guillemet n’ouvre une cellule qu’à son début. */
function cells(text, separator) {
  const found = [''];
  let quoted = false;
  let opened = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') found[found.length - 1] += character;
      else if (text[index + 1] === '"') { found[found.length - 1] += '"'; index += 1; } else quoted = false;
    } else if (character === '"' && !found.at(-1) && !opened) { quoted = true; opened = true; }
    else if (character === separator || character === '\n' || character === '\r') { found.push(''); opened = false; }
    else found[found.length - 1] += character;
  }
  return found;
}
const formula = /^[\s\u200B\uFEFF]*[=+\-@＝＋－＠]/u;

const texts = ['=1+1', ' =1+1', '\t=1', "'=1", 'a;=1+1', 'a,=1+1', 'a\t=1', 'a\n=1', 'a\r\n@b', 'a; +33', 'a;"=1', 'a;""=1', "a;'=1", '\n\n=1', 'a;＝1',
  'x;- HYPERLINK("a")', 'x,- a!B1', 'x;-1', ';;=1', 'a;\u200B=1'];

test('no cell of a Canevif CSV starts a formula, whatever separator the spreadsheet expects', () => {
  for (const text of texts) {
    for (const file of [tableToCsv([['Titre', text, 'fin']]), peopleCsv([{ name: text, email: text, role: 'viewer', type: 'member', active: true, lastEdit: null }])]) {
      for (const separator of [',', ';', '\t']) {
        for (const cell of cells(file.slice(1), separator)) assert.doesNotMatch(cell, formula, JSON.stringify({ text, separator, cell }));
      }
    }
  }
});

test('a chart follows the same rule in its headings and labels', () => {
  const chart = { kind: 'bar', title: 'Titre', series: 'x;=1+1;y', unit: 'a;=2', rows: [{ label: 'b;=3', value: 1 }, { label: 'c', value: 2 }] };
  for (const separator of [',', ';', '\t']) for (const cell of cells(boardChartCsv(chart).slice(1), separator)) assert.doesNotMatch(cell, formula, cell);
  assert.equal(csvLiteral('x;- A1'), "x;'- A1");
});

test('ordinary writing keeps its form, and a protected text comes back exact', () => {
  for (const text of ['Courses\n- lait\n- pain complet', 'l’été, à deux ; puis à trois', 'a=b, c+d', '']) assert.equal(csvLiteral(text), text);
  for (const text of [...texts, "a;'b", "a,'- lait", "'", "''=x;'=y", 'Courses\n- lait', 'a;- lait;=1']) assert.equal(csvOriginal(csvLiteral(text)), text, JSON.stringify(text));
  assert.equal(csvCell('a;="b"'), `"a;'=""b"""`);
});

test('any mix of separators, signs and apostrophes comes back exact and stays inert', () => {
  const pieces = ['=', '+', '-', '- a', '- a(', '@', "'", '"', ',', ';', '\t', '\n', '\r', ' ', 'a', '1', '\u200B'];
  let seed = 7;
  const roll = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return pieces[seed % pieces.length]; };
  for (let turn = 0; turn < 20_000; turn += 1) {
    const text = Array.from({ length: 1 + turn % 9 }, roll).join('');
    assert.equal(csvOriginal(csvLiteral(text)), text, JSON.stringify(text));
    for (const separator of [',', ';', '\t']) {
      for (const cell of cells(`"x",${csvCell(text)}`, separator).filter(cell => !/^[\s\u200B]*- a[^(]*$/u.test(cell))) assert.doesNotMatch(cell, formula, JSON.stringify({ text, separator, cell }));
    }
  }
});
