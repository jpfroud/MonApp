import type { CommentMention } from '../CommentMentionField';
import { t } from '../i18n/text.ts';

/** Nom du brouillon d’un commentaire pas encore posé. */
export const newComment = 'new';
/** L’envoi a échoué et son texte est déjà rendu à son auteur : le champ n’a rien à ajouter. */
export class ReturnedToAuthor extends Error {}

export interface CommentDraft {
  text: string;
  mentions: CommentMention[];
  /** Envoi qui n’a pas abouti : le même texte garde son identifiant, et le serveur ne l’écrit pas deux fois. */
  attempt?: { id: string; text: string };
  /** Texte d’avant, quand le brouillon modifie un message. */
  original?: string;
}

/** Textes commencés sur un tableau, partagés par la carte et le volet. */
export function createCommentDrafts() {
  const drafts = new Map<string, CommentDraft>();
  /** Textes dont l’envoi a échoué pendant qu’un autre s’écrivait : chacun revient quand son champ est libre. */
  const waiting: { name: string; draft: CommentDraft }[] = [];
  const listeners = new Set<() => void>();
  let sending = 0;

  function set(name: string, draft?: CommentDraft) {
    if (draft?.text) drafts.set(name, draft);
    else drafts.delete(name);
    for (const listener of listeners) listener();
  }

  /** Rend à un champ vide le plus ancien texte qui l’attend. */
  function resume(name: string) {
    const index = drafts.has(name) ? -1 : waiting.findIndex(item => item.name === name);
    if (index >= 0) set(name, waiting.splice(index, 1)[0].draft);
  }

  return {
    get: (name: string) => drafts.get(name),
    set,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    resume,
    /** Réponses commencées, par fil. */
    replies: () => [...drafts.keys()].filter(name => name !== 'panel' && name !== newComment && !name.startsWith('edit:')),
    /** Retire et rend les textes de ces champs, envois refusés compris ; sans nom, tous. */
    take(names?: readonly string[]) {
      const wanted = (name: string) => !names || names.includes(name);
      const texts = [...[...drafts].filter(([name]) => wanted(name)).map(([, draft]) => draft), ...waiting.filter(({ name }) => wanted(name)).map(({ draft }) => draft)]
        .filter(({ text, original }) => text.trim() && text !== original).map(({ text }) => text);
      for (let index = waiting.length - 1; index >= 0; index--) if (wanted(waiting[index].name)) waiting.splice(index, 1);
      for (const name of [...drafts.keys()]) if (wanted(name)) set(name);
      return texts;
    },
    /** Un texte écrit, même jamais envoyé : il ne vit que dans cette page. */
    typed: () => sending > 0 || waiting.length > 0 || [...drafts.values()].some(({ text }) => text.trim()),
    /** Un envoi en cours ou sans réponse, une modification commencée : fermer la page les perdrait. */
    atRisk: () => sending > 0 || waiting.length > 0 || [...drafts.values()].some(({ attempt, original }) => attempt || original !== undefined),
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
  };
}

export type CommentDrafts = ReturnType<typeof createCommentDrafts>;

/** Textes du compte connecté, par tableau : ils vivent autant que l’onglet, et revenir sur un tableau les rend. */
const kept = new Map<string, CommentDrafts>();
let owner: string | undefined;
let warned = false;

/** Pour qui propose de recharger la page. */
export const commentsTyped = () => [...kept.values()].some(drafts => drafts.typed());
const commentsAtRisk = () => [...kept.values()].some(drafts => drafts.atRisk());

function holdUnload(event: BeforeUnloadEvent) {
  if (!commentsAtRisk()) return;
  event.preventDefault();
  event.returnValue = true;
}

export function keptCommentDrafts(accountId: string, boardId: string) {
  if (owner !== accountId) forgetCommentDrafts(owner);
  owner = accountId;
  let drafts = kept.get(boardId);
  if (!drafts) {
    drafts = createCommentDrafts();
    drafts.subscribe(() => { warned = false; });
    kept.set(boardId, drafts);
    window.addEventListener('beforeunload', holdUnload);
  }
  return drafts;
}

/** Une session finie ne laisse rien à la personne suivante, ni un tableau que l’on ne peut plus ouvrir. */
export function forgetCommentDrafts(accountId: string | undefined, boardId?: string) {
  if (accountId !== owner) return;
  if (boardId) { kept.delete(boardId); return; }
  owner = undefined;
  warned = false;
  kept.clear();
  window.removeEventListener('beforeunload', holdUnload);
}

/** Se déconnecter perdrait un de ces textes : la première demande le dit, la suivante passe. */
export function confirmCommentLoss() {
  if (warned || !commentsAtRisk()) return;
  warned = true;
  throw new Error(t('Un commentaire n’est pas encore enregistré. Déconnectez-vous encore une fois pour l’abandonner.'));
}

export const heldRevision = 'heldrevision';

/** Une modification commencée retient ce que la personne demande de fermer, la carte, le volet ou un de ses fils, et son formulaire le dit. */
export function holdsRevision(within = '.comment-card') {
  const form = document.querySelector(`${within} [data-unsaved]`);
  form?.dispatchEvent(new Event(heldRevision));
  return form !== null;
}

/** Sans réponse claire, le texte revient avec ce message ; le renvoyer tel quel n’écrit pas un second commentaire. */
export const unconfirmed = t('Envoi à confirmer. Réessayez pour vérifier le même commentaire.');

/** Message d’un refus. Sans réponse claire, on ne sait pas si le serveur a écrit, et il n’y a pas de message. */
export function refusal(failure: unknown) {
  return failure instanceof Error && 'status' in failure && Number(failure.status) < 500 ? failure.message : undefined;
}
