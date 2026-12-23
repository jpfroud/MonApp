import { carriedOthers, keptBelow, layoutGridArea, widthOfOthers } from './grid-area-layout.mjs';
import { gridMembers } from './grid-area-settle.mjs';
import { arrangePlanner, columnTag, isPlanner, isPlannerColumn, movedTags, plannerMarks, plannersOf } from './planner.mjs';
import { stickyTagLimit } from './sticky-tags.mjs';

const near = (left, right) => typeof left === 'number' && typeof right === 'number' ? Math.abs(left - right) <= 1e-6 : JSON.stringify(left) === JSON.stringify(right);
const releasedGap = 40;

/**
 * Suite d’une écriture sur un planificateur : étiquettes des post-it, rang, largeur et hauteur des colonnes, taille de la zone.
 * `watch` relève ce que les écritures d’une transaction changent, `settle` écrit la suite dans la même transaction.
 */
export function createPlannerWrites(db, { readMembers, withPermits, isLocked }) {
  const row = db.prepare('SELECT payload, deleted FROM board_objects WHERE board_id = ? AND id = ?');
  const marked = db.prepare(`SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'
    AND json_extract(payload, '$.points[0].x') IN (${plannerMarks.join(', ')})`);
  const isMarked = object => isPlanner(object) || isPlannerColumn(object);
  let changes = new Map();
  let muted = false;

  const parse = (boardId, id) => {
    const found = id == null ? undefined : row.get(boardId, id);
    return found && { object: JSON.parse(found.payload), deleted: Boolean(found.deleted) };
  };

  /** Rang d’une colonne et contenu rangé pour une place donnée. */
  function arranged(column, members, frame) {
    const { notes, others } = gridMembers(members);
    const byId = new Map(notes.map(note => [note.id, note]));
    const ordered = column.gridArea.noteIds.flatMap(id => byId.get(id) ?? []);
    const from = { x: column.x, below: layoutGridArea(column, ordered).below };
    const { below } = layoutGridArea(frame, ordered);
    const carried = carriedOthers(others, from, { x: frame.x, below }).map(object => keptBelow(object, below));
    const { w, ...rest } = layoutGridArea(frame, ordered, carried);
    return { ...rest, w: others.length ? Math.max(w, widthOfOthers(column, others)) : w, carried };
  }

  function settle(boardId, write, { tags: tagged = true } = {}) {
    if (!changes.size) return [];
    const seen = changes;
    changes = new Map();
    // Un post-it rangé dans une zone ordinaire n’a rien à faire suivre : le tableau n’est pas relu.
    const held = [...seen].some(([id, before]) => {
      const { object } = parse(boardId, id) ?? {};
      return isMarked(before) || isMarked(object) || [before, object].some(item => isMarked(parse(boardId, item?.frameParentId)?.object)
        || seen.has(item?.frameParentId) && isMarked(seen.get(item.frameParentId)));
    });
    if (!held) return [];
    const written = [];
    const save = (objectId, patch) => { if (Object.keys(patch).length) written.push(write({ objectId, patch })); };
    const planners = plannersOf(marked.all(boardId).map(({ payload }) => JSON.parse(payload)));
    const plannerOf = new Map(planners.flatMap(planner => [planner.zone, ...planner.columns].map(({ id }) => [id, planner])));
    const contents = new Map();
    const membersOf = column => {
      if (!contents.has(column.id)) contents.set(column.id, readMembers(boardId, column));
      return contents.get(column.id);
    };
    const affected = new Set();
    const released = new Map();
    const labels = new Map();
    const formerTitle = column => columnTag((seen.get(column.id) ?? column).text);

    for (const [id, before] of seen) {
      const found = parse(boardId, id);
      const object = found && !found.deleted ? found.object : undefined;
      if (before?.type === 'frame' || object?.type === 'frame') {
        if (object && plannerOf.has(id)) affected.add(plannerOf.get(id));
        // Le planificateur que la colonne vient de quitter se resserre.
        if (isPlannerColumn(before)) {
          const left = plannersOf([...planners.map(({ zone }) => seen.get(zone.id) ?? zone), before]).find(({ columns }) => columns.length)?.zone.id;
          if (left && plannerOf.has(left)) affected.add(plannerOf.get(left));
        }
        if (object && before && isPlannerColumn(object) && before.text !== object.text) {
          for (const note of gridMembers(membersOf(object)).notes) labels.set(note.id, { note, remove: [columnTag(before.text)], add: columnTag(object.text) });
        }
        continue;
      }
      // Une ligne supprimée n’a plus de contenu : la zone d’avant est celle que ce geste a relevée.
      const kept = parse(boardId, before?.frameParentId);
      const from = kept && { ...kept, object: kept.deleted ? seen.get(before.frameParentId) : kept.object };
      const to = parse(boardId, object?.frameParentId);
      const [left, entered] = [from, to].map(area => isPlannerColumn(area?.object) ? area : undefined);
      for (const area of [left, entered]) if (area && plannerOf.has(area.object.id)) affected.add(plannerOf.get(area.object.id));
      if (object?.type !== 'sticky' || before?.frameParentId === object.frameParentId) continue;
      if (entered) {
        const siblings = plannerOf.get(entered.object.id)?.columns ?? [];
        labels.set(id, { note: object, remove: [...siblings, ...(left ? [left.object] : [])].map(formerTitle), add: columnTag(entered.object.text) });
      } else if (left?.deleted) released.set(left.object, [...released.get(left.object) ?? [], object]);
      else if (left) labels.set(id, { note: object, remove: [formerTitle(left.object)] });
    }

    // Sortis d’une colonne supprimée, ses post-it se posent sous le planificateur, dont les autres colonnes prennent la place.
    const loose = [...released].flatMap(([column, notes]) => {
      const home = plannersOf([...planners.map(({ zone }) => zone), column]).find(({ columns }) => columns.length)?.zone;
      return home ? [{ zone: home, notes: column.gridArea.noteIds.flatMap(id => notes.find(note => note.id === id) ?? []) }] : [];
    });
    const heights = new Map();
    const permits = [];
    const steps = [];
    for (const planner of affected) {
      const layouts = new Map();
      const layout = (column, frame) => {
        const result = arranged(column, membersOf(column), frame);
        layouts.set(column.id, result);
        return result;
      };
      const plan = arrangePlanner(planner, seen, layout);
      if (!plan) continue;
      heights.set(planner.zone.id, plan.zone.h);
      const differs = (object, next) => Object.fromEntries(Object.entries(next).filter(([field, value]) => !near(object[field], value)));
      steps.push([planner.zone.id, differs(planner.zone, plan.zone)]);
      for (const { column, next } of plan.columns) {
        const { placements, carried } = layouts.get(column.id);
        const members = new Map(membersOf(column).map(member => [member.id, member]));
        permits.push(column.id, ...members.keys());
        steps.push([column.id, differs(column, next)]);
        for (const { id, x, y } of [...placements, ...carried]) steps.push([id, differs(members.get(id), { x, y })]);
      }
    }
    for (const { zone, notes } of loose) {
      const { placements } = layoutGridArea({ x: zone.x, y: zone.y + (heights.get(zone.id) ?? zone.h) + releasedGap - 20, w: zone.w }, notes);
      for (const { id, x, y } of placements) steps.push([id, { x, y }]);
    }
    if (tagged) for (const [id, { note, remove, add }] of labels) {
      // Une note verrouillée garde ses étiquettes : elle ne doit pas empêcher de renommer sa colonne.
      if (isLocked(boardId, note)) continue;
      const tags = movedTags(note.tags, remove, add, stickyTagLimit);
      if (tags) steps.push([id, { tags }]);
    }
    // Une seule écriture par objet : sa place et ses étiquettes ensemble.
    const patches = new Map();
    for (const [id, patch] of steps) patches.set(id, { ...patches.get(id), ...patch });
    muted = true;
    try {
      withPermits(boardId, [...new Set(permits)], () => { for (const [id, patch] of patches) save(id, patch); });
    } finally { muted = false; }
    return written;
  }

  return {
    begin() { changes = new Map(); },
    /** Une autre écriture peut suivre celle-ci dans la même transaction : le premier état relevé reste celui d’avant le geste. */
    watch(boardId, id, before, after) {
      if (muted || changes.has(id)) return;
      const held = [before, after].filter(Boolean);
      if (held.some(isMarked) || held.some(object => object.type !== 'frame' && object.frameParentId) && (!before || !after || before.frameParentId !== after.frameParentId)) {
        changes.set(id, before);
      }
    },
    /** Vrai si l’opération touche une zone ou une colonne marquée : elle et sa suite passent alors ensemble ou pas du tout. */
    concerns(boardId, { kind, object, objectId, patch }) {
      if (kind === 'create') return isMarked(object) || isMarked(parse(boardId, object.frameParentId)?.object);
      if (kind === 'update' && !['x', 'y', 'w', 'h', 'text', 'frameParentId', 'fontSize', 'frameTitleHidden', 'points'].some(field => patch && Object.hasOwn(patch, field))) return false;
      const { object: target } = parse(boardId, objectId) ?? {};
      return isMarked(target) || isMarked(parse(boardId, target?.frameParentId)?.object);
    },
    settle,
  };
}
