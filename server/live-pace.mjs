/**
 * Cadence du direct dans les petites salles. L’envoi groupé part dix fois par seconde pour tous ; à quelques-uns, ce qui bouge part
 * dès son arrivée, au plus une fois tous les `quickInterval`. Une grande salle, ou un serveur déjà chargé, garde l’envoi groupé.
 */
export const quickInterval = 40;
/** À cette taille, les envois à toute la salle restent sous ceux de 120 personnes dix fois par seconde. */
export const quickRoomLimit = 40;
/** Envois rapides par seconde pour tout le serveur : au-delà, l’envoi groupé prend le relais. */
export const quickSendRate = 1500;

export function createLivePace({ size, flush, now = () => performance.now() }) {
  const boards = new Map();
  let credits = quickSendRate;
  let refilledAt = now();

  function run(boardId, pace) {
    pace.timer = undefined;
    const time = now();
    const people = size(boardId);
    credits = Math.min(quickSendRate, credits + (time - refilledAt) * quickSendRate / 1000);
    refilledAt = time;
    const { kinds } = pace;
    pace.kinds = new Set();
    if (people > credits || people > quickRoomLimit) return;
    credits -= people;
    pace.at = time;
    flush(boardId, kinds);
  }

  return {
    /** Quelque chose de cette nature vient de changer. */
    soon(boardId, kind) {
      let pace = boards.get(boardId);
      if (!pace?.timer && size(boardId) > quickRoomLimit) return;
      if (!pace && boards.size >= 1000) for (const [id, { timer }] of boards) if (!timer) boards.delete(id);
      if (!pace) boards.set(boardId, pace = { at: -Infinity, kinds: new Set(), timer: undefined });
      pace.kinds.add(kind);
      pace.timer ??= setTimeout(run, Math.max(0, Math.ceil(pace.at + quickInterval - now())), boardId, pace).unref();
    },
    /** Un envoi rapide attend déjà : l’envoi groupé lui laisse la place. */
    awaits: (boardId, kind) => Boolean(boards.get(boardId)?.timer && boards.get(boardId).kinds.has(kind)),
    forget(boardId) {
      clearTimeout(boards.get(boardId)?.timer);
      boards.delete(boardId);
    },
    close() {
      for (const { timer } of boards.values()) clearTimeout(timer);
      boards.clear();
    },
  };
}
