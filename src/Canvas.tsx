import { writtenPrefix } from '../server/former-name.mjs';
import { heavyPicture } from './images/heavy-picture.ts';
import { picturePixelLimit } from '../server/picture-size.mjs';
import { lazy, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ClipboardEvent as ReactClipboardEvent, CSSProperties, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent } from 'react';
import type { BoardObject, BoardOperation, CanvasContextRequest, CanvasCreationShortcut, CanvasNoteGeneration, CanvasPlacement, CanvasPlacementKind, CanvasProps, CommentPlace, LinkedCellLink, ObjectType, Point, Presence, ReactionKind, DrawnShape, ShapeKind,
  ConnectorDropDraft, PrototypeCanvasLink, StickyGeometry, StickyReactionCount, SyncedCopyContent, SyncedFramePreview, Tool, BoardView } from './model';
import { ConnectorDropPalette } from './ConnectorDropPalette';
import { shownPlaces } from './copy-place';
import { isDropTarget, linkedChoiceObject, type LinkedChoice } from './linked-choices';
import { blankCopy, droppedObject } from './linked-object';
import { videoTileColors, videoTileLayout } from './board-video-tile';
import type { PrivateDrawing } from './facilitation/PrivatePicture';
import { drawFileTile } from './files/draw-file-tile';
import { isFileTile } from './files/file-tiles';
import FileUploads, { type FileUploadsHandle } from './files/FileUploads';
import Minimap from './Minimap';
import type { SnowHandle } from './snow/Snow';
import type { SnowGround } from './snow/snowbanks';
import type { MinimapHandle } from './Minimap';
import { rasterSize } from './board-export/export-choice';
import { boardBackgrounds, type BoardPaper, defaultBoardBackground } from './board-background';
import { bpmnContains, bpmnObjectGeometry, isBpmnShape, type BpmnGeometry } from './bpmn-shape';
import { chartStyle, layoutBoardChart } from './board-chart-geometry';
import { readBoardChart } from './board-chart-view';
import { documentPreviewStyle, layoutDocumentPreview } from './board-document-preview';
import { hoveredLineColor, newLineInk, paintOn, selectionColor } from './board-ink';
import { defaultBrushPresets, resolveBrushPreset } from './brush-settings';
import { defaultEraser } from './drawing/eraser-settings';
import { cutStroke, pieceGeometry, sameTrace } from './drawing/stroke-cut';
import { cardMirrorContentChanged, cardMirrorSource, isCardMirror, resolveCardMirror } from './card-mirrors';
import { hasImageCaption, imageCaptionBand, imageCaptionHidden, imageCaptionLayout } from './image-caption';
import { type CellTextObject, canvasInk as INK, hasAutomaticInk, inkOnFill, creationInk, creationShapeStyle, labelInkAppearance, memberShapeStyle, newTexts, objectBodyFill, orderObjects, overlaidColor, ownInk, paintedAreas, paperUnder, renderedLabelColor, roomForText, textBackgroundInk, textStyle, titleOnFill } from './canvas-object-style';
import { codeBlockColors, codeBlockMetrics, layoutCodeBlock } from './code-block';
import { alignMovement, buildAlignmentTargets, type AlignmentGuide, type AlignmentTargets, type GuideBox } from './alignment-guides';
import { connectionGeometry, connectionPointAt as pointAlongLine, connectionLabelArea, connectionLabelBackground, connectionLabelStyle, connectionLanePair,
  connectionLineBounds, connectionMidpoint, connectionStrokeHit, invalidateConnectionLanes, isConnectionLine as lineObject,
  layoutConnectionLabel, lineCorners, reuseConnectionLanes } from './connection-line';
import { bendGrip, draggedBend } from './line-bend';
import { routeMotion } from './motions/route-motion';
import { canShapeConnector, segmentAt, segmentReach, shapedConnector, steppedConnector, type HeldSegment } from './shape-connector';
import { draggedLabelPosition, lineLabelArea } from './line-label-drag';
import { framePreviewDrawing, linkedCellLinks, syncedCellFormatMap } from './synced-frame-preview';
import { createFollowedCamera, type Camera } from './live-playback/followed-view';
import { revealedPoints } from './live-playback/laser';
import type { Track } from './live-playback/track';
import { laserBatchInterval, laserPointLimit, laserTrailOpacity, pruneLaserTrails, updateLaserTrails, type VisibleLaserTrail } from './laser-trail';
import { foldedBranches, hiddenMembersOfSelectedGroups } from './arrange';
import { areaMemberLimit, areaUpdates, createArea, frameDropParent, frameLayoutGuard, frameMoveSelection, frameObjectDropGuard, frameTranslation, prepareAreaDrag, resizeArea, resolveAreaDrag, selectionFrameDropParents, type AreaDrag, type AreaDrop, type AreaScene } from './frame-layout';
import { underCoverNotice } from './outline/covers';
import { boardAreaScene, placedBoardMembers } from './board-areas';
import { coveredByGrid } from './grid-cover';
import { fitToView } from './view-fit';
import { isCompactBoard, isTouchScreen } from './use-compact-board';
import { canOrganizeGridNote, gridAreaInsertionIndex, gridAreaSnapshot, isGridArea, type GridAreaObject } from './grid-area';
import { carriedOthers, gridAreaLimit, layoutGridArea, widthOfOthers } from '../server/grid-area-layout.mjs';
import { gridAbove, othersOf, overGrid, wideForGridNotice } from './grid-others';
import { frameAppearance, frameBox, frameContentTop, frameOutlineDash, frameTitleBox, frameTitleInside, frameTitleText, gridTitleBand, newFrameStyle, shownFrame, titledFrameBox } from '../server/frame-appearance.mjs';
import { isShapeRotationTarget, rotatedShapeBounds, rotateShapePoint, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { growText, resizeText, type TextGrip } from './text-resize';
import { constrainFrameCamera, frameLockMinimumZoom } from './frame-camera-lock';
import { canvasBoundsContainPoint, canvasBoundsContainTarget, places } from './canvas-bounds';
import { inside, unaimedPlace } from './unaimed-place';
import { createCanvasImages } from './canvas-images';
import type { PageIcon } from './icon-library/pdf-icons';
import { coverBudget, hidesTexts, labelCovers, recordTexts, textBox, textInside, type PageText } from './pdf-text';
import { drawPlacedEmoji, placedEmoji } from './emoji/placed-emojis';
import { loadPlacedIcons, onPlacedIcons, placedIcon, strokePlacedIcon, wholeIconPlace } from './icon-library/placed-icons';
import { isGifUrl, stillImage } from './images/gif';
import { createMovingImages, type MovingImages } from './images/moving-images';
import { encodeCanvas } from './encode-canvas';
import { localImageDropBatchLimit } from './board-files';
import { isLocalImageType } from './image-formats';
import { edgeScrollDelay, edgeScrollSpeed, leaveEdges, type LeftEdges } from './edge-scroll';
import { snapGridMove, snapGridPoint, visibleGridSpacing, type GridStyle } from './grid-settings';
import { deriveMindMapBranches, isMindMapNode, type MindMapRelation } from './mind-map';
import { mindMapBranchIds, mindMapNeighbour, resizedMindMapBox, type MindMapSide } from './mind-map-tools/branch-layout';
import { branchDrag, branchTarget, type BranchDrag } from './mind-map-tools/attach-branch';
import MindMapTools, { type MindMapToolsHandle } from './mind-map-tools/MindMapTools';
import { alignedLeft, drawLineMark, drawLineMarks, drawTextLine, forgetLineWidths, lineWidth, remember, writesText } from './distant-text';
import { stickyTagBadgeStyle, stickyTagChips, stickyTagsAt, stickyTagTop, tagChipOutline } from './sticky-tag-badge';
import { stickyTagKey } from './sticky-tags';
import CanvasHint, { type CanvasHintHandle, type Hint } from './CanvasHint';
import CaptionPencil, { type CaptionPencilHandle, type CaptionTarget } from './images/CaptionPencil';
import NoteReactionButton, { type NoteCorner } from './NoteReactionButton';
import { drawReactionPills, pillHeight, pillMinimumZoom, pillsBelow, pillStart, showsPills } from './note-reaction-pills';
import type { HoverHandle } from './use-hover-target';
import { canViewImage } from './images/ImageViewer';
import TagChip from './TagChip';
import { stickyTextBox, stickyTextFont, stickyTextLayout } from './sticky-text-layout';
import { fadeLongText } from './note-overflow';
import { hidesText } from './plain-text-lines.ts';
import { forwardWheel } from './wheel-over-canvas.ts';
import { defaultStickyColor, defaultStickyDimensions, followingNotes, roundedSticky, stickyBorderInk, stickySize } from './sticky-appearance';
import { isReturnedTouch, watchPinch } from './touch/pinch-handover';
import { isPinch, noteWheelDevice, wheelGesture, wheelNotches, type WheelGesture } from './wheel-device';
import { nearbyStickyPaper } from './sticky-proximity';
import StickyPalette, { type StickyChoice } from './StickyPalette';
import TextPalette, { type TextChoice } from './TextPalette';
import CommentPins, { type CommentAim, type CommentPinsHandle } from './board-panels/CommentPins';
import { commentCursor } from './board-panels/comment-cursor';
import { pointPinSpot } from './board-panels/comment-pin-layout';
import { commentAnchor, commentPoint, placeLeftBy, type CommentAnchor } from './board-panels/comment-threads';
import type { PlacementPointer } from './use-placement-drag';
import { appendStickySketchPoint, eraseStickySketchStroke, pointOnStickySketch, projectStickySketch,
  sketchInk, stickySketchStrokeWidth } from './sticky-sketch';
import type { SketchPoint, StickySketch } from '../server/sticky-sketch.mjs';
import { directedParts, lineAlign, lineDirections, readsRightToLeft, withDirection, writesRightToLeft } from './bidi';
import { clearRichCanvasLayouts, drawRichCanvasText, followCaret, moveRichCanvasCaret, preloadRichCanvasFonts, readRichCanvasTextLayout,
  fittedMindMapNode, fittedTextHeight, plainCanvasBaseline, plainCanvasLines, plainLabelFormat, readRichCanvasTextLinkRegions, richCanvasCaret, richCanvasOffsetAt, richCanvasSelectionBoxes,
  resizedMindMapNode, textBoxHeight } from './board-rich-text-canvas';
import { frameTitleLine } from './frame-title-line';
import { drawAiMark } from './ai/ai-mark';
import { isAiObject } from '../server/ai/object-mark.mjs';
import { drawLastEditorBadges, type LastEditorBadge } from './last-editor-badge';
import { normalizeBoardRichTextLines } from './board-rich-text-layout';
import { isEditableRichTextLabelType, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import BoardRichTextLinks from './BoardRichTextLinks';
import { BoardRichTextToolbar } from './BoardRichTextToolbar';
import { boardRichTextLinks } from './board-rich-text-links';
import { rebaseBoardRichTextDraft } from './board-rich-text-draft';
import { cutFromPaste, cutPasteNotice } from './pasted-length';
import { objectTextLimit } from './text-edit-merge';
import { createBoardRichTextFragment, pasteBoardRichTextFragment } from './board-rich-text-fragment';
import { maskedInvitationNotice, withoutSecretLinks } from './links/link-card';
import { readStyledEditorPaste, styledPiece } from './styled-paste';
import { readRichTextFragment, writeRichTextFragment } from './board-rich-text-fragment-clipboard';
import { applyBoardRichTextSelectionStyle, sampleBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch } from './board-rich-text-selection';
import { changeBoardRichTextListWithKey, pasteBoardRichTextList, toggleBoardRichTextList, touchesBoardRichTextList } from './board-rich-text-list-edit';
import { bareFigure, figureDetails, isFigure, shownShape } from './figure-shapes';
import { centersShapeLabel, outsideLabelBounds, shapeLabelArea, shapeLabelInset, shapeVertices, withOutsideLabel } from './shape-geometry';
import { isCreationClick, shapeDimensionHint } from './shape-dimensions';
import { recognizeSmartStroke } from './smart-stroke';
import { serializeTableText } from './table';
import type { TableContentChange } from './table-structure';
import { layoutTable, rangesMeet, writeTableStyle, type TableCell, type TableCellBox } from './table-style';
import { previewTable, scaledTable, settleTable, squeezedTable } from './table-size';
import { cellFont, cellRules, tableFontFormats, type CellLook } from './table-cell-format';
import { gridView } from './dynamic-table/dynamic-table-style';
import { shownWords, type TableWords } from './table-cells/table-words';
import { completeWebAddress } from './links/web-address';
import { drawExportedTable, exportedTable, lanesLast, paperUnderName } from './dynamic-table/exported-table';
import DynamicTableLayer, { pickedCell } from './dynamic-table/DynamicTableLayer';
import { calculatedColumn, checkedCell, chooseValue, dynamicStyleOf, isCheckValue, overlayView } from './dynamic-table/dynamic-table';
import TableCellLayer from './table-cells/TableCellLayer';
import { cellLinkInk, cellLinks, linkedLines, tableCellLinks, type CellLink, type LinePart } from './table-cells/table-cell-links';
import { stuckTable, underStuck, type StuckTable } from './table-view';
import { carriedPlaces, landingOnTables, tableContents, tablePoint } from './table-contents';
import TableTools, { type TableToolsHandle } from './table-cells/TableTools';
import { nextKind, walkTo, type WalkedKind, type WalkStep } from './keyboard/kind-walk';
import { cameFromBoard } from './keyboard/board-keys';
import { awaitingField, restingField, writesInField } from './typing/typed-keys';
import { clickedText } from './typing/clicked-text';
import { clipboardWriting } from './clipboard';
import { createDraftHistory } from './typing/draft-history';
import type { KeptText } from './typing/kept-typing';
import { catchTypedTail, stillWriting } from './typing/unasked-close.ts';
import { useCloseUp } from './typing/use-close-up';
import { useTypingField } from './typing/use-typing-field';
import { selectedRanges, type TableCellsControl, type TableCellSelection } from './table-cells/table-cells-model';
import { blankBoardChart, encodeBoardChart } from '../server/board-chart.mjs';
import { blankBoardDocument, encodeBoardDocument } from '../server/board-document.mjs';
import { markedName } from './visitor/visitor-names.ts';
import { drawTypingMark } from './typing/draw-typing-mark';
import { keepsFormat, writtenFormat, writtenObject, type TypingPreview } from './typing/typing-previews';
import type { VisitorBasicShapeType, VisitorConnectorAnchor, VisitorConnectorStyleTarget } from './visitor-board-api';
import { sameConnectorStyleTarget, visitorConnectorObject } from './visitor-connector';
import { isHighlightShortcut, toggledHighlight } from './text-highlight';
import { richTextTarget, TextEditingContext, type TextEditing } from './object-bar/text-target';
import { paintTextCaret } from './text-caret-layer';
import { attachmentPoints, connectedCell } from './connector-cells';
import { invalidateObstacles } from './connector-detour';
import { plannerObstacles } from './planner';
import { connectorSidePoints, edgePlace, sideMiddle, type ConnectionSide } from './connector-route';
import { selectionCornerPlace } from './selection-corner';
import { scaledAreaContent, scaledAreaMembers } from './area-scale';
import { connectionPointAt, connectionPointReach, connectionSnapAt, drawConnectionPoints, drawGroupMember, drawGroupOutline, drawLockBadge, drawSpacing, groupOutlinePadding, hasConnectionPoints,
  drawLineEnds, lineEndRadius, rotationCornerAt, rotationCursor } from './selection-marks';
import { canTurn, roundedAngle, snappedAngle, turnedSelection } from './turn-selection';
import { boxCorner, diagonalEnd, scaledFromMiddle, scaledSelection, stretchedSelection, stretchesFreely, type ScaledPlace, type SelectionHandle,
  type SelectionSide } from './selection-scale';
import { bandGap, draggedGap, spacedPositions, spacingAxes, spacingGrid, spacingIntervals, spacingLineAt, steppedGap, type SpacingAxis, type SpacingBand, type SpacingGrid } from './selection-spacing';
import SpacingSliders, { placeSpacingSliders, type SpacingBoxes, type SpacingGaps } from './SpacingSliders';
import { lineEndPatch, type LineEdge } from './line-end';
import { relinkedLineArea } from './line-area';
import { strokeRuns } from './drawing/stroke-runs';
import { applyBoardObjectPatch } from './model';
import type { CanvasGesture, DropReason } from './command-queue';
import { gestureChanges, movedObjects, placeObjects, type HeldGesture } from './held-gestures';
import { gestureMotion } from './motions/gesture-motion';
import { useHeldGestures, type ShownGesture } from './use-held-gestures';
import './canvas.css';
import './board-rich-text-fonts.css';
import { locale, plural, t } from './i18n/text.ts';

type Vector = { x: number; y: number };
type Viewport = Vector & { zoom: number };
type CanvasDimensions = { width: number; height: number; ratio: number };
type CameraMotionKind = 'command' | 'wheel' | 'follow' | 'keyboard';
type CameraMotion = { from: Viewport; to: Viewport; start: number; kind: CameraMotionKind; /** Vue suivie, rejouée à l’allure de la personne. */ track?: Track<Camera>; view?: BoardView };
type Box = Vector & { width: number; height: number };
type FrameBounds = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type CursorSprite = { source: HTMLCanvasElement; width: number; height: number; name: string; color: string; ratio: number };
type OverviewTile = { x: number; y: number; ids: Set<string>; dirty: boolean; scale?: number; live?: boolean; bitmap?: HTMLCanvasElement };
/** Peint un objet dans une tuile à l’échelle donnée ; `live` rassemble ceux qu’une saisie change sans changer le tableau. */
type OverviewPainter = { paint: (context: CanvasRenderingContext2D, placed: BoardObject, zoom: number) => void; live: ReadonlySet<string> };
type Overview = Map<string, OverviewTile>;
type OverviewPaint = {
  tiles: Overview;
  camera: Viewport;
  dimensions: CanvasDimensions;
  gridStyle: CanvasProps['gridStyle'];
  background: CanvasProps['background'];
  selectedIds: CanvasProps['selectedIds'];
  canEdit: boolean;
};
type CanvasGroup = { members: Set<string>; lockedMembers: number };
type FramePreviewDrawing = ReturnType<typeof framePreviewDrawing>;

/** Sens dans lequel se tire un segment, selon sa propre direction. */
const segmentCursor = { x: 'ns-resize', y: 'ew-resize' } as const;
const hoveredLines = new WeakMap<BoardObject, { zoom: number; line: BoardObject }>();
/** Le trait survolé : même tracé, bleu foncé et un peu plus épais. */
function hoveredLine(line: BoardObject, zoom: number) {
  const known = hoveredLines.get(line);
  if (known?.zoom === zoom) return known.line;
  const shown = { ...line, stroke: hoveredLineColor, strokeWidth: (line.strokeWidth ?? 2.5) + 1.5 / zoom };
  hoveredLines.set(line, { zoom, line: shown });
  return shown;
}
/** Objets dont le texte s’écrit dès qu’une flèche lâchée dans le vide les pose. */
const writtenAtOnce: ReadonlySet<string> = new Set(['sticky', 'text', 'rect', 'ellipse', 'card']);
const selectionOutlinePadding = 5;
const selectionHandleHalfSize = 3.5;
const shapeRotationGripOffset = 18;
const shapeRotationGripRadius = 9;
const selectionStrokeWidth = 1.45;
const searchUnmatchedOpacity = 0.30;
const drawingPointLimit = 1800;
const BOARD_FONT = 'Inter, Segoe UI, sans-serif'; // hors traduction : police
/** Chargée quand on l’allume. Introuvable, elle manque sans rien casser. */
/** Une neige qui n’a pas pu se charger se redemande : à la fin d’une coupure, sinon après une demi-minute, cinq fois au plus. */
const loadSnow = async (): Promise<typeof import('./snow/Snow')> => {
  for (let attempt = 1; ; attempt += 1) {
    // Le réseau peut revenir pendant que cet essai échoue : le suivant part alors aussitôt.
    let back = false;
    const returned = () => { back = true; };
    window.addEventListener('online', returned);
    try { return await import('./snow/Snow'); } catch {
      if (attempt > 5) return { default: () => null } as unknown as typeof import('./snow/Snow');
      if (!back) await new Promise<void>(resolve => {
        const again = () => { window.clearTimeout(timer); window.removeEventListener('online', again); resolve(); };
        const timer = window.setTimeout(again, 30_000);
        window.addEventListener('online', again);
      });
    } finally { window.removeEventListener('online', returned); }
  }
};
const Snow = lazy(loadSnow);
const MIN_ZOOM = 0.05;
const MIN_FRAME_ZOOM = 0.0001;
const MAX_ZOOM = 4;
const MAX_INTERACTION_CHANGES = 200;
const smallestSpacedSide = 28;
const spacingCursor: Record<SpacingAxis, string> = { x: 'ew-resize', y: 'ns-resize' };
const CAMERA_DURATION = { command: 180, wheel: 72, follow: 80, keyboard: 125 };
/** Un cran vers le bas garde 83 % du zoom. */
const wheelNotchZoom = 0.83;
const KEYBOARD_PAN_STEP = 48;
type ObjectNavigationStep = { direction: WalkStep; byType?: true };
const readingModes = {
  layers: { next: 'position', announcement: t('Ordre de lecture par calque.') },
  position: { next: 'creation', announcement: t('Ordre de lecture par position.') },
  creation: { next: 'layers', announcement: t('Ordre de lecture par création.') },
} as const;
const objectNavigationShortcuts = new Map<string, ObjectNavigationStep>([
  ['ArrowLeft', { direction: 'previous' }], ['ArrowRight', { direction: 'next' }],
  ['Home', { direction: 'first' }], ['End', { direction: 'last' }],
  ['ArrowUp', { direction: 'previous', byType: true }], ['ArrowDown', { direction: 'next', byType: true }],
]);
const mindMapArrows = new Map<string, MindMapSide>([['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['ArrowUp', 'top'], ['ArrowDown', 'bottom']]);
/** Dans l’ordre d’un tour : un objet tourné d’un quart décale ses côtés d’un rang. */
const linkArrows = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
const linkSides = ['n', 'e', 's', 'w'] as const;
const ARROW_DIRECTIONS = new Map<string, Vector>([
  ['ArrowLeft', { x: -1, y: 0 }], ['ArrowRight', { x: 1, y: 0 }],
  ['ArrowUp', { x: 0, y: -1 }], ['ArrowDown', { x: 0, y: 1 }],
]);
/** Un point transparent, à la place d’un GIF qui bouge sous le canevas. */
const emptyPicture = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const EMBEDDED_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i;
const OVERVIEW_ZOOM = 0.35;
const voteDragThreshold = 5;
const voteHoldDelay = 500;
const menuHoldDelay = 500;
const OVERVIEW_TILE_SIZE = 1024;
/** Temps accordé, à chaque image, aux tuiles qui changent seulement de finesse. */
const overviewSharpening = 6;
/** Les coins arrondis et les bords ne se distinguent plus d’un rectangle. */
const flatZoom = 0.2;
const gridPatterns = new WeakMap<CanvasRenderingContext2D, { style: GridStyle; color: string; pattern: CanvasPattern }>();
const strokeExtents = new WeakMap<BoardObject, Box>();
const noPeers: readonly Presence[] = [];
const noMotions: ReadonlySet<string> = new Set();

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function distance(a: Vector, b: Vector) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function toWorld(point: Vector, viewport: Viewport): Vector {
  return { x: (point.x - viewport.x) / viewport.zoom, y: (point.y - viewport.y) / viewport.zoom };
}

function toScreen(point: Vector, viewport: Viewport): Vector {
  return { x: point.x * viewport.zoom + viewport.x, y: point.y * viewport.zoom + viewport.y };
}

function sceneView(camera: Viewport, width: number, height: number, margin = 65): Box {
  return {
    ...toWorld({ x: -margin, y: -margin }, camera),
    width: (width + 2 * margin) / camera.zoom,
    height: (height + 2 * margin) / camera.zoom,
  };
}

/** Fenêtre du calque des curseurs : des cases entières avec une marge, pour ne pas la déplacer à chaque image. */
const cursorCell = 128;
function cursorSurfaceWindow({ left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }, { width, height, ratio }: { width: number; height: number; ratio: number }): Box {
  // Hors d’un pixel entier de l’écran, le calque serait flou.
  if (!Number.isInteger(cursorCell * ratio)) return { x: 0, y: 0, width, height };
  const start = (place: number) => Math.max(0, Math.floor((place - cursorCell / 2) / cursorCell) * cursorCell);
  const end = (place: number, limit: number) => Math.min(limit, Math.ceil((place + cursorCell / 2) / cursorCell) * cursorCell);
  const [x, y] = [start(left), start(top)];
  return { x, y, width: Math.max(1, end(right, width) - x), height: Math.max(1, end(bottom, height) - y) };
}

function dragBox(start: Vector, end: Vector): Box {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x),
    height: Math.abs(start.y - end.y),
  };
}

function intersects(a: Box, b: Box) {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}

function contains(box: Box, point: Vector, margin = 0) {
  return point.x >= box.x - margin && point.x <= box.x + box.width + margin
    && point.y >= box.y - margin && point.y <= box.y + box.height + margin;
}

function segmentDistance(point: Vector, start: Vector, end: Vector) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared ? clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1) : 0;
  return Math.hypot(point.x - start.x - dx * fraction, point.y - start.y - dy * fraction);
}

function cross(a: Vector, b: Vector, point: Vector) {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
}

function sweptStrokeHit(object: BoardObject, start: Vector, end: Vector, sweep: Box, eraser: number) {
  const points = object.points;
  if (!points?.length) return false;
  let extent = strokeExtents.get(object);
  if (!extent) {
    let left = points[0].x;
    let right = left;
    let top = points[0].y;
    let bottom = top;
    for (const point of points) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
    extent = { x: object.x + left, y: object.y + top, width: right - left, height: bottom - top };
    strokeExtents.set(object, extent);
  }
  const radius = eraser + (object.strokeWidth ?? 2.5) / 2;
  if (extent.x > sweep.x + sweep.width + radius || extent.x + extent.width < sweep.x - radius ||
    extent.y > sweep.y + sweep.height + radius || extent.y + extent.height < sweep.y - radius) return false;

  const from = { x: start.x - object.x, y: start.y - object.y };
  const to = { x: end.x - object.x, y: end.y - object.y };
  if (points.length === 1) return segmentDistance(points[0], from, to) <= radius;
  const left = sweep.x - object.x - radius;
  const right = left + sweep.width + radius * 2;
  const top = sweep.y - object.y - radius;
  const bottom = top + sweep.height + radius * 2;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (Math.min(a.x, b.x) > right || Math.max(a.x, b.x) < left || Math.min(a.y, b.y) > bottom || Math.max(a.y, b.y) < top) continue;
    if (cross(from, to, a) * cross(from, to, b) < 0 && cross(a, b, from) * cross(a, b, to) < 0) return true;
    if (segmentDistance(a, from, to) <= radius || segmentDistance(b, from, to) <= radius ||
      segmentDistance(from, a, b) <= radius || segmentDistance(to, a, b) <= radius) return true;
  }
  return false;
}

function roundedRect(context: CanvasRenderingContext2D, box: Box, radius: number) {
  context.beginPath();
  context.roundRect(box.x, box.y, Math.max(0, box.width), Math.max(0, box.height), radius);
}

function drawGrid(context: CanvasRenderingContext2D, viewport: Viewport, width: number, height: number, style: GridStyle, color: string) {
  const unit = visibleGridSpacing(viewport.zoom) * viewport.zoom;
  const startX = ((viewport.x % unit) + unit) % unit;
  const startY = ((viewport.y % unit) + unit) % unit;
  let textureCache = gridPatterns.get(context);
  if (!textureCache || textureCache.color !== color || textureCache.style !== style) {
    const source = document.createElement('canvas');
    source.width = source.height = 24;
    const texture = source.getContext('2d');
    if (!texture) return;
    texture.fillStyle = color;
    if (style === 'lines') {
      texture.fillRect(0, 0, 24, .8);
      texture.fillRect(0, .8, .8, 23.2);
    } else texture.fillRect(0, 0, 1.3, 1.3);
    const pattern = context.createPattern(source, 'repeat');
    if (!pattern) return;
    textureCache = { color, style, pattern };
    gridPatterns.set(context, textureCache);
  }
  const { pattern } = textureCache;
  const scale = unit / 24;
  pattern.setTransform(new DOMMatrix([scale, 0, 0, scale, startX, startY]));
  context.fillStyle = pattern;
  context.fillRect(0, 0, width, height);
}

type WrappedLabel = { rtl?: boolean[]; hides: boolean; lines: string[]; widths: number[]; baseline: number };
const wrappedLabels = new Map<string, WrappedLabel>();
/** Les longs, à part et moins nombreux : ils pèsent lourd. */
const longLabels = new Map<string, WrappedLabel>();
/**
 * Découpe du texte d’une cellule, gardée avec elle : un grand tableau a plus de textes que ces réserves n’en retiennent, et les
 * redécouperait à chaque image. La cellule change dès que son tableau change.
 */
let cellDrawings = new WeakMap<TableCellBox, { links: readonly CellLink[]; label?: WrappedLabel; parts?: ReturnType<typeof placedCellParts> }>();
function cellDrawing(cell: TableCellBox) {
  let known = cellDrawings.get(cell);
  if (!known) cellDrawings.set(cell, known = { links: cellLinks(cell.text) });
  return known;
}
/** Une police arrivée après coup change les largeurs. */
function forgetMeasures() {
  cellDrawings = new WeakMap();
  wrappedLabels.clear();
  longLabels.clear();
  forgetLineWidths();
}

function wrappedLabel(context: CanvasRenderingContext2D, font: string, text: string, box: Box, size: number, leading: number): WrappedLabel {
  const key = `${font}\n${box.width}\n${box.height}\n${leading}\n${text}`;
  const long = text.length > 2000;
  const known = (long ? longLabels : wrappedLabels).get(key);
  if (known) return known;
  context.font = font;
  const width = (value: string) => context.measureText(value).width;
  const raw = plainCanvasLines(text, box, leading, width);
  const lines = raw.map(line => line.replaceAll('\t', '    '));
  const label = { lines, rtl: lineDirections(text, raw), hides: hidesText(text, lines), widths: lines.map(line => Math.min(box.width, width(line))), baseline: plainCanvasBaseline(size, leading, context.measureText('Égj')) }; // hors traduction : mesure de la police
  return long ? remember(longLabels, key, label, 400) : remember(wrappedLabels, key, label);
}

function drawWrappedText(context: CanvasRenderingContext2D, font: string, text: string, box: Box, size: number, leading: number, zoom: number,
  align: 'left' | 'center' | 'right' = 'left', centered = false, look?: CellLook, cell?: TableCellBox, chosen?: string) {
  if (!text || box.width <= 0 || box.height <= 0) return;
  const kept = cell && cellDrawing(cell);
  const label = kept?.label ?? wrappedLabel(context, font, text, box, size, leading);
  if (kept) kept.label = label;
  const { lines, widths, rtl, baseline: first } = label;
  const x = box.x + (align === 'center' ? box.width / 2 : align === 'right' ? box.width : 0);
  // Une ligne lue de droite à gauche commence à droite, sauf alignement choisi.
  const placed = (index: number) => rtl?.[index] && lineAlign(align, chosen, true) !== align ? { align: 'right' as const, x: box.x + box.width } : { align, x };
  const baseline = box.y + first + (centered ? Math.max(0, (box.height - lines.length * leading) / 2) : 0);
  if (!writesText(size, zoom)) {
    if (!rtl) drawLineMarks(context, widths, width => alignedLeft(x, width, align), baseline, leading, size);
    else for (const [index, width] of widths.entries()) {
      const line = placed(index);
      drawLineMark(context, alignedLeft(line.x, width, line.align), baseline + index * leading, width, size);
    }
    return;
  }
  context.save();
  context.font = font;
  context.textAlign = align;
  context.textBaseline = 'alphabetic';
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  for (const [index, line] of lines.entries()) {
    const at = rtl ? placed(index) : undefined;
    if (at) {
      context.direction = rtl![index] ? 'rtl' : 'ltr';
      context.textAlign = at.align;
    }
    context.fillText(line, at?.x ?? x, baseline + index * leading);
    if (look?.underline || look?.strikethrough) for (const rule of cellRules(at ? { ...look, align: at.align } : look, size, box, baseline + index * leading, widths[index])) {
      context.fillRect(rule.x, rule.y, rule.w, rule.h);
    }
  }
  context.restore();
}

/** Légende d’une image, sur un bandeau clair au bas de son cadre. */
function imageCaptionAt(context: CanvasRenderingContext2D, object: BoardObject) {
  if (!hasImageCaption(object) || imageCaptionHidden(object)) return;
  const text = object.text!;
  const { fontSize: size, fontStyle, fontWeight, textColor } = textStyle({ ...object, fontSize: object.fontSize ?? 14 });
  const font = `${fontStyle} ${fontWeight} ${size}px ${BOARD_FONT}`;
  return { ...imageCaptionLayout(object, width =>
    wrappedLabel(context, font, text, { x: 0, y: 0, width, height: object.h }, size, size * 1.35).lines.length), words: text, textColor, font };
}

/** La légende qu’un clic peut encore viser : trop petite, elle laisse l’image répondre. */
function captionReached(context: CanvasRenderingContext2D, object: BoardObject, zoom: number) {
  const caption = imageCaptionAt(context, object);
  return caption && caption.size * zoom >= 5 ? caption : undefined;
}

function drawImageCaption(context: CanvasRenderingContext2D, object: BoardObject, zoom: number) {
  const caption = imageCaptionAt(context, object);
  if (!caption) return;
  const { band, text: area, leading, size, words, textColor, font } = caption;
  context.fillStyle = imageCaptionBand;
  context.fillRect(band.x, band.y, band.w, band.h);
  context.fillStyle = textColor;
  drawWrappedText(context, font, words, { x: area.x, y: area.y, width: area.w, height: area.h }, size, leading, zoom, object.textAlign ?? 'center');
}

function stickyLabelBox(object: BoardObject): Box {
  const { padding, paddingTop, width, height } = stickyTextBox(object);
  return { x: object.x + padding, y: object.y + paddingTop, width, height };
}

function insetShapeLabelBox(object: BoardObject, padding: number, bpmn?: FrameBounds): Box {
  const area = shapeLabelArea(object, bpmn);
  const box = bounds(area.box);
  const inset = shapeLabelInset(area, padding);
  return { x: box.x + inset, y: box.y + inset, width: box.width - inset * 2, height: box.height - inset * 2 };
}

/** Zone et encre du libellé d’un post-it, d’un texte ou d’une forme, telles que le canevas les peint. */
function richLabelArea(object: BoardObject, appearance: BoardPaper, textBackground?: string) {
  const bpmn = bpmnObjectGeometry(object);
  const style = textStyle(object, Boolean(bpmn), appearance.surface);
  if (object.type === 'sticky') return { box: stickyLabelBox(object), ink: style.textColor, fontSize: undefined };
  const onBoardSurface = object.type === 'text' || (bpmn && bpmn.outline !== 'rounded-rectangle');
  const surfaceInk = textBackground ? textBackgroundInk(textBackground) : onBoardSurface ? appearance.ink : undefined;
  return { box: insetShapeLabelBox(object, style.padding, bpmn?.label), ink: renderedLabelColor(object, style.textColor, surfaceInk), fontSize: style.fontSize };
}

function drawStickyLabel(context: CanvasRenderingContext2D, object: BoardObject, text: string, zoom: number, format?: BoardLabelTextFormat, paper?: BoardPaper) {
  const { textColor } = textStyle(object, false, paper?.surface);
  if (format) {
    if (drawRichCanvasText(context, object, text, format, stickyLabelBox(object),
      textColor, zoom, paper)) return;
  }
  const layout = stickyTextLayout(object, text);
  if (!layout.lines.length) return;
  const left = object.x + layout.padding;
  const top = object.y + layout.paddingTop;
  const x = left + (layout.align === 'center' ? layout.width / 2 : layout.align === 'right' ? layout.width : 0);
  const baseline = top + layout.offset + layout.baseline;
  const { rtl } = layout;
  if (!writesText(layout.size, zoom)) {
    context.fillStyle = textColor;
    drawLineMarks(context, layout.widths, width => alignedLeft(x, width, layout.align), baseline, layout.leading, layout.size);
    if (layout.overflows) fadeLongText(context, stickyLabelBox(object), layout.lines.length, layout.leading, objectBodyFill(object));
    return;
  }
  context.save();
  context.beginPath();
  // Une police dont l’espacement varie avec la taille peut déborder un peu de sa ligne : la marge du post-it l’accueille.
  context.rect(object.x, top, object.w, layout.height);
  context.clip();
  context.font = `${layout.italic} ${layout.weight} ${layout.size}px ${stickyTextFont}`;
  context.textAlign = layout.align;
  context.textBaseline = 'alphabetic';
  context.fillStyle = textColor;
  for (const [index, line] of layout.lines.entries()) {
    if (rtl) context.direction = rtl[index] ? 'rtl' : 'ltr';
    context.fillText(line.replaceAll('\t', '    '), x, baseline + index * layout.leading);
  }
  context.restore();
  if (layout.overflows) fadeLongText(context, stickyLabelBox(object), layout.lines.length, layout.leading, objectBodyFill(object));
}

function drawCursor(context: CanvasRenderingContext2D, point: Vector, name: string, color: string) {
  context.save();
  context.translate(point.x, point.y);
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(14, 9);
  context.lineTo(8.8, 10.8);
  context.lineTo(6, 16);
  context.closePath();
  context.lineWidth = 2.2;
  context.strokeStyle = '#fff';
  context.stroke();
  context.fillStyle = color;
  context.fill();
  if (name) {
    context.font = `650 11px ${BOARD_FONT}`;
    const cursorName = name.length > 28 ? `${name.slice(0, 26)}…` : name;
    roundedRect(context, { x: 11, y: 11, width: context.measureText(cursorName).width + 14, height: 23 }, 5);
    context.fill();
    context.textBaseline = 'middle';
    context.fillStyle = '#fff';
    context.fillText(cursorName, 18, 22);
  }
  context.restore();
}

function buildCursorSprite(name: string, color: string, ratio: number): CursorSprite | undefined {
  const source = document.createElement('canvas');
  const context = source.getContext('2d');
  if (!context) return undefined;
  const label = name.length > 28 ? `${name.slice(0, 26)}…` : name;
  const height = label ? 37 : 20;
  if (label) context.font = `650 11px ${BOARD_FONT}`;
  const width = label ? Math.ceil(context.measureText(label).width + 30) : 19;
  source.width = Math.ceil(width * ratio);
  source.height = Math.ceil(height * ratio);
  context.scale(ratio, ratio);
  drawCursor(context, { x: 2, y: 2 }, label, color);
  return { source, width, height, ratio, name, color };
}

/** Un cadre, un trait ou une forme sans fond laisse voir ce qui est derrière. */
function hidesBehind(object: BoardObject) {
  return object.opacity !== 0 && !lineObject(object) && object.type !== 'frame' && object.type !== 'pen' && object.type !== 'text' && object.fill !== 'transparent';
}

function bounds(object: FrameBounds): Box {
  return { x: object.x, y: object.y, width: object.w, height: object.h };
}

function center(object: BoardObject): Vector {
  return { x: object.x + object.w / 2, y: object.y + object.h / 2 };
}

function objectBounds(object: BoardObject, objects: Map<string, BoardObject>, zoom = 1) {
  return bounds(lineObject(object) ? connectionLineBounds(object, objects, zoom) : rotatedShapeBounds(shownFrame(object)));
}

/** Cadre d’un objet et du libellé qu’il peint au-dessous. */
function paintedObjectBounds(object: BoardObject, objects: Map<string, BoardObject>) {
  return lineObject(object) ? objectBounds(object, objects) : bounds(withOutsideLabel(object, rotatedShapeBounds(shownFrame(object))));
}

/** Bas de l’objet ; pour un trait, son milieu : le coin de son cadre serait dans le vide. */
function lastEditorPlace(object: BoardObject, objects: Map<string, BoardObject>) {
  if (lineObject(object)) {
    const geometry = connectionGeometry(object, objects);
    const { x, y } = pointAlongLine(geometry, 0.5);
    const [before, after] = [pointAlongLine(geometry, 0.4), pointAlongLine(geometry, 0.6)];
    // L’étiquette part du côté où le trait remonte : elle ne le couvre pas.
    return { x, y: y + (object.text ? connectionLabelStyle(object).size : 0), width: 0, endsAtX: (after.x - before.x) * (after.y - before.y) > 0 };
  }
  const { x, y, width, height } = paintedObjectBounds(object, objects);
  return { x, y: y + height, width };
}

const noObjects = new Map<string, BoardObject>();

/** Cadre affiché autour d’une sélection : rotations et vrais tracés des connecteurs compris. */
function enclosingFrame(selected: readonly BoardObject[], objects: Map<string, BoardObject>, zoom: number): FrameBounds | undefined {
  const box = enclosingObjectBounds(selected, objects, 0, (object, indexed) => objectBounds(object, indexed, zoom));
  return box && { x: box.x, y: box.y, w: box.width, h: box.height };
}

function objectIsVisible(object: BoardObject, view: Box, objects: Map<string, BoardObject>, zoom = 1) {
  if (lineObject(object) || shapeRotationDegrees(object) || gridTitleBand(object)) return intersects(objectBounds(object, objects, zoom), view);
  const label = outsideLabelBounds(object);
  if (label && intersects(bounds(label), view)) return true;
  return object.x <= view.x + view.width && object.x + object.w >= view.x
    && object.y <= view.y + view.height && object.y + object.h >= view.y;
}

function offscreenShape(object: BoardObject, view: Box) {
  return (object.type === 'sticky' || object.type === 'rect' || object.type === 'ellipse' || object.type === 'card')
    && !object.groupId && !object.linkUrl && !objectIsVisible(object, view, new Map());
}

function hasAnchors(object: BoardObject) {
  return lineObject(object) && Boolean(object.fromId || object.toId);
}

function effectiveShape(object: BoardObject): DrawnShape {
  return shownShape(object) ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
}

function shapePath(context: CanvasRenderingContext2D, object: BoardObject, box: Box) {
  const shape = effectiveShape(object);
  if (shape === 'rounded-rectangle') {
    roundedRect(context, box, 10);
    return;
  }
  context.beginPath();
  if (shape === 'ellipse') {
    context.ellipse(box.x + box.width / 2, box.y + box.height / 2, box.width / 2, box.height / 2, 0, 0, 2 * Math.PI);
  } else if (shape === 'rectangle') {
    context.rect(box.x, box.y, box.width, box.height);
  } else if (!isBpmnShape(shape)) {
    shapeVertices[shape]?.forEach(([x, y], index) => {
      const px = box.x + x * box.width;
      const py = box.y + y * box.height;
      if (index === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.closePath();
  }
}

/** Bord du cylindre, points d’une bulle de pensée. */
function drawFigureDetails(context: CanvasRenderingContext2D, object: BoardObject, box: Box, strokeWidth: number) {
  const shape = effectiveShape(object);
  for (const { points, closed } of (isFigure(shape) && figureDetails[shape]) || []) {
    context.beginPath();
    tracePolyline(context, points.map(([x, y]) => ({ x: box.x + x * box.width, y: box.y + y * box.height })));
    if (closed) { context.closePath(); context.fill(); }
    if (strokeWidth) context.stroke();
  }
}

function bpmnBodyPath(context: CanvasRenderingContext2D, { body, center, outline, radius }: BpmnGeometry) {
  if (outline === 'rounded-rectangle') {
    roundedRect(context, bounds(body), radius);
    return;
  }
  context.beginPath();
  if (outline === 'ellipse') {
    context.ellipse(center.x, center.y, body.w / 2, body.h / 2, 0, 0, 2 * Math.PI);
  } else {
    context.moveTo(center.x, body.y);
    context.lineTo(body.x + body.w, center.y);
    context.lineTo(center.x, body.y + body.h);
    context.lineTo(body.x, center.y);
    context.closePath();
  }
}

function strokeBpmn(context: CanvasRenderingContext2D, geometry: BpmnGeometry, width: number) {
  context.lineWidth = width * geometry.strokeFactor;
  context.stroke();
  for (const marker of geometry.markers) {
    context.lineWidth = width * marker.strokeFactor;
    context.beginPath();
    if (marker.kind === 'ellipse') {
      context.ellipse(marker.cx, marker.cy, marker.rx, marker.ry, 0, 0, 2 * Math.PI);
    } else {
      const [first, ...rest] = marker.points;
      context.moveTo(first.x, first.y);
      for (const point of rest) context.lineTo(point.x, point.y);
    }
    context.stroke();
  }
}

function hitPolygon(vertices: readonly (readonly [number, number])[], box: Box, point: Vector, margin: number) {
  let inside = false;
  for (let index = 0; index < vertices.length; index += 1) {
    const [ax, ay] = vertices[index];
    const [bx, by] = vertices[(index + 1) % vertices.length];
    const a = { x: box.x + ax * box.width, y: box.y + ay * box.height };
    const b = { x: box.x + bx * box.width, y: box.y + by * box.height };
    if (segmentDistance(point, a, b) <= margin) return true;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

/** Couleur d’un corps qui se réduit, vu de loin, à un rectangle et son bord. Le texte se peint à part. */
function distantFill(object: BoardObject, zoom: number) {
  if (zoom >= flatZoom || object.type !== 'sticky' && object.type !== 'card' && object.type !== 'rect' && object.type !== 'ellipse') return null;
  if (shapeRotationDegrees(object) || object.tags?.length || object.stickySketch?.length || bpmnObjectGeometry(object)) return null;
  const rectangular = object.type !== 'ellipse' && !roundedSticky(object) && !isFigure(shownShape(object)) && (!object.shape || object.shape === 'rectangle' || object.shape === 'rounded-rectangle');
  if (!rectangular && Math.max(object.w, object.h) * zoom >= 5) return null;
  // Sans fond, ce rectangle ne montrerait rien : une icône, un simple contour ou une forme importée gardent leur dessin.
  if (object.fill === 'transparent' || object.fill?.length === 9 && object.fill.endsWith('00')) return null;
  return objectBodyFill(object);
}

/** Objets qui tiennent dans leur boîte et ne dépendent d’aucun autre. */
const tiledTypes = new Set<BoardObject['type']>(['sticky', 'text', 'card', 'rect', 'ellipse', 'code', 'document', 'chart']);
/** Un miroir de carte change avec sa source : il se peint toujours en direct. */
function canTile(object: BoardObject) {
  return Math.max(object.w, object.h) <= OVERVIEW_TILE_SIZE / 2 && tiledTypes.has(object.type) && !isCardMirror(object) && !shapeRotationDegrees(object);
}

const unpaintedFields = new Set<string>(['locked', 'groupId']);
/** Vrai si la tuile de l’objet garde la même image. */
function samePaint(before: BoardObject, after: BoardObject) {
  const [first, second] = [before, after] as unknown as Record<string, unknown>[];
  return Object.keys({ ...first, ...second }).every(field => first[field] === second[field] || unpaintedFields.has(field));
}

const projectedObjects = new WeakMap<SyncedCopyContent, WeakMap<BoardObject, BoardObject>>();
const framePreviewDrawings = new WeakMap<SyncedFramePreview, FramePreviewDrawing>();
const noPreviewImage = () => undefined;
const interruptedCopy = t('Le tableau a changé pendant le geste. Recommencez la copie.');

function presentedObject(placed: BoardObject, copies?: ReadonlyMap<string, SyncedCopyContent>): BoardObject {
  const content = copies?.get(placed.id);
  if (!content) return placed;
  let placements = projectedObjects.get(content);
  if (!placements) {
    placements = new WeakMap();
    projectedObjects.set(content, placements);
  }
  let object = placements.get(placed);
  if (!object) {
    object = { ...content, id: placed.id, x: placed.x, y: placed.y, w: placed.w, h: placed.h, rotation: placed.rotation };
    placements.set(placed, object);
  }
  return object;
}

function updateOverview(overview: Overview, object: BoardObject, add: boolean, captureDamage = false): Box | null {
  // Le bord déborde de l’objet, donc parfois dans la tuile voisine.
  const edge = object.type === 'text' ? 0 : outlineWidth(object) / 2;
  const left = Math.floor((object.x - edge) / OVERVIEW_TILE_SIZE);
  const top = Math.floor((object.y - edge) / OVERVIEW_TILE_SIZE);
  const right = Math.floor((object.x + object.w + edge) / OVERVIEW_TILE_SIZE);
  const bottom = Math.floor((object.y + object.h + edge) / OVERVIEW_TILE_SIZE);
  for (let col = left; col <= right; col += 1) {
    for (let row = top; row <= bottom; row += 1) {
      const key = `${col},${row}`;
      let tile = overview.get(key);
      if (!tile && add) {
        tile = { x: col * OVERVIEW_TILE_SIZE, y: row * OVERVIEW_TILE_SIZE, ids: new Set(), dirty: true };
        overview.set(key, tile);
      }
      if (!tile) continue;
      if (add) tile.ids.add(object.id);
      else tile.ids.delete(object.id);
      if (tile.ids.size) tile.dirty = true;
      else overview.delete(key);
    }
  }
  // Les pastilles d’un post-it débordent, hors de sa tuile.
  const lowest = object.type === 'sticky' ? Math.floor((object.y + object.h + pillsBelow) / OVERVIEW_TILE_SIZE) : bottom;
  return captureDamage ? {
    x: left * OVERVIEW_TILE_SIZE, y: top * OVERVIEW_TILE_SIZE,
    width: (right - left + 1) * OVERVIEW_TILE_SIZE, height: (lowest - top + 1) * OVERVIEW_TILE_SIZE,
  } : null;
}

/** Finesse des tuiles à ce zoom, par paliers : jamais moins de points qu’à l’écran, ni le double. */
function overviewScale(zoom: number, ratio: number) {
  let scale = OVERVIEW_ZOOM;
  while (scale / Math.SQRT2 >= zoom) scale /= Math.SQRT2;
  return Math.ceil(OVERVIEW_TILE_SIZE * scale * ratio) / OVERVIEW_TILE_SIZE;
}

function tileBitmap(
  tile: OverviewTile,
  indexed: Map<string, BoardObject>,
  order: Map<string, number>,
  scale: number,
  ratio: number,
  { paint, live }: OverviewPainter,
) {
  tile.bitmap ??= document.createElement('canvas');
  const texture = tile.bitmap.getContext('2d');
  if (!texture) return undefined;
  const pixels = Math.round(OVERVIEW_TILE_SIZE * scale);
  // Changer la largeur efface aussi l’image.
  tile.bitmap.width = tile.bitmap.height = pixels;
  texture.setTransform(scale, 0, 0, scale, -tile.x * scale, -tile.y * scale);
  const ids = [...tile.ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  for (const id of ids) {
    const placed = indexed.get(id);
    if (placed) paint(texture, placed, scale / ratio);
  }
  tile.dirty = false;
  tile.scale = scale;
  tile.live = ids.some(id => live.has(id));
  return tile.bitmap;
}

function overviewBackingView(canvas: HTMLCanvasElement, camera: Viewport, ratio: number): Box | undefined {
  const scale = camera.zoom * ratio;
  const x = camera.x * ratio;
  const y = camera.y * ratio;
  // Large translations can magnify the GPU's floating-point error near the viewport edge.
  if (!(scale >= 2 ** -12 && Number.isFinite(scale) && Math.max(Math.abs(x), Math.abs(y)) <= 2 ** 18
    && canvas.width > 0 && canvas.height > 0)) return undefined;
  const halo = 4;
  return { x: (-halo - x) / scale, y: (-halo - y) / scale,
    width: (canvas.width + 2 * halo) / scale, height: (canvas.height + 2 * halo) / scale };
}

function paintOverview(
  context: CanvasRenderingContext2D,
  overview: Overview,
  view: Box,
  indexed: Map<string, BoardObject>,
  order: Map<string, number>,
  { zoom, ratio }: { zoom: number; ratio: number },
  painter: OverviewPainter,
  backing?: Box,
  damage?: Box,
) {
  const scale = overviewScale(zoom, ratio);
  let sharpening = 0;
  let settled = true;
  const retained: Box = {
    x: view.x - OVERVIEW_TILE_SIZE, y: view.y - OVERVIEW_TILE_SIZE,
    width: view.width + 2 * OVERVIEW_TILE_SIZE, height: view.height + 2 * OVERVIEW_TILE_SIZE,
  };
  for (const tile of overview.values()) {
    const bounds = { x: tile.x, y: tile.y, width: OVERVIEW_TILE_SIZE, height: OVERVIEW_TILE_SIZE };
    if (!intersects(bounds, view)) {
      if (tile.bitmap && !intersects(bounds, retained)) {
        tile.bitmap = undefined;
        tile.dirty = true;
      }
      continue;
    }
    if ((backing && !intersects(bounds, backing)) || (damage && !intersects(bounds, damage))) continue;
    const { live } = painter;
    const stale = tile.dirty || !tile.bitmap || tile.live || [...live].some(id => tile.ids.has(id));
    const rough = tile.scale !== scale;
    // Au moins une tuile s’affine à chaque image : le dessin s’arrête toujours.
    const late = rough && !stale && sharpening > overviewSharpening;
    if (late) settled = false;
    const started = performance.now();
    const bitmap = stale || rough && !late ? tileBitmap(tile, indexed, order, scale, ratio, painter) : tile.bitmap;
    if (rough && !stale && !late) sharpening += performance.now() - started;
    if (bitmap) context.drawImage(bitmap, tile.x, tile.y, OVERVIEW_TILE_SIZE, OVERVIEW_TILE_SIZE);
  }
  /** Faux tant qu’une tuile garde la finesse d’un autre zoom. */
  return settled;
}

function overviewDamageClip(damage: Box, viewport: Viewport, { width, height, ratio }: CanvasDimensions) {
  const scaledWidth = width * ratio;
  const scaledHeight = height * ratio;
  const pixelWidth = Math.round(scaledWidth);
  const pixelHeight = Math.round(scaledHeight);
  const x = Math.max(0, Math.floor((damage.x * viewport.zoom + viewport.x) * ratio) - 1);
  const y = Math.max(0, Math.floor((damage.y * viewport.zoom + viewport.y) * ratio) - 1);
  const right = Math.min(pixelWidth, Math.ceil(((damage.x + damage.width) * viewport.zoom + viewport.x) * ratio) + 1);
  const bottom = Math.min(pixelHeight, Math.ceil(((damage.y + damage.height) * viewport.zoom + viewport.y) * ratio) + 1);
  // The full clear can preserve fractional coverage at the backing edge.
  if ((right === pixelWidth && !Number.isInteger(scaledWidth)) || (bottom === pixelHeight && !Number.isInteger(scaledHeight))) return undefined;
  const clip = { x, y, width: right - x, height: bottom - y };
  if (!(clip.width > 0 && clip.height > 0) || clip.width * clip.height > pixelWidth * pixelHeight / 2) return undefined;
  const scale = viewport.zoom * ratio;
  return {
    clip,
    world: {
      ...toWorld({ x: x / ratio, y: y / ratio }, viewport),
      width: clip.width / scale, height: clip.height / scale,
    },
  };
}

function tracePolyline(context: CanvasRenderingContext2D, points: readonly Vector[]) {
  context.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) context.lineTo(points[index].x, points[index].y);
}

function strokeConnection(context: CanvasRenderingContext2D, { drawn: path, heads, tips, dash }: ReturnType<typeof connectionGeometry>) {
  context.beginPath();
  if (path.kind === 'curve') {
    const [start, first, second, end] = path.points;
    context.moveTo(start.x, start.y);
    context.bezierCurveTo(first.x, first.y, second.x, second.y, end.x, end.y);
  } else for (const [index, { point, radius }] of lineCorners(path.points).entries()) {
    const next = path.points[index + 1];
    if (!index) context.moveTo(point.x, point.y);
    else if (radius && next) context.arcTo(point.x, point.y, next.x, next.y, radius);
    else context.lineTo(point.x, point.y);
  }
  if (dash.length) context.setLineDash(dash);
  else for (const head of heads) tracePolyline(context, head);
  context.stroke();
  if (dash.length && heads.length) {
    context.setLineDash([]);
    context.beginPath();
    for (const head of heads) tracePolyline(context, head);
    context.stroke();
  }
  if (tips.length) {
    context.setLineDash([]);
    context.fillStyle = context.strokeStyle;
  }
  for (const { points, filled } of tips) {
    context.beginPath();
    tracePolyline(context, points);
    context.closePath();
    if (filled) context.fill();
    context.stroke();
  }
}

function connectionLabelFont(object: BoardObject, size: number = connectionLabelStyle(object).size) {
  const { italic, weight } = connectionLabelStyle(object);
  return `${italic} ${weight} ${size}px ${BOARD_FONT}`;
}

function measuredConnectionLabel(context: CanvasRenderingContext2D, object: BoardObject, area: NonNullable<ReturnType<typeof connectionLabelArea>>) {
  const font = connectionLabelFont(object);
  return layoutConnectionLabel(area, text => lineWidth(context, font, text));
}

function drawConnectionLabel(context: CanvasRenderingContext2D, object: BoardObject, start: Vector, end: Vector, zoom: number, loopRight?: number, labelCenter?: Vector) {
  // De loin, le libellé rapetisse avec sa liaison au lieu de disparaître ; seul le clic s’arrête plus tôt.
  const area = connectionLabelArea(object, start, end, Math.max(1, zoom), loopRight, labelCenter);
  const label = area && measuredConnectionLabel(context, object, area);
  if (!label) return;
  roundedRect(context, bounds(label), 5);
  context.fillStyle = connectionLabelBackground;
  context.fill();
  const { size } = label;
  const font = connectionLabelFont(object, size);
  context.fillStyle = connectionLabelStyle(object).color;
  if (!writesText(size, zoom)) {
    for (const row of label.rows) {
      const width = lineWidth(context, font, row.text);
      drawLineMark(context, label.center.x - width / 2, row.y + size * 0.3, width, size);
    }
    return;
  }
  context.font = font;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  const rtl = lineDirections(object.text ?? '', label.rows.map(row => row.text));
  for (const [index, row] of label.rows.entries()) withDirection(context, rtl?.[index], () => context.fillText(row.text, label.center.x, row.y));
}

type TableCellTextFormats = { scope: string; formats: ReadonlyMap<string, BoardLabelTextFormat> };

const syncedTableFormatMaps = new WeakMap<SyncedCopyContent, ReadonlyMap<string, BoardLabelTextFormat>>();
function syncedTableFormats(copy: SyncedCopyContent | undefined, scope: string): TableCellTextFormats | undefined {
  if (copy?.type !== 'table' || !copy.tableTextFormats) return;
  let formats = syncedTableFormatMaps.get(copy);
  if (!formats) {
    formats = syncedCellFormatMap(copy.tableTextFormats);
    syncedTableFormatMaps.set(copy, formats);
  }
  return { scope, formats };
}

/** Mots que le serveur garde à part pour un tableau aux colonnes typées. */
function serverWords(words: ReadonlyMap<string, TableWords> | undefined, id: string): TableCellTextFormats | undefined {
  const formats = words?.get(id);
  return formats && { scope: 'mots', formats };
}

/** Base d’une cellule enrichie : ses réglages propres, sans le demi-gras de la première ligne. */
function richCellBase(look: CellLook): Pick<CellTextObject, 'fontWeight' | 'fontStyle' | 'textAlign' | 'cellWeight'> {
  return { cellWeight: look.weight === 700 ? 700 : 400, fontWeight: look.weight === 700 ? 'bold' : 'normal', fontStyle: look.italic ? 'italic' : 'normal', textAlign: look.natural ? undefined : look.align };
}

/** Cellules qui touchent la surface peinte, et la partie découpée si elle est connue. */
function shownCells(context: CanvasRenderingContext2D, cells: readonly TableCellBox[], area?: Box) {
  const inverse = context.getTransform().inverse(), { width, height } = context.canvas;
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => inverse.transformPoint({ x, y }));
  const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const view = { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  return cells.filter(cell => intersects(cell, view) && (!area || intersects(cell, area)));
}

function drawTable(context: CanvasRenderingContext2D, object: BoardObject, box: Box, zoom: number, richCells?: TableCellTextFormats, surface?: string, area?: Box) {
  const { cells: all, lines, inner } = layoutTable(object, box, surface);
  const cells = all.length > 240 ? shownCells(context, all, area) : all;
  if (cells.some(cell => cell.fill)) {
    context.save();
    roundedRect(context, box, 10);
    context.clip();
    for (const cell of cells) {
      if (!cell.fill) continue;
      context.fillStyle = cell.fill;
      context.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    context.restore();
    if (object.strokeWidth !== 0) {
      roundedRect(context, box, 10);
      context.stroke();
    }
  }
  if (object.strokeWidth !== 0) {
    context.beginPath();
    for (const [start, end] of lines) {
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
    }
    context.stroke();
  }
  for (const cell of cells) {
    const { row, column, shown: text, font, look } = cell;
    context.fillStyle = look.color ?? INK;
    const labelBox = inner(cell);
    const address = `${row}:${column}`, format = shownWords(richCells?.formats, cell);
    if (format) {
      if (drawRichCanvasText(context, {
        ...object, id: `${richCells?.scope ?? 'mots'}:${object.id}:${address}`, type: 'text', fontSize: font, ...richCellBase(look),
      }, cell.text || text, format, labelBox, look.color ?? INK, zoom, { surface: cell.paper, ink: inkOnFill(cell.paper) })) continue;
    }
    const { links } = cellDrawing(cell);
    if (links.length) drawLinkedText(context, cell, links, labelBox, zoom);
    else drawWrappedText(context, cellFont(look, font), text, labelBox, font, font * 1.35, zoom, look.align, false, look, cell, look.natural ? undefined : look.align);
  }
}

/** Morceaux de texte d’une cellule qui porte des liens, à leur place sur le tableau. */
function linkedCellParts(context: CanvasRenderingContext2D, cell: TableCellBox, links: readonly CellLink[], box: Box) {
  return cellDrawing(cell).parts ??= placedCellParts(context, cell, links, box);
}

function placedCellParts(context: CanvasRenderingContext2D, { text, font, look }: TableCellBox, links: readonly CellLink[], box: Box) {
  const leading = font * 1.35;
  const width = (value: string) => context.measureText(value.replaceAll('\t', '    ')).width;
  const baseline = box.y + plainCanvasBaseline(font, leading, context.measureText('Égj')); // hors traduction : mesure de la police
  const lines = plainCanvasLines(text, box, leading, value => context.measureText(value).width);
  const directions = lineDirections(text, lines);
  return linkedLines(text, lines, links).flatMap((parts: (LinePart & { rtl?: boolean })[], index) => {
    if (directions) parts = directedParts(parts, directions[index]);
    const widths = parts.map(part => width(part.text)), free = box.width - widths.reduce((sum, size) => sum + size, 0);
    const align = lineAlign(look.align, look.natural ? undefined : look.align, directions?.[index]);
    let x = box.x + (align === 'center' ? free / 2 : align === 'right' ? free : 0);
    return parts.map((part, rank) => {
      const placed = { ...part, x, y: box.y + index * leading, width: widths[rank], height: leading, baseline: baseline + index * leading };
      x += widths[rank];
      return placed;
    });
  });
}

function drawLinkedText(context: CanvasRenderingContext2D, cell: TableCellBox, links: readonly CellLink[], box: Box, zoom: number) {
  if (box.width <= 0 || box.height <= 0) return;
  const { look, font } = cell;
  context.save();
  context.textAlign = 'left';
  context.textBaseline = 'alphabetic';
  context.font = cellFont(look, font);
  const written = writesText(font, zoom);
  const parts = linkedCellParts(context, cell, links, box);
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  for (const { text, link, x, width, baseline, rtl } of parts) {
    // Une couleur de texte choisie reste celle du lien, qui garde son soulignement.
    context.fillStyle = look.color ?? (link ? inkOnFill(cell.paper, undefined, cellLinkInk) : INK);
    if (!written) {
      drawLineMark(context, x, baseline, width, font);
      continue;
    }
    if (rtl !== undefined) context.direction = rtl ? 'rtl' : 'ltr';
    context.fillText(text.replaceAll('\t', '    '), x, baseline);
    for (const rule of cellRules({ ...look, underline: look.underline || Boolean(link), align: 'left' }, font, { x, width }, baseline, width)) {
      context.fillRect(rule.x, rule.y, rule.w, rule.h);
    }
  }
  context.restore();
}

/** Lien sous ce point d’une cellule au texte simple ; `local` est déjà ramené au tableau non tourné. */
function plainCellLinkAt(context: CanvasRenderingContext2D, object: BoardObject, local: Vector, zoom: number, words?: TableWords): CellLink | undefined {
  const box = bounds(object);
  const { cells, maxFont, inner } = layoutTable(object, box);
  const cell = maxFont * zoom < 7 ? undefined : cells.find(entry => contains(entry, local));
  if (cell && shownWords(words, cell)) return linkedTableCellLinkAt({ ...object, rotation: 0 }, local, zoom, { scope: 'mots', formats: words ?? new Map() });
  const links = cell && cellDrawing(cell).links;
  if (!cell || !links?.length) return;
  context.save();
  context.font = cellFont(cell.look, cell.font);
  const hit = linkedCellParts(context, cell, links, inner(cell)).find(part => part.link && contains(part, local));
  context.restore();
  return hit?.link;
}

/** Rangs figés, repeints au bord de la vue par-dessus le reste du tableau. */
function drawStuckTable(context: CanvasRenderingContext2D, object: BoardObject, { dx, dy, width, height }: StuckTable, zoom: number, richCells?: TableCellTextFormats) {
  const box = bounds(object);
  const strokeWidth = object.strokeWidth ?? 1.8, stroke = object.stroke ?? '#d7d9e9';
  const paint = (area: Box, moveX: number, moveY: number) => {
    if (area.width <= 0 || area.height <= 0) return;
    context.save();
    context.beginPath();
    context.rect(area.x, area.y, area.width, area.height);
    context.clip();
    // Le corps du tableau peut être translucide : les lignes du dessous ne doivent pas se lire à travers.
    for (const fill of ['#ffffff', objectBodyFill(object)]) {
      context.fillStyle = fill;
      context.fillRect(area.x, area.y, area.width, area.height);
    }
    context.translate(moveX, moveY);
    context.lineWidth = strokeWidth || 1;
    context.strokeStyle = stroke;
    if (strokeWidth) context.strokeRect(box.x, box.y, box.width, box.height);
    drawTable(context, object, box, zoom, richCells, undefined, { ...area, x: area.x - moveX, y: area.y - moveY });
    context.restore();
  };
  const besideX = dx ? box.x + dx + width : box.x, besideY = dy ? box.y + dy + height : box.y;
  context.save();
  context.globalAlpha *= object.opacity ?? 1;
  if (dy) paint({ x: besideX, y: box.y + dy, width: box.x + box.width - besideX, height }, 0, dy);
  if (dx) paint({ x: box.x + dx, y: besideY, width, height: box.y + box.height - besideY }, dx, 0);
  if (dx && dy) paint({ x: box.x + dx, y: box.y + dy, width, height }, dx, dy);
  context.beginPath();
  if (dy) { context.moveTo(box.x + dx, besideY); context.lineTo(box.x + box.width, besideY); }
  if (dx) { context.moveTo(besideX, box.y + dy); context.lineTo(besideX, box.y + box.height); }
  context.strokeStyle = '#8f94ad';
  context.lineWidth = 2 / zoom;
  context.stroke();
  context.restore();
}

// Le bord d’un tableau le choisit ; l’intérieur d’une cellule permet d’y écrire. `reach` nul : deux clics ouvrent aussi la cellule du bord.
const tableEdgeReach = 6;
function tableCellAt(object: BoardObject, point: Vector, zoom: number, stuck?: StuckTable, reach = tableEdgeReach): TableCell | undefined {
  const box = bounds(object);
  const local = underStuck(box, stuck, rotateShapePoint(object, point, true));
  const edge = Math.min(reach / zoom, box.width / 4, box.height / 4);
  if (!contains({ x: box.x + edge, y: box.y + edge, width: box.width - edge * 2, height: box.height - edge * 2 }, local)) return;
  const { cells, maxFont } = layoutTable(object, box);
  // Trop petit pour être lu, le tableau se choisit seulement.
  const cell = maxFont * zoom < 7 ? undefined : cells.find(entry => contains(entry, local));
  return cell && { row: cell.row, column: cell.column };
}

const editedTables = new WeakMap<BoardObject, { address: string; table: BoardObject }>();
function withoutCellText(object: BoardObject, { row, column }: TableCell) {
  const address = `${row}:${column}`;
  const known = editedTables.get(object);
  if (known?.address === address) return known.table;
  const { rows } = layoutTable(object, bounds(object));
  if (!rows[row]?.[column]) return object;
  const next = rows.map((cells, index) => index === row ? cells.map((text, position) => position === column ? '' : text) : cells);
  const table = { ...object, text: `${writtenPrefix('table')}${JSON.stringify(next)}` };
  editedTables.set(object, { address, table });
  return table;
}

/** Mise en forme de la frappe la plus récente. */
function typedPreviewFormat(object: BoardObject, typed?: readonly TypingPreview[]) {
  const preview = typed?.[typed.length - 1];
  return preview?.format && isEditableRichTextLabelType(object.type, true) ? writtenFormat(preview) ?? undefined : undefined;
}

/** L’objet tel que le montre la frappe d’une autre personne. Rien si elle n’a encore rien changé. */
function withTyping(object: BoardObject, objects: readonly BoardObject[], typed?: readonly TypingPreview[], saved?: BoardLabelTextFormat): BoardObject | undefined {
  const preview = typed?.[typed.length - 1];
  if (!preview || Boolean(preview.cell) !== (object.type === 'table')) return;
  if (preview.cell) {
    const { row, column } = preview.cell;
    const { rows } = layoutTable(object, bounds(object));
    if (rows[row]?.[column] === undefined || rows[row][column] === preview.text) return;
    return writtenObject(object, preview, () => ({ ...object, text: `${writtenPrefix('table')}${JSON.stringify(rows.map((cells, index) => index === row
      ? cells.map((text, position) => position === column ? preview.text : text) : cells))}` }));
  }
  if (fieldText(object) === preview.text && (!isEditableRichTextLabelType(object.type, true) || keepsFormat(preview, saved))) return;
  return writtenObject(object, preview, () => {
    const next = { ...object, text: preview.text };
    const format = typedPreviewFormat(object, typed);
    if (isMindMapNode(next)) return { ...next, ...resizedMindMapBox(objects, next, fittedMindMapNode(next, format, next)) };
    return object.type === 'text' ? { ...next, ...growText(next, fittedTextHeight(next, format)) } : next;
  });
}

function linkedTableCellLinkAt(object: BoardObject, point: Vector, zoom: number, formats: TableCellTextFormats, frame?: number): LinkedCellLink | undefined {
  if (object.opacity === 0 || object.w <= 0 || object.h <= 0) return;
  const box = bounds(object);
  const local = rotateShapePoint(object, point, true);
  if (!contains(box, local)) return;
  const { cells, maxFont, inner } = layoutTable(object, box);
  if (maxFont * zoom < 7) return;
  const cell = cells.find(entry => contains(entry, local));
  if (!cell) return;
  const { row, column, text } = cell;
  const address = `${row}:${column}`;
  const format = shownWords(formats.formats, cell);
  if (!format) return;
  const child = { ...object, id: `${formats.scope}:${object.id}:${address}`, type: 'text' as const, fontSize: cell.font, ...richCellBase(cell.look) };
  const hit = readRichCanvasTextLinkRegions(child, text, format, inner(cell), cell.look.color ?? INK, zoom)
    .find(link => contains(link.box, local));
  if (hit) return { start: hit.start, end: hit.end, href: hit.href, label: hit.label, row, column, ...(frame !== undefined && { frame }) };
}

function drawCode(context: CanvasRenderingContext2D, object: BoardObject, box: Box, zoom: number) {
  const { radius, fontFamily, fontSize, headerFontSize } = codeBlockMetrics;
  const colors = codeBlockColors;
  roundedRect(context, box, radius);
  context.fillStyle = colors.surface;
  context.fill();
  const layout = layoutCodeBlock(object.text, object);
  if (!layout) return;
  const { header, textClip, label, lineNumberX, lines } = layout;
  context.save();
  context.clip();
  context.fillStyle = colors.header;
  context.fillRect(header.x, header.y, header.w, header.h);
  context.fillStyle = colors.label;
  drawTextLine(context, { text: t('Bloc de code'), x: label.x, y: label.baseline, font: `600 ${headerFontSize}px ${fontFamily}`, size: headerFontSize }, zoom);
  const font = `${fontSize}px ${fontFamily}`;
  context.fillStyle = colors.muted;
  if (writesText(fontSize, zoom)) for (const line of lines) {
    drawTextLine(context, { text: String(line.number), x: lineNumberX, y: line.baseline, font, size: fontSize, align: 'right' }, zoom);
  }
  context.beginPath();
  context.rect(textClip.x, textClip.y, textClip.w, textClip.h);
  context.clip();
  context.fillStyle = colors.text;
  for (const line of lines) {
    // Le trait d’une ligne en retrait commence où elle commence.
    const words = writesText(fontSize, zoom) ? line.text : line.text.trim();
    const indent = words === line.text ? 0 : lineWidth(context, font, line.text) - lineWidth(context, font, line.text.trimStart());
    drawTextLine(context, { text: words, x: textClip.x + indent, y: line.baseline, font, size: fontSize }, zoom);
  }
  context.restore();
  roundedRect(context, box, radius);
  context.lineWidth = 1;
  context.strokeStyle = colors.border;
  context.stroke();
}

function drawDocument(context: CanvasRenderingContext2D, object: BoardObject, box: Box, zoom: number) {
  const style = documentPreviewStyle;
  roundedRect(context, box, style.radius);
  context.fillStyle = style.paper;
  context.fill();
  context.lineWidth = 1;
  context.strokeStyle = style.border;
  context.stroke();
  const { clip, lines } = layoutDocumentPreview(object);
  context.beginPath();
  context.rect(clip.x, clip.y, clip.w, clip.h);
  context.clip();
  for (const line of lines) {
    context.fillStyle = line.color;
    drawTextLine(context, { ...line, font: `${line.weight} ${line.size}px ${BOARD_FONT}` }, zoom);
  }
}

function drawChart(context: CanvasRenderingContext2D, object: BoardObject, box: Box, zoom: number) {
  roundedRect(context, box, chartStyle.radius);
  context.fillStyle = chartStyle.paper;
  context.fill();
  context.lineWidth = 1;
  context.strokeStyle = chartStyle.border;
  context.stroke();
  const chart = readBoardChart(object);
  if (!chart) return;
  context.clip();
  const layout = layoutBoardChart(chart, object);
  for (const stroke of layout.strokes) {
    context.beginPath();
    stroke.points.forEach((point, index) => {
      if (index) context.lineTo(point.x, point.y);
      else context.moveTo(point.x, point.y);
    });
    context.lineWidth = stroke.width;
    context.strokeStyle = stroke.color;
    context.stroke();
  }
  for (const item of layout.rects) {
    context.fillStyle = item.color;
    context.fillRect(item.x, item.y, item.w, item.h);
  }
  for (const sector of layout.sectors) {
    context.beginPath();
    context.moveTo(sector.x, sector.y);
    context.arc(sector.x, sector.y, sector.r, sector.start, sector.end);
    context.closePath();
    context.fillStyle = sector.color;
    context.fill();
  }
  for (const dot of layout.dots) {
    context.beginPath();
    context.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
    context.fillStyle = dot.color;
    context.fill();
  }
  for (const item of layout.texts) {
    context.fillStyle = item.color;
    drawTextLine(context, { ...item, font: `${item.weight ?? 500} ${item.size}px ${BOARD_FONT}` }, zoom);
  }
}

/** L’ombre s’efface peu à peu en dézoomant, au lieu de disparaître d’un coup. */
const shadowStrength = (width: number, zoom: number) => clamp((zoom - 0.4) / 0.25, 0, 1) * clamp((width * zoom - 40) / 15, 0, 1);

type LabelLook = { bpmn?: ReturnType<typeof bpmnObjectGeometry>; paper?: BoardPaper; background?: string; format?: BoardLabelTextFormat };

/** Le texte d’un post-it, d’une forme, d’une carte, d’un texte ou d’une zone, à toutes les distances. */
function drawObjectLabel(context: CanvasRenderingContext2D, object: BoardObject, text: string, zoom: number, { bpmn, paper, background, format }: LabelLook) {
  if (!text && !format?.label.list?.length) return;
  if (object.type === 'sticky') { drawStickyLabel(context, object, text, zoom, format, paper); return; }
  const isFrame = object.type === 'frame';
  const { fontSize, padding, fontWeight, fontStyle, textColor, textAlign } = textStyle(object, !!bpmn, paper?.surface);
  const onBoardSurface = object.type === 'text' || isFrame && !titleOnFill(object) || (bpmn && bpmn.outline !== 'rounded-rectangle');
  const ink = renderedLabelColor(object, textColor, background ? textBackgroundInk(background) : onBoardSurface ? paper?.ink : undefined);
  const font = `${fontStyle} ${fontWeight} ${fontSize}px ${BOARD_FONT}`;
  context.fillStyle = ink;
  const labelBox = isFrame ? frameTitleBox(object, fontSize) : insetShapeLabelBox(object, padding, bpmn?.label);
  if (format && drawRichCanvasText(context, object, text, format, labelBox, ink, zoom,
    background ? { surface: background, ink: textBackgroundInk(background) } : paper)) return;
  const label = isFrame ? frameTitleLine(text, labelBox.width, fontSize, value => lineWidth(context, font, value)) : text;
  const centered = centersShapeLabel(object);
  drawWrappedText(context, font, label, labelBox, fontSize, fontSize * 1.35, zoom, textAlign, centered, undefined, undefined, object.textAlign);
  if (!centered || labelBox.width <= 0 || labelBox.height <= 0) return;
  const { lines, hides } = wrappedLabel(context, font, label, labelBox, fontSize, fontSize * 1.35);
  if (hides) fadeLongText(context, labelBox, lines.length, fontSize * 1.35, objectBodyFill(object));
}

const outlineWidth = (object: BoardObject) => object.strokeWidth
  ?? (lineObject(object) || object.type === 'pen' ? 2.5 : object.type === 'sticky' || object.type === 'frame' ? 1 : 1.8);

/** Vue de loin : un rectangle, son bord s’il se voit encore, et le texte. */
function drawDistantObject(context: CanvasRenderingContext2D, object: BoardObject, fill: string, zoom: number, editing: boolean, look: LabelLook) {
  context.fillStyle = fill;
  context.fillRect(object.x, object.y, object.w, object.h);
  const width = outlineWidth(object);
  if (width * zoom >= 0.1) {
    context.lineWidth = width;
    context.strokeStyle = object.stroke ?? (object.type === 'sticky' ? stickyBorderInk(object) : object.type === 'card' ? '#d7d9e9' : object.color ?? '#8065e9');
    context.strokeRect(object.x, object.y, object.w, object.h);
  }
  if (!editing) drawObjectLabel(context, object, fieldText(object), zoom, look);
}

function drawObject(
  context: CanvasRenderingContext2D,
  item: BoardObject,
  objects: Map<string, BoardObject>,
  editing: boolean,
  loadImage: (url: string) => HTMLImageElement | undefined,
  zoom = 1,
  paper?: BoardPaper,
  richTextFormat?: BoardLabelTextFormat,
  noteEditor?: string,
  tableCellFormats?: TableCellTextFormats,
  textBackground?: string,
  tagColors?: ReadonlyMap<string, string>,
) {
  const object = item.type === 'card' ? resolveCardMirror(item, objects) : item;
  const isFrame = object.type === 'frame';
  const box = bounds(isFrame ? frameBox(object) : object);
  const explicitBackground = object.type === 'text' ? textBackground : undefined;
  const isSticky = object.type === 'sticky';
  const isShape = object.type === 'rect' || object.type === 'ellipse';
  const bpmn = isShape ? bpmnObjectGeometry(object) : undefined;
  const isPen = object.type === 'pen';
  const isLine = lineObject(object);
  const strokeWidth = outlineWidth(object);
  context.save();
  const angle = shapeRotationDegrees(object);
  if (angle) rotateContext(context, object.x + object.w / 2, object.y + object.h / 2, angle);
  context.globalAlpha *= object.opacity ?? 1;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.lineWidth = strokeWidth || 1;
  context.strokeStyle = object.stroke ?? object.color ?? '#8065e9';
  if (isFileTile(object)) {
    drawFileTile(context, object, zoom, BOARD_FONT, strokeWidth);
  } else if (object.type === 'video') {
    const { radius, fontSize, disc, center, play, label, labelBaseline, labelWidth } = videoTileLayout(object);
    if (box.width > 0 && box.height > 0) {
      roundedRect(context, box, radius);
      context.fillStyle = object.fill ?? videoTileColors.surface;
      context.fill();
      context.strokeStyle = object.stroke ?? videoTileColors.border;
      if (strokeWidth) context.stroke();
      if (disc > 0) {
        context.beginPath();
        context.arc(center.x, center.y, disc, 0, Math.PI * 2);
        context.fillStyle = videoTileColors.disc;
        context.fill();
        context.beginPath();
        context.moveTo(play[0].x, play[0].y);
        context.lineTo(play[1].x, play[1].y);
        context.lineTo(play[2].x, play[2].y);
        context.closePath();
        context.fillStyle = object.attachmentId ? videoTileColors.play : videoTileColors.border;
        context.fill();
      }
      context.fillStyle = object.textColor ?? videoTileColors.label;
      drawTextLine(context, { text: label, x: center.x, y: labelBaseline, font: `600 ${fontSize}px ${BOARD_FONT}`, size: fontSize, align: 'center', limit: labelWidth }, zoom);
    }
  } else if (object.type === 'chart') {
    drawChart(context, object, box, zoom);
  } else if (object.type === 'document') {
    drawDocument(context, object, box, zoom);
  } else if (object.type === 'code') {
    drawCode(context, object, box, zoom);
  } else if (isLine) {
    const geometry = connectionGeometry(object, objects);
    if (strokeWidth) strokeConnection(context, geometry);
    if (!editing) drawConnectionLabel(context, object, geometry.start, geometry.end, zoom, geometry.loopRight, geometry.labelCenter);
  } else if (isPen) {
    const points = object.points ?? [];
    if (strokeWidth && points.length > 0) {
      const start = points[0];
      context.beginPath();
      context.moveTo(object.x + start.x, object.y + start.y);
      for (const point of points.slice(1)) context.lineTo(object.x + point.x, object.y + point.y);
      if (points.length === 1) context.lineTo(object.x + start.x + 0.1, object.y + start.y);
      context.stroke();
    }
  } else {
    if (explicitBackground) {
      context.fillStyle = explicitBackground;
      context.fillRect(box.x, box.y, box.width, box.height);
    }
    if (object.type !== 'text') {
      if (bpmn) bpmnBodyPath(context, bpmn);
      else if (isShape || roundedSticky(object)) shapePath(context, object, box);
      else roundedRect(context, box, isSticky ? 7 : isFrame ? 8 : 10);
      const picture = object.type === 'image' && object.url ? loadImage(object.url) : undefined;
      // Une image démesurée, enregistrée avant la limite, garde sa place sans être décodée.
      const pictureReady = Boolean(picture?.complete && picture.naturalWidth && picture.naturalWidth * picture.naturalHeight <= picturePixelLimit);
      const shadow = isSticky || object.type === 'card' ? shadowStrength(box.width, zoom) : 0;
      if (shadow) {
        context.shadowColor = `rgba(52, 54, 84, ${0.098 * shadow})`;
        context.shadowBlur = 13 * shadow;
        context.shadowOffsetY = 5 * shadow;
      }
      if (object.url === emptyPicture) {
        // Le GIF joue sous le canevas : ce qui était peint ici s’ouvre, ce qui vient ensuite passe devant lui.
        context.save();
        context.globalAlpha = 1;
        context.globalCompositeOperation = 'destination-out';
        context.fillStyle = '#000';
        context.fill();
        context.restore();
      } else if (!pictureReady || object.fill) {
        context.fillStyle = objectBodyFill(object);
        context.fill();
      }
      context.shadowColor = 'transparent';
      if (!object.stroke) {
        if (isFrame) context.strokeStyle = frameAppearance(object).stroke;
        if (isSticky) context.strokeStyle = stickyBorderInk(object);
        if (object.type === 'card' || object.type === 'table' || object.type === 'image') context.strokeStyle = '#d7d9e9';
      }
      if (strokeWidth && (!pictureReady || object.stroke)) {
        if (bpmn) strokeBpmn(context, bpmn, strokeWidth);
        else if (!isShape || !bareFigure(shownShape(object))) {
          if (isFrame) context.setLineDash(frameOutlineDash(object.linePattern ?? 'solid', strokeWidth, 2 * (box.width + box.height)));
          context.stroke();
          if (isFrame) context.setLineDash([]);
        }
      }
      if (isShape) drawFigureDetails(context, object, box, strokeWidth);
      if (object.type === 'table') drawTable(context, object, box, zoom, tableCellFormats, paper?.surface);
      if (picture && pictureReady) {
        const scale = Math.min(box.width / picture.naturalWidth, box.height / picture.naturalHeight);
        const width = picture.naturalWidth * scale;
        const height = picture.naturalHeight * scale;
        const left = box.x + (box.width - width) / 2, top = box.y + (box.height - height) / 2;
        const icon = placedIcon(object.url), emoji = icon ? undefined : placedEmoji(object.url);
        if (icon) strokePlacedIcon(context, icon, left, top, width, height);
        else if (emoji) drawPlacedEmoji(context, emoji, left, top, width, height);
        else context.drawImage(picture, left, top, width, height);
        drawImageCaption(context, object, zoom);
      }
    }
    if (isSticky && object.stickySketch?.length && box.width > 0 && box.height > 0) {
      context.save();
      if (roundedSticky(object)) shapePath(context, object, box);
      else roundedRect(context, box, 7);
      context.clip();
      context.fillStyle = context.strokeStyle = sketchInk(object, paper?.surface);
      context.lineWidth = stickySketchStrokeWidth(object.w, object.h);
      for (const stroke of projectStickySketch(object)) {
        context.beginPath();
        if (stroke.length === 1) {
          context.arc(stroke[0].x, stroke[0].y, context.lineWidth / 2, 0, Math.PI * 2);
          context.fill();
        } else {
          tracePolyline(context, stroke);
          context.stroke();
        }
      }
      context.restore();
    }
    const imageLabel = object.type === 'image' && (!object.url || !EMBEDDED_IMAGE.test(object.url)) ? t('Image non intégrée') : '';
    const text = object.type === 'table' || isFrame && object.frameTitleHidden ? '' : object.type === 'image' ? imageLabel : fieldText(object) || imageLabel;
    if (!editing) drawObjectLabel(context, object, text, zoom, { bpmn, paper, background: explicitBackground, format: richTextFormat });
    const chips = !editing && isSticky ? stickyTagChips(object, tagColors) : undefined;
    const tagSize = stickyTagBadgeStyle.size * (chips?.[0].scale ?? 1);
    const writeTag = (label: string, x: number, middle: number, limit: number) => {
      const size = tagSize;
      if (writesText(size, zoom)) withDirection(context, writesRightToLeft(label) ? readsRightToLeft(label) : undefined, () => context.fillText(label, x, middle, limit));
      else drawLineMark(context, x, middle + size * 0.26, Math.min(limit, lineWidth(context, `650 ${size}px ${BOARD_FONT}`, label)), size);
    };
    if (chips) {
      const opacity = context.globalAlpha;
      context.font = `650 ${tagSize}px ${BOARD_FONT}`;
      context.textAlign = 'left';
      context.textBaseline = 'middle';
      context.lineWidth = 1;
      for (const chip of chips) {
        roundedRect(context, { x: chip.x, y: chip.y, width: chip.w, height: chip.h }, 5 * chip.scale);
        context.fillStyle = chip.fill;
        context.fill();
        roundedRect(context, { x: chip.x + 0.5, y: chip.y + 0.5, width: chip.w - 1, height: chip.h - 1 }, 5 * chip.scale - 0.5);
        context.strokeStyle = chip.ink;
        context.globalAlpha = opacity * tagChipOutline;
        context.stroke();
        context.globalAlpha = opacity;
        context.fillStyle = chip.ink;
        writeTag(chip.label, chip.x + 7 * chip.scale, chip.y + chip.h / 2, chip.labelWidth);
      }
    }
    if (!editing && isSticky && noteEditor) {
      const { padding, width } = stickyTextBox(object);
      const size = Math.min(11, padding - 2);
      if (size * zoom >= 7 && width * zoom >= 48) {
        const y = box.y + padding - size - 1;
        const label = t('Édition · {name}', { name: noteEditor });
        context.font = `650 ${size}px ${BOARD_FONT}`;
        context.textAlign = 'left';
        context.textBaseline = 'top';
        const available = Math.min(context.measureText(label).width + 8, width);
        // Le nom suit l’alignement du texte qu’il surmonte.
        const align = object.textAlign ?? 'center';
        const x = box.x + padding + (align === 'left' ? 0 : (width - available) / (align === 'right' ? 1 : 2));
        roundedRect(context, { x, y, width: available, height: size + 2 }, 3);
        context.fillStyle = '#f5f2ff';
        context.fill();
        context.fillStyle = '#433667';
        context.fillText(label, x + 4, y + 1, available - 8);
      }
    }
  }
  context.restore();
}

function linkedFrameLayout(placed: BoardObject, preview: SyncedFramePreview) {
  if (!preview.objects?.length) return;
  const scale = Math.min(placed.w / preview.width, placed.h / preview.height);
  if (!(scale > 0 && Number.isFinite(scale))) return;
  const width = preview.width * scale;
  const height = preview.height * scale;
  const x = placed.x + (placed.w - width) / 2;
  const y = placed.y + (placed.h - height) / 2;
  let drawing = framePreviewDrawings.get(preview);
  if (!drawing) {
    drawing = framePreviewDrawing(preview);
    framePreviewDrawings.set(preview, drawing);
  }
  return { scale, width, height, x, y, drawing };
}

function drawSyncedFramePreview(context: CanvasRenderingContext2D, placed: BoardObject, preview: SyncedFramePreview, zoom: number) {
  const layout = linkedFrameLayout(placed, preview);
  if (!layout) return;
  const { scale, width, height, x, y, drawing } = layout;
  context.save();
  context.beginPath();
  context.rect(x, y, width, height);
  context.clip();
  context.translate(x, y);
  context.scale(scale, scale);
  for (const child of drawing.objects) {
    const formats = drawing.tableFormats?.get(child.id);
    drawObject(context, child, drawing.byId, false, noPreviewImage, zoom * scale, undefined, drawing.formats?.get(child.id),
      undefined, formats && { scope: placed.id, formats });
  }
  context.restore();
}

function linkedCopyCellLinkAt(object: BoardObject, copy: SyncedCopyContent, point: Vector, zoom: number, context?: CanvasRenderingContext2D | null) {
  if (object.opacity === 0) return;
  if (copy.type === 'table') {
    return linkedTableCellLinkAt(object, point, zoom, syncedTableFormats(copy, object.id) ?? { scope: object.id, formats: new Map() });
  }
  if (copy.type !== 'frame') return;
  const layout = linkedFrameLayout(object, copy.framePreview);
  if (!layout || !contains(layout, point)) return;
  const local = { x: (point.x - layout.x) / layout.scale, y: (point.y - layout.y) / layout.scale };
  const { drawing, scale } = layout;
  for (let index = drawing.objects.length - 1; index >= 0; index--) {
    const child = drawing.objects[index];
    if (child.opacity === 0 || !hitObject(child, local, zoom * scale, drawing.byId, context)) continue;
    const formats = drawing.tableFormats?.get(child.id) ?? new Map();
    return child.type === 'table' ? linkedTableCellLinkAt(child, local, zoom * scale, { scope: object.id, formats }, index) : undefined;
  }
}

function hitFrameTitle(context: CanvasRenderingContext2D, object: BoardObject, point: Vector, zoom: number) {
  if (object.frameTitleHidden || !object.text) return false;
  const { fontSize, fontStyle, fontWeight, textAlign } = textStyle(object);
  if (fontSize * zoom < 7) return false;
  const title = frameTitleBox(object, fontSize);
  if (!contains(title, point)) return false;
  context.save();
  context.font = `${fontStyle} ${fontWeight} ${fontSize}px ${BOARD_FONT}`;
  const measure = (value: string) => context.measureText(value).width;
  const width = Math.min(title.width, measure(frameTitleLine(object.text, title.width, fontSize, measure)));
  context.restore();
  const x = title.x + (textAlign === 'center' ? (title.width - width) / 2 : textAlign === 'right' ? title.width - width : 0);
  return width > 0 && contains({ ...title, x, width }, point);
}

function rotateContext(context: CanvasRenderingContext2D, x: number, y: number, angle: number) {
  context.translate(x, y);
  context.rotate(angle * Math.PI / 180);
  context.translate(-x, -y);
}

function shapeRotationGrip(object: BoardObject, camera: Viewport) {
  const offset = shapeRotationGripOffset / camera.zoom;
  return toScreen(rotateShapePoint(object, { x: object.x - offset, y: object.y + object.h + offset }), camera);
}

/** Au doigt, la poignée se prend sur 44 px, sans empiéter sur le coin qui redimensionne. */
function touchesRotationGrip(object: BoardObject, camera: Viewport, screen: Vector) {
  const gap = distance(shapeRotationGrip(object, camera), screen);
  return gap <= 22 && gap < distance(toScreen(rotateShapePoint(object, { x: object.x, y: object.y + object.h }), camera), screen);
}

function drawShapeRotationGrip(context: CanvasRenderingContext2D, { x, y }: Vector) {
  context.save();
  context.beginPath();
  context.arc(x, y, shapeRotationGripRadius, 0, Math.PI * 2);
  context.fillStyle = '#fff';
  context.fill();
  context.strokeStyle = selectionColor;
  context.lineWidth = 1.5;
  context.stroke();
  context.beginPath();
  context.arc(x, y, 4, -Math.PI / 2, Math.PI * 1.1);
  context.stroke();
  context.beginPath();
  context.moveTo(x - 5, y - 3.5);
  context.lineTo(x - 3.8, y - 1.3);
  context.lineTo(x - 1.5, y - 2.4);
  context.stroke();
  context.restore();
}

function drawRotationAngle(context: CanvasRenderingContext2D, point: Vector, angle: number) {
  drawPointerValue(context, point, `${angleNumber.format(angle)}°`);
}

function drawPointerValue(context: CanvasRenderingContext2D, { x, y }: Vector, label: string) {
  context.save();
  context.font = '600 12px system-ui, sans-serif';
  const width = context.measureText(label).width + 12;
  roundedRect(context, { x: x + 14, y: y + 10, width, height: 20 }, 5);
  context.fillStyle = '#22283a';
  context.fill();
  context.fillStyle = '#fff';
  context.textBaseline = 'middle';
  context.fillText(label, x + 20, y + 20);
  context.restore();
}

function normalizedShapeAngle(angle: number) {
  return ((angle + 180) % 360 + 360) % 360 - 180;
}

function pointerAngle(center: Vector, pointer: Vector) {
  return Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180 / Math.PI;
}

function lineEndAtAngle(start: Vector, pointer: Vector, spacing: number, bounds?: FrameBounds): Vector {
  const dx = pointer.x - start.x;
  const dy = pointer.y - start.y;
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const x = Math.round(Math.cos(angle));
  const y = Math.round(Math.sin(angle));
  let travel = (dx * x + dy * y) / (x * x + y * y);
  if (spacing) travel = Math.round(travel / spacing) * spacing;
  if (bounds) {
    const alongX = x ? (x > 0 ? bounds.x + bounds.w - start.x : start.x - bounds.x) : Infinity;
    const alongY = y ? (y > 0 ? bounds.y + bounds.h - start.y : start.y - bounds.y) : Infinity;
    const limit = Math.max(0, Math.min(alongX, alongY));
    if (travel > limit) travel = spacing ? Math.floor(limit / spacing) * spacing : limit;
  }
  return { x: start.x + x * travel, y: start.y + y * travel };
}

/** Lignes peintes sous un symbole BPMN sont-elles sous ce point ? Un texte trop petit pour être peint ne se touche pas. */
function hitOutsideLabel(object: BoardObject, band: FrameBounds, point: Vector, zoom: number, context?: CanvasRenderingContext2D | null) {
  if (!object.text || centersShapeLabel(object) || !contains(bounds(shapeLabelArea(object, band).box), point)) return false;
  const { fontSize, fontWeight, fontStyle } = textStyle(object, true);
  if (fontSize * zoom < 7) return false;
  if (!context) return contains(bounds(outsideLabelBounds(object)!), point);
  context.save();
  context.font = `${fontStyle} ${fontWeight} ${fontSize}px ${BOARD_FONT}`;
  const painted = outsideLabelBounds(object, value => context.measureText(value).width)!;
  context.restore();
  return contains(bounds(painted), point, 4 / zoom);
}

/** `linking` : une liaison vise le symbole seul ; son libellé, peint dessous, laisse passer ce qu’il recouvre. */
/** Forme sans fond ni texte : elle entoure sans couvrir. */
const isHollow = (object: BoardObject) => (object.type === 'rect' || object.type === 'ellipse') && object.fill === 'transparent' && !object.text?.trim()
  && !object.linkUrl && object.prototypeTargetId === undefined && !object.prototypeBranch && !object.prototypeControl && !bpmnObjectGeometry(object);
const encloses = (outer: BoardObject, { x, y, w, h }: BoardObject) => x >= outer.x && y >= outer.y && x + w <= outer.x + outer.w && y + h <= outer.y + outer.h;
/** Vrai loin de son contour, dans ce que la forme laisse voir. */
function insideHollow(object: BoardObject, point: Vector, zoom: number, objects: Map<string, BoardObject>) {
  const edge = 7 / zoom + (object.strokeWidth ?? 1.8);
  const { x, y, w, h } = object;
  return w > 2 * edge && h > 2 * edge && hitObject({ ...object, x: x + edge, y: y + edge, w: w - 2 * edge, h: h - 2 * edge }, point, Infinity, objects);
}

function hitObject(object: BoardObject, point: Vector, zoom: number, objects: Map<string, BoardObject>, context?: CanvasRenderingContext2D | null,
  linking = false) {
  if (lineObject(object)) {
    const geometry = connectionGeometry(object, objects);
    if (connectionStrokeHit(point, geometry, zoom)) return true;
    const area = connectionLabelArea(object, geometry.start, geometry.end, zoom, geometry.loopRight, geometry.labelCenter);
    if (!context || !area || !contains(bounds(area), point)) return false;
    context.save();
    const label = measuredConnectionLabel(context, object, area);
    context.restore();
    return !!label && contains(bounds(label), point);
  }
  point = rotateShapePoint(object, point, true);
  const box = bounds(object.type === 'frame' ? frameBox(object) : object);
  const shape = object.type === 'rect' || object.type === 'ellipse' || roundedSticky(object) ? effectiveShape(object) : undefined;
  const geometry = bpmnObjectGeometry(object);
  if (geometry) {
    const margin = 7 / zoom + (object.strokeWidth ?? 1.8) * geometry.strokeFactor / 2;
    return bpmnContains(geometry, point, margin) || contains(bounds(geometry.label), point)
      || !linking && hitOutsideLabel(object, geometry.label, point, zoom, context);
  }
  const margin = 7 / zoom + (object.type === 'pen' ? (object.strokeWidth ?? 2.5) / 2 : 0);
  if (object.type === 'frame' && context && hitFrameTitle(context, object, point, zoom)) return true;
  if (!contains(box, point, margin)) return false;
  if (object.type === 'frame') {
    return Math.min(Math.abs(point.x - box.x), Math.abs(point.x - box.x - box.width), Math.abs(point.y - box.y), Math.abs(point.y - box.y - box.height)) <= margin;
  }
  if (shape) {
    if (shape === 'ellipse') {
      const pos = center(object);
      return Math.hypot((point.x - pos.x) / (box.width / 2 + margin), (point.y - pos.y) / (box.height / 2 + margin)) <= 1;
    }
    const vertices = isBpmnShape(shape) ? undefined : shapeVertices[shape];
    if (vertices) return hitPolygon(vertices, box, point, margin);
  }
  if (object.type === 'pen') {
    const points = object.points ?? [];
    const localPoint = { x: point.x - object.x, y: point.y - object.y };
    if (points.length === 1) return distance(points[0], localPoint) <= margin;
    return points.some((next, index) => index > 0 && segmentDistance(localPoint, points[index - 1], next) <= margin);
  }
  return true;
}

type StrokeStyle = ReturnType<typeof resolveBrushPreset>;
type DrawableObjectType = Exclude<ObjectType, 'video'>;
/** Outils qui attendent un point du tableau : `Entrée` pose leur objet au milieu de la vue. */
const centredTools = new Set<CanvasProps['tool']>(['rect', 'ellipse', 'arrow', 'frame', 'card', 'table', 'code', 'document', 'chart']);
type GestureEvent = Pick<ReactPointerEvent<HTMLElement>, 'button' | 'clientX' | 'clientY' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'pointerType'>;

/** Un doigt qui appuie tremble de quelques pixels. */
const fingerSlop = 9;
const angleNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
/** Écrit dès la création : un tableau sans texte, comme ceux d’avant, garde son en-tête d’exemple. */
const blankTable = serializeTableText(Array.from({ length: 3 }, () => ['', '', '']));

function makeObject(tool: DrawableObjectType | 'highlight', id: string, start: Vector, end: Vector, path: Vector[], click: boolean, shape?: ShapeKind, strokeStyle?: StrokeStyle): BoardObject {
  const type = tool === 'highlight' ? 'pen' : tool;
  const box = dragBox(start, end);
  // Un tableau neuf a la place de recevoir des post-it : sept de large, quatre de haut, comme dans Mural.
  const dimensions: Record<DrawableObjectType, [number, number]> = {
    sticky: [defaultStickyDimensions.w, defaultStickyDimensions.h], rect: [180, 106], ellipse: [155, 108], text: [260, 36], pen: [1, 1],
    line: [162, 0], arrow: [162, 0], frame: [750, 635], image: [255, 155], connector: [162, 0], card: [228, 125], table: [1110, 660], code: [410, 236], document: [405, 300], chart: [490, 300],
  };
  const [width, height] = dimensions[type];
  const object: BoardObject = { id, type, x: box.x, y: box.y, w: Math.max(box.width, 8), h: Math.max(box.height, 8) };
  if (click) Object.assign(object, { x: start.x, y: start.y, w: width, h: height });
  if (type === 'line' || type === 'arrow' || type === 'connector') {
    if (click) return { ...object, color: newLineInk };
    return {
      ...object,
      color: newLineInk,
      w: box.width,
      h: box.height,
      points: [{ x: start.x - box.x, y: start.y - box.y }, { x: end.x - box.x, y: end.y - box.y }],
    };
  }
  if (type === 'pen') {
    const brush = tool === 'highlight' ? 'highlight' : 'pen';
    let left = start.x;
    let top = start.y;
    let right = start.x;
    let bottom = start.y;
    for (const point of path) {
      left = Math.min(left, point.x);
      top = Math.min(top, point.y);
      right = Math.max(right, point.x);
      bottom = Math.max(bottom, point.y);
    }
    return { ...object, x: left, y: top, w: right - left, h: bottom - top,
      ...(strokeStyle ?? resolveBrushPreset(brush, defaultBrushPresets[brush])),
      points: path.map((point) => ({ x: point.x - left, y: point.y - top })),
    };
  }
  if (type === 'sticky') return { ...object, color: defaultStickyColor, text: '' };
  if (type === 'text') {
    // Un texte posé avec l’outil naît comme celui du panneau : même taille, même largeur.
    const text = { ...object, ...(click && { w: roomForText() }), fontSize: newTexts.paragraph.fontSize };
    return { ...text, h: textBoxHeight(text, 1), text: '' };
  }
  if (type === 'code') return { ...object, text: '' };
  if (type === 'document') return { ...object, text: encodeBoardDocument(blankBoardDocument()) };
  if (type === 'chart') return { ...object, text: encodeBoardChart(blankBoardChart()) };
  if (type === 'ellipse') return { ...object, shape: 'ellipse', ...creationShapeStyle };
  if (type === 'rect') return { ...object, ...(shape && { shape }), ...creationShapeStyle };
  if (type === 'frame') return { ...object, text: t('Zone'), ...newFrameStyle };
  if (type === 'card') return { ...object, text: t('Carte') };
  if (type === 'table') return { ...object, text: blankTable, stroke: '#6b7084', strokeWidth: 2 };
  return object;
}

/** Dessin et champ de saisie d’un objet posé hors de la scène commune : ce qu’une personne écrit pendant le mode privé. */
export const privateDrawing: PrivateDrawing = {
  paint: (context, object, { zoom, paper, editing, picture }) => drawObject(context, object, new Map(), editing, () => picture, zoom, paper),
  editorStyle: (object, text, paper) => {
    const style = editorStyle(object, { x: 0, y: 0, zoom: 1 }, new Map(), { width: object.w, height: object.h }, text, false, undefined, paper?.surface);
    return { ...style, backgroundColor: 'transparent', color: object.type === 'text' ? renderedLabelColor(object, String(style.color), paper?.ink) : style.color };
  },
  textHeight: object => fittedTextHeight(object),
};

export { convertedTextSize, fittedMindMapNode, resizedMindMapNode, fittedTextHeight, shapeLabelOverflows, stickyLabelFontSize, stickyLabelOverflows } from './board-rich-text-canvas';

export function createCanvasSticky(point: Point, color?: string, spacing = 0): BoardObject {
  const origin = spacing > 0 ? snapGridPoint(point, spacing) : point;
  const note = makeObject('sticky', crypto.randomUUID(), origin, origin, [], true);
  return color ? { ...note, color } : note;
}

/** `textWidth` : place laissée à un titre ou à un paragraphe, voir `roomForText`. */
export function createCanvasObjectAt(point: Point, variant: CanvasPlacementKind, spacing = 0, textWidth = roomForText()): BoardObject {
  const origin = spacing > 0 ? snapGridPoint(point, spacing) : point;
  if (variant === 'rect' || variant === 'ellipse' || variant === 'frame') {
    return { ...makeObject(variant, crypto.randomUUID(), origin, origin, [], true, variant === 'rect' ? 'rectangle' : undefined),
      ...(variant !== 'frame' && memberShapeStyle) };
  }
  if (variant === 'line' || variant === 'connector') {
    const line = makeObject(variant, crypto.randomUUID(), origin, origin, [], true);
    const start = { x: point.x - line.w / 2, y: point.y };
    return { ...line, ...(spacing > 0 ? snapGridPoint(start, spacing) : start) };
  }
  const text: BoardObject = { ...makeObject('text', crypto.randomUUID(), origin, origin, [], true), w: textWidth, ...newTexts[variant] };
  return { ...text, h: textBoxHeight(text, 1) };
}

export type PanelObjectKind = 'table' | 'card' | 'code' | 'document' | 'chart' | 'frame';

/** Objet créé depuis un panneau d’outil, à la taille de départ de son type. */
export function createPanelObject(kind: PanelObjectKind, origin: Point): BoardObject {
  return makeObject(kind, crypto.randomUUID(), origin, origin, [], true);
}

/** Grille que l’on pose, vide et avec la bande de son titre. */
export const newGridTitleBand = gridTitleBand({ type: 'frame', gridArea: { version: 1, noteIds: [] }, ...newFrameStyle });

export function panelObjectSize(kind: PanelObjectKind | 'grid') {
  const { w, h } = kind === 'grid' ? layoutGridArea({ x: 0, y: 0, w: 420 }, []) : createPanelObject(kind, { x: 0, y: 0 });
  return { w, h: kind === 'grid' ? h + newGridTitleBand : h };
}

type Corner = 'nw' | 'ne' | 'sw' | 'se';
type ResizeHandle = Corner | 'n' | 's' | 'w' | 'e';
/** Objets d’une sélection qui s’agrandissent d’un bloc, et leur cadre. `stickyRevision` : des post-it libres seulement, que le serveur confirme en un seul changement. */
/** Coin ou côté tiré. `free` : la sélection s’étire, `keepProportions` disant si Maj la retient. */
type SelectionPull = SelectionScale & { handle: SelectionHandle | SelectionSide; free: boolean };
type SelectionScale = { ids: readonly string[]; objects: BoardObject[]; frame: FrameBounds; stickyRevision?: number };
/** Écart voulu, ou calculé depuis les bandes en place au moment où le réglage s’applique. */
type SpacingChange = number | ((bands: readonly SpacingBand[]) => number);
type ResizeTarget = { object: BoardObject; handle: ResizeHandle; anchor: Vector; grip: Vector; selection?: SelectionPull;
  keepProportions?: boolean; textRevision?: number };
const resizeCursor: Record<ResizeHandle, string> = {
  nw: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', se: 'nwse-resize',
  n: 'ns-resize', s: 'ns-resize', w: 'ew-resize', e: 'ew-resize',
};
const resizeHandleAngles = { w: 0, e: 0, nw: 45, se: 45, n: 90, s: 90, ne: 135, sw: 135 } satisfies Record<ResizeHandle, number>;
function resizeTargetCursor({ object, handle, selection }: ResizeTarget) {
  const angle = selection ? 0 : shapeRotationDegrees(object);
  if (!angle) return resizeCursor[handle];
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][(Math.round((resizeHandleAngles[handle] + angle) / 45) + 4) % 4];
}
const oppositeCorner: Record<Corner, Corner> = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' };
type FrameSelectionObservation = { sources: BoardObject[]; revision: number };
type GridDrag = {
  source: BoardObject;
  candidates: string[];
  /** Tableau au début du geste d’une grille, pour les post-it qu’elle recouvre. */
  areas?: AreaScene;
  preview?: { areaId: string; index: number; expectedArea: ReturnType<typeof gridAreaSnapshot>; box: Box;
    /** La grille et son contenu tels qu’ils seront si le post-it se pose là. */
    size: Pick<BoardObject, 'w' | 'h'>; places: { id: string; x: number; y: number }[] };
};
type StickySketchGesture = { pointerId: number; before: StickySketch; camera: Viewport }
  & ({ outside: Vector; moved: boolean } | { pencil: SketchPoint[] } | { eraser: true });
type StickySketchDraft = { note: BoardObject; strokes: StickySketch; gesture?: StickySketchGesture; finishing?: boolean; /** Un stylet a servi : le doigt ne trace plus. */ pen?: true };
type KeyboardContainer = { kind: 'frame'; id: string }
  | { kind: 'group'; id: string; parentId: string | null; anchorId: string };
type KeyboardContainerLevel = { container: KeyboardContainer; anchor: BoardObject; children: BoardObject[] };

type MarqueeCandidates = { free: BoardObject[]; all: BoardObject[] };

type Interaction =
  | { kind: 'pan'; screen: Vector; origin: Viewport; secondary?: true; background?: true; add?: true; areaId?: string; vote?: { hold?: number; done?: true }; comment?: boolean; /** Doigt posé sur un objet : la vue ne le suit qu’une fois qu’il a vraiment glissé. */ resting?: boolean }
  | { kind: 'context-menu'; screen: Vector }
  | { kind: 'marquee'; start: Vector; end: Vector; add: boolean; areaId?: string; everything: boolean; candidates: MarqueeCandidates;
    /** Parti d’un objet verrouillé : sans mouvement, ce clic choisit cet objet. */
    pressed?: string }
  | { kind: 'zoom-area'; start: Vector; end: Vector; out: boolean }
  | { kind: 'prototype-link'; link: PrototypeCanvasLink; frames: BoardObject[]; start: Vector; end: Vector }
  | { kind: 'duplicate-frame'; frame: BoardObject; size: Pick<FrameBounds, 'w' | 'h'>; start: Vector; end: Vector; place: (point: Point) => void }
  | { kind: 'duplicate-objects'; sources: BoardObject[]; scene: Map<string, BoardObject>; start: Vector; end: Vector;
      current: () => boolean; place: (translation: Point, at: Point) => void }
  | { kind: 'rotate-shape'; object: BoardObject; center: Vector; start: Vector; angle: number; turned?: number; pointerAngle?: number; moved: boolean;
      current: () => boolean; place: (angle: number) => void }
  | { kind: 'line-end'; object: BoardObject; edge: LineEdge; start: Vector; end: Vector; fixed: Vector; spacing: number;
      targetId?: string; targetSide?: ConnectionSide; targetShare?: number; targetCell?: TableCell }
  | { kind: 'line-label'; id: string; start: Vector; end: Vector; offset: Vector }
  | { kind: 'line-bend'; id: string; start: Vector; end: Vector; share: number }
  | { kind: 'line-shape'; object: BoardObject; segment: HeldSegment; start: Vector; end: Vector }
  | { kind: 'move'; start: Vector; end: Vector; ids: string[]; background?: true; snap?: { origin: Vector; spacing: number };
      frameLayout?: ReturnType<typeof frameMoveSelection>; nestingFrame?: BoardObject; notePlacement?: BoardObject;
      lockMoveAxis?: true; axis?: 'x' | 'y'; pointer?: Vector; clickSelection?: string[]; dragSelection?: string[];
      frameObject?: { source: BoardObject; revision: number };
      frameSelection?: FrameSelectionObservation;
      gridDrag?: GridDrag;
      observations?: Map<string, CanvasNoteObservation>;
      toolbar?: { source: BoardObject; moved: boolean };
      branch?: BranchDrag;
      area?: { ids: string[]; drag: AreaDrag }; keepParent?: boolean; drop?: { x: number; y: number; keepParent: boolean; result: AreaDrop };
      alignment?: { box: GuideBox; targets: AlignmentTargets; guides: AlignmentGuide[] } }
  | (ResizeTarget & { kind: 'resize'; start: Vector; end: Vector; spacing: number; note?: CanvasNoteResizeObservation; areas?: AreaScene })
  | { kind: 'turn'; selection: SelectionScale; center: Vector; start: Vector; base: number; turned: number; angle: number; pointerAngle?: number; moved: boolean }
  | { kind: 'spacing'; axis: SpacingAxis; index: number; bands: number; ids: readonly string[]; start: Vector; end: Vector; gap?: number }
  | { kind: 'erase'; start: Vector; end: Vector; candidates: string[]; hits: Map<string, BoardObject>;
    /** Diamètre à l’écran, et ce qui reste de chaque trait quand la gomme efface par touches. */
    size: number; cuts?: Map<string, Point[][]>; dragged: boolean; toggle: boolean }
  | { kind: 'laser'; last: Vector; points: Vector[]; lastSent: number; dirty: boolean }
  | { kind: 'create'; begunPrivate?: true; id: string; type: DrawableObjectType | 'highlight'; start: Vector; end: Vector; path: Vector[]; strokeStyle?: StrokeStyle;
      assistedDrawing?: boolean; stickyEpoch?: symbol; shapeEpoch?: symbol; penEpoch?: symbol; rawLineEnd?: Vector; stickyGeometry?: StickyGeometry;
      connector?: { epoch: symbol; from: VisitorConnectorAnchor; hoveredId?: string; to?: VisitorConnectorAnchor };
      memberDrop?: ConnectorDropDraft; sourceId?: string; sourceSide?: ConnectionSide; sourceCell?: TableCell; targetId?: string; targetSide?: ConnectionSide; targetCell?: TableCell; fromPoint?: boolean; pressed?: Point;
      snap?: { pointer: Vector; rawEnd: Vector; spacing: number }; areas?: AreaScene };

type ConnectorSuggestion = { draft: ConnectorDropDraft; object: BoardObject; side?: ConnectionSide; cell?: TableCell; point: Point; screen: Point; temporary: boolean };
/** Ce qu’un clic sur le point survolé créerait. */
type LinkAhead = { source: BoardObject; side: ConnectionSide; pair?: [BoardObject, BoardObject] };
type LaserStroke = Extract<Interaction, { kind: 'laser' }>;
/** Gestes qui écrivent sur le tableau une fois relâchés. */
type WritingGesture = Extract<Interaction, { kind: 'move' | 'resize' | 'spacing' | 'erase' | 'create' }>;
const laserHoldDelay = 250;
const inkTools: ReadonlySet<Tool> = new Set(['pen', 'highlight', 'eraser']);

function drawnPaletteSticky({ id, start, end }: Extract<Interaction, { kind: 'create' }>,
  geometry: StickyGeometry, click: boolean): BoardObject {
  const note = makeObject('sticky', id, start, end, [], click);
  if (click || (start.x === end.x && start.y === end.y)) return { ...note, ...geometry };
  if (geometry.w !== geometry.h && geometry.shape !== 'ellipse') return note;
  const side = Math.max(note.w, note.h);
  return { ...note, ...geometry, w: side, h: side,
    x: end.x < start.x ? start.x - side : start.x, y: end.y < start.y ? start.y - side : start.y };
}

/** Sous ce zoom, un objet à peine posé n’est pas lisible : la vue s’en rapproche. */
const farZoom = .3;
const readableZoom = .4;
const contextDragThreshold = 4;
const keyboardResizeScale = 1.1;
const memberCreationShortcuts = new Map<string, CanvasCreationShortcut>([
  ['l', 'line'], ['c', 'connector'], ['u', 'image'],
]);
const stickyCreationShortcuts = new Map<string, 'square' | 'wide' | 'round'>([
  ['n', 'square'], ['m', 'wide'], ['x', 'round'],
] as const);
const inspectableCanvasTypes = new Set<BoardObject['type']>(['sticky', 'text', 'rect', 'ellipse', 'image', 'document', 'video']);

function frameShellOrigin(action: Extract<Interaction, { kind: 'duplicate-frame' }>): Vector {
  return { x: action.frame.x + action.end.x - action.start.x, y: action.frame.y + action.end.y - action.start.y };
}

/** Geste qui peut faire défiler la vue au bord, avec le dernier mouvement à rejouer pendant que la main reste immobile. */
interface EdgeWatch { action: Interaction; screen: Vector; left: LeftEdges; running?: boolean; last?: number; aligned?: number;
  event?: Pick<ReactPointerEvent<HTMLElement>, 'type' | 'clientX' | 'clientY' | 'pointerId' | 'pointerType' | 'buttons' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'> }

function isSecondaryGesture(action: Interaction | null) {
  return action?.kind === 'context-menu' || (action?.kind === 'pan' && action.secondary === true);
}

function prototypeFrameAt(objects: readonly BoardObject[], point: Vector) {
  for (let index = objects.length - 1; index >= 0; index--) {
    const frame = objects[index];
    if (frame.type === 'frame' && frame.w > 0 && frame.h > 0 && contains(bounds(frameBox(frame)), point)) return frame;
  }
  return undefined;
}

type TouchAnchor = { ids: [number, number]; world: Vector; separation: number; zoom: number };
type TouchGesture = {
  points: Map<number, Vector>;
  navigating: boolean;
  anchor: TouchAnchor | null;
  selection: string[] | null;
  zoomDirty: boolean;
  suppressDoubleClick: boolean;
};

type TextSelection = { start: number; end: number };
type CanvasTextLink = TextSelection & { objectId: string; href: string; navigationHref?: string };
type CanvasToolbarTextLink = ReturnType<typeof boardRichTextLinks>[number] & {
  cell?: LinkedCellLink; key?: string; navigationHref?: string; context?: string;
};
const linkPressTravel = 3;
const reactionPointerTravel = 5;

type PaintedReaction = StickyReactionCount & { objectId: string; box: Box };
const linkPressDuration = 600;
type RichEdit = {
  session: { scope: string; submit: NonNullable<CanvasProps['submitRichText']>; expectedFormat: BoardLabelTextFormat | null;
    textReadOnly?: true };
  format: BoardLabelTextFormat | null;
  selection?: TextSelection;
  saving?: boolean;
  needsExplicitSave?: boolean;
  composing?: boolean;
  /** Le clavier est dans la barre : le canevas garde le passage sélectionné visible. */
  away?: boolean;
  /** Mise en forme choisie sans passage, pour la prochaine frappe. */
  typing?: BoardRichTextSelectionPatch;
  conflicted?: true;
  error?: string;
};
type Edit = {
  object: BoardObject;
  value: string;
  rich?: RichEdit;
  stickyGridId?: string;
  noteObservation?: CanvasNoteObservation;
  connectorLabel?: { target: VisitorConnectorStyleTarget; preserve: (text: string) => void };
  /** Ouverte par une touche : la frappe s’ajoute à la fin du texte. */
  typed?: true;
  /** Ouverte par un clic : curseur, mot ou texte visé. Sinon tout le texte est choisi. */
  passage?: TextSelection;
};
type RichComposition = { draft: Edit; before: TextSelection; saveOnEnd: boolean; timer?: number };

function textSelection(editor: HTMLTextAreaElement): TextSelection {
  return { start: editor.selectionStart, end: editor.selectionEnd };
}

/** Applique à la frappe le style choisi juste avant, sans passage sélectionné. */
function typedFormat(text: string, format: BoardLabelTextFormat | null, range: TextSelection, typing?: BoardRichTextSelectionPatch) {
  if (!typing || range.start >= range.end) return format;
  const styled = applyBoardRichTextSelectionStyle(text, format, range, typing);
  return styled.ok ? styled.format : format;
}

/** Le texte d’un objet, ou une saisie, tel que son champ le montre. */
function fieldText(object: BoardObject, text = object.text ?? '') {
  return object.type === 'frame' ? frameTitleText(text) : text;
}

/** Le texte de ce champ, tel qu’il se montre. Les lignes collées dans un titre se suivent ; le curseur reste derrière elles. */
function shownText(field: HTMLTextAreaElement, object: BoardObject) {
  const { value } = field;
  const text = fieldText(object, value);
  if (text !== value) {
    const caret = text.length - fieldText(object, value.slice(field.selectionEnd)).length;
    field.value = text;
    field.setSelectionRange(caret, caret);
  }
  return text;
}

function richDraftChanged(edit: Edit, rich: RichEdit) {
  return (edit.object.text ?? '') !== edit.value || (rich.format !== rich.session.expectedFormat
    && JSON.stringify(rich.format) !== JSON.stringify(rich.session.expectedFormat));
}

function corners(box: Box): Record<Corner, Vector> {
  return {
    nw: { x: box.x, y: box.y },
    ne: { x: box.x + box.width, y: box.y },
    sw: { x: box.x, y: box.y + box.height },
    se: { x: box.x + box.width, y: box.y + box.height },
  };
}

function canResize(object: BoardObject) {
  return object.type !== 'pen' && !lineObject(object) && !object.locked;
}

function basicShape(type: string): type is VisitorBasicShapeType {
  return type === 'rect' || type === 'ellipse';
}

// Un post-it garde toujours ses proportions, une image aussi sauf avec Maj ; Maj les fixe pour tous les autres objets.
function keepsProportions(object: BoardObject, shift: boolean) {
  return object.type === 'sticky' || (object.type === 'image' ? !shift : shift);
}

function canResizeSelection(object: BoardObject, permissions?: CanvasNotePermissions) {
  const target = permissions?.resize?.target;
  return canResize(object) && (!permissions || (!object.groupId && target?.id === object.id
    && object.type === (target.objectType ?? 'sticky')));
}

function sameNoteResizeTarget(observed: CanvasNoteResizeTarget, current: CanvasNoteResizeTarget | undefined) {
  return current?.id === observed.id && current.scope === observed.scope && current.generation === observed.generation
    && current.objectType === observed.objectType && current.connectionEpoch === observed.connectionEpoch;
}

function canType(object: BoardObject) {
  return object.type !== 'pen' && object.type !== 'table' && !object.locked;
}

/** Objets que la première lettre tapée ouvre. Lignes, zones et tableaux gardent leur double-clic. */
function writesOnType(object: BoardObject) {
  return canType(object) && ['sticky', 'rect', 'ellipse', 'text', 'card'].includes(object.type);
}

/** Post-it dont le contenu est un croquis : y écrire mêlerait les deux. Une ancienne note qui porte déjà les deux reste ouverte à la saisie. */
function holdsOnlySketch(object: BoardObject) {
  return object.type === 'sticky' && !object.text && Boolean(object.stickySketch?.length);
}

function isRichShapeEdit(edit: Edit) {
  return Boolean(edit.rich && (edit.object.type === 'rect' || edit.object.type === 'ellipse'));
}

function resized({ anchor, end, grip, handle, object, keepProportions, textRevision }: Extract<Interaction, { kind: 'resize' }>): Partial<FrameBounds> & { fontSize?: number; points?: Point[] } {
  if (textRevision !== undefined && handle !== 'n' && handle !== 's') return resizeText(object, handle, grip, end);
  if (shapeRotationDegrees(object)) {
    const fixed = rotateShapePoint(object, anchor, true);
    const local = rotateShapePoint(object, end, true);
    const changesWidth = /[we]/u.test(handle);
    const changesHeight = /[ns]/u.test(handle);
    const horizontal = handle.includes('w') ? -1 : 1;
    const vertical = handle.includes('n') ? -1 : 1;
    const { w: previousWidth, h: previousHeight } = object;
    const dx = changesWidth ? (local.x - fixed.x) * horizontal : previousWidth;
    const dy = changesHeight ? (local.y - fixed.y) * vertical : previousHeight;
    let w = dx;
    let h = dy;
    if (keepProportions && handle.length === 2) {
      const scale = clamp((dx * previousWidth + dy * previousHeight) / (previousWidth ** 2 + previousHeight ** 2),
        Math.max(16 / previousWidth, 16 / previousHeight), Math.min(1e6 / previousWidth, 1e6 / previousHeight));
      w = previousWidth * scale;
      h = previousHeight * scale;
    }
    w = clamp(w, 16, 1e6);
    h = clamp(h, 16, 1e6);
    const center = rotateShapePoint(object, { x: fixed.x + (changesWidth ? horizontal * w / 2 : 0),
      y: fixed.y + (changesHeight ? vertical * h / 2 : 0) });
    return { x: clamp(center.x - w / 2, -1e8, 1e8), y: clamp(center.y - h / 2, -1e8, 1e8), w, h };
  }
  if (keepProportions && handle.length === 2) {
    const west = handle.includes('w');
    const north = handle.includes('n');
    const { w, h } = object;
    const dx = (end.x - anchor.x) * (west ? -1 : 1);
    const dy = (end.y - anchor.y) * (north ? -1 : 1);
    // Project the pointer onto the diagonal through the fixed corner, then clamp the common scale.
    const requested = (dx * w + dy * h) / (w * w + h * h);
    const minimumWidth = west ? Math.max(16, anchor.x - 1e8) : 16;
    const minimumHeight = north ? Math.max(16, anchor.y - 1e8) : 16;
    const maximumWidth = west ? Math.min(1e6, anchor.x + 1e8) : 1e6;
    const maximumHeight = north ? Math.min(1e6, anchor.y + 1e8) : 1e6;
    const scale = clamp(requested, Math.max(minimumWidth / w, minimumHeight / h), Math.min(maximumWidth / w, maximumHeight / h));
    const width = clamp(w * scale, minimumWidth, maximumWidth);
    const height = clamp(h * scale, minimumHeight, maximumHeight);
    return { x: west ? anchor.x - width : anchor.x, y: north ? anchor.y - height : anchor.y, w: width, h: height };
  }
  const box = dragBox(anchor, end);
  // Ramené à la taille minimale, l’objet garde son bord opposé en place.
  const w = Math.max(16, box.width), h = Math.max(16, box.height);
  const x = end.x < anchor.x ? anchor.x - w : anchor.x, y = end.y < anchor.y ? anchor.y - h : anchor.y;
  if (handle === 'w' || handle === 'e') return { x, w };
  if (handle === 'n' || handle === 's') return { y, h };
  return { x, y, w, h };
}

function textHandles(box: Box): Record<TextGrip, Vector> {
  const { x, y, width, height } = box;
  return { ...corners(box), w: { x, y: y + height / 2 }, e: { x: x + width, y: y + height / 2 } };
}

function drawSelection(context: CanvasRenderingContext2D, box: Box, handles: boolean, text = false, padding = selectionOutlinePadding) {
  const outline = { x: box.x - padding, y: box.y - padding, width: box.width + 2 * padding, height: box.height + 2 * padding };
  context.lineWidth = selectionStrokeWidth;
  context.strokeStyle = selectionColor;
  roundedRect(context, outline, 4);
  context.stroke();
  if (!handles) return;
  context.fillStyle = '#fff';
  const halfSize = selectionHandleHalfSize;
  for (const point of Object.values(text ? textHandles(outline) : corners(outline))) {
    roundedRect(context, { x: point.x - halfSize, y: point.y - halfSize, width: 2 * halfSize, height: 2 * halfSize }, 1.7);
    context.fill();
    context.stroke();
  }
}

function selectionDamageBox(object: BoardObject, zoom: number, hasHandles: boolean): Box {
  const handle = hasHandles ? selectionHandleHalfSize : 0;
  const rotated = shapeRotationDegrees(object) !== 0;
  const marks = hasConnectionPoints(object, zoom) ? connectionPointReach : object.locked ? 18 : 0;
  const padding = Math.max(marks, selectionOutlinePadding + handle + selectionStrokeWidth / 2 + 1) * (rotated ? Math.SQRT2 : 1) / zoom;
  const area = rotatedShapeBounds(object, { x: object.x, y: object.y, w: object.w, h: object.h });
  return { x: area.x - padding, y: area.y - padding, width: area.w + 2 * padding, height: area.h + 2 * padding };
}

function editorStyle(object: BoardObject, viewport: Viewport, objects: Map<string, BoardObject>, area: { width: number; height: number },
  draft = object.text ?? '', richShape = false, textBackground?: string, surface?: string): CSSProperties {
  if (object.type === 'sticky') {
    const { zoom } = viewport;
    const point = toScreen(object, viewport);
    const layout = stickyTextLayout(object, draft);
    const horizontal = layout.padding * zoom;
    const top = (layout.paddingTop + layout.offset) * zoom;
    const bottom = (object.h - layout.paddingTop - layout.height) * zoom;
    return {
      left: point.x, top: point.y,
      width: Math.max(1, object.w * zoom), height: Math.max(1, object.h * zoom),
      minWidth: 0, minHeight: 0, padding: `${top}px ${horizontal}px ${Math.max(0, bottom)}px`,
      fontFamily: stickyTextFont, fontSize: Math.max(1, layout.size * zoom), fontWeight: layout.weight, fontStyle: layout.italic,
      color: textStyle(object, false, surface).textColor, textAlign: layout.align, lineHeight: `${Math.max(1, layout.leading * zoom)}px`,
      overflowWrap: 'anywhere', scrollbarWidth: 'none', tabSize: 4,
      ...(shapeRotationDegrees(object) && { transform: `rotate(${shapeRotationDegrees(object)}deg)`, transformOrigin: 'center' }),
      backgroundColor: overlaidColor(objectBodyFill(object), surface) ?? objectBodyFill(object), outlineColor: selectionColor, ...(roundedSticky(object) && { borderRadius: '50%' }),
    };
  }
  if (lineObject(object)) {
    const { start, end, labelCenter } = connectionGeometry(object, objects);
    const point = toScreen(labelCenter ?? connectionMidpoint(start, end), viewport);
    const label = connectionLabelStyle(object);
    const fontSize = clamp(label.size * viewport.zoom, 11, 72);
    const width = Math.min(Math.max(1, area.width - 16), clamp(distance(start, end) * viewport.zoom * 0.8, 96, 360));
    // Entre deux objets proches, le champ reste étroit et grandit avec le texte.
    const rows = draft.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length * fontSize * 0.6 / (width - 10))), 0);
    const height = Math.min(Math.max(1, area.height - 16), Math.max(36, fontSize * 1.45 * Math.min(4, rows) + 12));
    return {
      left: clamp(point.x - width / 2, 8, Math.max(8, area.width - width - 8)),
      top: clamp(point.y - height / 2, 8, Math.max(8, area.height - height - 8)),
      width, height, fontFamily: BOARD_FONT, fontSize, padding: 5,
      fontWeight: label.weight, fontStyle: label.italic, textAlign: 'center', color: label.color,
      backgroundColor: connectionLabelBackground, outlineColor: selectionColor,
    };
  }
  const bpmn = bpmnObjectGeometry(object);
  const labelArea = richShape || bpmn ? shapeLabelArea(object, bpmn?.label) : { box: object, bounded: false };
  const { fontSize, padding, fontWeight, fontStyle, textColor, textAlign } = textStyle(object.text === draft ? object : { ...object, text: draft }, !!bpmn, surface);
  // Sous un symbole BPMN, le champ suit les lignes saisies, avec une de plus : ce qui est posé dessous reste à portée.
  const written = bpmn && outsideLabelBounds({ ...object, text: draft || ' ' });
  const box = bounds(written ? { ...labelArea.box, h: Math.min(labelArea.box.h, written.h + fontSize * 1.35) } : labelArea.box);
  const inset = shapeLabelInset(labelArea, padding);
  const title = object.type === 'frame' ? frameTitleBox(object, fontSize) : undefined;
  const point = toScreen(title ?? box, viewport);
  const matchCanvas = richShape || ((title || object.type === 'text') && fontSize * viewport.zoom >= 7);
  return {
    left: point.x,
    top: point.y,
    width: Math.max(bpmn || matchCanvas ? 1 : 80, (title?.width ?? box.width) * viewport.zoom),
    height: Math.max(bpmn || matchCanvas ? 1 : 30, (title?.height ?? box.height) * viewport.zoom),
    ...(bpmn || matchCanvas ? { minWidth: 0, minHeight: 0 } : {}),
    // Le texte d’attente d’un nœud vide se lit au milieu, là où le texte sera peint.
    padding: matchCanvas && !draft && isMindMapNode(object) ? `${Math.max(0, (box.height - fontSize * 1.35) / 2) * viewport.zoom}px ${inset * viewport.zoom}px 0`
      : title ? 0 : matchCanvas ? inset * viewport.zoom : clamp(inset * viewport.zoom, bpmn ? 0 : 3, 35),
    fontFamily: BOARD_FONT,
    fontSize: matchCanvas ? Math.max(1, fontSize * viewport.zoom) : clamp(fontSize * viewport.zoom, 11, 72),
    ...(matchCanvas && { lineHeight: `${Math.max(1, (title?.height ?? fontSize * 1.35) * viewport.zoom)}px` }),
    fontWeight,
    fontStyle,
    textAlign,
    color: renderedLabelColor(object, textColor, textBackground ? textBackgroundInk(textBackground) : undefined),
    ...(shapeRotationDegrees(object) && { transform: `rotate(${shapeRotationDegrees(object)}deg)`,
      transformOrigin: `${(object.x + object.w / 2 - box.x) * viewport.zoom}px ${(object.y + object.h / 2 - box.y) * viewport.zoom}px` }),
    backgroundColor: textBackground ?? (titleOnFill(object) || !bpmn && (object.type === 'rect' || object.type === 'ellipse' || object.type === 'card')
      || bpmn?.outline === 'rounded-rectangle' ? overlaidColor(objectBodyFill(object), surface) ?? objectBodyFill(object) : '#fff'),
    outlineColor: selectionColor,
  };
}

function sameObjectOrder(before: BoardObject, after: BoardObject) {
  return before.id === after.id && before.type === after.type && before.layer === after.layer
    // La place d’une zone compte : elle se dessine après celles qui l’entourent.
    && (before.type !== 'frame' || before.frameParentId === after.frameParentId && Boolean(before.gridArea) === Boolean(after.gridArea)
      && before.x === after.x && before.y === after.y && before.w === after.w && before.h === after.h);
}

function positionChangeIndices(changes: CanvasProps['positionChanges'], before: BoardObject[], after: BoardObject[]) {
  if (changes?.before !== before || changes.after !== after || before.length !== after.length) return undefined;
  let last = -1;
  for (const index of changes.indices) {
    if (!Number.isInteger(index) || index <= last || index >= after.length
      || !before[index] || !after[index] || !sameObjectOrder(before[index], after[index])) return undefined;
    last = index;
  }
  return changes.indices;
}

function drawMindMapBranches(context: CanvasRenderingContext2D, branches: BoardObject[], objects: Map<string, BoardObject>, view: Box, loadImage: (url: string) => HTMLImageElement | undefined,
  selectedChildId?: string, zoom = 1) {
  for (const branch of branches) {
    if (!objectIsVisible(branch, view, objects)) continue;
    if (selectedChildId && branch.toId === selectedChildId) {
      drawObject(context, { ...branch, text: undefined, stroke: selectionColor, strokeWidth: (branch.strokeWidth ?? 2.5) + 5 / zoom,
        opacity: .45, linePattern: 'solid', lineStartArrow: 'none', lineEndArrow: 'none' }, objects, false, loadImage);
    }
    drawObject(context, branch, objects, false, loadImage);
  }
}

function toolCursor({ tool, canEdit, canLaser, notePlacement, voting }: Pick<CanvasProps, 'tool' | 'canEdit' | 'canLaser' | 'notePlacement' | 'voting'>) {
  if (voting) return 'pointer';
  if (notePlacement && canEdit && tool === 'select') return 'crosshair';
  if (tool === 'hand') return 'grab';
  if (tool === 'comment') return commentCursor;
  if (tool === 'laser') return canLaser ? 'crosshair' : 'default';
  if (tool === 'select' || !canEdit) return 'default';
  return tool === 'text' ? 'text' : 'crosshair';
}

const exportImages = new Map<string, Promise<HTMLImageElement | undefined>>();

function decodeExportImage(url: string) {
  const previous = exportImages.get(url);
  if (previous) {
    exportImages.delete(url);
    exportImages.set(url, previous);
    return previous;
  }
  if (heavyPicture(url)) return Promise.resolve(undefined);
  const image = new Image();
  image.referrerPolicy = 'no-referrer';
  image.src = url;
  const decoded = image.decode().then(() => image, () => undefined);
  if (exportImages.size >= 24) {
    const oldest = exportImages.keys().next().value;
    if (oldest !== undefined) exportImages.delete(oldest);
  }
  exportImages.set(url, decoded);
  return decoded;
}

function enclosingObjectBounds(objects: readonly BoardObject[], indexed: Map<string, BoardObject>, frameTitleSpace = 0,
  measure: (object: BoardObject, indexed: Map<string, BoardObject>) => Box = paintedObjectBounds): Box | undefined {
  if (!objects.length) return undefined;
  let left = Number.POSITIVE_INFINITY;
  let top = left;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = right;
  for (const object of objects) {
    const box = measure(object, indexed);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y - (object.type === 'frame' && !frameTitleInside(object) ? frameTitleSpace : 0));
    right = Math.max(right, box.x + box.width);
    bottom = Math.max(bottom, box.y + box.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Cadre peint d’un objet dans un export : un tableau dynamique y porte son nom, et sa vue « Colonnes » peut dépasser. */
function exportedObjectBounds(object: BoardObject, indexed: Map<string, BoardObject>, lanes?: ReadonlyMap<string, string>): Box {
  const table = object.type === 'table' ? exportedTable(object, lanes) : undefined;
  return table ? bounds(table.box) : paintedObjectBounds(object, indexed);
}

function fullExportBounds(objects: BoardObject[], indexed: Map<string, BoardObject>, lanes?: ReadonlyMap<string, string>): Box {
  // Un objet devenu transparent n’agrandit pas la page, et un grand titre de zone monte plus haut que la marge habituelle.
  const shown = objects.filter(object => object.opacity !== 0);
  const box = enclosingObjectBounds(shown, indexed, 35, (object, scene) => exportedObjectBounds(object, scene, lanes)) ?? { x: 0, y: 0, width: 640, height: 360 };
  const top = shown.reduce((y, object) => object.type === 'frame' && !object.frameTitleHidden
    ? Math.min(y, frameTitleBox(object, object.fontSize ?? 14).y) : y, box.y);
  const padding = 32;
  return { x: box.x - padding, y: top - padding, width: box.width + padding * 2, height: box.y + box.height - top + padding * 2 };
}

function boardRasterBleed(bounds: Box, scale: number) {
  // Raster effects can reach into the page even when geometry is just outside it.
  const margin = Math.max(48, 36 / scale);
  return { x: bounds.x - margin, y: bounds.y - margin, width: bounds.width + margin * 2, height: bounds.height + margin * 2 };
}

/** Objets qu’une partie cadrée montre, comme le dessin d’une image : un fichier qui garde les textes ne doit pas porter les autres. */
export function visibleInArea({ x, y, w, h }: FrameBounds, referenceScene: readonly BoardObject[], lanes?: ReadonlyMap<string, string>) {
  const indexed = new Map(referenceScene.map(object => [object.id, object]));
  const box = { x, y, width: w, height: h };
  return (object: BoardObject) => rasterObjectVisible(object, box, indexed, lanes);
}

function rasterObjectVisible(object: BoardObject, bleed: Box, indexed: Map<string, BoardObject>, lanes?: ReadonlyMap<string, string>) {
  if (object.type === 'table') return intersects(exportedObjectBounds(object, indexed, lanes), bleed);
  if (object.type !== 'frame' || frameTitleInside(object)) return objectIsVisible(object, bleed, indexed);
  const titleHeight = (object.fontSize ?? 14) + 8;
  return intersects({ x: object.x, y: object.y - titleHeight, width: object.w, height: object.h + titleHeight }, bleed);
}

export function sameBoardPageRaster(before: readonly BoardObject[], after: readonly BoardObject[], area: FrameBounds,
  beforeFormats?: ReadonlyMap<string, BoardLabelTextFormat>, afterFormats?: ReadonlyMap<string, BoardLabelTextFormat>) {
  if (beforeFormats !== afterFormats) return false;
  if (before === after) return true;
  if (before.length !== after.length) return false;
  const bleed = boardRasterBleed(bounds(area), Math.min(2, 2048 / area.w, 2048 / area.h));
  const changed = new Set<string>();
  const noAnchors = new Map<string, BoardObject>();
  for (let index = 0; index < before.length; index++) {
    const previous = before[index], next = after[index];
    if (previous === next) continue;
    if (previous.id !== next.id || [previous, next].some(object =>
      lineObject(object) || object.mindMapParentId != null || rasterObjectVisible(object, bleed, noAnchors))) return false;
    changed.add(next.id);
  }
  // A connector, mind-map branch or card mirror can depend on an off-screen object.
  const referencesChanged = (object: BoardObject) => [object.fromId, object.toId, object.mindMapParentId, object.cardMirrorOf]
    .some(id => id != null && changed.has(id));
  return !changed.size || (!before.some(referencesChanged) && !after.some(referencesChanged));
}

/** Finesse et fond d’une image : pixels par unité au plus, couleur unie ou `null` pour la transparence, encre des textes sur un fond sombre. */
export type BoardImageLook = { scale?: number; fill?: string | null; ink?: string;
  /** Tableaux dynamiques à dessiner en vue « Colonnes ». */
  lanes?: ReadonlyMap<string, string>;
  /** Mots mis en forme que le serveur garde à part, par tableau. */
  tableWords?: ReadonlyMap<string, TableWords>;
  /** Rend à part les icônes que rien ne recouvre, pour un format qui sait les tracer. Le choix, noté ici, vaut pour toutes les images d’un même export. */
  iconsApart?: IconsApart;
  /** Rend aussi les textes lisibles sur l’image, pour un format où ils se cherchent. */
  textsApart?: boolean };
type IconsApart = Map<readonly BoardObject[], Promise<ReadonlyMap<string, PageIcon>>>;

/** Au-delà, les icônes suivantes restent dans l’image de la page. */
const mostIconsApart = 1_000;

async function iconsApart(objects: readonly BoardObject[], indexed: Map<string, BoardObject>, lanes?: ReadonlyMap<string, string>) {
  await loadPlacedIcons(objects);
  // Les branches de carte mentale passent sous tout le reste : elles ne recouvrent rien.
  const ordered = lanesLast(orderObjects([...objects]), lanes);
  const outlines = ordered.map(object => {
    if (object.opacity === 0) return null;
    const { x, y, width, height } = exportedObjectBounds(object, indexed, lanes);
    const title = object.type === 'frame' ? (object.fontSize ?? 14) + 8 : 0;
    return { x, y: y - title, width, height: height + title };
  });
  let examined = 0;
  const apart = new Map<string, PageIcon>();
  for (const [index, object] of ordered.entries()) {
    const { id, x, y, w, h } = object;
    const icon = object.type === 'image' && w > 0 && h > 0 && examined < mostIconsApart ? placedIcon(object.url) : undefined;
    // Une légende, un fond, un contour ou une transparence se dessine avec l’icône, dans l’image.
    if (!icon || (object.opacity ?? 1) < 1 || object.text?.trim() || object.fill && !/^#[\da-f]{6}00$/iu.test(object.fill)
      || object.stroke && object.strokeWidth !== 0) continue;
    examined += 1;
    const outline = rotatedShapeBounds(object);
    const zone = { x: outline.x - 24, y: outline.y - 24, width: outline.w + 48, height: outline.h + 48 };
    if (outlines.some((other, above) => above > index && other && intersects(other, zone))) continue;
    const { width: across, height: down } = icon.crop ?? { width: 1, height: 1 }, unit = Math.min(w / across, h / down);
    const shown = { x: x + (w - across * unit) / 2, y: y + (h - down * unit) / 2, width: across * unit, height: down * unit };
    apart.set(id, { id, d: icon.tracing.d, color: icon.color, ...wholeIconPlace(icon, shown.x, shown.y, shown.width), angle: shapeRotationDegrees(object),
      ...(icon.crop && { clip: shown }) });
  }
  return apart;
}

/** Ce que chaque objet du tableau peut cacher aux objets d’avant, dans l’ordre du dessin. */
function textCovers(objects: readonly BoardObject[], indexed: Map<string, BoardObject>, lanes?: ReadonlyMap<string, string>, backgrounds?: ReadonlyMap<string, string>,
  formats?: ReadonlyMap<string, BoardLabelTextFormat>) {
  const budget = coverBudget();
  return lanesLast(orderObjects([...objects]), lanes).map(object => ({ id: object.id,
    hides: hidesTexts(object, exportedObjectBounds(object, indexed, lanes), budget, backgrounds?.has(object.id)
      || formats?.get(object.id)?.label.runs?.some(({ highlight }) => highlight)) }));
}

async function renderBoardRaster(objects: BoardObject[], type: 'image/png' | 'image/jpeg', maxSide: number, area?: FrameBounds,
  referenceScene: readonly BoardObject[] = objects, formats?: ReadonlyMap<string, BoardLabelTextFormat>,
  textBackgrounds?: ReadonlyMap<string, string>, tagColors?: ReadonlyMap<string, string>, { scale: maxScale = 2, fill = '#ffffff', ink, lanes, tableWords, iconsApart: separate, textsApart }: BoardImageLook = {}) {
  if (area && (![area.x, area.y, area.w, area.h].every(Number.isFinite) || area.w <= 0 || area.h <= 0)) {
    throw new Error(t('La zone d’export doit avoir une largeur et une hauteur positives.'));
  }
  const indexed = new Map(referenceScene.map((object) => [object.id, object]));
  const bounds = area ? { x: area.x, y: area.y, width: area.w, height: area.h } : fullExportBounds(objects, indexed, lanes);
  const { scale, width, height } = rasterSize({ w: bounds.width, h: bounds.height }, maxSide, maxScale);
  const bleed = boardRasterBleed(bounds, scale);
  const scene = [...objects, ...deriveMindMapBranches(objects).map(branch => ({ ...branch, layer: Number.MIN_SAFE_INTEGER }))];
  const visible = area ? scene.filter(object => rasterObjectVisible(object, bleed, indexed, lanes)) : scene;
  const urls = new Set(visible.flatMap((object) => object.type === 'image' && object.url && EMBEDDED_IMAGE.test(object.url) ? [object.url] : []));
  const [images] = await Promise.all([
    Promise.all([...urls].map(async (url) => [url, await decodeExportImage(stillImage(url))] as const)).then(entries => new Map(entries)),
    preloadRichCanvasFonts(new Map([...formats ?? [], ...tableFontFormats(objects)])).then(() => {
      forgetMeasures();
      if (formats?.size) clearRichCanvasLayouts();
    }),
    separate ? undefined : loadPlacedIcons(visible),
  ]);
  if (separate && !separate.has(objects)) separate.set(objects, iconsApart(objects, indexed, lanes));
  const apart = await separate?.get(objects);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error(t('L’export d’image est indisponible dans ce navigateur.'));
  context.fillStyle = fill ?? '#ffffff';
  context.fillRect(0, 0, width, height);
  // Safari n’avertit pas quand une surface dépasse sa mémoire : elle reste vide, et l’image aussi.
  if (maxSide > 4_096 && context.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) {
    canvas.width = canvas.height = 0;
    throw new Error(t('Cette image est trop grande pour ce navigateur.'));
  }
  if (fill === null) context.clearRect(0, 0, width, height);
  context.setTransform(scale, 0, 0, scale, -bounds.x * scale, -bounds.y * scale);
  if (area) {
    context.beginPath();
    context.rect(bounds.x, bounds.y, bounds.width, bounds.height);
    context.clip();
  }
  const recorded = textsApart ? recordTexts(context, bounds, scale) : undefined;
  const above = recorded ? textCovers(objects, indexed, lanes, textBackgrounds, formats) : [];
  const ranks = new Map(above.map(({ id }, rank) => [id, rank]));
  let texts: PageText[] = [];
  // Seules les zones dessinées comptent : un texte exporté sans la sienne se lit sur le fond de l’image.
  const areas = paintedAreas(objects);
  for (const object of lanesLast(orderObjects(visible), lanes)) {
    if (apart?.has(object.id)) continue;
    const table = object.type === 'table' ? exportedTable(object, lanes) : undefined;
    const page = { surface: fill ?? '#ffffff', ink };
    if (!table?.lanes) drawObject(context, object, indexed, false, (url) => images.get(url), 1, paperUnder(object, areas, page), formats?.get(object.id),
      undefined, serverWords(tableWords, object.id), textBackgrounds?.get(object.id), tagColors);
    if (table) drawExportedTable(context, table, paperUnderName(object, areas, page), object.opacity);
    for (const text of recorded?.take() ?? []) {
      if (lineObject(object)) texts = texts.filter(covered => !labelCovers(text)(covered));
      if (!textInside(text, bounds)) continue;
      const box = textBox(text), rank = ranks.get(object.id) ?? -1;
      if (!above.some(({ hides }, index) => index > rank && hides?.(box, text.size))) texts.push(text);
    }
  }
  const image = await encodeCanvas(canvas, type, type === 'image/jpeg' ? 0.9 : undefined);
  canvas.width = canvas.height = 0;
  if (image?.type !== type) throw new Error(t('L’export d’image a échoué.'));
  return { image, width, height, ...(texts.length && { texts }), ...(apart?.size && { icons: visible.flatMap(({ id }) => {
    const icon = apart.get(id);
    // Une icône voisine de la page n’entre pas dans le fichier.
    return icon && intersects(icon.clip ?? { x: icon.x, y: icon.y, width: icon.side, height: icon.side }, bounds) ? [icon] : [];
  }) }) };
}

export async function renderBoardImage(objects: BoardObject[], formats?: ReadonlyMap<string, BoardLabelTextFormat>,
  referenceScene: readonly BoardObject[] = objects, area?: FrameBounds, textBackgrounds?: ReadonlyMap<string, string>,
  tagColors?: ReadonlyMap<string, string>, look?: BoardImageLook, maxSide = 4_096): Promise<Blob> {
  return (await renderBoardRaster(objects, 'image/png', maxSide, area, referenceScene, formats, textBackgrounds, tagColors, look)).image;
}

export function renderBoardPage(objects: BoardObject[], area?: FrameBounds,
  referenceScene?: readonly BoardObject[], formats?: ReadonlyMap<string, BoardLabelTextFormat>,
  textBackgrounds?: ReadonlyMap<string, string>, tagColors?: ReadonlyMap<string, string>, maxSide = 2_048, look?: BoardImageLook): Promise<{ image: Blob; width: number; height: number; icons?: readonly PageIcon[]; texts?: readonly PageText[] }> {
  return renderBoardRaster(objects, 'image/jpeg', maxSide, area, referenceScene, formats, textBackgrounds, tagColors, look);
}

/** Cadre exporté d’un tableau dynamique, nom compris ; rien pour un autre objet. */
export const exportedTableBox = (object: BoardObject, lanes?: ReadonlyMap<string, string>): FrameBounds | undefined => object.type === 'table' ? exportedTable(object, lanes)?.box : undefined;

/** Tout ce que ces objets occupent, titres de zones et marge compris ; un lien peut mener à un objet de `referenceScene` seulement. */
export function boardExportArea(objects: BoardObject[], referenceScene: readonly BoardObject[] = objects, lanes?: ReadonlyMap<string, string>): FrameBounds {
  const { x, y, width, height } = fullExportBounds(objects, new Map(referenceScene.map(object => [object.id, object])), lanes);
  return { x, y, w: width, h: height };
}

export type { CanvasNoteGeneration } from './model';
type ShapeObservation = { objectType?: VisitorBasicShapeType; connectionEpoch?: symbol };
export type CanvasNoteObservation = { generation: CanvasNoteGeneration; position?: Point } & ShapeObservation;
export type CanvasNoteGeometry = FrameBounds;
export type CanvasNoteResizeTarget = { id: string; scope: string; generation: number } & ShapeObservation;
export type CanvasNoteResizeObservation = CanvasNoteResizeTarget & { geometry: CanvasNoteGeometry };
type CanvasNotePermissions = {
  canMove: (id: string) => boolean;
  canEditText: (id: string) => boolean;
  freeTextAvailable: boolean;
  freeTextWritable: boolean;
  stickyEpoch?: symbol;
  roundNotes: boolean;
  basicShapesEpoch?: symbol;
  penEpoch?: symbol;
  connector?: {
    epoch: symbol;
    anchor: (objectId: string) => VisitorConnectorAnchor | undefined;
    commit: (epoch: symbol, from: VisitorConnectorAnchor, to: VisitorConnectorAnchor) => string | undefined;
  };
  connectorLabel?: {
    request?: VisitorConnectorStyleTarget;
    target: (id: string) => VisitorConnectorStyleTarget | undefined;
    commit: (target: VisitorConnectorStyleTarget, before: string | null, value: string | null) => boolean;
    preserve: (text: string) => void;
  };
  remove?: (id: string) => boolean;
  scope?: string;
  richTextWritable?: (id: string) => boolean | undefined;
  generation: (id: string) => CanvasNoteGeneration | undefined;
  commit: (operation: BoardOperation, observed?: CanvasNoteObservation) => boolean;
  preserveDraft: (text: string, object?: BoardObject) => void;
  resize?: { target: CanvasNoteResizeTarget; commit: (observed: CanvasNoteResizeObservation, geometry: CanvasNoteGeometry) => boolean };
};


export default function Canvas(received: CanvasProps & { notePermissions?: CanvasNotePermissions }) {
  const { props, held, hold } = useHeldGestures(received);
  const chosenTool = props.toolBeforeConnector ?? props.tool;
  const noteResizeTarget = props.notePermissions?.resize?.target;
  const stickyResizeAvailable = props.stickyResizeRevision !== undefined;
  const textResizeAvailable = props.textResizeRevision !== undefined;
  const stickyReactionActionAvailable = props.stickyReactionAction !== undefined;
  const stickyReactionNamesAvailable = props.stickyReactionNames !== undefined;
  const freeTextAvailable = props.notePermissions?.freeTextAvailable;
  const noteScope = props.notePermissions?.scope;
  const stickyEpoch = props.notePermissions?.stickyEpoch;
  const roundNotes = !props.notePermissions || props.notePermissions.roundNotes;
  const basicShapesEpoch = props.notePermissions?.basicShapesEpoch;
  const penEpoch = props.notePermissions?.penEpoch;
  const connectorEpoch = props.notePermissions?.connector?.epoch;
  const connectorLabel = props.notePermissions?.connectorLabel;
  const connectorLabelRequest = useRef<VisitorConnectorStyleTarget | undefined>(undefined);
  const layoutLockedGroups = useMemo(() => {
    const groups = new Set<string>();
    for (const object of props.layoutObjects ?? []) {
      if (object.groupId && object.locked) groups.add(object.groupId);
    }
    return groups;
  }, [props.layoutObjects]);
  const surface = useRef<HTMLCanvasElement>(null);
  const cursorSurface = useRef<HTMLCanvasElement>(null);
  const [textLinkPreview, setTextLinkPreview] = useState<{ link: CanvasTextLink; object: BoardObject; point: Vector } | null>(null);
  /** Appui sur l’objet déjà seul choisi : relâché sur place, il met le curseur dans le texte. */
  const caretPress = useRef<{ id: string; screen: Vector } | null>(null);
  /** Appui sur un objet que son verrou, ou celui de son groupe, empêche de bouger. */
  const lockedPress = useRef<{ id: string; screen: Vector } | null>(null);
  const edgeWatch = useRef<EdgeWatch | null>(null);
  const refusedCopy = useRef<{ message: string; screen: Vector } | null>(null);
  const textLinkPress = useRef<{ link: CanvasTextLink; screen: Vector; at: number; object: BoardObject; chooseObject: boolean } | null>(null);
  const paintedReactions = useRef<{ camera: Viewport; observedRevision?: number; targets: PaintedReaction[] } | null>(null);
  const reactionHovered = useRef(false);
  const reactionPress = useRef<{ target: PaintedReaction; observedRevision: number; screen: Vector; dragged: boolean } | null>(null);
  const reactionClick = useRef(false);
  const doubleClickStartedOnReaction = useRef(false);
  const selectedTextLinks = useMemo((): { id: string; object: BoardObject; links: CanvasToolbarTextLink[]; content?: SyncedCopyContent } | undefined => {
    if (props.selectedIds.length !== 1) return undefined;
    const [id] = props.selectedIds;
    const object = props.objects.find(candidate => candidate.id === id);
    if (object?.type === 'table' && !props.linkedCopyIds?.has(id) && !props.syncedCopies?.has(id)) {
      const links = tableCellLinks(object, props.tableWords?.get(id));
      return links.length ? { id, object, links } : undefined;
    }
    if (!object || !props.richTextLinks) return undefined;
    const content = props.syncedCopies?.get(id);
    if (content && props.linkedCellLinkWitness && props.linkedCellLinkDestination) {
      const links = linkedCellLinks(content).flatMap(cell => {
        const navigationHref = props.linkedCellLinkDestination?.(id, content, cell);
        return navigationHref ? [{ ...cell, cell, navigationHref, key: `${cell.frame ?? 'table'}:${cell.row}:${cell.column}:${cell.start}:${cell.end}`,
          context: cell.frame === undefined ? t('Ligne {row}, colonne {column}', { row: cell.row, column: cell.column + 1 })
        : t('Grille {number} · Ligne {row}, colonne {column}', { number: cell.frame + 1, row: cell.row, column: cell.column + 1 }) }] : [];
      });
      return links.length ? { id, object, links, content } : undefined;
    }
    const format = props.richTextFormats?.get(id);
    if (!format || props.linkedCopyIds?.has(id)) return undefined;
    if (!object || !isEditableRichTextLabelType(object.type, props.richTextShapeLabels)) return undefined;
    const links = boardRichTextLinks(object.text ?? '', format);
    return links.length ? { id, object, links } : undefined;
  }, [props.richTextLinks, props.richTextShapeLabels, props.richTextFormats, props.selectedIds, props.linkedCopyIds, props.objects,
    props.syncedCopies, props.linkedCellLinkWitness, props.linkedCellLinkDestination]);
  const displayedTextLink = textLinkPreview && selectedTextLinks?.object === textLinkPreview.object
    ? selectedTextLinks.links.find(link => link.start === textLinkPreview.link.start && link.end === textLinkPreview.link.end
      && link.href === textLinkPreview.link.href && link.navigationHref === textLinkPreview.link.navigationHref)
    : undefined;
  useLayoutEffect(() => {
    if (textLinkPreview && !displayedTextLink) setTextLinkPreview(null);
  }, [textLinkPreview, displayedTextLink]);
  const selectionToolbar = useRef<HTMLDivElement>(null);
  const commentPins = useRef<CommentPinsHandle>(null);
  const objectLinkLayer = useRef<HTMLDivElement>(null);
  const voteMarkLayer = useRef<HTMLDivElement>(null);
  const hint = useRef<CanvasHintHandle>(null);
  const captionPencil = useRef<CaptionPencilHandle>(null);
  const noteReactionButton = useRef<HoverHandle>(null);
  const fileUploads = useRef<FileUploadsHandle>(null);
  const placeUpload = useCallback((point: Point) => toScreen(point, viewport.current), []);
  const movingLayer = useRef<HTMLDivElement>(null);
  const movingControls = useRef<HTMLDivElement>(null);
  const movingImages = useRef<MovingImages>(undefined);
  /** Ce qui recouvre chaque GIF, en unités du tableau, tant que la scène ne change pas. */
  const movingCovers = useRef<{ scene: readonly BoardObject[]; boxes: Map<string, Box[]> }>(undefined);
  const selectionCorner = useRef<HTMLDivElement>(null);
  const worldLayer = useRef<HTMLDivElement>(null);
  const snow = useRef<SnowHandle>(null);
  /** Ce que la neige lit du tableau, sans rien y changer. */
  const [snowGround] = useState(() => (): SnowGround => {
    const { selectedIds, searchMatchIds, motions, typing: writing, syncedCopies, stickyReactionCounts } = current.current;
    const action = interaction.current;
    const move = action?.kind === 'move' ? action : undefined;
    return {
      ordered: orderedObjects.current, objects: objectsById.current, held: editing.current ? [...selectedIds, editing.current.object.id] : selectedIds,
      moving: move && { ids: move.ids, x: move.end.x - move.start.x, y: move.end.y - move.start.y },
      // Un texte, un nœud ou un tableau grandit pendant sa saisie, avant que sa taille soit enregistrée.
      unsettled: Boolean([...writing?.overlay.byObject.keys() ?? [], ...editing.current ? [editing.current.object.id] : []].some(id => objectsById.current.get(id)?.type !== 'sticky')
        || searchMatchIds || focusedFrame.current || tablePreview.current || motions?.overlay.active
        || move && (move.gridDrag?.preview || move.ids.length > 100 || move.ids.some(id => ['frame', 'table'].includes(objectsById.current.get(id)?.type ?? '')))
        || action && !['move', 'pan', 'marquee', 'zoom-area', 'laser', 'context-menu'].includes(action.kind)),
      bounds: item => {
        const object = item as BoardObject;
        const box = object.type === 'frame' ? bounds(titledFrameBox(object)) : paintedObjectBounds(object, objectsById.current);
        // Dessous se peignent les réactions d’un post-it, ou le nom du dernier éditeur.
        return { ...box, height: box.height + (object.type !== 'sticky' ? 20 : stickyReactionCounts?.has(object.id) ? 48 : 0) };
      },
      openBelow: item => item.type === 'frame' ? frameContentTop(item as BoardObject) : item.type === 'rect' && !item.text ? item.y : undefined,
      mirrored: id => Boolean(syncedCopies?.has(id)),
    };
  });
  const commentPinsNeedPosition = useRef(false);
  const commentPinObstacles = useRef<Box[]>([]);
  const commentAnchors = useRef(new Map<string, CommentAnchor>());
  const selectionToolbarBounds = useRef<Box | undefined>(undefined);
  const hasCommentPins = Boolean(props.commentPins);
  // Les barres flottent sur le canevas : leurs marges guident la barre de l’objet et le cadrage.
  const linkedToWrite = useRef<string | undefined>(undefined);
  const wasKnownEmpty = useRef(false);
  useEffect(() => { if (props.knownEmpty) wasKnownEmpty.current = true; }, [props.knownEmpty]);
  const selectionToolbarSize = useRef({ width: 0, height: 0, topInset: 0, bottomInset: 0, leftInset: 0, rightInset: 0 });
  /** Le contenu de la barre a changé depuis sa dernière mesure. */
  const selectionToolbarChanged = useRef(false);
  const measureControls = useRef<(() => void) | undefined>(undefined);
  const hasSelectionToolbar = Boolean(props.selectionToolbar || selectedTextLinks);
  const selectionToolbarKey = useMemo(() => hasSelectionToolbar ? JSON.stringify(props.selectedIds) : undefined,
    [hasSelectionToolbar, props.selectedIds]);
  const positionedSelection = useRef<string | undefined>(undefined);
  const setSelectionToolbar = useCallback((element: HTMLDivElement | null) => {
    if (!element && selectionToolbar.current?.contains(document.activeElement)) surface.current?.focus({ preventScroll: true });
    selectionToolbar.current = element;
    if (!element) selectionToolbarBounds.current = undefined;
  }, []);
  const setSelectionCorner = useCallback((element: HTMLDivElement | null) => {
    // Le menu du bouton s’ouvre hors du tableau et disparaît avec lui.
    const focused = selectionCorner.current?.contains(document.activeElement) || selectionCorner.current?.querySelector('[aria-expanded="true"]');
    if (!element && focused) surface.current?.focus({ preventScroll: true });
    selectionCorner.current = element;
  }, []);
  const spacingLayer = useRef<HTMLDivElement>(null);
  /** Vide les cellules choisies ; absent quand aucune n’est montrée. */
  const cellEraser = useRef<(() => void) | null>(null);
  const chosenSegment = useRef<{ id: string; index: number } | undefined>(undefined);
  const hoverLine = useRef<string | undefined>(undefined);
  /** Objet que la souris désigne pendant un vote. */
  const hoverVote = useRef<string | undefined>(undefined);
  const hoverSpacing = useRef<{ axis: SpacingAxis; index: number }>(undefined);
  const linkAhead = useRef<LinkAhead>(undefined);
  const [spacingGaps, setSpacingGaps] = useState<SpacingGaps>({});
  const spacingBoxes = useRef<SpacingBoxes>({});
  // Un curseur qui vient d’apparaître n’existait pas au moment du dessin : il se pose ici.
  useLayoutEffect(() => placeSpacingSliders(spacingLayer.current, spacingBoxes.current, dimensions.current), [spacingGaps]);
  const hasSelectionCorner = Boolean(props.selectionCorner);
  useLayoutEffect(() => { if (hasSelectionCorner) requestDraw(); }, [hasSelectionCorner, props.selectedIds]);
  const minimap = useRef<MinimapHandle>(null);
  const tableLayer = useRef<HTMLDivElement>(null);
  const tableToolsLayer = useRef<HTMLDivElement>(null);
  const tableTools = useRef<TableToolsHandle>(null);
  const dynamicLayer = useRef<HTMLDivElement>(null);
  /** Dernière case cochée ou décochée ici, et le tableau alors affiché. */
  const lastCheck = useRef<{ id: string; base: string | undefined; row: number; column: number; text: string; before: string; at: number; done?: void | Promise<void> }>(undefined);
  /** Tableaux dynamiques que cette personne regarde en colonnes. */
  const [laneViews, setLaneViews] = useState<ReadonlyMap<string, string>>(new Map());
  const lanesOf = useRef(laneViews);
  lanesOf.current = laneViews;
  const mindMapToolsLayer = useRef<HTMLDivElement>(null);
  const mindMapTools = useRef<MindMapToolsHandle>(null);
  const hoveredMindMapNode = useRef<string | null>(null);
  /** Dernière taille calculée pendant la saisie d’un nœud : le canevas se redessine plus souvent que son texte ne change. */
  const grownSize = useRef<{ node?: BoardObject; text?: string; format?: BoardLabelTextFormat | null; objects?: readonly BoardObject[]; box?: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'> }>({});
  /** Nœud en cours de saisie, à la taille que son texte lui donne. */
  const grownMindMapNode = useRef<BoardObject | undefined>(undefined);
  const tablePreview = useRef<BoardObject | null>(null);
  /** Tableau déjà choisi seul avant l’appui : le clic y choisit une cellule. */
  const wasChosenTable = useRef<string>(undefined);
  const editor = useRef<HTMLTextAreaElement>(null);
  const richToolbar = useRef<HTMLDivElement>(null);
  const caretLayer = useRef<HTMLDivElement>(null);
  const caretColumn = useRef<number | undefined>(undefined);
  const restoreSurfaceFocus = useRef(false);
  const nudgePress = useRef(0);
  const beforeTextInput = useRef<TextSelection | null>(null);
  const editorChanged = useRef(false);
  /** Saisie composée en cours dans un texte sans mise en forme : elle ne fait qu’une étape. */
  const plainComposition = useRef(false);
  const draftSteps = useRef<ReturnType<typeof createDraftHistory>>(undefined);
  const richInputSelection = useRef<TextSelection | null>(null);
  const richComposition = useRef<RichComposition | null>(null);
  const notifiedRichDraftDirty = useRef(false);
  const richEditRequest = useRef<CanvasProps['richTextEditRequest']>(undefined);
  const memberConnectionLabelRequest = useRef<CanvasProps['connectionLabelEditRequest']>(undefined);
  const shapeDimensionsLabel = useRef<HTMLSpanElement>(null);
  const reportedContent = useRef(true);
  const hoverResize = useRef<{ screen: Vector; shift: boolean } | null>(null);
  const touched = useRef(false);
  const current = useRef(props);
  const viewport = useRef<Viewport>({ x: 0, y: 0, zoom: 1 });
  const reportedCenter = useRef<Viewport | null>(null);
  const cameraMotion = useRef<CameraMotion | null>(null);
  const [playFollowed] = useState(createFollowedCamera);
  const motionPreference = useRef<MediaQueryList | null>(null);
  const focusedFrame = useRef<FrameBounds | null>(null);
  const heldFit = useRef<Viewport | null>(null);
  /** Hauteur du canevas avant que le clavier d’un téléphone ne rétrécisse la page. */
  const aboveKeyboard = useRef<number>(undefined);
  const appliedNavigationFrame = useRef<CanvasProps['navigationFrame']>(undefined);
  const dimensions = useRef<CanvasDimensions>({ width: 0, height: 0, ratio: 1 });
  const previousObjects = useRef<BoardObject[]>([]);
  const previousCopyContent = useRef(props.syncedCopies);
  const orderedObjects = useRef<BoardObject[]>([]);
  const orderedIndices = useRef(new Map<string, number>());
  // Undefined is unbuilt, null indicates a board that needs ordered vector drawing.
  const overview = useRef<Overview | null | undefined>(undefined);
  const objectsById = useRef(new Map<string, BoardObject>());
  const mirrorsBySource = useRef(new Map<string, Set<string>>());
  paintOn(props.background);
  const anchoredLines = useRef(0);
  const mindMapBranches = useRef<BoardObject[]>([]);
  const mindMapBranchPress = useRef<{ childId: string; screen: Vector; finger: boolean } | null>(null);
  const editedRequest = useRef<string | null>(null);
  const localLaser = useRef<VisibleLaserTrail[]>([]);
  const usedLaser = useRef(false);
  /** Trait qui suit la souris sans appui, une fois le laser choisi. */
  const hoverLaser = useRef<LaserStroke>(undefined);
  const laserKey = useRef<{ code: string; timer?: number; stroke?: LaserStroke; touchId?: number } | null>(null);
  const temporaryToolClick = useRef(false);
  const doubleClickStartedOnTemporaryTool = useRef(false);
  const objectGroups = useRef(new Map<string, CanvasGroup>());
  const [images] = useState(createCanvasImages);
  useEffect(() => onPlacedIcons(() => requestDraw()), []);
  const cursorSprites = useRef(new Map<string, CursorSprite>());
  const cursorStamps = useRef(new Map<string, CursorSprite>());
  const interaction = useRef<Interaction | null>(null);
  const activePointer = useRef<number | null>(null);
  const capturedToolbarControl = useRef<HTMLButtonElement | null>(null);
  const keyboardContainers = useRef<KeyboardContainer[]>([]);
  const keyboardReadingOrder = useRef<keyof typeof readingModes>('layers');
  const keyboardByLevel = useRef(false);
  /** Dernier objet atteint au clavier : pendant un vote, où rien n’est sélectionné, le parcours repart de lui. */
  const walkedObject = useRef<string>(undefined);
  const stickySketchDraft = useRef<StickySketchDraft>(undefined);
  const stickySketchBrush = useRef<'pencil' | 'eraser'>('pencil');
  const [stickySketchTool, setStickySketchTool] = useState(stickySketchBrush.current);
  const [stickySketchLimit, setStickySketchLimit] = useState(false);
  const stickySketchClick = useRef(false);
  const doubleClickStartedOnStickySketch = useRef(false);
  const backgroundClick = useRef(false);
  const doubleClickStartedOnBackground = useRef(false);
  const zoomKey = useRef<{ code: string; out: boolean } | null>(null);
  const inspectKey = useRef<string | null>(null);
  const connectorKey = useRef<{ code: string; released?: boolean; used?: boolean } | null>(null);
  const commentTap = useRef(false);
  /** Doigt ou stylet immobile : après un délai, l’appui ouvre le menu à la place du geste commencé. */
  const menuHold = useRef<{ pointerId: number; screen: Vector; timer: number; opened?: true }>(undefined);
  const [suggestion, setSuggestion] = useState<ConnectorSuggestion>();
  const pendingSuggestion = useRef<ConnectorSuggestion>(undefined);
  const closeSuggestion = useCallback(() => setSuggestion(undefined), []);
  const objectPreview = useRef<HTMLCanvasElement>(null);
  const objectPreviewDirty = useRef(false);
  const logicalZCode = useRef('KeyZ');
  const zoomClick = useRef(false);
  const doubleClickStartedOnZoom = useRef(false);
  const touchGesture = useRef<TouchGesture>({
    points: new Map(), navigating: false, anchor: null, selection: null, zoomDirty: false, suppressDoubleClick: false,
  });
  /** Un stylet a tracé : le doigt déplace alors la vue, jusqu’à la fin du dessin. */
  const stylusInk = useRef(false);
  const eraserCursor = useRef<HTMLSpanElement>(null);
  const pendingFrame = useRef(0);
  const sceneDirty = useRef<'full' | Box | null>('full');
  const lastOverviewPaint = useRef<OverviewPaint | null>(null);
  const cursorInk = useRef<Box | null>(null);
  /** Partie de l’écran que couvre le calque des curseurs et du laser ; rien quand il est vide. */
  const cursorWindow = useRef<Box | null>(null);
  const space = useRef(false);
  const initialViewEstablished = useRef(false);
  const editing = useRef<Edit | null>(null);
  const nextField = useRef<HTMLTextAreaElement>(null);
  const stickyContinuation = useRef<AbortController | null>(null);
  const paletteGeometry = useRef<StickyGeometry>(null);
  /** Objet en cours de saisie, vu présent et modifiable. */
  const editedPresent = useRef<string>(undefined);
  const interruptedSaves = useRef(new Set<object>());
  const shapeRichTextSave = useRef<AbortController | null>(null);
  const stickyToOpen = useRef<{ id: string; from: string; receipt?: { revision: number; consume: () => boolean } } | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  current.current = props;
  /** Un geste retenu s’applique avec les fonctions du dernier rendu. */
  const latestCommands = useRef({ applyGesture, moveSelection, resizeFromKeyboard, changeSpacing });
  latestCommands.current = { applyGesture, moveSelection, resizeFromKeyboard, changeSpacing };
  /** Tableau reçu et gestes retenus ; `props` donne les places affichées. */
  const waiting = useRef({ received, held });
  waiting.current = { received, held };
  /** Révision affichée quand la personne a appuyé. */
  const pressRevision = useRef<number>(undefined);
  /** Dernier déplacement au clavier : tant qu’il attend, la touche tenue s’y ajoute. */
  const lastNudge = useRef<{ key: string; dx: number; dy: number; held?: ReturnType<typeof whenWritable> }>(undefined);
  const typedObject = useMemo(() => {
    const object = props.canEdit && props.tool === 'select' && props.selectedIds.length === 1
      ? props.objects.find(entry => entry.id === props.selectedIds[0]) : undefined;
    // Le texte d’une carte miroir vient de sa source : il n’est lu qu’à l’ouverture.
    return object && writesOnType(object) && !isCardMirror(object) && !props.linkedCopyIds?.has(object.id) && !props.readOnlyTexts?.has(object.id) ? object : undefined;
  }, [props.canEdit, props.tool, props.selectedIds, props.objects, props.linkedCopyIds, props.readOnlyTexts]);
  const typing = useTypingField({
    canvas: surface, field: editor, nextField, target: () => typingTarget()?.id, next: () => editing.current ? nextTypingTarget()?.id ?? null : undefined,
    edited: () => {
      if (editing.current) return { id: editing.current.object.id, saving: Boolean(editing.current.rich?.saving) };
      const { selectedIds } = current.current;
      const next = stickyToOpen.current;
      return next && selectedIds.length === 1 && selectedIds[0] === next.id ? { id: next.from, saving: true } : undefined;
    },
    closed: () => { const object = typingTarget(); return Boolean(object && holdsOnlySketch(object)); },
    explain: () => { const object = typingTarget(); if (object) refuseOverSketch(object); },
    open: () => {
      const object = typingTarget();
      if (object) beginEditing(object, { typed: true });
      return Boolean(object && editing.current);
    },
    refuse: text => {
      const { onDraftKept, ownWrites, onInteractionError } = current.current;
      if (!text) onInteractionError?.(t('Terminez la saisie en cours avant d’en commencer une autre.'));
      else if (onDraftKept) onDraftKept(text);
      else ownWrites?.returnText(text, 'unable');
    },
    abandon: abandonTyping,
  }, edit ? undefined : typedObject?.id);
  const closeUp = useCloseUp(edit?.object.id, {
    target: () => cameraTarget('command'), move: to => setCamera(to, 'command'), touched: () => activePointer.current !== null,
  });
  const writtenId = edit?.object.id;
  // Ce que l’on ouvre pour écrire, surtout hors de la vue ou sous un volet, se montre : sinon on écrirait à l’aveugle. Dès qu’on en voit une
  // bonne part, rien ne bouge. Sur un téléphone, l’arrivée du clavier s’en charge, puis rend la vue d’avant.
  useEffect(() => {
    const object = writtenId ? objectsById.current.get(writtenId) : undefined;
    if (!object || lineObject(object) || !initialViewEstablished.current || isCompactBoard() || isTouchScreen()) return;
    const box = enclosingObjectBounds([object], objectsById.current);
    if (box) revealBox({ x: box.x, y: box.y, w: box.width, h: box.height });
  }, [writtenId]);

  /** Appareil tourné pendant une saisie : l’éditeur reste au-dessus des barres et du clavier. */
  const turned = useRef({ shift: closeUp.shift, keepShown: () => {} });
  turned.current = { shift: closeUp.shift, keepShown() {
    const object = editing.current && (objectsById.current.get(editing.current.object.id) ?? editing.current.object);
    if (!object || activePointer.current !== null || closeUp.again({ ...dimensions.current, top: freeArea().y })) return;
    const { x, y, width, height } = objectBounds(object, objectsById.current, viewport.current.zoom);
    const seen = cameraTarget('command');
    if (revealBox({ x, y, w: width, h: height }, true)) closeUp.moved(object.id, seen);
  } };

  function makeImage(url: string) {
    return EMBEDDED_IMAGE.test(url) ? images.get(url, () => requestDraw()) : undefined;
  }

  /** Restes des traits pendant le passage de la gomme, à la place des originaux. */
  function cutRemains({ cuts, hits }: Extract<Interaction, { kind: 'erase' }>) {
    return [...cuts ?? []].flatMap(([id, pieces]) => {
      const stroke = hits.get(id);
      return stroke ? pieces.map((piece, index): BoardObject => ({ ...stroke, id: `${id}:${index}`, ...pieceGeometry(piece, stroke) })) : [];
    });
  }

  function mappedObjects(action: Interaction | null) {
    if (action?.kind === 'erase' && action.cuts?.size) {
      const remaining = new Map(objectsById.current);
      reuseConnectionLanes(objectsById.current, remaining);
      for (const id of action.cuts.keys()) {
        const stroke = remaining.get(id);
        if (stroke) remaining.set(id, { ...stroke, opacity: 0 });
      }
      return remaining;
    }
    if (action?.kind !== 'move' && action?.kind !== 'resize' && action?.kind !== 'rotate-shape' && action?.kind !== 'turn'
      && action?.kind !== 'line-end' && action?.kind !== 'line-label' && action?.kind !== 'line-bend' && action?.kind !== 'line-shape' && action?.kind !== 'spacing' && !tablePreview.current) return objectsById.current;
    if (action?.kind === 'resize' && action.selection && !selectionScaleCurrent(action.selection)) return objectsById.current;
    const positions = new Map(objectsById.current);
    reuseConnectionLanes(objectsById.current, positions);
    const sized = tablePreview.current;
    if (sized && positions.has(sized.id)) positions.set(sized.id, sized);
    if (action?.kind === 'move') {
      const dx = action.end.x - action.start.x;
      const dy = action.end.y - action.start.y;
      const held = action.gridDrag?.source;
      for (const id of action.ids) {
        const object = positions.get(id);
        if (object && canMove(object)) {
          // Tenu par la souris, un post-it de grille n’avance pas avec les autres quand elle se resserre.
          const { x, y } = held?.id === id && gridAreaParent(held) ? held : object;
          positions.set(id, { ...object, x: x + dx, y: y + dy });
        }
      }
      // Les autres post-it s’écartent autour de la place visée.
      const { preview } = action.gridDrag ?? {};
      const area = preview && positions.get(preview.areaId);
      if (area) {
        positions.set(area.id, { ...area, ...preview.size });
        for (const { id, x, y } of preview.places) {
          const object = positions.get(id);
          if (object) positions.set(id, { ...object, x, y });
        }
      }
    } else if (action?.kind === 'resize' && action.selection) {
      const { objects } = action.selection;
      const places = pulledPlaces(action.selection, action.end, action.keepProportions);
      for (const object of objects) if (positions.has(object.id)) positions.set(object.id, { ...object, ...places.get(object.id) });
    } else if (action?.kind === 'resize') {
      const object = positions.get(action.object.id);
      if (isGridArea(object)) {
        const layout = gridResizeLayout(object, action.end.x);
        positions.set(object.id, { ...object, w: layout.w, h: layout.h });
        for (const { id, x, y } of layout.placements) {
          const note = positions.get(id);
          if (note) positions.set(id, { ...note, x, y });
        }
      } else if (object) positions.set(object.id, { ...object, ...resizedGeometry(action) });
    } else if (action?.kind === 'spacing') {
      const bands = action.gap === undefined ? undefined : spacingSelection()?.[action.axis];
      for (const [id, position] of bands ? spacedPositions(bands, action.axis, action.gap!) : []) {
        positions.set(id, { ...positions.get(id)!, [action.axis]: position });
      }
    } else if (action?.kind === 'rotate-shape' && action.moved) {
      positions.set(action.object.id, { ...action.object, rotation: action.angle, rotationActive: action.angle !== 0 });
    } else if (action?.kind === 'turn' && action.moved) {
      if (!turnCurrent(action.selection)) return objectsById.current;
      for (const [id, place] of turnedSelection(action.selection.objects, action.center, action.angle)) {
        const object = positions.get(id);
        if (object) positions.set(id, applyBoardObjectPatch(object, place));
      }
      invalidateConnectionLanes(positions);
    } else if (action?.kind === 'line-end' && distance(action.start, action.end) * viewport.current.zoom > contextDragThreshold) {
      const line = positions.get(action.object.id);
      if (line) positions.set(line.id, applyBoardObjectPatch(line, lineEndPatch(line, action)));
      invalidateConnectionLanes(positions);
    } else if (action?.kind === 'line-label') {
      const line = positions.get(action.id);
      if (line) positions.set(line.id, heldLabel(line, action));
    } else if (action?.kind === 'line-bend') {
      const line = positions.get(action.id);
      if (line) positions.set(line.id, applyBoardObjectPatch(line, { bend: heldBend(line, action) }));
    } else if (action?.kind === 'line-shape') {
      const line = positions.get(action.object.id);
      const shape = line && heldShape(line, action);
      if (shape) positions.set(line.id, applyBoardObjectPatch(line, shape));
    }
    return positions;
  }

  /** Les mêmes places, avec ce que d’autres personnes déplacent en ce moment. Un objet tenu ou écrit ici garde la sienne. */
  function withMotions(objects: Map<string, BoardObject>) {
    const overlay = current.current.motions?.overlay;
    if (!overlay?.active) return { objects, moved: noMotions };
    const placed = objectsById.current;
    const mine = new Set(editing.current ? [editing.current.object.id] : []);
    if (objects !== placed) for (const [id, object] of objects) if (placed.get(id) !== object) mine.add(id);
    const positions = new Map(objects);
    reuseConnectionLanes(objects, positions);
    const moved = overlay.apply(positions, mine);
    return moved.size ? { objects: positions, moved } : { objects, moved };
  }

  /** Montre aux autres le geste en cours ; sa place enregistrée reste celle du lâcher. */
  function announceMotion() {
    const { motions } = current.current;
    const action = interaction.current;
    if (!motions) return;
    if (action?.kind === 'line-shape') return motions.follow(action, () => {
      const line = interaction.current === action ? objectsById.current.get(action.object.id) : undefined;
      const shape = line && heldShape(line, action);
      return shape && routeMotion(line, shape);
    }, id => objectsById.current.get(id));
    if (!action || !['move', 'resize', 'turn', 'rotate-shape', 'spacing'].includes(action.kind)) return motions.finish();
    motions.follow(action, () => {
      if (interaction.current !== action) return undefined;
      const [before, after] = [objectsById.current, mappedObjects(action)];
      if (before === after) return undefined;
      if (action.kind === 'move') {
        return distance(action.start, action.end) * viewport.current.zoom > 3 ? gestureMotion(before, after, { kind: 'move', ids: action.ids }) : undefined;
      }
      if (action.kind === 'resize' && action.selection) {
        const { objects, handle, frame, free } = action.selection;
        const ids = objects.map(({ id }) => id);
        return gestureMotion(before, after, free ? { kind: 'stretch', ids, handle, end: action.keepProportions ? diagonalEnd(frame, handle, action.end) : action.end, frame }
          : { kind: 'scale', ids, handle: handle as SelectionHandle, end: action.end, frame });
      }
      if (action.kind === 'turn') return gestureMotion(before, after, { kind: 'turn', ids: action.selection.ids, center: action.center, angle: action.angle });
      return gestureMotion(before, after, { kind: 'places', main: action.kind === 'resize' || action.kind === 'rotate-shape' ? action.object.id : undefined });
    }, id => objectsById.current.get(id));
  }

  function labelledLine(id: string) {
    return objectsById.current.get(id) ?? mindMapBranches.current.find(branch => branch.id === id);
  }

  /** La ligne avec son libellé là où le pointeur le tient. */
  function heldLabel(line: BoardObject, { start, end, offset }: Extract<Interaction, { kind: 'line-label' }>): BoardObject {
    if (distance(start, end) * viewport.current.zoom <= contextDragThreshold) return line;
    const position = draggedLabelPosition(line, objectsById.current, { x: end.x - offset.x, y: end.y - offset.y }, viewport.current.zoom);
    return { ...line, labelPosition: position ?? undefined };
  }

  /** Courbure de la ligne là où le pointeur tient sa poignée. */
  function heldBend(line: BoardObject, { start, end, share }: Extract<Interaction, { kind: 'line-bend' }>): Vector | null {
    const { zoom } = viewport.current;
    if (distance(start, end) * zoom <= contextDragThreshold) return line.bend ?? null;
    return draggedBend(line, objectsById.current, share, { x: end.x - start.x, y: end.y - start.y }, zoom);
  }

  /** Tracé du connecteur quand le segment pris suit le pointeur. */
  function heldShape(line: BoardObject, { segment, start, end }: Extract<Interaction, { kind: 'line-shape' }>) {
    const { zoom } = viewport.current;
    if (distance(start, end) * zoom <= contextDragThreshold) return undefined;
    const fixed = segment.axis === 'x' ? 'y' : 'x';
    return shapedConnector(line, objectsById.current, segment, segment.place + end[fixed] - start[fixed], zoom);
  }

  function canShapeLine(line: BoardObject | undefined): line is BoardObject {
    const { shapesConnector, canEdit, tool, prototypeLink, notePlacement } = current.current;
    return Boolean(line && canShapeConnector(line) && shapesConnector?.(line) && canEdit && tool === 'select' && !prototypeLink && !notePlacement && !editing.current);
  }

  /** Segment à tirer sous ce point. Un trait libre des deux bouts se déplace d’abord : ses segments ne se tirent qu’une fois choisi. */
  function lineSegmentAt(line: BoardObject, point: Vector, touch = false) {
    const { selectedIds } = current.current;
    const chosen = selectedIds.length === 1 && selectedIds[0] === line.id;
    if (!canShapeLine(line) || !chosen && (touch || !line.fromId && !line.toId || line.groupId || selectedIds.includes(line.id))) return undefined;
    return segmentAt(line, objectsById.current, point, segmentReach(touch) / viewport.current.zoom);
  }

  /** Trait à portée du doigt, quand il ne touche aucun objet : la prise fait 24 px au lieu de 14. */
  function lineNear(point: Vector) {
    const zoom = viewport.current.zoom * segmentReach(false) / segmentReach(true);
    return pointReachable(point) ? [...orderedObjects.current].reverse().find(object => lineObject(object) && object.opacity !== 0
      && connectionStrokeHit(point, connectionGeometry(object, objectsById.current), zoom)) : undefined;
  }

  /** Trait sous la souris : il se colore en entier. */
  function lineUnder(screen: Vector) {
    const { tool, notePlacement, prototypeLink, stickySketchMode, voting } = current.current;
    if (tool !== 'select' || editing.current || notePlacement || prototypeLink || stickySketchMode || voting || space.current || zoomKey.current || laserKey.current) return undefined;
    const object = hitTest(toWorld(screen, viewport.current), false, false, true);
    return object && lineObject(object) ? object : undefined;
  }

  function canBendLine(id: string) {
    const { lineBend, canEdit, tool, prototypeLink, notePlacement } = current.current;
    return lineBend?.id === id && canEdit && tool === 'select' && !prototypeLink && !notePlacement && !editing.current;
  }

  function lineBendAt(screen: Vector, touch = false) {
    const id = current.current.lineBend?.id;
    const line = id && canBendLine(id) ? objectsById.current.get(id) : undefined;
    const grip = line && bendGrip(line, objectsById.current, viewport.current.zoom);
    return line && grip && distance(toScreen(grip.point, viewport.current), screen) <= lineEndRadius + (touch ? 14 : 4) ? { id: line.id, share: grip.share } : undefined;
  }

  function shownBranches(action: Interaction | null) {
    return action?.kind === 'line-label' ? mindMapBranches.current.map(branch => branch.id === action.id ? heldLabel(branch, action) : branch)
      : mindMapBranches.current;
  }

  function canDragLabel(id: string) {
    const { lineLabelDrag, canEdit, tool, prototypeLink, notePlacement } = current.current;
    return lineLabelDrag?.id === id && canEdit && tool === 'select' && !prototypeLink && !notePlacement && !editing.current;
  }

  function lineLabelAt(screen: Vector) {
    const id = current.current.lineLabelDrag?.id;
    const line = id && canDragLabel(id) ? labelledLine(id) : undefined;
    const area = line && lineLabelArea(line, objectsById.current, viewport.current.zoom);
    const point = toWorld(screen, viewport.current);
    if (!line || !area || !hitObject(line, point, viewport.current.zoom, objectsById.current, surface.current?.getContext('2d'))
      || !contains(bounds(area), point)) return;
    return { id: line.id, offset: { x: point.x - area.center.x, y: point.y - area.center.y } };
  }

  function drawPeers(context: CanvasRenderingContext2D, camera: Viewport, width: number, height: number, ratio: number, peers: readonly Presence[], now: number) {
    const visibleIds = new Set<string>();
    const occupied = peers.length >= 32 ? new Set<number>() : null;
    const stackWidth = Math.ceil((width + 180) / 15) + 1;
    let markers = 0;
    let moving = false;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const peer of peers) {
      if (peer.active === false) continue;
      visibleIds.add(peer.userId);
      const played = current.current.cursorOverlay?.shown?.(peer.userId, now);
      // Même hors de l’écran : un curseur qui y entre doit arriver au bout de son chemin.
      moving ||= Boolean(played?.moving);
      const point = toScreen(played?.place ?? peer, camera);
      if (point.x >= -180 && point.x <= width && point.y >= -44 && point.y <= height) {
        if (occupied) {
          const cell = Math.floor((point.y + 44) / 15) * stackWidth + Math.floor((point.x + 180) / 15);
          if (occupied.has(cell)) continue;
          occupied.add(cell);
        }
        const name = occupied && markers >= 10 ? '' : `${current.current.animators?.has(peer.userId) ? '★ ' : ''}${markedName(peer, 17)}`;
        const sprites = name ? cursorSprites.current : cursorStamps.current;
        const spriteKey = name ? peer.userId : peer.color;
        let sprite = sprites.get(spriteKey);
        if (!sprite || sprite.ratio !== ratio || sprite.name !== name || sprite.color !== peer.color) {
          sprite = buildCursorSprite(name, peer.color, ratio);
          if (sprite) sprites.set(spriteKey, sprite);
        }
        if (sprite) context.drawImage(sprite.source, point.x - 2, point.y - 2, sprite.width, sprite.height);
        else drawCursor(context, point, name, peer.color);
        left = Math.min(left, point.x - 4);
        top = Math.min(top, point.y - 4);
        right = Math.max(right, point.x + (sprite?.width ?? 230));
        bottom = Math.max(bottom, point.y + (sprite?.height ?? 40));
        markers += 1;
      }
    }
    for (const id of cursorSprites.current.keys()) if (!visibleIds.has(id)) cursorSprites.current.delete(id);
    return { moving, ink: markers ? dragBox({ x: left, y: top }, { x: right, y: bottom }) : null };
  }

  function drawScene(context: CanvasRenderingContext2D, camera: Viewport, damage?: ReturnType<typeof overviewDamageClip>) {
    images.startDrawing();
    const { width, height, ratio } = dimensions.current;
    const { shape, selectedIds, gridStyle = 'dots', background = defaultBoardBackground, canEdit, syncedCopies, richTextFormats,
      reportStickyReactionViewport, stickyReactionCounts, linkedCopyIds, stickyReactionAction, searchMatchIds } = current.current;
    const appearance = boardBackgrounds[background];
    const surfaceInk = 'ink' in appearance ? appearance.ink : undefined;
    const action = interaction.current;
    const { objects, moved: movedByOthers } = withMotions(mappedObjects(action));
    const areas = paintedAreas(objects.values());
    const sketchMode = current.current.stickySketchMode;
    const sketch = sketchMode && (sketchMode.saving || sketchMode.isCurrent()) ? stickySketchDraft.current : undefined;
    const selected = new Set(selectedIds);
    const view = sceneView(camera, width, height);
    if (damage) {
      const { clip } = damage;
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.beginPath();
      context.rect(clip.x, clip.y, clip.width, clip.height);
      context.clip();
      context.clearRect(clip.x, clip.y, clip.width, clip.height);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (!damage) context.clearRect(0, 0, width, height);
    if (gridStyle !== 'none') drawGrid(context, camera, width, height, gridStyle, appearance.grid);
    context.save();
    context.translate(camera.x, camera.y);
    context.scale(camera.zoom, camera.zoom);
    const previewingPosition = action?.kind === 'erase' && Boolean(action.cuts?.size) || action?.kind === 'move' || action?.kind === 'resize' || action?.kind === 'rotate-shape' || action?.kind === 'turn'
      || action?.kind === 'line-end' || action?.kind === 'line-label' || action?.kind === 'line-bend' || action?.kind === 'line-shape' || action?.kind === 'spacing' || Boolean(current.current.gridAreaPreview?.size) || Boolean(tablePreview.current);
    const editingId = editing.current?.object.id;
    const typingPreviews = current.current.typing?.overlay.byObject;
    const live = new Set([...typingPreviews?.keys() ?? [], ...editingId ? [editingId] : [], ...movedByOthers]);
    let useOverview = !sketch && !searchMatchIds && !previewingPosition && !focusedFrame.current
      && camera.zoom <= OVERVIEW_ZOOM && orderedObjects.current.length >= 300
      // Un texte ou un nœud grandit pendant sa saisie : il sortirait de sa tuile.
      && ![...live].some(id => objects.get(id)?.type === 'text' || isMindMapNode(objects.get(id)));
    if (useOverview && syncedCopies) {
      for (const id of syncedCopies.keys()) {
        const placed = objects.get(id);
        if (placed && !canTile(presentedObject(placed, syncedCopies))) {
          useOverview = false;
          break;
        }
      }
    }
    if (useOverview && overview.current === undefined) {
      const ordered = orderedObjects.current;
      overview.current = ordered.every(canTile) ? new Map() : null;
      if (overview.current) {
        for (const object of ordered) updateOverview(overview.current, object, true);
      }
    }
    const tiles = useOverview ? overview.current : null;
    const paintedDraft = draftLabel(camera.zoom);
    const paintObject = (target: CanvasRenderingContext2D, placed: BoardObject, object: BoardObject, zoom: number, alpha: number) => {
      const labelDraft = paintedDraft?.object.id === object.id ? paintedDraft : undefined;
      const copy = syncedCopies?.get(placed.id);
      const typed = copy || editingId === object.id ? undefined : withTyping(object, previousObjects.current, typingPreviews?.get(placed.id), richTextFormats?.get(object.id));
      const format = labelDraft ? labelDraft.format : typed ? typedPreviewFormat(object, typingPreviews?.get(placed.id))
        : copy ? (copy.type === 'frame' ? undefined : copy.textFormat) : richTextFormats?.get(object.id);
      const shown = labelDraft ? labelDraft.object : typed ?? object;
      const written = editingId === object.id && !labelDraft;
      const fill = distantFill(shown, zoom);
      target.globalAlpha = fill ? alpha * (shown.opacity ?? 1) : alpha;
      if (fill) {
        drawDistantObject(target, shown.type === 'card' ? resolveCardMirror(shown, objects) : shown, fill, zoom, written, { paper: paperUnder(object, areas, appearance), format });
        return;
      }
      drawObject(target, shown, objects, written, makeImage, zoom, paperUnder(object, areas, appearance), format, current.current.noteEditorLabels?.get(placed.id),
        syncedTableFormats(copy, placed.id) ?? serverWords(current.current.tableWords, placed.id), copy ? undefined : current.current.textBackgrounds?.get(placed.id), current.current.tagColors);
      if (copy?.type === 'frame') drawSyncedFramePreview(target, object, copy.framePreview, zoom);
    };
    let settled = true;
    // Pendant un autre geste, comme tirer un bout, le trait garde sa couleur.
    const litLine = !action || action.kind === 'line-shape' ? hoverLine.current : undefined;
    grownMindMapNode.current = isMindMapNode(paintedDraft?.object) ? paintedDraft.object : undefined;
    const reactionCandidates = reportStickyReactionViewport ? [] as string[] : undefined;
    const reactionReader = stickyReactionAction ?? current.current.stickyReactionNames;
    const reactionTargets: PaintedReaction[] = [];
    paintedReactions.current = reactionCandidates ? { camera: { ...camera }, observedRevision: reactionReader?.observedRevision, targets: reactionTargets } : null;
    const drawReactions = (placed: BoardObject, above?: readonly BoardObject[]) => {
      if (!reactionCandidates || reactionCandidates.length >= (current.current.stickyReactionLimit ?? 0) || !showsPills(placed, camera.zoom)
        || linkedCopyIds?.has(placed.id)) return;
      reactionCandidates.push(placed.id);
      const reactions = editingId !== placed.id && stickyReactionCounts?.get(placed.id);
      if (!reactions || above && covered(placed.id, pillStart(placed), above)) return;
      drawReactionPills(context, placed, reactions, BOARD_FONT, (reaction, box) => { reactionTargets.push({ ...reaction, objectId: placed.id, box }); });
    };
    if (tiles) {
      drawMindMapBranches(context, shownBranches(action), objects, view, makeImage, current.current.selectedMindMapBranchId, camera.zoom);
      const backing = !mindMapBranches.current.length && !current.current.canvasBounds ? overviewBackingView(context.canvas, camera, ratio) : undefined;
      settled = paintOverview(context, tiles, view, objects, orderedIndices.current, { zoom: camera.zoom, ratio }, {
        // Un objet que d’autres déplacent sort de sa tuile : il se peint par-dessus.
        paint: (target, placed, zoom) => { if (!movedByOthers.has(placed.id)) paintObject(target, placed, presentedObject(placed, syncedCopies), zoom, 1); },
        live,
      }, backing, damage?.world);
      if (movedByOthers.size) for (const { id } of orderedObjects.current) {
        const placed = movedByOthers.has(id) ? objects.get(id) : undefined;
        if (placed && objectIsVisible(placed, view, objects, camera.zoom)) paintObject(context, placed, presentedObject(placed, syncedCopies), camera.zoom, 1);
      }
      const pointed = litLine && !movedByOthers.has(litLine) ? objects.get(litLine) : undefined;
      if (pointed) paintObject(context, pointed, hoveredLine(pointed, camera.zoom), camera.zoom, 1);
      // Les tuiles ne gardent que les objets : les pastilles se posent par-dessus.
      if (reactionCandidates && camera.zoom >= pillMinimumZoom) {
        const shown = orderedObjects.current.map(original => movedByOthers.has(original.id) ? objects.get(original.id) ?? original : original)
          .filter(placed => objectIsVisible(placed, view, objects));
        for (const placed of shown) drawReactions(placed, shown);
      }
    } else {
      let branchesDrawn = !mindMapBranches.current.length;
      const editorBadges: LastEditorBadge[] = [];
      // Un objet glissé sur un tableau se montre devant lui, comme il y sera posé.
      const landing = action?.kind === 'move' ? tableLandings(action, camera.zoom) : undefined, lifted = landing?.layers;
      const receiving = new Set(landing?.landings.flatMap(({ table }) => showsLanes(table) ? [table.id] : []));
      const ordered = lifted?.size ? [...orderedObjects.current.filter(({ id }) => !lifted.has(id)), ...orderedObjects.current.filter(({ id }) => lifted.has(id))] : orderedObjects.current;
      for (const original of ordered) {
        if (!branchesDrawn && original.type !== 'frame') {
          context.save();
          context.globalAlpha = searchMatchIds ? searchUnmatchedOpacity : 1;
          drawMindMapBranches(context, shownBranches(action), objects, view, makeImage, current.current.selectedMindMapBranchId, camera.zoom);
          context.restore();
          branchesDrawn = true;
        }
        const placed = previewingPosition || movedByOthers.size ? objects.get(original.id) ?? original : original;
        if (!objectIsVisible(placed, view, objects, camera.zoom)) continue;
        const draft = sketch?.note === placed ? sketch : undefined;
        const pencil = draft?.gesture && 'pencil' in draft.gesture ? draft.gesture.pencil : undefined;
        const writing = placed.type === 'table' ? tableWriting(placed) : undefined;
        const object = draft ? { ...placed, ...(sketchMode?.replacesText && { text: '' }), stickySketch: pencil?.length ? [...draft.strokes, pencil] : draft.strokes }
          : writing ? withoutCellText(placed, writing.anchor)
          : movingImages.current?.plays(placed.id) ? { ...presentedObject(placed, syncedCopies), url: emptyPicture } : presentedObject(placed, syncedCopies);
        const emphasized = !searchMatchIds || searchMatchIds.has(placed.id) || selected.has(placed.id) || editingId === placed.id;
        const alpha = emphasized ? 1 : searchUnmatchedOpacity;
        // Un post-it glissé se voit à travers la vue Colonnes, sur un fond nu : les cases du tableau n’y paraissent pas.
        if (receiving.has(placed.id)) {
          context.save();
          context.fillStyle = '#f6f7fb';
          rotateContext(context, placed.x + placed.w / 2, placed.y + placed.h / 2, shapeRotationDegrees(placed));
          context.fillRect(placed.x, placed.y, placed.w, placed.h);
          context.restore();
        } else paintObject(context, placed, litLine === placed.id ? hoveredLine(object, camera.zoom) : object, camera.zoom, alpha);
        const lastEditor = placed.type !== 'sticky' && placed.opacity !== 0 && editingId !== placed.id && current.current.noteEditorLabels?.get(placed.id);
        if (lastEditor) editorBadges.push({ name: lastEditor, alpha, ...lastEditorPlace(object, objects) });
        context.globalAlpha = alpha;
          if (placed.opacity !== 0 && isAiObject(placed.id)) drawAiMark(context, placed, camera.zoom);
          const stuck = object.type === 'table' && stuckOf(object, camera);
          if (stuck) drawStuckTable(context, editingId === placed.id ? object : withTyping(object, previousObjects.current, typingPreviews?.get(placed.id)) ?? object, stuck, camera.zoom, serverWords(current.current.tableWords, placed.id));
        drawReactions(placed);
      }
      context.globalAlpha = 1;
      drawLastEditorBadges(context, editorBadges, camera.zoom, BOARD_FONT);
    }
    reportStickyReactionViewport?.(reactionCandidates?.sort() ?? []);
    const dimensionsLabel = shapeDimensionsLabel.current;
    let measuredShape: FrameBounds | undefined;
    for (const { ghosts } of waiting.current.held) {
      // Une liaison copiée joint les copies, pas leurs originaux.
      const scene = ghosts.length > 1 ? new Map([...objects, ...ghosts.map(ghost => [ghost.id, ghost] as const)]) : objects;
      for (const ghost of ghosts) {
        context.save();
        context.globalAlpha = 0.72;
        drawObject(context, presentedObject(ghost, syncedCopies), scene, false, makeImage, camera.zoom, paperUnder(ghost, areas, appearance), richTextFormats?.get(ghost.id));
        context.restore();
      }
    }
    if (pendingSuggestion.current) {
      context.globalAlpha = 0.72;
      drawObject(context, { ...pendingSuggestion.current.object, lineAnchors: 'outline' }, objects, false, makeImage);
    } else if (linkAheadShown(objects)) {
      const { source, pair: [copy, line] = [] } = linkAhead.current!;
      const scene = new Map([[source.id, source], [copy!.id, copy!]]);
      context.globalAlpha = 0.4;
      drawObject(context, copy!, scene, false, makeImage, camera.zoom, paperUnder(source, areas, appearance));
      drawObject(context, line!, scene, false, makeImage, camera.zoom);
    } else if (action?.kind === 'create') {
      const from = action.connector && objects.get(action.connector.from.objectId);
      const to = action.connector?.to && objects.get(action.connector.to.objectId);
      const preview = from ? visitorConnectorObject(action.id, from, action.end, to)
        : action.stickyGeometry
          ? drawnPaletteSticky(action, action.stickyGeometry, isCreationClick(action, camera.zoom))
          : makeObject(action.type, action.id, action.start, action.end, action.path, false, shape, action.strokeStyle);
      if (action.type === 'connector' && !from) Object.assign(preview, current.current.connectorStyle, connectorAnchors(action, preview));
      if ((preview.type === 'rect' || preview.type === 'ellipse') && !isCreationClick(action, camera.zoom)) measuredShape = preview;
      context.globalAlpha = 0.72;
      drawObject(context, preview, objects, false, makeImage);
      if (from) {
        const { start, end } = connectionGeometry(preview, objects);
        context.fillStyle = newLineInk;
        for (const point of to ? [start, end] : [start]) {
          context.beginPath();
          context.arc(point.x, point.y, 4 / camera.zoom, 0, Math.PI * 2);
          context.fill();
        }
      }
    } else if (action?.kind === 'duplicate-objects' && action.current()
      && distance(action.start, action.end) * camera.zoom > contextDragThreshold) {
      const translation = objectDragTranslation(action);
      if (translation) {
        // La copie se peint à sa place d’origine, sur un canevas décalé : ses liaisons gardent leurs extrémités.
        const origin = { ...view, x: view.x - translation.x, y: view.y - translation.y };
        context.save();
        context.translate(translation.x, translation.y);
        for (const source of action.sources) {
          if (!objectIsVisible(source, origin, action.scene, camera.zoom)) continue;
          const copy = syncedCopies?.get(source.id);
          context.globalAlpha = 0.68;
          drawObject(context, presentedObject(source, syncedCopies), action.scene, false, makeImage, camera.zoom, paperUnder(source, areas, appearance),
            copy ? copy.type === 'frame' ? undefined : copy.textFormat : richTextFormats?.get(source.id),
            undefined, syncedTableFormats(copy, source.id) ?? serverWords(current.current.tableWords, source.id), copy ? undefined : current.current.textBackgrounds?.get(source.id), current.current.tagColors);
        }
        context.restore();
      }
    } else if (action?.kind === 'resize') {
      measuredShape = action.selection ? enclosingFrame(selectedIds.flatMap(id => objects.get(id) ?? []), objects, camera.zoom) : objects.get(action.object.id);
    }
    if (dimensionsLabel) {
      const hint = measuredShape ? shapeDimensionHint(measuredShape, camera, dimensions.current) : null;
      if (hint) {
        const transform = `translate(${hint.x}px, ${hint.y}px) translateX(-50%)`;
        if (dimensionsLabel.style.transform !== transform) dimensionsLabel.style.transform = transform;
        if (dimensionsLabel.textContent !== hint.text) dimensionsLabel.textContent = hint.text;
        if (dimensionsLabel.hidden) dimensionsLabel.hidden = false;
      } else if (!dimensionsLabel.hidden) {
        dimensionsLabel.hidden = true;
      }
    }
    if (action?.kind === 'erase' && action.cuts) {
      context.globalAlpha = 1;
      for (const piece of cutRemains(action)) drawObject(context, piece, objects, false, makeImage);
    } else if (action?.kind === 'erase') {
      context.globalAlpha = 1;
      for (const [id, stroke] of action.hits) {
        const latest = objects.get(id);
        if (!latest || !stillPlaced(stroke, latest) || !canErase(stroke) || !objectIsVisible(stroke, view, objects)) continue;
        drawObject(context, { ...stroke, stroke: selectionColor, strokeWidth: (stroke.strokeWidth ?? 2.5) + 3 / camera.zoom, opacity: .5 }, objects, false, makeImage);
      }
    }
    if (action?.kind === 'move') drawCellTargets(context, action, camera.zoom);
    const areaDrop = areaPreview(action);
    if (areaDrop) drawAreaPreview(context, areaDrop, objects, view, camera.zoom);
    if (action?.kind === 'move' && action.alignment?.guides.length) {
      context.save();
      context.globalAlpha = 1;
      context.strokeStyle = surfaceInk ? '#c6a8f9' : '#8156c3';
      context.lineWidth = 1 / camera.zoom;
      context.setLineDash([5 / camera.zoom, 3 / camera.zoom]);
      context.beginPath();
      const padding = 10 / camera.zoom;
      for (const guide of action.alignment.guides) {
        if (guide.axis === 'x') {
          context.moveTo(guide.position, guide.from - padding);
          context.lineTo(guide.position, guide.to + padding);
        } else {
          context.moveTo(guide.from - padding, guide.position);
          context.lineTo(guide.to + padding, guide.position);
        }
      }
      context.stroke();
      context.restore();
    }
    if (action?.kind === 'move' && action.gridDrag?.preview) {
      const { box, areaId } = action.gridDrag.preview;
      context.save();
      const target = objects.get(areaId);
      if (target) {
        context.strokeStyle = selectionColor;
        context.lineWidth = 3 / camera.zoom;
        const { x, y, w, h } = frameBox(target);
        roundedRect(context, { x, y, width: w, height: h }, 7);
        context.stroke();
      }
      context.fillStyle = '#2f66e820';
      context.strokeStyle = selectionColor;
      context.lineWidth = 2 / camera.zoom;
      context.setLineDash([5 / camera.zoom, 4 / camera.zoom]);
      roundedRect(context, box, 7);
      context.fill();
      context.stroke();
      context.restore();
    }
    const attached = action?.kind === 'move' && action.branch?.target ? objectsById.current.get(action.branch.target) : undefined;
    if (attached) {
      const reach = 5 / camera.zoom;
      context.save();
      context.fillStyle = '#2f66e820';
      context.strokeStyle = selectionColor;
      context.lineWidth = 3 / camera.zoom;
      roundedRect(context, { x: attached.x - reach, y: attached.y - reach, width: attached.w + 2 * reach, height: attached.h + 2 * reach }, 10);
      context.fill();
      context.stroke();
      context.restore();
    }
    context.restore();
    const bounds = !current.current.navigationFrame && current.current.canvasBounds;
    if (bounds) {
      const { x, y } = toScreen(bounds, camera);
      const w = bounds.w * camera.zoom;
      const h = bounds.h * camera.zoom;
      context.save();
      if (!current.current.showOutsideCanvas) {
        context.fillStyle = '#647b9226';
        context.beginPath();
        context.rect(0, 0, width, height);
        context.rect(x, y, w, h);
        context.fill('evenodd');
      }
      context.strokeStyle = surfaceInk ?? '#546d85';
      context.lineWidth = 1.5;
      context.strokeRect(x, y, w, h);
      context.restore();
    }
    if (current.current.showCursors !== false) {
      for (const [id, writers] of current.current.typing?.overlay.byObject ?? []) {
        const placed = objects.get(id);
        if (!placed || !objectIsVisible(placed, view, objects, camera.zoom)) continue;
        const object = withTyping(placed, previousObjects.current, writers) ?? placed;
        const straight = lineObject(object);
        const shown = shownFrame(object);
        const box = straight ? objectBounds(object, objects, camera.zoom) : { x: shown.x, y: shown.y, width: shown.w, height: shown.h };
        drawTypingMark(context, { ...toScreen(box, camera), width: box.width * camera.zoom, height: box.height * camera.zoom },
          straight ? 0 : shapeRotationDegrees(object), writers, BOARD_FONT);
      }
    }
    const votable = current.current.voting && hoverVote.current ? objects.get(hoverVote.current) : undefined;
    if (votable) {
      const straight = lineObject(votable), { x, y, w, h } = shownFrame(votable);
      const box = straight ? objectBounds(votable, objects, camera.zoom) : { x, y, width: w, height: h };
      const corner = toScreen(box, camera), width = box.width * camera.zoom, height = box.height * camera.zoom;
      context.save();
      context.translate(corner.x + width / 2, corner.y + height / 2);
      if (!straight) context.rotate(shapeRotationDegrees(votable) * Math.PI / 180);
      context.strokeStyle = selectionColor;
      context.lineWidth = 2;
      context.strokeRect(-width / 2 - 1, -height / 2 - 1, width + 2, height + 2);
      context.restore();
    }
    let toolbarAnchor: Box | null = null;
    let parentTop: number | undefined;
    let group: Box | null = null;
    let whole: Box | null = null;
    const showSelectionToolbar = selectionToolbar.current && (!action || action.kind === 'move' || action.kind === 'resize' || action.kind === 'spacing') && !pendingSuggestion.current && !touchGesture.current.navigating
      && (!editing.current || barServesEditing(editing.current));
    const screen = { x: 0, y: 0, width, height };
    const showScaleHandles = canEdit && current.current.tool === 'select' && !current.current.prototypeLink
      && !current.current.notePlacement && Boolean(scalableSelection());
    for (const id of selected) {
      const object = paintedDraft?.object.id === id ? paintedDraft.object : objects.get(id);
      if (!object) continue;
      if (current.current.selectedMindMapBranchId === id) {
        const branch = mindMapBranches.current.find(line => line.toId === id);
        if (branch && showSelectionToolbar) {
          const box = objectBounds(branch, objects, camera.zoom);
          const painted = { ...toScreen(box, camera), width: box.width * camera.zoom, height: box.height * camera.zoom };
          if (intersects(painted, screen)) toolbarAnchor = painted;
        }
        continue;
      }
      const box = objectBounds(object, objects, camera.zoom);
      if (selected.size > 1) group = unionBoxes(group, box);
      whole = unionBoxes(whole, box);
      if (intersects(box, view)) {
        const paintedBounds = { ...toScreen(box, camera), width: box.width * camera.zoom, height: box.height * camera.zoom };
        const handles = !sketch && canEdit && selected.size === 1
          && !(current.current.textResizeBusy && canResizeText(object))
          && !gridAreaParent(object) && !isGridArea(object) && canResizeSelection(object, current.current.notePermissions);
        const angle = shapeRotationDegrees(object);
        if (lineObject(object)) {
          if (action?.kind !== 'line-end' || action.object.id !== id) {
            const grip = !sketch && canBendLine(id) ? bendGrip(object, objects, camera.zoom) : undefined;
            drawLineEnds(context, lineScreenEnds(object, objects, camera), !sketch && canStartLineEnd(id), [Boolean(object.fromId), Boolean(object.toId)],
              grip && toScreen(grip.point, camera));
          }
        } else if (angle) {
          const { x, y } = toScreen(object, camera);
          const width = object.w * camera.zoom;
          const height = object.h * camera.zoom;
          context.save();
          rotateContext(context, x + width / 2, y + height / 2, angle);
          if (selected.size > 1) drawGroupMember(context, { x, y, width, height });
          else drawSelection(context, { x, y, width, height }, handles, canResizeText(object));
          context.restore();
        } else if (selected.size > 1) { if (object.type !== 'pen') drawGroupMember(context, paintedBounds); }
        else drawSelection(context, paintedBounds, handles, canResizeText(object),
          // Un titre posé au-dessus de sa zone descend presque jusqu’à elle : le contour passe dessous.
          object.type === 'frame' && !object.frameTitleHidden && !frameTitleInside(object) ? 1.5 : undefined);
        if (!sketch && selected.size === 1 && canStartShapeRotation(object.id)) {
          const grip = shapeRotationGrip(object, camera);
          if (touched.current) drawShapeRotationGrip(context, grip);
          if (action?.kind === 'rotate-shape' && action.moved) {
            drawRotationAngle(context, !touched.current && hoverResize.current?.screen || grip, Number(action.angle.toFixed(1)));
          }
        }
        if (!sketch && !action && selected.size === 1 && canStartConnector(object)) drawConnectionPoints(context, shownFrame(object), camera);
        if (object.locked && !sketch) drawLockBadge(context, object, camera, lineObject(object) ? lineScreenEnds(object, objects, camera)[1] : undefined);
        if (canEdit && selected.size === 1 && !object.locked && isGridArea(object) && current.current.gridAreaControls) {
          const x = paintedBounds.x + paintedBounds.width;
          const y = paintedBounds.y + paintedBounds.height / 2;
          context.fillStyle = '#fff';
          context.strokeStyle = selectionColor;
          roundedRect(context, { x: x - 3, y: y - 10, width: 6, height: 20 }, 3);
          context.fill();
          context.stroke();
        }
        if (showSelectionToolbar && intersects(paintedBounds, screen)) {
          if (selected.size === 1) {
            toolbarAnchor = paintedBounds;
            const parent = object.frameParentId && objects.get(object.frameParentId);
            if (parent && parent.type === 'frame') parentTop = toScreen(frameBox(parent), camera).y;
            if (object.type === 'frame' && object.text && !object.frameTitleHidden && !frameTitleInside(object)) {
              const { fontSize } = frameAppearance(object);
              if (fontSize * camera.zoom >= 7) {
                const titleTop = toScreen(frameTitleBox(object, fontSize), camera).y;
                toolbarAnchor = { ...paintedBounds, y: titleTop, height: paintedBounds.height + paintedBounds.y - titleTop };
              }
            }
          } else {
            toolbarAnchor = unionBoxes(toolbarAnchor, dragBox(
              { x: Math.max(0, paintedBounds.x), y: Math.max(0, paintedBounds.y) },
              { x: Math.min(width, paintedBounds.x + paintedBounds.width), y: Math.min(height, paintedBounds.y + paintedBounds.height) },
            ));
          }
        }
      }
    }
    if (group) {
      drawGroupOutline(context, { ...toScreen(group, camera), width: group.width * camera.zoom, height: group.height * camera.zoom },
        !sketch && showScaleHandles, showScaleHandles && stretchesFreely(action?.kind === 'resize' && action.selection ? action.selection.objects : scalableSelection()?.objects ?? []));
    }
    if (!sketch && (action?.kind === 'turn' ? action.moved : !action)) {
      const target = action?.kind === 'turn' ? undefined : touched.current ? turnTarget() : undefined;
      if (target) drawShapeRotationGrip(context, shapeRotationGrip(target.box, camera));
      if (action?.kind === 'turn') {
        drawRotationAngle(context, !touched.current && hoverResize.current?.screen || toScreen(action.center, camera), roundedAngle(action.base + action.angle));
      }
    }
    const spacing = sketch ? undefined : spacingSelection(objects);
    showSpacing(spacing, camera);
    if (spacing && (!action || action.kind === 'spacing' || action.kind === 'resize')) {
      const pulled = action?.kind === 'spacing' ? action : undefined;
      const marked = pulled ?? (action ? undefined : hoverSpacing.current);
      drawSpacing(context, spacing, camera, marked && { axis: marked.axis, index: marked.index, pulled: pulled?.gap !== undefined });
      if (pulled?.gap !== undefined) {
        // La valeur reste dans la vue, et au-dessus du doigt qui la cacherait.
        const { x, y } = toScreen(pulled.end, camera);
        drawPointerValue(context, { x: Math.min(x, width - 60), y: touched.current ? Math.max(0, y - 60) : Math.min(y, height - 34) }, String(pulled.gap));
      }
    }
    if (action?.kind === 'create' && action.type === 'connector' || action?.kind === 'line-end') {
      const aimed = action.targetId ? objects.get(action.targetId) : undefined;
      const target = aimed && (action.targetCell && connectedCell(aimed, action.targetCell) || shownFrame(aimed));
      if (target) {
        const angle = shapeRotationDegrees(target);
        const box = { ...toScreen(target, camera), width: target.w * camera.zoom, height: target.h * camera.zoom };
        context.save();
        if (angle) rotateContext(context, box.x + box.width / 2, box.y + box.height / 2, angle);
        drawSelection(context, box, false);
        context.restore();
        if (!action.targetCell) drawConnectionPoints(context, target, camera, action.targetSide);
      }
    }
    if (action?.kind === 'prototype-link') {
      const start = toScreen(action.start, camera);
      const end = toScreen(action.end, camera);
      const frame = prototypeFrameAt(action.frames, action.end);
      context.save();
      context.strokeStyle = selectionColor;
      context.lineWidth = 2;
      if (frame && action.link.frames.get(frame.id) === frame && prototypeFrameAt(orderedObjects.current, action.end) === frame) {
        const { x, y, w, h } = frameBox(frame);
        const corner = toScreen({ x, y }, camera);
        context.strokeRect(corner.x, corner.y, w * camera.zoom, h * camera.zoom);
      }
      context.setLineDash([6, 4]);
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
      context.restore();
    }
    const shell = action?.kind === 'duplicate-frame' ? objectsById.current.get(action.frame.id) : undefined;
    if (action?.kind === 'duplicate-frame' && shell && stillPlaced(action.frame, shell)
      && distance(action.start, action.end) * camera.zoom > contextDragThreshold) {
      const { x, y } = frameShellOrigin(action);
      const band = gridTitleBand(action.frame);
      const origin = toScreen({ x, y: y - band }, camera);
      context.save();
      context.strokeStyle = selectionColor;
      context.lineWidth = 2;
      context.setLineDash([6, 4]);
      context.strokeRect(origin.x, origin.y, action.size.w * camera.zoom, (action.size.h + band) * camera.zoom);
      context.restore();
    }
    if (action?.kind === 'zoom-area' && distance(action.start, action.end) > contextDragThreshold) {
      const box = dragBox(action.start, action.end);
      context.save();
      context.fillStyle = '#2f66e819';
      context.strokeStyle = selectionColor;
      context.lineWidth = 2;
      if (action.out) context.setLineDash([6, 4]);
      context.fillRect(box.x, box.y, box.width, box.height);
      context.strokeRect(box.x, box.y, box.width, box.height);
      context.restore();
    }
    if (action?.kind === 'marquee') {
      const box = dragBox(toScreen(action.start, camera), toScreen(action.end, camera));
      context.fillStyle = '#2f66e819';
      context.strokeStyle = selectionColor;
      context.lineWidth = 1;
      context.fillRect(box.x, box.y, box.width, box.height);
      context.strokeRect(box.x, box.y, box.width, box.height);
      // Pendant le tracé, chaque objet pris montre son filet, et son cadenas s’il est verrouillé.
      const area = dragBox(action.start, action.end);
      if (distance(action.start, action.end) * camera.zoom > 4) for (const { id } of marqueeMatches(action.candidates, area, action.everything)) {
        const object = selected.has(id) ? undefined : objects.get(id);
        if (!object || !objectIsVisible(object, view, objects, camera.zoom)) continue;
        const ends = lineObject(object) ? lineScreenEnds(object, objects, camera) : undefined;
        if (ends) drawLineEnds(context, ends, false, [Boolean(object.fromId), Boolean(object.toId)]);
        else {
          const { x, y } = toScreen(object, camera);
          const [width, height] = [object.w * camera.zoom, object.h * camera.zoom];
          context.save();
          rotateContext(context, x + width / 2, y + height / 2, shapeRotationDegrees(object));
          drawGroupMember(context, { x, y, width, height });
          context.restore();
        }
        if (object.locked) drawLockBadge(context, object, camera, ends?.[1]);
      }
    }
    const written = tableLayer.current && current.current.tableCells?.selection;
    const toolsId = tableToolsLayer.current?.dataset.table;
    aimLanes(action, camera.zoom);
    const dynamicViews = [...dynamicLayer.current?.children ?? []].map(view => [view as HTMLElement, (view as HTMLElement).dataset.table] as const);
    for (const [layer, id] of [[tableLayer.current, written?.id], [tableToolsLayer.current, toolsId], ...dynamicViews] as const) {
      const table = layer && id ? objects.get(id) : undefined;
      if (!layer || !table) continue;
      const { x, y } = toScreen(table, camera);
      const angle = shapeRotationDegrees(table);
      const { style } = layer;
      style.setProperty('--table-zoom', String(camera.zoom));
      // La saisie et les outils suivent les rangs figés, et passent dessous quand ils visent le reste du tableau.
      const stuck = stuckOf(tablePreview.current?.id === table.id ? tablePreview.current : table, camera);
      for (const [name, value] of [['--stuck-x', stuck?.dx || 0], ['--stuck-y', stuck?.dy || 0],
        ['--edge-x', stuck?.dx ? stuck.dx + stuck.width : -9999], ['--edge-y', stuck?.dy ? stuck.dy + stuck.height : -9999]] as const) style.setProperty(name, `${value}px`);
      // Les « + » et les poignées attendent la fin du geste : ils resteraient à l’ancien bord.
      if (layer.parentElement === dynamicLayer.current) {
        // Ni devant un rideau du plan, ni hors de la partie du tableau qu’on peut parcourir.
        style.visibility = action?.kind === 'resize' || !canvasObjectNavigable(table, objects) || current.current.dynamicTables?.covered?.(table) ? 'hidden' : '';
        layer.toggleAttribute('data-small', table.w * camera.zoom < 160);
        // Le nom et les onglets restent à l’écran quand le tableau en déborde à gauche.
        style.setProperty('--bar-x', angle ? '0px' : `${clamp((8 - x) / camera.zoom, 0, Math.max(0, table.w - 160 / camera.zoom))}px`);
      }
      if (layer === tableToolsLayer.current || layer === tableLayer.current) style.visibility = action?.kind === 'resize' ? 'hidden' : '';
      style.transform = `translate(${x}px, ${y}px) scale(${camera.zoom})${angle
        ? ` translate(${table.w / 2}px, ${table.h / 2}px) rotate(${angle}deg) translate(${-table.w / 2}px, ${-table.h / 2}px)` : ''}`;
    }
    if (editor.current && editing.current) {
      const original = editing.current.object;
      const object = paintedDraft?.object ?? objects.get(original.id) ?? original;
      const style = editorStyle(object, camera, objects, { width, height }, editing.current.value, isRichShapeEdit(editing.current));
      editor.current.style.left = `${style.left}px`;
      editor.current.style.top = `${style.top}px`;
      editor.current.style.width = `${style.width}px`;
      editor.current.style.height = `${style.height}px`;
      editor.current.style.padding = typeof style.padding === 'string' ? style.padding : `${style.padding}px`;
      editor.current.style.fontSize = `${style.fontSize}px`;
      if (typeof style.lineHeight === 'string') editor.current.style.lineHeight = style.lineHeight;
      placeTextCaret(camera);
      if (toolbarAnchor && typeof style.left === 'number' && typeof style.top === 'number') {
        toolbarAnchor = unionBoxes(toolbarAnchor, { x: style.left, y: style.top, width: Number(style.width), height: Number(style.height) });
      }
      const toolbar = richToolbar.current?.firstElementChild;
      if (toolbar instanceof HTMLElement && typeof style.left === 'number' && typeof style.top === 'number') {
        const { topInset, bottomInset, leftInset, rightInset } = selectionToolbarSize.current;
        const edge = 8;
        const sideSpace = `${leftInset + rightInset}px`;
        if (toolbar.style.getPropertyValue('--rich-toolbar-side-inset') !== sideSpace) toolbar.style.setProperty('--rich-toolbar-side-inset', sideSpace);
        const minLeft = leftInset + edge;
        const x = clamp(style.left, minLeft, Math.max(minLeft, width - rightInset - toolbar.offsetWidth - edge));
        const minTop = topInset + edge;
        const maxBottom = height - bottomInset - edge;
        const room = `${Math.max(0, Math.floor(maxBottom - minTop))}px`;
        const resized = toolbar.style.getPropertyValue('--rich-toolbar-room') !== room;
        if (resized) toolbar.style.setProperty('--rich-toolbar-room', room);
        const above = style.top - toolbar.offsetHeight - 8;
        const below = style.top + Number(style.height) + 8;
        const y = clamp(above >= minTop ? above : below, minTop, Math.max(minTop, maxBottom - toolbar.offsetHeight));
        toolbar.style.transform = `translate(${x}px, ${y}px)`;
        if (resized && toolbar.contains(toolbar.ownerDocument.activeElement)) {
          const visible = toolbar.getBoundingClientRect();
          const focused = toolbar.ownerDocument.activeElement?.getBoundingClientRect();
          if (focused && focused.bottom > visible.bottom) toolbar.scrollTop += focused.bottom - visible.bottom;
          else if (focused && focused.top < visible.top) toolbar.scrollTop -= visible.top - focused.top;
        }
      }
    }
    // Le nom et les vues d’un tableau dynamique tiennent entre lui et la barre.
    const named = toolbarAnchor && selected.size === 1 && dynamicStyleOf(objects.get([...selected][0])) ? { ...toolbarAnchor, y: toolbarAnchor.y - 38, height: toolbarAnchor.height + 38 } : toolbarAnchor;
    positionSelectionToolbar(named ?? undefined, parentTop, mindMapObstacles(selected, objects, camera) ?? plannerObstacles(selected, objects)?.map(({ x, y, w, h }) =>
      ({ ...toScreen({ x, y }, camera), width: w * camera.zoom, height: h * camera.zoom })), selected.size === 1 ? stuckHeader([...selected][0], objects, camera) : undefined,
      selected.size === 1 ? handlesOf([...selected][0], objects, camera) : undefined);
    const cornerShown = (!action || action.kind === 'move' || action.kind === 'spacing') && !editing.current && !touchGesture.current.navigating;
    // Un collage qui change de forme n’est dessiné qu’à l’image suivante. Masqué d’ici là, le bouton perdrait le focus : il garde sa place.
    if (!cornerShown || whole) positionSelectionCorner(cornerShown ? whole : null, camera);
    if (damage) context.restore();
    if (!settled) requestDraw();
    return settled ? tiles : null;
  }

  /** Dit quand la vue s’est perdue loin de tout objet, pour proposer d’y revenir. */
  function reportContentInView(camera: Viewport) {
    const update = current.current.onContentInView;
    const { width, height } = dimensions.current;
    if (!update || !width || !height) return;
    const view = { ...toWorld({ x: 0, y: 0 }, camera), width: width / camera.zoom, height: height / camera.zoom };
    const { objects } = current.current;
    let known: Map<string, BoardObject> | undefined;
    const shown = !objects.length || objects.some(object => object.opacity !== 0
      && objectIsVisible(object, view, lineObject(object) ? known ??= new Map(objects.map(item => [item.id, item])) : noObjects, camera.zoom));
    if (shown === reportedContent.current) return;
    reportedContent.current = shown;
    update(shown);
  }

  function reportViewCenter(camera: Viewport) {
    const update = current.current.onViewCenter;
    const { width, height } = dimensions.current;
    if (!update || !width || !height) return;
    const point = toWorld({ x: width / 2, y: height / 2 }, camera);
    const previous = reportedCenter.current;
    if (previous?.x === point.x && previous.y === point.y && previous.zoom === camera.zoom) return;
    reportedCenter.current = { ...point, zoom: camera.zoom };
    update(point, camera.zoom);
  }

  function drawLasers(context: CanvasRenderingContext2D, trails: VisibleLaserTrail[], camera: Viewport, now: number, view: Box) {
    let ink: Box | null = null;
    const reduce = (motionPreference.current ??= window.matchMedia('(prefers-reduced-motion: reduce)')).matches;
    context.save();
    context.lineWidth = 5;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const trail of trails) {
      const points = revealedPoints(trail.points, trail.reveal, now).map(point => toScreen(point, camera));
      const first = points[0];
      if (!first) continue;
      let left = first.x, top = first.y, right = first.x, bottom = first.y;
      for (const { x, y } of points) {
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
      }
      const region = { x: left - 4, y: top - 4, width: right - left + 8, height: bottom - top + 8 };
      if (!intersects(view, region)) continue;
      ink = unionBoxes(ink, region);
      context.globalAlpha = reduce ? .85 : laserTrailOpacity(trail, now);
      context.beginPath();
      if (points.length === 1) {
        context.fillStyle = trail.color;
        context.arc(first.x, first.y, 3, 0, 2 * Math.PI);
        context.fill();
      } else {
        context.strokeStyle = trail.color;
        context.moveTo(first.x, first.y);
        for (let index = 1; index < points.length; index++) context.lineTo(points[index].x, points[index].y);
        context.stroke();
      }
    }
    context.restore();
    return ink;
  }

  /** Sans carte graphique, un navigateur recompose tout le calque pour un curseur : il ne couvre donc que ce qu’il montre.
   * Vrai s’il vient de changer de place : il est alors vide. */
  function moveCursorSurface(canvas: HTMLCanvasElement, ink: Box | null) {
    const { width, height, ratio } = dimensions.current;
    if (!ink) {
      if (cursorWindow.current) {
        canvas.hidden = true;
        canvas.width = canvas.height = 0; // Rend aussi la mémoire.
      }
      cursorWindow.current = null;
      return false;
    }
    const needed = { left: Math.max(0, ink.x), top: Math.max(0, ink.y), right: Math.min(width, ink.x + ink.width), bottom: Math.min(height, ink.y + ink.height) };
    const held = cursorWindow.current;
    const next = cursorSurfaceWindow(needed, dimensions.current);
    if (held && held.x <= needed.left && held.y <= needed.top && held.x + held.width >= needed.right && held.y + held.height >= needed.bottom
      && held.width * held.height <= 3 * next.width * next.height) return false;
    cursorWindow.current = next;
    canvas.hidden = false;
    // Écrire la taille efface aussi le calque.
    canvas.width = Math.round(next.width * ratio);
    canvas.height = Math.round(next.height * ratio);
    Object.assign(canvas.style, { left: `${next.x}px`, top: `${next.y}px`, width: `${next.width}px`, height: `${next.height}px` });
    return true;
  }

  function unionBoxes(first: Box | null, second: Box | null) {
    if (!first || !second) return first ?? second;
    return dragBox({ x: Math.min(first.x, second.x), y: Math.min(first.y, second.y) },
      { x: Math.max(first.x + first.width, second.x + second.width), y: Math.max(first.y + first.height, second.y + second.height) });
  }

  function stableOverview(camera: Viewport) {
    return camera.zoom <= OVERVIEW_ZOOM && orderedObjects.current.length >= 300 && !!overview.current
      && !current.current.stickySketchMode
      && !interaction.current && activePointer.current === null && !touchGesture.current.navigating && !editing.current
      && !cameraMotion.current && !focusedFrame.current && !current.current.navigationFrame && !current.current.canvasBounds && !mindMapBranches.current.length
      && !current.current.syncedCopies?.size && !current.current.searchMatchIds;
  }

  function clipPreviousOverview(damage: Box, camera: Viewport) {
    const previous = lastOverviewPaint.current;
    const { gridStyle, background, selectedIds, canEdit } = current.current;
    if (!previous || !stableOverview(camera) || previous.tiles !== overview.current || previous.dimensions !== dimensions.current
      || previous.camera.x !== camera.x || previous.camera.y !== camera.y || previous.camera.zoom !== camera.zoom
      || previous.gridStyle !== gridStyle || previous.background !== background || previous.selectedIds !== selectedIds
      || previous.canEdit !== canEdit) return undefined;
    return overviewDamageClip(damage, camera, dimensions.current);
  }

  function drawObjectPreview(camera: Viewport) {
    const preview = objectPreview.current;
    objectPreviewDirty.current = false;
    if (!preview || inspectKey.current === null) return;
    const hover = hoverResize.current;
    const { width, height, ratio } = dimensions.current;
    const cursor = hover?.screen;
    const { syncedCopies, richTextFormats, background = defaultBoardBackground } = current.current;
    const object = activePointer.current === null && !touchGesture.current.navigating
      && !editing.current && cursor && contains({ x: 0, y: 0, width, height }, cursor)
      ? hitTest(toWorld(cursor, camera), false, false, true, syncedCopies) : undefined;
    if (!cursor || !object || !inspectableCanvasTypes.has(object.type) || object.opacity === 0 || object.w <= 0 || object.h <= 0
      || width < 80 || height < 80) {
      preview.hidden = true;
      return;
    }

    const outline = paintedObjectBounds(object, objectsById.current);
    const padding = 12;
    const edge = 12;
    const scale = Math.min(Math.max(1.35, camera.zoom * 1.6),
      (width - (edge + padding) * 2) / outline.width,
      (height - (edge + padding) * 2) / outline.height);
    // Un objet qui remplit déjà l’écran ne grandirait pas.
    if (scale <= camera.zoom) {
      preview.hidden = true;
      return;
    }
    const panelWidth = Math.ceil(outline.width * scale) + padding * 2;
    const panelHeight = Math.ceil(outline.height * scale) + padding * 2;
    // L’objet grandit sur place, autour de son milieu, sans sortir de l’écran.
    const middle = toScreen({ x: outline.x + outline.width / 2, y: outline.y + outline.height / 2 }, camera);
    const x = clamp(middle.x - panelWidth / 2, edge, width - panelWidth - edge);
    const y = clamp(middle.y - panelHeight / 2, edge, height - panelHeight - edge);
    const pixelsWide = Math.round(panelWidth * ratio);
    const pixelsHigh = Math.round(panelHeight * ratio);
    if (preview.width !== pixelsWide) preview.width = pixelsWide;
    if (preview.height !== pixelsHigh) preview.height = pixelsHigh;
    preview.style.width = `${panelWidth}px`;
    preview.style.height = `${panelHeight}px`;
    preview.style.transform = `translate(${x}px, ${y}px)`;
    const context = preview.getContext('2d');
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, panelWidth, panelHeight);
    const appearance = boardBackgrounds[background];
    context.fillStyle = appearance.surface;
    context.globalAlpha = 0.94;
    context.fillRect(0, 0, panelWidth, panelHeight);
    context.globalAlpha = 1;
    context.translate(padding - outline.x * scale, padding - outline.y * scale);
    context.scale(scale, scale);
    const copy = syncedCopies?.get(object.id);
    const format = copy && copy.type !== 'frame' ? copy.textFormat : richTextFormats?.get(object.id);
    drawObject(context, object, objectsById.current, false, makeImage, scale,
      appearance, format, undefined, undefined,
      copy ? undefined : current.current.textBackgrounds?.get(object.id), current.current.tagColors);
    preview.hidden = false;
  }

  function render(now: number) {
    paintOn(current.current.background);
    pendingFrame.current = 0;
    const previousZoom = viewport.current.zoom;
    const motion = cameraMotion.current;
    if (motion?.track) {
      viewport.current = { ...motion.track.step(now) };
      if (motion.track.moving) requestDraw(false);
      else cameraMotion.current = null;
    } else if (motion) {
      const progress = clamp((now - motion.start) / CAMERA_DURATION[motion.kind], 0, 1);
      const eased = 1 - (1 - progress) ** 3;
      viewport.current = limitNavigation({
        x: motion.from.x + (motion.to.x - motion.from.x) * eased,
        y: motion.from.y + (motion.to.y - motion.from.y) * eased,
        zoom: motion.from.zoom + (motion.to.zoom - motion.from.zoom) * eased,
      });
      if (hoverResize.current && surface.current) refreshResizeCursor(surface.current);
      if (progress === 1) cameraMotion.current = null;
      else requestDraw(false);
    }
    const camera = viewport.current;
    if (touchGesture.current.zoomDirty) {
      touchGesture.current.zoomDirty = false;
      if (!motion) current.current.onZoomChange?.(camera.zoom);
    }
    if (motion?.kind === 'wheel' && camera.zoom !== previousZoom) current.current.onZoomChange?.(camera.zoom);
    const repaintScene = Boolean(sceneDirty.current || motion);
    if (repaintScene) {
      const context = surface.current?.getContext('2d');
      const requestedPaint = sceneDirty.current;
      sceneDirty.current = null;
      const motions = current.current.motions?.overlay;
      if (motions?.active && motions.step(now, (motionPreference.current ??= window.matchMedia('(prefers-reduced-motion: reduce)')).matches)) requestDraw();
      if (context) {
        const damage = !motion && !motions?.active && requestedPaint && requestedPaint !== 'full' ? clipPreviousOverview(requestedPaint, camera) : undefined;
        const tiles = drawScene(context, camera, damage);
        const { gridStyle, background, selectedIds, canEdit } = current.current;
        lastOverviewPaint.current = tiles && stableOverview(camera) ? {
          tiles, camera: { ...camera }, dimensions: dimensions.current, gridStyle, background, selectedIds, canEdit,
        } : null;
        if (motion?.kind !== 'follow' || motion.track || !cameraMotion.current) reportViewCenter(camera);
        if (!cameraMotion.current) reportContentInView(camera);
        const map = minimap.current;
        if (map) {
          const { width, height } = dimensions.current;
          if (width && height) map.setViewport({ ...toWorld({ x: 0, y: 0 }, camera), width: width / camera.zoom, height: height / camera.zoom });
        }
      }
    }
    announceMotion();
    positionVoteMarks(camera);
    positionObjectLinks(camera);
    positionMindMapTools(camera);
    hint.current?.refresh();
    captionPencil.current?.refresh();
    noteReactionButton.current?.refresh();
    fileUploads.current?.refresh();
    placeMovingImages(camera);
    placeWorld(camera);
    snow.current?.follow(camera);
    if (repaintScene || commentPinsNeedPosition.current) {
      commentPinsNeedPosition.current = false;
      positionCommentPins(camera);
    }
    if (objectPreviewDirty.current || (inspectKey.current !== null && repaintScene)) drawObjectPreview(camera);
    const { cursorOverlay, peers: staticPeers, showCursors, laserOverlay } = current.current;
    const peers = cursorOverlay?.peers ?? staticPeers ?? noPeers;
    const paintCursors = showCursors !== false && peers.some(peer => peer.active !== false);
    if (laserOverlay?.trails.length) laserOverlay.trails = pruneLaserTrails(laserOverlay.trails, now);
    if (localLaser.current.length) localLaser.current = pruneLaserTrails(localLaser.current, now);
    // Hover has no pointerup to flush a short final movement between two batches.
    if (laserKey.current?.stroke) {
      if (!localLaser.current.length) laserKey.current.stroke = undefined;
      else if (current.current.canLaser) sendLaser(laserKey.current.stroke, now);
    }
    if (hoverLaser.current && localLaser.current.length && current.current.canLaser) sendLaser(hoverLaser.current, now);
    const paintLasers = Boolean(laserOverlay?.trails.length || localLaser.current.length);
    if (!paintCursors && !paintLasers && !cursorInk.current) return;
    const overlay = cursorSurface.current?.getContext('2d');
    if (!overlay) return;
    const { width, height, ratio } = dimensions.current;
    const paint = () => {
      const { x, y } = cursorWindow.current ?? { x: 0, y: 0 };
      overlay.setTransform(ratio, 0, 0, ratio, -x * ratio, -y * ratio);
      const drawn = paintCursors ? drawPeers(overlay, camera, width, height, ratio, peers, now) : undefined;
      const trails = laserOverlay?.trails.length ? [...laserOverlay.trails, ...localLaser.current] : localLaser.current;
      cursorInk.current = unionBoxes(drawn?.ink ?? null, paintLasers ? drawLasers(overlay, trails, camera, now, { x: 0, y: 0, width, height }) : null);
      return drawn?.moving;
    };
    const ink = cursorInk.current;
    if (ink && cursorWindow.current) {
      overlay.setTransform(ratio, 0, 0, ratio, -cursorWindow.current.x * ratio, -cursorWindow.current.y * ratio);
      overlay.clearRect(Math.floor(ink.x), Math.floor(ink.y), Math.ceil(ink.width) + 1, Math.ceil(ink.height) + 1);
    }
    const moving = paint();
    if (moveCursorSurface(overlay.canvas, cursorInk.current)) paint();
    if (paintCursors) cursorOverlay?.drawn?.(now);
    else {
      cursorSprites.current.clear();
      cursorStamps.current.clear();
    }
    if (moving || paintLasers) requestDraw(false);
  }

  function requestDraw(scene = true) {
    if (scene) sceneDirty.current = 'full';
    if (!pendingFrame.current) pendingFrame.current = requestAnimationFrame(render);
  }

  function pressVote(screen: Vector, remove: boolean) {
    const { voting } = current.current;
    const mark = voting && pointInCanvas(toWorld(screen, viewport.current)) && voteMarkAt(screen);
    if (mark) return voting.press(mark, true);
    const pointed = votedAt(screen);
    if (pointed === 'refused') voting?.refuse();
    else if (pointed) voting?.press(pointed.id, remove);
  }

  /** Objet qu’un clic ici désignerait, ou `refused` si seul un objet hors du vote s’y trouve. */
  function votedAt(screen: Vector): BoardObject | 'refused' | undefined {
    const { voting } = current.current;
    const point = toWorld(screen, viewport.current);
    if (!voting || !pointInCanvas(point)) return;
    // La vue Colonnes couvre ce qui est dessous, et peut dépasser le tableau.
    const covering = lanesAt(screen);
    if (covering) return voting.accepts(covering) ? covering : 'refused';
    // Un objet hors du vote, posé par-dessus, laisse passer le clic. Le vide d’une zone vaut pour elle, même verrouillée.
    const navigable = orderedObjects.current.filter(object => canvasObjectNavigable(object));
    const candidates = navigable.filter(object => voting.accepts(object)).reverse();
    const context = surface.current?.getContext('2d');
    const object = candidates.find(candidate => hitObject(candidate, point, viewport.current.zoom, objectsById.current, context))
      ?? candidates.find(candidate => candidate.type === 'frame' && contains(bounds(frameBox(candidate)), point));
    return object ?? (navigable.some(other => hitObject(other, point, viewport.current.zoom, objectsById.current, context)) ? 'refused' : undefined);
  }

  /** Colonne de la vue « Colonnes » de ce tableau où tombe ce point du canevas, même sous sa dernière carte. */
  function laneAt(id: string, point: Vector) {
    const table = objectsById.current.get(id), view = dynamicLayer.current?.querySelector<HTMLElement>(`[data-table="${CSS.escape(id)}"] .table-lanes`);
    if (!table || !view) return;
    // Dans le repère du tableau, que sa vue suit même tournée.
    const x = tablePoint(table, point).x - table.x + view.scrollLeft;
    // Entre deux colonnes, la plus proche.
    const away = (lane: HTMLElement) => Math.max(lane.offsetLeft - x, x - lane.offsetLeft - lane.offsetWidth, 0);
    return [...view.querySelectorAll<HTMLElement>('[data-lane]')].sort((first, second) => away(first) - away(second))[0];
  }

  /** Tableau montré en colonnes sous ce point de l’écran. */
  function lanesAt(screen: Vector) {
    const origin = surface.current?.getBoundingClientRect();
    if (!origin) return;
    const x = origin.left + screen.x, y = origin.top + screen.y;
    const shown = [...dynamicLayer.current?.querySelectorAll<HTMLElement>('.table-lanes') ?? []].reverse().find(element => {
      const box = element.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    })?.closest<HTMLElement>('[data-table]')?.dataset.table;
    return shown ? objectsById.current.get(shown) : undefined;
  }

  /** Pastille de ses propres votes sous ce point de l’écran. */
  function voteMarkAt(screen: Vector) {
    const origin = surface.current?.getBoundingClientRect();
    if (!origin) return;
    const x = origin.left + screen.x, y = origin.top + screen.y;
    return [...voteMarkLayer.current?.children ?? []].flatMap(element => {
      const box = element.getBoundingClientRect();
      return element instanceof HTMLElement && box.width && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? [element.dataset.objectId] : [];
    }).at(-1);
  }

  function placeWorld({ x, y, zoom }: Viewport) {
    const layer = worldLayer.current;
    if (!layer) return;
    layer.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    layer.style.setProperty('--canvas-zoom', String(zoom));
  }

  /** Un GIF voilé par la recherche ou rendu transparent reste sur sa première image. */
  function placeMovingImages(camera: Viewport) {
    const { syncedCopies, searchMatchIds } = current.current;
    const ordered = orderedObjects.current;
    const gifs = ordered.flatMap((object, index) => object.type === 'image' && isGifUrl(presentedObject(object, syncedCopies).url)
      && (object.opacity ?? 1) === 1 && (!searchMatchIds || searchMatchIds.has(object.id)) ? [index] : []);
    if (!gifs.length && !movingImages.current) return;
    if (!movingLayer.current || !movingControls.current) return;
    movingImages.current ??= createMovingImages(movingLayer.current, movingControls.current, () => requestDraw());
    const { width, height } = dimensions.current;
    const view = sceneView(camera, width, height, 0);
    const objects = withMotions(mappedObjects(interaction.current)).objects;
    // Pendant un geste, les objets bougent sans que la scène change.
    if (interaction.current || movingCovers.current?.scene !== ordered) movingCovers.current = interaction.current ? undefined : { scene: ordered, boxes: new Map() };
    const covered = movingCovers.current?.boxes ?? new Map<string, Box[]>();
    const screenBox = ({ x, y, width: w, height: h }: Box) => ({ ...toScreen({ x, y }, camera), w: w * camera.zoom, h: h * camera.zoom });
    movingImages.current.place(gifs.flatMap(index => {
      const image = presentedObject(objects.get(ordered[index].id) ?? ordered[index], syncedCopies);
      if (heavyPicture(image.url!) || !canvasObjectNavigable(image, objects) || !objectIsVisible(image, view, objects, camera.zoom)) return [];
      const area = objectBounds(image, objects, camera.zoom);
      const above = () => {
        let covers = covered.get(image.id);
        if (!covers) {
          covers = [];
          for (let at = index + 1; at < ordered.length; at += 1) {
            const placed = objects.get(ordered[at].id) ?? ordered[at];
            // Un trait passe devant le GIF sans le cacher : le bouton peut rester au-dessus.
            if (placed.opacity === 0 || ['pen', 'line', 'arrow', 'connector'].includes(placed.type)) continue;
            const box = paintedObjectBounds(placed, objects);
            if (intersects(box, area)) covers.push(box);
          }
          covered.set(image.id, covers);
        }
        const context = surface.current?.getContext('2d');
        context?.save();
        const band = context && captionReached(context, image, camera.zoom)?.band;
        context?.restore();
        return [...covers, ...(band ? [bounds(rotatedShapeBounds(image, band))] : [])].map(screenBox);
      };
      return [{ id: image.id, url: image.url!, name: image.imageAlt || image.text || '', box: screenBox(area), size: { w: image.w * camera.zoom, h: image.h * camera.zoom },
        angle: shapeRotationDegrees(image), radius: 10 * camera.zoom, opacity: image.opacity ?? 1, above }];
    }));
  }

  function positionVoteMarks(camera: Viewport) {
    const layer = voteMarkLayer.current;
    if (!layer) return;
    const { width, height } = dimensions.current;
    const view = sceneView(camera, width, height, 0);
    // Une pastille suit l’objet qu’on déplace.
    const index = mappedObjects(interaction.current);
    for (const element of layer.children) {
      if (!(element instanceof HTMLElement)) continue;
      const object = index.get(element.dataset.objectId ?? '');
      const visible = Boolean(object && canvasObjectNavigable(object, index) && objectIsVisible(object, view, index, camera.zoom));
      element.hidden = !visible;
      if (!object || !visible) continue;
      const box = objectBounds(object, index, camera.zoom);
      const corner = toScreen({ x: box.x + box.width, y: box.y }, camera);
      element.style.transform = `translate(${Math.round(corner.x)}px, ${Math.round(corner.y)}px) translate(-50%, -50%)`;
    }
  }

  function positionObjectLinks(camera: Viewport) {
    const layer = objectLinkLayer.current;
    if (!layer?.firstElementChild) return;
    const { width, height } = dimensions.current;
    const view = sceneView(camera, width, height, 0);
    const index = mappedObjects(interaction.current);
    const area = current.current.navigationFrame ?? activeBoardBounds();
    for (const element of layer.children) {
      if (!(element instanceof HTMLElement)) continue;
      const object = index.get(element.dataset.objectId ?? '');
      const box = object && canvasObjectNavigable(object, index) && objectIsVisible(object, view, index, camera.zoom)
        ? commentedBox(object, index, camera) : undefined;
      const corner = box && { x: box.x + box.width, y: box.y + box.height };
      // Vu de loin, un objet plus petit que son bouton ne le garde que s’il est choisi.
      const visible = Boolean(corner && (element.hasAttribute('data-selected') || Math.max(box.width, box.height) >= 40)
        && (!area || canvasBoundsContainPoint(area, toWorld({ x: corner.x - 1, y: corner.y - 1 }, camera))));
      if (element.hidden === visible) element.hidden = !visible;
      if (!box || !corner || !visible) continue;
      const inside = box.width >= 60 && box.height >= 48;
      // Les étiquettes d’un post-it occupent son bas : le bouton se pose au-dessus d’elles.
      const tags = object?.type === 'sticky' && object.tags?.length ? (object.h - stickyTagTop(object)) * camera.zoom : 0;
      const raised = inside && tags > 0 && box.height - tags >= 40 ? tags - 5 : 0;
      const transform = `translate(${Math.round(corner.x)}px, ${Math.round(corner.y - raised)}px) translate(-100%, ${inside ? '-100%' : '0'}) translate(${inside ? '-9px, -9px' : '0, 8px'})`;
      if (element.style.transform !== transform) element.style.transform = transform;
    }
  }

  function positionCommentPins(camera: Viewport) {
    const known = commentAnchors.current;
    commentAnchors.current = new Map();
    if (!commentPins.current) return;
    const { width, height } = dimensions.current;
    const view = sceneView(camera, width, height, 0);
    const index = mappedObjects(interaction.current);
    const area = current.current.navigationFrame ?? activeBoardBounds();
    const toolbar = selectionToolbarBounds.current;
    const pointVisible = (point: Point) => contains(view, point) && (!area || canvasBoundsContainPoint(area, point));
    commentPins.current.position({
      width, height, free: freeArea(), settled: !cameraMotion.current,
      hidden: Boolean(touchGesture.current.navigating || current.current.stickySketchMode),
      obstacles: toolbar ? [...commentPinObstacles.current, toolbar] : commentPinObstacles.current,
      locate: (id, place) => {
        const anchor = commentAnchor(place, index, known.get(id));
        if (!anchor) return;
        commentAnchors.current.set(id, anchor);
        if ('position' in anchor) return { box: { ...toScreen(anchor.position, camera), width: 0, height: 0 }, visible: pointVisible(anchor.position) };
        const { object } = anchor;
        if (!canvasObjectNavigable(object, index)) return;
        const box = commentedBox(object, index, camera);
        return {
          box: lineObject(object) ? { x: box.x + box.width / 2, y: box.y + box.height / 2, width: 0, height: 0 } : box,
          visible: 'position' in place ? pointVisible(place.position) : objectIsVisible(object, view, index, camera.zoom),
          text: index.has(object.id) ? object.text : undefined,
        };
      },
    });
  }

  function commentedBox(object: BoardObject, index: Map<string, BoardObject>, camera: Viewport) {
    const { x, y, width, height } = objectBounds(object, index, camera.zoom);
    return { ...toScreen({ x, y }, camera), width: width * camera.zoom, height: height * camera.zoom };
  }

  function positionMindMapTools(camera: Viewport) {
    const layer = mindMapToolsLayer.current;
    if (!layer) return;
    const { width, height } = dimensions.current;
    const view = sceneView(camera, width, height, 0);
    const index = mappedObjects(interaction.current);
    // Pendant un geste, les « + » ne suivent pas le pointeur : seuls les nombres de nœuds cachés restent.
    layer.toggleAttribute('data-moving', Boolean(interaction.current) || touchGesture.current.navigating);
    for (const element of layer.children) {
      if (!(element instanceof HTMLElement)) continue;
      const id = element.dataset.nodeId ?? '';
      const node = grownMindMapNode.current?.id === id ? grownMindMapNode.current : index.get(id);
      const visible = Boolean(node && canvasObjectNavigable(node, index) && objectIsVisible(node, view, index, camera.zoom));
      element.hidden = !visible;
      if (!node || !visible) continue;
      const { x, y } = toScreen(node, camera);
      element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      element.style.width = `${node.w * camera.zoom}px`;
      element.style.height = `${node.h * camera.zoom}px`;
      element.toggleAttribute('data-far', node.h * camera.zoom < 28);
    }
  }

  /** Les « + » restent le temps de les atteindre, sans gêner le nœud voisin. */
  function hoverMindMap(screen: Vector) {
    if (!current.current.mindMapTools?.writable) return;
    const point = toWorld(screen, viewport.current);
    const hit = mindMapBranches.current.length || hoveredMindMapNode.current || current.current.objects.some(isMindMapNode) ? hitTest(point) : undefined;
    const held = objectsById.current.get(hoveredMindMapNode.current ?? '');
    const margin = 34 / viewport.current.zoom;
    const next = isMindMapNode(hit) ? hit.id : held && contains({ x: held.x - margin, y: held.y - margin, width: held.w + margin * 2, height: held.h + margin * 2 }, point)
      ? held.id : null;
    showMindMapHover(next);
  }

  function showMindMapHover(id: string | null) {
    hoveredMindMapNode.current = id;
    mindMapTools.current?.hover(id);
  }

  /** Ajoute une branche ; un texte en cours s’enregistre d’abord. */
  function growMindMap(id: string, relation: MindMapRelation, side?: MindMapSide) {
    const run = () => {
      if (!current.current.canEdit || !current.current.onMindMapBranch?.(id, relation, side)) surface.current?.focus({ preventScroll: true });
    };
    if (!editing.current) return run();
    if (editing.current.rich) return stopEditing(true, { explicit: true, afterSave: run });
    stopEditing(true);
    run();
  }

  /** Tab, Entrée et les flèches seules, sur un nœud choisi. */
  function mindMapKey(event: ReactKeyboardEvent<HTMLCanvasElement>) {
    const { selectedIds, canEdit, tool, voting, prototypeLink, notePlacement, stickySketchMode, onMindMapBranch, selectedMindMapBranchId } = current.current;
    const direction = mindMapArrows.get(event.key);
    if (!direction && event.key !== 'Tab' && event.key !== 'Enter' || !onMindMapBranch || !canEdit || tool !== 'select' || selectedIds.length !== 1
      || selectedMindMapBranchId || voting || prototypeLink || notePlacement || stickySketchMode || editing.current || interaction.current
      || activePointer.current !== null || touchGesture.current.navigating || space.current || zoomKey.current || event.nativeEvent.isComposing
      || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
    const node = objectsById.current.get(selectedIds[0]);
    if (!isMindMapNode(node) || !direction && (node.locked || current.current.linkedCopyIds?.has(node.id))) return false;
    event.preventDefault();
    if (direction) {
      const next = mindMapNeighbour(previousObjects.current, node.id, direction);
      if (next) {
        current.current.onSelection([next.id]);
        revealMindMapNode(next);
        speakObject(next);
      }
    } else if (!event.repeat) growMindMap(node.id, event.key === 'Tab' || node.mindMapParentId === null ? 'child' : 'sibling');
    return true;
  }

  function revealMindMapNode(node: BoardObject) {
    const { x, y, width, height } = freeArea();
    const { zoom } = viewport.current;
    const corner = toScreen(node, viewport.current);
    if (zoom < 0.6 || corner.x < x + 16 || corner.y < y + 16 || corner.x + node.w * zoom > x + width - 16 || corner.y + node.h * zoom > y + height - 16) centerObject(node);
  }

  /** Objet ou point libre sous une pastille glissée. */
  function aimComment(pointer: PlacementPointer): CommentAim | undefined {
    const canvas = surface.current;
    if (!canvas) return;
    const [target] = canvas.ownerDocument.elementsFromPoint(pointer.clientX, pointer.clientY)
      .filter(element => !element.closest('.canvas-comment-pins, .comment-card, .canvas-object-links, .mind-map-tools'));
    const camera = viewport.current;
    const point = toWorld(localPoint(pointer, canvas), camera);
    if (target !== canvas || !pointInCanvas(point)) return;
    const object = hitTest(point, false, false, true);
    if (object && canvasObjectNavigable(object)) return { place: { objectId: object.id }, box: commentedBox(object, objectsById.current, camera) };
    return { place: { position: commentPoint(point) } };
  }

  /** Nœuds visibles que la barre d’un nœud choisi ne doit pas couvrir. */
  function mindMapObstacles(selected: ReadonlySet<string>, objects: Map<string, BoardObject>, camera: Viewport) {
    if (!selectionToolbar.current || !mindMapBranches.current.length || ![...selected].some(id => isMindMapNode(objects.get(id)))) return;
    const { width, height } = dimensions.current;
    return [...objects.values()].flatMap(node => {
      if (!isMindMapNode(node) || selected.has(node.id) || node.opacity === 0) return [];
      const box = { ...toScreen(node, camera), width: node.w * camera.zoom, height: node.h * camera.zoom };
      return intersects(box, { x: 0, y: 0, width, height }) ? [box] : [];
    });
  }

  /** À l’écran, le bas des lignes figées du tableau choisi et la hauteur que prend sa cellule. */
  function stuckHeader(id: string, objects: ReadonlyMap<string, BoardObject>, camera: Viewport) {
    const table = objects.get(id);
    const stuck = table && stuckOf(table, camera);
    if (!table || !stuck?.dy) return;
    const cell = current.current.tableCells?.selection;
    const { ys, frozen } = layoutTable(table, bounds(table));
    const under = cell?.id === id && cell.focus.row >= frozen.rows && ys[cell.focus.row + 1] !== undefined
      ? { top: ys[cell.focus.row] * camera.zoom + camera.y, bottom: ys[cell.focus.row + 1] * camera.zoom + camera.y } : undefined;
    return { bottom: (table.y + stuck.dy + stuck.height) * camera.zoom + camera.y, cell: under };
  }

  /** Place des poignées et des « + » au-dessus d’un tableau de cellules, et la cellule choisie, en pixels de l’écran. */
  function handlesOf(id: string, objects: ReadonlyMap<string, BoardObject>, camera: Viewport) {
    const table = objects.get(id);
    if (!canWriteCells(table) || dynamicStyleOf(table)) return;
    const chosen = current.current.tableCells?.selection;
    const { ys } = layoutTable(table, bounds(table));
    const row = chosen?.id === id && ys[chosen.focus.row + 1] !== undefined ? chosen.focus.row : undefined;
    return { reach: 28, cell: row === undefined ? undefined : { top: ys[row] * camera.zoom + camera.y, bottom: ys[row + 1] * camera.zoom + camera.y } };
  }

  const fieldUnder = (event: ReactMouseEvent) => event.button === 1 && event.target instanceof HTMLElement
    ? event.target.closest<HTMLElement>('textarea, input, [contenteditable="true"]') : null;
  /** Bouton du milieu sur un texte en saisie : la vue se déplace comme partout ailleurs, et la saisie continue. */
  function panFromField(event: ReactPointerEvent<HTMLElement>) {
    if (!fieldUnder(event) || !surface.current) return;
    event.preventDefault();
    event.stopPropagation();
    const { pointerId, pointerType, isPrimary, clientX, clientY, screenX, screenY, button, buttons, ctrlKey, shiftKey, altKey, metaKey } = event;
    surface.current.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId, pointerType, isPrimary, clientX, clientY, screenX, screenY,
      button, buttons, ctrlKey, shiftKey, altKey, metaKey }));
  }
  /** Ni défilement automatique, ni collage de la sélection sous Linux. */
  function keepFieldFromMiddle(event: ReactMouseEvent) { if (fieldUnder(event)) event.preventDefault(); }

  function positionSelectionToolbar(anchor: Box | undefined, parentTop?: number, obstacles?: readonly Box[], header?: ReturnType<typeof stuckHeader>, tableHandles?: ReturnType<typeof handlesOf>) {
    const toolbar = selectionToolbar.current;
    if (!toolbar) return;
    const { width, height } = dimensions.current;
    const size = selectionToolbarSize.current;
    if (selectionToolbarChanged.current) {
      selectionToolbarChanged.current = false;
      size.width = toolbar.offsetWidth;
      size.height = toolbar.offsetHeight;
    }
    const focusRequest = current.current.selectionToolbarFocus;
    function focusStillExpected(request: NonNullable<typeof focusRequest>['current'], toolbarElement: HTMLElement) {
      if (!request) return false;
      const active = request.target.ownerDocument.activeElement;
      return active === request.target.ownerDocument.body || active === surface.current || !editing.current && active === editor.current || active === request.target
        || active === request.source && toolbarElement.contains(active);
    }
    if (focusRequest?.current) {
      if (!toolbar.contains(focusRequest.current.target) || !focusStillExpected(focusRequest.current, toolbar)) focusRequest.current = null;
      // The panel may have closed before ResizeObserver has measured the shorter toolbar.
      else if (toolbar.offsetWidth !== size.width || toolbar.offsetHeight !== size.height) {
        requestDraw();
        return;
      }
    }
    const edge = 8;
    // La barre laisse dégagés les points de connexion placés autour de l'objet.
    const gap = connectionPointReach + 4;
    const hideToolbar = () => {
      selectionToolbarBounds.current = undefined;
      if (toolbar.hasAttribute('data-positioned')) {
        // Un champ garde le clavier, invisible le temps que la barre revienne : la suite de la frappe ne doit pas tomber sur le tableau.
        const active = document.activeElement;
        if (toolbar.contains(active) && !writesInField(active)) surface.current?.focus({ preventScroll: true });
        toolbar.removeAttribute('data-positioned');
      }
    };
    if (!anchor || !size.width || width < size.width + size.leftInset + size.rightInset + edge * 2
      || !intersects(anchor, { x: 0, y: 0, width, height })) {
      hideToolbar();
      return;
    }

    const x = clamp(anchor.x + (anchor.width - size.width) / 2, size.leftInset + edge, width - size.rightInset - size.width - edge);
    const minTop = size.topInset + edge;
    const maxBottom = height - size.bottomInset - edge;
    const verticalRoom = `${Math.max(0, Math.floor(maxBottom - minTop))}px`;
    if (toolbar.style.getPropertyValue('--selection-toolbar-room') !== verticalRoom) {
      toolbar.style.setProperty('--selection-toolbar-room', verticalRoom);
      size.height = toolbar.offsetHeight;
    }
    const maxTop = maxBottom - size.height;
    if (!size.height || maxTop < minTop) {
      hideToolbar();
      return;
    }
    const above = anchor.y - size.height - gap;
    const anchorBottom = anchor.y + anchor.height;
    const below = anchorBottom + gap;
    // Leave the parent frame's drag handle accessible after dropping an object into it.
    const coversParentEdge = parentTop !== undefined && above < parentTop + gap && above + size.height > parentTop - gap;
    let preferBelow = (above < minTop || coversParentEdge) && below <= maxTop;
    if (above < minTop && below > maxTop) {
      // When both positions need clamping, keep as much of the selected object visible as possible.
      const overlap = (top: number) => Math.max(0, Math.min(anchorBottom, top + size.height) - Math.max(anchor.y, top));
      preferBelow = overlap(maxTop) < overlap(minTop);
    }
    let y = clamp(preferBelow ? below : above, minTop, maxTop);
    if (obstacles?.length) {
      const blocking = obstacles.filter(box => box.x < x + size.width && x < box.x + box.width).sort((a, b) => a.y - b.y);
      const met = (box: Box, top: number) => box.y < top + size.height && top < box.y + box.height;
      if (blocking.some(box => met(box, y))) {
        // Au-dessus, au-dessous, sinon la place libre la plus proche ; faute de place, la barre reste où elle serait sans la carte.
        let up = Math.min(above, maxTop), down = Math.max(below, minTop);
        for (const box of blocking) if (met(box, down)) down = box.y + box.height + edge;
        for (const box of blocking.sort((a, b) => b.y + b.height - a.y - a.height)) if (met(box, up)) up = box.y - size.height - edge;
        if (up >= minTop && (down > maxTop || above - up <= down - below)) y = up;
        else if (down <= maxTop) y = down;
      }
    }
    // Un tableau presque aussi haut que l’écran : la barre calée en haut cacherait ses poignées et ses « + ». Elle passe en bas, sauf sur la cellule choisie.
    const handles = tableHandles && { top: anchor.y - tableHandles.reach, bottom: anchor.y };
    if (handles && y < handles.bottom && y + size.height > handles.top) {
      const { cell } = tableHandles;
      y = cell && cell.top < maxTop + size.height && cell.bottom > maxTop ? Math.min(maxTop, handles.bottom + edge) : maxTop;
    }
    // L’en-tête figé reste lisible : la barre se range dessous, ou en bas quand la cellule choisie est là.
    if (header && y < header.bottom) {
      const next = header.bottom + edge;
      y = next > maxTop || header.cell && header.cell.top < next + size.height && header.cell.bottom > next ? maxTop : next;
    }
    // Le champ en saisie reste lisible, même quand son objet remplit l’écran : la barre passe dessous, sinon dessus.
    if (editing.current && editor.current && surface.current) {
      const field = editor.current.getBoundingClientRect(), { top, left } = surface.current.getBoundingClientRect();
      const [from, to] = [field.top - top, field.bottom - top];
      if (field.left - left < x + size.width && x < field.right - left && from < y + size.height && y < to) {
        if (to + edge <= maxTop) y = Math.max(minTop, to + edge);
        else if (from - size.height - edge >= minTop) y = from - size.height - edge;
      }
    }
    selectionToolbarBounds.current = { x: Math.round(x), y: Math.round(y), width: size.width, height: size.height };
    const transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    for (const [name, value] of [['--object-top', anchor.y], ['--object-bottom', anchorBottom]] as const) {
      const edgeValue = `${Math.round(value)}px`;
      if (toolbar.style.getPropertyValue(name) !== edgeValue) toolbar.style.setProperty(name, edgeValue);
    }
    if (toolbar.style.transform !== transform) toolbar.style.transform = transform;
    // Contre la barre du haut, qui passe devant, une infobulle s’afficherait coupée : elle va dessous.
    toolbar.toggleAttribute('data-tips-below', y < size.topInset + 40);
    if (!toolbar.hasAttribute('data-positioned')) toolbar.setAttribute('data-positioned', '');
    const { current: gesture } = interaction;
    const dimmed = gesture?.kind === 'move' && distance(gesture.start, gesture.end) * viewport.current.zoom > 3
      || gesture?.kind === 'resize' && gesture.end !== gesture.grip || gesture?.kind === 'spacing' && gesture.gap !== undefined;
    if (toolbar.hasAttribute('data-dimmed') !== dimmed) toolbar.toggleAttribute('data-dimmed', dimmed);
    if (focusRequest?.current) {
      const request = focusRequest.current;
      focusRequest.current = null;
      if (focusStillExpected(request, toolbar)) {
        (request.target.disabled ? surface.current : request.target)?.focus({ preventScroll: true });
      }
    }
  }

  function positionSelectionCorner(selection: Box | null, camera: Viewport) {
    const corner = selectionCorner.current;
    if (!corner) return;
    const { width, height } = dimensions.current;
    const { topInset, bottomInset, leftInset, rightInset } = selectionToolbarSize.current;
    const edge = 8;
    const free = { x: leftInset + edge, y: topInset + edge, width: width - leftInset - rightInset - 2 * edge, height: height - topInset - bottomInset - 2 * edge };
    const place = selection && selectionCornerPlace({ ...toScreen(selection, camera), width: selection.width * camera.zoom, height: selection.height * camera.zoom },
      { width: corner.offsetWidth, height: corner.offsetHeight }, free, selectionToolbarBounds.current);
    if (place) corner.style.transform = `translate(${Math.round(place.x)}px, ${Math.round(place.y)}px)`;
    corner.toggleAttribute('data-positioned', Boolean(place));
  }

  function requestOverviewDraw(damage: Box) {
    if (sceneDirty.current === 'full') return;
    sceneDirty.current = unionBoxes(sceneDirty.current, damage);
    requestDraw(false);
  }

  function activeBoardBounds() {
    return current.current.showOutsideCanvas ? undefined : current.current.canvasBounds;
  }

  function pointInCanvas(point: Vector) {
    const bounds = current.current.navigationFrame ? undefined : activeBoardBounds();
    return !bounds || canvasBoundsContainPoint(bounds, point);
  }

  /** L’outil Sélection atteint aussi un objet sorti d’un canevas borné, tant qu’on le voit ; les autres gestes restent sur le canevas. */
  function pointReachable(point: Vector) {
    const { tool, navigationFrame, notePlacement, prototypeLink, stickySketchMode } = current.current;
    return pointInCanvas(point) || tool === 'select' && !navigationFrame && !notePlacement && !prototypeLink && !stickySketchMode;
  }

  function objectDragTranslation({ sources, scene, start, end }: Extract<Interaction, { kind: 'duplicate-objects' }>) {
    const translation = { x: end.x - start.x, y: end.y - start.y };
    const bounds = activeBoardBounds();
    const placed = (source: BoardObject) => {
      if (!lineObject(source)) return rotatedShapeBounds(source);
      const { x, y, width: w, height: h } = objectBounds(source, scene);
      return { x, y, w, h };
    };
    if (!bounds || sources.every(source => {
      const { x, y, w, h } = placed(source);
      return canvasBoundsContainTarget(bounds, { x: x + translation.x, y: y + translation.y, w, h });
    })) return translation;
  }

  function limitNavigation(view: Viewport) {
    const frame = current.current.navigationFrame ?? activeBoardBounds();
    return frame ? constrainFrameCamera(view, frame, dimensions.current) : view;
  }

  function navigationMinimumZoom(fallback: number) {
    const frame = current.current.navigationFrame ?? activeBoardBounds();
    if (frame) return frameLockMinimumZoom(frame, dimensions.current) ?? fallback;
    return current.current.canvasBounds && current.current.showOutsideCanvas ? MIN_FRAME_ZOOM : fallback;
  }

  function setCamera(view: Viewport, kind?: CameraMotionKind, guided = false) {
    if (current.current.viewLocked && !guided) return;
    if (pendingSuggestion.current) closeSuggestion();
    const next = limitNavigation(view);
    if (kind && (current.current.navigationFrame || activeBoardBounds())) {
      const target = cameraTarget(kind);
      if (target.x === next.x && target.y === next.y && target.zoom === next.zoom) return;
    }
    if (kind === 'wheel') initialViewEstablished.current = true;
    // WebKit can update the preference before refreshing existing MediaQueryList instances.
    const animate = kind && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previousZoom = animate ? cameraMotion.current?.to.zoom ?? viewport.current.zoom : viewport.current.zoom;
    if (animate) {
      cameraMotion.current = { start: performance.now(), from: viewport.current, to: next, kind };
    } else {
      cameraMotion.current = null;
      viewport.current = next;
      if (hoverResize.current && surface.current) refreshResizeCursor(surface.current);
    }
    if ((!animate || kind !== 'wheel') && (!kind || kind === 'command' || previousZoom !== next.zoom)) {
      current.current.onZoomChange?.(next.zoom);
    }
    requestDraw();
  }

  /** La vue d’ensemble suit la même règle que le parcours : ni objet invisible, ni objet hors d’atteinte. */
  function miniatureObjects() {
    const { objects, syncedCopies, worldObjects = [] } = current.current;
    return [...objects.map(object => presentedObject(object, syncedCopies)), ...worldObjects].filter(object => canvasObjectNavigable(object));
  }

  function navigateMinimap(point: Vector) {
    manualNavigation();
    const { width, height } = dimensions.current;
    const { zoom } = viewport.current;
    setCamera({ x: width / 2 - point.x * zoom, y: height / 2 - point.y * zoom, zoom });
  }

  function panWithKeyboard(direction: Vector, fast: boolean) {
    if (current.current.viewLocked) return;
    manualNavigation();
    if (cameraMotion.current?.kind !== 'keyboard') stopCameraMotion();
    initialViewEstablished.current = true;
    const camera = cameraTarget('keyboard');
    const step = KEYBOARD_PAN_STEP * (fast ? 3 : 1);
    setCamera({ ...camera, x: camera.x - direction.x * step, y: camera.y - direction.y * step }, 'keyboard');
  }

  /** Surface que les barres et le volet laissent visible ; tout le canevas s’il ne reste presque rien. */
  function freeArea() {
    const { width, height } = dimensions.current;
    const { topInset, rightInset, bottomInset, leftInset } = selectionToolbarSize.current;
    const area = { x: leftInset, y: topInset, width: width - leftInset - rightInset, height: height - topInset - bottomInset };
    const framed = area.width >= 160 && area.height >= 160 && (area.width < width || area.height < height);
    return framed ? { ...area, framed } : { x: 0, y: 0, width, height, framed };
  }

  function fit(toScale?: number, animate = false) {
    // Une barre arrivée après le tableau, comme celle d’un visiteur, n’a pas encore été mesurée. Un tableau vide garde son origine au milieu.
    if (orderedObjects.current.length) measureControls.current?.();
    const { width, height } = dimensions.current;
    const frame = current.current.navigationFrame ?? activeBoardBounds();
    if (frame) {
      const minimum = frameLockMinimumZoom(frame, dimensions.current);
      if (minimum === undefined) return;
      const zoom = Math.max(minimum, toScale ?? minimum);
      setCamera({ x: width / 2 - (frame.x + frame.w / 2) * zoom, y: height / 2 - (frame.y + frame.h / 2) * zoom, zoom },
        animate ? 'command' : undefined);
      return;
    }
    // Comme la vue d’ensemble : ses objets privés et les étapes masquées comptent, sinon la vue s’ouvrirait sur du vide.
    const box = enclosingObjectBounds([...orderedObjects.current, ...(current.current.worldObjects ?? []).filter(object => canvasObjectNavigable(object))], objectsById.current) ?? { x: 0, y: 0, width: 0, height: 0 };
    const area = freeArea();
    const [marginX, marginY] = area.framed ? [64, 64] : [160, 150];
    const zoom = toScale ?? clamp(Math.min((area.width - marginX) / Math.max(1, box.width), (area.height - marginY) / Math.max(1, box.height)), MIN_FRAME_ZOOM, 1);
    setCamera({ x: area.x + area.width / 2 - (box.x + box.width / 2) * zoom, y: area.y + area.height / 2 - (box.y + box.height / 2) * zoom, zoom },
      animate ? 'command' : undefined);
  }

  function focusFrame(target: FrameBounds, animate: boolean) {
    const { width, height } = dimensions.current;
    if (!width || !height) return;
    const frame = dragBox(target, { x: target.x + target.w, y: target.y + target.h });
    const area = freeArea();
    const horizontalSpace = area.framed ? 24 : Math.min(82, width * 0.12);
    const topSpace = area.framed ? 24 : Math.min(48, height * 0.12);
    const bottomSpace = area.framed ? 24 : Math.min(90, height * 0.27);
    const visibleHeight = area.height - topSpace - bottomSpace;
    const zoom = clamp(Math.min((area.width - horizontalSpace * 2) / Math.max(1, frame.width), visibleHeight / Math.max(1, frame.height)), MIN_FRAME_ZOOM, MAX_ZOOM);
    setCamera({
      x: area.x + area.width / 2 - (frame.x + frame.width / 2) * zoom,
      y: area.y + topSpace + visibleHeight / 2 - (frame.y + frame.height / 2) * zoom,
      zoom,
    }, animate ? 'command' : undefined);
  }

  function centerObject(target: FrameBounds, animate = true) {
    const camera = centeredView(target, Math.max(1, viewport.current.zoom));
    if (camera) setCamera(camera, animate ? 'command' : undefined);
  }

  /** Partie du tableau que l’on voit, sans ce que les panneaux couvrent. */
  function shownArea(view = viewport.current) {
    const { x, y, width, height } = freeArea();
    const { zoom } = view;
    return { ...toWorld({ x: x + 8, y: y + 8 }, view), w: (width - 16) / zoom, h: (height - 16) / zoom };
  }

  /**
   * Une copie posée hors de la vue : la vue glisse du strict nécessaire, sans changer d’échelle. Tant qu’on en voit une bonne part, rien ne bouge.
   * `whole` : ce que l’on va écrire se montre en entier ; au doigt ou sur un petit écran, il revient au milieu, au-dessus du clavier.
   * `aside` : un volet vient de s’ouvrir ; l’échelle ne change jamais, et ce qui est plus grand que la vue reste où il est.
   */
  function revealBox(box: FrameBounds, whole: boolean | 'aside' = false) {
    if (current.current.viewLocked) return false;
    // Plusieurs copies rapides : chacune part de la vue où mène la précédente.
    const view = cameraTarget('command');
    const shown = shownArea(view);
    if (whole === true && (isCompactBoard() || isTouchScreen())) {
      const hidden = box.x < shown.x || box.y < shown.y || box.x + box.w > shown.x + shown.w || box.y + box.h > shown.y + shown.h;
      const camera = hidden ? centeredView(box, Math.max(1, view.zoom)) : undefined;
      if (!camera) return false;
      setCamera(camera, 'command');
      const centered = cameraTarget('command');
      return centered.x !== view.x || centered.y !== view.y || centered.zoom !== view.zoom;
    }
    const seen = (start: number, size: number, from: number, span: number) => whole ? start >= from && start + size <= from + span :
      Math.min(start + size, from + span) - Math.max(start, from) >= Math.min(size / 2, 96 / view.zoom);
    const slide = (start: number, size: number, from: number, span: number) => seen(start, size, from, span) ? 0
      : whole === 'aside' && size > span ? 0 : start < from || size > span ? start - from : Math.max(0, start + size - from - span);
    const [dx, dy] = [slide(box.x, box.w, shown.x, shown.w), slide(box.y, box.h, shown.y, shown.h)];
    if (!dx && !dy) return false;
    setCamera({ ...view, x: view.x - dx * view.zoom, y: view.y - dy * view.zoom }, 'command');
    const reached = cameraTarget('command');
    return reached.x !== view.x || reached.y !== view.y;
  }

  /** Un volet s’ouvre à côté de cet objet : la vue lui fait place. La suite, à appeler quand il se ferme, la remet si personne ne l’a bougée. */
  function makeRoom(box: FrameBounds) {
    measureControls.current?.();
    const before = cameraTarget('command');
    if (!revealBox(box, 'aside')) return undefined;
    const after = cameraTarget('command');
    return () => {
      const now = cameraTarget('command');
      if (!current.current.viewLocked && !interaction.current && now.x === after.x && now.y === after.y && now.zoom === after.zoom) setCamera(before, 'command');
    };
  }

  /** Coin d’un objet ajouté sans viser : à côté de ce qui est là, dans la vue si possible. */
  function beside(corner: Vector, { w, h }: { w: number; h: number }, spacing: number, limit?: FrameBounds, { zones, gathers, line }: { zones?: boolean; gathers?: boolean; line?: boolean } = {}) {
    const { arriving } = current.current;
    const shown = new Set(orderedObjects.current.map(({ id }) => id));
    const place = unaimedPlace(arriving ? [...orderedObjects.current, ...arriving().filter(({ id }) => !shown.has(id))] : orderedObjects.current, { ...corner, w, h }, { view: shownArea(), limit, spacing, zones, gathers, lines: line ? places([{ id: '', type: 'arrow', ...corner, w, h }]) : [], covers: current.current.worldObjects });
    return place.x === corner.x && place.y === corner.y ? corner : place;
  }

  /**
   * Un objet posé dans une vue très éloignée se rapproche jusqu’à être lisible. Sans place libre dans la vue, un objet posé sans viser
   * (`elsewhere`) se trouve plus loin, ou dépasse d’elle : la vue le montre en entier.
   */
  function approachPlaced(target: FrameBounds, elsewhere = false) {
    if (viewport.current.zoom >= farZoom) {
      if (elsewhere && !current.current.viewLocked && !inside(shownArea(), target)) centerObject(target);
      return;
    }
    const camera = centeredView(target, readableZoom);
    if (camera && (camera.zoom > viewport.current.zoom || elsewhere && !inside(shownArea(), target))) setCamera(camera, 'command');
  }

  /** Vue centrée sur un cadre, sans dépasser `limit` ni couper ce qui tient dans la surface libre. */
  function centeredView(target: FrameBounds, limit: number): Viewport | undefined {
    const { width, height } = dimensions.current;
    if (!width || !height) return;
    const frame = dragBox(target, { x: target.x + target.w, y: target.y + target.h });
    const area = freeArea();
    const horizontalSpace = area.framed ? 32 : Math.min(80, width * 0.12);
    const verticalSpace = area.framed ? 32 : Math.min(70, height * 0.12);
    const fitScale = Math.min((area.width - horizontalSpace * 2) / Math.max(1, frame.width), (area.height - verticalSpace * 2) / Math.max(1, frame.height));
    const zoom = clamp(Math.min(fitScale, limit), MIN_FRAME_ZOOM, MAX_ZOOM);
    return {
      x: area.x + area.width / 2 - (frame.x + frame.width / 2) * zoom,
      y: area.y + area.height / 2 - (frame.y + frame.height / 2) * zoom,
      zoom,
    };
  }

  /** `at` : heure de la vue chez la personne suivie ; la caméra rejoue alors son mouvement. */
  function followView(target: BoardView, animate: boolean, at?: number) {
    if (current.current.navigationFrame) return false;
    const { width, height } = dimensions.current;
    const { x, y } = target;
    // Le cadre de la personne suivie tient entier dans cet écran, même s’il n’a pas la même forme.
    const zoom = target.width && target.height
      ? clamp(target.zoom * Math.min(width / target.width, height / target.height), MIN_FRAME_ZOOM, MAX_ZOOM) : target.zoom;
    if (!width || !height || activePointer.current !== null || touchGesture.current.navigating || stickySketchDraft.current?.gesture
      || !Number.isFinite(x) || !Number.isFinite(y)
      || !Number.isFinite(zoom) || zoom < MIN_FRAME_ZOOM || zoom > MAX_ZOOM) return false;
    const camera = cameraTarget('follow');
    const next = { x: width / 2 - x * zoom, y: height / 2 - y * zoom, zoom };
    if (!Number.isFinite(next.x) || !Number.isFinite(next.y)) return false;
    if (animate && at !== undefined && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (pendingSuggestion.current) closeSuggestion();
      const to = limitNavigation(next);
      const motion = cameraMotion.current;
      const track = playFollowed(to, at, viewport.current, motion?.track, !motion);
      const zoom = motion?.to.zoom ?? viewport.current.zoom;
      cameraMotion.current = { start: performance.now(), from: viewport.current, to, kind: 'follow', track, view: target };
      if (zoom !== to.zoom) current.current.onZoomChange?.(to.zoom);
      requestDraw();
    } else if (camera.x !== next.x || camera.y !== next.y || camera.zoom !== next.zoom) {
      setCamera(next, animate ? 'follow' : undefined, true);
    } else if (cameraMotion.current?.kind !== 'follow') stopCameraMotion();
    return true;
  }

  function cameraTarget(kind: CameraMotionKind) {
    return cameraMotion.current?.kind === kind ? cameraMotion.current.to : viewport.current;
  }

  function zoomAt(point: Vector, amount: number, kind: CameraMotionKind) {
    zoomAtScale(point, cameraTarget(kind).zoom * amount, kind);
  }

  /** « + » et « − » gardent la sélection en place : milieu de ce qu’on en voit, ou rien si elle est hors de la vue. */
  function selectionZoomPoint(): Vector | undefined {
    const frame = selectionFrame(current.current.selectedIds.flatMap(id => objectsById.current.get(id) ?? []));
    if (!frame) return;
    const camera = cameraTarget('command');
    const { width, height } = dimensions.current;
    const from = toScreen(frame, camera);
    const to = toScreen({ x: frame.x + frame.width, y: frame.y + frame.height }, camera);
    if (to.x <= 0 || to.y <= 0 || from.x >= width || from.y >= height) return;
    return { x: (Math.max(0, from.x) + Math.min(width, to.x)) / 2, y: (Math.max(0, from.y) + Math.min(height, to.y)) / 2 };
  }

  function zoomAtScale(point: Vector, scale: number, kind: CameraMotionKind) {
    const camera = cameraTarget(kind);
    // Accumulate wheel input at the target scale, with the point the user can see as the anchor.
    const world = toWorld(point, kind === 'wheel' ? viewport.current : camera);
    // Une vue d’ensemble peut descendre plus bas que le zoom à la main : réduire ne doit pas agrandir.
    const zoom = clamp(scale, navigationMinimumZoom(Math.min(camera.zoom, MIN_ZOOM)), MAX_ZOOM);
    if (zoom === camera.zoom) return;
    setCamera({ x: point.x - world.x * zoom, y: point.y - world.y * zoom, zoom }, kind);
  }

  function finishAreaZoom({ start, end, out }: Extract<Interaction, { kind: 'zoom-area' }>) {
    initialViewEstablished.current = true;
    if (distance(start, end) <= contextDragThreshold) {
      zoomAt(start, out ? 1 / 1.2 : 1.2, 'command');
      return;
    }
    const { width, height } = dimensions.current;
    const box = dragBox(start, end);
    const availableWidth = width - 2 * Math.min(40, width * 0.1);
    const availableHeight = height - 2 * Math.min(40, height * 0.1);
    const factor = Math.max(1, Math.min(availableWidth / Math.max(1, box.width), availableHeight / Math.max(1, box.height)));
    const camera = viewport.current;
    const center = toWorld({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, camera);
    const zoom = clamp(camera.zoom * (out ? 1 / factor : factor), navigationMinimumZoom(Math.min(camera.zoom, MIN_ZOOM)), MAX_ZOOM);
    setCamera({ x: width / 2 - center.x * zoom, y: height / 2 - center.y * zoom, zoom }, 'command');
  }

  function stopCameraMotion() {
    if (!cameraMotion.current) return;
    cameraMotion.current = null;
    current.current.onZoomChange?.(viewport.current.zoom);
  }

  function manualNavigation() {
    if (current.current.viewLocked) return;
    if (cameraMotion.current?.kind === 'follow') {
      stopCameraMotion();
      requestDraw();
    }
    current.current.onManualNavigate?.();
  }

  useEffect(() => {
    const previous = previousObjects.current;
    const next = props.objects;
    const indices = positionChangeIndices(props.positionChanges, previous, next);
    const orderChanged = indices === undefined && (next.length !== previous.length
      || next.some((object, index) => !sameObjectOrder(previous[index], object)));
    const { width, height } = dimensions.current;
    let needsDraw = orderChanged || !width || !height || !initialViewEstablished.current
      || !!interaction.current || !!editing.current || !!cameraMotion.current || !!focusedFrame.current
      || anchoredLines.current > 0 || mindMapBranches.current.length > 0;
    const view = needsDraw ? null : sceneView(viewport.current, width, height);
    let captureDamage = !!view && !!lastOverviewPaint.current && stableOverview(viewport.current) && sceneDirty.current !== 'full';
    let tileDamage: Box | null = null;
    let mindMapChanged = orderChanged;
    let laneTopologyChanged = orderChanged;
    if (orderChanged) {
      overview.current = undefined;
      const ordered = orderObjects(next);
      orderedObjects.current = ordered;
      orderedIndices.current.clear();
      objectsById.current.clear();
      objectGroups.current.clear();
      mirrorsBySource.current.clear();
      anchoredLines.current = 0;
      ordered.forEach((object, index) => {
        orderedIndices.current.set(object.id, index);
        objectsById.current.set(object.id, object);
        addGroupMember(object);
        if (isCardMirror(object)) changeMirrorIndex(object.cardMirrorOf, object.id, true);
        if (hasAnchors(object)) anchoredLines.current++;
      });
    } else {
      const count = indices?.length ?? next.length;
      for (let step = 0; step < count; step += 1) {
        const index = indices?.[step] ?? step;
        const object = next[index];
        const before = previous[index];
        if (object === before) continue;
        let selectionNeedsDraw = (captureDamage || (!!view && !needsDraw)) && props.selectedIds.includes(object.id);
        if (selectionNeedsDraw && captureDamage) {
          if (view && indices && props.selectedIds.length === 1 && lastOverviewPaint.current?.selectedIds === props.selectedIds
            && (object.type === 'sticky' || object.type === 'rect' || object.type === 'ellipse')
            && !object.groupId && !object.frameParentId && !object.linkUrl && !props.linkedCopyIds?.has(object.id)) {
            const { zoom } = viewport.current;
            // The selection is painted in screen space and can extend beyond the object's tile.
            const oldOutline = selectionDamageBox(before, zoom, props.canEdit && canResizeSelection(before, props.notePermissions));
            const newOutline = selectionDamageBox(object, zoom, props.canEdit && canResizeSelection(object, props.notePermissions));
            const oldVisible = intersects(oldOutline, view);
            const newVisible = intersects(newOutline, view);
            if (oldVisible) tileDamage = unionBoxes(tileDamage, oldOutline);
            if (newVisible) tileDamage = unionBoxes(tileDamage, newOutline);
            selectionNeedsDraw = oldVisible || newVisible;
          } else captureDamage = false;
        }
        if (view && !needsDraw && (selectionNeedsDraw || !offscreenShape(before, view) || !offscreenShape(object, view))) needsDraw = true;
        if (object.type === 'card') {
          const previousSourceId = isCardMirror(before) ? before.cardMirrorOf : undefined;
          const sourceId = isCardMirror(object) ? object.cardMirrorOf : undefined;
          if (previousSourceId !== sourceId) {
            if (previousSourceId !== undefined) changeMirrorIndex(previousSourceId, object.id, false);
            if (sourceId !== undefined) changeMirrorIndex(sourceId, object.id, true);
          }
          const mirrors = mirrorsBySource.current.get(object.id);
          if (view && !needsDraw && mirrors && cardMirrorContentChanged(before, object)) {
            for (const id of mirrors) {
              const mirror = objectsById.current.get(id);
              if (mirror && intersects(bounds(mirror), view)) { needsDraw = true; break; }
            }
          }
        }
        if (before.mindMapParentId !== object.mindMapParentId || before.mindMapBranchLabel !== object.mindMapBranchLabel
          || before.mindMapBranchStyle !== object.mindMapBranchStyle) mindMapChanged = true;
        if (!laneTopologyChanged && connectionLanePair(before) !== connectionLanePair(object)) laneTopologyChanged = true;
        if (before.fromId !== object.fromId || before.toId !== object.toId) {
          anchoredLines.current += Number(hasAnchors(object)) - Number(hasAnchors(before));
        }
        if (before.groupId !== object.groupId || before.locked !== object.locked) {
          removeGroupMember(before);
          addGroupMember(object);
        }
        if (overview.current) {
          if (!canTile(object)) {
            overview.current = null;
            captureDamage = false;
            needsDraw = true;
          } else if (object.x !== before.x || object.y !== before.y || object.w !== before.w || object.h !== before.h
            || !samePaint(before, object)) {
            const beforeDamage = updateOverview(overview.current, before, false, captureDamage);
            const afterDamage = updateOverview(overview.current, object, true, captureDamage);
            if (view && beforeDamage && intersects(beforeDamage, view)) tileDamage = unionBoxes(tileDamage, beforeDamage);
            if (view && afterDamage && intersects(afterDamage, view)) tileDamage = unionBoxes(tileDamage, afterDamage);
          }
        } else if (overview.current === null && !canTile(before) && canTile(object)) {
          overview.current = undefined;
          needsDraw = true;
        }
        objectsById.current.set(object.id, object);
        const position = orderedIndices.current.get(object.id);
        if (position !== undefined) orderedObjects.current[position] = object;
      }
    }
    if (laneTopologyChanged) {
      invalidateConnectionLanes(objectsById.current);
      captureDamage = false;
      needsDraw = true;
    }
    invalidateObstacles(objectsById.current);
    if (mindMapChanged) {
      mindMapBranches.current = deriveMindMapBranches(next);
      captureDamage = false;
      needsDraw = true;
    }
    previousObjects.current = next;
    // Pointeur immobile, la grille visée peut changer sous le post-it tenu.
    const held = interaction.current;
    if (held?.kind === 'move' && held.gridDrag?.preview) updateGridMovePreview(held, held.keepParent ?? false);
    const activeEdit = editing.current;
    if (activeEdit && !activeEdit.connectorLabel && (lineObject(activeEdit.object) || activeEdit.object.type === 'card')
      && !hasEditableTextTarget(activeEdit.object)) {
      if (props.canEdit && !props.placePrivateNote) closeUnsaved(activeEdit, objectsById.current.has(activeEdit.object.id) ? 'unable' : 'object');
      else {
        keepDraft(activeEdit);
        stopEditing(false);
      }
    }
    // Objet supprimé ou verrouillé par quelqu’un pendant la frappe : rien ne pourra plus s’enregistrer, le texte revient tout de suite.
    if (!editing.current) editedPresent.current = undefined;
    else if (!editing.current.connectorLabel) {
      const { object: { id } } = editing.current;
      const present = objectsById.current.get(id);
      if (present && !present.locked) editedPresent.current = id;
      else if ((editedPresent.current === id || previous.some(object => object.id === id && !object.locked)) && props.canEdit && !props.placePrivateNote && !stickyContinuation.current) {
        editedPresent.current = undefined;
        closeUnsaved(editing.current, present ? 'unable' : 'object');
      }
    }
    if (props.objects.length && !initialViewEstablished.current && dimensions.current.width) {
      initialViewEstablished.current = true;
      const command = current.current.cameraCommand;
      const hasCameraTarget = command?.action === 'follow' || command?.action === 'start'
        ? command.view : command?.bounds && (command.action === 'center' || command.action === 'focus');
      const editingNewSticky = props.nodeToEdit && objectsById.current.get(props.nodeToEdit)?.type === 'sticky';
      // Le premier objet d’une autre personne, déjà en vue, ne bouge pas la vue sous la souris.
      const first = enclosingObjectBounds(orderedObjects.current, objectsById.current);
      const seen = wasKnownEmpty.current && first && inside(shownArea(), { x: first.x, y: first.y, w: first.width, h: first.height });
      if (!hasCameraTarget && !editingNewSticky && !seen) fit();
    }
    const alreadyPartial = sceneDirty.current !== null && sceneDirty.current !== 'full';
    if (captureDamage && tileDamage && (needsDraw || alreadyPartial)) requestOverviewDraw(tileDamage);
    else if (needsDraw) requestDraw();
    cancelChangedSelectionGesture();
    // Sous une souris immobile, une poignée peut arriver ou partir avec la nouvelle taille.
    if (hoverResize.current && surface.current) refreshResizeCursor(surface.current);
  }, [props.objects]);

  useLayoutEffect(() => {
    if (editing.current && props.linkedCopyIds?.has(editing.current.object.id)) stopEditing(false);
    const previous = previousCopyContent.current;
    const next = props.syncedCopies;
    previousCopyContent.current = next;
    if (inspectKey.current !== null && previous !== next) hideObjectPreview();
    if (overview.current) {
      for (const id of new Set([...(previous?.keys() ?? []), ...(next?.keys() ?? [])])) {
        if (previous?.get(id) === next?.get(id)) continue;
        const placed = objectsById.current.get(id);
        if (placed) updateOverview(overview.current, placed, true);
      }
    }
    requestDraw();
  }, [props.syncedCopies, props.linkedCopyIds]);

  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const previous = dimensions.current;
      if (previous.width === width && previous.height === height && previous.ratio === ratio) return;
      // Selecting an object can open its properties while the pointer is still
      // down. Keep the world under that pointer stable so the panel resize
      // cannot be interpreted as a drag on the eventual pointer-up.
      const activeMove = activePointer.current !== null && interaction.current?.kind === 'move';
      const keepHorizontalOrigin = height === previous.height && activeMove;
      // Le clavier d’un téléphone peut rétrécir la page : ce que l’on écrit reste où il est, au lieu de monter sous la barre du haut.
      const keyboardMoves = width === previous.width && isTouchScreen() && (height < previous.height ? Boolean(editing.current) : aboveKeyboard.current !== undefined);
      if (!keyboardMoves || height >= (aboveKeyboard.current ?? Infinity)) aboveKeyboard.current = undefined;
      else aboveKeyboard.current ??= previous.height;
      const middle = keyboardMoves ? 0 : (height - previous.height) / 2;
      // Appareil tourné, et non clavier ouvert : la vue change de forme, l’éditeur doit y rester.
      if (!keyboardMoves && editing.current && previous.width && (isCompactBoard() || isTouchScreen())) requestAnimationFrame(() => turned.current.keepShown());
      if (pendingSuggestion.current) closeSuggestion();
      dimensions.current = { width, height, ratio };
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      if (cursorSurface.current) {
        cursorWindow.current = null;
        cursorSurface.current.hidden = true;
        cursorSurface.current.width = cursorSurface.current.height = 0;
      }
      if (heldFit.current && width && height && activePointer.current === null && !touchGesture.current.navigating) {
        const [held, view] = [heldFit.current, cameraTarget('command')];
        if (Math.abs(view.x - held.x) < .01 && Math.abs(view.y - held.y) < .01 && Math.abs(view.zoom / held.zoom - 1) < 1e-6) {
          fit();
          heldFit.current = viewport.current;
          return;
        }
        heldFit.current = null;
      }
      if (current.current.navigationFrame || activeBoardBounds()) {
        if (!width || !height) return;
        const { x: heldX, y: heldY } = viewport.current;
        if (previous.width && previous.height) setCamera({
          ...viewport.current, x: viewport.current.x + (keepHorizontalOrigin ? 0 : (width - previous.width) / 2),
          y: viewport.current.y + middle,
        }, undefined, true);
        else fit();
        // Les bords du tableau ont pu retenir la vue : elle glisse d’autant qu’elle a vraiment bougé.
        turned.current.shift({ x: viewport.current.x - heldX, y: viewport.current.y - heldY });
        resetCameraGesture(canvas);
        return;
      }
      if (focusedFrame.current) {
        focusFrame(focusedFrame.current, false);
        return;
      }
      const cameraCommand = current.current.cameraCommand;
      if (!keepHorizontalOrigin && cameraCommand?.action === 'center' && cameraCommand.bounds
        && (!previous.width || !previous.height || cameraMotion.current?.kind === 'command')) {
        centerObject(cameraCommand.bounds, cameraCommand.animate !== false);
        return;
      }
      if (previous.width && previous.height) {
        const x = keepHorizontalOrigin ? 0 : (width - previous.width) / 2;
        const y = middle;
        const motion = cameraMotion.current;
        if (motion?.kind === 'follow' && !motion.track && width && height) {
          const shift = (camera: Viewport) => ({ ...camera, x: camera.x + x, y: camera.y + y });
          motion.from = shift(motion.from);
          motion.to = shift(motion.to);
        } else if (x || y || !keyboardMoves) stopCameraMotion();
        viewport.current.x += x;
        viewport.current.y += y;
        turned.current.shift({ x, y });
        // La personne suivie s’est peut-être arrêtée : sa dernière vue reste à rejoindre, à la nouvelle taille.
        if (motion?.track && motion.view) followView(motion.view, true);
      } else {
        initialViewEstablished.current = orderedObjects.current.length > 0;
        if ((cameraCommand?.action !== 'follow' && cameraCommand?.action !== 'start') || !cameraCommand.view || !followView(cameraCommand.view, false)) fit();
      }
      if (touchGesture.current.navigating) rebaseTouchGesture(canvas);
      requestDraw();
    };
    let gesture: WheelGesture | undefined;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      gesture = wheelGesture(event, gesture, window.devicePixelRatio);
      noteWheelDevice(gesture.device);
      if (activePointer.current !== null || stickySketchDraft.current?.gesture || touchGesture.current.navigating
        || (!event.deltaX && !event.deltaY)) return;
      manualNavigation();
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? dimensions.current.height : 1;
      const modifiedZoom = event.ctrlKey || event.metaKey || event.altKey;
      const { wheelMode } = current.current;
      const mouseWheelZoom = (wheelMode === 'auto' ? gesture.device : wheelMode) === 'mouse' && !event.shiftKey && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
      if (modifiedZoom || mouseWheelZoom) {
        if (!event.deltaY) return;
        const bounds = canvas.getBoundingClientRect();
        const factor = modifiedZoom && isPinch(event, window.devicePixelRatio) ? Math.exp(-event.deltaY * 0.009)
          : wheelNotchZoom ** clamp(wheelNotches(event), -2, 2);
        zoomAt({ x: event.clientX - bounds.left, y: event.clientY - bounds.top }, factor, 'wheel');
      } else {
        const camera = cameraTarget('wheel');
        const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * multiplier;
        const dy = (!event.shiftKey || event.deltaX ? event.deltaY : 0) * multiplier;
        if (dx || dy) setCamera({ ...camera, x: camera.x - dx, y: camera.y - dy }, 'wheel');
      }
    };
    const observer = new ResizeObserver(() => {
      const before = dimensions.current;
      resize();
      if (editing.current && aboveKeyboard.current !== undefined && dimensions.current.height < before.height) {
        measureControls.current?.();
        const { id, x, y, w, h } = editing.current.object;
        const seen = cameraTarget('command');
        if (revealBox({ x, y, w, h }, true)) closeUp.moved(id, seen);
      }
      // Un changement de taille efface le canevas. Le redessiner à l’image suivante en afficherait une vide.
      if (dimensions.current === before || !pendingFrame.current) return;
      // Avec ses mesures d’avant, la barre de l’objet semblerait trop large : elle serait masquée et perdrait le focus.
      measureControls.current?.();
      cancelAnimationFrame(pendingFrame.current);
      render(performance.now());
    });
    observer.observe(canvas);
    canvas.addEventListener('wheel', wheel, { passive: false });
    const stopForwarding = forwardWheel(canvas);
    const cancelConnector = () => endConnectorKey(canvas);
    const onWindowBlur = () => {
      cancelConnector();
      clearAreaZoom(canvas);
      clearObjectPreview();
      cancelNoteDrag(canvas);
      cancelShapeRotation(canvas);
      resetStickySketchGesture(canvas);
    };
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', cancelConnector);
    resize();
    return () => {
      observer.disconnect();
      canvas.removeEventListener('wheel', wheel);
      stopForwarding();
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', cancelConnector);
      cancelConnector();
      cancelAnimationFrame(pendingFrame.current);
      pendingFrame.current = 0;
      movingImages.current?.dispose();
      movingImages.current = undefined;
    };
  }, []);

  useEffect(() => {
    requestDraw();
  }, [props.selectedIds, props.gridStyle, props.background, props.showMinimap, props.canEdit, props.shape,
    props.richTextFormats, props.tableWords, props.textBackgrounds, props.tagColors, props.filesVersion, props.noteEditorLabels, props.stickyReactionCounts, stickyReactionActionAvailable, stickyReactionNamesAvailable, props.reportStickyReactionViewport, props.tool,
    props.prototypeLink, props.notePlacement, props.gridAreaPreview, props.shapeRotationDrag?.objectId, props.connectionPoints,
    props.lineEndDrag, stickyResizeAvailable, textResizeAvailable, props.textResizeBusy, held]);

  useEffect(() => surface.current ? watchPinch(surface.current) : undefined, []);

  useLayoutEffect(() => {
    requestDraw();
  }, [props.searchMatchIds]);

  useLayoutEffect(() => {
    // Le fond change l’encre d’un texte posé dessus ; une étiquette a sa couleur.
    for (const tile of overview.current?.values() ?? []) tile.dirty = true;
  }, [props.background, props.textBackgrounds, props.tagColors]);

  const previousWords = useRef(props.tableWords);
  useLayoutEffect(() => {
    const previous = previousWords.current, words = props.tableWords;
    previousWords.current = words;
    if (previous === words) return;
    for (const id of new Set([...previous?.keys() ?? [], ...words?.keys() ?? []])) {
      const placed = objectsById.current.get(id);
      if (placed && overview.current) updateOverview(overview.current, placed, true);
    }
    const formats = new Map([...words ?? []].flatMap(([id, cells]) => [...cells].map(([place, format]) => [`${id}:${place}`, format] as const)));
    if (formats.size) void preloadRichCanvasFonts(formats);
  }, [props.tableWords]);

  const previousFormats = useRef(props.richTextFormats);
  useLayoutEffect(() => {
    const previous = previousFormats.current;
    previousFormats.current = props.richTextFormats;
    if (!overview.current || previous === props.richTextFormats) return;
    for (const id of new Set([...previous?.keys() ?? [], ...props.richTextFormats?.keys() ?? []])) {
      const placed = objectsById.current.get(id);
      if (placed && previous?.get(id) !== props.richTextFormats?.get(id)) updateOverview(overview.current, placed, true);
    }
  }, [props.richTextFormats]);

  useEffect(() => {
    if (!document.fonts) return;
    const repaint = () => {
      forgetMeasures();
      for (const tile of overview.current?.values() ?? []) tile.dirty = true;
      if (current.current.richTextFormats?.size || current.current.tableWords?.size || editing.current?.rich?.format) clearRichCanvasLayouts();
      requestDraw();
    };
    document.fonts.addEventListener('loadingdone', repaint);
    return () => document.fonts.removeEventListener('loadingdone', repaint);
  }, []);

  useEffect(() => {
    if (props.richTextFormats?.size) void preloadRichCanvasFonts(props.richTextFormats);
  }, [props.richTextFormats]);

  useEffect(() => {
    const fonts = tableFontFormats(props.objects);
    if (fonts.size) void preloadRichCanvasFonts(fonts);
  }, [props.objects]);

  useEffect(() => {
    if (!props.syncedCopies?.size) return;
    const formats = new Map<string, BoardLabelTextFormat>();
    for (const [id, copy] of props.syncedCopies) {
      if (copy.type === 'frame') {
        for (const { index, format } of copy.framePreview.textFormats ?? []) formats.set(`${id}:${index}`, format);
        for (const { index, cells } of copy.framePreview.tableTextFormats ?? []) {
          for (const { row, column, format } of cells) formats.set(`${id}:${index}:${row}:${column}`, format);
        }
      } else {
        if (copy.textFormat) formats.set(id, copy.textFormat);
        for (const { row, column, format } of copy.tableTextFormats ?? []) formats.set(`${id}:${row}:${column}`, format);
      }
    }
    if (!formats.size) return;
    let active = true;
    void preloadRichCanvasFonts(formats).then(() => {
      if (!active) return;
      clearRichCanvasLayouts();
      requestDraw();
    });
    return () => {
      active = false;
      clearRichCanvasLayouts();
    };
  }, [props.syncedCopies]);

  useEffect(() => {
    if (edit?.rich?.format) void preloadRichCanvasFonts(new Map([[edit.object.id, edit.rich.format]]));
  }, [edit?.object.id, edit?.rich?.format]);

  // Avant tout autre effet : une touche de plus dans ce champ serait promise à tous.
  const privateRoundOpen = Boolean(props.placePrivateNote);
  const wasPrivate = useRef(privateRoundOpen);
  useLayoutEffect(() => {
    if (wasPrivate.current && !privateRoundOpen && interaction.current?.kind === 'create') interaction.current.begunPrivate = true;
    wasPrivate.current = privateRoundOpen;
  }, [privateRoundOpen]);
  useLayoutEffect(() => {
    const active = editing.current;
    if (!privateRoundOpen || !active || !props.canEdit || !props.carryPrivateWriting?.(active.object, fieldText(active.object), active.value)) return;
    clearRichComposition();
    stopEditing(false);
  }, [privateRoundOpen]);

  useLayoutEffect(() => {
    const active = editing.current?.rich;
    const draft = editing.current;
    if (active && draft?.object.type === 'text' && freeTextAvailable === false && noteScope === active.session.scope) {
      if (!active.saving && !richDraftChanged(draft, active)) stopEditing(false);
      else if (!active.conflicted) {
        clearRichComposition();
        updateRichEdit({ saving: false, composing: false, conflicted: true,
          error: t('La contribution au texte libre est indisponible. Vous pouvez copier votre brouillon avant de le fermer.') });
      }
      return;
    }
    if (!active || !draft || props.richTextScope === active.session.scope) return;
    // Le mode privé suspend la mise en forme, pas la frappe : un texte simple continue dans le même champ, un texte mis en forme reste à copier.
    if (!props.placePrivateNote || !props.canEdit || active.saving) {
      if (active.saving) interruptedSaves.current.add(active.session);
      else keepDraft(draft);
      stopEditing(false);
    } else if (!active.format && !active.session.expectedFormat && !props.richTextFormats?.has(draft.object.id)) updateEdit({ ...draft, rich: undefined });
    else if (!richDraftChanged(draft, active)) stopEditing(false);
    else if (!active.conflicted) {
      clearRichComposition();
      updateRichEdit({ composing: false, conflicted: true });
      props.onInteractionError?.(t('Le mode privé suspend la mise en forme. Copiez votre brouillon avant de le fermer.'));
    }
  }, [props.richTextScope, freeTextAvailable, noteScope]);

  useLayoutEffect(() => {
    const active = editing.current;
    if (!active?.connectorLabel || props.canEdit
      && sameConnectorStyleTarget(active.connectorLabel.target, connectorLabel?.target(active.object.id))) return;
    const hadFocus = surface.current?.ownerDocument.activeElement === editor.current;
    stopEditing(true);
    if (hadFocus) surface.current?.focus({ preventScroll: true });
  }, [connectorLabel, props.canEdit, props.objects]);

  useLayoutEffect(() => () => {
    const active = editing.current;
    if (!active || active.value === (active.object.text ?? '')) return;
    if (active.connectorLabel) active.connectorLabel.preserve(active.value);
    else current.current.onDraftKept?.(active.value);
  }, []);

  // Une pastille naît cachée : la placer avant de peindre, sans attendre l’image suivante.
  useLayoutEffect(() => { positionVoteMarks(viewport.current); }, [props.voteMarks]);
  useLayoutEffect(() => {
    requestDraw(false);
  }, [props.voteMarks, props.objectLinks]);

  useLayoutEffect(() => {
    if (surface.current) surface.current.style.cursor = toolCursor(current.current);
  }, [Boolean(props.voting)]);

  // À la fin d’une saisie, le canevas se met à jour avant la page : un bouton peut encore s’ajouter à la barre déjà mesurée.
  // ResizeObserver ne le verrait qu’après le dessin, et la barre passerait une image à côté de sa place.
  useLayoutEffect(() => { selectionToolbarChanged.current = true; }, [props.selectionToolbar]);

  useLayoutEffect(() => {
    const toolbar = selectionToolbar.current;
    const canvas = surface.current;
    const topControls = props.selectionToolbarTopBoundary?.current;
    const rightControls = props.selectionToolbarRightBoundary?.current;
    const bottomControls = props.selectionToolbarBottomBoundary?.current;
    const sideControls = props.selectionToolbarSideBoundary?.current;
    const controls = [topControls, rightControls, bottomControls, sideControls];
    if ((!toolbar && !hasCommentPins && !richToolbar.current && !controls.some(Boolean)) || !canvas) return;
    // A wider toolbar at the old coordinates can steal the second click before the next canvas paint.
    // Commencer ou finir une saisie garde la sélection : la barre reste alors visible, sans disparaître le temps d’une image.
    if (positionedSelection.current !== selectionToolbarKey) toolbar?.removeAttribute('data-positioned');
    positionedSelection.current = selectionToolbarKey;
    const measure = () => {
      const canvasBounds = canvas.getBoundingClientRect();
      const topBounds = props.selectionToolbarTopBoundary?.current?.getBoundingClientRect();
      const rightBounds = props.selectionToolbarRightBoundary?.current?.getBoundingClientRect();
      const bottomBounds = props.selectionToolbarBottomBoundary?.current?.getBoundingClientRect();
      const sideBounds = props.selectionToolbarSideBoundary?.current?.getBoundingClientRect();
      const topInset = topBounds?.height ? Math.max(0, topBounds.bottom - canvasBounds.top) : 0;
      const bottomInset = bottomBounds?.height ? Math.max(0, canvasBounds.bottom - bottomBounds.top) : 0;
      const leftInset = sideBounds?.width && sideBounds.height ? Math.max(0, Math.ceil(sideBounds.right - canvasBounds.left)) : 0;
      const rightInset = rightBounds?.width && rightBounds.height ? Math.max(0, Math.ceil(canvasBounds.right - rightBounds.left)) : 0;
      Object.assign(selectionToolbarSize.current, { topInset, bottomInset, leftInset, rightInset });
      if (toolbar) {
        const sideSpace = `${leftInset + rightInset}px`;
        if (toolbar.style.getPropertyValue('--selection-toolbar-side-inset') !== sideSpace) {
          toolbar.style.setProperty('--selection-toolbar-side-inset', sideSpace);
        }
        // Les panneaux de la barre d’objet restent dans la zone libre du tableau.
        for (const [side, inset] of [['top', topInset], ['right', rightInset], ['bottom', bottomInset], ['left', leftInset]] as const) {
          const name = `--object-bar-inset-${side}`;
          if (toolbar.style.getPropertyValue(name) !== `${inset}px`) toolbar.style.setProperty(name, `${inset}px`);
        }
        const { offsetWidth: width, offsetHeight: height } = toolbar;
        selectionToolbarSize.current = { width, height, topInset, bottomInset, leftInset, rightInset };
        selectionToolbarChanged.current = false;
      }
      if (hasCommentPins) {
        // Sous la barre du bas se rangent les outils d’un petit écran.
        commentPinObstacles.current = [topBounds, rightBounds, bottomBounds, sideBounds].flatMap(box => box?.width && box.height
          ? [{ x: box.left - canvasBounds.left, y: box.top - canvasBounds.top, width: box.width, height: box === bottomBounds ? bottomInset : box.height }]
          : []);
        commentPinsNeedPosition.current = true;
      }
      requestDraw(Boolean(toolbar));
    };
    measureControls.current = measure;
    const observer = new ResizeObserver(measure);
    if (toolbar) observer.observe(toolbar);
    observer.observe(canvas);
    for (const control of controls) if (control) observer.observe(control);
    measure();
    return () => {
      observer.disconnect();
      measureControls.current = undefined;
    };
  }, [selectionToolbarKey, hasCommentPins, edit?.rich?.session, props.selectionToolbarTopBoundary, props.selectionToolbarRightBoundary, props.selectionToolbarBottomBoundary, props.selectionToolbarSideBoundary, props.selectionToolbarBars]);

  useEffect(() => {
    if (interaction.current?.kind === 'erase' && (props.tool !== 'eraser' || !props.canEdit)) {
      interaction.current = null;
      requestDraw();
    }
    if (!props.canEdit && !props.writingReturns && editing.current && !editing.current.rich) {
      const kept = Boolean(props.notePermissions || props.onDraftKept);
      if (!kept) keepDraft(editing.current);
      stopEditing(kept);
    } else if (editing.current && !editing.current.rich && heldByCut(editing.current)) notifyRichDraftDirty(true);
  }, [props.tool, props.canEdit, props.writingReturns]);
  // La personne a quitté le champ pendant que l’écriture était fermée : son texte s’enregistre maintenant.
  // Droit retiré, ou manche privée qui suspend un visiteur : l’objet que l’on traçait ne se posera pas, et cela se dit.
  useLayoutEffect(() => {
    if (!props.writingEnded || interaction.current?.kind !== 'create') return;
    if (surface.current) resetCameraGesture(surface.current);
    requestDraw();
    current.current.onInteractionError?.(t('Votre tracé n’a pas été gardé : vous ne pouvez plus écrire sur ce tableau pour le moment.'));
  }, [props.writingEnded]);

  useEffect(() => {
    if (props.canEdit && editing.current && !keepsEditorOpen(editor.current?.ownerDocument.activeElement ?? null)) stopEditing(true);
  }, [props.canEdit]);

  useLayoutEffect(() => {
    const action = interaction.current;
    if (action?.kind !== 'prototype-link' || (props.canEdit && props.prototypeLink === action.link)) return;
    if (surface.current) resetCameraGesture(surface.current);
    requestDraw();
  }, [props.canEdit, props.prototypeLink]);

  useLayoutEffect(() => {
    const action = interaction.current;
    if (action?.kind !== 'move' || !action.notePlacement || props.notePlacement === action.notePlacement) return;
    // Une écriture de la personne vient d’être confirmée : l’objet, à la même place, reste sous le doigt.
    if (props.notePlacement?.id === action.notePlacement.id && sameDropGeometry(props.notePlacement, action.notePlacement)) {
      action.notePlacement = props.notePlacement;
      return;
    }
    if (surface.current) resetCameraGesture(surface.current);
    requestDraw();
  }, [props.notePlacement]);

  useLayoutEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const active = interaction.current;
    const obsoleteResize = active?.kind === 'resize' && active.note
      && (!props.canEdit || props.tool !== 'select' || !sameNoteResizeTarget(active.note, noteResizeTarget));
    const obsoleteTextResize = active?.kind === 'resize' && active.textRevision !== undefined && !textResizeCurrent(active.object);
    const obsoleteStickyCreation = active?.kind === 'create' && active.type === 'sticky'
      && (!props.canEdit || props.tool !== 'sticky' || active.stickyEpoch !== stickyEpoch || active.stickyGeometry?.shape && !roundNotes);
    const obsoleteShape = active?.kind === 'create' && active.shapeEpoch && active.shapeEpoch !== basicShapesEpoch
      || active?.kind === 'move' && active.observations && [...active.observations.values()].some(observed =>
        observed.objectType && observed.connectionEpoch !== basicShapesEpoch);
    const obsoleteConnector = active?.kind === 'create' && active.connector
      && (!props.canEdit || props.tool !== 'connector' || !connectorGestureCurrent(active.connector));
    const obsoletePen = active?.kind === 'create' && active.penEpoch && active.penEpoch !== penEpoch;
    const obsoleteToolbarMove = active?.kind === 'move' && active.toolbar && !toolbarMoveCurrent(active.toolbar.source);
    if (obsoleteResize || obsoleteTextResize || obsoleteStickyCreation || obsoleteShape || obsoleteConnector || obsoletePen || obsoleteToolbarMove) {
      resetCameraGesture(canvas);
      if (obsoleteTextResize && props.canEdit) props.onInteractionError?.(t('Le texte a changé. Reprenez le redimensionnement.'));
      requestDraw();
    }
    cancelChangedSelectionGesture();
    refreshResizeCursor(canvas);
  }, [props.canEdit, props.tool, props.prototypeLink, props.notePlacement, props.selectedIds, props.objects, props.stickyResizeRevision, props.textResizeRevision, props.textResizeBusy, props.linkedCopyIds, props.shapeRotationDrag?.objectId,
    props.selectionToolbarMove?.object,
    props.lineEndDrag,
    noteResizeTarget?.id, noteResizeTarget?.scope, noteResizeTarget?.generation, noteResizeTarget?.objectType,
    noteResizeTarget?.connectionEpoch, stickyEpoch, roundNotes, basicShapesEpoch, penEpoch, connectorEpoch, props.notePermissions?.connector]);

  useLayoutEffect(() => {
    if (current.current.notePermissions) requestDraw();
  }, [noteResizeTarget?.id, noteResizeTarget?.scope, noteResizeTarget?.generation, noteResizeTarget?.objectType, noteResizeTarget?.connectionEpoch]);

  useEffect(() => {
    requestDraw(false);
  }, [props.peers, props.showCursors]);

  useEffect(() => {
    const overlay = props.typing?.overlay;
    if (!overlay) return;
    const repaint = () => requestDraw();
    overlay.repaint = repaint;
    repaint();
    return () => {
      if (overlay.repaint === repaint) overlay.repaint = undefined;
    };
  }, [props.typing]);

  useEffect(() => {
    const overlay = props.motions?.overlay;
    if (!overlay) return;
    const repaint = () => requestDraw();
    overlay.repaint = repaint;
    repaint();
    return () => {
      if (overlay.repaint === repaint) overlay.repaint = undefined;
      props.motions?.finish();
    };
  }, [props.motions]);

  useEffect(() => {
    if (props.typing?.overlay.byObject.size) requestDraw();
  }, [props.showCursors]);

  useEffect(() => {
    const overlay = props.cursorOverlay;
    if (!overlay) return;
    const repaint = () => requestDraw(false);
    overlay.repaint = repaint;
    repaint();
    return () => {
      if (overlay.repaint === repaint) overlay.repaint = undefined;
    };
  }, [props.cursorOverlay]);

  useEffect(() => {
    const overlay = props.followedOverlay;
    if (!overlay) return;
    const show = (view: BoardView, at: number | undefined) => {
      if (at === undefined || !followView(view, true, at)) return false;
      heldFit.current = null;
      focusedFrame.current = null;
      return true;
    };
    overlay.show = show;
    return () => { if (overlay.show === show) overlay.show = undefined; };
  }, [props.followedOverlay]);

  useEffect(() => {
    const overlay = props.laserOverlay;
    if (!overlay) return;
    overlay.repaint = () => requestDraw(false);
    return () => { overlay.repaint = undefined; };
  }, [props.laserOverlay]);

  useEffect(() => {
    if (props.tool === 'laser' && props.canLaser) return;
    if (interaction.current?.kind === 'laser') interaction.current = null;
    if (usedLaser.current) clearLocalLaser();
  }, [props.tool, props.canLaser]);

  useLayoutEffect(() => {
    const canvas = surface.current;
    if (!canvas || !props.onTemporaryLaser) return;
    const cancel = () => endLaserKey(canvas);
    const keyDown = (event: KeyboardEvent) => {
      const { keyboardLaser, canLaser, prototypeLink, notePlacement, stickySketchMode } = current.current;
      const h = event.key.toLowerCase() === 'h' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        && !event.isComposing && !event.getModifierState('AltGraph');
      if (laserKey.current && !h) {
        cancel();
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      if (!h || event.defaultPrevented || !keyboardLaser || !canLaser) return;
      const target = event.target;
      // Un bouton qui garde le focus après son clic n’écrit rien : la touche reste au laser, sauf dans une fenêtre ou un menu.
      const onButton = keyboardLaser === 'board' && target instanceof HTMLElement && target.matches('button, .side-panel')
        && !target.closest('dialog, [role="dialog"], [role="menu"], .board-popover');
      if (target !== canvas && target !== document.body && !onButton && !(target instanceof HTMLElement
        && target.closest('.canvas-area') === canvas.closest('.canvas-area')
        && target.matches(keyboardLaser === 'presentation' ? '.presentation, .presentation__controls > button' : '.board-toolbar button[aria-pressed]'))) return;
      event.preventDefault();
      if (event.repeat || laserKey.current || activePointer.current !== null || touchGesture.current.navigating || editing.current
        || prototypeLink || notePlacement || stickySketchMode || space.current || zoomKey.current || inspectKey.current !== null) return;
      laserKey.current = { code: event.code, timer: window.setTimeout(() => activateLaserKey(canvas), laserHoldDelay) };
    };
    const keyUp = (event: KeyboardEvent) => {
      const held = laserKey.current;
      if (!held || (event.code !== held.code && event.key.toLowerCase() !== 'h')) return;
      const tap = held.timer !== undefined;
      cancel();
      if (tap && current.current.keyboardLaser === 'board') current.current.onToolChange('hand');
    };
    // Handle Escape before the presentation's navigation shortcuts.
    const controller = new AbortController();
    const { signal } = controller;
    window.addEventListener('keydown', keyDown, { capture: true, signal });
    window.addEventListener('keyup', keyUp, { capture: true, signal });
    window.addEventListener('blur', cancel, { signal });
    window.addEventListener('focusin', cancel, { signal });
    window.addEventListener('focusout', cancel, { signal });
    document.addEventListener('visibilitychange', cancel, { signal });
    return () => {
      controller.abort();
      cancel();
    };
  }, [props.onTemporaryLaser]);

  // H peut déjà être enfoncé quand le connecteur temporaire rend l’outil choisi.
  useLayoutEffect(() => {
    if (surface.current) endLaserKey(surface.current);
  }, [chosenTool, props.canLaser, props.keyboardLaser, props.prototypeLink, props.notePlacement, props.stickySketchMode]);

  useLayoutEffect(() => {
    const command = props.cameraCommand;
    if (command?.action === 'center' && command.animate === false && command.bounds) {
      focusedFrame.current = null;
      centerObject(command.bounds, false);
    }
  }, [props.cameraCommand]);

  useEffect(() => {
    const command = props.cameraCommand;
    if (!command || (command.action === 'center' && command.animate === false)) return;
    heldFit.current = null;
    if (command.action === 'focus') {
      if (command.bounds) {
        focusedFrame.current = props.navigationFrame || command.hold === false ? null : command.bounds;
        focusFrame(command.bounds, true);
      }
      return;
    }
    focusedFrame.current = null;
    if (command.action === 'follow' || command.action === 'start') {
      if (command.view && command.canApply?.() !== false) followView(command.view, command.action === 'follow');
      return;
    }
    if (command.action === 'center') {
      if (command.bounds) centerObject(command.bounds);
      return;
    }
    if (command.action === 'selection') {
      const visibleArea = current.current.navigationFrame ?? activeBoardBounds();
      const selected = (command.selectionIds ?? []).flatMap(id => {
        const object = objectsById.current.get(id);
        return object && (!visibleArea || intersects(objectBounds(object, objectsById.current), bounds(visibleArea))) ? [object] : [];
      });
      const box = enclosingObjectBounds(selected, objectsById.current, 35);
      if (box && command.canApply?.() !== false) focusFrame({ x: box.x, y: box.y, w: box.width, h: box.height }, true);
      return;
    }
    const { width, height } = dimensions.current;
    if (command.action === 'fit') {
      fit(undefined, true);
      if (command.hold) heldFit.current = cameraTarget('command');
    } else if (command.action === 'reset') {
      const { width, height } = dimensions.current;
      if (current.current.navigationFrame ?? activeBoardBounds()) fit(1, true);
      else zoomAtScale({ x: width / 2, y: height / 2 }, 1, 'command');
    }
    else if (command.action === 'zoom') {
      if (command.zoomScale !== undefined) zoomAtScale({ x: width / 2, y: height / 2 }, command.zoomScale, 'command');
    } else zoomAt(selectionZoomPoint() ?? { x: width / 2, y: height / 2 }, command.action === 'in' ? 1.2 : 1 / 1.2, 'command');
  }, [props.cameraCommand]);

  useLayoutEffect(() => {
    const previous = appliedNavigationFrame.current;
    const frame = props.navigationFrame;
    appliedNavigationFrame.current = frame;
    if (!previous && !frame) return;
    if (previous && frame && previous.id === frame.id && previous.x === frame.x && previous.y === frame.y && previous.w === frame.w && previous.h === frame.h) return;
    focusedFrame.current = null;
    if (frame) {
      if (previous?.id === frame.id) setCamera(viewport.current);
      else fit();
    } else stopCameraMotion();
    const canvas = surface.current;
    if (canvas) resetCameraGesture(canvas);
    requestDraw();
  }, [props.navigationFrame]);

  useLayoutEffect(() => {
    if (activeBoardBounds() && !current.current.navigationFrame) {
      setCamera(viewport.current);
      if (surface.current) resetCameraGesture(surface.current);
    } else requestDraw();
  }, [props.canvasBounds, props.showOutsideCanvas]);

  useLayoutEffect(() => {
    const action = interaction.current;
    if (connectorKey.current && !canHoldConnector() && surface.current) {
      endConnectorKey(surface.current);
      return;
    }
    if (action?.kind === 'create' && props.workshopCreation?.allows(action.type) === false && surface.current) {
      resetCameraGesture(surface.current);
      requestDraw();
    }
  }, [props.workshopCreation?.drawing, props.workshopCreation?.shapes, props.workshopCreation?.allows,
    props.canEdit, props.keyboardCreation, props.prototypeLink, props.notePlacement, props.stickySketchMode]);

  useLayoutEffect(() => {
    pendingSuggestion.current = suggestion;
    requestDraw();
  }, [suggestion]);

  useLayoutEffect(() => {
    if (suggestion && !suggestionCurrent(suggestion.draft)) closeSuggestion();
  });

  useLayoutEffect(() => {
    if (!props.prepareFrameShellDrag && interaction.current?.kind === 'duplicate-frame' && surface.current) {
      resetCameraGesture(surface.current);
      requestDraw();
    }
  }, [props.prepareFrameShellDrag]);

  useLayoutEffect(() => {
    const active = interaction.current;
    if (surface.current && active?.kind === 'duplicate-objects' && (!props.prepareObjectDragCopy || !active.current())) {
      const interrupted = props.canEdit && distance(active.start, active.end) * viewport.current.zoom > contextDragThreshold;
      cancelNoteDrag(surface.current);
      if (interrupted) props.onInteractionError?.(interruptedCopy);
    }
  }, [props.prepareObjectDragCopy, props.objects, props.richTextFormats, props.canEdit]);

  useLayoutEffect(() => {
    const active = interaction.current;
    const canvas = surface.current;
    if (canvas && active?.kind === 'turn' && !turnCurrent(active.selection)) {
      cancelShapeRotation(canvas);
      current.current.onInteractionError?.(t('La sélection a changé pendant la rotation. Réessayez.'));
    }
    if (canvas && active?.kind === 'rotate-shape' && (!canStartShapeRotation(active.object.id) || !active.current())) {
      cancelShapeRotation(canvas);
    }
  }, [props.shapeRotationDrag?.objectId, props.objects, props.canEdit, props.tool, props.selectedIds, props.prototypeLink, props.notePlacement]);

  useEffect(() => {
    const id = props.nodeToEdit;
    if (!id || id === editedRequest.current || !props.canEdit) return;
    const object = objectsById.current.get(id);
    if (!object || !isMindMapNode(object) && !['sticky', 'text', 'card', 'frame', 'table'].includes(object.type)) return;
    if (object.type === 'text' && editing.current?.rich && editing.current.object.id !== id) return;
    editedRequest.current = id;
    if (isMindMapNode(object) || gridAreaParent(object) || object.type === 'text') {
      if (isMindMapNode(object)) {
        manualNavigation();
        revealMindMapNode(object);
      }
      const { width, height } = dimensions.current;
      const camera = viewport.current;
      const topLeft = toScreen(object, camera);
      const bottomRight = toScreen({ x: object.x + object.w, y: object.y + object.h }, camera);
      if (!isMindMapNode(object) && (topLeft.x < 16 || topLeft.y < 16
        || bottomRight.x > width - 16 || bottomRight.y > height - 16)) centerObject(object);
    }
    openAtOnce(() => object.type === 'table' ? openNewTable(object) : beginEditing(object));
  }, [props.nodeToEdit, props.objects, props.canEdit, edit?.rich?.session]);

  useEffect(() => {
    const id = linkedToWrite.current;
    if (!id) return;
    // La personne a choisi autre chose entre-temps : rien ne s’ouvre dans son dos.
    if (!props.canEdit || props.selectedIds.length !== 1 || props.selectedIds[0] !== id) { if (!props.selectedIds.includes(id)) linkedToWrite.current = undefined; return; }
    const object = objectsById.current.get(id);
    if (!object) return;
    linkedToWrite.current = undefined;
    if (['sticky', 'text', 'rect', 'ellipse'].includes(object.type)) openAtOnce(() => beginEditing(object));
  }, [props.objects, props.selectedIds, props.canEdit]);

  useEffect(() => {
    const request = stickyToOpen.current;
    if (!request || props.selectedIds.length !== 1 || props.selectedIds[0] !== request.id) return;
    const { id, receipt } = request;
    if (receipt && props.gridAreaControls && props.gridAreaControls.observedRevision < receipt.revision) return;
    const note = objectsById.current.get(id);
    if (!note && !receipt) return;
    stickyToOpen.current = null;
    if (receipt && (!receipt.consume() || !note)) {
      catchFocus();
      current.current.onInteractionError?.(t('Le post-it suivant a été confirmé. Ouvrez-le dans la grille s’il est encore disponible.'));
      return;
    }
    if (!note || !props.canEdit || !props.appendSticky && !props.appendStickyOffline || note.type !== 'sticky' || note.locked
      || (note.text ?? '') !== '' || props.richTextFormats?.has(id)) { catchFocus(); return; }
    const ownerDocument = surface.current?.ownerDocument;
    if (ownerDocument && ownerDocument.activeElement !== ownerDocument.body && ownerDocument.activeElement !== surface.current
      && ownerDocument.activeElement !== editor.current && ownerDocument.activeElement !== nextField.current) return;
    revealBox(note, true);
    openAtOnce(() => beginEditing(note));
  }, [props.appendSticky, props.appendStickyOffline, props.canEdit, props.gridAreaControls?.observedRevision, props.objects, props.selectedIds]);

  useLayoutEffect(() => {
    if (!props.appendSticky) stickyContinuation.current?.abort();
  }, [props.appendSticky]);
  useEffect(() => () => {
    stickyContinuation.current?.abort();
    shapeRichTextSave.current?.abort();
  }, []);

  useEffect(() => {
    const request = props.richTextEditRequest;
    if (!request || richEditRequest.current === request || !props.richTextScope
      || (!props.beginRichText && !props.submitRichText) || !props.canEdit) return;
    richEditRequest.current = request;
    const object = objectsById.current.get(request.id);
    if (object && isEditableRichTextLabelType(object.type, props.richTextShapeLabels)) beginEditing(object);
  }, [props.richTextEditRequest, props.richTextScope, props.richTextShapeLabels, props.beginRichText, props.submitRichText, props.canEdit]);

  useEffect(() => {
    const request = props.connectionLabelEditRequest;
    if (!request || request === memberConnectionLabelRequest.current) return;
    memberConnectionLabelRequest.current = request;
    const object = objectsById.current.get(request.object.id);
    if (props.canEdit && props.selectedIds.length === 1 && props.selectedIds[0] === request.object.id
      && object?.type === request.object.type && object.text === request.object.text && lineObject(object)) beginEditing(object);
  }, [props.connectionLabelEditRequest, props.selectedIds, props.canEdit]);

  useEffect(() => {
    const request = connectorLabel?.request;
    if (!request || request === connectorLabelRequest.current) return;
    connectorLabelRequest.current = request;
    const object = objectsById.current.get(request.id);
    if (object && props.canEdit && sameConnectorStyleTarget(request, connectorLabel.target(request.id))) beginEditing(object);
  }, [connectorLabel, props.canEdit]);

  // Le tableau apprend après coup que ce texte ne se réécrit pas : un champ encore intact se referme, au lieu de laisser écrire pour refuser ensuite.
  useEffect(() => {
    const active = editing.current;
    if (!active?.rich || active.rich.session.textReadOnly || active.rich.saving || richComposition.current
      || !props.readOnlyTexts?.has(active.object.id) || richDraftChanged(active, active.rich)) return;
    const focused = document.activeElement === editor.current;
    stopEditing(false);
    if (focused) surface.current?.focus({ preventScroll: true });
  }, [props.readOnlyTexts]);

  useEffect(() => {
    const textarea = editor.current;
    if (!edit || !textarea || editing.current?.object.id !== edit.object.id) return;
    editorChanged.current = Boolean(edit.typed);
    // Un accent en cours de composition finit dans le champ d’attente, qui rend ensuite le curseur : placer ou étendre une sélection le prendrait aussi.
    if (!typing.composing()) {
      textarea.focus();
      const end = textarea.value.length;
      if (edit.passage) textarea.setSelectionRange(edit.passage.start, edit.passage.end);
      else if (!edit.typed) textarea.select();
      // Replacer un curseur déjà en place interromprait une saisie composée.
      else if (textarea.selectionStart !== end || textarea.selectionEnd !== end) textarea.setSelectionRange(end, end);
    }
    if (edit.rich) updateRichEdit({ selection: textSelection(textarea) });
    requestDraw();
  }, [edit?.object.id]);

  useLayoutEffect(() => {
    const selection = richInputSelection.current;
    if (!selection || !editor.current) return;
    richInputSelection.current = null;
    editor.current.setSelectionRange(selection.start, selection.end);
  }, [edit]);

  useLayoutEffect(() => {
    if (edit || !restoreSurfaceFocus.current) return;
    restoreSurfaceFocus.current = false;
    if (document.activeElement === document.body) surface.current?.focus({ preventScroll: true });
  }, [edit]);

  useLayoutEffect(() => {
    const textarea = editor.current;
    if (!textarea || !editing.current) return;
    const rememberSelection = (event: InputEvent) => {
      // « Annuler » du menu du navigateur ou du téléphone.
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        event.preventDefault();
        stepDraft(event.inputType === 'historyUndo' ? 'undo' : 'redo');
        return;
      }
      if (!richComposition.current) beforeTextInput.current = textSelection(textarea);
    };
    textarea.addEventListener('beforeinput', rememberSelection);
    return () => textarea.removeEventListener('beforeinput', rememberSelection);
  }, [edit?.object.id, edit?.rich?.session]);

  useLayoutEffect(() => {
    const toolbar = richToolbar.current?.firstElementChild;
    if (!toolbar) return;
    const observer = new ResizeObserver(() => requestDraw(false));
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [edit?.rich?.session]);

  useLayoutEffect(() => () => {
    clearRichComposition();
    notifyRichDraftDirty(false);
  }, []);

  function localPoint(event: { clientX: number; clientY: number }, canvas: HTMLCanvasElement) {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function localFileDropPoint(event: ReactDragEvent<HTMLCanvasElement>) {
    const { canEdit, canvasBounds, navigationFrame, stickySketchMode, prototypeLink, notePlacement } = current.current;
    if (!canEdit || stickySketchMode || prototypeLink || notePlacement || editing.current || interaction.current) return;
    const screen = localPoint(event, event.currentTarget);
    const { width, height } = dimensions.current;
    if (!contains({ x: 0, y: 0, width, height }, screen)) return;
    const point = toWorld(screen, viewport.current);
    const bounds = navigationFrame ?? canvasBounds;
    return !bounds || canvasBoundsContainPoint(bounds, point) ? point : undefined;
  }

  function onLocalFileDragOver(event: ReactDragEvent<HTMLCanvasElement>) {
    event.preventDefault();
    const data = event.dataTransfer;
    // The browser hides the File objects until the drop. Hover checks only the advertised items.
    const files = Array.from(data.items).filter(item => item.kind === 'file');
    const { onDropLocalImage, onDropLocalImageBatch, onDropLocalFiles } = current.current;
    const type = files[0]?.type;
    const singleFile = files.length === 1 || (files.length === 0 && data.types.includes('Files'));
    const acceptsType = onDropLocalFiles || (!type || isLocalImageType(type)) && onDropLocalImage;
    const acceptsBatch = files.length > 1 && (onDropLocalFiles || files.length <= localImageDropBatchLimit && onDropLocalImageBatch
      && files.every(item => !item.type || isLocalImageType(item.type)));
    const acceptsAddress = !files.length && !data.types.includes('Files') && data.types.includes('text/uri-list') && current.current.onDropAddress;
    const accepted = ((singleFile && acceptsType) || acceptsBatch || acceptsAddress) && localFileDropPoint(event);
    // Certains sites n’autorisent que le geste « lien ».
    data.dropEffect = !accepted ? 'none' : acceptsAddress && /^link(?:Move)?$/u.test(data.effectAllowed) ? 'link' : 'copy';
  }

  function onLocalFileDrop(event: ReactDragEvent<HTMLCanvasElement>) {
    // A refused file or URL must not replace the board in this tab.
    event.preventDefault();
    const { files } = event.dataTransfer;
    const address = files.length ? undefined : event.dataTransfer.getData('text/uri-list').split(/\r?\n/u).find(line => line && !line.startsWith('#'));
    if (!files.length && !address) return;
    const point = localFileDropPoint(event);
    if (!point) { if (files.length) current.current.onDropLocalFiles?.(Array.from(files)); return; }
    if (address) { current.current.onDropAddress?.(address, point); return; }
    const { onDropLocalFiles, onDropLocalImage, onDropLocalImageBatch } = current.current;
    if (onDropLocalFiles) onDropLocalFiles(Array.from(files), point);
    else if (files.length > 1) onDropLocalImageBatch?.(Array.from(files), point);
    else onDropLocalImage?.(files[0], point);
  }

  function hitTest(point: Vector, omitLines = false, omitStrokes = false, paintedOnly = false,
    projections?: ReadonlyMap<string, SyncedCopyContent>) {
    if (!pointReachable(point)) return;
    const objects = orderedObjects.current;
    const context = surface.current?.getContext('2d');
    // Une forme sans fond laisse prendre ce qu’elle entoure ; choisie, prise par son bord ou vide, elle se prend elle-même.
    let around: BoardObject | undefined;
    for (let index = objects.length - 1; index >= 0; index -= 1) {
      const object = projections ? presentedObject(objects[index], projections) : objects[index];
      if (paintedOnly && object.opacity === 0) continue;
      if (omitStrokes && object.type === 'pen') continue;
      if (omitLines && (lineObject(object) || object.type === 'pen' || object.type === 'frame')) continue;
      if (around && (object.type === 'frame' || !encloses(around, object))) continue;
      if (!hitObject(object, point, viewport.current.zoom, objectsById.current, context, omitLines)) continue;
      if (!omitLines && isHollow(object) && !current.current.selectedIds.includes(object.id) && insideHollow(object, point, viewport.current.zoom, objectsById.current)) {
        around ??= object;
        continue;
      }
      return object;
    }
    return around;
  }

  /** Le vide d'une zone lui appartient : un clic la sélectionne, un glisser la déplace. Une zone verrouillée reste un fond. */
  function areaAt(point: Vector) {
    const { canEdit, prototypeLink, navigationFrame } = current.current;
    if (!canEdit || prototypeLink || navigationFrame || !pointReachable(point)) return;
    const objects = orderedObjects.current;
    for (let index = objects.length - 1; index >= 0; index -= 1) {
      const area = objects[index];
      if (area.type === 'frame' && area.opacity !== 0 && contains(bounds(frameBox(area)), point)) return canMove(area) ? area : undefined;
    }
    return undefined;
  }

  function selectionFrame(objects: readonly BoardObject[]) {
    return enclosingObjectBounds(objects, objectsById.current, 0, (object, indexed) => objectBounds(object, indexed, viewport.current.zoom));
  }

  /** Dans le cadre d’une sélection, un objet n’est qu’un fond s’il ne peut pas bouger ou l’entoure toute ; une zone, dès qu’elle en dépasse. Un trait, jamais. */
  function selectionBackdrop(object: BoardObject) {
    const { selectedIds } = current.current;
    if (object.locked) return true;
    if (selectedIds.includes(object.id)) return !canMove(object);
    if (object.type === 'pen' || lineObject(object)) return false;
    const frame = selectionFrame(selectedIds.flatMap(id => objectsById.current.get(id) ?? []));
    const box = objectBounds(object, objectsById.current, viewport.current.zoom);
    const surrounds = (outer: Box, inner: Box) => contains(outer, inner) && contains(outer, { x: inner.x + inner.width, y: inner.y + inner.height });
    return Boolean(frame && (object.type === 'frame' ? !surrounds(frame, box) : surrounds(box, frame)));
  }

  /** L’intérieur du cadre d’une sélection multiple lui appartient, vide compris : le tirer la déplace. Rend l’objet qui mène le geste. */
  function selectionGripAt(point: Vector) {
    const { canEdit, tool, prototypeLink, notePlacement, selectedIds } = current.current;
    if (!canEdit || tool !== 'select' || prototypeLink || notePlacement || selectedIds.length < 2 || !pointReachable(point)) return;
    const objects = selectedIds.flatMap(id => objectsById.current.get(id) ?? []);
    const frame = selectionFrame(objects);
    const reach = groupOutlinePadding / viewport.current.zoom;
    if (!frame || !contains({ x: frame.x - reach, y: frame.y - reach, width: frame.width + 2 * reach, height: frame.height + 2 * reach }, point)) return;
    // Une liaison attachée aux deux bouts suit ses objets : elle ne mène pas un déplacement.
    return objects.find(object => canMove(object) && !lineObject(object)) ?? objects.find(object => canMove(object) && lineObject(object) && !(object.fromId && object.toId));
  }

  function textLinkAt(object: BoardObject, point: Vector): CanvasTextLink | undefined {
    const { richTextLinks, richTextShapeLabels, richTextFormats, linkedCopyIds, syncedCopies, linkedCellLinkDestination, background, tool, authorizeTextLink } = current.current;
    if (!richTextLinks && object.type !== 'table' || tool !== 'select' || editing.current || object.opacity === 0) return;
    const copy = syncedCopies?.get(object.id);
    if (object.type === 'table' && !copy && !linkedCopyIds?.has(object.id)) {
      const context = surface.current?.getContext('2d');
      const hit = context && plainCellLinkAt(context, object, underStuck(bounds(object), stuckOf(object), rotateShapePoint(object, point, true)), viewport.current.zoom, current.current.tableWords?.get(object.id));
      return hit && authorizeTextLink?.(object.id, hit) !== false ? { objectId: object.id, start: hit.start, end: hit.end, href: hit.href } : undefined;
    }
    if (copy && linkedCellLinkDestination) {
      const hit = linkedCopyCellLinkAt(presentedObject(object, syncedCopies), copy, point, viewport.current.zoom, surface.current?.getContext('2d'));
      const navigationHref = hit && linkedCellLinkDestination(object.id, copy, hit);
      if (hit && navigationHref) return { objectId: object.id, start: hit.start, end: hit.end, href: hit.href, navigationHref };
      return;
    }
    if (linkedCopyIds?.has(object.id) || !isEditableRichTextLabelType(object.type, richTextShapeLabels)) return;
    const format = richTextFormats?.get(object.id);
    const text = object.text;
    if (!format || !text) return;
    const appearance = boardBackgrounds[background ?? defaultBoardBackground];
    const bpmn = bpmnObjectGeometry(object);
    const onBoardSurface = object.type === 'text' || (bpmn && bpmn.outline !== 'rounded-rectangle');
    const surfaceInk = onBoardSurface && 'ink' in appearance ? appearance.ink : undefined;
    const style = textStyle(object, Boolean(bpmn), appearance.surface);
    const labelBox = object.type === 'sticky' ? stickyLabelBox(object) : insetShapeLabelBox(object, style.padding, bpmn?.label);
    const zoom = viewport.current.zoom;
    if (object.type !== 'sticky' && style.fontSize * zoom < 7) return;
    const localPoint = rotateShapePoint(object, point, true);
    const hit = readRichCanvasTextLinkRegions(object, text, format, labelBox,
      renderedLabelColor(object, style.textColor, surfaceInk), zoom).find(link => contains(link.box, localPoint));
    if (hit && authorizeTextLink?.(object.id, hit) !== false) return { objectId: object.id, start: hit.start, end: hit.end, href: hit.href };
  }

  function confirmTextLink(expected: CanvasTextLink, source: BoardObject, point: Vector) {
    const target = hitTest(point, false, false, true);
    const link = target === source ? textLinkAt(source, point) : undefined;
    return link?.start === expected.start && link.end === expected.end && link.href === expected.href && link.navigationHref === expected.navigationHref;
  }

  function connectorGestureCurrent(gesture: { epoch: symbol; from: VisitorConnectorAnchor; to?: VisitorConnectorAnchor }) {
    const connector = current.current.notePermissions?.connector;
    return connector?.epoch === gesture.epoch
      && connector.anchor(gesture.from.objectId)?.createdRevision === gesture.from.createdRevision
      && (!gesture.to || connector.anchor(gesture.to.objectId)?.createdRevision === gesture.to.createdRevision);
  }

  useEffect(() => () => window.clearTimeout(menuHold.current?.timer), []);

  function endMenuHold() {
    window.clearTimeout(menuHold.current?.timer);
    menuHold.current = undefined;
  }

  function startMenuHold(canvas: HTMLCanvasElement, pointerId: number, screen: Vector) {
    const hold = { pointerId, screen, timer: window.setTimeout(() => {
      const action = interaction.current;
      if (menuHold.current !== hold || activePointer.current !== pointerId || touchGesture.current.navigating || editing.current || reactionPress.current
        || !current.current.onContextMenu || action && action.kind !== 'move' && action.kind !== 'pan' && action.kind !== 'marquee') return;
      if (action?.kind === 'pan') viewport.current = action.origin;
      resetCameraGesture(canvas);
      touchGesture.current.suppressDoubleClick = true;
      textLinkPress.current = null;
      caretPress.current = null;
      lockedPress.current = null;
      mindMapBranchPress.current = null;
      backgroundClick.current = false;
      menuHold.current = { ...hold, opened: true };
      requestDraw();
      openContextMenuAt(canvas, screen);
    }, menuHoldDelay) };
    menuHold.current = hold;
  }

  function openContextMenuAt(canvas: HTMLCanvasElement, screen: Vector) {
    const point = toWorld(screen, viewport.current);
    const target = hitTest(point);
    const cell = canWriteCells(target) ? cellAt(target, point) : undefined;
    if (cell) {
      const { selection } = current.current.tableCells!;
      const inside = selection?.id === target!.id && selectedRanges(layoutTable(target!, bounds(target!)).style, selection)
        .some(range => rangesMeet(range, { ...cell, rows: 1, columns: 1 }));
      if (!inside) openTableCell(target!, cell, 'choose');
    }
    showContextMenu(canvas, screen, point, (target ?? areaAt(point))?.id, undefined, true);
  }

  function showContextMenu(canvas: HTMLCanvasElement, screen: Vector, point: Vector, objectId?: string, announceSelection?: () => void, byPointer = false) {
    if (!(objectId ? pointReachable(point) : pointInCanvas(point))) return;
    const box = canvas.getBoundingClientRect();
    current.current.onContextMenu?.({
      clientX: box.left + screen.x, clientY: box.top + screen.y, point,
      ...(objectId && { objectId }),
      ...(announceSelection && { announceSelection }), ...(byPointer && { byPointer }),
      ...containerMenuActions(objectId),
    });
  }

  function canvasObjectNavigable(object: BoardObject, index = objectsById.current) {
    if (object.opacity === 0) return false;
    const area = current.current.navigationFrame ?? activeBoardBounds();
    if (!area) return true;
    const box = objectBounds(object, index, viewport.current.zoom);
    return canvasBoundsContainPoint(area, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  }

  /** Ce qu’un cadre de sélection peut prendre : `free` d’abord ; `locked` s’il ne touche rien d’autre, ou avec Ctrl+Maj. */
  function marqueeCandidates(): MarqueeCandidates {
    const free = selectableCanvasObjects(orderedObjects.current, false, false, true);
    // Un visiteur ne prend que ce qu’il peut modifier : pour lui, le reste compte comme verrouillé.
    return { free, all: current.current.selectAllIncludesLocked ? selectableCanvasObjects(orderedObjects.current, true, false, true) : free };
  }

  /** Un décor verrouillé reste en place sous les objets libres que l’on entoure. */
  function marqueeMatches({ free, all }: MarqueeCandidates, area: Box, everything: boolean) {
    const matching = everything ? [] : free.filter(object => insideMarquee(area, object));
    return matching.length || all === free && !everything ? matching : all.filter(object => insideMarquee(area, object));
  }

  /** Une zone se prend entière, un autre objet dès que le cadre le touche. */
  function insideMarquee(area: Box, object: BoardObject) {
    const box = objectBounds(object, objectsById.current, viewport.current.zoom);
    return object.type === 'frame' ? contains(area, box) && contains(area, { x: box.x + box.width, y: box.y + box.height }) : intersects(area, box);
  }

  function selectableCanvasObjects(objects: readonly BoardObject[], includeLocked: boolean, includeFoldedGroups = false, includeOutside = false) {
    const { layoutObjects, navigationFrame } = current.current;
    const eligible = (object: BoardObject, index?: Map<string, BoardObject>) =>
      (includeLocked || !object.locked) && (includeOutside && !navigationFrame ? object.opacity !== 0 : canvasObjectNavigable(object, index));
    const visible = objects.filter(object => eligible(object));
    const visibleIds = new Set(visible.map(object => object.id));
    const layoutIndex = includeFoldedGroups && layoutObjects && new Map(layoutObjects.map(object => [object.id, object]));
    const incompleteGroups = new Set<string>();
    for (const object of layoutObjects ?? objects) {
      if (object.groupId && !visibleIds.has(object.id) && !(layoutIndex && eligible(object, layoutIndex))) {
        incompleteGroups.add(object.groupId);
      }
    }
    return visible.filter(object => !object.groupId || !incompleteGroups.has(object.groupId));
  }

  function navigableCanvasObjects() {
    const { objects, syncedCopies } = current.current;
    const order = keyboardReadingOrder.current;
    // The scene arrives in creation order, independently of its drawing order.
    const source = order === 'layers' ? orderedObjects.current : objects;
    const eligible = source.map(object => presentedObject(object, syncedCopies)).filter(object => canvasObjectNavigable(object));
    return order === 'position' ? eligible.sort((a, b) => a.y - b.y || a.x - b.x) : eligible;
  }

  function cycleReadingOrder() {
    const order = readingModes[keyboardReadingOrder.current].next;
    keyboardReadingOrder.current = order;
    current.current.onKeyboardNavigationAnnouncement?.(readingModes[order].announcement);
  }

  function toggleKeyboardLevel() {
    keyboardByLevel.current = !keyboardByLevel.current;
    current.current.onKeyboardNavigationAnnouncement?.(keyboardByLevel.current ? t('Navigation par niveau.') : t('Navigation à plat.'));
  }

  function keyboardFrameAncestor(object: BoardObject, visibleFrames: ReadonlyMap<string, BoardObject>, mode: 'nearest' | 'outermost') {
    let parentId = object.frameParentId;
    if (!parentId) return;
    let frame: BoardObject | undefined;
    const visited = new Set([object.id]);
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const visible = visibleFrames.get(parentId);
      if (visible && (!frame || mode === 'outermost')) frame = visible;
      parentId = objectsById.current.get(parentId)?.frameParentId;
    }
    if (!parentId) return frame;
  }

  function keyboardLevelProjection(eligible: BoardObject[]) {
    const visibleFrames = new Map(eligible.filter(object => object.type === 'frame').map(object => [object.id, object]));
    const parents = new Map<string, BoardObject>();
    const groupAnchors = new Map<string, BoardObject>();
    const groupKey = (object: BoardObject) => JSON.stringify([object.frameParentId ?? null, object.groupId]);
    const objects = eligible.filter(object => {
      const frame = keyboardFrameAncestor(object, visibleFrames, 'outermost');
      if (frame) {
        parents.set(object.id, frame);
        return false;
      }
      if (!object.groupId) return true;
      const key = groupKey(object);
      if (groupAnchors.has(key)) return false;
      groupAnchors.set(key, object);
      return true;
    });
    return { objects, anchor(object: BoardObject) {
      const entry = parents.get(object.id) ?? object;
      return entry.groupId ? groupAnchors.get(groupKey(entry)) ?? entry : entry;
    } };
  }

  function groupLevelMember(container: Extract<KeyboardContainer, { kind: 'group' }>, object: BoardObject) {
    return object.groupId === container.id && (object.frameParentId ?? null) === container.parentId;
  }

  function sameKeyboardContainer(left: KeyboardContainer, right: KeyboardContainer) {
    return left.kind === right.kind && left.id === right.id
      && (left.kind === 'frame' || right.kind === 'group' && left.parentId === right.parentId);
  }

  function resolveKeyboardContainer(container: KeyboardContainer, eligible: BoardObject[], enclosing: BoardObject[]): KeyboardContainerLevel | undefined {
    if (container.kind === 'frame') {
      const anchor = enclosing.find(object => object.id === container.id && object.type === 'frame');
      if (!anchor || current.current.linkedCopyIds?.has(anchor.id)) return;
      const visibleFrames = keyboardByLevel.current
        ? new Map(eligible.filter(object => object.type === 'frame').map(object => [object.id, object])) : undefined;
      const children = eligible.filter(object => object.id !== container.id && (visibleFrames
        ? keyboardFrameAncestor(object, visibleFrames, 'nearest')?.id === container.id : object.frameParentId === container.id));
      if (children.length) return { container, anchor, children };
      return;
    }
    const candidates = enclosing.filter(object => groupLevelMember(container, object));
    const anchor = candidates.find(object => object.id === container.anchorId) ?? candidates[0];
    if (!anchor) return;
    const children = eligible.filter(object => groupLevelMember(container, object));
    if (children.length) return { container, anchor, children };
  }

  function currentKeyboardContainer(eligible: BoardObject[]): KeyboardContainerLevel | undefined {
    const { selectedIds, containerNavigationScope } = current.current;
    if (!containerNavigationScope) return;
    const levels: KeyboardContainerLevel[] = [];
    for (const container of keyboardContainers.current) {
      const level = resolveKeyboardContainer(container, eligible, levels.at(-1)?.children ?? eligible);
      if (!level) break;
      levels.push(level);
    }
    const selected = new Set(selectedIds);
    const hasVisibleSelection = selected.size && eligible.some(object => selected.has(object.id));
    while (levels.length && hasVisibleSelection && !levels.at(-1)!.children.some(object => selected.has(object.id))) {
      levels.pop();
    }
    if (levels.length !== keyboardContainers.current.length) keyboardContainers.current = levels.map(({ container }) => container);
    return levels.at(-1);
  }

  function selectedKeyboardContainer(
    eligible: BoardObject[], active: KeyboardContainerLevel | undefined, ids: readonly string[],
  ): KeyboardContainerLevel | undefined {
    const enclosing = active?.children ?? eligible;
    const selected = new Set(ids);
    const selection = enclosing.filter(object => selected.has(object.id));
    const anchor = selection.find(object => object.id === ids[0]) ?? selection[0];
    if (!anchor) return;
    const group = anchor.groupId ? { kind: 'group', id: anchor.groupId, parentId: anchor.frameParentId ?? null, anchorId: anchor.id } as const : undefined;
    const nextGroup = group && selection.every(object => groupLevelMember(group, object))
      && !keyboardContainers.current.some(container => sameKeyboardContainer(container, group))
      ? resolveKeyboardContainer(group, eligible, enclosing) : undefined;
    if (keyboardByLevel.current && nextGroup) return nextGroup;
    const frameRef = { kind: 'frame', id: anchor.id } as const;
    if (selection.length === 1 && anchor.type === 'frame' && !keyboardContainers.current.some(container => sameKeyboardContainer(container, frameRef))) {
      const frame = resolveKeyboardContainer(frameRef, eligible, enclosing);
      if (frame) return frame;
    }
    return nextGroup;
  }

  function focusContainerObject(target: BoardObject, fit?: BoardObject[], announcement?: string) {
    if (!current.current.onNavigateToObject) return;
    if (current.current.onNavigateToObject(target.id, { announcement }) === false) return false;
    walkedObject.current = target.id;
    manualNavigation();
    const box = enclosingObjectBounds(fit ?? [target], objectsById.current);
    if (!box) return;
    const area = { x: box.x, y: box.y, w: box.width, h: box.height };
    if (fit) focusFrame(area, true);
    else centerObject(area);
  }

  /** Pendant un vote, rien n’est sélectionné : le clavier part du dernier objet atteint. */
  function keyboardSelection() {
    const { selectedIds, voting } = current.current;
    return selectedIds.length || !voting || !walkedObject.current ? selectedIds : [walkedObject.current];
  }

  function changeKeyboardContainer(leave: boolean, selection = keyboardSelection(), expected?: KeyboardContainer) {
    if (!current.current.containerNavigationScope || editing.current) return;
    const eligible = navigableCanvasObjects();
    const active = currentKeyboardContainer(eligible);
    if (leave) {
      if (!active) { if (!expected) current.current.onKeyboardNavigationAnnouncement?.(t('Vous êtes déjà au niveau du tableau.')); return; }
      if (expected && !sameKeyboardContainer(active.container, expected)) return;
      keyboardContainers.current.pop();
      focusContainerObject(active.anchor, active.container.kind === 'frame' ? [active.anchor] : active.children,
        t('Retour au niveau précédent.'));
      return;
    }
    const next = selectedKeyboardContainer(eligible, active, selection);
    if (!next) { if (!expected) current.current.onKeyboardNavigationAnnouncement?.(t('Rien à ouvrir ici. Choisissez une zone ou un groupe.')); return; }
    if (expected && !sameKeyboardContainer(next.container, expected)) return;
    keyboardContainers.current.push(next.container);
    const frame = next.container.kind === 'frame';
    const title = next.anchor.text?.trim().replace(/\s+/gu, ' ').slice(0, 100);
    const announcement = frame ? (title ? t('Dans la zone « {title} ».', { title }) : t('Dans la zone.'))
      : plural(next.children.length, 'Dans le groupe de 1 objet visible.', 'Dans le groupe de {count} objets visibles.', { count: next.children.length });
    focusContainerObject(next.children[0], frame ? [next.anchor] : next.children, announcement);
  }

  function containerMenuActions(objectId?: string): Pick<CanvasContextRequest, 'enterContainer' | 'leaveContainer'> {
    const { containerNavigationScope, selectedIds } = current.current;
    const target = objectId ? objectsById.current.get(objectId) : undefined;
    if (!containerNavigationScope || editing.current || (!keyboardContainers.current.length && target?.type !== 'frame' && !target?.groupId)) return {};
    const eligible = navigableCanvasObjects();
    const active = currentKeyboardContainer(eligible);
    const selection = objectId ? [objectId, ...(selectedIds.includes(objectId) ? selectedIds.filter(id => id !== objectId) : [])] : [];
    const next = selectedKeyboardContainer(eligible, active, selection);
    const change = (leave: boolean, expected: KeyboardContainer) => {
      if (current.current.containerNavigationScope === containerNavigationScope) changeKeyboardContainer(leave, selection, expected);
    };
    return {
      ...(next && { enterContainer: { kind: next.container.kind, run: () => change(false, next.container) } }),
      ...(active && { leaveContainer: () => change(true, active.container) }),
    };
  }

  useLayoutEffect(() => { keyboardContainers.current = []; }, [props.containerNavigationScope]);

  function moveToCanvasObject({ direction, byType }: ObjectNavigationStep) {
    const { onNavigateToObject, containerNavigationScope, navigationFrame } = current.current;
    const all = navigableCanvasObjects();
    const container = currentKeyboardContainer(all);
    const level = container?.children ?? all;
    const projection = keyboardByLevel.current && containerNavigationScope && container?.container.kind !== 'group'
      ? keyboardLevelProjection(navigationFrame && !container ? level.filter(object => object.id !== navigationFrame.id) : level) : undefined;
    const eligible = projection?.objects ?? level;
    if (!eligible.length) {
      current.current.onKeyboardNavigationAnnouncement?.(t('Aucun objet accessible dans cette vue.'));
      return;
    }
    const anchors = keyboardSelection();
    const from = anchors.length === 1 ? anchors[0] : undefined;
    const selection = from ? level.find(object => object.id === from && (!projection || object.id !== navigationFrame?.id))
      : undefined;
    const selected = selection && projection ? projection.anchor(selection) : selection;
    if (byType) {
      chooseKeyboardKind(nextKind(eligible, current.current.keyboardKind?.kind, direction === 'previous'));
      return;
    }
    const reached = walkTo(eligible, selected ? eligible.indexOf(selected) : -1, direction, current.current.keyboardKind?.kind);
    if (!reached) {
      current.current.onKeyboardNavigationAnnouncement?.(t('Aucun objet de ce type ici. Échap pour les parcourir tous.'));
      return;
    }
    const moved = container ? focusContainerObject(reached.object) : onNavigateToObject?.(reached.object.id);
    if (moved === false) return;
    walkedObject.current = reached.object.id;
    speakObject(reached.object, { rank: reached.rank });
  }

  function chooseKeyboardKind(kind?: WalkedKind) {
    current.current.onKeyboardKind?.(kind);
    current.current.onKeyboardNavigationAnnouncement?.(kind ? plural(kind.count, '{label}, {count} objet. Alt et flèche droite pour passer de l’un à l’autre.', '{label}, {count} objets. Alt et flèche droite pour passer de l’un à l’autre.', { label: kind.label, count: kind.count }) : t('Tous les objets.'));
  }

  function speakObject(object: BoardObject | undefined, spoken?: Parameters<NonNullable<CanvasProps['onAnnounceObject']>>[1]) {
    const visible = object && presentedObject(object, current.current.syncedCopies);
    // Un objet sorti du canevas borné se choisit à la souris : il se dit alors aussi.
    const outside = Boolean(visible && !canvasObjectNavigable(visible) && visible.opacity !== 0 && !current.current.navigationFrame
      && current.current.selectedIds.includes(visible.id));
    if (!visible || !outside && !canvasObjectNavigable(visible)) { current.current.onAnnounceObject?.(undefined, spoken); return; }
    const contents = visible.type === 'frame' ? navigableCanvasObjects().filter(({ frameParentId }) => frameParentId === visible.id) : undefined;
    // Un bout caché, ou hors de la zone du groupe, ne se nomme pas.
    const end = (id?: string) => {
      const linked = id && objectsById.current.get(id);
      return !linked ? undefined : canvasObjectNavigable(linked) ? presentedObject(linked, current.current.syncedCopies) : 'hidden' as const;
    };
    const ends = visible.type === 'connector' ? { from: end(visible.fromId), to: end(visible.toId) } : undefined;
    current.current.onAnnounceObject?.(visible, { ...spoken, contents, ends, outside });
  }

  function summarizeCanvas() {
    const all = navigableCanvasObjects();
    const level = currentKeyboardContainer(all);
    current.current.onSummarizeCanvas?.(level?.children ?? all);
  }

  function announceCanvasObject(whole = false) {
    const objects = keyboardSelection().flatMap(id => objectsById.current.get(id) ?? []);
    speakObject(objects.length === 1 ? objects[0] : undefined, { whole, ...(objects.length > 1 && { selection: objects }) });
  }

  function showKeyboardContextMenu(canvas: HTMLCanvasElement) {
    const { width, height } = dimensions.current;
    if (!width || !height) return;
    const camera = viewport.current;
    const { selectedIds, syncedCopies, onAnnounceObject } = current.current;
    const selected = selectedIds.map(id => objectsById.current.get(id)).find(object => object !== undefined);
    if (!selected) {
      const screen = { x: width / 2, y: height / 2 };
      showContextMenu(canvas, screen, toWorld(screen, camera));
      return;
    }
    const box = objectBounds(selected, objectsById.current, camera.zoom);
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const frame = current.current.navigationFrame;
    if (frame && !canvasBoundsContainPoint(frame, point)) return;
    // Guest formatting opens on the selection toolbar. Bring a panned-away sticky back into view first.
    if (current.current.notePermissions?.stickyEpoch && current.current.onContextMenu && current.current.selectionToolbar
      && selected.type === 'sticky' && selectedIds.length === 1
      && !intersects({ ...toScreen(box, camera), width: box.width * camera.zoom, height: box.height * camera.zoom },
        { x: 0, y: 0, width, height })) {
      setCamera({ ...camera, x: width / 2 - point.x * camera.zoom, y: height / 2 - point.y * camera.zoom });
    }
    const screen = toScreen(point, viewport.current);
    const visible = presentedObject(selected, syncedCopies);
    const announce = selectedIds.length === 1 && onAnnounceObject && canvasObjectNavigable(visible) ? announceCanvasObject : undefined;
    showContextMenu(canvas, { x: clamp(screen.x, 0, width - 1), y: clamp(screen.y, 0, height - 1) }, point, selected.id, announce);
  }

  function addGroupMember(object: BoardObject) {
    if (!object.groupId) return;
    let group = objectGroups.current.get(object.groupId);
    if (!group) {
      group = { members: new Set(), lockedMembers: 0 };
      objectGroups.current.set(object.groupId, group);
    }
    group.members.add(object.id);
    if (object.locked) group.lockedMembers += 1;
  }

  function removeGroupMember(object: BoardObject) {
    if (!object.groupId) return;
    const group = objectGroups.current.get(object.groupId);
    if (!group?.members.delete(object.id)) return;
    if (object.locked) group.lockedMembers -= 1;
    if (!group.members.size) objectGroups.current.delete(object.groupId);
  }

  function changeMirrorIndex(sourceId: string, mirrorId: string, add: boolean) {
    const mirrors = mirrorsBySource.current.get(sourceId);
    if (add) {
      if (mirrors) mirrors.add(mirrorId);
      else mirrorsBySource.current.set(sourceId, new Set([mirrorId]));
    } else if (mirrors?.delete(mirrorId) && !mirrors.size) mirrorsBySource.current.delete(sourceId);
  }

  function canMove(object: BoardObject) {
    if (object.locked) return false;
    if ((isGridArea(object) || gridAreaParent(object)) && !current.current.gridAreaControls) return false;
    const notePermissions = current.current.notePermissions;
    if (notePermissions) return (object.type === 'sticky' || object.type === 'text' && notePermissions.freeTextAvailable
      || basicShape(object.type) && Boolean(notePermissions.basicShapesEpoch))
      && !object.groupId && notePermissions.canMove(object.id);
    return !object.groupId || (!layoutLockedGroups.has(object.groupId) && !objectGroups.current.get(object.groupId)?.lockedMembers);
  }

  function alignmentForSelection(ids: string[]) {
    const excluded = new Set(ids);
    const isAnchor = (object: BoardObject) => object.type !== 'pen' && !lineObject(object);
    const selected = ids.flatMap(id => {
      const object = objectsById.current.get(id);
      return object && isAnchor(object) && canMove(object) ? [object] : [];
    });
    if (!selected.length) return undefined;
    // Les repères s’alignent sur les cadres, pas sur les libellés peints dessous.
    const box = enclosingObjectBounds(selected, objectsById.current, 0, objectBounds);
    if (!box) return undefined;
    const camera = viewport.current;
    const { width, height } = dimensions.current;
    const view = { ...toWorld({ x: -20, y: -20 }, camera), width: (width + 40) / camera.zoom, height: (height + 40) / camera.zoom };
    const candidates = orderedObjects.current.flatMap(object => {
      if (excluded.has(object.id) || !isAnchor(object)) return [];
      const area = rotatedShapeBounds(shownFrame(object));
      return intersects(bounds(area), view) ? [area] : [];
    });
    if (!candidates.length) return undefined;
    return { box: { x: box.x, y: box.y, w: box.width, h: box.height }, targets: buildAlignmentTargets(candidates), guides: [] };
  }

  function canErase(object: BoardObject | undefined): object is BoardObject {
    return object?.type === 'pen' && Boolean(object.points?.length) && object.strokeWidth !== 0 && object.opacity !== 0 && canMove(object);
  }

  function eraserSize() {
    return (current.current.eraser ?? defaultEraser).size;
  }

  function placeEraserCursor(point?: Vector) {
    const cursor = eraserCursor.current;
    if (!cursor) return;
    cursor.hidden = !point;
    if (point) cursor.style.transform = `translate(${point.x - eraserSize() / 2}px, ${point.y - eraserSize() / 2}px)`;
  }

  function sweepEraser(action: Extract<Interaction, { kind: 'erase' }>, end: Vector) {
    const start = action.end;
    const { zoom } = viewport.current;
    action.end = end;
    action.dragged ||= distance(action.start, end) * zoom > 4;
    const sweep = dragBox(start, end);
    const radius = action.size / 2 / zoom;
    const { cuts } = action;
    let written = [...cuts?.values() ?? []].reduce((total, pieces) => total + Math.max(1, pieces.length), 0);
    let changed = false;
    for (const id of action.candidates) {
      if (!cuts && action.hits.size >= MAX_INTERACTION_CHANGES) break;
      if (!cuts && action.hits.has(id)) continue;
      const object = objectsById.current.get(id);
      if (!canErase(object) || !sweptStrokeHit(object, start, end, sweep, radius)) continue;
      if (cuts) {
        const local = (point: Vector) => ({ x: point.x - object.x, y: point.y - object.y });
        const before = cuts.get(id) ?? [object.points!];
        const reach = radius + (object.strokeWidth ?? 2.5) / 2;
        const pieces = before.flatMap(piece => cutStroke(piece, local(start), local(end), reach) ?? [piece]);
        if (pieces.length === before.length && pieces.every((piece, index) => piece === before[index])) continue;
        // Un passage tient dans un seul lot, pour s’annuler d’un coup : au-delà, la gomme ne prend plus rien.
        const next = written + Math.max(1, pieces.length) - (cuts.has(id) ? Math.max(1, before.length) : 0);
        if (next > MAX_INTERACTION_CHANGES) continue;
        written = next;
        cuts.set(id, pieces as Point[][]);
      }
      // Le premier état touché reste la référence : une coupe calculée sur lui ne vaut plus si une autre personne change le tracé pendant le passage.
      if (!action.hits.has(id)) action.hits.set(id, object);
      changed = true;
    }
    if (changed) requestDraw();
  }

  function selectTarget(target: BoardObject, selectedIds: string[], toggle: boolean) {
    const members = target.groupId ? objectGroups.current.get(target.groupId)?.members : undefined;
    if (!members || members.size < 2) {
      const selected = selectedIds.includes(target.id);
      if (!toggle) return selected ? selectedIds : [target.id];
      return selected ? selectedIds.filter((id) => id !== target.id) : [...selectedIds, target.id];
    }
    const selected = new Set(selectedIds);
    const entireGroupSelected = [...members].every((id) => selected.has(id));
    if (!toggle) return entireGroupSelected ? selectedIds : [...members];
    return entireGroupSelected ? selectedIds.filter((id) => !members.has(id)) : [...new Set([...selectedIds, ...members])];
  }

  function expandGroups(objects: BoardObject[], selectedIds: string[]) {
    const selection = new Set(selectedIds);
    const expanded = new Set<string>();
    for (const object of objects) {
      selection.add(object.id);
      const group = object.groupId;
      if (!group || expanded.has(group)) continue;
      expanded.add(group);
      for (const id of objectGroups.current.get(group)?.members ?? []) selection.add(id);
    }
    return [...selection];
  }

  /** Un nœud de carte mentale part avec tous ses descendants, repliés compris. */
  function withMindMapBranches(ids: string[]) {
    if (current.current.notePermissions || !ids.some(id => isMindMapNode(objectsById.current.get(id)))) return ids;
    const branch = mindMapBranchIds(current.current.layoutObjects ?? previousObjects.current, ids);
    return branch.size === ids.length ? ids : [...branch];
  }

  const wholeBoard = useRef<{ objects?: readonly BoardObject[]; byId: Map<string, BoardObject> }>({ byId: new Map() });
  /** Objet du tableau, même replié avec sa branche. */
  function boardObject(id: string) {
    const shown = objectsById.current.get(id);
    const { layoutObjects } = current.current;
    if (shown || !layoutObjects) return shown;
    if (wholeBoard.current.objects !== layoutObjects) wholeBoard.current = { objects: layoutObjects, byId: new Map(layoutObjects.map(object => [object.id, object])) };
    return wholeBoard.current.byId.get(id);
  }

  function prepareFrameMove(ids: string[], nestingFrame?: BoardObject) {
    if (!nestingFrame && !ids.some(id => objectsById.current.get(id)?.type === 'frame')) return undefined;
    const layoutObjects = current.current.layoutObjects ?? previousObjects.current;
    const selected = new Set(ids);
    if (!nestingFrame && !layoutObjects.some(object => object.frameParentId && selected.has(object.frameParentId))) return undefined;
    const hidden = current.current.layoutObjects ? hiddenMembersOfSelectedGroups(layoutObjects, previousObjects.current, ids) : [];
    return frameMoveSelection(layoutObjects, hidden.length ? [...ids, ...hidden.map(object => object.id)] : ids);
  }

  /** Grille qui range cet objet. Sous les post-it, les autres objets se manient comme dans une zone libre. */
  function gridAreaParent(object: BoardObject) {
    if (object.type !== 'sticky' && current.current.gridOthers) return undefined;
    const parent = object.frameParentId ? objectsById.current.get(object.frameParentId) : undefined;
    return isGridArea(parent) ? parent : undefined;
  }

  function gridAreaAt(point: Vector) {
    const { notePermissions, freeNotesOverGrids = Boolean(notePermissions) } = current.current;
    const objects = orderedObjects.current;
    for (let index = objects.length - 1; index >= 0; index -= 1) {
      const object = objects[index];
      // A visitor can only create a free note. Never preview or request membership in a grid.
      if (isGridArea(object) && contains(bounds(frameBox(object)), point)) {
        return freeNotesOverGrids && !object.locked ? undefined : object;
      }
    }
  }

  function doubleClickPaper(point: Vector, area: ReturnType<typeof gridAreaAt>) {
    const { getStickySizeForDoubleClick, canReuseStickyPaper, linkedCopyIds, gridAreaControls } = current.current;
    const size = getStickySizeForDoubleClick?.();
    if (area?.locked || !canReuseStickyPaper?.()) return size;
    const camera = viewport.current;
    const { width, height } = dimensions.current;
    const view = sceneView(camera, width, height, 0);
    return nearbyStickyPaper(point, orderedObjects.current, {
      size, linkedCopyIds, isFreeArea: id => !isGridArea(objectsById.current.get(id)),
      grid: area && { id: area.id, roundNotes: !!gridAreaControls?.roundNotes, noteAppearance: !!gridAreaControls?.noteAppearance },
      isVisible: object => objectIsVisible(object, view, objectsById.current, camera.zoom),
    }) ?? size;
  }

  function createStickyOnCanvas(point: Vector, note: BoardObject, origin?: 'double-click'): 'grid' | 'canvas' | false {
    const { gridAreaControls, onOperation, onSelection, onInteractionError } = current.current;
    const area = gridAreaAt(point);
    if (origin === 'double-click') {
      Object.assign(note, doubleClickPaper(point, area));
      const { snapToGrid } = current.current;
      const corner = { x: point.x - note.w / 2, y: point.y - note.h / 2 };
      Object.assign(note, snapToGrid ? snapGridPoint(corner, visibleGridSpacing(viewport.current.zoom)) : corner);
    }
    if (current.current.placePrivateNote) return current.current.placePrivateNote(note) ? 'canvas' : false;
    if (area) {
      if (area.locked) onInteractionError?.(t('Cette zone en grille est verrouillée.'));
      else if (!gridAreaControls?.createNote) {
        onInteractionError?.(t('La zone en grille n’est pas prête à recevoir un nouveau post-it.'));
      } else if (note.shape === 'ellipse' && !gridAreaControls.roundNotes) {
        onInteractionError?.(t('Cette version du tableau crée les post-it ronds hors des zones en grille.'));
      } else {
        // La note s’ouvre à la réponse du serveur : d’ici là, la frappe ne doit pas aller à l’objet choisi avant.
        if (current.current.selectedIds.length) flushSync(() => onSelection([]));
        let created = true;
        const failed = () => typing.giveUp(note.id);
        typing.expect(note.id);
        whenWritable({ ids: [area.id, ...area.gridArea.noteIds], confirmed: true, grid: true, dropped: failed }, () => fromReceived(() => {
          const grid = objectsById.current.get(area.id);
          created = Boolean(isGridArea(grid) && current.current.gridAreaControls?.edit({ kind: 'create-note', source: grid, note, failed,
            index: gridAreaInsertionIndex(gridAreaNotes(grid), point, grid) }));
          if (created) initialViewEstablished.current = true;
          else failed();
          return created;
        }), () => ({ changes: new Map(), ghosts: [note] }));
        if (created) return 'grid';
      }
      return false;
    }
    if (onOperation({ id: crypto.randomUUID(), kind: 'create', object: note }) === false) return false;
    initialViewEstablished.current = true;
    onSelection([note.id]);
    beginEditing(note);
    return 'canvas';
  }

  /** Un post-it neuf au milieu d’une cellule ; la ligne et la colonne s’ajustent ensuite à lui. */
  function noteInCell(tableId: string, { row, column }: TableCell) {
    const table = objectsById.current.get(tableId);
    if (!canWriteCells(table)) return;
    const cell = layoutTable(table, bounds(table)).cells.find(entry => entry.row <= row && row < entry.row + entry.rows && entry.column <= column && column < entry.column + entry.columns);
    if (!cell) return;
    const center = rotateShapePoint(table, { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 });
    const note = { ...createCanvasSticky(center), ...current.current.getStickySizeForDoubleClick?.() };
    Object.assign(note, cascade({ x: center.x - note.w / 2, y: center.y - note.h / 2 }, 16), table.layer ? { layer: table.layer } : undefined);
    current.current.tableCells?.change(null);
    createStickyOnCanvas({ x: note.x + note.w / 2, y: note.y + note.h / 2 }, note);
  }

  /** Des notes ajoutées à la même cellule s’y décalent en cascade au lieu de se superposer. */
  function cascade(corner: Vector, step: number) {
    const taken = orderedObjects.current;
    let next = corner;
    for (let attempt = 0; attempt < 40 && taken.some(({ x, y }) => Math.abs(x - next.x) < 1 && Math.abs(y - next.y) < 1); attempt++) {
      next = { x: next.x + step, y: next.y + step };
    }
    return next;
  }

  function writeSticky(choice: StickyChoice) {
    if (editing.current) {
      typing.afterSave(() => { writeSticky(choice); return true; });
      return;
    }
    // La vue revient peut-être encore de la note précédente : la suivante se pose au centre de la vue d’arrivée.
    let before = cameraTarget('command');
    if (cameraMotion.current) setCamera(before);
    const seen = shownArea();
    // Un téléphone n’ouvre son clavier que si le champ prend le curseur pendant le geste.
    flushSync(() => placePaletteSticky(choice, undefined, true, true));
    const note = (editing.current as Edit | null)?.object;
    // Plus de place dans la vue : après la saisie, on reste près de la note au lieu de revenir là où elle ne se voit pas.
    if (note && !inside(seen, note)) before = cameraTarget('command');
    if (note?.type === 'sticky') closeUp.approach(note, before, { ...dimensions.current, top: freeArea().y });
  }

  function placeFromPanel({ w, h, contained, gathers, whole, line, refusal, create }: CanvasPlacement, position: PlacementPointer | undefined, commit: boolean) {
    const canvas = surface.current;
    const { canEdit, prototypeLink, notePlacement, stickySketchMode, navigationFrame, canvasBounds, snapToGrid,
      onInteractionError } = current.current;
    if (!canvas || !canEdit || prototypeLink || notePlacement || stickySketchMode || editing.current || interaction.current
      || activePointer.current !== null || touchGesture.current.navigating) return;
    if (position && canvas.ownerDocument.elementFromPoint(position.clientX, position.clientY) !== canvas) return;
    const camera = viewport.current;
    const { width, height } = dimensions.current;
    const point = toWorld(position ? localPoint(position, canvas) : { x: width / 2, y: height / 2 }, camera);
    const spacing = snapToGrid ? visibleGridSpacing(camera.zoom) : 0;
    const origin = { x: point.x - w / 2, y: point.y - h / 2 };
    const aligned = spacing ? snapGridPoint(origin, spacing) : origin;
    const limit = navigationFrame ?? (contained ? canvasBounds : activeBoardBounds());
    const corner = position ? aligned : beside(aligned, { w, h }, spacing, limit, { zones: contained, gathers, line });
    if (limit && (position && !canvasBoundsContainPoint(limit, point) || !canvasBoundsContainTarget(limit, { ...corner, w, h }))) {
      if (commit) onInteractionError?.(refusal);
      return;
    }
    if (!commit) {
      if (!current.current.viewLocked) stopCameraMotion();
      return { ...toScreen(corner, camera), width: w * camera.zoom, height: h * camera.zoom };
    }
    // Un premier objet ne doit pas recentrer la vue sous le pointeur qui vient de le déposer.
    const viewed = initialViewEstablished.current;
    initialViewEstablished.current = true;
    if (create(corner)) {
      manualNavigation();
      approachPlaced({ ...corner, w, h }, corner !== aligned || Boolean(whole && !position && (w > shownArea().w || h > shownArea().h)));
    } else initialViewEstablished.current = viewed;
  }

  /** L’outil choisi attend un clic ; au clavier, `Entrée` pose la même chose au milieu de la vue, sans cacher personne. */
  function placeArmedTool() {
    const canvas = surface.current;
    const { tool, shape, canEdit, notePermissions, workshopCreation, navigationFrame, canvasBounds, prototypeLink, notePlacement, onCreationShortcut, onToolChange } = current.current;
    if (!canvas || !canEdit || editing.current || interaction.current || activePointer.current !== null || touchGesture.current.navigating || prototypeLink || notePlacement || workshopCreation?.allows(tool as DrawableObjectType) === false) return;
    if (tool === 'line' || tool === 'connector') {
      if (onCreationShortcut?.(tool, toWorld({ x: dimensions.current.width / 2, y: dimensions.current.height / 2 }, viewport.current))) onToolChange('select');
      return;
    }
    const type = tool as DrawableObjectType;
    const id = crypto.randomUUID();
    const origin = { x: 0, y: 0 };
    const object = makeObject(type, id, origin, origin, [origin], true, shape);
    const { w, h } = type === 'frame' ? { ...object, ...fitToView(object, undefined, navigationFrame ?? canvasBounds) } : object;
    placeFromPanel({ w, h, contained: type === 'frame', gathers: type === 'frame', line: type === 'arrow', refusal: t('Déposez l’objet à l’intérieur du canevas.'), create: corner => {
      const action: WritingGesture = { kind: 'create', id, type, start: corner, end: corner, path: [corner],
        shapeEpoch: basicShape(type) ? notePermissions?.basicShapesEpoch : undefined };
      const released = { zoom: viewport.current.zoom, selection: current.current.selectedIds.join(), tool, since: undefined, tapped: null };
      const apply = () => latestCommands.current.applyGesture(action, { button: 0, clientX: 0, clientY: 0, ctrlKey: false, metaKey: false, altKey: false,
        shiftKey: false, pointerType: 'mouse' }, canvas, false, released);
      const writes = gestureWrites(action);
      whenWritable(writes, writes ? () => fromReceived(apply) : apply, () => heldGesture(action));
      return true;
    } }, undefined, true);
  }

  function placePaletteText(choice: TextChoice, position: PlacementPointer | undefined, commit: boolean, direct = false) {
    const canvas = surface.current;
    const { tool, toolPanel, canEdit, keyboardCreation, prototypeLink, notePlacement, stickySketchMode, navigationFrame,
      snapToGrid, onPlaceText, onPaletteChoice, onToolPanelClose, onInteractionError } = current.current;
    if (!canvas || !direct && tool !== 'text' && toolPanel !== 'text' || !canEdit || !keyboardCreation || !onPlaceText || prototypeLink || notePlacement || stickySketchMode
      || editing.current || interaction.current || activePointer.current !== null || touchGesture.current.navigating) return;
    if (position && canvas.ownerDocument.elementFromPoint(position.clientX, position.clientY) !== canvas) return;
    const camera = viewport.current;
    const { width, height } = dimensions.current;
    const point = toWorld(position ? localPoint(position, canvas) : { x: width / 2, y: height / 2 }, camera);
    const size = createCanvasObjectAt(point, choice, 0, roomForText(isCompactBoard() ? { width, zoom: camera.zoom } : undefined));
    const origin = { x: point.x - size.w / 2, y: point.y - size.h / 2 };
    const spacing = snapToGrid ? visibleGridSpacing(camera.zoom) : 0;
    const aligned = spacing ? snapGridPoint(origin, spacing) : origin;
    const limit = navigationFrame ?? activeBoardBounds();
    // Un paragraphe s’allonge en s’écrivant : il cherche une place de trois lignes, pour ne pas grandir sur son voisin.
    const corner = position ? aligned : beside(aligned, { w: size.w, h: size.h * (choice === 'paragraph' ? 3 : 1) }, spacing, limit);
    if (limit && (position && !canvasBoundsContainPoint(limit, point) || !canvasBoundsContainPoint(limit, corner))) {
      if (commit) onInteractionError?.(t('Déposez le texte à l’intérieur du canevas.'));
      return;
    }
    if (commit) {
      manualNavigation();
      onPaletteChoice?.({ text: choice });
      // Comme les autres panneaux, celui du texte ne revient pas après la saisie.
      if (onPlaceText(corner, choice)) {
        onToolPanelClose?.();
        approachPlaced({ ...corner, w: size.w, h: size.h }, corner !== aligned);
      }
      return;
    }
    return { ...toScreen(corner, camera), width: size.w * camera.zoom, height: size.h * camera.zoom };
  }

  function placePaletteComment(pointer: PlacementPointer | undefined, commit: boolean) {
    const canvas = surface.current;
    const { tool, onPlaceComment, onToolPanelClose, onInteractionError } = current.current;
    if (!canvas || !onPlaceComment || editing.current || interaction.current || activePointer.current !== null || touchGesture.current.navigating) return;
    const { width, height } = dimensions.current;
    const center = toWorld({ x: width / 2, y: height / 2 }, viewport.current);
    const aim: CommentAim | undefined = pointer ? aimComment(pointer)
      : pointInCanvas(center) ? { place: { position: commentPoint(center) } } : undefined;
    if (commit) {
      if (aim) {
        manualNavigation();
        onPlaceComment(aim.place);
        onToolPanelClose?.();
      } else if (!pointer || tool === 'comment') onInteractionError?.(t('Posez le commentaire à l’intérieur du canevas.'));
      return;
    }
    if (!aim || !pointer) return;
    const size = 36;
    const { x, y } = localPoint(pointer, canvas);
    return { ...pointPinSpot({ x, y }, size), width: size, height: size, target: aim.box };
  }

  function placePaletteSticky(choice: StickyChoice, position: PlacementPointer | undefined, commit: boolean, direct = false) {
    const canvas = surface.current;
    const { tool, toolPanel, canEdit, keyboardCreation, prototypeLink, notePlacement, stickySketchMode, navigationFrame,
      snapToGrid, onToolChange, onPaletteChoice, onToolPanelClose, onInteractionError } = current.current;
    const visitor = current.current.notePermissions;
    const allowed = visitor ? visitor.stickyEpoch && visitor.stickyEpoch === stickyEpoch && (!choice.shape || visitor.roundNotes) : keyboardCreation;
    if (!allowed) return;
    if (!canvas || !direct && tool !== 'sticky' && toolPanel !== 'sticky' || !canEdit || prototypeLink || notePlacement || stickySketchMode
      || editing.current || interaction.current || activePointer.current !== null || touchGesture.current.navigating) return;
    if (position && canvas.ownerDocument.elementFromPoint(position.clientX, position.clientY) !== canvas) return;
    const camera = viewport.current;
    const { width, height } = dimensions.current;
    const point = toWorld(position ? localPoint(position, canvas) : { x: width / 2, y: height / 2 }, camera);
    const origin = { x: point.x - choice.w / 2, y: point.y - choice.h / 2 };
    const spacing = snapToGrid ? visibleGridSpacing(camera.zoom) : 0;
    // Une note privée ne se range pas dans une grille : posée sans viser, elle évite ce qui s’y trouve.
    const area = current.current.placePrivateNote ? undefined : gridAreaAt(point);
    const limit = navigationFrame ?? activeBoardBounds();
    const aligned = spacing ? snapGridPoint(origin, spacing) : origin;
    const corner = position || area ? aligned : beside(aligned, choice, spacing, limit);
    if (limit && ((position || area) && !canvasBoundsContainPoint(limit, point) || !area && !canvasBoundsContainTarget(limit, { ...corner, ...choice }))) {
      if (commit) onInteractionError?.(t('Déposez le post-it à l’intérieur du canevas.'));
      return;
    }
    if (commit) {
      onPaletteChoice?.({ sticky: choice });
      if (createStickyOnCanvas(point, { ...createCanvasSticky(corner, choice.color), ...choice })) {
        manualNavigation();
        // Grid insertion checks the original tool and canvas focus before opening the editor on acknowledgement.
        if (area) canvas.focus({ preventScroll: true });
        else if (tool !== 'select') onToolChange('select');
        onToolPanelClose?.();
        approachPlaced({ ...corner, w: choice.w, h: choice.h }, corner !== aligned);
      }
      return;
    }
    let preview = corner;
    if (area) {
      if (area.locked) return;
      const notes = gridAreaNotes(area);
      const index = gridAreaInsertionIndex(notes, point, area);
      notes.splice(index, 0, { ...corner, ...choice, type: 'sticky', id: '' });
      preview = layoutGridArea(area, notes).placements[index];
    }
    return { ...toScreen(preview, camera), width: choice.w * camera.zoom, height: choice.h * camera.zoom };
  }

  function gridAreaNotes(area: GridAreaObject, excludedId?: string) {
    return area.gridArea.noteIds.flatMap(id => {
      const note = id === excludedId ? undefined : objectsById.current.get(id);
      return note ? [note] : [];
    });
  }

  function gridResizeLayout(area: GridAreaObject, right: number) {
    const others = othersOf(objectsById.current.values(), area.id);
    const w = Math.max(1, right - area.x, Math.min(area.w, widthOfOthers(area, others)));
    const notes = gridAreaNotes(area);
    const { below } = layoutGridArea({ ...area, w }, notes);
    const carried = carriedOthers(others, { x: area.x, below: layoutGridArea(area, notes).below }, { x: area.x, below });
    const layout = layoutGridArea({ ...area, w }, notes, carried);
    return { ...layout, placements: [...layout.placements, ...carried] };
  }

  function areaGesturesActive() {
    const { areaBatches, notePermissions, onOperations } = current.current;
    return Boolean(areaBatches && onOperations && !notePermissions);
  }

  function currentAreas() {
    const { layoutObjects, linkedCopyIds, areaGrids, gridOthers, gridBlocks, areaLockedContent, tableContents } = current.current;
    return boardAreaScene(layoutObjects ?? previousObjects.current, object => Boolean(linkedCopyIds?.has(object.id)), areaGrids, gridOthers, areaLockedContent, tableContents, false, gridBlocks);
  }

  /** Relève tout ce que le geste emporte. Les zones en grille et leurs notes ont leur propre commande. */
  function observeAreaDrag(ids: readonly string[], known?: ReadonlySet<string>) {
    if (!areaGesturesActive() || !ids.length || ids.some(id => {
      const object = boardObject(id);
      return !object || isGridArea(object) || gridAreaParent(object);
    })) return undefined;
    return prepareAreaDrag(currentAreas(), ids, known);
  }

  const movesByArea = ({ parents, places, wide }: AreaDrop) => Boolean(parents.size || places || wide);

  /** Hors des gestes de zone, comme en mode privé, un tableau emporte quand même ce qui est posé dessus et peut bouger. */
  function withTableContents(ids: string[]) {
    if (current.current.notePermissions || areaGesturesActive() || !ids.some(id => objectsById.current.get(id)?.type === 'table')) return ids;
    const contents = tableContents(currentAreas());
    return [...new Set([...ids, ...ids.flatMap(id => (contents.get(id) ?? []).flatMap(unit => unit.locked ? [] : unit.objects.map(object => object.id)))])];
  }

  /** Objets que ce déplacement de zones touche s’il part maintenant : ce qu’elles emportent, et ce qu’elles couvrent à l’arrivée. */
  function touchedByAreas(ids: readonly string[], dx: number, dy: number, keepParent: boolean, known: ReadonlySet<string>) {
    const area = observeAreaDrag(ids, known);
    return area?.ok ? [...area.drag.moving, ...resolveAreaDrag(area.drag, dx, dy, keepParent).parents.keys()] : [];
  }

  function dropArea({ ids, drag }: { ids: string[]; drag: AreaDrag }, dx: number, dy: number, keepParent: boolean, since?: number) {
    const { onOperation, onOperations, onInteractionError } = current.current;
    // Le contenu d’une zone a pu changer pendant le geste : ce qui lui appartient maintenant part avec elle.
    const latest = prepareAreaDrag(currentAreas(), ids, drag.moving);
    if (!latest.ok) return onInteractionError?.(latest.error.message);
    const { objects, scene } = latest.drag;
    if (ids.some(id => {
      const [before, after] = [drag.scene.objects.get(id), scene.objects.get(id)];
      return !before || !after || !stillPlaced(before, after, since);
    })) return onInteractionError?.(t('La sélection a changé pendant le déplacement. Faites-la glisser de nouveau.'));
    // La liaison est tombée pendant le geste, ou les zones se sont fermées : tout part avec son contenu, comme déplacé hors ligne.
    if (!current.current.areaBatches) {
      moveSelection(withTableContents(ids), dx, dy);
      return;
    }
    const drop = resolveAreaDrag(latest.drag, dx, dy, keepParent);
    const updates = areaUpdates(scene.objects, drop.parents,
      new Map(objects.map(({ id, x, y }) => [id, drop.places?.get(id) ?? { x: x + dx, y: y + dy }])));
    if (!updates.ok) return onInteractionError?.(updates.error.message);
    if (drop.wide) onInteractionError?.(wideForGridNotice());
    if (drop.crowded) onInteractionError?.(t('Cette zone est pleine : elle réunit déjà {count} objets.', { count: areaMemberLimit }));
    const operations: BoardOperation[] = updates.operations.map(operation => ({ id: crypto.randomUUID(), ...operation }));
    if (operations.length > 1) onOperations?.(operations, true);
    else if (operations.length) onOperation(operations[0]);
  }

  /** Une zone redimensionnée rend les objets qui en sortent et prend ceux qu’elle couvre. */
  function commitAreaResize(area: BoardObject, geometry: FrameBounds, intent?: Parameters<CanvasProps['onOperation']>[1]) {
    const { onOperation, onOperations, onInteractionError } = current.current;
    const areas = currentAreas();
    const drop = resizeArea(areas, area, geometry);
    const updates = areaUpdates(areas.objects, drop.parents, new Map([[area.id, geometry]]));
    if (!updates.ok) return onInteractionError?.(updates.error.message);
    if (drop.crowded) onInteractionError?.(t('Cette zone est pleine : elle réunit déjà {count} objets.', { count: areaMemberLimit }));
    const operations: BoardOperation[] = updates.operations.map(operation => ({ id: crypto.randomUUID(), ...operation }));
    if (operations.length > 1) onOperations?.(operations, true);
    else onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: area.id, patch: geometry }, intent);
  }

  /** Un objet que le plan masque n’est pas dans les objets affichés. */
  const isShown = (id: string) => objectsById.current.has(id);

  const coverDrop = (grid: GridAreaObject, areas: AreaScene): AreaDrop => {
    const { takenIds, crowded } = coveredByGrid(areas, grid, isShown);
    return { parents: new Map([...takenIds].map(id => [id, grid.id])), targetIds: new Set(takenIds.size ? [grid.id] : []), takenIds, crowded };
  };

  /** Place ou agrandit une grille, qui prend du même coup les post-it qu’elle recouvre. */
  function placeGrid(source: GridAreaObject, geometry: Pick<FrameBounds, 'x' | 'y' | 'w'>, takes: boolean) {
    const { gridAreaControls, onInteractionError } = current.current;
    const cover = takes ? coveredByGrid(currentAreas(), { ...source, ...geometry }, isShown) : undefined;
    if (cover?.crowded) onInteractionError?.(t('Cette grille est pleine : elle range déjà {count} post-it.', { count: gridAreaLimit }));
    gridAreaControls?.edit({ kind: 'geometry', source, geometry, ...(cover?.takenIds.size && { noteIds: cover.noteIds }) });
  }

  /** Zones qui recevront des objets si le geste s’arrête ici, et objets concernés. */
  function areaPreview(action: Interaction | null): AreaDrop | undefined {
    if (action?.kind === 'move' && (action.area || isGridArea(action.gridDrag?.source))) {
      const x = action.end.x - action.start.x;
      const y = action.end.y - action.start.y;
      if (Math.hypot(x, y) * viewport.current.zoom <= 3) return undefined;
      const keepParent = Boolean(action.keepParent);
      if (action.drop?.x !== x || action.drop.y !== y || action.drop.keepParent !== keepParent) {
        const { area, gridDrag } = action;
        const grid = gridDrag?.source;
        const result = isGridArea(grid) ? keepParent ? undefined : coverDrop({ ...grid, x: grid.x + x, y: grid.y + y }, gridDrag!.areas ??= currentAreas())
          : resolveAreaDrag(area!.drag, x, y, keepParent);
        if (!result) return undefined;
        action.drop = { x, y, keepParent, result };
      }
      return action.drop.result;
    }
    if (action?.kind === 'resize' && isGridArea(action.object) && action.end !== action.grip) {
      const { w, h } = gridResizeLayout(action.object, action.end.x);
      return coverDrop({ ...action.object, w, h }, action.areas ??= currentAreas());
    }
    if (action?.kind === 'resize' && action.areas && action.end !== action.grip) {
      const { x, y, w, h } = { ...action.object, ...resizedGeometry(action) };
      return resizeArea(action.areas, action.object, { x, y, w, h });
    }
    if (action?.kind === 'create' && action.type === 'frame' && areaGesturesActive() && !isCreationClick(action, viewport.current.zoom)) {
      action.areas ??= currentAreas();
      const box = dragBox(action.start, action.end);
      return createArea(action.areas, { id: action.id, type: 'frame', x: box.x, y: box.y, w: box.width, h: box.height }, undefined, movedObjects(waiting.current.held));
    }
  }

  const landings = useRef<{ action: Interaction; source: readonly BoardObject[]; dx: number; dy: number; scene: AreaScene; found: ReturnType<typeof landingOnTables> } | undefined>(undefined);
  function tableLandings(action: Extract<Interaction, { kind: 'move' }>, zoom: number) {
    const dx = action.end.x - action.start.x, dy = action.end.y - action.start.y;
    if (!current.current.tableContents || !areaGesturesActive() || Math.hypot(dx, dy) * zoom <= 3) return;
    // Une image demande trois fois la même réponse : elle ne change qu’avec le geste ou le plan.
    const source = current.current.layoutObjects ?? previousObjects.current, last = landings.current;
    if (last?.action === action && last.source === source && last.dx === dx && last.dy === dy) return last.found;
    const scene = last?.source === source ? last.scene : currentAreas();
    const found = landingOnTables(scene, new Map(action.ids.flatMap(id => {
      const object = scene.objects.get(id);
      return object ? [[id, { x: object.x + dx, y: object.y + dy }] as const] : [];
    })));
    landings.current = { action, source, dx, dy, scene, found };
    return found;
  }

  /** La vue Colonnes laisse voir l’objet glissé et montre la colonne où il ira. */
  function aimLanes(action: Interaction | null, zoom: number) {
    const landings = action?.kind === 'move' ? tableLandings(action, zoom)?.landings.filter(({ table }) => showsLanes(table)) ?? [] : [];
    const tables = new Set(landings.map(({ table }) => table.id));
    const lanes = new Set(landings.slice(0, 20).map(({ table, center }) => laneAt(table.id, center)));
    for (const view of dynamicLayer.current?.children ?? []) {
      const receives = tables.has((view as HTMLElement).dataset.table!);
      if (!receives && !view.hasAttribute('data-receiving')) continue;
      view.toggleAttribute('data-receiving', receives);
      for (const lane of view.querySelectorAll<HTMLElement>('[data-lane]')) lane.toggleAttribute('data-aimed', lanes.has(lane));
    }
  }

  /** Cellules qui recevront les objets glissés s’ils sont lâchés ici. */
  function drawCellTargets(context: CanvasRenderingContext2D, action: Extract<Interaction, { kind: 'move' }>, zoom: number) {
    const landings = tableLandings(action, zoom)?.landings;
    if (!landings || landings.length > 20) return;
    const seen = new Set<string>();
    for (const { table, center } of landings) {
      if (showsLanes(table)) continue;
      const local = tablePoint(table, center);
      const cell = layoutTable(table, bounds(table)).cells.find(entry => contains(entry, local));
      if (!cell || seen.has(`${table.id}:${cell.row}:${cell.column}`)) continue;
      seen.add(`${table.id}:${cell.row}:${cell.column}`);
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([right, bottom]) => rotateShapePoint(table, { x: cell.x + cell.width * right, y: cell.y + cell.height * bottom }));
      context.save();
      context.globalAlpha = 1;
      context.beginPath();
      corners.forEach(({ x, y }, index) => index ? context.lineTo(x, y) : context.moveTo(x, y));
      context.closePath();
      context.strokeStyle = selectionColor;
      context.lineWidth = 3 / zoom;
      context.stroke();
      context.restore();
    }
  }

  /** Contour bleu de la zone de destination, objets pris teintés en bleu. */
  function drawAreaPreview(context: CanvasRenderingContext2D, drop: AreaDrop, objects: Map<string, BoardObject>, view: Box, zoom: number) {
    context.save();
    context.globalAlpha = 1;
    context.setLineDash([]);
    context.fillStyle = selectionColor;
    // La teinte remplace la couleur de l’objet et garde son texte lisible : posée par-dessus, elle grisait le jaune.
    const tint = (fill: () => void) => {
      // Sur un fond transparent, « color » peindrait un bleu opaque : du blanc passe d’abord dessous.
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      fill();
      context.fillStyle = selectionColor;
      context.globalCompositeOperation = 'color';
      fill();
      context.globalCompositeOperation = 'source-over';
      context.globalAlpha = .25;
      fill();
    };
    for (const id of drop.takenIds) {
      const object = objects.get(id);
      if (!object || object.type === 'frame' || !objectIsVisible(object, view, objects, zoom)) continue;
      if (lineObject(object) || object.type === 'pen') {
        drawObject(context, { ...object, stroke: selectionColor, color: selectionColor, opacity: .6 }, objects, false, makeImage, zoom);
        continue;
      }
      context.save();
      const angle = shapeRotationDegrees(object);
      if (angle) rotateContext(context, object.x + object.w / 2, object.y + object.h / 2, angle);
      if (object.type === 'text' || object.type === 'sticky' && object.shape !== 'ellipse') {
        tint(() => context.fillRect(object.x, object.y, object.w, object.h));
      } else {
        shapePath(context, object, bounds(object));
        tint(() => context.fill());
      }
      context.restore();
    }
    context.strokeStyle = selectionColor;
    context.lineWidth = 3 / zoom;
    for (const id of drop.targetIds) {
      const area = objects.get(id);
      if (!area) continue;
      const { x, y, w, h } = frameBox(area);
      context.strokeRect(x, y, w, h);
    }
    context.restore();
  }

  function observeGridDrag(source: BoardObject, ids: readonly string[]): GridDrag | undefined {
    const { gridAreaControls, linkedCopyIds } = current.current;
    if (!gridAreaControls || ids.length !== 1 || linkedCopyIds?.has(source.id)
      || (!isGridArea(source) && !canOrganizeGridNote(source))) return undefined;
    return { source, candidates: previousObjects.current.filter(isGridArea).map(area => area.id) };
  }

  function gridDropPreview(drag: GridDrag, dx: number, dy: number, keepParent: boolean) {
    const { source } = drag;
    if (source.type !== 'sticky') return undefined;
    const target = { x: source.x + dx + source.w / 2, y: source.y + dy + source.h / 2 };
    let area: GridAreaObject | undefined;
    const original = gridAreaParent(source);
    for (const id of keepParent ? original ? [original.id] : [] : drag.candidates) {
      const candidate = objectsById.current.get(id);
      if (!isGridArea(candidate) || candidate.locked) continue;
      // Agrandie par l’aperçu, la grille se vise à la taille montrée.
      const shown = id === drag.preview?.areaId ? { ...candidate, ...drag.preview.size } : candidate;
      if (!contains(bounds(frameBox(shown)), target)) continue;
      if (!area || candidate.w * candidate.h < area.w * area.h) area = candidate;
    }
    if (!area) return undefined;
    // Lâché dans une zone posée sous les post-it de la grille, il entre dans cette zone.
    const place = bounds({ ...source, x: source.x + dx, y: source.y + dy });
    const surface = area.w * area.h;
    if (!keepParent && othersOf(objectsById.current.values(), area.id).some(frame => frame.type === 'frame' && !frame.locked && frame.w * frame.h < surface
      && place.x >= frame.x && place.y >= frame.y && place.x + place.width <= frame.x + frame.w && place.y + place.height <= frame.y + frame.h)) return undefined;
    const notes = gridAreaNotes(area, source.id);
    const index = gridAreaInsertionIndex(notes, target, area);
    // Un dépôt que la grille refusera n’écarte rien.
    const refused = notes.length >= gridAreaLimit || !notes.every(canOrganizeGridNote);
    notes.splice(index, 0, source);
    const others = othersOf(objectsById.current.values(), area.id).filter(({ id }) => id !== source.id);
    const carried = carriedOthers(others, { x: area.x, below: layoutGridArea(area, gridAreaNotes(area)).below },
      { x: area.x, below: layoutGridArea(area, notes).below });
    const { w, h, placements } = layoutGridArea(area, notes, carried);
    const position = placements[index];
    return { areaId: area.id, index, expectedArea: gridAreaSnapshot(area), box: { x: position.x, y: position.y, width: source.w, height: source.h },
      ...(refused ? { size: { w: area.w, h: area.h }, places: [] } : { size: { w, h }, places: [...placements.filter(({ id }) => id !== source.id), ...carried.map(({ id, x, y }) => ({ id, x, y }))] }) };
  }

  function finishGridDrag(drag: GridDrag, dx: number, dy: number, keepParent: boolean, since?: number) {
    const { gridAreaControls, layoutObjects, onInteractionError } = current.current;
    // Le point visé est celui du geste ; la grille et la note, celles d’à présent.
    const source = latestOwn(drag.source, since);
    // Une zone passée en grille pendant le geste reçoit aussi la note.
    const candidates = previousObjects.current.filter(isGridArea).map(area => area.id);
    const preview = gridDropPreview({ ...drag, candidates, source: { ...source, x: drag.source.x, y: drag.source.y } }, dx, dy, keepParent);
    const original = gridAreaParent(source);
    if (!isGridArea(source) && !original && !preview) return false;
    if (!gridAreaControls || gridAreaControls.busy) {
      onInteractionError?.(t('Attendez que la zone soit prête pour reprendre ce déplacement.'));
      return true;
    }
    const x = drag.source.x + dx;
    const y = drag.source.y + dy;
    if (isGridArea(source)) {
      placeGrid(source, { x, y, w: source.w }, !keepParent);
    } else if (preview) {
      gridAreaControls.edit({ kind: 'note', source, destination: { areaId: preview.areaId, index: preview.index,
        expectedArea: preview.expectedArea } });
    } else if (!keepParent) {
      const parent = frameDropParent(layoutObjects ?? previousObjects.current, source, { x, y, w: source.w, h: source.h }, areaLimit());
      if (parent && isHiddenArea(parent.id)) {
        onInteractionError?.(underCoverNotice);
        return true;
      }
      gridAreaControls.edit({ kind: 'note', source, destination: { outside: { x, y, parentId: parent?.id ?? null,
        ...(parent && { frame: { ...frameLayoutGuard(parent), w: parent.w, h: parent.h } }) } } });
    }
    return true;
  }

  /** Plusieurs post-it libres lâchés dans une grille s’y rangent de suite, dans leur ordre de lecture, à partir de la case visée par celui que l’on tient. */
  function enterGridTogether(ids: readonly string[], start: Vector, dx: number, dy: number, since?: number) {
    const { gridAreaControls, linkedCopyIds, onInteractionError } = current.current;
    const notes = ids.map(id => objectsById.current.get(id));
    if (!gridAreaControls || ids.length < 2 || !notes.every(note => note !== undefined && canOrganizeGridNote(note) && !gridAreaParent(note) && !linkedCopyIds?.has(note.id))) return false;
    const held = (notes as BoardObject[]).filter(note => contains(bounds(note), start)).at(-1) ?? notes[0]!;
    const drag = observeGridDrag(held, [held.id]);
    const preview = drag && gridDropPreview(drag, dx, dy, false);
    const area = preview && objectsById.current.get(preview.areaId);
    if (!preview || !isGridArea(area)) return false;
    if (gridAreaControls.busy) onInteractionError?.(t('Attendez que la zone soit prête pour reprendre ce déplacement.'));
    else if ((notes as BoardObject[]).some(note => since !== undefined && current.current.ownWrites?.changedByOthers(note.id, since))) {
      onInteractionError?.(t('La sélection a changé pendant le déplacement. Faites-la glisser de nouveau.'));
    } else {
      const noteIds = [...area.gridArea.noteIds];
      const entering = ([...notes] as BoardObject[]).sort((a, b) => Math.abs(a.y - b.y) < Math.min(a.h, b.h) / 2 ? a.x - b.x : a.y - b.y);
      noteIds.splice(preview.index, 0, ...entering.map(({ id }) => id));
      gridAreaControls.edit({ kind: 'geometry', source: area, geometry: { x: area.x, y: area.y, w: area.w }, noteIds });
    }
    return true;
  }

  /** Objet d’à présent, sauf si une autre personne l’a changé depuis : l’envoi le signale alors. */
  function latestOwn<Source extends BoardObject>(source: Source, since: number | undefined): Source {
    const latest = objectsById.current.get(source.id);
    return latest && since !== undefined && current.current.ownWrites?.changedByOthers(source.id, since) === false ? latest as Source : source;
  }

  const areaLimit = () => current.current.areaBatches ? areaMemberLimit : undefined;

  function canDropFrameObject(source: BoardObject) {
    return source.type !== 'frame' && source.rotationActive !== true && !source.fromId && !source.toId && !Object.hasOwn(source, 'mindMapParentId')
      && !current.current.linkedCopyIds?.has(source.id);
  }

  function observeFrameObject(source: BoardObject) {
    const { frameDropRevision } = current.current;
    if (frameDropRevision === undefined || source.groupId || !canDropFrameObject(source)) return undefined;
    return { source, revision: frameDropRevision };
  }

  function observeFrameSelection(ids: readonly string[]): FrameSelectionObservation | undefined {
    const { frameDropBatches, frameDropRevision, layoutObjects, onOperations } = current.current;
    if (!frameDropBatches || frameDropRevision === undefined || !onOperations || ids.length < 2) return undefined;
    const sources: BoardObject[] = [];
    for (const id of ids) {
      const object = objectsById.current.get(id);
      if (!object || object.type === 'frame') return undefined;
      if (!canMove(object)) continue;
      if (!canDropFrameObject(object)) return undefined;
      sources.push(object);
    }
    if (sources.length < 2 || sources.length > MAX_INTERACTION_CHANGES) return undefined;
    const groups = new Set(sources.flatMap(object => object.groupId ? [object.groupId] : []));
    if (groups.size) {
      const moving = new Set(sources.map(object => object.id));
      for (const group of groups) {
        const members = objectGroups.current.get(group)?.members;
        if (!members || Array.from(members).some(id => !moving.has(id))) return undefined;
      }
      if (layoutObjects && layoutObjects.some(object => object.groupId && groups.has(object.groupId) && !moving.has(object.id))) return undefined;
    }
    return { sources, revision: frameDropRevision };
  }

  function sameDropGeometry(source: BoardObject, latest: BoardObject) {
    return source.type === latest.type && source.x === latest.x && source.y === latest.y && source.w === latest.w && source.h === latest.h
      && (source.rotation ?? 0) === (latest.rotation ?? 0) && (source.groupId ?? null) === (latest.groupId ?? null)
      && (source.frameParentId ?? null) === (latest.frameParentId ?? null);
  }

  /** Toujours là où la personne l’a pris. Ses propres écritures ont pu changer sa hauteur ou sa zone depuis, pas celles d’une autre. */
  function stillPlaced(source: BoardObject, latest: BoardObject, since = pressRevision.current) {
    return sameDropGeometry(source, latest) || source.type === latest.type && source.x === latest.x && source.y === latest.y
      && since !== undefined && current.current.ownWrites?.changedByOthers(source.id, since) === false;
  }

  /** Une autre personne lui a donné une autre place depuis l’appui : appliquer ce geste annulerait le sien. */
  function movedByOthers(source: BoardObject, latest: BoardObject, since: number | undefined) {
    return !sameDropGeometry(source, latest) && since !== undefined && current.current.ownWrites?.changedByOthers(source.id, since) === true;
  }

  /** Une zone que le plan masque garde sa place sans s’afficher : rien n’y entre avant qu’on la révèle. */
  function isHiddenArea(id: string | null) {
    return !objectsById.current.has(id ?? '') && Boolean(current.current.layoutObjects?.some(object => object.id === id));
  }
  function dropWitnessFrames(sourceParentId: string | null, targetParentId: string | null) {
    const frames: BoardObject[] = [];
    for (const id of new Set([sourceParentId, targetParentId])) {
      if (id === null) continue;
      const frame = objectsById.current.get(id);
      if (frame?.type !== 'frame') return undefined;
      frames.push(frame);
    }
    return frames;
  }

  /** Vrai quand des objets posés sous les post-it d’une grille y entrent, s’y déplacent ou en sortent : `moveSelection` règle leur place. */
  function dropsWithGrid(objects: readonly BoardObject[], dx: number, dy: number) {
    const area = current.current.gridOthers ? observeAreaDrag(objects.map(({ id }) => id)) : undefined;
    if (!area?.ok) return false;
    const { places, wide } = resolveAreaDrag(area.drag, dx, dy);
    return Boolean(places || wide) || objects.some(({ frameParentId }) => frameParentId && isGridArea(objectsById.current.get(frameParentId)));
  }

  /** La liaison est tombée pendant le geste : il se garde comme un déplacement fait hors ligne, sans changer de zone, si l’objet n’a pas bougé. */
  function movesWithoutLink(sources: readonly BoardObject[], since?: number) {
    return current.current.frameDropRevision === undefined && sources.every(source => {
      const latest = objectsById.current.get(source.id);
      return latest && canMove(latest) && stillPlaced(source, latest, since);
    });
  }

  function dropFrameSelection(selection: FrameSelectionObservation, ids: string[], dx: number, dy: number, autoParent: boolean, since?: number) {
    const { layoutObjects, onOperations, onInteractionError } = current.current;
    if (movesWithoutLink(selection.sources, since)) return moveSelection(ids, dx, dy);
    const latest = observeFrameSelection(ids);
    // La sélection garde l’ordre des clics, le déplacement celui du tableau : on compare objet par objet, pas rang par rang.
    const placed = new Map(latest?.sources.map(object => [object.id, object]));
    if (!latest || placed.size !== selection.sources.length || !selection.sources.every(object => {
      const now = placed.get(object.id);
      return now && stillPlaced(object, now, since);
    })) {
      return onInteractionError?.(t('La sélection a changé pendant le déplacement. Faites-la glisser de nouveau.'));
    }
    if (autoParent && dropsWithGrid(latest.sources, dx, dy)) return moveSelection(latest.sources.map(({ id }) => id), dx, dy);
    const movement = frameTranslation(latest.sources, { x: dx, y: dy });
    if (!movement.ok) return onInteractionError?.(movement.error.message);
    const parents = autoParent ? selectionFrameDropParents(layoutObjects ?? previousObjects.current, frameDropUnits(latest.sources, dx, dy), areaLimit()) : undefined;
    const operations: BoardOperation[] = [];
    for (const [index, update] of movement.operations.entries()) {
      const source = latest.sources[index];
      const originalParent = update.expectedFrameLayout.parentId;
      const parentId = parents ? parents.get(source.id) ?? null : originalParent;
      const frames = dropWitnessFrames(originalParent, parentId);
      if (!frames) return onInteractionError?.(isHiddenArea(parentId) ? underCoverNotice : t('Une zone du déplacement a changé. Faites glisser la sélection de nouveau.'));
      operations.push({ id: crypto.randomUUID(), ...update, patch: { ...update.patch, ...(parentId !== originalParent && { frameParentId: parentId }) },
        expectedFrameLayout: { ...update.expectedFrameLayout,
          drop: { ...frameObjectDropGuard(source, latest.revision, frames), groupId: source.groupId ?? null } } });
    }
    if (operations.length) onOperations?.(operations);
  }

  function frameDropUnits(sources: readonly BoardObject[], dx: number, dy: number) {
    const groups = new Map<string, { members: BoardObject[]; box: Box }>();
    const units: { members: BoardObject[]; box: Box }[] = [];
    for (const source of sources) {
      const box = objectBounds(source, objectsById.current, viewport.current.zoom);
      const unit = source.groupId ? groups.get(source.groupId) : undefined;
      if (unit) {
        unit.members.push(source);
        unit.box = unionBoxes(unit.box, box)!;
      } else {
        const next = { members: [source], box };
        units.push(next);
        if (source.groupId) groups.set(source.groupId, next);
      }
    }
    return units.map(({ members, box }) => ({ members, box: { x: box.x + dx, y: box.y + dy, w: box.width, h: box.height } }));
  }

  /** Un objet redimensionné quitte la zone dont il dépasse et entre dans celle qui l’entoure désormais. */
  function resizedIntoArea<Patch extends object>(object: BoardObject, box: { x: number; y: number; w: number; h: number }, patch: Patch = box as unknown as Patch) {
    // Un nœud de carte mentale reste dans la zone de sa carte, quelle que soit sa taille.
    if (!current.current.areaBatches || object.groupId || isMindMapNode(object) || lineObject(object) || object.type === 'frame' || shapeRotationDegrees(object)
      || current.current.linkedCopyIds?.has(object.id)) return { patch };
    // Sous les post-it d’une grille, l’objet y reste : c’est elle qui s’agrandit.
    if (object.frameParentId && isGridArea(objectsById.current.get(object.frameParentId))) return { patch };
    const around = object.type !== 'sticky' && current.current.gridBlocks ? gridAbove(object.id, id => objectsById.current.get(id)) : undefined;
    // Sorti d’une zone que tient une grille, il reste à cette grille s’il est encore dessus.
    const parentId = frameDropParent(orderedObjects.current, object, box, areaLimit())?.id ?? (around && !around.locked && overGrid(around, box) ? around.id : null);
    if (parentId === (object.frameParentId ?? null)) return { patch };
    return { patch: { ...patch, frameParentId: parentId }, expectedFrameLayout: frameLayoutGuard(object) };
  }

  /** Une ligne rattachée ailleurs quitte la zone où elle n’est plus. */
  function relinked(line: BoardObject, patch: ReturnType<typeof lineEndPatch>) {
    const parentId = current.current.areaBatches ? relinkedLineArea(current.current.layoutObjects ?? previousObjects.current, applyBoardObjectPatch(line, patch), areaLimit()) : undefined;
    return parentId === undefined ? { patch } : { patch: { ...patch, frameParentId: parentId }, expectedFrameLayout: frameLayoutGuard(line) };
  }

  function dropFrameObject({ source }: NonNullable<Extract<Interaction, { kind: 'move' }>['frameObject']>, dx: number, dy: number, autoParent: boolean, since?: number) {
    const { layoutObjects, onOperation, onInteractionError } = current.current;
    if (movesWithoutLink([source], since)) return false;
    const latest = objectsById.current.get(source.id);
    const observed = latest && canMove(latest) ? observeFrameObject(latest) : undefined;
    if (!latest || !observed) {
      onInteractionError?.(t('Ce déplacement ne peut plus être confirmé dans le contexte actuel.'));
      return true;
    }
    if (!stillPlaced(source, latest, since)) {
      onInteractionError?.(t('L’objet a changé pendant le déplacement. Faites-le glisser de nouveau.'));
      return true;
    }
    if (!autoParent || dropsWithGrid([latest], dx, dy)) return false;
    const { x, y, width: w, height: h } = objectBounds(latest, objectsById.current, viewport.current.zoom);
    const parent = frameDropParent(layoutObjects ?? previousObjects.current, latest, { x: x + dx, y: y + dy, w, h }, areaLimit());
    const parentId = parent?.id ?? null;
    if (parentId === (latest.frameParentId ?? null)) return false;
    const frames = dropWitnessFrames(latest.frameParentId ?? null, parentId);
    if (!frames) {
      onInteractionError?.(isHiddenArea(parentId) ? underCoverNotice : t('La zone de départ a changé. Sélectionnez de nouveau l’objet.'));
      return true;
    }
    onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: latest.id,
      patch: { x: latest.x + dx, y: latest.y + dy, frameParentId: parentId },
      expectedFrameLayout: { ...frameLayoutGuard(latest),
        drop: frameObjectDropGuard(latest, observed.revision, frames) } });
    return true;
  }

  function moveSelection(ids: string[], dx: number, dy: number, prepared?: ReturnType<typeof frameMoveSelection>,
    nesting?: { frame: BoardObject; parentId: string | null }, observations?: Map<string, CanvasNoteObservation>, keepParent = false,
    known?: ReadonlySet<string>) {
    const { onOperation, onOperations, layoutObjects, notePermissions } = current.current;
    // Une grille emporte ses post-it : choisis avec elle, ils ne comptent pas à part.
    const grids = new Set(ids.filter(id => isGridArea(objectsById.current.get(id))));
    const several = ids.length > 1;
    if (grids.size && !notePermissions && areaGesturesActive()) ids = ids.filter(id => !grids.has(objectsById.current.get(id)?.frameParentId ?? ''));
    const movable = grids.size > 0 && !notePermissions && areaGesturesActive() && several;
    if (ids.some(id => {
      const object = objectsById.current.get(id);
      return object && (isGridArea(object) && !movable || gridAreaParent(object));
    })) {
      return current.current.onInteractionError?.(t('Déplacez la zone ou ses post-it individuellement.'));
    }
    const area = movable ? prepareAreaDrag(currentAreas(), ids, known) : prepared ? undefined : observeAreaDrag(ids, known);
    if (area?.ok && (area.drag.carried.size || area.drag.objects.some(object => object.type === 'frame') || movesByArea(resolveAreaDrag(area.drag, dx, dy, keepParent)))) {
      return dropArea({ ids, drag: area.drag }, dx, dy, keepParent);
    }
    const layout = notePermissions ? undefined : prepared ?? prepareFrameMove(ids);
    if (layout) {
      if (!layout.ok) return current.current.onInteractionError?.(layout.error.message);
      const translation = frameTranslation(layout.objects, { x: dx, y: dy });
      if (!translation.ok) return current.current.onInteractionError?.(translation.error.message);
      const operations: BoardOperation[] = translation.operations.map(operation => ({
        id: crypto.randomUUID(), ...operation,
        ...(nesting?.frame.id === operation.objectId && nesting.parentId !== (nesting.frame.frameParentId ?? null)
          ? { patch: { ...operation.patch, frameParentId: nesting.parentId } } : {}),
      }));
      if (operations.length === 1) onOperation(operations[0]);
      else if (operations.length && onOperations) onOperations(operations);
      return;
    }
    const changes: { operation: BoardOperation; groupId?: string | null }[] = [];
    const batches = new Map<string, BoardOperation[]>();
    const visible = ids.flatMap(id => {
      const object = boardObject(id);
      return object ? [object] : [];
    });
    const hidden = layoutObjects ? hiddenMembersOfSelectedGroups(layoutObjects, previousObjects.current, ids) : [];
    for (const object of [...visible, ...hidden]) {
      if (!canMove(object)) continue;
      if (notePermissions) {
        const observed = observations ? observations.get(object.id) : observeNotePosition(object);
        if (observed?.position) {
          const { x, y } = observed.position;
          notePermissions.commit({ id: crypto.randomUUID(), kind: 'update', objectId: object.id,
            patch: { x: x + dx, y: y + dy } }, observed);
        }
        continue;
      }
      const operation: BoardOperation = { id: crypto.randomUUID(), kind: 'update', objectId: object.id, patch: { x: object.x + dx, y: object.y + dy } };
      changes.push({ operation, groupId: object.groupId });
      if (onOperations && object.groupId) {
        const batch = batches.get(object.groupId);
        if (batch) batch.push(operation);
        else batches.set(object.groupId, [operation]);
      }
    }
    if (onOperations && changes.length <= MAX_INTERACTION_CHANGES && [...batches.values()].some((batch) => batch.length > 1)) {
      onOperations(changes.map(({ operation }) => operation));
      return;
    }
    const dispatched = new Set<string>();
    const loose: BoardOperation[] = [];
    for (const { operation, groupId } of changes) {
      const batch = groupId ? batches.get(groupId) : undefined;
      if (onOperations && groupId && batch && batch.length > 1) {
        if (!dispatched.has(groupId)) {
          dispatched.add(groupId);
          onOperations(batch);
        }
      } else loose.push(operation);
    }
    sendSeparately(loose);
  }

  /** Un geste sur plusieurs objets libres : chacun garde sa propre opération, une seule annulation les ramène tous. */
  function sendSeparately(operations: BoardOperation[]) {
    const { onOperation, onSeparateOperations } = current.current;
    if (onSeparateOperations && operations.length > 1) onSeparateOperations(operations);
    else for (const operation of operations) onOperation(operation);
  }

  function observeNotePosition(object: BoardObject): CanvasNoteObservation | undefined {
    const permissions = current.current.notePermissions;
    const generation = permissions?.generation(object.id);
    if (generation !== undefined) return { generation, position: { x: object.x, y: object.y },
      ...(basicShape(object.type) && { objectType: object.type, connectionEpoch: permissions?.basicShapesEpoch }) };
  }

  /** Rangs figés que la vue retient à son bord ; rien pour une copie synchronisée, un tableau tourné ou trop petit pour être lu. */
  function stuckOf(object: BoardObject, camera = viewport.current): StuckTable | undefined {
    if (object.type !== 'table' || !object.points?.length || object.opacity === 0 || shapeRotationDegrees(object) || current.current.linkedCopyIds?.has(object.id)) return;
    const box = bounds(object);
    const layout = layoutTable(object, box);
    if (!layout.frozen.rows && !layout.frozen.columns || layout.maxFont * camera.zoom < 7) return;
    const { x, y, width, height } = freeArea();
    return stuckTable(box, { ...toWorld({ x, y }, camera), width: width / camera.zoom, height: height / camera.zoom }, layout);
  }

  const cellAt = (object: BoardObject, point: Vector, reach?: number) => tableCellAt(object, point, viewport.current.zoom, stuckOf(object), reach);

  /** Une cellule choisie au clavier sous un rang figé se dégage : la vue glisse de ce qui la cache. */
  function uncoverCell() {
    const selection = current.current.tableCells?.selection;
    const table = selection && objectsById.current.get(selection.id);
    const stuck = table && stuckOf(table);
    if (!selection || !table || !stuck || selection.axis) return;
    const box = bounds(table);
    const { xs, ys, frozen } = layoutTable(table, box);
    const { row, column } = selection.focus;
    if (xs[column] === undefined || ys[row] === undefined) return;
    const x = stuck.dx && column >= frozen.columns ? Math.max(0, box.x + stuck.dx + stuck.width - xs[column]) : 0;
    const y = stuck.dy && row >= frozen.rows ? Math.max(0, box.y + stuck.dy + stuck.height - ys[row]) : 0;
    const { zoom } = viewport.current;
    if (x * zoom > 1 || y * zoom > 1) setCamera({ zoom, x: viewport.current.x + x * zoom, y: viewport.current.y + y * zoom });
  }

  /** Tableau où une seule cellule est ouverte à la saisie : son texte est alors affiché par le champ. */
  function tableWriting(object: BoardObject): TableCellSelection | undefined {
    const selection = current.current.tableCells?.selection;
    if (selection?.id !== object.id || !tableLayer.current) return;
    return !selection.chosen && !selection.more?.length && selection.anchor.row === selection.focus.row && selection.anchor.column === selection.focus.column ? selection : undefined;
  }

  /** La vue Colonnes couvre la grille : ses cellules ne se visent pas. */
  const showsLanes = (object: BoardObject) => lanesOf.current.has(object.id) && Boolean(overlayView(dynamicStyleOf(object), lanesOf.current.get(object.id), layoutTable(object, { x: 0, y: 0, width: object.w, height: object.h }).rows[0].length));

  function canWriteCells(object: BoardObject | undefined): object is BoardObject {
    const { tableCells, canEdit, tool, linkedCopyIds } = current.current;
    return Boolean(tableCells && canEdit && tool === 'select' && object?.type === 'table' && !object.locked && !linkedCopyIds?.has(object.id)
      && !showsLanes(object) && !dynamicStyleOf(object)?.asking);
  }

  function overOpenableCell(screen: Vector) {
    const { selectedIds } = current.current;
    const object = selectedIds.length === 1 ? objectsById.current.get(selectedIds[0]) : undefined;
    return canWriteCells(object) && Boolean(cellAt(object, toWorld(screen, viewport.current)));
  }

  /** Montre un tableau redimensionné ou en cours de saisie avant son enregistrement. */
  function previewTableObject(table: BoardObject | null, held?: BoardObject | null) {
    if (!table && held && tablePreview.current !== held) return;
    tablePreview.current = table;
    requestDraw();
  }

  /** Les outils suivent le tableau sous le pointeur, et restent le temps d’atteindre un bouton posé à côté. */
  function hoverTable(screen: Vector) {
    const tools = tableTools.current;
    if (!tools) return;
    const point = toWorld(screen, viewport.current);
    const near = objectsById.current.get(tableToolsLayer.current?.dataset.table ?? '');
    const hit = hitTest(point);
    const margin = 34 / viewport.current.zoom;
    const local = (table: BoardObject) => rotateShapePoint(table, point, true);
    const within = (table: BoardObject) => { const box = bounds(table); return contains({ x: box.x - margin, y: box.y - margin, width: box.width + margin * 2, height: box.height + margin * 2 }, local(table)); };
    const table = canWriteCells(hit) ? hit : near && canWriteCells(near) && within(near) ? near : undefined;
    const { selectedIds } = current.current;
    const line = selectedIds.length === 1 ? objectsById.current.get(selectedIds[0]) : undefined;
    // Les bouts d’une liaison choisie se tirent : les traits du tableau, posés par-dessus, en changeraient la taille à la place.
    if (!table || line && !line.locked && (line.fromId === table.id || line.toId === table.id)) return tools.hover(null);
    const { xs, ys } = layoutTable(table, bounds(table));
    const { x, y } = local(table);
    const rank = (lines: readonly number[], at: number) => clamp(lines.findIndex(line => line > at) - 1, 0, lines.length - 2);
    tools.hover({ id: table.id, row: y >= ys[ys.length - 1] ? ys.length - 2 : rank(ys, y), column: x >= xs[xs.length - 1] ? xs.length - 2 : rank(xs, x) });
  }

  type CellGesture = 'open' | 'choose' | 'extend' | 'add';
  function openTableCell(object: BoardObject, cell: TableCell, gesture: CellGesture = 'open') {
    const { tableCells } = current.current;
    const { selection } = tableCells!;
    const { id } = object;
    if (selection?.id !== id || gesture === 'open' || gesture === 'choose') {
      tableCells!.change({ id, anchor: cell, focus: cell, ...(gesture !== 'open' && { chosen: true }) });
    } else if (gesture === 'extend') tableCells!.change({ id, anchor: selection.anchor, focus: cell, ...(selection.chosen && { chosen: true }) });
    else {
      const more = (selection.more ?? []).filter(other => other.row !== cell.row || other.column !== cell.column);
      tableCells!.change({ ...selection, selectText: undefined, axis: undefined, chosen: true, more: more.length === (selection.more?.length ?? 0) ? [...more, cell] : more });
    }
  }

  /** Une case se coche d’un clic ou par Espace ; faux si cette cellule n’en est pas une. */
  function toggleCheck(object: BoardObject, cell: TableCell) {
    const picked = dynamicStyleOf(object) && pickedCell(object, dynamicStyleOf(object)!, { id: object.id, anchor: cell, focus: cell });
    // Un texte écrit dans une colonne de cases se modifie comme un texte : le cocher l’effacerait.
    if (picked?.kind !== 'check' || !isCheckValue(picked.text)) return false;
    openTableCell(object, cell, 'choose');
    // Deux appuis rapprochés : le second part de ce que le premier vient d’écrire, même si l’écran ne le montre pas encore.
    const last = lastCheck.current, again = last?.id === object.id && Date.now() - last.at < 1000 && last.base === object.text && last.row === cell.row && last.column === cell.column;
    const before = again ? last.text : picked.text, text = before === checkedCell ? '' : checkedCell;
    lastCheck.current = { id: object.id, base: object.text, row: cell.row, column: cell.column, text, before, at: Date.now() };
    const check = lastCheck.current;
    const refuse = () => { lastCheck.current = undefined; return t('Cette cellule vient d’être modifiée par quelqu’un d’autre.'); };
    check.done = current.current.tableCells!.edit(object.id, (_, rows, fields) => {
      const change = chooseValue(rows, object.text, cell, text, before, fields);
      return change === calculatedColumn ? change : typeof change === 'string' ? refuse() : change;
    });
    return true;
  }

  /** Un texte tapé juste après avoir coché ou décoché : la case part d’abord, et sa nouvelle valeur ne passe pas pour celle d’un autre. */
  async function writeAfterCheck(cells: NonNullable<CanvasProps['tableCells']>, id: string, typed: Parameters<NonNullable<CanvasProps['tableCells']>['write']>[1]) {
    const kinds = dynamicStyleOf(objectsById.current.get(id))?.columns;
    // « exemple.fr » devient une adresse qu’on peut ouvrir.
    const edits = typed.map(edit => {
      const address = edit.row && kinds?.[edit.column]?.kind === 'url' ? completeWebAddress(edit.text) : undefined;
      return address && address !== edit.text ? { ...edit, text: address, steps: undefined } : edit;
    });
    // Fermée avec le droit d’écrire ou avec la session, la cellule remet encore son texte à la page, qui l’envoie ou le rend.
    const check = lastCheck.current, { write } = current.current.tableCells ?? cells;
    const mine = check?.id === id && edits.some(edit => edit.row === check.row && edit.column === check.column && edit.before === check.before);
    if (!mine) return await write(id, edits) !== false;
    await check.done;
    return await write(id, edits.map(edit => edit.row === check.row && edit.column === check.column ? { ...edit, own: check.text } : edit)) !== false;
  }

  function pickerKeys(event: ReactKeyboardEvent<HTMLElement>) {
    const { selection } = current.current.tableCells ?? {};
    const table = selection ? objectsById.current.get(selection.id) : undefined, dynamic = dynamicStyleOf(table);
    const cell = selection && table && dynamic && pickedCell(table, dynamic, selection);
    const columnMenu = !cell && event.altKey && event.key === 'ArrowDown' ? dynamicLayer.current?.querySelector<HTMLElement>('[data-testid="table-column-menu"] button') : undefined;
    if (columnMenu) { event.preventDefault(); columnMenu.focus({ preventScroll: true }); return true; }
    if (!cell || event.ctrlKey || event.metaKey) return false;
    if (cell.kind === 'check' && !isCheckValue(event.target instanceof HTMLTextAreaElement ? event.target.value : cell.text)) return false;
    if (cell.kind === 'check' ? event.key !== ' ' && event.key !== 'Enter' : !(event.altKey && event.key === 'ArrowDown')) return false;
    event.preventDefault();
    if (event.repeat) return true;
    if (cell.kind === 'check') return toggleCheck(table, cell);
    dynamicLayer.current?.querySelector<HTMLElement>('.dynamic-table__picker :is(input, button)')?.focus({ preventScroll: true });
    return true;
  }

  /** Un tableau neuf s’ouvre par sa première cellule, avant même que l’outil soit revenu à la sélection. */
  function openNewTable({ id }: BoardObject) {
    const cell = { row: 0, column: 0 };
    current.current.tableCells?.change({ id, anchor: cell, focus: cell });
  }

  /** Objet où la première touche écrit : seul sélectionné, visible, sans saisie ni geste en cours. */
  function typingTarget() {
    return editing.current ? undefined : nextTypingTarget();
  }

  function nextTypingTarget() {
    const { selectedIds, canEdit, tool, voting, prototypeLink, notePlacement, stickySketchMode, linkedCopyIds, readOnlyTexts, awaitsRemoval, selectedMindMapBranchId } = current.current;
    if (!canEdit || tool !== 'select' || selectedIds.length !== 1 || voting || prototypeLink || notePlacement || stickySketchMode || selectedMindMapBranchId
      || interaction.current || activePointer.current !== null || touchGesture.current.navigating || pendingSuggestion.current
      || space.current || zoomKey.current || inspectKey.current !== null || connectorKey.current || laserKey.current) return;
    const object = objectsById.current.get(selectedIds[0]);
    if (!object || !writesOnType(object) || linkedCopyIds?.has(object.id) || readOnlyTexts?.has(object.id) || awaitsRemoval?.(object.id)) return;
    const { width, height } = dimensions.current;
    const start = toScreen(object, viewport.current);
    const end = toScreen({ x: object.x + object.w, y: object.y + object.h }, viewport.current);
    return start.x < width && start.y < height && end.x > 0 && end.y > 0 ? object : undefined;
  }

  /** Une lettre maintenue est un geste : ce qu’elle vient d’écrire disparaît, et rien d’autre. */
  function abandonTyping(letter: string) {
    const active = editing.current;
    const before = active ? fieldText(active.object) : '';
    if (!active?.typed || !active.value.startsWith(before) || active.value.slice(before.length).replaceAll(letter, '')) return false;
    stopEditing(false);
    return true;
  }

  function refuseOverSketch(object: BoardObject) {
    if (current.current.onWriteOverSketch) current.current.onWriteOverSketch(object.id);
    else current.current.onInteractionError?.(t('Ce post-it porte un croquis : il ne reçoit pas de texte.'));
  }

  function beginEditing(object: BoardObject, { typed, passage }: Pick<Edit, 'typed' | 'passage'> = {}) {
    if (current.current.placePrivateNote && (canType(object) || object.type === 'table')) {
      current.current.onInteractionError?.(t('Pendant le mode privé, ce texte est lu par tous. Pour écrire, ajoutez votre propre post-it.'));
      return;
    }
    if (current.current.canEdit && !editing.current && current.current.onEditLinkCard?.(object, !passage)) return;
    if (object.type === 'table') {
      if (current.current.canEdit && object.locked) current.current.onLockedGesture?.(object.id);
      else if (canWriteCells(object)) openTableCell(object, { row: 0, column: 0 });
      return;
    }
    if (editing.current?.rich) {
      if (editing.current.object.id === object.id) editor.current?.focus({ preventScroll: true });
      // La saisie d’avant s’enregistre encore : celle-ci s’ouvre dès la réponse, et la frappe l’attend, espace comprise.
      else if (editing.current.rich.saving && passage) typing.afterSave(() => {
        const next = objectsById.current.get(object.id);
        const { selectedIds } = current.current;
        // Un autre objet choisi entre-temps passe avant ce double-clic.
        if (next && selectedIds.length === 1 && selectedIds[0] === object.id) flushSync(() => beginEditing(next, { typed, passage }));
        return editing.current?.object.id === object.id;
      }, object.id);
      return;
    }
    if (current.current.linkedCopyIds?.has(object.id)) return;
    if (object.type === 'video') {
      current.current.onVideoRequest?.(object, surface.current);
      return;
    }
    if (object.type === 'chart') {
      current.current.onChartRequest?.(object, surface.current);
      return;
    }
    if (object.type === 'document') {
      current.current.onDocumentRequest?.(object, surface.current);
      return;
    }
    if (object.type === 'code') {
      current.current.onCodeRequest?.(object, surface.current);
      return;
    }
    const { canEdit, notePermissions, beginRichText, submitRichText, richTextScope, richTextFormats } = current.current;
    if (notePermissions && object.type === 'connector') {
      const label = notePermissions.connectorLabel;
      const target = label?.target(object.id);
      if (canEdit && !object.locked && label && target) updateEdit({
        object, value: object.text ?? '', connectorLabel: { target, preserve: label.preserve },
      });
      return;
    }
    const generation = notePermissions?.generation(object.id);
    const noteRichPermission = notePermissions?.richTextWritable?.(object.id)
      ?? (typeof generation === 'object' && notePermissions?.richTextWritable ? true : undefined);
    const shapeLabels = !notePermissions && current.current.richTextShapeLabels;
    const richScope = (beginRichText || submitRichText) && isEditableRichTextLabelType(object.type, shapeLabels)
      && (!notePermissions || noteRichPermission !== undefined) ? richTextScope : undefined;
    if (canEdit && object.locked) current.current.onLockedGesture?.(object.id);
    if (!canEdit || object.locked || notePermissions && !richScope && !notePermissions.canEditText(object.id)) return;
    if (notePermissions && generation === undefined) return;
    if (object.type === 'text' && notePermissions && !notePermissions.freeTextWritable) return;
    if (object.type === 'image') {
      current.current.onImageRequest?.(object);
      return;
    }
    if (!canType(object)) return;
    if (holdsOnlySketch(object)) {
      refuseOverSketch(object);
      return;
    }
    if (isCardMirror(object)) {
      const source = cardMirrorSource(object, objectsById.current);
      if (!source || source.locked) return;
      object = resolveCardMirror(object, objectsById.current);
    }
    let rich: RichEdit | undefined;
    const submit = richScope ? beginRichText?.(object.id) ?? submitRichText : undefined;
    if (richScope && submit) {
      const format = richTextFormats?.get(object.id) ?? null;
      const textReadOnly = noteRichPermission === false || current.current.readOnlyTexts?.has(object.id);
      rich = { session: { scope: richScope, submit, expectedFormat: format, ...(textReadOnly && { textReadOnly: true }) }, format };
    }
    const stickyGridId = rich && object.type === 'sticky' ? gridAreaParent(object)?.id : undefined;
    updateEdit({ object, value: fieldText(object), rich, stickyGridId, ...(typed && { typed }), ...(passage && { passage }), ...(generation !== undefined && { noteObservation: { generation } }) });
  }

  function hasEditableTextTarget(original: BoardObject) {
    const latest = objectsById.current.get(original.id);
    if (!latest || latest.locked || latest.type !== original.type) return false;
    if (!isCardMirror(original)) return !isCardMirror(latest);
    if (!isCardMirror(latest) || latest.cardMirrorOf !== original.cardMirrorOf) return false;
    const source = cardMirrorSource(latest, objectsById.current);
    return !!source && !source.locked;
  }

  function barServesEditing(active: Edit) {
    const { selectionToolbar: bar, selectionToolbarEditsText, selectedIds } = current.current;
    return Boolean(bar && selectionToolbarEditsText && selectedIds.length === 1 && selectedIds[0] === active.object.id);
  }

  const leavingToUndo = useRef(false);
  /** Première ligne montrée d’un texte ouvert plus long que son objet. */
  const textScroll = useRef<{ id: string; first: number; caret: number; text: string }>(undefined);
  /** Brouillon peint à la place du champ : la mise en forme, les listes et les liens restent visibles pendant la frappe. */
  function draftLabel(zoom: number) {
    const active = editing.current;
    const rich = active?.rich;
    if (!active || !rich || rich.conflicted || rich.session.scope !== current.current.richTextScope || !hasEditableTextTarget(active.object)) return;
    const text = normalizeBoardRichTextLines(active.value);
    let { format } = rich;
    const composition = richComposition.current;
    if (composition) {
      const { draft, before } = composition;
      const caret = editor.current?.selectionStart ?? active.value.length;
      const rebased = rebaseBoardRichTextDraft(draft.value, active.value, draft.rich?.format ?? null, { before, caret });
      format = rebased.ok ? typedFormat(active.value, rebased.format, { start: Math.min(before.start, caret), end: caret }, draft.rich?.typing) : null;
    }
    format ??= plainLabelFormat(text);
    let object: BoardObject = { ...(objectsById.current.get(active.object.id) ?? active.object), text };
    if (object.type === 'text') object = { ...object, ...growText(object, fittedTextHeight(object, format)) };
    else if (isMindMapNode(object)) {
      const node = objectsById.current.get(active.object.id);
      const last = grownSize.current;
      if (!node || last.node !== node || last.text !== text || last.objects !== previousObjects.current || last.format !== rich.format) {
        grownSize.current = { node, text, format: rich.format, objects: previousObjects.current,
          box: resizedMindMapBox(previousObjects.current, object, fittedMindMapNode(object, format, object)) };
      }
      object = { ...object, ...grownSize.current.box };
    }
    const label = paintedLabel(object, text, format, zoom);
    if (!label?.layout.overflows) { textScroll.current = undefined; return label; }
    // Texte plus long que son objet : ce que l’on écrit reste sous les yeux.
    const field = editor.current;
    const chosen = field && document.activeElement === field ? textSelection(field) : rich.selection;
    const caret = !chosen ? text.length : chosen.start === chosen.end || field?.selectionDirection !== 'backward' ? chosen.end : chosen.start;
    const last = textScroll.current?.id === object.id ? textScroll.current : undefined;
    // Ouvert avec tout son texte choisi, il se montre depuis le début.
    const moved = last ? last.caret !== caret || last.text !== text : chosen?.start === chosen?.end;
    const followed = followCaret(object, text, format, label.box, label.ink, label.paper, { first: last?.first ?? 0, ...(moved && { caret }) });
    if (!followed) return label;
    textScroll.current = { id: object.id, first: followed.first, caret, text };
    return { ...label, layout: followed.layout };
  }

  function paintedLabel(object: BoardObject, text: string, format: BoardLabelTextFormat, zoom: number) {
    const { background, textBackgrounds } = current.current;
    const paper = paperUnder(object, paintedAreas(objectsById.current.values()), boardBackgrounds[background ?? defaultBoardBackground]);
    const written = textBackgrounds?.get(object.id);
    const { box, ink, fontSize } = richLabelArea(object, paper, written);
    if (fontSize !== undefined && fontSize * zoom < 7) return;
    const labelPaper = object.type === 'text' && written ? { surface: written, ink: textBackgroundInk(written) } : paper;
    const layout = readRichCanvasTextLayout(object, text, format, box, ink, labelPaper);
    return layout?.lines.length && (fontSize !== undefined || layout.size * zoom >= 4) ? { object, format, layout, box, ink, paper: labelPaper } : undefined;
  }

  /** Passage visé dans le texte peint. À côté des lignes : rien pour un clic, la fin du texte pour un double-clic. */
  function clickedLabel(object: BoardObject, point: Vector, clicks: number): TextSelection | undefined {
    if (!isEditableRichTextLabelType(object.type, true)) return;
    const text = normalizeBoardRichTextLines(object.text ?? '');
    const label = paintedLabel(object, text, current.current.richTextFormats?.get(object.id) ?? plainLabelFormat(text), viewport.current.zoom);
    const pressed = rotateShapePoint(object, point, true);
    const line = label ? (pressed.y - label.box.y - label.layout.offset) / label.layout.leading : -1;
    if (label && line >= 0 && line < label.layout.lines.length) return clickedText(text, richCanvasOffsetAt(label.layout, label.box, pressed), clicks);
    return clicks > 1 ? { start: text.length, end: text.length } : undefined;
  }

  function placeCaretAtPress({ id, screen }: { id: string; screen: Vector }) {
    const object = typingTarget();
    const passage = object?.id === id ? clickedLabel(object, toWorld(screen, viewport.current), 1) : undefined;
    if (object && passage) beginEditing(object, { passage });
  }

  function placeTextCaret(camera: Viewport) {
    const textarea = editor.current;
    const layer = caretLayer.current;
    if (!textarea || !layer) return;
    const scrolled = textScroll.current?.first;
    const draft = draftLabel(camera.zoom);
    // Le curseur a fait défiler le texte : le canevas le repeint à sa nouvelle place.
    if (textScroll.current?.first !== scrolled) requestDraw();
    if (textarea.hasAttribute('data-rich-preview') !== Boolean(draft)) {
      if (draft) textarea.setAttribute('data-rich-preview', 'true');
      else textarea.removeAttribute('data-rich-preview');
    }
    layer.hidden = !draft;
    if (!draft) return;
    const { object, layout, box, ink } = draft;
    const { zoom } = camera;
    const { x, y } = toScreen(object, camera);
    const angle = shapeRotationDegrees(object);
    layer.style.width = `${object.w * zoom}px`;
    layer.style.height = `${object.h * zoom}px`;
    layer.style.transform = `translate(${x}px, ${y}px)${angle ? ` rotate(${angle}deg)` : ''}`;
    const local = (area: Box): Box => ({ x: (area.x - object.x) * zoom, y: (area.y - object.y) * zoom, width: area.width * zoom, height: area.height * zoom });
    const focused = document.activeElement === textarea;
    const selection = focused ? textSelection(textarea) : editing.current?.rich?.selection ?? textSelection(textarea);
    const caret = focused && selection.start === selection.end ? richCanvasCaret(layout, box, selection.start) : undefined;
    const passage = selection.start < selection.end ? richCanvasSelectionBoxes(layout, box, selection)
      .filter(({ y }) => layout.offset >= 0 && !textScroll.current || y > box.y - layout.leading / 2 && y < box.y + box.height - layout.leading / 2).map(local) : [];
    const height = Math.min(layout.leading, layout.ascent + layout.descent);
    paintTextCaret(layer, passage, caret && local({ x: caret.x, y: caret.y + (layout.leading - height) / 2, width: 0, height }), ink);
  }

  function rememberTextSelection(textarea: HTMLTextAreaElement) {
    const draft = editing.current?.rich;
    if (!draft) return;
    const selection = textSelection(textarea);
    if (selection.start !== draft.selection?.start || selection.end !== draft.selection?.end) {
      updateRichEdit({ selection, ...(!richComposition.current && { typing: undefined }) });
    }
    placeTextCaret(viewport.current);
  }

  function selectText(textarea: HTMLTextAreaElement, anchor: number, focus: number) {
    textarea.setSelectionRange(Math.min(anchor, focus), Math.max(anchor, focus), focus < anchor ? 'backward' : 'forward');
    rememberTextSelection(textarea);
  }

  /** Le clic vise le texte peint par le canevas, dont les largeurs diffèrent de celles du champ. */
  function pressPaintedText(event: ReactMouseEvent<HTMLTextAreaElement>) {
    const textarea = event.currentTarget;
    const canvas = surface.current;
    const draft = event.button === 0 && !richComposition.current ? draftLabel(viewport.current.zoom) : undefined;
    if (!draft || !canvas) return;
    event.preventDefault();
    textarea.focus({ preventScroll: true });
    caretColumn.current = undefined;
    const { object, layout, box } = draft;
    const clicks = event.detail;
    const target = (pointer: { clientX: number; clientY: number }) => clickedText(layout.source, richCanvasOffsetAt(layout, box,
      rotateShapePoint(object, toWorld(localPoint(pointer, canvas), viewport.current), true)), clicks);
    const pressed = target(event);
    const fixed = textarea.selectionDirection === 'backward' ? textarea.selectionEnd : textarea.selectionStart;
    const origin = event.shiftKey ? { start: fixed, end: fixed } : pressed;
    const extend = ({ start, end }: TextSelection) => {
      if (start < origin.start) selectText(textarea, origin.end, start);
      else selectText(textarea, origin.start, Math.max(origin.end, end));
    };
    extend(pressed);
    const drag = (pointer: MouseEvent) => {
      if (pointer.buttons & 1 && textarea.isConnected) extend(target(pointer));
      else release();
    };
    const release = () => {
      window.removeEventListener('mousemove', drag);
      window.removeEventListener('mouseup', release);
    };
    window.addEventListener('mousemove', drag);
    window.addEventListener('mouseup', release);
  }

  /** Haut, bas, début et fin suivent les lignes affichées. */
  function movePaintedCaret(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    const { shiftKey, ctrlKey, metaKey, altKey } = event;
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return false;
    // Dans un paragraphe lu de droite à gauche, la ligne commence à droite.
    const { value, selectionStart } = event.currentTarget;
    const rtl = metaKey && readsRightToLeft(value.slice(value.lastIndexOf('\n', selectionStart - 1) + 1).split('\n', 1)[0]);
    const key = metaKey && event.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? 'Home' : metaKey && event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 'End' : event.key;
    if (key !== 'ArrowUp' && key !== 'ArrowDown' && key !== 'Home' && key !== 'End') {
      caretColumn.current = undefined;
      return false;
    }
    const draft = ctrlKey || altKey || (metaKey && key === event.key) ? undefined : draftLabel(viewport.current.zoom);
    if (!draft) return false;
    event.preventDefault();
    const textarea = event.currentTarget;
    const { start, end } = textSelection(textarea);
    const backward = textarea.selectionDirection === 'backward';
    const from = shiftKey || start === end ? backward ? start : end : key === 'ArrowUp' || key === 'Home' ? start : end;
    const moved = moveRichCanvasCaret(draft.layout, draft.box, from, key, caretColumn.current);
    selectText(textarea, shiftKey ? backward ? end : start : moved.offset, moved.offset);
    caretColumn.current = moved.goal;
    return true;
  }

  function updateEdit(next: Edit | null) {
    if (shapeRichTextSave.current && editing.current?.rich?.session !== next?.rich?.session) {
      shapeRichTextSave.current.abort();
      shapeRichTextSave.current = null;
    }
    editing.current = next;
    // Une composition ne fait qu’une étape, une fois finie.
    if (next?.rich && !next.rich.composing && !richComposition.current) (draftSteps.current ??= createDraftHistory())
      .follow(next.rich.session, { value: next.value, format: next.rich.format, selection: next.rich.selection });
    else if (next && !next.rich && !plainComposition.current) (draftSteps.current ??= createDraftHistory())
      .follow(next.object.id, { value: next.value, format: null, selection: editor.current && editor.current.value === next.value ? textSelection(editor.current) : undefined });
    else if (!next) {
      plainComposition.current = false;
      draftSteps.current?.follow(null, { value: '', format: null });
    }
    setEdit(next);
    if (next) current.current.typing?.write({ objectId: next.object.id, text: next.value, ...(next.rich && richDraftChanged(next, next.rich) && { format: next.rich.format, savedFormat: next.rich.session.expectedFormat }), base: next.object.text ?? '', changed: fieldText(next.object) !== next.value });
    else current.current.typing?.finish();
    const rich = next?.rich;
    notifyRichDraftDirty(Boolean(next && (rich ? rich.saving || richDraftChanged(next, rich) : heldByCut(next))));
  }

  /** Texte simple d’un invité, tapé pendant une coupure : quitter la page le perdrait. */
  function heldByCut({ object, value }: Edit) {
    const { canEdit, writingReturns, onDraftKept } = current.current;
    return !canEdit && Boolean(writingReturns && onDraftKept) && value !== (object.text ?? '');
  }

  function notifyRichDraftDirty(dirty: boolean) {
    if (notifiedRichDraftDirty.current === dirty) return;
    notifiedRichDraftDirty.current = dirty;
    current.current.onRichTextDraftChange?.(dirty);
  }

  function clearRichComposition() {
    const composing = richComposition.current;
    if (composing?.timer !== undefined) window.clearTimeout(composing.timer);
    richComposition.current = null;
  }

  function finishRichComposition(textarea: HTMLTextAreaElement) {
    const composition = richComposition.current;
    if (!composition) return;
    const { draft, before, saveOnEnd } = composition;
    const typing = draft.rich?.typing;
    clearRichComposition();
    const active = editing.current;
    if (!active?.rich || active.rich.session !== draft.rich?.session) return;
    const value = textarea.value;
    const selection = textSelection(textarea);
    const rebased = rebaseBoardRichTextDraft(draft.value, value, draft.rich.format, { before, caret: selection.start });
    if (!rebased.ok) {
      updateEdit({ ...draft, rich: { ...draft.rich, error: t('Cette saisie ne peut pas conserver la mise en forme du texte.') } });
      current.current.onInteractionError?.(t('Cette saisie ne peut pas conserver la mise en forme du texte.'));
      return;
    }
    const format = typedFormat(value, rebased.format, { start: Math.min(before.start, selection.start), end: selection.start }, typing);
    updateEdit({ ...active, value, rich: { ...active.rich, format, selection, composing: false, typing: undefined } });
    requestDraw();
    if (saveOnEnd && !keepsEditorOpen(document.activeElement)) stopEditing(true);
  }

  function updateRichEdit(patch: Partial<RichEdit>) {
    const active = editing.current;
    if (!active?.rich) return;
    updateEdit({ ...active, rich: { ...active.rich, ...patch } });
    if ('away' in patch || 'format' in patch || 'conflicted' in patch) requestDraw();
  }

  /** `mark` : fin du « - » qui vient de devenir une puce. Le gras choisi avant lui est parti avec lui : il revient à la frappe. */
  function applyListChange(result: ReturnType<typeof changeBoardRichTextListWithKey>, mark?: number) {
    const active = editing.current;
    if (!result || !active?.rich || active.rich.saving || richComposition.current) return false;
    if (!result.ok) {
      current.current.onInteractionError?.(result.reason === 'depth' ? t('La liste accepte jusqu’à trois niveaux.')
        : t('Ce changement ne peut pas conserver la structure de la liste.'));
      return false;
    }
    if ('full' in result) current.current.onInteractionError?.(t('La liste est pleine\u00a0: la ligne suivante est hors de la liste.'));
    const run = mark === undefined ? undefined : active.rich.format?.label.runs?.find(({ start, end }) => start < mark && end >= mark);
    if (!applyRichInputChange(result)) return false;
    if (run) {
      const { start: _start, end: _end, link: _link, ...typing } = run;
      updateRichEdit({ typing });
    }
    return true;
  }

  function applyRichInputChange({ value, format, selection }: { value: string; format: BoardLabelTextFormat | null; selection: TextSelection }) {
    const active = editing.current;
    if (!active?.rich || active.rich.saving || richComposition.current) return false;
    beforeTextInput.current = null;
    richInputSelection.current = selection;
    updateEdit({ ...active, value, rich: { ...active.rich, format, selection, error: undefined } });
    requestDraw();
    return true;
  }

  function copyEditorText(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    const authorize = current.current.authorizeTextClipboardCopy;
    const selection = textSelection(event.currentTarget);
    if (!authorize || selection.start === selection.end) return;
    if (!authorize()) {
      event.preventDefault();
      return;
    }
    const active = editing.current;
    if (!active?.rich?.format || richComposition.current) return;
    const cut = event.type === 'cut';
    if (cut && (event.currentTarget.readOnly || active.rich.saving)) return;
    const result = createBoardRichTextFragment(active.value, active.rich.format, selection);
    if (!result.ok) {
      event.preventDefault();
      current.current.onInteractionError?.(cut ? t('Ce passage ne peut pas être coupé avec sa mise en forme. Essayez une sélection plus courte.')
        : t('Ce passage ne peut pas être copié avec sa mise en forme. Essayez une sélection plus courte.'));
      return;
    }
    if (!result.fragment) return;
    if (!cut) {
      if (writeRichTextFragment(event.clipboardData, result.fragment)) event.preventDefault();
      return;
    }
    // La page écrit elle-même le presse-papiers : le navigateur ne retire alors plus le passage.
    const value = active.value.slice(0, selection.start) + active.value.slice(selection.end);
    const rebased = rebaseBoardRichTextDraft(active.value, value, active.rich.format, { before: selection, caret: selection.start });
    if (!rebased.ok || !writeRichTextFragment(event.clipboardData, result.fragment)) return;
    event.preventDefault();
    applyRichInputChange({ value, format: rebased.format, selection: { start: selection.start, end: selection.start } });
  }

  /** « Annuler » et « Rétablir » d’un champ mis en forme, texte et mise en forme ensemble. Faux s’il ne reste aucune étape. */
  function stepDraft(direction: 'undo' | 'redo') {
    const active = editing.current;
    if (!active || active.rich?.saving || richComposition.current || plainComposition.current) return false;
    const state = draftSteps.current?.[direction]();
    if (!state) return false;
    if (!active.rich) {
      richInputSelection.current = state.selection;
      updateEdit({ ...active, value: state.value });
      requestDraw();
      return true;
    }
    caretColumn.current = undefined;
    return applyRichInputChange({ value: state.value, format: state.format, selection: state.selection });
  }

  function pasteEditorText(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    const active = editing.current;
    const written = !richComposition.current && !event.currentTarget.readOnly && clipboardWriting(event.clipboardData);
    if (written) {
      event.preventDefault();
      const safe = withoutSecretLinks(written, window.location.origin);
      const cut = cutFromPaste(event.currentTarget, safe, objectTextLimit);
      document.execCommand('insertText', false, safe);
      if (safe !== written) current.current.onInteractionError?.(maskedInvitationNotice);
      else if (cut) current.current.onInteractionError?.(cutPasteNotice(cut, objectTextLimit));
      return;
    }
    if (!active?.rich) return;
    const { richTextLists, richTextLinks, richTextHighlights, authorizeTextClipboardCopy, onInteractionError, notePermissions } = current.current;
    const fragment = authorizeTextClipboardCopy && readRichTextFragment(event.clipboardData);
    const selection = textSelection(event.currentTarget);
    if (fragment) {
      event.preventDefault();
      if (richComposition.current || event.currentTarget.readOnly) return;
      const result = pasteBoardRichTextFragment(active.value, active.rich.format, selection, fragment.input,
        { lists: Boolean(richTextLists), links: Boolean(richTextLinks), highlights: Boolean(richTextHighlights) });
      if (result.ok) applyRichInputChange(result);
      else onInteractionError?.(t('Ce fragment Canevif ne peut pas être collé.'));
      return;
    }
    let unstyled = false;
    if (!richComposition.current && !event.currentTarget.readOnly) {
      const plain = event.clipboardData.getData('text/plain');
      const styled = readStyledEditorPaste(plain, event.clipboardData.getData('text/html'), window.location.origin);
      const support = { lists: Boolean(richTextLists), links: Boolean(richTextLinks), highlights: Boolean(richTextHighlights) };
      // Au milieu d’une ligne, une vraie liste n’est pas possible : ses puces s’écrivent alors dans le texte.
      for (const kept of styled ? [support, { ...support, lists: false }] : []) {
        const { text, format } = styledPiece(styled!.lines, kept);
        const result = format && pasteBoardRichTextFragment(active.value, active.rich.format, selection, { version: 1, text, format }, support);
        if (!result || !result.ok) { unstyled ||= Boolean(format); continue; }
        event.preventDefault();
        applyRichInputChange(result);
        return;
      }
    }
    const markdownLinks = Boolean(richTextLinks && !notePermissions && active.object.type === 'text');
    if (richComposition.current || event.currentTarget.readOnly) return;
    const plain = event.clipboardData.getData('text/plain');
    if (unstyled) onInteractionError?.(t('Le texte est collé sans sa mise en forme, trop riche pour cette forme.'));
    const safe = withoutSecretLinks(plain, window.location.origin);
    if (safe !== plain) {
      event.preventDefault();
      // Comme une frappe : l’éditeur en suit la saisie, et sa limite de longueur vaut toujours.
      document.execCommand('insertText', false, safe);
      onInteractionError?.(maskedInvitationNotice);
      return;
    }
    if (!richTextLists && !markdownLinks) return;
    const result = pasteBoardRichTextList(active.value, active.rich.format, selection, plain,
      { lists: Boolean(richTextLists), links: markdownLinks });
    if (result) {
      event.preventDefault();
      if (markdownLinks && !result.ok && result.reason === 'invalid') {
        onInteractionError?.(t('Ce collage ne peut pas conserver la mise en forme. Essayez un passage plus court.'));
      } else applyListChange(result);
    }
  }

  /** Collé pendant que le texte précédent s’enregistre : il suit la frappe, sans mise en forme. */
  function pasteNextText(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    if (!typing.follows()) return;
    event.preventDefault();
    event.stopPropagation();
    const plain = event.clipboardData.getData('text/plain');
    const safe = withoutSecretLinks(plain, window.location.origin);
    const cut = cutFromPaste(event.currentTarget, safe, objectTextLimit);
    if (safe) document.execCommand('insertText', false, safe);
    if (safe !== plain) current.current.onInteractionError?.(maskedInvitationNotice);
    else if (cut) current.current.onInteractionError?.(cutPasteNotice(cut, objectTextLimit));
  }

  function transferEditorTextStyle(action: 'copy' | 'apply') {
    const active = editing.current;
    const textarea = editor.current;
    const { textStyleClipboard, richTextScope, background, onInteractionError } = current.current;
    if (!active?.rich || !textarea || !textStyleClipboard || textarea.readOnly || richComposition.current
      || richTextScope !== active.rich.session.scope) return;
    const selection = document.activeElement === textarea ? textSelection(textarea) : active.rich.selection;
    if (!selection || selection.start === selection.end) return;
    if (action === 'copy') {
      const source = objectsById.current.get(active.object.id) ?? active.object;
      const bpmn = bpmnObjectGeometry(source);
      const { textColor } = textStyle(source, Boolean(bpmn));
      const appearance = boardBackgrounds[background ?? defaultBoardBackground];
      const onBoardSurface = source.type === 'text' || (bpmn && bpmn.outline !== 'rounded-rectangle');
      const ink = onBoardSurface && 'ink' in appearance ? appearance.ink : undefined;
      // Copiée depuis un papier, l’encre automatique le reste ; sur le tableau, c’est celle que l’on voit.
      let color = hasAutomaticInk(source) && !onBoardSurface ? INK : renderedLabelColor(source, textColor, ink);
      const context = surface.current?.getContext('2d');
      if (context) {
        const previous = context.fillStyle;
        // A rejected CSS value leaves fillStyle unchanged. Check against two starting colours.
        context.fillStyle = '#000000';
        context.fillStyle = color;
        const first = context.fillStyle;
        context.fillStyle = '#ffffff';
        context.fillStyle = color;
        if (typeof first === 'string' && context.fillStyle === first) color = first;
        context.fillStyle = previous;
      }
      const sample = sampleBoardRichTextSelectionStyle(active.value, active.rich.format, selection, {
        family: 'sans', color,
        bold: source.fontWeight === 'bold', italic: source.fontStyle === 'italic',
      });
      if (sample.ok) textStyleClipboard.copy(sample.style);
      else onInteractionError?.(sample.reason === 'mixed-style' ? t('Sélectionnez un passage avec une mise en forme uniforme.')
        : t('La mise en forme de ce passage ne peut pas être copiée.'));
      return;
    }
    const copied = textStyleClipboard.read();
    if (!copied) return;
    const { highlight, ...style } = copied;
    const result = applyBoardRichTextSelectionStyle(active.value, active.rich.format, selection,
      current.current.richTextHighlights ? { ...style, highlight } : style);
    if (result.ok) updateRichEdit({ format: result.format, error: undefined });
    else onInteractionError?.(t('Cette mise en forme ne peut pas être appliquée à la sélection.'));
  }

  function keepsEditorOpen(target: EventTarget | null) {
    const toolbar = richToolbar.current;
    const bar = editing.current && barServesEditing(editing.current) ? selectionToolbar.current : null;
    if (target instanceof Node && (target === editor.current || target === nextField.current || toolbar?.contains(target) || bar?.contains(target))) return true;
    // WebKit can report no focus target when a link action is pressed.
    return target === null && Boolean(toolbar?.firstElementChild?.matches('[data-link-open], [data-color-palette-open]'));
  }

  /** Le post-it vide qui suit dans la même zone, sans ceux où quelqu’un d’autre écrit en ce moment. Un visiteur, qui n’ajoute rien à une grille, y passe les post-it déjà écrits. */
  function blankNoteAfter(id: string) {
    const { linkedCopyIds, readOnlyTexts, richTextFormats, freeNotesOverGrids, typing: others } = current.current;
    const source = objectsById.current.get(id);
    const area = source?.frameParentId ? objectsById.current.get(source.frameParentId) : undefined;
    if (!source || area?.type !== 'frame') return undefined;
    const notes = followingNotes(source, orderedObjects.current, area).filter(note => !others?.overlay.byObject.has(note.id));
    return (isGridArea(area) && freeNotesOverGrids ? notes : notes.slice(0, 1)).find(note => !note.text && !note.locked && !note.stickySketch?.length
      && !linkedCopyIds?.has(note.id) && !readOnlyTexts?.has(note.id) && !richTextFormats?.has(note.id));
  }

  /** Sans liaison, Tab enregistre sur l’appareil et ouvre le suivant tout de suite : aucun reçu à attendre. */
  function continueStickyOffline() {
    const active = editing.current;
    if (!active) return;
    const { object: { id } } = active;
    const blank = blankNoteAfter(id);
    stopEditing(true, { explicit: true });
    if (editing.current) return; // Le champ reste ouvert et dit ce qu’il attend.
    const next = blank ?? current.current.appendStickyOffline?.(id);
    if (!next) {
      catchFocus();
      current.current.onInteractionError?.(t('Le post-it est gardé sur cet appareil. Le suivant ne peut pas s’ouvrir sans liaison.'));
      return;
    }
    stickyToOpen.current = { id: next.id, from: id };
    flushSync(() => current.current.onSelection([next.id]));
  }

  async function saveAndContinueSticky() {
    const active = editing.current;
    const rich = active?.rich;
    if (!current.current.appendSticky || !current.current.canEdit || active?.object.type !== 'sticky' || !rich
      || rich.saving || rich.conflicted || rich.session.textReadOnly || richComposition.current
      || stickyContinuation.current || !active.value.trim()) return;
    const { object, value } = active;
    const { session, format } = rich;
    const { gridAreaControls, prepareGridStickyFollower, notePermissions } = current.current;
    const observed = active.noteObservation && notePermissions?.stickyEpoch
      ? { generation: active.noteObservation.generation, epoch: notePermissions.stickyEpoch } : undefined;
    const gridId = active.stickyGridId ?? gridAreaParent(objectsById.current.get(object.id) ?? object)?.id;
    const awaited = Boolean(gridId && current.current.awaitsGridFollower?.(object.id));
    const gridFollower = gridId && gridAreaControls?.createNote
      ? prepareGridStickyFollower?.(object.id, gridId, value, gridAreaControls.observedRevision) : undefined;
    const task = new AbortController();
    stickyContinuation.current = task;
    const sameDraft = () => stickyContinuation.current === task && editing.current?.rich?.session === session;
    editor.current?.focus({ preventScroll: true });
    updateRichEdit({ saving: true, error: undefined });
    let saved: Awaited<ReturnType<typeof session.submit>>;
    try { saved = await session.submit(object.id, object.text ?? null, session.expectedFormat, value, format, task.signal); }
    catch { saved = false; }
    // Le champ s’est fermé pendant l’envoi : sans enregistrement confirmé, le texte revient à son auteur.
    if (interruptedSaves.current.delete(session) && saved !== true) keepDraft({ object, value }, false);
    if (!sameDraft()) return;
    if (saved !== true) {
      stickyContinuation.current = null;
      updateRichEdit(saved === 'conflict' ? { saving: false, conflicted: true,
        error: t('Le post-it a changé. Vous pouvez copier votre brouillon avant de le fermer.') }
        : { saving: false, needsExplicitSave: true, error: t('Le brouillon est conservé. Réessayez pour confirmer le post-it.') });
      return;
    }
    let next: BoardObject | undefined;
    let receipt: { revision: number; consume: () => boolean } | undefined;
    let failure = t('Le post-it est enregistré. Le post-it suivant n’a pas pu être ouvert.');
    if (!task.signal.aborted) {
      try {
        next = awaited ? undefined : blankNoteAfter(object.id);
        // Un modèle se remplit : la place attend déjà.
        if (next) current.current.onBlankFollower?.(object.id);
        else if (gridId && !current.current.freeNotesOverGrids) {
          if (!gridFollower) throw new Error(t('Cette zone en grille ne permet pas d’ajouter un post-it suivant.'));
          const prepared = await gridFollower(task.signal);
          if (prepared) {
            next = prepared.note;
            receipt = prepared;
          }
        } else {
          next = await current.current.appendSticky?.(object.id, value, task.signal, observed);
        }
      } catch (error) {
        if (gridId && error instanceof Error) failure = t('Le post-it est enregistré. {message}', { message: error.message });
      }
    }
    if (!sameDraft()) return;
    const cancelled = task.signal.aborted;
    flushSync(() => {
      stopEditing(false);
      if (cancelled || !next) return;
      stickyToOpen.current = { id: next.id, from: object.id, receipt };
      current.current.onSelection([next.id]);
    });
    if (next && !cancelled) return;
    catchFocus();
    if (!cancelled) current.current.onInteractionError?.(failure);
  }

  /** Un champ qui se ferme laisse le curseur sur la page : le tableau le reprend. */
  function catchFocus() {
    if (document.activeElement === document.body) surface.current?.focus({ preventScroll: true });
  }

  /** Affiche la saisie et lui donne le curseur avant la prochaine touche, qui se perdrait entre deux rendus. */
  function openAtOnce(open: () => void) {
    queueMicrotask(() => flushSync(open));
  }

  /** Une saisie que le rechargement de la page avait interrompue reprend dans son champ, curseur à la fin. */
  function resumeText(id: string, text: string, kept?: Pick<KeptText, 'format' | 'savedFormat'>) {
    if (!dimensions.current.width || !initialViewEstablished.current || !current.current.canEdit) return undefined;
    const object = objectsById.current.get(id);
    if (!object || editing.current) return false;
    flushSync(() => {
      current.current.onSelection([id]);
      beginEditing(object, { passage: { start: text.length, end: text.length } });
      const active = editing.current as Edit | null;
      if (active?.object.id !== id) return;
      // La mise en forme de la saisie revient avec elle, si personne n’a changé celle de l’objet entre-temps.
      const same = active.rich && kept?.format !== undefined && JSON.stringify(kept.savedFormat ?? null) === JSON.stringify(active.rich.format)
        && (kept.format === null || kept.format.label.basis === normalizeBoardRichTextLines(text));
      const rebased = same ? { ok: true as const, format: kept!.format! } : rebaseBoardRichTextDraft(active.value, text, active.rich?.format ?? null);
      if (rebased.ok) updateEdit({ ...active, value: text, ...(active.rich && { rich: { ...active.rich, format: rebased.format } }) });
      else stopEditing(false);
    });
    if ((editing.current as Edit | null)?.object.id !== id) return false;
    const topLeft = toScreen(object, viewport.current);
    const bottomRight = toScreen({ x: object.x + object.w, y: object.y + object.h }, viewport.current);
    if (topLeft.x < 16 || topLeft.y < 16 || bottomRight.x > dimensions.current.width - 16 || bottomRight.y > dimensions.current.height - 16) centerObject(object);
    requestDraw();
    return true;
  }

  /** Quitte la saisie en gardant le texte. Un brouillon que l’on ne peut plus enregistrer reste abandonnable. */
  function leaveEditing() {
    const { canEdit, writingReturns, notePermissions, onDraftKept = notePermissions?.preserveDraft } = current.current;
    const active = editing.current;
    if (active?.rich?.conflicted) return dropConflicted(active);
    // L’écriture revient dans un instant : la personne quitte le champ, et son texte part à ce moment-là.
    if (!canEdit && writingReturns && !onDraftKept && active && (active.rich ? richDraftChanged(active, active.rich) : active.value !== (active.object.text ?? ''))) {
      surface.current?.focus({ preventScroll: true });
      return;
    }
    // Contribution en pause : le champ se ferme sans pouvoir enregistrer, son texte reste à copier.
    if (active?.rich && !canEdit && active.value !== (active.object.text ?? '')) onDraftKept?.(active.value, active.object);
    stopEditing(canEdit || !active?.rich, { explicit: true });
  }

  /** Ferme un brouillon refusé, par un geste ailleurs, Échap ou son bouton : il revient à son auteur. */
  function dropConflicted(active: Edit) {
    keepDraft(active);
    stopEditing(false);
  }

  /** Le champ va se fermer sans pouvoir s’enregistrer : la personne retrouve ce qu’elle a tapé. */
  function keepDraft({ object, value }: { object: BoardObject; value: string }, closing = true) {
    if (value === (object.text ?? '')) return;
    if (props.onDraftKept) props.onDraftKept(value, object);
    else props.ownWrites?.returnText(value, 'context', closing);
  }

  /** Quelqu’un vient de supprimer ou de verrouiller l’objet : son texte ne pourra plus s’enregistrer. */
  function closeUnsaved({ object, value, rich }: Edit, reason: DropReason) {
    if (rich?.saving) interruptedSaves.current.add(rich.session);
    const writing = stillWriting(editor.current);
    clearRichComposition();
    stopEditing(false);
    if (rich?.saving) return;
    const { onDraftKept, ownWrites } = props;
    const typed = value !== fieldText(object) && value.trim() !== '';
    // La suite de la phrase rejoint le texte rendu : le champ n’a plus le curseur quand elle arrive.
    if (writing || typed && !onDraftKept) surface.current?.focus({ preventScroll: true });
    if (typed && !onDraftKept) ownWrites?.returnText(value, reason, true, writing);
    else {
      if (typed) onDraftKept?.(value, object);
      // Rien d’écrit encore : ce qui se tape maintenant visait ce champ, et revient avec le texte qu’il montrait.
      if (writing) catchTypedTail(value, whole => {
        if (whole.trim() === value.trim()) return;
        if (onDraftKept) onDraftKept(whole, object, typed ? value : undefined);
        else ownWrites?.returnText(whole, reason);
      });
    }
  }

  // Le tableau disparaît avec l’accès de la personne : ce qu’elle écrivait lui revient.
  const leaveField = useRef(() => {});
  leaveField.current = () => {
    const active = editing.current;
    if (!active) return;
    if (active.rich?.saving) interruptedSaves.current.add(active.rich.session);
    else keepDraft(active);
  };
  useEffect(() => () => leaveField.current(), []);

  function stopEditing(save: boolean, { explicit = false, afterSave }: { explicit?: boolean; afterSave?: () => void } = {}) {
    const active = editing.current;
    if (!active) return;
    if (stickyContinuation.current) {
      // La suite est déjà tapée : l’objet suivant se crée pour la recevoir.
      if (save && typing.holds()) return;
      stickyContinuation.current.abort();
      if (save) return;
      stickyContinuation.current = null;
    }
    const { object, value, rich, connectorLabel: label } = active;
    if (label) {
      updateEdit(null);
      requestDraw();
      if (save && value !== (object.text ?? '')) {
        const editor = current.current.notePermissions?.connectorLabel;
        if (!current.current.canEdit || !sameConnectorStyleTarget(label.target, editor?.target(object.id))
          || !editor?.commit(label.target, object.text ?? null, value || null)) label.preserve(value);
      }
      return;
    }
    // Un invité retrouve ce texte dans son brouillon, plus bas.
    if (save && !rich && !current.current.canEdit && current.current.writingReturns && !current.current.onDraftKept && !current.current.notePermissions?.preserveDraft) {
      notifyRichDraftDirty(value !== (object.text ?? '')); // La page retient un départ tant que ce texte n’est pas parti.
      return;
    }
    const sameScope = !rich || current.current.richTextScope === rich.session.scope;
    if (save && sameScope && object.type === 'text' && !value.trim() && !object.text?.trim() && !rich?.saving && current.current.canEdit) {
      clearRichComposition();
      beforeTextInput.current = null;
      richInputSelection.current = null;
      updateEdit(null);
      requestDraw();
      // Refermé vide, il ne se verrait plus : il disparaît, comme s’il n’avait pas été posé.
      if (!leavingToUndo.current) current.current.onEmptyText?.(object.id);
      afterSave?.();
      return;
    }
    if (save && rich?.conflicted) {
      if (explicit && !afterSave) dropConflicted(active);
      return;
    }
    const permissions = current.current.notePermissions;
    if (save && object.type === 'text' && permissions && !permissions.freeTextWritable) return;
    // Un bloc de texte vidé ne laisserait qu’un objet invisible : il part, sauf si quelqu’un d’autre vient d’y écrire.
    const emptied = save && !leavingToUndo.current && object.type === 'text' && !value.trim() && current.current.canEdit && !current.current.typing?.overlay.byObject.has(object.id)
      && current.current.onTextEmptied?.(object.id, object.text ?? null, true) === true;
    if (save && rich && sameScope) {
      if (rich.needsExplicitSave && !explicit && !current.current.holdRichText) return;
      if (richComposition.current) {
        richComposition.current.saveOnEnd = true;
        return;
      }
      if (rich.saving || !current.current.canEdit) return;
      const { session, format } = rich;
      const shape = isRichShapeEdit(active);
      const formatted = Boolean(format || session.expectedFormat || current.current.richTextFormats?.has(object.id));
      if (richDraftChanged(active, rich)
        && current.current.holdRichText?.(object.id, { text: object.text ?? null, format: session.expectedFormat }, { text: value, format }, formatted)) {
        clearRichComposition();
        beforeTextInput.current = null;
        richInputSelection.current = null;
        updateEdit(null);
        requestDraw();
        current.current.onTextFinished?.();
        afterSave?.();
        return;
      }
      if (rich.needsExplicitSave && !explicit) return;
      const needsRich = Boolean(afterSave && current.current.online !== false || formatted
        // Sans mise en forme, le texte attend dans la file commune, qui survit à une coupure et ne l’envoie jamais sous deux numéros.
        || (shape || current.current.placePrivateNote) && current.current.ownWrites?.awaits(object.id));
      if (richDraftChanged(active, rich) && needsRich && !emptied) {
        const task = shape ? new AbortController() : undefined;
        if (task) shapeRichTextSave.current = task;
        updateRichEdit({ saving: true, error: undefined });
        const settle = (result: Awaited<ReturnType<typeof session.submit>>) => {
          // Le champ s’est fermé avec les droits, pendant l’envoi : sans enregistrement confirmé, le texte revient à son auteur.
          if (interruptedSaves.current.delete(session)) {
            if (result !== true) keepDraft({ object, value }, false);
            return;
          }
          if (task?.signal.aborted || editing.current?.rich?.session !== session || current.current.richTextScope !== session.scope) return;
          if (task) shapeRichTextSave.current = null;
          if (result === true) flushSync(() => {
            stopEditing(false);
            // Une frappe déjà commencée peut rouvrir cet objet aussitôt : elle doit partir du texte confirmé.
            current.current.onTextFinished?.();
            afterSave?.();
          });
          else if (!editing.current.rich.conflicted) {
            if (result === 'conflict') updateRichEdit({ saving: false, conflicted: true,
              error: shape ? t('Le libellé a changé. Vous pouvez copier votre brouillon avant de le fermer.')
                : object.type === 'text' ? t('La zone de texte a changé. Vous pouvez copier votre brouillon avant de la fermer.')
                : t('Le post-it a changé. Vous pouvez copier votre brouillon avant de le fermer.') });
            else {
              updateRichEdit({ saving: false, needsExplicitSave: true, error: t('Le texte n’est pas encore enregistré. Votre brouillon est conservé.') });
              // La liaison vient de tomber : le texte l’attend sans retenir la personne ici.
              if (current.current.holdRichText?.(object.id, { text: object.text ?? null, format: session.expectedFormat }, { text: value, format }, true, session.submit)) flushSync(() => {
                stopEditing(false);
                current.current.onTextFinished?.();
                afterSave?.();
              });
            }
          }
        };
        void Promise.resolve().then(() => session.submit(object.id, object.text ?? null, session.expectedFormat, value, format, task?.signal))
          .then(settle, () => settle(false));
        return;
      }
    }
    clearRichComposition();
    beforeTextInput.current = null;
    richInputSelection.current = null;
    updateEdit(null);
    requestDraw();
    if (!sameScope || !save) return;
    if (fieldText(object) === value) { afterSave?.(); return; }
    const { canEdit, notePermissions, onDraftKept = notePermissions?.preserveDraft } = current.current;
    let waited = false;
    /** Ce qui ne peut pas s’enregistrer revient toujours à son auteur, par le brouillon de la page ou par la fenêtre du tableau. */
    const giveBack = (reason: DropReason) => {
      if (onDraftKept) onDraftKept(value);
      else if (value.trim()) current.current.ownWrites?.returnText(value, reason, !waited);
    };
    if (!canEdit) { giveBack('context'); return; }
    const guarded = lineObject(object) || object.type === 'card' || isRichShapeEdit(active);
    if (guarded && !hasEditableTextTarget(object)) { giveBack('unable'); return; }
    const patch = { text: value };
    // Le texte d’une autre personne, enregistré pendant la saisie, n’est jamais écrasé : le serveur refuse, et la page réunit ou rend le texte.
    const operation: BoardOperation = { id: crypto.randomUUID(), kind: 'update', objectId: object.id, patch, expectedText: object.text ?? null };
    const returnText = (reason: DropReason) => current.current.ownWrites?.returnText(value, reason);
    const [before, since] = [receivedText(object.id), current.current.ownWrites?.revision()];
    whenWritable({ ids: [object.id], alone: true, typed: true, dropped: returnText }, () => {
      if (waited) {
        // Pendant l’attente, l’objet a pu disparaître, être verrouillé, ou, chez un visiteur, recevoir la mise en forme d’une autre personne : le sien lui revient.
        // Un autre texte ou un autre style se réunit au sien.
        const latest = receivedText(object.id);
        const overtaken = since !== undefined && current.current.ownWrites?.changedByOthers(object.id, since);
        if (!latest || latest.locked && !before?.locked || notePermissions && overtaken && latest.format !== before?.format) {
          returnText(overtaken ? 'object' : 'unable');
          return;
        }
      }
      if (emptied && !current.current.typing?.overlay.byObject.has(object.id) && current.current.onTextEmptied?.(object.id, object.text ?? null)) { afterSave?.(); return; }
      const accepted = notePermissions ? notePermissions.commit(operation, active.noteObservation) : current.current.onOperation(operation);
      if (accepted === false) {
        giveBack('unable');
      // Le champ se ferme : sans le nouveau texte dans la même image, l’objet se vide et sa barre bouge un instant.
      } else {
        current.current.onTextFinished?.();
        afterSave?.();
      }
    }, () => ({ changes: new Map([[object.id, patch]]), ghosts: [] }));
    waited = true;
  }

  /** Texte reçu de cet objet, sans ce que montrent les gestes retenus. */
  function receivedText(id: string) {
    const object = withReceived(() => objectsById.current.get(id));
    return object && { text: object.text ?? '', locked: Boolean(object.locked), format: current.current.richTextFormats?.get(id) };
  }

  function clearLocalLaser() {
    usedLaser.current = false;
    hoverLaser.current = undefined;
    localLaser.current = [];
    current.current.onLaser?.(null);
    requestDraw(false);
  }

  function showLocalLaser(points: Vector[], now: number) {
    localLaser.current = updateLaserTrails(localLaser.current, [{ id: 'local', userId: '', color: '#e53964', points }], now);
    requestDraw(false);
  }

  function sendLaser(action: LaserStroke, now: number, immediately = false) {
    if (!action.dirty || (!immediately && now - action.lastSent < laserBatchInterval)) return;
    current.current.onLaser?.(action.points);
    action.lastSent = now;
    action.dirty = false;
    action.points = [action.last];
  }

  function traceLaser(point: Vector, stroke?: LaserStroke) {
    if (!current.current.canLaser || !(Math.abs(point.x) <= 1e8 && Math.abs(point.y) <= 1e8)) return stroke;
    const now = performance.now();
    if (!stroke) {
      stroke = { kind: 'laser', last: point, points: [point], lastSent: -Infinity, dirty: true };
      usedLaser.current = true;
      showLocalLaser([point], now);
    } else {
      if (distance(point, stroke.last) * viewport.current.zoom < 1) return stroke;
      showLocalLaser([stroke.last, point], now);
      stroke.last = point;
      if (stroke.points.length < laserPointLimit) stroke.points.push(point);
      else stroke.points[laserPointLimit - 1] = point;
      stroke.dirty = true;
    }
    sendLaser(stroke, now);
    return stroke;
  }

  function canHoldConnector() {
    const { canEdit, keyboardCreation, notePermissions, workshopCreation, prototypeLink, notePlacement, stickySketchMode } = current.current;
    return canEdit && keyboardCreation && !notePermissions && workshopCreation?.allows('connector') !== false
      && !prototypeLink && !notePlacement && !stickySketchMode;
  }

  function suggestionCurrent(draft: ConnectorDropDraft) {
    return canHoldConnector() && draft.current()
      && (draft.commit ? current.current.prepareConnectorDrop && !current.current.linkedCopyIds?.has(draft.source.id) : current.current.linkedObjects);
  }

  /** Suite d’un objet que la commande des formes et des post-it ne connaît pas, ou d’un visiteur. */
  function linkedDraft(source: BoardObject): ConnectorDropDraft | undefined {
    if (!current.current.linkedObjects || source.locked || current.current.linkedCopyIds?.has(source.id) || typeof HTMLElement.prototype.showPopover !== 'function') return;
    const seen = JSON.stringify(source);
    return { source, current: () => { const now = objectsById.current.get(source.id); return now === source || JSON.stringify(now) === seen; } };
  }

  function chooseSuggestion(target: LinkedChoice | 'free') {
    const chosen = pendingSuggestion.current;
    closeSuggestion();
    if (!chosen || !suggestionCurrent(chosen.draft)) return;
    const { onOperation, onSelection, onToolChange } = current.current;
    const { object, side, cell, point, draft, temporary } = chosen;
    let created: boolean | BoardObject = false;
    if (hitTest(point, true)) {
      current.current.onInteractionError?.(t('Un objet vient d’être placé ici. Reprenez la liaison.'));
      return;
    }
    if (target === 'free') {
      if (onOperation({ id: crypto.randomUUID(), kind: 'create', object }) === false) return;
      onSelection([object.id]);
    } else if (draft.commit && isDropTarget(target) && (draft.ready?.() !== false || !current.current.linkedObjects) && !(target === 'same' && shapeRotationDegrees(draft.source))) {
      created = draft.commit({ x: point.x, y: point.y, target, line: { route: object.lineRoute ?? 'straight',
        endArrow: object.lineEndArrow === 'none' ? 'none' : 'arrow', ...(side && { side }) } });
      if (!created) return;
    } else {
      const source = objectsById.current.get(draft.source.id)!;
      created = droppedObject(source, side, target === 'same' ? blankCopy(source) : linkedChoiceObject(target), point);
      if (!current.current.linkedObjects?.create([created, connectorBetween(source, created, { sourceSide: side, sourceCell: cell })])) return;
      onSelection([created.id]);
    }
    if (!temporary) onToolChange('select');
    surface.current?.focus({ preventScroll: true });
    // C tenu, on enchaîne les flèches : la touche répétée s’écrirait dans l’objet.
    if (typeof created === 'object' && !temporary && writtenAtOnce.has(created.type)) beginEditing(created);
  }

  function toggleCommentTool() {
    const { tool, toolBeforeConnector = tool, selectedIds, onPlaceComment, onCommentKey, onToolChange } = current.current;
    if (onCommentKey) return onCommentKey();
    if (toolBeforeConnector === 'comment') onToolChange('select');
    else if (onPlaceComment && !selectedIds.length) onToolChange('comment');
  }

  function endConnectorKey(canvas: HTMLCanvasElement) {
    if (!connectorKey.current) return;
    connectorKey.current = null;
    current.current.onTemporaryConnector?.(false);
    const action = interaction.current;
    if (action?.kind === 'create' && action.type === 'connector') {
      resetCameraGesture(canvas);
      requestDraw();
    }
  }

  function activateLaserKey(canvas: HTMLCanvasElement, screen = hoverResize.current?.screen) {
    const held = laserKey.current;
    if (!held || !current.current.canLaser || !current.current.keyboardLaser) return;
    if (held.timer !== undefined) {
      window.clearTimeout(held.timer);
      held.timer = undefined;
      placeEraserCursor();
      refreshResizeCursor(canvas);
      current.current.onTemporaryLaser?.(true);
    }
    if (screen) {
      const point = toWorld(screen, viewport.current);
      if (pointInCanvas(point)) held.stroke = traceLaser(point, held.stroke);
    }
  }

  function endLaserKey(canvas: HTMLCanvasElement) {
    const held = laserKey.current;
    if (!held) return;
    laserKey.current = null;
    if (held.timer !== undefined) {
      window.clearTimeout(held.timer);
      return;
    }
    if (usedLaser.current) clearLocalLaser();
    if (current.current.tool === 'eraser') placeEraserCursor(hoverResize.current?.screen);
    refreshResizeCursor(canvas);
    current.current.onTemporaryLaser?.(false);
  }

  function touchMidpoint(first: Vector, second: Vector, canvas: HTMLCanvasElement) {
    return localPoint({ clientX: (first.x + second.x) / 2, clientY: (first.y + second.y) / 2 }, canvas);
  }

  /** La paume posée avant le stylet ne retient pas le trait : son geste s’arrête là. */
  function dropTouches(canvas: HTMLCanvasElement) {
    const touch = touchGesture.current;
    if (activePointer.current !== null) resetCameraGesture(canvas);
    for (const id of touch.points.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    touch.points.clear();
    touch.navigating = false;
    touch.anchor = null;
    touch.selection = null;
    activePointer.current = null;
    interaction.current = null;
    requestDraw();
  }

  function rebaseTouchGesture(canvas: HTMLCanvasElement) {
    const touch = touchGesture.current;
    const points = touch.points.entries();
    const first = points.next().value;
    const second = points.next().value;
    if (!first || !second) { touch.anchor = null; return; }
    const camera = viewport.current;
    touch.anchor = {
      ids: [first[0], second[0]],
      world: toWorld(touchMidpoint(first[1], second[1], canvas), camera),
      separation: Math.max(1, distance(first[1], second[1])),
      zoom: camera.zoom,
    };
  }

  /** Sélection multiple qui s’agrandit d’un bloc. Une liaison attachée aux deux bouts suit ses objets, elle n’a pas de taille à elle. */
  function scalableSelection(selectedIds: readonly string[] = current.current.selectedIds, single = false): SelectionScale | undefined {
    const { stickyResizeRevision, onOperations, notePermissions, linkedCopyIds, selectedMindMapBranchId, layoutObjects } = current.current;
    if (!onOperations || notePermissions || selectedMindMapBranchId && selectedIds === current.current.selectedIds
      || !selectedIds.length || selectedIds.length > MAX_INTERACTION_CHANGES) return;
    // Un trait seul s’agrandit comme un croquis ; les autres objets seuls ont leurs propres poignées.
    if (!single && selectedIds.length === 1 && objectsById.current.get(selectedIds[0])?.type !== 'pen') return;
    const visible = selectedIds.flatMap(id => objectsById.current.get(id) ?? []);
    // Dans un groupe, une branche repliée de carte mentale suit ce qui se voit.
    let selected = layoutObjects ? [...visible, ...hiddenMembersOfSelectedGroups(layoutObjects, previousObjects.current, selectedIds)] : visible;
    // Seule, une branche repliée suit aussi le nœud qui la cache.
    if (layoutObjects) selected = [...selected, ...foldedBranches(layoutObjects, current.current.foldedNodes ?? new Set(), selected)];
    const holdsArea = visible.some(object => object.type === 'frame');
    if (holdsArea) {
      if (!current.current.scaleBatches || !areaGesturesActive() || single) return;
      selected = scaledAreaContent(layoutObjects ?? previousObjects.current, selected.map(({ id }) => id)) ?? [];
    }
    if (visible.length < selectedIds.length || !selected.length || selected.length > MAX_INTERACTION_CHANGES
      || selected.some(object => !canMove(object) || gridAreaParent(object) || linkedCopyIds?.has(object.id))) return;
    const objects = selected.filter(object => !(object.fromId && object.toId));
    const box = selectionFrame(visible);
    if (!box || !objects.length) return;
    const freeStickies = selected.every(({ type, groupId, rotation }) => type === 'sticky' && !groupId && !rotation);
    return { ids: selectedIds, objects, frame: { x: box.x, y: box.y, w: box.width, h: box.height }, stickyRevision: freeStickies ? stickyResizeRevision : undefined };
  }

  /** Ce qui tourne d’un bloc, et le cadre dont les coins portent la poignée. */
  function turnTarget(selectedIds: readonly string[] = current.current.selectedIds): { selection: SelectionScale; box: BoardObject; base: number } | undefined {
    const { turnsSelection, shapeRotationDrag, canEdit, tool, prototypeLink, notePlacement } = current.current;
    if (!turnsSelection || shapeRotationDrag || !canEdit || tool !== 'select' || prototypeLink || notePlacement) return;
    const selection = scalableSelection(selectedIds, true);
    if (!selection || !selection.objects.every(canTurn)) return;
    const [only] = selection.objects;
    if (selectedIds.length === 1) {
      // Une ligne seule se tourne par ses bouts ; un trait, par le cadre qu’on voit autour de lui.
      if (lineObject(only)) return;
      if (only.type !== 'pen') return { selection, box: only, base: shapeRotationDegrees(only) };
    }
    const { x, y, w, h } = selection.frame;
    return { selection, box: { id: '', type: 'rect', x, y, w, h }, base: 0 };
  }

  function turnCurrent(selection: SelectionScale) {
    return sameScale(selection, turnTarget()?.selection);
  }

  function turnGripAt(screen: Vector, touching = false) {
    const target = turnTarget();
    const camera = viewport.current;
    if (target && (touching ? touchesRotationGrip(target.box, camera, screen) : rotationCornerAt(target.box, camera, screen) !== undefined)) return target;
  }

  /** Places d’une sélection tirée par un coin ou un côté, chaque texte tenant dans la sienne. */
  function pulledPlaces({ objects, frame, handle, free }: SelectionPull, end: Vector, keepProportions?: boolean) {
    if (!free) return scaledSelection(objects, handle as SelectionHandle, end, frame);
    return stretchedSelection(objects, handle, keepProportions ? diagonalEnd(frame, handle, end) : end, frame, (object, place): ScaledPlace => {
      const format = current.current.richTextFormats?.get(object.id);
      const next = { ...object, ...place };
      if (object.type === 'text') return { ...place, ...growText(next, fittedTextHeight(next, format)) };
      if (!isMindMapNode(object)) return place;
      const size = resizedMindMapNode(next, format, place);
      return { ...place, ...size, x: place.x - (handle.includes('w') ? size.w - place.w : 0), y: place.y - (handle.includes('n') ? size.h - place.h : 0) };
    });
  }

  function selectionScaleCurrent(selection: SelectionScale) {
    const { canEdit, tool, prototypeLink, notePlacement } = current.current;
    if (!canEdit || tool !== 'select' || prototypeLink || notePlacement) return false;
    return sameScale(selection, scalableSelection());
  }

  /** Mêmes objets, aux mêmes places. Confirmer sa propre écriture remplace un objet sans le déplacer. */
  function sameScale(selection: SelectionScale, latest: SelectionScale | undefined, since?: number): latest is SelectionScale {
    return latest?.objects.length === selection.objects.length
      && selection.objects.every((object, index) => latest.objects[index].id === object.id && stillPlaced(object, latest.objects[index], since));
  }

  /** Arrête le geste sur plusieurs objets que quelqu’un d’autre vient de changer : rien n’est écrit. */
  function cancelChangedSelectionGesture() {
    const active = interaction.current;
    const resizing = active?.kind === 'resize' && active.selection && !selectionScaleCurrent(active.selection);
    if (!surface.current || !resizing && (active?.kind !== 'spacing' || spacingCurrent(active))) return;
    resetCameraGesture(surface.current);
    if (current.current.canEdit) current.current.onInteractionError?.(resizing ? t('La sélection a changé pendant le redimensionnement. Réessayez.')
        : t('La sélection a changé pendant le réglage de l’écart. Réessayez.'));
    requestDraw();
  }

  /** Colonnes et rangées de la sélection, quand on peut en régler l’écart. */
  function spacingSelection(objects: ReadonlyMap<string, BoardObject> = objectsById.current): SpacingGrid | undefined {
    const { canEdit, tool, prototypeLink, notePlacement, selectedIds, notePermissions, onOperations, selectedMindMapBranchId } = current.current;
    if (!canEdit || tool !== 'select' || prototypeLink || notePlacement || notePermissions || !onOperations || selectedMindMapBranchId || editing.current
      || selectedIds.length < 2 || selectedIds.length > MAX_INTERACTION_CHANGES) return;
    const members = spacedMembers(selectedIds, objects);
    // Sur un objet minuscule à l’écran, les traits prendraient la place de l’objet.
    if (!members || members.some(({ w, h }) => Math.min(w, h) * viewport.current.zoom < smallestSpacedSide)) return;
    return spacingGrid(members);
  }

  function spacedMembers(ids: readonly string[], objects: ReadonlyMap<string, BoardObject> = objectsById.current) {
    const members: BoardObject[] = [];
    for (const id of ids) {
      const object = objects.get(id);
      if (!object || !canMove(object) || object.groupId || object.type === 'frame' || lineObject(object) || isMindMapNode(object)
        || gridAreaParent(object) || shapeRotationDegrees(object)) return;
      members.push(object);
    }
    return members;
  }

  function spacingTargetAt(point: Vector) {
    const { zoom } = viewport.current;
    const grid = spacingSelection();
    const line = grid && spacingLineAt(grid, point, (touched.current ? 16 : 6) / zoom);
    if (!line) return;
    const { selectedIds } = current.current;
    // Un objet posé entre ceux de la sélection, ou une réaction, garde son clic ; ce qui les porte tous reste un fond.
    const under = hitTest(point);
    if (under && !selectedIds.includes(under.id) && !selectionBackdrop(under)
      || stickyReactionAt(toScreen(point, viewport.current))) return;
    return { ...line, bands: grid[line.axis].length, ids: selectedIds };
  }

  function spacingCurrent({ axis, bands, ids }: Extract<Interaction, { kind: 'spacing' }>) {
    const { selectedIds } = current.current;
    return selectedIds.length === ids.length && ids.every((id, index) => selectedIds[index] === id) && spacingSelection()?.[axis].length === bands;
  }

  /** Curseurs du clavier : posés sur le premier intervalle de chaque direction, avec la valeur en cours. */
  function showSpacing(grid: SpacingGrid | undefined, camera: Viewport) {
    const gaps: SpacingGaps = {};
    const boxes: SpacingBoxes = {};
    for (const axis of spacingAxes) {
      if (!grid || grid[axis].length < 2) continue;
      gaps[axis] = Math.round(bandGap(grid[axis], 0));
      const [first] = spacingIntervals(grid, axis);
      boxes[axis] = { ...toScreen(first, camera), width: first.width * camera.zoom, height: first.height * camera.zoom };
    }
    spacingBoxes.current = boxes;
    setSpacingGaps(shown => shown.x === gaps.x && shown.y === gaps.y ? shown : gaps);
    placeSpacingSliders(spacingLayer.current, boxes, dimensions.current);
  }

  function stepSpacing(axis: SpacingAxis, steps: number) {
    const { selectedIds } = current.current;
    const bands = spacingSelection()?.[axis];
    if (!bands || bands.length < 2) return;
    const stepped = (latest: readonly SpacingBand[]) => steppedGap(bandGap(latest, 0), steps);
    const origin = { x: 0, y: 0 };
    whenWritable({ ids: selectedIds, alone: true, confirmed: () => spacingChangesArea(axis, stepped, selectedIds) },
      () => fromReceived(() => latestCommands.current.changeSpacing(axis, stepped, selectedIds)),
      () => heldGesture({ kind: 'spacing', axis, index: 0, bands: bands.length, ids: selectedIds, start: origin, end: origin, gap: stepped(bands) }));
  }

  /** Nouvelle place de plusieurs objets. Comme en les glissant, ils partent d’un bloc quand l’un d’eux change de zone ; sinon, `send` les envoie. */
  function sendPlaces(places: NonNullable<Parameters<typeof areaUpdates>[2]>, send: () => void) {
    const { onOperation, onOperations, onInteractionError } = current.current;
    const areas = areaGesturesActive() ? currentAreas() : undefined;
    const asked = places;
    if (areas && current.current.tableContents) places = carriedPlaces(areas, places);
    const drop = areas && placedBoardMembers(areas, places);
    if (areas && drop && (drop.parents.size || places !== asked)) {
      const updates = areaUpdates(areas.objects, drop.parents, places);
      if (!updates.ok) return onInteractionError?.(updates.error.message);
      const operations: BoardOperation[] = updates.operations.map(operation => ({ id: crypto.randomUUID(), ...operation }));
      if (operations.length > 1) onOperations?.(operations, true);
      else onOperation(operations[0]);
    } else send();
    if (drop?.crowded) onInteractionError?.(t('Cette zone est pleine : elle réunit déjà {count} objets.', { count: areaMemberLimit }));
    current.current.onMoveFinished?.();
  }

  /** Places que donnerait cet écart ; rien si ces objets ne le permettent plus. */
  function spacedPlaces(axis: SpacingAxis, gap: SpacingChange, ids: readonly string[], count?: number) {
    const members = spacedMembers(ids);
    const bands = members && spacingGrid(members)?.[axis];
    if (!bands || bands.length < 2 || count !== undefined && bands.length !== count) return;
    return new Map([...spacedPositions(bands, axis, typeof gap === 'number' ? gap : gap(bands))].map(([id, position]) => {
      const { x, y } = objectsById.current.get(id)!;
      return [id, { x, y, [axis]: position }] as const;
    }));
  }

  /** Cet écart ferait changer un objet de zone : tout partirait d’un bloc, comme en les glissant. */
  function spacingChangesArea(axis: SpacingAxis, gap: SpacingChange, ids: readonly string[]) {
    if (!areaGesturesActive()) return false;
    return withReceived(() => {
      const places = spacedPlaces(axis, gap, ids);
      return Boolean(places && (placedBoardMembers(currentAreas(), places).parents.size || current.current.tableContents && carriedPlaces(currentAreas(), places) !== places));
    });
  }

  /** Toutes les colonnes ou toutes les rangées prennent cet écart, en une seule annulation. Faux si ces objets ne le permettent plus. */
  function changeSpacing(axis: SpacingAxis, gap: SpacingChange, ids: readonly string[], count?: number) {
    const places = spacedPlaces(axis, gap, ids, count);
    if (!places) return false;
    if (places.size) sendPlaces(places, () => sendSeparately([...places].map(([objectId, place]) =>
      ({ id: crypto.randomUUID(), kind: 'update', objectId, patch: { [axis]: place[axis] } }))));
  }

  function canResizeText(object: BoardObject) {
    const { textResizeRevision, notePermissions, linkedCopyIds } = current.current;
    return textResizeRevision !== undefined && !notePermissions && object.type === 'text' && !object.locked
      && isShapeRotationTarget(object) && !linkedCopyIds?.has(object.id);
  }

  /** Un coin tiré ne coupe aucun texte : chaque ligne et chaque colonne s’arrête à ce que demande son contenu. */
  function squeezedByCorner({ object, handle }: Extract<Interaction, { kind: 'resize' }>, { w = object.w, h = object.h }: Partial<FrameBounds>) {
    return resizedTable(object, { w, h }, { right: handle.includes('w'), bottom: handle.includes('n') });
  }

  /** Un tableau garni change toujours de taille par ses rangs : ses objets suivent leur cellule. */
  function resizedTable(object: BoardObject, size: Pick<FrameBounds, 'w' | 'h'>, hold?: TableContentChange['hold']) {
    if (!canWriteCells(object)) return;
    return squeezedTable(object, size, hold)
      ?? (current.current.tableContents && areaGesturesActive() && tableContents(currentAreas()).has(object.id) ? scaledTable(object, size, hold) : undefined);
  }

  /** Enregistre un tableau arrêté par son contenu, recalculé si quelqu’un l’a changé ; l’aperçu reste jusque-là. */
  function commitSqueezedTable(object: BoardObject, change: TableContentChange) {
    const held = previewTable(object, settleTable(object, change), writeTableStyle);
    previewTableObject(held);
    const [rows, columns] = [change.sizes!.rows.length, change.sizes!.columns.length];
    void Promise.resolve(current.current.tableCells!.edit(object.id, (_, now) =>
      now.length === rows && now[0].length === columns ? change : t('Le tableau vient de changer. Réessayez.'))).finally(() => previewTableObject(null, held));
  }

  /** Changer la largeur d’un texte refait ses lignes : sa hauteur suit aussitôt. */
  function resizedGeometry(action: Extract<Interaction, { kind: 'resize' }>): ReturnType<typeof resized> {
    const patch = resized(action);
    const squeezed = squeezedByCorner(action, patch);
    if (squeezed) {
      const { x, y, w, h, points } = previewTable(action.object, settleTable(action.object, squeezed), writeTableStyle);
      return { x, y, w, h, points };
    }
    // Un nœud de carte mentale s’arrête à son texte : sa lettre ne rétrécit pas, et rien ne s’y couperait sans se voir.
    if (isMindMapNode(action.object)) {
      const wanted = { ...action.object, ...patch };
      const { w, h } = resizedMindMapNode(wanted, current.current.richTextFormats?.get(wanted.id), wanted);
      return { x: wanted.x - (action.handle.includes('w') ? w - wanted.w : 0), y: wanted.y - (action.handle.includes('n') ? h - wanted.h : 0), w, h };
    }
    if (action.textRevision === undefined || patch.fontSize !== undefined || patch.w === action.object.w) return patch;
    const object = { ...action.object, ...patch };
    return { ...patch, ...growText(object, fittedTextHeight(object, current.current.richTextFormats?.get(object.id))) };
  }

  function textResizeCurrent(source: BoardObject) {
    const { selectedIds, canEdit, tool, prototypeLink, notePlacement } = current.current;
    return canEdit && tool === 'select' && !prototypeLink && !notePlacement && selectedIds.length === 1 && selectedIds[0] === source.id
      && sameResizedText(source);
  }

  function sameResizedText(source: BoardObject) {
    // During layout, the drawing index still describes the previous scene.
    const object = current.current.objects.find(item => item.id === source.id);
    return !current.current.textResizeBusy && object && canResizeText(object) && object.x === source.x && object.y === source.y && object.w === source.w && object.h === source.h
      && object.fontSize === source.fontSize && object.rotation === source.rotation && object.rotationActive === source.rotationActive;
  }

  function textResizeTargetAt(point: Vector, object: BoardObject): ResizeTarget | undefined {
    const local = rotateShapePoint(object, point, true);
    const zoom = viewport.current.zoom;
    const padding = selectionOutlinePadding / zoom;
    const outline = textHandles({ x: object.x - padding, y: object.y - padding, width: object.w + padding * 2, height: object.h + padding * 2 });
    const handles = textHandles(bounds(object));
    let nearest: TextGrip | undefined;
    let closest = 10 / zoom;
    for (const handle of Object.keys(outline) as TextGrip[]) {
      const gap = distance(local, outline[handle]);
      if (gap <= closest) {
        closest = gap;
        nearest = handle;
      }
    }
    if (!nearest) return;
    const opposite = nearest === 'w' ? 'e' : nearest === 'e' ? 'w' : oppositeCorner[nearest];
    return { object, handle: nearest, anchor: rotateShapePoint(object, handles[opposite]), grip: rotateShapePoint(object, handles[nearest]),
      textRevision: current.current.textResizeRevision };
  }

  function resizeTargetAt(point: Vector, object: BoardObject): ResizeTarget | undefined {
    const shown = object.type === 'frame' ? frameBox(object) : object;
    const handles = corners(bounds(shown));
    if (shapeRotationDegrees(object)) {
      for (const handle of Object.keys(handles) as Corner[]) handles[handle] = rotateShapePoint(object, handles[handle]);
    }
    const zoom = viewport.current.zoom;
    if (isGridArea(object)) {
      const { nw, se } = handles;
      const middle = shown.y + shown.h / 2;
      if (Math.abs(point.x - se.x) <= 9 / zoom && point.y >= nw.y && point.y <= se.y) {
        return { object, handle: 'e', anchor: nw, grip: { x: se.x, y: middle } };
      }
      return;
    }
    // De loin, les coins d’un petit objet se touchent : le plus proche répond.
    const [corner] = (Object.keys(handles) as Corner[]).filter(handle => distance(handles[handle], point) <= 10 / zoom)
      .sort((left, right) => distance(handles[left], point) - distance(handles[right], point));
    if (corner) return { object, handle: corner, anchor: handles[oppositeCorner[corner]], grip: handles[corner] };
    if (object.type !== 'frame' && !basicShape(object.type)) return;

    if (shapeRotationDegrees(object)) {
      const local = rotateShapePoint(object, point, true);
      const { x, y, w, h } = object;
      const tolerance = (selectionOutlinePadding + 2) / zoom;
      const edge = (handle: ResizeHandle, anchor: Vector, grip: Vector) =>
        ({ object, handle, anchor: rotateShapePoint(object, anchor), grip: rotateShapePoint(object, grip) });
      if (local.y >= y && local.y <= y + h) {
        if (Math.abs(local.x - x) <= tolerance) return edge('w', { x: x + w, y: y + h / 2 }, { x, y: local.y });
        if (Math.abs(local.x - x - w) <= tolerance) return edge('e', { x, y: y + h / 2 }, { x: x + w, y: local.y });
      }
      if (local.x >= x && local.x <= x + w) {
        if (Math.abs(local.y - y) <= tolerance) return edge('n', { x: x + w / 2, y: y + h }, { x: local.x, y });
        if (Math.abs(local.y - y - h) <= tolerance) return edge('s', { x: x + w / 2, y }, { x: local.x, y: y + h });
      }
      return;
    }

    const { nw, se } = handles;
    const tolerance = (selectionOutlinePadding + 2) / zoom;
    if (point.y >= nw.y && point.y <= se.y) {
      if (Math.abs(point.x - nw.x) <= tolerance) return { object, handle: 'w', anchor: se, grip: nw };
      if (Math.abs(point.x - se.x) <= tolerance) return { object, handle: 'e', anchor: nw, grip: se };
    }
    if (point.x >= nw.x && point.x <= se.x) {
      if (Math.abs(point.y - nw.y) <= tolerance) return { object, handle: 'n', anchor: se, grip: nw };
      if (Math.abs(point.y - se.y) <= tolerance) return { object, handle: 's', anchor: nw, grip: se };
    }
  }

  function selectedResizeTarget(point: Vector, shift: boolean): ResizeTarget | undefined {
    const { canEdit, tool, prototypeLink, notePlacement, selectedIds, notePermissions, linkedCopyIds } = current.current;
    if (!canEdit || tool !== 'select' || prototypeLink || notePlacement || current.current.selectedMindMapBranchId) return;
    const selection = scalableSelection();
    if (selection) {
      const { zoom } = viewport.current;
      const whole = selection.frame;
      const padding = groupOutlinePadding / zoom;
      const frame = { x: whole.x - padding, y: whole.y - padding, w: whole.w + 2 * padding, h: whole.h + 2 * padding };
      const handle = (Object.keys(oppositeCorner) as Corner[]).find(corner => distance(boxCorner(frame, corner), point) <= (touched.current ? 20 : 10) / zoom);
      const free = stretchesFreely(selection.objects);
      if (handle) return { object: selection.objects[0], handle, anchor: boxCorner(whole, oppositeCorner[handle]), grip: boxCorner(whole, handle),
        selection: { ...selection, handle, free }, ...(free && { keepProportions: shift }) };
      if (!free) return;
      const [right, bottom, middle, center] = [frame.x + frame.w, frame.y + frame.h, frame.x + frame.w / 2, frame.y + frame.h / 2];
      const reach = (touched.current ? 20 : 9) / zoom;
      // Un côté se tire par sa prise du milieu : ailleurs sur le cadre, on entoure ou on déplace encore des objets.
      const side = ([['w', frame.x, center], ['e', right, center], ['n', middle, frame.y], ['s', middle, bottom]] as const)
        .find(([, x, y]) => distance({ x, y }, point) <= reach)?.[0];
      if (!side || (side === 'w' || side === 'e' ? whole.w : whole.h) <= 0) return;
      const start = { x: side === 'w' ? whole.x : whole.x + whole.w, y: side === 'n' ? whole.y : whole.y + whole.h };
      return { object: selection.objects[0], handle: side, anchor: start, grip: start, selection: { ...selection, handle: side, free } };
    }
    if (selectedIds.length !== 1) return;
    const object = objectsById.current.get(selectedIds[0]);
    if (!object || gridAreaParent(object) || (isGridArea(object) && !current.current.gridAreaControls)
      || !canResizeSelection(object, notePermissions)) return;
    if (canResizeText(object)) return textResizeTargetAt(point, object);
    // Une zone en grille ne règle que sa largeur, et une copie liée suit la taille de son original.
    const proportionalResize = object.type === 'sticky' || !isGridArea(object) && !linkedCopyIds?.has(object.id) && object.w >= 16 && object.h >= 16;
    const target = resizeTargetAt(point, object);
    return target && (proportionalResize ? { ...target, keepProportions: keepsProportions(object, shift) } : target);
  }

  function stickyReactionAt(screen: Vector) {
    return current.current.stickyReactionAction && paintedReactionAt(screen);
  }

  /** Un objet posé devant `id` cache ce point. */
  function covered(id: string, point: Vector, objects: readonly BoardObject[]) {
    const rank = orderedIndices.current.get(id) ?? -1;
    return objects.some(object => hidesBehind(object) && (orderedIndices.current.get(object.id) ?? -1) > rank && contains(bounds(rotatedShapeBounds(object)), point));
  }

  /** Réaction peinte sous ce point, si aucun objet ne la recouvre. */
  function paintedReactionAt(screen: Vector, tool: Tool = 'select') {
    const painted = paintedReactions.current;
    if (painted?.observedRevision === undefined || current.current.tool !== tool || space.current
      || current.current.notePlacement || current.current.prototypeLink || editing.current) return;
    const point = toWorld(screen, painted.camera);
    let target: PaintedReaction | undefined;
    for (let index = painted.targets.length - 1; index >= 0; index--) {
      if (contains(painted.targets[index].box, point)) {
        target = painted.targets[index];
        break;
      }
    }
    if (!target || objectsById.current.get(target.objectId)?.type !== 'sticky') return;
    if (covered(target.objectId, point, orderedObjects.current)) return;
    return { target, observedRevision: painted.observedRevision, camera: painted.camera };
  }

  function reportReactionHover(canvas: HTMLCanvasElement, reaction?: ReturnType<typeof paintedReactionAt>) {
    if (!reaction && !reactionHovered.current) return;
    reactionHovered.current = Boolean(reaction);
    const { stickyReactionNames } = current.current;
    if (!reaction || !stickyReactionNames) { stickyReactionNames?.show(null); return; }
    const { target: { objectId, kind, count, box }, observedRevision, camera } = reaction;
    const bounds = canvas.getBoundingClientRect();
    const corner = toScreen(box, camera);
    stickyReactionNames.show({ objectId, kind, count, observedRevision, box: {
      x: bounds.left + corner.x, y: bounds.top + corner.y, width: box.width * camera.zoom, height: box.height * camera.zoom,
    } });
  }

  /** Noms entiers des étiquettes peintes sous la souris, si aucun autre objet ni aucune réaction ne les recouvre. */
  function hintAt(screen: Vector): Hint | undefined {
    const { tool, tagColors, notePlacement, prototypeLink, stickySketchMode } = current.current;
    if (tool !== 'select' && tool !== 'hand' || activePointer.current !== null || editing.current || notePlacement || prototypeLink || stickySketchMode
      || paintedReactionAt(screen, tool)) return;
    const camera = viewport.current;
    const point = toWorld(screen, camera);
    const object = hitTest(point, false, false, true);
    if (object?.type !== 'sticky') return;
    const painted = stickyTagsAt(object, tagColors, camera.zoom, rotateShapePoint(object, point, true));
    if (!painted) return;
    const box = rotatedShapeBounds(object, painted);
    return { key: JSON.stringify([object.id, painted.names, painted.names.map(name => tagColors?.get(stickyTagKey(name)))]),
      box: { ...toScreen(box, camera), w: box.w * camera.zoom, h: box.h * camera.zoom },
      content: painted.names.map(label => <TagChip key={label} tag={{ label, color: tagColors?.get(stickyTagKey(label)) }}/>) };
  }

  /** Place du bouton « Ajouter une réaction ». */
  function noteCornerAt(id: string): NoteCorner | undefined {
    const object = objectsById.current.get(id);
    if (object?.type !== 'sticky' || object.opacity === 0) return;
    // À droite des pastilles, ou à leur place quand il n’y en a pas.
    const { zoom } = viewport.current;
    const size = clamp(pillHeight * zoom, 20, 28);
    const last = paintedReactions.current?.targets.filter(({ objectId }) => objectId === id).at(-1)?.box;
    const start = pillStart(object);
    const { x, y } = toScreen(last ? { x: last.x + last.width, y: last.y } : start, viewport.current);
    return { id, size, note: toScreen(object, viewport.current), x: x + (last ? 4 : 0) + size / 2, y: y + pillHeight * zoom / 2 };
  }

  /** Post-it sous la souris qui peut recevoir une réaction ; choisi, sa barre porte déjà la commande. */
  function reactionNoteAt(screen: Vector): NoteCorner | undefined {
    const { tool, selectedIds, linkedCopyIds, notePlacement, prototypeLink, stickySketchMode, voting } = current.current;
    if (tool !== 'select' || activePointer.current !== null || editing.current || notePlacement || prototypeLink || stickySketchMode || voting || space.current) return;
    const camera = viewport.current;
    // Les pastilles débordent du post-it : passer dessus ne le quitte pas.
    const point = toWorld(screen, camera);
    // La place du bouton rond et le vide qui le précède non plus.
    const pill = paintedReactions.current?.targets.find(({ box }) => contains({ ...box, width: box.width + 34 / camera.zoom }, point, 1 / camera.zoom))?.objectId;
    const object = pill && !covered(pill, point, orderedObjects.current) ? objectsById.current.get(pill) : hitTest(point, false, false, true);
    if (object?.type !== 'sticky' || selectedIds.includes(object.id) || linkedCopyIds?.has(object.id) || Math.min(object.w, object.h) * camera.zoom < 40) return;
    return noteCornerAt(object.id);
  }

  /** Bandeau de la légende d’une image modifiable sous la souris. */
  function captionAt(screen: Vector): CaptionTarget | undefined {
    const { tool, canEdit, linkedCopyIds, notePlacement, prototypeLink, stickySketchMode, voting } = current.current;
    if (!canEdit || tool !== 'select' || activePointer.current !== null || editing.current || notePlacement || prototypeLink || stickySketchMode || voting) return;
    const camera = viewport.current;
    const object = hitTest(toWorld(screen, camera), false, false, true);
    const context = surface.current?.getContext('2d');
    if (object?.type !== 'image' || object.locked || linkedCopyIds?.has(object.id) || object.w * camera.zoom < 64 || !context) return;
    context.save();
    const band = captionReached(context, object, camera.zoom)?.band;
    context.restore();
    if (!band) return;
    const box = rotatedShapeBounds(object, band);
    return { id: object.id, box: { ...toScreen(box, camera), w: box.w * camera.zoom, h: box.h * camera.zoom } };
  }

  function refreshResizeCursor(canvas: HTMLCanvasElement) {
    if (activePointer.current !== null || touchGesture.current.navigating) { reportReactionHover(canvas); return; }
    if (current.current.stickySketchMode) {
      canvas.style.cursor = stickySketchBrush.current === 'eraser' ? 'cell' : 'crosshair';
      return;
    }
    const hover = hoverResize.current;
    const target = !space.current && hover && selectedResizeTarget(toWorld(hover.screen, viewport.current), hover.shift);
    const spaced = !space.current && hover && !target && !zoomKey.current && !laserKey.current ? spacingTargetAt(toWorld(hover.screen, viewport.current)) : undefined;
    if (hoverSpacing.current?.axis !== spaced?.axis || hoverSpacing.current?.index !== spaced?.index) {
      hoverSpacing.current = spaced;
      requestDraw();
    }
    const line = !space.current && hover && !target && !spaced ? lineUnder(hover.screen) : undefined;
    if (hoverLine.current !== line?.id) {
      hoverLine.current = line?.id;
      requestDraw();
    }
    const voted = !space.current && hover && !touched.current && current.current.voting ? votedAt(hover.screen) : undefined;
    const votedId = voted === 'refused' ? undefined : voted?.id;
    if (hoverVote.current !== votedId) {
      hoverVote.current = votedId;
      requestDraw();
    }
    const grip = !space.current && hover && !touched.current ? connectionGripAt(hover.screen) : undefined;
    if (linkAhead.current?.source !== grip?.object || linkAhead.current?.side !== grip?.side) {
      const pair = grip && linkedPair(grip.object, grip.side);
      linkAhead.current = grip && { source: grip.object, side: grip.side, pair: typeof pair === 'string' ? undefined : pair };
      requestDraw();
    }
    const segment = line && hover && !hover.shift && lineSegmentAt(line, toWorld(hover.screen, viewport.current));
    const turning = hover && (rotationGripAt(hover.screen) ?? turnGripAt(hover.screen)?.box);
    const cursor = laserKey.current && laserKey.current.timer === undefined ? 'crosshair'
      : space.current ? 'grab' : zoomKey.current ? (zoomKey.current.out ? 'zoom-out' : 'zoom-in')
      : hover && connectionGripAt(hover.screen) ? 'crosshair'
      : hover && !target && turning ? rotationCursor(rotationCornerAt(turning, viewport.current, hover.screen) ?? 135)
      : hover && (lineEndAt(hover.screen) || lineLabelAt(hover.screen)) ? 'grab'
      : target && target.textRevision !== undefined && current.current.textResizeBusy ? 'wait'
      : target ? resizeTargetCursor(target) : spaced ? spacingCursor[spaced.axis] : hover && stickyReactionAt(hover.screen) ? 'pointer'
      : segment ? segmentCursor[segment.axis] : hover && overOpenableCell(hover.screen) ? 'text' : toolCursor(current.current);
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    reportReactionHover(canvas, hover && !target ? paintedReactionAt(hover.screen) : undefined);
  }

  function changeResizeModifier(shift: boolean) {
    const action = interaction.current;
    if (action?.kind !== 'resize' || action.keepProportions === undefined) return;
    const keep = action.selection ? shift : keepsProportions(action.object, shift);
    if (action.keepProportions === keep) return;
    action.keepProportions = keep;
    requestDraw();
  }

  function resetCameraGesture(canvas: HTMLCanvasElement) {
    const touch = touchGesture.current;
    if (touch.navigating) {
      rebaseTouchGesture(canvas);
      return;
    }
    const pointer = activePointer.current;
    if (pointer === null) return;
    const action = interaction.current;
    if (action?.kind === 'laser') clearLocalLaser();
    reactionPress.current = null;
    activePointer.current = null;
    interaction.current = null;
    if (connectorKey.current?.released) endConnectorKey(canvas);
    touch.points.delete(pointer);
    touch.selection = null;
    placeEraserCursor();
    refreshResizeCursor(canvas);
    if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    if (action?.kind === 'prototype-link') current.current.onPrototypeLinkFinish?.(action.link);
  }

  function cancelNoteDrag(canvas: HTMLCanvasElement) {
    const action = interaction.current;
    if (action?.kind !== 'duplicate-objects' && !(action?.kind === 'move' && action.toolbar)) return;
    resetCameraGesture(canvas);
    requestDraw();
  }

  function canStartShapeRotation(id: string) {
    const { shapeRotationDrag, canEdit, tool, selectedIds, prototypeLink, notePlacement } = current.current;
    return shapeRotationDrag?.objectId === id && canEdit && tool === 'select' && !prototypeLink && !notePlacement
      && !editing.current && selectedIds.length === 1 && selectedIds[0] === id;
  }

  function canStartLineEnd(id: string) {
    const { lineEndDrag, canEdit, tool, selectedIds, prototypeLink, notePlacement } = current.current;
    return lineEndDrag === id && canEdit && tool === 'select' && !prototypeLink && !notePlacement
      && !editing.current && selectedIds.length === 1 && selectedIds[0] === id;
  }

  /** Un texte en cours n’empêche pas de relier son objet, sauf s’il ne peut plus s’enregistrer : tirer le fermerait. */
  function writingAllowsConnector(object: BoardObject) {
    const active = editing.current;
    return !active || active.object.id === object.id && !active.connectorLabel && !active.rich?.conflicted;
  }

  /** Masquer les points de connexion ne retire que les points : le clavier relie toujours. */
  function canStartConnector(object: BoardObject) {
    return current.current.connectionPoints !== false && canLinkFrom(object);
  }

  function canLinkFrom(object: BoardObject) {
    const { canEdit, tool, selectedIds, prototypeLink, notePlacement, notePermissions, selectedMindMapBranchId, workshopCreation } = current.current;
    return canEdit && tool === 'select' && !prototypeLink && !notePlacement && writingAllowsConnector(object) && !selectedMindMapBranchId
      && selectedIds.length === 1 && selectedIds[0] === object.id && !object.locked && !lineObject(object) && !isMindMapNode(object)
      && workshopCreation?.allows('connector') !== false && (!notePermissions || Boolean(notePermissions.connector?.anchor(object.id)));
  }

  function connectionGripAt(screen: Vector): { object: BoardObject; side: ConnectionSide } | undefined {
    const [id] = current.current.selectedIds;
    const object = id === undefined ? undefined : objectsById.current.get(id);
    if (!object || !canStartConnector(object)) return;
    const side = connectionPointAt(shownFrame(object), viewport.current, screen, 9);
    return side && { object, side };
  }

  /** Cellule à relier sous ce point ; rien si le serveur ne la garderait pas, ou si le tableau montre une autre vue que sa grille. */
  function linkedCellAt(object: BoardObject | undefined, point: Vector) {
    return object?.type === 'table' && current.current.connectorCells && !current.current.notePermissions && !showsLanes(object) ? cellAt(object, point) : undefined;
  }

  /** L'objet visé, touché directement ou par l'un de ses points de connexion, et le côté ou la cellule retenus. */
  function connectorTargetAt(point: Vector, sourceId?: string): { object: BoardObject; side?: ConnectionSide; cell?: TableCell } | undefined {
    const camera = viewport.current;
    const screen = toScreen(point, camera);
    const snaps = current.current.connectionPoints !== false && !current.current.notePermissions;
    const touched = hitTest(point, true, false, true);
    if (touched) {
      if (touched.id === sourceId) return undefined;
      const side = snaps ? connectionSnapAt(shownFrame(touched), camera, screen) : undefined;
      return { object: touched, side, cell: side ? undefined : linkedCellAt(touched, point) };
    }
    if (!snaps) return undefined;
    const reach = connectionPointReach * 2 / camera.zoom;
    for (let index = orderedObjects.current.length - 1; index >= 0; index--) {
      const object = orderedObjects.current[index];
      const shown = shownFrame(object);
      if (object.id === sourceId || !contains(bounds(shown), point, reach)) continue;
      const side = connectionPointAt(shown, camera, screen);
      if (side) return { object, side };
    }
    return undefined;
  }

  /** Le même objet, vide, de ce côté de l’original, et la flèche qui y mène ; ou ce qui l’empêche. */
  function linkedPair(source: BoardObject, side: ConnectionSide): [BoardObject, BoardObject] | string | undefined {
    const copy = current.current.linkedObjects?.beside(source, side);
    return copy && typeof copy !== 'string' ? [copy, connectorBetween(source, copy, { sourceSide: side })] : copy;
  }

  function connectorBetween(source: BoardObject, target: BoardObject, from: { sourceSide?: ConnectionSide; sourceCell?: TableCell }) {
    const line = makeObject('connector', crypto.randomUUID(), center(source), center(target), [], false);
    Object.assign(line, current.current.connectorStyle);
    return Object.assign(line, connectorAnchors({ ...from, sourceId: source.id, targetId: target.id }, line));
  }

  /** `write` : le nouvel objet s’ouvre aussitôt, son curseur visible. Au doigt, le clavier de l’écran couvrirait la suite. */
  function createLinked(source: BoardObject, side: ConnectionSide, write = false) {
    const pair = linkedPair(source, side);
    linkAhead.current = undefined;
    if (typeof pair === 'string') return current.current.onInteractionError?.(pair);
    if (!pair || !current.current.linkedObjects!.create(pair)) return;
    current.current.onSelection([pair[0].id]);
    if (write) linkedToWrite.current = pair[0].id;
    if (revealBox(shownPlaces([pair[0]])[0])) current.current.onManualNavigate?.();
    return true;
  }

  /** Alt, Maj et une flèche : la même suite que d’un clic sur le point de ce côté, tel qu’on le voit. */
  function linkByKeyboard(arrow: number) {
    const { selectedIds, linkedObjects, onKeyboardNavigationAnnouncement: announce } = current.current;
    const source = selectedIds.length === 1 ? objectsById.current.get(selectedIds[0]) : undefined;
    if (!source || !linkedObjects || editing.current || interaction.current || !canLinkFrom(source)) return;
    const quarters = Math.round(shapeRotationDegrees(source) / 90);
    if (createLinked(source, linkSides[((arrow - quarters) % 4 + 4) % 4])) announce?.(t('Objet relié créé.'));
  }

  /** L’aperçu reste pendant un appui immobile ; tirer montre la flèche qui suit le pointeur. */
  function linkAheadShown(objects: ReadonlyMap<string, BoardObject>) {
    const { source, pair } = linkAhead.current ?? {};
    const action = interaction.current;
    return Boolean(source && pair && objects.get(source.id) === source && canStartConnector(source)
      && (!action || action.kind === 'create' && action.fromPoint && action.pressed && isPointClick(action.pressed, action.end)));
  }

  /** Un doigt tremble plus qu’une souris. */
  function isPointClick(pressed: Vector, end: Vector) {
    return distance(pressed, end) * viewport.current.zoom < (touched.current ? 12 : 6);
  }

  function connectorAnchors({ sourceId, sourceSide, sourceCell, targetId, targetSide, targetCell }: Pick<Extract<Interaction, { kind: 'create' }>, 'sourceId' | 'sourceSide' | 'sourceCell' | 'targetId' | 'targetSide' | 'targetCell'>, line: BoardObject): Partial<BoardObject> {
    if (!sourceId && !targetId) return {};
    const sides = attachmentPoints(connectorSidePoints(sourceId ? sourceSide : undefined, targetId ? targetSide : undefined), [sourceId ? sourceCell : undefined, targetId ? targetCell : undefined]);
    return { ...(sourceId && { fromId: sourceId }), ...(targetId && { toId: targetId }), lineAnchors: 'outline',
      ...(line.points && sides.length && { points: [...line.points, ...sides] }) };
  }

  function lineScreenEnds(line: BoardObject, objects: ReadonlyMap<string, BoardObject>, camera: Viewport): [Vector, Vector] {
    const { start, end } = connectionGeometry(line, objects);
    return [toScreen(start, camera), toScreen(end, camera)];
  }

  function lineEndAt(screen: Vector, touch = false) {
    const id = current.current.lineEndDrag;
    const object = id && canStartLineEnd(id) ? objectsById.current.get(id) : undefined;
    if (!object) return;
    const ends = lineScreenEnds(object, objectsById.current, viewport.current);
    // Sur une ligne trop courte, le geste déplace la ligne entière.
    if (distance(...ends) < lineEndRadius * 3) return;
    const [from, to] = ends.map(end => distance(screen, end));
    if (Math.min(from, to) > lineEndRadius + (touch ? 14 : 4)) return;
    return from < to ? { object, edge: 'from', fixed: toWorld(ends[1], viewport.current) } as const
      : { object, edge: 'to', fixed: toWorld(ends[0], viewport.current) } as const;
  }

  function moveLineEnd(action: Extract<Interaction, { kind: 'line-end' }>, pointer: Vector, constrain: boolean) {
    const { object, edge, fixed, spacing } = action;
    const target = connectorTargetAt(pointer, edge === 'from' ? object.toId : object.fromId);
    action.targetId = target?.object.id;
    // Ailleurs qu’aux quatre points, le bout s’attache là où le bord est visé.
    const edgePoint = target && !target.side && target.object.type !== 'table' && canShapeLine(object)
      ? edgePlace(shownFrame(target.object), pointer, 14 / viewport.current.zoom) : undefined;
    action.targetSide = target?.side ?? edgePoint?.side;
    action.targetShare = edgePoint?.share;
    action.targetCell = target?.cell;
    action.end = target ? pointer
      : constrain ? lineEndAtAngle(fixed, pointer, spacing, current.current.navigationFrame ?? activeBoardBounds())
        : spacing ? snapGridPoint(pointer, spacing) : pointer;
  }

  function cancelLineEnd(canvas: HTMLCanvasElement) {
    if (interaction.current?.kind !== 'line-end') return;
    resetCameraGesture(canvas);
    requestDraw();
  }

  useLayoutEffect(() => {
    const canvas = surface.current;
    const action = interaction.current;
    if (canvas && action?.kind === 'line-end' && (!canStartLineEnd(action.object.id) || !objectsById.current.has(action.object.id))) cancelLineEnd(canvas);
    if (canvas && (action?.kind === 'line-label' && (!canDragLabel(action.id) || !labelledLine(action.id)?.text)
      || action?.kind === 'line-bend' && (!canBendLine(action.id) || objectsById.current.get(action.id)?.lineRoute !== 'curve')
      || action?.kind === 'line-shape' && !canShapeLine(objectsById.current.get(action.object.id)))) {
      resetCameraGesture(canvas);
      requestDraw();
    }
  }, [props.lineEndDrag, props.lineLabelDrag?.id, props.lineBend?.id, props.objects, props.canEdit, props.tool, props.selectedIds, props.prototypeLink, props.notePlacement]);

  useEffect(() => { if (!inkTools.has(props.tool)) stylusInk.current = false; }, [props.tool]);

  function rotationGripAt(screen: Vector, touching = false) {
    const id = current.current.shapeRotationDrag?.objectId;
    const object = id && canStartShapeRotation(id) ? objectsById.current.get(id) : undefined;
    const camera = viewport.current;
    const { width, height } = dimensions.current;
    if (object && intersects(objectBounds(object, objectsById.current, camera.zoom), sceneView(camera, width, height))
      && (touching ? touchesRotationGrip(object, camera, screen)
        : distance(shapeRotationGrip(object, camera), screen) <= shapeRotationGripRadius + 3
          || rotationCornerAt(object, camera, screen) !== undefined)) return object;
  }

  function cancelShapeRotation(canvas: HTMLCanvasElement) {
    if (interaction.current?.kind !== 'rotate-shape' && interaction.current?.kind !== 'turn') return;
    resetCameraGesture(canvas);
    requestDraw();
  }

  useLayoutEffect(() => {
    const canvas = surface.current;
    const note = props.stickySketchMode?.note;
    if (!canvas || !note) return;
    resetCameraGesture(canvas);
    clearObjectPreview();
    if (editing.current) updateEdit(null);
    stickySketchDraft.current = { note, strokes: note.stickySketch ?? [] };
    stickySketchBrush.current = 'pencil';
    setStickySketchTool('pencil');
    setStickySketchLimit(false);
    refreshResizeCursor(canvas);
    canvas.focus({ preventScroll: true });
    requestDraw();
    const { left } = props.stickySketchMode!;
    return () => {
      const { strokes, gesture } = stickySketchDraft.current!;
      const drawn = gesture && 'pencil' in gesture && gesture.pencil.length ? [...strokes, gesture.pencil] : strokes;
      resetStickySketchGesture(canvas);
      stickySketchDraft.current = undefined;
      left(drawn);
      refreshResizeCursor(canvas);
      requestDraw();
    };
  }, [props.stickySketchMode?.note]);

  function resetStickySketchGesture(canvas: HTMLCanvasElement) {
    const draft = stickySketchDraft.current;
    const gesture = draft?.gesture;
    if (!draft || !gesture) return;
    draft.strokes = gesture.before;
    draft.gesture = undefined;
    if (canvas.hasPointerCapture(gesture.pointerId)) canvas.releasePointerCapture(gesture.pointerId);
    requestDraw();
  }

  function updateStickySketchGesture(draft: StickySketchDraft, gesture: StickySketchGesture, screen: Vector) {
    if ('outside' in gesture) {
      gesture.moved ||= distance(screen, gesture.outside) > contextDragThreshold;
      return;
    }
    const world = toWorld(screen, gesture.camera);
    const point = pointInCanvas(world) ? pointOnStickySketch(draft.note, world) : undefined;
    if (!point) return;
    if ('pencil' in gesture) {
      const stroke = appendStickySketchPoint(draft.strokes, gesture.pencil, point);
      if (!stroke) { setStickySketchLimit(true); return; }
      if (stroke === gesture.pencil) return;
      gesture.pencil = stroke;
      current.current.stickySketchMode?.touched();
    } else {
      const strokes = eraseStickySketchStroke(draft.strokes, point);
      if (strokes === draft.strokes) return;
      draft.strokes = strokes;
      current.current.stickySketchMode?.touched();
      setStickySketchLimit(false);
    }
    requestDraw();
  }

  function startStickySketchGesture(event: ReactPointerEvent<HTMLCanvasElement>, mode: NonNullable<CanvasProps['stickySketchMode']>) {
    stickySketchClick.current = true;
    event.preventDefault();
    const draft = stickySketchDraft.current;
    const canvas = event.currentTarget;
    const pen = event.pointerType === 'pen';
    // La paume posée avant le stylet n’est pas un trait : le stylet reprend la main, et le doigt ne trace plus dans ce croquis.
    if (pen && draft) {
      if (draft.gesture && !draft.pen) resetStickySketchGesture(canvas);
      draft.pen = true;
    } else if (draft?.pen && event.pointerType === 'touch') return;
    if (!event.isPrimary || event.button !== 0 || !draft || draft.gesture || draft.finishing || mode.saving || !mode.isCurrent()) return;
    const screen = localPoint(event, canvas);
    const world = toWorld(screen, viewport.current);
    const inside = pointInCanvas(world) && pointOnStickySketch(draft.note, world)
      && hitTest(world, false, false, true)?.id === draft.note.id;
    stopCameraMotion();
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(event.pointerId); }
    catch (error) { if (error instanceof DOMException) return; throw error; }
    const base = { pointerId: event.pointerId, before: draft.strokes, camera: viewport.current };
    draft.gesture = !inside ? { ...base, outside: screen, moved: false }
      : stickySketchBrush.current === 'pencil' ? { ...base, pencil: [] } : { ...base, eraser: true };
    updateStickySketchGesture(draft, draft.gesture, screen);
  }

  async function finishStickySketchDraft() {
    const mode = current.current.stickySketchMode;
    const draft = stickySketchDraft.current;
    if (!mode || !draft || draft.gesture || draft.finishing || mode.saving || !mode.isCurrent()) return;
    draft.finishing = true;
    surface.current?.focus({ preventScroll: true });
    const changed = JSON.stringify(draft.strokes) !== JSON.stringify(draft.note.stickySketch ?? []);
    try { await mode.finish(changed ? draft.strokes.length ? draft.strokes : null : undefined); }
    finally { draft.finishing = false; }
  }

  function setStickySketchBrush(brush: 'pencil' | 'eraser') {
    if (surface.current) resetStickySketchGesture(surface.current);
    stickySketchBrush.current = brush;
    setStickySketchTool(brush);
    if (surface.current) refreshResizeCursor(surface.current);
  }

  function updateTouchCamera(event: ReactPointerEvent<HTMLElement>, touch: TouchGesture, canvas: HTMLCanvasElement) {
    const anchor = touch.anchor;
    if (!anchor?.ids.includes(event.pointerId) || current.current.viewLocked) return;
    const first = touch.points.get(anchor.ids[0]);
    const second = touch.points.get(anchor.ids[1]);
    if (!first || !second) return;
    const center = touchMidpoint(first, second, canvas);
    const separation = Math.max(1, distance(first, second));
    const zoom = clamp(anchor.zoom * separation / anchor.separation, navigationMinimumZoom(Math.min(anchor.zoom, MIN_ZOOM)), MAX_ZOOM);
    const next = limitNavigation({ x: center.x - anchor.world.x * zoom, y: center.y - anchor.world.y * zoom, zoom });
    const previous = viewport.current;
    if (next.x === previous.x && next.y === previous.y && zoom === previous.zoom) return;
    touch.zoomDirty ||= zoom !== previous.zoom;
    viewport.current = next;
    requestDraw();
  }

  function prepareMove(target: BoardObject, ids: string[], start: Vector, spacing: number,
    options: Pick<Extract<Interaction, { kind: 'move' }>, 'lockMoveAxis' | 'clickSelection' | 'dragSelection' | 'toolbar' | 'background'>) {
    const { notePermissions, alignObjects } = current.current;
    const alone = ids.length === 1 && Boolean(current.current.onMindMapAttach);
    ids = withTableContents(withMindMapBranches(ids));
    const branch = alone ? branchDrag(objectsById.current.get(target.id), ids) : undefined;
    const nestingFrame = target.type === 'frame' && ids.length === 1 ? target : undefined;
    let area = observeAreaDrag(ids);
    // Une carte mentale plus grande qu’une zone permise se déplace quand même, nœud par nœud, comme au clavier.
    if (area && !area.ok && area.error.code === 'frame_layout_limit' && ids.length > areaMemberLimit
      && !ids.some(id => boardObject(id)?.type === 'frame')) area = undefined;
    const frameLayout = notePermissions || area ? undefined : prepareFrameMove(ids, nestingFrame);
    // Un lien attaché aux deux bouts suit ses objets : le glisser seul ne le déplace pas.
    const held = ids.length === 1 && lineObject(target) && target.fromId && target.toId;
    const filled = Boolean(area?.ok && area.drag.carried.size);
    let movingIds = held ? [] : area ? area.ok ? area.drag.objects.map(object => object.id) : [] : frameLayout ? frameLayout.ok ? frameLayout.objects.map(object => object.id) : [] : ids;
    let observations;
    if (notePermissions) {
      observations = new Map<string, CanvasNoteObservation>();
      for (const id of movingIds) {
        const object = objectsById.current.get(id);
        if (!object || !canMove(object)) continue;
        const observed = observeNotePosition(object);
        if (observed) observations.set(id, observed);
      }
      movingIds = [...observations.keys()];
    }
    interaction.current = { kind: 'move', start, end: start, ids: movingIds, nestingFrame,
      frameLayout: area && !area.ok ? area : frameLayout, area: !held && area?.ok ? { ids, drag: area.drag } : undefined, observations, ...options, branch,
      frameObject: ids.length === 1 && !filled ? observeFrameObject(target) : undefined,
      frameSelection: filled ? undefined : observeFrameSelection(ids), gridDrag: observeGridDrag(target, ids),
      snap: spacing ? { origin: { x: target.x, y: target.y }, spacing } : undefined,
      alignment: alignObjects && movingIds.length ? alignmentForSelection(movingIds) : undefined };
  }

  function toolbarMoveCurrent(source: BoardObject) {
    const { selectionToolbarMove, selectedIds, canEdit, tool, prototypeLink, notePlacement, stickySketchMode } = current.current;
    const latest = objectsById.current.get(source.id);
    return selectionToolbarMove?.object.id === source.id && latest && stillPlaced(source, latest)
      && selectedIds.includes(source.id) && canEdit && tool === 'select'
      && !prototypeLink && !notePlacement && !stickySketchMode && !editing.current && canMove(latest);
  }

  function onToolbarPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.isPrimary && activePointer.current === null) capturedToolbarControl.current = null;
    const control = event.target instanceof Element && event.target.closest<HTMLButtonElement>('[data-selection-toolbar-move]');
    const canvas = surface.current;
    const { selectionToolbarMove, selectionToolbarFocus, snapToGrid } = current.current;
    if (activePointer.current === null) pressRevision.current = current.current.ownWrites?.revision();
    const source = selectionToolbarMove && objectsById.current.get(selectionToolbarMove.object.id);
    const touch = touchGesture.current;
    if (!control || !source || !canvas || event.defaultPrevented || !event.isPrimary || event.button !== 0 || control.disabled
      || control.dataset.selectionToolbarMove !== source.id || !toolbarMoveCurrent(source) || activePointer.current !== null || touch.points.size
      || interaction.current || pendingSuggestion.current || connectorKey.current || laserKey.current) return;
    try { canvas.setPointerCapture(event.pointerId); }
    catch (error) {
      if (error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'InvalidStateError')) return;
      throw error;
    }
    event.preventDefault();
    capturedToolbarControl.current = control;
    activePointer.current = event.pointerId;
    if (event.pointerType === 'touch') {
      touch.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      touch.suppressDoubleClick = true;
    }
    if (selectionToolbarFocus) selectionToolbarFocus.current = null;
    textLinkPress.current = null;
    reactionPress.current = null;
    backgroundClick.current = false;
    clearObjectPreview();
    manualNavigation();
    stopCameraMotion();
    const start = toWorld(localPoint(event, canvas), viewport.current);
    const spacing = snapToGrid ? visibleGridSpacing(viewport.current.zoom) : 0;
    prepareMove(source, current.current.selectedIds, start, spacing, {
      ...(event.pointerType !== 'touch' && !gridAreaParent(source) && { lockMoveAxis: true }),
      toolbar: { source, moved: false },
    });
    canvas.style.cursor = 'grabbing';
    canvas.focus({ preventScroll: true });
    requestDraw();
  }

  function toolbarPointerActive(event: ReactPointerEvent<HTMLDivElement>) {
    const action = interaction.current;
    const touch = touchGesture.current;
    // WebKit can deliver the release to the originating toolbar element even after canvas capture.
    return (activePointer.current === event.pointerId && action?.kind === 'move' && Boolean(action.toolbar))
      || (touch.navigating && touch.points.has(event.pointerId));
  }

  function onToolbarClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    if (!event.detail || !(event.target instanceof Node) || !capturedToolbarControl.current?.contains(event.target)) return;
    // A canceled capture can still dispatch a click to the original button on release.
    capturedToolbarControl.current = null;
    event.stopPropagation();
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    endMenuHold();
    if (activePointer.current === null) pressRevision.current = current.current.ownWrites?.revision();
    wasChosenTable.current = undefined;
    if (current.current.keyboardKind) current.current.onKeyboardKind?.();
    mindMapBranchPress.current = null;
    caretPress.current = null;
    lockedPress.current = null;
    refusedCopy.current = null;
    if (pendingSuggestion.current) {
      // The dismissing click must not start another connector or place the previous tool's object.
      event.preventDefault();
      temporaryToolClick.current = true;
      closeSuggestion();
      event.currentTarget.focus({ preventScroll: true });
      return;
    }
    temporaryToolClick.current = Boolean(connectorKey.current) || current.current.tool === 'comment';
    if (connectorKey.current) connectorKey.current.used = true;
    if (laserKey.current) {
      if (event.button === 0) {
        event.preventDefault();
        temporaryToolClick.current = true;
        backgroundClick.current = false;
        if (laserKey.current.touchId !== undefined) return;
        if (event.pointerType === 'touch') laserKey.current.touchId = event.pointerId;
        activateLaserKey(event.currentTarget, localPoint(event, event.currentTarget));
        return;
      }
      endLaserKey(event.currentTarget);
    }
    if (current.current.selectionToolbarFocus) current.current.selectionToolbarFocus.current = null;
    clearObjectPreview();
    const sketch = current.current.stickySketchMode;
    if (sketch) { startStickySketchGesture(event, sketch); return; }
    stickySketchClick.current = false;
    const secondary = event.button === 2 && event.pointerType !== 'touch' && Boolean(current.current.onContextMenu);
    if (event.button !== 0 && event.button !== 1 && !secondary) return;
    const touching = event.pointerType === 'touch';
    touched.current = touching;
    const touch = touchGesture.current;
    const inking = current.current.canEdit && inkTools.has(current.current.tool);
    if (event.pointerType === 'pen' && (event.button === 0 || event.button === 2)) {
      if (inking && event.button === 0) stylusInk.current = true;
      // La paume posée d’abord ne retient pas le stylet, quel que soit l’outil.
      if (touch.points.size) dropTouches(event.currentTarget);
    }
    const active = activePointer.current;
    if (active !== null && !(touching && touch.points.has(active))) return;
    if (touching ? touch.points.has(event.pointerId) : touch.points.size > 0) return;
    textLinkPress.current = null;
    reactionPress.current = null;
    reactionClick.current = false;
    zoomClick.current = false;
    if (textLinkPreview) setTextLinkPreview(null);
    backgroundClick.current = false;
    const canvas = event.currentTarget;
    try { canvas.setPointerCapture(event.pointerId); }
    catch (error) {
      if (!(error instanceof DOMException) || (error.name !== 'NotFoundError' && !(secondary && error.name === 'InvalidStateError'))) throw error;
      if (!secondary) return;
    }
    if (secondary) {
      activePointer.current = event.pointerId;
      interaction.current = { kind: 'context-menu', screen: localPoint(event, canvas) };
      event.preventDefault();
      return;
    }
    if (touching) {
      touch.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touch.navigating || touch.points.size > 1) {
        if (!touch.navigating) {
          touch.navigating = true;
          touch.suppressDoubleClick = true;
          touch.selection = null;
          activePointer.current = null;
          interaction.current = null;
          endConnectorKey(canvas);
          const link = current.current.prototypeLink;
          if (link) current.current.onPrototypeLinkFinish?.(link);
          if (usedLaser.current) clearLocalLaser();
          placeEraserCursor();
          canvas.style.cursor = 'grabbing';
          current.current.onPresence(null);
          manualNavigation();
          stopCameraMotion();
          initialViewEstablished.current = true;
          requestDraw();
        }
        if (!touch.anchor) rebaseTouchGesture(canvas);
        event.preventDefault();
        return;
      }
    }
    touch.suppressDoubleClick = false;
    manualNavigation();
    const { assistedDrawing, brushPresets, canEdit, canLaser, tool, selectedIds, onSelection, snapToGrid } = current.current;
    stopCameraMotion();
    const opensInlineEditor = canEdit && (tool === 'sticky' || tool === 'text');
    // A compatibility mouse press must not steal focus after the touch opens the editor.
    if (touching && (editing.current || opensInlineEditor)) event.preventDefault();
    // A second contact can still turn this into navigation without blurring an open text editor.
    // Pas plus qu’un pincement commencé sur une note privée, ou que le bouton du milieu, ne ferme le texte qu’on y écrit.
    const writing = Boolean(editing.current) || writesInField(document.activeElement) && Boolean(canvas.parentElement?.contains(document.activeElement));
    if (touching ? !editing.current && !(isReturnedTouch(event.nativeEvent) && writesInField(document.activeElement)) : !(event.button === 1 && writing)) canvas.focus({ preventScroll: true });
    const screen = localPoint(event, canvas);
    const start = toWorld(screen, viewport.current);
    const spacing = snapToGrid ? visibleGridSpacing(viewport.current.zoom) : 0;
    activePointer.current = event.pointerId;
    if (zoomKey.current && !touching && !space.current && event.button === 0 && !event.ctrlKey && !event.metaKey) {
      const out = event.altKey;
      interaction.current = { kind: 'zoom-area', start: screen, end: screen, out };
      zoomClick.current = true;
      placeEraserCursor();
      canvas.style.cursor = out ? 'zoom-out' : 'zoom-in';
      event.preventDefault();
      return;
    }
    const palm = touching && inking && stylusInk.current;
    if (current.current.voting || tool === 'hand' || tool === 'comment' || space.current || event.button === 1 || palm) {
      const comment = tool === 'comment' && event.button === 0 && !space.current;
      const pan: Extract<Interaction, { kind: 'pan' }> = { kind: 'pan', screen, origin: viewport.current, comment };
      if (current.current.voting && event.button === 0 && !space.current) {
        const vote: NonNullable<typeof pan.vote> = {};
        pan.vote = vote;
        // Au toucher, un appui long retire un vote, comme Maj+clic à la souris.
        if (touching) vote.hold = window.setTimeout(() => {
          if (interaction.current !== pan || distance(pan.origin, viewport.current) > voteDragThreshold) return;
          vote.done = true;
          pressVote(pan.screen, true);
        }, voteHoldDelay);
      }
      interaction.current = pan;
      placeEraserCursor();
      if (!comment) canvas.style.cursor = 'grabbing';
      event.preventDefault();
      return;
    }
    if (!pointReachable(start)) return;
    // Au doigt, « Choisir plusieurs » donne à chaque toucher l’effet de Maj+clic.
    const tapping = event.pointerType !== 'mouse' && tool === 'select' && current.current.tapToggles === true;
    const notePlacement = current.current.notePlacement;
    if (tool === 'select' && event.isPrimary && event.pointerType !== 'mouse' && event.button === 0 && current.current.onContextMenu
      && !tapping && !notePlacement && !current.current.prototypeLink && !editing.current) startMenuHold(canvas, event.pointerId, screen);
    if (notePlacement && canEdit && event.isPrimary && event.button === 0) {
      if (objectsById.current.get(notePlacement.id) !== notePlacement || !canMove(notePlacement)) {
        current.current.onNotePlacementDone?.(notePlacement);
        return;
      }
      const center = { x: notePlacement.x + notePlacement.w / 2, y: notePlacement.y + notePlacement.h / 2 };
      interaction.current = { kind: 'move', start: center, end: start, ids: [notePlacement.id], notePlacement,
        frameObject: observeFrameObject(notePlacement),
        gridDrag: observeGridDrag(notePlacement, [notePlacement.id]),
        snap: spacing ? { origin: { x: notePlacement.x, y: notePlacement.y }, spacing } : undefined };
      requestDraw();
      event.preventDefault();
      return;
    }
    const link = current.current.prototypeLink;
    if (link) {
      if (canEdit && event.isPrimary && hitTest(start)?.id === link.source.id && !link.source.locked) {
        const frames = orderedObjects.current.filter(object => object.type === 'frame');
        interaction.current = { kind: 'prototype-link', link, frames, start, end: start };
        requestDraw();
      } else current.current.onPrototypeLinkFinish?.(link);
      event.preventDefault();
      return;
    }
    if (tool === 'laser' && canLaser) {
      interaction.current = traceLaser(start) ?? null;
      return;
    }
    if (tool === 'eraser' && canEdit) {
      const action: Extract<Interaction, { kind: 'erase' }> = {
        kind: 'erase', start, end: start, hits: new Map(), dragged: false, toggle: event.shiftKey, size: eraserSize(),
        ...((current.current.eraser ?? defaultEraser).mode === 'touch' && { cuts: new Map() }),
        candidates: orderedObjects.current.filter(canErase).map(object => object.id).reverse(),
      };
      interaction.current = action;
      placeEraserCursor(screen);
      sweepEraser(action, start);
      return;
    }
    if (tool !== 'select' && tool !== 'eraser' && tool !== 'laser' && canEdit) {
      if (current.current.workshopCreation?.allows(tool) === false) {
        resetCameraGesture(canvas);
        return;
      }
      initialViewEstablished.current = true;
      const strokeStyle = tool === 'pen' || tool === 'highlight' ? resolveBrushPreset(tool, brushPresets[tool]) : undefined;
      const snap = spacing && !strokeStyle && tool !== 'connector' ? { pointer: start, rawEnd: start, spacing } : undefined;
      const origin = snap ? snapGridPoint(start, spacing) : start;
      const shapeEpoch = basicShape(tool) ? current.current.notePermissions?.basicShapesEpoch : undefined;
      const currentPenEpoch = tool === 'pen' ? current.current.notePermissions?.penEpoch : undefined;
      if (tool === 'pen' && current.current.notePermissions && !currentPenEpoch) { resetCameraGesture(canvas); return; }
      const guestConnector = tool === 'connector' && current.current.notePermissions;
      const connector = guestConnector ? guestConnector.connector : undefined;
      const source = tool === 'connector' ? hitTest(start, true) : undefined;
      const memberDrop = source && !guestConnector && typeof HTMLElement.prototype.showPopover === 'function'
        ? current.current.prepareConnectorDrop?.(source) : undefined;
      const from = source && connector?.anchor(source.id);
      if (guestConnector && !from) { resetCameraGesture(canvas); return; }
      interaction.current = { kind: 'create', id: crypto.randomUUID(), type: tool, start: origin, end: origin, path: [start], strokeStyle, snap, shapeEpoch,
        ...(tool === 'sticky' && { stickyGeometry: paletteGeometry.current ?? defaultStickyDimensions,
          stickyEpoch: current.current.notePermissions?.stickyEpoch }),
        ...(tool === 'line' || tool === 'arrow' || tool === 'connector' ? { rawLineEnd: start } : {}),
        penEpoch: currentPenEpoch, memberDrop,
        ...(connector && from && { connector: { epoch: connector.epoch, from } }), sourceId: source?.id, sourceCell: linkedCellAt(source, start),
        assistedDrawing: tool === 'pen' && assistedDrawing };
      requestDraw();
      return;
    }
    const lineEnd = !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey
      ? lineEndAt(screen, touching) : undefined;
    if (lineEnd) {
      interaction.current = { kind: 'line-end', ...lineEnd, start, end: start, spacing };
      canvas.style.cursor = 'grabbing';
      event.preventDefault();
      requestDraw();
      return;
    }
    const bend = !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      ? lineBendAt(screen, touching) : undefined;
    if (bend) {
      interaction.current = { kind: 'line-bend', ...bend, start, end: start };
      canvas.style.cursor = 'grabbing';
      event.preventDefault();
      requestDraw();
      return;
    }
    const label = !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      ? lineLabelAt(screen) : undefined;
    if (label) {
      interaction.current = { kind: 'line-label', ...label, start, end: start };
      canvas.style.cursor = 'grabbing';
      event.preventDefault();
      requestDraw();
      return;
    }
    const connection = !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      ? connectionGripAt(screen) : undefined;
    if (connection) {
      // Au doigt, le champ avait gardé le focus : le quitter enregistre son texte. La liaison attend derrière lui.
      if (editing.current) canvas.focus({ preventScroll: true });
      if (editing.current) stopEditing(true, { explicit: true });
      const guest = current.current.notePermissions;
      const { object, side } = connection;
      const from = guest?.connector?.anchor(object.id);
      if (guest && !from) {
        resetCameraGesture(canvas);
        return;
      }
      const memberDrop = !guest && typeof HTMLElement.prototype.showPopover === 'function'
        ? current.current.prepareConnectorDrop?.(object) : undefined;
      const edge = rotateShapePoint(object, sideMiddle(object, side));
      interaction.current = { kind: 'create', id: crypto.randomUUID(), type: 'connector', start: edge, end: start, pressed: start, path: [edge], fromPoint: true,
        sourceId: object.id, sourceSide: guest ? undefined : side, memberDrop, ...(guest?.connector && from && { connector: { epoch: guest.connector.epoch, from } }) };
      canvas.style.cursor = 'crosshair';
      event.preventDefault();
      requestDraw();
      return;
    }
    const rotationObject = !current.current.selectedMindMapBranchId && !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey
      ? rotationGripAt(screen, touching) : undefined;
    if (rotationObject) {
      const prepared = current.current.shapeRotationDrag?.prepare(rotationObject);
      if (!prepared) {
        resetCameraGesture(canvas);
        return;
      }
      const midpoint = center(rotationObject);
      interaction.current = { kind: 'rotate-shape', object: rotationObject, center: midpoint, start, moved: false,
        angle: shapeRotationDegrees(rotationObject), pointerAngle: pointerAngle(midpoint, start), ...prepared };
      canvas.style.cursor = 'grabbing';
      event.preventDefault();
      requestDraw();
      return;
    }
    const turn = !current.current.selectedMindMapBranchId && !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey
      && !selectedResizeTarget(start, false) ? turnGripAt(screen, touching) : undefined;
    if (turn) {
      const middle = center(turn.box);
      interaction.current = { kind: 'turn', selection: turn.selection, center: middle, start, base: turn.base, turned: 0, angle: 0,
        pointerAngle: pointerAngle(middle, start), moved: false };
      canvas.style.cursor = 'grabbing';
      event.preventDefault();
      requestDraw();
      return;
    }
    const resizeTarget = tapping ? undefined : selectedResizeTarget(start, event.shiftKey);
    if (resizeTarget) {
      if (resizeTarget.textRevision !== undefined && current.current.textResizeBusy) {
        resetCameraGesture(canvas);
        current.current.onInteractionError?.(t('Attendez la confirmation avant de redimensionner ce texte.'));
        return;
      }
      const target = current.current.notePermissions?.resize?.target;
      const { x, y, w, h } = resizeTarget.object;
      const note = target && { ...target, geometry: { x, y, w, h } };
      interaction.current = { kind: 'resize', ...resizeTarget, start, end: resizeTarget.grip, spacing, note,
        areas: !resizeTarget.selection && resizeTarget.object.type === 'frame' && !isGridArea(resizeTarget.object) && areaGesturesActive() ? currentAreas() : undefined };
      canvas.style.cursor = resizeTargetCursor(resizeTarget);
      return;
    }
    const spacingTarget = !tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey ? spacingTargetAt(start) : undefined;
    if (spacingTarget) {
      interaction.current = { kind: 'spacing', ...spacingTarget, start, end: start };
      canvas.style.cursor = spacingCursor[spacingTarget.axis];
      event.preventDefault();
      requestDraw();
      return;
    }
    if (!tapping && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const reaction = stickyReactionAt(screen);
      if (reaction) {
        reactionPress.current = { ...reaction, screen, dragged: false };
        reactionClick.current = true;
        if (touching) event.preventDefault();
        return;
      }
    }
    // Au doigt sur un petit écran, ce qui ne se déplace pas laisse glisser la vue, comme le vide.
    const fingerPans = touching && !tapping && event.isPrimary && event.button === 0 && current.current.touchPans === true;
    const under = hitTest(start) ?? (touching ? lineNear(start) : undefined);
    const grip = !tapping && event.isPrimary && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey
      && (!under || selectionBackdrop(under)) ? selectionGripAt(start) : undefined;
    const target = grip ? undefined : under;
    if (!tapping && (!target || target.type === 'frame') && pointInCanvas(start) && canEdit && tool === 'select' && event.isPrimary && event.button === 0
      && !event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey && current.current.onMindMapBranchSelection) {
      const branch = [...mindMapBranches.current].reverse().find(line => hitObject(line, start, viewport.current.zoom, objectsById.current));
      if (branch?.toId) {
        const child = objectsById.current.get(branch.toId);
        const parent = branch.fromId && objectsById.current.get(branch.fromId);
        if (isMindMapNode(child) && parent && !child.locked && !parent.locked) {
          mindMapBranchPress.current = { childId: child.id, screen, finger: touching };
          if (fingerPans) interaction.current = { kind: 'pan', screen, origin: viewport.current, resting: true };
          event.preventDefault();
          return;
        }
      }
    }
    const copies = tool === 'select' && event.isPrimary && event.pointerType === 'mouse' && event.button === 0
      && event.altKey && !event.ctrlKey && !event.metaKey && !current.current.notePermissions;
    const grabbed = copies ? target ?? grip ?? areaAt(start) : undefined;
    if (grabbed) {
      // Avec Alt, l’original ne bouge jamais : le geste tire une copie, ou dit pourquoi il ne le peut pas.
      const shell = event.shiftKey && grabbed.type === 'frame';
      const place = shell && canEdit && !editing.current ? current.current.prepareFrameShellDrag?.(grabbed) : undefined;
      const copy = !shell && canEdit && !editing.current ? current.current.prepareObjectDragCopy?.(selectTarget(grabbed, selectedIds, false)) : undefined;
      if (place) {
        const size = isGridArea(grabbed) ? layoutGridArea(grabbed, []) : { w: grabbed.w, h: grabbed.h };
        interaction.current = { kind: 'duplicate-frame', frame: grabbed, size, start, end: start, place };
        requestDraw();
      } else if (copy) {
        const { objects, ...gesture } = copy;
        // Pris là où la personne les voit, même si leur déplacement attend encore.
        const { gridAreaPreview } = current.current;
        const shown = objects.map(placeObjects([...gridAreaPreview ? [gridAreaPreview] : [], ...waiting.current.held.map(({ changes }) => changes)]));
        interaction.current = { kind: 'duplicate-objects', sources: orderObjects(shown), start, end: start, ...gesture,
          scene: new Map([...objectsById.current, ...shown.map(object => [object.id, object] as const)]) };
        canvas.style.cursor = 'copy';
        requestDraw();
      } else if (canEdit) refusedCopy.current = { screen, message: t('La copie n’est pas possible pour le moment.') };
      event.preventDefault();
      return;
    }
    const extend = !event.altKey && (event.ctrlKey || event.metaKey);
    const pressTextLink = (object: BoardObject, ids: string[]) => {
      const painted = object.opacity === 0 ? hitTest(start, false, false, true) : object;
      const link = painted && textLinkAt(painted, start);
      if (!painted || !link) return false;
      textLinkPress.current = { link, screen, at: performance.now(), object: painted,
        chooseObject: ids.length !== 1 || ids[0] !== painted.id };
      if (touching) event.preventDefault();
      return true;
    };
    if (target) {
      const lockMoveAxis = !touching && !current.current.notePermissions && !isGridArea(target) && !gridAreaParent(target);
      const rangeStart = current.current.tableCells?.selection;
      wasChosenTable.current = !tapping && selectedIds.length === 1 && selectedIds[0] === target.id && target.type === 'table' ? target.id : undefined;
      if ((event.shiftKey || extend) && !event.altKey && event.button === 0 && canWriteCells(target)
        && (rangeStart?.id === target.id || extend && !event.shiftKey && wasChosenTable.current)) {
        const cell = cellAt(target, start);
        if (cell) {
          openTableCell(target, cell, event.shiftKey ? 'extend' : 'add');
          event.preventDefault();
          return;
        }
      }
      // Avec Maj, un fond verrouillé ne retient pas le cadre de sélection, comme une zone verrouillée.
      if (event.shiftKey && !event.altKey && !tapping && event.isPrimary && event.button === 0 && event.pointerType !== 'touch' && tool === 'select' && target.locked) {
        interaction.current = { kind: 'marquee', start, end: start, add: true, everything: extend, candidates: marqueeCandidates(), pressed: target.id };
        requestDraw();
        return;
      }
      const clickedIds = selectTarget(target, selectedIds, tapping || event.shiftKey || extend);
      // A modifier click toggles membership. A drag moves only the grabbed object or the existing selection.
      const deferToggle = !touching && canEdit && canMove(target)
        && (extend || (lockMoveAxis && event.shiftKey && !event.altKey && !clickedIds.includes(target.id)));
      const ids = tapping ? [...new Set([...selectedIds, ...selectTarget(target, [], false)])]
        : deferToggle ? selectTarget(target, selectedIds, false) : clickedIds;
      if (event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !tapping && !pressTextLink(target, ids)
        && event.pointerType === 'mouse' && selectedIds.length === 1 && selectedIds[0] === target.id) caretPress.current = { id: target.id, screen };
      // Un clic simple dans une sélection multiple ne garde que l’objet cliqué, ou son groupe ; glisser emporte toujours toute la sélection.
      const plain = event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !tapping && !touching;
      const alone = plain && !deferToggle && ids === selectedIds && ids.length > 1 ? selectTarget(target, [], false) : undefined;
      const narrowed = alone && alone.length < ids.length ? alone : undefined;
      if (touching) touch.selection = tapping ? clickedIds : ids;
      // Un objet verrouillé, ou une page en lecture, ne glisse pas : le choix se fait dès l’appui.
      else if (!deferToggle) onSelection(tapping ? clickedIds : narrowed && !(canEdit && canMove(target)) ? narrowed : ids);
      if (canEdit && (target.locked || target.groupId && objectGroups.current.get(target.groupId)?.lockedMembers)
        && !deferToggle && !tapping && !fingerPans && event.isPrimary && event.button === 0) lockedPress.current = { id: target.id, screen };
      const segment = !tapping && !deferToggle && event.isPrimary && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && ids.length === 1 && lineObject(target) ? lineSegmentAt(target, start, touching) : undefined;
      if (segment) {
        chosenSegment.current = { id: target.id, index: segment.index };
        interaction.current = { kind: 'line-shape', object: target, segment, start, end: start };
        canvas.style.cursor = segmentCursor[segment.axis];
      } else if (canEdit && ids.includes(target.id) && canMove(target)) {
        prepareMove(target, ids, start, spacing, {
          ...(lockMoveAxis && { lockMoveAxis: true }), ...((deferToggle || narrowed) && { clickSelection: narrowed ?? clickedIds }),
          ...((tapping || deferToggle && ids !== selectedIds) && { dragSelection: ids }),
        });
      } else if (fingerPans && tool === 'select') interaction.current = { kind: 'pan', screen, origin: viewport.current, resting: true };
    } else {
      const add = tapping || event.shiftKey || extend;
      const area = (!add || tapping) && tool === 'select' && event.isPrimary && event.button === 0 && !event.altKey ? areaAt(start) : undefined;
      if (grip) {
        // Sans mouvement, le clic garde son effet : la sélection s’en va, ou passe à l’objet ou à la zone placés dessous.
        const beneath = under ?? area;
        if (under && !event.altKey) pressTextLink(under, selectedIds);
        prepareMove(grip, selectedIds, start, spacing, { ...(!under && { background: true }), clickSelection: beneath ? selectTarget(beneath, selectedIds, false) : [],
          ...(!touching && !current.current.notePermissions && !isGridArea(grip) && !gridAreaParent(grip) && { lockMoveAxis: true }) });
        requestDraw();
        return;
      }
      if ((!add || tapping) && (touching ? current.current.touchPans : current.current.dragPans)) {
        interaction.current = { kind: 'pan', screen, origin: viewport.current, background: true, areaId: area?.id, ...(tapping && { add: true }) };
        canvas.style.cursor = 'grabbing';
        return;
      }
      if (area && !add) {
        const ids = selectTarget(area, selectedIds, false);
        if (touching) touch.selection = ids;
        else onSelection(ids);
        prepareMove(area, ids, start, spacing, { background: true });
        requestDraw();
        return;
      }
      if (!add) {
        if (touching) touch.selection = [];
        else onSelection([]);
      }
      interaction.current = { kind: 'marquee', start, end: start, add, areaId: add && !event.altKey ? areaAt(start)?.id : undefined,
        everything: Boolean(extend && event.shiftKey), candidates: marqueeCandidates() };
    }
    requestDraw();
  }

  function updateMovePosition(action: Extract<Interaction, { kind: 'move' }>, point: Vector, shift: boolean, skipAlignment: boolean) {
    action.pointer = point;
    const zoom = viewport.current.zoom;
    const dragging = distance(action.start, point) * zoom > 3;
    if (dragging && action.toolbar) action.toolbar.moved = true;
    if (dragging) action.clickSelection = undefined;
    if (dragging && action.dragSelection) {
      current.current.onSelection(action.dragSelection);
      action.dragSelection = undefined;
      // Déplacée, la sélection reste ce qu’elle est : le toucher ne retire plus l’objet pris.
      touchGesture.current.selection = null;
    }
    const { x, y } = action.start;
    if (!shift || !action.lockMoveAxis) action.axis = undefined;
    else if (dragging && !action.axis) action.axis = Math.abs(point.x - x) >= Math.abs(point.y - y) ? 'x' : 'y';
    const axis = action.axis;
    const target = axis === 'x' ? { x: point.x, y } : axis === 'y' ? { x, y: point.y } : point;
    const snapped = dragging && action.snap ? snapGridMove(target, action.start, action.snap.origin, action.snap.spacing)
      : dragging || (!action.snap && !action.alignment) ? target : action.start;
    action.end = axis === 'x' ? { x: snapped.x, y } : axis === 'y' ? { x, y: snapped.y } : snapped;
    if (action.alignment) {
      const { box, targets } = action.alignment;
      const delta = { x: target.x - x, y: target.y - y };
      const aligned = dragging && !skipAlignment ? alignMovement(box, delta, targets, 6 / zoom) : null;
      if (!aligned) {
        action.alignment.guides = [];
        return;
      }
      const guides = aligned.guides.filter(guide => !axis || guide.axis === axis);
      for (const guide of guides) action.end = { ...action.end, [guide.axis]: action.start[guide.axis] + aligned.delta[guide.axis] };
      action.alignment.guides = guides.map(guide => {
        const other = guide.axis === 'x' ? 'y' : 'x';
        const start = box[other] + action.end[other] - action.start[other];
        const span = other === 'x' ? box.w : box.h;
        return { ...guide, from: Math.min(guide.from, start), to: Math.max(guide.to, start + span) };
      });
    }
  }

  /** Nœud où la branche tirée se rattacherait ; Ctrl la déplace sans rien changer à la carte. */
  function aimBranch(branch: BranchDrag, { start, pointer = start }: { start: Vector; pointer?: Vector }, keepParent: boolean) {
    branch.target = !keepParent && current.current.onMindMapAttach && distance(start, pointer) * viewport.current.zoom > 3 && pointReachable(pointer)
      ? branchTarget(branch, orderedObjects.current, pointer) : undefined;
  }

  function updateGridMovePreview(action: Extract<Interaction, { kind: 'move' }>, keepParent: boolean) {
    action.keepParent = keepParent;
    if (!action.gridDrag) return;
    const dx = action.end.x - action.start.x;
    const dy = action.end.y - action.start.y;
    action.gridDrag.preview = Math.hypot(dx, dy) * viewport.current.zoom > 3
      ? gridDropPreview(action.gridDrag, dx, dy, keepParent) : undefined;
  }

  /** Ce que le geste en cours fait suivre par la vue, quand le pointeur touche au bord. */
  function followsEdge(action: Interaction | null): action is Interaction {
    return action?.kind === 'move' || action?.kind === 'marquee' || action?.kind === 'line-end' || action?.kind === 'duplicate-objects'
      || action?.kind === 'duplicate-frame' || action?.kind === 'create' && action.type !== 'pen' && action.type !== 'highlight';
  }

  function watchEdge(event: ReactPointerEvent<HTMLElement>, screen: Vector) {
    const action = interaction.current;
    if (event.type !== 'pointermove' || !followsEdge(action) || current.current.viewLocked) return;
    const same = edgeWatch.current?.action === action ? edgeWatch.current : undefined;
    const { type, clientX, clientY, pointerId, pointerType, buttons, shiftKey, ctrlKey, metaKey, altKey } = event;
    const watch: EdgeWatch = same ?? { action, screen, left: leaveEdges(undefined, 'start' in action ? toScreen(action.start, viewport.current) : screen, dimensions.current) };
    edgeWatch.current = watch;
    watch.screen = screen;
    watch.left = leaveEdges(watch.left, screen, dimensions.current);
    watch.event = { type, clientX, clientY, pointerId, pointerType, buttons, shiftKey, ctrlKey, metaKey, altKey };
    const speed = edgeScrollSpeed(screen, dimensions.current, watch.left);
    if ((speed.x || speed.y) && !watch.running) {
      watch.running = true;
      const since = performance.now();
      watch.last = since;
      requestAnimationFrame(now => scrollAtEdge(watch, since, now));
    }
  }

  function scrollAtEdge(watch: EdgeWatch, since: number, now: number) {
    const speed = edgeScrollSpeed(watch.screen, dimensions.current, watch.left);
    const action = interaction.current;
    if (!surface.current || edgeWatch.current !== watch || action !== watch.action || touchGesture.current.navigating
      || current.current.viewLocked || !speed.x && !speed.y) { watch.running = false; return; }
    const elapsed = Math.min(50, Math.max(0, now - watch.last!)) / 1000;
    watch.last = now;
    if (now - since > edgeScrollDelay) {
      const { x, y, zoom } = viewport.current;
      const next = limitNavigation({ x: x + speed.x * elapsed, y: y + speed.y * elapsed, zoom });
      if (next.x !== x || next.y !== y) {
        viewport.current = next;
        // Les objets que la vue découvre servent aussi de repères ; le cadre tiré reste celui du départ.
        if (action.kind === 'move' && current.current.alignObjects && now - (watch.aligned ?? 0) > 150) {
          watch.aligned = now;
          const seen = alignmentForSelection(action.ids);
          if (seen) action.alignment = { ...seen, box: action.alignment?.box ?? seen.box };
        }
        onPointerMove(watch.event as ReactPointerEvent<HTMLElement>);
      }
    }
    requestAnimationFrame(next => scrollAtEdge(watch, since, next));
  }

  function changeMoveModifier(shift: boolean, keepParent: boolean) {
    const action = interaction.current;
    if (edgeWatch.current?.event) Object.assign(edgeWatch.current.event, { shiftKey: shift, ctrlKey: keepParent, metaKey: false });
    if (action?.kind === 'move' && action.pointer) {
      updateMovePosition(action, action.pointer, shift, keepParent);
      updateGridMovePreview(action, keepParent);
      requestDraw();
    }
  }

  function updateLineEnd(action: Extract<Interaction, { kind: 'create' }>, pointer: Vector, constrain: boolean) {
    action.rawLineEnd = pointer;
    const spacing = action.snap?.spacing ?? 0;
    if (action.snap) action.snap.rawEnd = pointer;
    // Un connecteur qui vise un objet le rejoint ; ailleurs, Maj le redresse comme une ligne.
    action.end = constrain && !action.targetId ? lineEndAtAngle(action.start, pointer, spacing, current.current.navigationFrame ?? activeBoardBounds())
      : spacing ? snapGridPoint(pointer, spacing) : pointer;
  }

  function changeLineModifier(constrain: boolean) {
    const action = interaction.current;
    if (action?.kind !== 'create' || !action.rawLineEnd) return;
    updateLineEnd(action, action.rawLineEnd, constrain);
    requestDraw();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const canvas = surface.current;
    if (!canvas) return;
    const sketch = current.current.stickySketchMode;
    if (sketch) {
      const draft = stickySketchDraft.current;
      if (draft?.gesture?.pointerId === event.pointerId && sketch.isCurrent()) {
        if (viewport.current === draft.gesture.camera) updateStickySketchGesture(draft, draft.gesture, localPoint(event, canvas));
        else resetStickySketchGesture(canvas);
      }
      return;
    }
    const touch = touchGesture.current;
    const trackedTouch = touch.points.has(event.pointerId);
    if (trackedTouch) touch.points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touch.navigating) {
      if (trackedTouch) updateTouchCamera(event, touch, canvas);
      return;
    }
    if (event.pointerType === 'touch' && !trackedTouch && laserKey.current?.touchId !== event.pointerId) return;
    if (activePointer.current !== null && activePointer.current !== event.pointerId) return;
    const screen = localPoint(event, canvas);
    if (menuHold.current && !menuHold.current.opened && distance(menuHold.current.screen, screen) > voteDragThreshold) endMenuHold();
    if (laserKey.current && laserKey.current.timer === undefined) {
      if (laserKey.current.touchId !== undefined && laserKey.current.touchId !== event.pointerId) return;
      if (event.pointerType === 'mouse') hoverResize.current = { screen, shift: event.shiftKey };
      activateLaserKey(canvas, screen);
      return;
    }
    const reaction = reactionPress.current;
    if (reaction) {
      reaction.dragged ||= distance(reaction.screen, screen) > reactionPointerTravel;
      return;
    }
    if (textLinkPress.current && distance(textLinkPress.current.screen, screen) > linkPressTravel) textLinkPress.current = null;
    if (caretPress.current && distance(caretPress.current.screen, screen) > linkPressTravel) caretPress.current = null;
    if (lockedPress.current && distance(lockedPress.current.screen, screen) > linkPressTravel) {
      // Une seule fois par geste.
      current.current.onLockedGesture?.(lockedPress.current.id);
      lockedPress.current = null;
    }
    if (refusedCopy.current && distance(refusedCopy.current.screen, screen) > contextDragThreshold) {
      if (event.buttons & 1) current.current.onInteractionError?.(refusedCopy.current.message);
      refusedCopy.current = null;
    }
    let action = interaction.current;
    if (!action && current.current.tool === 'laser' && current.current.canLaser && event.type === 'pointermove' && event.pointerType === 'mouse' && !event.buttons && !space.current) {
      const traced = toWorld(screen, viewport.current);
      if (pointInCanvas(traced)) hoverLaser.current = traceLaser(traced, hoverLaser.current);
    } else hoverLaser.current = undefined;
    if (isSecondaryGesture(action) && event.type !== 'pointerup' && !(event.buttons & 2)) {
      finishPointer(event, false);
      return;
    }
    if (action?.kind === 'context-menu') {
      if (distance(action.screen, screen) < contextDragThreshold) return;
      manualNavigation();
      stopCameraMotion();
      initialViewEstablished.current = true;
      action = { kind: 'pan', screen: action.screen, origin: viewport.current, secondary: true };
      interaction.current = action;
      canvas.style.cursor = 'grabbing';
    }
    if (action?.kind === 'zoom-area') {
      if (event.pointerType === 'mouse') hoverResize.current = { screen, shift: event.shiftKey };
      const { width, height } = dimensions.current;
      action.end = { x: clamp(screen.x, 0, width), y: clamp(screen.y, 0, height) };
      requestDraw();
      return;
    }
    if (eraserCursor.current) placeEraserCursor(action?.kind === 'erase' || (action?.kind !== 'pan' && !space.current && !zoomKey.current) ? screen : undefined);
    if (action?.kind === 'pan' && action.comment && distance(action.screen, screen) > voteDragThreshold) {
      action.comment = false;
      canvas.style.cursor = 'grabbing';
    }
    if (action?.kind === 'pan' && action.resting) {
      const { screen: from } = action, moved = distance(from, screen);
      if (moved <= fingerSlop) return;
      action.resting = false;
      // La vue part de là où le doigt a dépassé le tremblement : elle ne saute pas.
      action.screen = { x: from.x + (screen.x - from.x) * fingerSlop / moved, y: from.y + (screen.y - from.y) * fingerSlop / moved };
    }
    if (action?.kind === 'pan' && !current.current.viewLocked) {
      viewport.current = limitNavigation({ ...action.origin, x: action.origin.x + screen.x - action.screen.x, y: action.origin.y + screen.y - action.screen.y });
    }
    if (event.pointerType === 'mouse') {
      hoverResize.current = { screen, shift: event.shiftKey };
      if (!action) {
        refreshResizeCursor(canvas);
        if (inspectKey.current !== null) requestObjectPreview();
        hoverTable(screen);
        hoverMindMap(screen);
      }
    }
    const point = toWorld(screen, viewport.current);
    if (action?.kind === 'line-label' || action?.kind === 'line-bend' || action?.kind === 'line-shape') {
      if (activePointer.current !== event.pointerId) return;
      action.end = point;
      requestDraw();
      return;
    }
    if (action?.kind === 'line-end') {
      if (activePointer.current !== event.pointerId) return;
      moveLineEnd(action, point, event.shiftKey);
      watchEdge(event, screen);
      requestDraw();
      return;
    }
    if (action?.kind === 'rotate-shape') {
      if (!canStartShapeRotation(action.object.id) || !action.current()) {
        cancelShapeRotation(canvas);
        return;
      }
      const { zoom } = viewport.current;
      if (!action.moved && distance(action.start, point) * zoom <= contextDragThreshold) return;
      action.moved = true;
      if (distance(action.center, point) * zoom <= 12) {
        action.pointerAngle = undefined;
      } else {
        const nextAngle = pointerAngle(action.center, point);
        if (action.pointerAngle !== undefined) action.turned = normalizedShapeAngle((action.turned ?? action.angle) + nextAngle - action.pointerAngle);
        action.pointerAngle = nextAngle;
      }
      // Maj arrête l’objet tous les 15 degrés ; la relâcher rend l’angle du pointeur.
      if (action.turned !== undefined) action.angle = event.shiftKey ? snappedAngle(action.turned) : action.turned;
      requestDraw();
      return;
    }
    if (action?.kind === 'turn') {
      if (!turnCurrent(action.selection)) {
        cancelShapeRotation(canvas);
        return;
      }
      const { zoom } = viewport.current;
      if (!action.moved && distance(action.start, point) * zoom <= contextDragThreshold) return;
      action.moved = true;
      if (distance(action.center, point) * zoom <= 12) action.pointerAngle = undefined;
      else {
        const nextAngle = pointerAngle(action.center, point);
        if (action.pointerAngle !== undefined) action.turned = normalizedShapeAngle(action.turned + nextAngle - action.pointerAngle);
        action.pointerAngle = nextAngle;
      }
      const shown = action.base + action.turned;
      action.angle = roundedAngle((event.shiftKey ? snappedAngle(shown) : roundedAngle(shown)) - action.base);
      requestDraw();
      return;
    }
    if (action?.kind === 'laser') {
      traceLaser(point, action);
      return;
    }
    current.current.onPresence(point);
    if (!action || activePointer.current !== event.pointerId) return;
    if (action.kind === 'create' && action.connector) {
      if (!connectorGestureCurrent(action.connector)) {
        resetCameraGesture(canvas);
        requestDraw();
        return;
      }
      const hovered = hitTest(point, true)?.id;
      if (hovered !== action.connector.hoveredId) {
        action.connector.hoveredId = hovered;
        action.connector.to = hovered && hovered !== action.connector.from.objectId
          ? current.current.notePermissions?.connector?.anchor(hovered) : undefined;
      }
    }
    if (action.kind === 'create' && action.type === 'connector') {
      const target = connectorTargetAt(point, action.sourceId);
      action.targetId = target?.object.id;
      action.targetSide = target?.side;
      action.targetCell = target?.cell;
    }
    if (action.kind === 'erase') {
      if (current.current.canEdit && current.current.tool === 'eraser') {
        const { width, height } = dimensions.current;
        sweepEraser(action, toWorld({ x: clamp(screen.x, 0, width), y: clamp(screen.y, 0, height) }, viewport.current));
      }
      return;
    }
    if (action.kind === 'create' && action.rawLineEnd) {
      updateLineEnd(action, point, event.shiftKey);
    } else if (action.kind === 'create' && action.snap) {
      action.snap.rawEnd = point;
      action.end = snapGridPoint(point, action.snap.spacing);
    } else if (action.kind === 'resize') {
      const { handle, start, grip, spacing, object } = action;
      if (action.keepProportions !== undefined) action.keepProportions = action.selection ? event.shiftKey : keepsProportions(object, event.shiftKey);
      const rotated = !action.selection && shapeRotationDegrees(object) !== 0;
      const dx = !rotated && (handle === 'n' || handle === 's') ? 0 : point.x - start.x;
      const dy = !rotated && (handle === 'w' || handle === 'e') ? 0 : point.y - start.y;
      // L’écart entre la main et la poignée ne compte pas : saisir une poignée sans la tirer ne change rien.
      const end = { x: grip.x + dx, y: grip.y + dy };
      action.end = Math.hypot(dx, dy) * viewport.current.zoom <= 3 ? grip
        : spacing ? snapGridPoint(end, spacing) : end;
    } else if (action.kind === 'spacing') {
      const pulled = point[action.axis] - action.start[action.axis];
      const bands = spacingSelection()?.[action.axis];
      action.end = point;
      if (bands && (action.gap !== undefined || Math.abs(pulled) * viewport.current.zoom > 3)) action.gap = draggedGap(bands, action.index, pulled);
    } else if (action.kind === 'move') updateMovePosition(action, point, event.shiftKey, event.ctrlKey || event.metaKey);
    else if (action.kind !== 'pan') action.end = point;
    if (action.kind === 'move') updateGridMovePreview(action, event.ctrlKey || event.metaKey);
    if (action.kind === 'move' && action.branch) aimBranch(action.branch, action, event.ctrlKey || event.metaKey);
    if (action.kind === 'create' && (action.type === 'pen' || action.type === 'highlight') && distance(action.path[action.path.length - 1], point) >= 1 / viewport.current.zoom) {
      action.path.push(point);
    }
    watchEdge(event, screen);
    requestDraw();
  }

  function finishPointer(event: ReactPointerEvent<HTMLElement>, save: boolean) {
    lockedPress.current = null;
    const canvas = surface.current;
    if (!canvas) return;
    const { pointerId } = event;
    if (menuHold.current?.pointerId === pointerId && !menuHold.current.opened) endMenuHold();
    const held = laserKey.current;
    if (held?.touchId === pointerId) {
      if (!save) { endLaserKey(canvas); return; }
      activateLaserKey(canvas, localPoint(event, canvas));
      if (held.stroke && current.current.canLaser) sendLaser(held.stroke, performance.now(), true);
      held.touchId = undefined;
      held.stroke = undefined;
      return;
    }
    const sketch = current.current.stickySketchMode;
    if (sketch) {
      const draft = stickySketchDraft.current;
      const gesture = draft?.gesture;
      if (!draft || gesture?.pointerId !== pointerId) return;
      // Le post-it a pu changer à l’instant : le trait se finit quand même, et le croquis qui se referme le rend à son auteur.
      if (!save || viewport.current !== gesture.camera) { resetStickySketchGesture(canvas); return; }
      updateStickySketchGesture(draft, gesture, localPoint(event, canvas));
      draft.gesture = undefined;
      if ('pencil' in gesture && gesture.pencil.length) draft.strokes = [...draft.strokes, gesture.pencil];
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
      requestDraw();
      if ('outside' in gesture && !gesture.moved) void finishStickySketchDraft();
      return;
    }
    const touch = touchGesture.current;
    if (touch.navigating && touch.points.delete(pointerId)) {
      if (touch.anchor?.ids.includes(pointerId)) rebaseTouchGesture(canvas);
      if (!touch.points.size) {
        touch.navigating = false;
        canvas.style.cursor = space.current ? 'grab' : toolCursor(current.current);
        if (selectionCorner.current) requestDraw();
        if (commentPins.current) {
          commentPinsNeedPosition.current = true;
          requestDraw(false);
        }
      }
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
      return;
    }
    if (activePointer.current !== pointerId) return;
    const creation = interaction.current;
    if (creation?.kind === 'create' && current.current.workshopCreation?.allows(creation.type) === false) save = false;
    if (isSecondaryGesture(interaction.current) && event.button !== 2) save = false;
    if (save) onPointerMove(event);
    const reaction = reactionPress.current;
    reactionPress.current = null;
    const textPress = textLinkPress.current;
    textLinkPress.current = null;
    activePointer.current = null;
    const action = interaction.current;
    interaction.current = null;
    if (action?.kind === 'pan' && action.vote) {
      window.clearTimeout(action.vote.hold);
      if (save && !action.vote.done && distance(action.screen, localPoint(event, canvas)) <= voteDragThreshold) pressVote(action.screen, event.shiftKey);
    }
    const temporaryConnector = action?.kind === 'create' && action.type === 'connector' && !!connectorKey.current;
    if (connectorKey.current?.released) endConnectorKey(canvas);
    const touching = touch.points.delete(pointerId);
    const tapped = touching ? touch.selection : null;
    if (touching) {
      touch.selection = null;
      if (save) {
        if (editing.current) canvas.focus({ preventScroll: true });
        // Un doigt parti d’un objet immobile a déplacé la vue : il n’a rien choisi.
        const panned = action?.kind === 'pan' && action.resting === false;
        if (tapped && !panned) current.current.onSelection(tapped);
      }
    }
    if (!save || touching) placeEraserCursor();
    refreshResizeCursor(canvas);
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    if (save && action?.kind === 'pan' && action.comment) {
      commentTap.current = touching;
      placePaletteComment(event, true);
    }
    if (reaction) {
      if (save && !reaction.dragged) {
        const currentTarget = stickyReactionAt(localPoint(event, canvas))?.target;
        if (currentTarget?.objectId === reaction.target.objectId && currentTarget.kind === reaction.target.kind) {
          current.current.stickyReactionAction?.activate(reaction.target.objectId, reaction.target.kind, reaction.observedRevision);
        }
      }
      return;
    }
    if (save && textPress && performance.now() - textPress.at <= linkPressDuration) {
      const screen = localPoint(event, canvas);
      const { width, height } = dimensions.current;
      if (contains({ x: 0, y: 0, width, height }, screen)) {
        const point = toWorld(screen, viewport.current);
        if (confirmTextLink(textPress.link, textPress.object, point)) {
          if (textPress.chooseObject) current.current.onSelection([textPress.link.objectId]);
          setTextLinkPreview({ link: textPress.link, object: textPress.object, point });
          requestDraw();
          return;
        }
      }
    }
    if (action?.kind === 'context-menu') {
      const { width, height } = dimensions.current;
      if (save && contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))) {
        openContextMenuAt(canvas, action.screen);
      }
      return;
    }
    if (action?.kind === 'laser') {
      if (save && current.current.canLaser) sendLaser(action, performance.now(), true);
      else clearLocalLaser();
      return;
    }
    requestDraw();
    if (action?.kind === 'zoom-area') {
      if (save && event.button === 0) finishAreaZoom(action);
      return;
    }
    if (action?.kind === 'duplicate-frame') {
      const { width, height } = dimensions.current;
      const frame = objectsById.current.get(action.frame.id);
      if (save && current.current.canEdit && current.current.tool === 'select' && pointInCanvas(action.end)
        && contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))
        && distance(action.start, action.end) * viewport.current.zoom > contextDragThreshold) {
        if (!frame || !stillPlaced(action.frame, frame)) return current.current.onInteractionError?.(t('La zone a changé pendant la copie. Reprenez le geste.'));
        const origin = frameShellOrigin(action);
        whenWritable({ ids: [frame.id], alone: true, confirmed: true, grid: isGridArea(frame) },
          () => action.place({ x: origin.x + action.size.w / 2, y: origin.y + action.size.h / 2 }), () => heldGesture(action));
      }
      return;
    }
    if (action?.kind === 'duplicate-objects') {
      const { width, height } = dimensions.current;
      if (save && current.current.canEdit && !action.current()) current.current.onInteractionError?.(interruptedCopy);
      else if (save && event.button === 0 && current.current.canEdit && current.current.tool === 'select'
        && pointInCanvas(action.end) && contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))
        && distance(action.start, action.end) * viewport.current.zoom > contextDragThreshold) {
        const translation = objectDragTranslation(action);
        if (translation) whenWritable({ ids: action.sources.map(source => source.id), alone: true, confirmed: true, grid: action.sources.some(isGridArea) },
          () => action.place(translation, action.end), () => heldGesture(action));
        else current.current.onInteractionError?.(t('Placez toute la copie dans les limites visibles du tableau.'));
      }
      return;
    }
    if (action?.kind === 'line-label') {
      const line = labelledLine(action.id);
      const point = toWorld(localPoint(event, canvas), viewport.current);
      if (!save || !line || event.button !== 0 || !canDragLabel(line.id) || distance(action.start, point) * viewport.current.zoom <= contextDragThreshold) return;
      const { labelPosition = null } = heldLabel(line, { ...action, end: point });
      if (labelPosition !== (line.labelPosition ?? null)) current.current.lineLabelDrag?.place(labelPosition);
      return;
    }
    if (action?.kind === 'line-bend') {
      const line = objectsById.current.get(action.id);
      const point = toWorld(localPoint(event, canvas), viewport.current);
      if (!save || !line || event.button !== 0 || !canBendLine(line.id) || distance(action.start, point) * viewport.current.zoom <= contextDragThreshold) return;
      const bend = heldBend(line, { ...action, end: point });
      if (bend?.x !== line.bend?.x || bend?.y !== line.bend?.y) current.current.lineBend?.place(bend);
      return;
    }
    if (action?.kind === 'line-shape') {
      const point = toWorld(localPoint(event, canvas), viewport.current);
      const line = objectsById.current.get(action.object.id);
      const held = { ...action, end: point };
      if (!save || event.button !== 0 || !canShapeLine(line) || !heldShape(line, held)) return;
      const since = pressRevision.current;
      whenWritable({ ids: [line.id], alone: true }, () => fromReceived(() => {
        const latest = objectsById.current.get(line.id);
        if (!latest) return false;
        const drawn = ({ points, handRoute, lineRoute, fromId, toId }: BoardObject) => JSON.stringify([points, handRoute, lineRoute, fromId, toId]);
        const changed = movedByOthers(action.object, latest, since) || since !== undefined && drawn(latest) !== drawn(action.object)
          && current.current.ownWrites?.changedByOthers(latest.id, since) === true;
        const patch = !changed && heldShape(latest, held);
        if (!patch) return current.current.onInteractionError?.(t('Le connecteur a changé. Reprenez son segment.'));
        const accepted = current.current.onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: latest.id, patch });
        current.current.onMoveFinished?.();
        return accepted;
      }), () => heldGesture(held));
      return;
    }
    if (action?.kind === 'line-end') {
      const screen = localPoint(event, canvas);
      const { width, height } = dimensions.current;
      const line = objectsById.current.get(action.object.id);
      if (!save || !line || event.button !== 0 || !contains({ x: 0, y: 0, width, height }, screen) || !canStartLineEnd(line.id)) return;
      const point = toWorld(screen, viewport.current);
      if (distance(action.start, point) * viewport.current.zoom <= contextDragThreshold) return;
      moveLineEnd(action, point, event.shiftKey);
      const since = pressRevision.current;
      if (pointInCanvas(action.end)) whenWritable({ ids: [line.id], alone: true }, () => fromReceived(() => {
        const latest = objectsById.current.get(line.id);
        if (!latest) return false;
        if (movedByOthers(action.object, latest, since)) return current.current.onInteractionError?.(t('La ligne a changé. Reprenez son extrémité.'));
        const change = relinked(latest, lineEndPatch(latest, action));
        // Reposé à la même attache du même objet, le bout n’ajoute pas d’étape à annuler. Le tracé enregistré ne compte pas : il se recalcule.
        const kept = (object: BoardObject) => JSON.stringify([object.fromId ?? null, object.toId ?? null, object.points?.slice(2) ?? [], object.handRoute ?? null, object.lineAnchors ?? null, object.frameParentId ?? null]);
        if (action.targetId && kept(applyBoardObjectPatch(latest, change.patch)) === kept(latest)) {
          current.current.onMoveFinished?.();
          return true;
        }
        const accepted = current.current.onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: latest.id, ...change });
        current.current.onMoveFinished?.();
        return accepted;
      }), () => heldGesture(action));
      return;
    }
    if (action?.kind === 'turn') {
      const { width, height } = dimensions.current;
      if (save && event.button === 0 && action.moved && action.angle && contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))) {
        const { selection, center: middle, angle } = action;
        const since = pressRevision.current;
        whenWritable({ ids: selection.objects.map(object => object.id), alone: true }, () => {
          const latest = turnTarget(selection.ids)?.selection;
          if (!sameScale(selection, latest, since)) return current.current.onInteractionError?.(t('La sélection a changé pendant la rotation. Réessayez.'));
          scaleSeparately(turnedSelection(latest.objects, middle, angle), true);
        }, () => heldGesture(action));
      }
      return;
    }
    if (action?.kind === 'rotate-shape') {
      const { width, height } = dimensions.current;
      if (save && event.button === 0 && action.moved && canStartShapeRotation(action.object.id) && action.current()
        && contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))) {
        const previous = shapeRotationDegrees(action.object);
        // Preserve the exact orientation when the pointer returns to its starting ray.
        if (Math.abs(normalizedShapeAngle(action.angle - previous)) >= 0.05) {
          action.angle = Number(action.angle.toFixed(1));
          whenWritable({ ids: [action.object.id], alone: true, confirmed: true }, () => action.place(action.angle), () => heldGesture(action));
        }
      }
      return;
    }
    if (action?.kind === 'prototype-link') {
      const { prototypeLink, canEdit, onPrototypeLinkFinish } = current.current;
      const { width, height } = dimensions.current;
      const inside = contains({ x: 0, y: 0, width, height }, localPoint(event, canvas));
      const moved = distance(action.start, action.end) * viewport.current.zoom > 4;
      if (!save || !canEdit || prototypeLink !== action.link || !inside || !moved) {
        onPrototypeLinkFinish?.(action.link);
        return;
      }
      const frame = prototypeFrameAt(action.frames, action.end);
      const currentFrame = prototypeFrameAt(orderedObjects.current, action.end);
      const changed = currentFrame !== frame || (frame && action.link.frames.get(frame.id) !== frame);
      onPrototypeLinkFinish?.(action.link, changed ? 'changed' : frame);
      return;
    }
    if (action?.kind === 'move' && action.notePlacement) {
      const { notePlacement, onNotePlacementDone, canEdit } = current.current;
      const { width, height } = dimensions.current;
      const stillCurrent = onNotePlacementDone?.(action.notePlacement);
      if (!save || !canEdit || !stillCurrent || notePlacement !== action.notePlacement || objectsById.current.get(notePlacement.id) !== notePlacement
        || !canMove(notePlacement) || !contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))) return;
    }
    if (save && action?.kind === 'pan' && action.background && distance(action.screen, localPoint(event, canvas)) <= 3) {
      backgroundClick.current = true;
      const area = action.areaId ? objectsById.current.get(action.areaId) : undefined;
      if (!action.add) current.current.onSelection(area ? selectTarget(area, [], false) : []);
      else if (area) current.current.onSelection(selectTarget(area, current.current.selectedIds, true));
    }
    if (!save || !action || action.kind === 'pan') return;
    const { canEdit, selectedIds, onSelection } = current.current;
    if (action.kind === 'marquee') {
      if (distance(action.start, action.end) * viewport.current.zoom > 4) {
        const area = dragBox(action.start, action.end);
        const matching = marqueeMatches(marqueeCandidates(), area, action.everything);
        onSelection(expandGroups(matching, action.add ? selectedIds : []));
      } else {
        backgroundClick.current = !action.add;
        const area = objectsById.current.get(action.pressed ?? action.areaId ?? '');
        if (area) {
          const ids = selectTarget(area, selectedIds, true);
          onSelection(ids);
          if (action.pressed && action.everything && ids.includes(area.id)) current.current.onLockedPick?.(ids);
        }
      }
      return;
    }
    if (!canEdit || action.kind === 'erase' && current.current.tool !== 'eraser'
      || action.kind === 'move' && action.toolbar && !toolbarMoveCurrent(action.toolbar.source)) return;
    const writes = gestureWrites(action);
    // Au lâcher, pas au départ : une cellule ouverte pendant l’attente garde sa saisie.
    if (writes && action.kind === 'move' && current.current.tableCells?.selection) current.current.tableCells.change(null);
    const released = { zoom: viewport.current.zoom, selection: selectedIds.join(), tool: current.current.tool, since: pressRevision.current, tapped };
    const apply = () => latestCommands.current.applyGesture(action, event, canvas, temporaryConnector, released);
    whenWritable(writes, writes ? () => fromReceived(apply) : apply, () => heldGesture(action));
  }

  /** Applique un geste : tout de suite, sauf si un enregistrement précédent retient ses objets. En attendant, `shown` le montre. */
  function whenWritable(writes: Omit<CanvasGesture, 'run'> | undefined, run: () => unknown, shown?: () => HeldGesture) {
    const { ownWrites } = current.current;
    if (!writes || !ownWrites) { run(); return undefined; }
    let waits = true;
    let gesture: ShownGesture | undefined;
    const release = () => { waits = false; gesture?.release(); };
    const depart = () => { release(); return run(); };
    ownWrites.apply({ ...writes, run: depart,
      joins: writes.joins && (last => {
        const joined = writes.joins!(last);
        if (joined) waits = false;
        return joined;
      }),
      dropped: reason => { release(); writes.dropped?.(reason); } });
    if (!waits || !shown) return undefined;
    gesture = hold(shown());
    return { run: depart, redraw: gesture.redraw };
  }

  /** Un geste retenu reste montré, sinon ses objets reviendraient en arrière jusqu’à son tour. */
  function heldGesture(action: Interaction): HeldGesture {
    const { zoom } = viewport.current;
    const translation = action.kind === 'duplicate-objects' ? objectDragTranslation(action) : undefined;
    return { changes: gestureChanges(mappedObjects(null), mappedObjects(action)), ghosts: action.kind === 'create'
      ? [makeObject(action.type, action.id, action.start, action.end, action.path, isCreationClick(action, zoom), current.current.shape, action.strokeStyle)]
      : action.kind === 'erase' && action.cuts ? cutRemains(action) : action.kind === 'erase' ? Array.from(action.hits.values(), stroke => ({ ...stroke, stroke: selectionColor, strokeWidth: (stroke.strokeWidth ?? 2.5) + 3 / zoom }))
      : action.kind === 'duplicate-frame' ? [{ ...action.frame, ...frameShellOrigin(action), ...action.size }]
      : action.kind === 'duplicate-objects' && translation
        ? action.sources.map(source => ({ ...source, x: source.x + translation.x, y: source.y + translation.y })) : [] };
  }

  /** Applique un geste depuis les places reçues, puis montre le résultat d’un coup. */
  function fromReceived(run: () => unknown) {
    const { objects, onMoveFinished } = current.current;
    const done = withReceived(run);
    if (objects !== waiting.current.received.objects) onMoveFinished?.();
    return done;
  }

  /** Lit les places reçues : celles affichées portent déjà l’effet des gestes retenus, celui qui part compris. */
  function withReceived<Result>(run: () => Result): Result {
    const { objects, layoutObjects } = waiting.current.received;
    const shown = current.current;
    if (shown.objects === objects) return run();
    const index = { byId: objectsById.current, ordered: orderedObjects.current, previous: previousObjects.current };
    const byId = new Map(index.byId);
    for (const object of objects) byId.set(object.id, object);
    reuseConnectionLanes(index.byId, byId);
    // Pas de rendu immédiat avant le retour de l’index affiché.
    const start = { ...shown, objects, layoutObjects, onMoveFinished: undefined };
    current.current = start;
    objectsById.current = byId;
    orderedObjects.current = index.ordered.map(object => byId.get(object.id) ?? object);
    previousObjects.current = objects;
    try { return run(); }
    finally {
      // Un rendu survenu pendant l’envoi a déjà refait l’index.
      if (current.current === start) {
        current.current = shown;
        objectsById.current = index.byId;
        orderedObjects.current = index.ordered;
        previousObjects.current = index.previous;
      }
    }
  }

  /** Post-it que prendrait la grille ainsi déplacée, d’après les places reçues : une course a pu en amener ou en retirer. */
  function coveredAt(gridId: string, dx: number, dy: number) {
    return withReceived(() => {
      const grid = objectsById.current.get(gridId);
      return isGridArea(grid) ? [...coverDrop({ ...grid, x: grid.x + dx, y: grid.y + dy }, currentAreas()).takenIds] : [];
    });
  }

  /** Objets existants que modifie un geste terminé ; rien pour un clic, ni pour une création sans contenu. */
  function gestureWrites(action: WritingGesture): Omit<CanvasGesture, 'run'> | undefined {
    if (action.kind === 'erase') return action.hits.size ? { ids: [...action.hits.keys()], confirmed: action.hits.size > 1 || Boolean(action.cuts) } : undefined;
    if (action.kind === 'move') {
      if (Math.hypot(action.end.x - action.start.x, action.end.y - action.start.y) * viewport.current.zoom <= 3) return undefined;
      const { source, preview } = action.gridDrag ?? {};
      const grids = source ? [isGridArea(source) ? source : gridAreaParent(source), preview && objectsById.current.get(preview.areaId)].filter(isGridArea) : [];
      const ids = new Set([...action.ids, ...areaPreview(action)?.parents.keys() ?? [], ...grids.flatMap(area => [area.id, ...area.gridArea.noteIds])]);
      const { area, start, end, keepParent, branch } = action;
      if (branch?.target) return { ids: [...ids, branch.target], confirmed: true };
      const takes = isGridArea(source) && !keepParent;
      return { ids: [...ids], grid: grids.length > 0, confirmed: ids.size > 1,
        covers: takes ? () => coveredAt(source.id, end.x - start.x, end.y - start.y) : area && (() => withReceived(() => touchedByAreas(area.ids, end.x - start.x, end.y - start.y, Boolean(keepParent), area.drag.moving))) };
    }
    if (action.kind === 'spacing') {
      const { axis, gap, ids } = action;
      return gap === undefined ? undefined : { ids, alone: true, confirmed: () => spacingChangesArea(axis, gap, ids) };
    }
    if (action.kind !== 'resize' && (action.kind !== 'create' || action.type !== 'frame')) return undefined;
    const contents = [...areaPreview(action)?.parents.keys() ?? []];
    const covers = () => withReceived(() => [...areaPreview({ ...action, areas: currentAreas() })?.parents.keys() ?? []]);
    if (action.kind === 'create') return contents.length ? { ids: contents, confirmed: true, covers } : undefined;
    // Des post-it libres s’agrandissent en un seul lot ; les autres objets gardent chacun leur opération.
    if (action.selection) return { ids: action.selection.objects.map(object => object.id), alone: true, confirmed: action.selection.stickyRevision !== undefined };
    const grid = isGridArea(action.object);
    return { ids: [action.object.id, ...contents], alone: !grid, grid, confirmed: grid || contents.length > 0 || action.textRevision !== undefined,
      covers: action.areas && covers };
  }

  /** Repart de l’état affiché au moment où le geste s’applique. */
  function applyGesture(action: WritingGesture, event: GestureEvent, canvas: HTMLCanvasElement, temporaryConnector: boolean,
    released: { zoom: number; selection: string; tool: CanvasProps['tool']; since: number | undefined; tapped: string[] | null }) {
    const { canEdit, selectedIds, shape, onOperation, onSelection, onToolChange } = current.current;
    if (!canEdit) return false;
    // Comme après un déplacement : sans attendre l’image suivante, un clic aussitôt donné ouvrirait la saisie à l’ancienne taille, par-dessus les poignées.
    if (action.kind === 'resize' || action.kind === 'spacing') queueMicrotask(() => current.current.onMoveFinished?.());
    if (action.kind === 'erase') {
      const ids = Array.from(action.hits).filter(([id, object]) => {
        const stroke = objectsById.current.get(id);
        return stroke && stillPlaced(object, stroke, released.since) && canErase(stroke)
          && (!action.cuts?.get(id)?.length || sameTrace(object, stroke));
      }).map(([id]) => id);
      if (ids.length) return current.current.onEraseStrokes?.(ids, action.cuts, action.hits);
      if (action.hits.size) return false;
      if (!action.dragged) {
        const target = hitTest(action.start, false, true);
        if (target) onSelection(selectTarget(target, selectedIds, action.toggle));
      }
    } else if (action.kind === 'move') {
      const dx = action.end.x - action.start.x;
      const dy = action.end.y - action.start.y;
      if (Math.hypot(dx, dy) * released.zoom <= 3) {
        if (action.background) backgroundClick.current = true;
        if (action.toolbar && !action.toolbar.moved) current.current.selectionToolbarMove?.place?.();
        const still = distance(action.start, action.pointer ?? action.start) * viewport.current.zoom <= 3;
        // Une cellule s’ouvre dans un tableau que ce clic laisse seul choisi, même s’il portait jusque-là toute la sélection.
        const { clickSelection, ids } = action;
        const beneath = clickSelection?.length === 1 && !ids.includes(clickSelection[0]) ? clickSelection : undefined;
        const chosen = beneath ?? (clickSelection ? [] : released.tapped ?? current.current.selectedIds);
        const table = still && !action.toolbar && chosen.length === 1 && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey
          ? objectsById.current.get(chosen[0]) : undefined;
        const cell = canWriteCells(table) ? cellAt(table, action.start) : undefined;
        if (cell && beneath) onSelection(beneath);
        // Le premier clic choisit le tableau ; le suivant, une cellule ; un clic sur la cellule choisie l’ouvre.
        const opened = current.current.tableCells?.selection;
        const again = opened?.id === table?.id && opened?.chosen && !opened.more?.length && cell && opened.anchor.row === cell.row && opened.anchor.column === cell.column
          && opened.focus.row === cell.row && opened.focus.column === cell.column;
        if (cell && wasChosenTable.current === table!.id) {
          if (!toggleCheck(table!, cell)) openTableCell(table!, cell, again ? 'open' : 'choose');
        }
        else if (current.current.tableCells?.selection) current.current.tableCells.change(null);
        if (cell) return;
        if (action.clickSelection && still) onSelection(action.clickSelection);
        return;
      }
      // Rien ne suit le pointeur : le geste dit pourquoi il est refusé, comme au clavier.
      if (!action.ids.length && action.frameLayout && !action.frameLayout.ok) return current.current.onInteractionError?.(action.frameLayout.error.message);
      if (!action.ids.some(id => objectsById.current.has(id))) return false;
      if (selectedIds.some(id => action.ids.includes(id))) tellLockedStayed(selectedIds, new Set(action.ids));
      if (action.branch?.target) {
        current.current.onMindMapAttach?.(action.branch.id, action.branch.target);
        current.current.onMoveFinished?.();
        return;
      }
      const autoParent = !event.ctrlKey && !event.metaKey;
      if (action.gridDrag && finishGridDrag(action.gridDrag, dx, dy, !autoParent, released.since)) {
        current.current.onMoveFinished?.();
        return;
      }
      if (autoParent && enterGridTogether(action.ids, action.start, dx, dy, released.since)) {
        current.current.onMoveFinished?.();
        return;
      }
      if (action.frameSelection && action.ids.some(id => {
        const object = objectsById.current.get(id);
        return object && gridAreaParent(object);
      })) return current.current.onInteractionError?.(t('Déplacez les post-it de la zone individuellement.'));
      if (action.frameSelection) dropFrameSelection(action.frameSelection, action.ids, dx, dy, autoParent, released.since);
      else if (action.area && !action.frameObject) dropArea(action.area, dx, dy, !autoParent, released.since);
      else if (!action.frameObject || !dropFrameObject(action.frameObject, dx, dy, autoParent, released.since)) {
        const frame = action.nestingFrame;
        const nesting = frame && autoParent ? { frame, parentId: frameDropParent(previousObjects.current,
          frame, { ...frame, x: frame.x + dx, y: frame.y + dy })?.id ?? null } : undefined;
        moveSelection(action.ids, dx, dy, action.frameLayout, nesting, action.observations, !autoParent);
      }
      current.current.onMoveFinished?.();
    } else if (action.kind === 'spacing') {
      if (action.gap !== undefined && changeSpacing(action.axis, action.gap, action.ids, action.bands) === false) {
        current.current.onInteractionError?.(t('La sélection a changé pendant le réglage de l’écart. Réessayez.'));
      }
    } else if (action.kind === 'resize') {
      const { selection } = action;
      if (selection) {
        const latest = scalableSelection(selection.ids);
        if (!sameScale(selection, latest, released.since)) return current.current.onInteractionError?.(t('La sélection a changé pendant le redimensionnement. Réessayez.'));
        if (action.end !== action.grip) scaleSelection(latest, pulledPlaces({ ...selection, objects: latest.objects }, action.end, action.keepProportions));
        return;
      }
      const object = objectsById.current.get(action.object.id);
      const permissions = current.current.notePermissions;
      if (action.end === action.grip) return;
      if (!object || !canResizeSelection(object, permissions)) return false;
      if ((action.keepProportions || shapeRotationDegrees(action.object) || shapeRotationDegrees(object))
        && (!stillPlaced(action.object, object, released.since) || object.w !== action.object.w || object.h !== action.object.h
        || object.groupId !== action.object.groupId || shapeRotationDegrees(object) !== shapeRotationDegrees(action.object)
        || object.type !== 'sticky' && current.current.linkedCopyIds?.has(object.id))) {
        return current.current.onInteractionError?.(t('L’objet a changé. Reprenez le redimensionnement.'));
      }
      if (isGridArea(object)) {
        const { gridAreaControls } = current.current;
        if (!gridAreaControls || gridAreaControls.busy) return false;
        const { w } = gridResizeLayout(object, action.end.x);
        const source = latestOwn(action.object, released.since);
        if (isGridArea(source)) placeGrid(source, { x: action.object.x, y: action.object.y, w }, true);
        return;
      }
      if (gridAreaParent(object)) return false;
      const squeezed = squeezedByCorner(action, resized(action));
      if (squeezed) return commitSqueezedTable(object, squeezed);
      const patch = resizedGeometry(action);
      if (permissions) {
        if (action.note && sameNoteResizeTarget(action.note, permissions.resize?.target)) {
          permissions.resize?.commit(action.note, { ...action.note.geometry, ...patch });
        }
        return;
      }
      const { x = object.x, y = object.y, w = object.w, h = object.h } = patch;
      const sizeChanged = object.w !== w || object.h !== h;
      if (!sizeChanged && object.x === x && object.y === y) return;
      if (movedByOthers(action.object, object, released.since)) return current.current.onInteractionError?.(t('L’objet a changé. Reprenez le redimensionnement.'));
      // La liaison est tombée pendant le geste, ou les zones se sont fermées : la taille seule part, comme hors ligne.
      if (action.areas && current.current.areaBatches) return commitAreaResize(object, { x, y, w, h });
      if (action.textRevision !== undefined) {
        if (!sameResizedText(action.object)) return current.current.onInteractionError?.(t('Le texte a changé. Reprenez le redimensionnement.'));
        if (patch.fontSize === undefined) {
          onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: object.id, ...resizedIntoArea(object, { x, y, w, h }) });
          return;
        }
        const accepted = onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: object.id, patch,
          expectedFrameLayout: { ...frameLayoutGuard(object), textResize: {
            observedRevision: current.current.textResizeRevision ?? action.textRevision, w: object.w, h: object.h, fontSize: object.fontSize ?? null,
            rotation: object.rotation ?? 0, active: object.rotationActive === true,
          } } });
        if (accepted === false) current.current.onInteractionError?.(t('Le redimensionnement a été refusé. Vérifiez le texte et réessayez.'));
        return;
      }
      const rememberSize = object.type === 'sticky' && action.object.type === 'sticky'
        && !current.current.linkedCopyIds?.has(object.id) && sizeChanged;
      onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: object.id, ...resizedIntoArea(object, { x, y, w, h }, patch) }, rememberSize ? 'sticky-resize' : undefined);
    } else {
      const permissions = current.current.notePermissions;
      if (permissions && basicShape(action.type) && (!action.shapeEpoch || action.shapeEpoch !== permissions.basicShapesEpoch)) return;
      if (permissions && action.type === 'pen' && (!action.penEpoch || action.penEpoch !== permissions.penEpoch)) return;
      if (action.rawLineEnd) updateLineEnd(action, toWorld(localPoint(event, canvas), viewport.current), event.shiftKey);
      const click = action.pressed ? isPointClick(action.pressed, action.end) : isCreationClick(action, released.zoom);
      // Le libellé écrit sous un symbole passe sous son point : y cliquer vise le texte.
      const onOwnText = action.pressed && hitTest(action.pressed, true)?.id !== action.sourceId && hitTest(action.pressed)?.id === action.sourceId;
      const extended = action.sourceId ? objectsById.current.get(action.sourceId) : undefined;
      // Un clic sur un point, sans tirer : le même objet, relié, de ce côté.
      if (action.begunPrivate && click && action.fromPoint) return;
      if (click && !onOwnText && extended && action.fromPoint && action.sourceSide) return createLinked(extended, action.sourceSide, event.pointerType === 'mouse');
      if ((temporaryConnector || action.fromPoint) && click) return;
      if (action.type === 'sticky') {
        // Tiré pendant la manche, lâché après elle : la personne croit encore écrire pour elle seule, et cette note est vide.
        if (action.begunPrivate) return;
        if (current.current.tool !== 'sticky' || action.stickyEpoch !== permissions?.stickyEpoch
          || permissions && (!permissions.stickyEpoch || action.stickyGeometry?.shape && !permissions.roundNotes)) return;
        // The raw pointer chooses the grid. Snapping affects only the note's free position and size.
        const point = action.snap?.pointer ?? action.start;
        const note = drawnPaletteSticky(action, action.stickyGeometry ?? defaultStickyDimensions, click);
        if (createStickyOnCanvas(point, note) === 'canvas') onToolChange('select');
        return;
      }
      if (action.connector) {
        const { epoch, from, to } = action.connector;
        if (click || !to || !connectorGestureCurrent(action.connector) || current.current.tool !== 'connector' && !action.fromPoint) return;
        const { width, height } = dimensions.current;
        if (!contains({ x: 0, y: 0, width, height }, localPoint(event, canvas))) return;
        const id = permissions?.connector?.commit(epoch, from, to);
        if (id) {
          onSelection([id]);
          onToolChange('select');
        }
        return;
      }
      const recognized = action.assistedDrawing && current.current.workshopCreation?.allows('rect') !== false && action.path.length < drawingPointLimit
        ? recognizeSmartStroke(action.path, viewport.current.zoom) : null;
      let object: BoardObject;
      if (recognized) {
        const { kind, start, end } = recognized;
        const ink = action.strokeStyle?.color ?? newLineInk;
        const type = kind === 'line' || kind === 'ellipse' ? kind : 'rect';
        object = makeObject(type, action.id, start, end, [], false, kind === 'line' ? undefined : kind);
        object.strokeWidth = action.strokeStyle?.strokeWidth;
        if (type === 'line') object.color = ink;
        else Object.assign(object, { stroke: ink, fill: '#00000000' });
      } else {
        object = makeObject(action.type, action.id, action.start, action.end, action.path, click, shape, action.strokeStyle);
        // Sur un petit écran, un texte tient dans la vue, comme depuis le panneau.
        if (object.type === 'text' && click && isCompactBoard()) object.w = roomForText({ width: dimensions.current.width, zoom: viewport.current.zoom });
        if (action.type === 'connector') Object.assign(object, current.current.connectorStyle);
        else if (action.type === 'frame' && click) Object.assign(object, fitToView(object, undefined, current.current.navigationFrame ?? current.current.canvasBounds));
        else if (basicShape(object.type) && !permissions) Object.assign(object, memberShapeStyle);
      }
      if (object.type === 'pen' && action.path.length > drawingPointLimit) {
        const pieces = strokeRuns(action.path, drawingPointLimit).map((run, index) =>
          makeObject(action.type, index ? crypto.randomUUID() : action.id, run[0], run[run.length - 1], run, false, shape, action.strokeStyle));
        if (action.begunPrivate && current.current.keepDrawn) { for (const piece of pieces) current.current.keepDrawn(piece); return; }
        const accepted = current.current.onLongStroke ? current.current.onLongStroke(pieces)
          : pieces.map(piece => onOperation({ id: crypto.randomUUID(), kind: 'create', object: piece })).every(result => result !== false);
        if (accepted) initialViewEstablished.current = true;
        return accepted;
      }
      if (action.begunPrivate && current.current.keepDrawn) { current.current.keepDrawn(object); return; }
      if (action.type === 'connector' && !click) {
        const from = action.sourceId ? objectsById.current.get(action.sourceId) : undefined;
        // L’objet de départ a disparu pendant le tracé : il n’y a plus rien à relier.
        if (action.sourceId && !from) return;
        const target = connectorTargetAt(action.end, from?.id);
        const to = target?.object;
        // Relâcher sur l'objet de départ, son libellé peint compris, annule le geste.
        if (action.fromPoint && (!from || !to && hitObject(from, action.end, viewport.current.zoom, objectsById.current, surface.current?.getContext('2d')))) return;
        Object.assign(object, connectorAnchors({ ...action, sourceId: from?.id, targetId: to?.id, targetSide: target?.side, targetCell: target?.cell }, object));
        const draft = action.memberDrop ?? (from && !action.connector ? linkedDraft(from) : undefined);
        // Liaison tombée ou objet changé pendant le tracé : plus de suite à proposer, mais le trait tracé se garde.
        if (draft && from?.id === draft.source.id && suggestionCurrent(draft)) {
          const screen = toScreen(action.end, viewport.current);
          const { width, height } = dimensions.current;
          if (!to && pointInCanvas(action.end) && contains({ x: 0, y: 0, width, height }, screen)) {
            setSuggestion({ draft, object, side: action.sourceSide, cell: action.sourceCell, point: action.end, screen, temporary: temporaryConnector });
            return;
          }
        }
      }
      const accepted = onOperation({ id: crypto.randomUUID(), kind: 'create', object });
      if (accepted === false && current.current.notePermissions) return;
      // Privé, l’objet n’est pas dans la scène : il se choisit et s’écrit dans son propre calque.
      if (current.current.placePrivateNote) {
        if (accepted !== false && current.current.tool === released.tool && object.type !== 'pen' && !recognized) onToolChange('select');
        return;
      }
      // Retenue, la création ne reprend ni la sélection, ni l’outil, ni la saisie choisis entre-temps.
      const followed = selectedIds.join() === released.selection;
      // Aucun cadre pendant le dessin : le croquis entier se choisit à la fin.
      const drawing = inkTools.has(current.current.tool);
      if (followed && (!drawing || selectedIds.length)) onSelection(drawing ? [] : [object.id]);
      if (current.current.tool === released.tool && object.type !== 'pen' && !recognized && !temporaryConnector) onToolChange('select');
      if (!followed || action.type === 'frame' && editing.current) return accepted;
      if (action.type === 'table') openNewTable(object);
      if (action.type === 'text' || action.type === 'card' || action.type === 'frame' || action.type === 'image' || action.type === 'code' || action.type === 'document' || action.type === 'chart') beginEditing(object);
      return accepted;
    }
  }

  /** Nouvelle taille de plusieurs objets, en une seule annulation. */
  function scaleSelection({ objects, stickyRevision: observedRevision }: SelectionScale, places: ReturnType<typeof scaledSelection>) {
    if (current.current.tableContents && areaGesturesActive() && objects.some(({ id }) =>
      tableContents(currentAreas()).get(id)?.some(unit => unit.objects.some(object => !places.has(object.id))))) {
      current.current.onInteractionError?.(t('Un tableau qui porte des objets change de taille seul, ou avec tous ses objets sélectionnés.'));
      current.current.onMoveFinished?.();
      return;
    }
    if (objects.every(({ id, x, y, w, h }) => places.get(id)!.x === x && places.get(id)!.y === y && places.get(id)!.w === w && places.get(id)!.h === h)) return;
    if (observedRevision === undefined) return scaleSeparately(places);
    sendPlaces(places, () => { current.current.onOperations?.(objects.map((object): BoardOperation => {
      const place = places.get(object.id)!;
      const patch = Object.fromEntries(Object.entries(place).filter(([field, value]) => object[field as keyof typeof place] !== value));
      return { id: crypto.randomUUID(), kind: 'update', objectId: object.id, patch,
        expectedFrameLayout: { ...frameLayoutGuard(object), stickyResize: { w: object.w, h: object.h, observedRevision } } };
    })); });
  }

  /** Objets de toutes sortes : chacun garde sa propre opération, acceptées ou refusées ensemble si `whole`. Ce qui dépasse de sa zone la quitte, un groupe tout entier. */
  function scaleSeparately(places: ReturnType<typeof scaledSelection> | ReturnType<typeof turnedSelection>, whole = false) {
    const areas = areaGesturesActive() ? currentAreas() : undefined;
    // Une zone et son contenu forment une seule écriture : l’un sans l’autre déferait le rangement.
    const holdsArea = areas && [...places.keys()].some(id => areas.objects.get(id)?.type === 'frame');
    const drop = areas && (holdsArea ? scaledAreaMembers(areas, places) : placedBoardMembers(areas, places));
    const parents = drop?.parents ?? new Map<string, string | null>();
    const operations = [...new Set([...places.keys(), ...parents.keys()])].map((id): BoardOperation => {
      const patch = places.get(id) ?? {};
      const parentId = parents.get(id);
      return { id: crypto.randomUUID(), kind: 'update', objectId: id, ...(parentId === undefined ? { patch }
        : { patch: { ...patch, frameParentId: parentId }, expectedFrameLayout: frameLayoutGuard(areas!.objects.get(id)!) }) };
    });
    if ((whole || holdsArea) && operations.length > 1) current.current.onOperations?.(operations);
    else sendSeparately(operations);
    if (drop?.crowded) current.current.onInteractionError?.(t('Cette zone est pleine : elle réunit déjà {count} objets.', { count: areaMemberLimit }));
    current.current.onMoveFinished?.();
  }

  /** Agrandit ou réduit ces objets d’un cran ; faux s’ils ne le permettent plus. */
  function resizeFromKeyboard(ids: readonly string[], scale: number) {
    const selection = scalableSelection(ids);
    if (selection) return scaleSelection(selection, scaledFromMiddle(selection.objects, scale, selection.frame, current.current.navigationFrame ?? activeBoardBounds()));
    const object = ids.length === 1 ? objectsById.current.get(ids[0]) : undefined;
    return object && canResizeSelection(object) ? resizeSelectedFromKeyboard(object, scale) : false;
  }

  function resizeSelectedFromKeyboard(object: BoardObject, scale: number) {
    const { navigationFrame, onOperation } = current.current;
    const frame = navigationFrame ?? activeBoardBounds();
    const center = { x: object.x + object.w / 2, y: object.y + object.h / 2 };
    const maxWidth = frame ? Math.min(1e6, 2 * Math.min(center.x - frame.x, frame.x + frame.w - center.x)) : 1e6;
    const maxHeight = frame ? Math.min(1e6, 2 * Math.min(center.y - frame.y, frame.y + frame.h - center.y)) : 1e6;
    const minScale = Math.max(16 / object.w, 16 / object.h);
    const maxScale = Math.min(maxWidth / object.w, maxHeight / object.h);
    if (minScale > maxScale) return;
    const boundedScale = clamp(scale, minScale, maxScale);
    if (scale > 1 ? boundedScale <= 1 : boundedScale >= 1) return;
    const size = { w: object.w * boundedScale, h: object.h * boundedScale };
    const { w, h } = isMindMapNode(object) ? resizedMindMapNode(object, current.current.richTextFormats?.get(object.id), size) : size;
    if (w === object.w && h === object.h) return;
    const x = center.x - w / 2;
    const y = center.y - h / 2;
    if (Math.abs(x) > 1e8 || Math.abs(y) > 1e8) return;
    if (object.type === 'frame' && !isGridArea(object) && areaGesturesActive()) return commitAreaResize(object, { x, y, w, h }, { keyboardShapeResize: object });
    const squeezed = resizedTable(object, { w, h });
    if (squeezed) return commitSqueezedTable(object, squeezed);
    onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: object.id, patch: { x, y, w, h } },
      object.type === 'sticky' ? 'sticky-resize' : { keyboardShapeResize: object });
  }

  function onKeyboard(event: ReactKeyboardEvent<HTMLCanvasElement>) {
    if (current.current.stickySketchMode) {
      event.stopPropagation();
      return;
    }
    if (current.current.selectionToolbarFocus) current.current.selectionToolbarFocus.current = null;
    const { canEdit, selectedIds, onOperation, onSelection, onToolChange, onDeleteSelection, prototypeLink, notePlacement, onNotePlacementDone } = current.current;
    const canvas = event.currentTarget;
    if (pendingSuggestion.current) {
      if (event.key === 'Tab' || event.key.toLowerCase() === 'c' && event.repeat) return;
      closeSuggestion();
    }
    if (interaction.current?.kind === 'line-label' || interaction.current?.kind === 'line-bend' || interaction.current?.kind === 'line-shape') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        resetCameraGesture(canvas);
        requestDraw();
      }
      return;
    }
    if (interaction.current?.kind === 'line-end') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelLineEnd(canvas);
      }
      return;
    }
    if (interaction.current?.kind === 'rotate-shape' || interaction.current?.kind === 'turn') {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelShapeRotation(canvas);
      }
      return;
    }
    const key = event.key.toLowerCase();
    const { onToggleStickyLock, onFacilitatorLock, tool } = current.current;
    const visitor = current.current.notePermissions;
    if (connectorKey.current && key !== 'c' && event.key !== 'Shift') {
      endConnectorKey(canvas);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    const connectorShortcut = key === 'c' && current.current.onTemporaryConnector && canHoldConnector();
    const visitorNoteKey = key === 'n' && Boolean(visitor?.stickyEpoch);
    const penKey = key === 'd' && (visitor ? visitor.penEpoch
      : current.current.keyboardCreation && current.current.workshopCreation?.drawing !== false);
    if ((visitorNoteKey || penKey || connectorShortcut) && event.target === canvas && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
      && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph') && canEdit
      && !prototypeLink && !notePlacement && !editing.current && !space.current && !zoomKey.current
      && activePointer.current === null && !touchGesture.current.navigating) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (connectorShortcut) {
        if (connectorKey.current || inspectKey.current !== null || laserKey.current) return;
        connectorKey.current = { code: event.code };
        current.current.onTemporaryConnector?.(true);
      } else onToolChange(visitorNoteKey ? 'sticky' : tool === 'pen' ? 'select' : 'pen');
      return;
    }
    // A modified Backspace reserved for clearing notes must never fall through to deletion.
    if (event.key === 'Backspace' && (event.ctrlKey || event.metaKey || event.repeat) && event.target === canvas) {
      const handled = event.defaultPrevented;
      event.preventDefault();
      event.stopPropagation();
      if (!handled && canEdit && tool === 'select' && !prototypeLink && !notePlacement && !editing.current
        && !space.current && !zoomKey.current && activePointer.current === null && !touchGesture.current.navigating
        && !interaction.current && !event.repeat && !event.altKey && !event.shiftKey && event.ctrlKey !== event.metaKey
        && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')) current.current.onClearStickyContent?.();
      return;
    }
    const lockAction = key === 'l' ? onToggleStickyLock : key === 's' ? onFacilitatorLock : undefined;
    if (lockAction && event.target === canvas && event.shiftKey && event.ctrlKey !== event.metaKey && !event.altKey && !event.defaultPrevented
      && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')
      && canEdit && tool === 'select' && !prototypeLink && !notePlacement && !editing.current
      && !space.current && !zoomKey.current && activePointer.current === null && !touchGesture.current.navigating) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) lockAction();
      return;
    }
    // « ± » et « — » : + et - sur Mac avec Option. « _ » et « 6 » : Maj et la touche - d’un clavier suisse ou français.
    const increase = key === '+' || key === '±' || event.code === 'NumpadAdd';
    const decrease = key === '-' || key === '−' || key === '—' || key === '_' || event.code === 'NumpadSubtract' || key === '6' && event.shiftKey && event.code === 'Digit6';
    if ((increase || decrease) && event.altKey && event.shiftKey && event.ctrlKey !== event.metaKey
      && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')) {
      const { linkedCopyIds, notePermissions, tool } = current.current;
      if (!canEdit || current.current.keyboardPan === false || notePermissions || tool !== 'select' || editing.current || prototypeLink || notePlacement
        || space.current || zoomKey.current || activePointer.current !== null || touchGesture.current.navigating) return;
      const scale = increase ? keyboardResizeScale : 1 / keyboardResizeScale;
      const selection = scalableSelection();
      const object = selectedIds.length === 1 ? objectsById.current.get(selectedIds[0]) : undefined;
      if (!selection && (!object || !canResizeSelection(object) || (object.type !== 'sticky' && !basicShape(object.type)) || object.groupId
        || object.rotation || gridAreaParent(object) || linkedCopyIds?.has(object.id) || object.w <= 0 || object.h <= 0)) return;
      event.preventDefault();
      if (event.repeat) return;
      whenWritable({ ids: selection?.ids ?? selectedIds, alone: !selection, confirmed: selection ? selection.stickyRevision !== undefined : object?.type !== 'sticky' },
        () => fromReceived(() => latestCommands.current.resizeFromKeyboard(selection?.ids ?? selectedIds, scale)));
      return;
    }
    const preset = stickyCreationShortcuts.get(key);
    const shortcut = memberCreationShortcuts.get(key);
    // Ctrl+Alt+C still belongs to style copy when there is a selection.
    const creationAction = shortcut === 'connector' && selectedIds.length ? undefined : shortcut;
    if ((preset || creationAction && current.current.onCreationShortcut) && canEdit && current.current.keyboardCreation && event.ctrlKey && event.altKey
      && !event.metaKey && !event.shiftKey && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')) {
      event.preventDefault();
      if (!event.repeat && !prototypeLink && !notePlacement && !editing.current && !space.current && !zoomKey.current
        && activePointer.current === null && !touchGesture.current.navigating) {
        const { width, height } = dimensions.current;
        const { snapToGrid } = current.current;
        const camera = viewport.current;
        const point = toWorld({ x: width / 2, y: height / 2 }, camera);
        if (creationAction) {
          current.current.onCreationShortcut?.(creationAction, point);
          return;
        }
        const { w, h } = stickySize(preset === 'wide' ? 'rectangle' : 'square', 'original');
        const spacing = snapToGrid ? visibleGridSpacing(camera.zoom) : 0;
        const aligned = createCanvasSticky({ x: point.x - w / 2, y: point.y - h / 2 }, undefined, spacing);
        // Demandé plusieurs fois, un post-it ne cache pas le précédent ; une grille range elle-même le sien.
        const corner = gridAreaAt(point) ? aligned : beside(aligned, { w, h }, spacing, current.current.navigationFrame ?? activeBoardBounds());
        const note = { ...aligned, x: corner.x, y: corner.y, w, h, ...(preset === 'round' && { shape: 'ellipse' as const }) };
        if (pointInCanvas(point) && createStickyOnCanvas(corner === aligned ? point : { x: corner.x + w / 2, y: corner.y + h / 2 }, note)) {
          manualNavigation();
          approachPlaced(note, corner !== aligned);
          onToolChange('select');
        }
      }
      return;
    }
    if (key === 'x' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.repeat
      && !event.nativeEvent.isComposing && !editing.current && activePointer.current === null
      && !touchGesture.current.navigating && !space.current && !zoomKey.current) {
      inspectKey.current = event.code;
      requestObjectPreview();
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && inspectKey.current !== null) {
      clearObjectPreview();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (key === 'z') logicalZCode.current = event.code;
    const zoomLetter = key === 'z' || (event.altKey && event.code === logicalZCode.current && !/^[a-z]$/i.test(key));
    if (zoomLetter && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.nativeEvent.isComposing
      && !editing.current && activePointer.current === null && !touchGesture.current.navigating) {
      clearObjectPreview();
      zoomKey.current = { code: event.code, out: event.altKey };
      placeEraserCursor();
      refreshResizeCursor(canvas);
      event.preventDefault();
      return;
    }
    if (event.key === 'Alt' && zoomKey.current) {
      zoomKey.current.out = true;
      refreshResizeCursor(canvas);
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && (zoomKey.current || interaction.current?.kind === 'zoom-area')) {
      const areaZoom = !interaction.current || interaction.current.kind === 'zoom-area';
      clearAreaZoom(canvas);
      if (areaZoom) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (event.key === 'Control' || event.key === 'Meta') changeMoveModifier(event.shiftKey, true);
    if (event.key === 'Shift') {
      changeMoveModifier(true, event.ctrlKey || event.metaKey);
      changeResizeModifier(true);
      changeLineModifier(true);
      if (hoverResize.current) {
        hoverResize.current.shift = true;
        refreshResizeCursor(event.currentTarget);
      }
    }
    if (event.key === 'Escape' && current.current.keyboardKind && !editing.current && !interaction.current && !notePlacement && !prototypeLink
      && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      chooseKeyboardKind();
      return;
    }
    // Même quand le parcours est inactif, Alt et une flèche ne quittent jamais la page.
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.altKey && !event.ctrlKey && !event.metaKey) event.preventDefault();
    const linkArrow = linkArrows.indexOf(event.key);
    if (linkArrow >= 0 && event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && !space.current && !zoomKey.current && activePointer.current === null && !touchGesture.current.navigating) linkByKeyboard(linkArrow);
      return;
    }
    const objectStep = objectNavigationShortcuts.get(event.key);
    const announceContent = event.code === 'KeyC' || key === 'c';
    const announceObject = (announceContent || event.code === 'KeyD' || key === 'd') && current.current.onAnnounceObject;
    const announceSummary = (event.code === 'KeyI' || key === 'i') && current.current.onSummarizeCanvas;
    const changeOrder = (event.code === 'KeyR' || key === 'r') && current.current.onKeyboardNavigationAnnouncement;
    const changeContainer = event.code === 'KeyH' || key === 'h';
    const changeLevel = !event.shiftKey && (event.code === 'KeyN' || key === 'n');
    const changeMoveTool = !event.shiftKey && (event.code === 'KeyM' || key === 'm');
    if ((changeMoveTool || current.current.containerNavigationScope && (changeContainer || changeLevel))
      && current.current.keyboardPan !== false
      && event.altKey && !event.ctrlKey && !event.metaKey
      && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && !editing.current && !prototypeLink && !notePlacement && !space.current && !zoomKey.current
        && activePointer.current === null && !touchGesture.current.navigating) {
        if (changeMoveTool) onToolChange(tool === 'hand' ? 'select' : 'hand');
        else if (changeLevel) toggleKeyboardLevel();
        else changeKeyboardContainer(event.shiftKey);
      }
      return;
    }
    if ((objectStep && current.current.onNavigateToObject || announceObject || announceSummary || changeOrder)
      && current.current.keyboardPan !== false
      && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
      && !event.nativeEvent.isComposing && !event.nativeEvent.getModifierState('AltGraph')) {
      event.preventDefault();
      if (!editing.current && !prototypeLink && !notePlacement && !space.current && !zoomKey.current
        && activePointer.current === null && !touchGesture.current.navigating) {
        if (objectStep) moveToCanvasObject(objectStep);
        else if (!event.repeat && changeOrder) cycleReadingOrder();
        else if (!event.repeat && announceSummary) summarizeCanvas();
        else if (!event.repeat && announceObject) announceCanvasObject(announceContent);
      }
      return;
    }
    if (current.current.selectedMindMapBranchId && (event.key === 'Enter' || event.key === 'Delete' || event.key === 'Backspace' || event.key.startsWith('Arrow')
      || event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (mindMapKey(event)) return;
    const keyboardContext = event.key === 'Enter' && event.ctrlKey !== event.metaKey && !event.altKey && !event.shiftKey
      && !event.nativeEvent.isComposing && !editing.current;
    if (current.current.onContextMenu && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') || keyboardContext)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && activePointer.current === null && !touchGesture.current.navigating) {
        showKeyboardContextMenu(event.currentTarget);
      }
      return;
    }
    if (event.key === 'Escape' && isSecondaryGesture(interaction.current)) {
      event.preventDefault();
      event.stopPropagation();
      resetCameraGesture(event.currentTarget);
      requestDraw();
      return;
    }
    if (event.key === 'Escape' && prototypeLink) {
      event.preventDefault();
      event.stopPropagation();
      if (interaction.current?.kind === 'prototype-link') resetCameraGesture(event.currentTarget);
      else current.current.onPrototypeLinkFinish?.(prototypeLink);
      requestDraw();
      return;
    }
    if (event.key === 'Escape' && notePlacement) {
      event.preventDefault();
      event.stopPropagation();
      resetCameraGesture(event.currentTarget);
      onNotePlacementDone?.(notePlacement);
      requestDraw();
      return;
    }
    if (event.code === 'Space') {
      clearObjectPreview();
      event.preventDefault();
      space.current = true;
      event.currentTarget.style.cursor = 'grab';
    } else if (event.key === 'Escape' && (interaction.current?.kind === 'move' && interaction.current.toolbar || interaction.current?.kind === 'spacing')) {
      event.preventDefault();
      event.stopPropagation();
      resetCameraGesture(event.currentTarget);
      requestDraw();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (!selectedIds.length && !interaction.current && !editing.current && current.current.onIdleEscape) {
        current.current.onIdleEscape();
        return;
      }
      reactionPress.current = null;
      if (interaction.current?.kind === 'resize' || interaction.current?.kind === 'duplicate-frame' || interaction.current?.kind === 'duplicate-objects'
        || interaction.current?.kind === 'create' && interaction.current.connector) {
        resetCameraGesture(event.currentTarget);
      } else {
        interaction.current = null;
        // Échap fait aussi sortir des groupes et des zones où l’on était entré au clavier.
        keyboardContainers.current = [];
      }
      onSelection([]);
      onToolChange('select');
      requestDraw();
    } else if ((event.ctrlKey || event.metaKey) && key === 'a' && !event.altKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      selectAll(event.shiftKey);
    } else if (event.key === 'Enter' && tool === 'comment') {
      event.preventDefault();
      const object = selectedIds.length === 1 && objectsById.current.get(selectedIds[0]);
      if (object) current.current.onPlaceComment?.({ objectId: object.id });
      else placePaletteComment(undefined, true);
    } else if (event.key === 'Enter' && canEdit && (centredTools.has(tool) || tool === 'line' || tool === 'connector')) {
      event.preventDefault();
      if (!event.repeat) placeArmedTool();
    } else if (event.key === 'Enter' && !event.repeat && selectedIds.length === 1) {
      const object = objectsById.current.get(selectedIds[0]);
      if (object && (canEdit || object.type === 'code' || object.type === 'document' || object.type === 'chart' || object.type === 'video')) {
        event.preventDefault();
        if (!holdsOnlySketch(object) || object.locked || !current.current.onEditStickySketch?.(object)) beginEditing(object);
      }
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      const { notePermissions, tool } = current.current;
      if (notePermissions) {
        // Backspace can navigate away in WebKit when the canvas has no applicable edit.
        if (event.key === 'Backspace') event.preventDefault();
        if (canEdit && tool === 'select' && selectedIds.length === 1 && !event.repeat && !event.nativeEvent.isComposing
          && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !editing.current
          && activePointer.current === null && !touchGesture.current.navigating && !interaction.current
          && notePermissions.remove?.(selectedIds[0])) event.preventDefault();
        return;
      }
      if (!canEdit || !selectedIds.length) return;
      event.preventDefault();
      if (cellEraser.current) {
        if (!event.repeat) cellEraser.current();
        return;
      }
      if (onDeleteSelection) {
        onDeleteSelection();
        return;
      }
      for (const id of selectedIds) {
        const object = objectsById.current.get(id);
        if (object && !object.locked) onOperation({ id: crypto.randomUUID(), kind: 'delete', objectId: id });
      }
      onSelection([]);
    } else if (event.key.startsWith('Arrow')) {
      const direction = ARROW_DIRECTIONS.get(event.key);
      if (!direction || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const line = selectedIds.length === 1 ? objectsById.current.get(selectedIds[0]) : undefined;
      if ((line?.fromId || line?.toId) && canShapeLine(line)) {
        event.preventDefault();
        stepSegment(line.id, direction, event.shiftKey ? 10 : 1);
        return;
      }
      // Déverrouillés à l’instant, les objets paraissent encore verrouillés : la flèche attend leur tour.
      const movableSelection = canEdit && selectedIds.length > 0 && (movable(selectedIds) || current.current.ownWrites?.settling(selectedIds));
      if (!movableSelection) {
        if (current.current.keyboardPan !== false && !prototypeLink && !notePlacement && !editing.current
          && !zoomKey.current && activePointer.current === null && !touchGesture.current.navigating) {
          event.preventDefault();
          panWithKeyboard(direction, event.shiftKey);
        }
        return;
      }
      event.preventDefault();
      const increment = event.shiftKey ? 10 : 1;
      if (notePlacement && !onNotePlacementDone?.(notePlacement)) return;
      moveWithKeyboard(selectedIds, direction.x * increment, direction.y * increment, event.repeat);
    }
  }

  /** Une flèche pousse un segment du connecteur choisi : le dernier touché, sinon celui du milieu. */
  function stepSegment(id: string, direction: Vector, increment: number) {
    whenWritable({ ids: [id], alone: true }, () => fromReceived(() => {
      const line = objectsById.current.get(id);
      if (!canShapeLine(line)) return false;
      const chosen = chosenSegment.current?.id === id ? chosenSegment.current.index : undefined;
      const stepped = steppedConnector(line, objectsById.current, { x: direction.x * increment, y: direction.y * increment }, chosen);
      if (!stepped) return false;
      if (stepped.index !== undefined) chosenSegment.current = { id, index: stepped.index };
      return current.current.onOperation({ id: crypto.randomUUID(), kind: 'update', objectId: id, patch: stepped.shape });
    }));
  }

  function movable(ids: readonly string[]) {
    return ids.some(id => {
      const object = objectsById.current.get(id);
      return object && canMove(object);
    });
  }

  /** Objets qu’un déplacement emporte, contenu des zones compris. */
  function carriedIds(ids: string[]) {
    const area = observeAreaDrag(ids);
    const layout = area ? undefined : prepareFrameMove(ids);
    return (area?.ok ? area.drag.objects : layout?.ok ? layout.objects : undefined)?.map(({ id }) => id) ?? ids;
  }

  /** Ce déplacement au clavier part-il en un seul lot ? Il attend alors la confirmation de tous ses objets. */
  function movesTogether(ids: string[], dx: number, dy: number) {
    if (carriedIds(ids).length < 2) return false;
    if (ids.some(id => {
      const object = objectsById.current.get(id);
      return object?.type === 'frame' || object?.groupId;
    })) return true;
    const area = observeAreaDrag(ids);
    return Boolean(area?.ok && (area.drag.carried.size || resolveAreaDrag(area.drag, dx, dy, false).parents.size));
  }

  /** Dit ce qu’un déplacement a laissé en place : les objets verrouillés de la sélection qu’il n’emporte pas. */
  function tellLockedStayed(ids: readonly string[], moving: ReadonlySet<string>) {
    const stayed = ids.filter(id => !moving.has(id) && objectsById.current.get(id)?.locked);
    if (stayed.length) current.current.onLockedStayed?.(stayed);
  }

  function moveWithKeyboard(ids: string[], dx: number, dy: number, repeated: boolean) {
    const chosen = ids;
    const press = nudgePress.current += Number(!repeated);
    ids = withTableContents(withMindMapBranches(ids));
    const nudge: NonNullable<typeof lastNudge.current> = { key: ids.join(), dx, dy };
    const known = new Set(carriedIds(ids));
    const run = () => {
      if (!movable(ids)) return false;
      const selected = ids.length === 1 ? objectsById.current.get(ids[0]) : undefined;
      const { gridAreaControls } = current.current;
      if (isGridArea(selected) && !selected.locked && gridAreaControls && !gridAreaControls.busy) {
        placeGrid(selected, { x: selected.x + nudge.dx, y: selected.y + nudge.dy, w: selected.w }, true);
      } else {
        current.current.onNudge?.(press);
        try { latestCommands.current.moveSelection(ids, nudge.dx, nudge.dy, undefined, undefined, undefined, false, known); }
        finally { current.current.onNudge?.(undefined); }
        tellLockedStayed(chosen, known);
        current.current.onMoveFinished?.();
      }
    };
    const shown = () => heldGesture({ kind: 'move', start: { x: 0, y: 0 }, end: { x: dx, y: dy }, ids: [...known] });
    const previous = lastNudge.current;
    lastNudge.current = nudge;
    const target = ids.length === 1 ? objectsById.current.get(ids[0]) : undefined;
    // Une flèche tenue s’ajoute au pas qui attend déjà ; un nouvel appui reste une étape à part.
    nudge.held = whenWritable({ ids, grid: isGridArea(target), confirmed: () => withReceived(() => movesTogether(ids, nudge.dx, nudge.dy)),
      covers: () => isGridArea(target) ? coveredAt(target.id, nudge.dx, nudge.dy)
        : withReceived(() => touchedByAreas(ids, nudge.dx, nudge.dy, false, known)), joins: last => {
      if (!repeated || !previous?.held || last.run !== previous.held.run || previous.key !== nudge.key) return false;
      previous.dx += dx;
      previous.dy += dy;
      previous.held.redraw(shown());
      lastNudge.current = previous;
      return true;
    } }, () => fromReceived(run), shown);
  }

  function requestObjectPreview() {
    objectPreviewDirty.current = true;
    requestDraw(false);
  }

  function hideObjectPreview() {
    if (objectPreview.current) objectPreview.current.hidden = true;
  }

  function clearObjectPreview() {
    inspectKey.current = null;
    objectPreviewDirty.current = false;
    hideObjectPreview();
  }

  function clearAreaZoom(canvas: HTMLCanvasElement) {
    zoomKey.current = null;
    if (interaction.current?.kind === 'zoom-area') {
      resetCameraGesture(canvas);
      requestDraw();
    } else refreshResizeCursor(canvas);
  }

  function clearSpace(canvas: HTMLCanvasElement) {
    space.current = false;
    refreshResizeCursor(canvas);
  }

  function selectAll(withLocked: boolean) {
    // Un vote, un dessin ou un déplacement en cours garde le tableau : la sélection n’y paraîtrait pas.
    const { voting, notePlacement, stickySketchMode, prototypeLink } = current.current;
    if (voting || notePlacement || stickySketchMode || prototypeLink) return;
    // Le tableau a déjà repris le curseur : un texte qui finit de s’enregistrer ne retient pas la sélection.
    if (activePointer.current === null && !touchGesture.current.navigating && (!editing.current || editing.current.rich?.saving)
      && (!withLocked || current.current.selectAllIncludesLocked)) {
      const selection = selectableCanvasObjects(current.current.objects, withLocked, true);
      current.current.onSelection(selection.map(object => object.id));
      speakObject(selection.length === 1 ? selection[0] : undefined, { ...(selection.length > 1 && { selection }) });
    }
  }

  useImperativeHandle(props.placement, () => ({ place: placeFromPanel, write: typing.write, selectAll, pointAt: (clientX, clientY) => {
    const bounds = surface.current?.getBoundingClientRect();
    return toWorld({ x: clientX - (bounds?.x ?? 0), y: clientY - (bounds?.y ?? 0) }, viewport.current);
  }, resumeText, writeSticky, shownArea, reveal: revealBox, makeRoom, shownLanes: () => lanesOf.current, laneAt: (id, point) => laneAt(id, point)?.dataset.lane, holdView: () => { initialViewEstablished.current = true; },
    noteInCell, placeSticky: (choice, position, commit) => placePaletteSticky(choice, position, commit, true),
    placeText: (choice, position, commit) => placePaletteText(choice, position, commit, true), moving: () => movedObjects(waiting.current.held), writing: () => editing.current !== null,
    unsaved: () => Boolean(editing.current && !editing.current.rich && editing.current.value !== (editing.current.object.text ?? '')), takeText: id => {
    const active = editing.current;
    if (!active || active.connectorLabel || active.object.id !== id) return undefined;
    stopEditing(false);
    return active.value;
  }, bounds: id => {
    const object = objectsById.current.get(id);
    const box = object && objectBounds(object, objectsById.current);
    return box && { x: box.x, y: box.y, w: box.width, h: box.height };
  }, commentPlace: (id, place) => {
    const anchor = commentAnchors.current.get(id);
    if ('position' in place || objectsById.current.has(place.objectId) || !anchor || 'position' in anchor) return place;
    return placeLeftBy(anchor.object, objectsById.current);
  } }));

  const activeRichPermission = edit?.rich && props.notePermissions?.richTextWritable?.(edit.object.id);
  const editedObject = edit && (props.objects.find(object => object.id === edit.object.id) ?? edit.object);
  const editTextBackground = editedObject?.type === 'text' ? props.textBackgrounds?.get(editedObject.id) : undefined;
  const richEditorBlocked = Boolean(edit?.rich && (!props.canEdit && !props.writingReturns
    || props.notePermissions && activeRichPermission === undefined
    || editedObject?.locked));
  // Keep the placement palettes mounted so closing an editor does not refocus them.
  const placementPaletteSuspended = Boolean(edit || props.tool !== chosenTool);
  const paletteControls = props.toolPanelHost?.current ?? (stickyEpoch && props.selectionToolbarTopBoundary?.current
    ? props.selectionToolbarTopBoundary.current : props.selectionToolbarBottomBoundary?.current);
  const leavePlacementPalette = () => {
    if (props.tool !== 'select') props.onToolChange('select');
    if (props.onToolPanelClose) props.onToolPanelClose(true);
    else surface.current?.focus({ preventScroll: true });
  };
  const richTextReadOnly = Boolean(edit?.rich && (edit.rich.session.textReadOnly || activeRichPermission === false));
  // Le même champ attend la première touche, puis reçoit la suite : une saisie composée ne change pas d’élément en route.
  const field: Edit | null = edit ?? (typing.armed && typedObject ? { object: typedObject, value: typedObject.text ?? '' } : null);
  const objectBar = Boolean(props.selectionToolbar && props.selectionToolbarEditsText);
  /** Menu du tableau, ouvert sous un bouton ou sous une cellule plutôt que sous le pointeur. */
  const tableMenu = props.onContextMenu && ((id: string, element: HTMLElement) => {
    const { left, bottom } = element.getBoundingClientRect(), table = objectsById.current.get(id);
    if (table) props.onContextMenu!({ clientX: left, clientY: bottom + 4, point: { x: table.x, y: table.y }, objectId: id });
  });
  /** Clic droit sur un outil du tableau : sa cellule s’il en couvre une, sinon le tableau, dont les boutons dépassent. */
  const tableContext = props.onContextMenu && ((id: string, clientX: number, clientY: number) => {
    const canvas = surface.current, table = objectsById.current.get(id);
    if (!canvas || !table) return;
    const box = canvas.getBoundingClientRect(), screen = { x: clientX - box.left, y: clientY - box.top };
    if (hitTest(toWorld(screen, viewport.current))?.id === id) openContextMenuAt(canvas, screen);
    else {
      props.tableCells?.change(null);
      props.onContextMenu!({ clientX, clientY, point: { x: table.x, y: table.y }, objectId: id, byPointer: true });
    }
  });
  const focusedCell = props.tableCells?.selection;
  useLayoutEffect(uncoverCell, [focusedCell?.id, focusedCell?.focus.row, focusedCell?.focus.column]);
  const cellTable = props.tableCells?.selection && (props.canEdit || props.writingReturns)
    ? props.objects.find(object => object.id === props.tableCells!.selection!.id && object.type === 'table' && !object.locked) : undefined;
  const cellSelection = props.tableCells?.selection;
  // Une commande du menu referme la cellule qui venait de reprendre le clavier : il revient au tableau.
  const heldCells = useRef(false);
  useLayoutEffect(() => {
    if (heldCells.current && !cellSelection && props.canEdit && document.activeElement === document.body && cameFromBoard()) surface.current?.focus({ preventScroll: true });
    heldCells.current = Boolean(cellSelection);
  }, [cellSelection, props.canEdit]);
  const dynamicObjects = useMemo(() => props.dynamicTables ? props.objects.filter(object => dynamicStyleOf(object) && object.opacity !== 0 && !props.syncedCopies?.has(object.id)) : [], [props.dynamicTables && props.objects, props.syncedCopies]);
  useLayoutEffect(() => { requestDraw(); }, [cellSelection, Boolean(cellTable)]);
  const barEditsText = Boolean(edit && objectBar && props.selectedIds.length === 1 && props.selectedIds[0] === edit.object.id);
  /** Un objet tout juste créé n’est dans la scène qu’à l’image suivante : sa barre arrive, l’ancienne ne doit pas clignoter à sa place. */
  const barArriving = Boolean(edit && !objectBar && props.selectionToolbarEditsText && props.selectedIds.length === 1 && props.selectedIds[0] === edit.object.id
    && !props.objects.some(object => object.id === edit.object.id));
  const editPaper = editedObject && paperUnder(editedObject, paintedAreas(props.objects), boardBackgrounds[props.background ?? defaultBoardBackground]);
  const baseMarks = { bold: editedObject?.fontWeight === 'bold', italic: editedObject?.fontStyle === 'italic', color: editedObject ? ownInk(editedObject)?.toLowerCase() : undefined };
  const textInk = editedObject && !props.notePermissions && !richTextReadOnly
    ? labelInkAppearance(editedObject, editPaper!, editTextBackground) : undefined;
  const toggleTextList = (kind: 'bullet' | 'ordered') => {
    const active = editing.current;
    if (!active?.rich || !editor.current || !current.current.richTextLists || richEditorBlocked) return;
    const selection = active.rich.selection ?? textSelection(editor.current);
    const next = toggleBoardRichTextList(active.value, active.rich.format, selection, kind);
    if (editor.current.readOnly && next?.ok && next.value !== active.value) return;
    applyListChange(next);
  };
  const changeTextLink = (previous: { text: string; format: BoardLabelTextFormat | null; selection: TextSelection }, next: BoardLabelTextFormat | null) => {
    const active = editing.current;
    const textarea = editor.current;
    const { richTextLinks, richTextScope } = current.current;
    if (!active?.rich || !textarea || textarea.readOnly || active.rich.saving || richComposition.current
      || !richTextLinks || richTextScope !== active.rich.session.scope
      || active.value !== previous.text || active.rich.format !== previous.format) return false;
    const selection = active.rich.selection ?? textSelection(textarea);
    if (selection.start !== previous.selection.start || selection.end !== previous.selection.end) return false;
    updateRichEdit({ format: next, error: undefined });
    return true;
  };
  const passage = edit?.rich?.selection ?? { start: 0, end: edit?.value.length ?? 0 };
  const textTarget = edit?.rich && richTextTarget({
    text: edit.value, format: edit.rich.format, selection: passage,
    base: baseMarks, typing: edit.rich.typing, ink: textInk, highlights: props.richTextHighlights,
    // Un texte fermé à la réécriture accepte encore un style sur le passage choisi, pas sur une frappe à venir.
    disabled: Boolean(edit.rich.saving || edit.rich.composing || edit.rich.conflicted || richEditorBlocked || richTextReadOnly && passage.start === passage.end),
    change: format => updateRichEdit({ format, error: undefined }),
    setTyping: patch => updateRichEdit({ typing: { ...editing.current?.rich?.typing, ...patch } }),
    toggleList: props.richTextLists ? toggleTextList : undefined,
    changeLink: props.richTextLinks ? changeTextLink : undefined,
    report: message => current.current.onInteractionError?.(message),
  });
  const textEditing: TextEditing | undefined = edit && barEditsText ? {
    objectId: edit.object.id, target: textTarget,
    focus: () => editor.current?.focus({ preventScroll: true }),
    commit: () => {
      // Seuls « Fermer le brouillon » et Échap ferment un brouillon en conflit.
      if (editing.current?.rich?.conflicted) return;
      restoreSurfaceFocus.current = true;
      stopEditing(true, { explicit: true });
    },
  } : undefined;
  const sequenceGrid = edit?.stickyGridId ?? (edit && gridAreaParent(objectsById.current.get(edit.object.id) ?? edit.object)?.id);
  const stickySequence = edit?.object.type === 'sticky' && props.selectedIds.length === 1 && props.selectedIds[0] === edit.object.id
    && Boolean(edit.rich && props.appendSticky && !richEditorBlocked
    && !richTextReadOnly && !edit.rich.conflicted
    && (!sequenceGrid || props.freeNotesOverGrids || props.gridAreaControls?.createNote && props.prepareGridStickyFollower));
  const listKeys = Boolean(edit?.rich?.format?.label.list && !stickySequence && !isMindMapNode(edit.object));

  return (
    <div className="canevif-canvas" onPointerDownCapture={panFromField} onMouseDownCapture={keepFieldFromMiddle} onAuxClickCapture={keepFieldFromMiddle} style={props.background && props.background !== defaultBoardBackground ? { backgroundColor: boardBackgrounds[props.background].surface } : undefined}
      onKeyDownCapture={event => {
        if (suggestion && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          closeSuggestion();
          if (surface.current) {
            endConnectorKey(surface.current);
            surface.current.focus({ preventScroll: true });
          }
          return;
        }
        const sketch = props.stickySketchMode;
        if (!sketch || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        if (!sketch.saving && !stickySketchDraft.current?.finishing) sketch.cancel();
      }}>
      <div className="moving-images" ref={movingLayer}/>
      <canvas
        className="canevif-canvas__surface"
        data-testid="board-canvas"
        aria-label={t('Surface du tableau collaboratif')}
        ref={surface}
        tabIndex={0}
        style={{ cursor: props.stickySketchMode ? stickySketchTool === 'eraser' ? 'cell' : 'crosshair' : toolCursor(props) }}
        onDragOver={onLocalFileDragOver}
        onDrop={onLocalFileDrop}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerOver={event => {
          // Firefox fait sortir la souris immobile quand un champ s’ouvre un instant sous elle, sans geste ensuite : X tenu n’agrandirait plus rien.
          if (event.pointerType !== 'mouse' || inspectKey.current === null || hoverResize.current) return;
          hoverResize.current = { screen: localPoint(event, event.currentTarget), shift: event.shiftKey };
          requestObjectPreview();
        }}
        onPointerUp={(event) => finishPointer(event, true)}
        onPointerCancel={event => {
          if (laserKey.current?.touchId !== undefined && laserKey.current.touchId !== event.pointerId) return;
          endLaserKey(event.currentTarget);
          finishPointer(event, false);
        }}
        onLostPointerCapture={(event) => finishPointer(event, false)}
        onPointerLeave={event => {
          if (laserKey.current?.touchId !== undefined && laserKey.current.touchId !== event.pointerId) return;
          if (isSecondaryGesture(interaction.current) && !event.currentTarget.hasPointerCapture(event.pointerId)) {
            finishPointer(event, false);
          }
          hoverResize.current = null;
          if (!(event.relatedTarget instanceof Element && event.relatedTarget.closest('.table-tools'))) tableTools.current?.hover(null);
          if (!(event.relatedTarget instanceof Element && event.relatedTarget.closest('.mind-map-tools'))) showMindMapHover(null);
          if (laserKey.current?.stroke) {
            laserKey.current.stroke = undefined;
            clearLocalLaser();
          }
          hoverLaser.current = undefined;
          if (inspectKey.current !== null) hideObjectPreview();
          refreshResizeCursor(event.currentTarget);
          placeEraserCursor();
          current.current.onPresence(null);
        }}
        onTouchEnd={event => {
          // Le clic de ce toucher tomberait sur la carte qui vient de s’ouvrir.
          if (commentTap.current || menuHold.current?.opened) event.preventDefault();
          commentTap.current = false;
          if (menuHold.current?.opened) endMenuHold();
        }}
        onContextMenu={event => {
          textLinkPress.current = null;
          // A native contextmenu can arrive before or after pointerup.
          if (current.current.onContextMenu) event.preventDefault();
        }}
        onClick={(event) => {
          const branchPress = mindMapBranchPress.current;
          mindMapBranchPress.current = null;
          if (branchPress && distance(branchPress.screen, localPoint(event, event.currentTarget)) <= (branchPress.finger ? fingerSlop : 3)) {
            current.current.onMindMapBranchSelection?.(branchPress.childId);
            backgroundClick.current = false;
          }
          if (event.detail === 1) {
            doubleClickStartedOnTemporaryTool.current = temporaryToolClick.current;
            doubleClickStartedOnStickySketch.current = stickySketchClick.current;
            doubleClickStartedOnBackground.current = backgroundClick.current;
            doubleClickStartedOnReaction.current = reactionClick.current;
            doubleClickStartedOnZoom.current = zoomClick.current;
            if (caretPress.current) placeCaretAtPress(caretPress.current);
          }
          caretPress.current = null;
        }}
        onDoubleClick={(event) => {
          if (current.current.voting) return;
          if (textLinkPreview) setTextLinkPreview(null);
          const usedTemporaryTool = doubleClickStartedOnTemporaryTool.current || temporaryToolClick.current || laserKey.current || connectorKey.current;
          doubleClickStartedOnTemporaryTool.current = false;
          // Both clicks must be available to select the background. The first can place an object and switch tools.
          const clickedBackgroundTwice = doubleClickStartedOnBackground.current && backgroundClick.current;
          doubleClickStartedOnBackground.current = false;
          const usedReaction = doubleClickStartedOnReaction.current || reactionClick.current;
          doubleClickStartedOnReaction.current = false;
          const usedZoom = doubleClickStartedOnZoom.current || zoomClick.current;
          doubleClickStartedOnZoom.current = false;
          const usedSketch = doubleClickStartedOnStickySketch.current || stickySketchClick.current || current.current.stickySketchMode;
          doubleClickStartedOnStickySketch.current = false;
          if (usedTemporaryTool || usedReaction || usedZoom || usedSketch) return;
          const { tool, canEdit, prototypeLink, onSelection } = current.current;
          if (touchGesture.current.suppressDoubleClick || current.current.tapToggles || prototypeLink || tool === 'laser' || (tool === 'eraser' && canEdit)) return;
          const point = toWorld(localPoint(event, event.currentTarget), viewport.current);
          if (!pointReachable(point)) return;
          const object = hitTest(point);
          if (!object || object.type === 'frame') {
            const branch = mindMapBranches.current.find(line => hitObject(line, point, viewport.current.zoom, objectsById.current));
            // Une liaison n’est pas le fond du tableau : deux clics ouvrent ses réglages, sans poser de post-it.
            if (branch?.toId) {
              if (tool === 'select' && !objectsById.current.get(branch.toId)?.locked) current.current.onMindMapBranchSelection?.(branch.toId, true);
              return;
            }
          }
          if (object) {
            if (object.groupId) onSelection([object.id]);
            if (current.current.onOpenObjectLink?.(object)) return;
            if (object.type === 'table') {
              const opened = current.current.tableCells?.selection;
              const chosen = event.altKey && canWriteCells(object) ? cellAt(object, point, 0) : undefined;
              if (chosen) return noteInCell(object.id, chosen);
              const cell = canWriteCells(object) && (opened?.id !== object.id || opened.chosen)
                ? cellAt(object, point, 0) : undefined;
              if (cell && dynamicStyleOf(object)?.columns[cell.column]?.kind === 'check' && cell.row) return;
              if (cell) openTableCell(object, cell);
              // Le tableau demande encore ce qu’il suivra : le clavier va à cette question, et les lettres tapées ne changent pas d’outil.
              else if (dynamicStyleOf(object)?.asking) event.currentTarget.closest('#board-app')?.querySelector<HTMLElement>(`[data-table="${object.id}"] .dynamic-table__starts button`)?.focus({ preventScroll: true });
              // Le second appui a rendu le focus au canevas : la frappe doit arriver dans la cellule, pas dans les raccourcis.
              else tableLayer.current?.querySelector('textarea')?.focus({ preventScroll: true });
              return;
            }
            if (current.current.onOpenImage && canViewImage(object)) {
              current.current.onOpenImage(object);
              return;
            }
            if (object.type === 'sticky' && !object.text && object.stickySketch?.length && current.current.onEditStickySketch?.(object)) return;
            beginEditing(object, { passage: clickedLabel(object, point, 2) });
            return;
          }
          if (!clickedBackgroundTwice || !canEdit || editing.current?.rich || tool !== 'select' || space.current || event.button !== 0
            || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (pointInCanvas(point)) createStickyOnCanvas(point, createCanvasSticky(point), 'double-click');
        }}
        onKeyDown={onKeyboard}
        onKeyUp={(event) => {
          const held = connectorKey.current;
          if (held && (event.code === held.code || event.key.toLowerCase() === 'c')) {
            // Le dernier glisser reste un connecteur jusqu’au lâcher du pointeur.
            const action = interaction.current;
            if (action?.kind === 'create' && action.type === 'connector') held.released = true;
            else endConnectorKey(event.currentTarget);
          }
          // Un appui sur C qui n’a rien tracé arme l’outil Commentaire, ou le quitte.
          if (held && !held.used && !connectorKey.current) toggleCommentTool();
          if (event.code === 'Space') clearSpace(event.currentTarget);
          if (event.code === inspectKey.current) clearObjectPreview();
          const zoom = zoomKey.current;
          if (zoom && (event.code === zoom.code || event.key === 'Alt')) {
            if (event.code === zoom.code) zoomKey.current = null;
            else zoom.out = false;
            refreshResizeCursor(event.currentTarget);
          }
          if (event.key === 'Control' || event.key === 'Meta') changeMoveModifier(event.shiftKey, event.ctrlKey || event.metaKey);
          if (event.key === 'Shift') {
            changeMoveModifier(false, event.ctrlKey || event.metaKey);
            changeResizeModifier(false);
            changeLineModifier(false);
            if (hoverResize.current) {
              hoverResize.current.shift = false;
              refreshResizeCursor(event.currentTarget);
            }
          }
        }}
        onBlur={event => {
          endConnectorKey(event.currentTarget);
          clearSpace(event.currentTarget);
          clearAreaZoom(event.currentTarget);
          clearObjectPreview();
          cancelNoteDrag(event.currentTarget);
          cancelShapeRotation(event.currentTarget);
        }}
      />
      <span className="sr-only" role="status">{suggestion && t('Tab pour choisir une arrivée ou garder la liaison libre. Échap pour abandonner.')}</span>
      {suggestion && surface.current && <ConnectorDropPalette source={suggestion.draft.source} allows={props.workshopCreation?.allows} more={Boolean(props.linkedObjects)} figures={props.linkedObjects?.figures} screen={suggestion.screen}
        canvas={surface.current} choose={chooseSuggestion} close={closeSuggestion}/>}
      <div className="moving-images" ref={movingControls}/>
      <canvas className="canevif-canvas__surface" aria-hidden="true" hidden ref={cursorSurface} style={{ pointerEvents: 'none' }}/>
      {(chosenTool === 'text' || props.toolPanel === 'text') && props.canEdit && props.keyboardCreation && props.onPlaceText && !props.prototypeLink
        && !props.notePlacement && !props.stickySketchMode && paletteControls &&
        <TextPalette controls={paletteControls} place={placePaletteText} placeComment={props.onPlaceComment && placePaletteComment}
          suspended={placementPaletteSuspended} close={leavePlacementPalette}/>}
      {(chosenTool === 'sticky' || props.toolPanel === 'sticky') && props.canEdit && (props.keyboardCreation || stickyEpoch) && !props.prototypeLink && !props.notePlacement
        && !props.stickySketchMode && paletteControls &&
        <StickyPalette controls={paletteControls} visitorEpoch={stickyEpoch} roundNotes={roundNotes}
          initialSize={props.getStickySizeForDoubleClick} footer={props.toolPanelFooter}
          suspended={placementPaletteSuspended}
          geometry={paletteGeometry} place={placePaletteSticky} close={leavePlacementPalette}/>}
      {props.stickySketchMode && <div className="canevif-canvas__sticky-sketch" role="group" aria-label={t('Outils du croquis sur le post-it')}
        aria-busy={props.stickySketchMode.saving}>
        <button type="button" className="button button-secondary" aria-pressed={stickySketchTool === 'pencil'}
          disabled={props.stickySketchMode.saving} onClick={() => setStickySketchBrush('pencil')}>{t('Crayon')}</button>
        <button type="button" className="button button-secondary" aria-pressed={stickySketchTool === 'eraser'}
          disabled={props.stickySketchMode.saving} onClick={() => setStickySketchBrush('eraser')}>{t('Gomme')}</button>
        <button type="button" className="button button-primary" disabled={props.stickySketchMode.saving}
          onClick={() => void finishStickySketchDraft()}>{t('Terminer le croquis')}</button>
        <button type="button" className="button button-secondary" disabled={props.stickySketchMode.saving}
          onClick={props.stickySketchMode.cancel}>{t('Annuler le croquis')}</button>
        {stickySketchLimit && <span role="status">{t('Le croquis a atteint sa limite.')}</span>}
      </div>}
      <canvas className="canevif-canvas__object-preview" aria-hidden="true" data-testid="canvas-object-preview" ref={objectPreview} hidden/>
      {props.commentPins && <CommentPins ref={commentPins} pins={props.commentPins} card={props.commentCard} focusRequest={props.commentPinFocus} placing={props.tool === 'comment'}
        surface={() => surface.current} open={props.onOpenCommentPin} menu={props.onCommentPinMenu} move={props.onMoveCommentPin} aim={aimComment}
        reposition={() => {
          commentPinsNeedPosition.current = true;
          requestDraw(false);
        }}
        scroll={distance => {
          manualNavigation();
          setCamera({ ...viewport.current, y: viewport.current.y - distance }, 'command');
        }}/>}
      {props.objectLinks && <div className="canvas-object-links" ref={objectLinkLayer} data-inert={props.tool !== 'select' && props.tool !== 'hand' || undefined}>{props.objectLinks}</div>}
      <CanvasHint surface={surface} read={hintAt} handle={hint}/>
      {!!props.fileUploads?.length && props.onRetryUpload && props.onDismissUpload && <FileUploads uploads={props.fileUploads} place={placeUpload}
        retry={props.onRetryUpload} dismiss={props.onDismissUpload} handle={fileUploads}/>}
      {props.noteReaction && <NoteReactionButton surface={surface} read={reactionNoteAt} corner={noteCornerAt} {...props.noteReaction} handle={noteReactionButton}/>}
      {props.onEditCaption && <CaptionPencil surface={surface} read={captionAt} edit={props.onEditCaption} handle={captionPencil}/>}
      {props.world && <div className="canvas-world" ref={worldLayer}>{props.world}</div>}
      {props.snowing && <Suspense fallback={null}><Snow view={viewport} ground={snowGround} boardFrame={pendingFrame} handle={snow}/></Suspense>}
      {props.voteMarks && <div className="canvas-vote-marks" ref={voteMarkLayer} aria-hidden="true">
        {[...props.voteMarks].map(([id, count]) => <span key={id} className="canvas-vote-mark" data-testid="canvas-vote-mark" data-object-id={id} hidden>{count}</span>)}
      </div>}
      {hasSelectionToolbar && <div className="canevif-canvas__selection-toolbar" ref={setSelectionToolbar}
        onPointerDown={onToolbarPointerDown}
        onPointerMove={event => { if (toolbarPointerActive(event)) onPointerMove(event); }}
        onPointerUp={event => { if (toolbarPointerActive(event)) finishPointer(event, true); }}
        onPointerCancel={event => { if (toolbarPointerActive(event)) finishPointer(event, false); }}
        onPointerDownCapture={() => {
          // Le clavier d’un mobile compose chaque mot : la commande choisie l’achève d’abord.
          if (!barEditsText || !richComposition.current || document.activeElement !== editor.current) return;
          editor.current?.blur();
          editor.current?.focus({ preventScroll: true });
        }}
        onBlur={event => {
          if (barEditsText && event.relatedTarget && !keepsEditorOpen(event.relatedTarget)) stopEditing(true);
        }}
        onClickCapture={onToolbarClickCapture}>
        {objectBar ? <TextEditingContext value={textEditing}>{props.selectionToolbar}</TextEditingContext> : props.selectionToolbar}
        {barEditsText && edit?.rich?.error && <div className="canevif-canvas__draft-notice" role="alert">
          <span>{edit.rich.error}</span>
          <button type="button" onClick={() => {
            restoreSurfaceFocus.current = true;
            stopEditing(true, { explicit: true });
          }}>{edit.rich.conflicted ? t('Fermer le brouillon') : t('Réessayer')}</button>
        </div>}
        {!barEditsText && selectedTextLinks && <BoardRichTextLinks key={selectedTextLinks.id} links={selectedTextLinks.links}
          label={selectedTextLinks.content || selectedTextLinks.object.type === 'table' ? t('Liens des cellules') : undefined}
          authorize={range => selectedTextLinks.content ? selectedTextLinks.links.some(link => link.cell &&
            (!range || range.navigationHref === link.navigationHref)
            && current.current.linkedCellLinkDestination?.(selectedTextLinks.id, selectedTextLinks.content!, link.cell) === link.navigationHref)
            : props.authorizeTextLink?.(selectedTextLinks.id, range) !== false}
          preview={displayedTextLink}
          authorizePreview={textLinkPreview ? () => confirmTextLink(textLinkPreview.link, textLinkPreview.object, textLinkPreview.point) : undefined}
          onClosePreview={textLinkPreview ? () => setTextLinkPreview(null) : undefined}/>}
      </div>}
      <SpacingSliders gaps={spacingGaps} layer={spacingLayer} change={stepSpacing} leave={() => surface.current?.focus({ preventScroll: true })}/>
      {hasSelectionCorner && <div className="canevif-canvas__selection-corner" ref={setSelectionCorner}>{props.selectionCorner}</div>}
      <span className="canevif-canvas__dimensions" ref={shapeDimensionsLabel} data-testid="shape-dimensions" aria-hidden="true" hidden/>
      {props.tool === 'eraser' && props.canEdit && <span ref={eraserCursor} aria-hidden="true" hidden style={{
        position: 'absolute', top: 0, left: 0, width: eraserSize(), height: eraserSize(), pointerEvents: 'none',
        border: `1px solid ${selectionColor}`, borderRadius: '50%', boxShadow: '0 0 0 1px #fff', background: '#2f66e81b',
      }}/>}
      {props.showMinimap && <Minimap ref={minimap} objects={props.objects} layers={props.worldObjects} copies={props.syncedCopies} shown={miniatureObjects} background={props.background}
        limits={props.navigationFrame ?? props.canvasBounds} closed={Boolean(props.navigationFrame) || !props.showOutsideCanvas} onNavigate={navigateMinimap}/>}
      {props.mindMapTools && props.tool === 'select' && !props.voting && !props.stickySketchMode && !props.prototypeLink && !props.notePlacement
        && <MindMapTools handle={mindMapTools} layer={mindMapToolsLayer} control={props.mindMapTools} nodes={props.objects} selectedIds={props.selectedIds}
          add={growMindMap} placed={requestDraw}/>}
      {dynamicObjects.length > 0 && <DynamicTableLayer tableWords={props.tableWords} layer={dynamicLayer} tables={dynamicObjects} {...props.dynamicTables!} voting={Boolean(props.voting)}
        control={props.tableCells && props.canEdit && props.tool === 'select' && !props.voting && !props.stickySketchMode && !props.prototypeLink && !props.notePlacement ? props.tableCells : undefined}
        writable={table => !table.locked && !props.linkedCopyIds?.has(table.id)} zoom={() => viewport.current.zoom} selectedIds={props.selectedIds} laneViews={laneViews}
        showView={(id, view) => { const next = new Map(lanesOf.current); if (view === gridView) next.delete(id); else next.set(id, view); setLaneViews(next); }}
        select={id => { if (current.current.selectedIds.length !== 1 || current.current.selectedIds[0] !== id) props.onSelection([id]); }}
        menu={tableMenu} context={tableContext}
        placed={requestDraw} leave={() => surface.current?.focus({ preventScroll: true })}/>}
      {props.tableCells && props.canEdit && props.tool === 'select' && !props.voting && !props.stickySketchMode && !props.prototypeLink && !props.notePlacement
        && <TableTools handle={tableTools} layer={tableToolsLayer} objects={props.objects} selectedIds={props.selectedIds} control={props.tableCells}
          zoom={() => viewport.current.zoom} writable={canWriteCells} preview={previewTableObject} placed={requestDraw}
          select={(id, add) => {
            const table = add ? objectsById.current.get(id) : undefined;
            props.onSelection(table ? selectTarget(table, current.current.selectedIds, true) : [id]);
            surface.current?.focus({ preventScroll: true });
          }} menu={tableMenu} context={tableContext} open={(id, cell) => {
            const table = objectsById.current.get(id);
            if (table && canWriteCells(table) && !(cell.row && dynamicStyleOf(table)?.columns[cell.column]?.kind === 'check')) openTableCell(table, cell);
          }}/>}
      {cellTable && props.tableCells && <TableCellLayer server={props.tableWords?.get(cellTable.id)} layer={tableLayer} eraser={cellEraser} object={cellTable} control={{ ...props.tableCells, write: (id, edits) => writeAfterCheck(props.tableCells!, id, edits) }} fontFamily={BOARD_FONT} ink={INK}
        backdrop={paperUnder(cellTable, paintedAreas(props.objects), boardBackgrounds[props.background ?? defaultBoardBackground]).surface} undo={props.onUndo} redo={props.onRedo} preview={previewTableObject} keys={pickerKeys} menu={tableMenu && (field => tableMenu(cellTable.id, field))}
        typing={(cell, text, changed) => cell ? props.typing?.write({ objectId: cellTable.id, cell, text: text ?? '', changed }) : props.typing?.finish()}
        leave={() => surface.current?.focus({ preventScroll: true })}/>}
      {typing.awaiting && <textarea ref={nextField} className="canevif-canvas__editor" {...{ [restingField]: awaitingField }} tabIndex={-1} data-testid="canvas-next-field"
        aria-label={t('Texte suivant')} maxLength={8192} onPaste={pasteNextText} onBlur={event => { if (!keepsEditorOpen(event.relatedTarget)) stopEditing(true); }}/>}
      {field && <>
        {edit && isMindMapNode(edit.object) && <span className="sr-only" id="mind-map-editor-keys">{t('Tab ajoute un enfant. Entrée ajoute un voisin, ou un enfant au nœud principal. Maj et Entrée insèrent un saut de ligne. Maj et Tab quittent le champ.')}</span>}
        {stickySequence && <span className="sr-only" id="sticky-editor-keys">{t('Dans un post-it non vide, Tab l’enregistre et ouvre le suivant. Dans une liste, Tab et Maj+Tab changent le niveau. Échap termine la saisie.')}</span>}
        {listKeys && <span className="sr-only" id="list-editor-keys">{t('Dans une liste, Tab et Maj+Tab changent le niveau. Échap termine la saisie.')}</span>}
        <textarea
          key={field.object.id}
          {...(!edit && { [restingField]: true, tabIndex: -1 })}
          aria-label={!edit ? t('Écrire dans l’objet sélectionné') : lineObject(edit.object) ? t('Libellé de la ligne') : t('Texte de l’objet')}
          aria-describedby={edit && isMindMapNode(edit.object) ? 'mind-map-editor-keys' : stickySequence ? 'sticky-editor-keys' : listKeys ? 'list-editor-keys' : undefined}
          data-yields-pinch="" className="canevif-canvas__editor"
          placeholder={edit && isMindMapNode(edit.object) ? edit.object.mindMapParentId === null ? t('Sujet') : t('Idée') : undefined}
          enterKeyHint={field.object.type === 'frame' ? 'done' : undefined}
          data-testid={edit ? 'canvas-text-editor' : 'canvas-typing-field'} dir="auto"
          maxLength={8192}
          ref={editor}
          style={edit ? editorStyle(draftLabel(viewport.current.zoom)?.object ?? editedObject ?? edit.object, viewport.current, objectsById.current, dimensions.current, edit.value, isRichShapeEdit(edit), editTextBackground,
            editPaper?.surface) : undefined}
          value={field.value}
          readOnly={edit?.rich?.saving || richEditorBlocked || richTextReadOnly || edit?.rich?.conflicted}
          onFocus={() => { if (editing.current?.rich?.away) updateRichEdit({ away: false }); }}
          onPointerDown={() => { beforeTextInput.current = null; }}
          onMouseDown={pressPaintedText}
          onBlur={event => {
            if (editing.current && keepsEditorOpen(event.relatedTarget)) {
              if (editing.current.rich && !richComposition.current) updateRichEdit({ away: true });
              return;
            }
            stopEditing(true);
          }}
          onSelect={event => rememberTextSelection(event.currentTarget)}
          onCompositionStart={event => {
            const draft = editing.current;
            editorChanged.current = true;
            plainComposition.current = Boolean(draft && !draft.rich);
            if (!draft?.rich) return;
            clearRichComposition();
            richComposition.current = { draft, before: textSelection(event.currentTarget), saveOnEnd: false };
            beforeTextInput.current = null;
            updateRichEdit({ composing: true });
          }}
          onCompositionEnd={event => {
            if (plainComposition.current) {
              plainComposition.current = false;
              // Firefox finit la composition avant de signaler le texte écrit : la valeur se lit dans le champ, sinon l’ancienne y reviendrait.
              if (editing.current) updateEdit({ ...editing.current, value: shownText(event.currentTarget, editing.current.object) });
              return;
            }
            const composition = richComposition.current;
            if (!composition) return;
            const textarea = event.currentTarget;
            composition.timer = window.setTimeout(() => {
              if (richComposition.current === composition) finishRichComposition(textarea);
            }, 0);
          }}
          onCopy={copyEditorText}
          onCut={copyEditorText}
          onPaste={event => {
            const field = event.currentTarget, cut = field.readOnly ? 0 : cutFromPaste(field, event.clipboardData.getData('text/plain'), objectTextLimit);
            pasteEditorText(event);
            // Laissé au navigateur, le collage s’arrête à la limite du champ.
            if (cut && !event.defaultPrevented) current.current.onInteractionError?.(cutPasteNotice(cut, objectTextLimit));
          }}
          onChange={(event) => {
            const active = editing.current;
            if (!active) return;
            editorChanged.current = true;
            const value = event.currentTarget.value;
            const before = beforeTextInput.current;
            beforeTextInput.current = null;
            if (active.rich) {
              if (richComposition.current) {
                updateEdit({ ...active, value });
                requestDraw();
                return;
              }
              caretColumn.current = undefined;
              const selection = textSelection(event.currentTarget);
              const input = event.nativeEvent;
              if (current.current.richTextLists && before && input instanceof InputEvent) {
                const space = input.inputType === 'insertText' && input.data === ' ';
                const lineBreak = input.inputType === 'insertLineBreak' || input.inputType === 'insertParagraph';
                if ((space || lineBreak) && value === active.value.slice(0, before.start) + (space ? ' ' : '\n') + active.value.slice(before.end)) {
                  const list = changeBoardRichTextListWithKey(active.value, active.rich.format, before, space ? ' ' : 'Enter');
                  if (list) { applyListChange(list, space ? before.start : undefined); return; }
                }
              }
              const rebased = rebaseBoardRichTextDraft(active.value, value, active.rich.format,
                before ? { before, caret: selection.start } : undefined);
              if (!rebased.ok) {
                current.current.onInteractionError?.(t('Ce changement ne peut pas conserver la mise en forme du texte.'));
                return;
              }
              const typed = before && before.start < selection.start ? { start: before.start, end: selection.start } : undefined;
              const { typing } = active.rich;
              updateEdit({ ...active, value, rich: { ...active.rich, selection, error: undefined, typing: typed ? undefined : typing,
                format: typed ? typedFormat(value, rebased.format, typed, typing) : rebased.format } });
              requestDraw();
            } else {
              updateEdit({ ...active, value: shownText(event.currentTarget, active.object) });
            }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || richComposition.current) return;
            const active = editing.current;
            const { key, shiftKey } = event;
            if (active?.rich && movePaintedCaret(event)) return;
            const { onUndo } = current.current;
            const letter = (event.ctrlKey || event.metaKey) && !event.altKey && !event.currentTarget.readOnly ? key.toLowerCase() : undefined;
            const stepping = letter === 'z' ? shiftKey ? 'redo' : 'undo' : letter === 'y' && !shiftKey ? 'redo' : undefined;
            const undoing = !editorChanged.current && stepping === 'undo';
            if (undoing && active?.rich?.typing) {
              // Gras choisi pour la frappe à venir.
              event.preventDefault();
              updateRichEdit({ typing: undefined });
              return;
            }
            if (stepping && active && stepDraft(stepping)) {
              event.preventDefault();
              return;
            }
            if (stepping === 'undo' && active?.rich && richDraftChanged(active, active.rich)) {
              // Saisie rouverte ou commencée avant le champ : aucune étape ne reste, le texte revient tel qu’à l’ouverture.
              event.preventDefault();
              const value = active.object.text ?? '';
              applyRichInputChange({ value, format: active.rich.session.expectedFormat,
                selection: value === active.value ? textSelection(event.currentTarget) : { start: value.length, end: value.length } });
              return;
            }
            if (stepping && active && !undoing) {
              // L’historique du navigateur ne connaît pas ce que la page a écrit ici : il rendrait un texte abîmé.
              event.preventDefault();
              return;
            }
            if (onUndo && undoing) {
              event.preventDefault();
              // Annuler retire lui-même le texte à peine posé.
              leavingToUndo.current = true;
              leaveEditing();
              leavingToUndo.current = false;
              surface.current?.focus({ preventScroll: true });
              onUndo();
              return;
            }
            const mark = textTarget && (event.ctrlKey || event.metaKey) && !event.altKey && !shiftKey
              ? ({ b: 'bold', i: 'italic', u: 'underline' } as const)[key.toLowerCase()] : undefined;
            if (mark && textTarget) {
              event.preventDefault();
              if (!textTarget.disabled) textTarget.apply({ [mark]: textTarget.value(mark) !== true });
              return;
            }
            if (textTarget?.supports('highlight') && isHighlightShortcut(event)) {
              event.preventDefault();
              if (!textTarget.disabled && !event.repeat) textTarget.apply({ highlight: toggledHighlight(textTarget.value('highlight')) });
              return;
            }
            if (active?.rich && current.current.textStyleClipboard && !event.currentTarget.readOnly
                && (event.ctrlKey || event.metaKey) && event.altKey && !shiftKey && !event.getModifierState('AltGraph')) {
              const styleKey = event.code === 'KeyC' ? 'c' : event.code === 'KeyV' ? 'v' : key.toLowerCase();
              if (styleKey === 'c' || styleKey === 'v') {
                event.preventDefault();
                transferEditorTextStyle(styleKey === 'c' ? 'copy' : 'apply');
                return;
              }
            }
            if (current.current.richTextLists && active?.rich && !event.currentTarget.readOnly
                && !event.ctrlKey && !event.metaKey && !event.altKey && (key === 'Enter' || key === 'Tab' || key === ' ' || key === 'Backspace')) {
              const selection = textSelection(event.currentTarget);
              const result = changeBoardRichTextListWithKey(active.value, active.rich.format, selection, key, shiftKey);
              if (applyListChange(result, key === ' ' ? selection.start : undefined)) { event.preventDefault(); return; }
              if (result && key !== 'Tab') { event.preventDefault(); return; }
              // Retrait impossible : ni départ vers la barre, ni note suivante. Un nœud garde Tab pour son enfant.
              if (key === 'Tab' && !shiftKey && (result || (!(isMindMapNode(field.object) && current.current.onMindMapBranch)
                  && touchesBoardRichTextList(active.value, active.rich.format, selection)))) { event.preventDefault(); return; }
            }
            if (key === 'Tab' && !shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
              if (stickyContinuation.current) { event.preventDefault(); return; }
              if (stickySequence && !event.currentTarget.readOnly && active?.value.trim()) {
                event.preventDefault();
                if (!event.repeat) void saveAndContinueSticky();
                return;
              }
              if (!props.appendSticky && props.appendStickyOffline && !event.currentTarget.readOnly && active?.object.type === 'sticky' && active.value.trim()
                && props.selectedIds.length === 1 && props.selectedIds[0] === active.object.id) {
                event.preventDefault();
                if (!event.repeat && !event.nativeEvent.isComposing) continueStickyOffline();
                return;
              }
            }
            if (editing.current?.rich) {
              const edits = event.key.length === 1 || ['Backspace', 'Delete', 'Enter'].includes(event.key);
              beforeTextInput.current = edits && !event.ctrlKey && !event.metaKey ? textSelection(event.currentTarget) : null;
            }
            if (isMindMapNode(field.object) && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
              && (event.key === 'Tab' || event.key === 'Enter') && current.current.onMindMapBranch) {
              event.preventDefault();
              const relation = event.key === 'Tab' || field.object.mindMapParentId === null ? 'child' : 'sibling';
              const addBranch = () => {
                // Parti ailleurs pendant l’enregistrement : la branche ne prend ni le curseur ni la sélection.
                if (document.activeElement !== editor.current && !typing.follows()) return;
                const created = current.current.canEdit && hasEditableTextTarget(field.object)
                  && current.current.onMindMapBranch?.(field.object.id, relation);
                if (!created) surface.current?.focus({ preventScroll: true });
              };
              if (active?.rich) stopEditing(true, { explicit: true, afterSave: addBranch });
              else { stopEditing(true); addBranch(); }
              return;
            }
            if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey || field.object.type === 'frame'
              || (lineObject(field.object) && !event.shiftKey)))) {
              event.preventDefault();
              leaveEditing();
              surface.current?.focus({ preventScroll: true });
            }
          }}
        />
        {edit?.rich && <div ref={caretLayer} className="canevif-canvas__caret-layer" aria-hidden="true" hidden/>}
        {edit?.rich && !barEditsText && !barArriving && <div ref={richToolbar} className="canevif-canvas__rich-toolbar" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          onBlur={event => {
            if (keepsEditorOpen(event.relatedTarget)) return;
            stopEditing(true);
          }}
          onKeyDown={event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            leaveEditing();
            surface.current?.focus({ preventScroll: true });
          }}>
          <BoardRichTextToolbar selection={edit.rich.selection} text={edit.value} format={edit.rich.format}
            disabled={edit.rich.saving || edit.rich.composing || (richEditorBlocked && !edit.rich.conflicted)}
            styleDisabled={edit.rich.conflicted} finishLabel={edit.rich.conflicted ? t('Fermer le brouillon') : undefined}
            style={{ left: 0, top: 0, pointerEvents: 'auto' }}
            baseMarks={baseMarks}
            textInk={textInk}
            styleClipboard={props.textStyleClipboard && !richTextReadOnly ? { hasStyle: props.textStyleClipboard.hasStyle,
              copy: () => transferEditorTextStyle('copy'), apply: () => transferEditorTextStyle('apply') } : undefined}
            listEnabled={props.richTextLists}
            onListChange={toggleTextList}
            onLinkChange={props.richTextLinks ? changeTextLink : undefined}
            onChange={format => updateRichEdit({ format, error: undefined })}
            onContinue={stickySequence ? () => { void saveAndContinueSticky(); } : undefined}
            continueDisabled={!edit.value.trim()}
            onFinish={() => stopEditing(true, { explicit: true })}/>
          {edit.rich.error && <span className="sr-only" role="status">{edit.rich.error}</span>}
        </div>}
      </>}
    </div>
  );
}
