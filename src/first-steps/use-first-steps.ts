import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { readOpenings } from '../home/home-data';
import type { ApiRequest, BoardSummary } from '../model';
import { holdsBoardFocus } from '../typing/typed-keys';
import { followingStep, guideRecord, guideSteps, isNewcomer, readProgress, recordGuide, saveProgress, stepOfCreation,
  type GuideView, type StepId, type StepPlace } from './first-steps';
import { watchView } from './watch-view';
import { t } from '../i18n/text.ts';

const praiseTime = 1500;
/** Un clic sur « Suivant » parti au moment où l’étape changeait seule ne saute pas la nouvelle. */
const settlingTime = 500;

type HistoryStep = { order: number; redo: readonly { kind: string; object?: { type: string } }[]; gridArea?: { noteChange?: { kind: string } } };
type Guide = { step: StepPlace; done: StepId[]; /** L’étape en cours vient d’être accomplie. */ praised: boolean };

export type FirstStepsGuide = {
  shown: boolean;
  step: StepPlace;
  steps: readonly StepId[];
  done: readonly StepId[];
  praised: boolean;
  go: (step: StepId) => void;
  next: () => void;
  close: (restoreFocus?: boolean) => void;
  focusBoard: () => void;
  /** Vrai une seule fois, quand la personne vient d’ouvrir le guide elle-même. */
  takesFocus: RefObject<boolean>;
};

/** Le champ qui attend une première touche sur l’objet sélectionné vaut le tableau : personne n’y écrit encore. */
const isTextEntry = (target: EventTarget | null): target is HTMLElement => !holdsBoardFocus(target) && target instanceof HTMLElement
  && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName));

/**
 * Guide de démarrage. Il s’ouvre seul une fois, sur le premier tableau modifiable d’une personne qui découvre
 * Canevif ; ensuite il ne revient que depuis l’Aide. Une étape se valide par le geste, observé sans l’intercepter.
 */
