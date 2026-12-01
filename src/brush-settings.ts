export type BrushTool = 'pen' | 'highlight';

export interface BrushPreset {
  strokeWidth: number;
  color: string | null;
}

export type BrushPresets = Record<BrushTool, BrushPreset>;

export interface ResolvedBrushPreset {
  strokeWidth: number;
  color: string;
  opacity: number;
}

export const brushWidth = { min: 0.5, max: 32, step: 0.5 } as const;

export const defaultBrushPresets: BrushPresets = {
  pen: { strokeWidth: 2.5, color: null },
  highlight: { strokeWidth: 16, color: null },
};

export function resolveBrushPreset(tool: BrushTool, preset: BrushPreset, paletteColor: string): ResolvedBrushPreset {
  return { strokeWidth: preset.strokeWidth, color: preset.color ?? paletteColor, opacity: tool === 'highlight' ? 0.38 : 1 };
}

function normalizeBrushPreset(value: unknown, fallback: BrushPreset): BrushPreset {
  if (!value || typeof value !== 'object') return { ...fallback };
  const { strokeWidth, color } = value as { strokeWidth?: unknown; color?: unknown };
  if (typeof strokeWidth !== 'number' || !Number.isFinite(strokeWidth) || strokeWidth < brushWidth.min || strokeWidth > brushWidth.max
    || (color != null && (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)))) return { ...fallback };
  return { strokeWidth: Math.round(strokeWidth / brushWidth.step) * brushWidth.step, color: typeof color === 'string' ? color.toLowerCase() : null };
}

function normalizedBrushPresets(value: unknown): BrushPresets {
  const stored = value && typeof value === 'object' ? value as Partial<Record<BrushTool, unknown>> : {};
  return {
    pen: normalizeBrushPreset(stored.pen, defaultBrushPresets.pen),
    highlight: normalizeBrushPreset(stored.highlight, defaultBrushPresets.highlight),
  };
}

function brushStorageKey(userId: string) {
  return `monapp.brush-presets.v1:${userId}`;
}

export function readBrushPresets(userId: string): BrushPresets {
  try {
    const raw = window.localStorage.getItem(brushStorageKey(userId));
    return normalizedBrushPresets(raw === null ? null : JSON.parse(raw));
  } catch {
    return normalizedBrushPresets(null);
  }
}

export function saveBrushPresets(userId: string, presets: BrushPresets): void {
  try {
    const { pen, highlight } = normalizedBrushPresets(presets);
    const pack = ({ strokeWidth, color }: BrushPreset) => ({ strokeWidth, ...(color ? { color } : {}) });
    window.localStorage.setItem(brushStorageKey(userId), JSON.stringify({ pen: pack(pen), highlight: pack(highlight) }));
  } catch {
    // The board can still use the current session's brush settings.
  }
}
