import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  boardDocumentLimits, boardDocumentMarkdown, decodeBoardDocument, encodeBoardDocument,
  type BoardDocument, type BoardDocumentBlock, type BoardDocumentBlockKind,
} from '../server/board-document.mjs';
import { downloadFile } from './board-files';
import DocumentSuggestions, { type DocumentSuggestionTransport } from './DocumentSuggestions';
import { mergeBoardDocumentEdits } from './document-edit-merge';
import { useUnsavedWriting } from './unsaved-writing';
import './board-document-editor.css';
import { t } from './i18n/text.ts';

interface Completion { accept: () => void; reject: (message?: string) => void }
export interface DocumentMergeAnchor { text: string; revision: number; incarnation: object; connection: WebSocket; draftScope: string }
type Draft = { document: BoardDocument; base: string; anchor?: DocumentMergeAnchor; merged?: boolean };
interface Props {
  text: string;
  readOnly: boolean;
  canReplicateContent?: boolean;
  pdfExport?: { available: boolean; busy: boolean; failure: string; start: () => void };
  save: (next: string, expectedText: string, completion: Completion, expectedDocumentRevision?: number) => boolean;
  close: () => void;
  mergeAnchor?: DocumentMergeAnchor;
  getMergeAnchor?: () => DocumentMergeAnchor | undefined;
  suggestions?: { text: string; transport: DocumentSuggestionTransport; busy: boolean; setBusy: (value: boolean) => void };
}

function sameDocument(a: DocumentMergeAnchor | undefined, b: DocumentMergeAnchor | undefined) {
  return Boolean(a && b && a.incarnation === b.incarnation && a.connection === b.connection && a.draftScope === b.draftScope);
}

const blockKinds: Record<BoardDocumentBlockKind, string> = {
  paragraph: t('Paragraphe'), heading: t('Intertitre'), bullet: t('Puce'), checklist: t('Tâche à cocher'),
};

function changeKind(block: BoardDocumentBlock, kind: BoardDocumentBlockKind): BoardDocumentBlock {
  const { id, text } = block;
  return kind === 'checklist' ? { id, text, kind, checked: block.kind === 'checklist' && block.checked } : { id, text, kind };
}

function serialization(document: BoardDocument | null): { encoded: string | null; error: string } {
  if (!document) return { encoded: null, error: t('Ce document ne peut pas être lu.') };
  try { return { encoded: encodeBoardDocument(document), error: '' }; }
  catch (error) { return { encoded: null, error: error instanceof Error ? error.message : t('Ce document ne peut pas être enregistré.') }; }
}

/** Ce que la personne a écrit : le titre et les blocs changés, sans ceux qu’elle a seulement lus. */
function writtenBlocks(document: BoardDocument, base: BoardDocument | null) {
  const before = new Map(base?.blocks.map(block => [block.id, block.text]));
  return [...(document.title !== base?.title ? [document.title] : []), ...document.blocks.filter(({ id, text }) => before.get(id) !== text).map(({ text }) => text)]
    .filter(text => text.trim()).join('\n\n');
}

export function DocumentReading({ document }: { document: BoardDocument }) {
  const titleId = useId();
  const content: ReactNode[] = [];
  for (let index = 0; index < document.blocks.length;) {
    const block = document.blocks[index];
    if (block.kind === 'heading' || block.kind === 'paragraph') {
      content.push(block.kind === 'heading' ? <h4 key={block.id}>{block.text}</h4> : <p key={block.id}>{block.text}</p>);
      index += 1;
      continue;
    }
    let end = index + 1;
    while (document.blocks[end]?.kind === block.kind) end += 1;
    content.push(<ul key={block.id} role="list" className={block.kind === 'checklist' ? 'document-checklist' : undefined}>
      {document.blocks.slice(index, end).map(entry => <li key={entry.id}>
        {entry.kind === 'checklist' && <input type="checkbox" checked={entry.checked} disabled aria-label={entry.text || t('Tâche sans texte')}/>}
        <span>{entry.text}</span>
      </li>)}
    </ul>);
    index = end;
  }
  return <article className="document-page" aria-labelledby={titleId}>
    <h3 id={titleId}>{document.title.trim() ? document.title : t('Document sans titre')}</h3>
    {content.length ? content : <p className="document-hint">{t('Aucun bloc dans ce document.')}</p>}
  </article>;
}

