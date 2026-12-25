import { transactionState } from './database.mjs';
import { RequestError } from './validation.mjs';

/** Le journal garde tout ce qu’un lien écrit, même ce qui est supprimé ensuite : il ne peut pas grossir sans fin. */
export const visitorLinkByteLimit = 256 * 1024 * 1024;
const rememberedLinks = 1_000;

/**
 * Le journal est le seul compte : un redémarrage, un autre fil ou un autre pod y lit la même chose. Ce qui a déjà été lu n’est pas relu :
 * chaque écriture ne demande que ce qui s’est ajouté depuis.
 */
export function createVisitorLinkUsage(db, { limit = visitorLinkByteLimit } = {}) {
  const linkById = db.prepare('SELECT board_id, created_at FROM board_visitor_links WHERE id = ?');
  const written = db.prepare(`SELECT coalesce(sum(octet_length(payload)), 0) AS bytes, max(revision) AS revision FROM board_visitor_operations
    WHERE board_id = ? AND revision > ? AND created_at >= ?`);
  const known = new Map();
  const state = transactionState(db, () => ({})); // Ce que la transaction en cours a déjà ajouté ; une écriture annulée ou rejouée ne compte pas.

  /** Lu avant la première écriture de la transaction : rien de ce qu’elle peut encore annuler n’est retenu. */
  function measure(linkId) {
    let link = known.get(linkId);
    if (!link) {
      const row = linkById.get(linkId);
      if (!row) return 0;
      link = { boardId: row.board_id, since: new Date(row.created_at).toISOString(), bytes: 0, revision: 0 };
    }
    const { bytes, revision } = written.get(link.boardId, link.revision, link.since);
    if (known.size >= rememberedLinks && !known.has(linkId)) known.clear();
    const total = link.bytes + bytes;
    known.set(linkId, { ...link, bytes: total, revision: revision ?? link.revision });
    return total;
  }

  return {
    /** À appeler dans la transaction, avant d’enregistrer : le total compte ce que l’écriture ajoute. */
    spend(linkId, bytes) {
      const pending = state();
      const total = (pending.linkId === linkId ? pending.total : measure(linkId)) + bytes;
      if (total > limit) throw new RequestError(409, 'visitor_link_full', 'Ce lien a enregistré tout ce qu’il pouvait. Demandez un nouveau lien.');
      Object.assign(pending, { linkId, total });
    },
  };
}
