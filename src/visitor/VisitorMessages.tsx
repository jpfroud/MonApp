import { useEffect, type ReactNode } from 'react';
import type { VisitorCommentDraft, VisitorCommentTarget } from '../VisitorNoteComments';
import type { VisitorEditing } from './use-visitor-edits';
import type { VisitorVisit } from './use-visitor-visit';
import { t } from '../i18n/text.ts';

const message = (text: string, actions?: ReactNode) => <div className="visitor-message"><p role="alert">{text}</p>{actions}</div>;

/** Ce que l’invité doit savoir ou récupérer : un refus, une reprise en attente, un texte qui n’a pas pu être enregistré. */
export default function VisitorMessages({ visit, editing, commentDrafts, clearComment, open }: {
  visit: Pick<VisitorVisit, 'failure' | 'connection'>;
  editing: Pick<VisitorEditing, 'notice' | 'dismissNotice' | 'stalled' | 'abandonable' | 'retry' | 'abandon' | 'drafts' | 'dropDraft' | 'canRestoreDraft' | 'restoreDraft'>;
  commentDrafts: readonly VisitorCommentDraft[];
  clearComment: (target: VisitorCommentTarget) => void;
  /** Le tableau est affiché : hors de lui, l’entrée montre déjà l’échec. */
  open: boolean;
}) {
  const { notice, drafts, dismissNotice, stalled } = editing;
  const comments = commentDrafts.filter(({ text }) => text.trim());
  // Une attente reste affichée tant qu’elle dure ; un message sans suite s’efface comme celui des membres.
  const lasting = !open ? undefined : stalled ? t('Connexion interrompue. Votre dernière modification attend d’être enregistrée.') : visit.failure || undefined;
  const passing = open ? notice?.text : undefined;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(dismissNotice, 4600);
    return () => window.clearTimeout(timer);
  }, [dismissNotice, notice]);
  if (!lasting && !passing && !drafts.length && !comments.length) return null;
  return <div className="visitor-messages" data-open={open || undefined} data-block-canvas-shortcuts>
    {lasting && message(lasting, stalled && <>
      <button type="button" className="button button-secondary" disabled={!visit.connection?.writable} onClick={editing.retry}>{t('Réessayer l’enregistrement')}</button>
      {editing.abandonable && <button type="button" className="button button-secondary" onClick={editing.abandon}>{t('Abandonner cette modification')}</button>}
    </>)}
    {passing && message(passing)}
    {drafts.map((draft, index) => {
      const place = drafts.length > 1 ? { number: index + 1, count: drafts.length } : undefined;
      return <div className="visitor-draft" key={draft}>
        <label>{place ? t('Texte non enregistré {number} sur {count}', place) : t('Texte non enregistré')}<textarea readOnly rows={3} value={draft} onFocus={event => event.currentTarget.select()}/></label>
        {editing.canRestoreDraft(draft) && <button type="button" className="button button-secondary" onClick={() => editing.restoreDraft(draft)}>{place ? t('Remettre dans l’objet {number} sur {count}', place) : t('Remettre dans l’objet')}</button>}
        <button type="button" className="text-button" onClick={() => editing.dropDraft(draft)}>{place ? t('Fermer le brouillon {number} sur {count}', place) : t('Fermer le brouillon')}</button>
      </div>;
    })}
    {comments.map(({ target, text }, index) => {
      const place = comments.length > 1 ? { number: index + 1, count: comments.length } : undefined;
      return <div className="visitor-draft" key={`${target.scope}/${target.objectId}/${target.createdRevision}`}>
        <label>{place ? t('Commentaire non publié {number} sur {count}', place) : t('Commentaire non publié')}<textarea readOnly rows={3} value={text} onFocus={event => event.currentTarget.select()}/></label>
        <button type="button" className="text-button" onClick={() => clearComment(target)}>{place ? t('Fermer le brouillon de commentaire {number} sur {count}', place) : t('Fermer le brouillon de commentaire')}</button>
      </div>;
    })}
  </div>;
}
