import type { BoardObject } from './model';

type Body = { kind: 'create'; object: BoardObject } | { kind: 'update'; objectId: string; patch: object; expectedFrameLayout?: object } | { kind: 'delete'; objectId: string };
type Step = { order: number; undo: readonly Body[]; redo: readonly Body[] };
type Read = (id: string) => BoardObject | undefined;

/** Refus qui peuvent cesser : le mode privé se termine, un droit, un outil ou la liaison revient, un verrou se lève. */
const passing = /private_(?:workshop|round|note)|_workshop$|_busy$|rate_limited|workshop_tool|^(?:object_locked|forbidden|editor_required|page_outdated|service_draining|write_scope_changed|session_not_found|account_changed|internal_error|organization_sso_required)$/u;
/** Ce serveur ne sait pas, ou plus, faire ce geste : pendant une mise à jour, un autre saura. */
const unavailable = /^(?!frame_parent_|prototype_target_|video_attachment_)\w+_(?:unavailable|interrupted)$/u;
/** Après ce refus, l’étape ne passera plus : la garder boucherait toutes celles d’avant. Sans code, rien ne le dit. */
export const stepLost = (code?: string) => code !== undefined && !passing.test(code) && !unavailable.test(code);

const idOf = (body: Body) => body.kind === 'create' ? body.object.id : body.objectId;
const uuid = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gu;
/** Les objets d’une étape. Une commande particulière les nomme à sa façon : tout identifiant d’objet qu’elle porte compte. */
function touches(step: Step, read: Read) {
  const bodies = [...step.undo, ...step.redo];
  return new Set(bodies.length ? bodies.map(idOf) : (JSON.stringify(step).match(uuid) ?? []).filter(id => read(id)));
}

const references = ['frameParentId', 'mindMapParentId', 'fromId', 'toId', 'cardMirrorOf', 'prototypeTargetId'] as const;
const refersTo = (object: Partial<BoardObject> | undefined) => references.flatMap(key => object?.[key] ?? []);
/** Ce dont dépendent les objets d’une étape, d’un côté comme de l’autre, et maintenant : zone, nœud parent, bouts d’une liaison. */
function leansOn(step: Step, read: Read) {
  const written = [...step.undo, ...step.redo].flatMap(body => refersTo(body.kind === 'create' ? body.object : body.kind === 'update' ? body.patch : undefined));
  return [...written, ...[...touches(step, read)].flatMap(id => refersTo(read(id)))];
}

/** Pourquoi une étape attend : ces verrous, ou, si la page n’en voit aucun, un tableau qui n’a pas bougé depuis cette révision. */
export type Held = { locks: readonly string[]; revision: number };

/** Les verrous qui arrêtent cette étape : ceux de ses objets, et de ce dont ils dépendent. */
export function locksOf(step: Step, read: Read): string[] {
  return [...new Set([...touches(step, read), ...leansOn(step, read)])].filter(id => read(id)?.locked);
}

/**
 * Les étapes à reprendre maintenant. Celle qu’un verrou arrête a déjà été refusée une fois : elle attend à sa place, et avec elle les plus
 * anciennes qui touchent aux mêmes objets, ou à ce dont ils dépendent : une zone ne part pas sous l’objet qu’elle contient. S’il ne reste rien d’autre, la même étape se représente et la page redit pourquoi.
 */
export function freeSteps<T extends Step>(history: readonly T[], held: ReadonlyMap<number, Held>, revision: number, read: Read): readonly T[] {
  if (!held.size) return history;
  const waiting = new Set<string>();
  const free = [...history].reverse().filter(step => {
    const own = touches(step, read), reason = held.get(step.order);
    const stopped = reason && (reason.locks.length ? reason.locks.some(id => read(id)?.locked) : reason.revision === revision) || [...own].some(id => waiting.has(id));
    if (stopped) for (const id of [...own, ...leansOn(step, read)]) waiting.add(id);
    return !stopped;
  });
  return free.length ? free.reverse() : history;
}

/**
 * Une zone verrouillée laisse sortir ce qu’elle contient et n’accueille rien : l’objet reprend sa place sans entrer dans la zone.
 * Rend `undefined` si l’étape n’y range rien. Une grille a déjà sa règle : l’objet revient à côté d’elle. Les objets d’une zone que l’étape rend elle-même y restent.
 */
export function outsideLockedAreas<T extends Body>(bodies: readonly T[], read: Read): T[] | undefined {
  const closed = (id: string, parent: string | null | undefined) => Boolean(parent && read(parent)?.locked && !read(parent)?.gridArea && read(id)?.frameParentId !== parent);
  let changed = false;
  const next = bodies.map(body => {
    if (body.kind === 'create' && closed(body.object.id, body.object.frameParentId)) {
      changed = true;
      return { ...body, object: { ...body.object, frameParentId: null } };
    }
    if (body.kind !== 'update') return body;
    const patch = body.patch as Partial<BoardObject>;
    if (!closed(body.objectId, patch.frameParentId)) return body;
    changed = true;
    const { frameParentId: _area, ...rest } = patch;
    const { expectedFrameLayout: _guard, ...plain } = body;
    // Rangé ailleurs depuis, il quitte cette autre zone : sinon elle l’emporterait de loin.
    return { ...plain, patch: read(body.objectId)?.frameParentId ? { ...rest, frameParentId: null } : rest };
  });
  return changed ? next as T[] : undefined;
}
