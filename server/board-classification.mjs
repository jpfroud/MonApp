import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { archiveRecoveryWindow } from './board-archive.mjs';
import { classificationImpact } from './classification-impact.mjs';
import { named, phrase } from './phrase.mjs';

const labelIdPattern = /^[a-z0-9_-]{1,64}$/u;
const colors = new Set(['neutral', 'teal', 'blue', 'amber', 'violet', 'red']);
const maximumLabels = 30;
const urlLimit = 2048;
const prohibitedText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;

export const boardClassificationSchema = `
  CREATE TABLE IF NOT EXISTS organization_classifications (
    organization_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    version INTEGER NOT NULL CHECK (version >= 0),
    published_version INTEGER NOT NULL CHECK (published_version >= 0 AND published_version <= version),
    published TEXT CHECK (published IS NULL OR json_valid(published)),
    draft TEXT CHECK (draft IS NULL OR json_valid(draft))
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS board_classifications (
    board_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 0),
    label_id TEXT CHECK (length(label_id) BETWEEN 1 AND 64 AND label_id NOT GLOB '*[^a-z0-9_-]*'),
    FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards(organization_id, board_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_classifications_by_label ON board_classifications(organization_id, label_id)
    WHERE label_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS board_automatic_classifications (
    board_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    base_label_id TEXT CHECK (length(base_label_id) BETWEEN 1 AND 64 AND base_label_id NOT GLOB '*[^a-z0-9_-]*'),
    FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards(organization_id, board_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_automatic_classifications_by_floor
    ON board_automatic_classifications(organization_id, base_label_id) WHERE base_label_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS board_classification_manual_overrides (
    board_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    basis TEXT NOT NULL CHECK (length(basis) BETWEEN 1 AND 120),
    FOREIGN KEY (organization_id, board_id) REFERENCES organization_boards(organization_id, board_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS space_classification_defaults (
    space_id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version >= 1),
    label_id TEXT CHECK (length(label_id) BETWEEN 1 AND 64 AND label_id NOT GLOB '*[^a-z0-9_-]*'),
    FOREIGN KEY (organization_id, space_id) REFERENCES private_spaces(organization_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS space_classification_defaults_by_label ON space_classification_defaults(organization_id, label_id)
    WHERE label_id IS NOT NULL;
`;

function catalogChanged() {
  return new RequestError(409, 'classification_catalog_changed', 'Le catalogue de classification a changé. Actualisez-le puis réessayez.');
}

function boardChanged() {
  return new RequestError(409, 'board_classification_changed', 'La classification du tableau a changé. Actualisez le tableau puis réessayez.');
}

function spaceChanged() {
  return new RequestError(409, 'space_classification_changed', 'Le niveau par défaut du salon a changé. Actualisez-le puis réessayez.');
}

function unavailableLabel() {
  return new RequestError(409, 'classification_label_unavailable', 'Ce niveau ne figure plus dans le catalogue publié. Choisissez un niveau disponible.');
}

function fields(input, expected, optional = []) {
  const record = requireRecord(input);
  const keys = Object.keys(record);
  if (expected.some(key => !keys.includes(key)) || keys.some(key => !expected.includes(key) && !optional.includes(key))) {
    throw invalid('Les champs de classification sont invalides.');
  }
  return record;
}

function versionNumber(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalid('La version de classification est invalide.');
  return value;
}

function labelId(value) {
  if (typeof value !== 'string' || !labelIdPattern.test(value)) throw invalid('L’identifiant du niveau de classification est invalide.');
  return value;
}

function cleanText(value, limit, name, { required = false, singleLine = false } = {}) {
  if (typeof value !== 'string' || !value.isWellFormed() || prohibitedText.test(value)) throw invalid(phrase('{name} invalide.', { name: named(name) }));
  const normalized = value.normalize('NFC').replace(/\r\n?/gu, '\n').trim();
  const text = singleLine ? normalized.replace(/\s+/gu, ' ') : normalized;
  if (text.length > limit || required && !text.length) {
    throw invalid(required ? phrase('{name} doit contenir entre 1 et {max} caractères.', { name: named(name), max: limit })
      : phrase('{name} doit contenir au plus {max} caractères.', { name: named(name), max: limit }));
  }
  return text;
}

