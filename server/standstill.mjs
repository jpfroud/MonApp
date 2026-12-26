/**
 * Arrêts du serveur : processus gelé, disque ou machine saturés. À la reprise, tout ce que les pages ont envoyé entre-temps se lit d’un coup.
 * Les limites de débit comptent à la lecture ; sans ce registre, une personne simplement active passerait pour un abus.
 *
 * Chacune reçoit, pour la durée de l’arrêt, le débit qu’elle avait déjà : jamais plus, en moyenne, que la limite ordinaire.
 */
const noticed = 250;
/** Au-delà, une page a de toute façon perdu sa liaison. */
const longest = 60_000;
/** Le temps de lire ce qui attendait dans les tampons du réseau. */
const lasting = 10_000;

export function createStandstill(perSecond, now = () => performance.now()) {
  let beatAt = now();
  let past = 0;
  /** Jusqu’à quand le dernier arrêt explique encore un message en retard. */
  let until = -Infinity;
  /** Arrêts trop anciens pour compter encore, même pour une liaison restée silencieuse depuis. */
  let forgotten = 0;
  const missed = time => { const gap = time - beatAt; return gap >= noticed ? gap : 0; };
  return {
    /** À appeler régulièrement, bien plus souvent que `noticed`. */
    beat() {
      const time = now();
      const gap = missed(time);
      if (gap && beatAt >= until) forgotten = past;
      if (gap) until = time + lasting;
      past += gap;
      beatAt = time;
    },
    /** Ce qu’une liaison ouverte maintenant a déjà vu passer. */
    account: () => ({ seen: past + missed(now()), credit: 0 }),
    /** Vrai si ce message de trop attendait pendant un arrêt : il prend sur ce que cet arrêt a retenu. */
    forgives(account) {
      const time = now();
      const gap = missed(time);
      const total = past + gap;
      const old = !gap && time >= until ? total : gap && beatAt >= until ? past : forgotten;
      if (account.seen < old || !gap && time >= until) Object.assign(account, { seen: old, credit: 0 });
      account.credit += Math.min(longest, total - account.seen) * perSecond / 1000;
      account.seen = total;
      if (account.credit < 1) return false;
      account.credit--;
      return true;
    },
  };
}
