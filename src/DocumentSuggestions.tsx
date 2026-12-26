import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { boardDocumentLimits, decodeBoardDocument } from '../server/board-document.mjs';
import { t, tc } from './i18n/text.ts';

type Target = { kind: 'title' } | { kind: 'block'; blockId: string };
type Decision = 'accept' | 'reject' | 'withdraw';
type Status = 'pending' | 'accepted' | 'rejected' | 'withdrawn';
type Suggestion = { id: string; target: Target; before: string; after: string; authorId: string; authorName: string; createdAt: number; stale: boolean };
type Snapshot = { generation: number; suggestions: Suggestion[] };
type Change = { action: 'propose'; id: string; generation: number; target: Target; expectedText: string; text: string }
  | { action: Decision; id: string; generation: number };
type Result = { receipt: { id: string; status: Status; revision?: number }; changed: boolean };
type Draft = { id: string; key: string; generation: number; before: string; after: string };

export interface DocumentSuggestionTransport {
  accountId: string;
  subscribe: (notify: () => void) => () => void;
  read: (signal: AbortSignal) => Promise<Snapshot>;
  change: (change: Change, signal: AbortSignal) => Promise<Result>;
}

const outcomes: Record<Status, string> = {
  pending: t('Proposition envoyée.'), accepted: t('Proposition acceptée. Le document a été mis à jour.'),
  rejected: t('Proposition rejetée.'), withdrawn: t('Proposition retirée.'),
};

function targetKey(target: Target) {
  return target.kind === 'title' ? 'title' : `block-${target.blockId}`;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : t('La demande a échoué. Réessayez.');
}

function failureStatus(error: unknown) {
  return error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
}

function isAccessError(error: unknown) {
  if (error instanceof Error && 'details' in error && error.details && typeof error.details === 'object'
    && 'code' in error.details && error.details.code === 'document_suggestion_not_found') return false;
  const status = failureStatus(error);
  return status === 401 || status === 403 || status === 404;
}

