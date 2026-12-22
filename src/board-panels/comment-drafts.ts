import type { CommentMention } from '../CommentMentionField';

export interface CommentDraft {
  text: string;
  mentions: CommentMention[];
  /** Envoi resté sans réponse : le même texte garde son identifiant, et le serveur ne l’écrit pas deux fois. */
  attempt?: { id: string; text: string };
  /** Texte d’avant, quand le brouillon modifie un message. */
  original?: string;
}

/** Textes commencés, gardés en mémoire tant que le tableau est ouvert et partagés par la carte et le volet. */
export function createCommentDrafts() {
  const drafts = new Map<string, CommentDraft>();
  /** Textes dont l’envoi a échoué pendant qu’un autre s’écrivait : chacun revient quand son champ est libre. */
  const waiting: { name: string; draft: CommentDraft }[] = [];
  const listeners = new Set<() => void>();
  let sending = 0;
  let warned = false;

  function set(name: string, draft?: CommentDraft) {
    warned = false;
    if (draft?.text) drafts.set(name, draft);
    else drafts.delete(name);
    for (const listener of listeners) listener();
  }

  /** Rend à un champ vide le plus ancien texte qui l’attend. */
  function resume(name: string) {
    const index = drafts.has(name) ? -1 : waiting.findIndex(item => item.name === name);
    if (index >= 0) set(name, waiting.splice(index, 1)[0].draft);
  }

  /** Un envoi en cours ou sans réponse, une modification commencée : quitter la page les perdrait. */
  const atRisk = () => sending > 0 || waiting.length > 0 || [...drafts.values()].some(({ attempt, original }) => attempt || original !== undefined);

  return {
    get: (name: string) => drafts.get(name),
    set,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    resume,
    atRisk,
    /** Le texte part avec son envoi, qui finit par `settle` ou `restore`. */
    depart(name: string) {
      sending++;
      set(name);
    },
    settle(name: string) {
      sending--;
      resume(name);
    },
    /** Rend un texte dont l’envoi a échoué, sans le mêler à ce qui s’est écrit depuis. */
    restore(name: string, draft: CommentDraft) {
      sending--;
      if (drafts.has(name)) waiting.push({ name, draft });
      else set(name, draft);
    },
    /** Quitter le tableau perdrait un de ces textes : la première demande le dit, la suivante passe. */
    mayLeave(notify: (text: string) => void) {
      if (warned || !atRisk()) return true;
      warned = true;
      notify('Un commentaire n’est pas encore enregistré. Quittez encore une fois pour l’abandonner.');
      return false;
    },
  };
}

export type CommentDrafts = ReturnType<typeof createCommentDrafts>;

export const heldRevision = 'heldrevision';

/** Une modification commencée retient ce que la personne demande de fermer, la carte, le volet ou un de ses fils, et son formulaire le dit. */
export function holdsRevision(within = '.comment-card') {
  const form = document.querySelector(`${within} [data-unsaved]`);
  form?.dispatchEvent(new Event(heldRevision));
  return form !== null;
}

/** Sans réponse claire, le texte revient avec ce message ; le renvoyer tel quel n’écrit pas un second commentaire. */
export const unconfirmed = 'Envoi à confirmer. Réessayez pour vérifier le même commentaire.';

/** Message d’un refus : le serveur n’a rien écrit. Sans réponse claire, on ne sait pas, et il n’y a pas de message. */
export function refusal(failure: unknown) {
  return failure instanceof Error && 'status' in failure && Number(failure.status) < 500 ? failure.message : undefined;
}
