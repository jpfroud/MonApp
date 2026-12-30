import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { downloadFile } from './board-files';
import { AttachmentError, attachmentRequest, sendBoardAttachment } from './board-attachment-request';
import { attachmentAccept, tidyAttachmentName } from '../server/attachment-kinds.mjs';
import AttachmentPdfPages, { type AttachmentPageAnchor, type PlacePdfPages } from './AttachmentPdfPages';
import { attachmentRefusal, blockedFileMessage, byteSize, formatOfFile } from './files/file-tiles';
import AttachmentVideo from './AttachmentVideo';
import type { AttachmentTranscript, PublishedTranscript, TranscriptAccess, TranscriptCue } from './attachment-transcript';
import './board-attachments.css';
import { locale, t } from './i18n/text.ts';
import { rich } from './i18n/rich';
import { sendWriting } from './typing/open-drafts.ts';
import { downloadWaitMs, uploadWaitMs } from '../server/transfer-pace.mjs';

type Props = { boardId: string; accountId: string; privateRound: () => boolean; draftScope?: string; canEdit: boolean; canRetrieveFiles: boolean; connected: boolean; revision: number;
  initialVideoId?: string; initialPdf?: BoardPdfPages;
  /** Fichiers dont une tuile est sur le tableau. */
  placedIds: ReadonlySet<string>; onPlaceFile: (id: string, name: string) => void;
  getViewCenter: () => { x: number; y: number }; onPlacePdfPages: PlacePdfPages };

type BoardAttachment = {
  id: string;
  name: string;
  byteLength: number;
  mediaType: string;
  createdAt: string;
  version: number;
  deletedAt: string | null;
  undoUntil: string | null;
  /** Type que l’espace ferme à ses invités : ni lecture, ni retrait. */
  blocked?: boolean;
};

type AttachmentList = {
  files: BoardAttachment[];
  deleted: BoardAttachment[];
  quota: { files: number; bytes: number; maxFiles: number; maxBytes: number; maxFileBytes: number };
  transcriptionAvailable?: boolean;
};

/** Un PDF du tableau dont on veut les pages, et la place de la première. */
export type BoardPdfPages = AttachmentPageAnchor & { id: string };

type Upload = { id: string; file: File; retry: boolean };
type Operation = { kind: 'upload'; upload: Upload } | { kind: 'download' | 'preview' | 'remove' | 'restore'; file: BoardAttachment };
type Preview = { blob: Blob; file: BoardAttachment };

const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
const unauthorized = new Set([401, 403, 404]);
const videoTypes = new Set(['video/webm', 'video/mp4']);

function errorText(error: unknown, fallback: string) {
  if (error instanceof AttachmentError) return error.message;
  if (error instanceof DOMException && error.name === 'TimeoutError') return t('Le transfert a pris trop de temps. Réessayez.');
  return fallback;
}

function stillAvailable(list: AttachmentList | null, file: BoardAttachment) {
  return list?.files.some(candidate => candidate.id === file.id && candidate.version === file.version && !candidate.blocked);
}

export default function BoardAttachments(props: Props) {
  // Abort old reads and transfers at commit when the authenticated board or write scope changes.
  const scope = JSON.stringify([props.boardId, props.accountId, props.draftScope, props.canEdit, props.connected, props.initialVideoId]);
  return <AttachmentSession key={scope} {...props}/>;
}

