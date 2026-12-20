export type CanvasWheelMode = 'mouse' | 'trackpad';
export type CanvasDockPlacement = 'bottom' | 'left';
export type CanvasStartupPanel = 'outline' | 'closed';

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

function dockPlacementKey(userId: string) {
  return `monapp.canvas-dock-placement.v1:${userId}`;
}

export function readCanvasDockPlacement(userId: string): CanvasDockPlacement {
  try {
    return window.localStorage.getItem(dockPlacementKey(userId)) === 'left' ? 'left' : 'bottom';
  } catch {
    return 'bottom';
  }
}

export function saveCanvasDockPlacement(userId: string, placement: CanvasDockPlacement): void {
  try {
    window.localStorage.setItem(dockPlacementKey(userId), placement);
  } catch {
    // The preference remains usable for the current board session.
  }
}

function startupPanelKey(userId: string) {
  return `monapp.canvas-startup-panel.v1:${userId}`;
}

export function readCanvasStartupPanel(userId: string): CanvasStartupPanel {
  try {
    return window.localStorage.getItem(startupPanelKey(userId)) === 'closed' ? 'closed' : 'outline';
  } catch {
    return 'outline';
  }
}

export function saveCanvasStartupPanel(userId: string, panel: CanvasStartupPanel): void {
  try {
    window.localStorage.setItem(startupPanelKey(userId), panel);
  } catch {
    // The preference remains usable for the current board session.
  }
}
