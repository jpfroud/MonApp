import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type Ref } from 'react';
import type { BoardObject, BoardSummary } from './model';
import './diagram-batch-import.css';
import { plural, t } from './i18n/text.ts';

export type DiagramBatchSubmission = { boards: Array<{ name: string; objects: BoardObject[] }>; importId: string; spaceId?: string };
type Destination = { spaceId?: string; label: string };
type Props = {
  destination: Destination;
  close: () => void;
  cancelRef: Ref<() => void>;
  setImporting: (value: boolean) => void;
  create: (input: DiagramBatchSubmission, signal: AbortSignal) => Promise<BoardSummary[]>;
  abandon: (input: DiagramBatchSubmission, signal: AbortSignal) => Promise<void>;
};
type ImportedFile = { objects: BoardObject[]; summary: string; preview?: Blob | string; omitted: number; approximated: number };
type FileState = { kind: 'queued' | 'reading' } | { kind: 'failed'; message: string }
  | { kind: 'ready'; file: Omit<ImportedFile, 'preview'>; bytes: number; preview?: string };
type Draft = { id: string; fileName: string; name: string; state: FileState };
type Reading = { controller: AbortController; removed: Set<string>; active?: { id: string; controller: AbortController } };

const fileLimit = 8;
const sceneLimit = 6 * 1024 * 1024;
const requestLimit = 12 * 1024 * 1024;
const objectLimit = 10_000;
const nameLimit = 120;
const extensions = /\.(pdf|vsdx|mmd|mermaid|drawio)$/iu;
const encoder = new TextEncoder();

function fileMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : t('Ce fichier n’a pas pu être lu.');
}

function pageSummary(count: number) {
  return plural(count, '1 page', '{count} pages', { count });
}

function firstPagePreview(
  { objects, titles, omitted, approximated }: Omit<ImportedFile, 'summary' | 'preview'> & { titles: string[] },
  renderBoardSvg: (objects: BoardObject[]) => Blob,
): ImportedFile {
  const first = objects.find(object => object.type === 'frame');
  const preview = first && renderBoardSvg(objects.filter(object => object.id === first.id || object.frameParentId === first.id));
  return { objects, summary: pageSummary(titles.length), preview, omitted, approximated };
}

async function readFile(file: File, signal: AbortSignal): Promise<ImportedFile> {
  const extension = extensions.exec(file.name)?.[1].toLowerCase();
  if (extension === 'mmd' || extension === 'mermaid') {
    const [{ readMermaidSource, prepareMermaidScene }, { renderBoardSvg }] = await Promise.all([
      import('./mermaid-scene'), import('./board-svg'),
    ]);
    const source = await readMermaidSource(file, signal);
    signal.throwIfAborted();
    const prepared = prepareMermaidScene(source);
    return { ...prepared, preview: renderBoardSvg(prepared.objects), omitted: 0, approximated: 0 };
  }
  if (extension === 'pdf') {
    const { openPdfImport, pdfImportLimits } = await import('./pdf-import');
    signal.throwIfAborted();
    const document = await openPdfImport(file, signal);
    try {
      if (document.pageCount > pdfImportLimits.selectedPages) {
        throw new Error(t('Un PDF du lot accepte jusqu’à 30 pages. Ouvrez « Importer un PDF » pour choisir une plage de pages.'));
      }
      const pages = Array.from({ length: document.pageCount }, (_, index) => index + 1);
      const objects = await document.build(pages, signal);
      return { objects, summary: pageSummary(pages.length), preview: objects.find(object => object.type === 'image')?.url, omitted: 0, approximated: 0 };
    } finally { await document.close(); }
  }
  if (extension === 'drawio') {
    const [{ drawioImportLimits }, { readDrawioImport }, { renderBoardSvg }] = await Promise.all([
      import('./drawio-xml'), import('./drawio-scene'), import('./board-svg'),
    ]);
    signal.throwIfAborted();
    if (!file.size || file.size > drawioImportLimits.fileBytes) throw new Error(t('Sélectionnez un fichier .drawio non vide de 2 Mio maximum.'));
    const bytes = new Uint8Array(await file.arrayBuffer());
    signal.throwIfAborted();
    const scene = await readDrawioImport(bytes, signal);
    signal.throwIfAborted();
    return firstPagePreview(scene, renderBoardSvg);
  }
  if (extension !== 'vsdx') throw new Error(t('Choisissez un fichier PDF, Visio (.vsdx), Mermaid (.mmd ou .mermaid) ou Draw.io (.drawio).'));
  const [{ officePackageLimits }, { readVisioImport }, { renderBoardSvg }] = await Promise.all([
    import('./pptx-package'), import('./visio-scene'), import('./board-svg'),
  ]);
  signal.throwIfAborted();
  if (!file.size || file.size > officePackageLimits.archiveBytes) throw new Error(t('Choisissez un fichier .vsdx non vide de 32 Mio maximum.'));
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  const scene = await readVisioImport(bytes, signal, sceneLimit);
  signal.throwIfAborted();
  return firstPagePreview(scene, renderBoardSvg);
}

