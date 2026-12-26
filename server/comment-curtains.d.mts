import type { BoardObject } from '../src/model';

type Side = { from: number; to: number };
type Point = { x: number; y: number };
export type CommentCurtain = { across: Side; down: Side };
export function commentCurtain(step: BoardObject): CommentCurtain;
export function underCurtain(curtain: CommentCurtain, point: Point): Point;
export function curtainHolds(curtain: CommentCurtain, point: Point): boolean;
export function curtainSurface(curtain: CommentCurtain): number;
