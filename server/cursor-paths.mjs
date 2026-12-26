/**
 * Chemin des curseurs entre deux envois. Une page envoie sa place toutes les 42 ms ; garder seulement la dernière au moment de
 * l’envoi groupé donnait des pas inégaux chez les autres. Chaque place part donc avec son heure, et la page qui regarde les rejoue.
 * Rien n’est enregistré.
 */

/** Une page honnête en envoie trois par dixième de seconde ; au-delà, seule la dernière place se remplace. */
const pointLimit = 6;
const clockSlack = 2000;
/** Une horloge qui dérive, ou un réseau devenu plus lent, se rattrape d’une milliseconde par seconde. */
const drift = 1 / 1000;

const hundredth = value => Math.round(value * 100) / 100;

/**
 * Traduit l’heure donnée par une page dans celle du serveur, au millième. Seul l’écart entre deux heures vient de la page : une heure
 * inventée ne change que l’allure de ses propres gestes, et ne tombe jamais dans l’avenir.
 */
export function createSenderClock() {
  let base;
  let heardAt = 0;
  return function stamp(at, now = performance.now()) {
    if (typeof at !== 'number' || !Number.isFinite(at)) return undefined;
    const offset = now - at;
    base = base === undefined || Math.abs(offset - base) > clockSlack ? offset : Math.min(offset, base + (now - heardAt) * drift);
    heardAt = now;
    return Math.round(at + base);
  };
}

export function createCursorPaths({ now = () => performance.now() } = {}) {
  /** Par tableau, puis par personne : x, y et heure de chaque place ; une liste vide, un curseur parti. */
  const boards = new Map();
  const pathsOf = boardId => boards.get(boardId) ?? boards.set(boardId, new Map()).get(boardId);
  return {
    point(boardId, id, x, y, at = Math.round(now())) {
      const paths = pathsOf(boardId);
      const path = paths.get(id);
      const place = [hundredth(x), hundredth(y), at];
      if (!path) return paths.set(id, place);
      // Deux onglets d’une même personne : l’ordre des heures fait foi.
      if (path.length === pointLimit * 3) path.length -= 3;
      if (path.length && path.at(-1) >= at) place[2] = path.at(-1) + 1;
      path.push(...place);
    },
    gone(boardId, id) { pathsOf(boardId).set(id, []); },
    /** Tableaux qui ont quelque chose à envoyer. */
    waiting: () => [...boards.keys()],
    /** Ce qui attend, une fois : `[personne, x, y, âge, …]`, ou `[personne]` si son curseur ne se montre plus. L’âge se compte depuis `at`. */
    take(boardId, visible) {
      const paths = boards.get(boardId);
      if (!paths) return undefined;
      boards.delete(boardId);
      // Une rafale s’étale d’une milliseconde par place : l’envoi ne part jamais avant la dernière, qui garde ainsi son rang.
      let at = Math.round(now());
      for (const path of paths.values()) if (path.length) at = Math.max(at, path.at(-1));
      return { at, moves: Array.from(paths, ([id, path]) => path.length && visible(id) ? [id, ...path.map((value, index) => index % 3 === 2 ? at - value : value)] : [id]) };
    },
    forget(boardId) { boards.delete(boardId); },
  };
}
