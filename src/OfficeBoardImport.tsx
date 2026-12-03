import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { renderBoardSvg } from './board-svg';
import { drawioImportLimits } from './drawio-xml';
import type { BoardObject } from './model';
import { officePackageLimits, openPowerPointPackage } from './pptx-package';

export type OfficeImportFormat = 'powerpoint' | 'visio' | 'drawio';

interface Props {
  format: OfficeImportFormat;
  close: () => void;
  setImporting: (value: boolean) => void;
  create: (name: string, objects: BoardObject[], importId: string) => Promise<void>;
}

type ImportScene = { objects: BoardObject[]; titles: string[]; omitted: number; approximated: number };
type Preview = ImportScene & { image: string };

async function readPowerPointImport(bytes: Uint8Array, signal: AbortSignal): Promise<ImportScene> {
  const [{ parsePowerPointScene }, { powerPointBoardObjects }] = await Promise.all([
    import('./pptx-scene'), import('./pptx-objects'),
  ]);
  signal.throwIfAborted();
  const archive = await openPowerPointPackage(bytes);
  signal.throwIfAborted();
  const scene = parsePowerPointScene(archive);
  const { objects, omitted } = await powerPointBoardObjects(scene, archive, signal);
  return { objects, omitted, approximated: 0, titles: scene.slides.map(slide => slide.title) };
}

const officeFormats = {
  powerpoint: {
    extension: /\.pptx$/iu,
    accept: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation',
    description: 'Importez les diapositives dans un nouveau tableau privé. Les textes, les formes et les images prises en charge deviennent des objets modifiables.',
    file: 'Fichier PowerPoint',
    invalid: 'Sélectionnez une présentation .pptx de 32 Mio maximum.',
    unreadable: 'La présentation n’a pas pu être lue.',
    reading: 'Lecture de la présentation…',
    preview: 'Aperçu de la présentation',
    order: 'Ordre des diapositives',
    singular: 'diapositive',
    plural: 'diapositives',
    read: readPowerPointImport,
  },
  visio: {
    extension: /\.vsdx$/iu,
    accept: '.vsdx,application/vnd.ms-visio.drawing',
    description: 'Importez les pages dans un nouveau tableau privé. Les formes simples, les textes, les connecteurs et les images PNG et JPEG embarquées pris en charge deviennent des objets modifiables.',
    file: 'Fichier Visio',
    invalid: 'Sélectionnez un dessin .vsdx de 32 Mio maximum.',
    unreadable: 'Le dessin n’a pas pu être lu.',
    reading: 'Lecture du dessin…',
    preview: 'Aperçu du dessin',
    order: 'Ordre des pages',
    singular: 'page',
    plural: 'pages',
    async read(bytes: Uint8Array, signal: AbortSignal): Promise<ImportScene> {
      const { readVisioImport } = await import('./visio-scene');
      return readVisioImport(bytes, signal);
    },
  },
  drawio: {
    extension: /\.drawio$/iu,
    accept: '.drawio,application/vnd.jgraph.mxfile',
    maxBytes: drawioImportLimits.fileBytes,
    description: 'Importez les pages dans un nouveau tableau privé. Les rectangles, ellipses, losanges, textes et connecteurs attachés deviennent des objets modifiables.',
    file: 'Fichier Draw.io',
    invalid: 'Sélectionnez un fichier .drawio de 2 Mio maximum.',
    unreadable: 'Le fichier Draw.io n’a pas pu être lu.',
    reading: 'Lecture du fichier Draw.io…',
    preview: 'Aperçu du dessin Draw.io',
    order: 'Ordre des pages',
    singular: 'page',
    plural: 'pages',
    async read(bytes: Uint8Array, signal: AbortSignal): Promise<ImportScene> {
      const { readDrawioImport } = await import('./drawio-scene');
      return readDrawioImport(bytes, signal);
    },
  },
} satisfies Record<OfficeImportFormat, {
  extension: RegExp; accept: string; maxBytes?: number; description: string; file: string; invalid: string; unreadable: string;
  reading: string; preview: string; order: string; singular: string; plural: string;
  read: (bytes: Uint8Array, signal: AbortSignal) => Promise<ImportScene>;
}>;

