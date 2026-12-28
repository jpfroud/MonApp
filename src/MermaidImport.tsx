import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { renderBoardSvg } from './board-svg';
import { boardDiagramLimit } from './mermaid-flowchart';
import { prepareMermaidScene, readMermaidSource } from './mermaid-scene';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';
import { useUnsavedWriting } from './unsaved-writing';
import { rich } from './i18n/rich';

type Props = {
  close: () => void;
  setImporting: (value: boolean) => void;
} & (
  | { create: (name: string, objects: BoardObject[], importId: string) => Promise<void>; insert?: never }
  | { insert: (objects: BoardObject[]) => Promise<void>; create?: never }
);

interface Preview {
  objects: BoardObject[];
  summary: string;
  url: string;
}

export { boardDiagramLimit };

const example = `flowchart LR\n  A[${t('Demande')}] --> B{${t('Validée ?')}}\n  B -->|${t('Oui')}| C(${t('Livraison')})\n  B -.->|${t('Non')}| A`;

export default function MermaidImport({ close, create, insert, setImporting }: Props) {
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [previewDetail, setPreviewDetail] = useState(false);
  const [phase, setPhase] = useState<'reading' | 'importing' | null>(null);
  const [error, setError] = useState('');
  const working = useRef(false);
  const writing = useUnsavedWriting(source);
  const previewUrl = useRef('');
  const attempt = useRef<{ id: string; name: string; preview: Preview } | undefined>(undefined);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    };
  }, []);

  function clearPreview() {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = '';
    attempt.current = undefined;
    setPreview(undefined);
    setPreviewDetail(false);
    setError('');
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || working.current) return;
    clearPreview();
    working.current = true;
    setPhase('reading');
    try {
      const contents = await readMermaidSource(file);
      if (alive.current) setSource(contents);
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : t('Le fichier n’a pas pu être lu.'));
    } finally {
      working.current = false;
      if (alive.current) setPhase(null);
    }
  }

  function showPreview() {
    if (working.current) return;
    if (preview) { setError(''); return; }
    clearPreview();
    try {
      const contents = prepareMermaidScene(source);
      if (insert && contents.objects.length > boardDiagramLimit) {
        setError(t('Ce tableau accepte au plus {boardDiagramLimit} éléments dans une insertion. Réduisez le diagramme.', { boardDiagramLimit }));
        return;
      }
      const url = URL.createObjectURL(renderBoardSvg(contents.objects));
      previewUrl.current = url;
      setPreview({ ...contents, url });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('L’aperçu du diagramme a échoué.'));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const boardName = name.trim();
    if (!preview || working.current || (create && (!boardName || boardName.length > 120))) return;
    working.current = true;
    setImporting(true);
    setPhase('importing');
    setError('');
    writing.done();
    try {
      if (insert) await insert(preview.objects);
      else {
        if (attempt.current?.name !== boardName || attempt.current.preview !== preview) {
          attempt.current = { id: crypto.randomUUID(), name: boardName, preview };
        }
        await create(boardName, preview.objects, attempt.current.id);
      }
    } catch (cause) {
      writing.again();
      setError(cause instanceof Error ? cause.message : insert ? t('Le diagramme n’a pas pu être inséré.') : t('Le tableau n’a pas pu être créé.'));
    } finally {
      working.current = false;
      setImporting(false);
      if (alive.current) setPhase(null);
    }
  }

  return <form className="stack-form mermaid-import" onSubmit={submit}>
    <p className="dialog-subtitle">{t('Collez un diagramme Mermaid ou ouvrez un fichier .mmd.')}{' '}{insert
      ? t('Vous pouvez ajouter jusqu’à 200 éléments modifiables à ce tableau.') : t('Le diagramme sera modifiable dans un nouveau tableau privé.')}</p>
    {create && <label>{t('Nom du tableau')}<input required autoFocus maxLength={120} value={name} placeholder={t('Circuit de validation')} disabled={phase !== null} onChange={event => setName(event.currentTarget.value)}/></label>}
    <div className={`mermaid-import-body${preview ? ' mermaid-import-with-preview' : ''}`}>
      <div className="stack-form">
        <label>{t('Source Mermaid')}<textarea rows={7} autoFocus={!!insert} value={source} placeholder={example} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby="mermaid-import-syntax" disabled={phase !== null} onChange={event => { setSource(event.currentTarget.value); clearPreview(); }}/></label>
        <p className="field-hint" id="mermaid-import-syntax">{rich('Utilisez <code>flowchart</code> ou <code>graph</code> avec des formes et des liens simples (200 nœuds, 300 liens), <code>sequenceDiagram</code> avec des participants, messages et notes (16 participants, 60 événements), <code>stateDiagram-v2</code> avec des états simples (200 formes, 300 transitions, 8 par paire ou par boucle), <code>erDiagram</code> avec des attributs et deux cardinalités symboliques par relation (80 entités, 140 relations), <code>classDiagram</code> avec des membres et des relations UML simples (80 classes, 140 relations), ou <code>mindmap</code> avec une racine et des branches indentées par espaces (200 nœuds).', { code: text => <code>{text}</code> })}</p>
        <label>{t('Fichier Mermaid')}<input type="file" accept=".mmd,.mermaid,.txt,text/plain" disabled={phase !== null} onChange={event => void readFile(event)}/></label>
      </div>
      {preview && <figure className="mermaid-import-preview">
        <div className={`mermaid-preview-viewport${previewDetail ? ' mermaid-preview-detail' : ''}`} tabIndex={previewDetail ? 0 : undefined} role={previewDetail ? 'region' : undefined} aria-label={previewDetail ? t('Zone de défilement de l’aperçu') : undefined}>
          <img src={preview.url} alt={t('Aperçu du diagramme')}/>
        </div>
        <figcaption><span role="status">{preview.summary}</span><button type="button" className="text-button" aria-pressed={previewDetail} onClick={() => setPreviewDetail(value => !value)}>{t('Taille réelle')}</button></figcaption>
      </figure>}
    </div>
    {phase && <p className="field-hint" role="status">{phase === 'reading' ? t('Lecture du fichier…') : insert ? t('Insertion du diagramme…') : t('Création du tableau…')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={phase === 'importing'} onClick={() => { writing.done(); close(); }}>{t('Annuler')}</button>
      <button type="button" className="button button-secondary" disabled={phase !== null || !source.trim()} onClick={showPreview}>{t('Prévisualiser')}</button>
      <button type="submit" className="button button-primary" disabled={phase !== null || !preview || (!!create && !name.trim())}>{insert ? t('Insérer le diagramme') : t('Créer le tableau')}</button>
    </div>
  </form>;
}
