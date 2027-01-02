import type { MermaidEdge, MermaidFlowchart, MermaidNode } from './mermaid-flowchart';
import type { MermaidClassDiagram } from './mermaid-class';
import type { MermaidErDiagram } from './mermaid-er';
import type { BoardObject } from './model';
import { connectionPairKey } from './connection-line.ts';
import { mermaidStateLimits } from './mermaid-state.ts';
import { shapeTextAreas } from './shape-geometry';
import { t } from './i18n/text.ts';
import { unspacedPieces } from './word-breaks.ts';

const shapeStyle = {
  rect: { type: 'rect', shape: 'rectangle', fill: '#eff8fb', stroke: '#49737b' },
  rounded: { type: 'rect', shape: 'rounded-rectangle', fill: '#e8f6ee', stroke: '#3b7768' },
  diamond: { type: 'rect', shape: 'diamond', fill: '#fff1d5', stroke: '#916520' },
  ellipse: { type: 'ellipse', shape: 'ellipse', fill: '#f1ebfb', stroke: '#755a9d' },
} as const;

const origin = 128;
const rankGap = 144;
const componentGap = 88;
const nodeFontSize = 18;
const wideGlyph = /[\p{Ideographic}\p{Extended_Pictographic}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}MW@%]/u;
const mark = /\p{M}/u;

type Extent = { along: number; across: number };
type NodePlacement = { index: number } & Extent;
type ComponentLayout = Extent & { nodes: NodePlacement[] };

function textWidth(text: string) {
  let width = 0;
  for (const glyph of text) {
    if (mark.test(glyph)) continue;
    width += nodeFontSize * (wideGlyph.test(glyph) ? 1.05 : glyph === ' ' ? 0.42 : 0.69);
  }
  return width;
}

export function mermaidNodeDimensions(node: Pick<MermaidNode, 'label' | 'shape'>) {
  const space = textWidth(' ');
  const paragraphs = node.label.split('\n').map(line => line.split(/\s+/u).flatMap(word =>
    unspacedPieces(word).map((piece, index) => ({ width: textWidth(piece), gap: index ? 0 : space }))));
  const natural = paragraphs.map(words => words.reduce((sum, { width, gap }) => sum + width + gap, -space));
  const longestWord = Math.max(...paragraphs.flat().map(({ width }) => width));
  const textBoxWidth = Math.max(120, longestWord + 6, Math.min(300, Math.max(...natural)));
  let lineCount = 0;
  for (const words of paragraphs) {
    lineCount++;
    let used = 0;
    for (const { width, gap } of words) {
      if (used && used + gap + width > textBoxWidth) {
        lineCount++;
        used = width;
      } else used += (used ? gap : 0) + width;
    }
  }
  const area = shapeTextAreas[shapeStyle[node.shape].shape];
  return { w: Math.max(156, Math.ceil((textBoxWidth + 30) / (area?.[2] ?? 1))),
    h: Math.max(72, Math.ceil((lineCount * nodeFontSize * 1.35 + 30) / (area?.[3] ?? 1))), fontSize: nodeFontSize };
}

function stronglyConnected(adjacency: number[][]) {
  const discovered = adjacency.map(() => -1);
  const lowest = discovered.slice();
  const active = new Set<number>();
  const stack: number[] = [];
  const components: number[][] = [];
  let counter = 0;

  function visit(index: number) {
    discovered[index] = lowest[index] = counter++;
    stack.push(index);
    active.add(index);
    for (const next of adjacency[index]) {
      if (discovered[next] < 0) {
        visit(next);
        lowest[index] = Math.min(lowest[index], lowest[next]);
      } else if (active.has(next)) lowest[index] = Math.min(lowest[index], discovered[next]);
    }
    if (lowest[index] !== discovered[index]) return;
    const component: number[] = [];
    let member: number;
    do {
      member = stack.pop()!;
      active.delete(member);
      component.push(member);
    } while (member !== index);
    components.push(component.sort((a, b) => a - b));
  }

  adjacency.forEach((_, index) => { if (discovered[index] < 0) visit(index); });
  return components.sort((a, b) => a[0] - b[0]);
}

function componentRanks(components: number[][], componentByNode: number[], links: Array<{ from: number; to: number }>) {
  const next = components.map(() => new Set<number>());
  const pendingParents = components.map(() => 0);
  const rank = components.map(() => 0);
  for (const { from, to } of links) {
    const source = componentByNode[from];
    const target = componentByNode[to];
    if (source === target || next[source].has(target)) continue;
    next[source].add(target);
    pendingParents[target]++;
  }
  const ready = pendingParents.flatMap((count, index) => count === 0 ? [index] : []);
  for (const source of ready) {
    for (const target of next[source]) {
      rank[target] = Math.max(rank[target], rank[source] + 1);
      if (--pendingParents[target] === 0) ready.push(target);
    }
  }
  return rank;
}

