import { transactionState } from './database.mjs';
import { RequestError } from './validation.mjs';

/** Le journal garde tout ce qu’un lien écrit, même ce qui est supprimé ensuite : il ne peut pas grossir sans fin. */
export const visitorLinkByteLimit = 256 * 1024 * 1024;
const rememberedLinks = 1_000;

/** `onMeasured(linkId, total)` : chaque fil garde ce compte ; celui qui écrit le donne aux autres, qui le retiennent par `note`. */
export function createVisitorLinkUsage(db, { limit = visitorLinkByteLimit, onMeasured } = {}) {
  const linkById = db.prepare('SELECT board_id, created_at FROM board_visitor_links WHERE id = ?');
  const written = db.prepare(`SELECT coalesce(sum(octet_length(payload)), 0) AS bytes FROM board_visitor_operations
    WHERE board_id = ? AND created_at >= ?`);
  const used = new Map();
  const state = transactionState(db, () => ({})); // Total du lien si l’écriture en cours s’enregistre : une écriture annulée ou rejouée ne compte pas.

  /** Relu dans le journal au premier usage : un redémarrage ne remet pas le compte à zéro. */
  function measure(linkId) {
    const link = linkById.get(linkId);
    return link ? written.get(link.board_id, new Date(link.created_at).toISOString()).bytes : 0;
  }

  function note(linkId, total) {
    if (used.size >= rememberedLinks) used.clear();
    used.set(linkId, total);
  }

  return {
    note,
    /** En tête de transaction ; rend ce qu’il faut appeler une fois qu’elle est enregistrée. */
    open() {
      const pending = state();
      return () => {
        const { linkId, total } = pending;
        if (linkId === undefined) return;
        note(linkId, total);
        onMeasured?.(linkId, total);
      };
    },
    /** À appeler avant d’enregistrer : le total compte ce que l’écriture ajoute. */
    spend(linkId, bytes) {
      const pending = state();
      const total = ((pending.linkId === linkId ? pending.total : used.get(linkId)) ?? measure(linkId)) + bytes;
      if (total > limit) throw new RequestError(409, 'visitor_link_full', 'Ce lien a enregistré tout ce qu’il pouvait. Demandez un nouveau lien.');
      Object.assign(pending, { linkId, total });
    },
  };
}
