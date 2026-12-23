import { connectionPairKey } from './connection-line.ts';
import { isMermaidLabelCodePoint, mermaidSourceLimit, type MermaidDirection } from './mermaid-flowchart.ts';

export const mermaidErLimits = Object.freeze({ entities: 80, relations: 140, relationsPerPair: 8, attributesPerEntity: 16,
  attributes: 320, name: 96, type: 48, attribute: 64, comment: 120, role: 120 });

type Cardinality = '0..1' | '1' | '0..*' | '1..*';
type AttributeKey = 'PK' | 'FK' | 'UK';

export interface MermaidErAttribute {
  type: string;
  name: string;
  keys: AttributeKey[];
  comment?: string;
}

export interface MermaidErEntity {
  id: string;
  label: string;
  attributes: MermaidErAttribute[];
}

export interface MermaidErRelation {
  from: string;
  to: string;
  fromCardinality: Cardinality;
  toCardinality: Cardinality;
  identifying: boolean;
  role: string;
}

export interface MermaidErDiagram {
  direction: MermaidDirection;
  entities: MermaidErEntity[];
  relations: MermaidErRelation[];
}

const identifier = String.raw`[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.-]*`;
const entityToken = String.raw`(?:"[^"]*"|${identifier})`;
const declaration = new RegExp(String.raw`^(?<id>${entityToken})(?:[ \t]*\[(?<alias>${entityToken})\])?[ \t]*(?<block>\{(?:[ \t]*\})?)?$`, 'u');
const relationship = new RegExp(String.raw`^(?<from>${entityToken})[ \t]*(?<left>\|o|\|\||\}o|\}\|)[ \t]*(?<operator>--|\.\.)[ \t]*(?<right>o\||\|\||o\{|\|\{)[ \t]*(?<to>${entityToken})[ \t]*:[ \t]*(?<role>"[^"]*"|[^" \t][^"]*)$`, 'u');
const attributeName = String.raw`[\p{L}_][\p{L}\p{N}\p{M}_()[\]-]*`;
const attribute = new RegExp(String.raw`^(?<type>\p{L}[\p{L}\p{N}\p{M}_()[\]-]*\??)[ \t]+(?<name>\*?${attributeName})(?:[ \t]+(?<keys>(?:PK|FK|UK)(?:[ \t]*,[ \t]*(?:PK|FK|UK))*))?(?:[ \t]+"(?<comment>[^"]*)")?$`, 'u');
const unsupported = new Set(['subgraph', 'end', 'style', 'class', 'classDef', 'click', 'accTitle', 'accDescr', 'direction', 'erDiagram']);
const leftCardinalities: Readonly<Record<string, Cardinality>> = { '|o': '0..1', '||': '1', '}o': '0..*', '}|': '1..*' };
const rightCardinalities: Readonly<Record<string, Cardinality>> = { 'o|': '0..1', '||': '1', 'o{': '0..*', '|{': '1..*' };

function fail(line: number, message: string): never {
  throw new Error(`Ligne ${line} — ${message}`);
}

function lines(source: string) {
  return source.replace(/^\uFEFF/u, '').split(/\r\n?|\n/u);
}

function statementOf(raw: string, line?: number) {
  let quoted = false;
  for (let index = 0; index < raw.length; index++) {
    if (raw[index] === '"') quoted = !quoted;
    else if (!quoted && raw.startsWith('%%', index)) {
      if (!raw.startsWith('%%{', index)) return raw.slice(0, index).trim();
      if (line !== undefined) fail(line, 'Les directives Mermaid ne sont pas prises en charge.');
      return raw.trim();
    }
  }
  return raw.trim();
}

function unquote(token: string) {
  return token.startsWith('"') ? token.slice(1, -1) : token;
}

function readText(value: string, maximum: number, line: number, name: string) {
  const characters = [...value];
  if (!value.trim() || characters.length > maximum || characters.some(char => !isMermaidLabelCodePoint(char.codePointAt(0)!))) {
    fail(line, `${name} doit contenir de 1 à ${maximum} caractères valides.`);
  }
  return value;
}

function readEntityName(token: string, line: number) {
  if (unsupported.has(token)) fail(line, 'Instruction indisponible dans cet import entité-relation.');
  return readText(unquote(token), mermaidErLimits.name, line, 'Le nom de l’entité');
}

export function isMermaidEr(source: string) {
  for (const raw of lines(source.slice(0, mermaidSourceLimit + 1))) {
    const statement = statementOf(raw);
    if (statement) return /^erDiagram(?:[ \t]|$)/u.test(statement);
  }
  return false;
}

