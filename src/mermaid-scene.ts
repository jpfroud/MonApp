import { isMermaidClass, parseMermaidClass } from './mermaid-class.ts';
import { isMermaidEr, parseMermaidEr } from './mermaid-er.ts';
import { mermaidSourceLimit, parseMermaidFlowchart } from './mermaid-flowchart.ts';
import { mermaidClassObjects, mermaidErObjects, mermaidFlowchartObjects, mermaidStateObjects } from './mermaid-layout.ts';
import { isMermaidMindmap, mermaidMindmapObjects, parseMermaidMindmap } from './mermaid-mindmap.ts';
import { isMermaidSequence, parseMermaidSequence } from './mermaid-sequence.ts';
import { mermaidSequenceObjects } from './mermaid-sequence-layout.ts';
import { isMermaidState, parseMermaidState } from './mermaid-state.ts';
import type { BoardObject } from './model';
import { plural, t } from './i18n/text.ts';

const counted = {
  node: (count: number) => plural(count, '1 nœud', '{count} nœuds', { count }),
  branch: (count: number) => plural(count, '1 branche', '{count} branches', { count }),
  class: (count: number) => plural(count, '1 classe', '{count} classes', { count }),
  relation: (count: number) => plural(count, '1 relation', '{count} relations', { count }),
  entity: (count: number) => plural(count, '1 entité', '{count} entités', { count }),
  participant: (count: number) => plural(count, '1 participant', '{count} participants', { count }),
  message: (count: number) => plural(count, '1 message', '{count} messages', { count }),
  note: (count: number) => plural(count, '{count} note', '{count} notes', { count }),
  shape: (count: number) => plural(count, '1 forme', '{count} formes', { count }),
  transition: (count: number) => plural(count, '1 transition', '{count} transitions', { count }),
  link: (count: number) => plural(count, '1 lien', '{count} liens', { count }),
};

export async function readMermaidSource(file: Blob, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  if (file.size > mermaidSourceLimit) throw new Error(t('Le fichier Mermaid dépasse 64 Kio.'));
  try {
    const bytes = await file.arrayBuffer();
    signal?.throwIfAborted();
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    signal?.throwIfAborted();
    throw new Error(t('Le fichier n’a pas pu être lu. Utilisez un fichier texte encodé en UTF-8.'));
  }
}

export function prepareMermaidScene(source: string): { objects: BoardObject[]; summary: string } {
  if (isMermaidMindmap(source)) {
    const diagram = parseMermaidMindmap(source);
    const summary = `${counted.node(diagram.nodes.length)}, ${counted.branch(diagram.nodes.length - 1)}`;
    return { objects: mermaidMindmapObjects(diagram), summary };
  }

  if (isMermaidClass(source)) {
    const diagram = parseMermaidClass(source);
    const summary = `${counted.class(diagram.classes.length)}, ${counted.relation(diagram.relations.length)}`;
    return { objects: mermaidClassObjects(diagram), summary };
  }

  if (isMermaidEr(source)) {
    const diagram = parseMermaidEr(source);
    const summary = `${counted.entity(diagram.entities.length)}, ${counted.relation(diagram.relations.length)}`;
    return { objects: mermaidErObjects(diagram), summary };
  }

  if (isMermaidSequence(source)) {
    const diagram = parseMermaidSequence(source);
    const messages = diagram.events.filter(event => event.kind === 'message').length;
    const summary = [
      counted.participant(diagram.participants.length),
      counted.message(messages),
      counted.note(diagram.events.length - messages),
    ].join(', ');
    return { objects: mermaidSequenceObjects(diagram), summary };
  }

  if (isMermaidState(source)) {
    const diagram = parseMermaidState(source);
    const summary = `${counted.shape(diagram.nodes.length)}, ${counted.transition(diagram.edges.length)}`;
    return { objects: mermaidStateObjects(diagram), summary };
  }

  const diagram = parseMermaidFlowchart(source);
  const summary = `${counted.shape(diagram.nodes.length)}, ${counted.link(diagram.edges.length)}`;
  return { objects: mermaidFlowchartObjects(diagram), summary };
}