function arrangeComponent(members: number[], dimensions: Extent[], gap: number): ComponentLayout {
  if (members.length === 1) {
    return { ...dimensions[members[0]], nodes: [{ index: members[0], along: 0, across: 0 }] };
  }
  const alongCell = Math.max(...members.map(index => dimensions[index].along)) + gap;
  const acrossCell = Math.max(...members.map(index => dimensions[index].across)) + gap;
  const radius = 0.75 / Math.sin(Math.PI / members.length);
  const columns = Math.ceil(Math.sqrt(members.length));
  // Small cycles get open space inside their loop. The grid bounds the footprint of large cycles.
  const centered = members.map((index, position) => {
    let along;
    let across;
    if (members.length <= 8) {
      const angle = Math.PI / 4 + (2 * Math.PI * position) / members.length;
      along = Math.cos(angle) * radius * alongCell;
      across = Math.sin(angle) * radius * acrossCell;
    } else {
      const row = Math.floor(position / columns);
      const column = position % columns;
      along = row * alongCell;
      across = (row % 2 ? columns - 1 - column : column) * acrossCell;
    }
    return { index, along: along - dimensions[index].along / 2, across: across - dimensions[index].across / 2 };
  });
  const left = Math.min(...centered.map(node => node.along));
  const top = Math.min(...centered.map(node => node.across));
  return { along: Math.max(...centered.map(node => node.along + dimensions[node.index].along)) - left,
    across: Math.max(...centered.map(node => node.across + dimensions[node.index].across)) - top,
    nodes: centered.map(node => ({ index: node.index, along: node.along - left, across: node.across - top })) };
}

function connect(id: string, from: BoardObject, to: BoardObject, edge: MermaidEdge, inCycle: boolean): BoardObject {
  const start = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const end = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return { id, type: 'connector', x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
    fromId: from.id, toId: to.id, layer: -1, lineAnchors: 'outline',
    points: [start, end].map(point => ({ x: point.x - x, y: point.y - y })),
    lineRoute: inCycle ? 'curve' : 'elbow', linePattern: edge.style === 'dashed' ? 'dashed' : 'solid',
    lineEndArrow: edge.style === 'plain' ? 'none' : 'arrow', stroke: '#52697a', strokeWidth: edge.style === 'thick' ? 4.5 : 2.5,
    ...(edge.label !== undefined && { text: edge.label }) };
}

export function mermaidFlowchartObjects(diagram: MermaidFlowchart, id: () => string = () => crypto.randomUUID(),
  { stableIds = false, labelGap = 0 } = {}): BoardObject[] {
  if (!diagram.nodes.length) return [];
  const transitionCounts = new Map<string, number>();
  let largestGroup = 0;
  for (const { from, to } of diagram.edges) {
    const pair = connectionPairKey(from, to);
    const count = (transitionCounts.get(pair) ?? 0) + 1;
    transitionCounts.set(pair, count);
    largestGroup = Math.max(largestGroup, count);
  }
  const extraGap = labelGap + Math.max(0, Math.min(mermaidStateLimits.transitionsPerPair, largestGroup) - 4) * 50;
  // The lexical order is also the visual order of parallel lanes.
  const orderedIds = stableIds || largestGroup > 1
    ? Array.from({ length: diagram.nodes.length + diagram.edges.length }, () => id()).sort() : undefined;
  let nextId = 0;
  const objectId = () => orderedIds ? orderedIds[nextId++] : id();
  const horizontal = diagram.direction === 'LR' || diagram.direction === 'RL';
  const reverse = diagram.direction === 'RL' || diagram.direction === 'BT';
  const nodeIndex = new Map(diagram.nodes.map((node, index) => [node.id, index]));
  const adjacency: number[][] = diagram.nodes.map(() => []);
  const links = diagram.edges.map(edge => {
    const from = nodeIndex.get(edge.from);
    const to = nodeIndex.get(edge.to);
    if (from === undefined || to === undefined) throw new Error(t('Une liaison Mermaid référence un nœud absent.'));
    adjacency[from].push(to);
    return { from, to, edge };
  });
  const components = stronglyConnected(adjacency);
  const componentByNode: number[] = [];
  components.forEach((members, component) => members.forEach(index => { componentByNode[index] = component; }));
  const ranks = componentRanks(components, componentByNode, links);

  const sizes = diagram.nodes.map(mermaidNodeDimensions);
  const dimensions = sizes.map(({ w, h }) => horizontal ? { along: w, across: h } : { along: h, across: w });
  const bands: ComponentLayout[][] = Array.from({ length: Math.max(...ranks) + 1 }, () => []);
  components.forEach((members, index) => bands[ranks[index]].push(arrangeComponent(members, dimensions, componentGap + extraGap)));
  const bandDepths = bands.map(band => Math.max(...band.map(item => item.along)));
  const bandWidths = bands.map(band => band.reduce((sum, item) => sum + item.across, (band.length - 1) * componentGap));
  const mainSpan = bandDepths.reduce((sum, depth) => sum + depth, (bands.length - 1) * (rankGap + extraGap));
  const crossSpan = Math.max(...bandWidths);
  const placements: Extent[] = [];
  let mainOffset = 0;
  for (const [rank, band] of bands.entries()) {
    const depth = bandDepths[rank];
    let crossOffset = (crossSpan - bandWidths[rank]) / 2;
    for (const item of band) {
      for (const node of item.nodes) {
        const along = mainOffset + (depth - item.along) / 2 + node.along;
        placements[node.index] = { along: origin + (reverse ? mainSpan - along - dimensions[node.index].along : along),
          across: origin + crossOffset + node.across };
      }
      crossOffset += item.across + componentGap;
    }
    mainOffset += depth + rankGap + extraGap;
  }
  const nodes: BoardObject[] = diagram.nodes.map((node, index) => {
    const { along, across } = placements[index];
    return { id: objectId(), ...shapeStyle[node.shape], ...sizes[index], x: Math.round(horizontal ? along : across), y: Math.round(horizontal ? across : along),
      text: node.label, textAlign: 'center', textColor: '#23343c' };
  });
  return [...nodes, ...links.map(({ from, to, edge }) => {
    const repeated = transitionCounts.get(connectionPairKey(edge.from, edge.to)) ?? 0;
    return connect(objectId(), nodes[from], nodes[to], edge, repeated > 1 || componentByNode[from] === componentByNode[to]);
  })];
}

