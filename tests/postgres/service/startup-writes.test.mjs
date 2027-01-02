/** Un pod qui démarre sur une base déjà complète n’y écrit rien : chaque écriture du démarrage retiendrait celles des pods qui servent. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../server/store.mjs';
import { query, serviceBase } from './support.mjs';

const writes = async base => Number((await query(base.name, 'SELECT sum(writes)::bigint AS total FROM cv_meta'))[0].total);

test('démarrer ne réécrit pas ce qui est en place, et complète ce qui manque', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const opened = () => createStore(base.address());
  opened().close();
  await query(base.name, `INSERT INTO users VALUES ('u', 'Ana', 'ana@example.test', 'x');
    INSERT INTO sessions VALUES ('s', 'u', 99999999999999); INSERT INTO session_metadata (token_hash, public_id) VALUES ('s', '${'a'.repeat(32)}');
    INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived) VALUES ('b', 'Plan', 'u', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '#fff', 0), ('c', 'Archive', 'u', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', '#fff', 1);
    INSERT INTO board_members VALUES ('b', 'u', 'owner'); INSERT INTO board_draft_scopes VALUES ('b', 'u', 'portée');
    INSERT INTO board_archive_dates VALUES ('c', 'u', 1)`);
  const before = await writes(base);
  opened().close();
  const quiet = await writes(base) - before;
  await query(base.name, "DELETE FROM session_metadata; DELETE FROM board_draft_scopes; DELETE FROM board_archive_dates");
  const emptied = await writes(base);
  opened().close();
  assert.equal(await writes(base) - emptied, quiet + 3, 'les trois tables vidées se complètent');
  assert.deepEqual(await query(base.name, 'SELECT (SELECT count(*) FROM session_metadata)::int AS sessions, (SELECT count(*) FROM board_draft_scopes)::int AS scopes, (SELECT archived_at FROM board_archive_dates) AS archived'),
    [{ sessions: 1, scopes: 1, archived: String(Date.UTC(2026, 0, 1)) }]);
  assert.ok(quiet <= 2, `${quiet} écritures pour un démarrage où tout est en place`);
});
