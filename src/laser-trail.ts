import type { LaserReveal } from './live-playback/laser';
import type { Point } from './model';

export const laserPointLimit = 24;
export const laserBatchInterval = 50;
export const laserTrailLifetime = 900;
const visibleFragmentLimit = 600;

export interface LaserTrail {
  id: string;
  userId: string;
  color: string;
  points: Point[];
  /** Heure du geste, dite par un serveur récent. */
  at?: number;
  /** Avancée du tracé d’une autre personne. */
  reveal?: LaserReveal;
}

export interface VisibleLaserTrail extends LaserTrail {
  expiresAt: number;
}

export interface LaserOverlay {
  trails: VisibleLaserTrail[];
  repaint?: () => void;
}

export function pruneLaserTrails(current: VisibleLaserTrail[], now: number): VisibleLaserTrail[] {
  if (current.every(trail => trail.expiresAt > now)) return current;
  return current.filter(trail => trail.expiresAt > now);
}

export function updateLaserTrails(current: VisibleLaserTrail[], batch: readonly LaserTrail[], now: number): VisibleLaserTrail[] {
  const visible = pruneLaserTrails(current, now);
  if (!batch.length) return visible;
  const incoming = batch.slice(-visibleFragmentLimit);
  const retained = Math.min(visible.length, visibleFragmentLimit - incoming.length);
  return [
    ...visible.slice(visible.length - retained),
    ...incoming.map(trail => ({ ...trail, expiresAt: now + laserTrailLifetime })),
  ];
}

export function clearLaserTrails(current: VisibleLaserTrail[], ids: readonly string[]): VisibleLaserTrail[] {
  if (!ids.length || !current.length) return current;
  const cleared = new Set(ids);
  if (!current.some(trail => cleared.has(trail.id))) return current;
  return current.filter(trail => !cleared.has(trail.id));
}

export function laserTrailOpacity(trail: VisibleLaserTrail, now: number): number {
  return Math.max(0, Math.min(1, (trail.expiresAt - now) / laserTrailLifetime));
}
