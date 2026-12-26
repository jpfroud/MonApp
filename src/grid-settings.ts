import type { Point } from './model';

export type GridStyle = 'dots' | 'lines' | 'none';

export interface GridPreferences {
  style: GridStyle;
  snap: boolean;
  align: boolean;
}

export const defaultGridPreferences: Readonly<GridPreferences> = Object.freeze({ style: 'dots', snap: false, align: true });

const baseSpacing = 24;
const minimumScreenSpacing = 19;

function normalizePreferences(value: unknown): GridPreferences {
  if (value && typeof value === 'object') {
    const { style, snap, align } = value as { style?: unknown; snap?: unknown; align?: unknown };
    if ((style === 'dots' || style === 'lines' || style === 'none') && typeof snap === 'boolean') return { style, snap, align: align !== false };
  }
  return { ...defaultGridPreferences };
}

function storageKey(userId: string, version = 2) {
  return `canevif.grid-preferences.v${version}:${userId}`;
}

/** La version 1 disait « sans repères » dès qu’un autre réglage de grille changeait : seul le reste de ce choix est repris. */
function earlierPreferences(userId: string): GridPreferences {
  const raw = window.localStorage.getItem(storageKey(userId, 1));
  return { ...normalizePreferences(raw === null ? null : JSON.parse(raw)), align: true };
}

export function readGridPreferences(userId: string): GridPreferences {
  if (!userId) return { ...defaultGridPreferences };
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    return raw === null ? earlierPreferences(userId) : normalizePreferences(JSON.parse(raw));
  } catch {
    return { ...defaultGridPreferences };
  }
}

export function saveGridPreferences(userId: string, prefs: GridPreferences): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(normalizePreferences(prefs)));
  } catch {
    // The board can still use preferences for the current session.
  }
}

export function visibleGridSpacing(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return baseSpacing;
  let spacing = baseSpacing;
  while (spacing * zoom < minimumScreenSpacing) spacing *= 2;
  return Number.isFinite(spacing) ? spacing : baseSpacing;
}

function finitePoint(point: Point) {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function snapGridCoordinate(value: number, spacing: number) {
  const snapped = Math.round(value / spacing) * spacing;
  return Number.isFinite(snapped) ? snapped || 0 : value;
}

export function snapGridPoint(point: Point, spacing: number): Point {
  if (!Number.isFinite(spacing) || spacing <= 0 || !finitePoint(point)) return point;
  return { x: snapGridCoordinate(point.x, spacing), y: snapGridCoordinate(point.y, spacing) };
}

export function snapGridMove(point: Point, start: Point, objectOrigin: Point, spacing: number): Point {
  const origin = { x: objectOrigin.x + (point.x - start.x), y: objectOrigin.y + (point.y - start.y) };
  const snapped = snapGridPoint(origin, spacing);
  const adjusted = { x: point.x + (snapped.x - origin.x), y: point.y + (snapped.y - origin.y) };
  return finitePoint(adjusted) ? adjusted : point;
}
