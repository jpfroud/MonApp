import { useId, useLayoutEffect, useMemo, useRef } from 'react';
import { summarizeNotes } from './note-summary';
import './note-summary.css';
import { plural, t } from './i18n/text.ts';

interface Props {
  notes: readonly { id: string; text?: string }[] | undefined;
  canRefresh: boolean;
  onRefresh: () => void;
  onSource: (id: string) => void;
}

export default function NoteSummaryDialog({ notes, canRefresh, onRefresh, onSource }: Props) {
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  const summary = useMemo(() => notes && summarizeNotes(notes), [notes]);
  const numbers = new Map(notes?.map((note, index) => [note.id, index + 1]));
  const count = numbers.size;
  const cited = new Set(summary?.excerpts.flatMap(excerpt => excerpt.sourceIds)).size;

  useLayoutEffect(() => {
    (summary || !canRefresh ? heading.current : refresh.current)?.focus({ preventScroll: true });
  }, [canRefresh, summary]);

  return <section className="note-summary" aria-labelledby={title}>
    <h3 ref={heading} id={title} tabIndex={-1}>{notes ? t('Extraits des post-it sélectionnés') : t('Aperçu à recalculer')}</h3>
    {!summary && <div>
      <p className="field-hint" role="status">{canRefresh ? t('Un post-it a changé depuis le calcul de l’aperçu.')
        : t('La sélection a changé ou se synchronise. Attendez la synchronisation ou sélectionnez de nouveau les post-it.')}</p>
      <button ref={refresh} className="button button-secondary" type="button" disabled={!canRefresh} onClick={onRefresh}>{t('Recalculer l’aperçu')}</button>
    </div>}
    {summary && <p className="field-hint">{plural(cited, 'Aperçu calculé dans ce navigateur. 1 post-it cité sur {count}.', 'Aperçu calculé dans ce navigateur. {cited} post-it cités sur {count}.', { cited, count })}</p>}
    {!!summary?.keywords.length && <p className="field-hint note-summary-keywords"><strong>{t('Mots-clés communs')}</strong> {summary.keywords.join(' · ')}</p>}
    {summary && !summary.excerpts.length && <p className="field-hint">{t('La sélection ne contient aucun texte à citer.')}</p>}
    {!!summary?.excerpts.length && <ol aria-label={t('Extraits et sources')}>
      {summary.excerpts.map((excerpt, index) => <li key={index}>
        <blockquote>{excerpt.text}</blockquote>
        <div className="note-summary-sources">
          {excerpt.sourceIds.map(id => <button key={id} type="button" className="text-button"
            aria-label={t('Aller au post-it source {number}', { number: numbers.get(id) ?? '' })} onClick={() => onSource(id)}>{t('Post-it {number}', { number: numbers.get(id) ?? '' })}</button>)}
        </div>
      </li>)}
    </ol>}
  </section>;
}
