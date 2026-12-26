import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest, PresenterNote } from './model';
import { t } from './i18n/text.ts';

type PresenterNoteDraft = Omit<PresenterNote, 'text'> & { text: string };
export type PresenterNoteDrafts = Map<string, PresenterNoteDraft>;

const failureText = (error: unknown) => error instanceof Error ? error.message : t('Les notes sont temporairement indisponibles.');
function noteFailure(error: unknown) {
  if (!error || typeof error !== 'object') return {};
  const status = 'status' in error ? error.status : undefined;
  const details = 'details' in error ? error.details : undefined;
  const code = details && typeof details === 'object' && 'code' in details ? details.code : undefined;
  return { status, code };
}

export default function PresenterNotes({ boardId, frameId, frameName, userId, drafts, request }: {
  boardId: string;
  frameId: string;
  frameName?: string;
  userId: string;
  drafts: PresenterNoteDrafts;
  request: ApiRequest;
}) {
  const path = `/boards/${encodeURIComponent(boardId)}/presenter-notes/${encodeURIComponent(frameId)}`;
  const [note, setNote] = useState<PresenterNote | null>(null);
  const [text, setText] = useState('');
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);
  const forget = useCallback(() => {
    drafts.delete(frameId);
    setText('');
    setNote(null);
    setChanged(false);
    setSaved(false);
  }, [drafts, frameId]);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    request<{ note: PresenterNote }>(path, 'GET', undefined, controller.signal, { 'X-Canevif-Account': userId }).then(({ note: current }) => {
      if (controller.signal.aborted) return;
      const savedText = current.text ?? '';
      const draft = drafts.get(frameId);
      setNote(current);
      if (!draft || draft.frameRevision !== current.frameRevision || draft.text === savedText) {
        drafts.delete(frameId);
        setText(savedText);
        setChanged(false);
      } else {
        setText(draft.text);
        setChanged(draft.version !== current.version);
      }
    }).catch(failure => {
      if (controller.signal.aborted) return;
      const { status } = noteFailure(failure);
      if (status === 401 || status === 403 || status === 404) forget();
      setError(failureText(failure));
    });
    return () => {
      controller.abort();
      activeRequest.current?.abort();
    };
  }, [attempt, drafts, forget, frameId, path, request, userId]);

  function edit(value: string) {
    if (!note) return;
    const original = drafts.get(frameId) ?? note;
    if (!changed && value === (note.text ?? '')) drafts.delete(frameId);
    else drafts.set(frameId, { text: value, version: original.version, frameRevision: original.frameRevision });
    setText(value);
    setSaved(false);
  }

  function acceptCurrent(replace: boolean) {
    if (!note) return;
    if (replace) drafts.set(frameId, { text, version: note.version, frameRevision: note.frameRevision });
    else { setText(note.text ?? ''); drafts.delete(frameId); }
    setChanged(false);
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!note || busy || changed || text === (note.text ?? '')) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await request<{ note: PresenterNote }>(path, 'PUT', {
        text: text.trim() ? text : null, expectedVersion: note.version, frameRevision: note.frameRevision,
      }, controller.signal, { 'X-Canevif-Account': userId });
      if (controller.signal.aborted) return;
      setNote(result.note);
      setText(result.note.text ?? '');
      drafts.delete(frameId);
      setSaved(true);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const { code, status } = noteFailure(failure);
      if (status === 401 || status === 403 || status === 404) forget();
      setError(failureText(failure));
      if (code === 'presenter_note_changed' || code === 'presenter_frame_changed') {
        setText('');
        setNote(null);
        setAttempt(current => current + 1);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  return <form className="presenter-notes" onSubmit={save}>
    {frameName && <p className="presenter-notes-frame">{frameName}</p>}
    <label>{t('Notes privées de la zone')}<textarea rows={5} maxLength={2000} value={text} readOnly={!note || busy} onChange={event => edit(event.currentTarget.value)}/></label>
    {!note && !error && <p role="status">{t('Chargement des notes…')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {error && !note && <button type="button" className="text-button" onClick={() => setAttempt(current => current + 1)}>{t('Réessayer')}</button>}
    {changed && <section className="presenter-notes-conflict" aria-label={t('Version enregistrée')}>
      <p role="status">{t('Les notes ou la zone ont changé dans une autre session. Votre saisie est conservée.')}</p>
      <blockquote>{note?.text ?? t('Aucune note enregistrée.')}</blockquote>
      <div className="button-row">
        <button type="button" className="button button-secondary" onClick={() => acceptCurrent(false)}>{t('Charger les notes enregistrées')}</button>
        <button type="button" className="button button-secondary" onClick={() => acceptCurrent(true)}>{t('Garder ma saisie')}</button>
      </div>
    </section>}
    <div className="button-row">
      <button type="submit" className="button button-primary" disabled={!note || busy || changed || text === (note.text ?? '')}>{t('Enregistrer les notes')}</button>
      {note && !changed && text !== (note.text ?? '') && <button type="button" className="button button-secondary" disabled={busy} onClick={() => acceptCurrent(false)}>{t('Abandonner le brouillon')}</button>}
    </div>
    <p className="sr-only" role="status">{saved ? t('Notes enregistrées.') : ''}</p>
  </form>;
}