function AttachmentSession({ boardId, accountId, privateRound, draftScope, canEdit, canRetrieveFiles, connected, revision, initialVideoId, initialPdf, placedIds, onPlaceFile,
  getViewCenter, onPlacePdfPages }: Props) {
  const boardPath = `/api/boards/${encodeURIComponent(boardId)}`;
  const path = `${boardPath}/attachments`;
  const writable = canEdit && !!draftScope;
  const [list, setList] = useState<AttachmentList | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pdf, setPdf] = useState<BoardAttachment | null>(null);
  const canExtractPdf = writable && canRetrieveFiles && connected;
  const openPdf = canExtractPdf && pdf && stillAvailable(list, pdf) ? pdf : null;
  const hadOpenPdf = useRef(false);
  const readingFile = useRef<AbortController | null>(null);
  const [captionChecks, setCaptionChecks] = useState(0);
  const initialPreview = useRef(initialVideoId);
  const pendingPdf = useRef(initialPdf);
  const [pdfAnchor, setPdfAnchor] = useState<BoardPdfPages>();
  const currentList = useRef<AttachmentList | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [selected, setSelected] = useState<Upload | null>(null);
  const openPdfAnchor = openPdf && pdfAnchor?.id === openPdf.id ? pdfAnchor : undefined;
  const [confirm, setConfirm] = useState<BoardAttachment | null>(null);
  const [pending, setPending] = useState<Operation['kind'] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const lifetime = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const acting = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const cancelRemove = useRef<HTMLButtonElement>(null);
  const removeTrigger = useRef<HTMLButtonElement | null>(null);
  const pickerId = useId();
  const hintId = useId();
  const filesId = useId();
  const removedId = useId();

  useLayoutEffect(() => {
    if (canRetrieveFiles) return;
    readingFile.current?.abort();
    setPreview(null);
    setPdf(null);
  }, [canRetrieveFiles]);

  useLayoutEffect(() => {
    if (hadOpenPdf.current && !openPdf) listTitle.current?.focus({ preventScroll: true });
    hadOpenPdf.current = Boolean(openPdf);
  }, [openPdf]);

  const captions = useMemo<TranscriptAccess | undefined>(() => {
    if (!preview) return undefined;
    const file = preview.file;
    const route = `${boardPath}/attachment-transcripts/${encodeURIComponent(file.id)}`;
    const account = { 'X-Canevif-Account': accountId };
    const transferSignal = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    async function withCurrentAccess(signal: AbortSignal, options: RequestInit, message: string) {
      try {
        return await attachmentRequest(route, { ...options, signal: transferSignal(signal) }, message);
      } catch (failure) {
        if (!signal.aborted && failure instanceof AttachmentError && unauthorized.has(failure.status)) {
          setPreview(open => open?.file.id === file.id && open.file.version === file.version ? null : open);
        }
        throw failure;
      }
    }
    // Répliques déjà publiées : les renvoyer avec les autres n’écrit rien de neuf.
    let published = new Set<string>();
    const known = (transcript: PublishedTranscript | null) => { published = new Set(transcript?.cues.map(({ text }) => text)); return transcript; };
    async function read(signal: AbortSignal) {
      const response = await withCurrentAccess(signal, { headers: account }, t('Les sous-titres sont indisponibles.'));
      return known(((await response.json()) as { transcript: PublishedTranscript | null }).transcript);
    }
    if (!writable || !draftScope) return { read };
    const headers = { ...account, 'Content-Type': 'application/json', 'X-Canevif-Draft-Scope': draftScope, 'If-Match': `"${file.version}"` };
    async function save(expectedVersion: string | null, cues: TranscriptCue[], signal: AbortSignal) {
      const response = await sendWriting(cues.flatMap(({ text }) => published.has(text) ? [] : [text]), () => withCurrentAccess(signal, { method: 'PUT',
        headers: { ...headers, ...(privateRound() && { 'X-Canevif-Private-Round': '1' }) }, body: JSON.stringify({ expectedVersion, cues }) }, t('La publication a échoué.')));
      const { transcript } = await response.json() as { transcript: PublishedTranscript };
      known(transcript);
      return transcript;
    }
    async function remove(expectedVersion: string, signal: AbortSignal) {
      await withCurrentAccess(signal, { method: 'DELETE', headers, body: JSON.stringify({ expectedVersion }) }, t('Le retrait a échoué.'));
    }
    return { read, save, remove };
  }, [accountId, boardPath, draftScope, preview, privateRound, writable]);

  const clearSelection = useCallback(() => {
    if (fileInput.current) fileInput.current.value = '';
    setSelected(null);
  }, []);

  useLayoutEffect(() => {
    const scope = new AbortController();
    lifetime.current = scope;
    return () => {
      scope.abort();
      reading.current?.abort();
      acting.current?.abort();
    };
  }, []);

  const reload = useCallback(async () => {
    const life = lifetime.current?.signal;
    if (!life || life.aborted) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const current = () => !life.aborted && !controller.signal.aborted;
    setLoading(true);
    setLoadError('');
    try {
      const response = await attachmentRequest(path, {
        signal: AbortSignal.any([life, controller.signal, AbortSignal.timeout(8000)]),
        headers: { 'X-Canevif-Account': accountId },
      }, t('La liste des fichiers est indisponible.'));
      const result = await response.json() as AttachmentList;
      if (!current()) return;
      currentList.current = result;
      setList(result);
      setPreview(previous => previous && stillAvailable(result, previous.file) ? previous : null);
      setPdf(previous => previous && stillAvailable(result, previous) ? previous : null);
    } catch (failure) {
      if (!current()) return;
      if (failure instanceof AttachmentError && unauthorized.has(failure.status)) {
        acting.current?.abort();
        setPending(null);
        currentList.current = null;
        setList(null);
        setPreview(null);
        setPdf(null);
        setConfirm(null);
        setNotice('');
        setActionError('');
        clearSelection();
      }
      setLoadError(errorText(failure, t('La liste des fichiers est indisponible.')));
    } finally { if (current()) setLoading(false); }
  }, [accountId, clearSelection, path]);

  useEffect(() => { void reload(); }, [reload, revision]);
  useLayoutEffect(() => { if (confirm) cancelRemove.current?.focus(); }, [confirm]);
  useEffect(() => {
    if (!preview && !openPdf) return;
    const refreshVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void reload();
      setCaptionChecks(count => count + 1);
    };
    const interval = window.setInterval(refreshVisible, 8000);
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [preview, openPdf, reload]);

  const choose = useCallback((file: File) => {
    if (!writable || !list || acting.current || confirm) return;
    setNotice('');
    const refusal = attachmentRefusal(tidyAttachmentName(file.name));
    if (refusal || !file.size || file.size > list.quota.maxFileBytes) {
      clearSelection();
      setActionError(refusal ? t('« {name} » : {reason}', { name: file.name, reason: refusal }) : file.size ? t('Choisissez un fichier de {byteSize} maximum.', { byteSize: byteSize(list.quota.maxFileBytes) }) : t('Choisissez un fichier non vide.'));
      return;
    }
    setActionError('');
    setSelected({ id: crypto.randomUUID(), file, retry: false });
  }, [clearSelection, confirm, list, writable]);

  useEffect(() => {
    const wanted = pendingPdf.current;
    if (!wanted || !list || !canExtractPdf) return;
    pendingPdf.current = undefined;
    const file = list.files.find(candidate => candidate.id === wanted.id && candidate.mediaType === 'application/pdf');
    if (!file) setActionError(t('Ce PDF a été retiré des fichiers du tableau.'));
    else if (file.blocked) setActionError(blockedFileMessage);
    else if (wanted.authorize()) {
      setPdfAnchor(wanted);
      setPdf(file);
    }
  }, [canExtractPdf, list]);

  function dragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const canDrop = writable && !acting.current && !confirm;
    event.dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
    if (canDrop) setDragging(true);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!writable || acting.current || confirm) return;
    const files = event.dataTransfer.files;
    if (files.length > 1) {
      setActionError(t('Déposez un seul fichier à la fois.'));
      return;
    }
    if (files[0]) {
      if (fileInput.current) fileInput.current.value = '';
      choose(files[0]);
    }
  }

  const perform = useCallback(async (operation: Operation) => {
    const life = lifetime.current?.signal;
    const read = operation.kind === 'download' || operation.kind === 'preview';
    if (!life || life.aborted || acting.current || (read ? !canRetrieveFiles : !writable) || (operation.kind === 'preview' && !connected)) return;
    const controller = new AbortController();
    acting.current = controller;
    if (read) readingFile.current = controller;
    const current = () => !life.aborted && !controller.signal.aborted;
    const signal = AbortSignal.any([life, controller.signal, AbortSignal.timeout(read ? downloadWaitMs : uploadWaitMs)]);
    const headers: Record<string, string> = { 'X-Canevif-Account': accountId };
    if (!read && draftScope) headers['X-Canevif-Draft-Scope'] = draftScope;
    setPending(operation.kind);
    setNotice('');
    setActionError('');
    try {
      if (operation.kind === 'upload') {
        const { id, file } = operation.upload;
        await sendBoardAttachment(path, id, tidyAttachmentName(file.name), file, headers, signal);
      } else {
        const filePath = `${path}/${encodeURIComponent(operation.file.id)}`;
        if (operation.kind === 'download' || operation.kind === 'preview') {
          const response = await attachmentRequest(filePath, { headers, signal }, t('Le téléchargement a échoué.'));
          const content = await response.blob();
          if (signal.aborted) return;
          if (operation.kind === 'preview') {
            const { file } = operation;
            if (!stillAvailable(currentList.current, file) || response.headers.get('ETag') !== `"${file.version}"`
              || content.size !== file.byteLength || !videoTypes.has(file.mediaType)) {
              throw new AttachmentError(409, undefined, t('Ce fichier a changé. Ouvrez-le de nouveau.'));
            }
            setPreview({ blob: new Blob([content], { type: file.mediaType }), file });
            return;
          }
          downloadFile(content, operation.file.name);
          setNotice(t('Téléchargement lancé.'));
          return;
        }
        headers['If-Match'] = `"${operation.file.version}"`;
        const restore = operation.kind === 'restore';
        if (restore) headers['Content-Type'] = 'application/json';
        await attachmentRequest(filePath, {
          method: restore ? 'PATCH' : 'DELETE', body: restore ? JSON.stringify({ action: 'restore' }) : undefined, headers, signal,
        }, restore ? t('La restauration a échoué.') : t('Le retrait a échoué.'));
      }
      if (!current()) return;
      if (operation.kind === 'upload') clearSelection();
      if (operation.kind === 'remove') {
        setConfirm(null);
        const removedId = operation.file.id;
        setPreview(previous => previous?.file.id === removedId ? null : previous);
      }
      setNotice({ upload: t('Fichier ajouté.'), remove: t('Fichier retiré.'), restore: t('Fichier restauré.') }[operation.kind]);
      listTitle.current?.focus({ preventScroll: true });
      void reload();
    } catch (failure) {
      if (!current()) return;
      if (operation.kind === 'upload') {
        const id = operation.upload.id;
        setSelected((previous) => previous?.id === id ? { ...previous, retry: true } : previous);
      }
      setActionError(errorText(failure, t('Le transfert du fichier a échoué.')));
      if (failure instanceof AttachmentError) {
        if (failure.status === 409 && operation.kind === 'remove') {
          setConfirm(null);
          listTitle.current?.focus({ preventScroll: true });
        }
        if (unauthorized.has(failure.status) || failure.status === 409 || failure.status === 410) void reload();
      }
    } finally {
      if (readingFile.current === controller) readingFile.current = null;
      if (acting.current === controller) {
        acting.current = null;
        if (!life.aborted) setPending(null);
      }
    }
  }, [accountId, canRetrieveFiles, clearSelection, connected, draftScope, path, reload, writable]);

  useEffect(() => {
    const id = initialPreview.current;
    if (!list || !connected || !canRetrieveFiles || !id) return;
    initialPreview.current = undefined;
    const file = list.files.find(candidate => candidate.id === id && videoTypes.has(candidate.mediaType));
    if (file?.blocked) setActionError(blockedFileMessage);
    else if (file) void perform({ kind: 'preview', file });
    else setActionError(t('Cette vidéo a été retirée des fichiers du tableau.'));
  }, [canRetrieveFiles, connected, list, perform]);

  const locked = pending !== null || confirm !== null;
  const transcribe = writable && connected && list?.transcriptionAvailable && draftScope && preview ? async (signal: AbortSignal) => {
    try {
      const response = await attachmentRequest(`${path}/${encodeURIComponent(preview.file.id)}`, {
        method: 'POST', body: '{}', signal: AbortSignal.any([signal, AbortSignal.timeout(105_000)]),
        headers: { 'Content-Type': 'application/json', 'X-Canevif-Account': accountId, 'X-Canevif-Draft-Scope': draftScope, 'If-Match': `"${preview.file.version}"` },
      }, t('La transcription a échoué.'));
      return await response.json() as AttachmentTranscript;
    } catch (failure) {
      if (failure instanceof AttachmentError && unauthorized.has(failure.status)) void reload();
      throw new Error(errorText(failure, t('La transcription a échoué.')));
    }
  } : undefined;
  const statusText = pending ? { upload: t('Envoi en cours…'), download: t('Téléchargement en cours…'), preview: t('Chargement de la vidéo…'), remove: t('Retrait en cours…'), restore: t('Restauration en cours…') }[pending]
    // Relue après un changement fait ailleurs, la liste reste affichée : cette phrase pousserait les boutons sous la souris.
    : notice || (loading && !list ? t('Chargement des fichiers…') : '');

  if (openPdf && draftScope) return <div className="board-attachments">
    <AttachmentPdfPages key={`${openPdf.id}:${openPdf.version}`} file={openPdf} boardPath={boardPath} accountId={accountId}
      getViewCenter={getViewCenter} anchor={openPdfAnchor} place={onPlacePdfPages} close={() => { setPdfAnchor(undefined); setPdf(null); }}/>
  </div>;

  return <div className="board-attachments">
    {list && <p className="board-attachments-meta">{t('{files} / {maxFiles} fichiers · {byteSize} / {byteSize2}', { files: list.quota.files, maxFiles: list.quota.maxFiles, byteSize: byteSize(list.quota.bytes), byteSize2: byteSize(list.quota.maxBytes) })}</p>}
    {writable && list && <div className="board-attachments-drop" data-dragging={dragging} onDragOver={dragOver} onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
    }} onDrop={drop}>
      <label htmlFor={pickerId}>{t('Ajouter un fichier')}</label>
      <input id={pickerId} ref={fileInput} type="file" accept={attachmentAccept} disabled={locked} aria-describedby={hintId}
        onChange={event => { const file = event.currentTarget.files?.[0]; if (file) choose(file); }}/>
      <p className="board-attachments-meta" id={hintId}>{t('Vous pouvez aussi le déposer ici. {byteSize} maximum par fichier.', { byteSize: byteSize(list.quota.maxFileBytes) })}</p>
      {selected && <div className="board-attachments-selection">
        <span><strong><bdi>{selected.file.name}</bdi></strong> · {byteSize(selected.file.size)}</span>
        <div className="board-attachments-actions">
          <button type="button" className="button button-secondary" disabled={locked} onClick={() => { clearSelection(); setActionError(''); fileInput.current?.focus(); }}>{t('Annuler la sélection')}</button>
          <button type="button" className="button button-primary" disabled={locked} onClick={() => void perform({ kind: 'upload', upload: selected })}>{selected.retry ? t('Réessayer l’envoi') : t('Ajouter le fichier')}</button>
        </div>
      </div>}
    </div>}
    {statusText && <p className="board-attachments-meta" role="status">{statusText}</p>}
    {loadError && <div className="board-attachments-problem"><p className="form-error" role="alert">{loadError}</p><button type="button" className="button button-secondary" disabled={loading} onClick={() => void reload()}>{t('Actualiser les fichiers')}</button></div>}
    {actionError && <p className="form-error" role="alert">{actionError}</p>}
    {canRetrieveFiles && preview && captions && <AttachmentVideo key={`${preview.file.id}:${preview.file.version}`} blob={preview.blob} name={preview.file.name}
      close={() => setPreview(null)} transcribe={transcribe} captions={captions} revision={revision + captionChecks}/>}

    <section className="board-attachments-section" aria-labelledby={filesId}>
      <h3 ref={listTitle} id={filesId} tabIndex={-1}>{t('Fichiers disponibles')}</h3>
      {!canRetrieveFiles && <p className="board-attachments-meta" role="status">{t('La classification réserve la lecture et le téléchargement des fichiers au propriétaire du tableau.')}</p>}
      {list?.files.some(({ blocked }) => blocked) && <p className="board-attachments-meta">{t('L’espace de travail ferme certains types de fichiers à ses invités : seul un membre peut les ouvrir ou les retirer.')}</p>}
      {list?.files.length === 0 && <p className="board-attachments-meta">{t('Aucun fichier sur ce tableau.')}</p>}
      {!!list?.files.length && <ul>{list.files.map(file => <li key={file.id}>
        <div className="board-attachments-file">
          <strong><bdi>{file.name}</bdi></strong>
          <small>{formatOfFile(file.mediaType)?.label ?? t('Fichier')} · {byteSize(file.byteLength)} · <time dateTime={file.createdAt}>{date.format(new Date(file.createdAt))}</time>{placedIds.has(file.id) && <> · {t('Posé sur le tableau')}</>}{file.blocked && <> · {t('Bloqué pour les invités')}</>}</small>
        </div>
        <div className="board-attachments-actions">
          {!file.blocked && videoTypes.has(file.mediaType) && <button type="button" className="button button-secondary"
            disabled={locked || !canRetrieveFiles || !connected || (preview?.file.id === file.id && preview.file.version === file.version)}
            aria-label={t('Lire {name}', { name: file.name })} onClick={() => void perform({ kind: 'preview', file })}>{t('Lire')}</button>}
          {writable && !file.mediaType.startsWith('image/') && <button type="button" className="button button-secondary" disabled={locked} aria-label={t('Placer sur le tableau {name}', { name: file.name })} onClick={() => onPlaceFile(file.id, file.name)}>{t('Placer sur le tableau')}</button>}
          {canExtractPdf && !file.blocked && file.mediaType === 'application/pdf' && <button type="button" className="button button-secondary" disabled={locked}
            aria-label={t('Extraire les pages de {name}', { name: file.name })} onClick={() => setPdf(file)}>{t('Extraire les pages')}</button>}
          {!file.blocked && <button type="button" className="button button-secondary" disabled={locked || !canRetrieveFiles} aria-label={t('Télécharger {name}', { name: file.name })} onClick={() => void perform({ kind: 'download', file })}>{t('Télécharger')}</button>}
          {writable && !file.blocked && <button type="button" className="button button-secondary" disabled={locked} aria-label={t('Retirer {name}', { name: file.name })} onClick={event => {
            removeTrigger.current = event.currentTarget;
            setNotice('');
            setActionError('');
            setConfirm(file);
          }}>{t('Retirer')}</button>}
        </div>
      </li>)}</ul>}
      {confirm && <form className="board-attachments-confirm" onSubmit={event => { event.preventDefault(); void perform({ kind: 'remove', file: confirm }); }}>
        <p>{placedIds.has(confirm.id)
          ? rich('Retirer « {name} » ? Les membres ne pourront plus l’ouvrir depuis sa tuile, qui restera sur le tableau. Il restera temporairement dans les fichiers retirés.', { name: <bdi>{confirm.name}</bdi> })
          : rich('Retirer « {name} » ? Les membres ne pourront plus le télécharger. Il restera temporairement dans les fichiers retirés.', { name: <bdi>{confirm.name}</bdi> })}</p>
        <div className="board-attachments-actions">
          <button type="button" className="button button-secondary" ref={cancelRemove} disabled={pending !== null} onClick={() => {
            setConfirm(null);
            setActionError('');
            requestAnimationFrame(() => {
              if (!lifetime.current?.signal.aborted) (removeTrigger.current?.isConnected ? removeTrigger.current : listTitle.current)?.focus({ preventScroll: true });
            });
          }}>{t('Annuler le retrait')}</button>
          <button type="submit" className="button button-danger" disabled={pending !== null}>{t('Confirmer le retrait')}</button>
        </div>
      </form>}
    </section>

    {canEdit && list && <section className="board-attachments-section" aria-labelledby={removedId}>
      <h3 id={removedId}>{t('Fichiers retirés')}</h3>
      {!list.deleted.length && <p className="board-attachments-meta">{t('Aucun fichier retiré à restaurer.')}</p>}
      {!!list.deleted.length && <ul>{list.deleted.map(file => <li key={file.id}>
        <div className="board-attachments-file">
          <strong><bdi>{file.name}</bdi></strong>
          <small>{byteSize(file.byteLength)}{file.undoUntil && <> · {rich('Restaurable jusqu’au {date}', { date: <time dateTime={file.undoUntil}>{date.format(new Date(file.undoUntil))}</time> })}</>}</small>
        </div>
        {!file.blocked && <button type="button" className="button button-secondary" disabled={locked || !writable} aria-label={t('Restaurer {name}', { name: file.name })} onClick={() => void perform({ kind: 'restore', file })}>{t('Restaurer')}</button>}
      </li>)}</ul>}
    </section>}
  </div>;
}
