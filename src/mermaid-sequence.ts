import { mermaidSourceLimit } from './mermaid-flowchart.ts';
import { t } from './i18n/text.ts';

type Participant = { id: string; label: string; type: 'participant' | 'actor' };
type Message = {
  kind: 'message';
  from: string;
  to: string;
  label: string;
  style: 'solid' | 'dashed';
  arrow: boolean;
};
type Note = {
  kind: 'note';
  position: 'left' | 'right' | 'over';
  participants: string[];
  label: string;
};

export type MermaidSequence = {
  participants: Participant[];
  events: (Message | Note)[];
  autonumber: boolean;
};

export const mermaidSequenceLimits = Object.freeze({ participants: 16, events: 60, label: 240 });
const identifier = String.raw`[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.]*(?:-[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.]*)*`;
const declarationPattern = new RegExp(String.raw`^(participant|actor)[ \t]+(${identifier})(?:[ \t]+as[ \t]+([\s\S]+))?$`, 'iu');
const messagePattern = new RegExp(String.raw`^(${identifier})[ \t]*(-->>|->>|-->|->)[ \t]*(${identifier})[ \t]*:([\s\S]*)$`, 'u');
const notePattern = new RegExp(String.raw`^note[ \t]+(?:(left|right)[ \t]+of|(over))[ \t]+(${identifier})(?:[ \t]*,[ \t]*(${identifier}))?[ \t]*:([\s\S]*)$`, 'iu');

function fail(line: number, message: string): never {
  throw new Error(t('Ligne {line} — {message}', { line, message }));
}

function sequenceLines(source: string) {
  return source.replace(/^\uFEFF/u, '').split(/\r\n?|\n/u);
}

function ordinaryComment(line: string) {
  return line.startsWith('%%') && !line.startsWith('%%{');
}

export function isMermaidSequence(source: string): boolean {
  // Dispatch only needs to inspect the bounded prefix that may be accepted by the parser.
  for (const raw of sequenceLines(source.slice(0, mermaidSourceLimit + 1))) {
    const statement = raw.trim();
    if (statement && !ordinaryComment(statement)) return /^sequenceDiagram\b/u.test(statement);
  }
  return false;
}

function readLabel(value: string, line: number, alias = false): string {
  let text = value.trim();
  if (alias && text.startsWith('"')) {
    if (text.length < 2 || !text.endsWith('"')) fail(line, t('Fermez les guillemets du nom du participant.'));
    text = text.slice(1, -1);
  }
  const label = text.replace(/<br[ \t]*\/?>/giu, '\n');
  if ([...label].length > mermaidSequenceLimits.label) {
    fail(line, t('Un libellé ne peut pas dépasser {label} caractères.', { label: mermaidSequenceLimits.label }));
  }
  return label;
}

export function parseMermaidSequence(source: string): MermaidSequence {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    fail(1, t('Le texte dépasse la limite de 64 Kio.'));
  }

  const lines = sequenceLines(source);
  const participants = new Map<string, Participant>();
  const declared = new Set<string>();
  const events: MermaidSequence['events'] = [];
  let header = false;
  let autonumber = false;

  function addParticipant(id: string, line: number, declaration?: Participant) {
    const existing = participants.get(id);
    if (!existing && participants.size >= mermaidSequenceLimits.participants) {
      fail(line, t('Le diagramme dépasse {participants} participants.', { participants: mermaidSequenceLimits.participants }));
    }
    if (declaration) {
      if (existing && declared.has(id) && (existing.label !== declaration.label || existing.type !== declaration.type)) {
        fail(line, t('Ce participant est déjà déclaré avec un autre nom ou type.'));
      }
      participants.set(id, declaration);
      declared.add(id);
    } else if (!existing) participants.set(id, { id, label: readLabel(id, line), type: 'participant' });
  }

  function addEvent(event: MermaidSequence['events'][number], line: number) {
    if (events.length >= mermaidSequenceLimits.events) fail(line, t('Le diagramme dépasse {events} événements.', { events: mermaidSequenceLimits.events }));
    events.push(event);
  }

  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    const statement = raw.trim();
    if (!statement || ordinaryComment(statement)) continue;
    if (statement.startsWith('%%{') || statement === '---') {
      fail(line, t('Les directives et la configuration Mermaid sont indisponibles dans cet import.'));
    }
    if (!header) {
      if (statement !== 'sequenceDiagram') fail(line, t('Indiquez sequenceDiagram au début du diagramme.'));
      header = true;
      continue;
    }
    if (statement === 'autonumber') {
      if (events.length || autonumber) fail(line, t('Placez autonumber une seule fois avant le premier message ou la première note.'));
      autonumber = true;
      continue;
    }
    const declaration = declarationPattern.exec(statement);
    if (declaration) {
      const [, kind, id, alias] = declaration;
      const label = readLabel(alias ?? id, line, alias !== undefined);
      if (!label.trim()) fail(line, t('Indiquez le nom du participant.'));
      addParticipant(id, line, { id, label, type: kind.toLowerCase() === 'actor' ? 'actor' : 'participant' });
      continue;
    }
    const note = notePattern.exec(statement);
    if (note) {
      const [, side, , first, second, content] = note;
      const position = side?.toLowerCase() === 'left' ? 'left' : side ? 'right' : 'over';
      if (second && (position !== 'over' || second === first)) fail(line, t('Une note commune attend deux participants distincts après over.'));
      const label = readLabel(content, line);
      if (!label.trim()) fail(line, t('Indiquez le texte de la note.'));
      const members = second ? [first, second] : [first];
      for (const member of members) addParticipant(member, line);
      addEvent({ kind: 'note', position, participants: members, label }, line);
      continue;
    }
    const message = messagePattern.exec(statement);
    if (message) {
      const [, from, operator, to, content] = message;
      addParticipant(from, line);
      addParticipant(to, line);
      addEvent({
        kind: 'message', from, to, label: readLabel(content, line),
        style: operator.startsWith('--') ? 'dashed' : 'solid', arrow: operator.endsWith('>>'),
      }, line);
      continue;
    }
    fail(line, t('Instruction indisponible. Utilisez participant, actor, un message, une note ou autonumber.'));
  }

  if (!header) fail(lines.length, t('Indiquez sequenceDiagram au début du diagramme.'));
  if (!participants.size) fail(lines.length, t('Ajoutez au moins un participant au diagramme.'));
  return { participants: [...participants.values()], events, autonumber };
}
