import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { codeBlockMetrics } from './code-block';
import { useUnsavedWriting } from './unsaved-writing';
import './code-block-editor.css';
import { t } from './i18n/text.ts';

interface Completion {
  accept: () => void;
  reject: (message?: string) => void;
}

interface CodeBlockEditorProps {
  text: string | null;
  readOnly: boolean;
  canReplicateContent?: boolean;
  save: (next: string, expectedText: string | null, completion: Completion) => boolean;
  close: () => void;
}

export default function CodeBlockEditor({ text, readOnly, canReplicateContent = true, save, close }: CodeBlockEditorProps) {
  const [draft, setDraft] = useState<{ value: string; base: string | null } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(false);
  const replicationAllowed = useRef(canReplicateContent);
  const committed = text ?? '';
  // Verrouillé ou passé en lecture pendant la frappe : le brouillon reste sous les yeux de son auteur.
  const value = draft?.value ?? committed;
  const kept = readOnly && value !== committed;
  // Copie interdite : seules les lignes de cette personne lui reviennent.
  const base = draft?.base?.split('\n') ?? [];
  const writing = useUnsavedWriting(value === committed ? '' : canReplicateContent ? value : value.split('\n').filter(line => !base.includes(line)).join('\n'));
  const stale = Boolean(draft && draft.base !== text && draft.value !== committed);

  useEffect(() => {
    mounted.current = true;
    field.current?.focus({ preventScroll: true });
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    replicationAllowed.current = canReplicateContent;
    if (!canReplicateContent) setCopied(false);
  }, [canReplicateContent]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || pending || stale || !draft || draft.value === committed) return;
    setError('');
    setPending(true);
    writing.done();
    if (!save(draft.value, draft.base, {
      accept: () => { if (mounted.current) close(); },
      reject: message => {
        writing.again();
        if (!mounted.current) return;
        setPending(false);
        setError(message ?? t('Le code n’a pas pu être enregistré.'));
      },
    })) {
      writing.again();
      setPending(false);
      setError(t('Attendez la synchronisation du tableau, puis réessayez.'));
    }
  }

  async function copy() {
    if (!replicationAllowed.current || !value) return;
    setError('');
    try {
      await navigator.clipboard.writeText(value);
      if (mounted.current && replicationAllowed.current) setCopied(true);
    } catch {
      if (mounted.current && replicationAllowed.current) setError(t('Le code n’a pas pu être copié.'));
    }
  }

  return <form className="code-editor" onSubmit={submit}>
    <label>{t('Code')}
      <textarea ref={field} value={value} readOnly={readOnly || pending} rows={12} wrap="off" dir="ltr"
        maxLength={codeBlockMetrics.sourceLimit} spellCheck={false} autoCapitalize="off" autoComplete="off"
        onChange={event => {
          setDraft({ value: event.currentTarget.value, base: draft ? draft.base : text });
          setError('');
          setCopied(false);
        }}
        onKeyDown={event => {
          if (!event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        }}/>
    </label>
    {error && <p className="form-error" role="alert">{error}</p>}
    {kept && <p className="code-editor-conflict" role="status">{t('Ce bloc ne peut plus être modifié pour le moment. Votre texte est encore dans l’éditeur, sans être enregistré.')}</p>}
    {!readOnly && !pending && stale && <div className="code-editor-conflict" role="status">
      <p>{t('Le code a changé sur le tableau. Votre texte est encore dans l’éditeur.')}</p>
      <div className="code-editor-choices">
        <button type="button" className="button button-secondary" onClick={() => { setDraft(null); setError(''); setCopied(false); }}>{t('Charger la version actuelle')}</button>
        <button type="button" className="button button-secondary" onClick={() => { setDraft({ value, base: text }); setError(''); }}>{t('Conserver mon texte')}</button>
      </div>
    </div>}
    <div className="dialog-actions">
      <span role="status" className="code-editor-status">{pending ? t('Enregistrement…') : canReplicateContent && copied ? t('Code copié.') : ''}</span>
      <button type="button" className="button button-secondary" disabled={!canReplicateContent || !value} onClick={() => void copy()}>{t('Copier le code')}</button>
      {!readOnly && <button type="submit" className="button button-primary" disabled={pending || stale || value === committed}>{t('Enregistrer le code')}</button>}
    </div>
  </form>;
}
