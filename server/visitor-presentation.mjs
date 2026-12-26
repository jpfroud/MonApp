/**
 * Ce qu’un visiteur présente, seul et sur son écran : les étapes du plan, sinon les zones dans leur ordre. Rien ne s’écrit et
 * personne n’est prévenu.
 *
 * Une étape masquée, ou posée sous une étape masquée, manque à la liste : ni son identifiant, ni son titre n’en sortent.
 */
export function createVisitorPresentation({ transaction, authorize, requireTurn, breakoutActive, outline, sequences }) {
  return {
    read: (sessionHash, linkId, scope) => transaction(() => {
      const boardId = authorize(sessionHash, linkId, scope);
      requireTurn(boardId);
      const planned = outline.visitorDeck(boardId, breakoutActive(boardId));
      const steps = planned.length ? planned : sequences.editableRootOrder(boardId).frames.map(({ id }) => ({ id }));
      const hidden = outline.curtain(boardId);
      return { plan: planned.length > 0, steps: hidden ? steps.filter(({ id }) => !hidden(id)) : steps };
    }, 'DEFERRED'),
  };
}
