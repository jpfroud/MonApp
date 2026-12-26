export type BrushTool = 'pen' | 'marker' | 'highlight';

export interface BrushPreset {
  strokeWidth: number;
  color: string;
}

export type BrushPresets = Record<BrushTool, BrushPreset>;

export interface ResolvedBrushPreset {
  strokeWidth: number;
  color: string;
  opacity: number;
}

export const brushWidth = { min: 0.5, max: 32, step: 0.5 } as const;

export const defaultBrushPresets: BrushPresets = {
  pen: { strokeWidth: 2.5, color: '#33404b' },
  marker: { strokeWidth: 8, color: '#33404b' },
  highlight: { strokeWidth: 16, color: '#ffc21a' },
};

export function resolveBrushPreset(tool: BrushTool, { strokeWidth, color }: BrushPreset): ResolvedBrushPreset {
  return { strokeWidth, color, opacity: tool === 'highlight' ? 0.38 : 1 };
}

function normalizeBrushPreset(value: unknown, fallback: BrushPreset): BrushPreset {
  if (!value || typeof value !== 'object') return { ...fallback };
  const { strokeWidth, color } = value as { strokeWidth?: unknown; color?: unknown };
  if (typeof strokeWidth !== 'number' || !Number.isFinite(strokeWidth) || strokeWidth < brushWidth.min || strokeWidth > brushWidth.max
    || (color != null && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)))) return { ...fallback };
  return { strokeWidth: Math.round(strokeWidth / brushWidth.step) * brushWidth.step, color: typeof color === 'string' ? color.toLowerCase() : fallback.color };
}

function normalizedBrushPresets(value: unknown): BrushPresets {
  const stored = value && typeof value === 'object' ? value as Partial<Record<BrushTool, unknown>> : {};
  return {
    pen: normalizeBrushPreset(stored.pen, defaultBrushPresets.pen),
    marker: normalizeBrushPreset(stored.marker, defaultBrushPresets.marker),
    highlight: normalizeBrushPreset(stored.highlight, defaultBrushPresets.highlight),
  };
}

function brushStorageKey(userId: string) {
  return `canevif.brush-presets.v1:${userId}`;
}

export function readBrushPresets(userId: string): BrushPresets {
  try {
    const raw = window.localStorage.getItem(brushStorageKey(userId));
    return normalizedBrushPresets(raw === null ? null : JSON.parse(raw));
  } catch {
    return normalizedBrushPresets(null);
  }
}

/** Dernière pointe utilisée, gardée avec les réglages. */
export function readLastBrush(userId: string): BrushTool {
  try {
    const last = JSON.parse(window.localStorage.getItem(brushStorageKey(userId)) ?? 'null')?.last;
    return last === 'marker' || last === 'highlight' ? last : 'pen';
  } catch {
    return 'pen';
  }
}

export function saveBrushPresets(userId: string, presets: BrushPresets, last: BrushTool): void {
  try {
    window.localStorage.setItem(brushStorageKey(userId), JSON.stringify({ ...normalizedBrushPresets(presets), last }));
  } catch {
    // The board can still use the current session's brush settings.
  }
}
