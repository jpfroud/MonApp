import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';

type Selection = { start: number; end: number };
export type DraftState = { value: string; format: BoardLabelTextFormat | null; selection?: Selection };

const pause = 1000;
const limit = 200;
const alike = (left: BoardLabelTextFormat | null, right: BoardLabelTextFormat | null) =>
  left === right || JSON.stringify(left) === JSON.stringify(right);

/**
 * Ce que « Annuler » reprend dans un champ mis en forme. Le navigateur n’en sait rien : son propre historique ne connaît que le texte,
 * et ne se retrouve plus dès que la page y a écrit. Des lettres qui se suivent font une seule étape, une pause en commence une autre.
 */
export function createDraftHistory(now: () => number = () => performance.now()) {
  let field: unknown;
  let current: DraftState | undefined;
  let past: DraftState[] = [];
  let future: DraftState[] = [];
  let run: { step: number; caret: number; at: number } | undefined;

  function move(from: DraftState[], to: DraftState[]) {
    const state = from.pop();
    if (!state || !current) return undefined;
    to.push(current);
    current = state;
    run = undefined;
    return { ...state, selection: state.selection ?? { start: state.value.length, end: state.value.length } };
  }

  return {
    /** Suit le brouillon ouvert. `opened` change à chaque ouverture de champ et repart de zéro. */
    follow(opened: unknown, state: DraftState) {
      if (field !== opened) {
        field = opened;
        current = state;
        past = [];
        future = [];
        run = undefined;
        return;
      }
      if (!current) return;
      if (current.value === state.value && alike(current.format, state.format)) {
        if (state.selection) {
          if (run && state.selection.start !== run.caret) run = undefined;
          current = { ...current, selection: state.selection };
        }
        return;
      }
      const step = state.value.length - current.value.length;
      const caret = state.selection?.start ?? state.value.length;
      const at = now();
      const letter = Math.abs(step) === 1;
      if (!(letter && run && run.step === step && at - run.at < pause && Math.abs(caret - run.caret) <= 1)) {
        past.push(current);
        // L’état d’ouverture reste la première étape : la plus ancienne après lui s’efface.
        if (past.length > limit) past.splice(1, 1);
      }
      run = letter ? { step, caret, at } : undefined;
      future = [];
      current = state;
    },
    undo: () => move(past, future),
    redo: () => move(future, past),
  };
}