export function parseMermaidEr(source: string): MermaidErDiagram {
  if (source.length > mermaidSourceLimit || new TextEncoder().encode(source).byteLength > mermaidSourceLimit) {
    fail(1, 'Le texte dépasse la limite de 64 Kio.');
  }

  const entities = new Map<string, MermaidErEntity>();
  const aliases = new Map<string, string>();
  const relations: MermaidErRelation[] = [];
  const pairs = new Map<string, number>();
  const declaredBlocks = new Set<string>();
  let block: { entity: MermaidErEntity; line: number } | undefined;
  let attributeCount = 0;
  let direction: MermaidDirection = 'TB';
  let directionSeen = false;
  let headerSeen = false;

  function addEntity(token: string, line: number) {
    const id = readEntityName(token, line);
    const previous = entities.get(id);
    if (previous) return previous;
    if (entities.size === mermaidErLimits.entities) fail(line, `Le diagramme dépasse ${mermaidErLimits.entities} entités.`);
    const entity: MermaidErEntity = { id, label: id, attributes: [] };
    entities.set(id, entity);
    return entity;
  }

  for (const [index, raw] of lines(source).entries()) {
    const line = index + 1;
    const statement = statementOf(raw, line);
    if (!statement) continue;
    if (!headerSeen) {
      if (statement !== 'erDiagram') fail(line, 'Indiquez erDiagram sur sa propre ligne.');
      headerSeen = true;
      continue;
    }
    if (block) {
      if (statement === '}') {
        block = undefined;
        continue;
      }
      const fields = attribute.exec(statement)?.groups;
      if (!fields) fail(line, 'Indiquez le type et le nom de l’attribut, puis ses clés et son commentaire éventuels.');
      const name = readText(fields.name.replace(/^\*/u, ''), mermaidErLimits.attribute, line, 'Le nom de l’attribut');
      const type = readText(fields.type, mermaidErLimits.type, line, 'Le type de l’attribut');
      const keys = (fields.keys?.split(/[ \t]*,[ \t]*/u) ?? []) as AttributeKey[];
      if (new Set(keys).size !== keys.length) fail(line, 'Une clé d’attribut ne peut être indiquée qu’une fois.');
      if (fields.name.startsWith('*') && !keys.includes('PK')) keys.unshift('PK');
      const comment = fields.comment ? readText(fields.comment, mermaidErLimits.comment, line, 'Le commentaire') : undefined;
      if (block.entity.attributes.some(entry => entry.name === name)) fail(line, 'Cet attribut existe déjà dans cette entité.');
      if (block.entity.attributes.length === mermaidErLimits.attributesPerEntity || attributeCount === mermaidErLimits.attributes) {
        fail(line, `Gardez au plus ${mermaidErLimits.attributesPerEntity} attributs par entité et ${mermaidErLimits.attributes} par diagramme.`);
      }
      block.entity.attributes.push({ type, name, keys, ...(comment !== undefined && { comment }) });
      attributeCount++;
      continue;
    }
    const orientation = /^direction[ \t]+(TB|BT|LR|RL)$/u.exec(statement)?.[1];
    if (orientation) {
      if (directionSeen) fail(line, 'Indiquez une seule direction pour le diagramme.');
      directionSeen = true;
      direction = orientation as MermaidDirection;
      continue;
    }
    const edge = relationship.exec(statement)?.groups;
    if (edge) {
      if (relations.length === mermaidErLimits.relations) fail(line, `Le diagramme dépasse ${mermaidErLimits.relations} relations.`);
      const from = addEntity(edge.from, line).id;
      const to = addEntity(edge.to, line).id;
      const pair = connectionPairKey(from, to);
      const count = (pairs.get(pair) ?? 0) + 1;
      if (count > mermaidErLimits.relationsPerPair) fail(line, `Gardez au plus ${mermaidErLimits.relationsPerPair} relations entre les mêmes entités.`);
      pairs.set(pair, count);
      relations.push({ from, to, fromCardinality: leftCardinalities[edge.left], toCardinality: rightCardinalities[edge.right],
        identifying: edge.operator === '--', role: readText(unquote(edge.role), mermaidErLimits.role, line, 'Le rôle de la relation') });
      continue;
    }
    const node = declaration.exec(statement)?.groups;
    if (!node) fail(line, 'Indiquez une entité ou une relation avec ses deux cardinalités symboliques et son rôle.');
    const entity = addEntity(node.id, line);
    if (node.alias !== undefined) {
      const alias = readText(unquote(node.alias), mermaidErLimits.name, line, 'L’alias de l’entité');
      if (aliases.has(entity.id) && aliases.get(entity.id) !== alias) fail(line, 'Cette entité possède déjà un autre alias.');
      aliases.set(entity.id, alias);
      entity.label = alias;
    }
    if (node.block !== undefined) {
      if (declaredBlocks.has(entity.id)) fail(line, 'Cette entité possède déjà un bloc d’attributs.');
      declaredBlocks.add(entity.id);
      if (node.block === '{') block = { entity, line };
    }
  }
  if (block) fail(block.line, 'Fermez le bloc d’attributs avec une accolade.');
  if (!headerSeen) fail(1, 'Indiquez erDiagram sur sa propre ligne.');
  if (!entities.size) fail(1, 'Ajoutez au moins une entité au diagramme.');
  return { direction, entities: [...entities.values()], relations };
}
