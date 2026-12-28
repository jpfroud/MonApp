import { carriedOthers, keptBelow, layoutGridArea, otherBox, widthOfOthers } from './grid-area-layout.mjs';
import { gridMembers } from './grid-area-settle.mjs';
import { arrangePlanner, columnTag, isPlanner, isPlannerColumn, movedTags, plannerLimit, plannerMarks, plannersOf } from './planner.mjs';
import { gridSettleLimit } from './grid-area-writes.mjs';
import { transactionState } from './transaction-state.mjs';
import { RequestError } from './validation.mjs';
import { stickyTagKey, stickyTagLimit } from './sticky-tags.mjs';
import { phrase } from './phrase.mjs';

const near = (left, right) => typeof left === 'number' && typeof right === 'number' ? Math.abs(left - right) <= 1e-6 : JSON.stringify(left) === JSON.stringify(right);
const releasedGap = 40;
/** Au-delà, une pile d’obstacles ne se contourne plus : le bloc se pose sous tout le contenu. */
const releaseTries = 50;
/** Planificateurs déplacés d’un seul geste : chacun se compare à tous les autres. */
const movedPlannerLimit = 50;
const placeFields = ['x', 'y', 'w'];
/** Ce qu’un visiteur ne change pas sur un planificateur : la suite toucherait des post-it qui ne sont pas les siens. */
const managedFields = ['x', 'y', 'w', 'h', 'text', 'fontSize', 'frameTitleHidden', 'frameParentId', 'points'];

/**
 * Suite d’une écriture sur un planificateur : étiquettes des post-it, rang, largeur et hauteur des colonnes, taille de la zone.
 * `watch` relève ce que les écritures d’une transaction changent, `settle` écrit la suite dans la même transaction.
 */
