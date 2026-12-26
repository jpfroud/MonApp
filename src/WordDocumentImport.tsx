import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { DocumentReading } from './BoardDocumentEditor';
import { readWordDocument, wordDocumentFileLimit } from './word-document-import';
import { t } from './i18n/text.ts';

type Props = { close: () => void; insert: (text: string) => Promise<void>; setSaving: (value: boolean) => void };

export default function WordDocumentImport({ close, insert, setSaving }: Props) {
  const reading = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const mounted = useRef(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof readWordDocument>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      reading.current?.abort();
    };
  }, []);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    if (submitting.current) return;
    reading.current?.abort();
    reading.current = null;
    setPreview(undefined);
    setBusy(false);
    setError('');
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (!/\.docx$/iu.test(file.name) || !file.size || file.size > wordDocumentFileLimit) {
      setError(t('Sélectionnez un fichier Word .docx de 2 Mio maximum.'));
      return;
    }
    const controller = new AbortController();
    reading.current = controller;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = await readWordDocument(bytes, controller.signal);
      if (!controller.signal.aborted) setPreview(parsed);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('Le document Word n’a pas pu être lu.'));
    } finally {
      if (reading.current === controller) {
        reading.current = null;
        setBusy(false);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reading.current || submitting.current || !preview) return;
    submitting.current = true;
    setBusy(true);
    setSaving(true);
    setError('');
    try {
      await insert(preview.text);
      if (mounted.current) close();
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : t('Le document n’a pas pu être ajouté.'));
    } finally {
      submitting.current = false;
      if (mounted.current) {
        setSaving(false);
        setBusy(false);
      }
    }
  }

  return <form className="stack-form" onSubmit={event => void submit(event)}>
    <label>{t('Fichier Word')}<input type="file" autoFocus accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      disabled={submitting.current} onChange={event => void readFile(event)}/></label>
    {!preview && <p className="field-hint">{t('Titres, intertitres et paragraphes. 2 Mio maximum.')}</p>}
    {busy && <p className="field-hint" role="status">{submitting.current ? t('Ajout du document…') : t('Lecture du fichier…')}</p>}
    {preview && <section aria-label={t('Aperçu du document')}><DocumentReading document={preview.document}/></section>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={submitting.current} onClick={close}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={busy || !preview}>{t('Insérer le document')}</button>
    </div>
  </form>;
}
