import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ReactionsPicker } from '../BoardReactions';
import Popover from '../board-shell/Popover';
import { shownBox } from '../export-coverage';
import type { BoardObject, CameraCommand, ReactionKind } from '../model';
import type { CoveredView } from '../outline/covers';
import Presentation from '../Presentation';
import type { VisitorPresentation as Shown } from './presence-messages';

const hiddenStep = 'Étape masquée';
const nothing = () => {};

/** Suivre une présentation commune : la barre des membres, sans rien de ce qui la conduit. */
export default function VisitorPresentation({ presentation, scene, covered, timer, react, reactionError, moveCamera, dock, leave }: {
  presentation: Shown;
  scene: readonly BoardObject[];
  covered: CoveredView;
  timer: (idle: ReactNode, shown: (shown: boolean) => void) => ReactNode;
  react?: (kind: ReactionKind) => boolean;
  reactionError: string;
  moveCamera: (action: CameraCommand['action'], extra?: Partial<CameraCommand>) => void;
  dock: (element: HTMLDivElement | null) => void;
  leave: () => void;
}) {
  const [reacting, setReacting] = useState<HTMLButtonElement>();
  const { id, frameId, target, index, count, veiled = false, host } = presentation;
  const shownId = target ?? frameId;
  const step = useMemo((): BoardObject | undefined => {
    // Un lien en lecture ne reçoit pas l’identifiant d’une étape masquée : la vue reste où elle est.
    if (!shownId) return { id: `${id}-masquee`, type: 'frame', x: 0, y: 0, w: 0, h: 0, text: hiddenStep };
    const object = scene.find(item => item.id === shownId);
    return object && covered.hidden.has(object.id) ? { ...object, text: hiddenStep } : object;
  }, [covered, id, scene, shownId]);
  const focus = useCallback((object: BoardObject) => {
    // La place de la barre se mesure d’abord : l’étape se cadre au-dessus.
    if (shownId) window.requestAnimationFrame(() => moveCamera('focus', { bounds: shownBox(object, new Map(scene.map(item => [item.id, item]))) }));
  }, [moveCamera, scene, shownId]);
  return <>
    <Presentation frames={step ? [step] : []} currentId={step?.id ?? ''} onCurrent={nothing} renderTimer={timer} busy={Boolean(reacting)}
      onCelebrate={react && (() => void react('celebrate'))} onReact={react && (origin => setReacting(current => current ? undefined : origin))}
      onDock={dock} onFocus={focus} onWhole={nothing} onExit={leave} onEscape={leave}
      shared={{ frameId: step?.id ?? '', index, count, hostName: host?.name, veiled }}/>
    {reacting && react && <Popover anchor={reacting} label="Réagir" className="reaction-popover" close={restoreFocus => {
      if (restoreFocus) reacting.focus({ preventScroll: true });
      setReacting(undefined);
    }}>
      <ReactionsPicker onSend={react} close={() => { reacting.focus({ preventScroll: true }); setReacting(undefined); }}/>
      {reactionError && <p className="form-error" role="alert">{reactionError}</p>}
    </Popover>}
  </>;
}
