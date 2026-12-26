import { shownFigure } from '../server/drawing-looks.mjs';
import { boardDiagramLimit, isMermaidLabelCodePoint, mermaidLabelLimit, mermaidSourceLimit } from './mermaid-flowchart.ts';
import { mermaidMindmapDepthLimit, mermaidMindmapForms } from './mermaid-mindmap-format.ts';
import { isMindMapNode, type MindMapNode } from './mind-map.ts';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

interface TreeNode {
  object: MindMapNode;
  children: TreeNode[];
}

const unavailableParent = t('Cette carte mentale possède un lien de parenté indisponible.');
const invalidLabel = t('Un libellé de carte mentale ne peut pas être réimporté fidèlement en Mermaid.');
const unsupportedLabel = /["\\<>&#\u0060\uFEFF\p{Cc}\p{Zl}\p{Zp}]|%%|ﬂ°|¶ß|\$\$/u;
// Mermaid 12.4.1 interprets quoted mindmap descriptions as Markdown in both renderers.
const markdownLabel = /[*_~]|\]\(|^(?:\[[^\[\]]+\]:|(?:-\s*){3,}$|(?:[-+]|\d{1,9}[.)]) )/u;
const renderedShorthand = /fa[bklrs]?:fa-[\w-]+|(?:https?|ftp):\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu;

function labelText(text: string | undefined) {
  if (typeof text !== 'string' || !text || text.trim() !== text || unsupportedLabel.test(text)
    || markdownLabel.test(text) || renderedShorthand.test(text)) throw new Error(invalidLabel);
  const characters = [...text];
  if (characters.length > mermaidLabelLimit) {
    throw new Error(t('Un libellé de carte mentale ne peut pas dépasser {mermaidLabelLimit} caractères.', { mermaidLabelLimit }));
  }
  if (characters.some(character => !isMermaidLabelCodePoint(character.codePointAt(0)!))) throw new Error(invalidLabel);
  return text;
}

function checkAncestors(root: MindMapNode, scene: ReadonlyMap<string, BoardObject>, duplicates: ReadonlySet<string>) {
  const visited = new Set([root.id]);
  let parentId = root.mindMapParentId;
  while (parentId !== null) {
    if (typeof parentId !== 'string' || !parentId) throw new Error(unavailableParent);
    const parent = scene.get(parentId);
    if (!isMindMapNode(parent) || duplicates.has(parentId)) throw new Error(unavailableParent);
    if (visited.has(parentId)) throw new Error(t('La sélection contient un cycle de parenté.'));
    visited.add(parentId);
    parentId = parent.mindMapParentId;
  }
}

export function boardMindmapSelectionMermaid(
  selection: readonly BoardObject[],
  scene: readonly BoardObject[],
  hidden?: ReadonlySet<string>,
) {
  if (!selection.length || selection.length > boardDiagramLimit) {
    throw new Error(t('Sélectionnez entre 1 et {boardDiagramLimit} nœuds de carte mentale.', { boardDiagramLimit }));
  }
  if (selection.some(object => !isMindMapNode(object))) {
    throw new Error(t('Sélectionnez uniquement les nœuds natifs d’une carte mentale.'));
  }

  const ids = new Set(selection.map(object => object.id));
  if (ids.size !== selection.length) throw new Error(t('La sélection contient un nœud en double.'));
  if (hidden && selection.some(object => hidden.has(object.id))) {
    throw new Error(t('Des nœuds sélectionnés sont masqués. Dépliez la branche et recommencez.'));
  }

  const nodes = new Map<string, TreeNode>();
  const sceneById = new Map<string, BoardObject>();
  const duplicates = new Set<string>();
  let incomplete = false;
  for (const object of scene) {
    if (sceneById.has(object.id)) duplicates.add(object.id);
    sceneById.set(object.id, object);
    if (ids.has(object.id)) {
      if (!isMindMapNode(object) || !Number.isFinite(object.y)) throw new Error(t('Un nœud sélectionné est indisponible.'));
      if (nodes.has(object.id)) throw new Error(t('La sélection contient un nœud en double.'));
      nodes.set(object.id, { object, children: [] });
    } else if (typeof object.mindMapParentId === 'string' && ids.has(object.mindMapParentId)) {
      if (!isMindMapNode(object)) throw new Error(unavailableParent);
      incomplete = true;
    }
  }
  if (nodes.size !== ids.size) throw new Error(t('Un nœud sélectionné est indisponible.'));
  if (incomplete) throw new Error(t('Sélectionnez tous les nœuds de la branche. Dépliez-la si nécessaire.'));

  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parentId = node.object.mindMapParentId;
    if (parentId !== null && (typeof parentId !== 'string' || !parentId || parentId === node.object.id)) {
      throw new Error(unavailableParent);
    }
    const parent = parentId === null ? undefined : nodes.get(parentId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  if (!roots.length) throw new Error(t('La sélection contient un cycle de parenté.'));
  if (roots.length !== 1) throw new Error(t('Sélectionnez une seule carte mentale ou branche complète.'));
  checkAncestors(roots[0].object, sceneById, duplicates);

  const lines = ['mindmap'];
  function emit(node: TreeNode, depth: number) {
    if (depth > mermaidMindmapDepthLimit) {
      throw new Error(t('La carte mentale dépasse {depthLimit} niveaux sous la racine.', { depthLimit: mermaidMindmapDepthLimit }));
    }
    const shape = shownFigure(node.object) ?? node.object.shape ?? 'rounded-rectangle';
    const form = mermaidMindmapForms.find(candidate => candidate.boardShape === shape);
    if (!form) throw new Error(t('Une silhouette de carte mentale est indisponible dans cet export Mermaid.'));
    const text = labelText(node.object.text);
    lines.push('  '.repeat(depth + 1) + 'N' + lines.length + form.open + '"' + text + '"' + form.close);
    node.children.sort((first, second) => first.object.y - second.object.y);
    for (const child of node.children) emit(child, depth + 1);
  }
  emit(roots[0], 0);
  if (lines.length !== nodes.size + 1) throw new Error(t('La sélection contient un cycle de parenté.'));
  const source = lines.join('\n') + '\n';
  if (new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    throw new Error(t('La sélection dépasse les 64 Kio du format d’import Mermaid.'));
  }
  return source;
}
