import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { renderBoardSvg } from './board-svg';
import { mermaidClassObjects, mermaidErObjects, mermaidFlowchartObjects, mermaidStateObjects } from './mermaid-layout';
import { boardDiagramLimit, mermaidSourceLimit, parseMermaidFlowchart } from './mermaid-flowchart';
import { isMermaidClass, parseMermaidClass } from './mermaid-class';
import { isMermaidEr, parseMermaidEr } from './mermaid-er';
import { isMermaidSequence, parseMermaidSequence } from './mermaid-sequence';
import { mermaidSequenceObjects } from './mermaid-sequence-layout';
import { isMermaidState, parseMermaidState } from './mermaid-state';
import type { BoardObject } from './model';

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

const example = 'flowchart LR\n  A[Demande] --> B{Validée ?}\n  B -->|Oui| C(Livraison)\n  B -.->|Non| A';

function counted(size: number, name: string) {
  return `${size} ${name}${size === 1 ? '' : 's'}`;
}

function previewContents(source: string): Omit<Preview, 'url'> {
  if (isMermaidClass(source)) {
    const diagram = parseMermaidClass(source);
    const summary = `${counted(diagram.classes.length, 'classe')}, ${counted(diagram.relations.length, 'relation')}`;
    return { objects: mermaidClassObjects(diagram), summary };
  }

  if (isMermaidEr(source)) {
    const diagram = parseMermaidEr(source);
    const summary = `${counted(diagram.entities.length, 'entité')}, ${counted(diagram.relations.length, 'relation')}`;
    return { objects: mermaidErObjects(diagram), summary };
  }

  if (isMermaidSequence(source)) {
    const diagram = parseMermaidSequence(source);
    const messages = diagram.events.filter(event => event.kind === 'message').length;
    const summary = [
      counted(diagram.participants.length, 'participant'),
      counted(messages, 'message'),
      counted(diagram.events.length - messages, 'note'),
    ].join(', ');
    return { objects: mermaidSequenceObjects(diagram), summary };
  }

  if (isMermaidState(source)) {
    const diagram = parseMermaidState(source);
    const summary = `${counted(diagram.nodes.length, 'forme')}, ${counted(diagram.edges.length, 'transition')}`;
    return { objects: mermaidStateObjects(diagram), summary };
  }

  const diagram = parseMermaidFlowchart(source);
  const summary = `${counted(diagram.nodes.length, 'forme')}, ${counted(diagram.edges.length, 'lien')}`;
  return { objects: mermaidFlowchartObjects(diagram), summary };
}

export default function MermaidImport({ close, create, insert, setImporting }: Props) {
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [previewDetail, setPreviewDetail] = useState(false);
  const [phase, setPhase] = useState<'reading' | 'importing' | null>(null);
  const [error, setError] = useState('');
  const working = useRef(false);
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
    if (file.size > mermaidSourceLimit) { setError('Le fichier Mermaid dépasse 64 Kio.'); return; }
    working.current = true;
    setPhase('reading');
    try {
      const buffer = await file.arrayBuffer();
      const contents = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      if (alive.current) setSource(contents);
    } catch {
      if (alive.current) setError('Le fichier n’a pas pu être lu. Utilisez un fichier texte encodé en UTF-8.');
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
      const contents = previewContents(source);
      if (insert && contents.objects.length > boardDiagramLimit) {
        setError(`Ce tableau accepte au plus ${boardDiagramLimit} éléments dans une insertion. Réduisez le diagramme.`);
        return;
      }
      const url = URL.createObjectURL(renderBoardSvg(contents.objects));
      previewUrl.current = url;
      setPreview({ ...contents, url });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'L’aperçu du diagramme a échoué.');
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
    try {
      if (insert) await insert(preview.objects);
      else {
        if (attempt.current?.name !== boardName || attempt.current.preview !== preview) {
          attempt.current = { id: crypto.randomUUID(), name: boardName, preview };
        }
        await create(boardName, preview.objects, attempt.current.id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : insert ? 'Le diagramme n’a pas pu être inséré.' : 'Le tableau n’a pas pu être créé.');
    } finally {
      working.current = false;
      setImporting(false);
      if (alive.current) setPhase(null);
    }
  }

  return <form className="stack-form mermaid-import" onSubmit={submit}>
    <p className="dialog-subtitle">Collez un organigramme, une séquence ou un diagramme Mermaid d’états, entité-relation ou de classes, ou ouvrez un fichier .mmd. {insert
      ? 'Vous pouvez ajouter jusqu’à 200 éléments modifiables à ce tableau.' : 'Le diagramme sera modifiable dans un nouveau tableau privé.'}</p>
    {create && <label>Nom du tableau<input required autoFocus maxLength={120} value={name} placeholder="Circuit de validation" disabled={phase !== null} onChange={event => setName(event.currentTarget.value)}/></label>}
    <div className={`mermaid-import-body${preview ? ' mermaid-import-with-preview' : ''}`}>
      <div className="stack-form">
        <label>Source Mermaid<textarea rows={7} autoFocus={!!insert} value={source} placeholder={example} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-describedby="mermaid-import-syntax" disabled={phase !== null} onChange={event => { setSource(event.currentTarget.value); clearPreview(); }}/></label>
        <p className="field-hint" id="mermaid-import-syntax">Utilisez <code>flowchart</code> ou <code>graph</code> avec des formes et des liens simples (200 nœuds, 300 liens), <code>sequenceDiagram</code> avec des participants, messages et notes (16 participants, 60 événements), <code>stateDiagram-v2</code> avec des états simples (200 formes, 300 transitions, 8 par paire ou par boucle), <code>erDiagram</code> avec des attributs et deux cardinalités symboliques par relation (80 entités, 140 relations), ou <code>classDiagram</code> avec des membres et des relations UML simples (80 classes, 140 relations).</p>
        <label>Fichier Mermaid<input type="file" accept=".mmd,.mermaid,.txt,text/plain" disabled={phase !== null} onChange={event => void readFile(event)}/></label>
      </div>
      {preview && <figure className="mermaid-import-preview">
        <div className={`mermaid-preview-viewport${previewDetail ? ' mermaid-preview-detail' : ''}`} tabIndex={previewDetail ? 0 : undefined} role={previewDetail ? 'region' : undefined} aria-label={previewDetail ? 'Zone de défilement de l’aperçu' : undefined}>
          <img src={preview.url} alt="Aperçu du diagramme"/>
        </div>
        <figcaption><span role="status">{preview.summary}</span><button type="button" className="text-button" aria-pressed={previewDetail} onClick={() => setPreviewDetail(value => !value)}>Taille réelle</button></figcaption>
      </figure>}
    </div>
    {phase && <p className="field-hint" role="status">{phase === 'reading' ? 'Lecture du fichier…' : insert ? 'Insertion du diagramme…' : 'Création du tableau…'}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={phase === 'importing'} onClick={close}>Annuler</button>
      <button type="button" className="button button-secondary" disabled={phase !== null || !source.trim()} onClick={showPreview}>Prévisualiser</button>
      <button type="submit" className="button button-primary" disabled={phase !== null || !preview || (!!create && !name.trim())}>{insert ? 'Insérer le diagramme' : 'Créer le tableau'}</button>
    </div>
  </form>;
}
