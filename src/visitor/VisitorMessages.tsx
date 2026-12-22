import { useEffect } from 'react';
import type { VisitorCommentDraft } from '../VisitorNoteComments';
import type { VisitorEditing } from './use-visitor-edits';
import type { VisitorVisit } from './use-visitor-visit';

/** Ce que l’invité doit savoir ou récupérer : un refus, une reprise en attente, un texte qui n’a pas pu être enregistré. */
export default function VisitorMessages({ visit, editing, commentDraft, clearComment, open }: {
  visit: Pick<VisitorVisit, 'failure' | 'connection'>;
  editing: Pick<VisitorEditing, 'notice' | 'dismissNotice' | 'retry' | 'drafts' | 'clearDrafts'>;
  commentDraft: VisitorCommentDraft | undefined;
  clearComment: () => void;
  /** Le tableau est affiché : hors de lui, l’entrée montre déjà l’échec. */
  open: boolean;
}) {
  const { notice, drafts, dismissNotice } = editing;
  const comment = commentDraft?.text.trim() ? commentDraft.text : undefined;
  const message = open ? notice?.text || visit.failure : undefined;
  // Un message sans suite s’efface comme celui des membres ; une reprise en attente et un brouillon restent.
  useEffect(() => {
    if (!notice || notice.retry) return;
    const timer = window.setTimeout(dismissNotice, 4600);
    return () => window.clearTimeout(timer);
  }, [dismissNotice, notice]);
  if (!message && !drafts.length && comment === undefined) return null;
  return <div className="visitor-messages" data-open={open || undefined} data-block-canvas-shortcuts>
    {message && <div className="visitor-message">
      <p role="alert">{message}</p>
      {notice?.retry && <button type="button" className="button button-secondary" disabled={!visit.connection?.writable} onClick={editing.retry}>Réessayer l’enregistrement</button>}
    </div>}
    {drafts.length > 0 && <div className="visitor-draft">
      {drafts.map((draft, index) => <label key={index}>Texte non enregistré
        <textarea readOnly rows={3} value={draft} onFocus={event => event.currentTarget.select()}/></label>)}
      <button type="button" className="text-button" onClick={editing.clearDrafts}>Fermer le brouillon</button>
    </div>}
    {comment !== undefined && <div className="visitor-draft">
      <label>Commentaire non publié<textarea readOnly rows={3} value={comment} onFocus={event => event.currentTarget.select()}/></label>
      <button type="button" className="text-button" onClick={clearComment}>Fermer le brouillon de commentaire</button>
    </div>}
  </div>;
}
