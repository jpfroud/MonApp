import { useState } from 'react';
import { defaultBrushPresets, readBrushPresets, readLastBrush, saveBrushPresets, type BrushPreset, type BrushPresets, type BrushTool } from '../brush-settings';
import type { Tool } from '../model';
import { defaultEraser, readEraser, saveEraser, type EraserSettings } from './eraser-settings';

export type DrawingTool = BrushTool | 'eraser';

const isDrawing = (tool: Tool): tool is 'pen' | 'highlight' | 'eraser' => tool === 'pen' || tool === 'highlight' || tool === 'eraser';

/**
 * Pointe, réglages et gomme du mode dessin. Le marqueur est une pointe de l’outil Crayon : le canevas trace un trait ordinaire,
 * et le raccourci P reprend la pointe utilisée la dernière fois. Sans `userId`, rien n’est gardé après la page.
 */
export function useDrawingTools(tool: Tool, setTool: (tool: Tool) => void, userId?: string, ink?: string) {
  const [presets, setPresets] = useState<BrushPresets>(() => userId ? readBrushPresets(userId) : defaultBrushPresets);
  const [last, setLast] = useState<DrawingTool>(() => userId ? readLastBrush(userId) : 'pen');
  const [nib, setNib] = useState<'pen' | 'marker'>(last === 'marker' ? 'marker' : 'pen');
  const [eraser, setEraser] = useState<EraserSettings>(() => userId ? readEraser(userId) : defaultEraser);
  const active: DrawingTool = tool === 'pen' ? nib : tool === 'highlight' || tool === 'eraser' ? tool : last;
  if (isDrawing(tool) && active !== last) {
    setLast(active);
    if (userId && active !== 'eraser') saveBrushPresets(userId, presets, active);
  }
  // La couleur d’origine ne se verrait pas sur un fond foncé : le trait prend l’encre claire du tableau, sans que le réglage change.
  const inked = (preset: BrushPreset): BrushPreset => ink && preset.color === defaultBrushPresets.pen.color ? { ...preset, color: ink } : preset;
  const brush: BrushTool = active === 'eraser' ? nib : active;
  const choose = (next: DrawingTool) => {
    if (next === 'pen' || next === 'marker') setNib(next);
    setTool(next === 'marker' ? 'pen' : next);
  };
  return {
    drawing: isDrawing(tool), active, brush, preset: inked(presets[brush]), choose,
    /** Réglages lus par le canevas, qui ne connaît que le trait et le surligneur. */
    canvasBrushes: { ...presets, pen: inked(presets[nib]), highlight: inked(presets.highlight) },
    change(preset: BrushPreset) {
      const next = { ...presets, [brush]: preset.color === ink ? { ...preset, color: defaultBrushPresets.pen.color } : preset };
      setPresets(next);
      if (userId) saveBrushPresets(userId, next, brush);
    },
    eraser,
    changeEraser(next: EraserSettings) {
      setEraser(next);
      if (userId) saveEraser(userId, next);
    },
    /** « Dessiner » reprend l’outil utilisé la dernière fois. */
    resume: () => choose(last),
  };
}
