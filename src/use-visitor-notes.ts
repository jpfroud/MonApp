import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { CanvasNoteGeneration, CanvasNoteGeometry, CanvasNoteObservation, CanvasNoteResizeObservation, CanvasNoteResizeTarget } from './Canvas';
import { canonicalFillColor, objectBodyFill, textStyle } from './canvas-object-style';
import { workshopToolUnavailable } from './facilitation/participant-limits';
import { isGridArea } from './grid-area';
import { coveredView, slipsUnderCover, underCover, underCoverNotice } from './outline/covers';
import { nextStickyX, stickyFormatPatch, type StickyFormat } from './sticky-appearance';
import { applyOperation, type BoardNoteTextStylePatch, type BoardObject, type BoardOperation, type CanvasProps,
  type CanvasRichTextResult, type StickyGeometry } from './model';
import { visitorConnectorObject } from './visitor-connector';
import { VisitorRequestError, visitorRequest, type VisitorNoteHistoryAction, type VisitorNoteTextStyleChange,
  type VisitorBasicShapeType, type VisitorConnectorAnchor, type VisitorConnectorField, type VisitorConnectorFieldValue,
  type VisitorConnectorStyleTarget, type VisitorObjectType, type VisitorShapeColor, type VisitorSnapshot,
  type VisitorSnapshotRead } from './visitor-board-api';
import type { VisitorLiveConnection } from './use-visitor-live';

type NoteFields = { text: string } | { x: number; y: number };
type ColorFields = { color: string | null; fill: string | null };
type ShapeColorExpected = { fill: string | null } | { stroke: string | null };
type NoteExpected = NoteFields | ColorFields | ShapeColorExpected | CanvasNoteGeometry | BoardNoteTextStylePatch | { tags: string[] | null } | { stroke: string | null } | { strokeWidth: number | null } | StickyShapeGeometry;
type NotePatch = NoteFields | { color: string } | { fill: string } | { stroke: string } | CanvasNoteGeometry | BoardNoteTextStylePatch | { tags: string[] } | { strokeWidth: number } | StickyShapeGeometry;
type NoteStyleCapability = 'noteColor' | 'noteTextStyle' | 'freeTextStyle';
type NoteStyleTarget = { id: string; scope: string; generation: CanvasNoteGeneration; connectionEpoch: symbol; objectType?: 'text' };
type NoteColorTarget = NoteStyleTarget & { colors: { color: string | null; fill: string | null } };
export type VisitorStickyAppearanceTarget = { id: string; scope: string; generation: number; connectionEpoch: symbol };

function isVisitorHexColor(value: unknown): value is string {
  return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/iu.test(value);
}
export type VisitorNoteRemovalTarget = { id: string; scope: string; epoch: symbol; generation: number; revision: number };
export type VisitorShapeTarget = CanvasNoteResizeTarget & { objectType: VisitorBasicShapeType; connectionEpoch: symbol };
type ConfirmedStickySize = { boardId: string; scope: string; size: StickyGeometry };
type VisitorCreation = Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'> &
  (({ text: string } & ({ type: 'sticky'; color?: string; shape?: 'ellipse' } | { type: 'text' }))
    | { type: VisitorBasicShapeType; stroke: string; fill: string; shape?: BoardObject['shape'] }
    | { type: 'pen'; points: NonNullable<BoardObject['points']>; color: string; strokeWidth: number });
type VisitorCommandTarget = { objectType?: VisitorObjectType; freeTextStyle?: true; shapeColor?: VisitorShapeColor; connectorField?: VisitorConnectorField; removeNote?: true; stickyAppearanceField?: 'tags' | 'stroke' | 'strokeWidth' | 'shape' };
type NegotiatedCapability = 'freeText' | 'freeTextStyle' | 'basicShapes' | 'shapeColors' | 'connectors' | 'connectorStyles' | 'noteRemoval' | 'pen' | 'roundNotes' | 'stickyTagsHistory' | 'stickyTags' | 'stickyStrokeHistory' | 'stickyStroke' | 'stickyStrokeWidthHistory' | 'stickyStrokeWidth' | 'stickyShapeHistory' | 'stickyShape';
type NoteCommand = { id: string; kind: 'create'; object: VisitorCreation }
  | ({ id: string; kind: 'update'; objectId: string; expectedCreatedRevision: number; expected: NoteExpected; patch: NotePatch } & VisitorCommandTarget);
type RichTextCommand = { id: string; kind: 'rich-text'; objectId: string; expectedCreatedRevision: number;
  observedRevision: number; expectedText: string | null; text: string | null; textFormat: BoardLabelTextFormat | null; objectType?: 'text' };
export type StickyShapeGeometry = { shape: 'rectangle' | 'rounded-rectangle' | 'ellipse' | null; w: number; h: number };
type NoteReceipt = { operationId: string; objectId: string; createdRevision: number; revision: number; stickyGeometry?: StickyShapeGeometry };
type LocalCreation = Exclude<CanvasNoteGeneration, number>;
type PendingOperation = { scope: string; receipt?: NoteReceipt; uncertain?: true; roundCreation?: true } & VisitorCommandTarget;
type PendingHistory = PendingOperation & {
  kind: 'history';
  command: { id: string; kind: VisitorNoteHistoryAction; targetOperationId: string } & VisitorCommandTarget;
};
type PendingNote = PendingOperation & {
  kind: 'note';
  operation: Exclude<BoardOperation, { kind: 'delete' }>;
  objectId: string;
  original?: { values: NoteExpected; patch: NotePatch; generation: CanvasNoteGeneration; round?: boolean };
  textStyle?: true;
  acceptTags?: () => void;
  creation?: LocalCreation;
  command?: NoteCommand;
};
type PendingRichText = PendingOperation & {
  kind: 'rich-text';
  objectId: string;
  generation: CanvasNoteGeneration;
  precedingText?: PendingNote;
  request: Omit<RichTextCommand, 'expectedCreatedRevision'>;
  command?: RichTextCommand;
  complete: (result: CanvasRichTextResult) => void;
};
type ConnectCommand = { id: string; kind: 'connect'; connectorId: string; from: VisitorConnectorAnchor; to: VisitorConnectorAnchor };
type PendingConnector = PendingOperation & { kind: 'connector'; objectType: 'connector'; objectId: string; command: ConnectCommand };
type ConnectorStyleCommand = {
  id: string;
  kind: 'update';
  objectType: 'connector';
  objectId: string;
  expectedCreatedRevision: number;
  from: VisitorConnectorAnchor;
  to: VisitorConnectorAnchor;
  connectorField: VisitorConnectorField;
  expected: Partial<Record<VisitorConnectorField, VisitorConnectorFieldValue>>;
  patch: Partial<Record<VisitorConnectorField, VisitorConnectorFieldValue>>;
};
type PendingConnectorStyle = PendingOperation & {
  kind: 'connector-style';
  objectType: 'connector';
  objectId: string;
  connectorField: VisitorConnectorField;
  command: ConnectorStyleCommand;
};
type PendingRemoval = PendingOperation & {
  kind: 'removal';
  objectId: string;
  removeNote: true;
  command: { id: string; kind: 'delete'; objectId: string; expectedCreatedRevision: number; observedRevision: number };
};
type Pending = PendingNote | PendingHistory | PendingRichText | PendingConnector | PendingConnectorStyle | PendingRemoval;
type ConnectorPermission = { id: string; createdRevision: number; connectorAnchor?: true };

const emptyObjects: BoardObject[] = [];

function hasCapability(snapshot: VisitorSnapshot | null, capability: NegotiatedCapability) {
  const contribution = snapshot?.contribution;
  if (capability === 'roundNotes') return contribution?.roundNotes === true;
  return Boolean(contribution?.[capability] && (capability !== 'shapeColors' || contribution.basicShapes)
    && (capability !== 'connectorStyles' || contribution.connectors) && (capability !== 'freeTextStyle' || contribution.freeText));
}

function freshCapability(snapshot: VisitorSnapshot | null, connection: VisitorLiveConnection | null,
  read: VisitorSnapshotRead | undefined, capability: NegotiatedCapability) {
  return Boolean(hasCapability(snapshot, capability) && connection && read?.scope === connection.scope
    && read.connectionEpoch === connection.epoch);
}

function objectCapability(objectType: VisitorObjectType) {
  if (objectType === 'connector') return 'connectors';
  if (objectType === 'pen') return 'pen';
  return objectType === 'text' ? 'freeText' : 'basicShapes';
}

function commandCapability({ objectType, freeTextStyle, shapeColor, connectorField, removeNote, roundCreation, stickyAppearanceField, kind }: VisitorCommandTarget & { roundCreation?: true; kind?: string }): NegotiatedCapability | undefined {
  if (roundCreation) return 'roundNotes';
  if (stickyAppearanceField === 'tags') return kind === 'note' ? 'stickyTags' : 'stickyTagsHistory';
  if (stickyAppearanceField === 'stroke') return kind === 'note' ? 'stickyStroke' : 'stickyStrokeHistory';
  if (stickyAppearanceField === 'strokeWidth') return kind === 'note' ? 'stickyStrokeWidth' : 'stickyStrokeWidthHistory';
  if (stickyAppearanceField === 'shape') return kind === 'note' ? 'stickyShape' : 'stickyShapeHistory';
  if (freeTextStyle) return 'freeTextStyle';
  if (removeNote) return 'noteRemoval';
  if (connectorField) return 'connectorStyles';
  return shapeColor ? 'shapeColors' : objectType && objectCapability(objectType);
}

