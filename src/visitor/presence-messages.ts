import type { BoardView } from '../model';
import type { VisitorAnimal } from './identity';

/** Une personne présente, telle qu’un visiteur la voit : un nom affiché, une couleur, un animal si elle vient sans compte. */
export interface VisitorPerson { id: string; name: string; color: string; animal?: VisitorAnimal }

export type VisitorPresenceMessage =
  | { type: 'visitor-self'; id: string; color: string }
  | { type: 'visitor-people'; total: number; people: VisitorPerson[] }
  | { type: 'visitor-cursors'; cursors: [id: string, x: number, y: number][] }
  | { type: 'visitor-followers'; count: number; people: VisitorPerson[] }
  | { type: 'visitor-follow-view'; id: string; view: BoardView }
  | { type: 'visitor-follow-ended'; id: string; reason: 'left' | 'released' | 'cycle' | 'paused' }
  | { type: 'visitor-follow-hold'; id: string; active: boolean }
  | { type: 'visitor-focus-request'; id: string; name: string; mode: 'ask' | 'gather' };
