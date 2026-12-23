import { RequestError } from './validation.mjs';

/** Le journal garde tout ce qu’un lien écrit, même ce qui est supprimé ensuite : il ne peut pas grossir sans fin. */
export const visitorLinkByteLimit = 256 * 1024 * 1024;
const rememberedLinks = 1_000;

export function createVisitorLinkUsage(db, { limit = visitorLinkByteLimit } = {}) {
  const linkById = db.prepare('SELECT board_id, created_at FROM board_visitor_links WHERE id = ?');
  const written = db.prepare(`SELECT coalesce(sum(octet_length(payload)), 0) AS bytes FROM board_visitor_operations
    WHERE board_id = ? AND created_at >= ?`);
  const used = new Map();

  /** Relu dans le journal au premier usage : un redémarrage ne remet pas le compte à zéro. */
  function measure(linkId) {
    const link = linkById.get(linkId);
    return link ? written.get(link.board_id, new Date(link.created_at).toISOString()).bytes : 0;
  }

  return {
    /** À appeler avant d’enregistrer : le total compte ce que l’écriture ajoute. */
    spend(linkId, bytes) {
      const total = (used.get(linkId) ?? measure(linkId)) + bytes;
      if (total > limit) throw new RequestError(409, 'visitor_link_full', 'Ce lien a enregistré tout ce qu’il pouvait. Demandez un nouveau lien.');
      if (used.size >= rememberedLinks) used.clear();
      used.set(linkId, total);
    },
  };
}
