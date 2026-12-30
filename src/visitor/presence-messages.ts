import type { MotionFrame } from '../motions/object-motions';
import type { TypingPreview } from '../typing/typing-previews';
import type { BoardView, Point, LiveReactionKind, WorkshopTimerState } from '../model';
import type { CursorMove } from '../live-playback/cursors';
import type { VisitorAnimal } from './identity';

/** Une personne présente, telle qu’un visiteur la voit : un nom affiché, une couleur, un animal si elle vient sans compte. */
export interface VisitorPerson { id: string; name: string; color: string; animal?: VisitorAnimal }

/** Étape présentée à la salle. Un lien en lecture n’apprend ni qui présente, ni quel objet se trouve sous une étape masquée. */
export interface VisitorPresentation {
  id: string;
  step: number;
  index: number;
  count: number;
  frameId?: string;
  /** Objet montré depuis le plan, plutôt que la zone. */
  target?: string;
  covered?: true;
  /** Suit les étapes du plan plutôt que les zones. */
  plan?: true;
  veiled?: boolean;
  lifts?: number;
  /** Sur cette page seulement (workshopReturn.ts). */
  interrupted?: true;
  held?: true;
  host?: { id: string | null; name: string };
}

type VisitorTyping = { type: 'visitor-typing'; person: string | null } & Omit<TypingPreview, 'userId'>;

export type VisitorPresenceMessage =
  | { type: 'visitor-self'; id: string; color: string; /** Ce serveur accepte la taille de l’écran avec la vue. */ viewSize?: true; reactionBursts?: true; typing?: 1; /** Il montre aussi ce que tape un visiteur. */ typingWrites?: 1; motions?: 1 | /** Et l’objet lâché qui garde sa place. */ 2; /** Il donne l’heure des gestes et accepte celle de cette page. */ paths?: 1 }
  | VisitorTyping
  | { type: 'visitor-typing-batch'; previews: VisitorTyping[] }
  | { type: 'visitor-typing-end'; ids: string[]; /** État du tableau à peindre avant d’effacer. */ revision?: number }
  | { type: 'visitor-typing-rule'; epoch: string | null; private: boolean }
  | ({ type: 'visitor-motions'; revision?: number } & MotionFrame)
  | { type: 'visitor-people'; total: number; people: VisitorPerson[] }
  | { type: 'visitor-cursors'; cursors: [id: string, x: number, y: number][]; at?: number }
  | { type: 'visitor-cursor-paths'; at: number; moves: CursorMove[] }
  | { type: 'visitor-followers'; count: number; people: VisitorPerson[] }
  | { type: 'visitor-follow-view'; id: string; view: BoardView; at?: number }
  | { type: 'visitor-follow-ended'; id: string; reason: 'left' | 'released' | 'cycle' | 'paused' }
  | { type: 'visitor-follow-hold'; id: string; active: boolean }
  | { type: 'visitor-focus-request'; id: string; name: string; mode: 'ask' | 'gather' }
  | { type: 'visitor-timer'; timer: WorkshopTimerState | null }
  | { type: 'visitor-voting'; startedBy?: string }
  | { type: 'visitor-presentation'; presentation: VisitorPresentation | null; ended?: string }
  | { type: 'visitor-reactions'; reactions: { id: string; person: string | null; name: string; kind: LiveReactionKind; count?: number }[] }
  | { type: 'visitor-reaction-policy'; muted: boolean }
  | { type: 'visitor-laser'; trails: { id: string; person: string | null; color: string; points: Point[]; at?: number }[] }
  | { type: 'visitor-laser-clear'; ids: string[] };
