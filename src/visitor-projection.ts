import type { BoardObject } from './model';
import { visitorConnectorFields, type VisitorSnapshot, type VisitorBasicShapeType, type VisitorShapeColor,
  type VisitorConnectorField } from './visitor-board-api';

type History<Value> = { undo: Value; redo: Value };

export interface VisitorProjectionDelta {
  fromRevision: number;
  revision: number;
  version: string;
  objects: BoardObject[];
  history: History<string | null>;
  freeTextHistory?: History<boolean>;
  freeTextStyleHistory?: History<boolean>;
  basicShapesHistory?: History<VisitorBasicShapeType | null>;
  shapeColorsHistory?: History<VisitorShapeColor | null>;
  connectorsHistory?: History<boolean>;
  connectorStylesHistory?: History<VisitorConnectorField | null>;
  noteRemovalHistory?: History<boolean>;
  penHistory?: History<boolean>;
  stickyTagsHistory?: History<boolean>;
  stickyStrokeHistory?: History<boolean>;
  stickyStrokeWidthHistory?: History<boolean>;
  stickyShapeHistory?: History<boolean>;
  ack: string;
}

export function projectionToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function revision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function pair(value: unknown, valid: (entry: unknown) => boolean) {
  return record(value) && Object.keys(value).length === 2 && valid(value.undo) && valid(value.redo);
}

export function visitorProjectionDelta(input: unknown): input is VisitorProjectionDelta {
  if (!record(input)) return false;
  const { fromRevision, revision: to, version, objects, history, freeTextHistory, freeTextStyleHistory, basicShapesHistory, shapeColorsHistory,
    connectorsHistory, connectorStylesHistory, noteRemovalHistory, penHistory, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory, ack } = input;
  return revision(fromRevision) && revision(to) && to > fromRevision && to - fromRevision <= 128
    && projectionToken(version) && projectionToken(ack) && Array.isArray(objects) && objects.length > 0 && objects.length <= 128
    && objects.every(object => record(object) && typeof object.id === 'string' && ['sticky', 'text', 'rect', 'ellipse'].includes(String(object.type))
      && [object.x, object.y, object.w, object.h].every(value => typeof value === 'number' && Number.isFinite(value)))
    && pair(history, value => value === null || typeof value === 'string' && value.length > 0)
    && (freeTextHistory === undefined || pair(freeTextHistory, value => typeof value === 'boolean'))
    && (freeTextStyleHistory === undefined || pair(freeTextStyleHistory, value => typeof value === 'boolean'))
    && (basicShapesHistory === undefined || pair(basicShapesHistory, value => value === null || value === 'rect' || value === 'ellipse'))
    && (shapeColorsHistory === undefined || pair(shapeColorsHistory, value => value === null || value === 'fill' || value === 'stroke'))
    && (connectorsHistory === undefined || pair(connectorsHistory, value => typeof value === 'boolean'))
    && (connectorStylesHistory === undefined || pair(connectorStylesHistory,
      value => value === null || visitorConnectorFields.some(field => field === value)))
    && (noteRemovalHistory === undefined || pair(noteRemovalHistory, value => typeof value === 'boolean'))
    && (penHistory === undefined || pair(penHistory, value => typeof value === 'boolean'))
    && (stickyTagsHistory === undefined || pair(stickyTagsHistory, value => typeof value === 'boolean'))
    && (stickyStrokeHistory === undefined || pair(stickyStrokeHistory, value => typeof value === 'boolean'))
    && (stickyStrokeWidthHistory === undefined || pair(stickyStrokeWidthHistory, value => typeof value === 'boolean'))
    && (stickyShapeHistory === undefined || pair(stickyShapeHistory, value => typeof value === 'boolean'));
}

export function applyVisitorProjection(snapshot: VisitorSnapshot, delta: VisitorProjectionDelta): VisitorSnapshot | undefined {
  const { contribution } = snapshot;
  if (snapshot.revision !== delta.fromRevision || !contribution
    || Boolean(contribution.freeText) !== Boolean(delta.freeTextHistory)
    || Boolean(contribution.freeTextStyle) !== Boolean(delta.freeTextStyleHistory)
    || Boolean(contribution.basicShapes) !== Boolean(delta.basicShapesHistory)
    || Boolean(contribution.shapeColors) !== Boolean(delta.shapeColorsHistory)
    || Boolean(contribution.connectors) !== Boolean(delta.connectorsHistory)
    || Boolean(contribution.connectorStyles) !== Boolean(delta.connectorStylesHistory)
    || Boolean(contribution.noteRemoval) !== Boolean(delta.noteRemovalHistory)
    || Boolean(contribution.pen) !== Boolean(delta.penHistory)
    || Boolean(contribution.stickyTagsHistory) !== Boolean(delta.stickyTagsHistory)
    || Boolean(contribution.stickyStrokeHistory) !== Boolean(delta.stickyStrokeHistory)
    || Boolean(contribution.stickyStrokeWidthHistory) !== Boolean(delta.stickyStrokeWidthHistory)
    || Boolean(contribution.stickyShapeHistory) !== Boolean(delta.stickyShapeHistory)) return;
  const replacements = new Map(delta.objects.map(object => [object.id, object]));
  if (replacements.size !== delta.objects.length) return;
  let valid = true;
  const objects = snapshot.objects.map(object => {
    const replacement = replacements.get(object.id);
    if (!replacement) return object;
    replacements.delete(object.id);
    if (replacement.type !== object.type) valid = false;
    return replacement;
  });
  if (!valid || replacements.size) return;
  const { freeText, freeTextStyle, basicShapes, shapeColors, connectors, connectorStyles, noteRemoval, pen, stickyTagsHistory, stickyStrokeHistory, stickyStrokeWidthHistory, stickyShapeHistory } = contribution;
  return { ...snapshot, version: delta.version, revision: delta.revision, objects,
    contribution: { ...contribution, history: delta.history,
      ...(freeText && delta.freeTextHistory && { freeText: { ...freeText, history: delta.freeTextHistory } }),
      ...(freeTextStyle && delta.freeTextStyleHistory && { freeTextStyle: { history: delta.freeTextStyleHistory } }),
      ...(basicShapes && delta.basicShapesHistory && { basicShapes: { ...basicShapes, history: delta.basicShapesHistory } }),
      ...(shapeColors && delta.shapeColorsHistory && { shapeColors: { history: delta.shapeColorsHistory } }),
      ...(connectors && delta.connectorsHistory && { connectors: { history: delta.connectorsHistory } }),
      ...(connectorStyles && delta.connectorStylesHistory && { connectorStyles: { ...connectorStyles, history: delta.connectorStylesHistory } }),
      ...(noteRemoval && delta.noteRemovalHistory && { noteRemoval: { history: delta.noteRemovalHistory } }),
      ...(pen && delta.penHistory && { pen: { ...pen, history: delta.penHistory } }),
      ...(stickyTagsHistory && delta.stickyTagsHistory && { stickyTagsHistory: { history: delta.stickyTagsHistory } }),
      ...(stickyStrokeHistory && delta.stickyStrokeHistory && { stickyStrokeHistory: { history: delta.stickyStrokeHistory } }),
      ...(stickyStrokeWidthHistory && delta.stickyStrokeWidthHistory && { stickyStrokeWidthHistory: { history: delta.stickyStrokeWidthHistory } }),
      ...(stickyShapeHistory && delta.stickyShapeHistory && { stickyShapeHistory: { history: delta.stickyShapeHistory } }),
    },
  };
}
