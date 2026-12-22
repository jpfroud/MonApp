import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { CommentPlace, Member } from '../model';
import { IconButton } from '../ui';
import CommentForm from './CommentForm';
import CommentMessages from './CommentMessages';
import { commentPlace, neighbourThread, type CommentThread } from './comment-threads';
import type { BoardComments } from './use-board-comments';

const tabs = [{ id: 'open', label: 'Ouverts' }, { id: 'resolved', label: 'Résolus' }] as const;
type Tab = typeof tabs[number]['id'];
const tabOf = ({ root }: CommentThread): Tab => root.resolved ? 'resolved' : 'open';
const interactive = 'button, a, input, textarea, label, form, [role="menu"]';

/** Volet des fils : ouverts et résolus, du premier au dernier, avec leur place sur le tableau. */
export default function CommentsPanel({ comments, members, link, onlySelection, setOnlySelection, composeRequest, onComposeFocused }: {
  comments: BoardComments;
  members: Member[];
  /** Commentaire désigné par l’adresse ou par une notification. */
  link: { id: string } | null;
  onlySelection: boolean;
  setOnlySelection: (checked: boolean) => void;
  /** Une nouvelle valeur place le clavier dans le champ du bas. */
  composeRequest?: object;
  onComposeFocused: () => void;
}) {
  const { threads, active, activate, deactivate, canComment, canEdit, drafts, follows, selectedId, places } = comments;
  const [tab, setTab] = useState<Tab>('open');
  /** Fil lu en ce moment : une résolution venue d’ailleurs ne le retire pas de la liste. */
  const [held, setHeld] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<HTMLDivElement>(null);
  const linked = useRef<HTMLDivElement>(null);
  const shownLink = useRef<typeof link>(null);
  const filtered = Boolean(selectedId) && onlySelection;
  const candidates = useMemo(() => filtered ? threads.filter(({ root }) => root.objectId === selectedId) : threads, [filtered, selectedId, threads]);
  const listed = candidates.filter(thread => tabOf(thread) === tab || thread.root.id === held);
  const linkedThread = link ? threads.find(({ root, replies }) => root.id === link.id || replies.some(reply => reply.id === link.id)) : undefined;

  useEffect(() => deactivate, [deactivate]);

  useEffect(() => { if (composeRequest) onComposeFocused(); }, [composeRequest, onComposeFocused]);

  useLayoutEffect(() => {
    if (!link || !linkedThread || shownLink.current === link) return;
    if (tabOf(linkedThread) !== tab && linkedThread.root.id !== held) {
      setTab(tabOf(linkedThread));
      setHeld(linkedThread.root.id);
      return;
    }
    const target = linked.current;
    if (!target) return;
    // Lay out the thread after the Activity dialog closes, before WebKit focuses it.
    target.scrollIntoView({ block: 'nearest' });
    target.focus({ preventScroll: true });
    if (target.ownerDocument.activeElement !== target) return;
    shownLink.current = link;
    setHeld(linkedThread.root.id);
  }, [held, link, linkedThread, listed.length, tab]);

  useEffect(() => {
    if (!active) return;
    setHeld(active.id);
    list.current?.querySelector(`[data-thread-id="${CSS.escape(active.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function chooseTab(next: Tab) {
    setTab(next);
    setHeld(undefined);
    deactivate();
  }

  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' || event.key !== 'End' && tab === 'resolved' ? 'open' : 'resolved';
    chooseTab(next);
    tabButtons.current?.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  }

  function step(direction: 1 | -1) {
    const next = neighbourThread(listed, active?.id ?? held, direction);
    if (next) activate(next, false);
  }

  /** Le fil quitte l’onglet : le clavier passe au suivant. */
  function leave(thread: CommentThread) {
    const index = listed.indexOf(thread);
    const next = listed[index + 1] ?? listed[index - 1];
    const target = next ? list.current?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(next.root.id)}"]`)
      : tabButtons.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (active?.id === thread.root.id) deactivate();
    setHeld(undefined);
    target?.focus({ preventScroll: true });
  }

  function visit(event: MouseEvent, thread: CommentThread) {
    if (event.target instanceof Element && event.target.closest(interactive) || window.getSelection()?.isCollapsed === false) return;
    activate(thread, true);
  }

  const newPlace: CommentPlace | undefined = selectedId ? { objectId: selectedId } : undefined;
  return <div className="comments-panel">
    <div className="comments-panel__bar">
      <div className="comments-panel__tabs" role="tablist" aria-label="État des fils" ref={tabButtons} onKeyDown={navigateTabs}>
        {tabs.map(({ id, label }) => <button type="button" role="tab" key={id} id={`comments-tab-${id}`} data-tab={id} aria-selected={tab === id} aria-controls="comments-list"
          tabIndex={tab === id ? 0 : -1} onClick={() => chooseTab(id)}>{label} <span>{candidates.filter(thread => tabOf(thread) === id).length}</span></button>)}
      </div>
      <IconButton icon="chevron" className="comments-panel__previous" label="Fil précédent" disabled={!listed.length} onClick={() => step(-1)}/>
      <IconButton icon="chevron" className="comments-panel__next" label="Fil suivant" disabled={!listed.length} onClick={() => step(1)}/>
    </div>
    <div className="panel-body comments-list" ref={list} id="comments-list" role="tabpanel" aria-labelledby={`comments-tab-${tab}`}>
      {follows.error && <p className="form-error" role="alert">{follows.error} <button type="button" className="text-button" onClick={follows.retry}>Réessayer</button></p>}
      {selectedId && <label className="checkbox-field selection-filter"><input type="checkbox" checked={onlySelection} onChange={event => setOnlySelection(event.target.checked)}/> Objet sélectionné uniquement</label>}
      {!listed.length && <p className="panel-empty">{tab === 'resolved' ? 'Aucun fil résolu.' : filtered ? 'Aucun commentaire sur cet objet.' : 'Aucun commentaire pour le moment.'}</p>}
      {listed.map(thread => {
        const { root } = thread;
        const open = active?.id === root.id;
        return <article className="comment-thread" key={root.id} data-thread-id={root.id} data-active={open || undefined} tabIndex={-1} aria-label={`Fil de ${root.authorName}`}
          onClick={event => visit(event, thread)}>
          <CommentMessages thread={thread} comments={comments} linkedId={link?.id} linked={linked} resolved={() => leave(thread)}/>
          {open && canComment ? <CommentForm name={root.id} drafts={drafts} label="Votre réponse" placeholder="Répondre…" members={members} allowBoard={canEdit}
            focus={active.focus && active} send={async draft => { await comments.send({ parentId: root.id }, draft); }}/>
            : canComment ? <button type="button" className="text-button comment-thread__visit" onClick={() => activate(thread, true)}>Répondre</button>
              : commentPlace(root) && <button type="button" className="text-button comment-thread__visit" onClick={() => activate(thread, true)}>Voir sur le tableau</button>}
        </article>;
      })}
    </div>
    {canComment && <CommentForm name="panel" drafts={drafts} label="Commentaire" placeholder="Écrivez un commentaire…" members={members} allowBoard={canEdit} focus={composeRequest}
      hint={newPlace ? 'Lié à l’objet' : places ? 'Au centre de la vue' : undefined}
      send={async draft => {
        const comment = await comments.send(newPlace ?? (places ? { position: comments.viewCenter() } : undefined), draft);
        if (tab !== 'open') chooseTab('open');
        setHeld(comment.id);
      }}/>}
  </div>;
}
