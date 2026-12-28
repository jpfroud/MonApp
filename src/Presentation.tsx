import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import type { PresentationQuizProps } from './PresentationQuiz';
import type { BoardObject } from './model';
import BarMenu, { type BarCommand } from './presentation/BarMenu';
import { useBarReveal } from './presentation/use-bar-reveal';
import { useCompactBoard } from './use-compact-board';
import './presentation.css';
import { t } from './i18n/text.ts';

const PresentationQuiz = lazy(() => import('./PresentationQuiz'));

interface Props {
  frames: BoardObject[];
  /** Étape affichée. Le tableau la tient, car le volet Plan la choisit aussi. */
  currentId: string;
  onCurrent: Dispatch<SetStateAction<string>>;
  /** Titres du plan quand la présentation le suit, plutôt que l’ordre des zones. */
  titles?: ReadonlyMap<string, string>;
  plan?: { open: boolean; toggle: (origin: HTMLButtonElement) => void };
  /** Rend le compte à rebours en cours, sinon le bouton reçu, qui permet de le lancer. `onShown` dit lequel des deux est affiché. */
  renderTimer: (idle: ReactNode, onShown: (shown: boolean) => void) => ReactNode;
  onTimer?: (origin: HTMLButtonElement) => void;
  /** Un menu ouvert depuis la barre la garde affichée. */
  busy?: boolean;
  onCelebrate?: () => void;
  /** Consigne de l’étape affichée, au-dessus de la barre. */
  renderInstruction?: (frame: BoardObject) => ReactNode;
  /** Reçoit la place de la barre et de la consigne : l’étape se cadre au-dessus. */
  onDock?: (dock: HTMLDivElement | null) => void;
  /** La personne vient de lancer la présentation : elle s’ouvre en plein écran. */
  startFullscreen?: boolean;
  /** Une bande couvre le haut de l’écran : l’étape se cadre dessous. */
  topBand?: boolean;
  onFocus: (frame: BoardObject) => void;
  /** Sans étape à montrer, la présentation cadre tout le tableau. */
  onWhole: () => void;
  onExit: () => void;
  /** Échap ; range d’abord ce qui est en main, puis quitte. */
  onEscape: () => void;
  onReact?: (origin: HTMLButtonElement) => void;
  laserActive?: boolean;
  onLaser?: () => void;
  renderNotes?: (frame: BoardObject) => ReactNode;
  onHandOff?: (origin: HTMLButtonElement) => void;
  onCanvas?: () => void;
  onVeil?: (veiled: boolean) => void;
  comments?: { key: string; available: boolean; onAvailabilityChange?: (enabled: boolean) => void; render: () => ReactNode };
  /** Proposer aux personnes présentes de suivre, ou cesser. `unavailable` dit pourquoi ce n’est pas possible. */
  follow?: { active: boolean; unavailable?: string; toggle: () => void };
  quiz?: Omit<PresentationQuizProps, 'frames' | 'titles' | 'asked' | 'onAsked' | 'onClose'>;
  shared?: { frameId: string; index: number; count: number; hostName?: string; veiled: boolean; interrupted?: boolean; select?: (id: string) => void };
}

