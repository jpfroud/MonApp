import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AttachmentError } from './board-attachment-request';
import { cueTime, transcriptVtt, type AttachmentTranscript, type PublishedTranscript, type TranscriptAccess, type TranscriptCue } from './attachment-transcript';
import { downloadFile } from './board-files';
import { t } from './i18n/text.ts';

type Draft = { baseVersion: string | null; cues: TranscriptCue[] };

function sameCues(first: TranscriptCue[], second: TranscriptCue[]) {
  return first.length === second.length && first.every((cue, index) => {
    const other = second[index];
    return cue.startMs === other.startMs && cue.endMs === other.endMs && cue.text === other.text;
  });
}

export default function AttachmentVideo({ blob, name, close, transcribe, captions, revision }: { blob: Blob; name: string; close: () => void;
  transcribe?: (signal: AbortSignal) => Promise<AttachmentTranscript>; captions: TranscriptAccess; revision: number }) {
  const [source, setSource] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transcript, setTranscript] = useState<AttachmentTranscript>();
  const [published, setPublished] = useState<PublishedTranscript | null>();
  const [captionSource, setCaptionSource] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removeConfirmation, setRemoveConfirmation] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<'save' | 'remove' | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [readError, setReadError] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const firstPassage = useRef<HTMLTextAreaElement>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const previousMode = useRef<'edit' | 'remove' | null>(null);
  const active = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const readEpoch = useRef(0);

  useLayoutEffect(() => {
    const url = URL.createObjectURL(blob);
    setSource(url);
    return () => {
      active.current?.abort();
      mutation.current?.abort();
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  useEffect(() => {
    const controller = new AbortController();
    const epoch = ++readEpoch.current;
    const current = () => !controller.signal.aborted && epoch === readEpoch.current;
    void captions.read(controller.signal).then(record => {
      if (!current()) return;
      setPublished(record);
      setReadError(false);
    }, () => {
      if (current()) setReadError(true);
    });
    return () => controller.abort();
  }, [captions, refresh, revision]);

  useEffect(() => {
    if (!published) { setCaptionSource(''); return; }
    const url = URL.createObjectURL(new Blob([transcriptVtt(published)], { type: 'text/vtt;charset=utf-8' }));
    setCaptionSource(url);
    return () => URL.revokeObjectURL(url);
  }, [published]);

  async function start() {
    if (!transcribe || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await transcribe(controller.signal);
      if (!controller.signal.aborted) setTranscript(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('La transcription n’a pas abouti.'));
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
  }

  const confirmChange = useCallback((remove: boolean) => {
    setDraft(null);
    setTranscript(undefined);
    setRemoveConfirmation(null);
    setUnconfirmed(null);
    setError('');
    setNotice(remove ? t('Sous-titres retirés.') : t('Sous-titres publiés.'));
  }, []);

  useEffect(() => {
    if (unconfirmed === 'remove' && published === null) confirmChange(true);
    else if (unconfirmed === 'save' && draft && published && sameCues(draft.cues, published.cues)) confirmChange(false);
  }, [confirmChange, draft, published, unconfirmed]);

  async function save(remove: boolean) {
    if (mutation.current || (remove ? !removeConfirmation || !captions.remove : !draft || !captions.save)) return;
    const controller = new AbortController();
    mutation.current = controller;
    const expectedVersion = remove ? removeConfirmation : draft?.baseVersion;
    setSaving(true);
    setUnconfirmed(null);
    setError('');
    setNotice('');
    try {
      let result: PublishedTranscript | null = null;
      if (remove && removeConfirmation && captions.remove) await captions.remove(removeConfirmation, controller.signal);
      if (!remove && draft && captions.save) result = await captions.save(draft.baseVersion, draft.cues, controller.signal);
      if (controller.signal.aborted) return;
      readEpoch.current += 1;
      setPublished(previous => {
        const version = previous?.version ?? null;
        return previous !== undefined && version !== expectedVersion && version !== (result?.version ?? null) ? previous : result;
      });
      setRefresh(value => value + 1);
      confirmChange(remove);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (!(failure instanceof AttachmentError) || failure.status >= 500) setUnconfirmed(remove ? 'remove' : 'save');
      setRefresh(value => value + 1);
      setError(failure instanceof AttachmentError ? failure.message : t('Les sous-titres n’ont pas pu être enregistrés.'));
    } finally {
      if (mutation.current === controller) {
        mutation.current = null;
        if (!controller.signal.aborted) setSaving(false);
      }
    }
  }

  const shown = transcript ?? published;
  const changedElsewhere = draft !== null && published !== undefined && draft.baseVersion !== (published?.version ?? null);
  const changedBeforeRemoval = removeConfirmation !== null && removeConfirmation !== published?.version;
  const mayEdit = published !== undefined && captions.save && !!shown?.cues.length;
  const formMode = draft ? 'edit' : removeConfirmation ? 'remove' : null;

  useLayoutEffect(() => {
    if (formMode === 'edit') firstPassage.current?.focus();
    else if (formMode === 'remove') cancelRemoval.current?.focus();
    else if (previousMode.current) closeButton.current?.focus();
    previousMode.current = formMode;
  }, [formMode]);

  return <section className="board-attachment-video" aria-label={t('Aperçu de {name}', { name })}>
    {source && <video ref={video} src={source} controls playsInline aria-label={t('Vidéo {name}', { name })} onError={() => setFailed(true)}>
      {captionSource && <track key={captionSource} kind="subtitles" srcLang="fr" label={t('Français')} src={captionSource}/>}
    </video>}
    {failed && <p className="form-error" role="alert">{t('Ce navigateur ne peut pas lire cette vidéo.')}</p>}
    <div className="board-attachments-actions">
      <button type="button" className="button button-secondary" ref={closeButton} onClick={close}>{t('Fermer l’aperçu')}</button>
      {transcribe && !busy && !transcript && !draft && !removeConfirmation && <button type="button" className="button button-secondary" onClick={() => void start()}>{t('Transcrire en français')}</button>}
      {busy && <button type="button" className="button button-secondary" onClick={cancel}>{t('Annuler la transcription')}</button>}
      {!!shown?.cues.length && <button type="button" className="button button-secondary" onClick={() => {
        downloadFile(new Blob([transcriptVtt(shown)], { type: 'text/vtt;charset=utf-8' }), `${name.replace(/\.(?:webm|mp4)$/iu, '')}.vtt`);
      }}>{t('Télécharger les sous-titres')}</button>}
      {mayEdit && shown && !draft && !busy && !removeConfirmation && <button type="button" className="button button-secondary" onClick={() => {
        setNotice(''); setError(''); setDraft({ baseVersion: published?.version ?? null, cues: shown.cues });
      }}>{t('Corriger et publier')}</button>}
      {published && captions.remove && !draft && !busy && !removeConfirmation && <button type="button" className="button button-secondary" onClick={() => {
        setError(''); setNotice(''); setRemoveConfirmation(published.version);
      }}>{t('Retirer les sous-titres')}</button>}
    </div>
    {busy && <p role="status">{t('Transcription locale en cours…')}</p>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {readError && <div className="board-transcript-conflict"><p role="alert">{t('Les sous-titres sont indisponibles.')}</p>
      <button type="button" className="button button-secondary" onClick={() => setRefresh(value => value + 1)}>{t('Réessayer la lecture')}</button>
    </div>}
    {draft && <form className="board-transcript-form" onSubmit={event => { event.preventDefault(); if (!changedElsewhere) void save(false); }}>
      {changedElsewhere && <div className="board-transcript-conflict">
        <p role="status">{t('Les sous-titres publiés ont changé. Relisez la version actuelle avant de confirmer votre texte.')}</p>
        <button type="button" className="button button-secondary" disabled={saving} onClick={() => {
          setDraft({ ...draft, baseVersion: published?.version ?? null }); setError('');
        }}>{t('Conserver mon texte pour la nouvelle version')}</button>
      </div>}
      <div className="board-transcript board-transcript-fields">
        {draft.cues.map(({ startMs, endMs, text }, index) => <label key={`${startMs}:${endMs}:${index}`}>
          {t('Passage {number} · {cueTime}', { number: index + 1, cueTime: cueTime(startMs) })}
          <textarea ref={index === 0 ? firstPassage : undefined} value={text} required disabled={saving} onChange={event => {
            const text = event.currentTarget.value;
            setUnconfirmed(null);
            setDraft(current => current && { ...current, cues: current.cues.map((cue, position) => position === index ? { ...cue, text } : cue) });
          }}/>
        </label>)}
      </div>
      <div className="board-attachments-actions">
        <button type="button" className="button button-secondary" disabled={saving} onClick={() => { setDraft(null); setUnconfirmed(null); setError(''); }}>{t('Annuler la correction')}</button>
        <button type="submit" className="button button-primary" disabled={saving || changedElsewhere}>{t('Publier les sous-titres')}</button>
      </div>
    </form>}
    {removeConfirmation && <form className="board-transcript-form" onSubmit={event => { event.preventDefault(); if (!changedBeforeRemoval) void save(true); }}>
      <p>{t('Retirer les sous-titres de la vidéo pour les membres du tableau ?')}</p>
      {changedBeforeRemoval && <p role="status">{t('Les sous-titres ont changé. Fermez cette confirmation pour relire la version actuelle.')}</p>}
      <div className="board-attachments-actions">
        <button type="button" className="button button-secondary" ref={cancelRemoval} disabled={saving} onClick={() => { setRemoveConfirmation(null); setUnconfirmed(null); }}>{t('Annuler le retrait')}</button>
        <button type="submit" className="button button-danger" disabled={saving || changedBeforeRemoval}>{t('Confirmer le retrait des sous-titres')}</button>
      </div>
    </form>}
    {shown && (shown.cues.length ? <ol className="board-transcript" aria-label={published && shown === published ? t('Sous-titres publiés') : t('Transcription française')}>
      {shown.cues.map(({ startMs, endMs, text }, index) => <li key={`${startMs}:${endMs}:${index}`}>
        <button type="button" className="button button-secondary" aria-label={t('Aller à {cueTime}', { cueTime: cueTime(startMs) })} disabled={failed} onClick={() => {
          const player = video.current;
          if (player && player.readyState >= HTMLMediaElement.HAVE_METADATA) player.currentTime = startMs / 1000;
        }}>{cueTime(startMs)}</button>
        <span>{text}</span>
      </li>)}
    </ol> : <p role="status">{t('Aucun passage transcrit.')}</p>)}
  </section>;
}
