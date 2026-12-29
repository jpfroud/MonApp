import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { Member } from '../model';
import { IconButton } from '../ui';
import CommentForm from './CommentForm';
import CommentMessages from './CommentMessages';
import { canAnswer, commentPlace, neighbourThread, type CommentThread } from './comment-threads';
import type { BoardComments } from './use-board-comments';
import { t } from '../i18n/text.ts';

const tabs = [{ id: 'open', label: t('Ouverts') }, { id: 'resolved', label: t('Résolus') }] as const;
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
  const { threads, active, activate, deactivate, canComment, follows, selectedId, places, privateRound, keepDraft } = comments;
  /** `held` : fil lu en ce moment dans cet onglet ; une résolution venue d’ailleurs ne le retire pas de la liste. `sent` : fil qu’on vient d’y ajouter. */
  const [{ tab, held, sent }, setShown] = useState<{ tab: Tab; held?: string; sent?: string }>({ tab: 'open' });
  const list = useRef<HTMLDivElement>(null);
  const tabButtons = useRef<HTMLDivElement>(null);
  const linked = useRef<HTMLDivElement>(null);
  const shownLink = useRef<typeof link>(null);
  /** Fil où se trouve le clavier, avec son rang dans l’onglet. */
  const keyboard = useRef<{ id: string; rank: number } | null>(null);
  const filtered = Boolean(selectedId) && onlySelection;
  const candidates = useMemo(() => filtered ? threads.filter(({ root }) => root.objectId === selectedId) : threads, [filtered, selectedId, threads]);
  const listed = candidates.filter(thread => tabOf(thread) === tab || thread.root.id === held);
  const articleOf = (id: string) => list.current?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(id)}"]`);
  const linkedThread = link ? threads.find(({ root, replies }) => root.id === link.id || replies.some(reply => reply.id === link.id)) : undefined;

  useEffect(() => deactivate, [deactivate]);

  useEffect(() => { if (composeRequest) onComposeFocused(); }, [composeRequest, onComposeFocused]);

  useLayoutEffect(() => {
    if (!link || !linkedThread || shownLink.current === link) return;
    if (tabOf(linkedThread) !== tab && linkedThread.root.id !== held) {
      setShown({ tab: tabOf(linkedThread), held: linkedThread.root.id });
      return;
    }
    const target = linked.current;
    if (!target) return;
    // Lay out the thread after the Activity dialog closes, before WebKit focuses it.
    // Au milieu : sa réponse et ses commandes viennent à l’écran avec lui.
    target.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
    if (target.ownerDocument.activeElement !== target) return;
    shownLink.current = link;
    setShown({ tab, held: linkedThread.root.id });
  }, [held, link, linkedThread, listed.length, tab]);

  useEffect(() => {
    if (!active) return;
    setShown(current => ({ ...current, held: active.id }));
    articleOf(active.id)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  useEffect(() => { if (sent) articleOf(sent)?.scrollIntoView({ block: 'nearest' }); }, [sent]);

  function chooseTab(next: Tab) {
    setShown({ tab: next });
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

  /** Donne le clavier à un fil ou, sans lui, à l’onglet. */
  function focusThread(thread?: CommentThread) {
    const target = thread ? articleOf(thread.root.id) : tabButtons.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    target?.focus({ preventScroll: true });
  }

  /** Le fil quitte l’onglet : le clavier passe au suivant, s’il n’est pas déjà ailleurs. */
  function leave(thread: CommentThread) {
    const { id } = thread.root;
    const { activeElement } = document;
    if (activeElement === document.body || articleOf(id)?.contains(activeElement)) {
      const index = listed.indexOf(thread);
      focusThread(listed[index + 1] ?? listed[index - 1]);
    }
    deactivate(id);
    setShown(current => current.held === id ? { tab: current.tab } : current);
  }

  function followKeyboard({ target }: FocusEvent) {
    const id = target.closest<HTMLElement>('[data-thread-id]')?.dataset.threadId;
    const rank = listed.findIndex(({ root }) => root.id === id);
    if (rank >= 0) keyboard.current = { id: listed[rank].root.id, rank };
  }

  function loseKeyboard({ currentTarget, relatedTarget }: FocusEvent) {
    // Le menu d’un message s’ouvre hors de la liste, sans quitter le fil.
    if (relatedTarget && !currentTarget.contains(relatedTarget) && !relatedTarget.closest('[role="menu"]')) keyboard.current = null;
  }

  // Une étape masquée ou une suppression retire le fil sous le clavier : la suite de la frappe irait à l’objet choisi sur le tableau.
  useLayoutEffect(() => {
    const last = keyboard.current;
    if (!last || listed.some(({ root }) => root.id === last.id)) return;
    keyboard.current = null;
    if (document.activeElement !== document.body) return;
    keepDraft(last.id);
    focusThread(listed[last.rank] ?? listed[last.rank - 1]);
  });

  function visit(event: MouseEvent, thread: CommentThread) {
    if (event.target instanceof Element && event.target.closest(interactive) || window.getSelection()?.isCollapsed === false) return;
    activate(thread, true);
  }

  return <div className="comments-panel">
    <div className="comments-panel__bar">
      <div className="comments-panel__tabs" role="tablist" aria-label={t('État des fils')} ref={tabButtons} onKeyDown={navigateTabs}>
        {tabs.map(({ id, label }) => <button type="button" role="tab" key={id} id={`comments-tab-${id}`} data-tab={id} aria-selected={tab === id} aria-controls="comments-list"
          tabIndex={tab === id ? 0 : -1} onClick={() => chooseTab(id)}>{label} <span>{candidates.filter(thread => tabOf(thread) === id).length}</span></button>)}
      </div>
      <IconButton icon="chevron" className="comments-panel__previous" label={t('Fil précédent')} disabled={!listed.length} onClick={() => step(-1)}/>
      <IconButton icon="chevron" className="comments-panel__next" label={t('Fil suivant')} disabled={!listed.length} onClick={() => step(1)}/>
    </div>
    <div className="panel-body comments-list" ref={list} id="comments-list" role="tabpanel" aria-labelledby={`comments-tab-${tab}`}
      onFocus={followKeyboard} onBlur={loseKeyboard}>
      {follows.error && <p className="form-error" role="alert">{follows.error} <button type="button" className="text-button" onClick={follows.retry}>{t('Réessayer')}</button></p>}
      {selectedId && <label className="checkbox-field selection-filter"><input type="checkbox" checked={onlySelection} onChange={event => setOnlySelection(event.target.checked)}/>{' '}{t('Objet sélectionné uniquement')}</label>}
      {!listed.length && <p className="panel-empty">{tab === 'resolved' ? t('Aucun fil résolu.') : filtered ? t('Aucun commentaire sur cet objet.') : t('Aucun commentaire pour le moment.')}</p>}
      {listed.map(thread => {
        const { root } = thread;
        const open = active?.id === root.id;
        const answers = canComment && canAnswer(thread);
        return <article className="comment-thread" key={root.id} data-thread-id={root.id} data-active={open || undefined} data-unread={comments.unread.has(root.id) || undefined} tabIndex={-1} aria-label={t('Fil de {authorName}', { authorName: root.authorName })}
          onClick={event => visit(event, thread)}>
          {comments.unread.has(root.id) && <span className="comment-thread__unread">{t('Non lu')}</span>}
          <CommentMessages thread={thread} comments={comments} linkedId={link?.id} linked={linked} resolved={() => leave(thread)}/>
          {open && answers ? <CommentForm name={root.id} comments={comments} label={t('Votre réponse')} placeholder={t('Répondre…')} members={members}
            focus={active.focus && active} send={async draft => { await comments.send(root.id, { parentId: root.id }, draft); }}/>
            : answers ? <button type="button" className="text-button comment-thread__visit" onClick={() => activate(thread, true)}>{t('Répondre')}</button>
              : commentPlace(root) && <button type="button" className="text-button comment-thread__visit" onClick={() => activate(thread, true)}>{t('Voir sur le tableau')}</button>}
        </article>;
      })}
    </div>
    {canComment && privateRound && <p className="comments-panel__scope">{t('Les commentaires restent signés et visibles par les membres du tableau pendant le mode privé.')}</p>}
    {canComment && <CommentForm name="panel" comments={comments} label={t('Commentaire')} placeholder={t('Écrivez un commentaire…')} members={members} focus={composeRequest}
      hint={selectedId ? t('Lié à l’objet') : privateRound ? t('Sans repère pendant le mode privé') : places ? t('Au centre de la vue') : undefined}
      send={async draft => {
        const reading = tab === 'open' ? held : undefined;
        if (tab !== 'open') chooseTab('open');
        const { id } = await comments.sendFromPanel(draft);
        // Entre-temps, la personne a pu passer à un autre fil : la liste ne bouge plus sous ses yeux.
        setShown(current => current.tab === 'open' && current.held === reading ? { tab: 'open', held: reading ?? id, sent: id } : current);
      }}/>}
  </div>;
}
