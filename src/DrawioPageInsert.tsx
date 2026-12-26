import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { renderBoardSvg } from './board-svg';
import { drawioImportLimits } from './drawio-xml';
import { boardDiagramLimit } from './mermaid-flowchart';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

export { boardDiagramLimit };

type Props = {
  close: () => void;
  setImporting: (value: boolean) => void;
  insert: (objects: BoardObject[]) => Promise<void>;
};
type Page = { title: string; objects: BoardObject[] };

export default function DrawioPageInsert({ close, setImporting, insert }: Props) {
  const [pages, setPages] = useState<Page[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [preview, setPreview] = useState('');
  const [phase, setPhase] = useState<'reading' | 'importing' | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const reading = useRef<AbortController | null>(null);
  const posting = useRef(false);
  const previewUrl = useRef('');
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    fileInput.current?.focus({ preventScroll: true });
    return () => {
      mounted.current = false;
      reading.current?.abort();
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  function setPreviewUrl(url: string) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = url;
    setPreview(url);
  }

  function showPage(page: Page, index: number) {
    setPageIndex(index);
    setError('');
    try { setPreviewUrl(URL.createObjectURL(renderBoardSvg(page.objects))); }
    catch (cause) {
      setPreviewUrl('');
      setError(cause instanceof Error ? cause.message : t('L’aperçu de la page Draw.io a échoué.'));
    }
  }

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || posting.current) return;
    reading.current?.abort();
    reading.current = null;
    setPages([]);
    setPreviewUrl('');
    setError('');
    if (!/\.drawio$/iu.test(file.name) || !file.size || file.size > drawioImportLimits.fileBytes) {
      setPhase(null);
      setError(t('Sélectionnez un fichier .drawio non vide de 2 Mio maximum.'));
      return;
    }
    const controller = new AbortController();
    reading.current = controller;
    setPhase('reading');
    try {
      const { readDrawioImport } = await import('./drawio-scene');
      controller.signal.throwIfAborted();
      const bytes = new Uint8Array(await file.arrayBuffer());
      controller.signal.throwIfAborted();
      const { objects, titles } = await readDrawioImport(bytes, controller.signal);
      controller.signal.throwIfAborted();
      const next = objects.filter(object => object.type === 'frame').map((frame, index) => ({
        title: titles[index],
        objects: objects.filter(object => object.id === frame.id || object.frameParentId === frame.id),
      }));
      setPages(next);
      showPage(next[0], 0);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t('Le fichier Draw.io n’a pas pu être lu.'));
    } finally {
      if (reading.current === controller && !controller.signal.aborted) {
        reading.current = null;
        setPhase(null);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const page = pages[pageIndex];
    if (!page || !preview || reading.current || posting.current) return;
    posting.current = true;
    setImporting(true);
    setPhase('importing');
    setError('');
    try { await insert(page.objects); }
    catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : t('La page Draw.io n’a pas pu être insérée.'));
    } finally {
      posting.current = false;
      setImporting(false);
      if (mounted.current) setPhase(null);
    }
  }

  return <form className="stack-form" onSubmit={submit}>
    <label>{t('Fichier Draw.io')}<input type="file" ref={fileInput} accept=".drawio,application/vnd.jgraph.mxfile"
      disabled={phase === 'importing'} onChange={event => void selectFile(event)}/></label>
    {pages.length > 0 && <label>{t('Page du dessin')}<select value={pageIndex} disabled={phase !== null} onChange={event => {
      const index = Number(event.currentTarget.value);
      const page = pages[index];
      if (page) showPage(page, index);
    }}>{pages.map(({ title }, index) => <option key={index} value={index}>{index + 1}. {title}</option>)}</select></label>}
    {preview && <figure className="mermaid-import-preview">
      <div className="mermaid-preview-viewport"><img src={preview} alt={t('Aperçu de la page Draw.io')}/></div>
      <figcaption>{pages[pageIndex].title}</figcaption>
    </figure>}
    {phase && <p className="field-hint" role="status">{phase === 'reading' ? t('Lecture du fichier Draw.io…') : t('Insertion de la page…')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={phase === 'importing'} onClick={close}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={phase !== null || !preview}>{t('Insérer la page')}</button>
    </div>
  </form>;
}
