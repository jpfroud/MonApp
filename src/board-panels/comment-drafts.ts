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
  const listeners = new Set<() => void>();

  function set(name: string, draft?: CommentDraft) {
    if (draft?.text) drafts.set(name, draft);
    else drafts.delete(name);
    for (const listener of listeners) listener();
  }

  return {
    get: (name: string) => drafts.get(name),
    set,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Rend un texte dont l’envoi a échoué, au-dessus de ce qui s’est écrit depuis. */
    restore(name: string, draft: CommentDraft) {
      const since = drafts.get(name);
      if (!since) { set(name, draft); return; }
      const start = draft.text.length + 1;
      set(name, { text: `${draft.text}\n${since.text}`,
        mentions: [...draft.mentions, ...since.mentions.map(mark => ({ ...mark, start: mark.start + start, end: mark.end + start }))] });
    },
  };
}

export type CommentDrafts = ReturnType<typeof createCommentDrafts>;

/** Message d’un refus : le serveur n’a rien écrit. Sans réponse claire, on ne sait pas, et il n’y a pas de message. */
export function refusal(failure: unknown) {
  return failure instanceof Error && 'status' in failure && Number(failure.status) < 500 ? failure.message : undefined;
}
