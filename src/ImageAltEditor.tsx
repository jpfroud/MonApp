import { useId, useLayoutEffect, useState, type FormEvent } from 'react';
import { t } from './i18n/text.ts';
import { useUnsavedWriting } from './unsaved-writing';

type Mode = 'unset' | 'description' | 'decorative';
type Draft = { before: string | null; mode: Mode; text: string };
type Completion = { accept: () => void; reject: (message?: string) => void };

const limit = 240;
const forbidden = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
const invisible = /^[\s\p{Default_Ignorable_Code_Point}]*$/u;

function draftFrom(value: string | null): Draft {
  return { before: value, mode: value === null ? 'unset' : value === '' ? 'decorative' : 'description', text: value ?? '' };
}

export default function ImageAltEditor({ value, canEdit, paused = false, save }: {
  value: string | null;
  canEdit: boolean;
  /** L’écriture va revenir : la description commencée attend. */
  paused?: boolean;
  save: (next: string | null, expected: string | null, completion: Completion) => boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; failed: boolean } | null>(null);
  const heading = useId();
  const hint = useId();
  const current = draft ?? draftFrom(value);
  const normalized = current.text.normalize('NFC');
  const valid = current.mode !== 'description' || (normalized.length <= limit && !invisible.test(normalized) && !forbidden.test(normalized));
  const next = current.mode === 'description' ? normalized : current.mode === 'decorative' ? '' : null;
  const writing = useUnsavedWriting(draft && current.mode === 'description' && next !== value ? current.text : '');
  // Verrouillé ou passé en lecture : la description commencée revient à son auteur.
  useLayoutEffect(() => {
    if (canEdit || paused || !draft || pending) return;
    writing.giveBack();
    setDraft(null);
  }, [canEdit, draft, paused, pending, writing]);
  const waits = pending || paused;
  const stale = draft !== null && draft.before !== value && !pending;

  function change(fields: Partial<Pick<Draft, 'mode' | 'text'>>) {
    setDraft(previous => ({ ...(previous ?? draftFrom(value)), ...fields }));
    setFeedback(null);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !draft || pending || stale || !valid || next === value) return;
    setFeedback(null);
    setPending(true);
    writing.done();
    const queued = save(next, draft.before, {
      accept: () => {
        setDraft(null);
        setPending(false);
        setFeedback({ message: t('Texte alternatif enregistré.'), failed: false });
      },
      reject: message => {
        writing.again();
        setPending(false);
        setFeedback({ message: message || t('Le texte alternatif n’a pas pu être enregistré.'), failed: true });
      },
    });
    if (!queued) {
      writing.again();
      setPending(false);
      setFeedback({ message: t('La modification n’a pas pu être envoyée. Réessayez lorsque le tableau est disponible.'), failed: true });
    }
  }

  return <section className="stack-form" aria-labelledby={heading}>
    <h3 id={heading}>{t('Texte alternatif de l’image')}</h3>
    {canEdit || paused && draft ? <form className="stack-form" onSubmit={submit}>
      <label>{t('Description de l’image')}<select value={current.mode} disabled={waits || stale} onChange={event => change({ mode: event.currentTarget.value as Mode })}>
        <option value="unset">{t('Non renseignée')}</option>
        <option value="description">{t('Texte alternatif')}</option>
        <option value="decorative">{t('Image décorative')}</option>
      </select></label>
      {current.mode === 'description' && <>
        <label>{t('Texte alternatif')}<input type="text" value={current.text} maxLength={limit} readOnly={waits || stale} aria-describedby={hint}
          aria-invalid={current.text.length > 0 && !valid ? true : undefined} onChange={event => change({ text: event.currentTarget.value })}/></label>
        <p id={hint} className="field-hint">{t('Décrivez ce que l’image communique sur une ligne de {limit} caractères au maximum.', { limit })}</p>
      </>}
      {stale && <div className="stack-form">
        <p className="form-error" role="alert">{t('Le texte alternatif a changé pendant votre saisie.')}</p>
        <button type="button" className="button button-secondary" onClick={() => { setDraft(null); setFeedback(null); }}>{t('Reprendre la description enregistrée')}</button>
        <button type="button" className="button button-secondary" onClick={() => {
          setDraft(previous => previous && { ...previous, before: value });
          setFeedback(null);
        }}>{t('Garder ma saisie')}</button>
      </div>}
      {feedback && <p className={feedback.failed ? 'form-error' : 'field-hint'} role={feedback.failed ? 'alert' : 'status'}>{feedback.message}</p>}
      <button type="submit" className="button button-secondary" disabled={!draft || waits || stale || !valid || next === value}>
        {pending ? t('Enregistrement…') : t('Enregistrer le texte alternatif')}
      </button>
    </form> : <p>{value === null ? t('Texte alternatif non renseigné.') : value === '' ? t('Image décorative.') : value}</p>}
  </section>;
}
