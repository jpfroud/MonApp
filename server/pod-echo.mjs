/**
 * Indications données depuis une route qui n’est pas celle d’un tableau (lot 44, étape D6 ; ADR-0007) : réglage d’un espace, nom d’une personne,
 * étiquette posée par une analyse de fond. Le pod qui les donne ne voit que ses propres salles ; ce module les redonne dans les autres pods.
 *
 * L’annonce ne porte que des identifiants : chaque pod relit en base ce que ses pages doivent voir. Elle part après le changement : si le pod
 * meurt entre les deux, une page garde l’ancien affichage jusqu’à sa prochaine lecture. Aucun droit n’en dépend : ils se relisent ailleurs.
 */
const whole = '*';

export function createPodEcho({ pods, store, live, desks, report = error => console.error('Canevif pod echo:', error.code ?? error.name) }) {
  const rooms = () => [...new Set(live.pages().map(({ boardId }) => boardId))];
  const show = {
    classification: ({ boardId, label }) => live.broadcast(boardId, { type: 'board-classification-changed', label }),
    space: ({ boardId, spaceId, organizationId }) => live.broadcast(boardId, { type: 'board-space-changed', spaceId: spaceId ?? null, organizationId }),
    files: ({ boardId }) => live.broadcast(boardId, { type: 'attachments-changed' }),
    links: ({ boardId }) => live.broadcast(boardId, { type: 'board-visitor-links-changed' }),
    versions: ({ boardId }) => live.publishVersionsChanged(boardId),
  };
  const tell = (kind, subject, detail) => { if (pods) try { store.tellPods(kind, subject, detail); } catch (error) { report(error); } };

  function forget(boardId) {
    store.forgetObjects(boardId);
    desks.tell([['objects', boardId]]);
    live.forgetScene(boardId);
  }
  /** Une salle à la fois : le fil principal rend la main entre deux. */
  let catching = false;
  let again = false;
  async function catchUp() {
    again = true;
    if (catching) return;
    catching = true;
    try { while (again) { again = false; await reread(); } } finally { catching = false; }
  }
  async function reread() {
    for (const { id, name } of store.accountProfile.names([...new Set(live.pages().map(page => page.userId))])) live.renameAccount(id, name, []);
    for (const boardId of rooms()) {
      await new Promise(resolve => setImmediate(resolve));
      try {
        for (const place of store.classifications.placesOf([boardId])) for (const part of Object.values(show)) part(place);
        live.refreshMembers(boardId, { sceneUnchanged: true });
      } catch (error) { report(error); }
    }
  }
  if (pods) {
    pods.news.on('objects', ({ subject }) => forget(subject));
    pods.news.on('board-shown', ({ subject, detail }) => {
      if (!Object.hasOwn(show, detail) || !rooms().includes(subject)) return;
      for (const place of store.classifications.placesOf([subject])) show[detail](place);
    });
    pods.news.on('space-shown', ({ subject, detail }) => {
      const open = Object.hasOwn(show, detail) ? rooms() : [];
      if (open.length) for (const place of store.classifications.placesOf(open)) if (subject === whole || place.organizationId === subject) show[detail](place);
    });
    pods.news.on('renamed', ({ subject }) => {
      const { name, boardIds } = store.accountProfile.called(subject) ?? {};
      if (name !== undefined) live.renameAccount(subject, name, boardIds);
    });
    // Des annonces ont pu manquer : tout ce que montrent les pages de ce pod se relit.
    pods.news.onMissed(() => {
      for (const boardId of pods.boards()) forget(boardId);
      void catchUp().catch(report);
    });
  }

  return {
    /** Ces fonctions s’appellent une fois l’indication donnée dans ce pod. `what` : une clé de `show`. */
    board(boardId, what) { if (pods && pods.lease(boardId) === undefined) tell('board-shown', boardId, what); },
    /** Sans espace nommé : tous les tableaux de l’installation. */
    space(organizationId, what) { tell('space-shown', organizationId ?? whole, what); },
    renamed: userId => tell('renamed', userId),
  };
}
