import { shownFigure, shownTip } from '../server/drawing-looks.mjs';
import { connectionStyle } from './connection-line.ts';
import { boardDiagramLimit, isMermaidLabelCodePoint, mermaidLabelLimit, mermaidSourceLimit } from './mermaid-flowchart.ts';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

function label(text = '') {
  const characters = [...text];
  if (characters.length > mermaidLabelLimit) {
    throw new Error(t('Un libellé Mermaid ne peut pas dépasser {mermaidLabelLimit} caractères.', { mermaidLabelLimit }));
  }
  if (characters.some(character => !isMermaidLabelCodePoint(character.codePointAt(0)!))) {
    throw new Error(t('Un libellé contient un caractère non pris en charge par Mermaid.'));
  }
  // Protect literal entity text and Mermaid's intermediate entity markers as well.
  const escaped = text.replace(/["&#<>|%:\\`ﬂ¶\t\r\n]/gu, character => `#${character.codePointAt(0)};`);
  return `"${escaped}"`;
}

function node(object: BoardObject, name: string) {
  if (object.type === 'rect' || object.type === 'ellipse') {
    const shape = shownFigure(object) ?? object.shape ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
    if (shape === 'rectangle') return `${name}[${label(object.text)}]`;
    if (shape === 'rounded-rectangle') return `${name}(${label(object.text)})`;
    if (shape === 'diamond') return `${name}{${label(object.text)}}`;
    if (shape === 'ellipse') return `${name}((${label(object.text)}))`;
  }
  throw new Error(t('Sélectionnez uniquement des rectangles, rectangles arrondis, losanges, ellipses et connecteurs compatibles.'));
}

function connector(object: BoardObject, names: ReadonlyMap<string, string>) {
  const from = names.get(object.fromId ?? '');
  const to = names.get(object.toId ?? '');
  if (!from || !to) throw new Error(t('Sélectionnez aussi les deux formes reliées par chaque connecteur.'));
  const { linePattern, lineStartArrow, lineEndArrow } = connectionStyle(object);
  if (object.cardDependency || lineStartArrow !== 'none' || shownTip(object, 'end') || linePattern === 'dotted'
    || linePattern === 'dashed' && lineEndArrow === 'none') {
    throw new Error(t('Un connecteur possède un type de lien ou des flèches que cet export Mermaid ne prend pas en charge.'));
  }
  const edge = lineEndArrow === 'none' ? '---' : linePattern === 'dashed' ? '-.->' : object.strokeWidth === 4.5 ? '==>' : '-->';
  const caption = object.text ? `|${label(object.text)}|` : '';
  return `${from} ${edge}${caption} ${to}`;
}

export function boardSelectionMermaid(selection: readonly BoardObject[]) {
  if (!selection.length || selection.length > boardDiagramLimit) {
    throw new Error(t('Sélectionnez entre 1 et {boardDiagramLimit} éléments pour l’export Mermaid.', { boardDiagramLimit }));
  }
  const names = new Map<string, string>();
  const ids = new Set<string>();
  const nodes: string[] = [];
  const edges: BoardObject[] = [];
  for (const object of selection) {
    if (ids.has(object.id)) throw new Error(t('La sélection contient un objet en double.'));
    ids.add(object.id);
    if (object.type === 'connector') edges.push(object);
    else {
      const name = `N${nodes.length + 1}`;
      nodes.push(node(object, name));
      names.set(object.id, name);
    }
  }
  if (!nodes.length) throw new Error(t('Sélectionnez aussi les formes reliées par les connecteurs.'));
  const code = ['flowchart TB', ...nodes, ...edges.map(object => connector(object, names))]
    .map((statement, index) => index ? `  ${statement}` : statement).join('\n') + '\n';
  if (new TextEncoder().encode(code).byteLength > mermaidSourceLimit) {
    throw new Error(t('La sélection dépasse les 64 Kio du format d’import Mermaid.'));
  }
  return code;
}