export default function DocumentSuggestions({ text, transport, active, setBusy }: {
  text: string; transport: DocumentSuggestionTransport; active: boolean; setBusy: (value: boolean) => void;
}) {
  const document = useMemo(() => decodeBoardDocument(text), [text]);
  const fields = useMemo(() => document ? [
    { key: 'title', label: t('Titre du document'), target: { kind: 'title' } as const, text: document.title, limit: boardDocumentLimits.title },
    ...document.blocks.map((block, index) => ({ key: `block-${block.id}`, label: t('Texte du bloc {number}', { number: index + 1 }),
      target: { kind: 'block', blockId: block.id } as const, text: block.text, limit: boardDocumentLimits.block })),
  ] : [], [document]);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [draft, setDraft] = useState<Draft>();
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const [readFailure, setReadFailure] = useState('');
  const [working, setWorking] = useState(false);
  const [retry, setRetry] = useState<Change>();
  const heading = useRef<HTMLHeadingElement>(null);
  const reading = useRef<AbortController | null>(null);
  const changing = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!active || changing.current) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    try {
      const result = await transport.read(controller.signal);
      if (controller.signal.aborted) return;
      setSnapshot(result);
      setDraft(previous => previous?.generation === result.generation ? previous : undefined);
      setReadFailure('');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (isAccessError(error)) { setSnapshot(undefined); setDraft(undefined); setRetry(undefined); setStatus(''); }
      setReadFailure(errorMessage(error));
    } finally {
      if (reading.current === controller) reading.current = null;
    }
  }, [active, transport]);

  useEffect(() => {
    if (!active) return;
    const notify = () => void refresh();
    const unsubscribe = transport.subscribe(notify);
    const interval = window.setInterval(notify, 12_000);
    window.addEventListener('focus', notify);
    return () => {
      unsubscribe();
      window.clearInterval(interval);
      window.removeEventListener('focus', notify);
      reading.current?.abort();
      changing.current?.abort();
      reading.current = null;
      if (changing.current) setBusy(false);
      changing.current = null;
    };
  }, [active, refresh, setBusy, transport]);

  useEffect(() => { void refresh(); }, [refresh, text]);

  const selected = fields.find(field => field.key === draft?.key) ?? fields[0];
  const staleDraft = !!draft && (selected?.key !== draft.key || selected.text !== draft.before || snapshot?.generation !== draft.generation);

  function choose(key: string) {
    const target = fields.find(field => field.key === key);
    if (!snapshot || !target) return;
    setDraft({ id: crypto.randomUUID(), key, generation: snapshot.generation, before: target.text, after: target.text });
    setFailure('');
    setStatus('');
  }

  function changeDraft(after: string) {
    if (!snapshot || !selected) return;
    setDraft(previous => ({ id: crypto.randomUUID(), key: selected.key, generation: snapshot.generation,
      before: previous?.before ?? selected.text, after }));
    setFailure('');
    setStatus('');
  }

  async function change(input: Change) {
    if (!active || changing.current) return;
    reading.current?.abort();
    const controller = new AbortController();
    changing.current = controller;
    setBusy(true);
    setWorking(true);
    setRetry(undefined);
    setFailure('');
    setStatus('');
    const deadline = window.setTimeout(() => controller.abort(new DOMException(t('Délai de réponse dépassé.'), 'TimeoutError')), 10_000);
    try {
      const { receipt } = await transport.change(input, controller.signal);
      if (controller.signal.aborted) return;
      if (input.action === 'propose') setDraft(undefined);
      else setSnapshot(previous => previous && { ...previous, suggestions: previous.suggestions.filter(item => item.id !== input.id) });
      setStatus(outcomes[receipt.status]);
      heading.current?.focus({ preventScroll: true });
    } catch (error) {
      const timedOut = controller.signal.aborted && controller.signal.reason?.name === 'TimeoutError';
      if (controller.signal.aborted && !timedOut) return;
      const status = failureStatus(error);
      if (isAccessError(error)) { setSnapshot(undefined); setDraft(undefined); }
      if (timedOut || status === undefined || status >= 500) {
        setRetry(input);
        setFailure(t('Le serveur n’a pas confirmé cette demande. Réessayez la même action.'));
      } else setFailure(errorMessage(error));
    } finally {
      window.clearTimeout(deadline);
      if (changing.current === controller) {
        changing.current = null;
        setBusy(false);
        setWorking(false);
        void refresh();
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft && selected && !staleDraft && draft.after !== draft.before) {
      void change({ action: 'propose', id: draft.id, generation: draft.generation, target: selected.target, expectedText: draft.before, text: draft.after });
    }
  }

  return <section className="document-suggestions" aria-labelledby="document-suggestions-title">
    <h3 id="document-suggestions-title" ref={heading} tabIndex={-1}>{t('Suggestions')}</h3>
    {snapshot && selected && <form className="board-document-editor document-suggestion-compose" onSubmit={submit}>
      <label>{t('Partie du document')}<select disabled={working} value={selected.key} onChange={event => choose(event.currentTarget.value)}>
        {fields.map(field => <option value={field.key} key={field.key}>{field.label}</option>)}
      </select></label>
      <label>{t('Nouveau texte')}<textarea rows={3} value={draft?.after ?? selected.text} maxLength={selected.limit} readOnly={working || staleDraft} onChange={event => changeDraft(event.currentTarget.value)}/></label>
      {staleDraft && <div className="document-conflict" role="status"><p>{t('Le champ proposé a changé.')}</p>
        <button type="button" className="button button-secondary" onClick={() => choose(selected.key)}>{t('Charger le texte actuel')}</button></div>}
      <button type="submit" className="button button-primary" disabled={working || staleDraft || !draft || draft.after === draft.before}>{t('Envoyer la proposition')}</button>
    </form>}
    {!snapshot && !readFailure && <p className="field-hint" role="status">{t('Chargement des suggestions…')}</p>}
    {readFailure && <p className="form-error" role="alert">{readFailure} <button type="button" className="text-button" disabled={working} onClick={() => void refresh()}>{t('Actualiser')}</button></p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {retry && <button type="button" className="button button-secondary document-suggestion-retry" disabled={working} onClick={() => void change(retry)}>{t('Réessayer la demande')}</button>}
    {status && <p className="field-hint" role="status">{status}</p>}
    {snapshot && !snapshot.suggestions.length && <p className="field-hint">{t('Aucune proposition en attente.')}</p>}
    {snapshot?.suggestions.map(item => {
      const key = targetKey(item.target);
      const field = fields.find(candidate => candidate.key === key);
      const changed = item.stale || !field || field.text !== item.before;
      const decide = (action: Decision) => void change({ action, id: item.id, generation: snapshot.generation });
      return <article className="document-suggestion" key={item.id} aria-label={t('Proposition de {name}', { name: item.authorName })}>
        <header><strong>{field?.label ?? t('Bloc supprimé')}</strong><span>{item.authorName}</span></header>
        <dl><div><dt>{t('Texte d’origine')}</dt><dd>{item.before || t('Vide')}</dd></div><div><dt>{t('Texte proposé')}</dt><dd>{item.after || t('Vide')}</dd></div></dl>
        {changed && <p className="field-hint">{t('Le champ a changé depuis cette proposition.')}</p>}
        <div className="dialog-actions">
          {item.authorId === transport.accountId && <button type="button" className="button button-secondary" disabled={working} onClick={() => decide('withdraw')}>{tc('proposition', 'Retirer')}</button>}
          <button type="button" className="button button-secondary" disabled={working} onClick={() => decide('reject')}>{t('Rejeter')}</button>
          <button type="button" className="button button-primary" disabled={working || changed} onClick={() => decide('accept')}>{t('Accepter')}</button>
        </div>
      </article>;
    })}
  </section>;
}