function pendingCapability(entry: Pending, snapshot: VisitorSnapshot | null) {
  // A submitted tag placement can recover its receipt from the history-only bridge.
  // An entry without a command has never been sent and still needs the placement capability.
  if (entry.kind === 'note' && entry.stickyAppearanceField === 'tags' && entry.command?.kind === 'update'
      && !hasCapability(snapshot, 'stickyTags')) return 'stickyTagsHistory';
  if (entry.kind === 'note' && entry.stickyAppearanceField === 'stroke' && entry.command?.kind === 'update'
      && !hasCapability(snapshot, 'stickyStroke')) return 'stickyStrokeHistory';
  if (entry.kind === 'note' && entry.stickyAppearanceField === 'strokeWidth' && entry.command?.kind === 'update'
      && !hasCapability(snapshot, 'stickyStrokeWidth')) return 'stickyStrokeWidthHistory';
  if (entry.kind === 'note' && entry.stickyAppearanceField === 'shape' && entry.command?.kind === 'update'
      && !hasCapability(snapshot, 'stickyShape')) return 'stickyShapeHistory';
  return commandCapability(entry);
}

function historyTarget(snapshot: VisitorSnapshot | null, kind: VisitorNoteHistoryAction): VisitorCommandTarget {
  const contribution = snapshot?.contribution;
  if (contribution?.stickyTagsHistory?.history?.[kind]) return { stickyAppearanceField: 'tags' };
  if (contribution?.stickyStrokeHistory?.history?.[kind]) return { stickyAppearanceField: 'stroke' };
  if (contribution?.stickyStrokeWidthHistory?.history?.[kind]) return { stickyAppearanceField: 'strokeWidth' };
  if (contribution?.stickyShapeHistory?.history?.[kind]) return { stickyAppearanceField: 'shape' };
  if (contribution?.freeTextStyle?.history[kind]) return { objectType: 'text', freeTextStyle: true };
  if (contribution?.pen?.history[kind]) return { objectType: 'pen' };
  if (contribution?.noteRemoval?.history[kind]) return { removeNote: true };
  const connectorField = contribution?.connectorStyles?.history[kind];
  if (connectorField) return { objectType: 'connector', connectorField };
  return {
    objectType: contribution?.connectors?.history[kind] ? 'connector'
      : contribution?.basicShapes?.history[kind] ?? (contribution?.freeText?.history[kind] ? 'text' : undefined),
    shapeColor: contribution?.shapeColors?.history[kind] ?? undefined,
  };
}

function noteGeometry({ x, y, w, h }: CanvasNoteGeometry): CanvasNoteGeometry {
  return { x, y, w, h };
}

function connectorTargets(notes: readonly ConnectorPermission[] = [], shapes: readonly ConnectorPermission[] = []) {
  const anchors = new Map<string, VisitorConnectorAnchor>();
  for (const permissions of [notes, shapes]) {
    for (const permission of permissions) {
      if (permission.connectorAnchor && Number.isSafeInteger(permission.createdRevision)) {
        anchors.set(permission.id, { objectId: permission.id, createdRevision: permission.createdRevision });
      }
    }
  }
  return anchors;
}

function validConnector(anchors: ReadonlyMap<string, VisitorConnectorAnchor>, from: VisitorConnectorAnchor, to: VisitorConnectorAnchor) {
  return from.objectId !== to.objectId && anchors.get(from.objectId)?.createdRevision === from.createdRevision
    && anchors.get(to.objectId)?.createdRevision === to.createdRevision;
}

function validConnectorStyle(snapshot: VisitorSnapshot | null, anchors: ReadonlyMap<string, VisitorConnectorAnchor>,
  { objectId, expectedCreatedRevision, from, to }: Pick<ConnectorStyleCommand, 'objectId' | 'expectedCreatedRevision' | 'from' | 'to'>,
  object = snapshot?.objects.find(item => item.id === objectId)) {
  return object?.type === 'connector' && object.fromId === from.objectId && object.toId === to.objectId
    && snapshot?.contribution?.connectorStyles?.objects.some(permission =>
      permission.id === objectId && permission.createdRevision === expectedCreatedRevision)
    && validConnector(anchors, from, to);
}

function removableNote(snapshot: VisitorSnapshot | null, id: string) {
  const permission = snapshot?.contribution?.notes.find(note => note.id === id);
  if (permission?.removable !== true || !Number.isSafeInteger(permission.createdRevision)) return;
  const object = snapshot?.objects.find(item => item.id === id);
  if (object?.type === 'sticky' && !object.locked && !object.groupId
    && !object.linkUrl && !object.url && !object.attachmentId && !Object.hasOwn(object, 'mindMapParentId')
    && !object.prototypeControl && !object.prototypeTargetId && !object.prototypeBranch) return permission;
}

function projections(snapshot: VisitorSnapshot | null, entries: Pending[], resolved: WeakMap<LocalCreation, number>,
  anchors: ReadonlyMap<string, VisitorConnectorAnchor>) {
  let objects = snapshot?.objects ?? emptyObjects;
  if (!entries.length) return objects;
  const permissions = new Map(snapshot?.contribution?.notes.map(note => [note.id, note.createdRevision]));
  const freeText = snapshot?.contribution?.freeText;
  for (const object of freeText?.objects ?? []) permissions.set(object.id, object.createdRevision);
  for (const object of snapshot?.contribution?.basicShapes?.objects ?? []) permissions.set(object.id, object.createdRevision);
  const local = new Map<string, LocalCreation>();
  for (const entry of entries) {
    if (entry.uncertain) break;
    const capability = commandCapability(entry);
    if (entry.kind === 'connector-style') {
      const { command, connectorField: field } = entry;
      const current = objects.find(object => object.id === entry.objectId);
      if (!current || !hasCapability(snapshot, 'connectorStyles') || !validConnectorStyle(snapshot, anchors, command, current)
        || (current[field] ?? null) !== command.expected[field]) continue;
      const value = command.patch[field];
      const updated = { ...current, [field]: value };
      if (value === null) delete updated[field];
      objects = objects.map(object => object === current ? updated : object);
      continue;
    }
    if (entry.kind === 'connector' && hasCapability(snapshot, 'connectors')) {
      const { from, to } = entry.command;
      if (objects.some(object => object.id === entry.objectId) || !entry.receipt && !validConnector(anchors, from, to)) continue;
      const source = objects.find(object => object.id === from.objectId);
      const destination = objects.find(object => object.id === to.objectId);
      if (source && destination) objects = applyOperation(objects, { id: entry.command.id, kind: 'create',
        object: visitorConnectorObject(entry.objectId, source, destination, destination) });
      continue;
    }
    if (entry.kind !== 'note' || (capability && !hasCapability(snapshot, capability))) continue;
    const current = objects.find(object => object.id === entry.objectId);
    if (entry.creation) {
      if (current) continue;
      local.set(entry.objectId, entry.creation);
    } else if (entry.original && current) {
      const { generation, values } = entry.original;
      const resolvedGeneration = typeof generation === 'number' ? generation : resolved.get(generation);
      const sameIncarnation = resolvedGeneration !== undefined && resolvedGeneration === permissions.get(entry.objectId)
        || generation === local.get(entry.objectId);
      if (!sameIncarnation || Object.entries(values).some(([field, value]) => {
        const key = field as 'text' | keyof CanvasNoteGeometry | keyof BoardNoteTextStylePatch | 'color' | 'fill' | 'stroke' | 'strokeWidth' | 'shape';
        return (current[key] ?? (key === 'text' ? '' : null)) !== value;
      })) continue;
    } else continue;
    objects = applyOperation(objects, entry.operation);
  }
  return objects;
}

function latestPendingText(entries: Pending[]) {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (entry.kind === 'note' && !entry.receipt && entry.original && 'text' in entry.original.patch) return entry.original.patch.text;
    if (entry.kind === 'rich-text' && !entry.receipt && entry.request.text !== entry.request.expectedText) return entry.request.text ?? '';
  }
  return undefined;
}

function latestPendingConnectorLabel(entries: Pending[]) {
  for (let index = entries.length - 1; index >= 0; index--) {
    const pending = entries[index];
    if (pending.kind === 'connector-style' && !pending.receipt && pending.connectorField === 'text') {
      const text = pending.command.patch.text;
      return typeof text === 'string' ? text : '';
    }
  }
}

function noticeFor(error: VisitorRequestError, objectType?: VisitorObjectType) {
  if (error.code === 'presentation_outline_step_hidden') return 'Une étape masquée empêche cette modification pour le moment.';
  if (error.code === 'visitor_private_workshop') return 'La contribution reprend à la fin de l’atelier privé.';
  if (error.code === 'workshop_tool_restricted') return workshopToolUnavailable;
  if (objectType === 'text') {
    if (error.code === 'visitor_free_text_style_unavailable') return 'Le réglage du texte reprend à la fin des sous-groupes.';
    if (error.code === 'object_locked') return 'Cette zone de texte est verrouillée.';
    if (error.status === 404 || error.status === 409) return 'La zone de texte a changé. Sélectionnez sa version actuelle pour reprendre.';
    return 'Cette modification de la zone de texte a été refusée.';
  }
  if (objectType === 'pen') {
    if (error.code === 'visitor_pen_unavailable') return 'Le stylo est désactivé pendant cet atelier.';
    if (error.code === 'visitor_pen_bounds') return 'Le tracé doit rester à l’intérieur du tableau.';
    if (error.code === 'object_locked') return 'Ce trait est verrouillé.';
    return 'Le trait n’a pas pu être enregistré.';
  }
  if (objectType === 'connector') {
    if (error.status === 404 || error.status === 409) return 'Les extrémités ont changé. Reliez de nouveau les objets.';
    return 'Le connecteur n’a pas pu être enregistré.';
  }
  if (objectType) {
    if (error.code === 'object_locked') return 'Cette forme est verrouillée.';
    if (error.status === 404 || error.status === 409) return 'La forme a changé. Sélectionnez sa version actuelle pour reprendre.';
    return 'Cette modification de la forme a été refusée.';
  }
  if (error.code === 'object_locked') return 'Ce post-it est verrouillé.';
  if (error.code === 'rich_text_changed') return 'Le texte ou sa mise en forme a changé. Vous pouvez copier votre brouillon avant de rouvrir le post-it.';
  if (error.status === 404 || error.status === 409) return 'Le post-it a changé. Sélectionnez sa version actuelle pour reprendre.';
  return 'Cette modification du post-it a été refusée.';
}

