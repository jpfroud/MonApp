import { useEffect, useRef, useState } from 'react';
import { canRecordBoardScreen, recordBoardScreen, type BoardRecordingSession } from './board-recording';
import { AttachmentError, sendBoardAttachment } from './board-attachment-request';
import './board-recording.css';
import { t } from './i18n/text.ts';

type RecordingPhase = 'setup' | 'selecting' | 'recording' | 'stopping' | 'review';
type LocalRecording = { id: string; blob: Blob; url: string; name: string };
type RecordingScope = { boardId: string; accountId: string; draftScope: string };
type UploadStatus = 'confirm' | 'sending' | 'sent' | null;

export default function BoardRecordingPanel({ close, scope }: { close: () => void; scope?: RecordingScope }) {
  const [phase, setPhase] = useState<RecordingPhase>('setup');
  const [microphone, setMicrophone] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState('');
  const [preview, setPreview] = useState<LocalRecording>();
  const [upload, setUpload] = useState<UploadStatus>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const session = useRef<BoardRecordingSession | null>(null);
  const videoUrl = useRef<string | null>(null);
  const transfer = useRef<AbortController | null>(null);

  function discard() {
    const active = request.current;
    request.current = null;
    session.current?.discard();
    session.current = null;
    active?.abort();
    transfer.current?.abort();
    transfer.current = null;
    if (videoUrl.current) URL.revokeObjectURL(videoUrl.current);
    videoUrl.current = null;
  }

  useEffect(() => {
    heading.current?.focus();
    const onPageHide = () => { discard(); close(); };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      discard();
    };
  }, [close]);

  async function start() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setLimit('');
    setPhase('selecting');
    try {
      const recording = await recordBoardScreen({
        microphone, signal: controller.signal,
        onRecording: () => {
          if (request.current === controller) setPhase('recording');
        },
        onLimit: reason => {
          if (request.current === controller) setLimit(reason === 'duration' ? t('Durée maximale atteinte.') : t('Taille maximale atteinte.'));
        },
      });
      if (request.current !== controller) {
        recording.discard();
        return;
      }
      session.current = recording;
      const { blob, mimeType } = await recording.finished;
      if (request.current !== controller) return;
      const url = URL.createObjectURL(blob);
      videoUrl.current = url;
      setPreview({ id: crypto.randomUUID(), blob, url, name: mimeType === 'video/mp4' ? 'enregistrement-canevif.mp4' : 'enregistrement-canevif.webm' });
      setPhase('review');
    } catch {
      if (request.current !== controller) return;
      setError(session.current ? t('La vidéo n’a pas pu être préparée. Réessayez avec une capture plus courte.') : t('La capture n’a pas pu démarrer. Vérifiez les autorisations et réessayez.'));
      setPhase('setup');
    } finally {
      if (request.current === controller) {
        request.current = null;
        session.current = null;
      }
    }
  }

  function reset() {
    discard();
    setPreview(undefined);
    setUpload(null);
    setError('');
    setLimit('');
    setPhase('setup');
    heading.current?.focus();
  }

  async function uploadRecording() {
    if (!preview || !scope || transfer.current || upload !== 'confirm') return;
    const controller = new AbortController();
    transfer.current = controller;
    setUpload('sending');
    setError('');
    try {
      await sendBoardAttachment(`/api/boards/${encodeURIComponent(scope.boardId)}/attachments`, preview.id, preview.name,
        preview.blob, { 'X-Canevif-Account': scope.accountId, 'X-Canevif-Draft-Scope': scope.draftScope },
        AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]));
      if (!controller.signal.aborted) setUpload('sent');
    } catch (failure) {
      if (controller.signal.aborted) return;
      setUpload('confirm');
      setError(failure instanceof AttachmentError ? failure.message : t('L’envoi de la vidéo n’a pas été confirmé. Vous pouvez le réessayer.'));
    } finally {
      if (transfer.current === controller) transfer.current = null;
    }
  }

  const available = canRecordBoardScreen();

  return <section className="board-recording-panel" aria-labelledby="board-recording-heading">
    <header>
      <h2 id="board-recording-heading" ref={heading} tabIndex={-1}>{t('Enregistrer l’écran')}</h2>
      <button type="button" className="button button-secondary" aria-label={t('Fermer l’enregistrement')} disabled={upload === 'sending'} onClick={() => { discard(); close(); }}>{t('Fermer')}</button>
    </header>
    <div className="board-recording-body">
      {error && <p className="error-banner" role="alert">{error}</p>}
      {phase === 'setup' && (available ? <>
        <p>{t('Choisissez l’onglet ou la fenêtre du tableau. La vidéo dure jusqu’à trois minutes et reste dans cet onglet.')}</p>
        <label><input type="checkbox" checked={microphone} onChange={event => setMicrophone(event.target.checked)}/>{' '}{t('Enregistrer ma voix')}</label>
        <button type="button" className="button button-primary" onClick={() => void start()}>{t('Choisir un écran')}</button>
      </> : <p role="status">{t('La capture d’écran est indisponible dans ce navigateur.')}</p>)}
      {phase === 'selecting' && <>
        <p role="status">{t('Choisissez ce que vous souhaitez enregistrer dans le navigateur.')}</p>
        <button type="button" className="button button-secondary" onClick={reset}>{t('Annuler la sélection')}</button>
      </>}
      {phase === 'recording' && <>
        <p className="board-recording-live" role="status"><span aria-hidden="true"/>{t('Enregistrement en cours')}</p>
        <button type="button" className="button button-primary" onClick={() => {
          const active = session.current;
          if (!active) return;
          setPhase('stopping');
          void active.stop();
        }}>{t('Arrêter l’enregistrement')}</button>
      </>}
      {phase === 'stopping' && <p role="status">{t('Préparation de la vidéo…')}</p>}
      {phase === 'review' && preview && <>
        <p role="status">{limit ? `${limit} ` : ''}{t('La vidéo est prête.')}</p>
        <video src={preview.url} controls playsInline aria-label={t('Aperçu de l’enregistrement')}/>
        <div className="board-recording-actions">
          <a className="button button-primary" href={preview.url} download={preview.name}>{t('Télécharger la vidéo')}</a>
          {scope && upload === null && <button type="button" className="button button-secondary" onClick={() => setUpload('confirm')}>{t('Ajouter aux fichiers du tableau')}</button>}
          <button type="button" className="button button-secondary" disabled={upload === 'sending'} onClick={reset}>{upload === 'sent' ? t('Effacer la copie locale') : t('Effacer l’enregistrement')}</button>
        </div>
        {upload === 'confirm' && <form className="board-recording-confirm" onSubmit={event => { event.preventDefault(); void uploadRecording(); }}>
          <p>{t('Les membres du tableau pourront lire et télécharger cette vidéo.')}</p>
          <div className="board-recording-actions">
            <button type="button" className="button button-secondary" onClick={() => { setError(''); setUpload(null); }}>{t('Annuler l’ajout')}</button>
            <button type="submit" className="button button-primary">{t('Confirmer l’ajout')}</button>
          </div>
        </form>}
        {upload === 'sending' && <p role="status">{t('Envoi de la vidéo…')}</p>}
        {upload === 'sent' && <p role="status">{t('Vidéo ajoutée aux fichiers du tableau.')}</p>}
      </>}
    </div>
  </section>;
}
