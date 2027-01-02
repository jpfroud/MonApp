#!/usr/bin/env node
/**
 * Convertit un PDF de tableau en scène Canevif, sans navigateur ni réseau, pour comparer un export à son résultat.
 *   node scripts/agent/mural-pdf.mjs <fichier.pdf> [--sortie <scène.json>] [--squelette]
 * Sans option, n’affiche que des comptes : ni texte, ni couleur, ni nom. `--squelette` ajoute une ligne par objet : type, place, taille, longueur
 * du texte, nombre de lignes et de tailles, parent. `--sortie` écrit la scène entière, à importer par « Tableau Canevif (JSON) » : elle est aussi confidentielle que le
 * PDF, à garder hors du dépôt. Les images et dessins non reconnus y sont des cadres vides : seul le navigateur sait les dessiner.
 */
import { randomUUID } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { knownMaker, pageDiagnostic } from '../../src/mural-pdf/diagnostic.ts';
import { readMarks } from '../../src/mural-pdf/marks.ts';
import { rebuild } from '../../src/mural-pdf/rebuild.ts';
import { sceneOf, sceneProblem } from '../../src/mural-pdf/scene.ts';

const { values, positionals: [file] } = parseArgs({ allowPositionals: true, options: { sortie: { type: 'string' }, squelette: { type: 'boolean' } } });
if (!file) { console.error('Usage : node scripts/agent/mural-pdf.mjs <fichier.pdf> [--sortie <scène.json>] [--squelette]'); process.exit(1); }
const started = performance.now();
const loading = getDocument({ data: new Uint8Array(readFileSync(file)), fontExtraProperties: true, verbosity: 0 }), pdf = await loading.promise;
const { info } = await pdf.getMetadata(), layers = await pdf.getOptionalContentConfig(), pages = [], details = [];
for (let number = 1; number <= Math.min(30, pdf.numPages); number += 1) {
  const page = await pdf.getPage(number), { width, height, transform } = page.getViewport({ scale: 1 }), list = await page.getOperatorList(), fonts = new Map();
  const marks = readMarks(list, { width, height, transform, visible: layer => layers.isVisible(layer),
    font: name => { if (page.commonObjs.has(name)) fonts.set(name, page.commonObjs.get(name)); return fonts.get(name); } });
  const { objects, formats, leftovers, counts, unwrapped, baselines } = rebuild(marks, { id: () => randomUUID(), links: [], blocks: knownMaker(info?.Producer, info?.Creator).includes('PDFKit') });
  details.push(pageDiagnostic(list, marks, fonts, leftovers, counts));
  const frames = leftovers.map(({ box: { x0, y0, x1, y1 }, op }) => ({ id: randomUUID(), op, type: 'rect', shape: 'rectangle', x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), fill: '#f1f3f5', stroke: '#868e96', strokeWidth: 1, text: '' }));
  pages.push({ width, height, objects: [...objects, ...frames].sort((a, b) => a.op - b.op), formats, counts, unwrapped, baselines, pictureBytes: 0, missing: 0 });
}
const { objects, textFormats } = sceneOf(pages, number => `Page ${number}`);
let refused = 0;
for (const object of objects) try { boardObjectInput(object); } catch { refused += 1; }
console.log(JSON.stringify({ madeBy: knownMaker(info?.Producer, info?.Creator), pages: pdf.numPages, objects: objects.length, refusedByServer: refused, problem: sceneProblem(objects, textFormats),
  milliseconds: Math.round(performance.now() - started), details }, null, 1));
if (values.squelette) {
  const rank = new Map(objects.map(({ id }, index) => [id, index]));
  for (const [index, { type, shape, x, y, w, h, text = '', fontSize, textAlign, rotation, strokeWidth, frameParentId, lineRoute, lineEndArrow }] of objects.entries()) {
    console.log([index, type, shape ?? lineRoute ?? '-', [x, y, w, h].map(Math.round).join(','), `texte ${text.length}/${text ? text.split('\n').length : 0}`, fontSize ?? '-', textAlign ?? '-', `trait ${strokeWidth ?? '-'}`,
      rotation ? `angle ${Math.round(rotation)}` : '', lineEndArrow === 'arrow' ? 'flèche' : '', frameParentId ? `dans ${rank.get(frameParentId)}` : ''].filter(Boolean).join(' '));
  }
}
if (values.sortie) { writeFileSync(values.sortie, JSON.stringify({ format: 'canevif-board', version: 2, name: 'PDF', scene: { objects, textFormats } }), { mode: 0o600 }); chmodSync(values.sortie, 0o600); }
await loading.destroy();
