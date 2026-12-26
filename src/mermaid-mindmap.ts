import { boardDiagramLimit, isMermaidLabelCodePoint, mermaidLabelLimit, mermaidSourceLimit } from './mermaid-flowchart.ts';
import { mermaidNodeDimensions } from './mermaid-layout.ts';
import { createMindMapNode } from './mind-map.ts';
import { layoutTree } from './mind-map-tools/tree-layout.ts';
import { mermaidMindmapDepthLimit as depthLimit, mermaidMindmapForms as forms } from './mermaid-mindmap-format.ts';
import { t } from './i18n/text.ts';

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
  throw new Error(t('Ligne {line} — {message}', { line, message }));
}

function readLabel(text: string, line: number) {
  const label = text.trim();
  const points = [...label];
  if (!points.length) fail(line, t('Le libellé du nœud est vide.'));
  if (points.length > mermaidLabelLimit) fail(line, t('Un libellé ne peut pas dépasser {mermaidLabelLimit} caractères.', { mermaidLabelLimit }));
  if (/[<>`]|\[[^\[\]]+\]\(/u.test(label) || points.some(point => !isMermaidLabelCodePoint(point.codePointAt(0)!))) {
    fail(line, t('Utilisez un libellé en texte simple.'));
  }
  return label;
}

function readNode(text: string, line: number): { label: string; shape: Shape; id?: string } {
  const shaped = shapeStart.exec(text);
  if (!shaped) return { label: readLabel(text, line), shape: 'rounded' };
  const [, id, definition] = shaped;
  const form = forms.find(form => definition.startsWith(form.open));
  if (!form || !definition.endsWith(form.close)) fail(line, t('Cette forme de carte mentale est inconnue ou incomplète.'));
  const content = definition.slice(form.open.length, -form.close.length).trim();
  const quoted = /^"((?:[^"\\]|\\["\\])*)"$/u.exec(content);
  if (!quoted && /[()[\]{}"]/u.test(content)) fail(line, t('Placez les délimiteurs du libellé entre guillemets.'));
  const label = quoted ? quoted[1].replace(/\\(["\\])/gu, '$1') : content;
  return { id, label: readLabel(label, line), shape: form.shape };
}

export function parseMermaidMindmap(source: string): { nodes: MindmapNode[] } {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    throw new Error(t('La source Mermaid dépasse 64 Kio.'));
  }
  const nodes: MindmapNode[] = [];
  const explicitIds = new Set<string>();
  const ancestors: { indent: number; index: number }[] = [];
  let header = 0;
  for (const [index, raw] of rows(source).entries()) {
    const line = index + 1;
    const text = raw.trim();
    if (!text || isComment(text)) continue;
    if (unsupported.test(text)) fail(line, t('Cette instruction Mermaid est indisponible dans cet import.'));
    const spaces = /^ */u.exec(raw)![0].length;
    if (/^[\p{White_Space}\uFEFF]/u.test(raw.slice(spaces))) fail(line, t('Utilisez uniquement des espaces pour l’indentation.'));
    if (!header) {
      if (text !== 'mindmap') fail(line, t('Indiquez mindmap sur une ligne.'));
      header = line;
      continue;
    }

    while (ancestors.length && ancestors.at(-1)!.indent >= spaces) ancestors.pop();
    const depth = ancestors.length;
    if (!depth && nodes.length) fail(line, t('Une carte mentale doit contenir une seule racine.'));
    if (depth > depthLimit) fail(line, t('La carte mentale dépasse {depthLimit} niveaux sous la racine.', { depthLimit }));
    if (nodes.length === boardDiagramLimit) fail(line, t('La carte mentale dépasse {boardDiagramLimit} nœuds.', { boardDiagramLimit }));
    const { id, label, shape } = readNode(text, line);
    if (id !== undefined) {
      if (explicitIds.has(id)) fail(line, t('Cet identifiant a déjà été utilisé dans la carte mentale.'));
      explicitIds.add(id);
    }
    const parent = ancestors.at(-1)?.index ?? null;
    ancestors.push({ indent: spaces, index: nodes.length });
    nodes.push({ label, shape, parent, depth });
  }
  if (!nodes.length) fail(header || 1, t('Une carte mentale doit contenir une racine.'));
  return { nodes };
}

export function mermaidMindmapObjects({ nodes }: ReturnType<typeof parseMermaidMindmap>, id: () => string = () => crypto.randomUUID()) {
  const dimensions = nodes.map(mermaidNodeDimensions);
  const places = layoutTree(nodes.map(({ parent, depth }, index) => ({ ...dimensions[index], parent, depth })), { margin: 128 });
  const ids = nodes.map(id);
  return nodes.map((node, index) => {
    const parent = node.parent === null ? null : ids[node.parent];
    const shape = createMindMapNode(ids[index], places[index].x, places[index].y, parent);
    return { ...shape, ...dimensions[index], shape: forms.find(form => form.shape === node.shape)!.boardShape, text: node.label, textAlign: 'center' as const };
  });
}
