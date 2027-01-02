/**
 * Dit si une écriture peut changer le résultat d’une lecture déjà faite, d’après le seul texte des deux requêtes.
 * Toujours prudent : ce que l’analyse ne reconnaît pas compte pour « oui ».
 *
 * Deux requêtes sont étrangères quand elles ne nomment aucune table commune, déclencheurs et suppressions en cascade compris,
 * ou quand chacune impose à la table commune un identifiant (« id = ? ») et que les deux valeurs diffèrent.
 */
import { tokenize } from './dialect.mjs';

const ends = new Set(['order', 'group', 'limit', 'having', 'window', 'returning', 'union', 'except', 'intersect']);
const joins = new Set(['join', 'left', 'inner', 'cross', 'outer', 'natural']);
/** Un identifiant se compare octet par octet ; une colonne sans casse, comme une adresse, ne doit pas entrer ici. */
const isKey = column => column === 'id' || /_id$/u.test(column);
const word = token => token && (token.kind === 'word' || token.kind === 'name') ? (token.low ?? token.text.toLowerCase()) : undefined;
const volatile = /\b(?:random|randomblob|changes|total_changes|last_insert_rowid|unixepoch|strftime|datetime|julianday|current_timestamp|current_time|current_date|pragma_\w+)\b|\b(?:date|time)\s*\(|\bpragma\b(?!\s+(?:schema|user)_version\s*$)/iu;

/** `named` : un paramètre nommé compte aussi, sous son nom ; seule la portée d’un tableau (within) sait le relire. */
function numbered(sql, named = false) {
  const tokens = tokenize(sql).filter(token => token.kind !== 'space');
  let count = 0;
  let plain = true;
  for (const token of tokens) {
    if (token.kind !== 'param') continue;
    if (token.text === '?') token.at = count++;
    else if (named && !/\d$/u.test(token.text)) token.at = token.text;
    else plain = false; // Paramètre nommé ou numéroté : aucune clé ne se déduit.
  }
  return { tokens, plain };
}

/** Les « alias.colonne = ? » reliés par AND après le WHERE placé en `start`, à la même profondeur ; undefined dès qu’un OR s’en mêle. */
function equalities(tokens, start) {
  const found = [];
  let depth = 0;
  for (let index = start; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.text === '(' && token.kind === 'op') depth++;
    if (token.text === ')' && token.kind === 'op' && --depth < 0) break;
    if (depth) continue;
    if (token.low === 'or' || token.low === 'between' || token.low === 'case') return undefined;
    if (ends.has(token.low)) break;
    if (token.kind !== 'param' || token.at === undefined || !['=', '=='].includes(tokens[index - 1]?.text)) continue;
    const following = tokens[index + 1];
    if (following && !(following.low === 'and' || ends.has(following.low) || [')', ';'].includes(following.text))) continue;
    const column = word(tokens[index - 2]);
    const dotted = tokens[index - 3]?.text === '.';
    const before = tokens[index - (dotted ? 5 : 3)];
    if (!column || !['and', 'where'].includes(before?.low)) continue;
    found.push({ alias: dotted ? word(tokens[index - 4]) : undefined, column, at: token.at });
  }
  return found;
}

/** « ON alias.colonne = autre.colonne », lu depuis son signe égal, pour la table que ce ON ajoute. */
function equality(tokens, at, alias) {
  if (tokens[at].text !== '=' || tokens[at - 2]?.text !== '.' || !['on', 'and'].includes(tokens[at - 4]?.low)) return undefined;
  const left = { alias: word(tokens[at - 3]), column: word(tokens[at - 1]) };
  if (tokens[at + 2]?.text !== '.') return undefined;
  const right = { alias: word(tokens[at + 1]), column: word(tokens[at + 3]) };
  const next = tokens[at + 4];
  if (next && !(['and', 'where', 'on', 'or', 'join'].includes(next.low) || joins.has(next.low) || ends.has(next.low) || [')', ','].includes(next.text))) return undefined;
  if (left.alias === alias && isKey(left.column)) return [{ ...left, other: right }];
  return right.alias === alias && isKey(right.column) ? [{ ...right, other: left }] : undefined;
}

