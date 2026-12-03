export type CanvasWheelMode = 'mouse' | 'trackpad';

function wheelModeKey(userId: string): string {
  return `monapp.canvas-wheel-mode.v1:${userId}`;
}

export function readCanvasWheelMode(userId: string): CanvasWheelMode {
  try {
    return window.localStorage.getItem(wheelModeKey(userId)) === 'trackpad' ? 'trackpad' : 'mouse';
  } catch {
    return 'mouse';
  }
}

export function saveCanvasWheelMode(userId: string, mode: CanvasWheelMode): void {
  try {
    window.localStorage.setItem(wheelModeKey(userId), mode);
  } catch {
    // The preference remains usable for the current board session.
  }
}
