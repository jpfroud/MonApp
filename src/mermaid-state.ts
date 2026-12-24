import { mermaidSourceLimit, type MermaidDirection, type MermaidEdge, type MermaidFlowchart, type MermaidNode } from './mermaid-flowchart.ts';

import { connectionPairKey } from './connection-line.ts';
import { t } from './i18n/text.ts';

export const mermaidStateLimits = Object.freeze({ nodes: 200, edges: 300, label: 240, transitionsPerPair: 8 });

const identifier = String.raw`[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.]*(?:-[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.]*)*`;
const endpoint = String.raw`(?:${identifier}|\[\*\])`;
const transition = new RegExp(String.raw`^(${endpoint})[ \t]*-->[ \t]*(${endpoint})(?:[ \t]*:(.*))?$`, 'u');
const quotedState = new RegExp(String.raw`^state[ \t]+"((?:\\"|\\\\|[^"\\])*)"[ \t]+as[ \t]+(${identifier})$`, 'u');
const plainState = new RegExp(String.raw`^(?:state[ \t]+)?(${identifier})(?:[ \t]*:(.*))?$`, 'u');
const header = /^stateDiagram(?:-v2)?$/u;
const initial = '@state-start';
const terminal = '@state-end';

function stateLines(source: string) {
  return source.replace(/^\uFEFF/u, '').split(/\r\n?|\n/u);
}

function fail(line: number, message: string): never {
  throw new Error(t('Ligne {line} — {message}', { line, message }));
}

function contentOf(raw: string) {
  let quoted = false;
  for (let index = 0; index < raw.length; index++) {
    const char = raw[index];
    if (quoted && char === '\\') index++;
    else if (char === '"') quoted = !quoted;
    else if (!quoted && raw.startsWith('%%', index) && !raw.startsWith('%%{', index)) return raw.slice(0, index).trim();
  }
  return raw.trim();
}

export function isMermaidState(source: string) {
  for (const raw of stateLines(source.slice(0, mermaidSourceLimit + 1))) {
    const statement = contentOf(raw);
    if (statement) return header.test(statement);
  }
  return false;
}

function readLabel(text: string, line: number) {
  const value = text.trim().replace(/<br[ \t]*\/?>/giu, '\n');
  if ([...value].length > mermaidStateLimits.label) fail(line, t('Un libellé ne peut pas dépasser {label} caractères.', { label: mermaidStateLimits.label }));
  return value;
}

export function parseMermaidState(source: string): MermaidFlowchart {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    fail(1, t('Le texte dépasse la limite de 64 Kio.'));
  }

  const nodes = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];
  const connectedPairs = new Map<string, number>();
  let direction: MermaidDirection = 'TB';
  let directionSeen = false;
  let headerSeen = false;

  function addNode(id: string, line: number, label?: string) {
    const previous = nodes.get(id);
    if (!previous && nodes.size >= mermaidStateLimits.nodes) fail(line, t('Le diagramme dépasse {nodes} formes.', { nodes: mermaidStateLimits.nodes }));
    if (previous && label === undefined) return id;
    const marker = id === initial || id === terminal;
    const text = marker ? (id === initial ? t('Début') : t('Fin')) : label || readLabel(id, line);
    nodes.set(id, { id, label: text, shape: marker ? 'ellipse' : 'rounded' });
    return id;
  }

  const lines = stateLines(source);
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    const statement = contentOf(raw);
    if (!statement) continue;
    if (!headerSeen) {
      if (!header.test(statement)) fail(line, t('Indiquez stateDiagram ou stateDiagram-v2.'));
      headerSeen = true;
      continue;
    }

    const order = /^direction[ \t]+(TB|TD|BT|LR|RL)$/u.exec(statement)?.[1];
    if (order) {
      if (directionSeen) fail(line, t('Indiquez une seule direction pour le diagramme.'));
      directionSeen = true;
      direction = order === 'TD' ? 'TB' : order as MermaidDirection;
      continue;
    }
    const edge = transition.exec(statement);
    if (edge) {
      if (edges.length >= mermaidStateLimits.edges) fail(line, t('Le diagramme dépasse {edges} transitions.', { edges: mermaidStateLimits.edges }));
      const from = addNode(edge[1] === '[*]' ? initial : edge[1], line);
      const to = addNode(edge[2] === '[*]' ? terminal : edge[2], line);
      const pair = connectionPairKey(from, to);
      const count = (connectedPairs.get(pair) ?? 0) + 1;
      if (count > mermaidStateLimits.transitionsPerPair) fail(line, t('Gardez au plus huit transitions par paire d’états ou boucles par état.'));
      connectedPairs.set(pair, count);
      const label = edge[3] === undefined ? '' : readLabel(edge[3], line);
      edges.push({ from, to, style: 'arrow', ...(label && { label }) });
      continue;
    }
    const alias = quotedState.exec(statement);
    if (alias) {
      addNode(alias[2], line, readLabel(alias[1].replace(/\\(["\\])/gu, '$1'), line));
      continue;
    }
    const named = plainState.exec(statement);
    if (!named || ['state', 'direction', 'note', 'class', 'classDef', 'click'].includes(named[1])) {
      fail(line, t('Ajoutez un état simple ou une transition -->.'));
    }
    addNode(named[1], line, named[2] === undefined ? undefined : readLabel(named[2], line));
  }
  if (!headerSeen) fail(1, t('Indiquez stateDiagram ou stateDiagram-v2.'));
  if (!nodes.size) fail(lines.length, t('Ajoutez au moins un état au diagramme.'));
  return { direction, nodes: [...nodes.values()], edges };
}