export function mermaidStateObjects(diagram: MermaidFlowchart, id: () => string = () => crypto.randomUUID()): BoardObject[] {
  return mermaidFlowchartObjects(diagram, id, { stableIds: true });
}

export function mermaidErObjects(diagram: MermaidErDiagram, id: () => string = () => crypto.randomUUID()): BoardObject[] {
  const { direction, entities, relations } = diagram;
  const references = new Map(entities.map((entity, index) => [entity.id, `E${index + 1}`]));
  const nodes: MermaidNode[] = entities.map(entity => {
    const attributes = entity.attributes.map(({ type, name, keys, comment }) =>
      `${type} ${name}${keys.length ? ` · ${keys.join(', ')}` : ''}${comment ? ` — ${comment}` : ''}`);
    const heading = `${references.get(entity.id)} · ${entity.label}`;
    const label = attributes.length ? `${heading}\n\n${attributes.join('\n')}` : heading;
    return { id: entity.id, label, shape: 'rect' };
  });
  const edges: MermaidEdge[] = relations.map(relation => {
    const { from, to, fromCardinality, toCardinality, role } = relation;
    return { from, to, style: 'plain',
      label: `${references.get(from)}:${fromCardinality} ↔ ${references.get(to)}:${toCardinality} · ${role}` };
  });
  return mermaidFlowchartObjects({ direction, nodes, edges }, id, { stableIds: true, labelGap: 100 }).map((object, index) => {
    if (index < entities.length) return { ...object, textAlign: 'left', fill: '#f1f7fc', stroke: '#516f87' };
    const relation = relations[index - entities.length];
    return { ...object, fontSize: 13, linePattern: relation.identifying ? 'solid' : 'dashed' };
  });
}

export function mermaidClassObjects(diagram: MermaidClassDiagram, id: () => string = () => crypto.randomUUID()): BoardObject[] {
  const { direction, classes, relations } = diagram;
  const references = new Map(classes.map((entry, index) => [entry.id, 'C' + (index + 1)]));
  const nodes: MermaidNode[] = classes.map(({ id, label, members }) => ({
    id, shape: 'rect', label: [references.get(id) + ' · ' + label, ...members].join('\n'),
  }));
  const edges: MermaidEdge[] = relations.map(relation => {
    const { from, to, fromEnd, toEnd, fromMultiplicity, toMultiplicity, dashed, role } = relation;
    const endpoint = (id: string, marker: typeof fromEnd, multiplicity?: string) => {
      const cardinality = multiplicity ? ' ' + multiplicity : '';
      const semantics = marker ? ' ' + {
        triangle: dashed ? t('Réalisation') : t('Héritage'),
        composition: t('Composition'),
        aggregation: t('Agrégation'),
        arrow: dashed ? t('Dépendance') : t('Association'),
      }[marker] : '';
      return references.get(id) + cardinality + semantics;
    };
    const details = fromEnd || toEnd || fromMultiplicity || toMultiplicity
      ? endpoint(from, fromEnd, fromMultiplicity) + ' ↔ ' + endpoint(to, toEnd, toMultiplicity)
      : '';
    const label = [details, role].filter(Boolean).join(' · ');
    return { from, to, style: 'plain', ...(label && { label }) };
  });
  return mermaidFlowchartObjects({ direction, nodes, edges }, id, { stableIds: true, labelGap: 112 }).map((object, index) => {
    if (index < classes.length) return { ...object, textAlign: 'left', fill: '#f5f0ff', stroke: '#66568a' };
    const relation = relations[index - classes.length];
    return { ...object, fontSize: 13, linePattern: relation.dashed ? 'dashed' : 'solid',
      lineStartArrow: relation.fromEnd ? 'arrow' : 'none', lineEndArrow: relation.toEnd ? 'arrow' : 'none' };
  });
}
