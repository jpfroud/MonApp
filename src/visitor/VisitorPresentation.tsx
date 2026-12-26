import { useCallback, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ReactionsPicker } from '../BoardReactions';
import Popover from '../board-shell/Popover';
import { shownBox } from '../export-coverage';
import type { BoardObject, CameraCommand, LiveReactionKind } from '../model';
import type { CoveredView } from '../outline/covers';
import { hiddenStepLabel, stepLabel } from '../outline/step-label';
import Presentation from '../Presentation';
import type { VisitorPresentation as Shown } from './presence-messages';
import { t } from '../i18n/text.ts';

const nothing = () => {};

type Reacting = { react?: (kind: LiveReactionKind) => boolean; reactionError: string };

/** « Réagir » et les confettis de la barre, avec la palette qu’ouvre le premier. */
function usePresentationReactions({ react, reactionError }: Reacting) {
  const [origin, setOrigin] = useState<HTMLButtonElement>();
  return {
    commands: { busy: Boolean(origin), onCelebrate: react && (() => void react('confetti')),
      onReact: react && ((button: HTMLButtonElement) => setOrigin(current => current ? undefined : button)) },
    palette: origin && react && <Popover anchor={origin} label={t('Réagir')} className="reaction-popover" close={restoreFocus => {
      if (restoreFocus) origin.focus({ preventScroll: true });
      setOrigin(undefined);
    }}>
      <ReactionsPicker onSend={react}/>
      {reactionError && <p className="form-error" role="alert">{reactionError}</p>}
    </Popover>,
  };
}

type Timer = (idle: ReactNode, shown: (shown: boolean) => void) => ReactNode;
type MoveCamera = (action: CameraCommand['action'], extra?: Partial<CameraCommand>) => void;

const bringStep = (moveCamera: MoveCamera, scene: readonly BoardObject[], object: BoardObject) =>
  // La place de la barre se mesure d’abord : l’étape se cadre au-dessus.
  window.requestAnimationFrame(() => moveCamera('focus', { bounds: shownBox(object, new Map(scene.map(item => [item.id, item]))) }));

/** Présenter pour soi : la même barre, qui avance et recule sans déplacer la vue de personne. */
export function VisitorOwnPresentation({ frames, titles, currentId, choose, scene, timer, moveCamera, dock, leave, ...reactions }: Reacting & {
  frames: BoardObject[];
  titles?: ReadonlyMap<string, string>;
  currentId: string;
  choose: Dispatch<SetStateAction<string>>;
  scene: readonly BoardObject[];
  timer: Timer;
  moveCamera: MoveCamera;
  dock: (element: HTMLDivElement | null) => void;
  leave: () => void;
}) {
  const { commands, palette } = usePresentationReactions(reactions);
  return <>
    <Presentation frames={frames} titles={titles} currentId={currentId} onCurrent={choose} renderTimer={timer} startFullscreen {...commands}
      onDock={dock} onFocus={object => bringStep(moveCamera, scene, object)} onWhole={() => moveCamera('fit')} onExit={leave} onEscape={leave}/>
    {palette}
  </>;
}

/** Suivre une présentation commune : la barre des membres, sans rien de ce qui la conduit. */
export default function VisitorPresentation({ presentation, scene, covered, timer, moveCamera, dock, leave, ...reactions }: Reacting & {
  presentation: Shown;
  scene: readonly BoardObject[];
  covered: CoveredView;
  timer: Timer;
  moveCamera: MoveCamera;
  dock: (element: HTMLDivElement | null) => void;
  leave: () => void;
}) {
  const { commands, palette } = usePresentationReactions(reactions);
  const { id, frameId, target, index, count, veiled = false, interrupted, host, plan } = presentation;
  const shownId = target ?? frameId;
  const step = useMemo((): BoardObject | undefined => {
    // Un lien en lecture ne reçoit pas l’identifiant d’une étape masquée : la vue reste où elle est.
    if (!shownId) return { id: `${id}-masquee`, type: 'frame', x: 0, y: 0, w: 0, h: 0, text: hiddenStepLabel };
    const object = scene.find(item => item.id === shownId);
    return object && covered.hidden.has(object.id) ? { ...object, text: hiddenStepLabel } : object;
  }, [covered, id, scene, shownId]);
  const titles = plan && new Map(step ? [[step.id, stepLabel({ note: step }, covered.hidden.has(step.id))]] : []);
  const focus = useCallback((object: BoardObject) => {
    if (shownId) bringStep(moveCamera, scene, object);
  }, [moveCamera, scene, shownId]);
  return <>
    <Presentation frames={step ? [step] : []} titles={titles} currentId={step?.id ?? ''} onCurrent={nothing} renderTimer={timer} {...commands}
      onDock={dock} onFocus={focus} onWhole={nothing} onExit={leave} onEscape={leave}
      shared={{ frameId: step?.id ?? '', index, count, hostName: host?.name, veiled, interrupted }}/>
    {palette}
  </>;
}
