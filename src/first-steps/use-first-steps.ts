import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { readOpenings } from '../home/home-data';
import type { ApiRequest, BoardSummary } from '../model';
import { holdsBoardFocus } from '../typing/typed-keys';
import { followingStep, guideSeen, guideSteps, isNewcomer, markGuideSeen, readProgress, saveProgress, stepOfCreation, viewMoved,
  type GuideView, type StepId, type StepPlace } from './first-steps';

const praiseTime = 1500;
const viewSettleTime = 350;

type HistoryStep = { order: number; redo: readonly { kind: string; object?: { type: string } }[] };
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
export function useFirstSteps({ account, opening, board, request, ready, settled, busy, idle, panelOpen, compact, canIllustrate,
  history, sharing, view, focusSurface, notify }: {
  account: string;
  /** Le tableau tel que le serveur l’a donné, avant les gestes de cette visite. */
  opening: BoardSummary;
  board: BoardSummary;
  request: ApiRequest;
  /** Les outils de création sont utilisables. */
  ready: boolean;
  /** Le contenu est arrivé et la connexion est établie : le guide peut s’ouvrir de lui-même. */
  settled: boolean;
  /** Une fenêtre, un volet ou un temps d’animation occupe l’écran : le guide attend. */
  busy: boolean;
  /** Échap n’a rien d’autre à refermer. */
  idle: boolean;
  /** Le panneau d’un outil de création est ouvert. */
  panelOpen: boolean;
  compact: boolean;
  canIllustrate: boolean;
  history: readonly HistoryStep[];
  sharing: boolean;
  view: RefObject<GuideView>;
  focusSurface: () => void;
  notify: (message: string) => void;
}): { guide: FirstStepsGuide | undefined; start: (origin?: HTMLElement | null) => void } {
  const canName = board.role === 'owner';
  const steps = useMemo(() => guideSteps({ canName, canIllustrate }), [canIllustrate, canName]);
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

  const open = useCallback(() => {
    seenOrder.current = latestOrder.current;
    setGuide({ step: steps[0], done: [], praised: false });
  }, [steps]);
  const start = useCallback((from: HTMLElement | null = null) => {
    markGuideSeen(account);
    origin.current = from;
    takesFocus.current = true;
    open();
  }, [account, open]);

  const running = guide !== undefined;
  const mayOpen = ready && settled && !busy && !running;
  useEffect(() => {
    // Un navigateur piloté par un programme n’est pas une personne qui découvre Canevif.
    if (!mayOpen || navigator.webdriver || guideSeen(account)) return;
    const controller = new AbortController();
    void request<{ boards: BoardSummary[] }>('/boards', 'GET', undefined, controller.signal, { 'X-MonApp-Account': account }).then(({ boards }) => {
      if (controller.signal.aborted) return;
      const newcomer = isNewcomer({ board: opening, userId: account, opened: Object.keys(readOpenings(account)), boards });
      if (markGuideSeen(account) && newcomer) open();
    }).catch(() => { /* Sans la liste des tableaux, le guide attend la prochaine ouverture. */ });
    return () => controller.abort();
  }, [account, mayOpen, open, opening, request]);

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
    const created = stepOfCreation(latest.redo.flatMap(({ kind, object }) => kind === 'create' && object ? [object.type] : []));
    if (created) complete(created);
  }, [complete, latest, running]);

  useEffect(() => { if (running && sharing) complete('share'); }, [complete, running, sharing]);

  const watchesView = running && ready && !done?.includes('move');
  useEffect(() => {
    if (!watchesView) return;
    let from: GuideView | undefined;
    let timer = 0;
    const watch = (event: Event) => {
      if ((event.type === 'pointermove' && !(event as PointerEvent).buttons) || (event.type === 'keydown' && isTextEntry(event.target))) return;
      from ??= { ...view.current };
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (from && viewMoved(from, view.current)) complete('move');
        from = undefined;
      }, viewSettleTime);
    };
    const gestures = ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown'];
    for (const type of gestures) window.addEventListener(type, watch, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const type of gestures) window.removeEventListener(type, watch, { capture: true });
    };
  }, [complete, view, watchesView]);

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
  const next = useCallback(() => setGuide(current => {
    if (!current || current.step === 'end') return current;
    const passed = current.done.includes(current.step) ? current.done : [...current.done, current.step];
    return { step: followingStep(steps, current.step, passed), done: passed, praised: false };
  }), [steps]);
  const praised = Boolean(guide?.praised);
  useEffect(() => {
    if (!praised || !shown) return;
    const timer = window.setTimeout(next, praiseTime);
    return () => window.clearTimeout(timer);
  }, [next, praised, shown]);

  const close = useCallback((restoreFocus = false) => {
    const from = origin.current;
    origin.current = null;
    setGuide(undefined);
    saveProgress(account, undefined);
    if (restoreFocus) {
      if (from?.isConnected) from.focus({ preventScroll: true });
      else focusSurface();
    }
    if (step !== 'end') notify(compact ? 'Le guide reste dans « Plus de commandes », rubrique Aide.' : 'Le guide reste dans le menu Aide.');
  }, [account, compact, focusSurface, notify, step]);

  useEffect(() => {
    if (!shown || !idle) return;
    // Noté avant que le tableau ne traite la touche : l’Échap qui vide une sélection ne ferme pas aussi le guide.
    let expected: Event | undefined;
    const arrive = (event: KeyboardEvent) => { expected = event.key === 'Escape' ? event : undefined; };
    const leave = (event: KeyboardEvent) => {
      // Le tableau retient toujours Échap, même quand il n’avait rien à refermer.
      const handled = event.defaultPrevented && !holdsBoardFocus(event.target);
      if (event !== expected || handled || event.isComposing || isTextEntry(event.target)
        || (event.target instanceof Element && event.target.closest('dialog, [role="dialog"], [role="menu"]'))) return;
      close();
    };
    window.addEventListener('keydown', arrive, { capture: true });
    window.addEventListener('keydown', leave);
    return () => {
      window.removeEventListener('keydown', arrive, { capture: true });
      window.removeEventListener('keydown', leave);
    };
  }, [close, idle, shown]);

  const go = useCallback((to: StepId) => setGuide(current => current && { ...current, step: to, praised: false }), []);
  return { start, guide: guide && step && { shown, step, steps, done: guide.done, praised, go, next, close, takesFocus } };
}
