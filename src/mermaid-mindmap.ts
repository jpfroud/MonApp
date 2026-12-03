import { boardDiagramLimit, isMermaidLabelCodePoint, mermaidLabelLimit, mermaidSourceLimit } from './mermaid-flowchart.ts';
import { mermaidNodeDimensions } from './mermaid-layout.ts';
import { createMindMapNode } from './mind-map.ts';

const forms = [
  { open: '((', close: '))', shape: 'ellipse' },
  { open: '[', close: ']', shape: 'rect' },
  { open: '(', close: ')', shape: 'rounded' },
] as const;
const boardShapes = { rect: 'rectangle', rounded: 'rounded-rectangle', ellipse: 'ellipse' } as const;
const depthLimit = 12;
const shapeStart = /^([\p{L}\p{N}_][\p{L}\p{N}\p{M}_.-]*)([\[(){].*)$/u;
const unsupported = /^(?:---(?:\s|$)|%%\{|::|```|(?:click|style|classDef|class|linkStyle)\s)/u;

type Shape = typeof forms[number]['shape'];
interface MindmapNode {
  label: string;
  shape: Shape;
  parent: number | null;
  depth: number;
}

function rows(source: string) {
  return source.replace(/^\uFEFF/u, '').split(/\r\n?|\n/u);
}

function isComment(line: string) {
  return line.startsWith('%%') && !line.startsWith('%%{');
}

export function isMermaidMindmap(source: string) {
  for (const raw of rows(source.slice(0, mermaidSourceLimit + 1))) {
    const text = raw.trim();
    if (text && !isComment(text)) return /^mindmap(?:\s|$)/u.test(text);
  }
  return false;
}

function fail(line: number, message: string): never {
  throw new Error(`Ligne ${line} — ${message}`);
}

function readLabel(text: string, line: number) {
  const label = text.trim();
  const points = [...label];
  if (!points.length) fail(line, 'Le libellé du nœud est vide.');
  if (points.length > mermaidLabelLimit) fail(line, `Un libellé ne peut pas dépasser ${mermaidLabelLimit} caractères.`);
  if (/[<>`]|\[[^\[\]]+\]\(/u.test(label) || points.some(point => !isMermaidLabelCodePoint(point.codePointAt(0)!))) {
    fail(line, 'Utilisez un libellé en texte simple.');
  }
  return label;
}

function readNode(text: string, line: number): { label: string; shape: Shape; id?: string } {
  const shaped = shapeStart.exec(text);
  if (!shaped) return { label: readLabel(text, line), shape: 'rounded' };
  const [, id, definition] = shaped;
  const form = forms.find(form => definition.startsWith(form.open));
  if (!form || !definition.endsWith(form.close)) fail(line, 'Cette forme de carte mentale est inconnue ou incomplète.');
  const content = definition.slice(form.open.length, -form.close.length).trim();
  const quoted = /^"((?:[^"\\]|\\["\\])*)"$/u.exec(content);
  if (!quoted && /[()[\]{}"]/u.test(content)) fail(line, 'Placez les délimiteurs du libellé entre guillemets.');
  const label = quoted ? quoted[1].replace(/\\(["\\])/gu, '$1') : content;
  return { id, label: readLabel(label, line), shape: form.shape };
}

export function parseMermaidMindmap(source: string): { nodes: MindmapNode[] } {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    throw new Error('La source Mermaid dépasse 64 Kio.');
  }
  const nodes: MindmapNode[] = [];
  const explicitIds = new Set<string>();
  const ancestors: { indent: number; index: number }[] = [];
  let header = 0;
  for (const [index, raw] of rows(source).entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (!text || isComment(text)) continue;
    if (unsupported.test(text)) fail(line, 'Cette instruction Mermaid est indisponible dans cet import.');
    const spaces = /^ */u.exec(raw)![0].length;
    if (/^[\p{White_Space}\uFEFF]/u.test(raw.slice(spaces))) fail(line, 'Utilisez uniquement des espaces pour l’indentation.');
    if (!header) {
      if (text !== 'mindmap') fail(line, 'Indiquez mindmap sur une ligne.');
      header = line;
      continue;
    }

    while (ancestors.length && ancestors.at(-1)!.indent >= spaces) ancestors.pop();
    const depth = ancestors.length;
    if (!depth && nodes.length) fail(line, 'Une carte mentale doit contenir une seule racine.');
    if (depth > depthLimit) fail(line, `La carte mentale dépasse ${depthLimit} niveaux sous la racine.`);
    if (nodes.length === boardDiagramLimit) fail(line, `La carte mentale dépasse ${boardDiagramLimit} nœuds.`);
    const { id, label, shape } = readNode(text, line);
    if (id !== undefined) {
      if (explicitIds.has(id)) fail(line, 'Cet identifiant a déjà été utilisé dans la carte mentale.');
      explicitIds.add(id);
    }
    const parent = ancestors.at(-1)?.index ?? null;
    ancestors.push({ indent: spaces, index: nodes.length });
    nodes.push({ label, shape, parent, depth });
  }
  if (!nodes.length) fail(header || 1, 'Une carte mentale doit contenir une racine.');
  return { nodes };
}

export function mermaidMindmapObjects({ nodes }: ReturnType<typeof parseMermaidMindmap>) {
  const margin = 128;
  const columnGap = 68;
  const rowGap = 24;
  const children: number[][] = nodes.map(() => []);
  const columns: number[] = [];
  const dimensions = nodes.map(mermaidNodeDimensions);
  for (const [index, node] of nodes.entries()) {
    if (node.parent !== null) children[node.parent].push(index);
    columns[node.depth] = Math.max(columns[node.depth] ?? 0, dimensions[index].w);
  }
  let column = margin;
  const lefts = columns.map(width => {
    const left = column;
    column += width + columnGap;
    return left;
  });

  const spans = dimensions.map(({ h }) => h);
  const below = nodes.map(() => 0);
  for (let index = nodes.length - 1; index >= 0; index--) {
    const group = children[index];
    if (!group.length) continue;
    below[index] = group.reduce((height, child) => height + spans[child], (group.length - 1) * rowGap);
    spans[index] = Math.max(spans[index], below[index]);
  }
  const tops = [margin];
  const ids = nodes.map(() => crypto.randomUUID());
  return nodes.map((node, index) => {
    const size = dimensions[index];
    let childTop = tops[index] + (spans[index] - below[index]) / 2;
    for (const child of children[index]) {
      tops[child] = childTop;
      childTop += spans[child] + rowGap;
    }
    const parent = node.parent === null ? null : ids[node.parent];
    const shape = createMindMapNode(ids[index], lefts[node.depth], tops[index] + (spans[index] - size.h) / 2, parent);
    return { ...shape, ...size, shape: boardShapes[node.shape], text: node.label, textAlign: 'center' as const };
  });
}