function requestStatus(error: unknown) {
  return error !== null && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

export default function DiagramBatchImport({ destination, close, cancelRef, setImporting, create, abandon }: Props) {
  const filesHint = useId();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [activity, setActivity] = useState<'import' | 'release' | null>(null);
  const [recovery, setRecovery] = useState<'retry-import' | 'release' | 'abandon' | null>(null);
  const [error, setError] = useState('');
  const [releaseError, setReleaseError] = useState('');
  const [completed, setCompleted] = useState<BoardSummary[] | null>(null);
  const reading = useRef<Reading | null>(null);
  const sending = useRef<AbortController | null>(null);
  const attempt = useRef<DiagramBatchSubmission | null>(null);
  const previewUrls = useRef(new Map<string, string>());
  const releaseRetry = useRef<HTMLButtonElement>(null);
  const busy = activity !== null;
  const locked = busy || recovery !== null;

  useImperativeHandle(cancelRef, () => () => { void requestRelease(true); });

  useLayoutEffect(() => {
    if (releaseError && !busy) releaseRetry.current?.focus();
  }, [busy, releaseError]);

  useLayoutEffect(() => () => {
    reading.current?.controller.abort();
    reading.current = null;
    sending.current?.abort();
    sending.current = null;
    attempt.current = null;
    for (const url of previewUrls.current.values()) URL.revokeObjectURL(url);
    previewUrls.current.clear();
  }, []);

  const ready = drafts.flatMap(draft => draft.state.kind === 'ready' ? [{ name: draft.name.trim(), ...draft.state }] : []);
  const objectCount = ready.reduce((total, entry) => total + entry.file.objects.length, 0);
  const placement = destination.spaceId ? { spaceId: destination.spaceId } : {};
  const requestBytes = encoder.encode(JSON.stringify({ boards: ready.map(({ name }) => ({ name, objects: [] })),
    importId: '00000000-0000-0000-0000-000000000000', ...placement })).byteLength
    + ready.reduce((total, entry) => total + entry.bytes - 2, 0);
  const limitError = objectCount > objectLimit ? t('Le lot accepte jusqu’à 10 000 objets. Retirez un fichier pour continuer.')
    : requestBytes > requestLimit ? t('Le lot dépasse 12 Mio. Retirez un fichier pour continuer.') : '';
  const canSubmit = ready.length > 0 && ready.length === drafts.length && ready.every(entry => entry.name.length > 0) && !limitError;

  function updateState(id: string, state: FileState) {
    setDrafts(current => current.map(draft => draft.id === id ? { ...draft, state } : draft));
  }

  async function addFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!files.length || reading.current || sending.current || recovery) return;
    if (drafts.length + files.length > fileLimit) { setError(t('Choisissez au plus huit fichiers par lot.')); return; }
    const queue = files.map(file => ({ file, draft: { id: crypto.randomUUID(), fileName: file.name,
      name: file.name.replace(extensions, '').trim().slice(0, nameLimit).replace(/[\ud800-\udbff]$/u, '') || t('Diagramme'),
      state: { kind: 'queued' } as const } }));
    const work: Reading = { controller: new AbortController(), removed: new Set<string>() };
    reading.current = work;
    setDrafts(current => [...current, ...queue.map(({ draft }) => draft)]);
    setPreparing(true);
    setError('');
    try {
      for (const { file, draft } of queue) {
        if (work.controller.signal.aborted) return;
        if (work.removed.has(draft.id)) continue;
        const operation = { id: draft.id, controller: new AbortController() };
        work.active = operation;
        const signal = AbortSignal.any([work.controller.signal, operation.controller.signal]);
        updateState(draft.id, { kind: 'reading' });
        try {
          const { preview, ...parsed } = await readFile(file, signal);
          signal.throwIfAborted();
          const bytes = encoder.encode(JSON.stringify(parsed.objects)).byteLength;
          if (!parsed.objects.length || bytes > sceneLimit) throw new Error(t('La scène du fichier dépasse la capacité d’un tableau ou ne contient aucun objet.'));
          const image = preview instanceof Blob ? URL.createObjectURL(preview) : preview;
          if (preview instanceof Blob && image) previewUrls.current.set(draft.id, image);
          updateState(draft.id, { kind: 'ready', file: parsed, bytes, preview: image });
        } catch (cause) {
          if (!signal.aborted) updateState(draft.id, { kind: 'failed', message: fileMessage(cause) });
        } finally { work.active = undefined; }
      }
    } finally {
      if (reading.current === work) {
        reading.current = null;
        setPreparing(false);
      }
    }
  }

  function remove(id: string) {
    if (sending.current || recovery) return;
    const work = reading.current;
    work?.removed.add(id);
    if (work?.active?.id === id) work.active.controller.abort();
    const image = previewUrls.current.get(id);
    if (image) URL.revokeObjectURL(image);
    previewUrls.current.delete(id);
    setDrafts(current => current.filter(draft => draft.id !== id));
    setError('');
  }

  function beginRequest(phase: 'import' | 'release') {
    const work = new AbortController();
    sending.current = work;
    setActivity(phase);
    setImporting(true);
    setReleaseError('');
    return work;
  }

  function endRequest(work: AbortController) {
    if (sending.current !== work) return;
    sending.current = null;
    setActivity(null);
    setImporting(false);
  }

  function requestIsActive(work: AbortController) {
    return sending.current === work && !work.signal.aborted;
  }

  async function releaseAttempt(input: DiagramBatchSubmission, work: AbortController, closeAfter: boolean) {
    setActivity('release');
    setRecovery(closeAfter ? 'abandon' : 'release');
    try {
      await abandon(input, work.signal);
    } catch (cause) {
      if (!requestIsActive(work)) return false;
      const status = requestStatus(cause);
      if (status !== 401 && status !== 403) {
        setReleaseError(closeAfter ? t('L’abandon du lot n’a pas été confirmé. Réessayez l’abandon.')
          : t('La libération du lot n’a pas été confirmée. Réessayez la libération avant de modifier les fichiers.'));
        return false;
      }
    }
    if (!requestIsActive(work)) return false;
    attempt.current = null;
    setRecovery(null);
    return true;
  }

  async function requestRelease(closeAfter: boolean) {
    if (sending.current) return;
    const input = attempt.current;
    if (!input) {
      if (closeAfter) close();
      return;
    }
    if (recovery === 'retry-import') setError('');
    const work = beginRequest('release');
    let released = false;
    try { released = await releaseAttempt(input, work, closeAfter); }
    finally { endRequest(work); }
    if (released && closeAfter) close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || reading.current || sending.current || recovery === 'release' || recovery === 'abandon') return;
    const input = attempt.current ??= { boards: ready.map(({ name, file }) => ({ name, objects: file.objects })),
      importId: crypto.randomUUID(), ...placement };
    const work = beginRequest('import');
    setError('');
    try {
      const boards = await create(input, work.signal);
      if (!requestIsActive(work)) return;
      attempt.current = null;
      setRecovery(null);
      setCompleted(boards);
    } catch (cause) {
      if (!requestIsActive(work)) return;
      const status = requestStatus(cause);
      const temporary = status === undefined || status >= 500 || status === 408 || status === 425 || status === 429;
      if (temporary) {
        setRecovery('retry-import');
        setError(t('La confirmation n’a pas été reçue. Réessayez le même import.'));
      } else {
        setError(fileMessage(cause));
        await releaseAttempt(input, work, false);
      }
    } finally { endRequest(work); }
  }

  const destinationInfo = <section className="diagram-batch-destination" aria-label={t('Destination de l’import')}>
    <span>{t('Destination de l’import')}</span><strong>{destination.label}</strong>
  </section>;
  if (completed) return <div className="stack-form diagram-batch-import">
    {destinationInfo}
    <p role="status">{plural(completed.length, '{count} tableau importé.', '{count} tableaux importés.', { count: completed.length })}</p>
    <ul className="diagram-batch-result" role="list" aria-label={t('Tableaux importés')}>{completed.map(board => <li key={board.id}>{board.name}</li>)}</ul>
    <div className="dialog-actions"><button type="button" className="button button-primary" autoFocus onClick={close}>{t('Terminé')}</button></div>
  </div>;

  return <form className="stack-form diagram-batch-import" onSubmit={submit}>
    {destinationInfo}
    <label>{t('Fichiers PDF, Visio, Mermaid et Draw.io')}
      <input type="file" multiple autoFocus aria-describedby={filesHint} accept=".pdf,.vsdx,.mmd,.mermaid,.drawio,application/pdf,application/vnd.ms-visio.drawing,application/vnd.jgraph.mxfile"
        disabled={preparing || locked} onChange={event => void addFiles(event)}/>
    </label>
    <p id={filesHint} className="field-hint">{t('Choisissez jusqu’à huit fichiers. Chaque fichier crée un tableau.')}</p>
    {drafts.length > 0 && <ul className="diagram-batch-files" role="list" aria-label={t('Fichiers à importer')}>
      {drafts.map(({ id, fileName, name, state }) => <li key={id} className="diagram-batch-file">
        {state.kind === 'ready' && state.preview && <img alt={t('Aperçu de {fileName}', { fileName })} src={state.preview}/>}
        <div className="diagram-batch-file-body">
          <strong>{fileName}</strong>
          {state.kind === 'ready' ? <>
            <p className="field-hint">{state.file.summary}</p>
            {state.file.omitted > 0 && <p className="field-hint">{t('Éléments écartés ({omitted})', { omitted: state.file.omitted })}</p>}
            {state.file.approximated > 0 && <p className="field-hint">{t('Éléments simplifiés ({approximated})', { approximated: state.file.approximated })}</p>}
          </> : state.kind === 'failed' ? <p className="form-error" role="alert">{state.message}</p>
            : <p className="field-hint" role="status">{state.kind === 'reading' ? t('Préparation du fichier…') : t('En attente de préparation…')}</p>}
          <label>{t('Nom du tableau')}
            <input aria-label={t('Nom du tableau pour {fileName}', { fileName })} value={name} required maxLength={nameLimit} readOnly={locked}
              onChange={event => {
                const next = event.currentTarget.value;
                setDrafts(current => current.map(draft => draft.id === id ? { ...draft, name: next } : draft));
                setError('');
              }}/>
          </label>
        </div>
        <button type="button" className="button button-secondary" aria-label={t('Retirer {fileName}', { fileName })} disabled={locked} onClick={() => remove(id)}>{t('Retirer')}</button>
      </li>)}
    </ul>}
    {busy && <p className="field-hint" role="status">{activity === 'import' ? t('Import en cours…') : t('Libération du lot…')}</p>}
    {(error || limitError) && <p className="form-error" role="alert">{error || limitError}</p>}
    {releaseError && <p className="form-error" role="alert">{releaseError}</p>}
    <div className="dialog-actions">
      <button ref={recovery === 'abandon' ? releaseRetry : undefined} type="button" className="button button-secondary" disabled={busy} onClick={() => void requestRelease(true)}>
        {recovery === 'abandon' ? t('Réessayer l’abandon') : t('Annuler')}
      </button>
      {recovery === 'release'
        ? <button ref={releaseRetry} type="button" className="button button-primary" disabled={busy} onClick={() => void requestRelease(false)}>{t('Réessayer la libération')}</button>
        : recovery !== 'abandon' && <button type="submit" className="button button-primary" disabled={!canSubmit || preparing || busy}>
          {recovery === 'retry-import' ? t('Réessayer l’import') : t('Importer les tableaux')}
        </button>}
    </div>
  </form>;
}