export function useFirstSteps({ account, opening, revisited, board, request, ready, settled, timed, busy, idle, panelOpen, compact, canNote, canIllustrate,
  history, sharing, view, focusBoard, closePanel, notify }: {
  account: string;
  /** Le tableau tel que le serveur l’a donné, avant les gestes de cette visite. */
  opening: BoardSummary;
  /** Ce navigateur avait déjà ouvert ce tableau avec ce compte. */
  revisited: boolean;
  board: BoardSummary;
  request: ApiRequest;
  /** Les outils de création sont utilisables. */
  ready: boolean;
  /** Le contenu est arrivé et la connexion est établie : le guide peut s’ouvrir de lui-même. */
  settled: boolean;
  /** Un minuteur est affiché : le groupe travaille, le guide ne s’ouvre pas de lui-même. */
  timed: boolean;
  /** Une fenêtre, un volet ou un temps d’animation occupe l’écran : le guide attend. */
  busy: boolean;
  /** Échap n’a rien d’autre à refermer. */
  idle: boolean;
  /** Le panneau d’un outil de création est ouvert. */
  panelOpen: boolean;
  compact: boolean;
  canNote: boolean;
  canIllustrate: boolean;
  history: readonly HistoryStep[];
  sharing: boolean;
  view: RefObject<GuideView>;
  focusBoard: () => void;
  closePanel: () => void;
  notify: (message: string) => void;
}): { guide: FirstStepsGuide | undefined; start: (origin?: HTMLElement | null) => void; /** Le guide n’a pas pu être chargé. */ giveUp: () => void } {
  const canName = board.role === 'owner';
  const canEdit = canName || board.role === 'editor';
  const steps = useMemo(() => guideSteps({ canName, canNote, canIllustrate }), [canIllustrate, canName, canNote]);
  const [guide, setGuide] = useState<Guide | undefined>(() => {
    const kept = readProgress(account, opening.id);
    if (!kept) return undefined;
    const { step, done } = kept;
    return { step: done.includes(step) ? followingStep(steps, step, done) : step, done, praised: false };
  });
  const latest = history.at(-1);
  const latestOrder = useRef(0);
  latestOrder.current = latest?.order ?? 0;
  /** Ce qui a été créé avant l’ouverture du guide ne valide rien. */
  const seenOrder = useRef(0);
  const origin = useRef<HTMLElement | null>(null);
  const takesFocus = useRef(false);
  const changedAlone = useRef(-Infinity);

  const open = useCallback(() => {
    recordGuide(account, 'seen');
    seenOrder.current = latestOrder.current;
    setGuide({ step: steps[0], done: [], praised: false });
  }, [account, steps]);
  const start = useCallback((from: HTMLElement | null = null) => {
    origin.current = from;
    takesFocus.current = true;
    open();
  }, [open]);

  const running = guide !== undefined;
  // Décidé une fois, dès la première ouverture, puis montré au premier moment calme, même lors d’une autre visite.
  // Un navigateur piloté par un programme n’est pas une personne qui découvre Canevif.
  const [due, setDue] = useState(() => !navigator.webdriver && guideRecord(account) === 'due');
  const deciding = settled && canEdit && !running && !due;
  useEffect(() => {
    if (!deciding || navigator.webdriver || guideRecord(account)) return;
    const controller = new AbortController();
    void request<{ boards: BoardSummary[] }>('/boards', 'GET', undefined, controller.signal, { 'X-Canevif-Account': account }).then(({ boards }) => {
      if (controller.signal.aborted || guideRecord(account)) return;
      const newcomer = isNewcomer({ board: opening, userId: account, opened: Object.keys(readOpenings(account)), revisited, boards });
      recordGuide(account, newcomer ? 'due' : 'seen');
      setDue(newcomer);
    }).catch(() => { /* Sans la liste des tableaux, le guide attend la prochaine ouverture. */ });
    return () => controller.abort();
  }, [account, deciding, opening, request, revisited]);
  const mayOpen = due && ready && settled && !timed && !busy && !running;
  useEffect(() => {
    if (!mayOpen) return;
    setDue(false);
    // Un autre onglet a pu l’ouvrir entre-temps.
    if (guideRecord(account) === 'due') open();
  }, [account, mayOpen, open]);

  const step = guide && (guide.step === 'end' || steps.includes(guide.step) ? guide.step : followingStep(steps, guide.step, guide.done));
  const done = guide?.done;
  useEffect(() => { if (step && done) saveProgress(account, { board: opening.id, step, done }); }, [account, done, opening.id, step]);

  const complete = useCallback((id: StepId) => setGuide(current => !current || current.done.includes(id) ? current
    : { ...current, done: [...current.done, id], praised: current.praised || current.step === id }), []);

  const boardName = useRef(board.name);
  useEffect(() => {
    if (boardName.current === board.name) return;
    boardName.current = board.name;
    complete('name');
  }, [board.name, complete]);

  useEffect(() => {
    if (!running || !latest || latest.order <= seenOrder.current) return;
    seenOrder.current = latest.order;
    // Une note posée dans une zone en grille est enregistrée avec la zone, à part des autres créations.
    const created = latest.gridArea?.noteChange?.kind === 'create' ? 'note'
      : stepOfCreation(latest.redo.flatMap(({ kind, object }) => kind === 'create' && object ? [object.type] : []));
    if (created) complete(created);
  }, [complete, latest, running]);

  useEffect(() => { if (running && sharing) complete('share'); }, [complete, running, sharing]);

  const watchesView = running && ready && !done?.includes('move');
  useEffect(() => watchesView ? watchView(view, () => complete('move')) : undefined, [complete, view, watchesView]);

  // Pendant qu’on écrit sur le tableau, surtout avec un clavier à l’écran, rien ne vient par-dessus.
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (!running) return;
    const check = () => {
      const field = document.activeElement;
      setWriting(isTextEntry(field) && field.closest('.canvas-area') !== null);
    };
    check();
    // La première lettre tapée sur un objet sélectionné ouvre la saisie sans déplacer le curseur.
    const changes = ['focusin', 'focusout', 'input'];
    for (const type of changes) document.addEventListener(type, check);
    return () => { for (const type of changes) document.removeEventListener(type, check); };
  }, [running]);

  // Le panneau d’un outil garde sa place : la bulle se range à côté pendant l’étape qui l’utilise, et s’efface sinon.
  const shown = running && ready && !busy && !writing && !(panelOpen && (compact || (step !== 'note' && step !== 'shape')));
  const advance = useCallback(() => setGuide(current => {
    if (!current || current.step === 'end') return current;
    const passed = current.done.includes(current.step) ? current.done : [...current.done, current.step];
    return { step: followingStep(steps, current.step, passed), done: passed, praised: false };
  }), [steps]);
  const praised = Boolean(guide?.praised);
  useEffect(() => {
    if (!praised || !shown) return;
    const timer = window.setTimeout(() => {
      changedAlone.current = performance.now();
      advance();
    }, praiseTime);
    return () => window.clearTimeout(timer);
  }, [advance, praised, shown]);
  const next = useCallback(() => {
    if (performance.now() - changedAlone.current < settlingTime) return;
    closePanel();
    advance();
  }, [advance, closePanel]);
  const go = useCallback((to: StepId) => {
    closePanel();
    setGuide(current => current && { ...current, step: to, praised: false });
  }, [closePanel]);

  const close = useCallback((restoreFocus = false) => {
    const from = origin.current;
    origin.current = null;
    setGuide(undefined);
    saveProgress(account, undefined);
    if (restoreFocus) {
      if (from?.isConnected) from.focus({ preventScroll: true });
      else focusBoard();
    }
    if (step !== 'end') notify(compact ? t('Le guide reste dans « Plus de commandes », rubrique Aide.') : t('Le guide reste dans le menu Aide.'));
  }, [account, compact, focusBoard, notify, step]);
  const giveUp = useCallback(() => {
    setGuide(undefined);
    saveProgress(account, undefined);
    notify(t('Le guide de démarrage n’a pas pu être chargé. Vérifiez la connexion, puis rouvrez-le depuis l’Aide.'));
  }, [account, notify]);

  useEffect(() => {
    if (!shown || !idle) return;
    // Noté avant que le tableau ne traite la touche : l’Échap qui vide une sélection ou arrête un geste ne ferme pas aussi le guide.
    let expected: Event | undefined;
    const pressed = new Set<number>();
    const press = (event: PointerEvent) => {
      if (event.type === 'pointerdown') pressed.add(event.pointerId);
      else pressed.delete(event.pointerId);
    };
    const arrive = (event: KeyboardEvent) => { expected = event.key === 'Escape' && !pressed.size ? event : undefined; };
    const leave = (event: KeyboardEvent) => {
      // Le tableau retient toujours Échap, même quand il n’avait rien à refermer.
      const handled = event.defaultPrevented && !holdsBoardFocus(event.target);
      if (event !== expected || handled || event.isComposing || isTextEntry(event.target)
        || (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="menu"]'))) return;
      close();
    };
    const presses = ['pointerdown', 'pointerup', 'pointercancel'] as const;
    for (const type of presses) window.addEventListener(type, press, { capture: true });
    window.addEventListener('keydown', arrive, { capture: true });
    window.addEventListener('keydown', leave);
    return () => {
      for (const type of presses) window.removeEventListener(type, press, { capture: true });
      window.removeEventListener('keydown', arrive, { capture: true });
      window.removeEventListener('keydown', leave);
    };
  }, [close, idle, shown]);

  return { start, giveUp, guide: guide && step && { shown, step, steps, done: guide.done, praised, go, next, close, focusBoard, takesFocus } };
}
