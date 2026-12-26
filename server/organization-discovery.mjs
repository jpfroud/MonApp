import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { named, phrase } from './phrase.mjs';

const maximumRules = 100;
const maximumRulePhrases = 20;
const maximumTotalPhrases = 500;
const maximumTextLength = 80;
const ruleIdPattern = /^[a-z0-9_-]{1,64}$/u;
const phrasePattern = /^[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:[ '\u2019\u2010\u2011-][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*$/u;
const prohibitedText = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;
const discoveryObjectTypes = new Set(['sticky', 'text', 'rect', 'ellipse', 'code', 'document', 'chart', 'frame', 'card', 'table', 'line', 'arrow', 'connector']);

export const organizationDiscoverySchema = `
  CREATE TABLE IF NOT EXISTS organization_discovery (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version >= 1),
    rules TEXT NOT NULL CHECK (json_valid(rules) AND json_type(rules) = 'array')
  ) STRICT, WITHOUT ROWID;
`;

function exactFields(input, keys, optional = []) {
  const record = requireRecord(input);
  if (keys.some(key => !Object.hasOwn(record, key)) || Object.keys(record).some(key => !keys.includes(key) && !optional.includes(key))) {
    throw invalid('Les champs de la détection sont invalides.');
  }
  return record;
}

function discoveryText(value, label) {
  if (typeof value !== 'string' || !value.isWellFormed() || prohibitedText.test(value)) throw invalid(phrase('{name} invalide.', { name: named(label) }));
  const normalized = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!normalized.length || normalized.length > maximumTextLength) {
    throw invalid(phrase('{label} doit contenir de 1 à {max} caractères.', { label: named(label), max: maximumTextLength }));
  }
  return normalized;
}

function normalizeRules(input) {
  if (!Array.isArray(input) || input.length > maximumRules) throw invalid(phrase('La détection accepte au plus {max} règles.', { max: maximumRules }));
  const ids = new Set();
  let totalPhrases = 0;
  return Array.from(input, candidate => {
    const { id, name, phrases, objectTypes, minimumLabelId } = exactFields(candidate, ['id', 'name', 'phrases', 'objectTypes'], ['minimumLabelId']);
    if (typeof id !== 'string' || !ruleIdPattern.test(id) || ids.has(id)) throw invalid('L’identifiant de chaque règle doit être valide et unique.');
    ids.add(id);
    if (minimumLabelId != null && (typeof minimumLabelId !== 'string' || !ruleIdPattern.test(minimumLabelId))) {
      throw invalid('L’identifiant du niveau conseillé est invalide.');
    }
    if (!Array.isArray(phrases) || phrases.length < 1 || phrases.length > maximumRulePhrases) {
      throw invalid(phrase('Chaque règle doit contenir de 1 à {max} expressions.', { max: maximumRulePhrases }));
    }
    totalPhrases += phrases.length;
    if (totalPhrases > maximumTotalPhrases) throw invalid(phrase('La détection accepte au plus {max} expressions.', { max: maximumTotalPhrases }));
    if (!Array.isArray(objectTypes) || objectTypes.length > discoveryObjectTypes.size ||
      Array.from(objectTypes).some(type => !discoveryObjectTypes.has(type)) || new Set(objectTypes).size !== objectTypes.length) {
      throw invalid('Les types d’objets de la règle sont invalides.');
    }
    const normalizedPhrases = Array.from(phrases, value => {
      const phrase = discoveryText(value, 'L’expression');
      if (!phrasePattern.test(phrase)) throw invalid('Utilisez des mots séparés par un espace, une apostrophe ou un trait d’union.');
      return phrase;
    });
    return { id, name: discoveryText(name, 'Le nom de la règle'), phrases: normalizedPhrases, objectTypes: [...objectTypes],
      ...(minimumLabelId && { minimumLabelId }) };
  });
}

function discoveryState(row) {
  return row ? { version: row.version, rules: JSON.parse(row.rules) } : { version: 0, rules: [] };
}

function discoveryChanged() {
  return new RequestError(409, 'discovery_changed', 'Les règles de détection ont changé. Actualisez-les puis réessayez.');
}

export function createOrganizationDiscovery(db) {
  const organization = db.prepare('SELECT 1 FROM organizations WHERE id = ?');
  const config = db.prepare('SELECT version, rules FROM organization_discovery WHERE organization_id = ?');
  const published = db.prepare(`SELECT published_version, published FROM organization_classifications
    WHERE organization_id = ? AND published IS NOT NULL`);
  const ruleLevelReferences = db.prepare(`SELECT json_extract(rule.value, '$.minimumLabelId') AS labelId, COUNT(*) AS rules
    FROM organization_discovery c CROSS JOIN json_each(c.rules) rule
    WHERE c.organization_id = ? AND json_type(rule.value, '$.minimumLabelId') = 'text' GROUP BY labelId`);
  const insert = db.prepare('INSERT INTO organization_discovery (organization_id, version, rules) VALUES (?, 1, ?) RETURNING version, rules');
  const update = db.prepare(`UPDATE organization_discovery SET version = version + 1, rules = ?
    WHERE organization_id = ? AND version = ? RETURNING version, rules`);
  const countMatches = db.prepare(`
    WITH scope AS MATERIALIZED (
      SELECT COALESCE(c.version, 0) AS version, COALESCE(c.rules, '[]') AS rules, b.revision AS boardRevision,
        COALESCE(catalog.published_version, 0) AS catalogVersion, catalog.published, assignment.label_id AS currentLabel,
        COALESCE(assignment.version, 0) AS classificationVersion,
        COALESCE(generation.version, 0) AS textGeneration, COALESCE(searchState.version, 0) AS indexVersion
      FROM organization_boards l JOIN boards b ON b.id = l.board_id AND b.archived = 0
      LEFT JOIN organization_discovery c ON c.organization_id = l.organization_id
      LEFT JOIN organization_classifications catalog ON catalog.organization_id = l.organization_id
      LEFT JOIN board_classifications assignment ON assignment.board_id = l.board_id AND assignment.organization_id = l.organization_id
      LEFT JOIN library_search_object_generations generation ON generation.board_id = l.board_id
      LEFT JOIN library_search_state searchState ON searchState.id = 1
      WHERE l.board_id = @boardId AND l.organization_id = @organizationId
    ), bounds AS MATERIALIZED (
      SELECT MIN(document_id) AS first_id, MAX(document_id) AS last_id FROM library_search_documents
      WHERE board_id = @boardId AND kind = 'object'
    ), levels AS MATERIALIZED (
      SELECT CAST(level.key AS INTEGER) + 1 AS rank, json_extract(level.value, '$.id') AS id,
        json_extract(level.value, '$.name') AS name, json_extract(level.value, '$.color') AS color
      FROM scope CROSS JOIN json_each(scope.published, '$.labels') level
    ), queries AS MATERIALIZED (
      SELECT rule.key AS ordinal, json_extract(rule.value, '$.objectTypes') AS types, levels.rank,
        (SELECT group_concat('"' || replace(phrase.value, '"', '""') || '"', ' OR ')
          FROM json_each(rule.value, '$.phrases') AS phrase) AS expression
      FROM scope CROSS JOIN json_each(scope.rules) AS rule
      LEFT JOIN levels ON levels.id = json_extract(rule.value, '$.minimumLabelId')
    ), counts AS (
      SELECT COUNT(DISTINCT q.ordinal) AS matchedRules, COUNT(DISTINCT d.source_id) AS matchedObjects, MAX(q.rank) AS highestRank
      FROM queries q CROSS JOIN bounds x CROSS JOIN library_search_fts
      JOIN library_search_documents d ON d.document_id = library_search_fts.rowid AND d.board_id = @boardId AND d.kind = 'object'
      JOIN board_objects o ON o.board_id = d.board_id AND o.id = d.source_id AND o.deleted = 0
      WHERE library_search_fts MATCH q.expression AND library_search_fts.rowid BETWEEN x.first_id AND x.last_id
        AND (json_array_length(q.types) = 0 OR json_extract(o.payload, '$.type') IN (SELECT value FROM json_each(q.types)))
    )
    SELECT scope.version, counts.matchedRules, counts.matchedObjects, scope.catalogVersion, scope.boardRevision,
      scope.classificationVersion, scope.textGeneration, scope.indexVersion,
      suggested.id, suggested.name, suggested.color, suggested.rank, COALESCE(current.rank, 0) AS currentRank
    FROM scope CROSS JOIN counts LEFT JOIN levels suggested ON suggested.rank = counts.highestRank
    LEFT JOIN levels current ON current.id = scope.currentLabel`);

  function readRow(organizationId) {
    if (!organization.get(identifier(organizationId))) throw new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
    return config.get(organizationId);
  }

  function readPublished(organizationId) {
    const row = published.get(organizationId);
    if (!row) return null;
    return { version: row.published_version, labels: JSON.parse(row.published).labels.map(({ id, name, color }) => ({ id, name, color })) };
  }

  function scanSnapshot(boardId, organizationId) {
    if (typeof organizationId !== 'string') throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    const counted = countMatches.get({ boardId: identifier(boardId), organizationId: identifier(organizationId) });
    if (!counted) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    const { version, matchedRules, matchedObjects, id, name, color, rank, currentRank,
      catalogVersion, boardRevision, classificationVersion, textGeneration, indexVersion } = counted;
    return {
      result: { version, matchedRules, matchedObjects, ...(id && { suggestion: { id, name, color, rank, currentRank, catalogVersion, boardRevision } }) },
      snapshot: { boardRevision, catalogVersion, classificationVersion, textGeneration, indexVersion },
    };
  }

  return {
    read(organizationId) {
      return discoveryState(readRow(organizationId));
    },
    published: readPublished,
    levelReferences(organizationId) {
      return ruleLevelReferences.iterate(organizationId);
    },
    save(organizationId, input) {
      if (!db.isTransaction) throw new Error('Une modification de la détection exige une transaction SQLite.');
      const { expectedVersion, rules, catalogVersion } = exactFields(input, ['expectedVersion', 'rules'], ['catalogVersion']);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw invalid('La version des règles de détection est invalide.');
      const current = readRow(organizationId);
      if (expectedVersion !== (current?.version ?? 0)) throw discoveryChanged();
      const normalized = normalizeRules(rules);
      const mapped = normalized.filter(rule => rule.minimumLabelId);
      if (mapped.length || catalogVersion !== undefined) {
        if (!Number.isSafeInteger(catalogVersion) || catalogVersion < 0) throw invalid('La version du catalogue publié est requise.');
        const catalog = readPublished(organizationId);
        if (catalogVersion !== (catalog?.version ?? 0)) {
          throw new RequestError(409, 'discovery_catalog_changed', 'Le catalogue publié a changé. Actualisez les règles puis réessayez.');
        }
        const ids = new Set(catalog?.labels.map(label => label.id));
        if (mapped.some(rule => !ids.has(rule.minimumLabelId))) {
          throw new RequestError(409, 'discovery_level_unavailable', 'Choisissez un niveau du catalogue publié.');
        }
      }
      const encoded = JSON.stringify(normalized);
      if (encoded === (current?.rules ?? '[]')) return { discovery: discoveryState(current), changed: false };
      const updated = current ? update.get(encoded, organizationId, expectedVersion) : insert.get(organizationId, encoded);
      if (!updated) throw discoveryChanged();
      return { discovery: discoveryState(updated), changed: true };
    },
    scan(boardId, organizationId) {
      return scanSnapshot(boardId, organizationId).result;
    },
    scanSnapshot,
  };
}
