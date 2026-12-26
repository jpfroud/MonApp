import { connectionPairKey } from './connection-line.ts';
import { isMermaidLabelCodePoint, mermaidSourceLimit, type MermaidDirection } from './mermaid-flowchart.ts';
import { t } from './i18n/text.ts';

export const mermaidClassLimits = Object.freeze({ classes: 80, relations: 140, relationsPerPair: 8,
  members: 320, membersPerClass: 16, title: 96, member: 120, role: 120 });

type RelationEnd = 'triangle' | 'composition' | 'aggregation' | 'arrow';
type ClassEntry = { id: string; label: string; members: string[] };
type ClassRelation = {
  from: string;
  to: string;
  fromEnd?: RelationEnd;
  toEnd?: RelationEnd;
  fromMultiplicity?: string;
  toMultiplicity?: string;
  dashed: boolean;
  role?: string;
};

export type MermaidClassDiagram = { direction: MermaidDirection; classes: ClassEntry[]; relations: ClassRelation[] };

const identifier = String.raw`[\p{L}\p{N}_][\p{L}\p{N}\p{M}_]*(?:-[\p{L}\p{N}_][\p{L}\p{N}\p{M}_]*)*`;
const quoted = String.raw`"[^"]*"`;
const declaration = new RegExp(String.raw`^class[ \t]+(?<id>${identifier})(?:[ \t]*\[(?<label>${quoted})\])?[ \t]*(?<body>\{(?:[ \t]*\})?)?$`, 'u');
const individualMember = new RegExp(String.raw`^(?<id>${identifier})[ \t]*:(?<member>.+)$`, 'u');
const relation = new RegExp(String.raw`^(?<from>${identifier})[ \t]*(?:(?<one>${quoted})[ \t]*)?(?<left><\||<|\*|o)?(?<line>--|\.\.)(?<right>\|>|\*|>|o(?=[ \t"]))?[ \t]*(?:(?<two>${quoted})[ \t]*)?(?<to>${identifier})(?:[ \t]*:(?<role>.+))?$`, 'u');
const ends: Readonly<Record<string, RelationEnd>> = {
  '<|': 'triangle', '|>': 'triangle', '*': 'composition', o: 'aggregation', '<': 'arrow', '>': 'arrow',
};

function fail(line: number, message: string): never {
  throw new Error(t('Ligne {line} — {message}', { line, message }));
}

function sourceLines(source: string) {
  return source.replace(/^\uFEFF/u, '').split(/\r\n?|\n/u);
}

function contentOf(raw: string, line?: number) {
  let quoted = false;
  for (let index = 0; index < raw.length; index++) {
    if (raw[index] === '"') quoted = !quoted;
    else if (!quoted && raw.startsWith('%%', index)) {
      if (!raw.startsWith('%%{', index)) return raw.slice(0, index).trim();
      if (line !== undefined) fail(line, t('Les directives Mermaid ne sont pas prises en charge.'));
      return raw.trim();
    }
  }
  return raw.trim();
}

function readText(value: string, maximum: number, line: number, field: string) {
  const clean = value.trim();
  const characters = [...clean];
  if (!characters.length || characters.length > maximum || characters.some(char => !isMermaidLabelCodePoint(char.codePointAt(0)!))) {
    fail(line, t('{field} doit contenir de 1 à {maximum} caractères valides.', { field, maximum }));
  }
  return clean;
}

function readMultiplicity(value: string, line: number) {
  const number = value.slice(1, -1).trim();
  if (!/^(?:\*|\d{1,4}(?:\.\.(?:\*|\d{1,4}))?)$/u.test(number)) {
    fail(line, t('Indiquez une multiplicité numérique, une plage comme 0..1, ou une étoile.'));
  }
  return number;
}

export function isMermaidClass(source: string) {
  for (const raw of sourceLines(source.slice(0, mermaidSourceLimit + 1))) {
    const statement = contentOf(raw);
    if (statement) return /^classDiagram(?:[ \t]|$)/u.test(statement);
  }
  return false;
}

