import { boardBackgrounds, defaultBoardBackground, type BoardBackground } from './board-background.ts';
import { bpmnObjectGeometry } from './bpmn-shape.ts';
import { canvasInk, hasAutomaticInk, objectBodyFill, renderedLabelColor, textStyle } from './canvas-object-style.ts';
import { connectionLabelStyle, connectionStyle, isConnectionLine } from './connection-line.ts';
import { shapeTextSize } from './shape-text-size.ts';
import { connectionStyleFields, stickyStyleFields, type BoardObject, type StickyStyleWitness } from './model.ts';

const labelFields = ['fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor', 'opacity'] as const;
const shapeFields = ['fill', 'stroke', 'strokeWidth'] as const;
/** `fontSize` nul : la forme choisit la taille qui montre tout son texte. */
type LabelStyle = Omit<Required<Pick<BoardObject, typeof labelFields[number]>>, 'fontSize'> & { fontSize: number | null };
type ShapeStyle = Required<Pick<BoardObject, typeof shapeFields[number]>>;
type LineLook = 'startTip' | 'endTip' | 'dashGap';
type LineStyle = Required<Pick<BoardObject, Exclude<typeof connectionStyleFields[number], LineLook>>> & ReturnType<typeof connectionStyle>;
type StyleValues = LabelStyle & ShapeStyle & Omit<LineStyle, 'fontSize'>;

type StickyStyle = Required<StickyStyleWitness>;
export type BoardObjectStyle = Readonly<(LabelStyle & ({ kind: 'text' } | { kind: 'shape' } & ShapeStyle)) | (LineStyle & { kind: 'connection' }) | (StickyStyle & { kind: 'sticky' })>;
export type BoardStylePatch = Partial<StyleValues> | StickyStyleWitness;

const sizesItself = ({ type, mindMapParentId }: BoardObject) => (type === 'rect' || type === 'ellipse') && mindMapParentId === undefined;

/** Copiée, l’encre automatique le reste : elle suivra le papier de l’objet qui reçoit le style. */
const copiedInk = (source: BoardObject, ink: string) => hasAutomaticInk(source) ? canvasInk : ink;

export function copyBoardObjectStyle(source: BoardObject, background: BoardBackground = defaultBoardBackground): BoardObjectStyle | null {
  if (isConnectionLine(source) && !source.cardDependency) {
    const label = connectionLabelStyle(source);
    return { kind: 'connection', ...connectionStyle(source), fontSize: label.size, fontWeight: label.weight === 700 ? 'bold' : 'normal',
      fontStyle: label.italic, textColor: label.color, opacity: source.opacity ?? 1,
      stroke: source.stroke ?? source.color ?? '#8065e9', strokeWidth: source.strokeWidth ?? 2.5 };
  }
  if (source.type === 'sticky') {
    const text = textStyle(source);
    return { kind: 'sticky', fill: objectBodyFill(source), stroke: source.stroke ?? null, strokeWidth: source.strokeWidth ?? 1,
      opacity: source.opacity ?? 1, fontSize: source.fontSize ?? null, fontWeight: text.fontWeight === 700 ? 'bold' : 'normal',
      fontStyle: text.fontStyle, textAlign: text.textAlign, textColor: copiedInk(source, text.textColor) };
  }
  const shape = source.type === 'rect' || source.type === 'ellipse';
  if (!shape && source.type !== 'text') return null;
  const bpmn = shape ? bpmnObjectGeometry(source) : undefined;
  const appearance = boardBackgrounds[background];
  const onBoardSurface = source.type === 'text' || (bpmn !== undefined && bpmn.outline !== 'rounded-rectangle');
  const surfaceInk = onBoardSurface && 'ink' in appearance ? appearance.ink : undefined;
  const { fontWeight, fontStyle, textAlign, textColor } = textStyle(source, bpmn !== undefined);
  const label: LabelStyle = {
    fontSize: source.fontSize ?? (sizesItself(source) ? null : textStyle(source).fontSize), fontWeight: fontWeight === 700 ? 'bold' : 'normal', fontStyle, textAlign,
    textColor: !onBoardSurface ? copiedInk(source, textColor) : renderedLabelColor(source, textColor, surfaceInk), opacity: source.opacity ?? 1,
  };
  return shape ? {
    kind: 'shape', ...label, fill: objectBodyFill(source),
    stroke: source.stroke ?? source.color ?? '#8065e9', strokeWidth: source.strokeWidth ?? 1.8,
  } : { kind: 'text', ...label };
}

function colorKey(color: string): string {
  const value = color.trim();
  if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(value)) return value;
  const hex = value.toLowerCase();
  const expanded = hex.length <= 5 ? hex.replace(/([0-9a-f])/gu, '$1$1') : hex;
  return expanded.length === 9 && expanded.endsWith('ff') ? expanded.slice(0, 7) : expanded;
}

function addStyleChanges<K extends keyof StyleValues>(patch: Partial<StyleValues>,
  sample: Pick<StyleValues, K>, current: Pick<StyleValues, K>, fields: readonly K[]) {
  for (const field of fields) {
    const before = current[field];
    const after = sample[field];
    if (before === after) continue;
    if ((field === 'textColor' || field === 'fill' || field === 'stroke') && typeof before === 'string'
      && typeof after === 'string' && colorKey(before) === colorKey(after)) continue;
    patch[field] = after;
  }
}

export function boardStylePatch(sample: BoardObjectStyle, target: BoardObject,
  background: BoardBackground = defaultBoardBackground): BoardStylePatch | null {
  const current = copyBoardObjectStyle(target, background);
  if (!current) return null;
  if (sample.kind === 'sticky' || current.kind === 'sticky') {
    if (sample.kind !== 'sticky' || current.kind !== 'sticky') return null;
    const changed = stickyStyleFields.filter(field => {
      const before = current[field], after = sample[field];
      if (before === after) return false;
      return !(['fill', 'stroke', 'textColor'].includes(field) && typeof before === 'string' && typeof after === 'string' && colorKey(before) === colorKey(after));
    });
    return changed.length ? Object.fromEntries(changed.map(field => [field, sample[field]])) as StickyStyleWitness : null;
  }
  const patch: Partial<StyleValues> = {};
  if (sample.kind === 'connection' || current.kind === 'connection') {
    if (sample.kind !== 'connection' || current.kind !== 'connection') return null;
    addStyleChanges(patch, sample, current, connectionStyleFields);
    return Object.keys(patch).length ? patch : null;
  }
  // Un texte ou un nœud de carte mentale ne s’ajuste pas : il reçoit la taille de base.
  const label = sample.fontSize === null && !sizesItself(target) ? { ...sample, fontSize: shapeTextSize } : sample;
  addStyleChanges(patch, label, current, labelFields);
  if (sample.kind === 'shape' && current.kind === 'shape') addStyleChanges(patch, sample, current, shapeFields);
  return Object.keys(patch).length ? patch : null;
}