function guideline(value) {
  if (value === null) return null;
  if (typeof value === 'string' && value.length <= urlLimit && /^https:\/\//iu.test(value) && !/[\s\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)) {
    try {
      const url = new URL(value);
      const authority = value.slice('https://'.length).split(/[/?#]/u, 1)[0];
      if (url.protocol === 'https:' && authority && !authority.includes('@') && !url.username && !url.password && url.href.length <= urlLimit) return url.href;
    } catch {
      // A failed URL parse is handled by the common input error.
    }
  }
  throw invalid('Le lien de référence doit être une adresse HTTPS de 2 048 caractères maximum, sans identifiants incorporés.');
}

function normalizeCatalog(input) {
  const { labels, defaultId } = fields(input, ['labels', 'defaultId']);
  if (!Array.isArray(labels) || labels.length < 1 || labels.length > maximumLabels) {
    throw invalid(phrase('Le catalogue doit contenir de 1 à {max} niveaux de classification.', { max: maximumLabels }));
  }
  const ids = new Set();
  const names = new Set();
  const normalized = Array.from(labels, candidate => {
    const item = fields(candidate, ['id', 'name', 'description', 'color', 'guidelineUrl'], ['restrictReplication']);
    const id = labelId(item.id);
    const name = cleanText(item.name, 48, 'Le nom du niveau', { required: true, singleLine: true });
    const key = name.toLocaleLowerCase('fr');
    if (ids.has(id) || names.has(key)) throw invalid('Les identifiants et les noms des niveaux doivent être uniques.');
    if (!colors.has(item.color)) throw invalid('La couleur de classification est invalide.');
    const restrictReplication = Object.hasOwn(item, 'restrictReplication') ? item.restrictReplication : false;
    if (typeof restrictReplication !== 'boolean') throw invalid('La restriction de réplication doit être un booléen.');
    ids.add(id);
    names.add(key);
    return { id, name, description: cleanText(item.description, 240, 'La description'), color: item.color, guidelineUrl: guideline(item.guidelineUrl),
      ...(restrictReplication && { restrictReplication: true }) };
  });
  if (defaultId !== null && !ids.has(labelId(defaultId))) throw invalid('Le niveau par défaut doit figurer dans le catalogue.');
  return { labels: normalized, defaultId };
}

function state(row) {
  return row ? {
    version: row.version,
    publishedVersion: row.published_version,
    published: JSON.parse(row.published),
    draft: JSON.parse(row.draft),
  } : { version: 0, publishedVersion: 0, published: null, draft: null };
}

export function classificationWithFloor(label, floor) {
  return label && floor?.restrictReplication === true && label.restrictReplication !== true
    ? { ...label, restrictReplication: true } : label;
}

function labelFor(classification) {
  const label = classification.labels.find(candidate => candidate.id === classification.labelId) ?? null;
  const floor = classification.automatic && classification.labels.find(candidate => candidate.id === classification.automatic.baseLabelId);
  return classificationWithFloor(label, floor);
}

function publishedLabelIndex(published) {
  return new Map(JSON.parse(published).labels.map(label => [label.id, label]));
}

export function createBoardClassification(db, { archiveNow = Date.now, discoveryLevelReferences = () => [], ownerRules = () => ({ aiBlocks: () => false, visitorsAdmit: () => false }) } = {}) {
  const organization = db.prepare('SELECT 1 FROM organizations WHERE id = ?');
  const catalogByOrg = db.prepare('SELECT * FROM organization_classifications WHERE organization_id = ?');
  const publishedCatalogs = db.prepare(`SELECT organization_id, published FROM organization_classifications
    WHERE published IS NOT NULL AND organization_id IN (SELECT value FROM json_each(?))`);
  const insertCatalog = db.prepare(`INSERT INTO organization_classifications (organization_id, version, published_version, draft)
    VALUES (?, 1, 0, ?) RETURNING *`);
  const updateDraft = db.prepare(`UPDATE organization_classifications SET draft = ?, version = version + 1
    WHERE organization_id = ? AND version = ? RETURNING *`);
  const publishCatalog = db.prepare(`UPDATE organization_classifications SET published = draft, draft = NULL,
    version = version + 1, published_version = published_version + 1 WHERE organization_id = ? AND version = ? RETURNING *`);
  const classificationUsage = db.prepare(`SELECT label_id, SUM(active) AS active, SUM(recoverable) AS recoverable, SUM(spaces) AS spaces
    FROM (
      SELECT c.label_id, b.archived = 0 AS active, b.archived = 1 AS recoverable, 0 AS spaces
      FROM (
        SELECT board_id, label_id FROM board_classifications WHERE organization_id = @organizationId AND label_id IS NOT NULL
        UNION
        SELECT board_id, base_label_id FROM board_automatic_classifications WHERE organization_id = @organizationId AND base_label_id IS NOT NULL
      ) c JOIN boards b ON b.id = c.board_id JOIN board_members opened ON opened.board_id = b.id AND opened.user_id = @reader LEFT JOIN board_archive_dates a ON a.board_id = b.id
      WHERE b.archived = 0 OR a.archived_at IS NULL OR a.archived_at > @cutoff
      UNION ALL
      SELECT label_id, 0, 0, 1 FROM space_classification_defaults WHERE organization_id = @organizationId AND label_id IS NOT NULL
    ) GROUP BY label_id`);
  // Archivés ou non, retrouvables ou non : le nombre de tableaux fermés ne dépend que des accès.
  const closedBoards = `FROM organization_boards scope LEFT JOIN board_classifications a ON a.board_id = scope.board_id AND a.organization_id = scope.organization_id
    LEFT JOIN board_automatic_classifications automatic ON automatic.board_id = scope.board_id AND automatic.organization_id = scope.organization_id
    WHERE scope.organization_id = @organizationId AND NOT EXISTS (SELECT 1 FROM board_members opened WHERE opened.board_id = scope.board_id AND opened.user_id = @reader)`;
  const closedCount = db.prepare(`SELECT count(*) AS count ${closedBoards}`);
  const closedLevels = db.prepare(`SELECT scope.board_id, a.label_id, COALESCE(a.version, 0) AS version, automatic.board_id IS NOT NULL AS automatic, automatic.base_label_id ${closedBoards}
    AND (a.label_id IS NOT NULL OR automatic.base_label_id IS NOT NULL)`);
  const boardScope = db.prepare('SELECT 1 FROM organization_boards WHERE board_id = ? AND organization_id = ?');
  const openBoardLabels = db.prepare(`SELECT scope.board_id, assignment.label_id, automatic.base_label_id
    FROM json_each(?) AS room CROSS JOIN organization_boards scope ON scope.board_id = room.value
    JOIN boards board ON board.id = scope.board_id AND board.archived = 0
    LEFT JOIN board_classifications assignment ON assignment.board_id = scope.board_id AND assignment.organization_id = scope.organization_id
    LEFT JOIN board_automatic_classifications automatic ON automatic.board_id = scope.board_id AND automatic.organization_id = scope.organization_id
    WHERE scope.organization_id = ?`);
  const spaceWithCatalog = db.prepare(`SELECT COALESCE(d.version, 0) AS version, d.label_id,
    COALESCE(c.published_version, 0) AS catalog_version, c.published FROM private_spaces s
    LEFT JOIN space_classification_defaults d ON d.space_id = s.id AND d.organization_id = s.organization_id
    LEFT JOIN organization_classifications c ON c.organization_id = s.organization_id
    WHERE s.id = ? AND s.organization_id = ?`);
  const addSpace = db.prepare('INSERT INTO space_classification_defaults (space_id, organization_id, version, label_id) VALUES (?, ?, 1, ?)');
  const updateSpace = db.prepare(`UPDATE space_classification_defaults SET label_id = ?, version = version + 1
    WHERE space_id = ? AND organization_id = ? AND version = ?`);
  const boardWithCatalog = db.prepare(`SELECT a.board_id AS classification_board_id, a.label_id, COALESCE(a.version, 0) AS version,
    automatic.board_id AS automatic_board_id, automatic.base_label_id,
    COALESCE(c.published_version, 0) AS catalog_version, c.published, d.label_id AS space_default FROM organization_boards b
    LEFT JOIN board_classifications a ON a.board_id = b.board_id AND a.organization_id = b.organization_id
    LEFT JOIN board_automatic_classifications automatic ON automatic.board_id = b.board_id AND automatic.organization_id = b.organization_id
    LEFT JOIN organization_classifications c ON c.organization_id = b.organization_id
    LEFT JOIN space_classification_defaults d ON d.space_id = b.space_id AND d.organization_id = b.organization_id
    WHERE b.board_id = ? AND b.organization_id = ?`);
  const addBoard = db.prepare('INSERT INTO board_classifications (board_id, organization_id, version, label_id) VALUES (?, ?, ?, ?)');
  const updateBoard = db.prepare(`UPDATE board_classifications SET label_id = ?, version = version + 1
    WHERE board_id = ? AND organization_id = ? AND version = ?`);
  const keepFloor = db.prepare(`INSERT INTO board_automatic_classifications (board_id, organization_id, base_label_id) VALUES (?, ?, ?)
    ON CONFLICT (board_id) DO NOTHING`);
  const raiseFloor = db.prepare('UPDATE board_automatic_classifications SET base_label_id = ? WHERE board_id = ? AND organization_id = ?');
  const clearFloor = db.prepare('DELETE FROM board_automatic_classifications WHERE board_id = ? AND organization_id = ?');

  function requireTransaction() {
    if (!db.isTransaction) throw new Error('Une modification de classification exige une transaction SQLite.');
  }

  function catalogRow(organizationId) {
    if (!organization.get(identifier(organizationId))) throw new RequestError(404, 'organization_not_found', 'Organisation introuvable.');
    return catalogByOrg.get(organizationId);
  }

  function activeBoardAssignments(organizationId, boardIds) {
    return openBoardLabels.all(JSON.stringify([...boardIds]), organizationId);
  }

  function currentCatalog(organizationId, expectedVersion) {
    requireTransaction();
    const expected = versionNumber(expectedVersion);
    const row = catalogRow(organizationId);
    if ((row?.version ?? 0) !== expected) throw catalogChanged();
    return row;
  }

  function boardState(boardId, organizationId) {
    if (typeof organizationId !== 'string') throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    const row = boardWithCatalog.get(identifier(boardId), identifier(organizationId));
    if (!row) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
    const catalog = JSON.parse(row.published);
    const classification = { version: row.version, catalogVersion: row.catalog_version, labelId: row.label_id, labels: catalog?.labels ?? [] };
    if (row.automatic_board_id) {
      classification.automatic = { baseLabelId: row.base_label_id,
        restrictReplication: classification.labels.some(label => label.id === row.base_label_id && label.restrictReplication === true) };
    }
    return { configured: Boolean(row.classification_board_id), defaultId: row.space_default ?? catalog?.defaultId ?? null, classification };
  }

  function writeAssignment(boardId, organizationId, configured, expected, next) {
    if (configured) {
      if (!updateBoard.run(next, boardId, organizationId, expected).changes) throw boardChanged();
    } else addBoard.run(boardId, organizationId, 1, next);
  }

  function spaceState(spaceId, organizationId) {
    const row = spaceWithCatalog.get(identifier(spaceId), identifier(organizationId));
    if (!row) throw new RequestError(404, 'space_not_found', 'Salon introuvable.');
    const catalog = JSON.parse(row.published);
    return { version: row.version, catalogVersion: row.catalog_version, overrideId: row.label_id,
      organizationDefaultId: catalog?.defaultId ?? null, labels: catalog?.labels ?? [] };
  }

  function updatedCatalog(row) {
    if (!row) throw catalogChanged();
    return state(row);
  }

  /** Seul un catalogue qui retire un niveau restreint sans en garder aucun est concerné : ni le contenu ni le niveau d’un tableau fermé n’y entre. */
  function dropsLastRestriction({ published, draft }) {
    const kept = [...publishedLabelIndex(draft).values()];
    return !kept.some(label => label.restrictReplication === true)
      && [...publishedLabelIndex(published ?? '{"labels":[]}').values()].some(label => label.restrictReplication === true && !kept.some(({ id }) => id === label.id));
  }

  /**
   * Un tableau fermé à qui publie ne retient pas la publication : le refus dirait quel niveau son contenu a reçu. Son niveau retiré monte au
   * suivant qui reste, restreint s’il l’était. Rend ce qui a changé, pour le journal de ceux qui ouvrent ces tableaux.
   */
  function heirs({ published, draft }) {
    const before = [...publishedLabelIndex(published ?? '{"labels":[]}').values()];
    const after = [...publishedLabelIndex(draft).values()];
    const kept = new Map(after.map(label => [label.id, label]));
    return { before, kept, heir(id) {
      if (id === null || kept.has(id)) return id;
      const rank = before.findIndex(label => label.id === id);
      const strict = before[rank]?.restrictReplication === true;
      const fits = label => kept.has(label.id) && (!strict || kept.get(label.id).restrictReplication === true);
      return (rank < 0 ? undefined : before.slice(rank + 1).find(fits))?.id ?? after.findLast(label => !strict || label.restrictReplication === true)?.id ?? null;
    } };
  }

  /**
   * Un niveau retiré dont l’héritier rouvrirait l’IA ou les liens visiteurs, que seul le propriétaire de l’espace règle. Le catalogue et ces
   * réglages en décident seuls : la réponse est la même que des tableaux fermés portent ce niveau ou non.
   */
  function loosensOwnerRules(organizationId, current) {
    const { before, kept, heir } = heirs(current);
    const removed = before.filter(({ id }) => !kept.has(id));
    if (!removed.length) return false;
    const { aiBlocks, visitorsAdmit } = ownerRules(organizationId);
    return removed.some(({ id }) => aiBlocks(id) && !aiBlocks(heir(id)) || !visitorsAdmit(id) && visitorsAdmit(heir(id)));
  }

  /** Ce que l’ancien état interdisait et que le nouveau permet : copier et sortir le contenu, l’IA, les visiteurs. Un plancher interdit autant que le niveau affiché. */
  function liftedRestrictions(organizationId, before, after) {
    const { aiBlocks, visitorsAdmit } = ownerRules(organizationId);
    // Sans niveau, un tableau attend son classement : il ne refuse les visiteurs que si aucun niveau ne les admet. Le premier niveau ne lève donc rien,
    // et retirer celui qui les refuse compte.
    const refuses = id => id === null ? !before.labels.some(label => visitorsAdmit(label.id)) : !visitorsAdmit(id);
    const closed = classification => {
      const { labelId: id, automatic } = classification, floor = automatic?.baseLabelId ?? null;
      return { copy: labelFor(classification)?.restrictReplication === true, ai: aiBlocks(id) || floor !== null && aiBlocks(floor), visitors: refuses(id) || floor !== null && refuses(floor) };
    };
    const [then, now] = [closed(before), closed(after)];
    return Object.keys(then).filter(name => then[name] && !now[name]);
  }

  function raiseClosed(organizationId, reader, current) {
    const { before, kept, heir } = heirs(current);
    const moved = [];
    for (const { board_id: boardId, label_id: labelId, version, automatic, base_label_id: baseId } of closedLevels.all({ organizationId, reader })) {
      const [next, base] = [heir(labelId), heir(baseId)];
      if (automatic && base !== baseId) raiseFloor.run(base, boardId, organizationId);
      if (next === labelId) continue;
      updateBoard.run(next, boardId, organizationId, version);
      moved.push({ boardId, previous: before.find(label => label.id === labelId) ?? { id: labelId, name: labelId }, label: kept.get(next) ?? null });
    }
    return moved;
  }

  function impactFor(organizationId, current, reader) {
    const catalog = state(current);
    const counts = new Map();
    if (catalog.draft) {
      const scope = { organizationId, reader, cutoff: archiveNow() - archiveRecoveryWindow };
      for (const { label_id, active, recoverable, spaces } of classificationUsage.iterate(scope)) {
        counts.set(label_id, { active, recoverable, spaces });
      }
      for (const { labelId: id, rules } of discoveryLevelReferences(organizationId)) {
        counts.set(id, { ...counts.get(id), rules });
      }
    }
    const closed = closedCount.get({ organizationId, reader }).count;
    return classificationImpact(catalog, counts, { closed, unprotected: closed > 0 && Boolean(current?.draft) && dropsLastRestriction(current) });
  }

  /** Un niveau publié et restreint, gardé sans sa restriction. Le supprimer n’ouvre rien : la publication refuse un niveau encore utilisé. */
  function liftsRestriction({ published, draft }) {
    const kept = publishedLabelIndex(draft);
    return [...publishedLabelIndex(published ?? '{"labels":[]}').values()]
      .some(label => label.restrictReplication === true && kept.has(label.id) && kept.get(label.id).restrictReplication !== true);
  }

  return {
    admin(organizationId) { return state(catalogRow(organizationId)); },
    impact(organizationId, expectedVersion, reader) { return impactFor(organizationId, currentCatalog(organizationId, expectedVersion), reader); },
    save(organizationId, expectedVersion, input) {
      const current = currentCatalog(organizationId, expectedVersion);
      const draft = JSON.stringify(normalizeCatalog(input));
      if (draft === (current?.draft ?? current?.published)) return { state: state(current), changed: false };
      const row = current ? updateDraft.get(draft, organizationId, expectedVersion) : insertCatalog.get(organizationId, draft);
      return { state: updatedCatalog(row), changed: true };
    },
    /** `keepRestrictions` : qui n’est pas propriétaire ne rend pas copiables des tableaux que le propriétaire a protégés. */
    publish(organizationId, expectedVersion, { keepRestrictions = false, reader } = {}) {
      const current = currentCatalog(organizationId, expectedVersion);
      if (!current?.draft) return { state: state(current), changed: false, publishedChanged: false, raised: [] };
      const publishedChanged = current.draft !== current.published;
      if (publishedChanged) {
        if (keepRestrictions && liftsRestriction(current)) {
          throw new RequestError(403, 'classification_restriction_owner_only', 'Seul le propriétaire de l’espace peut lever la restriction de copie d’un niveau.');
        }
        if (keepRestrictions && loosensOwnerRules(organizationId, current)) {
          throw new RequestError(403, 'classification_rules_owner_only', 'Un niveau retiré ferme l’IA ou les liens visiteurs, pas celui qui le remplacerait. Seul le propriétaire de l’espace peut le retirer.');
        }
        const impact = impactFor(organizationId, current, reader);
        if (impact.unprotected) {
          throw new RequestError(409, 'classification_restriction_kept', 'Gardez au moins un niveau qui interdit la copie : des tableaux que vous n’ouvrez pas peuvent en dépendre. Pour s’en passer, le propriétaire de l’espace lève d’abord la restriction, publie, puis retire le niveau.');
        }
        if (impact.blocked) {
          const use = impact.rows.find(row => row.blocked).counts;
          let message = phrase('Un tableau actif ou récupérable utilise encore un niveau indisponible. Réaffectez-le avant de publier.');
          if (use.spaces > 0) message = phrase('Un salon utilise encore un niveau indisponible comme défaut. Modifiez son réglage avant de publier.');
          if (use.rules > 0) message = phrase('Une règle de détection utilise encore un niveau indisponible. Modifiez-la avant de publier.');
          throw new RequestError(409, 'classification_label_in_use', message);
        }
      }
      const raised = publishedChanged ? raiseClosed(organizationId, reader, current) : [];
      const row = publishedChanged ? publishCatalog.get(organizationId, expectedVersion) : updateDraft.get(null, organizationId, expectedVersion);
      return { state: updatedCatalog(row), changed: true, publishedChanged, raised };
    },
    discard(organizationId, expectedVersion) {
      const current = currentCatalog(organizationId, expectedVersion);
      if (!current?.draft) return { state: state(current), changed: false };
      return { state: updatedCatalog(updateDraft.get(null, organizationId, expectedVersion)), changed: true };
    },
    belongsTo(boardId, organizationId) { return typeof organizationId === 'string' && Boolean(boardScope.get(identifier(boardId), identifier(organizationId))); },
    openBoardLabels: activeBoardAssignments,
    labelsForActiveBoards(organizationId, boardIds) {
      const assignments = activeBoardAssignments(organizationId, boardIds);
      if (!assignments.length) return [];
      const catalog = publishedCatalogs.get(JSON.stringify([organizationId]));
      const labels = catalog && publishedLabelIndex(catalog.published);
      return assignments.map(({ board_id, label_id, base_label_id }) => ({
        boardId: board_id,
        label: classificationWithFloor(labels?.get(label_id) ?? null, labels?.get(base_label_id)),
      }));
    },
    read(boardId, organizationId) { return boardState(boardId, organizationId).classification; },
    spaceDefault: spaceState,
    setSpaceDefault(spaceId, organizationId, input) {
      requireTransaction();
      const { expectedVersion, catalogVersion, labelId: requested } = fields(input, ['expectedVersion', 'catalogVersion', 'labelId']);
      const expected = versionNumber(expectedVersion);
      const expectedCatalog = versionNumber(catalogVersion);
      const next = requested === null ? null : labelId(requested);
      const classification = spaceState(spaceId, organizationId);
      if (classification.catalogVersion !== expectedCatalog) throw catalogChanged();
      if (classification.version !== expected) throw spaceChanged();
      const label = classification.labels.find(candidate => candidate.id === next) ?? null;
      if (next !== null && !label) throw unavailableLabel();
      if (classification.overrideId === next) return { classification, changed: false };
      const previous = classification.overrideId === null ? null
        : classification.labels.find(candidate => candidate.id === classification.overrideId)
          ?? { id: classification.overrideId, name: classification.overrideId };
      if (expected === 0) addSpace.run(spaceId, organizationId, next);
      else if (!updateSpace.run(next, spaceId, organizationId, expected).changes) throw spaceChanged();
      return { classification: { ...classification, overrideId: next, version: expected + 1 }, changed: true, previous, label };
    },
    label(boardId, organizationId) {
      return labelFor(boardState(boardId, organizationId).classification);
    },
    delegation(boardId, organizationId) {
      const { classification } = boardState(boardId, organizationId);
      const label = labelFor(classification);
      return {
        labelId: label?.id ?? null,
        restricted: label?.restrictReplication === true,
        version: classification.version,
        catalogVersion: classification.catalogVersion,
        ...(classification.automatic?.baseLabelId && { floorId: classification.automatic.baseLabelId }),
      };
    },
    publishedLabels(organizationIds) {
      const labels = new Map();
      if (organizationIds.size === 0) return labels;
      for (const { organization_id, published } of publishedCatalogs.iterate(JSON.stringify([...organizationIds]))) {
        labels.set(organization_id, publishedLabelIndex(published));
      }
      return labels;
    },
    initialize(boardId, organizationId, copyLabelId, copyFloorId) {
      requireTransaction();
      const { configured, defaultId, classification } = boardState(boardId, organizationId);
      if (configured) return classification;
      const next = copyLabelId === undefined ? defaultId : copyLabelId === null ? null : labelId(copyLabelId);
      if (next !== null && !classification.labels.some(label => label.id === next)) throw unavailableLabel();
      if (copyFloorId != null && !classification.labels.some(label => label.id === copyFloorId)) throw unavailableLabel();
      addBoard.run(boardId, organizationId, 0, next);
      if (copyFloorId !== undefined && copyFloorId !== next) {
        keepFloor.run(boardId, organizationId, copyFloorId);
        return boardState(boardId, organizationId).classification;
      }
      return { ...classification, labelId: next };
    },
    assign(boardId, organizationId, input) {
      requireTransaction();
      const { expectedVersion, catalogVersion, labelId: requested, reason: supplied } = requireRecord(input);
      const expected = versionNumber(expectedVersion);
      const expectedCatalog = versionNumber(catalogVersion);
      const next = requested === null ? null : labelId(requested);
      const reason = supplied == null ? null : cleanText(supplied, 240, 'La justification') || null;
      const { configured, classification } = boardState(boardId, organizationId);
      if (classification.catalogVersion !== expectedCatalog) throw catalogChanged();
      if (classification.version !== expected) throw boardChanged();
      const oldRank = classification.labels.findIndex(label => label.id === classification.labelId);
      const newRank = classification.labels.findIndex(label => label.id === next);
      if (next !== null && newRank < 0) throw unavailableLabel();
      const previous = labelFor(classification);
      const label = classification.labels[newRank] ?? null;
      if (classification.labelId === next && !classification.automatic) return { classification, label, previous, reason, changed: false };
      const liftsInheritedRestriction = classification.automatic?.restrictReplication && !label?.restrictReplication;
      const lowersLevel = classification.labelId !== null && (next === null || newRank < oldRank);
      if ((lowersLevel || liftsInheritedRestriction) && !reason) {
        const message = lowersLevel ? phrase('Justifiez la baisse du niveau de classification.') : phrase('Justifiez la levée de la restriction de réplication.');
        throw new RequestError(400, 'classification_reason_required', message);
      }
      writeAssignment(boardId, organizationId, configured, expected, next);
      if (classification.automatic) clearFloor.run(boardId, organizationId);
      const lifted = liftedRestrictions(organizationId, classification, { labels: classification.labels, labelId: next });
      return { classification: boardState(boardId, organizationId).classification, label, previous, reason, changed: true,
        ...(lifted.length && { lifted: { restrictions: lifted, ...(classification.automatic && { automatic: true }) } }) };
    },
    applyAutomatic(boardId, organizationId, { catalogVersion, classificationVersion, suggestedId }) {
      requireTransaction();
      const { configured, classification } = boardState(boardId, organizationId);
      if (classification.catalogVersion !== catalogVersion || classification.version !== classificationVersion) return { changed: false };
      const baseId = classification.automatic ? classification.automatic.baseLabelId : classification.labelId;
      const baseRank = classification.labels.findIndex(label => label.id === baseId);
      const suggestedRank = classification.labels.findIndex(label => label.id === suggestedId);
      if ((baseId !== null && baseRank < 0) || (suggestedId !== null && suggestedRank < 0)) throw unavailableLabel();
      const next = suggestedRank > baseRank ? suggestedId : baseId;
      const automatic = next !== baseId;
      let floorId = baseId;
      if (next === classification.labelId && automatic === Boolean(classification.automatic)) return { changed: false };
      // Une analyse ne rouvre rien, ni la copie, ni l’IA, ni les visiteurs : ni un texte modifié, ni un réglage de la détection. Une personne lève la restriction.
      const currentId = classification.labelId;
      const rankOf = id => classification.labels.findIndex(label => label.id === id);
      const reopens = (id, floor) => liftedRestrictions(organizationId, classification, { labels: classification.labels, labelId: id, ...(floor !== undefined && { automatic: { baseLabelId: floor } }) }).length > 0;
      if (reopens(next, automatic ? baseId : undefined)) {
        // Un niveau plus élevé, mais plus permissif, s’affiche ; l’ancien reste dessous, avec ses restrictions.
        if (!automatic || rankOf(next) <= rankOf(currentId) || reopens(next, currentId)) return { changed: false };
        floorId = currentId;
      }
      writeAssignment(boardId, organizationId, configured, classificationVersion, next);
      if (floorId !== baseId) raiseFloor.run(floorId, boardId, organizationId);
      else if (automatic) keepFloor.run(boardId, organizationId, baseId);
      else clearFloor.run(boardId, organizationId);
      const updated = boardState(boardId, organizationId).classification;
      return { changed: true, classification: updated, label: labelFor(updated), previous: labelFor(classification) };
    },
  };
}
