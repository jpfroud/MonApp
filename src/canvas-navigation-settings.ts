import type { WheelDevice } from './wheel-device';

export type CanvasWheelMode = 'auto' | WheelDevice;

function wheelModeKey(userId: string): string {
  return `canevif.canvas-wheel-mode.v1:${userId}`;
}

export function readCanvasWheelMode(userId: string): CanvasWheelMode {
  try {
    const mode = window.localStorage.getItem(wheelModeKey(userId));
    return mode === 'mouse' || mode === 'trackpad' ? mode : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveCanvasWheelMode(userId: string, mode: CanvasWheelMode): void {
  try {
    window.localStorage.setItem(wheelModeKey(userId), mode);
  } catch {
    // The preference remains usable for the current board session.
  }
}

function dragPansKey(userId: string) {
  return `canevif.canvas-drag-pans.v1:${userId}`;
}

/** `v2` : sous `v1`, toute la ligne du panneau éteignait ce réglage sans le dire. Chacun repart allumé. */
function connectionPointsKey(userId: string) {
  return `canevif.canvas-connection-points.v2:${userId}`;
}

/** Points de connexion autour de l'objet sélectionné, présents tant qu'ils ne sont pas désactivés. */
export function readConnectionPoints(userId: string): boolean {
  try {
    return window.localStorage.getItem(connectionPointsKey(userId)) !== 'false';
  } catch {
    return true;
  }
}

export function saveConnectionPoints(userId: string, enabled: boolean): void {
  try {
    window.localStorage.setItem(connectionPointsKey(userId), String(enabled));
  } catch {
    // The preference remains usable for the current board session.
  }
}

/** Glisser sur le fond déplace la vue au lieu de tracer un cadre de sélection. */
export function readCanvasDragPans(userId: string): boolean {
  try {
    return window.localStorage.getItem(dragPansKey(userId)) === 'true';
  } catch {
    return false;
  }
}

export function saveCanvasDragPans(userId: string, enabled: boolean): void {
  try {
    window.localStorage.setItem(dragPansKey(userId), String(enabled));
  } catch {
    // The preference remains usable for the current board session.
  }
}