export function useVisitorNotes(snapshot: VisitorSnapshot | null, connection: VisitorLiveConnection | null,
  snapshotRead: VisitorSnapshotRead | undefined, readyEpoch: Readonly<{ current: symbol | undefined }>,
  refresh: (full?: boolean) => number, confirmed: (revision: number) => void, ended: () => void) {
  const [entries, setEntries] = useState<Pending[]>([]);
  const [retryable, setRetryable] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const [connectorDraft, setConnectorDraft] = useState<string | null>(null);
  const connectorsAvailable = hasCapability(snapshot, 'connectors');
  const connectorStylesAvailable = hasCapability(snapshot, 'connectorStyles');
  const noteRemovalAvailable = hasCapability(snapshot, 'noteRemoval');
  const connectorPermissions = connectorsAvailable && snapshot?.contribution?.writable ? snapshot.contribution : undefined;
  const anchorNotes = connectorPermissions?.notes;
  const anchorShapes = connectorPermissions?.basicShapes?.objects;
  const connectorAnchors = useMemo(() => connectorTargets(anchorNotes, anchorShapes), [anchorNotes, anchorShapes]);
  const runtime = useRef({ snapshot, connection, snapshotRead, connectorAnchors, entries: [] as Pending[],
    inFlight: undefined as Pending | undefined, blocked: false,
    historyReadMinimum: 0, scope: undefined as string | undefined, controller: new AbortController(),
    confirmedSize: undefined as ConfirmedStickySize | undefined });
  const resolvedCreations = useRef(new WeakMap<LocalCreation, number>());
  const firstToolbarCreations = useRef(new WeakMap<LocalCreation, number>());
  const confirmedToolbarCreations = useRef(new Map<string, { creation: LocalCreation; generation: number }>());
  const objects = useMemo(() => projections(snapshot, entries, resolvedCreations.current, connectorAnchors), [entries, snapshot, connectorAnchors]);
  const writable = Boolean(snapshot?.contribution?.writable && connection?.writable
    && (!snapshot.contribution.history || snapshotRead?.scope === connection.scope));
  const freeTextAvailable = Boolean(snapshot?.contribution?.freeText);
  const freeTextWritable = freshCapability(snapshot, connection, snapshotRead, 'freeText');
  const freeTextStyleWritable = freshCapability(snapshot, connection, snapshotRead, 'freeTextStyle');
  const basicShapesAvailable = Boolean(snapshot?.contribution?.basicShapes);
  const basicShapesWritable = freshCapability(snapshot, connection, snapshotRead, 'basicShapes');
  const shapeColorsAvailable = hasCapability(snapshot, 'shapeColors');
  const shapeColorsWritable = freshCapability(snapshot, connection, snapshotRead, 'shapeColors');
  const connectorsWritable = writable && freshCapability(snapshot, connection, snapshotRead, 'connectors');
  const connectorStylesWritable = writable && freshCapability(snapshot, connection, snapshotRead, 'connectorStyles');
  const noteRemovalWritable = writable && freshCapability(snapshot, connection, snapshotRead, 'noteRemoval');
  const roundNotesWritable = writable && freshCapability(snapshot, connection, snapshotRead, 'roundNotes');
  const penAvailable = hasCapability(snapshot, 'pen');
  const penWritable = writable && snapshot?.contribution?.pen?.writable === true && freshCapability(snapshot, connection, snapshotRead, 'pen');

  function publish() { setEntries([...runtime.current.entries]); }

  function localCreation(id: string, pending = runtime.current.entries) {
    return pending.find((entry): entry is PendingNote => entry.kind === 'note' && entry.objectId === id && entry.operation.kind === 'create');
  }

  function toolbarGeneration(id: string, generation: CanvasNoteGeneration) {
    const confirmed = confirmedToolbarCreations.current.get(id);
    if (confirmed?.generation === generation) return confirmed.creation;
    const pending = localCreation(id, entries)?.creation;
    if (pending && typeof generation === 'number' && !resolvedCreations.current.has(pending)) {
      const first = firstToolbarCreations.current.get(pending);
      // A projection may arrive before the POST receipt. Keep the local toolbar for its first
      // observed incarnation, but close its drafts if that incarnation is replaced.
      if (first === undefined || first === generation) return pending;
    }
    return generation;
  }

  function objectPermission(id: string, viewed = runtime.current.snapshot) {
    const contribution = viewed?.contribution;
    const note = contribution?.notes.find(item => item.id === id);
    if (note) return { permission: note, objectType: undefined };
    const text = contribution?.freeText?.objects.find(item => item.id === id);
    if (text) return { permission: text, objectType: 'text' as const };
    const shape = contribution?.basicShapes?.objects.find(item => item.id === id);
    if (shape) return { permission: shape, objectType: shape.type };
  }

  function gesturePermission(id: string) {
    const granted = objectPermission(id);
    if (granted) return granted.objectType && !canWriteObject(granted.objectType) ? undefined : granted.permission;
    const created = localCreation(id);
    if (created && created.objectType !== 'pen' && (!created.objectType || canWriteObject(created.objectType))) {
      return { textEditable: !created.objectType || created.objectType === 'text' };
    }
  }

  function canMove(id: string) { return Boolean(gesturePermission(id)); }
  function canEditText(id: string) {
    const permission = gesturePermission(id);
    return Boolean(permission && 'textEditable' in permission && permission.textEditable);
  }
  function generation(id: string) { return objectPermission(id)?.permission.createdRevision ?? localCreation(id)?.creation; }
  function richTextPermission(id: string, viewed: VisitorSnapshot | null, pending: Pending[], freeTextReady: boolean) {
    const granted = objectPermission(id, viewed);
    if (granted) {
      if ('richTextWritable' in granted.permission && (granted.objectType === 'text' ? freeTextReady : viewed?.contribution?.noteRichText)) {
        return granted.permission.richTextWritable;
      }
      return;
    }
    if (!viewed || viewed.objects.some(object => object.id === id)) return;
    const created = localCreation(id, pending);
    if (created && (created.objectType === 'text' ? freeTextReady : !created.objectType && viewed.contribution?.noteRichText)) return true;
  }

  function richTextWritable(id: string) { return richTextPermission(id, snapshot, entries, freeTextWritable); }

  function writeScope() {
    const state = runtime.current;
    const { snapshot: live, connection: peer } = state;
    if (!live?.contribution?.writable || !peer?.writable
      || (live.contribution.history && state.snapshotRead?.scope !== peer.scope)
      || state.blocked || state.entries.some(entry => entry.kind === 'history' || entry.kind === 'removal')) return;
    return peer.scope;
  }

  function canWriteCapability(capability: NegotiatedCapability) {
    const state = runtime.current;
    return state.connection?.epoch === readyEpoch.current
      && freshCapability(state.snapshot, state.connection, state.snapshotRead, capability)
      && (capability !== 'pen' || state.snapshot?.contribution?.pen?.writable === true);
  }

  function canWriteObject(objectType: VisitorObjectType) { return canWriteCapability(objectCapability(objectType)); }

  function enqueue(pending: Exclude<Pending, PendingHistory>) {
    if (pending.kind === 'note') {
      const { snapshot } = runtime.current;
      const objects = snapshot?.objects ?? [];
      const { panels } = coveredView(objects, snapshot?.outlineCovers);
      const { operation } = pending;
      if (operation.kind === 'create' ? underCover(panels, operation.object) : slipsUnderCover(objects, panels, new Map([[operation.objectId, operation.patch]]))) {
        setNotice(underCoverNotice);
        return false;
      }
    }
    runtime.current.entries.push(pending);
    setNotice('');
    publish();
    void drain();
    return true;
  }

  function connect(epoch: symbol, from: VisitorConnectorAnchor, to: VisitorConnectorAnchor) {
    const scope = writeScope();
    const state = runtime.current;
    if (!scope || state.connection?.epoch !== epoch || !canWriteCapability('connectors')
      || !validConnector(state.connectorAnchors, from, to)) return;
    const connectorId = crypto.randomUUID();
    enqueue({ kind: 'connector', scope, objectType: 'connector', objectId: connectorId,
      command: { id: crypto.randomUUID(), kind: 'connect', connectorId, from, to } });
    return connectorId;
  }

  function connectorStyleTarget(id: string): VisitorConnectorStyleTarget | undefined {
    if (!connectorStylesWritable || !connection) return;
    const object = snapshot?.objects.find(item => item.id === id);
    const permission = snapshot?.contribution?.connectorStyles?.objects.find(item => item.id === id);
    if (object?.type !== 'connector' || !object.fromId || !object.toId || !permission || !Number.isSafeInteger(permission.createdRevision)) return;
    const from = connectorAnchors.get(object.fromId);
    const to = connectorAnchors.get(object.toId);
    if (from && to && from.objectId !== to.objectId) {
      return { id, scope: connection.scope, epoch: connection.epoch, generation: permission.createdRevision, from, to };
    }
  }

  function changeConnectorStyle(target: VisitorConnectorStyleTarget, field: VisitorConnectorField,
    before: VisitorConnectorFieldValue, value: VisitorConnectorFieldValue) {
    const state = runtime.current;
    if (writeScope() !== target.scope || target.epoch !== state.connection?.epoch || !canWriteCapability('connectorStyles')) return false;
    const observed = { objectId: target.id, expectedCreatedRevision: target.generation, from: target.from, to: target.to };
    if (!validConnectorStyle(state.snapshot, state.connectorAnchors, observed)) return false;
    const current = projections(state.snapshot, state.entries, resolvedCreations.current, state.connectorAnchors)
      .find(object => object.id === target.id);
    if (!current || (current[field] ?? null) !== before) return false;
    if (before === value) return true;
    if (field === 'text' && value !== null
      && (typeof value !== 'string' || value.length > 8192 || /[\uD800-\uDFFF]/u.test(value))) return false;
    const command: ConnectorStyleCommand = { id: crypto.randomUUID(), kind: 'update', objectType: 'connector', ...observed,
      connectorField: field, expected: { [field]: before }, patch: { [field]: value } };
    return enqueue({ kind: 'connector-style', objectType: 'connector', objectId: target.id, scope: target.scope,
      connectorField: field, command });
  }

  function noteRemovalTarget(id: string): VisitorNoteRemovalTarget | undefined {
    if (!noteRemovalWritable || !connection || !snapshot || entries.some(entry => entry.kind !== 'history' && entry.objectId === id)) return;
    const permission = removableNote(snapshot, id);
    if (permission) return { id, scope: connection.scope, epoch: connection.epoch, generation: permission.createdRevision, revision: snapshot.revision };
  }

  function removeNote(target: VisitorNoteRemovalTarget) {
    const state = runtime.current;
    if (writeScope() !== target.scope || state.connection?.epoch !== target.epoch || !canWriteCapability('noteRemoval')
      || state.entries.some(entry => entry.kind !== 'history' && entry.objectId === target.id)
      || removableNote(state.snapshot, target.id)?.createdRevision !== target.generation) return false;
    return enqueue({ kind: 'removal', scope: target.scope, objectId: target.id, removeNote: true,
      command: { id: crypto.randomUUID(), kind: 'delete', objectId: target.id, expectedCreatedRevision: target.generation,
        observedRevision: target.revision } });
  }

  function beginRichText(id: string): NonNullable<CanvasProps['submitRichText']> {
    const opened = runtime.current;
    const revision = opened.snapshot?.revision;
    const scope = writeScope();
    const observed = generation(id);
    const objectType = (objectPermission(id)?.objectType ?? localCreation(id)?.objectType) === 'text' ? 'text' : undefined;
    const writable = richTextPermission(id, opened.snapshot, opened.entries, canWriteObject('text'));
    const precedingText = opened.entries.slice().reverse().find((entry): entry is PendingNote => entry.kind === 'note'
      && entry.objectId === id && entry.scope === scope && entry.operation.kind === 'update' && Object.hasOwn(entry.operation.patch, 'text'));
    return (objectId, expectedText, expectedFormat, text, textFormat) => {
      const state = runtime.current;
      const current = generation(id);
      const confirmedCreation = typeof observed === 'object' ? resolvedCreations.current.get(observed) : undefined;
      const currentWritable = richTextPermission(id, state.snapshot, state.entries, canWriteObject('text'));
      const next = text === '' && expectedText === null ? null : text;
      if (objectId !== id || !scope || writeScope() !== scope || revision === undefined || observed === undefined
        || writable === undefined || (objectType === 'text' && !canWriteObject('text'))) return Promise.resolve(false);
      if ((observed !== current && (confirmedCreation === undefined || confirmedCreation !== current))
        || currentWritable === undefined || (next !== expectedText && (!writable || !currentWritable))) {
        setNotice(objectType === 'text' ? 'La zone de texte a changé. Vous pouvez copier votre brouillon avant de la fermer.'
          : 'Le post-it a changé. Vous pouvez copier votre brouillon avant de le fermer.');
        return Promise.resolve('conflict');
      }
      const patch = precedingText?.operation.kind === 'update' ? precedingText.operation.patch : undefined;
      const predecessor = !expectedFormat && patch?.text === expectedText ? precedingText : undefined;
      return new Promise(complete => enqueue({ kind: 'rich-text', scope, objectId: id, generation: observed, complete, objectType,
        precedingText: predecessor,
        request: { kind: 'rich-text', id: crypto.randomUUID(), objectId: id, observedRevision: revision, expectedText, text: next, textFormat, objectType } }));
    };
  }

  function send(operation: BoardOperation, observed?: CanvasNoteObservation) {
    const scope = writeScope();
    if (!scope) return false;
    if (operation.kind === 'delete') return false;
    const objectId = operation.kind === 'create' ? operation.object.id : operation.objectId;
    const creationType = operation.kind === 'create' ? operation.object.type : undefined;
    const objectType = creationType === 'text' || creationType === 'rect' || creationType === 'ellipse' || creationType === 'pen' ? creationType
      : operation.kind === 'update' ? objectPermission(objectId)?.objectType ?? localCreation(objectId)?.objectType : undefined;
    if (objectType && !canWriteObject(objectType)) return false;
    const pending: PendingNote = { kind: 'note', operation, objectId, scope, objectType };
    if (operation.kind === 'create') {
      const { id, type, x, y, w, h, text, color, stroke, fill, shape, points, strokeWidth } = operation.object;
      const bounds = { id, x, y, w, h };
      let object: VisitorCreation;
      if (type === 'sticky') {
        if (shape === 'ellipse') {
          if (!canWriteCapability('roundNotes')) return false;
          pending.roundCreation = true;
        }
        object = { ...bounds, type, text: text ?? '', ...(color && { color }), ...(shape === 'ellipse' && { shape }) };
      } else if (type === 'text') {
        // Un visiteur ne peut pas agrandir un texte et le cadre ne suit pas sa saisie : garder la place de deux lignes.
        object = { ...bounds, h: Math.max(h, 74), type, text: text ?? '' };
      }
      // Le serveur attend un fond avec son opacité, y compris pour le blanc opaque par défaut.
      else if ((type === 'rect' || type === 'ellipse') && stroke && fill) object = { ...bounds, type, stroke, fill: fill.length === 7 ? `${fill}ff` : fill, shape };
      else if (type === 'pen' && points?.length && color && strokeWidth === 2.5) object = { ...bounds, type, points, color, strokeWidth };
      else return false;
      pending.creation = { operationId: operation.id };
      pending.operation = { ...operation, object };
      pending.command = { id: operation.id, kind: 'create', object };
    } else {
      if (!observed || objectType === 'pen') return false;
      const { generation, position, connectionEpoch, objectType: observedType } = observed;
      const shape = objectType === 'rect' || objectType === 'ellipse';
      if ((shape || observedType) && (objectType !== observedType || connectionEpoch !== runtime.current.connection?.epoch)) return false;
      const patch = operation.patch;
      if (typeof patch.text === 'string' && Object.keys(patch).length === 1 && canEditText(objectId)) {
        pending.original = { generation, values: { text: operation.expectedText ?? '' }, patch: { text: patch.text } };
      } else if (position && typeof patch.x === 'number' && typeof patch.y === 'number' && Object.keys(patch).length === 2 && canMove(objectId)) {
        pending.original = { generation, values: position, patch: { x: patch.x, y: patch.y } };
      } else return false;
    }
    return enqueue(pending);
  }

  function noteStyleTarget(id: string, capability: NoteStyleCapability): NoteStyleTarget | undefined {
    const contribution = snapshot?.contribution;
    const text = capability === 'freeTextStyle';
    if (!contribution || (text ? !hasCapability(snapshot, capability) : contribution[capability] !== true)
      || !connection || snapshotRead?.scope !== connection.scope
      || snapshotRead.connectionEpoch !== connection.epoch) return;
    const observed = (text ? contribution.freeText?.objects : contribution.notes)?.find(note => note.id === id)?.createdRevision;
    const created = localCreation(id, entries);
    const generation = observed ?? (created?.objectType === (text ? 'text' : undefined) ? created?.creation : undefined);
    if (generation !== undefined) return { id, scope: connection.scope, generation, connectionEpoch: connection.epoch, ...(text && { objectType: 'text' }) };
  }

  function observedNoteStyle(target: NoteStyleTarget, capability: NoteStyleCapability) {
    const state = runtime.current;
    const text = capability === 'freeTextStyle';
    if (writeScope() !== target.scope || state.snapshotRead?.scope !== target.scope
      || state.connection?.epoch !== target.connectionEpoch || state.snapshotRead.connectionEpoch !== target.connectionEpoch
      || (text ? !canWriteCapability(capability) : state.snapshot?.contribution?.[capability] !== true)
      || (target.objectType === 'text') !== text) return;
    const currentGeneration = generation(target.id);
    const resolved = typeof target.generation === 'number' ? target.generation : resolvedCreations.current.get(target.generation);
    if (target.generation !== currentGeneration && (resolved === undefined || resolved !== currentGeneration)) return;

    const current = projections(state.snapshot, state.entries, resolvedCreations.current, state.connectorAnchors)
      .find(object => object.id === target.id);
    if (current?.type === (text ? 'text' : 'sticky') && !current.locked && !current.groupId) return current;
  }

  function noteColorTarget(id: string): NoteColorTarget | undefined {
    const target = noteStyleTarget(id, 'noteColor');
    const current = objects.find(object => object.id === id);
    if (target && current?.type === 'sticky' && !current.locked && !current.groupId) {
      return { ...target, colors: { color: current.color ?? null, fill: current.fill ?? null } };
    }
  }

  function chooseColor(target: NoteColorTarget, color: string) {
    const state = runtime.current;
    if (!isVisitorHexColor(color) || target.connectionEpoch !== state.connection?.epoch
      || target.connectionEpoch !== state.snapshotRead?.connectionEpoch) return false;
    const current = observedNoteStyle(target, 'noteColor');
    const expected = target.colors;
    if (!current || (current.color ?? null) !== expected.color || (current.fill ?? null) !== expected.fill) return false;
    if (canonicalFillColor(objectBodyFill(current)) === color.toLowerCase()) return true;
    const patch = expected.fill === null ? { color } : { fill: color };
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch };
    return enqueue({ kind: 'note', operation, objectId: target.id, scope: target.scope,
      original: { generation: target.generation, values: expected, patch } });
  }

  function changeTextStyle(target: NoteStyleTarget, change: VisitorNoteTextStyleChange) {
    const { field, before, after } = change;
    if (field === 'textColor' && !isVisitorHexColor(after)) return false;
    const freeText = target.objectType === 'text';
    const current = observedNoteStyle(target, freeText ? 'freeTextStyle' : 'noteTextStyle');
    if (!current || (current[field] ?? null) !== before) return false;
    if (!freeText && field === 'textColor' && canonicalFillColor(textStyle(current).textColor) === after.toLowerCase()) return true;
    if (before === after) return true;
    const values: BoardNoteTextStylePatch = { [field]: before };
    const patch: BoardNoteTextStylePatch = { [field]: after };
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch };
    return enqueue({ kind: 'note', textStyle: true, operation, objectId: target.id, scope: target.scope,
      ...(freeText && { objectType: 'text', freeTextStyle: true }),
      original: { generation: target.generation, values, patch } });
  }

  function stickyTagsTarget(id: string): VisitorStickyAppearanceTarget | undefined {
    if (!freshCapability(snapshot, connection, snapshotRead, 'stickyTags') || !connection) return;
    const permission = snapshot?.contribution?.notes.find(note => note.id === id && note.tagsWritable);
    if (permission) return { id, scope: connection.scope, generation: permission.createdRevision, connectionEpoch: connection.epoch };
  }

  function stickyTagsPending(id: string) {
    return entries.some(entry => entry.kind === 'note' && entry.stickyAppearanceField === 'tags' && entry.objectId === id);
  }

  function changeStickyTags(target: VisitorStickyAppearanceTarget, next: string[], expected: string[], accept?: () => void) {
    const state = runtime.current;
    if (writeScope() !== target.scope || state.connection?.epoch !== target.connectionEpoch || !canWriteCapability('stickyTags')
      || !state.snapshot?.contribution?.notes.some(note => note.id === target.id && note.createdRevision === target.generation && note.tagsWritable)
      || state.entries.some(entry => entry.kind !== 'history' && entry.objectId === target.id)) return false;
    const current = state.snapshot.objects.find(object => object.id === target.id && object.type === 'sticky' && !object.locked && !object.groupId);
    if (!current || (current.tags?.length ?? 0) !== expected.length || expected.some((label, index) => label !== current.tags?.[index])) return false;
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch: { tags: next } };
    return enqueue({ kind: 'note', operation, objectId: target.id, scope: target.scope, stickyAppearanceField: 'tags', acceptTags: accept,
      original: { generation: target.generation, values: { tags: current.tags ?? null }, patch: { tags: next } } });
  }

  function stickyStrokeTarget(id: string): (VisitorStickyAppearanceTarget & { before: string | null }) | undefined {
    if (!freshCapability(snapshot, connection, snapshotRead, 'stickyStroke') || !connection) return;
    const permission = snapshot?.contribution?.notes.find(note => note.id === id && note.strokeWritable);
    const object = snapshot?.objects.find(item => item.id === id);
    if (permission && object) return { id, scope: connection.scope, generation: permission.createdRevision,
      connectionEpoch: connection.epoch, before: object.stroke ?? null };
  }

  function changeStickyStroke(target: VisitorStickyAppearanceTarget & { before: string | null }, color: string) {
    const state = runtime.current;
    if (!isVisitorHexColor(color) || writeScope() !== target.scope || state.connection?.epoch !== target.connectionEpoch
      || !canWriteCapability('stickyStroke')
      || !state.snapshot?.contribution?.notes.some(note => note.id === target.id && note.createdRevision === target.generation && note.strokeWritable)
      || state.entries.some(entry => entry.kind !== 'history' && entry.objectId === target.id)) return false;
    const current = state.snapshot.objects.find(object => object.id === target.id && object.type === 'sticky' && !object.locked && !object.groupId);
    if (!current || (current.stroke ?? null) !== target.before) return false;
    if (target.before === color) return true;
    const patch = { stroke: color };
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch };
    return enqueue({ kind: 'note', operation, objectId: target.id, scope: target.scope, stickyAppearanceField: 'stroke',
      original: { generation: target.generation, values: { stroke: target.before }, patch } });
  }

  function stickyStrokeWidthTarget(id: string): (VisitorStickyAppearanceTarget & { before: number | null }) | undefined {
    if (!freshCapability(snapshot, connection, snapshotRead, 'stickyStrokeWidth') || !connection) return;
    const permission = snapshot?.contribution?.notes.find(note => note.id === id && note.strokeWidthWritable);
    const object = snapshot?.objects.find(item => item.id === id);
    if (permission && object) return { id, scope: connection.scope, generation: permission.createdRevision,
      connectionEpoch: connection.epoch, before: object.strokeWidth ?? null };
  }

  function changeStickyStrokeWidth(target: VisitorStickyAppearanceTarget & { before: number | null }, width: number) {
    const state = runtime.current;
    if (!Number.isFinite(width) || width < 0 || width > 32 || writeScope() !== target.scope || state.connection?.epoch !== target.connectionEpoch
      || !canWriteCapability('stickyStrokeWidth')
      || !state.snapshot?.contribution?.notes.some(note => note.id === target.id && note.createdRevision === target.generation && note.strokeWidthWritable)
      || state.entries.some(entry => entry.kind !== 'history' && entry.objectId === target.id)) return false;
    const current = state.snapshot.objects.find(object => object.id === target.id && object.type === 'sticky' && !object.locked && !object.groupId);
    if (!current || (current.strokeWidth ?? null) !== target.before) return false;
    if (target.before === width) return true;
    const patch = { strokeWidth: width };
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch };
    return enqueue({ kind: 'note', operation, objectId: target.id, scope: target.scope, stickyAppearanceField: 'strokeWidth',
      original: { generation: target.generation, values: { strokeWidth: target.before }, patch } });
  }

  function stickyShapeTarget(id: string): (VisitorStickyAppearanceTarget & { before: StickyShapeGeometry }) | undefined {
    if (!freshCapability(snapshot, connection, snapshotRead, 'stickyShape') || !connection) return;
    const permission = snapshot?.contribution?.notes.find(note => note.id === id && note.shapeWritable);
    const object = snapshot?.objects.find(item => item.id === id);
    if (!permission || !object) return;
    const shape = object.shape ?? null;
    if (shape !== null && shape !== 'rectangle' && shape !== 'rounded-rectangle' && shape !== 'ellipse') return;
    return { id, scope: connection.scope, generation: permission.createdRevision, connectionEpoch: connection.epoch,
      before: { shape, w: object.w, h: object.h } };
  }

  function changeStickyShape(target: VisitorStickyAppearanceTarget, before: StickyShapeGeometry, format: StickyFormat) {
    const state = runtime.current;
    if (writeScope() !== target.scope || state.connection?.epoch !== target.connectionEpoch || !canWriteCapability('stickyShape')
      || !state.snapshot?.contribution?.notes.some(note => note.id === target.id && note.createdRevision === target.generation && note.shapeWritable)
      || state.entries.some(entry => entry.kind !== 'history' && entry.objectId === target.id)) return false;
    const current = state.snapshot.objects.find(object => object.id === target.id && object.type === 'sticky' && !object.locked && !object.groupId);
    if (!current || (current.shape ?? null) !== before.shape || current.w !== before.w || current.h !== before.h) return false;
    const proposed = stickyFormatPatch(current, format);
    const patch: StickyShapeGeometry = { shape: format === 'round' ? 'ellipse' : 'rounded-rectangle',
      w: proposed.w ?? current.w, h: proposed.h ?? current.h };
    if (patch.w > 1e6 || patch.h > 1e6) return false;
    if (before.shape === patch.shape && before.w === patch.w && before.h === patch.h) return true;
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch };
    return enqueue({ kind: 'note', operation, objectId: target.id, scope: target.scope, stickyAppearanceField: 'shape',
      original: { generation: target.generation, values: before, patch } });
  }

  function resizeTarget(id: string): CanvasNoteResizeTarget | undefined {
    if (snapshot?.contribution?.noteResize !== true || !connection || snapshotRead?.scope !== connection.scope
      || snapshotRead.connectionEpoch !== connection.epoch) return;
    const observed = snapshot.contribution.notes.find(note => note.id === id)?.createdRevision;
    if (observed !== undefined) return { id, scope: connection.scope, generation: observed, connectionEpoch: connection.epoch };
  }

  function shapeResizeTarget(id: string): VisitorShapeTarget | undefined {
    if (!basicShapesWritable || !connection) return;
    const object = snapshot?.contribution?.basicShapes?.objects.find(shape => shape.id === id);
    if (object) return { id, scope: connection.scope, generation: object.createdRevision, objectType: object.type, connectionEpoch: connection.epoch };
  }

  function shapeColorTarget(id: string) {
    if (shapeColorsWritable) return shapeResizeTarget(id);
  }

  function chooseShapeColor(target: VisitorShapeTarget, field: VisitorShapeColor, before: string | null, color: string) {
    const state = runtime.current;
    if (writeScope() !== target.scope || target.connectionEpoch !== state.connection?.epoch || !canWriteCapability('shapeColors')
      || !isVisitorHexColor(color)) return false;
    const permitted = state.snapshot?.contribution?.basicShapes?.objects.find(item => item.id === target.id);
    if (permitted?.type !== target.objectType || permitted.createdRevision !== target.generation) return false;
    const current = projections(state.snapshot, state.entries, resolvedCreations.current, state.connectorAnchors)
      .find(object => object.id === target.id);
    if (current?.type !== target.objectType || (current[field] ?? null) !== before) return false;
    if (before === color) return true;
    const expected = field === 'fill' ? { fill: before } : { stroke: before };
    const patch = field === 'fill' ? { fill: color } : { stroke: color };
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: target.id, patch };
    return enqueue({ kind: 'note', operation, objectId: target.id, scope: target.scope, objectType: target.objectType, shapeColor: field,
      original: { generation: target.generation, values: expected, patch } });
  }

  function resize(observed: CanvasNoteResizeObservation, geometry: CanvasNoteGeometry) {
    const state = runtime.current;
    const { objectType } = observed;
    const contribution = state.snapshot?.contribution;
    if (writeScope() !== observed.scope || state.snapshotRead?.scope !== observed.scope || !contribution
      || observed.connectionEpoch !== readyEpoch.current || observed.connectionEpoch !== state.connection?.epoch
      || observed.connectionEpoch !== state.snapshotRead.connectionEpoch) return false;
    if (objectType) {
      const shape = contribution.basicShapes?.objects.find(item => item.id === observed.id);
      if (!canWriteObject(objectType) || observed.connectionEpoch !== state.connection?.epoch || shape?.type !== objectType
        || shape.createdRevision !== observed.generation) return false;
    } else if (contribution.noteResize !== true
      || contribution.notes.find(note => note.id === observed.id)?.createdRevision !== observed.generation) return false;
    const expected = noteGeometry(observed.geometry);
    const patch = noteGeometry(geometry);
    const { x, y, w, h } = patch;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e8 || Math.abs(y) > 1e8
      || !Number.isFinite(w) || !Number.isFinite(h) || w > 1e6 || h > 1e6
      || (w !== expected.w && w < 16) || (h !== expected.h && h < 16)
      || (expected.x === x && expected.y === y && expected.w === w && expected.h === h)) return false;
    const operation = { id: crypto.randomUUID(), kind: 'update' as const, objectId: observed.id, patch };
    const round = !objectType && state.snapshot?.objects.find(item => item.id === observed.id)?.shape === 'ellipse';
    return enqueue({ kind: 'note', operation, objectId: observed.id, scope: observed.scope, objectType,
      original: { generation: observed.generation, values: expected, patch, round } });
  }

  const appendSticky: NonNullable<CanvasProps['appendSticky']> = (id, savedText, signal, observed) => {
    const { snapshot: live, connection: peer, snapshotRead: read, entries: pending } = runtime.current;
    if (signal.aborted || !observed || !live?.contribution?.noteRichText || !peer || !writeScope()
      || peer.epoch !== observed.epoch || peer.epoch !== readyEpoch.current
      || read?.connectionEpoch !== peer.epoch || read.scope !== peer.scope) return;
    const granted = live.contribution.notes.find(note => note.id === id);
    const expected = typeof observed.generation === 'number' ? observed.generation : resolvedCreations.current.get(observed.generation);
    const source = live.objects.find(object => object.id === id);
    if (!granted?.richTextWritable || granted.createdRevision !== expected || source?.type !== 'sticky'
      || source.locked || source.groupId || source.text !== savedText
      || pending.some(entry => entry.kind !== 'history' && entry.objectId === id)) return;
    const scene = projections(live, pending, resolvedCreations.current, runtime.current.connectorAnchors);
    if (source.frameParentId && isGridArea(scene.find(object => object.id === source.frameParentId))) return;
    const x = nextStickyX(source, scene);
    if (scene.some(object => object.locked && isGridArea(object)
      && object.x < x + source.w && object.x + object.w > x
      && object.y < source.y + source.h && object.y + object.h > source.y)) return;
    const note: BoardObject = {
      id: crypto.randomUUID(), type: 'sticky', text: '', x, y: source.y, w: source.w, h: source.h,
      color: objectBodyFill(source),
      ...(source.shape === 'ellipse' && canWriteCapability('roundNotes') && { shape: 'ellipse' }),
    };
    if (send({ id: crypto.randomUUID(), kind: 'create', object: note })) return note;
  };

  function stickyCreationSize() {
    const saved = runtime.current.confirmedSize;
    if (!saved || snapshot?.contribution?.noteResize !== true || snapshot.board.id !== saved.boardId
      || snapshotRead?.scope !== saved.scope || connection?.scope !== saved.scope || writeScope() !== saved.scope) return;
    // Use this render's capability. The connection ref is refreshed after the palette renders.
    const { w, h, shape } = saved.size;
    return shape && !roundNotesWritable ? { w, h } : saved.size;
  }

  function historyAction(kind: VisitorNoteHistoryAction) {
    const state = runtime.current;
    const { snapshot: live, connection: peer } = state;
    if (state.inFlight || state.blocked || state.entries.length || !live?.contribution?.writable || !peer?.writable
      || state.snapshotRead?.scope !== peer.scope || state.snapshotRead.sequence < state.historyReadMinimum) return false;
    const targetOperationId = live.contribution.history?.[kind];
    if (!targetOperationId) return false;
    const target = historyTarget(live, kind);
    const capability = commandCapability(target);
    if (capability && !canWriteCapability(capability)) return false;
    state.entries.push({ kind: 'history', command: { id: crypto.randomUUID(), kind, targetOperationId, ...target }, scope: peer.scope, ...target });
    setNotice('');
    publish();
    void drain();
    return true;
  }

  function rejects(entry: Pending, error: VisitorRequestError) {
    const state = runtime.current;
    if (entry.kind === 'history') {
      state.entries = state.entries.filter(item => item !== entry);
      state.historyReadMinimum = refresh(true);
      const notice = entry.removeNote && error.code === 'visitor_note_removal_unavailable'
        ? 'Ce post-it n’est plus disponible pour la restauration.' : 'L’historique a changé. Relisez le tableau avant de réessayer.';
      setNotice(error.code === 'visitor_private_workshop' || error.code === 'visitor_free_text_style_unavailable'
        || error.code === 'presentation_outline_step_hidden' ? noticeFor(error, entry.objectType) : notice);
      publish();
      return;
    }
    if (entry.kind === 'removal') {
      state.entries = state.entries.filter(item => item !== entry);
      setNotice(error.code === 'visitor_note_removal_unavailable' ? 'Ce post-it est protégé et ne peut pas être supprimé pendant la visite.'
        : noticeFor(error));
      publish();
      refresh();
      return;
    }
    const shapeValueConflict = (entry.objectType === 'rect' || entry.objectType === 'ellipse')
      && error.status === 409 && error.code === 'visitor_note_changed';
    const connectorValueConflict = entry.kind === 'connector-style' && error.status === 409 && error.code === 'visitor_note_changed';
    const freeTextStyleConflict = entry.kind === 'note' && entry.freeTextStyle && entry.original
      && error.status === 409 && error.code === 'visitor_note_changed' ? Object.keys(entry.original.patch)[0] : undefined;
    const freeTextStyleUnavailable = entry.freeTextStyle && error.code === 'visitor_free_text_style_unavailable';
    const appearanceConflict = entry.stickyAppearanceField && (error.status === 403 || error.code === 'visitor_note_changed'
      || error.code === 'visitor_note_tags_unavailable' || error.code === 'visitor_note_stroke_unavailable' || error.code === 'visitor_note_shape_unavailable');
    const rejected = state.entries.filter(item => item.kind !== 'history' && item.objectId === entry.objectId && !item.receipt
      && (!shapeValueConflict || (item.objectType === entry.objectType && item.shapeColor === entry.shapeColor))
      && (!freeTextStyleConflict || item.kind === 'note' && item.freeTextStyle && item.original && Object.hasOwn(item.original.patch, freeTextStyleConflict))
      && (!freeTextStyleUnavailable || item.freeTextStyle)
      && (!appearanceConflict || item.stickyAppearanceField === entry.stickyAppearanceField)
      && (!connectorValueConflict || item.connectorField === entry.connectorField));
    const text = latestPendingText(rejected.filter(item => item.kind === 'note'));
    if (text !== undefined) setDraft(text);
    const label = latestPendingConnectorLabel(rejected);
    if (label !== undefined) setConnectorDraft(label);
    state.entries = state.entries.filter(item => !rejected.includes(item));
    const conflict = error.status === 404 || (error.status === 409 && error.code !== 'visitor_private_workshop');
    for (const item of rejected) if (item.kind === 'rich-text') item.complete(conflict ? 'conflict' : false);
    setNotice(appearanceConflict ? (entry.stickyAppearanceField === 'tags' ? 'Les étiquettes ont changé. Vérifiez la note avant de réessayer.'
        : entry.stickyAppearanceField === 'shape' ? 'Le format a changé. Vérifiez la note avant de réessayer.'
        : 'Le contour a changé. Vérifiez la note avant de réessayer.')
      : entry.kind === 'connector-style' && error.code !== 'visitor_private_workshop'
        ? 'Le réglage du connecteur n’a pas été enregistré. Sélectionnez sa version actuelle pour reprendre.'
        : noticeFor(error, entry.objectType));
    publish();
    refresh();
  }

  async function drain() {
    const state = runtime.current;
    const { snapshot: live, connection: peer, controller } = state;
    if (state.inFlight || state.blocked || controller.signal.aborted || !live?.contribution?.writable || !peer?.writable) return;
    const entry = state.entries.find(item => !item.receipt);
    if (!entry || entry.scope !== peer.scope) return;
    const resize = entry.kind === 'note' && entry.original && 'w' in entry.original.patch ? entry.original : undefined;
    const textStyle = entry.kind === 'note' && entry.textStyle;
    const richText = entry.kind === 'rich-text';
    const { objectType, shapeColor, freeTextStyle, stickyAppearanceField } = entry;
    const capability = pendingCapability(entry, live);
    if ((resize || textStyle || richText || objectType || entry.removeNote || entry.stickyAppearanceField) && state.snapshotRead?.scope !== peer.scope) return;
    if ((!objectType && resize && live.contribution.noteResize !== true) || (textStyle && !freeTextStyle && live.contribution.noteTextStyle !== true)
      || (capability && !hasCapability(live, capability)) || (richText && !objectType && live.contribution.noteRichText !== true)) {
      rejects(entry, new VisitorRequestError(403));
      void drain();
      return;
    }
    if (capability && !canWriteCapability(capability)) return;
    if (entry.kind === 'connector' && !validConnector(state.connectorAnchors, entry.command.from, entry.command.to)) {
      rejects(entry, new VisitorRequestError(409));
      void drain();
      return;
    }
    if (entry.kind === 'connector-style' && !validConnectorStyle(live, state.connectorAnchors, entry.command)) {
      rejects(entry, new VisitorRequestError(409));
      void drain();
      return;
    }
    if (entry.kind === 'note' && !entry.command && entry.original) {
      const observedGeneration = entry.original.generation;
      const generation = typeof observedGeneration === 'number' ? observedGeneration : resolvedCreations.current.get(observedGeneration);
      if (generation === undefined) {
        rejects(entry, new VisitorRequestError(404));
        void drain();
        return;
      }
      entry.command = { id: entry.operation.id, kind: 'update', objectId: entry.objectId,
        expectedCreatedRevision: generation, expected: entry.original.values, patch: entry.original.patch, objectType, shapeColor, freeTextStyle, stickyAppearanceField };
    }
    if (entry.kind === 'rich-text' && !entry.command) {
      const observed = entry.generation;
      const incarnation = typeof observed === 'number' ? observed : resolvedCreations.current.get(observed);
      if (incarnation === undefined) {
        rejects(entry, new VisitorRequestError(404));
        void drain();
        return;
      }
      let observedRevision = typeof observed === 'number' ? entry.request.observedRevision : Math.max(entry.request.observedRevision, incarnation);
      const precedingReceipt = entry.precedingText?.receipt;
      // The editor saw this plain-text change optimistically. An adjacent receipt proves which change it saw.
      if (precedingReceipt?.createdRevision === incarnation && precedingReceipt.revision === observedRevision + 1) {
        observedRevision = precedingReceipt.revision;
      }
      entry.command = { ...entry.request, expectedCreatedRevision: incarnation, observedRevision };
    }
    if (!entry.command) return;
    state.inFlight = entry;
    try {
      const receipt = await visitorRequest<NoteReceipt>('/notes', 'POST', entry.command,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), live.linkId, entry.scope);
      if (controller.signal.aborted || !state.entries.includes(entry)) return;
      if (receipt.operationId !== entry.command.id || typeof receipt.objectId !== 'string'
        || (entry.kind !== 'history' && receipt.objectId !== entry.objectId)
        || !Number.isSafeInteger(receipt.revision) || !Number.isSafeInteger(receipt.createdRevision)
        || (((resize || textStyle || objectType || stickyAppearanceField) && entry.command.kind === 'update'
          || entry.command.kind === 'rich-text' || entry.command.kind === 'delete')
          && receipt.createdRevision !== entry.command.expectedCreatedRevision)) throw new Error('Invalid note receipt');
      const shapeGeometry = stickyAppearanceField === 'shape' ? receipt.stickyGeometry : undefined;
      if (stickyAppearanceField === 'shape' && (!shapeGeometry || ![null, 'rectangle', 'rounded-rectangle', 'ellipse'].includes(shapeGeometry.shape)
        || ![shapeGeometry.w, shapeGeometry.h].every(dimension => Number.isFinite(dimension) && dimension >= 0 && dimension <= 1e6))) {
        throw new Error('Invalid sticky geometry receipt');
      }
      if (shapeGeometry && entry.kind === 'note' && entry.command.kind === 'update') {
        const requested = entry.command.patch;
        if (!('shape' in requested) || shapeGeometry.shape !== requested.shape || shapeGeometry.w !== requested.w || shapeGeometry.h !== requested.h) {
          throw new Error('Invalid sticky geometry receipt');
        }
      }
      entry.receipt = receipt;
      if (shapeGeometry && state.connection?.scope === entry.scope && state.snapshotRead?.scope === entry.scope
        && state.snapshot?.linkId === live.linkId && state.snapshot.contribution?.noteResize === true) {
        state.confirmedSize = shapeGeometry.w >= 16 && shapeGeometry.h >= 16
          ? { boardId: live.board.id, scope: entry.scope, size: { w: shapeGeometry.w, h: shapeGeometry.h,
            ...(shapeGeometry.shape === 'ellipse' && { shape: 'ellipse' }) } } : undefined;
      }
      delete entry.uncertain;
      if (entry.kind === 'note' && entry.acceptTags) {
        entry.acceptTags();
        delete entry.acceptTags;
      }
      if (entry.kind === 'note' && entry.creation) {
        resolvedCreations.current.set(entry.creation, receipt.createdRevision);
        if (entry.operation.kind === 'create' && (entry.operation.object.type === 'sticky' || entry.operation.object.type === 'text')) {
          const first = firstToolbarCreations.current.get(entry.creation);
          if (first === undefined || first === receipt.createdRevision) {
            confirmedToolbarCreations.current.set(entry.objectId, { creation: entry.creation, generation: receipt.createdRevision });
          }
        }
      }
      if (stickyAppearanceField !== 'shape' && !objectType && resize && 'w' in resize.patch && 'w' in resize.values && resize.patch.w >= 16 && resize.patch.h >= 16
        && (resize.values.w !== resize.patch.w || resize.values.h !== resize.patch.h)
        && state.connection?.scope === entry.scope && state.snapshotRead?.scope === entry.scope && state.snapshot?.linkId === live.linkId
        && state.snapshot.contribution?.noteResize === true) {
        state.confirmedSize = { boardId: live.board.id, scope: entry.scope, size: { w: resize.patch.w, h: resize.patch.h,
          ...(resize.round && { shape: 'ellipse' }) } };
      }
      reconcile();
      publish();
      confirmed(receipt.revision);
    } catch (error) {
      if (controller.signal.aborted || !state.entries.includes(entry)) return;
      if (error instanceof VisitorRequestError && error.status === 401) {
        controller.abort();
        ended();
      } else if (error instanceof VisitorRequestError && error.status < 500 && error.status !== 429) rejects(entry, error);
      else {
        entry.uncertain = true;
        state.blocked = true;
        setRetryable(true);
        setNotice('La confirmation de la modification est en attente.');
        publish();
        refresh();
      }
    } finally {
      if (runtime.current.controller === controller) {
        state.inFlight = undefined;
        if (!controller.signal.aborted) void drain();
      }
    }
  }

  function reconcile() {
    const state = runtime.current;
    const revision = state.snapshot?.revision;
    if (revision !== undefined) state.entries = state.entries.filter(entry => {
      if (!entry.receipt || entry.receipt.revision > revision) return true;
      if (entry.kind === 'rich-text') entry.complete(true);
      return false;
    });
  }

  function discardUnavailableWrites() {
    const state = runtime.current;
    const endpointsCurrent = freshCapability(state.snapshot, state.connection, state.snapshotRead, 'connectors');
    const connectorStylesCurrent = freshCapability(state.snapshot, state.connection, state.snapshotRead, 'connectorStyles');
    function unavailable(entry: Pending) {
      const capability = pendingCapability(entry, state.snapshot);
      return capability && !entry.receipt && (!hasCapability(state.snapshot, capability)
        || capability === 'pen' && state.snapshot?.contribution?.pen?.writable === false
        || entry.kind === 'connector' && endpointsCurrent && !validConnector(state.connectorAnchors, entry.command.from, entry.command.to)
        || entry.kind === 'connector-style' && connectorStylesCurrent
          && !validConnectorStyle(state.snapshot, state.connectorAnchors, entry.command));
    }
    const discarded = state.entries.filter(unavailable);
    if (!discarded.length) return;
    if (state.inFlight && unavailable(state.inFlight)) {
      state.controller.abort();
      state.controller = new AbortController();
      state.inFlight = undefined;
    }
    if (discarded.some(entry => entry.uncertain)) {
      state.blocked = false;
      setRetryable(false);
    }
    state.entries = state.entries.filter(entry => !unavailable(entry));
    const text = latestPendingText(discarded.filter(entry => entry.kind === 'note'));
    if (text !== undefined) setDraft(text);
    const label = latestPendingConnectorLabel(discarded);
    if (label !== undefined) setConnectorDraft(label);
    for (const entry of discarded) if (entry.kind === 'rich-text') entry.complete('conflict');
    setNotice(discarded.some(entry => entry.roundCreation)
      ? 'La création de post-it ronds n’est plus disponible.'
      : discarded.some(entry => entry.removeNote)
      ? 'La suppression des post-it n’est plus disponible.'
      : discarded.some(entry => entry.connectorField)
      ? 'Les réglages du connecteur ne sont plus disponibles.'
      : discarded.some(entry => entry.objectType === 'connector')
      ? 'Les extrémités ont changé ou la création de connecteurs est indisponible.'
      : discarded.some(entry => entry.stickyAppearanceField === 'shape')
      ? 'Le format n’est plus disponible.'
      : discarded.some(entry => entry.stickyAppearanceField === 'stroke' || entry.stickyAppearanceField === 'strokeWidth')
      ? 'Le contour n’est plus disponible.'
      : discarded.some(entry => entry.stickyAppearanceField === 'tags')
      ? 'Les étiquettes ne sont plus disponibles.'
      : discarded.some(entry => entry.freeTextStyle)
      ? 'Le réglage du texte n’est plus disponible.'
      : discarded.some(entry => entry.objectType === 'text')
      ? 'La contribution au texte libre est indisponible.'
      : discarded.every(entry => entry.shapeColor) && hasCapability(state.snapshot, 'basicShapes')
        ? 'La modification des couleurs est indisponible.' : 'La contribution aux formes est indisponible.');
  }

  const linkId = snapshot?.contribution ? snapshot.linkId : undefined;

  useLayoutEffect(() => {
    const state = runtime.current;
    state.controller = new AbortController();
    return () => {
      state.controller.abort();
      const label = latestPendingConnectorLabel(state.entries);
      if (label !== undefined) setConnectorDraft(current => current ?? label);
      for (const entry of state.entries) if (entry.kind === 'rich-text') entry.complete(false);
      state.entries = [];
      state.scope = undefined;
      state.inFlight = undefined;
      state.blocked = false;
      state.historyReadMinimum = 0;
      state.confirmedSize = undefined;
    };
  }, [linkId]);

  useLayoutEffect(() => {
    const state = runtime.current;
    state.snapshot = snapshot;
    state.connection = connection;
    state.snapshotRead = snapshotRead;
    state.connectorAnchors = connectorAnchors;
    const scopeReplaced = Boolean(connection && state.scope && state.scope !== connection.scope);
    if (scopeReplaced) {
      state.controller.abort();
      state.controller = new AbortController();
      state.inFlight = undefined;
    }
    if (!linkId || scopeReplaced || snapshot?.contribution?.noteResize !== true) state.confirmedSize = undefined;
    if (!linkId || scopeReplaced) {
      confirmedToolbarCreations.current.clear();
      const text = scopeReplaced ? latestPendingText(state.entries) : undefined;
      const label = latestPendingConnectorLabel(state.entries);
      if (label !== undefined) setConnectorDraft(current => current ?? label);
      for (const entry of state.entries) if (entry.kind === 'rich-text') entry.complete(false);
      state.entries = [];
      state.blocked = false;
      state.historyReadMinimum = 0;
      setRetryable(false);
      setNotice(text === undefined ? '' : 'Votre texte n’a pas été enregistré.');
      if (!linkId) setDraft(null);
      else if (text !== undefined) setDraft(current => current ?? text);
    }
    if (connection) state.scope = connection.scope;
    if (snapshot && snapshotRead?.scope === state.scope && (confirmedToolbarCreations.current.size
      || state.entries.some(entry => entry.kind === 'note' && entry.creation && !entry.receipt))) {
      const liveNotes = new Map([...(snapshot.contribution?.notes ?? []), ...(snapshot.contribution?.freeText?.objects ?? [])]
        .map(note => [note.id, note.createdRevision]));
      for (const entry of state.entries) {
        if (entry.kind !== 'note' || !entry.creation || entry.receipt || firstToolbarCreations.current.has(entry.creation)) continue;
        const observed = liveNotes.get(entry.objectId);
        if (observed !== undefined) firstToolbarCreations.current.set(entry.creation, observed);
      }
      for (const [id, confirmed] of confirmedToolbarCreations.current) {
        if (snapshot.revision >= confirmed.generation && liveNotes.get(id) !== confirmed.generation) confirmedToolbarCreations.current.delete(id);
      }
    }
    const length = state.entries.length;
    if (!snapshot?.contribution?.freeText || !snapshot?.contribution?.basicShapes || !snapshot.contribution.shapeColors
      || state.entries.some(entry => entry.objectType === 'connector' || entry.objectType === 'pen' || entry.removeNote || entry.roundCreation || entry.freeTextStyle || entry.stickyAppearanceField)) discardUnavailableWrites();
    reconcile();
    if (length !== state.entries.length || !state.entries.length && entries.length) publish();
    void drain();
  }, [connection, connectorAnchors, linkId, snapshot, snapshotRead]);

  function retry() {
    const entry = runtime.current.entries.find(item => !item.receipt);
    const capability = entry && pendingCapability(entry, runtime.current.snapshot);
    if (capability && !canWriteCapability(capability)) return;
    runtime.current.blocked = false;
    setRetryable(false);
    setNotice('');
    void drain();
  }

  function preserveDraft(text: string) {
    if (!runtime.current.snapshot?.contribution) return;
    setDraft(text);
    setNotice('Votre texte n’a pas été enregistré.');
  }

  const history = snapshot?.contribution?.history;
  // Une modification d’une autre personne ne retarde pas l’historique : le serveur vérifie la dernière action de cette visite.
  const canUseHistory = Boolean(writable && !retryable && !entries.length && snapshot && connection
    && snapshotRead?.scope === connection.scope && snapshotRead.sequence >= runtime.current.historyReadMinimum);
  const confirmingDestructiveWrite = entries.some(entry => entry.kind === 'history' || entry.kind === 'removal');
  function capabilityReady(capability: NegotiatedCapability | undefined) {
    if (capability === 'shapeColors') return shapeColorsWritable;
    if (capability === 'basicShapes') return basicShapesWritable;
    if (capability === 'connectors') return connectorsWritable;
    if (capability === 'connectorStyles') return connectorStylesWritable;
    if (capability === 'noteRemoval') return noteRemovalWritable;
    if (capability === 'roundNotes') return roundNotesWritable;
    if (capability === 'pen') return penWritable;
    if (capability === 'freeTextStyle') return freeTextStyleWritable;
    if (capability === 'stickyTagsHistory' || capability === 'stickyTags' || capability === 'stickyStrokeHistory' || capability === 'stickyStroke' || capability === 'stickyStrokeWidthHistory' || capability === 'stickyStrokeWidth' || capability === 'stickyShapeHistory' || capability === 'stickyShape') return writable && freshCapability(snapshot, connection, snapshotRead, capability);
    return capability !== 'freeText' || freeTextWritable;
  }
  const retryEntry = entries.find(entry => !entry.receipt);
  const retryNeedsFreshProjection = Boolean(retryEntry && !capabilityReady(pendingCapability(retryEntry, snapshot)));
  return { objects, writable: writable && !retryable && !confirmingDestructiveWrite, send, canMove, canEditText, generation, retry, retryable, notice, draft, reportInteractionError: setNotice,
    freeTextAvailable, freeTextWritable, freeTextStyleWritable, basicShapesAvailable, basicShapesWritable, shapeColorsAvailable, retryNeedsFreshProjection, richTextWritable, beginRichText,
    connectorsAvailable, connectorsWritable, connectorAnchors, connect,
    connectorStylesAvailable, connectorStyleTarget, changeConnectorStyle, connectorDraft,
    preserveConnectorDraft: setConnectorDraft, clearConnectorDraft: () => setConnectorDraft(null),
    noteRemovalAvailable, noteRemovalTarget, removeNote, stickyTagsTarget, stickyTagsPending, changeStickyTags, stickyStrokeTarget, changeStickyStroke, stickyStrokeWidthTarget, changeStickyStrokeWidth, stickyShapeTarget, changeStickyShape,
    penAvailable, penWritable, roundNotesWritable,
    history, historyAction, canUndo: canUseHistory && Boolean(history?.undo) && capabilityReady(commandCapability(historyTarget(snapshot, 'undo'))),
    canRedo: canUseHistory && Boolean(history?.redo) && capabilityReady(commandCapability(historyTarget(snapshot, 'redo'))),
    noteStyleTarget, noteColorTarget, chooseColor, changeTextStyle,
    resizeTarget, shapeResizeTarget, shapeColorTarget, chooseShapeColor, resize, stickyCreationSize, appendSticky,
    toolbarGeneration, preserveDraft, clearDraft: () => setDraft(null) };
}
