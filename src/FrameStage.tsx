import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest } from './model';
import './frame-stage.css';
import { t } from './i18n/text.ts';

interface StageContent { version: string; notes: string[] }
interface StageSnapshot { frameRevision: number; stage: StageContent | null }
interface StageDraft { frameRevision: number; expectedVersion: string | null; notes: string[] }
interface RevealAttempt { operationId: string; expectedVersion: string; frameRevision: number }

export type FrameStageDrafts = Map<string, StageDraft>;

interface FrameStageProps {
  boardId: string;
  frameId: string;
  frameTitle?: string;
  userId: string;
  draftScope?: string;
  drafts: FrameStageDrafts;
  request: ApiRequest;
  onReveal: (publishedCount: number) => void;
}

const noteLimit = 16;
const noteLength = 2000;

function sameNotes(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function errorStatus(error: unknown) {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : t('La préparation est momentanément indisponible.');
}

export default function FrameStage({ boardId, frameId, frameTitle, userId, draftScope, drafts, request, onReveal }: FrameStageProps) {
  const path = `/boards/${encodeURIComponent(boardId)}/frame-stages/${encodeURIComponent(frameId)}`;
  const [snapshot, setSnapshot] = useState<StageSnapshot | null>(null);
  const [draft, setDraft] = useState<StageDraft | null>(() => drafts.get(frameId) ?? null);
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState<'save' | 'reveal' | null>(null);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [denied, setDenied] = useState(false);
  const lifecycle = useRef<AbortController | null>(null);
  const attempt = useRef<RevealAttempt | null>(null);
  const pending = useRef(false);
  const expected = snapshot?.stage?.version ?? null;
  const persisted = snapshot?.stage?.notes ?? [];
  const conflict = !!draft && !!snapshot && expected !== draft.expectedVersion;
  const dirty = !!draft && !sameNotes(draft.notes, persisted);
  const canWrite = !!draftScope && !!snapshot && !denied;

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    void request<StageSnapshot>(path, 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': userId }).then(next => {
      if (controller.signal.aborted) return;
      setSnapshot(next);
      setDenied(false);
      const saved = drafts.get(frameId);
      if (saved && saved.frameRevision === next.frameRevision) setDraft(saved);
      else {
        drafts.delete(frameId);
        setDraft(null);
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      const lost = [401, 403, 404].includes(errorStatus(error) ?? 0);
      if (lost) {
        drafts.delete(frameId);
        setDraft(null);
        setSnapshot(null);
        setDenied(true);
      }
      setFailure(errorText(error));
    });
    return () => { controller.abort(); lifecycle.current = null; };
  }, [drafts, frameId, path, refresh, request, userId]);

  function updateNotes(notes: string[]) {
    if (!snapshot) return;
    const edit = { frameRevision: snapshot.frameRevision, expectedVersion: draft ? draft.expectedVersion : expected, notes };
    drafts.set(frameId, edit);
    setDraft(edit);
    setFailure('');
    setNotice('');
  }

  function discard() {
    drafts.delete(frameId);
    setDraft(null);
    setFailure('');
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const controller = lifecycle.current;
    if (!canWrite || pending.current || !draft || !dirty || conflict || !controller || !draftScope) return;
    const notes = draft.notes.map(note => note.replace(/\r\n?/gu, '\n').trim()).filter(Boolean);
    pending.current = true;
    setSaving('save');
    setFailure('');
    setNotice('');
    try {
      const next = await request<StageSnapshot>(path, 'PUT', { ...draft, draftScope, notes },
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': userId });
      if (controller.signal.aborted) return;
      setSnapshot(next);
      discard();
      attempt.current = null;
      setNotice(t('Préparation enregistrée.'));
    } catch (error) { handleFailure(error, controller); }
    finally { pending.current = false; if (!controller.signal.aborted) setSaving(null); }
  }

  function handleFailure(error: unknown, controller: AbortController) {
    if (controller.signal.aborted) return;
    const status = errorStatus(error);
    if ([401, 403, 404].includes(status ?? 0)) {
      discard();
      setSnapshot(null);
      setDenied(true);
    }
    if (status === 409) setRefresh(value => value + 1);
    setFailure(errorText(error));
  }

  async function reveal() {
    const controller = lifecycle.current;
    if (!canWrite || pending.current || dirty || conflict || !controller || !snapshot || !draftScope || !expected || !persisted.length) return;
    const previous = attempt.current;
    const next = previous?.expectedVersion === expected && previous.frameRevision === snapshot.frameRevision ? previous
      : { operationId: crypto.randomUUID(), expectedVersion: expected, frameRevision: snapshot.frameRevision };
    attempt.current = next;
    pending.current = true;
    setSaving('reveal');
    setFailure('');
    try {
      const { receipt } = await request<{ receipt: { publishedCount: number } }>(path, 'POST', { ...next, draftScope },
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': userId });
      if (controller.signal.aborted) return;
      discard();
      attempt.current = null;
      onReveal(receipt.publishedCount);
    } catch (error) {
      handleFailure(error, controller);
      if (!controller.signal.aborted && errorStatus(error) === undefined) setFailure(t('Révélation à confirmer. Réessayez pour retrouver le résultat de la même action.'));
    } finally { pending.current = false; if (!controller.signal.aborted) setSaving(null); }
  }

  const notes = draft?.notes ?? persisted;
  return <div className="frame-stage">
    {!snapshot && !failure && <p role="status">{t('Chargement de la préparation…')}</p>}
    {failure && <div className="frame-stage-feedback"><p className="form-error" role="alert">{failure}</p>
      {!snapshot && !denied && <button type="button" className="text-button" onClick={() => { setFailure(''); setRefresh(value => value + 1); }}>{t('Réessayer')}</button>}
    </div>}
    {snapshot && !denied && <form className="frame-stage-form" onSubmit={save}>
      <p className="frame-stage-summary">{t('{title} · Préparation privée jusqu’à la révélation sur le tableau.', { title: frameTitle?.trim() || t('Zone') })}</p>
      {conflict && <div className="frame-stage-conflict" role="alert"><p>{t('Une préparation plus récente a été enregistrée.')}</p>
        <button type="button" className="text-button" onClick={discard}>{t('Reprendre la préparation enregistrée')}</button>
        <button type="button" className="text-button" onClick={() => {
          const kept = { frameRevision: snapshot.frameRevision, notes, expectedVersion: expected };
          drafts.set(frameId, kept); setDraft(kept); setFailure('');
        }}>{t('Garder ma préparation')}</button>
      </div>}
      {notes.map((note, index) => <div className="frame-stage-note" key={index}>
        <label>{t('Post-it {number}', { number: index + 1 })}<textarea rows={2} value={note} maxLength={noteLength} readOnly={!draftScope || saving !== null}
          onChange={event => updateNotes(notes.map((value, position) => position === index ? event.currentTarget.value : value))}/></label>
        <button type="button" className="text-button" aria-label={t('Retirer le post-it {number}', { number: index + 1 })} disabled={!draftScope || saving !== null}
          onClick={() => updateNotes(notes.filter((_, position) => position !== index))}>{t('Retirer')}</button>
      </div>)}
      <button type="button" className="button button-secondary frame-stage-add" disabled={!draftScope || saving !== null || notes.length >= noteLimit}
        onClick={() => updateNotes([...notes, ''])}>{t('Ajouter un post-it privé')}</button>
      <div className="dialog-actions">
        {dirty && <button type="button" className="button button-secondary" disabled={saving !== null} onClick={discard}>{t('Abandonner le brouillon')}</button>}
        <button type="submit" className="button button-secondary" disabled={!draftScope || saving !== null || !dirty || conflict}>{saving === 'save' ? t('Enregistrement…') : t('Enregistrer la préparation')}</button>
        <button type="button" className="button button-primary" disabled={!draftScope || saving !== null || dirty || conflict || !persisted.length}
          onClick={() => void reveal()}>{saving === 'reveal' ? t('Révélation…') : t('Révéler sur le tableau')}</button>
      </div>
      {notice && <p className="frame-stage-summary" role="status">{notice}</p>}
    </form>}
  </div>;
}
