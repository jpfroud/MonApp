/** Chaque table du schéma qui parle de droits est rangée : annoncée aux autres pods quand elle change (server/postgres/footprint.mjs), ou écartée ici avec sa raison. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { boardTables, Footprints, rightsTables } from '../../server/postgres/footprint.mjs';
import { expiredLinkBatch } from '../../server/visitor-links.mjs';
import { expiredSessionBatch } from '../../server/paced-cleanup.mjs';

const folder = new URL('../../server/postgres/schema/', import.meta.url);
const files = suffix => readdirSync(folder).filter(name => name.endsWith(suffix)).map(name => readFileSync(new URL(name, folder), 'utf8'));
const tables = new Set(files('.sql').flatMap(text => [...text.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(?:\w+\.)?"?(\w+)/giu)].map(([, name]) => name)));
/** Une ligne de sqlite_schema, telle que le serveur la lit. */
function described(sql) {
  const [, type, name] = /^\s*CREATE\s+(?:VIRTUAL\s+|TEMP\s+)?(TABLE|TRIGGER|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)/iu.exec(sql) ?? [];
  return type && { type: type.toLowerCase(), name, tbl_name: type.toUpperCase() === 'TRIGGER' ? /\bON\s+"?(\w+)/iu.exec(sql)[1] : name, sql };
}
const speaksOfRights = /session|member|grant|shar|link|role|admin|suspen|access|invit|polic|permit|guest|scim|sso|oidc|identit|embed|audience|owner|opening|space|organi|group|user|account|application|facilit|lock|retention|private|directory|classification/u;
const apart = {
  'une trace, un reçu ou un compteur': ['session_metadata', 'board_ownership_transfers', 'board_access_request_limits', 'organization_audit', 'organization_classification_audit',
    'organization_board_move_audit', 'scim_directory_audit', 'scim_group_audit', 'application_audit', 'board_space_moves', 'board_note_grant_receipts', 'board_note_grant_changes',
    'board_note_grant_management', 'board_sticky_unlock_requests', 'board_activity_audience_organization', 'board_visitor_link_organizations'],
  'une demande ou une invitation : le droit naît dans une autre table': ['board_access_requests', 'board_invites', 'organization_invites', 'organization_guest_invites', 'organization_join_requests',
    'organization_openings', 'organization_ownership_offers', 'organization_reactivation_requests', 'cv_oidc_flows'],
  'le contenu ou l’état d’un seul tableau, tenu par le pod de sa salle': ['private_workshop_rounds', 'private_workshop_notes', 'private_workshop_anonymous_operations', 'board_facilitator_locks',
    'board_table_shared_views', 'board_retention_holds', 'board_activity_guest_responses', 'board_presentation_quiz_members', 'board_presentation_quiz_guest_run_uses',
    'board_presentation_quiz_guest_grant_uses', 'board_presentation_quiz_guest_cohorts', 'board_presentation_quiz_guest_enrollments', 'board_presentation_quiz_guest_ballot_speed',
    'board_presentation_quiz_guest_scores', 'board_presentation_quiz_guest_ballot_bundles', 'board_rich_text_permit_fence', 'board_rich_text_permits', 'board_grid_area_permit_fence', 'board_grid_area_permits'],
  'une propriété d’un lien, relue à chaque demande ; ses visites et le lien ont leur table': ['board_version_embed_scopes', 'board_visitor_link_secrets', 'board_visitor_link_capacities'],
  'une préférence, ou une règle relue à chaque demande': ['user_draft_keys', 'account_color_palettes', 'account_notices', 'organization_color_palettes', 'organization_file_policies', 'organization_member_rules',
    'organization_discovery', 'organization_discovery_schedule', 'organization_classification_automation', 'board_classification_manual_overrides'],
};

test('chaque table de droits est annoncée, ou écartée avec sa raison', () => {
  const excused = Object.values(apart).flat();
  assert.equal(new Set(excused).size, excused.length);
  assert.deepEqual([...tables].filter(name => speaksOfRights.test(name) && !rightsTables.has(name) && !excused.includes(name)), []);
  assert.deepEqual([...rightsTables.keys(), ...excused].filter(name => !tables.has(name)), [], 'une table qui n’existe plus');
  assert.deepEqual(excused.filter(name => rightsTables.has(name)), []);
  // Un geste sur un tableau ne prend pas le verrou de tous : aucune table de droits ne s’écrit ainsi, hors la ligne du tableau.
  assert.deepEqual([...rightsTables.keys()].filter(name => boardTables.has(name)), ['boards']);
});

test('le ménage de ce qui est échu ne passe pas pour un retrait', () => {
  const footprints = new Footprints([]);
  const server = new URL('../../server/', import.meta.url);
  const cleanings = ['visitor-links', 'activity-audience', 'live-board-embeds', 'version-embeds', 'board-note-grants', 'store'].flatMap(name =>
    [...readFileSync(new URL(`${name}.mjs`, server), 'utf8').matchAll(/(['`])((?:DELETE|UPDATE)\b[^'`]*?(?:'expired'[^`]*?)?expires_at <= \?[^'`]*)\1/gu)]
      // Le texte que reçoit la base : ces tailles de lot y sont des nombres. Toute autre valeur insérée reste refusée.
      .map(([, , sql]) => sql.replaceAll('${expiredLinkBatch}', String(expiredLinkBatch)).replaceAll('${expiredSessionBatch}', String(expiredSessionBatch))));
  assert.equal(cleanings.length, 12);
  for (const sql of cleanings) assert.equal(footprints.rights(sql).change, undefined, sql);
});

test('une écriture se range d’après ce qu’elle change, déclencheurs et cascades compris', () => {
  const footprints = new Footprints(files('.sqlite.json').flatMap(text => JSON.parse(text).statements).map(described).filter(Boolean));
  const change = sql => footprints.rights(sql).change;
  for (const [sql, expected] of [
    ['DELETE FROM sessions WHERE token_hash = ?', 'taken'],
    ['INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', undefined],
    ["UPDATE board_members SET role = 'viewer' WHERE board_id = ? AND user_id = ?", 'taken'],
    ['INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)', 'given'],
    ['INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role', 'taken'],
    ['DELETE FROM board_visitor_sessions WHERE link_id = ? AND expires_at <= ?', undefined],
    ['DELETE FROM board_visitor_sessions WHERE link_id = ? OR expires_at <= ?', 'taken'],
    ['DELETE FROM users WHERE id = ?', 'taken'],
    ['DELETE FROM boards WHERE id = ?', 'taken'],
    ['UPDATE boards SET archived = 1 WHERE id = ?', 'taken'],
    ['UPDATE boards SET archived = 2 WHERE id = ?', 'taken'],
    ['UPDATE boards SET archived = 0 WHERE id = ? OR archived = 2', 'taken'],
    ['UPDATE boards SET archived = 0 WHERE id = ? AND archived = 2', undefined],
    ['DELETE FROM boards WHERE id = ? AND archived = 2', undefined],
    ['UPDATE boards SET name = ? WHERE id = ?', undefined],
    ['UPDATE boards SET revision = ?, updated_at = ? WHERE id = ?', undefined],
    ['UPDATE users SET name = ? WHERE id = ?', undefined],
    ['UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?', undefined],
    ['INSERT INTO comments (id, board_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)', undefined],
    ['WITH gone AS (SELECT ? AS id) DELETE FROM sessions WHERE user_id IN (SELECT id FROM gone)', 'taken'],
  ]) assert.equal(change(sql), expected, sql);
  // Publié, un tableau préparé vaut un tableau qui naît : ses membres, écrits ensuite, ne s’annoncent pas non plus.
  const born = sql => footprints.rights(sql).born;
  assert.equal(born('UPDATE boards SET name = ?, archived = 0 WHERE id = ? AND owner_id = ? AND archived = 2'), 1);
  assert.equal(born('UPDATE boards SET archived = 0 WHERE id = ?'), undefined);
});

test('poser, retirer et ranger plusieurs objets reste dans son tableau, sans prendre le verrou de tous', () => {
  const footprints = new Footprints(files('.sqlite.json').flatMap(text => JSON.parse(text).statements).map(described).filter(Boolean));
  const from = (file, start) => {
    const text = readFileSync(new URL(`../../server/${file}.mjs`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    const at = text.indexOf(start);
    assert.ok(at > 0, start);
    return text.slice(at, text.indexOf(text[at - 1], at));
  };
  for (const [file, start, args, writes] of [
    ['library-search', 'INSERT /* board ?0 */ INTO library_search_documents', board => [board, 'object', '[]'], true],
    ['library-search', 'INSERT INTO library_search_fts (rowid, body)\n      SELECT d.document_id', board => ['[]', board, 'object'], true],
    ['library-search', "DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents\n      WHERE board_id = ? AND kind = 'object'", board => [board, '[]'], true],
    ['library-search', 'DELETE /* board ?0 */ FROM library_search_documents', board => [board, '[]'], true],
    ['board-rich-text-store', 'DELETE /* board ?0 */ FROM board_rich_text', board => [board, '[]'], true],
    ['scene-placement', 'SELECT /* board ?0 */ revision, payload, user_id FROM board_operations', board => [board, 1, 2], false],
    ['scene-placement-sets', 'INSERT /* board ?0 */ INTO board_objects', board => [board, '[]', '[]', '[]'], true],
    ['scene-placement-sets', 'UPDATE /* board ?0 */ board_objects', board => [board, '[]'], true],
    ['scene-placement-sets', 'INSERT /* board ?0 */ INTO board_operations', board => [board, 'personne', 'heure', '[]', '[]', '[]'], true],
    ['scene-placement-sets', 'SELECT /* board ?0 */ id, deleted', board => [board, '[]'], false],
    ['scene-placement-sets', 'SELECT /* board ?0 */ DISTINCT object_id', board => [board, '[]'], false],
    ['scene-placement-sets', 'DELETE /* board ?0 */ FROM board_text_backgrounds', board => [board, '[]'], true],
    ['facilitator-locks', 'SELECT /* board ?0 */ 1 AS one FROM board_facilitator_locks', board => [board, '[]'], false],
    ['object-holds', 'SELECT /* board ?1 */ 1 AS one FROM json_each', board => ['[]', board], false],
    ['visitor-comments', 'SELECT 1 FROM board_visitor_comments WHERE board_id = ? AND object_id IN', board => [board, '[]'], false],
    ['group-batch', 'SELECT /* board ?0 */ operation_id', board => [board, 'personne', '[]'], false],
    ['group-batch', 'SELECT /* board ?0 */ 1 AS one FROM board_facilitator_locks', board => [board, '[]'], false],
    ['group-batch', 'UPDATE /* board ?2 */ board_objects', board => ['[]', '[]', board], true],
    ['group-batch', 'INSERT /* board ?0 */ INTO board_operations', board => [board, 'personne', 'heure', '[]', '[]', '[]'], true],
  ]) {
    const sql = from(file, start);
    assert.equal(footprints.within(sql, args('ici'), 'ici', writes), true, sql);
    assert.equal(footprints.within(sql, args('ailleurs'), 'ici', writes), false, sql);
  }
});
