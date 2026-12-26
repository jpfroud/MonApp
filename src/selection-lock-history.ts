import type { StickyLockBatchReceipt, StickyLockTarget } from '../server/sticky-lock-batch.mjs';
import { stickyLockBatchLimit } from '../server/sticky-lock-batch.mjs';

// Keep enough evidence for the 50 undo entries and their inverses. A gap or eviction
// falls back to the original server guard, never to the current board revision.
const limit = 2 * 50 * stickyLockBatchLimit;

export class SelectionLockHistory {
  private floor = 0;
  /** Dernière révision promise par une réponse du serveur. */
  private promised = 0;
  private changes = new Map<number, { objectId: string; observed: boolean; confirmed: boolean }>();

  reset(revision: number) {
    this.floor = revision;
    this.promised = 0;
    this.changes.clear();
  }

  /** Une réponse du serveur donne ce changement pour fait : le message du direct peut encore manquer. */
  promise(revision: number) {
    this.promised = Math.max(this.promised, revision);
  }

  ahead(revision: number) {
    return this.promised > revision;
  }

  private record(revision: number, objectId: string, source: 'observed' | 'confirmed') {
    if (revision <= this.floor) return;
    const change = this.changes.get(revision) ?? { objectId, observed: false, confirmed: false };
    if (change.objectId !== objectId) return this.reset(Math.max(revision, ...this.changes.keys()));
    change[source] = true;
    this.changes.set(revision, change);
    if (this.changes.size > limit) {
      const oldest = this.changes.keys().next().value!;
      this.floor = Math.max(this.floor, oldest);
      this.changes.delete(oldest);
    }
  }

  observe(revision: number, objectId: string) {
    this.record(revision, objectId, 'observed');
  }

  confirmRecreation(revision: number, objectId: string) {
    this.record(revision, objectId, 'confirmed');
  }

  /** Objets que cette page vient de remettre entre ces deux révisions, chacun avec celle de sa création. Rien de ce qu’ils ont connu avant ne compte plus. */
  confirmReturn(first: number, last: number): ReadonlyMap<string, number> {
    const created = new Map<string, number>();
    for (const [revision, change] of this.changes) {
      if (revision < first || revision > last || !change.observed) continue;
      change.confirmed = true;
      created.set(change.objectId, revision);
    }
    for (const [revision, { objectId }] of this.changes) if (revision < first && created.has(objectId)) this.changes.delete(revision);
    return created;
  }

  confirm(receipt: StickyLockBatchReceipt, items: StickyLockTarget[]) {
    let revision = receipt.firstRevision;
    for (const { objectId, locked, expectedLocked } of items) {
      if (locked !== expectedLocked) this.record(revision++, objectId, 'confirmed');
    }
    this.promise(receipt.lastRevision);
  }

  guard(afterRevision: number, items: StickyLockTarget[]) {
    if (afterRevision < this.floor) return afterRevision;
    const targets = new Set(items.map(item => item.objectId));
    let guard = afterRevision;
    for (const [revision, change] of this.changes) {
      if (revision <= afterRevision || !targets.has(change.objectId)) continue;
      if (!change.observed) return undefined;
      // The socket includes other tabs of the same account. Only a receipt for
      // this tab's own lock or recreation can advance its history.
      if (!change.confirmed) return afterRevision;
      guard = Math.max(guard, revision);
    }
    return guard;
  }
}
