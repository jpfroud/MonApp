import { isMermaidClass, parseMermaidClass } from './mermaid-class.ts';
import { isMermaidEr, parseMermaidEr } from './mermaid-er.ts';
import { mermaidSourceLimit, parseMermaidFlowchart } from './mermaid-flowchart.ts';
import { mermaidClassObjects, mermaidErObjects, mermaidFlowchartObjects, mermaidStateObjects } from './mermaid-layout.ts';
import { isMermaidMindmap, mermaidMindmapObjects, parseMermaidMindmap } from './mermaid-mindmap.ts';
import { isMermaidSequence, parseMermaidSequence } from './mermaid-sequence.ts';
import { mermaidSequenceObjects } from './mermaid-sequence-layout.ts';
import { isMermaidState, parseMermaidState } from './mermaid-state.ts';
import type { BoardObject } from './model';

function counted(size: number, name: string) {
  return `${size} ${name}${size === 1 ? '' : 's'}`;
}

export async function readMermaidSource(file: Blob, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  if (file.size > mermaidSourceLimit) throw new Error('Le fichier Mermaid dépasse 64 Kio.');
  try {
    const bytes = await file.arrayBuffer();
    signal?.throwIfAborted();
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    signal?.throwIfAborted();
    throw new Error('Le fichier n’a pas pu être lu. Utilisez un fichier texte encodé en UTF-8.');
  }
}

export function prepareMermaidScene(source: string): { objects: BoardObject[]; summary: string } {
  if (isMermaidMindmap(source)) {
    const diagram = parseMermaidMindmap(source);
    const summary = `${counted(diagram.nodes.length, 'nœud')}, ${counted(diagram.nodes.length - 1, 'branche')}`;
    return { objects: mermaidMindmapObjects(diagram), summary };
  }

  if (isMermaidClass(source)) {
    const diagram = parseMermaidClass(source);
    const summary = `${counted(diagram.classes.length, 'classe')}, ${counted(diagram.relations.length, 'relation')}`;
    return { objects: mermaidClassObjects(diagram), summary };
  }

  if (isMermaidEr(source)) {
    const diagram = parseMermaidEr(source);
    const summary = `${counted(diagram.entities.length, 'entité')}, ${counted(diagram.relations.length, 'relation')}`;
    return { objects: mermaidErObjects(diagram), summary };
  }

  if (isMermaidSequence(source)) {
    const diagram = parseMermaidSequence(source);
    const messages = diagram.events.filter(event => event.kind === 'message').length;
    const summary = [
      counted(diagram.participants.length, 'participant'),
      counted(messages, 'message'),
      counted(diagram.events.length - messages, 'note'),
    ].join(', ');
    return { objects: mermaidSequenceObjects(diagram), summary };
  }

  if (isMermaidState(source)) {
    const diagram = parseMermaidState(source);
    const summary = `${counted(diagram.nodes.length, 'forme')}, ${counted(diagram.edges.length, 'transition')}`;
    return { objects: mermaidStateObjects(diagram), summary };
  }

  const diagram = parseMermaidFlowchart(source);
  const summary = `${counted(diagram.nodes.length, 'forme')}, ${counted(diagram.edges.length, 'lien')}`;
  return { objects: mermaidFlowchartObjects(diagram), summary };
}
