import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { blankBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { parseTableCsv, serializeTableText, tableToCsv } from '../../src/table.ts';

const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const useSource = specifier === './table' && context.parentURL?.endsWith('/src/board-text-csv.ts');
    return nextResolve(useSource ? './table.ts' : specifier, context);
  },
});
const { boardTextCsv, stickyNotesCsv } = await import('../../src/board-text-csv.ts');
hook.deregister();

const header = ['Identifiant', 'Type', 'Texte', 'Description', 'Lien', 'Étiquettes'];
/** Les colonnes de texte ; couleur et taille ont leur essai. */
const textColumns = csv => parseTableCsv(csv).map(row => row.slice(0, header.length));
const item = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, w: 210, h: 120, ...fields });

test('board CSV preserves item order, accents and literal spreadsheet cells without private fields', () => {
  const tagLabels = Object.freeze(['Équipe', 'À faire']);
  const objects = Object.freeze([
    item('stroke', 'pen'),
    Object.freeze(item('note', 'sticky', { text: ' =1+2, "Équipe"\nDécision', tags: tagLabels })),
    item('image', 'image', { url: 'data:image/png;base64,IMAGEPAYLOAD' }),
    item('image-with-link', 'image', { url: 'data:image/png;base64,OTHERIMAGEPAYLOAD', linkUrl: 'https://example.test/guide' }),
    item('card', 'card', { text: '', cardDescription: '@Relire à deux', cardAssigneeId: 'identity-outside-export',
      linkUrl: 'https://example.test/dossier?vue=équipe' }),
    item('tagged', 'sticky', { text: '', tags: ['Priorité'] }),
    item('legacy-link', 'text', { text: 'Libellé conservé', linkUrl: 'javascript:void(0)' }),
    item('empty', 'sticky', { text: ' \n\t ', tags: [] }),
  ]);
  const csv = boardTextCsv(objects);
  assert.ok(csv.startsWith('\uFEFF"Identifiant","Type","Texte","Description","Lien","Étiquettes","Couleur","Largeur","Hauteur"\r\n'));
  // L’export protège les formules ; relu tel quel, il rend le texte.
  assert.ok(csv.includes('"\' =1+2') && csv.includes('"\'@Relire'));
  assert.deepEqual(textColumns(csv), [
    header,
    ['note', 'Post-it', ' =1+2, "Équipe"\nDécision', '', '', 'Équipe, À faire'],
    ['image-with-link', 'Image', '', '', 'https://example.test/guide', ''],
    ['card', 'Carte', '', '@Relire à deux', 'https://example.test/dossier?vue=%C3%A9quipe', ''],
    ['tagged', 'Post-it', '', '', '', 'Priorité'],
    ['legacy-link', 'Texte', 'Libellé conservé', '', '', ''],
  ]);
  assert.ok(!/data:image|IMAGEPAYLOAD|identity-outside-export|javascript:/u.test(csv));
  assert.deepEqual(objects[1].tags, ['Équipe', 'À faire']);
});

test('board CSV projects grids, Markdown, code and charts into readable cells', () => {
  const rich = [
    item('table', 'table', { text: serializeTableText([['Mois', 'État'], ['Avant\tAprès', 'Relu\n"ici"']]) }),
    item('document', 'document', { text: encodeBoardDocument({ title: 'Réunion', blocks: [
      { id: 'internal-block-identity', kind: 'checklist', checked: true, text: 'Lire le compte rendu' },
    ] }) }),
    item('code', 'code', { text: 'const titre = "Décision";\n  afficher(titre);' }),
    item('chart', 'chart', { text: encodeBoardChart({ kind: 'bar', title: 'Durées', series: 'Attente', unit: 'j',
      rows: [{ label: 'Début', value: 0 }, { label: 'Fin', value: 2.5 }] }) }),
    item('legacy-grid', 'table', { text: 'Grille historique' }),
    item('blank-grid', 'table'),
    item('empty-grid', 'table', { text: serializeTableText([['', ' ']]) }),
    item('blank-document', 'document', { text: encodeBoardDocument({ title: '', blocks: [
      { id: 'vide', kind: 'checklist', checked: false, text: '' },
    ] }) }),
    item('empty-chart', 'chart', { text: encodeBoardChart(blankBoardChart()) }),
    item('damaged-grid', 'table', { text: 'canevif/table\nJSON incomplet' }),
  ];
  const csv = boardTextCsv(rich);
  assert.deepEqual(textColumns(csv), [
    header,
    ['table', 'Grille', 'Mois\tÉtat\n"Avant\tAprès"\t"Relu\n""ici"""', '', '', ''],
    ['document', 'Document', '# Réunion\n\n- [x] Lire le compte rendu\n', '', '', ''],
    ['code', 'Bloc de code', 'const titre = "Décision";\n  afficher(titre);', '', '', ''],
    ['chart', 'Graphique', 'Durées\nAttente (j)\nDébut\t0\nFin\t2.5', '', '', ''],
    ['legacy-grid', 'Grille', 'Grille historique', '', '', ''],
  ]);
  assert.ok(!/canevif-(?:table|document|chart)\/|internal-block-identity/u.test(csv));
  assert.equal(boardTextCsv(rich.slice(5)), tableToCsv([[...header, 'Couleur', 'Largeur', 'Hauteur']]));
});

test('sticky notes CSV exports the rendered fill and measured dimensions without attribution', () => {
  const csv = stickyNotesCsv([
    item('styled', 'sticky', { text: '=Du texte, « ici »\nDeuxième ligne', w: 80.5, h: 142, fill: '#35cf87', color: '#ffffff',
      linkUrl: 'https://example.test/guide', tags: ['+Action', 'Équipe'], lastEditor: 'attribution-hors-export' }),
    item('legacy', 'sticky', { color: '#f11234', linkUrl: 'javascript:void(0)' }),
    item('blank', 'sticky'),
    item('excluded', 'text', { text: 'Pas une note' }),
  ]);
  assert.deepEqual(parseTableCsv(csv), [
    ['Identifiant', 'Texte', 'Couleur', 'Largeur', 'Hauteur', 'Lien', 'Étiquettes'],
    ['styled', '=Du texte, « ici »\nDeuxième ligne', '#35cf87', '80.5', '142', 'https://example.test/guide', '+Action, Équipe'],
    ['legacy', '', '#f11234', '210', '120', '', ''],
    ['blank', '', '#fff1a5', '210', '120', '', ''],
  ]);
  assert.doesNotMatch(csv, /attribution-hors-export|Pas une note|javascript:/u);
});

test('board CSV gives the paper color and the size of each object, and no color where there is none', () => {
  const rows = parseTableCsv(boardTextCsv([item('note', 'sticky', { text: 'Rose', color: '#ffc0cb' }), item('words', 'text', { text: 'Libre', w: 90.5, fill: '#ffffff' })]));
  assert.deepEqual(rows.map(row => row.slice(-3)), [['Couleur', 'Largeur', 'Hauteur'], ['#ffc0cb', '210', '120'], ['', '90.5', '120']]);
});