export function parseMermaidClass(source: string): MermaidClassDiagram {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    fail(1, t('Le texte dépasse la limite de 64 Kio.'));
  }

  const classes = new Map<string, ClassEntry>();
  const declaredLabels = new Set<string>();
  const declaredBlocks = new Set<string>();
  const relations: ClassRelation[] = [];
  const pairs = new Map<string, number>();
  let headerSeen = false;
  let direction: MermaidDirection = 'TB';
  let directionSeen = false;
  let block: { entry: ClassEntry; line: number } | undefined;
  let memberCount = 0;

  function addClass(id: string, line: number) {
    const existing = classes.get(id);
    if (existing) return existing;
    readText(id, mermaidClassLimits.title, line, t('Le nom de la classe'));
    if (classes.size === mermaidClassLimits.classes) fail(line, t('Le diagramme dépasse {classes} classes.', { classes: mermaidClassLimits.classes }));
    const entry: ClassEntry = { id, label: id, members: [] };
    classes.set(id, entry);
    return entry;
  }

  function addMember(entry: ClassEntry, value: string, line: number) {
    if (/[{}]/u.test(value)) fail(line, t('Placez chaque attribut ou méthode sur une ligne sans accolade.'));
    if (entry.members.length === mermaidClassLimits.membersPerClass || memberCount === mermaidClassLimits.members) {
      fail(line, t('Gardez au plus {membersPerClass} membres par classe et {members} par diagramme.', { membersPerClass: mermaidClassLimits.membersPerClass, members: mermaidClassLimits.members }));
    }
    entry.members.push(readText(value, mermaidClassLimits.member, line, t('Le membre de classe')));
    memberCount++;
  }

  for (const [index, raw] of sourceLines(source).entries()) {
    const line = index + 1;
    const statement = contentOf(raw, line);
    if (!statement) continue;
    if (!headerSeen) {
      if (statement !== 'classDiagram') fail(line, t('Indiquez classDiagram sur sa propre ligne.'));
      headerSeen = true;
      continue;
    }
    if (block) {
      if (statement === '}') block = undefined;
      else addMember(block.entry, statement, line);
      continue;
    }
    const orientation = /^direction[ \t]+(TB|BT|LR|RL)$/u.exec(statement)?.[1];
    if (orientation) {
      if (directionSeen) fail(line, t('Indiquez une seule direction pour le diagramme.'));
      directionSeen = true;
      direction = orientation as MermaidDirection;
      continue;
    }
    const edge = relation.exec(statement)?.groups;
    if (edge) {
      if (relations.length === mermaidClassLimits.relations) fail(line, t('Le diagramme dépasse {relations} relations.', { relations: mermaidClassLimits.relations }));
      const from = addClass(edge.from, line).id;
      const to = addClass(edge.to, line).id;
      const pair = connectionPairKey(from, to);
      const count = (pairs.get(pair) ?? 0) + 1;
      if (count > mermaidClassLimits.relationsPerPair) fail(line, t('Gardez au plus {relationsPerPair} relations entre les mêmes classes.', { relationsPerPair: mermaidClassLimits.relationsPerPair }));
      pairs.set(pair, count);
      relations.push({ from, to, dashed: edge.line === '..',
        ...(edge.left && { fromEnd: ends[edge.left] }), ...(edge.right && { toEnd: ends[edge.right] }),
        ...(edge.one && { fromMultiplicity: readMultiplicity(edge.one, line) }),
        ...(edge.two && { toMultiplicity: readMultiplicity(edge.two, line) }),
        ...(edge.role && { role: readText(edge.role, mermaidClassLimits.role, line, t('Le rôle de la relation')) }) });
      continue;
    }
    const node = declaration.exec(statement)?.groups;
    if (node) {
      const entry = addClass(node.id, line);
      if (node.label !== undefined) {
        const label = readText(node.label.slice(1, -1), mermaidClassLimits.title, line, t('Le titre de la classe'));
        if (declaredLabels.has(entry.id) && entry.label !== label) fail(line, t('Cette classe possède déjà un autre titre.'));
        declaredLabels.add(entry.id);
        entry.label = label;
      }
      if (node.body !== undefined) {
        if (declaredBlocks.has(entry.id)) fail(line, t('Cette classe possède déjà un bloc de membres.'));
        declaredBlocks.add(entry.id);
        if (node.body === '{') block = { entry, line };
      }
      continue;
    }
    const member = individualMember.exec(statement)?.groups;
    if (member) {
      addMember(addClass(member.id, line), member.member, line);
      continue;
    }
    fail(line, t('Indiquez une classe, un membre de classe ou une relation UML simple.'));
  }

  if (block) fail(block.line, t('Fermez le bloc de membres avec une accolade.'));
  if (!headerSeen) fail(1, t('Indiquez classDiagram sur sa propre ligne.'));
  if (!classes.size) fail(1, t('Ajoutez au moins une classe au diagramme.'));
  return { direction, classes: [...classes.values()], relations };
}