/** Les tables nommées dans une lecture et, pour chacune de leurs apparitions, les identifiants imposés. */
function readFootprint(sql, named) {
  const { tokens, plain } = numbered(sql, named);
  const words = new Set();
  const seen = new Map();
  for (const [index, token] of tokens.entries()) {
    const name = word(token);
    if (!name) continue;
    words.add(name);
    if (name === 'natural' || name === 'rowid') words.add('*');
    if (tokens[index + 1]?.text !== '.') seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  // « SELECT * » et « t.* » lisent toutes les colonnes ; dans count(*) ou un produit, l’étoile suit autre chose.
  if (tokens.some((token, index) => token.text === '*' && (['select', 'distinct', 'all'].includes(tokens[index - 1]?.low) || [',', '.'].includes(tokens[index - 1]?.text)))) words.add('*');
  const places = new Map();
  if (plain) {
    for (const [index, token] of tokens.entries()) {
      if (token.low !== 'from') continue;
      // Une portée va de son FROM à la parenthèse qui la ferme.
      const tables = [];
      const links = [];
      let loose = false; // Un OR dans un ON retire tout sens à ses égalités.
      let depth = 0;
      let where = -1;
      let expecting = true;
      for (let at = index + 1; at < tokens.length; at++) {
        const item = tokens[at];
        if (item.text === '(' && item.kind === 'op') { depth++; expecting = false; continue; }
        if (item.text === ')' && item.kind === 'op') { if (--depth < 0) break; continue; }
        if (depth) continue;
        if (item.low === 'where') { where = at; break; }
        if (ends.has(item.low)) break;
        if (item.low === 'join' || item.text === ',') { expecting = true; loose = false; continue; }
        if (['or', 'between', 'case', 'not'].includes(item.low)) { loose = true; const { alias } = tables.at(-1) ?? {}; while (links.at(-1)?.alias === alias && links.length) links.pop(); }
        const link = !loose && equality(tokens, at, tables.at(-1)?.alias);
        if (link) links.push(...link);
        if (!expecting || !word(item)) continue;
        expecting = false;
        let alias = tokens[at + 1]?.low === 'as' ? word(tokens[at + 2]) : word(tokens[at + 1]);
        if (!alias || ['on', 'where', 'indexed', 'not', 'using', ...joins, ...ends].includes(alias)) alias = word(item);
        tables.push({ table: word(item), alias });
      }
      // Un ON seul ne compte pas : dans un LEFT JOIN, il ne retire aucune ligne de gauche.
      const keys = where < 0 ? undefined : equalities(tokens, where);
      if (keys) for (const { alias, column, other } of links) {
        // « b.id = a.b_id », avec a.b_id imposé, impose aussi b.id à la table que ce ON ajoute.
        const known = keys.find(key => key.column === other.column && key.alias === other.alias);
        if (known) keys.push({ alias, column, at: known.at });
      }
      for (const { table, alias } of tables) {
        const mine = (keys ?? []).filter(key => isKey(key.column) && (key.alias ? key.alias === alias : tables.length === 1));
        places.set(table, [...places.get(table) ?? [], mine]);
      }
    }
  }
  // Une apparition que l’analyse n’a pas située retire toute clé à la table.
  for (const [table, list] of places) if (list.length !== seen.get(table) || list.some(keys => !keys.length)) places.delete(table);
  return { words, places };
}

/** La table qu’une écriture change, les colonnes qu’elle pose et les identifiants de la seule ligne touchée. */
function writeFootprint(sql, named = false) {
  const { tokens, plain } = numbered(sql, named);
  const [first] = tokens;
  const kind = first?.low === 'replace' ? 'insert' : first?.low;
  if (!['insert', 'update', 'delete'].includes(kind)) return undefined; // WITH … INSERT : tout peut avoir changé.
  const start = tokens.findIndex(token => token.low === (kind === 'insert' ? 'into' : kind === 'delete' ? 'from' : 'update'));
  const at = kind === 'update' && tokens[start + 1]?.low === 'or' ? start + 3 : start + 1;
  const table = word(tokens[at]);
  if (!table || tokens[at + 1]?.text === '.') return undefined; // « main.table » : tout peut avoir changé.
  let keys = [];
  let columns;
  if (kind === 'insert') {
    const names = [];
    let index = at + 1;
    if (tokens[index]?.text === '(') for (index++; tokens[index]?.text !== ')'; index++) if (tokens[index].text !== ',') names.push(word(tokens[index]));
    index++;
    if (plain && names.length && tokens[index]?.low === 'values') {
      let depth = 0;
      let column = 0;
      const values = [[]];
      for (index++; index < tokens.length; index++) {
        const token = tokens[index];
        if (token.text === '(' && token.kind === 'op') { if (depth++ === 0) continue; }
        if (token.text === ')' && token.kind === 'op' && --depth === 0) break;
        if (token.text === ',' && depth === 1) values[++column] = [];
        else values[column].push(token);
      }
      const single = tokens[index + 1]?.text !== ',';
      if (single && first.low === 'insert' && !(tokens[1].low === 'or' && tokens[2].low === 'replace')) {
        keys = names.flatMap((name, rank) => values[rank]?.length === 1 && values[rank][0].at !== undefined && isKey(name) ? [{ column: name, at: values[rank][0].at }] : []);
        // « ON CONFLICT (a, b) DO UPDATE » change la ligne qui porte déjà a et b : seules ces colonnes la désignent.
        const conflict = tokens.findIndex((token, rank) => rank > index && token.low === 'conflict');
        if (conflict > 0 && tokens.some((token, rank) => rank > conflict && token.low === 'update')) {
          const target = [];
          if (tokens[conflict + 1]?.text === '(') for (let rank = conflict + 2; tokens[rank].text !== ')'; rank++) target.push(word(tokens[rank]));
          keys = keys.filter(key => target.includes(key.column));
        }
      }
    }
  } else {
    let where = -1;
    let depth = 0;
    columns = new Set();
    for (let index = at + 1; index < tokens.length; index++) {
      const token = tokens[index];
      if (token.text === ')' && token.kind === 'op') depth--;
      if (depth) { if (token.text === '(' && token.kind === 'op') depth++; continue; }
      if (token.low === 'where') { where = index; break; }
      if (token.low === 'from' || ['set', ','].includes(tokens[index - 1]?.low) && token.text === '(') { columns = undefined; break; }
      if (token.text === '=' && ['set', ','].includes(tokens[index - 2]?.low ?? tokens[index - 2]?.text)) columns.add(word(tokens[index - 1]));
      if (token.text === '(' && token.kind === 'op') depth++;
    }
    if (kind === 'delete') columns = undefined;
    if (plain && where > 0) keys = (equalities(tokens, where) ?? []).filter(key => isKey(key.column) && (!key.alias || key.alias === table) && !columns?.has(key.column));
  }
  return { table, kind, columns, keys };
}

/**
 * Tables dont chaque ligne appartient à un seul tableau, déclencheurs et suppressions en cascade compris : deux tableaux y écrivent à la
 * fois sans se voir. Une table ne s’ajoute ici qu’après lecture de ses déclencheurs ; toute autre écriture demande le verrou unique.
 */
export const boardTables = new Map([
  ['boards', 'id'],
  ...['board_objects', 'board_operations', 'board_version_jobs', 'board_note_last_editor_proofs', 'board_note_last_editor_badges', 'board_sticky_reactions',
    'board_sticky_reaction_counters', 'board_sticky_clear_reaction_receipts', 'board_sticky_clear_reaction_notes', 'board_sticky_clear_reaction_entries',
    'board_synced_copy_source_versions', 'board_image_crops', 'board_image_edit_stamps', 'library_search_documents', 'library_search_object_generations',
    'board_object_preimages', 'board_deleted_rich_text', 'board_text_backgrounds', 'board_rich_text', 'board_rich_text_permits', 'board_rich_table_cells',
    'board_grid_area_permits', 'board_grid_area_receipts', 'board_table_fields', 'board_table_formula_layouts', 'board_table_row_layouts', 'board_table_shared_views', 'board_table_copy_recovery',
    'board_anonymous_note_attributions', 'board_card_assignees', 'card_assignment_notifications', 'board_card_recovery_origins', 'board_document_suggestions',
    'board_presenter_notes', 'board_presenter_note_cuts', 'board_outline_instructions', 'board_outline_titles', 'board_frame_stages', 'comments', 'comment_follows',
    'board_activities', 'board_activity_responses', 'board_activity_guest_responses', 'board_presentation_quiz_ballot_speed',
    'board_presentation_quiz_guest_ballot_speed', 'board_presentation_quiz_guest_ballot_bundles', 'board_presentation_quiz_publications', 'workshop_timers',
    'workshop_timer_phases', 'board_facilitator_locks', 'board_sticky_unlock_requests', 'board_workshop_tools', 'board_timeline_milestones',
    'board_presentation_outlines', 'board_presentation_outline_paragraph_writes', 'board_presentation_outline_frame_writes', 'board_presentation_sequences',
    'board_note_cluster_receipts', 'board_note_color_cluster_receipts', 'board_note_tag_cluster_receipts', 'board_note_author_cluster_receipts',
    'board_note_keyword_cluster_receipts', 'board_visitor_operations', 'board_visitor_comments',
    'board_visitor_comment_receipts', 'board_visitor_note_history', ...Array.from({ length: 12 }, (_, index) => `board_visitor_note_history_v${index + 2}`)].map(name => [name, 'board_id']),
]);
/**
 * Un total pour tout le service, qu’un déclencheur tient à jour ligne par ligne : PostgreSQL y range les tableaux l’un après l’autre jusqu’à
 * leur validation. Lu sans verrou, il peut ignorer ce que les autres postes enregistrent : la borne des copies gardées se dépasse alors de
 * quelques objets, que la suppression suivante retire.
 */
const sharedTotals = new Set(['board_object_recovery_totals']);

/**
 * Instructions dont l’analyse ne voit pas à quel tableau elles se tiennent, relues une par une, avec le rang du tableau s’il y est dit. Sommaire de recherche : le numéro d’un document
 * vient d’une lecture de ce tableau, et la génération est celle du tableau nommé. Le rang, s’il y en a un, est celui du tableau.
 */
/**
 * La même relecture, écrite après le premier mot de l’instruction par celui qui la tient : « board ?0 », le tableau est le premier paramètre ; « board :boardId »,
 * son nom ; « board » seul, rien ne le nomme et la raison est dite à côté. Chaque ligne lue ou écrite doit alors appartenir à ce tableau.
 */
const mark = /\/\* board((?: (?:\?\d+|[:$@]\w+))*) \*\//u;
const marked = sql => mark.exec(sql)?.[1].split(' ').filter(Boolean).map(rank => rank.startsWith('?') ? Number(rank.slice(1)) : rank);
const oneLine = sql => sql.trim().replaceAll(/\s+/gu, ' ');
const reviewed = new Map([
  // Le texte enrichi d’un objet supprimé : tout part de la ligne de ce tableau, que chaque jointure et la sous-requête suivent.
  [`SELECT 1 FROM board_rich_text r JOIN board_objects o ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.object_id = ? AND o.deleted = 1 AND NOT EXISTS ( SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = r.board_id AND p.object_id = r.object_id)`, [0]],
  [`INSERT INTO board_deleted_rich_text (board_id, delete_revision, object_id, created_revision, format)
    SELECT r.board_id, p.delete_revision, r.object_id, r.created_revision, r.format FROM board_rich_text r
    JOIN board_object_preimages p ON p.board_id = r.board_id AND p.object_id = r.object_id
    JOIN board_objects o ON o.board_id = r.board_id AND o.id = r.object_id AND o.created_revision = r.created_revision
    WHERE r.board_id = ? AND r.object_id = ? AND r.created_revision = ? AND p.delete_revision = ? AND r.format IS NOT NULL
    AND json_extract(p.payload, '$.text') IS json_extract(o.payload, '$.text')`, [0]],
  [`SELECT created_revision FROM board_objects o WHERE board_id = ? AND id = ? AND deleted = 1
    AND NOT EXISTS ( SELECT 1 FROM board_rich_text_permits p WHERE p.board_id = o.board_id AND p.object_id = o.id)`, [0]],
  // Les ancêtres d’une carte : le départ et chaque remontée nomment le tableau.
  [`WITH RECURSIVE lineage(id, parentId, depth) AS ( SELECT id, json_extract(payload, '$.mindMapParentId'), 1 FROM board_objects WHERE board_id = :boardId AND id = :id AND deleted = 0
    UNION ALL SELECT parent.id, json_extract(parent.payload, '$.mindMapParentId'), depth + 1 FROM lineage
    JOIN board_objects parent ON parent.board_id = :boardId AND parent.id = lineage.parentId AND parent.deleted = 0 WHERE depth < 256) SELECT id, parentId FROM lineage`, ['boardId']],
  // Le commentaire vient d’être lu dans ce tableau, et ne change jamais de tableau.
  [`INSERT INTO comment_revisions (comment_id, version, edited_at, deleted_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (comment_id) DO UPDATE SET version = excluded.version, edited_at = excluded.edited_at, deleted_at = excluded.deleted_at`, []],
  // Les bulletins d’un vote clos : leur table et celle des votes nomment chacune le tableau.
  ...['board_activity_responses', 'board_activity_guest_responses'].map(table => [`DELETE FROM ${table} WHERE board_id = ? AND activity_id IN
    (SELECT id FROM board_activities WHERE board_id = ? AND closed_at IS NOT NULL AND json_type(settings, '$.voting') = 'object')`, [0, 1]]),
  // L’étendue d’écriture est propre à une personne sur un tableau, et celui qui écrit vient de la faire vérifier.
  ['INSERT INTO board_operation_rejections (draft_scope, kind, entry_id, code) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', []],
  ['INSERT OR REPLACE INTO library_search_fts (rowid, body) VALUES (?, ?)', []],
  ['DELETE FROM library_search_fts WHERE rowid = ?', []],
  ['INSERT INTO library_search_fts (rowid, body) SELECT document_id, ? FROM library_search_documents WHERE board_id = ? AND kind = ? AND source_id = ?', [1]],
  // Les textes de plusieurs objets : chaque document vient d’une ligne de ce tableau.
  [`INSERT INTO library_search_fts (rowid, body) SELECT d.document_id, json_extract(entry.value, '$[1]') FROM json_each(?) entry
    CROSS JOIN library_search_documents d ON d.board_id = ? AND d.kind = ? AND d.source_id = json_extract(entry.value, '$[0]') ORDER BY CAST(entry.key AS INTEGER)`, [1]],
  [`DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents
    WHERE board_id = ? AND kind = 'object' AND source_id IN (SELECT value FROM json_each(?)))`, [0]],
  ['INSERT INTO library_search_object_generations (board_id, version) SELECT id, 1 FROM boards WHERE id = ? ON CONFLICT (board_id) DO UPDATE SET version = library_search_object_generations.version + 1', [0]],
].map(([sql, ranks]) => [oneLine(sql), ranks]));

/**
 * Ce qui donne ou retire un droit (étape D3). Une écriture dans l’une de ces tables, déclencheurs et cascades compris, s’annonce aux autres pods.
 * Changer ou effacer une ligne peut toujours retirer un droit, sauf hors des `columns` nommées. `insert` dit ce que fait une ligne nouvelle : « taken »,
 * elle peut en retirer un, une suspension ou un réglage par exemple ; « given », elle en donne un ; « none », elle ne change rien pour une page déjà
 * ouverte. Une table de droits absente d’ici échoue à tests/product/rights-tables.test.mjs, qui les connaît toutes.
 */
/** Effacer ce qui est déjà échu ne retire rien : chaque pod compte les échéances lui-même. Chaque entrée d’un visiteur commence ainsi. */
const expiry = new RegExp(String.raw`^\s*(?:DELETE FROM \w+|UPDATE \w+ SET digest = NULL, retired_at = expires_at, reason = 'expired')\s+WHERE `
  + String.raw`(?:(?:\w+ = \? AND )?(?:retired_at IS NULL AND )?expires_at <= \?|(?<key>id|token_hash) IN \(\s*SELECT \k<key> FROM \w+ WHERE (?:retired_at IS NULL AND )?expires_at <= \? ORDER BY expires_at, \k<key> LIMIT \d+\))\s*$`, 'iu');
export const rightsTables = new Map([
  ...['sessions', 'oidc_identities', 'session_oidc_proofs', 'board_draft_scopes', 'board_visitor_sessions', 'board_visitor_links', 'board_visitor_contribution_links',
    'board_visitor_comment_links', 'board_activity_audiences', 'board_activity_audience_sessions', 'board_live_embeds', 'board_version_embeds', 'board_read_grants', 'board_note_grants'].map(name => [name, { insert: 'none' }]),
  ...['board_members', 'organizations', 'organization_members', 'organization_admins', 'organization_guests', 'private_spaces', 'private_space_members', 'organization_board_grants',
    'scim_groups', 'scim_group_members', 'board_group_grants', 'space_group_grants'].map(name => [name, { insert: 'given' }]),
  ...['scim_directories', 'scim_directory_users', 'organization_member_suspensions', 'application_administrators', 'application_settings', 'application_account_suspensions',
    'organization_sso_policies', 'organization_boards', 'organization_visitor_options', 'organization_visitor_link_policies', 'organization_activity_audience_policies', 'organization_classifications',
    'board_classifications', 'board_automatic_classifications', 'space_classification_defaults'].map(name => [name, { insert: 'taken' }]),
  ['boards', { insert: 'none', columns: ['archived', 'owner_id'] }],
  ['users', { insert: 'none', columns: [] }], // Son nom et son mot de passe n’ouvrent aucune page ; ses sessions ont leur table.
]);

/** Un tableau en préparation (`archived` = 2, hidden-boards.mjs) n’a encore ni membre ni lecteur : le publier ou l’effacer ne retire rien. */
const unpublished = /^\s*(UPDATE|DELETE FROM) boards\b(?![^]*\bOR\b)[^]*\sWHERE\s[^]*\barchived = 2(?:\s+AND\b|\s*$)/iu;

/** Un schéma donne les écritures qu’une écriture entraîne : déclencheurs, puis suppressions en cascade. */
export class Footprints {
  #reads = new Map();
  #writes = new Map();
  #scopes = new Map();
  #effects = new Map(); // table → [{ kind, columns, target, targetKind }]
  #views = new Map();
  #moving = new Set(); // Vues dont la réponse change sans écriture.
  #computed = false; // Une colonne calculée change avec une autre : le nom des colonnes ne prouve plus rien.
  constructor(catalog) {
    const add = (table, effect) => this.#effects.set(table, [...this.#effects.get(table) ?? [], effect]);
    for (const { type, name, tbl_name: owner, sql } of catalog) {
      if (type === 'view') { this.#views.set(name.toLowerCase(), readFootprint(sql).words); if (volatile.test(sql)) this.#moving.add(name.toLowerCase()); }
      if (type === 'trigger') {
        const tokens = tokenize(sql).filter(token => token.kind !== 'space');
        const start = tokens.findIndex(token => token.low === 'on');
        const head = tokens.slice(0, start);
        const kind = head.find((token, index) => index > 2 && ['insert', 'update', 'delete'].includes(token.low))?.low;
        const of = head.findLastIndex(token => token.low === 'of');
        const columns = of > 0 && head[of - 1].low === 'update' ? head.slice(of + 1).filter(token => token.text !== ',').map(word) : undefined;
        for (let index = start; index < tokens.length; index++) {
          const previous = tokens[index - 1]?.low;
          let at = index + 1;
          let targetKind;
          if (tokens[index].low === 'into') targetKind = 'insert';
          else if (tokens[index].low === 'from' && previous === 'delete') targetKind = 'delete';
          else if (tokens[index].low === 'update') { targetKind = 'update'; if (tokens[at]?.low === 'or') at += 2; }
          if (targetKind && word(tokens[at]) && word(tokens[at]) !== 'set') add(owner.toLowerCase(), { kind, columns, target: word(tokens[at]), targetKind });
          // Un INSERT qui met à jour en cas de conflit déclenche aussi ce qui suit un UPDATE.
          if (targetKind === 'insert') add(owner.toLowerCase(), { kind, columns, target: word(tokens[at]), targetKind: 'update' });
        }
      }
      if (type === 'table') {
        if (/\b(?:generated\s+always|stored|virtual)\b|\bas\s*\(/iu.test(sql) && !/^\s*create\s+virtual/iu.test(sql)) this.#computed = true;
        const tokens = tokenize(sql).filter(token => token.kind !== 'space');
        for (const [index, token] of tokens.entries()) {
          if (token.low !== 'references') continue;
          const parent = word(tokens[index + 1]);
          for (let at = index + 2; at < tokens.length && tokens[at].low !== 'references'; at++) {
            if (tokens[at].low !== 'on' || !['delete', 'update'].includes(tokens[at + 1]?.low) || !['cascade', 'set'].includes(tokens[at + 2]?.low)) continue;
            add(parent, { kind: tokens[at + 1].low, target: name.toLowerCase(), targetKind: tokens[at + 2].low === 'cascade' ? tokens[at + 1].low : 'update' });
          }
        }
      }
    }
  }
  read(sql) {
    let known = this.#reads.get(sql);
    if (known) return known;
    known = { sql, keep: !volatile.test(sql), ...readFootprint(sql), relations: new Map() };
    // Une vue peut en lire une autre : un mot ajouté compte à son tour, l’ensemble se parcourt en grandissant.
    for (const word of known.words) for (const name of this.#views.get(word) ?? []) { known.words.add(name); known.places.delete(name); }
    if ([...this.#moving].some(view => known.words.has(view))) known.keep = false;
    this.#reads.set(sql, known);
    return known;
  }
  write(sql) {
    if (this.#writes.has(sql)) return this.#writes.get(sql);
    const direct = writeFootprint(sql);
    if (direct) {
      direct.touched = new Set();
      const walk = (table, kind, columns, seen) => {
        for (const effect of this.#effects.get(table) ?? []) {
          if (effect.kind && effect.kind !== kind || effect.columns && columns && !effect.columns.some(column => columns.has(column))) continue;
          direct.touched.add(effect.target);
          const step = `${effect.target} ${effect.targetKind}`;
          if (!seen.has(step)) { seen.add(step); walk(effect.target, effect.targetKind, undefined, seen); }
        }
      };
      const seen = new Set();
      walk(direct.table, direct.kind, direct.columns, seen);
      if (/\breplace\b/iu.test(sql)) walk(direct.table, 'delete', undefined, seen);
      if (direct.kind === 'insert' && /\bconflict\b[^]*\bupdate\b/iu.test(sql)) walk(direct.table, 'update', undefined, seen);
    }
    this.#writes.set(sql, direct ?? null);
    return direct ?? null;
  }
  /**
   * Ce que cette écriture fait aux droits. `change` : « taken » si elle peut en retirer, « given » si elle ne fait qu’en donner, undefined sinon.
   * `board` et `born` : rangs du seul tableau touché, et du tableau créé ou publié ; personne n’avait encore de droit sur un tableau né dans la même transaction.
   */
  rights(sql) {
    let known = this.#rights.get(sql);
    if (!known) {
      const write = this.write(sql);
      const rank = column => write?.keys.find(key => key.column === column)?.at;
      this.#rights.set(sql, known = { change: this.#change(sql, write), board: rank('board_id'),
        born: write?.table === 'boards' && (write.kind === 'insert' || write.kind === 'update' && unpublished.test(sql)) ? rank('id') : undefined });
    }
    return known;
  }
  #change(sql, write) {
    if (expiry.test(sql) || unpublished.test(sql)) return undefined;
    const judged = (table, kind, columns) => {
      const known = rightsTables.get(table);
      if (!known || kind === 'update' && known.columns && columns && !known.columns.some(column => columns.has(column))) return undefined;
      return kind === 'insert' ? known.insert === 'none' ? undefined : known.insert : 'taken';
    };
    const loses = (table, kind, columns) => judged(table, kind, columns) === 'taken' || this.#follows({ table, kind, columns }).some(({ target, targetKind }) => judged(target, targetKind) === 'taken');
    if (!write) { // WITH … INSERT : les tables écrites se lisent dans le texte ; sans aucune, tout peut avoir changé.
      const written = [...sql.matchAll(/\b(?:(insert)(?:\s+or\s+\w+)?\s+into|(update)(?:\s+or\s+\w+)?|(delete)\s+from)\s+(?:main\.)?"?(?!set\b)(\w+)/giu)];
      return !written.length || written.some(([, insert, update, , table]) => loses(table.toLowerCase(), insert ? 'insert' : update ? 'update' : 'delete')) ? 'taken' : undefined;
    }
    let found = loses(write.table, write.kind, write.columns) ? 'taken' : judged(write.table, write.kind, write.columns);
    if (write.kind === 'insert' && /\bconflict\b[^]*\bupdate\b|^\s*(?:replace|insert\s+or\s+replace)\b/iu.test(sql) && rightsTables.has(write.table)) found = 'taken';
    return found;
  }
  #rights = new Map();
  /** Les écritures qu’entraîne celle-ci, avec leur genre. */
  #follows({ table, kind, columns }) {
    const found = new Map();
    const walk = (from, how, changed) => {
      for (const effect of this.#effects.get(from) ?? []) {
        if (effect.kind && effect.kind !== how || effect.columns && changed && !effect.columns.some(column => changed.has(column))) continue;
        const step = `${effect.target} ${effect.targetKind}`;
        if (found.has(step)) continue;
        found.set(step, effect);
        walk(effect.target, effect.targetKind);
      }
    };
    walk(table, kind, columns);
    return [...found.values()].map(({ target, targetKind }) => ({ target, targetKind }));
  }
  /**
   * L’instruction ne touche-t-elle que ce que protègent les verrous partagés d’un tableau (connection.mjs) ? Une lecture d’une table de
   * tableaux doit nommer le sien à chaque apparition : sans cela, elle verrait bouger ce qu’un autre écrit au même instant.
   */
  within(sql, args, boardId, writes) {
    let ranks = this.#scopes.get(sql);
    if (ranks === undefined) this.#scopes.set(sql, ranks = this.#scopeOf(sql, writes));
    // node:sqlite accepte un nom avec ou sans son signe.
    const given = rank => typeof rank === 'number' ? args[rank] : args[0]?.[rank] ?? args[0]?.[rank.slice(1)];
    return ranks !== null && ranks.every(rank => given(rank) === boardId);
  }
  #staysHome = write => Boolean(write) && [...write.touched].every(table => boardTables.has(table) || sharedTotals.has(table));
  #scopeOf(sql, writes) {
    const known = reviewed.get(oneLine(sql));
    if (known) return known;
    const said = marked(sql);
    // La marque vaut pour le texte relu ; ses déclencheurs et ses cascades, eux, peuvent changer sans elle.
    if (said) return !writes || this.#staysHome(this.write(sql)) ? said : null;
    const { words } = this.read(sql);
    const { places } = readFootprint(sql, true);
    const write = writes ? this.write(sql) : undefined;
    const ranks = [];
    if (writes) {
      const own = write && (writeFootprint(sql, true)?.keys ?? []).find(({ column }) => column === boardTables.get(write.table));
      if (!own || !this.#staysHome(write) || words.has('select')) return null;
      ranks.push(own.at);
    }
    for (const [table, column] of boardTables) {
      if (!words.has(table) || table === write?.table) continue;
      const found = places.get(table)?.map(keys => keys.find(key => key.column === column));
      if (!found?.every(Boolean)) return null;
      ranks.push(...found.map(({ at }) => at));
    }
    return ranks;
  }
  /**
   * Ce qu’une écriture fait à une lecture : false, rien ; true, tout peut avoir changé ;
   * sinon une paire de rangs [lecture, écriture] par apparition de la table : la lecture tient si chaque paire diffère.
   */
  relation(read, sql) {
    const write = this.write(sql);
    if (!write || /\bor\s+replace\b/iu.test(sql) && write.kind === 'update' && read.words.has(write.table)) return true;
    let known = read.relations.get(sql);
    if (known !== undefined) return known;
    known = false;
    if ([...write.touched].some(table => read.words.has(table))) known = true;
    // Une colonne que la lecture ne nomme nulle part n’a pas pu changer sa réponse.
    else if (!this.#computed && write.kind === 'update' && write.columns?.size && !read.words.has('*') && ![...write.columns].some(column => read.words.has(column))) known = false;
    else if (read.words.has(write.table)) {
      known = (read.places.get(write.table) ?? [[]]).map(keys => {
        // L’identifiant de l’objet ou de l’opération trie mieux que celui de la personne, et celui-ci mieux que celui du tableau.
        const shared = keys.flatMap(key => write.keys.filter(item => item.column === key.column).map(item => [key.at, item.at, key.column]));
        return (shared.find(([, , column]) => column !== 'board_id' && column !== 'user_id') ?? shared.find(([, , column]) => column !== 'board_id') ?? shared[0])?.slice(0, 2);
      });
      if (known.some(pair => !pair)) known = true;
    }
    read.relations.set(sql, known);
    return known;
  }
}