export function createPlannerWrites(db, { readMembers, withPermits, isLocked }) {
  const row = db.prepare('SELECT payload, deleted FROM board_objects WHERE board_id = ? AND id = ?');
  const marked = db.prepare(`SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'
    AND json_extract(payload, '$.points[0].x') IN (${plannerMarks.join(', ')})`);
  const isMarked = object => isPlanner(object) || isPlannerColumn(object);
  const free = db.prepare(`SELECT id, payload FROM board_objects WHERE board_id = ? AND deleted = 0
    AND json_extract(payload, '$.frameParentId') IS NULL AND json_extract(payload, '$.gridArea') IS NULL`);
  // Ce que la transaction en cours a changé, et si elle écrit déjà la suite.
  const state = transactionState(db, () => ({ changes: new Map(), muted: false }));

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
    const carried = keptBelow(carriedOthers(others, from, { x: frame.x, below }), below);
    const { w, ...rest } = layoutGridArea(frame, ordered, carried);
    return { ...rest, w: others.length ? Math.max(w, widthOfOthers(column, others)) : w, carried };
  }

  /** `formerTags` : étiquettes à rendre par une annulation, par post-it, si les siennes sont encore celles que le geste avait laissées. */
  function settle(boardId, write, { tags: tagged = true, formerTags } = {}) {
    const tracked = state();
    if (!tracked.changes.size) return [];
    const seen = tracked.changes;
    tracked.changes = new Map();
    // Un post-it rangé dans une zone ordinaire n’a rien à faire suivre : le tableau n’est pas relu.
    const held = [...seen].some(([id, before]) => {
      const { object } = parse(boardId, id) ?? {};
      return isMarked(before) || isMarked(object) || [before, object].some(item => isMarked(parse(boardId, item?.frameParentId)?.object)
        || seen.has(item?.frameParentId) && isMarked(seen.get(item.frameParentId)));
    });
    if (!held) return [];
    const written = [];
    const save = (objectId, patch) => { if (Object.keys(patch).length) written.push(write({ objectId, patch })); };
    const frames = marked.all(boardId).map(({ payload }) => JSON.parse(payload));
    const planners = plannersOf(frames);
    const loners = frames.filter(frame => isPlannerColumn(frame) && !seen.has(frame.id));
    let movedPlanners = 0;
    const plannerOf = new Map(planners.flatMap(planner => [planner.zone, ...planner.columns].map(({ id }) => [id, planner])));
    const contents = new Map();
    const membersOf = column => {
      if (!contents.has(column.id)) contents.set(column.id, readMembers(boardId, column));
      return contents.get(column.id);
    };
    // Une zone partie seule, déplacée par une page d’avant, retrouve les colonnes qu’elle tenait.
    for (const planner of planners) {
      const before = seen.get(planner.zone.id);
      if (!before || before.x === planner.zone.x && before.y === planner.zone.y) continue;
      if (++movedPlanners > movedPlannerLimit) {
        throw new RequestError(409, 'grid_area_limit', phrase('Un geste déplace au plus {max} planificateurs.', { max: movedPlannerLimit }));
      }
      const known = new Set(planner.columns);
      const others = planners.filter(other => other !== planner).map(({ zone }) => seen.get(zone.id) ?? zone);
      const left = plannersOf([before, ...others, ...loners]).find(({ zone }) => zone === before).columns;
      for (const column of left) {
        if ([...known].some(({ id }) => id === column.id)) continue;
        for (const other of planners) other.columns = other.columns.filter(({ id }) => id !== column.id);
        planner.columns.push(column);
        plannerOf.set(column.id, planner);
      }
      planner.columns.sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : 1));
    }
    const affected = new Set();
    const released = new Map();
    const labels = new Map();
    const formerTitle = column => columnTag((seen.get(column.id) ?? column).text);

    for (const [id, before] of seen) {
      const found = parse(boardId, id);
      const object = found && !found.deleted ? found.object : undefined;
      if (isMarked(before) || isMarked(object)) {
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
      let from = kept && { ...kept, object: kept.deleted ? seen.get(before.frameParentId) : kept.object };
      // Une zone supprimée avec la colonne qui la tenait : son contenu quitte aussi la colonne.
      for (let depth = 0; from?.deleted && from.object && !isMarked(from.object) && depth < 12; depth += 1) {
        const above = parse(boardId, from.object.frameParentId);
        if (!above?.deleted) break;
        from = { ...above, object: seen.get(from.object.frameParentId) };
      }
      const to = parse(boardId, object?.frameParentId);
      const [left, entered] = [from, to].map(area => isPlannerColumn(area?.object) ? area : undefined);
      for (const area of [left, entered]) if (area && plannerOf.has(area.object.id)) affected.add(plannerOf.get(area.object.id));
      if (object && object.type !== 'sticky' && left?.deleted && !entered) released.set(left.object, [...released.get(left.object) ?? [], object]);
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
      return home ? [{ zone: home, column, notes: column.gridArea.noteIds.flatMap(id => notes.find(note => note.id === id) ?? []),
        others: notes.flatMap(object => column.gridArea.noteIds.includes(object.id) ? [] : [object, ...(object.type === 'frame' ? readMembers(boardId, object) : [])]) }] : [];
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
      if (planner.columns.length > plannerLimit && planner.columns.some(({ id }) => seen.has(id) && !seen.get(id))) {
        throw new RequestError(409, 'grid_area_limit', phrase('Un planificateur compte au plus {max} colonnes.', { max: plannerLimit }));
      }
      // Un verrou retient la place de l’objet, quel que soit le geste ; seule la hauteur commune peut changer autour de lui.
      const still = (object, patch) => {
        if (placeFields.some(field => Object.hasOwn(patch, field)) && isLocked(boardId, object)) {
          throw new RequestError(409, 'object_locked', 'Un objet verrouillé du planificateur changerait de place. Déverrouillez-le d’abord.');
        }
        return patch;
      };
      // Verrouillé, le cadre du planificateur garde sa place et sa largeur ; sa hauteur suit toujours ses cartes.
      const { h, ...frame } = differs(planner.zone, plan.zone);
      if (placeFields.some(field => Object.hasOwn(frame, field)) && isLocked(boardId, planner.zone)) {
        throw new RequestError(409, 'object_locked', 'Le planificateur est verrouillé : ses colonnes ne s’ajoutent ni ne se retirent. Déverrouillez-le d’abord.');
      }
      steps.push([planner.zone.id, { ...frame, ...(h !== undefined && { h }) }]);
      for (const { column, next } of plan.columns) {
        const { placements, carried } = layouts.get(column.id);
        const members = new Map(membersOf(column).map(member => [member.id, member]));
        permits.push(column.id, ...members.keys());
        steps.push([column.id, still(column, differs(column, next))]);
        for (const { id, x, y } of [...placements, ...carried]) steps.push([id, still(members.get(id), differs(members.get(id), { x, y }))]);
      }
    }
    // Chaque bloc se pose sous ce qui s’y trouve déjà, y compris celui d’une autre colonne supprimée.
    if (loose.length) {
      const moving = new Set(loose.flatMap(({ notes, others }) => [...notes, ...others].map(({ id }) => id)));
      const taken = free.all(boardId).flatMap(({ id, payload }) => {
        const object = moving.has(id) ? undefined : JSON.parse(payload);
        return object && Number.isFinite(object.w) && Number.isFinite(object.h) && !isPlanner(object) ? [otherBox(object)] : [];
      });
      for (const { zone, column, notes, others } of loose) {
        const from = { x: column.x, below: layoutGridArea(column, notes).below };
        const at = y => {
          const { placements, below } = layoutGridArea({ x: zone.x, y: y - 20, w: zone.w }, notes);
          const byId = new Map(notes.map(note => [note.id, note]));
          return [...placements.map(({ id, x, y }) => ({ ...byId.get(id), x, y })), ...carriedOthers(others, from, { x: zone.x, below })];
        };
        let y = zone.y + (heights.get(zone.id) ?? zone.h) + releasedGap;
        let placed = at(y);
        for (let tries = 0; ; tries++) {
          const boxes = placed.map(otherBox);
          const met = taken.filter(box => boxes.some(next => next.x < box.x + box.w && box.x < next.x + next.w && next.y < box.y + box.h && box.y < next.y + next.h));
          if (!met.length) break;
          y = (tries < releaseTries ? met : taken).reduce((bottom, box) => Math.max(bottom, box.y + box.h), y) + 20;
          placed = at(y);
          if (tries >= releaseTries) break;
        }
        taken.push(...placed.map(otherBox));
        for (const { id, x, y } of placed) steps.push([id, { x, y }]);
      }
    }
    if (tagged) for (const [id, { note, remove, add }] of labels) {
      // Une note verrouillée garde ses étiquettes : elle ne doit pas empêcher de renommer sa colonne.
      if (isLocked(boardId, note)) continue;
      const former = formerTags?.get(id);
      const tags = former && near(note.tags ?? [], former.expected) ? former.next : movedTags(note.tags, remove, add, stickyTagLimit);
      if (tags) steps.push([id, { tags }]);
    }
    // Une seule écriture par objet : sa place et ses étiquettes ensemble.
    const patches = new Map();
    for (const [id, patch] of steps) patches.set(id, { ...patches.get(id), ...patch });
    if (patches.size > gridSettleLimit) throw new RequestError(409, 'grid_area_limit', 'Cette action déplacerait trop d’objets à la fois dans le planificateur.');
    tracked.muted = true;
    try {
      withPermits(boardId, [...new Set(permits)], () => { for (const [id, patch] of patches) save(id, patch); });
    } finally { tracked.muted = false; }
    return written;
  }

  return {
    /** Vrai si ces étiquettes sont celles d’avant, telles que l’entrée dans cette colonne les a changées. */
    settledTags(boardId, column, before = [], now = []) {
      const keys = labels => new Set(labels.map(stickyTagKey));
      const [were, are, tag] = [keys(before), keys(now), columnTag(column.text)];
      if ([...are].some(key => !were.has(key) && key !== (tag && stickyTagKey(tag)))) return false;
      const lost = [...were].filter(key => !are.has(key));
      if (!lost.length) return true;
      const titles = keys(marked.all(boardId).map(({ payload }) => JSON.parse(payload)).filter(isPlannerColumn).flatMap(({ text }) => columnTag(text) ?? []));
      return lost.every(key => titles.has(key));
    },
    /** Une autre écriture peut suivre celle-ci dans la même transaction : le premier état relevé reste celui d’avant le geste. */
    watch(boardId, id, before, after) {
      const { changes, muted } = state();
      if (muted || changes.has(id)) return;
      const held = [before, after].filter(Boolean);
      if (held.some(isMarked) || held.some(object => object.frameParentId) && (!before || !after || before.frameParentId !== after.frameParentId)) {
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
    /** Vrai si un visiteur changerait la place, le titre ou la taille d’un planificateur ou d’une colonne. */
    refusesVisitor(boardId, { kind, objectId, patch }) {
      return kind === 'update' && managedFields.some(field => Object.hasOwn(patch, field)) && isMarked(parse(boardId, objectId)?.object);
    },
    settle,
  };
}
