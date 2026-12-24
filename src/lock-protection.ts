import type { StickyLockTarget } from '../server/sticky-lock-batch.mjs';
import { parseLockState } from './FacilitatorLock';
import { t } from './i18n/text.ts';

export type LockMode = 'open' | 'ordinary' | 'facilitator';
/** Verrous d’une sélection avant et après une protection, dans l’ordre de `ids` ; `reached` : là où un rejeu s’est arrêté. */
export type LockProtection = { draftScope: string; ids: string[]; before: LockMode[]; after: LockMode[]; reached?: LockMode[] };
type Receipt = { requestId: string; firstRevision: number; lastRevision: number };

type Steps = {
  protection: LockProtection;
  direction: 'undo' | 'redo';
  /** Formes rectangulaires : elles passent par le contrat « v3 » du serveur. */
  rectangles: ReadonlySet<string>;
  revision: () => number;
  /** Lève une erreur si la connexion, les droits ou le tableau ont changé. */
  requireCurrent: () => void;
  send: <T>(path: string, method: string, body?: unknown) => Promise<T>;
  /** Verrou ordinaire d’un seul objet, par la voie habituelle ; rend la révision confirmée. */
  writeSingle: (objectId: string, locked: boolean) => Promise<number>;
  confirm: (receipt: Receipt, items: StickyLockTarget[]) => void;
};

export const lockProtectionStale = t('Les verrous ont changé depuis. Cette étape ne peut plus être reprise.');
const locked = (mode: LockMode) => mode !== 'open';

/** L’étape n’est plus rejouable telle quelle : un verrou ne correspond plus, ou une partie seulement a été rejouée. */
export class LockProtectionStale extends Error {
  /** Verrous atteints par un rejeu interrompu, et révision de sa dernière écriture : de quoi reprendre l’étape de là. */
  constructor(message: string, readonly reached?: LockMode[], readonly revision?: number) { super(message); }
}

/**
 * Rend une sélection aux verrous d’avant ou d’après une protection. Le serveur ne change qu’une famille
 * à la fois et passe toujours par l’état libre : lever les protections, régler les verrous ordinaires, protéger.
 */
export async function replayLockProtection({ protection, direction, rectangles, revision, requireCurrent, send, writeSingle, confirm }: Steps) {
  const { ids, draftScope } = protection;
  const [start, to] = direction === 'undo' ? [protection.after, protection.before] : [protection.before, protection.after];
  const from = protection.reached ?? start;
  let modes = from;
  let known = revision();
  let written = false;

  async function each(path: string, method: string, body?: unknown) {
    requireCurrent();
    const result = await send<unknown>(path, method, body);
    requireCurrent();
    return result;
  }

  async function read(objectId: string) {
    const suffix = !rectangles.has(objectId) ? '' : modes[ids.indexOf(objectId)] === 'open' ? '?v3=1' : '?v3-release=1';
    return parseLockState(await each('/' + encodeURIComponent(objectId) + suffix, 'GET'));
  }

  async function changeOne(objectId: string, mode: 'open' | 'facilitator') {
    const { generation, token } = await read(objectId);
    const receipt = await each('/' + encodeURIComponent(objectId) + (!rectangles.has(objectId) ? '' : mode === 'open' ? '?v3-release=1' : '?v3=1'), 'PUT',
      { operationId: crypto.randomUUID(), draftScope, mode, expectedGeneration: generation, expectedToken: token }) as { revision?: number };
    if (!Number.isSafeInteger(receipt?.revision)) throw new Error(t('Reçu du verrou illisible.'));
    known = Math.max(known, receipt.revision!);
    confirm({ requestId: '', firstRevision: receipt.revision!, lastRevision: receipt.revision! },
      [{ objectId, locked: mode !== 'open', expectedLocked: mode === 'open' }]);
  }

  async function preview(objectIds: string[]) {
    const batch = '?facilitator=' + (objectIds.some(id => rectangles.has(id)) ? '3' : '1');
    const input = { draftScope, observedRevision: known, objectIds };
    const { preview: counts } = await each(batch, 'POST', input) as { preview: Record<LockMode, number> & { version: string } };
    return { batch, input, counts };
  }

  async function changeSeveral(objectIds: string[], mode: 'open' | 'facilitator') {
    const { batch, input, counts } = await preview(objectIds);
    const targets = objectIds.filter(id => (modes[ids.indexOf(id)] === 'facilitator') === (mode === 'open'));
    if (counts[mode === 'open' ? 'facilitator' : 'open'] !== targets.length) throw new LockProtectionStale(lockProtectionStale);
    const change = { ...input, mode, version: counts.version, requestId: crypto.randomUUID() };
    const { receipt } = await each(batch, 'PUT', change) as { receipt: Receipt };
    acknowledge(receipt, change.requestId, targets.map(objectId => ({ objectId, locked: mode !== 'open', expectedLocked: mode === 'open' })));
  }

  function acknowledge(receipt: Receipt, requestId: string, items: StickyLockTarget[]) {
    const count = items.filter(item => item.locked !== item.expectedLocked).length;
    if (receipt?.requestId !== requestId || !Number.isSafeInteger(receipt.firstRevision)
      || receipt.lastRevision !== receipt.firstRevision + count - 1) throw new Error(t('Reçu incohérent.'));
    known = Math.max(known, receipt.lastRevision);
    confirm(receipt, items);
  }

  async function step(work: () => Promise<void>, next: LockMode[]) {
    await work();
    written = true;
    modes = next;
  }

  try {
    if (ids.length === 1) {
      if ((await read(ids[0])).mode !== from[0]) throw new LockProtectionStale(lockProtectionStale);
    } else {
      const { counts } = await preview(ids);
      if ((['open', 'ordinary', 'facilitator'] as const).some(mode => counts[mode] !== from.filter(item => item === mode).length)) {
        throw new LockProtectionStale(lockProtectionStale);
      }
    }
    // Le lot ordinaire refuse toute protection : la lever partout dès qu’un verrou ordinaire doit changer.
    const ordinary = ids.some((_, index) => (from[index] === 'ordinary') !== (to[index] === 'ordinary'));
    if (modes.some((mode, index) => mode === 'facilitator' && (ordinary || to[index] !== 'facilitator'))) {
      await step(() => ids.length === 1 ? changeOne(ids[0], 'open') : changeSeveral(ids, 'open'),
        modes.map(mode => mode === 'facilitator' ? 'open' : mode));
    }
    if (ordinary) {
      const next = to.map(mode => mode === 'ordinary' ? mode : 'open');
      const items = ids.map((objectId, index) => ({ objectId, locked: locked(next[index]), expectedLocked: locked(modes[index]) }));
      if (items.some(item => item.locked !== item.expectedLocked)) await step(async () => {
        if (ids.length === 1) { requireCurrent(); known = Math.max(known, await writeSingle(ids[0], items[0].locked)); return; }
        const requestId = crypto.randomUUID();
        const { receipt } = await each('', 'POST', { requestId, draftScope, observedRevision: known, items, selection: true }) as { receipt: Receipt };
        acknowledge(receipt, requestId, items);
      }, next);
    }
    const reserved = ids.filter((_, index) => to[index] === 'facilitator' && modes[index] !== 'facilitator');
    if (reserved.length) await step(() => reserved.length === 1 ? changeOne(reserved[0], 'facilitator') : changeSeveral(reserved, 'facilitator'), to);
    return known;
  } catch (failure) {
    if (!written) throw failure;
    throw new LockProtectionStale(t('Les verrous n’ont été repris qu’en partie. Vous pouvez réessayer.'), modes, known);
  }
}