const icons = {
  notes: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/></>,
  previous: <path d="m15 6-6 6 6 6"/>,
  next: <path d="m9 6 6 6-6 6"/>,
  expand: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>,
  contract: <path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>,
  react: <path d="M12 2c0 5.5 4.5 10 10 10-5.5 0-10 4.5-10 10 0-5.5-4.5-10-10-10 5.5 0 10-4.5 10-10Z"/>,
  laser: <><path d="m4 20 3.4-3.4m1.8-1.8L12 12m3-3 1.1-1.1"/><circle cx="18.5" cy="5.5" r="2.5"/></>,
  handoff: <><path d="M4 8h14m-4-4 4 4-4 4m6 4H6m4-4-4 4 4 4"/></>,
  canvas: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h7v6H7zm10 0h1m-1 3h1m-1 3h1"/></>,
  veil: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9v6m4-6v6"/></>,
  timer: <><circle cx="12" cy="13.5" r="7"/><path d="M12 9.5v4l2.6 1.8M9.5 3h5"/></>,
  celebrate: <><path d="m4 20 4.6-12 7.4 7.4z"/><path d="M13 3.5v2.2m6.5 1.8-2.2 1M20.5 14h-2.3M16.6 4l-.6 1.6"/></>,
  plan: <path d="M9.5 6H20M9.5 12H20M9.5 18H20M4.2 4.8l1.3-.8v4.2M4 11h1.8L4 13.6h1.9M4 16.6h1.8v3.2H4"/>,
  fold: <path d="m6 9 6 6 6-6"/>,
  unfold: <path d="m6 15 6-6 6 6"/>,
  quiz: <><circle cx="12" cy="12" r="9"/><path d="M9.4 9.5a2.7 2.7 0 1 1 3.7 2.6c-.8.3-1.1.8-1.1 1.6M12 16.8v.1"/></>,
  comments: <path d="M20 5H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3v4l4-4h9a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1ZM7 9h10m-10 4h7"/>,
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

function frameLabel(frame: BoardObject, name: string) {
  return frame.text?.trim().replace(/\s+/g, ' ') || name;
}

function frameForKey(frames: BoardObject[], current: string, key: string) {
  const index = Math.max(0, frames.findIndex(frame => frame.id === current));
  if (key === 'Home') return frames[0]?.id ?? current;
  if (key === 'End') return frames.at(-1)?.id ?? current;
  const direction = key === 'ArrowLeft' || key === 'ArrowUp' || key === 'PageUp' ? -1 : 1;
  return frames[index + direction]?.id ?? current;
}

export default function Presentation({ frames, currentId: frameId, onCurrent: setFrameId, titles, plan, renderTimer, onTimer, busy = false, onCelebrate, renderInstruction, onDock,
  startFullscreen, topBand, onFocus, onWhole, onExit, onEscape, onReact, laserActive, onLaser, renderNotes, shared, onHandOff, onCanvas, onVeil, comments, follow, quiz }: Props) {
  const controls = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const selection = useRef<HTMLSelectElement>(null);
  const fullscreenTarget = useRef<Element | null>(null);
  const foldButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const notesPanel = useRef<HTMLElement>(null);
  const followButton = useRef<HTMLButtonElement>(null);
  const lastNotesFocus = useRef<HTMLElement | null>(null);
  const commentsButton = useRef<HTMLButtonElement>(null);
  const commentsPanel = useRef<HTMLElement>(null);
  const lastCommentsFocus = useRef<HTMLElement | null>(null);
  const lastQuizFocus = useRef<HTMLElement | null>(null);
  const previousOrder = useRef(frames.map(frame => frame.id));
  const callbacks = useRef({ frames, onFocus, onWhole, onEscape, onDock, shared });
  const openPanel = useRef<'notes' | 'comments'>(undefined);
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [fullscreenError, setFullscreenError] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [folded, setFolded] = useState(false);
  const [dockHeight, setDockHeight] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [quizAsked, setQuizAsked] = useState(false);
  const narrow = useCompactBoard();
  const [openCommentsKey, setOpenCommentsKey] = useState<string>();
  const activeIndex = Math.max(0, frames.findIndex(frame => frame.id === (shared?.frameId ?? frameId)));
  const active = shared ? frames.find(frame => frame.id === shared.frameId) : frames[activeIndex];
  const position = shared?.index ?? activeIndex;
  const frameCount = shared?.count ?? frames.length;
  const controlsShared = Boolean(shared?.select);
  const previousControl = useRef(controlsShared);
  const canNavigate = !shared || controlsShared;
  const veiled = shared?.veiled === true;
  const words = titles
    ? { previous: t('Étape précédente'), next: t('Étape suivante'), shown: t('Étape présentée'), none: t('Aucune étape'), loading: t('Chargement de l’étape…') }
    : { previous: t('Zone précédente'), next: t('Zone suivante'), shown: t('Zone présentée'), none: t('Aucune zone'), loading: t('Chargement de la zone…') };
  const numbered = (index: number) => titles ? t('Étape {number}', { number: index + 1 }) : t('Zone {number}', { number: index + 1 });
  const stepName = (frame: BoardObject, index: number) => titles?.get(frame.id) ?? frameLabel(frame, numbered(index));
  // Les notes appartiennent aux zones : une étape du plan peut aussi être un post-it, un texte ou une sous-zone.
  const notable = active && renderNotes && (!titles || (active.type === 'frame' && active.frameParentId == null));
  const commentsKey = !veiled && comments?.available && active ? comments.key : undefined;
  const commentsOpen = commentsKey !== undefined && commentsKey === openCommentsKey;
  const quizKey = quiz && !veiled && !notesOpen && !commentsOpen
    ? JSON.stringify([quiz.accountId, quiz.boardId, quiz.presentationId, quiz.frameId, quiz.step, quiz.moderator]) : undefined;

  useLayoutEffect(() => {
    const former = lastQuizFocus.current;
    if (former && !former.isConnected && document.activeElement === document.body) controls.current?.focus({ preventScroll: true });
    if (former && !former.isConnected) lastQuizFocus.current = null;
  }, [quizKey]);

  useLayoutEffect(() => {
    if (commentsOpen) {
      commentsPanel.current?.focus({ preventScroll: true });
    } else {
      if (openCommentsKey !== undefined) setOpenCommentsKey(undefined);
      const former = lastCommentsFocus.current;
      if (former && !former.isConnected && document.activeElement === document.body) {
        (commentsButton.current ?? menuButton.current ?? controls.current)?.focus({ preventScroll: true });
      }
      lastCommentsFocus.current = null;
    }
  }, [commentsOpen, openCommentsKey]);
  const chooseFrame = (id: string) => {
    if (shared) shared.select?.(id);
    else setFrameId(id);
  };
  const activeId = active?.id;
  const activeX = active?.x;
  const activeY = active?.y;
  const activeWidth = active?.w;
  const activeHeight = active?.h;
  const planOpen = plan?.open === true;
  callbacks.current = { frames, onFocus, onWhole, onEscape, onDock, shared };
  // Volet ouvert, même quand son bouton d’enregistrement vient de s’éteindre et de rendre le clavier à la page.
  openPanel.current = !veiled && notesOpen && notable ? 'notes' : commentsOpen ? 'comments' : undefined;

  useLayoutEffect(() => {
    const box = dock.current;
    if (!box) return;
    callbacks.current.onDock?.(box);
    const observer = new ResizeObserver(() => setDockHeight(box.offsetHeight));
    observer.observe(box);
    return () => {
      observer.disconnect();
      callbacks.current.onDock?.(null);
    };
  }, []);

  // Le plan ouvert, la consigne et la barre prennent de la place : l’étape se recadre dans ce qui reste.
  useEffect(() => {
    const frame = callbacks.current.frames.find(item => item.id === activeId);
    if (frame) callbacks.current.onFocus(frame);
    else if (!callbacks.current.shared) callbacks.current.onWhole();
  }, [activeId, activeX, activeY, activeWidth, activeHeight, planOpen, dockHeight, topBand]);

  // Le navigateur refuse le plein écran sans geste récent : la présentation reste alors dans la fenêtre, sans message.
  useEffect(() => { if (startFullscreen && document.fullscreenEnabled && !document.fullscreenElement) void enterFullscreen().catch(() => {}); }, []);

  useEffect(() => {
    const formerFocus = document.activeElement;
    controls.current?.focus({ preventScroll: true });
    const syncFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      if (fullscreenTarget.current && document.fullscreenElement === fullscreenTarget.current) {
        void document.exitFullscreen().catch(() => {});
      }
      if (formerFocus instanceof HTMLElement && formerFocus !== document.body && formerFocus.isConnected) {
        formerFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (notesOpen) notesPanel.current?.focus({ preventScroll: true });
  }, [notesOpen]);

  useLayoutEffect(() => {
    if (shared) return;
    const previous = previousOrder.current;
    const current = frames.map(frame => frame.id);
    previousOrder.current = current;
    if (current.includes(frameId)) return;
    const position = previous.indexOf(frameId);
    const remains = new Set(current);
    const successor = position >= 0 ? previous.slice(position + 1).find(id => remains.has(id)) : undefined;
    const predecessor = position >= 0 ? previous.slice(0, position).reverse().find(id => remains.has(id)) : undefined;
    const next = successor ?? predecessor ?? current[0] ?? '';
    if (next !== frameId) setFrameId(next);
  }, [frameId, frames, setFrameId, shared]);

  // Le compte à rebours prend la place du bouton qui vient de le lancer : le clavier reste dans la barre.
  const timerButton = onTimer && <button className="presentation__button" type="button" title={t('Minuteur')} aria-label={t('Minuteur')} onClick={event => onTimer(event.currentTarget)}><Icon name="timer"/></button>;
  const [timed, setTimed] = useState(false);
  const timer = renderTimer(narrow ? null : timerButton, setTimed);
  const bar = useBarReveal(controls, timed || busy || menuOpen || notesOpen || commentsOpen || veiled);
  useLayoutEffect(() => {
    if (document.activeElement === document.body) controls.current?.focus({ preventScroll: true });
  }, [folded, timed, veiled]);
  // Repliée depuis son menu, la barre retire le bouton qui avait le clavier : celui qui la déplie le reçoit.
  useLayoutEffect(() => { if (folded) foldButton.current?.focus({ preventScroll: true }); }, [folded]);

  useLayoutEffect(() => {
    // Qui vient de faire suivre garde le clavier sur ce bouton.
    if (controlsShared !== previousControl.current && document.activeElement !== followButton.current) controls.current?.focus({ preventScroll: true });
    previousControl.current = controlsShared;
  }, [controlsShared]);

  useLayoutEffect(() => {
    const previous = lastNotesFocus.current;
    if (notesOpen && previous && !previous.isConnected && document.activeElement === document.body) notesPanel.current?.focus({ preventScroll: true });
  }, [activeId, notesOpen]);

  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest('dialog[open], .board-popover, .board-context-menu, .presentation-quiz-panel, .presentation-quiz-toggle[aria-expanded=true]')) return;
      // Le volet Plan garde Échap, la saisie, ses menus, le déplacement au clavier et ↑ ↓ dans sa liste. Ailleurs, les flèches changent d’étape.
      if (event.target instanceof Element && event.target.closest('.side-panel')
        && (event.key === 'Escape' || event.target.closest('input, textarea, select, [role=menu], .presentation-outline-grip')
          || (['ArrowUp', 'ArrowDown'].includes(event.key) && event.target.closest('.presentation-sequence-list')))) return;
      if (event.target instanceof Element && event.target.closest('.presentation__comments')) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          setOpenCommentsKey(undefined);
          (commentsButton.current ?? menuButton.current)?.focus({ preventScroll: true });
        }
        return;
      }
      if (event.target instanceof Element && event.target.closest('.presentation__notes')) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          setNotesOpen(false);
          (menuButton.current ?? controls.current)?.focus({ preventScroll: true });
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        // Échap ferme d’abord ce qui est ouvert ; le suivant termine.
        if (openPanel.current) {
          setNotesOpen(false);
          setOpenCommentsKey(undefined);
          (menuButton.current ?? controls.current)?.focus({ preventScroll: true });
          return;
        }
        callbacks.current.onEscape();
        return;
      }
      if (event.target === selection.current) return;
      // Une longue consigne défile sous les flèches ; ← et → changent toujours d’étape.
      if (event.target instanceof Element && event.target.closest('.step-instruction') && !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const { frames: currentFrames, shared: live } = callbacks.current;
      if (live) live.select?.(frameForKey(currentFrames, live.frameId, event.key));
      else setFrameId(previous => frameForKey(currentFrames, previous, event.key));
    }

    window.addEventListener('keydown', navigate, true);
    return () => window.removeEventListener('keydown', navigate, true);
  }, [setFrameId]);

  async function enterFullscreen() {
    const target = controls.current?.closest('.board-app') ?? document.documentElement;
    fullscreenTarget.current = target;
    try {
      await target.requestFullscreen();
      // La présentation a pu se fermer pendant le passage en plein écran.
      if (!controls.current && document.fullscreenElement === target) await document.exitFullscreen();
    } catch (error) {
      fullscreenTarget.current = null;
      throw error;
    }
  }

  async function toggleFullscreen() {
    setFullscreenError(false);
    try {
      if (!document.fullscreenElement) return await enterFullscreen();
      await document.exitFullscreen();
      fullscreenTarget.current = null;
    } catch { if (controls.current) setFullscreenError(true); }
  }

  // Un participant quitte la présentation d’une autre personne ; la sienne se termine, pour tous ceux qui la suivent.
  const exit = !shared || shared.select ? { label: t('Terminer'), name: t('Terminer la présentation') }
    : { label: t('Quitter'), name: t('Quitter la présentation') };
  const fullscreenLabel = fullscreen ? t('Quitter le plein écran') : t('Plein écran');
  // Qui conduit garde devant lui la navigation et les outils d’animation ; qui suit, de quoi répondre. Le reste est derrière « … ».
  const leads = !shared || controlsShared;
  const foldable = !bar.hoverable;
  const toggleComments = () => { setNotesOpen(false); setOpenCommentsKey(commentsOpen ? undefined : commentsKey); };
  const laser = onLaser && { label: t('Pointeur laser'), icon: <Icon name="laser"/>, on: laserActive === true, disabled: veiled, run: onLaser };
  const celebrate = onCelebrate && { label: t('Célébrer'), icon: <Icon name="celebrate"/>, run: onCelebrate };
  const react = onReact && { label: t('Réagir'), icon: <Icon name="react"/>, run: onReact };
  const commands = ([
    narrow && laser,
    narrow && !timed && onTimer && { label: t('Minuteur'), icon: <Icon name="timer"/>, run: onTimer },
    narrow && celebrate,
    leads && react,
    narrow && plan && { label: t('Plan de présentation'), icon: <Icon name="plan"/>, run: plan.toggle },
    notable && { label: t('Notes du présentateur'), icon: <Icon name="notes"/>, on: !veiled && notesOpen, disabled: veiled,
      run: () => { setOpenCommentsKey(undefined); setNotesOpen(open => !open); } },
    quiz?.moderator && !veiled && { label: t('Quiz de la présentation'), icon: <Icon name="quiz"/>, run: () => {
      setNotesOpen(false);
      setOpenCommentsKey(undefined);
      setQuizAsked(true);
    } },
    comments?.onAvailabilityChange && !veiled && { label: t('Commentaires des participants'), icon: <Icon name="comments"/>, on: comments.available,
      run: () => comments.onAvailabilityChange?.(!comments.available) },
    leads && commentsKey !== undefined && { label: t('Commentaires de la zone'), icon: <Icon name="comments"/>, on: commentsOpen, run: toggleComments },
    onHandOff && { label: t('Passer la main'), icon: <Icon name="handoff"/>, run: onHandOff },
    onVeil && !veiled && { label: t('Mettre la projection en pause'), icon: <Icon name="veil"/>, run: () => onVeil(true) },
    onCanvas && { label: t('Ouvrir le canevas'), icon: <Icon name="canvas"/>, disabled: veiled, run: onCanvas },
    narrow && document.fullscreenEnabled && { label: fullscreenLabel, icon: <Icon name={fullscreen ? 'contract' : 'expand'}/>, run: () => void toggleFullscreen() },
    narrow && foldable && !folded && { label: t('Replier les commandes'), icon: <Icon name="fold"/>, run: () => setFolded(true) },
  ] satisfies (BarCommand | false | undefined)[]).filter(command => command !== false && command !== undefined);
  return (
    <div className="presentation" ref={controls} role="region" aria-label={t('Commandes de présentation')} tabIndex={-1}>
      <p className="presentation__announcement" role="status" aria-live="polite">
        {shared?.interrupted ? t('Présentation interrompue. Quittez-la pour revoir le tableau.') : veiled ? t('Projection en pause.') : active ? (titles
          ? t('Étape {number} sur {count} · {name}', { number: position + 1, count: frameCount, name: stepName(active, position) })
          : t('Zone {number} sur {count} · {name}', { number: position + 1, count: frameCount, name: stepName(active, position) })) : shared ? words.loading : t('Tableau entier')}
      </p>
      {!veiled && notesOpen && notable && <section ref={notesPanel} className="presentation__notes" aria-label={t('Notes du présentateur')} tabIndex={-1}
        onFocusCapture={event => { if (event.target instanceof HTMLElement) lastNotesFocus.current = event.target; }}>
        {renderNotes(active)}
      </section>}
      {commentsOpen && comments && <section ref={commentsPanel} className="presentation__comments"
        aria-label={t('Commentaires de la zone')} tabIndex={-1}
        onFocusCapture={event => { if (event.target instanceof HTMLElement) lastCommentsFocus.current = event.target; }}>
        {comments.render()}
      </section>}
      {quiz && quizKey && <div className="presentation__quiz" onFocusCapture={event => {
        if (event.target instanceof HTMLElement) lastQuizFocus.current = event.target;
      }}>
        <Suspense fallback={null}><PresentationQuiz key={quizKey} {...quiz} frames={frames} titles={titles}
          asked={quizAsked} onAsked={() => setQuizAsked(false)} onClose={quiz.moderator ? () => menuButton.current?.focus({ preventScroll: true }) : undefined}/></Suspense>
      </div>}
      <div className="presentation__dock" ref={dock}>
        <div className="presentation__instruction" aria-live="polite">{active && !veiled && renderInstruction?.(active)}</div>
        <div className="presentation__controls" data-folded={folded || undefined} data-resting={!bar.shown || undefined}>
          <button className="presentation__button" type="button" title={`${words.previous} (←)`} aria-label={words.previous} disabled={!canNavigate || !active || activeIndex === 0} onClick={() => chooseFrame(frames[activeIndex - 1].id)}><Icon name="previous"/></button>
          {active ? <span className="presentation__position" title={veiled ? undefined : stepName(active, position)}>
            <span className="presentation__count" aria-hidden="true">{position + 1} / {frameCount}</span>
            <select className="presentation__select" ref={selection} value={active.id} aria-label={words.shown} disabled={!canNavigate} onChange={event => chooseFrame(event.target.value)}>
              {frames.map((frame, index) => {
                const frameIndex = canNavigate ? index : position;
                return <option key={frame.id} value={frame.id}>{veiled ? numbered(frameIndex) : stepName(frame, frameIndex)}</option>;
              })}
            </select>
          </span> : <span className="presentation__empty">{shared ? words.none : t('Tableau entier')}</span>}
          <button className="presentation__button" type="button" title={`${words.next} (→)`} aria-label={words.next} disabled={!canNavigate || !active || activeIndex >= frames.length - 1} onClick={() => chooseFrame(frames[activeIndex + 1].id)}><Icon name="next"/></button>
          {follow && <button ref={followButton} className="presentation__button presentation__follow" type="button" aria-pressed={follow.active} disabled={Boolean(follow.unavailable)}
            title={follow.unavailable ?? (follow.active ? t('Ne plus faire suivre') : t('Proposer aux personnes présentes de vous suivre'))} onClick={follow.toggle}>{t('Faire suivre')}</button>}
          <span className="presentation__divider" aria-hidden="true"/>
          {!narrow && laser && <button className="presentation__button" type="button" title={t('Pointeur laser (maintenir H)')} aria-label={laser.label} aria-pressed={laser.on} disabled={laser.disabled} onClick={onLaser}>{laser.icon}</button>}
          {timer}
          {!narrow && celebrate && <button className="presentation__button" type="button" title={celebrate.label} aria-label={celebrate.label} onClick={onCelebrate}>{celebrate.icon}</button>}
          {!leads && react && <button className="presentation__button" type="button" title={react.label} aria-label={react.label} onClick={event => onReact?.(event.currentTarget)}>{react.icon}</button>}
          {!narrow && document.fullscreenEnabled && <button className="presentation__button" type="button" title={fullscreenLabel} aria-label={fullscreenLabel} onClick={() => void toggleFullscreen()}><Icon name={fullscreen ? 'contract' : 'expand'}/></button>}
          {!narrow && plan && <button className="presentation__button" type="button" title={t('Plan de présentation')} aria-label={t('Plan de présentation')} aria-expanded={plan.open} onClick={event => plan.toggle(event.currentTarget)}><Icon name="plan"/></button>}
          {!leads && commentsKey !== undefined && <button ref={commentsButton} className="presentation__button" type="button"
            title={t('Commentaires de la zone')} aria-label={t('Commentaires de la zone')} aria-expanded={commentsOpen} onClick={toggleComments}><Icon name="comments"/></button>}
          {onVeil && veiled && <button className="presentation__button" type="button" title={t('Révéler la projection')} aria-label={t('Révéler la projection')} aria-pressed="true" onClick={() => onVeil(false)}><Icon name="veil"/></button>}
          <BarMenu button={menuButton} commands={commands} host={narrow && !leads ? shared?.hostName : undefined} onOpen={setMenuOpen}/>
          {!leads && (!narrow || commands.length < 2) && shared?.hostName && <span className="presentation__host" title={shared.hostName}>{shared.hostName}</span>}
          {foldable && (folded || !narrow) && <button ref={foldButton} className="presentation__button presentation__fold" type="button" title={folded ? t('Déplier les commandes') : t('Replier les commandes')} aria-label={folded ? t('Déplier les commandes') : t('Replier les commandes')} aria-expanded={!folded} onClick={() => setFolded(value => !value)}><Icon name={folded ? 'unfold' : 'fold'}/></button>}
          <button className="presentation__button presentation__exit" type="button" aria-label={exit.name} title={t('{name} (Échap)', { name: exit.name })} onClick={onExit}>{exit.label}</button>
        </div>
      </div>
      {fullscreenError && <p className="presentation__error" role="status">{t('Le plein écran est indisponible.')}</p>}
    </div>
  );
}
