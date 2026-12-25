const flushInterval = 100;

/**
 * Ce qu’un lien en lecture reçoit d’une séance : le minuteur et l’étape présentée, sans personne. Ni nom, ni place, ni liste :
 * qui détient un lien de lecture n’apprend pas qui est là, et rien de ce qu’il envoie n’est lu.
 *
 * `hides` dit qu’une étape masquée cache un objet : ce lecteur ne connaît pas son identifiant, il apprend seulement qu’elle est masquée.
 */
export function createVisitorAudience({ timer: timerOf, hides, report = () => {} }) {
  const boards = new Map();
  let presentationOf = () => undefined;
  const failing = new Set();
  let timer;

  function presentationFor(boardId) {
    const shown = presentationOf(boardId);
    if (!shown?.id) return { presentation: null, ...shown };
    const { id, step, index, count, frameId, veiled, lifts, outlineTarget, plan } = shown;
    const objectId = outlineTarget?.id ?? frameId;
    return { presentation: { id, step, index, count, lifts, ...(plan && { plan }), ...(veiled && { veiled }), ...(hides(boardId, objectId) ? { covered: true } : { frameId: objectId }) } };
  }
  const reads = {
    timer: boardId => ({ type: 'visitor-timer', timer: timerOf(boardId) ?? null }),
    presentation: boardId => ({ type: 'visitor-presentation', ...presentationFor(boardId) }),
  };

  function flush() {
    for (const [boardId, clients] of boards) {
      for (const [kind, read] of Object.entries(reads)) {
        const waiting = [...clients].filter(({ audience }) => audience.waiting.has(kind));
        if (!waiting.length) continue;
        let message;
        // Une lecture de la base qui échoue se refait au passage suivant, et ne s’écrit qu’une fois dans les journaux.
        try {
          message = JSON.stringify(read(boardId));
          failing.delete(kind);
        } catch (error) {
          if (!failing.has(kind)) report(error);
          failing.add(kind);
          continue;
        }
        for (const { audience } of waiting) if (audience.offer(message)) audience.waiting.delete(kind);
      }
    }
  }
  const changed = kind => boardId => { for (const { audience } of boards.get(boardId) ?? []) audience.waiting.add(kind); };

  return {
    connect(read) { presentationOf = read; },
    /** `offer` rend faux tant que la liaison n’a pas tout envoyé : l’état le plus récent repart alors au passage suivant. */
    attach(client, { boardId, offer }) {
      client.audience = { boardId, offer, waiting: new Set(Object.keys(reads)) };
      if (!boards.has(boardId)) boards.set(boardId, new Set());
      boards.get(boardId).add(client);
      timer ??= setInterval(flush, flushInterval).unref();
    },
    detach(client) {
      const { audience } = client;
      if (!audience) return;
      client.audience = undefined;
      const clients = boards.get(audience.boardId);
      clients.delete(client);
      if (!clients.size) boards.delete(audience.boardId);
      if (boards.size) return;
      clearInterval(timer);
      timer = undefined;
    },
    timerChanged: changed('timer'),
    presentationChanged: changed('presentation'),
    close() {
      clearInterval(timer);
      timer = undefined;
      boards.clear();
    },
  };
}
