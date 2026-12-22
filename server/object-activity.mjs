import { gridSettledField } from './grid-area-store.mjs';
import { anonymousWorkshopIdentity } from './private-workshop.mjs';
import { invalid, RequestError } from './validation.mjs';

const pageSize = 50;
const scanRevisions = 2000;
const scanBytes = 4 * 1024 * 1024;

export function createObjectActivityRateLimit({ now = Date.now } = {}) {
  const memberLimit = 30;
  const windowMs = 60_000;
  const burst = 24;
  const refillPerMs = 240 / windowMs;
  const members = new Map();
  let global = burst;
  let last = now();
  const limited = () => new RequestError(429, 'rate_limited', 'Patientez avant de consulter à nouveau l’activité de l’objet.');

  return accountId => {
    const time = now();
    global = Math.min(burst, global + Math.max(0, time - last) * refillPerMs);
    last = Math.max(last, time);
    let member = members.get(accountId);
    if (!member || member.until <= time) {
      if (!member && members.size >= 4096) {
        for (const [id, entry] of members) if (entry.until <= time) members.delete(id);
        if (members.size >= 4096) throw limited();
      }
      member = { count: 0, until: time + windowMs };
    }
    if (member.count >= memberLimit || global < 1) throw limited();
    member.count++;
    members.set(accountId, member);
    global--;
  };
}

export function objectActivityQuery(params) {
  const keys = [...params.keys()];
  const paginated = params.has('before') || params.has('createdRevision');
  if (keys.length !== (paginated ? 3 : 1) || new Set(keys).size !== keys.length
    || keys.some(key => !['observedRevision', 'before', 'createdRevision'].includes(key))) throw invalid('Page d’activité invalide.');
  function revision(key) {
    const raw = params.get(key);
    const value = Number(raw);
    if (raw !== String(value) || !Number.isSafeInteger(value)) throw invalid('Révision d’activité invalide.');
    return value;
  }
  const observedRevision = revision('observedRevision');
  if (observedRevision < 0) throw invalid('Révision d’activité invalide.');
  if (!paginated) return { observedRevision };
  const createdRevision = revision('createdRevision');
  const before = revision('before');
  if (before < 1 || before > observedRevision || before <= createdRevision) throw invalid('Page d’activité invalide.');
  return { observedRevision, createdRevision, before };
}

export function createObjectActivityReader(db) {
  const scan = db.prepare(`SELECT revision, length(CAST(payload AS BLOB)) AS bytes FROM board_operations
    WHERE board_id = :boardId AND revision BETWEEN :lower AND :upper
    UNION ALL SELECT revision, length(CAST(payload AS BLOB)) FROM board_visitor_operations
    WHERE board_id = :boardId AND revision BETWEEN :lower AND :upper ORDER BY revision DESC`);
  const rows = db.prepare(`SELECT o.revision, json_extract(o.payload, '$.kind') AS kind, o.created_at, u.name AS author_name,
      a.revision IS NOT NULL AS anonymous, 0 AS visitor, NULL AS visitor_action,
      json_type(o.payload, '$.restoredFromRevision') IS NOT NULL AS restored
    FROM board_operations o JOIN users u ON u.id = o.user_id
    LEFT JOIN private_workshop_anonymous_operations a ON a.board_id = o.board_id AND a.revision = o.revision
    WHERE o.board_id = :boardId AND o.revision BETWEEN :lower AND :upper
      AND coalesce(json_extract(o.payload, '$.objectId'), json_extract(o.payload, '$.object.id')) = :objectId
      AND json_extract(o.payload, '$.${gridSettledField}') IS NOT 1
    UNION ALL SELECT v.revision, json_extract(v.payload, '$.kind'), v.created_at,
      'Visiteur ' || upper(substr(v.author_id, 1, 8)), 0, 1, json_extract(v.payload, '$.visitorHistoryAction'),
      json_type(v.payload, '$.restoredFromRevision') IS NOT NULL
    FROM board_visitor_operations v WHERE v.board_id = :boardId AND v.revision BETWEEN :lower AND :upper
      AND v.object_id = :objectId ORDER BY revision DESC LIMIT ${pageSize + 1}`);

  return (boardId, objectId, generation, { observedRevision, before }) => {
    const upper = before === undefined ? observedRevision : before - 1;
    const first = Math.max(1, generation);
    let lower = Math.max(first, upper - scanRevisions + 1);
    let history = [];
    let nextBefore = null;
    if (upper >= lower) {
      // Bound the JSON work even when the revision interval contains imported images.
      let bytes = 0;
      let last = upper;
      for (const row of scan.iterate({ boardId, lower, upper })) {
        if (bytes > 0 && bytes + row.bytes > scanBytes) { lower = last; break; }
        bytes += row.bytes;
        last = row.revision;
      }
      const recent = rows.all({ boardId, objectId, lower, upper });
      const extra = recent.length > pageSize;
      history = recent.slice(0, pageSize).map(row => ({ revision: row.revision, kind: row.kind,
        authorName: row.anonymous ? anonymousWorkshopIdentity.authorName : row.author_name, createdAt: row.created_at,
        ...(row.restored && { restored: true }),
        ...(row.visitor && { authorKind: 'visitor' }),
        ...(row.visitor && ['undo', 'redo'].includes(row.visitor_action) && { visitorHistoryAction: row.visitor_action }),
      }));
      nextBefore = extra ? history.at(-1).revision : lower > first ? lower : null;
    }
    return { scope: 'object-activity-v1', objectId, createdRevision: generation, observedRevision, history, nextBefore };
  };
}