export default function OfficeBoardImport({ format, close, create, setImporting }: Props) {
  const source = officeFormats[format];
  const [name, setName] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [phase, setPhase] = useState<'reading' | 'importing' | null>(null);
  const [error, setError] = useState('');
  const reading = useRef<AbortController | null>(null);
  const posting = useRef(false);
  const customName = useRef(false);
  const imageUrl = useRef('');
  const request = useRef<{ name: string; id: string } | null>(null);

  useEffect(() => () => {
    reading.current?.abort();
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
  }, []);

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || posting.current) return;
    reading.current?.abort();
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
    imageUrl.current = '';
    request.current = null;
    setPreview(undefined);
    setError('');
    setFileName(file.name);
    const maxBytes = 'maxBytes' in source ? source.maxBytes : officePackageLimits.archiveBytes;
    if (!source.extension.test(file.name) || !file.size || file.size > maxBytes) {
      setPhase(null);
      setError(source.invalid);
      return;
    }
    if (!customName.current) setName(file.name.replace(source.extension, '').trim().slice(0, 120));
    const controller = new AbortController();
    reading.current = controller;
    setPhase('reading');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      controller.signal.throwIfAborted();
      const scene = await source.read(bytes, controller.signal);
      controller.signal.throwIfAborted();
      const image = URL.createObjectURL(renderBoardSvg(scene.objects));
      imageUrl.current = image;
      setPreview({ ...scene, image });
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : source.unreadable);
    } finally {
      if (reading.current === controller && !controller.signal.aborted) {
        reading.current = null;
        setPhase(null);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const boardName = name.trim();
    if (!preview || !boardName || phase || posting.current) return;
    if (request.current?.name !== boardName) request.current = { name: boardName, id: crypto.randomUUID() };
    posting.current = true;
    setPhase('importing');
    setImporting(true);
    setError('');
    try { await create(boardName, preview.objects, request.current.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Le tableau n’a pas pu être créé.'); }
    finally { posting.current = false; setPhase(null); setImporting(false); }
  }

  return <form className="stack-form" onSubmit={submit}>
    <p className="dialog-subtitle">{source.description}</p>
    <label>{source.file}<input type="file" autoFocus accept={source.accept} disabled={phase === 'importing'} onChange={event => void selectFile(event)}/></label>
    {fileName && <p className="field-hint">{fileName}</p>}
    <label>Nom du tableau<input required maxLength={120} value={name} disabled={phase === 'importing'} onChange={event => {
      customName.current = true;
      setName(event.currentTarget.value);
    }}/></label>
    {preview && <div className="office-import-preview">
      <figure><img alt={source.preview} src={preview.image}/><figcaption>{preview.titles.length} {preview.titles.length === 1 ? source.singular : source.plural}</figcaption></figure>
      <div><h3>{source.order}</h3><ol>{preview.titles.map((title, index) => <li key={index}>{title}</li>)}</ol></div>
    </div>}
    {Boolean(preview?.omitted) && <p className="field-hint" role="status">{preview?.omitted} {preview?.omitted === 1 ? 'élément non pris en charge a été écarté' : 'éléments non pris en charge ont été écartés'}.</p>}
    {Boolean(preview?.approximated) && <p className="field-hint" role="status">{preview?.approximated} {preview?.approximated === 1 ? 'élément a été simplifié' : 'éléments ont été simplifiés'}.</p>}
    {phase && <p className="field-hint" role="status">{phase === 'reading' ? source.reading : 'Création du tableau…'}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={phase === 'importing'} onClick={close}>Annuler</button>
      <button type="submit" className="button button-primary" disabled={!preview || !!phase || !name.trim()}>Créer le tableau</button>
    </div>
  </form>;
}