interface BlockEditorProps {
  block: BoardDocumentBlock;
  index: number;
  count: number;
  update: (block: BoardDocumentBlock) => void;
  move: (index: number, offset: number) => void;
  remove: (index: number) => void;
}

function BlockEditor({ block, index, count, update, move, remove }: BlockEditorProps) {
  const number = index + 1;
  return <li className="document-block" data-kind={block.kind}>
    <div className="document-block-tools">
      <label>{t('Type du bloc {number}', { number })}<select value={block.kind} onChange={event => update(changeKind(block, event.currentTarget.value as BoardDocumentBlockKind))}>
        {Object.entries(blockKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
      </select></label>
      <div className="document-block-actions" role="group" aria-label={t('Position du bloc {number}', { number })}>
        <button type="button" className="button button-secondary" aria-label={t('Monter le bloc {number}', { number })} aria-disabled={index === 0}
          data-document-focus={`up-${block.id}`} onClick={() => move(index, -1)}>↑</button>
        <button type="button" className="button button-secondary" aria-label={t('Descendre le bloc {number}', { number })} aria-disabled={index === count - 1}
          data-document-focus={`down-${block.id}`} onClick={() => move(index, 1)}>↓</button>
        <button type="button" className="text-button" aria-label={t('Supprimer le bloc {number}', { number })} onClick={() => remove(index)}>{t('Supprimer')}</button>
      </div>
    </div>
    <label>{t('Texte du bloc {number}', { number })}<textarea rows={block.kind === 'paragraph' ? 3 : 2} maxLength={boardDocumentLimits.block}
      data-document-focus={`text-${block.id}`} value={block.text} onChange={event => update({ ...block, text: event.currentTarget.value })}/></label>
    {block.kind === 'checklist' && <label className="document-check"><input type="checkbox" checked={block.checked}
      onChange={event => update({ ...block, checked: event.currentTarget.checked })}/>{' '}{t('Bloc {number} terminé', { number })}</label>}
  </li>;
}

export default function BoardDocumentEditor({ text, readOnly, canReplicateContent = true, pdfExport, save, close,
  mergeAnchor, getMergeAnchor, suggestions }: Props) {
  const committed = useMemo(() => decodeBoardDocument(text), [text]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [kind, setKind] = useState<BoardDocumentBlockKind>('paragraph');
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [mergeNotice, setMergeNotice] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestionsVisited, setSuggestionsVisited] = useState(false);
  const suggestionsAvailable = !!suggestions && !readOnly;
  const showSuggestions = suggestionsAvailable && suggestionsOpen;
  // Verrouillé ou passé en lecture pendant la frappe : le brouillon reste sous les yeux de son auteur.
  const document = draft?.document ?? committed;
  const { encoded, error } = useMemo(() => serialization(document), [document]);
  const confirmedText = mergeAnchor?.text;
  const boundToCurrent = sameDocument(draft?.anchor, mergeAnchor);
  const mergedStale = !pending && draft?.merged && (!boundToCurrent || draft.base !== confirmedText);
  const stale = !readOnly && draft !== null && (mergedStale || (draft.base !== text && encoded !== text));
  const merge = useMemo(() => stale && !pending && draft && encoded !== null && confirmedText !== undefined && boundToCurrent
    ? mergeBoardDocumentEdits(draft.base, encoded, confirmedText) : null,
  [stale, pending, draft, encoded, confirmedText, boundToCurrent]);
  const unsaved = draft !== null && encoded !== text;
  const writing = useUnsavedWriting(useMemo(() => unsaved && draft ? writtenBlocks(draft.document, decodeBoardDocument(draft.base)) : '', [draft, unsaved]));
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  const saveAttempt = useRef<object | null>(null);
  const nextFocus = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    const currentForm = form.current;
    const modal = readOnly ? currentForm?.closest('dialog[open]') : null;
    const button = exportButton.current;
    if (!modal?.contains(currentForm?.ownerDocument.activeElement ?? null)) {
      (title.current ?? (button?.disabled ? currentForm : button))?.focus({ preventScroll: true });
    }
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (suggestionsAvailable) return;
    setSuggestionsOpen(false);
    setSuggestionsVisited(false);
  }, [suggestionsAvailable]);

  useLayoutEffect(() => {
    const target = nextFocus.current;
    if (!target) return;
    nextFocus.current = null;
    form.current?.querySelector<HTMLElement>(`[data-document-focus="${target}"]`)?.focus();
  }, [draft]);

  function edit(next: BoardDocument) {
    const anchor = getMergeAnchor?.();
    setDraft(previous => previous && encoded !== text ? { ...previous, document: next }
      : { document: next, base: text, ...(anchor?.text === text && { anchor }) });
    setFailure('');
    setMergeNotice('');
  }

  function mergeChanges() {
    if (!merge || !mergeAnchor || pending || readOnly) return;
    const current = getMergeAnchor?.();
    if (!current || !sameDocument(mergeAnchor, current) || mergeAnchor.text !== current.text) {
      setFailure(t('Le document a changé pendant la fusion. Vérifiez le brouillon puis réessayez.'));
      return;
    }
    nextFocus.current = merge.focus ?? 'title';
    setDraft(merge.focus ? { document: merge.document, base: current.text, anchor: current, merged: true } : null);
    setFailure('');
    setMergeNotice(merge.focus ? t('Les modifications ont été réunies dans le brouillon.') : t('Vos modifications sont déjà enregistrées.'));
  }

  function addBlock() {
    if (!document || document.blocks.length >= boardDocumentLimits.blocks) return;
    const id = crypto.randomUUID();
    const block: BoardDocumentBlock = kind === 'checklist' ? { id, kind, text: '', checked: false } : { id, kind, text: '' };
    nextFocus.current = `text-${id}`;
    edit({ ...document, blocks: [...document.blocks, block] });
  }

  function moveBlock(index: number, offset: number) {
    if (!document) return;
    const destination = index + offset;
    if (destination < 0 || destination >= document.blocks.length) return;
    const blocks = [...document.blocks];
    const block = blocks[index];
    [blocks[index], blocks[destination]] = [blocks[destination], block];
    nextFocus.current = `${offset < 0 ? 'up' : 'down'}-${block.id}`;
    edit({ ...document, blocks });
  }

  function removeBlock(index: number) {
    if (!document) return;
    const blocks = document.blocks.filter((_, position) => position !== index);
    const adjacent = blocks[Math.min(index, blocks.length - 1)];
    nextFocus.current = adjacent ? `text-${adjacent.id}` : 'add';
    edit({ ...document, blocks });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || saveAttempt.current || stale || !draft || encoded === null || encoded === text) return;
    let expectedDocumentRevision: number | undefined;
    if (draft.merged) {
      const current = getMergeAnchor?.();
      if (!current || !draft.anchor || current.text !== draft.base || !sameDocument(draft.anchor, current)) {
        setFailure(t('Le document a changé. Vérifiez le brouillon avant de l’enregistrer.'));
        return;
      }
      expectedDocumentRevision = draft.anchor.revision;
    }
    const attempt = {};
    saveAttempt.current = attempt;
    setFailure('');
    setMergeNotice('');
    setPending(true);
    writing.done();
    if (!save(encoded, draft.base, {
      accept: () => { if (mounted.current && saveAttempt.current === attempt) close(); },
      reject: message => {
        writing.again();
        if (!mounted.current || saveAttempt.current !== attempt) return;
        saveAttempt.current = null;
        setPending(false);
        setFailure(message ?? t('Le document n’a pas pu être enregistré.'));
      },
    }, expectedDocumentRevision)) {
      writing.again();
      saveAttempt.current = null;
      setPending(false);
      setFailure(t('Attendez la synchronisation du tableau, puis réessayez.'));
    }
  }

  function exportMarkdown() {
    if (!canReplicateContent || !document || encoded === null) return;
    setFailure('');
    try {
      downloadFile(new Blob([boardDocumentMarkdown(document)], { type: 'text/markdown;charset=utf-8' }), `${document.title.trim() || t('Document')}.md`);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : t('L’export du document a échoué.'));
    }
  }

  if (!document) return <p className="form-error" role="alert">{error}</p>;

  return <>
    {suggestions && suggestionsAvailable && <div className="document-modes" role="group" aria-label={t('Mode du document')}>
      <button type="button" className="button button-secondary" aria-pressed={!showSuggestions} disabled={suggestions.busy} onClick={() => setSuggestionsOpen(false)}>{t('Modifier')}</button>
      <button type="button" className="button button-secondary" aria-pressed={showSuggestions} disabled={pending} onClick={() => { setSuggestionsVisited(true); setSuggestionsOpen(true); }}>{t('Suggestions')}</button>
    </div>}
    {suggestionsVisited && suggestionsAvailable && suggestions && <div hidden={!showSuggestions}>
      <DocumentSuggestions text={suggestions.text} transport={suggestions.transport} active={showSuggestions} setBusy={suggestions.setBusy}/>
    </div>}
    <div hidden={showSuggestions}><form ref={form} tabIndex={-1} className="board-document-editor" onSubmit={submit} onKeyDown={event => {
    if (!readOnly && !event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }}>
    {readOnly ? <DocumentReading document={document}/> : <fieldset className="document-fields" disabled={pending}>
      <label>{t('Titre du document')}<textarea rows={1} className="document-title-input" data-document-focus="title" ref={title} maxLength={boardDocumentLimits.title} value={document.title}
        onChange={event => edit({ ...document, title: event.currentTarget.value })}/></label>
      {!!document.blocks.length && <ol className="document-blocks" role="list" aria-label={t('Blocs du document')}>
        {document.blocks.map((block, index) => <BlockEditor key={block.id} block={block} index={index} count={document.blocks.length}
          update={next => edit({ ...document, blocks: document.blocks.map(entry => entry.id === next.id ? next : entry) })}
          move={moveBlock} remove={removeBlock}/>)}
      </ol>}
      <div className="document-add">
        <label>{t('Type de bloc')}<select value={kind} onChange={event => setKind(event.currentTarget.value as BoardDocumentBlockKind)}>
          {Object.entries(blockKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <button type="button" className="button button-secondary" data-document-focus="add" disabled={document.blocks.length >= boardDocumentLimits.blocks}
          onClick={addBlock}>{t('Ajouter un bloc')}</button>
      </div>
      {document.blocks.length >= boardDocumentLimits.blocks && <p className="document-hint">{t('Ce document contient le maximum de {count} blocs.', { count: boardDocumentLimits.blocks })}</p>}
    </fieldset>}
    {readOnly && unsaved && <p className="document-conflict" role="status">{t('Ce document ne peut plus être modifié pour le moment. Votre brouillon est encore ici, sans être enregistré.')}</p>}
    {stale && !pending && <div className="document-conflict" role="status">
      <p>{t('Le document a changé sur le tableau. Votre brouillon est encore dans l’éditeur.')}</p>
      <div className="document-conflict-actions">
        {merge && <button type="button" className="button button-secondary" onClick={mergeChanges}>{t('Fusionner les modifications')}</button>}
        <button type="button" className="button button-secondary" onClick={() => {
          nextFocus.current = 'title';
          setDraft(null);
          setFailure('');
          setMergeNotice('');
        }}>{t('Charger le document actuel')}</button>
        <button type="button" className="button button-secondary" onClick={() => {
          const anchor = getMergeAnchor?.();
          nextFocus.current = 'title';
          setDraft({ document, base: text, ...(anchor?.text === text && { anchor }) });
          setFailure('');
          setMergeNotice('');
        }}>{t('Conserver mon document')}</button>
      </div>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {pdfExport?.failure && <p className="form-error" role="alert">{pdfExport.failure}</p>}
    {mergeNotice && <p className="document-hint" role="status">{mergeNotice}</p>}
    <div className="dialog-actions">
      {pending && <span className="document-progress" role="status">{t('Enregistrement…')}</span>}
      <button ref={exportButton} type="button" className="button button-secondary" disabled={!canReplicateContent || encoded === null} onClick={exportMarkdown}>{t('Exporter en Markdown')}</button>
      {pdfExport?.busy && <span className="document-progress" role="status">{t('Préparation du PDF…')}</span>}
      {pdfExport && <button type="button" className="button button-secondary" disabled={!pdfExport.available}
        aria-disabled={pdfExport.busy} onClick={() => { if (!pdfExport.busy) pdfExport.start(); }}>
        {t('Exporter le document publié en PDF')}
      </button>}
      {!readOnly && <button type="submit" className="button button-primary" disabled={pending || stale || encoded === null || encoded === text}>{t('Enregistrer le document')}</button>}
    </div>
    </form></div>
  </>;
}
