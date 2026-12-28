import type { BoardObject } from './model';

type Body = { kind: 'create'; object: BoardObject } | { kind: 'update'; objectId: string; patch: object; expectedFrameLayout?: object } | { kind: 'delete'; objectId: string };
type Step = { order: number; follows?: number; undo: readonly Body[]; redo: readonly Body[] };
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
export function touches(step: Step, read: Read) {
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

/** Les verrous qui arrêtent cette étape : ceux de ses objets, ou à défaut de ce dont ils dépendent. */
export function locksOf(step: Step, read: Read): string[] {
  const locked = (ids: Iterable<string>) => [...new Set(ids)].filter(id => read(id)?.locked);
  const own = locked(touches(step, read));
  return own.length ? own : locked(leansOn(step, read));
}

/**
 * Les étapes à reprendre maintenant. Celle qu’un verrou arrête a déjà été refusée une fois : elle attend à sa place, et avec elle les plus
 * anciennes qui touchent aux mêmes objets, ou à ce dont ils dépendent : une zone ne part pas sous l’objet qu’elle contient. S’il ne reste rien d’autre, la même étape se représente et la page redit pourquoi.
 */
export function freeSteps<T extends Step>(history: readonly T[], held: ReadonlyMap<number, Held>, revision: number, read: Read): readonly T[] {
  if (!held.size) return history;
  const stopped = new Set<number>();
  let free: T[];
  // Une suite automatique attend avec son geste, plus ancien qu’elle : la passer peut en arrêter d’autres.
  for (let before = -1; ;) {
    const waiting = new Set<string>();
    free = [...history].reverse().filter(step => {
      const own = touches(step, read), leans = leansOn(step, read), reason = held.get(step.order);
      // Un objet sorti de l’étape depuis ne l’arrête plus.
      if (reason && (reason.locks.length ? reason.locks.some(id => read(id)?.locked && (own.has(id) || leans.includes(id))) : reason.revision === revision)
        || step.follows !== undefined && stopped.has(step.follows) || [...own].some(id => waiting.has(id))) stopped.add(step.order);
      if (!stopped.has(step.order)) return true;
      for (const id of [...own, ...leans]) waiting.add(id);
      return false;
    });
    if (stopped.size === before) break;
    before = stopped.size;
  }
  return free.length ? free.reverse() : history;
}

const barePlace = new Set(['x', 'y', 'parentId', 'drop']);
const areaFields = new Set(['x', 'y', 'w', 'h', 'frameParentId']);
/** Un lot de zone n’accepte que des places et des tailles, chacune avec sa garde. Une rotation, ou une écriture sans garde, part comme avant. */
export const fitsAreaBatch = (bodies: readonly Body[]) => bodies.length > 1 && bodies.every(body => body.kind === 'update' && body.expectedFrameLayout
  && Object.keys(body.expectedFrameLayout).every(key => barePlace.has(key) && key !== 'drop') && Object.keys(body.patch).every(key => areaFields.has(key)));

/** Un lot réduit à un objet part comme une écriture simple : le serveur refuse un lot d’un seul, et un dépôt groupé aussi. */
export function singled<T extends Body>(bodies: readonly T[]): T[] {
  return bodies.map(body => {
    if (body.kind !== 'update' || !body.expectedFrameLayout || !Object.keys(body.expectedFrameLayout).every(key => barePlace.has(key))) return body;
    return { ...body, expectedFrameLayout: plainGuard(body.expectedFrameLayout) };
  });
}
/** La même garde de place, sans dépôt : `parentId` dit la zone où l’objet se trouve avant l’écriture. */
const plainGuard = (guard: object | undefined, parentId?: string | null) => {
  const { x, y, parentId: known } = guard as { x: number; y: number; parentId: string | null };
  return { x, y, parentId: parentId === undefined ? known : parentId };
};

/**
 * Une zone verrouillée laisse sortir ce qu’elle contient et n’accueille rien : l’objet reprend sa place sans entrer dans la zone.
 * Rend `undefined` si l’étape n’y range rien. Une grille a déjà sa règle : l’objet revient à côté d’elle. `back` : l’étape inverse, à rejouer
 * ensuite. À plusieurs, chaque écriture garde sa garde de place ; un dépôt et une écriture simple ne partent pas ensemble.
 */
export function outsideLockedAreas<T extends Body>(bodies: readonly T[], back: readonly T[], read: Read): { bodies: T[]; back: T[] } | undefined {
  const closed = (id: string, parent: string | null | undefined) => Boolean(parent && read(parent)?.locked && !read(parent)?.gridArea && read(id)?.frameParentId !== parent);
  const outside = new Set(bodies.flatMap(body => body.kind !== 'delete' && closed(idOf(body), (body.kind === 'create' ? body.object : body.patch as Partial<BoardObject>).frameParentId) ? [idOf(body)] : []));
  if (!outside.size) return undefined;
  const several = bodies.length > 1;
  const rewrite = (body: T, freed: (patch: Partial<BoardObject>, id: string) => object, parentId?: null): T => {
    if (body.kind === 'create') return outside.has(body.object.id) ? { ...body, object: { ...body.object, frameParentId: null } } : body;
    if (body.kind !== 'update') return body;
    const own = outside.has(body.objectId), { expectedFrameLayout: guard, ...plain } = body;
    const simple = guard && Object.keys(guard).every(key => barePlace.has(key));
    if (!own) return several && simple ? { ...body, expectedFrameLayout: plainGuard(guard) } : body;
    return { ...plain, patch: freed(body.patch, body.objectId), ...(several && guard && { expectedFrameLayout: plainGuard(guard, parentId) }) } as T;
  };
  return {
    // Rangé ailleurs depuis, il quitte cette autre zone : sinon elle l’emporterait de loin.
    bodies: bodies.map(body => rewrite(body, ({ frameParentId: _area, ...patch }, id) => read(id)?.frameParentId ? { ...patch, frameParentId: null } : patch)),
    back: back.map(body => rewrite(body, ({ frameParentId, ...patch }) => frameParentId ? { ...patch, frameParentId } : patch, null)),
  };
}
