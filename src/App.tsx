import { Fragment, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Accessibility, ListFilter, Replace, Shapes } from 'lucide-react';
import { PictogramColors } from './PictogramPalette';
import { connectorStepAnchor, connectorStepReason } from '../server/connector-step-layout.mjs';
import { normalizeTableFieldArchive, normalizeTableFieldState, portableTableFields,
  type PortableTableFieldArchive, type TableFieldState } from '../server/table-field-data.mjs';
import ImageAltEditor from './ImageAltEditor';
import type { AttachmentPageAttempts } from './AttachmentPdfPages';
import type { BoardPdfDrop } from './BoardAttachments';
import type { EditablePowerPointTextFormat } from './board-pptx-editable-scene';
import type { BoardSpaceMoveOptions, BoardSpaceMovePreview, BoardSpaceMoveResult } from './BoardSpaceMove';
import { timelineMilestoneLimit, type TimelineMilestone, type TimelineMilestoneAccess, type TimelineMilestoneState } from './timeline-milestone';
import AccountSessions from './AccountSessions';
import BoardReadGrants from './BoardReadGrants';
import ArchiveLibrary from './ArchiveLibrary';
import { OwnerAccessRequests, RequestBoardAccess } from './AccessRequests';
import BoardOwnership from './BoardOwnership';
import BoardContextMenu, { type BoardContextAction } from './BoardContextMenu';
import BoardOptionsMenu from './BoardOptionsMenu';
import BoardReactions, { reactionChoices, ReactionsPicker } from './BoardReactions';
import StickyNoteReactions from './StickyNoteReactions';
import { useStickyReactionCounts } from './use-sticky-reaction-counts';
import { SyncedCopyForm, supportsSyncedCopy, syncedCopyClipboardText, syncedCopyLinkFromClipboard, useSyncedBoardCopies, type SyncedCopyAttempt } from './BoardSyncedCopies';
import type { BoardClassificationView, BoardDiscoveryResult, ClassificationChange, ScheduledBoardDiscovery } from './BoardClassificationDialog';
import type { CoverDraft } from './BoardCoverDialog';
import type { BreakoutAction, BreakoutSession } from './BreakoutFrames';
import type { DiagramBatchSubmission } from './DiagramBatchImport';
import DiagramFrameViewer, { type DiagramMoveControls } from './DiagramFrameViewer';
import { diagramMoveOffsets, isMovableDiagramShape, projectDiagramFrame, type DiagramFrameProjection } from './diagram-frame';
import BrushSettings from './BrushSettings';
import SelectionColorSwatches, { boardColorSwatches as swatches } from './SelectionColorSwatches';
import CommentMentionField, { type CommentMention } from './CommentMentionField';
import type { CommentFollowPreferences } from './CommentNotificationPreferences';
import CommentRevisionActions from './CommentRevisionActions';
import MemberVisitorNoteComments from './MemberVisitorNoteComments';
import FacilitatorLock, { EditorOrdinaryUnlock, type EditorUnlockTransport, type FacilitatorLockTransport } from './FacilitatorLock';
import { CursorChatComposer, CursorChatLayer, useCursorChat, type CursorChatLayerHandle } from './CursorChat';
import { forgetIdentityInvitation, forgetIdentityVerification, IdentityLinkForm, IdentitySignIn, IdentityVerificationForm,
  rememberIdentityInvitation, takeIdentityInvitation, takeIdentityVerification } from './IdentityConnection';
import { identityInvitationForReturn, invitationDestination, isIdentityInvitation, isOrganizationSsoClosure, isOrganizationSsoDenial,
  isVerificationBoardId, sameInvitation, verifiedBoardDestination, type IdentityInvitation, type IdentityInvitationIntent } from './identity-verification-intent';
import InboxAssignmentPreferences from './InboxAssignmentPreferences';
import Kanban, { CardAssigneePicker, CardFieldsEditor, type CardUpdate } from './Kanban';
import LibrarySearch, { type SearchResult } from './LibrarySearch';
import LinkedCopyNavigation from './LinkedCopyNavigation';
import type { NoteClusterInput, NoteClusterPreview, NoteColorClusterInput, NoteColorClusterPreview, NoteTagClusterInput,
  NoteTagClusterPreview, NoteAuthorClusterInput, NoteAuthorClusterPreview, NoteKeywordClusterInput, NoteKeywordClusterPreview } from './NoteClusterDialog';
import ObjectDestination, { ObjectDestinationLink } from './ObjectDestination';
import { normalizeObjectLink } from '../server/object-link.mjs';
import PrototypeLinkControl, { prototypeLinkDefinition, type PrototypeLinkDefinition, type PrototypeLinkSource } from './PrototypeLinkControl';
import Presentation from './Presentation';
import PresenterNotes, { type PresenterNoteDrafts } from './PresenterNotes';
import type { RoomChatDraft } from './RoomChatPanel';
import type { DocumentSuggestionTransport } from './DocumentSuggestions';
import type { DocumentMergeAnchor } from './BoardDocumentEditor';
import type { FrameStageDrafts } from './FrameStage';
import StickyTags from './StickyTags';
import type { StickyBatchSubmission } from './StickyBatch';
import TableEditor, { type TableEditorExpansion, type TableFieldChange, type TableTimelineResizeAnchor } from './TableEditor';
import type { TableEditorRichCells, TableRichCellCommand, TableRichCellIdentity } from './TableRichCellEditor';
import type { TableViewContext } from './table-saved-view-storage';
import type { SharedTableViewAccess, SharedTableViewState } from './TableSharedView';
import SyncedTableReader from './SyncedTableReader';
import WireframePicker from './WireframePicker';
import { wireframeObjects, type WireframeKind } from './wireframe-components';
import WorkshopLiveTimer, { workshopLiveDeadline, type WorkshopLiveDeadline } from './WorkshopLiveTimer';
import type { SpaceSelection } from './WorkspaceLibrary';
import { downloadFile, encodeImageCrop, imageFromFile, isLocalImageType, localImageDropBatchLimit, localImageFileLimit, placeImageDropBatch } from './board-files';
import { ImageCropDialog, type ImageCropRect } from './ImageCropDialog';
import { isImageCropRect } from './image-crop-geometry';
import { observePictogramCommit, type PictogramSeries } from './pictogram-history';
import { connectorAttachmentAnchor, connectorAttachmentEligible, connectorAttachmentPatch, connectorAttachmentShape } from '../server/connector-attachments.mjs';
import { downloadLibraryNativeArchives, libraryArchiveSelectionLimit } from './library-native-archives';
import { boardSelectionMermaid } from './board-mermaid-export';
import { boardMindmapSelectionMermaid } from './board-mindmap-mermaid-export';
import { forgetParticipationIntent, participationBoard, participationLink, rememberParticipationIntent, takeParticipationIntent } from './activity-participation';
import { forgetReplayIntent, rememberReplayIntent, replayFromUrl, replayLink, takeReplayIntent } from './version-replay-link';
import type { ActivityResultAttemptCache } from './ActivityResultActions';
import { matchesObjectText, replaceObjectText, searchableObjectTypes, stickySearchColor, textSearchPattern, type TextSearchType } from './board-find';
import { noteEditorName, useNoteLastEditors, type NoteEditor, type NoteEditorSnapshot } from './use-note-last-editors';
import { placeExternalBoardPaste, prepareExternalBoardPaste, type ExternalBoardPaste } from './external-board-paste';
import { boardBackgrounds, defaultBoardBackground, isBoardBackground, type BoardBackground } from './board-background';
import { isBoardCanvasBoundsState, type BoardCanvasBounds, type BoardCanvasBoundsState } from '../server/board-canvas-bounds.mjs';
import { boardCanvasRectangle, canvasBoundsContainPoint, canvasBoundsContainTarget } from './canvas-bounds';
import { isLabelRotationType, isShapeRotationTarget, rotatedShapeBounds, shapeRotationDegrees, type RotatableObject } from '../server/shape-rotation.mjs';
import { isTextBackgroundColor, isTextBackgroundTarget } from '../server/text-background.mjs';
import { imageSizeBatchType, imageSizeWithinCanvas, isImageSizeTarget, proportionalImageSize, type ImageSizeGuard } from '../server/image-sizing.mjs';
import { hasWorkshopMixedTypes, isWorkshopCopySource, isWorkshopMixedCopySource, isWorkshopShapeTool, isWorkshopToolsState,
  workshopShapeBatchLimit, type WorkshopShapeBatchInput, type WorkshopShapePaste,
  type WorkshopShapeBatchReceipt, type WorkshopShapeCopyInput, type WorkshopShapeCopyReceipt, type WorkshopToolsSelection,
  type WorkshopToolsState } from '../server/workshop-tools.mjs';
import { isConversionShapeType, isConvertibleBoardObject, isShapeConversionSource, type BoardObjectConversionInput, type BoardObjectConversionReceipt,
  type ConversionObject } from '../server/board-object-conversion.mjs';
import { isDragCopySource, noteDragBatchType } from '../server/note-drag.mjs';
import { boardStylePatch, copyBoardObjectStyle, type BoardObjectStyle } from './board-style-clipboard';
import type { BoardRichTextStyleSample } from './board-rich-text-selection';
import { chartSearchText, readBoardChart } from './board-chart-view';
import { boardDocumentPreview } from './board-document-preview';
import type { BoardClassification, ClassificationLabel } from './board-classification';
import type { BoardCoverRegion } from './board-cover-region';
import { bpmnGeometry, bpmnShapeKinds, bpmnShapeLabels, isBpmnShape, type BpmnShapeKind } from './bpmn-shape';
import { buildBreakoutFrameCopies } from './breakout-frame-copies';
import { boardStatusLabels, boardStatuses, isBoardStatus } from './board-status';
import { organizeLibraryBoards, type BoardLibraryOwnership, type BoardLibrarySort } from './board-library-results';
import { readBrushPresets, saveBrushPresets, type BrushPreset, type BrushTool } from './brush-settings';
import { createCardDependency, isCardDependency, type DependencyChange } from './card-dependencies';
import { cardDates, defaultCardFields, hasCardDates, isCard, stripCardAssignee, type CardDates, type CardStatus, type CardTableEdit } from './card-fields';
import { cardMirrorSource, isCardMirror, isPlanningCard, mirroredCardFields, resolveCardMirror } from './card-mirrors';
import { BoardOutbox, clearBoardDrafts, forgetDraftKey, usesRowFormula, usesRowRelations, type DraftEntry } from './board-outbox';
import { BoardLocalDataKeyError, requestBoardLocalDataKey, type ProtectedBoardLocalDataKey } from './board-local-data-key';
import { layerSteps, type LayerStep, type LayerStepGuard } from './layer-step';
import { arrange, arrangementUnitCount, isPackingArrangement, selectionWithGroups, type Arrangement, type PackingArrangement } from './arrange';
import { clipboardSelectionCenter, containsStickySketch, copyClipboardScene, copyObjects, detachExternalLinks, matchesClipboardScene, readClipboardScene, writeClipboardScene, type ClipboardScene } from './clipboard';
import { connectionLabelFontSize, connectionLanePair, connectionLineBounds, connectionStyle, isConnectionLine } from './connection-line';
import { readGridPreferences, saveGridPreferences, visibleGridSpacing, type GridPreferences } from './grid-settings';
import { readCanvasWheelMode, saveCanvasWheelMode } from './canvas-navigation-settings';
import { readStickySize, saveStickySize } from './sticky-size-preference';
import { colorInput, objectBodyFill } from './canvas-object-style';
import { frameContentSelection, frameLayoutGuard, frameMoveSelection, frameParentCandidates, frameTranslation } from './frame-layout';
import { canOrganizeGridNote, gridAreaPlan, gridAreaVisual, isGridArea, staticGridArea,
  type GridAreaEdit, type GridAreaNoteChange, type GridAreaPlan, type GridAreaPreview, type GridAreaReceipt } from './grid-area';
import { gridAreaLimit, layoutGridArea } from '../server/grid-area-layout.mjs';
import { orderGridCutObjects } from '../server/board-grid-cut-order.mjs';
import { clearLaserTrails, updateLaserTrails, type LaserOverlay } from './laser-trail';
import { connectedShapeBatchType, connectedShapePair, isConnectedShapeSource,
  type ConnectedShapeDirection, type ConnectedShapeGuard } from '../server/connected-shape.mjs';
import { createMindMapBranch, createMindMapRoot, isMindMapNode, mindMapAncestors, mindMapDescendantCount, projectMindMapView, type MindMapNode, type MindMapRelation } from './mind-map';
import { orderedPresentationFrames, projectPresentationFrames, type PresentationSequence } from './presentation-sequence';
import PresentationOutline, { type PresentationOutlineState } from './PresentationOutline';
import type { OutlineInstructionRecord, OutlineInstructionTarget } from './OutlineInstruction';
import type { OutlineTitleProof } from './OutlineTitleEditor';
import { shapeVertices } from './shape-geometry';
import { stickyTagKey, stickyTagLength } from './sticky-tags';
import { maximumSummaryNotes } from './note-summary';
import { parseTableText, tableFromCsv, tableFromNotes } from './table';
import { atomicLifecycleMessageLimit, atomicUpdateMessageLimit, detachVideoAttachment } from '../server/validation.mjs';
import { facilitatorLockV1, facilitatorLockV2, isFacilitatorLockTarget } from '../server/facilitator-lock-contract.mjs';
import { stickyLockBatchLimit, type StickyLockBatchInput, type StickyLockBatchReceipt, type StickyLockTarget } from '../server/sticky-lock-batch.mjs';
import type { StickyUnlockAllInput, StickyUnlockAllPreview, StickyUnlockAllReceipt } from '../server/sticky-unlock-all.mjs';
import { canBePrototypeHotspot, detachUnavailablePrototypeBranch } from '../server/prototype-targets.mjs';
import { maximumClusterNotes } from '../server/note-cluster-layout.mjs';
import type { BoardCallAction, BoardCallEvent, BoardCallStatus, BoardObject, BoardOperation, BoardReaction, BoardStatus, BoardSummary, BoardVersion, BoardView, CameraCommand, CanvasContextRequest, Comment, CursorOverlay, InboxNotification, InboxPage, LineArrow, LinePattern, LineRoute, Member, Point, Presence, PrototypeCanvasLink, ReactionKind, Role, ScenePositionChanges, ServerMessage, ShapeKind, SharedPresentation, SharedPresentationOffer, Snapshot, StickyTypographyField, Tool, User } from './model';
import { applyBoardObjectPatch } from './model';
import type { BoardRichCellOperation, BoardRichTextLabelType, BoardRichTextOperation, CanvasCreationShortcut, CanvasPlacementKind, CanvasProps, CanvasTextLinkRange, FrameDropGuard,
  TableIndependentCopyCommand, TableIndependentCopyReceipt } from './model';
import { richTextShapeLabelTypes, type BoardCellTextFormat, type BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { boardRichTextLinks } from './board-rich-text-links';
import { nativeRichTextImportScene, normalizeNativeRichTextFormats, normalizeNativeTableTextFormats } from '../server/board-native-rich-text.mjs';
import { StickyAppearance } from './StickyAppearance';
import { gridNoteAppearance, needsGridNoteAppearance } from '../server/grid-area-command.mjs';
import type { StickyAppearancePatch } from './sticky-appearance';
import { StickySketchEditor } from './StickySketchEditor';
import type { StickySketch } from '../server/sticky-sketch.mjs';
import { FrameAppearance } from './FrameAppearance';
import { frameAppearance, frameAppearanceProperties, type FrameAppearance as FrameStyle } from '../server/frame-appearance.mjs';
import { normalizeNativeGridAreas } from '../server/board-native-grid-areas.mjs';

type PrototypeLinkSession = PrototypeCanvasLink & { connection: WebSocket; draftScope: string; role: Role };
type BoardContext = CanvasContextRequest & {
  invalidated?: boolean; shapeTargetSource?: 'text' | 'sticky'; exportImages?: true; arrangement?: 'packing' | 'align' | 'image-size'; textAlignment?: readonly string[];
} & ({ anchor?: undefined }
  | { anchor: HTMLButtonElement; selectedIds: readonly string[]; scope?: string; frameId?: string });
type ExternalPasteDraft = { plan: ExternalBoardPaste; point: Point; anchor: Point; session: symbol; scope: string; frame?: BoardObject };
type CanvasModule = typeof import('./Canvas');
function isPlacementControl(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('.pictogram-palette, .text-palette, .sticky-palette'));
}

const canvasPlacementShortcuts = new Map<string, CanvasPlacementKind>([
  ['KeyH', 'heading'], ['KeyT', 'paragraph'], ['KeyR', 'rect'], ['KeyO', 'ellipse'],
]);
type BoardOpening = Omit<Snapshot, 'members'> & { members?: Member[] };
const boardOpeningQuery = '?metadata=1&members=0';
const emptyMembers: Member[] = [];
type DiagramSession = { frameId: string; connection: WebSocket; role: Role; draftScope?: string; view: BoardView };
const loadTimeline = () => import('./BoardTimeline');
const loadRoomChat = () => import('./RoomChatPanel');
const loadBoardAppearance = () => import('./BoardAppearance');
const loadBoardCover = () => import('./BoardCoverDialog');
const loadLiveBoardEmbed = () => import('./VersionEmbedControls');
const loadExcelGridImport = () => import('./ExcelGridImport');
const loadWordDocumentImport = () => import('./WordDocumentImport');
const loadVersionPreview = () => import('./VersionPreview');
const loadBoardClassificationDialog = () => import('./BoardClassificationDialog');
const loadBoardSpaceMove = () => import('./BoardSpaceMove');
const loadBoardAccessibility = () => import('./BoardAccessibility');
const loadStickyBatch = () => import('./StickyBatch');
const loadNoteCluster = () => import('./NoteClusterDialog');
const loadNoteSummary = () => import('./NoteSummaryDialog');
const loadWorkspaceLibrary = () => import('./WorkspaceLibrary');
const loadCardTable = () => import('./BoardCardTable');
const loadFrameStage = () => import('./FrameStage');
const loadVisitorLinkControls = () => import('./VisitorLinkControls');
const loadBoardGroupGrants = () => import('./BoardGroupGrants');
const loadBoardWorkshop = () => import('./BoardWorkshop');
const loadBreakoutFrames = () => import('./BreakoutFrames');
const loadActivityParticipation = () => import('./ActivityParticipation');
const loadCodeBlockEditor = () => import('./CodeBlockEditor');
const loadBoardDocument = () => import('./BoardDocumentEditor');
const loadBoardChart = () => import('./BoardChartPanel');
const loadCommentPreferences = () => import('./CommentNotificationPreferences');
const loadBoardCall = () => import('./BoardCallPanel');
const loadBoardRecording = () => import('./BoardRecordingPanel');
const loadBoardAttachments = () => import('./BoardAttachments');
const loadPrototypePlayer = () => import('./PrototypePlayer');
const loadPresentationSequenceEditor = () => import('./PresentationSequenceEditor');
const loadMermaidImport = () => import('./MermaidImport');
const loadDrawioPageInsert = () => import('./DrawioPageInsert');
const loadOrgChartImport = () => import('./OrgChartImport');
const loadOfficeBoardImport = () => import('./OfficeBoardImport');
const loadPdfBoardImport = () => import('./PdfBoardImport');
const loadDiagramBatchImport = () => import('./DiagramBatchImport');

function useBoardModule<T>(open: boolean, load: () => Promise<T>) {
  const [module, setModule] = useState<T>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open || module) return;
    let closed = false;
    setFailed(false);
    void load().then(loaded => { if (!closed) setModule(loaded); })
      .catch(() => { if (!closed) setFailed(true); });
    return () => { closed = true; };
  }, [load, module, open]);
  return [module, failed] as const;
}

type IconName = 'boards' | 'chevron' | 'chevrons' | 'plus' | 'minus' | 'close' | 'undo' | 'redo' | 'share' | 'more' | 'select' | 'hand' | 'note' | 'text' | 'alignText' | 'rectangle' | 'ellipse' | 'connector' | 'pen' | 'comment' | 'discussion' | 'frame' | 'layers' | 'settings' | 'history' | 'search' | 'expand' | 'keyboard' | 'arrow' | 'link' | 'logout' | 'check' | 'trash' | 'download' | 'upload' | 'copy' | 'edit' | 'people' | 'spark' | 'panel' | 'play' | 'star' | 'map' | 'bell' | 'marker' | 'eraser' | 'laser' | 'code' | 'document' | 'chart' | 'video' | 'ruler' | 'move' | 'lock' | 'unlock' | 'tag';

const iconPaths: Record<IconName, ReactNode> = {
  tag: <><path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="7.5" cy="7.5" r="1"/></>,
  move: <path d="M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/>,
  alignText: <path d="M4 5h16M4 10h10M4 15h16M4 20h10"/>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/></>,
  unlock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2m-3.5 9v2"/></>,
  code: <path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-13-4 16"/>,
  document: <path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h4"/>,
  chart: <path d="M4 4v16h16M8 16v-4m5 4V8m5 8V5"/>,
  video: <><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 5-3v10l-5-3"/></>,
  boards: <><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/></>,
  chevron: <path d="m9 18 6-6-6-6"/>, chevrons: <path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>,
  plus: <path d="M12 5v14M5 12h14"/>, minus: <path d="M5 12h14"/>, close: <path d="m6 6 12 12M18 6 6 18"/>,
  ruler: <><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7v4m4-4v3m4-3v4m3-4v3"/></>,
  undo: <path d="m9 15-5-5 5-5M4 10h9a6 6 0 0 1 6 6v2"/>, redo: <path d="m15 15 5-5-5-5m5 5h-9a6 6 0 0 0-6 6v2"/>,
  share: <><path d="M12 15V3m-4 4 4-4 4 4M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  select: <path d="m5 4 15 8-7 2-3 7-5-17Z"/>, hand: <path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7l-3-4.1a1.5 1.5 0 0 1 2.5-1.7l1.5 1.5"/>,
  note: <path d="M19 13V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h7l6-6Zm-6 6v-5a1 1 0 0 1 1-1h5M8 9h7m-7 4h2"/>,
  text: <path d="M5 7V4h14v3M12 4v16m-4 0h8"/>, rectangle: <rect x="4" y="5" width="16" height="14" rx="2"/>, ellipse: <ellipse cx="12" cy="12" rx="8" ry="7"/>, connector: <path d="M4 19h6a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3h4m-4-4 4 4-4 4"/>,
  pen: <path d="m4 20 4.5-1L20 7.5 16.5 4 5 15.5 4 20ZM14.5 6l3.5 3.5M5 15.5 8.5 19"/>,
  marker: <path d="m15.4 3.8 4.8 4.8-8.1 8.1-4.8-4.8 8.1-8.1ZM7.3 11.9l-1.4 4.3 2 2 4.2-1.5M5.9 16.2l-2 2v1.9h4.1M13.1 6.1l4.8 4.8"/>,
  eraser: <path d="M11 19H7.5a2 2 0 0 1-1.4-.6L3.6 16a2 2 0 0 1 0-2.8l9-9a2 2 0 0 1 2.8 0L20 8.8a2 2 0 0 1 0 2.8L12.6 19M7.5 9.3l8 8M11 19h10"/>,
  laser: <><path d="m4 20 3.4-3.4m1.8-1.8L12 12m3-3 1.1-1.1"/><circle cx="18.5" cy="5.5" r="2.5"/></>,
  comment: <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3A7.5 7.5 0 1 1 20 11.5ZM9 10h7m-7 4h5"/>,
  discussion: <path d="M15 4H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h1v3l4-3h5a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Zm5 5h1v9a1 1 0 0 1-1 1h-1v2l-3-2h-5M7 9h6"/>,
  frame: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 13h8m-8-3h8"/>, layers: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/></>,
  settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="currentColor" stroke="none"/><circle cx="15" cy="17" r="2.5" fill="currentColor" stroke="none"/></>,
  history: <><path d="M4 12a8 8 0 1 0 2.4-5.7L3 10m0-5v5h5m4-2v5l3 2"/></>, search: <><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/></>,
  expand: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>,
  keyboard: <><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h1m3 0h1m3 0h1M7 14h10"/></>, arrow: <path d="M3 12h17m-6-6 6 6-6 6"/>,
  link: <path d="m10 14 4-4m-6 6-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m2 6a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/>,
  logout: <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4m4-3 5-5-5-5m5 5H9"/>,
  check: <path d="m5 12 4 4L19 6"/>, trash: <path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13m-8 4v5m4-5v5"/>,
  download: <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>, copy: <><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 7V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/></>,
  edit: <path d="m5 19 4-1L20 7l-3-3L6 15l-1 4Zm10-13 3 3"/>, people: <><circle cx="9" cy="8" r="3"/><path d="M3 19v-2a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v2m1-14a3 3 0 0 1 0 6m2 3a3 3 0 0 1 3 3v2"/></>,
  spark: <path d="M12 2c0 5.5 4.5 10 10 10-5.5 0-10 4.5-10 10 0-5.5-4.5-10-10-10 5.5 0 10-4.5 10-10Z"/>,
  panel: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/></>,
  star: <path d="m12 3 2.8 5.7 6.3.9-4.5 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3L2.9 9.6l6.3-.9L12 3Z"/>,
  map: <><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="7" y="8.5" width="8" height="6" rx=".8"/><path d="M17.5 15.5h.5"/></>,
  bell: <path d="M9 19a3 3 0 0 0 6 0M5 16h14l-1.4-2.4v-3.4a5.6 5.6 0 0 0-11.2 0v3.4L5 16Z"/>,
  upload: <path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>, play: <path d="m8 5 11 7-11 7V5Z"/>,
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]}</svg>;
}

function Mark({ large = false }: { large?: boolean }) {
  return <span className={`brand-mark${large ? ' brand-mark-large' : ''}`} aria-hidden="true">
    <svg viewBox="0 0 36 36" fill="none"><path d="M8 13.5 17.8 8 28 13.5 17.8 19 8 13.5Z" fill="currentColor"/><path d="m8 18 9.8 5.5L28 18m-20 4.5 9.8 5.5L28 22.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"/></svg>
  </span>;
}

function IconButton({ icon, label, onClick, active, disabled, className = '' }: { icon: IconName; label: string; onClick?: (event: MouseEvent<HTMLButtonElement>) => void; active?: boolean; disabled?: boolean; className?: string }) {
  return <button type="button" className={`icon-button ${active ? 'is-active' : ''} ${className}`} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}><Icon name={icon}/></button>;
}

function Avatar({ name, color, small = false }: { name: string; color?: string; small?: boolean }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toLocaleUpperCase()).join('') || '?';
  return <span className={`avatar${small ? ' avatar-small' : ''}`} style={color ? { '--avatar-color': color } as CSSProperties : undefined} title={name} aria-label={name}>{initials}</span>;
}

function Dialog({ title, icon, onClose, dismissible = true, restoreFocus, initialFocus, wide = false, children }: { title: string; icon?: IconName; onClose: () => void; dismissible?: boolean; restoreFocus?: HTMLElement | null; initialFocus?: RefObject<HTMLElement | null>; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    initialFocus?.current?.focus({ preventScroll: true });
    return () => {
      if (dialog?.open) dialog.close();
      if (restoreFocus?.isConnected) restoreFocus.focus({ preventScroll: true });
    };
  }, [initialFocus, restoreFocus]);
  return <dialog className={`dialog${wide ? ' dialog-wide' : ''}`} ref={ref} aria-labelledby="active-dialog-title" onCancel={event => { event.preventDefault(); if (dismissible) onClose(); }} onClick={event => { if (dismissible && event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-content">
      <div className="dialog-heading"><div>{icon && <span className="dialog-icon"><Icon name={icon}/></span>}<h2 id="active-dialog-title">{title}</h2></div><IconButton icon="close" label="Fermer" disabled={!dismissible} onClick={onClose}/></div>
      {children}
    </div>
  </dialog>;
}

class ApiRequestError extends Error {
  constructor(readonly status: number, message: string, readonly details?: unknown) { super(message); }
}

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal,
  headers?: Record<string, string>, inspectHeaders?: (headers: Headers) => void): Promise<T> {
  const response = await fetch(`/api${path}`, { method, signal, credentials: 'same-origin', headers,
    ...(body === undefined ? {} : { headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const messages: Record<number, string> = { 400: 'Vérifiez les informations saisies.', 401: 'Adresse e-mail ou mot de passe incorrect.', 403: 'Vous n’avez pas accès à cette action.', 404: 'Cet élément est introuvable.', 409: 'Cet élément existe déjà.', 429: 'Trop de tentatives. Réessayez dans un instant.' };
    const serverMessage = typeof data?.message === 'string' ? data.message : '';
    throw new ApiRequestError(response.status, (response.status < 500 ? serverMessage : '') || messages[response.status] || 'Le serveur n’a pas pu traiter la demande.', response.status < 500 ? data : undefined);
  }
  inspectHeaders?.(response.headers);
  return response.status === 204 ? undefined as T : await response.json() as T;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Une erreur est survenue.';
}

function AuthPreview() {
  return <div className="auth-preview" aria-hidden="true">
    <div className="auth-preview-top"><div><span className="preview-app-icon"><Icon name="boards" size={14}/></span> Atelier produit</div><span className="preview-online"><i/> En direct</span></div>
    <div className="preview-surface">
      <div className="preview-stage preview-stage-one"><span>01</span> À explorer</div>
      <div className="preview-stage preview-stage-two"><span>02</span> À décider</div>
      <div className="preview-stage preview-stage-three"><span>03</span> À lancer</div>
      <div className="preview-sticky preview-sticky-one">Cartographier les premiers pas d’un nouveau membre</div>
      <div className="preview-sticky preview-sticky-two">Tester la prise en main à deux</div>
      <div className="preview-sticky preview-sticky-three">Retenir un seul parcours prioritaire</div>
      <div className="preview-sticky preview-sticky-four">Préparer l’atelier de vendredi</div>
      <span className="preview-pointer"><Icon name="select" size={19}/> Camille</span>
      <div className="preview-dock"><Icon name="select" size={14}/><Icon name="hand" size={14}/><Icon name="note" size={14}/><Icon name="text" size={14}/><Icon name="rectangle" size={14}/><Icon name="comment" size={14}/></div>
    </div>
  </div>;
}

const roles: Record<Role, string> = { owner: 'Propriétaire', editor: 'Éditeur', commenter: 'Commentateur', viewer: 'Lecteur' };
const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : dateFormat.format(date);
}

type IdentityOutcome = 'linked' | 'error' | null;
type IdentityConfig = { enabled: boolean; linked: boolean };
type InvitationRecovery = { accountId: string; invitation: IdentityInvitation; reason: 'proof' | 'interrupted'; identityFailed?: boolean };
const identityError = 'La connexion avec votre organisation n’a pas pu être confirmée.';

function identityFromUrl(): IdentityOutcome {
  const state = new URLSearchParams(window.location.search).get('oidc');
  return state === 'linked' || state === 'error' ? state : null;
}

function AuthScreen({ onUser, onDemo, invitationPending, participationId, replayDestination, identityEnabled, identityFailed }: {
  onUser: (user: User) => void;
  onDemo: (user: User, boardId: string) => void;
  invitationPending: boolean;
  participationId?: string;
  replayDestination?: { boardId: string; replayId: string };
  identityEnabled: boolean;
  identityFailed: boolean;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [working, setWorking] = useState<'form' | 'demo' | null>(null);
  const [workingIdentity, setWorkingIdentity] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working || workingIdentity) return;
    const fields = new FormData(event.currentTarget);
    setWorking('form');
    setError('');
    try {
      const data = await request<{ user: User }>(`/auth/${mode}`, 'POST', {
        email: String(fields.get('email') ?? '').trim(), password: String(fields.get('password') ?? ''),
        ...(mode === 'register' && { name: String(fields.get('name') ?? '').trim() }),
      });
      onUser(data.user);
    } catch (error) { setError(errorText(error)); }
    finally { setWorking(null); }
  }

  async function enterDemo() {
    if (working || workingIdentity) return;
    setWorking('demo');
    setError('');
    let demoUser: User | null = null;
    try {
      const token = crypto.randomUUID();
      const credentials = { name: 'Démo Canevif', email: `demo-${token}@example.test`, password: `Demo-${token}!` };
      const { user } = await request<{ user: User }>('/auth/register', 'POST', credentials);
      demoUser = user;
      const { board } = await request<{ board: BoardSummary }>('/boards', 'POST', { name: 'Atelier produit' });
      onDemo(user, board.id);
    } catch (error) {
      if (demoUser) onUser(demoUser);
      else setError(errorText(error));
    }
    finally { setWorking(null); }
  }

  return <main className="auth-shell">
    <section className="auth-main" aria-labelledby="auth-title">
      <div className="auth-brand"><Mark large/><strong>Canevif</strong></div>
      <div className="auth-form-wrap">
        <h1 id="auth-title">{mode === 'login' ? 'Ouvrez votre espace' : 'Créez votre compte'}</h1>
        <p>{participationId ? 'Identifiez-vous pour participer à l’atelier.' : replayDestination ? 'Identifiez-vous pour lire le parcours partagé.' : invitationPending ? 'Identifiez-vous pour accepter l’invitation.' : mode === 'login' ? 'Retrouvez vos tableaux et votre équipe.' : 'Créez un tableau et invitez votre équipe.'}</p>
        <form className="stack-form" onSubmit={submit} key={mode}>
          {mode === 'register' && <label>Nom<input name="name" placeholder="Camille Martin" autoComplete="name" required maxLength={100}/></label>}
          <label>Adresse e-mail<input name="email" type="email" placeholder="vous@exemple.fr" autoComplete="email" required maxLength={254}/></label>
          <label>Mot de passe<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 8 : undefined} maxLength={256} required/>{mode === 'register' && <span className="field-hint">Au moins 8 caractères.</span>}</label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" disabled={!!working || workingIdentity}>{working === 'form' ? 'Connexion en cours…' : mode === 'login' ? 'Se connecter' : 'Créer mon compte'}<Icon name="arrow" size={17}/></button>
        </form>
        {mode === 'login' && identityFailed && <p className="form-error" role="alert">{identityError}</p>}
        {mode === 'login' && identityEnabled && <IdentitySignIn disabled={!!working} onBusyChange={setWorkingIdentity}
          beforeRedirect={participationId ? () => {
            forgetReplayIntent();
            return rememberParticipationIntent(participationId);
          } : replayDestination ? () => {
            forgetParticipationIntent();
            return rememberReplayIntent(replayDestination.boardId, replayDestination.replayId);
          } : undefined}/>}
        <div className="auth-switch">
          {mode === 'login' ? 'Vous découvrez Canevif ? ' : 'Déjà un compte ? '}
          <button type="button" className="text-button" onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login'); }} disabled={!!working || workingIdentity}>{mode === 'login' ? 'Créer un compte' : 'Se connecter'}</button>
        </div>
        {!invitationPending && !participationId && !replayDestination && <button id="demo-entry" type="button" className="button button-demo" onClick={() => void enterDemo()} disabled={!!working || workingIdentity}><Icon name="spark" size={16}/>{working === 'demo' ? 'Création du tableau…' : 'Essayer avec un tableau exemple'}</button>}
      </div>
    </section>
    <section className="auth-showcase" aria-label="Aperçu du tableau d’exemple"><AuthPreview/><span className="showcase-caption">Aperçu du tableau d’exemple</span></section>
  </main>;
}

function boardFromUrl() { return new URLSearchParams(window.location.search).get('board'); }
function invitationFromUrl(): IdentityInvitation | null {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const board = fragment.get('invite');
  if (board !== null) return { kind: 'board' as const, token: board };
  const organization = fragment.get('organization-invite');
  return organization !== null ? { kind: 'organization' as const, token: organization } : null;
}
function objectFromUrl() {
  const id = new URLSearchParams(window.location.hash.slice(1)).get('object');
  return id ? { id } : null;
}
function prototypeFromUrl() {
  const id = new URLSearchParams(window.location.hash.slice(1)).get('prototype');
  return id && /^[a-z0-9][a-z0-9_.:-]{0,127}$/iu.test(id) ? id : null;
}
function commentFromUrl() {
  const id = new URLSearchParams(window.location.hash.slice(1)).get('comment');
  return id ? { id } : null;
}

type CommentLink = ReturnType<typeof commentFromUrl>;
type ObjectLink = ReturnType<typeof objectFromUrl>;

interface InboxControls {
  accountId: string;
  unread: number;
  revision: number;
  refresh: () => void;
  setUnread: (count: number) => void;
  open: (item: InboxNotification) => boolean;
}

function boardLink(boardId: string) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('board', boardId);
  return url;
}

function consumeInvitationUrl(boardId?: string) {
  const url = new URL(window.location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  fragment.delete('invite');
  fragment.delete('organization-invite');
  fragment.delete('object');
  fragment.delete('comment');
  fragment.delete('prototype');
  url.hash = fragment.toString();
  if (boardId) url.searchParams.set('board', boardId);
  else url.searchParams.delete('board');
  window.history.replaceState(null, '', url);
}

function writeBoardUrl(id: string | null, commentId?: string, objectId?: string) {
  const url = new URL(window.location.href);
  url.searchParams.delete('atelier');
  url.searchParams.delete('oidc');
  if (id) url.searchParams.set('board', id);
  else url.searchParams.delete('board');
  const anchor = new URLSearchParams();
  if (id && commentId) anchor.set('comment', commentId);
  else if (id && objectId) anchor.set('object', objectId);
  url.hash = anchor.toString();
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [identityConfig, setIdentityConfig] = useState<{ userId: string | undefined; config: IdentityConfig } | null>(null);
  const [identityOutcome, setIdentityOutcome] = useState(identityFromUrl);
  const [identityVerification, setIdentityVerification] = useState<{ accountId: string; verified: boolean; boardId?: string }>();
  const [boardVerification, setBoardVerification] = useState<{ accountId: string; boardId: string }>();
  const [participation, setParticipation] = useState(() => participationBoard());
  const inParticipation = participation !== undefined;
  const [boardId, setBoardId] = useState(() => inParticipation ? null : boardFromUrl());
  const [invitationToken, setInvitationToken] = useState(() => inParticipation ? null : invitationFromUrl());
  const [pendingInvitation, setPendingInvitation] = useState<InvitationRecovery>();
  const [linkedObject, setLinkedObject] = useState(objectFromUrl);
  const [linkedPrototypeId, setLinkedPrototypeId] = useState(prototypeFromUrl);
  const [linkedReplayId, setLinkedReplayId] = useState(() => replayFromUrl());
  const [linkedComment, setLinkedComment] = useState(commentFromUrl);
  const [invitationError, setInvitationError] = useState('');
  const [invitedOrganization, setInvitedOrganization] = useState<string | null>(null);
  const [demoBoardId, setDemoBoardId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<BoardOpening | null>(null);
  const [canvasModule, setCanvasModule] = useState<CanvasModule>();
  const [boardError, setBoardError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutPending = useRef(false);
  const [unread, setUnread] = useState(0);
  const [inboxRevision, setInboxRevision] = useState(0);
  const [participationModule, participationLoadError] = useBoardModule(typeof participation === 'string' && !!user, loadActivityParticipation);
  const refreshInbox = useCallback(() => setInboxRevision(value => value + 1), []);
  const initialUrl = useRef(window.location.href);
  const activeUrl = useRef(window.location.href);
  const verificationReturnConsumed = useRef(false);
  const boardLeaveGuard = useRef<(() => boolean) | undefined>(undefined);
  const currentBoardIdentity = useRef({ accountId: user?.id, boardId, loggingOut });
  currentBoardIdentity.current = { accountId: user?.id, boardId, loggingOut };
  const verificationBlocked = Boolean(boardVerification && boardVerification.accountId === user?.id && boardVerification.boardId === boardId);
  const invitationRecovery = pendingInvitation?.accountId === user?.id && sameInvitation(pendingInvitation?.invitation, invitationToken)
    ? pendingInvitation : undefined;

  const requireBoardVerification = useCallback((boardId: string, accountId: string) => {
    const current = currentBoardIdentity.current;
    if (current.accountId !== accountId || current.boardId !== boardId || boardFromUrl() !== boardId || current.loggingOut) return;
    setSnapshot(null);
    setBoardError(null);
    setBoardVerification({ accountId, boardId });
  }, []);

  const registerLeaveGuard = useCallback((guard: () => boolean) => {
    boardLeaveGuard.current = guard;
    return () => { if (boardLeaveGuard.current === guard) boardLeaveGuard.current = undefined; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const landing = new URL(initialUrl.current);
    const failedSignIn = landing.searchParams.size === 1 && landing.searchParams.get('oidc') === 'error';
    const verificationReturn = landing.pathname === '/' && !landing.hash &&
      landing.searchParams.size === 1 && landing.searchParams.get('oidc') === 'verify';
    const mayResume = landing.pathname === '/' && !landing.hash && (!landing.search || failedSignIn);
    const linkedReturn = landing.pathname === '/' && !landing.hash && landing.searchParams.size === 1 && landing.searchParams.get('oidc') === 'linked';
    landing.searchParams.delete('oidc');

    function restoreInvitation(invitation: IdentityInvitation, accountId: string, redeem: boolean, identityFailed = false) {
      const destination = invitationDestination(invitation, window.location.origin);
      window.history.replaceState(window.history.state, '', destination);
      activeUrl.current = destination.href;
      setInvitationToken(invitation);
      setBoardId(null);
      setPendingInvitation(redeem ? undefined : { accountId, invitation, reason: 'proof', identityFailed });
    }

    async function accept(account: User | null) {
      if (controller.signal.aborted) return;
      const outcome = verificationReturn ? 'verify' : linkedReturn ? 'linked' : failedSignIn && mayResume ? 'error' : undefined;
      const invitationIntent = outcome && window.location.href === landing.href ? takeIdentityInvitation() : undefined;
      const returningInvitation = outcome ? identityInvitationForReturn(invitationIntent, account?.id, outcome) : undefined;
      if (verificationReturn && !verificationReturnConsumed.current && window.location.href === landing.href) {
        verificationReturnConsumed.current = true;
        const intent = takeIdentityVerification();
        const canComplete = invitationIntent !== undefined ? !!returningInvitation : intent === undefined || intent?.accountId === account?.id;
        if (account && canComplete) {
          const accountId = account.id;
          const verified = await request<{ user: User }>('/auth/oidc/complete-verification', 'POST', {},
            AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-MonApp-Account': accountId })
            .then(result => result?.user?.id === accountId, () => false);
          if (controller.signal.aborted) return;
          // Read the browser's resulting session after the server has rotated the cookie.
          account = await request<{ user: User | null }>('/auth/me', 'GET', undefined,
            AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
            .then(result => result.user, () => null);
          if (controller.signal.aborted) return;
          if (account?.id === accountId && window.location.href === landing.href) {
            if (returningInvitation) restoreInvitation(returningInvitation, accountId, verified, !verified);
            else {
              const destination = verifiedBoardDestination(intent, account.id, verified, window.location.origin);
              const resumedBoardId = destination?.searchParams.get('board') ?? undefined;
              if (destination && resumedBoardId) {
                window.history.replaceState(window.history.state, '', destination);
                activeUrl.current = destination.href;
                setBoardId(resumedBoardId);
              }
              setIdentityVerification({ accountId, verified, boardId: resumedBoardId });
            }
          }
        }
      } else if (account && returningInvitation && window.location.href === landing.href) {
        restoreInvitation(returningInvitation, account.id, false, outcome === 'error');
      } else if (failedSignIn && mayResume && window.location.href === landing.href) {
        forgetIdentityVerification();
      }
      if (invitationIntent && !returningInvitation) setInvitationError('Rouvrez l’invitation avec le compte utilisé pour la vérification.');
      const intent = takeParticipationIntent();
      const replay = takeReplayIntent();
      if (mayResume && (account || failedSignIn) && window.location.href === landing.href) {
        if (intent) {
          const destination = participationLink(intent);
          window.history.replaceState(window.history.state, '', destination);
          activeUrl.current = destination.href;
          setParticipation(intent);
        } else if (replay) {
          const destination = replayLink(replay.boardId, replay.replayId);
          window.history.replaceState(window.history.state, '', destination);
          activeUrl.current = destination.href;
          setBoardId(replay.boardId);
          setLinkedReplayId(replay.replayId);
        }
      }
      setUser(account);
      setChecking(false);
    }

    void request<{ user: User | null }>('/auth/me', 'GET', undefined, controller.signal)
      .then(({ user }) => accept(user), () => accept(null));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('oidc') && participationBoard(url) !== null) {
      url.searchParams.delete('oidc');
      window.history.replaceState(window.history.state, '', url);
      activeUrl.current = url.href;
    }
  }, []);

  const identityUserId = user?.id;
  const identity = identityConfig?.userId === identityUserId ? identityConfig?.config : undefined;
  useEffect(() => {
    if (checking || participation === null || (inParticipation && identityUserId)) return;
    const controller = new AbortController();
    void request<IdentityConfig>('/auth/oidc/config', 'GET', undefined, controller.signal).then(config => {
      if (!controller.signal.aborted) setIdentityConfig({ userId: identityUserId, config });
    }).catch(() => {});
    return () => controller.abort();
  }, [checking, identityUserId, inParticipation, participation, verificationBlocked, invitationRecovery?.reason]);

  useEffect(() => {
    const navigate = () => {
      const nextParticipation = participationBoard();
      const target = nextParticipation === undefined ? boardFromUrl() : null;
      const token = nextParticipation === undefined ? invitationFromUrl() : null;
      const current = new URL(activeUrl.current);
      if ((target !== current.searchParams.get('board') || token !== null) && boardLeaveGuard.current?.() === false) {
        window.history.pushState(null, '', current);
        return;
      }
      activeUrl.current = window.location.href;
      if (target !== current.searchParams.get('board') || nextParticipation !== undefined) setBoardVerification(undefined);
      if (nextParticipation !== undefined || participationBoard(current) !== undefined) {
        setSnapshot(null);
        setBoardError(null);
      }
      setParticipation(nextParticipation);
      setBoardId(target);
      setInvitationToken(current => sameInvitation(current, token) ? current : token);
      setPendingInvitation(current => sameInvitation(current?.invitation, token) ? current : undefined);
      setLinkedObject(objectFromUrl());
      setLinkedPrototypeId(prototypeFromUrl());
      setLinkedReplayId(replayFromUrl());
      const linked = commentFromUrl();
      setLinkedComment(current => current?.id === linked?.id ? current : linked);
    };
    window.addEventListener('popstate', navigate);
    window.addEventListener('hashchange', navigate);
    return () => { window.removeEventListener('popstate', navigate); window.removeEventListener('hashchange', navigate); };
  }, []);

  const finishInvitation = useCallback((destination?: string, organizationId: string | null = null, failure = '') => {
    forgetIdentityInvitation();
    consumeInvitationUrl(destination);
    activeUrl.current = window.location.href;
    setInvitationToken(null);
    setPendingInvitation(undefined);
    setLinkedObject(null);
    setLinkedComment(null);
    setInvitedOrganization(organizationId);
    setInvitationError(failure);
    setBoardError(null);
    setBoardVerification(undefined);
    setSnapshot(null);
    setBoardId(destination ?? null);
    setLinkedPrototypeId(null);
    setLinkedReplayId(null);
    setLoadAttempt(value => value + 1);
  }, []);

  const canResumeInvitation = useCallback((accountId: string, invitation: IdentityInvitation) => {
    const current = currentBoardIdentity.current;
    return !current.loggingOut && current.accountId === accountId && sameInvitation(invitationFromUrl(), invitation);
  }, []);

  useEffect(() => {
    if (!user || invitationToken === null || invitationRecovery || loggingOut || checking) return;
    const { id: accountId } = user;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    const startedAt = window.location.href;
    const current = () => !controller.signal.aborted && window.location.href === startedAt && canResumeInvitation(accountId, invitationToken);
    const headers = { 'X-MonApp-Account': accountId };
    async function redeem(invitation: IdentityInvitation) {
      let destination: string | undefined;
      let organizationId: string | null = null;
      try {
        if (!isIdentityInvitation(invitation)) {
          if (current()) finishInvitation(undefined, null, 'Ce lien d’invitation est invalide.');
          return;
        }
        const { kind, token } = invitation;
        if (kind === 'organization') {
          const { organization } = await request<{ organization: { id: string } }>('/organization-invites/redeem', 'POST', { token }, signal, headers);
          organizationId = organization.id;
        } else {
          const { board } = await request<{ board: BoardSummary }>('/invites/redeem', 'POST', { token }, signal, headers);
          destination = board.id;
        }
        if (current()) finishInvitation(destination, organizationId);
      } catch (error) {
        if (!current()) return;
        if (error instanceof ApiRequestError && isOrganizationSsoDenial(error.status, error.details)) {
          setPendingInvitation({ accountId, invitation, reason: 'proof' });
        } else if (!(error instanceof ApiRequestError) || error.status >= 500 || error.status === 401 || error.status === 429) {
          setPendingInvitation({ accountId, invitation, reason: 'interrupted' });
        } else finishInvitation(undefined, null, errorText(error));
      }
    }
    void redeem(invitationToken);
    return () => controller.abort();
  }, [user, invitationToken, invitationRecovery, loggingOut, checking, canResumeInvitation, finishInvitation]);

  useEffect(() => {
    if (inParticipation || !boardId || !user || invitationToken !== null || verificationBlocked) return;
    const controller = new AbortController();
    const accountId = user.id;
    setBoardError(null);
    const metadata = request<BoardOpening>(`/boards/${encodeURIComponent(boardId)}${boardOpeningQuery}`, 'GET', undefined,
      controller.signal, { 'X-MonApp-Account': accountId }).catch(error => {
      if (!controller.signal.aborted && error instanceof ApiRequestError && isOrganizationSsoDenial(error.status, error.details)) {
        requireBoardVerification(boardId, accountId);
      }
      throw error;
    });
    const renderer = import('./Canvas').catch(() => { throw new Error('Le moteur de dessin n’a pas pu être chargé.'); });
    void Promise.all([metadata, renderer]).then(([data, module]) => {
      if (controller.signal.aborted) return;
      setSnapshot(data);
      setCanvasModule(module);
    }).catch(error => {
      if (!controller.signal.aborted && !(error instanceof ApiRequestError && isOrganizationSsoDenial(error.status, error.details))) {
        setBoardError(error instanceof Error ? error : new Error(errorText(error)));
      }
    });
    return () => controller.abort();
  }, [boardId, user, loadAttempt, invitationToken, inParticipation, verificationBlocked, requireBoardVerification]);

  const inboxUserId = inParticipation ? undefined : user?.id;
  const activeInboxUser = useRef(inboxUserId);
  activeInboxUser.current = inboxUserId;
  const setInboxUnread = useCallback((count: number) => {
    if (activeInboxUser.current === inboxUserId) setUnread(count);
  }, [inboxUserId]);
  useEffect(() => {
    if (!inboxUserId) { setUnread(0); return; }
    const accountId = inboxUserId;
    const controller = new AbortController();
    let version = 0;
    async function readUnread() {
      if (document.hidden) return;
      const reading = ++version;
      try {
        const result = await request<InboxPage>('/notifications?limit=1', 'GET', undefined, controller.signal,
          { 'X-MonApp-Account': accountId });
        if (!controller.signal.aborted && reading === version) setUnread(result.unreadCount);
      } catch (failure) {
        if (!controller.signal.aborted && reading === version && notificationAccountUnavailable(failure)) setUnread(0);
      }
    }
    void readUnread();
    const timer = window.setInterval(readUnread, 30_000);
    document.addEventListener('visibilitychange', readUnread);
    window.addEventListener('focus', readUnread);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', readUnread);
      window.removeEventListener('focus', readUnread);
    };
  }, [inboxRevision, inboxUserId]);

  function openBoard(id: string | null, commentId?: string, objectId?: string) {
    if (id !== boardId && boardLeaveGuard.current?.() === false) return false;
    setBoardError(null);
    setInvitationError('');
    setIdentityOutcome(null);
    if (id === boardId && !commentId && !objectId && !inParticipation) return true;
    if (inParticipation) {
      forgetParticipationIntent();
      setParticipation(undefined);
    }
    if (id !== boardId) {
      setSnapshot(null);
      setBoardVerification(undefined);
      setBoardId(id);
    }
    setLinkedObject(id && objectId ? { id: objectId } : null);
    setLinkedPrototypeId(null);
    setLinkedReplayId(null);
    setLinkedComment(id && commentId ? { id: commentId } : null);
    writeBoardUrl(id, commentId, objectId);
    activeUrl.current = window.location.href;
    return true;
  }

  function closeReplayLink() {
    const url = new URL(window.location.href);
    if (replayFromUrl(url)) {
      url.hash = '';
      window.history.replaceState(window.history.state, '', url);
      activeUrl.current = url.href;
    }
    setLinkedReplayId(null);
  }

  const inbox: InboxControls = { accountId: user?.id ?? '', unread, revision: inboxRevision, refresh: refreshInbox, setUnread: setInboxUnread,
    open: item => item.kind === 'card-assignment' ? openBoard(item.boardId, undefined, item.objectId) : openBoard(item.boardId, item.commentId) };

  const endCurrentSession = useCallback(() => {
    if (identityUserId) forgetDraftKey(identityUserId);
    forgetIdentityVerification();
    forgetIdentityInvitation();
    forgetParticipationIntent();
    forgetReplayIntent();
    setUser(null);
    setSnapshot(null);
    setDemoBoardId(null);
    setInvitedOrganization(null);
    setIdentityOutcome(null);
    setIdentityVerification(undefined);
    setBoardVerification(undefined);
    setPendingInvitation(undefined);
  }, [identityUserId]);

  async function logout(onStarted?: () => void) {
    if (logoutPending.current || boardLeaveGuard.current?.() === false) return;
    logoutPending.current = true;
    setLoggingOut(true);
    try {
      onStarted?.();
      await request('/auth/logout', 'POST');
      endCurrentSession();
      openBoard(null);
    } finally {
      logoutPending.current = false;
      setLoggingOut(false);
    }
  }

  if (checking) return <main className="loading-page"><Mark large/><p role="status">Ouverture de Canevif…</p></main>;
  if (participation === null) return <main className="loading-page"><Mark large/><p role="alert">Ce lien de participation est invalide.</p>
    <button type="button" className="button button-secondary" onClick={() => openBoard(null)}>Mes tableaux</button></main>;
  if (!user) return <AuthScreen invitationPending={invitationToken !== null} participationId={participation}
    replayDestination={boardId && linkedReplayId ? { boardId, replayId: linkedReplayId } : undefined}
    identityEnabled={identity?.enabled === true} identityFailed={identityOutcome === 'error'} onUser={account => { setIdentityOutcome(null); setUser(account); }} onDemo={(demoUser, id) => { setDemoBoardId(id); openBoard(id); setUser(demoUser); }}/>;
  if (participation) {
    const Participation = participationModule?.default;
    if (Participation) return <Participation key={`${participation}:${user.id}`} boardId={participation} accountId={user.id} leave={() => openBoard(null)}/>;
    return <main className="loading-page"><Mark large/>
      {participationLoadError ? <p role="alert">L’atelier n’a pas pu être chargé.</p> : <p role="status">Ouverture de l’atelier…</p>}
      <button type="button" className="button button-secondary" onClick={() => openBoard(null)}>Mes tableaux</button>
    </main>;
  }
  if (invitationToken !== null) {
    if (!invitationRecovery) return <main className="loading-page"><Mark large/><p role="status">Ouverture de l’invitation…</p></main>;
    const cancel = () => finishInvitation();
    if (invitationRecovery.reason === 'interrupted') return <main className="loading-page"><Mark large/>
      <h1>Invitation en attente</h1>
      <p role="alert">L’ouverture de l’invitation n’a pas pu être confirmée.</p>
      <div className="button-row">
        <button type="button" className="button button-secondary" onClick={cancel}>Annuler</button>
        <button type="button" className="button button-primary" onClick={() => setPendingInvitation(undefined)}>Réessayer l’invitation</button>
      </div>
    </main>;
    const accountId = user.id;
    const invitation = invitationToken;
    const canRedirect = () => canResumeInvitation(accountId, invitation);
    const prepare = (action: IdentityInvitationIntent['action']) => {
      if (!canRedirect()) throw new Error('Navigation annulée.');
      return rememberIdentityInvitation({ accountId, invitation, action });
    };
    return <main className="loading-page"><Mark large/>
      <h1>Vérifier l’identité pour cette invitation</h1>
      <p>Cette invitation nécessite une vérification d’identité.</p>
      {invitationRecovery.identityFailed && <p role="alert">La vérification n’a pas pu être confirmée. Réessayez depuis cette invitation.</p>}
      {identity?.enabled ? identity.linked
        ? <IdentityVerificationForm accountId={user.id} canRedirect={canRedirect} onCancel={cancel} beforeRedirect={() => prepare('verify')}/>
        : <IdentityLinkForm accountId={user.id} onCancel={cancel} beforeRedirect={() => prepare('link')}/>
        : <button type="button" className="button button-secondary" onClick={cancel}>Annuler</button>}
    </main>;
  }
  if (!boardId) return <BoardLibrary key={user.id} user={user} openBoard={openBoard} openSearchResult={result => openBoard(result.boardId, result.kind === 'comment' ? result.sourceId : undefined, result.kind === 'object' ? result.sourceId : undefined)} logout={logout} invitationError={invitationError} inbox={inbox} initialOrganizationId={invitedOrganization} identity={identity} identityOutcome={identityOutcome}
    identityVerified={identityVerification?.accountId === user.id ? identityVerification.verified : undefined}
    canRedirectForIdentity={() => !loggingOut && boardLeaveGuard.current?.() !== false}/>;
  if (verificationBlocked) return <main className="loading-page"><Mark large/>
    <h1>Vérifier l’identité d’organisation</h1>
    <p role="alert">Vérifiez votre identité d’organisation pour accéder à ce tableau.</p>
    {identity?.enabled && identity.linked && isVerificationBoardId(boardId)
      ? <IdentityVerificationForm key={`${user.id}:${boardId}`} accountId={user.id} boardId={boardId} canRedirect={() => {
        const current = currentBoardIdentity.current;
        return !current.loggingOut && current.accountId === user.id && current.boardId === boardId && boardFromUrl() === boardId;
      }} onCancel={() => openBoard(null)}/>
      : <button type="button" className="button button-secondary" onClick={() => openBoard(null)}>Mes tableaux</button>}
  </main>;
  if (boardError) return <main className="loading-page"><Mark large/><p role="alert">{boardError.message}</p>
    {boardError instanceof ApiRequestError && [403, 404].includes(boardError.status) && <RequestBoardAccess key={boardId} boardId={boardId} accountId={user.id}/>}
    <div className="button-row"><button className="button button-secondary" onClick={() => openBoard(null)}>Mes tableaux</button><button className="button button-primary" onClick={() => { setBoardError(null); setLoadAttempt(value => value + 1); }}>Réessayer</button></div></main>;
  if (!snapshot || snapshot.board.id !== boardId || !canvasModule) return <main className="loading-page"><Mark large/><p role="status">Ouverture du tableau…</p></main>;
  return <BoardEditor key={`${user.id}:${boardId}`} initialSnapshot={snapshot} canvasModule={canvasModule} user={user} openLibrary={() => openBoard(null)} openBoard={openBoard} linkedObject={linkedObject} linkedComment={linkedComment} linkedPrototypeId={linkedPrototypeId} linkedReplayId={linkedReplayId} onReplayClosed={closeReplayLink} inbox={inbox} seedDemo={demoBoardId === boardId} finishDemo={() => setDemoBoardId(null)} logout={logout} onSessionEnded={endCurrentSession} loggingOut={loggingOut} logoutPending={logoutPending} registerLeaveGuard={registerLeaveGuard}
    onOrganizationVerificationRequired={requireBoardVerification}/>;
}

function boardCoverUrl(board: Pick<BoardSummary, 'id' | 'coverTag'>) {
  return board.coverTag ? `/api/boards/${encodeURIComponent(board.id)}/cover?v=${encodeURIComponent(board.coverTag)}` : undefined;
}

function ClassificationBadge({ label, inHeader = false }: { label: ClassificationLabel; inHeader?: boolean }) {
  return <span className={`board-classification${inHeader ? ' board-classification-identity' : ''}`} data-color={label.color}
    aria-label={`Niveau de classification ${label.name}`} title={label.description || undefined}>{label.name}</span>;
}

function BoardLibrary({ user, openBoard, openSearchResult, logout, invitationError, inbox, initialOrganizationId, identity, identityOutcome,
  identityVerified, canRedirectForIdentity }: { user: User; openBoard: (id: string) => void; openSearchResult: (result: SearchResult) => void;
  logout: () => Promise<void>; invitationError: string; inbox: InboxControls; initialOrganizationId: string | null; identity: IdentityConfig | undefined;
  identityOutcome: IdentityOutcome; identityVerified?: boolean; canRedirectForIdentity: () => boolean }) {
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [workspaceModule, workspaceLoadError] = useBoardModule(true, loadWorkspaceLibrary);
  const WorkspaceLibrary = workspaceModule?.default;
  const [createOpen, setCreateOpen] = useState(false);
  const createNameInput = useRef<HTMLInputElement>(null);
  const [importChoicesOpen, setImportChoicesOpen] = useState(false);
  const importButton = useRef<HTMLButtonElement>(null);
  const firstImportChoice = useRef<HTMLButtonElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [mermaidTrigger, setMermaidTrigger] = useState<HTMLButtonElement | null>(null);
  const [mermaidModule, mermaidLoadError] = useBoardModule(!!mermaidTrigger, loadMermaidImport);
  const [officeImport, setOfficeImport] = useState<{ format: 'powerpoint' | 'visio' | 'drawio'; trigger: HTMLButtonElement } | null>(null);
  const [officeImportModule, officeImportLoadError] = useBoardModule(!!officeImport, loadOfficeBoardImport);
  const [pdfImportTrigger, setPdfImportTrigger] = useState<HTMLButtonElement | null>(null);
  const [pdfImportModule, pdfImportLoadError] = useBoardModule(!!pdfImportTrigger, loadPdfBoardImport);
  const [diagramBatch, setDiagramBatch] = useState<{ trigger: HTMLButtonElement; accountId: string; destination: { label: string; spaceId?: string } } | null>(null);
  const [diagramBatchModule, diagramBatchLoadError] = useBoardModule(!!diagramBatch, loadDiagramBatchImport);
  const cancelDiagramBatch = useRef<(() => void) | null>(null);
  const [nativeImporting, setNativeImporting] = useState(false);
  const MermaidImport = mermaidModule?.default;
  const OfficeBoardImport = officeImportModule?.default;
  const PdfBoardImport = pdfImportModule?.default;
  const DiagramBatchImport = diagramBatchModule?.default;
  const [inboxOpen, setInboxOpen] = useState(false);
  const [identityTrigger, setIdentityTrigger] = useState<HTMLButtonElement | null>(null);
  const [identityVerificationTrigger, setIdentityVerificationTrigger] = useState<HTMLButtonElement | null>(null);
  const [sessionsTrigger, setSessionsTrigger] = useState<HTMLButtonElement | null>(null);
  const [searchTrigger, setSearchTrigger] = useState<HTMLButtonElement | null>(null);
  const [archiveTrigger, setArchiveTrigger] = useState<HTMLButtonElement | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedSpace, setSelectedSpace] = useState<SpaceSelection | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [statusFilter, setStatusFilter] = useState<BoardStatus | 'all' | 'unset'>('all');
  const [ownership, setOwnership] = useState<BoardLibraryOwnership>('all');
  const [sort, setSort] = useState<BoardLibrarySort>('modified');
  const [favoriteRequests, setFavoriteRequests] = useState<Set<string>>(() => new Set());
  const [selectedBoardIds, setSelectedBoardIds] = useState<ReadonlySet<string> | null>(null);
  const [selectionAnchor, setSelectionAnchor] = useState<string>();
  const selectionToggle = useRef<HTMLButtonElement>(null);
  const favoriteBatch = useRef<AbortController>(undefined);
  const [favoriteBatchBusy, setFavoriteBatchBusy] = useState(false);
  const [favoriteBatchNotice, setFavoriteBatchNotice] = useState('');
  const archiveBatch = useRef<AbortController>(undefined);
  const [canDownloadArchiveBatch, setCanDownloadArchiveBatch] = useState(false);
  const [archiveProgress, setArchiveProgress] = useState<{ value?: number } | null>(null);
  const [archiveNotice, setArchiveNotice] = useState('');
  useEffect(() => {
    setSelectionAnchor(undefined);
    setSelectedBoardIds(null);
    setFavoriteBatchBusy(false);
    setFavoriteBatchNotice('');
    setCanDownloadArchiveBatch(false);
    setArchiveProgress(null);
    setArchiveNotice('');
    return () => {
      favoriteBatch.current?.abort();
      favoriteBatch.current = undefined;
      archiveBatch.current?.abort();
      archiveBatch.current = undefined;
    };
  }, [user.id]);
  const [cardAction, setCardAction] = useState<({ boardId: string; trigger: HTMLButtonElement } & (
    { kind: 'menu' | 'link' } | { kind: 'rename'; board: BoardSummary }
  )) | null>(null);
  const cardMenu = cardAction?.kind === 'menu' ? cardAction : null;
  const renameTarget = cardAction?.kind === 'rename' ? cardAction : null;
  const linkFallback = cardAction?.kind === 'link' ? cardAction : null;
  const [linkCopied, setLinkCopied] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const selectSpace = useCallback((space: SpaceSelection | null) => {
    archiveBatch.current?.abort();
    setSelectedSpace(space);
    setLoadAttempt(value => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    request<{ boards: BoardSummary[]; nativeArchiveBatch?: boolean }>('/boards', 'GET', undefined, signal, { 'X-MonApp-Account': user.id })
      .then(({ boards, nativeArchiveBatch }) => {
        if (controller.signal.aborted) return;
        setCanDownloadArchiveBatch(nativeArchiveBatch === true);
        setBoards(boards);
        setCardAction(current => {
          if (!current) return null;
          const listed = boards.find(board => board.id === current.boardId);
          if (!listed) return null;
          if (current.kind === 'rename' && (listed.role !== 'owner'
            || listed.organizationId !== current.board.organizationId || listed.spaceId !== current.board.spaceId)) return null;
          return current;
        });
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiRequestError && (error.status === 401 || error.status === 403)) {
          setBoards(null);
          setSearchTrigger(null);
          setCardAction(null);
        }
        setError(errorText(error));
      });
    return () => controller.abort();
  }, [loadAttempt, user.id]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setLoadAttempt(value => value + 1); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  const closeCardMenu = useCallback((restoreFocus: boolean) => {
    setCardAction(current => current?.kind === 'menu' ? null : current);
    if (restoreFocus) cardMenu?.trigger.focus({ preventScroll: true });
  }, [cardMenu]);

  useEffect(() => {
    if (!cardMenu) return;
    const dismissOnScroll = () => closeCardMenu(false);
    window.addEventListener('scroll', dismissOnScroll, true);
    return () => window.removeEventListener('scroll', dismissOnScroll, true);
  }, [cardMenu, closeCardMenu]);

  useEffect(() => {
    if (!linkCopied) return;
    const timeout = window.setTimeout(() => setLinkCopied(false), 3500);
    return () => window.clearTimeout(timeout);
  }, [linkCopied]);

  async function copyBoardAddress(board: BoardSummary, trigger: HTMLButtonElement) {
    const href = boardLink(board.id).href;
    try {
      await navigator.clipboard.writeText(href);
      if (trigger.isConnected) setLinkCopied(true);
    } catch {
      if (trigger.isConnected) setCardAction(current => current ?? { kind: 'link', boardId: board.id, trigger });
    }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedSpace && !selectedSpace.canCreate) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { board } = await request<{ board: BoardSummary }>('/boards', 'POST', {
        name: String(fields.get('name') ?? '').trim(), ...(selectedSpace && { spaceId: selectedSpace.id }),
      });
      openBoard(board.id);
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  async function changeFavorite(board: BoardSummary, desired: boolean, signal?: AbortSignal) {
    setFavoriteRequests(previous => new Set(previous).add(board.id));
    try {
      const deadline = AbortSignal.timeout(10_000);
      const { favorite } = await request<{ favorite: boolean }>(`/boards/${encodeURIComponent(board.id)}/favorite`,
        desired ? 'PUT' : 'DELETE', undefined, signal ? AbortSignal.any([signal, deadline]) : deadline, { 'X-MonApp-Account': user.id });
      if (signal?.aborted) return;
      setBoards(previous => previous?.map(item => item.id === board.id ? { ...item, favorite } : item) ?? null);
    } finally {
      setFavoriteRequests(previous => {
        const next = new Set(previous);
        next.delete(board.id);
        return next;
      });
    }
  }

  async function toggleFavorite(board: BoardSummary) {
    setError('');
    try { await changeFavorite(board, !board.favorite); }
    catch (error) { setError(errorText(error)); }
  }

  async function importNativeBoard(name: string, objects: BoardObject[], importId: string) {
    const { board } = await request<{ board: BoardSummary }>('/boards/import', 'POST', { name, objects, importId },
      AbortSignal.timeout(15_000), { 'X-MonApp-Account': user.id });
    openBoard(board.id);
  }

  function requireDiagramBatchAccount(spaceId: string | undefined) {
    if (!diagramBatch || diagramBatch.accountId !== user.id) throw new ApiRequestError(403, 'Le compte de cet import a changé. Rouvrez le dialogue.');
    if (spaceId !== diagramBatch.destination.spaceId) throw new ApiRequestError(409, 'La destination de cet import a changé. Rouvrez le dialogue.');
    return diagramBatch.accountId;
  }

  async function abandonDiagramBatch(input: DiagramBatchSubmission, signal: AbortSignal) {
    const accountId = requireDiagramBatchAccount(input.spaceId);
    const receipt = await request<{ abandoned: boolean }>('/boards/import-batch', 'DELETE', { importId: input.importId },
      AbortSignal.any([signal, AbortSignal.timeout(15_000)]), { 'X-MonApp-Account': accountId });
    signal.throwIfAborted();
    if (typeof receipt?.abandoned !== 'boolean') throw new Error('La confirmation de l’abandon est incomplète.');
    if (!receipt.abandoned) setLoadAttempt(value => value + 1);
  }

  async function importDiagramBatch(input: DiagramBatchSubmission, signal: AbortSignal) {
    const accountId = requireDiagramBatchAccount(input.spaceId);
    const { boards } = await request<{ boards: BoardSummary[] }>('/boards/import-batch', 'POST', input,
      AbortSignal.any([signal, AbortSignal.timeout(15_000)]), { 'X-MonApp-Account': accountId });
    signal.throwIfAborted();
    if (!Array.isArray(boards) || boards.length !== input.boards.length || boards.some(board =>
      typeof board?.id !== 'string' || !board.id || typeof board.name !== 'string')) throw new Error('La confirmation de l’import est incomplète.');
    const imported = new Set(boards.map(board => board.id));
    if (imported.size !== boards.length) throw new Error('La confirmation de l’import contient des doublons.');
    setBoards(previous => [...boards, ...(previous ?? []).filter(board => !imported.has(board.id))]);
    setLoadAttempt(value => value + 1);
    return boards;
  }

  const importChoices: { label: string; icon: IconName; disabled?: boolean; open: (trigger: HTMLButtonElement) => void }[] = [
    { label: 'Tableau Canevif (JSON)', icon: 'upload', open: () => setImportOpen(true) },
    { label: 'Mermaid', icon: 'connector', open: setMermaidTrigger },
    { label: 'PowerPoint', icon: 'play', open: trigger => setOfficeImport({ format: 'powerpoint', trigger }) },
    { label: 'Visio', icon: 'connector', open: trigger => setOfficeImport({ format: 'visio', trigger }) },
    { label: 'Draw.io', icon: 'connector', open: trigger => setOfficeImport({ format: 'drawio', trigger }) },
    { label: 'PDF', icon: 'document', open: setPdfImportTrigger },
    { label: 'Diagrammes en lot', icon: 'layers', disabled: selectedSpace?.canCreate === false, open: trigger => {
      setDiagramBatch({ trigger, accountId: user.id,
        destination: selectedSpace ? { spaceId: selectedSpace.id, label: selectedSpace.name } : { label: 'Mes tableaux personnels' } });
    } },
  ];

  const query = foldSearch(search.trim());
  const inSpace = boards?.filter(board => !selectedSpace || board.spaceId === selectedSpace.id) ?? [];
  const matchingBoards = inSpace.filter(board => (!onlyFavorites || board.favorite)
    && (statusFilter === 'all' || (board.status ?? 'unset') === statusFilter)
    && (!query || foldSearch(`${board.name} ${board.description ?? ''}`).includes(query)));
  const results = organizeLibraryBoards(matchingBoards, { accountId: user.id, ownership, sort });
  const selectingBoards = selectedBoardIds !== null;
  const selectedBoards = selectedBoardIds ? results.filter(board => selectedBoardIds.has(board.id)) : [];
  const selectionBusy = favoriteBatchBusy || archiveProgress !== null;
  const anchorIndex = results.findIndex(board => board.id === selectionAnchor);
  useLayoutEffect(() => {
    if (selectionAnchor !== undefined && anchorIndex < 0) setSelectionAnchor(undefined);
  }, [anchorIndex, selectionAnchor]);

  function resetBoardSelection(enabled: boolean) {
    setSelectionAnchor(undefined);
    setCardAction(null);
    setFavoriteBatchNotice('');
    setArchiveNotice('');
    setSelectedBoardIds(enabled ? new Set() : null);
  }

  function chooseBoard(boardId: string, extend = false) {
    if (selectionBusy || favoriteBatch.current || archiveBatch.current) return;
    const targetIndex = results.findIndex(board => board.id === boardId);
    if (targetIndex < 0) return;
    setCardAction(null);
    setFavoriteBatchNotice('');
    setArchiveNotice('');
    if (!extend || anchorIndex < 0) setSelectionAnchor(boardId);
    if (extend) {
      const start = anchorIndex < 0 ? targetIndex : anchorIndex;
      const interval = results.slice(Math.min(start, targetIndex), Math.max(start, targetIndex) + 1);
      setSelectedBoardIds(new Set(interval.map(board => board.id)));
      return;
    }
    setSelectedBoardIds(previous => {
      const next = new Set(previous ?? []);
      if (!next.delete(boardId)) next.add(boardId);
      return next;
    });
  }

  function activateBoard(event: MouseEvent<HTMLButtonElement>, boardId: string) {
    const pointerClick = event.detail > 0;
    const extend = pointerClick && event.shiftKey;
    if (!selectingBoards && !extend && !(pointerClick && (event.ctrlKey || event.metaKey))) return openBoard(boardId);
    if (pointerClick) event.currentTarget.focus({ preventScroll: true });
    chooseBoard(boardId, extend);
  }

  async function changeSelectedFavorites(desired: boolean) {
    if (favoriteBatch.current || archiveBatch.current) return;
    const targets = selectedBoards.filter(board => Boolean(board.favorite) !== desired);
    if (!targets.length || targets.some(board => favoriteRequests.has(board.id))) return;
    const batch = new AbortController();
    favoriteBatch.current = batch;
    setFavoriteBatchBusy(true);
    setFavoriteBatchNotice('');
    setError('');
    let updated = 0;
    let firstError: unknown;
    try {
      for (const board of targets) {
        if (batch.signal.aborted) return;
        try {
          await changeFavorite(board, desired, batch.signal);
          updated++;
        } catch (error) {
          firstError ??= error;
        }
      }
      if (batch.signal.aborted) return;
      if (firstError) setError(errorText(firstError));
      setFavoriteBatchNotice(updated === 1 ? '1 tableau mis à jour.' : `${updated} tableaux mis à jour.`);
    } finally {
      if (favoriteBatch.current === batch) favoriteBatch.current = undefined;
      if (!batch.signal.aborted) setFavoriteBatchBusy(false);
    }
  }

  async function downloadSelectedArchives() {
    if (!canDownloadArchiveBatch || archiveBatch.current || favoriteBatch.current
      || selectedBoards.length < 2 || selectedBoards.length > libraryArchiveSelectionLimit) return;
    const batch = new AbortController();
    archiveBatch.current = batch;
    setArchiveNotice('');
    setArchiveProgress({});
    const signal = AbortSignal.any([batch.signal, AbortSignal.timeout(30_000)]);
    try {
      await downloadLibraryNativeArchives(selectedBoards.map(({ id }) => id), user.id, signal, value => {
        if (archiveBatch.current === batch) setArchiveProgress(previous => previous?.value === value ? previous : { value });
      });
      if (archiveBatch.current === batch) setArchiveNotice(`${selectedBoards.length} sauvegardes prêtes.`);
    } catch (error) {
      if (archiveBatch.current === batch) setArchiveNotice(batch.signal.aborted ? 'Téléchargement annulé.'
        : signal.aborted ? 'Le téléchargement a expiré. Réessayez.' : errorText(error));
    } finally {
      if (archiveBatch.current === batch) {
        archiveBatch.current = undefined;
        setArchiveProgress(null);
      }
    }
  }

  return <div className="library-page" onKeyDown={event => {
    const target = event.target;
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || !selectingBoards
      || selectionBusy || favoriteBatch.current || archiveBatch.current || !(target instanceof Element)
      || !event.currentTarget.contains(target) || target.closest('dialog, [role="dialog"], [role="menu"]')) return;
    event.preventDefault();
    const card = target.closest('.board-card-select')?.closest('li')?.querySelector<HTMLButtonElement>('.board-card');
    if (card) card.focus({ preventScroll: true });
    else if (target.closest('.library-bulk-favorites')) selectionToggle.current?.focus({ preventScroll: true });
    resetBoardSelection(false);
  }}>
    <header className="library-header"><div className="auth-brand"><Mark/><strong>Canevif</strong></div><div className="header-actions">
      <InboxButton unread={inbox.unread} open={() => setInboxOpen(true)}/><Avatar name={user.name}/><span className="library-user">{user.name}</span>
      {identity?.enabled && identity.linked && <IconButton className="identity-linked" icon="link" label="Vérifier mon identité d’organisation"
        disabled={nativeImporting || busy} onClick={event => setIdentityVerificationTrigger(event.currentTarget)}/>}
      {identity?.enabled && !identity.linked && <IconButton icon="link" label="Associer une identité d’organisation" onClick={event => setIdentityTrigger(event.currentTarget)}/>}
      <IconButton icon="settings" label="Gérer mes sessions" onClick={event => setSessionsTrigger(event.currentTarget)}/>
      <IconButton icon="logout" label="Se déconnecter" onClick={() => {
        archiveBatch.current?.abort();
        void logout().catch(error => setError(errorText(error)));
      }}/>
    </div></header>
    <main className="library-main">
      <div className="library-intro">
        <div><h1>{selectedSpace?.name ?? 'Mes tableaux'}</h1><p>{selectedSpace ? 'Tableaux accessibles dans cet espace.' : 'Vos espaces de travail et les tableaux partagés avec vous.'}</p></div>
        <div className="library-actions">
          <button type="button" className="button button-secondary" onClick={event => setSearchTrigger(event.currentTarget)}><Icon name="search" size={16}/> Rechercher dans les contenus</button>
          <button type="button" className="button button-secondary" onClick={event => setArchiveTrigger(event.currentTarget)}><Icon name="trash" size={16}/> Tableaux archivés</button>
          <button type="button" className="button button-secondary" id="import-board" ref={importButton} aria-haspopup="dialog"
            onClick={() => setImportChoicesOpen(true)}><Icon name="upload" size={16}/> Importer</button>
          <button type="button" className="button button-primary" id="create-board" disabled={selectedSpace?.canCreate === false} onClick={() => { setError(''); setCreateOpen(true); }}><Icon name="plus" size={17}/> Nouveau tableau</button>
        </div>
      </div>
      {identityOutcome === 'linked' && identity?.linked && <p className="identity-feedback" role="status">Votre identité d’organisation est associée à ce compte.</p>}
      {identityOutcome === 'error' && <p className="error-banner" role="alert">{identityError}</p>}
      {identityVerified === true && <p className="identity-feedback" role="status">Votre identité d’organisation a été vérifiée pour cette session.</p>}
      {identityVerified === false && <p className="error-banner" role="alert">La vérification de votre identité d’organisation n’a pas pu être confirmée.</p>}
      {WorkspaceLibrary ? <WorkspaceLibrary accountId={user.id} initialOrganizationId={initialOrganizationId} selectedSpaceId={selectedSpace?.id}
        onSelectSpace={selectSpace} onClassificationPublished={() => setLoadAttempt(value => value + 1)}
        onVerifyIdentity={identity?.enabled && identity.linked && !nativeImporting && !busy ? setIdentityVerificationTrigger : undefined}/>
        : workspaceLoadError ? <p className="error-banner" role="alert">Les espaces de travail n’ont pas pu être chargés. Rechargez cette page pour réessayer.</p>
          : <p className="muted" role="status">Chargement des espaces de travail…</p>}
      {inSpace.length > 0 && <div className="library-filters">
        <div className="library-filter-buttons" role="group" aria-label="Filtrer les tableaux">
          <button type="button" className="button button-secondary" aria-pressed={!onlyFavorites} onClick={() => setOnlyFavorites(false)}>Tous les tableaux</button>
          <button type="button" className="button button-secondary" aria-pressed={onlyFavorites} onClick={() => setOnlyFavorites(true)}><Icon name="star" size={15}/> Favoris</button>
          <button ref={selectionToggle} type="button" className="button button-secondary" aria-pressed={selectingBoards} disabled={selectionBusy}
            onClick={() => resetBoardSelection(!selectingBoards)}>Sélectionner des tableaux</button>
        </div>
        <label className="library-select">Filtrer par statut<select value={statusFilter} onChange={event => setStatusFilter(event.currentTarget.value as typeof statusFilter)}>
          <option value="all">Tous les statuts</option><option value="unset">Sans statut</option>
          {boardStatuses.map(value => <option key={value} value={value}>{boardStatusLabels[value]}</option>)}
        </select></label>
        <label className="library-select">Propriétaire<select value={ownership} onChange={event => setOwnership(event.currentTarget.value as BoardLibraryOwnership)}>
          <option value="all">Tous les propriétaires</option><option value="owned">Mes tableaux</option><option value="others">Tableaux d’autres personnes</option>
        </select></label>
        <label className="library-select">Trier par<select value={sort} onChange={event => setSort(event.currentTarget.value as BoardLibrarySort)}>
          <option value="modified">Dernière modification</option><option value="created">Création la plus récente</option><option value="name">Nom (A à Z)</option>
        </select></label>
        <label className="library-search"><Icon name="search" size={18}/><input type="search" placeholder="Rechercher un tableau" aria-label="Rechercher un tableau" value={search} onChange={event => setSearch(event.target.value)}/></label>
      </div>}
      {invitationError && <p className="error-banner" role="alert">{invitationError}</p>}
      {!createOpen && error && <div className="error-banner" role="alert">{error} <button type="button" className="text-button" onClick={() => { setError(''); setLoadAttempt(value => value + 1); }}>Réessayer</button></div>}
      {!boards && !error && <p className="muted" role="status">Chargement des tableaux…</p>}
      {selectingBoards && <div className="library-bulk-favorites" role="group" aria-label="Favoris des tableaux sélectionnés">
        <span aria-live="polite">{selectedBoards.length === 1 ? '1 tableau sélectionné' : `${selectedBoards.length} tableaux sélectionnés`}</span>
        <button type="button" className="button button-secondary" disabled={selectionBusy || !selectedBoards.some(board => !board.favorite)}
          onClick={() => void changeSelectedFavorites(true)}>Ajouter aux favoris</button>
        <button type="button" className="button button-secondary" disabled={selectionBusy || !selectedBoards.some(board => board.favorite)}
          onClick={() => void changeSelectedFavorites(false)}>Retirer des favoris</button>
        {(favoriteBatchBusy || favoriteBatchNotice) && <span role="status">{favoriteBatchBusy ? 'Mise à jour des favoris…' : favoriteBatchNotice}</span>}
      </div>}
      {selectingBoards && canDownloadArchiveBatch && <div className="library-bulk-favorites" role="group" aria-label="Sauvegarder les tableaux sélectionnés">
        <button type="button" className="button button-secondary" disabled={selectionBusy || selectedBoards.length < 2
          || selectedBoards.length > libraryArchiveSelectionLimit} onClick={() => void downloadSelectedArchives()}>
          <Icon name="download" size={16}/> Télécharger les sauvegardes
        </button>
        {selectedBoards.length > libraryArchiveSelectionLimit && <span>Sélectionnez au plus {libraryArchiveSelectionLimit} tableaux.</span>}
        {archiveProgress && <>
          <progress aria-label="Téléchargement des sauvegardes" max={100} value={archiveProgress.value}/>
          <button type="button" className="button button-secondary" onClick={() => archiveBatch.current?.abort()}>Annuler le téléchargement</button>
        </>}
        {archiveNotice && <span role="status">{archiveNotice}</span>}
      </div>}
      {boards && inSpace.length === 0 && <div className="library-empty"><span className="empty-icon"><Icon name="boards" size={27}/></span><h2>{selectedSpace ? 'Aucun tableau accessible' : 'Votre espace est prêt'}</h2>{!selectedSpace && <p>Créez votre premier tableau pour commencer.</p>}</div>}
      {inSpace.length > 0 && results.length === 0 && <p className="muted" role="status">{onlyFavorites && !query && statusFilter === 'all' && ownership === 'all' ? 'Vous n’avez aucun tableau favori.' : 'Aucun tableau ne correspond aux filtres.'}</p>}
      {results.length > 0 && <ul className="board-grid">{results.map((board, index) => <li key={board.id}><button type="button"
        className="board-card" aria-pressed={selectingBoards ? selectedBoardIds.has(board.id) : undefined}
        disabled={selectionBusy} onClick={event => activateBoard(event, board.id)}>
        <span className={`board-thumbnail board-thumbnail-${index % 3}`} aria-hidden="true"><span/><span/><span/>
          {board.coverTag && <img key={board.coverTag} src={boardCoverUrl(board)} alt="" width={480} height={270} loading="lazy" decoding="async"
            onError={event => { event.currentTarget.hidden = true; }}/>}
        </span>
        <span className="board-card-caption"><strong>{board.name}</strong><span>{roles[board.role]}{formatDate(board.updatedAt) && ` · ${formatDate(board.updatedAt)}`}</span>
          {board.status && <span className="board-status" data-status={board.status}>{boardStatusLabels[board.status]}</span>}
          {board.classification && <ClassificationBadge label={board.classification}/>}
        </span>
      </button>{selectingBoards ? <label className="board-card-select">
        <input type="checkbox" aria-label={`Sélectionner « ${board.name} »`} checked={selectedBoardIds.has(board.id)}
          disabled={selectionBusy} onChange={() => chooseBoard(board.id)}/>
      </label> : <div className="board-card-controls">
        <IconButton icon="star" label={`Favori « ${board.name} »`} active={Boolean(board.favorite)} disabled={favoriteRequests.has(board.id)} className="board-favorite" onClick={() => void toggleFavorite(board)}/>
        <button type="button" className="icon-button board-card-menu-button" title="Actions du tableau" aria-label={`Actions de « ${board.name} »`}
          aria-haspopup="menu" aria-expanded={cardMenu?.boardId === board.id} onClick={event => {
            const trigger = event.currentTarget;
            setCardAction(current => current?.kind === 'menu' && current.boardId === board.id
              ? null : { kind: 'menu', boardId: board.id, trigger });
          }}><Icon name="more"/></button>
      </div>}
      {cardMenu?.boardId === board.id && <BoardContextMenu anchor={cardMenu.trigger} label={`Actions de « ${board.name} »`} close={closeCardMenu} actions={[
        { label: 'Copier le lien du tableau', icon: <Icon name="link" size={16}/>,
          run: () => void copyBoardAddress(board, cardMenu.trigger) },
        ...(board.role === 'owner' ? [{ label: 'Renommer', icon: <Icon name="edit" size={16}/>,
          run: () => setCardAction({ kind: 'rename', boardId: board.id, board, trigger: cardMenu.trigger }) }] : []),
      ]}/>}
      </li>)}</ul>}
    </main>
    <div role="status" className={linkCopied ? 'toast board-link-feedback' : 'sr-only'}>{linkCopied ? 'Lien copié. Réservé aux personnes qui ont déjà accès.' : ''}</div>
    {linkFallback && <Dialog title="Lien du tableau" icon="link" restoreFocus={linkFallback.trigger}
      initialFocus={linkField} onClose={() => setCardAction(null)}>
      <p className="dialog-subtitle">Réservé aux personnes qui ont déjà accès.</p>
      <div className="stack-form"><label>Adresse du tableau<input ref={linkField} value={boardLink(linkFallback.boardId).href} readOnly
        onFocus={event => event.currentTarget.select()}/></label></div>
      <div className="dialog-actions"><button type="button" className="button button-primary" onClick={() => setCardAction(null)}>Terminé</button></div>
    </Dialog>}
    {renameTarget && <RenameDialog board={renameTarget.board} accountId={user.id} restoreFocus={renameTarget.trigger}
      close={() => setCardAction(null)} onBoard={renamed => {
        setBoards(current => current?.map(board => board.id === renamed.id
          ? { ...board, name: renamed.name, updatedAt: renamed.updatedAt } : board) ?? null);
        setLoadAttempt(value => value + 1);
      }}/>}
    {createOpen && <Dialog title="Nouveau tableau" icon="boards" initialFocus={createNameInput} onClose={() => setCreateOpen(false)}><form className="stack-form" onSubmit={create}><label>Nom du tableau<input name="name" ref={createNameInput} required maxLength={120} placeholder="Atelier produit"/></label>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setCreateOpen(false)}>Annuler</button><button className="button button-primary" disabled={busy}>{busy ? 'Création…' : 'Créer le tableau'}</button></div></form></Dialog>}
    {importChoicesOpen && <Dialog title="Choisir un format d’import" icon="upload" restoreFocus={importButton.current}
      initialFocus={firstImportChoice} onClose={() => setImportChoicesOpen(false)}>
      {selectedSpace && <p className="dialog-subtitle">Les imports individuels créent un tableau privé.</p>}
      <div className="library-import-choices">
        {importChoices.map(({ label, icon, disabled, open }, index) => <button key={label} type="button"
          className="button button-secondary" disabled={disabled} ref={index === 0 ? firstImportChoice : undefined} onClick={() => {
            const trigger = importButton.current;
            if (!trigger) return;
            setImportChoicesOpen(false);
            open(trigger);
          }}><Icon name={icon} size={16}/> {label}</button>)}
      </div>
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={() => setImportChoicesOpen(false)}>Annuler</button></div>
    </Dialog>}
    {importOpen && <BoardImportDialog accountId={user.id} close={() => setImportOpen(false)} openBoard={openBoard} restoreFocus={importButton.current}/>}
    {mermaidTrigger && <Dialog title="Importer un diagramme Mermaid" icon="connector" wide restoreFocus={mermaidTrigger} dismissible={!nativeImporting} onClose={() => setMermaidTrigger(null)}>
      {MermaidImport ? <MermaidImport close={() => setMermaidTrigger(null)} setImporting={setNativeImporting} create={importNativeBoard}/>
        : mermaidLoadError ? <p className="form-error" role="alert">Le module d’import n’a pas pu être chargé. Rechargez la page pour réessayer.</p>
          : <p className="field-hint" role="status">Chargement de l’import…</p>}
    </Dialog>}
    {officeImport && <Dialog title={officeImport.format === 'powerpoint' ? 'Importer une présentation PowerPoint'
      : officeImport.format === 'drawio' ? 'Importer un dessin Draw.io' : 'Importer un dessin Visio'}
      icon={officeImport.format === 'powerpoint' ? 'play' : 'connector'} wide restoreFocus={officeImport.trigger} dismissible={!nativeImporting} onClose={() => setOfficeImport(null)}>
      {OfficeBoardImport ? <OfficeBoardImport key={officeImport.format} format={officeImport.format} close={() => setOfficeImport(null)} setImporting={setNativeImporting} create={importNativeBoard}/>
        : officeImportLoadError ? <p className="form-error" role="alert">Le module d’import n’a pas pu être chargé.</p>
          : <p className="field-hint" role="status">Chargement de l’import…</p>}
    </Dialog>}
    {pdfImportTrigger && <Dialog title="Importer un PDF" icon="upload" wide restoreFocus={pdfImportTrigger}
      dismissible={!nativeImporting} onClose={() => setPdfImportTrigger(null)}>
      {PdfBoardImport ? <PdfBoardImport close={() => setPdfImportTrigger(null)} setImporting={setNativeImporting} create={importNativeBoard}/>
        : pdfImportLoadError ? <p className="form-error" role="alert">Le module d’import PDF n’a pas pu être chargé.</p>
          : <p className="field-hint" role="status">Chargement de l’import PDF…</p>}
    </Dialog>}
    {diagramBatch && <Dialog title="Importer des diagrammes en lot" icon="upload" wide restoreFocus={diagramBatch.trigger}
      dismissible={!nativeImporting} onClose={() => {
        if (cancelDiagramBatch.current) cancelDiagramBatch.current();
        else setDiagramBatch(null);
      }}>
      {DiagramBatchImport ? <DiagramBatchImport destination={diagramBatch.destination} close={() => setDiagramBatch(null)}
        cancelRef={cancelDiagramBatch} setImporting={setNativeImporting} create={importDiagramBatch} abandon={abandonDiagramBatch}/>
        : diagramBatchLoadError ? <p className="form-error" role="alert">Le module d’import en lot n’a pas pu être chargé. Rechargez la page pour réessayer.</p>
          : <p className="field-hint" role="status">Chargement de l’import…</p>}
    </Dialog>}
    {inboxOpen && <InboxDialog inbox={inbox} close={() => setInboxOpen(false)}/>}
    {identity?.enabled && !identity.linked && identityTrigger && <Dialog title="Associer une identité d’organisation" icon="link" restoreFocus={identityTrigger} onClose={() => setIdentityTrigger(null)}>
      <IdentityLinkForm onCancel={() => setIdentityTrigger(null)}/>
    </Dialog>}
    {identity?.enabled && identity.linked && identityVerificationTrigger && <Dialog title="Vérifier l’identité d’organisation" icon="link"
      restoreFocus={identityVerificationTrigger} onClose={() => setIdentityVerificationTrigger(null)}>
      <IdentityVerificationForm accountId={user.id} canRedirect={() => !nativeImporting && !busy && canRedirectForIdentity()}
        onCancel={() => setIdentityVerificationTrigger(null)}/>
    </Dialog>}
    {sessionsTrigger && <Dialog title="Sessions du compte" icon="settings" restoreFocus={sessionsTrigger} onClose={() => setSessionsTrigger(null)}>
      <AccountSessions request={request}/>
    </Dialog>}
    {searchTrigger && <Dialog title="Rechercher dans les contenus" icon="search" restoreFocus={searchTrigger} onClose={() => setSearchTrigger(null)}>
      <LibrarySearch accountId={user.id} request={request} open={openSearchResult}/>
    </Dialog>}
    {archiveTrigger && <Dialog title="Tableaux archivés" icon="trash" restoreFocus={archiveTrigger} onClose={() => setArchiveTrigger(null)}>
      <ArchiveLibrary request={request} openBoard={openBoard}/>
    </Dialog>}
  </div>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const nativeBoardFileLimit = 15 * 1024 * 1024;
const nativeBoardFormat = 'canevif-board';

function readBoardImport(input: unknown) {
  if (!isRecord(input) || typeof input.name !== 'string') {
    throw new Error('Sélectionnez un export JSON de Canevif contenant le nom et les objets du tableau.');
  }
  const richScene = nativeRichTextImportScene(input);
  const scene = richScene ?? input;
  if (!Array.isArray(scene.objects)) {
    throw new Error('Sélectionnez un export JSON de Canevif contenant le nom et les objets du tableau.');
  }
  const name = input.name.trim();
  if (!name || name.length > 120) throw new Error('Le nom du tableau doit contenir entre 1 et 120 caractères.');
  if (scene.objects.length > 10_000) throw new Error('Le fichier contient plus de 10 000 objets.');
  const description = scene.description;
  if (description != null && (typeof description !== 'string' || description.trim().length > 2000)) throw new Error('La description du tableau doit contenir au plus 2 000 caractères.');
  const boardStatus = scene.status;
  if (boardStatus != null && !isBoardStatus(boardStatus)) throw new Error('Le statut du tableau est invalide.');
  const background = scene.background;
  if (background !== undefined && !isBoardBackground(background)) throw new Error('Le fond du tableau est invalide.');
  const presentationSequence = scene.presentationSequence;
  if (presentationSequence !== undefined && (!Array.isArray(presentationSequence) || presentationSequence.length > 10_000)) {
    throw new Error('L’ordre de présentation est invalide.');
  }
  const timelineMilestones = scene.timelineMilestones;
  if (timelineMilestones !== undefined && (!Array.isArray(timelineMilestones) || timelineMilestones.length > timelineMilestoneLimit
    || timelineMilestones.some(entry => !isRecord(entry) || !['id', 'date', 'title', 'color'].every(key => typeof entry[key] === 'string')))) {
    throw new Error('La liste des jalons est invalide.');
  }

  const identifiers = new Set<string>();
  for (const [index, object] of (scene.objects as unknown[]).entries()) {
    if (!isRecord(object) || typeof object.id !== 'string' || !object.id ||
        typeof object.type !== 'string' || !Object.hasOwn(objectLabels, object.type) ||
        !['x', 'y', 'w', 'h'].every(key => typeof object[key] === 'number' && Number.isFinite(object[key]))) {
      throw new Error(`L’objet ${index + 1} du tableau est invalide.`);
    }
    if (identifiers.has(object.id)) throw new Error(`L’objet ${index + 1} réutilise un identifiant du tableau.`);
    identifiers.add(object.id);
  }
  const objects = scene.objects as BoardObject[];
  const tableFields = normalizeTableFieldArchive(scene.tableFields, objects, scene.tableFormulas, scene.tableRowLayouts);
  const contents = { objects, ...(tableFields && portableTableFields(tableFields)), ...(description !== undefined ? { description } : {}), ...(background !== undefined ? { background } : {}),
    ...(boardStatus !== undefined ? { status: boardStatus } : {}), ...(presentationSequence !== undefined ? { presentationSequence } : {}),
    ...(timelineMilestones !== undefined ? { timelineMilestones } : {}) };
  if (!richScene) return { name, ...contents };
  const textFormats = normalizeNativeRichTextFormats(richScene.textFormats, objects, { shapeLabels: true });
  const tableTextFormats = Object.hasOwn(richScene, 'tableTextFormats')
    ? normalizeNativeTableTextFormats(richScene.tableTextFormats, objects, tableFields) : [];
  const archiveScene = { ...contents, textFormats, ...(tableTextFormats.length && { tableTextFormats }),
    ...(richScene.revision !== undefined && { revision: richScene.revision }) };
  if (input.version === 3) {
    const gridAreas = normalizeNativeGridAreas(richScene.gridAreas, objects);
    return { format: nativeBoardFormat, version: 3 as const, name, scene: { ...archiveScene, gridAreas } };
  }
  return { format: nativeBoardFormat, version: 2 as const, name, scene: archiveScene };
}

function BoardImportDialog({ accountId, close, openBoard, restoreFocus }: {
  accountId: string; close: () => void; openBoard: (id: string) => void; restoreFocus: HTMLButtonElement | null;
}) {
  const [phase, setPhase] = useState<'reading' | 'importing' | null>(null);
  const [error, setError] = useState('');
  const importAttempt = useRef<string | undefined>(undefined);
  const busy = phase !== null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const file = new FormData(event.currentTarget).get('file');
    setError('');
    if (!(file instanceof File) || !file.size) { setError('Sélectionnez un fichier JSON à importer.'); return; }
    if (file.size > nativeBoardFileLimit) { setError('Le fichier dépasse la limite de 15 Mo.'); return; }

    setPhase('reading');
    try {
      const contents = await file.text();
      let input: unknown;
      try { input = JSON.parse(contents.replace(/^\uFEFF/, '')); }
      catch { throw new Error('Le fichier n’est pas un document JSON valide.'); }
      const boardData = readBoardImport(input);
      setPhase('importing');
      importAttempt.current ??= crypto.randomUUID();
      const archive = 'scene' in boardData ? boardData.scene : undefined;
      const formatted = new Set(archive?.textFormats.map(({ objectId }) => objectId));
      const shapeLabels = archive?.objects.some(object => richTextShapeLabel(object) && formatted.has(object.id));
      const { board } = await request<{ board: BoardSummary }>('/boards/import', 'POST', { ...boardData, importId: importAttempt.current },
        AbortSignal.timeout(15_000), { 'X-MonApp-Account': accountId,
          ...(shapeLabels && { 'X-MonApp-Native-Archive-Shape-Labels': '1' }),
          ...(archive?.tableTextFormats?.length && { 'X-MonApp-Native-Archive-Cell-Formats': '1' }) });
      openBoard(board.id);
    } catch (error) { setError(errorText(error)); }
    finally { setPhase(null); }
  }

  return <Dialog title="Importer un tableau" icon="upload" onClose={close} dismissible={!busy} restoreFocus={restoreFocus}>
    <p className="dialog-subtitle">Choisissez un export JSON de Canevif de 15 Mo maximum. Le nouveau tableau sera privé.</p>
    <form className="stack-form" onSubmit={submit}>
      <label>Fichier JSON<input name="file" type="file" accept=".json,application/json" data-testid="board-import-file" required autoFocus disabled={busy} onChange={() => {
        importAttempt.current = undefined;
        setError('');
      }} /></label>
      {phase && <p className="field-hint" role="status">{phase === 'reading' ? 'Lecture du fichier…' : 'Création du tableau…'}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" disabled={busy} onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy}>Importer</button>
      </div>
    </form>
  </Dialog>;
}

type LocaleStatus = 'connecting' | 'live' | 'offline';
type Panel = 'outline' | 'properties' | 'comments' | 'discussion' | 'history' | 'workshop';
type StickyInformationTarget = { id: string; observedRevision: number; connection: WebSocket; role: Role };
type StickyInformation = { revision: number; note: { id: string; type: 'sticky'; text: string }; editor: NoteEditor | null };
type ImageCropLease = { scope: string; connection: WebSocket; role: Role };
type ImageCropTarget = { object: BoardObject; lease: ImageCropLease; controller: AbortController; trigger?: HTMLElement };
type ImageCropSource = { originalUrl: string; pixelWidth: number; pixelHeight: number; crop: ImageCropRect; proof: string; version: number | null };
type ImageCropCommand = { proof: string; crop: ImageCropRect; outputUrl: string } | { action: 'undo' | 'redo'; previousId: string };
type ImageCropReceipt = { requestId: string; objectId: string; generation: number; revision: number; version: number | null;
  action: 'crop' | 'undo' | 'redo' };
type ConnectorAttachmentEnd = 'from' | 'to';
type ConnectorAttachmentInput = { action: 'reattach'; connectorId: string; observedRevision: number; end: ConnectorAttachmentEnd;
  destinationId: string; anchor: string } | { action: 'undo' | 'redo'; previousRequestId: string };
type ConnectorAttachmentReceipt = { requestId: string; connectorId: string; revision: number };
type OutlineFocus = 'heading' | 'search';
type DialogMode = 'share' | 'rename' | 'details' | 'appearance' | 'canvas-navigation' | 'cover' | 'classification' | 'space-move' | 'accessibility' | 'sticky-batch' | 'sticky-sketch' | 'board-mermaid' | 'board-drawio' | 'org-chart' | 'note-cluster' | 'note-summary' | 'archive' | 'shortcuts' | 'commands' | 'export-commands' | 'object-link' | 'quick-destination' | 'sticky-tags' | 'sticky-information' | 'synced-copy' | 'synced-marker' | 'synced-navigation' | 'shapes' | 'image-crop' | 'connector-attachment' | 'wireframe' | 'brushes' | 'kanban' | 'timeline' | 'card-table' | 'expanded-grid' | 'excel-grid' | 'word-document' | 'code-block' | 'document' | 'chart' | 'chart-from-grid' | 'comment-preferences' | 'attachments' | 'prototype' | 'save-version' | 'preview-version' | 'shared-replay' | 'restore-version' | 'start-view' | 'presenter-notes' | 'presentation-sequence' | 'presentation-outline' | 'presentation-handoff' | 'frame-stage' | 'people' | 'reactions' | 'breakouts' | 'inbox' | 'read-grants' | 'note-grants' | 'live-embed';
type NoteTagsDialog = { id: string; scope: string; connection: WebSocket; epoch: number; token: symbol; error?: string };
type OperationBody = BoardOperation extends infer Operation ? Operation extends BoardOperation ? Omit<Operation, 'id'> : never : never;

type NoteClusterReceipt = { requestId: string; frameId: string; firstRevision: number; lastRevision: number };
type NoteClusterDirection = 'undo' | 'redo';
type NoteClusterTransport = {
  'note-clusters': { input: NoteClusterInput; preview: NoteClusterPreview };
  'note-color-clusters': { input: NoteColorClusterInput; preview: NoteColorClusterPreview };
  'note-tag-clusters': { input: NoteTagClusterInput; preview: NoteTagClusterPreview };
  'note-author-clusters': { input: NoteAuthorClusterInput; preview: NoteAuthorClusterPreview };
  'note-keyword-clusters': { input: NoteKeywordClusterInput; preview: NoteKeywordClusterPreview };
};
type NoteClusterEndpoint = keyof NoteClusterTransport;
const noteClusterNotice: Record<NoteClusterEndpoint, string> = {
  'note-clusters': 'Notes regroupées dans un cadre.',
  'note-color-clusters': 'Notes regroupées par couleur.',
  'note-tag-clusters': 'Notes regroupées par étiquette.',
  'note-author-clusters': 'Notes regroupées par auteur.',
  'note-keyword-clusters': 'Notes regroupées par mots-clés.',
};
type ConnectorStepIntent = { action: 'insert'; connectorId: string; observedRevision: number; anchor: string }
  | { action: 'undo' | 'redo'; previousRequestId: string };
type ConnectorAttachmentPreview = { source: BoardObject; patch: Partial<BoardObject> };
type ConnectorStepReceipt = { requestId: string; connectorId: string; stepId: string; lastRevision: number };
type BoardCameraCommand = CameraCommand & { propertyFocusFrom?: Element | null; keepRevealedBounds?: boolean };
type ConnectorStepAttempt = {
  input: ConnectorStepIntent & { requestId: string; draftScope: string };
  accept: (receipt: ConnectorStepReceipt, propertyFocusFrom: Element | null) => void;
  conflict?: (message: string) => void;
};
type LayerStepCommand = { guard: LayerStepGuard; draftScope: string; pair: [number, number] };

interface HistoryEntry {
  layerStep?: LayerStepCommand;
  redo: OperationBody[];
  undo: OperationBody[];
  atomic: boolean;
  order: number;
  afterRevision?: number;
  copiedStyle?: true;
  connectedShape?: ConnectedShapeGuard;
  connectorStep?: { requestId: string; draftScope: string };
  connectorAttachment?: { requestId: string; draftScope: string; connectorId: string };
  stickyLockBatch?: { draftScope: string; items: StickyLockTarget[] };
  stickyUnlockAll?: { draftScope: string; requestId: string };
  tableIndependentCopy?: { draftScope: string; requestId: string; objectId: string };
  pictogramSeries?: PictogramSeries;
  imageCrop?: { draftScope: string; requestId: string; objectId: string };
  workshopShapeCopy?: { requestId: string; draftScope: string; sourceIds: string[]; observedRevision: number; mixed?: true; paste?: true };
  objectConversion?: { requestId: string; draftScope: string; objectId: string; type: ConversionObject['type'];
    previousType: ConversionObject['type']; shapeTargetConversion?: true };
  noteCluster?: { requestId: string; draftScope: string; endpoint: NoteClusterEndpoint };
  gridArea?: { draftScope: string; plan: GridAreaPlan; noteChange?: GridAreaNoteChange };
  richText?: { objectId: string; observedRevision: number; draftScope: string; before: RichTextValue; after: RichTextValue };
  richCell?: { draftScope: string; op: BoardRichCellOperation; originalRevision: number; previousRevision?: number };
  richSelection?: { kind: 'create' | 'delete'; scene: ClipboardScene; scope: string; cutGrid?: true; cutSketch?: true; localRecovery?: true };
}
type ConversionOptions = { direction?: 'undo' | 'redo'; history?: HistoryEntry; destination?: ConversionObject['type'] };
type ConversionAttempt = { input: BoardObjectConversionInput; order: number; options: ConversionOptions };
type TableIndependentCopyAttempt = {
  command: TableIndependentCopyCommand;
  objectId: string;
  order: number;
  history?: HistoryEntry;
  selection: object;
  connection?: WebSocket;
  timer?: number;
};
type RichTextValue = { text: string | null; format: BoardLabelTextFormat | null };
type RichTextReceipt = RichTextValue & { revision: number };
type RichTextConflict = 'rich_text_changed' | 'object_replaced' | 'object_not_found';
type RichTextIntent = 'draft' | 'undo' | 'redo';
type RichTextAttempt = {
  scope: string; op: BoardRichTextOperation; before: RichTextValue; after: RichTextValue; intent: RichTextIntent; order: number;
};
type RichTextWrite = { attempt: RichTextAttempt; timer: number; finish: (result?: RichTextReceipt | RichTextConflict) => void };
type RichCellResult = { revision: number; previousRevision?: number } | 'blocked' | 'conflict' | 'retry';
type RichCellWrite = { op: BoardRichCellOperation; timer: number; finish: (result: RichCellResult) => void };
const richTextConflictNotice: Record<RichTextConflict, string> = {
  rich_text_changed: 'Le texte ou sa mise en forme a changé.',
  object_replaced: 'L’objet d’origine a été remplacé.',
  object_not_found: 'L’objet d’origine a été supprimé.',
};
const emptyRichTextFormats: ReadonlyMap<string, BoardLabelTextFormat> = new Map();
const emptyTextBackgrounds: ReadonlyMap<string, string> = new Map();
const emptyTableTextFormats: ReadonlyMap<string, BoardCellTextFormat> = new Map();
const staleRichSelectionCodes = new Set(['rich_text_changed', 'object_replaced', 'object_not_found', 'object_exists', 'synced_copy_read_only']);
const gridClipboardUnavailable = 'Ce serveur ne permet pas de coller ou de dupliquer une zone en grille.';
const gridCutUnavailable = 'Ce serveur ne permet pas de couper une zone en grille.';
const gridNoteAppearanceUnavailable = 'Reconnectez-vous à une version qui conserve cette apparence de post-it en grille.';
const sketchCutUnavailable = 'Ce serveur ne permet pas de couper ou de rétablir les post-it avec un croquis.';
const sameRichTextFormat = (a: BoardLabelTextFormat | null, b: BoardLabelTextFormat | null) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);
const sameRichTextValue = (a: RichTextValue, b: RichTextValue) => a.text === b.text && sameRichTextFormat(a.format, b.format);
const hasRichTextLink = (format: BoardLabelTextFormat | null) => format?.label.runs?.some(run => run.link !== undefined) === true;

function selectionWithTextFormats(objects: BoardObject[], state: SyncState): ClipboardScene {
  const textFormats = objects.flatMap(object => {
    const format = state.richTextFormats.get(object.id);
    return format ? [{ objectId: object.id, format }] : [];
  });
  const scene = { objects, textFormats };
  if ((textFormats.length > 0 || objects.some(object => object.type === 'sticky' || object.type === 'text'))
      && (!state.richTextLists || !state.richTextLinks)) {
    throw new Error('Rouvrez le tableau avec une version compatible pour vérifier la mise en forme de la sélection.');
  }
  if (hasShapeTextFormats(scene) && !supportsShapeLabels(state)) {
    throw new Error('Ce serveur ne peut pas conserver la mise en forme des libellés de formes.');
  }
  const containsGrid = objects.some(isGridArea);
  const containsSketch = containsStickySketch(objects);
  if (containsSketch && objects.some(object => object.type === 'table'
    && (!state.richTextCells || state.tableTextFormats.has(object.id)))) {
    throw new Error('Ce transfert ne conserve pas les formats de cellule. Retirez les tableaux concernés pour transférer le croquis.');
  }
  if (objects.some(object => state.richTextAttempt?.op.objectId === object.id)
    || (textFormats.length || containsGrid || containsSketch) && (!state.ready || objects.some(object => state.pendingByObject.has(object.id)))) {
    if (containsGrid) throw new Error('Attendez la synchronisation de la zone en grille avant de la copier.');
    if (containsSketch) throw new Error('Attendez la synchronisation du croquis avant de le copier.');
    throw new Error('Attendez la synchronisation avant de copier la mise en forme de la sélection.');
  }
  return scene;
}

function richSelectionDeletionOrder(objects: BoardObject[], cutGrid = false) {
  const ordered = [...objects].reverse();
  return cutGrid ? ordered : ordered.sort((left, right) => Number(isCardMirror(right)) - Number(isCardMirror(left)));
}

function richSelectionDeleteOperations(ordered: BoardObject[], gridCreation?: HistoryEntry) {
  if (!gridCreation) return ordered.map(object => newOperation({ kind: 'delete', objectId: object.id }));
  const generations = new Map(gridCreation.undo.flatMap(body => body.kind === 'delete' && body.expectedCreatedRevision !== undefined
    ? [[body.objectId, body.expectedCreatedRevision] as const] : []));
  return ordered.map(object => {
    const expectedCreatedRevision = generations.get(object.id);
    if (expectedCreatedRevision === undefined) throw new Error('La création de cette zone en grille n’a pas été confirmée.');
    return newOperation({ kind: 'delete', objectId: object.id, expectedCreatedRevision });
  });
}

interface PendingCompletion {
  pictogramSeries?: PictogramSeries;
  accept?: (revision: number) => void;
  reject?: (message?: string, code?: string) => void;
  notifyScopeLoss?: boolean;
  waitForCommit?: boolean;
}
type StickyFollower = { scope: string; sourceText: string; operationId: string; noteId: string };
type GridStickyFollower = {
  scope: string;
  areaId: string;
  requestId: string;
  noteId: string;
  plan: GridAreaPlan;
  order?: number;
  receipt?: GridAreaReceipt;
  createdRevision?: number;
  replaced?: true;
};
interface RecoveryAttempt { scope: string; order: number; committed: boolean; canReveal: () => boolean }
const connectedShapeDirections = [
  ['right', 'À droite'], ['down', 'En dessous'], ['left', 'À gauche'], ['up', 'Au-dessus'],
] as const satisfies readonly (readonly [ConnectedShapeDirection, string])[];
type BoardParticipant = Pick<Presence, 'userId' | 'name'>;
type BoardPeer = BoardParticipant & Pick<Presence, 'color'>;
const emptyPeerRoster: readonly BoardPeer[] = [];

function samePeerRoster(before: readonly BoardPeer[], next: readonly Presence[]) {
  return before.length === next.length && before.every((peer, index) => {
    const current = next[index];
    return peer.userId === current.userId && peer.name === current.name && peer.color === current.color;
  });
}
type TimedReaction = BoardReaction & { expiresAt: number };
type NoteDragProof = { observedRevision: number; sources: string[] };
type RichSelectionBatch = ({ kind: 'create'; scene: ClipboardScene; expectedDeletions?: { objectId: string; revision: number }[]; noteDrag?: NoteDragProof }
  | { kind: 'delete'; scene: ClipboardScene; observedRevision: number; requireRecovery?: true; cutGrid?: true; workshopCopyUndo?: string }) & {
  localRecovery?: true; cutSketch?: true;
};
interface PendingBatch extends PendingCompletion {
  layerStep?: LayerStepCommand;
  operations: BoardOperation[];
  connectedShape?: ConnectedShapeGuard;
  richSelection?: RichSelectionBatch;
  gridCopySent?: true;
  remaining: number;
  retryAt?: number;
}

function atomicBatchMessage(id: string, operations: BoardOperation[], draftScope?: string, connectedShape?: ConnectedShapeGuard,
  richSelection?: RichSelectionBatch, layerStep?: LayerStepCommand) {
  if (layerStep) return JSON.stringify({ type: 'op-batch-layer-step', id, draftScope, operations, layerStep: layerStep.guard });
  const gridAreas = richSelection?.scene.gridAreas;
  if (richSelection?.kind === 'create') return JSON.stringify({
    type: richSelection.noteDrag ? noteDragBatchType
      : richSelection.cutSketch ? 'op-batch-restore-cut-with-sketches' : richSelection.localRecovery ? 'op-batch-restore-removed-with-text-formats'
      : gridAreas?.length ? 'op-batch-create-grid-areas' : 'op-batch-create-rich-text', id, draftScope, operations,
    textFormats: richSelection.scene.textFormats,
    ...(richSelection.noteDrag && { noteDrag: richSelection.noteDrag }),
    ...(gridAreas?.length && { gridAreas }),
    ...(richSelection.expectedDeletions && { expectedDeletions: richSelection.expectedDeletions }) });
  if (richSelection?.kind === 'delete') return JSON.stringify({
    type: richSelection.cutSketch ? 'op-batch-cut-with-sketches' : richSelection.localRecovery ? 'op-batch-remove-with-text-formats'
      : richSelection.cutGrid ? 'op-batch-cut-grid-areas'
      : gridAreas?.length ? 'op-batch-delete-grid-areas' : 'op-batch-delete-rich-text', id, draftScope, operations,
    expectedScene: { ...richSelection.scene, observedRevision: richSelection.observedRevision,
      ...(richSelection.requireRecovery && { requireRecovery: true }),
      ...(richSelection.workshopCopyUndo && { workshopCopyUndo: richSelection.workshopCopyUndo }) } });
  if (connectedShape) return JSON.stringify({ type: connectedShapeBatchType, id, operations, draftScope, connectedShape });
  if (operations.every(isFrameDrop)) {
    const witnesses = new Map<string, FrameDropGuard['frames'][number]>();
    const members = operations.map(({ id, objectId, patch, expectedFrameLayout: { x, y, parentId, drop } }) => {
      for (const frame of drop.frames) witnesses.set(frame.id, frame);
      return { id, objectId, patch: { ...patch, frameParentId: patch.frameParentId === undefined ? parentId : patch.frameParentId },
        expected: { x, y, parentId, w: drop.w, h: drop.h, rotation: drop.rotation, groupId: drop.groupId } };
    });
    return JSON.stringify({ type: 'op-batch-frame-drop', id, draftScope,
      observedRevision: operations[0].expectedFrameLayout.drop.observedRevision, frames: [...witnesses.values()], operations: members });
  }
  const kind = operations[0].kind;
  const type = operations.some(isImageSizeEdit) ? imageSizeBatchType : kind === 'update' ? 'op-batch' : `op-batch-${kind}`;
  return JSON.stringify({ type, id, operations, draftScope });
}
interface SyncState {
  objects: Map<string, BoardObject>;
  objectsDirty: boolean;
  framesDirty: boolean;
  positionEdits: Set<string> | null;
  publishedObjects: BoardObject[];
  publishedIndices: Map<string, number>;
  revision: number;
  pending: Map<string, BoardOperation>;
  editorUnlockNeedsCommit: boolean;
  facilitatorLockShapes: boolean;
  connectedShapeActions: boolean;
  connectorStepActions: boolean;
  stickyResizeBatches: boolean;
  stickyFillBatches: boolean;
  stickyTextSizeBatches: boolean;
  stickyTypographyBatches: boolean;
  stickyAppearance: boolean;
  shapeRotation: boolean;
  labelRotation: boolean;
  textResize: boolean;
  presentationOutline: boolean;
  presentationOutlineOrder: boolean;
  presentationOutlineParagraphs: boolean;
  presentationOutlineFocus: boolean;
  presentationOutlineParagraphFocus: boolean;
  stickySketches: boolean;
  stickySketchClipboard: boolean;
  workshopShapeCopy: boolean;
  workshopShapeBatch: boolean;
  workshopShapeBatchMixed: boolean;
  workshopShapePaste: boolean;
  stickyLockBatches: boolean;
  stickyUnlockAll: boolean;
  imageSizeBatches: boolean;
  pictogramColors: boolean;
  pictogramSeries: Map<string, PictogramSeries>;
  layerStepBatches: boolean;
  tableIndependentCopies: boolean;
  objectTypeConversions: boolean;
  objectShapeConversions: boolean;
  objectShapeConversionTargets: boolean;
  objectShapeParagraphs: boolean;
  frameAppearance: boolean;
  frameObjectDrops: boolean;
  frameObjectDropBatches: boolean;
  gridAreas: boolean;
  gridAreaNoteCreation: boolean;
  gridAreaRoundNotes: boolean;
  gridAreaNoteAppearance: boolean;
  gridAreaCopyBatches: boolean;
  gridAreaCutBatches: boolean;
  frameDropsSent: Set<string>;
  diagramMoves: boolean;
  diagramMovesSent: Set<string>;
  documentMerges: boolean;
  prototypeBranchAnd: boolean;
  richTextTypes: readonly BoardRichTextLabelType[];
  richTextLists: boolean;
  richTextLinks: boolean;
  richCopyBatches: boolean;
  noteDragCopies: boolean;
  objectDragCopies: boolean;
  richDeleteBatches: boolean;
  richTextCells: boolean;
  richTextCellLists: boolean;
  richTextCellLinks: boolean;
  tableTextFormats: ReadonlyMap<string, BoardCellTextFormat>;
  publishedTableTextFormats: ReadonlyMap<string, BoardCellTextFormat>;
  richCellWrite?: RichCellWrite;
  richTextFormats: ReadonlyMap<string, BoardLabelTextFormat>;
  publishedRichTextFormats: ReadonlyMap<string, BoardLabelTextFormat>;
  textBackgrounds: ReadonlyMap<string, string>;
  publishedTextBackgrounds: ReadonlyMap<string, string>;
  textBackgroundEdits: boolean;
  richTextEpoch: number;
  richTextWrite?: RichTextWrite;
  richTextAttempt?: RichTextAttempt;
  richTextLocalCreations: Map<string, { operationId: string; revision: number }>;
  awaitingCommit: Set<string>;
  pendingByObject: Map<string, Map<string, BoardOperation>>;
  pendingBatches: Map<string, PendingBatch>;
  batchByOperation: Map<string, string>;
  pendingCompletions: Map<string, PendingCompletion>;
  historyOrder: number;
  sent: Set<string>;
  retryAt: Map<string, number>;
  draftStatus: Map<string, 'writing' | 'saved'>;
  recovered: Set<string>;
  formulaDrafts: Set<string>;
  relationDrafts: Set<string>;
  outbox: BoardOutbox | null;
  draftScope?: string;
  writeAllowed: boolean;
  tableFieldEdits: boolean;
  tableRowFormulas: boolean;
  tableRowRelations: boolean;
  nativeTableFieldArchive: boolean;
  nativeGridAreaArchive: boolean;
  peers: readonly BoardPeer[];
  ready: boolean;
  readyPublished: boolean;
  terminal: boolean;
}

type PrototypeScene = { epoch: number; incarnations: ReadonlyMap<string, number> };
const emptyPrototypeScene: PrototypeScene = { epoch: 0, incarnations: new Map() };
type BoardScene = { objects: BoardObject[]; positionChanges?: ScenePositionChanges; prototype?: PrototypeScene;
  textBackgrounds?: ReadonlyMap<string, string>;
  richTextFormats?: ReadonlyMap<string, BoardLabelTextFormat>; tableTextFormats?: ReadonlyMap<string, BoardCellTextFormat>;
  observedRevision?: number };

function finishRichTextWrite(state: SyncState, result?: RichTextReceipt | RichTextConflict, { retainAttempt = false } = {}) {
  const write = state.richTextWrite;
  if (!write) return;
  state.richTextWrite = undefined;
  if (!retainAttempt && state.richTextAttempt === write.attempt) state.richTextAttempt = undefined;
  window.clearTimeout(write.timer);
  write.finish(result);
}

function finishRichCellWrite(state: SyncState, result: RichCellResult) {
  const write = state.richCellWrite;
  if (!write) return;
  state.richCellWrite = undefined;
  window.clearTimeout(write.timer);
  write.finish(result);
}

function confirmedRichCell(state: SyncState, op: BoardRichCellOperation, fields: TableFieldState | undefined) {
  const object = state.objects.get(op.objectId);
  if (object?.type !== 'table' || fields?.generation !== op.expectedTableFields.generation || !fields.rowLayout || !fields.fields) return false;
  const row = fields.rowLayout.ids.indexOf(op.rowId);
  const column = fields.fields.findIndex(field => field.id === op.columnId && field.kind === 'text' && !field.formula);
  if (row < 0 || column < 0 || parseTableText(object.text)[row + 1]?.[column] !== op.text) return false;
  const entry = state.tableTextFormats.get(op.objectId)?.cells.find(cell => cell.rowId === op.rowId && cell.columnId === op.columnId);
  return sameRichTextFormat(entry ? { version: 1, label: entry.format } : null, op.textFormat);
}

function supportsRichCellFormat(operation: BoardRichCellOperation | undefined, lists: boolean, links: boolean) {
  return (lists || !(operation?.expectedTextFormat?.label.list || operation?.textFormat?.label.list))
    && (links || !(hasRichTextLink(operation?.expectedTextFormat ?? null) || hasRichTextLink(operation?.textFormat ?? null)));
}

function richTextScopeKey(state: SyncState) {
  return state.draftScope && state.richTextTypes.length ? JSON.stringify([state.draftScope, state.richTextEpoch]) : undefined;
}

function richTextShapeLabel(object: BoardObject | undefined): object is BoardObject & { type: 'rect' | 'ellipse' } {
  return object?.type === 'rect' || object?.type === 'ellipse';
}

function richTextLabel(object: BoardObject | undefined): object is BoardObject & { type: BoardRichTextLabelType } {
  return object?.type === 'sticky' || object?.type === 'text' || richTextShapeLabel(object);
}

function supportsShapeLabels(state: SyncState) {
  return richTextShapeLabelTypes.every(type => state.richTextTypes.includes(type));
}

function hasShapeTextFormats(scene: ClipboardScene) {
  if (!scene.textFormats.length) return false;
  const formattedIds = new Set(scene.textFormats.map(entry => entry.objectId));
  return scene.objects.some(object => richTextShapeLabel(object) && formattedIds.has(object.id));
}

function missingShapeFormats(objects: readonly BoardObject[], known: { has: (id: string) => boolean },
  confirmed: ReadonlySet<string>) {
  return objects.some(object => richTextShapeLabel(object) && known.has(object.id) && !confirmed.has(object.id));
}
type NoteSummaryBinding = { ids: string[]; notes?: BoardObject[]; scope: string; epoch: number };

function confirmedSummaryNotes(sync: SyncState, ids: string[]) {
  if (!ids.length || ids.length > maximumSummaryNotes) return undefined;
  const notes: BoardObject[] = [];
  for (const id of ids) {
    const note = sync.objects.get(id);
    if (note?.type !== 'sticky' || sync.pendingByObject.has(id)) return undefined;
    notes.push(note);
  }
  return notes;
}

const tools: Array<{ id: Tool; icon: IconName; label: string; shortcut: string }> = [
  { id: 'select', icon: 'select', label: 'Sélection', shortcut: 'V' }, { id: 'hand', icon: 'hand', label: 'Déplacer la vue', shortcut: 'H' },
  { id: 'sticky', icon: 'note', label: 'Note', shortcut: 'N' }, { id: 'text', icon: 'text', label: 'Texte', shortcut: 'T' },
  { id: 'rect', icon: 'rectangle', label: 'Rectangle', shortcut: 'R' }, { id: 'ellipse', icon: 'ellipse', label: 'Ellipse', shortcut: 'O' },
  { id: 'connector', icon: 'connector', label: 'Connecteur', shortcut: 'L' }, { id: 'pen', icon: 'pen', label: 'Crayon', shortcut: 'P' },
  { id: 'frame', icon: 'frame', label: 'Cadre', shortcut: 'F' },
];

const moreTools: Array<{ id: Tool; icon: IconName; label: string; shortcut?: string }> = [
  { id: 'line', icon: 'connector', label: 'Ligne' }, { id: 'arrow', icon: 'arrow', label: 'Flèche' },
  { id: 'card', icon: 'note', label: 'Carte' }, { id: 'table', icon: 'boards', label: 'Grille' },
  { id: 'code', icon: 'code', label: 'Bloc de code' },
  { id: 'document', icon: 'document', label: 'Document' },
  { id: 'chart', icon: 'chart', label: 'Graphique' },
  { id: 'highlight', icon: 'marker', label: 'Surligneur' }, { id: 'eraser', icon: 'eraser', label: 'Gomme', shortcut: 'E' },
  { id: 'laser', icon: 'laser', label: 'Pointeur laser' },
];
const commandTools = [...tools, ...moreTools];
const isDrawingTool = (tool: Tool | 'video') => tool === 'pen' || tool === 'highlight';
function workshopCanvasToolVisible(tool: Tool | 'video', drawing: boolean, shapes: boolean) {
  return (drawing || !isDrawingTool(tool)) && (shapes || !isWorkshopShapeTool(tool));
}
const workshopToolUnavailable = 'L’animateur a retiré cet outil pendant l’atelier.';
const dockAddTools = moreTools.filter(item => item.id === 'card' || item.id === 'table' || item.id === 'document');

const objectLabels: Record<BoardObject['type'], string> = {
  sticky: 'Note', rect: 'Rectangle', ellipse: 'Ellipse', text: 'Texte', pen: 'Tracé', line: 'Ligne', arrow: 'Flèche', frame: 'Cadre', image: 'Image', connector: 'Connecteur', card: 'Carte', table: 'Grille', code: 'Bloc de code', document: 'Document', chart: 'Graphique', video: 'Vidéo',
};
const objectIcons: Record<BoardObject['type'], IconName> = {
  sticky: 'note', rect: 'rectangle', ellipse: 'ellipse', text: 'text', pen: 'pen', line: 'connector', arrow: 'arrow', frame: 'frame', image: 'rectangle', connector: 'connector', card: 'note', table: 'boards', code: 'code', document: 'document', chart: 'chart', video: 'video',
};

const shapeOptions: Record<ShapeKind, string> = {
  rectangle: 'Rectangle', 'rounded-rectangle': 'Rectangle arrondi', ellipse: 'Ellipse', triangle: 'Triangle',
  diamond: 'Losange', hexagon: 'Hexagone', star: 'Étoile',
  parallelogram: 'Parallélogramme', trapezoid: 'Trapèze', pentagon: 'Pentagone', chevron: 'Chevron', octagon: 'Octogone', 'block-arrow': 'Flèche pleine',
  ...bpmnShapeLabels,
};
const shapeGroups: { label: string; values: ShapeKind[] }[] = [
  { label: 'Formes de base', values: ['rectangle', 'rounded-rectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'star'] },
  { label: 'Diagrammes', values: ['parallelogram', 'trapezoid', 'pentagon', 'chevron', 'octagon', 'block-arrow'] },
  { label: 'Processus BPMN', values: [...bpmnShapeKinds] },
];

function isShape(object: BoardObject) {
  return object.type === 'rect' || object.type === 'ellipse';
}

function shapeOf(object: BoardObject): ShapeKind {
  return object.shape ?? (object.type === 'ellipse' ? 'ellipse' : 'rounded-rectangle');
}

function objectLabel(object: BoardObject) {
  if (isMindMapNode(object)) return 'Nœud de carte mentale';
  if (isCardDependency(object)) return 'Dépendance de carte';
  if (isCardMirror(object)) return 'Carte synchronisée';
  return isShape(object) ? shapeOptions[shapeOf(object)] : objectLabels[object.type];
}

function defaultFontSize(object: BoardObject) {
  if (object.type === 'text') return 23;
  if (object.type === 'frame') return 14;
  return isConnectionLine(object) ? connectionLabelFontSize : 17;
}

function defaultTextColor(object: BoardObject) {
  return object.type === 'text' ? object.color ?? '#29263d' : object.type === 'frame' ? '#676581' : '#29263d';
}

function swatchPatch(type: BoardObject['type'], value: string): Extract<BoardOperation, { kind: 'update' }>['patch'] {
  if (type === 'text') return { textColor: value };
  if (type === 'pen' || type === 'arrow' || type === 'line' || type === 'connector') return { color: value, stroke: value };
  return { color: value, fill: value };
}

function SelectionMenuButton({ label, expanded, large, onActivate, icon = 'more', disabled }: {
  label: string;
  expanded: boolean;
  large: boolean;
  onActivate: (button: HTMLButtonElement) => void;
  icon?: IconName;
  disabled?: boolean;
}) {
  const touch = useRef<{ id: number; x: number; y: number; frame?: number; opened?: boolean } | null>(null);
  return <button type="button" className="selection-formatting__menu" data-touch-target={large || undefined} aria-label={label} title={label}
    aria-haspopup="menu" aria-expanded={expanded} aria-disabled={disabled || undefined}
    onPointerDown={event => {
      touch.current = !disabled && event.pointerType === 'touch' && event.isPrimary
        ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
    }}
    onPointerCancel={() => { touch.current = null; }}
    onPointerUp={event => {
      const press = touch.current;
      if (disabled || !press || press.id !== event.pointerId) return;
      const { clientX, clientY, currentTarget } = event;
      if (Math.hypot(clientX - press.x, clientY - press.y) > 12
        || !currentTarget.contains(document.elementFromPoint(clientX, clientY))) return;
      // Some engines omit the compatibility click immediately after a canvas gesture.
      press.frame = requestAnimationFrame(() => {
        if (touch.current !== press || !currentTarget.isConnected) return;
        press.frame = undefined;
        press.opened = true;
        onActivate(currentTarget);
      });
    }}
    onMouseDown={event => { if (touch.current?.opened) event.preventDefault(); }}
    onClick={event => {
      const press = touch.current;
      if (press?.frame !== undefined) {
        cancelAnimationFrame(press.frame);
        press.frame = undefined;
      }
      if (!disabled && (event.detail === 0 || !press?.opened)) onActivate(event.currentTarget);
    }}><Icon name={icon} size={18}/></button>;
}

function isCanvasFocusShortcut(event: KeyboardEvent) {
  return event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.isComposing
    && !event.getModifierState('AltGraph') && (event.key === '=' || event.code === 'Equal');
}

function StickyTextSizeInput({ value, fittedSize, commit, selection = false, mixed = false, busy = false }: {
  value?: number; fittedSize?: number; commit: (size: number) => void; selection?: boolean; mixed?: boolean; busy?: boolean;
}) {
  const [draft, setDraft] = useState<string>();
  return <input type="number" className="selection-formatting__font-size" min={8} max={128} step={1} inputMode="numeric"
    aria-label={selection ? 'Taille du texte des post-it sélectionnés' : 'Taille du texte de la note'}
    title="Saisir une taille de 8 à 128, puis appuyer sur Entrée"
    readOnly={busy} aria-disabled={busy || undefined}
    value={draft ?? value ?? ''} placeholder={mixed ? 'Mixte' : fittedSize === undefined ? 'Auto' : String(fittedSize)}
    onChange={event => setDraft(event.currentTarget.value)}
    onBlur={() => setDraft(undefined)}
    onKeyDown={event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      const field = event.currentTarget;
      if (!busy && !event.repeat && field.value && field.reportValidity() && field.valueAsNumber !== value) commit(field.valueAsNumber);
    }}/>;
}

function StyleToggle({ kind, pressed, disabled, change }: {
  kind: 'bold' | 'italic'; pressed: boolean | 'mixed'; disabled?: boolean; change: () => void;
}) {
  const title = kind === 'bold' ? 'Gras' : 'Italique';
  // Retain the selection and observed style from press. A peer can change either before click.
  const press = useRef<{ keyboard: boolean; change: () => void } | null>(null);
  return <button type="button" className={`selection-formatting__${kind}`} title={title}
    aria-label={`Mettre la sélection en ${title.toLowerCase()}`} aria-pressed={pressed} aria-disabled={disabled || undefined}
    onPointerDown={event => {
      if (event.isPrimary && event.button === 0) press.current = { keyboard: false, change };
    }}
    onPointerCancel={() => { press.current = null; }}
    onKeyDown={event => {
      if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) press.current = { keyboard: true, change };
    }}
    onBlur={() => { press.current = null; }}
    onClick={event => {
      const start = press.current;
      press.current = null;
      if (!disabled) (start && start.keyboard === (event.detail === 0) ? start.change : change)();
    }}>{kind === 'bold' ? 'G' : 'I'}</button>;
}

function SelectionFormatting({ object, color, update, rememberColor, focusCanvas, formatText, textBackgroundControl, noteActions, noteAppearance, sketchAction, frameControls, menuAction, noteFills, typography }: {
  object?: BoardObject;
  color: string;
  update: (patch: Extract<BoardOperation, { kind: 'update' }>['patch']) => boolean;
  rememberColor: (color: string) => void;
  focusCanvas: () => void;
  formatText?: () => void;
  textBackgroundControl?: ReactNode;
  noteActions?: ReactNode;
  noteAppearance?: ReactNode;
  sketchAction?: ReactNode;
  frameControls?: ReactNode;
  menuAction?: ReactNode;
  typography?: { bold: boolean | 'mixed'; italic: boolean | 'mixed'; pending: boolean;
    apply: <K extends StickyTypographyField>(field: K, value: NonNullable<BoardObject[K]>) => void };
  noteFills?: { activeColor: string | null; disabled: boolean; change: (value: string) => void };
}) {
  const activeColor = ((object?.type === 'text' ? object.textColor : object?.fill) ?? object?.color ?? color).toLowerCase();
  const bold = typography?.bold ?? (object?.fontWeight === 'bold');
  const italic = typography?.italic ?? (object?.fontStyle === 'italic');
  return <div className={`selection-formatting selection-formatting--member${noteActions ? ' selection-formatting--note' : ''}${frameControls ? ' selection-formatting--frame' : ''}`} role="group"
    aria-label={noteFills || typography || object && !object.locked ? 'Mise en forme de la sélection' : object ? 'Actions de la note verrouillée' : 'Commandes de la sélection'}
    aria-description={noteFills?.activeColor === null ? 'Les post-it sélectionnés ont des couleurs de fond différentes.' : undefined} onKeyDown={event => {
    if (!event.ctrlKey && !event.metaKey && !isCanvasFocusShortcut(event.nativeEvent)) event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      focusCanvas();
    }
  }}>
    {noteFills && <SelectionColorSwatches activeColor={noteFills.activeColor} disabled={noteFills.disabled} onChoose={noteFills.change}/>}
    {object && !object.locked && <SelectionColorSwatches activeColor={activeColor} onChoose={value => {
      if (update(swatchPatch(object.type, value))) rememberColor(value);
    }}/>}
    {(typography || object && !object.locked) && <div className="selection-formatting__text">
      <StyleToggle kind="bold" pressed={bold} disabled={typography?.pending}
        change={() => typography ? typography.apply('fontWeight', bold === true ? 'normal' : 'bold')
          : update({ fontWeight: bold ? 'normal' : 'bold' })}/>
      <StyleToggle kind="italic" pressed={italic} disabled={typography?.pending}
        change={() => typography ? typography.apply('fontStyle', italic === true ? 'normal' : 'italic')
          : update({ fontStyle: italic ? 'normal' : 'italic' })}/>
      {formatText && <button type="button" aria-label="Format du texte" title="Police, styles, listes et liens" onClick={formatText}>
        <Icon name="text" size={16}/>
      </button>}
    </div>}
    {textBackgroundControl}
    {noteActions && <div className="selection-formatting__note-actions">{noteActions}</div>}
    {noteAppearance}
    {sketchAction}
    {frameControls}
    {menuAction}
  </div>;
}

function foldSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
}

function mergeComment(comments: Comment[], comment: Comment) {
  const existing = comments.find(entry => entry.id === comment.id);
  if (!existing) return [...comments, comment];
  if ((existing.version ?? 0) > (comment.version ?? 0)) return comments;
  return comments.map(entry => entry.id === comment.id ? comment : entry);
}

function ignorePresence() {}

function objectIndex(objects: BoardObject[]) {
  return new Map(objects.map(object => [object.id, object]));
}

function operationObjectId(operation: BoardOperation) {
  return operation.kind === 'create' ? operation.object.id : operation.objectId;
}

function applyObjectOperation(existing: BoardObject | undefined, operation: BoardOperation) {
  if (operation.kind === 'create') return existing ?? operation.object;
  if (operation.kind === 'delete') return undefined;
  if (!existing) return undefined;
  const patch = operation.expectedTableFields ? { text: operation.patch.text } : operation.patch;
  const changedKeys = Object.keys(patch) as Array<keyof BoardObject & keyof typeof patch>;
  // Le remplacement à octets égaux invalide aussi les gestes liés à l’image précédente.
  return existing.type === 'image' && Object.hasOwn(patch, 'url') || changedKeys.some(key => !Object.is(existing[key], patch[key]))
    ? applyBoardObjectPatch(existing, patch)
    : existing;
}

function applyIndexedOperation(objects: Map<string, BoardObject>, operation: BoardOperation) {
  const id = operationObjectId(operation);
  const existing = objects.get(id);
  const next = applyObjectOperation(existing, operation);
  if (next !== existing) {
    if (next) objects.set(id, next);
    else objects.delete(id);
  }
  return { existing, next };
}

function positionOnly(operation: BoardOperation) {
  return operation.kind === 'update' && Object.keys(operation.patch).every(field => field === 'x' || field === 'y');
}

function markProjectionChanged(state: SyncState, existing?: BoardObject, next?: BoardObject, position = false) {
  if (next === existing) return;
  state.objectsDirty = true;
  if (next?.type === 'frame' || existing?.type === 'frame') state.framesDirty = true;
  if (position && existing && next && existing.id === next.id) state.positionEdits?.add(next.id);
  else state.positionEdits = null;
}

function invalidateProjection(state: SyncState) {
  state.objectsDirty = true;
  state.framesDirty = true;
  state.positionEdits = null;
}

function applyCardAssignees(state: SyncState, assignments: Map<string, string>) {
  for (const [id, object] of state.objects) {
    const assigneeId = assignments.get(id);
    if (!isCard(object) || (object.cardAssigneeId ?? undefined) === assigneeId) continue;
    const next = assigneeId ? { ...object, cardAssigneeId: assigneeId } : stripCardAssignee(object);
    state.objects.set(id, next);
    markProjectionChanged(state, object, next);
  }
}

function isRootFacilitatorLockTarget(object: BoardObject | undefined, supportsShapes: boolean): object is BoardObject {
  return isFacilitatorLockTarget(object, supportsShapes ? facilitatorLockV2 : facilitatorLockV1);
}

function waitsForEditorUnlock(state: SyncState, operation: BoardOperation) {
  return state.editorUnlockNeedsCommit && operation.kind === 'update' && operation.patch.locked === false
    && Object.keys(operation.patch).length === 1 && isRootFacilitatorLockTarget(state.objects.get(operation.objectId), state.facilitatorLockShapes);
}

function getProjectedObject(state: SyncState, id: string) {
  let object = state.objects.get(id);
  const pending = state.pendingByObject.get(id);
  if (pending) for (const operation of pending.values()) {
    if (!state.awaitingCommit.has(operation.id)) object = applyObjectOperation(object, operation);
  }
  return object;
}

function projectObjects(state: SyncState) {
  if (!state.pending.size) return Array.from(state.objects.values());
  const projection = new Map(state.objects);
  for (const operation of state.pending.values()) {
    if (!state.awaitingCommit.has(operation.id)) applyIndexedOperation(projection, operation);
  }
  return Array.from(projection.values());
}

function publishProjection(state: SyncState): BoardScene {
  const before = state.publishedObjects;
  const edits = state.positionEdits;
  state.positionEdits = new Set();
  if (edits?.size) {
    const updates: { index: number; object: BoardObject }[] = [];
    for (const id of edits) {
      const index = state.publishedIndices.get(id);
      const previous = index === undefined ? undefined : before[index];
      const object = getProjectedObject(state, id);
      if (index === undefined || !previous || !object || previous.id !== id || object.id !== id) break;
      const fields = Object.keys(object) as (keyof BoardObject)[];
      if (fields.length !== Object.keys(previous).length || fields.some(field => field !== 'x' && field !== 'y'
        && (!Object.hasOwn(previous, field) || !Object.is(previous[field], object[field])))) break;
      // Rattacher la sélection à l’image confirmée après la projection locale du déplacement.
      updates.push({ index, object: previous.type !== 'image' && previous.x === object.x && previous.y === object.y ? previous : object });
    }
    if (updates.length === edits.size) {
      const moved = updates.filter(({ index, object }) => before[index] !== object);
      if (!moved.length) return { objects: before };
      const objects = before.slice();
      for (const { index, object } of moved) objects[index] = object;
      state.publishedObjects = objects;
      return { objects, positionChanges: { before, after: objects, indices: moved.map(({ index }) => index).sort((a, b) => a - b) } };
    }
  }
  const objects = projectObjects(state);
  state.publishedObjects = objects;
  state.publishedIndices = new Map(objects.map((object, index) => [object.id, index]));
  return { objects };
}

function hasSelectedFrameContents(selection: readonly BoardObject[], state: SyncState) {
  const frameIds = new Set(selection.filter(object => object.type === 'frame').map(object => object.id));
  return frameIds.size > 0 && projectObjects(state).some(object => object.frameParentId != null && frameIds.has(object.frameParentId));
}

function addPending(state: SyncState, operation: BoardOperation, existing?: BoardObject, waitForCommit = false) {
  const id = operationObjectId(operation);
  let pending = state.pendingByObject.get(id);
  if (!pending) {
    pending = new Map();
    state.pendingByObject.set(id, pending);
  }
  pending.set(operation.id, operation);
  state.pending.set(operation.id, operation);
  if (waitForCommit || isPrototypeBranchOperation(operation) || waitsForEditorUnlock(state, operation)) state.awaitingCommit.add(operation.id);
  else markProjectionChanged(state, existing, applyObjectOperation(existing, operation), positionOnly(operation));
}

function isDiagramMove(operation: BoardOperation | undefined) {
  return operation?.kind === 'update' && operation.expectedDiagramMove !== undefined;
}

function isStickyResize(operation: BoardOperation | undefined) {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.stickyResize !== undefined;
}

function isStickyAppearance(operation: BoardOperation | undefined) {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.stickyAppearance !== undefined;
}

function isStickyFill(operation: BoardOperation) {
  return operation.kind === 'update' && operation.expectedFrameLayout?.stickyFill !== undefined;
}

function isStickyTextSize(operation: BoardOperation) {
  return operation.kind === 'update' && operation.expectedFrameLayout?.stickyTextSize !== undefined;
}

function isStickyTypography(operation: BoardOperation) {
  return operation.kind === 'update' && operation.expectedFrameLayout?.stickyTypography !== undefined;
}

function isStickySelectionFormat(operation: BoardOperation) {
  return isStickyFill(operation) || isStickyTextSize(operation) || isStickyTypography(operation);
}

function isShapeRotation(operation: BoardOperation | OperationBody | undefined) {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.shapeRotation !== undefined;
}

function isTextResize(operation: BoardOperation | OperationBody | undefined) {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.textResize !== undefined;
}

function isTextBackgroundEdit(operation: BoardOperation | OperationBody | undefined) {
  return operation?.kind === 'update' && operation.expectedTextBackground !== undefined;
}

function isPictogramColor(operation: BoardOperation | undefined) {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.pictogramColor !== undefined;
}

function isImageSizeEdit(operation: BoardOperation | OperationBody | undefined) {
  return operation?.kind === 'update' && operation.expectedImageSizing !== undefined;
}

function rotationAvailable(state: Pick<SyncState, 'shapeRotation' | 'labelRotation'>, type: BoardObject['type']) {
  return state.shapeRotation && (!isLabelRotationType(type) || state.labelRotation);
}

function isUnsupportedRotation(state: SyncState, operation: BoardOperation | OperationBody) {
  if (state.labelRotation) return false;
  if (operation.kind === 'create') return operation.object.rotationActive === true && isLabelRotationType(operation.object.type);
  const rotation = operation.kind === 'update' ? operation.expectedFrameLayout?.shapeRotation : undefined;
  return rotation !== undefined && !rotationAvailable(state, rotation.type);
}

function objectRotationLabel(object: RotatableObject) {
  return object.type === 'sticky' ? 'Rotation du post-it' : object.type === 'text' ? 'Rotation du texte' : 'Rotation de la forme';
}

function isStickySketchEdit(operation: BoardOperation) {
  return operation.kind === 'update' && operation.expectedFrameLayout?.stickySketch !== undefined;
}

function usesStickySketch(operation: BoardOperation) {
  return operation.kind === 'create' ? operation.object.stickySketch !== undefined : isStickySketchEdit(operation);
}

function isFrameAppearance(operation: BoardOperation | OperationBody | undefined) {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.frameAppearance !== undefined;
}

type ObjectUpdate = Extract<BoardOperation, { kind: 'update' }>;
type FrameDropUpdate = ObjectUpdate & { expectedFrameLayout: NonNullable<ObjectUpdate['expectedFrameLayout']> & { drop: FrameDropGuard } };

function isFrameDrop(operation: BoardOperation | undefined): operation is FrameDropUpdate {
  return operation?.kind === 'update' && operation.expectedFrameLayout?.drop !== undefined;
}

const staleLayoutHistoryCodes = new Set(['frame_layout_changed', 'sticky_fill_changed', 'sticky_text_size_changed', 'sticky_typography_changed', 'object_replaced', 'object_not_found', 'synced_copy_read_only']);
const stickyFillUnavailable = 'Reconnectez le tableau à un serveur compatible avec la couleur groupée des post-it.';
const stickyTypographyUnavailable = 'Reconnectez le tableau à un serveur compatible avec le formatage de plusieurs post-it.';
const stickyTextSizeUnavailable = 'Reconnectez le tableau à un serveur compatible avec la taille de texte groupée des post-it.';

function isDocumentMerge(operation: BoardOperation | undefined) {
  return operation?.kind === 'update' && operation.expectedDocumentRevision !== undefined;
}

function isPrototypeBranchOperation(operation: BoardOperation | undefined) {
  return operation?.kind === 'update' && operation.expectedPrototypeBranch !== undefined;
}

function usesCompoundPrototype(operation: BoardOperation) {
  return operation.kind === 'create' ? operation.object.prototypeBranch?.andCheckboxId !== undefined
    : operation.kind === 'update' && operation.prototypeBranchVersion === 2;
}

const prototypeWriteInterrupted = 'Connexion interrompue. Vérifiez la liaison après la reconnexion.';

function finishPending(state: SyncState, opId: string, revision?: number, message?: string, code?: string) {
  state.sent.delete(opId);
  state.diagramMovesSent.delete(opId);
  state.frameDropsSent.delete(opId);
  state.retryAt.delete(opId);
  const operation = state.pending.get(opId);
  if (!operation) return;

  const id = operationObjectId(operation);
  const existing = getProjectedObject(state, id);
  const pending = state.pendingByObject.get(id);
  pending?.delete(opId);
  if (!pending?.size) state.pendingByObject.delete(id);
  state.pending.delete(opId);
  state.awaitingCommit.delete(opId);
  state.draftStatus.delete(opId);
  state.recovered.delete(opId);
  state.formulaDrafts.delete(opId);
  state.relationDrafts.delete(opId);
  if (operation.kind === 'update') markProjectionChanged(state, existing, getProjectedObject(state, id), positionOnly(operation));
  else invalidateProjection(state);

  const batchId = state.batchByOperation.get(opId);
  if (!batchId) {
    if (!isDiagramMove(operation) && !isDocumentMerge(operation) && !isPrototypeBranchOperation(operation)) removeDraft(state, opId);
    const completion = state.pendingCompletions.get(opId);
    state.pendingCompletions.delete(opId);
    if (revision === undefined) completion?.reject?.(message, code);
    else completion?.accept?.(revision);
    return;
  }
  state.batchByOperation.delete(opId);
  const batch = state.pendingBatches.get(batchId);
  if (batch && --batch.remaining === 0) {
    state.pendingBatches.delete(batchId);
    removeDraft(state, batchId);
    if (revision !== undefined) batch.accept?.(revision);
  }
}

function waitForStickyCreation(state: SyncState, operationId: string, signal: AbortSignal) {
  if (signal.aborted || state.pending.get(operationId)?.kind !== 'create' || state.batchByOperation.has(operationId)) {
    return Promise.resolve(false);
  }
  return new Promise<boolean>(resolve => {
    const previous = state.pendingCompletions.get(operationId);
    const finish = (accepted: boolean) => {
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (state.pendingCompletions.get(operationId) === waiting) {
        if (previous) state.pendingCompletions.set(operationId, previous);
        else state.pendingCompletions.delete(operationId);
      }
      resolve(accepted);
    };
    const abort = () => finish(false);
    const waiting: PendingCompletion = {
      notifyScopeLoss: true,
      accept: revision => { previous?.accept?.(revision); finish(true); },
      reject: (message, code) => { previous?.reject?.(message, code); finish(false); },
    };
    const timeout = window.setTimeout(abort, 8000);
    signal.addEventListener('abort', abort, { once: true });
    state.pendingCompletions.set(operationId, waiting);
  });
}

function pendingLayerStep(state: SyncState) {
  // A step can change only the neighbor, leaving the selected object out of pendingByObject.
  for (const batch of state.pendingBatches.values()) if (batch.layerStep) return batch.layerStep;
}

function rejectBatch(state: SyncState, id: string, message?: string, code?: string) {
  const batch = state.pendingBatches.get(id);
  if (!batch) return;
  state.pendingBatches.delete(id);
  for (const operation of batch.operations) finishPending(state, operation.id);
  removeDraft(state, id);
  batch.reject?.(message, code);
}

function removeDraft(state: SyncState, id: string) {
  if (state.outbox) void state.outbox.remove(id).catch(() => {});
}

function clearPending(state: SyncState) {
  const interrupted = [...state.pendingCompletions].flatMap(([id, completion]) => completion.notifyScopeLoss
    ? [{ completion, prototype: isPrototypeBranchOperation(state.pending.get(id)) }] : []);
  state.pending.clear();
  state.pendingByObject.clear();
  state.awaitingCommit.clear();
  state.pendingBatches.clear();
  state.batchByOperation.clear();
  state.pendingCompletions.clear();
  state.sent.clear();
  state.diagramMovesSent.clear();
  state.frameDropsSent.clear();
  state.retryAt.clear();
  state.draftStatus.clear();
  state.recovered.clear();
  state.formulaDrafts.clear();
  state.relationDrafts.clear();
  for (const { completion, prototype } of interrupted) completion.reject?.(prototype
    ? prototypeWriteInterrupted : 'Les droits d’édition du document ont changé. Votre brouillon est conservé.');
}

function restoreDrafts(state: SyncState, entries: DraftEntry[]) {
  for (const entry of entries) {
    if (entry.operations.some(operation => isDiagramMove(operation) || isPrototypeBranchOperation(operation))) {
      removeDraft(state, entry.id);
      continue;
    }
    if (entry.operations.some(operation => state.pending.has(operation.id))) {
      for (const { id } of entry.operations) {
        if (!state.pending.has(id)) continue;
        if (entry.requiresRowFormulas) state.formulaDrafts.add(id);
        if (entry.requiresRowRelations) state.relationDrafts.add(id);
      }
      continue;
    }
    if (entry.atomic) {
      state.pendingBatches.set(entry.id, { operations: entry.operations, remaining: entry.operations.length });
    }
    for (const operation of entry.operations) {
      addPending(state, operation, getProjectedObject(state, operationObjectId(operation)));
      state.draftStatus.set(operation.id, 'saved');
      state.recovered.add(operation.id);
      if (entry.requiresRowFormulas) state.formulaDrafts.add(operation.id);
      if (entry.requiresRowRelations) state.relationDrafts.add(operation.id);
      if (entry.atomic) state.batchByOperation.set(operation.id, entry.id);
    }
  }
}

function interruptedDrafts(state: SyncState, recovered: DraftEntry[]) {
  const available = new Set(recovered.map(entry => entry.id));
  const drafts: DraftEntry[] = [];
  for (const operation of state.pending.values()) {
    if (state.draftStatus.get(operation.id) !== 'writing') continue;
    const batchId = state.batchByOperation.get(operation.id);
    const id = batchId ?? operation.id;
    if (available.has(id)) continue;
    const batch = batchId ? state.pendingBatches.get(batchId) : undefined;
    drafts.push({ id, atomic: Boolean(batch), operations: batch?.operations ?? [operation] });
    available.add(id);
  }
  return drafts;
}

function confirmLocalDrafts(state: SyncState, drafts: DraftEntry[]) {
  for (const { operations } of drafts) {
    for (const operation of operations) {
      if (state.pending.has(operation.id)) state.draftStatus.set(operation.id, 'saved');
    }
  }
}

function commitOperation(state: SyncState, operation: BoardOperation, revision: number, textBackground?: string | null) {
  if (revision > state.revision) {
    const { existing, next } = applyIndexedOperation(state.objects, operation);
    const objectId = operationObjectId(operation);
    if (next?.type === 'text' && (textBackground === null || isTextBackgroundColor(textBackground))) {
      const backgrounds = new Map(state.textBackgrounds);
      if (textBackground === null) backgrounds.delete(objectId);
      else backgrounds.set(objectId, textBackground);
      state.textBackgrounds = backgrounds;
    } else if (state.textBackgrounds.has(objectId) && (operation.kind !== 'update' || existing?.type !== next?.type)) {
      const backgrounds = new Map(state.textBackgrounds);
      backgrounds.delete(objectId);
      state.textBackgrounds = backgrounds;
    }
    markProjectionChanged(state, existing, next, positionOnly(operation));
    state.revision = revision;
  }
}

const outlinePageSize = 48;
const compactBoardMedia = '(max-width: 839px)';
const isCompactBoard = () => window.matchMedia(compactBoardMedia).matches;

function subscribeToCompactBoard(listener: () => void) {
  const media = window.matchMedia(compactBoardMedia);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

function outlineObjectLabel(object: BoardObject) {
  const type = objectLabel(object);
  return object.type === 'image' && object.imageAlt != null ? object.imageAlt || 'Image décorative'
    : object.type === 'document' ? boardDocumentPreview(object).title
    : object.type === 'chart' ? readBoardChart(object)?.title.trim() || type
    : object.type === 'table' ? type : object.text?.trim() || type;
}

function accessibleCanvasSummary(objects: ReadonlyArray<BoardObject>) {
  if (!objects.length) return 'Aucun objet accessible dans cette vue.';
  const counts = new Map<string, number>();
  for (const object of objects) {
    const label = objectLabels[object.type];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const details = new Intl.ListFormat('fr', { style: 'long', type: 'conjunction' })
    .format([...counts.entries()].sort(([a], [b]) => a.localeCompare(b, 'fr')).map(([label, count]) => `${label} (${count})`));
  const total = objects.length === 1 ? '1 objet accessible' : `${objects.length} objets accessibles`;
  return `${total} dans cette vue. ${details}.`;
}

const OutlineRow = memo(function OutlineRow({ object, selected, select, reveal, play, editorLabel, unavailableCopy }: {
  object: BoardObject; selected: boolean; select: (id: string) => void; reveal: (id: string) => void;
  play: (object: BoardObject, trigger: HTMLElement) => void;
  editorLabel?: string;
  unavailableCopy?: boolean;
}) {
  const type = unavailableCopy ? '' : objectLabel(object);
  const label = outlineObjectLabel(object);
  const canPlay = object.type === 'video' && !!object.attachmentId;
  return <li className={`outline-row${canPlay ? ' outline-video' : ''}`}>
    <button type="button" className={selected ? 'is-selected' : ''} onClick={() => select(object.id)}>
      <span className="outline-icon" style={object.fill && object.type === 'sticky' ? { backgroundColor: object.fill } : undefined}><Icon name={objectIcons[object.type]} size={16}/></span>
      <span className="outline-label"><strong>{label}</strong>{type && <span>{type}</span>}
        {editorLabel && <span>Dernier éditeur : {editorLabel}</span>}</span>
      <Icon name="chevron" size={13}/>
    </button>
    <button type="button" className="outline-reveal" aria-label={`Afficher ${label} sur le canevas`} title="Afficher sur le canevas"
      onClick={() => reveal(object.id)}><Icon name="expand" size={14}/> Voir</button>
    {canPlay && <button type="button" className="outline-play" aria-label={`Lire la vidéo ${label}`} title={`Lire ${label}`} onClick={event => play(object, event.currentTarget)}><Icon name="play" size={16}/></button>}
  </li>;
});

function bodyOf(operation: BoardOperation): OperationBody {
  switch (operation.kind) {
    case 'create': return { kind: operation.kind, object: operation.object };
    case 'update': return { kind: operation.kind, objectId: operation.objectId, patch: operation.patch,
      ...(operation.expectedText !== undefined ? { expectedText: operation.expectedText } : {}),
      ...(operation.expectedTextBackground !== undefined ? { expectedTextBackground: operation.expectedTextBackground } : {}),
      ...(operation.expectedImageSizing !== undefined ? { expectedImageSizing: operation.expectedImageSizing } : {}),
      ...(operation.expectedDocumentRevision !== undefined ? { expectedDocumentRevision: operation.expectedDocumentRevision } : {}),
      ...(operation.expectedImageAlt !== undefined ? { expectedImageAlt: operation.expectedImageAlt } : {}),
      ...(operation.expectedTags !== undefined ? { expectedTags: operation.expectedTags } : {}),
      ...(operation.expectedCardDates !== undefined ? { expectedCardDates: operation.expectedCardDates } : {}),
      ...(operation.expectedCardDetails !== undefined ? { expectedCardDetails: operation.expectedCardDetails } : {}),
      ...(operation.expectedFrameLayout !== undefined ? { expectedFrameLayout: operation.expectedFrameLayout } : {}),
      ...(operation.expectedDiagramMove !== undefined ? { expectedDiagramMove: operation.expectedDiagramMove } : {}),
      ...(operation.expectedPrototypeTargetId !== undefined ? { expectedPrototypeTargetId: operation.expectedPrototypeTargetId } : {}),
      ...(operation.expectedPrototypeBranch !== undefined ? { expectedPrototypeBranch: operation.expectedPrototypeBranch } : {}),
      ...(operation.expectedPrototypeRevision !== undefined ? { expectedPrototypeRevision: operation.expectedPrototypeRevision } : {}),
      ...(operation.prototypeBranchVersion !== undefined ? { prototypeBranchVersion: operation.prototypeBranchVersion } : {}),
      ...(operation.expectedTableFields !== undefined ? { expectedTableFields: operation.expectedTableFields } : {}) };
    case 'delete': return { kind: operation.kind, objectId: operation.objectId };
  }
}

function invertOperation(operation: BoardOperation, previous: BoardObject | undefined, styleBackground?: BoardBackground): OperationBody | null {
  if (operation.kind === 'create') return { kind: 'delete', objectId: operation.object.id };
  if (!previous) return null;
  if (operation.kind === 'delete') return { kind: 'create', object: previous };
  if (operation.expectedFrameLayout?.textResize) {
    const { x, y, textResize } = operation.expectedFrameLayout;
    const { w, h, fontSize } = textResize;
    const next = operation.patch;
    return { kind: 'update', objectId: operation.objectId,
      patch: { ...(next.w !== undefined && { x, y, w, h }), ...(next.fontSize !== undefined && { fontSize }) },
      expectedFrameLayout: { x: next.x ?? x, y: next.y ?? y, parentId: null, textResize: { ...textResize,
        w: next.w ?? w, h: next.h ?? h, fontSize: next.fontSize === undefined ? fontSize : next.fontSize } } };
  }
  if (operation.expectedImageSizing) {
    const { observedRevision, images } = operation.expectedImageSizing;
    return { kind: 'update', objectId: operation.objectId, patch: { w: previous.w, h: previous.h },
      expectedImageSizing: { observedRevision, images: images.map(image => ({ ...image,
        w: image.nextW, h: image.nextH, nextW: image.w, nextH: image.h })) } };
  }
  if (operation.expectedTextBackground) {
    const { observedRevision, expectedColor, color } = operation.expectedTextBackground;
    return { kind: 'update', objectId: operation.objectId, patch: {}, expectedTextBackground: { observedRevision, expectedColor: color, color: expectedColor } };
  }
  if (operation.expectedFrameLayout?.pictogramColor && operation.patch.url) {
    const { pictogramColor, ...geometry } = operation.expectedFrameLayout;
    return { kind: 'update', objectId: operation.objectId, patch: { url: pictogramColor.url },
      expectedFrameLayout: { ...geometry, pictogramColor: { ...pictogramColor, url: operation.patch.url } } };
  }
  if (operation.expectedFrameLayout?.shapeRotation) {
    const { shapeRotation, ...geometry } = operation.expectedFrameLayout;
    return { kind: 'update', objectId: operation.objectId,
      patch: { rotation: shapeRotation.rotation, rotationActive: shapeRotation.active },
      expectedFrameLayout: { ...geometry, shapeRotation: { ...shapeRotation,
        rotation: operation.patch.rotation ?? 0, active: operation.patch.rotationActive === true } } };
  }
  if (operation.expectedFrameLayout?.stickySketch) {
    const { stickySketch, ...geometry } = operation.expectedFrameLayout;
    return { kind: 'update', objectId: operation.objectId, patch: { stickySketch: stickySketch.strokes },
      expectedFrameLayout: { ...geometry, stickySketch: { ...stickySketch, strokes: operation.patch.stickySketch ?? null } } };
  }
  if (operation.expectedFrameLayout?.stickyFill) {
    const { stickyFill, ...geometry } = operation.expectedFrameLayout;
    return { kind: 'update', objectId: operation.objectId, patch: { fill: stickyFill.fill },
      expectedFrameLayout: { ...geometry, stickyFill: { ...stickyFill, fill: operation.patch.fill ?? null } } };
  }
  if (operation.expectedFrameLayout?.stickyTypography) {
    const { stickyTypography, ...geometry } = operation.expectedFrameLayout;
    const { field, value } = stickyTypography;
    return { kind: 'update', objectId: operation.objectId, patch: { [field]: value },
      expectedFrameLayout: { ...geometry, stickyTypography: { ...stickyTypography, value: operation.patch[field] ?? null } } };
  }
  if (operation.expectedFrameLayout?.stickyTextSize) {
    const { stickyTextSize, ...geometry } = operation.expectedFrameLayout;
    return { kind: 'update', objectId: operation.objectId, patch: { fontSize: stickyTextSize.fontSize },
      expectedFrameLayout: { ...geometry, stickyTextSize: { ...stickyTextSize, fontSize: operation.patch.fontSize ?? null } } };
  }
  if (isPrototypeBranchOperation(operation) && previous.prototypeTargetId != null && previous.prototypeBranch != null) return null;
  if (operation.expectedDocumentRevision !== undefined) {
    if (typeof operation.expectedText !== 'string' || typeof operation.patch.text !== 'string') return null;
    return { kind: 'update', objectId: operation.objectId, patch: { text: operation.expectedText },
      expectedText: operation.patch.text, expectedDocumentRevision: operation.expectedDocumentRevision };
  }
  if (operation.expectedDiagramMove) {
    const { frameId, observedRevision, x, y } = operation.expectedDiagramMove;
    if (operation.patch.x === undefined || operation.patch.y === undefined) return null;
    return { kind: 'update', objectId: operation.objectId, patch: { x, y },
      expectedDiagramMove: { frameId, observedRevision, x: operation.patch.x, y: operation.patch.y } };
  }
  if (operation.expectedTableFields) {
    const { generation, fields, rowLayout } = operation.expectedTableFields;
    return { kind: 'update', objectId: operation.objectId, patch: { text: operation.expectedText ?? '', tableFields: fields,
      ...(Object.hasOwn(operation.patch, 'tableRowLayout') && { tableRowLayout: rowLayout ?? null }) },
      expectedText: operation.patch.text, expectedTableFields: { generation, fields: operation.patch.tableFields ?? null,
        ...(operation.patch.tableRowLayout && { rowLayout: operation.patch.tableRowLayout }) } };
  }
  const defaults: Partial<BoardObject> = {
    text: '', color: '#bde9e1', fill: isShape(previous) ? '#ffffff' : '#bde9e1', stroke: previous.color ?? '#8065e9',
    fontSize: defaultFontSize(previous), rotation: 0, layer: 0, groupId: null, locked: false, shape: shapeOf(previous), opacity: 1,
    strokeWidth: previous.type === 'sticky' ? 1 : isShape(previous) ? 1.8 : 2.5, textColor: defaultTextColor(previous),
    fontWeight: 'normal', fontStyle: 'normal', textAlign: previous.type === 'sticky' ? 'center' : 'left',
    linkUrl: null, cardAssigneeId: null, tags: [], frameParentId: null, prototypeTargetId: null, prototypeBranch: null,
    ...defaultCardFields,
    ...(previous.type === 'frame' && frameAppearance(previous)),
    ...(isConnectionLine(previous) && connectionStyle(previous)),
    ...(styleBackground === undefined ? null : copyBoardObjectStyle(previous, styleBackground)),
  };
  const patch = {} as Extract<BoardOperation, { kind: 'update' }>['patch'];
  for (const key of Object.keys(operation.patch) as Array<keyof BoardObject & keyof typeof patch>) {
    if (key === 'fontSize' && previous.type === 'sticky') {
      patch.fontSize = previous.fontSize ?? null;
      continue;
    }
    let value = previous[key] ?? defaults[key];
    if (key === 'text' && operation.expectedText !== undefined) value = operation.expectedText ?? '';
    if (key === 'imageAlt' && operation.expectedImageAlt !== undefined) value = operation.expectedImageAlt;
    if (key === 'tags' && operation.expectedTags !== undefined) value = operation.expectedTags;
    if ((key === 'cardStartDate' || key === 'cardDueDate') && operation.expectedCardDates) value = operation.expectedCardDates[key];
    if ((key === 'cardDescription' || key === 'cardEstimate') && operation.expectedCardDetails) value = operation.expectedCardDetails[key];
    if (value !== undefined) Object.assign(patch, { [key]: value });
  }
  return { kind: 'update', objectId: operation.objectId, patch,
    ...(operation.expectedText !== undefined ? { expectedText: operation.patch.text } : {}),
    ...(operation.expectedImageAlt !== undefined ? { expectedImageAlt: operation.patch.imageAlt ?? null } : {}),
    ...(operation.expectedTags !== undefined ? { expectedTags: operation.patch.tags } : {}),
    ...(operation.expectedCardDates ? { expectedCardDates: cardDates({ ...operation.expectedCardDates, ...operation.patch }) } : {}),
    ...(operation.expectedCardDetails ? { expectedCardDetails: {
      ...(operation.patch.cardDescription !== undefined ? { cardDescription: operation.patch.cardDescription } : {}),
      ...(operation.patch.cardEstimate !== undefined ? { cardEstimate: operation.patch.cardEstimate } : {}),
    } } : {}),
    ...(operation.expectedFrameLayout ? { expectedFrameLayout: {
      x: operation.patch.x ?? previous.x, y: operation.patch.y ?? previous.y,
      parentId: operation.patch.frameParentId !== undefined ? operation.patch.frameParentId : previous.frameParentId ?? null,
      ...(operation.expectedFrameLayout.drop && { drop: operation.expectedFrameLayout.drop }),
      ...(operation.expectedFrameLayout.stickyResize && { stickyResize: {
        w: operation.patch.w ?? previous.w, h: operation.patch.h ?? previous.h,
        observedRevision: operation.expectedFrameLayout.stickyResize.observedRevision,
      } }),
      ...(operation.expectedFrameLayout.stickyAppearance && { stickyAppearance: {
        w: operation.patch.w ?? previous.w, h: operation.patch.h ?? previous.h,
        shape: operation.patch.shape ?? previous.shape ?? 'rounded-rectangle', strokeWidth: operation.patch.strokeWidth ?? previous.strokeWidth ?? 1,
        observedRevision: operation.expectedFrameLayout.stickyAppearance.observedRevision,
      } }),
      ...(operation.expectedFrameLayout.frameAppearance && { frameAppearance: {
        observedRevision: operation.expectedFrameLayout.frameAppearance.observedRevision,
        style: Object.fromEntries(frameAppearanceProperties.filter(key => Object.hasOwn(operation.patch, key))
          .map(key => [key, operation.patch[key]])),
      } }),
    } } : {}),
    ...(operation.expectedPrototypeTargetId !== undefined ? { expectedPrototypeTargetId: operation.patch.prototypeTargetId ?? null } : {}),
    ...(operation.expectedPrototypeBranch !== undefined ? { expectedPrototypeBranch: operation.patch.prototypeBranch ?? null } : {}),
    ...(operation.expectedPrototypeRevision !== undefined ? { expectedPrototypeRevision: operation.expectedPrototypeRevision } : {}),
    ...(operation.prototypeBranchVersion !== undefined ? { prototypeBranchVersion: operation.prototypeBranchVersion } : {}) };
}

function historyForCreationBatch(entry: HistoryEntry, operations: BoardOperation[], lastRevision: number): HistoryEntry {
  const undo: OperationBody[] = [];
  for (const [index, operation] of operations.entries()) {
    if (operation.kind !== 'create') return entry;
    undo.push({ kind: 'delete', objectId: operation.object.id, expectedCreatedRevision: lastRevision - operations.length + index + 1 });
  }
  return { ...entry, redo: operations.map(bodyOf), undo: undo.reverse(), afterRevision: lastRevision };
}

function newOperation(body: OperationBody): BoardOperation {
  const id = crypto.randomUUID();
  if (body.kind === 'create' && body.object.prototypeBranch?.andCheckboxId !== undefined) {
    return { id, ...body, prototypeBranchVersion: 2 };
  }
  return { id, ...body };
}

function confirmsSingleOperation(operation: BoardOperation, previous?: BoardObject) {
  if (operation.kind === 'create') return isCardDependency(operation.object) || isCardMirror(operation.object) || usesCompoundPrototype(operation);
  if (operation.kind === 'delete') return isCardDependency(previous) || isCard(previous) || previous?.type === 'frame';
  return operation.patch.cardAssigneeId !== undefined || operation.expectedTags !== undefined || operation.expectedPrototypeBranch !== undefined
    || operation.expectedText !== undefined || operation.expectedImageAlt !== undefined || operation.expectedCardDates !== undefined || operation.expectedCardDetails !== undefined
    || (previous?.type === 'sticky' && operation.patch.fontSize !== undefined)
    || isDiagramMove(operation)
    || isFrameDrop(operation)
    || isStickyAppearance(operation)
    || isShapeRotation(operation)
    || isTextResize(operation)
    || isTextBackgroundEdit(operation)
    || isPictogramColor(operation)
    || isStickySketchEdit(operation)
    || isFrameAppearance(operation)
    || (previous?.type === 'frame' && Object.keys(operation.patch).some(key => ['x', 'y', 'w', 'h', 'rotation', 'groupId'].includes(key)));
}

function replayOperation(body: OperationBody, members: Member[]): BoardOperation {
  if (body.kind === 'create' && body.object.cardAssigneeId && !members.some(member => member.userId === body.object.cardAssigneeId)) {
    return newOperation({ ...body, object: stripCardAssignee(body.object) });
  }
  if (body.kind === 'update' && body.patch.cardAssigneeId && !members.some(member => member.userId === body.patch.cardAssigneeId)) {
    return newOperation({ ...body, patch: { ...body.patch, cardAssigneeId: null } });
  }
  return newOperation(body);
}

function demoObjects(): BoardObject[] {
  const frames = [
    { x: 92, text: '01  À explorer', fill: '#eff9f6' },
    { x: 365, text: '02  À décider', fill: '#faf5e9' },
    { x: 638, text: '03  À lancer', fill: '#f2effb' },
  ].map(frame => ({ id: crypto.randomUUID(), type: 'frame' as const, y: 201, w: 250, h: 340, ...frame }));
  const notes = [
    { x: 114, y: 246, text: 'Cartographier les premiers pas d’un nouveau membre', fill: '#bde9e1' },
    { x: 148, y: 386, text: 'Tester la prise en main à deux', fill: '#cbdcfa' },
    { x: 388, y: 250, text: 'Retenir un seul parcours prioritaire', fill: '#f9e1a9' },
    { x: 431, y: 389, text: 'Définir comment mesurer le succès', fill: '#f5c8d3' },
    { x: 664, y: 249, text: 'Préparer l’atelier de vendredi', fill: '#d8d2fc' },
  ].map(note => ({ id: crypto.randomUUID(), type: 'sticky' as const, w: 165, h: 112, color: note.fill, fontSize: 16, ...note }));
  return [
    { id: crypto.randomUUID(), type: 'text', x: 94, y: 105, w: 600, h: 48, text: 'Lancement du parcours d’accueil', fontSize: 33, color: '#1d2c36' },
    { id: crypto.randomUUID(), type: 'text', x: 97, y: 156, w: 590, h: 33, text: 'Atelier produit · Parcours des nouveaux membres', fontSize: 15, color: '#586776' },
    ...frames,
    ...notes,
  ];
}

function BoardEditor({ initialSnapshot, canvasModule, user, openLibrary, openBoard, linkedObject, linkedComment, linkedPrototypeId, linkedReplayId, onReplayClosed, inbox, seedDemo, finishDemo, logout, onSessionEnded, loggingOut, logoutPending, registerLeaveGuard, onOrganizationVerificationRequired }: { initialSnapshot: BoardOpening; canvasModule: CanvasModule; user: User; openLibrary: () => void; openBoard: (id: string, commentId?: string, objectId?: string) => boolean; linkedObject: ObjectLink; linkedComment: CommentLink; linkedPrototypeId: string | null; linkedReplayId: string | null; onReplayClosed: () => void; inbox: InboxControls; seedDemo: boolean; finishDemo: () => void; logout: (onStarted?: () => void) => Promise<void>; onSessionEnded: () => void; loggingOut: boolean; logoutPending: { readonly current: boolean }; registerLeaveGuard: (guard: () => boolean) => () => void;
  onOrganizationVerificationRequired: (boardId: string, accountId: string) => void }) {
  const { default: Canvas, renderBoardImage } = canvasModule;
  const { board: initialBoard } = initialSnapshot;
  const confirmedStickySize = useRef<Pick<BoardObject, 'w' | 'h'>>(undefined);
  const [board, setBoard] = useState(initialBoard);
  const [canvasBounds, setCanvasBounds] = useState<BoardCanvasBoundsState>();
  const [revealOutsideCanvas, setRevealOutsideCanvas] = useState(false);
  const declaredCanvasBounds = useMemo(() => canvasBounds?.bounds ? boardCanvasRectangle(canvasBounds.bounds) : undefined, [canvasBounds]);
  const declaredCanvasBoundsRef = useRef(declaredCanvasBounds);
  declaredCanvasBoundsRef.current = declaredCanvasBounds;
  const [memberList, setMembers] = useState(initialSnapshot.members);
  const members = memberList ?? emptyMembers;
  const [memberReadFailed, setMemberReadFailed] = useState(false);
  const [comments, setComments] = useState(initialSnapshot.comments);
  const [presentationCommentResult, setPresentationCommentResult] = useState<PresentationCommentResult>();
  const presentationCommentAttempt = useRef<PresentationCommentAttempt | undefined>(undefined);
  const livePresentationCommentScope = useRef<string | undefined>(undefined);
  const livePresentationCanComment = useRef(false);
  const [presentationCommentViewEpoch, setPresentationCommentViewEpoch] = useState(0);
  const discardPresentationCommentAttempt = useCallback((resetView = false) => {
    if (resetView || presentationCommentAttempt.current) setPresentationCommentViewEpoch(value => value + 1);
    presentationCommentAttempt.current = undefined;
  }, []);
  const discardPresentationCommentContext = useCallback(() => {
    livePresentationCommentScope.current = undefined;
    discardPresentationCommentAttempt();
  }, [discardPresentationCommentAttempt]);

  const [scene, setScene] = useState<BoardScene>(() => ({ objects: initialSnapshot.objects }));
  const [richTextEditRequest, setRichTextEditRequest] = useState<{ id: string }>();
  const [richTextWriting, setRichTextWriting] = useState(false);
  const [richCellWriting, setRichCellWriting] = useState(false);
  const richTextDraftDirty = useRef(false);
  const richCellDraftDirty = useRef(false);
  const richTextView = useRef<{ scope?: string; epoch: number }>({ epoch: 0 });
  const richCellHistoryRetry = useRef<{ entry: HistoryEntry; direction: 'undo' | 'redo'; id: string }>(null);
  const { objects } = scene;
  const [collapsedMindMapBranches, setCollapsedMindMapBranches] = useState<ReadonlySet<string>>(() => new Set());
  const mindMapView = useMemo(() => projectMindMapView(objects, collapsedMindMapBranches), [objects, collapsedMindMapBranches]);
  const [presentationFrames, setPresentationFrames] = useState(() => initialSnapshot.objects.filter(object => object.type === 'frame'));
  const [presentationSequence, setPresentationSequence] = useState<PresentationSequence>();
  const [presentationOutline, setPresentationOutline] = useState<PresentationOutlineState>();
  const [outlineOrderStatus, setOutlineOrderStatus] = useState('');
  const loadedOutlineScope = useRef<string | undefined>(undefined);
  const [outlineRefresh, setOutlineRefresh] = useState(0);
  const [outlineError, setOutlineError] = useState('');
  const [outlineBusy, setOutlineBusy] = useState(false);
  const outlineAction = useRef<{ controller: AbortController; dialogBound: boolean } | undefined>(undefined);
  const outlineScope = useRef<string | undefined>(undefined);
  const outlineCanvasFocus = useRef(false);
  const outlineTrigger = useRef<HTMLButtonElement>(null);
  const [sequenceRefresh, setSequenceRefresh] = useState(0);
  const [sequenceError, setSequenceError] = useState('');
  const sequenceRead = useRef(0);
  const [peers, setPeers] = useState(emptyPeerRoster);
  const cursorOverlay = useRef<CursorOverlay>({ peers: [] });
  const [following, setFollowing] = useState<BoardParticipant | null>(null);
  const [focusOffer, setFocusOffer] = useState<BoardParticipant | null>(null);
  const [reactions, setReactions] = useState<TimedReaction[]>([]);
  const [reactionError, setReactionError] = useState('');
  const [privateRoundActive, setPrivateRoundActive] = useState(Boolean(initialSnapshot.privateRoundActive));
  const privateRoundEpoch = useRef(0);
  const [workshopTimer, setWorkshopTimer] = useState<WorkshopLiveDeadline | null>(null);
  const [workshopTools, setWorkshopTools] = useState<WorkshopToolsState>();
  const workshopToolsRef = useRef<WorkshopToolsState | undefined>(undefined);
  const receiveWorkshopTools = useCallback((value: unknown, fromSnapshot = false) => {
    const next = isWorkshopToolsState(value) ? value : undefined;
    if (!fromSnapshot && (!next || next.version <= (workshopToolsRef.current?.version ?? -1))) return;
    workshopToolsRef.current = next;
    setWorkshopTools(next);
  }, []);
  const [breakoutSession, setBreakoutSession] = useState<BreakoutSession | null>(null);
  const liveBreakoutSession = useRef<BreakoutSession | null>(null);
  const [breakoutError, setBreakoutError] = useState('');
  const breakoutOrigin = useRef<HTMLButtonElement | null>(null);
  const focusedBreakout = useRef<string | null>(null);
  const breakoutNavigation = useRef(false);
  const [privateWorkshopRevision, setPrivateWorkshopRevision] = useState(0);
  const [accessRequestRevision, setAccessRequestRevision] = useState(0);
  const [revision, setRevision] = useState(initialSnapshot.revision);
  const [pendingCount, setPendingCount] = useState(0);
  const [processingFiles, setProcessingFiles] = useState(0);
  const [status, setStatus] = useState<LocaleStatus>('connecting');
  const [renewingSession, setRenewingSession] = useState(false);
  const [contentReady, setContentReady] = useState(false);
  const [editingReady, setEditingReady] = useState(false);
  const [recoveringDrafts, setRecoveringDrafts] = useState(false);
  const [accessLost, setAccessLost] = useState(false);
  const organizationProofDeadline = useRef<{ monotonic: number; wall: number } | undefined>(undefined);
  const checkOrganizationProof = useRef<() => boolean>(() => true);
  const [chosenTool, setTool] = useState<Tool>('select');
  const [temporaryConnector, setTemporaryConnector] = useState(false);
  const tool = temporaryConnector ? 'connector' : chosenTool;
  const [temporaryLaser, setTemporaryLaser] = useState(false);
  const [shape, setShape] = useState<ShapeKind>('rounded-rectangle');
  const [shapeBeingChanged, setShapeBeingChanged] = useState<BoardObject>();
  const [color, setColor] = useState(swatches[0].value);
  const [brushPresets, setBrushPresets] = useState(() => readBrushPresets(user.id));
  const [assistedDrawing, setAssistedDrawing] = useState(false);
  const [nodeToEdit, setNodeToEdit] = useState<string | null>(null);
  const pendingStickyFollowers = useRef(new Map<string, StickyFollower>());
  const pendingGridStickyFollowers = useRef(new Map<string, GridStickyFollower>());
  const gridStickyCommit = useRef<(() => void) | undefined>(undefined);
  const laserOverlay = useRef<LaserOverlay>({ trails: [] });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [styleClipboard, setStyleClipboard] = useState<{ style: BoardObjectStyle; scope: string; epoch: number } | null>(null);
  const [textStyleClipboard, setTextStyleClipboard] = useState<{ style: BoardRichTextStyleSample; scope: string; epoch: number } | null>(null);
  const compactBoard = useSyncExternalStore(subscribeToCompactBoard, isCompactBoard);
  const [panel, setPanel] = useState<Panel | null>(() => isCompactBoard() ? null : 'outline');
  const [canvasOnly, setCanvasOnly] = useState(false);
  const canvasOnlyTrigger = useRef<HTMLButtonElement>(null);
  const restoreCanvasControlsFocus = useRef(false);
  const selectionContext = useRef({ selectedIds, tool, panel });
  const contextWriteSession = useRef<symbol | undefined>(undefined);
  const tableCopyAttempt = useRef<TableIndependentCopyAttempt | undefined>(undefined);
  const tableCopyLookup = useRef<AbortController | undefined>(undefined);
  const [tableCopyBusy, setTableCopyBusy] = useState(false);
  const tableCopyReply = useRef<(result: TableIndependentCopyReceipt | { code: string; message: string }) => void>(() => {});
  useLayoutEffect(() => { selectionContext.current = { selectedIds, tool, panel }; }, [selectedIds, tool, panel]);
  const [dialog, setDialog] = useState<DialogMode | 'sticky-unlock-all' | 'facilitator-lock' | null>(linkedReplayId ? 'shared-replay' : linkedPrototypeId ? 'prototype' : null);
  const [stickySketchTarget, setStickySketchTarget] = useState<{ note: BoardObject; scope: string; observedRevision: number }>();
  const [canvasStickySketch, setCanvasStickySketch] = useState<{
    note: BoardObject; scope: string; observedRevision: number; connection: WebSocket;
  }>();
  const [shapeRotationTarget, setShapeRotationTarget] = useState<{ shape: RotatableObject; scope: string; observedRevision: number; trigger?: HTMLElement }>();
  const shapeRotationInput = useRef<HTMLInputElement>(null);
  const [stickySketchSaving, setStickySketchSaving] = useState(false);
  const restoreStickySketchFocus = useRef(false);
  const selectionToolbarFocusRequest = useRef<HTMLButtonElement | null>(null);
  const stickySketchTrigger = useCallback((button: HTMLButtonElement | null) => {
    if (button && restoreStickySketchFocus.current) {
      selectionToolbarFocusRequest.current = button;
      restoreStickySketchFocus.current = false;
    }
  }, []);
  const needsMemberList = dialog === 'share' || dialog === 'details';
  useEffect(() => {
    if (!needsMemberList || memberList || accessLost || loggingOut) return;
    // The live snapshot usually provides the list. An early dialog can still load it over HTTP.
    const controller = new AbortController();
    setMemberReadFailed(false);
    void request<Pick<Snapshot, 'members'>>(`/boards/${encodeURIComponent(initialBoard.id)}?metadata=1`, 'GET', undefined,
      controller.signal, { 'X-MonApp-Account': user.id }).then(data => {
      if (!controller.signal.aborted) setMembers(current => current ?? data.members);
    }).catch(() => {
      if (!controller.signal.aborted) setMemberReadFailed(true);
    });
    return () => controller.abort();
  }, [needsMemberList, memberList, accessLost, loggingOut, initialBoard.id, user.id]);
  const expandedGridId = useRef<string | null>(null);
  const tableFieldWatch = useRef<{ objectId: string; applied: boolean; revision: number; fields?: TableFieldState } | null>(null);
  const [tableFieldReload, reloadTableFields] = useState(0);
  const [selectedFields, setSelectedFields] = useState<{ objectId: string; state: TableFieldState } | null>(null);
  const [syncedPrefill, setSyncedPrefill] = useState<string>();
  const [syncedMarker, setSyncedMarker] = useState<{ text: string; role: Role; objectId: string }>();
  const [syncedNavigation, setSyncedNavigation] = useState<{ objectId: string; role: Role }>();
  const syncedActionOrigin = useRef<HTMLButtonElement | null>(null);
  const syncedActionAnchor = useRef<{ objectId: string } | null>(null);
  const closeSyncedAction = useCallback((objectId?: string) => {
    if (!syncedActionAnchor.current || (objectId !== undefined && syncedActionAnchor.current.objectId !== objectId)) return;
    syncedActionAnchor.current = null;
    setSyncedMarker(undefined);
    setSyncedNavigation(undefined);
    setDialog(current => current === 'synced-marker' || current === 'synced-navigation' ? null : current);
  }, []);
  const [prototypeStart, setPrototypeStart] = useState(linkedPrototypeId ?? undefined);
  const [prototypeOpening, setPrototypeOpening] = useState(0);
  const [prototypeCopyPending, setPrototypeCopyPending] = useState(false);
  const prototypeCopyInFlight = useRef(false);
  const prototypeScene = scene.prototype ?? emptyPrototypeScene;
  const prototypeProjection = useRef(emptyPrototypeScene);
  const prototypePublicationPending = useRef(false);
  const prototypeReading = useRef(false);
  useLayoutEffect(() => {
    prototypeReading.current = dialog === 'prototype';
    if (prototypeReading.current && prototypeProjection.current.incarnations.size) {
      const prototype = { ...prototypeProjection.current, incarnations: new Map<string, number>() };
      prototypeProjection.current = prototype;
      setScene(current => ({ ...current, prototype }));
    }
    return () => { prototypeReading.current = false; };
  }, [dialog]);
  const viewedPrototypeLink = useRef(linkedPrototypeId);
  useEffect(() => {
    const previous = viewedPrototypeLink.current;
    viewedPrototypeLink.current = linkedPrototypeId;
    if (linkedPrototypeId) {
      setPrototypeStart(linkedPrototypeId);
      if (previous !== linkedPrototypeId) setPrototypeOpening(opening => opening + 1);
      setDialog('prototype');
    } else if (previous) setDialog(current => current === 'prototype' ? null : current);
  }, [linkedPrototypeId]);
  useEffect(() => {
    if (linkedReplayId) setDialog('shared-replay');
    else setDialog(current => current === 'shared-replay' ? null : current);
  }, [linkedReplayId]);
  const [excelImportModule, excelImportLoadError] = useBoardModule(dialog === 'excel-grid' && !accessLost && !loggingOut, loadExcelGridImport);
  const ExcelGridImport = excelImportModule?.default;
  const [wordImportModule, wordImportLoadError] = useBoardModule(dialog === 'word-document' && !accessLost && !loggingOut, loadWordDocumentImport);
  const WordDocumentImport = wordImportModule?.default;
  const wordImportOrigin = useRef<HTMLButtonElement | null>(null);
  const [wordImportSaving, setWordImportSaving] = useState(false);
  const [versionModule, versionLoadError] = useBoardModule(!accessLost && !loggingOut
    && (dialog === 'preview-version' && board.role === 'owner' || dialog === 'shared-replay' && !!linkedReplayId), loadVersionPreview);
  const VersionPreview = versionModule?.default;
  const [prototypeModule, prototypeLoadError] = useBoardModule(dialog === 'prototype', loadPrototypePlayer);
  const PrototypePlayer = prototypeModule?.default;
  const [sequenceEditorModule, sequenceEditorLoadError] = useBoardModule(dialog === 'presentation-sequence', loadPresentationSequenceEditor);
  const PresentationSequenceEditor = sequenceEditorModule?.default;
  const [boardCallOpen, setBoardCallOpen] = useState(false);
  const [boardCallStatus, setBoardCallStatus] = useState<BoardCallStatus>();
  const [boardCallModule, boardCallLoadError] = useBoardModule(boardCallOpen, loadBoardCall);
  const BoardCallPanel = boardCallModule?.default;
  const [recordingOpen, setRecordingOpen] = useState(false);
  const [recordingModule, recordingLoadError] = useBoardModule(recordingOpen, loadBoardRecording);
  const BoardRecordingPanel = recordingModule?.default;
  const [attachmentsModule, attachmentsLoadError] = useBoardModule(dialog === 'attachments', loadBoardAttachments);
  const BoardAttachments = attachmentsModule?.default;
  const [attachmentsRevision, setAttachmentsRevision] = useState(0);
  const [publishingPdfPages, setPublishingPdfPages] = useState(false);
  const pdfPageAttempts = useRef<AttachmentPageAttempts>(new Map());
  const [placedPdfFrame, setPlacedPdfFrame] = useState<{ id: string; revision: number }>();
  const [attachmentTarget, setAttachmentTarget] = useState<string>();
  const [attachmentPdfDrop, setAttachmentPdfDrop] = useState<BoardPdfDrop>();
  const attachmentOrigin = useRef<HTMLElement | null>(null);
  const [timelineModule, timelineLoadError] = useBoardModule(dialog === 'timeline', loadTimeline);
  const [accessibilityModule, accessibilityLoadError] = useBoardModule(dialog === 'accessibility' && !accessLost && !loggingOut, loadBoardAccessibility);
  const BoardAccessibility = accessibilityModule?.default;
  const accessibilityOrigin = useRef<HTMLElement | null>(null);
  const [stickyBatchModule, stickyBatchLoadError] = useBoardModule(dialog === 'sticky-batch' && !accessLost && !loggingOut, loadStickyBatch);
  const StickyBatch = stickyBatchModule?.default;
  const stickyBatchTrigger = useRef<HTMLButtonElement | null>(null);
  const [boardMermaidModule, boardMermaidLoadError] = useBoardModule(dialog === 'board-mermaid', loadMermaidImport);
  const [drawioPageModule, drawioPageLoadError] = useBoardModule(dialog === 'board-drawio', loadDrawioPageInsert);
  const [orgChartModule, orgChartLoadError] = useBoardModule(dialog === 'org-chart', loadOrgChartImport);
  const boardDiagramDialog = dialog === 'board-mermaid' || dialog === 'board-drawio' || dialog === 'org-chart';
  const boardDiagramModule = dialog === 'org-chart' ? orgChartModule : dialog === 'board-drawio' ? drawioPageModule : boardMermaidModule;
  const BoardDiagramImport = boardDiagramModule?.default;
  const boardDiagramLoadError = dialog === 'org-chart' ? orgChartLoadError : dialog === 'board-drawio' ? drawioPageLoadError : boardMermaidLoadError;
  const [boardDiagramBusy, setBoardDiagramBusy] = useState(false);
  const boardDiagramOrigin = useRef<HTMLElement | null>(null);
  const wireframeTrigger = useRef<HTMLButtonElement | null>(null);
  const pictogramCommand = useRef(false);
  const [pictogramSession, setPictogramSession] = useState<symbol>();
  const [addMenuAnchor, setAddMenuAnchor] = useState<HTMLButtonElement | null>(null);
  const [wireframeError, setWireframeError] = useState('');
  const [noteClusterModule, noteClusterLoadError] = useBoardModule(dialog === 'note-cluster', loadNoteCluster);
  const NoteClusterDialog = noteClusterModule?.default;
  const [noteClusterIds, setNoteClusterIds] = useState<string[]>([]);
  const [noteSummary, setNoteSummary] = useState<NoteSummaryBinding>();
  const noteSummaryOrigin = useRef<HTMLElement | null>(null);
  const [noteSummaryModule, noteSummaryLoadError] = useBoardModule(dialog === 'note-summary', loadNoteSummary);
  const NoteSummaryDialog = noteSummaryModule?.default;
  const [placedNoteCluster, setPlacedNoteCluster] = useState<NoteClusterReceipt>();
  const noteClusterOrigin = useRef<HTMLElement | null>(null);
  const noteClusterPreviewBinding = useRef<{ requestId: string; draftScope: string; endpoint: NoteClusterEndpoint }>(undefined);
  const noteClusterWriting = useRef(false);
  const gridAreaWriting = useRef(false);
  const gridCutWriting = useRef(false);
  const [gridAreaBusy, setGridAreaBusy] = useState(false);
  const [gridAreaPreview, setGridAreaPreview] = useState<{ draftScope: string; changes: GridAreaPreview; revision?: number }>();
  const [createdGridArea, setCreatedGridArea] = useState<{ id: string; revision: number }>();
  const [recoveredObject, setRecoveredObject] = useState<{ id: string; revision: number; attempt: RecoveryAttempt }>();
  const [createdGridNote, setCreatedGridNote] = useState<{
    id: string; areaId: string; revision: number; draftScope: string; selection: typeof selectionContext.current;
  }>();
  const gridHistoryRetry = useRef<{ entry: HistoryEntry; direction: 'undo' | 'redo'; id: string } | undefined>(undefined);
  const [noteClusterBusy, setNoteClusterBusy] = useState(false);
  const conversionAttempt = useRef<ConversionAttempt>(undefined);
  const conversionFlight = useRef<AbortController>(undefined);
  const [pendingConversion, setPendingConversion] = useState<ConversionAttempt>();
  const discardConversion = useCallback(() => {
    conversionAttempt.current = undefined;
    conversionFlight.current?.abort();
    conversionFlight.current = undefined;
    setPendingConversion(undefined);
  }, []);
  const connectorStepWriting = useRef<AbortController | null>(null);
  const [connectorStepBusy, setConnectorStepBusy] = useState(false);
  const connectorStepRetry = useRef<ConnectorStepAttempt>(undefined);
  const [placedConnectorStep, setPlacedConnectorStep] = useState<(ConnectorStepReceipt & { scope: string; propertyFocusFrom: Element | null })>();
  const discardConnectorStep = useCallback(() => {
    const flight = connectorStepWriting.current;
    connectorStepWriting.current = null;
    connectorStepRetry.current = undefined;
    flight?.abort();
    setConnectorStepBusy(false);
    setPlacedConnectorStep(undefined);
  }, []);
  useEffect(() => () => {
    connectorStepRetry.current = undefined;
    connectorStepWriting.current?.abort();
    connectorStepWriting.current = null;
  }, []);
  const noteClusterRetry = useRef<{ previousRequestId: string; direction: NoteClusterDirection; requestId: string; endpoint: NoteClusterEndpoint }>(undefined);
  const [noteClusterConflict, setNoteClusterConflict] = useState<{ entry: HistoryEntry; direction: NoteClusterDirection; message: string }>();
  const [milestoneRevision, setMilestoneRevision] = useState(0);
  const milestoneReadEpoch = useRef(0);
  const knownMilestones = useRef<TimelineMilestoneState | undefined>(undefined);
  const [allowVisitorLinks, setAllowVisitorLinks] = useState(Boolean(initialSnapshot.visitorLinks));
  const [allowVisitorContribution, setAllowVisitorContribution] = useState(initialSnapshot.visitorContribution === true);
  const [allowVisitorNoteComments, setAllowVisitorNoteComments] = useState(initialSnapshot.visitorNoteComments === true);
  const [stickyReactionsAvailable, setStickyReactionsAvailable] = useState(false);
  const [stickyReactionCountsAvailable, setStickyReactionCountsAvailable] = useState(false);
  const [stickyReactionToggleAvailable, setStickyReactionToggleAvailable] = useState(false);
  const [stickyReactionTarget, setStickyReactionTarget] = useState<{ id: string; observedRevision: number }>();
  const stickyReactionPanelId = useRef<string | undefined>(undefined);
  const [visitorCommentObjectId, setVisitorCommentObjectId] = useState<string>();
  const [visitorAccessRevision, setVisitorAccessRevision] = useState(0);
  const [allowLiveBoardEmbeds, setAllowLiveBoardEmbeds] = useState(Boolean(initialSnapshot.liveBoardEmbeds));
  const [allowBoardNoteGrants, setAllowBoardNoteGrants] = useState(Boolean(initialSnapshot.boardNoteGrants));
  const [allowActivityAudience, setAllowActivityAudience] = useState(Boolean(initialSnapshot.activityAudience));
  const [audienceRankingEnabled, setAudienceRankingEnabled] = useState(Boolean(initialSnapshot.audienceQuizRanking));
  const [cardTableModule, cardTableLoadError] = useBoardModule(dialog === 'card-table', loadCardTable);
  const [tableCardId, setTableCardId] = useState<string>();
  const [stageModule, stageLoadError] = useBoardModule(dialog === 'frame-stage' && board.role === 'owner', loadFrameStage);
  const [stageFrameId, setStageFrameId] = useState<string>();
  const stageOrigin = useRef<HTMLElement | null>(null);
  const stageDrafts = useRef<FrameStageDrafts>(new Map());
  const [appearanceModule, appearanceLoadError] = useBoardModule(dialog === 'appearance', loadBoardAppearance);
  const [coverModule, coverLoadError] = useBoardModule(dialog === 'cover' && board.role === 'owner', loadBoardCover);
  const [liveEmbedModule, liveEmbedLoadError] = useBoardModule(dialog === 'live-embed' && board.role === 'owner', loadLiveBoardEmbed);
  const LiveBoardEmbedControls = liveEmbedModule?.LiveBoardEmbedControls;
  const [coverPublishing, setCoverPublishing] = useState(false);
  const [coverDraft, setCoverDraft] = useState<CoverDraft>();
  const [coverRegion, setCoverRegion] = useState<BoardCoverRegion>();
  const [coverAreaMode, setCoverAreaMode] = useState<'pick' | 'preview' | null>(null);
  const coverPicking = coverAreaMode === 'pick';
  const coverPickingRef = useRef(coverPicking);
  coverPickingRef.current = coverPicking;
  const coverChanges = useRef(0);
  const classificationChanges = useRef(0);
  const [classificationRevision, setClassificationRevision] = useState(0);
  const [spaceMoveModule, spaceMoveLoadError] = useBoardModule(dialog === 'space-move' && board.role === 'owner', loadBoardSpaceMove);
  const [movingBoardSpace, setMovingBoardSpace] = useState(false);
  const BoardSpaceMove = spaceMoveModule?.default;
  const spaceMovePath = `/boards/${encodeURIComponent(initialBoard.id)}/space-move`;
  const loadSpaceMove = useCallback((signal: AbortSignal) => request<BoardSpaceMoveOptions>(spaceMovePath, 'GET', undefined, signal,
    { 'X-MonApp-Account': user.id }), [spaceMovePath, user.id]);
  const previewSpaceMove = useCallback((input: { destinationSpaceId: string; draftScope: string }, signal: AbortSignal) =>
    request<{ preview: BoardSpaceMovePreview }>(`${spaceMovePath}/preview`, 'POST', input, signal, { 'X-MonApp-Account': user.id }),
  [spaceMovePath, user.id]);
  const moveBoardSpace = useCallback((input: { destinationSpaceId: string; draftScope: string; previewToken: string }, signal: AbortSignal) =>
    request<BoardSpaceMoveResult>(spaceMovePath, 'POST', input, signal, { 'X-MonApp-Account': user.id }), [spaceMovePath, user.id]);
  const [classificationModule, classificationLoadError] = useBoardModule(dialog === 'classification' && Boolean(board.organizationId), loadBoardClassificationDialog);
  const [classificationSaving, setClassificationSaving] = useState(false);
  const classificationPath = `/boards/${encodeURIComponent(initialBoard.id)}/classification`;
  const loadBoardClassification = useCallback(async (signal: AbortSignal) => {
    return request<BoardClassificationView>(classificationPath, 'GET', undefined, signal, { 'X-MonApp-Account': user.id });
  }, [classificationPath, user.id]);
  const [roomChatModule, roomChatLoadError] = useBoardModule(panel === 'discussion' && !accessLost && !loggingOut, loadRoomChat);
  const [workshopModule, workshopLoadError] = useBoardModule(panel === 'workshop' && !accessLost && !loggingOut, loadBoardWorkshop);
  const [breakoutModule, breakoutLoadError] = useBoardModule(dialog === 'breakouts' && !accessLost && !loggingOut, loadBreakoutFrames);
  const [codeModule, codeLoadError] = useBoardModule(dialog === 'code-block', loadCodeBlockEditor);
  const [documentModule, documentLoadError] = useBoardModule(dialog === 'document', loadBoardDocument);
  const [chartModule, chartLoadError] = useBoardModule(dialog === 'chart' || dialog === 'chart-from-grid', loadBoardChart);
  const [commentPreferencesModule, commentPreferencesLoadError] = useBoardModule(dialog === 'comment-preferences', loadCommentPreferences);
  const [formatId, setFormatId] = useState<string>();
  const formatOrigin = useRef<HTMLElement | null>(null);
  const documentEditIdentity = useRef<{ id: string; incarnation: object } | undefined>(undefined);
  const documentSuggestionsRead = useRef<{ id: string; notify: () => void } | null>(null);
  const [documentSuggestionBusy, setDocumentSuggestionBusy] = useState(false);
  const TimelineView = timelineModule?.default;
  const CardTableView = cardTableModule?.default;
  const StageView = stageModule?.default;
  const AppearanceView = appearanceModule?.default;
  const CoverDialog = coverModule?.default;
  const BoardClassificationDialog = classificationModule?.default;
  const CoverPicker = coverModule?.BoardCoverPicker;
  const RoomChatPanel = roomChatModule?.default;
  const BoardWorkshop = workshopModule?.default;
  const BreakoutFrames = breakoutModule?.default;
  const [activityResultAttempts] = useState<ActivityResultAttemptCache>(() => new Map());
  const CodeEditor = codeModule?.default;
  const DocumentEditor = documentModule?.default;
  const ChartEditor = chartModule?.default;
  const ChartFromGrid = chartModule?.ChartFromGrid;
  const CommentPreferences = commentPreferencesModule?.default;
  const [menu, setMenu] = useState(false);
  const [boardContext, setBoardContext] = useState<BoardContext | null>(null);
  const [externalPaste, setExternalPaste] = useState<ExternalPasteDraft>();
  const [canvasTouchInput, setCanvasTouchInput] = useState(false);
  const [placingNote, setPlacingNote] = useState<BoardObject | null>(null);
  const [quickDestination, setQuickDestination] = useState<{ id: string; scope: string } | null>(null);
  const quickDestinationInput = useRef<HTMLInputElement>(null);
  const [quickNoteTags, setQuickNoteTags] = useState<NoteTagsDialog>();
  const quickTagsInput = useRef<HTMLInputElement>(null);
  const restoreQuickTagsFocus = useRef(false);
  const quickTagsButton = useCallback((button: HTMLButtonElement | null) => {
    if (button && restoreQuickTagsFocus.current) {
      selectionToolbarFocusRequest.current = button;
      restoreQuickTagsFocus.current = false;
    }
  }, []);
  const noteLockRequest = useRef<AbortController | null>(null);
  const [commentComposeRequest, setCommentComposeRequest] = useState<{ objectId: string } | null>(null);
  const clearCommentComposeRequest = useCallback(() => setCommentComposeRequest(null), []);
  const [grid, setGrid] = useState(() => readGridPreferences(user.id));
  const [canvasWheelMode, setCanvasWheelMode] = useState(() => readCanvasWheelMode(user.id));
  const lastVisibleGrid = useRef<Exclude<GridPreferences['style'], 'none'>>(grid.style === 'lines' ? 'lines' : 'dots');
  const backgroundChanges = useRef(0);
  const [showCursors, setShowCursors] = useState(true);
  const [showMinimap, setShowMinimap] = useState(false);
  const [showShapeDimensions, setShowShapeDimensions] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingPptx, setExportingPptx] = useState(false);
  const [exportingDocumentPdf, setExportingDocumentPdf] = useState(false);
  const [documentPdfFailure, setDocumentPdfFailure] = useState('');
  const documentPdfExport = useRef<AbortController | null>(null);
  const pptxExport = useRef<AbortController | null>(null);
  useEffect(() => () => {
    pptxExport.current?.abort();
    pptxExport.current = null;
  }, []);
  const [zoomPercent, setZoomPercent] = useState(100);
  const displayZoom = useCallback((zoom: number) => setZoomPercent(Math.round(zoom * 100)), []);
  const [startView, setStartView] = useState<BoardView | null>(initialSnapshot.startView ?? null);
  const [cameraCommand, setCameraCommand] = useState<BoardCameraCommand | undefined>(() =>
    initialSnapshot.startView && !linkedObject && !linkedComment ? { action: 'start', view: initialSnapshot.startView, token: 0 } : undefined);
  const showOutsideCanvas = revealOutsideCanvas || Boolean(declaredCanvasBounds && cameraCommand && (
    (cameraCommand.action === 'center' || cameraCommand.action === 'focus') && cameraCommand.bounds
      && !canvasBoundsContainTarget(declaredCanvasBounds, cameraCommand.bounds)
    || cameraCommand.action === 'follow' && cameraCommand.view && !canvasBoundsContainPoint(declaredCanvasBounds, cameraCommand.view)
    || cameraCommand.action === 'selection' && cameraCommand.keepRevealedBounds));
  const initialObjectOpening = useRef<{ link: NonNullable<ObjectLink>; open: () => boolean;
    focused?: { object: BoardObject; revision: number } } | null>(null);
  const [presentationOpen, setPresenting] = useState(false);
  const diagramPresentation = useRef({ local: false, shared: false, offerId: null as string | null });
  const [sharedPresentation, setSharedPresentation] = useState<SharedPresentation | null>(null);
  const [sharedMode, setSharedMode] = useState<string | null>(null);
  const [sharedOutlineCue, setSharedOutlineCue] = useState<{ id: string; step: number; note: BoardObject; navigationAt?: number }>();
  const currentSharedOutlineCue = useRef<typeof sharedOutlineCue>(undefined);
  const appliedSharedOutlineStep = useRef<{ id: string; step: number }>(undefined);
  const joinedSharedPresentation = useRef<string | null>(null);
  const sharedCanvas = Boolean(sharedMode && sharedPresentation?.id === sharedMode && sharedPresentation.canvas);
  const presenting = presentationOpen && !sharedCanvas;
  const canvasMode = useRef(false);
  const [dismissedPresentation, setDismissedPresentation] = useState<string | null>(null);
  const [presentationOffer, setPresentationOffer] = useState<SharedPresentationOffer | null>(null);
  const [handoffTarget, setHandoffTarget] = useState('');
  const [handoffPendingSession, setHandoffPendingSession] = useState<string | null>(null);
  const handoffCommand = useRef<{ sessionId: string; expecting: boolean } | null>(null);
  const sharingIntent = useRef(false);
  const handoffIntent = useRef(false);
  const handoffOrigin = useRef<HTMLButtonElement | null>(null);
  const [notice, setNotice] = useState('');
  const [canvasObjectAnnouncement, setCanvasObjectAnnouncement] = useState<{ attempt: number; text: string }>();
  const [undoHistory, setUndoHistory] = useState<HistoryEntry[]>([]);
  const recoveryAttempts = useRef(new Map<string, RecoveryAttempt>());
  const [redoHistory, setRedoHistory] = useState<HistoryEntry[]>([]);
  const [outlineSearch, setOutlineSearch] = useState('');
  const [outlinePage, setOutlinePage] = useState(1);
  const [outlineFilters, showOutlineFilters] = useState(false);
  const [outlineType, setOutlineType] = useState<TextSearchType>('all');
  const [outlineCase, setOutlineCase] = useState(false);
  const [outlineWholeWord, setOutlineWholeWord] = useState(false);
  const [outlineTag, setOutlineTag] = useState('');
  const [outlineColor, setOutlineColor] = useState('');
  const [outlineEditor, setOutlineEditor] = useState('');
  const [noteEditorBadges, setNoteEditorBadges] = useState<boolean>();
  const [stickyInformationSupported, setStickyInformationSupported] = useState(false);
  const [imageCropSupported, setImageCropSupported] = useState(false);
  const [connectorAttachmentSupported, setConnectorAttachmentSupported] = useState(false);
  const [stickyInformation, setStickyInformation] = useState<StickyInformationTarget>();
  const [stickyInformationResult, setStickyInformationResult] = useState<{ target: StickyInformationTarget; data?: StickyInformation }>();
  const [replaceVisible, showReplace] = useState(false);
  const [replacement, setReplacement] = useState('');
  const [outlineFocusRequest, setOutlineFocusRequest] = useState<{ target: OutlineFocus }>();
  const [objectLinkId, setObjectLinkId] = useState<string | null>(null);
  const [noteFrameId, setNoteFrameId] = useState<string | null>(null);
  const presenterNotesTrigger = useRef<HTMLButtonElement | null>(null);
  const presenterDrafts = useRef<PresenterNoteDrafts>(new Map());
  const [selectedVersion, setSelectedVersion] = useState<BoardVersion>();
  const versionPreviewButton = useRef<HTMLButtonElement | null>(null);
  const boardOptionsButton = useRef<HTMLButtonElement | null>(null);
  const closeRecording = useCallback(() => {
    setRecordingOpen(false);
    boardOptionsButton.current?.focus();
  }, []);
  const [versionListRevision, setVersionListRevision] = useState(0);
  const [commentsOnlySelection, setCommentsOnlySelection] = useState(false);
  const [commentFollowsRevision, setCommentFollowsRevision] = useState(0);
  const [roomChatRevision, setRoomChatRevision] = useState(0);
  const [roomChatUnread, setRoomChatUnread] = useState(false);
  const roomChatActive = useRef(false);
  const roomChatTrigger = useRef<HTMLButtonElement>(null);
  const roomChatHeading = useRef<HTMLHeadingElement>(null);
  const roomChatDraft = useRef<RoomChatDraft>({ text: '', id: null });
  const readRoomChat = useCallback(() => setRoomChatUnread(false), []);
  useLayoutEffect(() => {
    roomChatActive.current = panel === 'discussion' && !accessLost && !loggingOut;
    if (roomChatActive.current) roomChatHeading.current?.focus({ preventScroll: true });
    if (accessLost || loggingOut) roomChatDraft.current = { text: '', id: null };
  }, [accessLost, loggingOut, panel]);
  const socket = useRef<WebSocket | null>(null);
  const boardCallTrigger = useRef<HTMLButtonElement>(null);
  const boardCallObserver = useRef<(message: BoardCallEvent) => void>(undefined);
  const boardCallId = useRef<string | null>(null);
  const boardCallIntent = useRef(false);

  const observeBoardCall = useCallback((observe: (message: BoardCallEvent) => void) => {
    boardCallObserver.current = observe;
    return () => { if (boardCallObserver.current === observe) boardCallObserver.current = undefined; };
  }, []);

  const sendBoardCall = useCallback((action: BoardCallAction) => {
    if (action.type === 'call-leave') {
      boardCallIntent.current = false;
      boardCallId.current = null;
    }
    const connection = socket.current;
    if (!connection || connection.readyState !== WebSocket.OPEN) return false;
    if (action.type === 'call-start' || action.type === 'call-join') boardCallIntent.current = true;
    connection.send(JSON.stringify(action));
    return true;
  }, []);

  const dismissBoardCall = useCallback(() => {
    boardCallIntent.current = false;
    if (boardCallId.current) sendBoardCall({ type: 'call-leave', callId: boardCallId.current });
    setBoardCallOpen(false);
  }, [sendBoardCall]);

  const cancelBoardCallJoin = useCallback(() => {
    if (!boardCallId.current) boardCallIntent.current = false;
  }, []);

  useLayoutEffect(() => {
    if (loggingOut || accessLost) dismissBoardCall();
  }, [accessLost, dismissBoardCall, loggingOut]);

  const imageInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);
  const replaceImage = useRef<BoardObject | null>(null);
  const presentationButton = useRef<HTMLButtonElement>(null);
  const outlineSearchInput = useRef<HTMLInputElement>(null);
  const outlineHeading = useRef<HTMLHeadingElement>(null);
  const openedComment = useRef<CommentLink>(null);
  const propertyHeading = useRef<HTMLHeadingElement>(null);
  const previousPanel = useRef<Panel | null>(null);
  const frameCamera = useRef(0);
  const lastPresence = useRef(0);
  const viewCenter = useRef<BoardView>({ x: 320, y: 220, zoom: 1 });
  const canvasArea = useRef<HTMLDivElement>(null);
  const canvasActions = useRef<HTMLDivElement>(null);
  const canvasControls = useRef<HTMLDivElement>(null);
  const [diagramSession, setDiagramSession] = useState<DiagramSession | null>(null);
  const activeDiagram = useRef<DiagramSession | null>(null);
  const [prototypeLink, setPrototypeLink] = useState<PrototypeLinkSession | null>(null);
  const activePrototypeLink = useRef<PrototypeLinkSession | null>(null);
  const lastDiagramProjection = useRef<DiagramFrameProjection | null>(null);
  const diagramEntry = useRef<HTMLButtonElement>(null);
  const restoreDiagramFocus = useRef<'entry' | 'surface' | null>(null);
  const lostAccessReturn = useRef<HTMLButtonElement>(null);

  const closeDiagram = useCallback((fromControl = false) => {
    const current = activeDiagram.current;
    if (!current) return;
    activeDiagram.current = null;
    lastDiagramProjection.current = null;
    restoreDiagramFocus.current = fromControl ? 'entry' : 'surface';
    setDiagramSession(null);
    if (!fromControl) setSelectedIds([]);
    setCameraCommand(previous => ({ action: 'start', view: current.view, token: (previous?.token ?? 0) + 1 }));
  }, []);
  const cursorChatLayer = useRef<CursorChatLayerHandle>(null);
  const cursorChatPrivate = useRef(Boolean(initialSnapshot.privateRoundActive));
  const { allowed: cursorChatAllowed, draft: cursorChatDraft, messages: cursorChatMessages, open: openCursorChat,
    close: closeCursorChat, update: updateCursorChat, submit: submitCursorChat, applyPolicy: applyCursorChatPolicy, clearMessages: clearCursorChatMessages,
    reset: resetCursorChat, movePointer: moveCursorChatPointer, receive: receiveCursorChat } = useCursorChat(socket, viewCenter);
  const lastViewSent = useRef<{ view: BoardView; time: number; connection: WebSocket } | null>(null);
  const viewTimer = useRef(0);
  const followingRef = useRef<BoardParticipant | null>(null);
  const localNavigationAt = useRef(-Infinity);
  const focusRequestedAt = useRef(-Infinity);
  const reactedAt = useRef(-Infinity);
  const reactionOrigin = useRef<HTMLElement | null>(null);
  const fileJobs = useRef(0);
  const sendWindow = useRef({ since: 0, count: 0 });
  const sendTimer = useRef(0);
  const paint = useRef(0);
  const connectedShapeSelection = useRef<{ sourceId: string; targetId: string; scope: string | undefined }>(undefined);
  const seeded = useRef(false);
  const draftWarningShown = useRef(false);
  const [sync] = useState<SyncState>(() => ({
    objects: objectIndex(initialSnapshot.objects), objectsDirty: false, framesDirty: false,
    positionEdits: new Set(), publishedObjects: initialSnapshot.objects,
    publishedIndices: new Map(initialSnapshot.objects.map((object, index) => [object.id, index])),
    revision: initialSnapshot.revision, pending: new Map(), pendingByObject: new Map(),
    editorUnlockNeedsCommit: initialBoard.role === 'editor', awaitingCommit: new Set(), facilitatorLockShapes: false, connectedShapeActions: false, connectorStepActions: false,
    diagramMoves: false, diagramMovesSent: new Set(), documentMerges: false, prototypeBranchAnd: false, stickyResizeBatches: false,
    stickyFillBatches: false, stickyTextSizeBatches: false, stickyTypographyBatches: false, stickyAppearance: false,
    shapeRotation: false, labelRotation: false, textResize: false, presentationOutline: false, presentationOutlineOrder: false,
    presentationOutlineParagraphs: false, presentationOutlineFocus: false, presentationOutlineParagraphFocus: false,
    stickySketches: false, stickySketchClipboard: false, workshopShapeCopy: false, workshopShapeBatch: false, workshopShapeBatchMixed: false, workshopShapePaste: false,
    stickyLockBatches: false,
    pictogramColors: false, pictogramSeries: new Map(),
    stickyUnlockAll: false, imageSizeBatches: false, layerStepBatches: false, tableIndependentCopies: false,
    objectTypeConversions: false,
    objectShapeConversions: false,
    objectShapeConversionTargets: false,
    objectShapeParagraphs: false,
    frameAppearance: false,
    frameObjectDrops: false, frameObjectDropBatches: false, gridAreas: false, gridAreaNoteCreation: false, gridAreaRoundNotes: false, gridAreaNoteAppearance: false,
    gridAreaCopyBatches: false, gridAreaCutBatches: false,
    frameDropsSent: new Set(),
    richTextTypes: [], richTextLists: false, richTextLinks: false, richCopyBatches: false, richDeleteBatches: false,
    noteDragCopies: false, objectDragCopies: false,
    richTextCells: false, richTextCellLists: false, richTextCellLinks: false,
    tableTextFormats: emptyTableTextFormats, publishedTableTextFormats: emptyTableTextFormats,
    richTextFormats: emptyRichTextFormats, publishedRichTextFormats: emptyRichTextFormats,
    textBackgrounds: emptyTextBackgrounds, publishedTextBackgrounds: emptyTextBackgrounds, textBackgroundEdits: false,
    richTextEpoch: 0, richTextLocalCreations: new Map(),
    pendingBatches: new Map(), batchByOperation: new Map(), pendingCompletions: new Map(), historyOrder: 0,
    sent: new Set(), retryAt: new Map(), draftStatus: new Map(), recovered: new Set(), formulaDrafts: new Set(), relationDrafts: new Set(), outbox: null, writeAllowed: false,
    tableFieldEdits: false, tableRowFormulas: false, tableRowRelations: false, nativeTableFieldArchive: false, nativeGridAreaArchive: false,
    peers: emptyPeerRoster, ready: false, readyPublished: false, terminal: false,
  }));
  const onRichTextDraftChange = useCallback((dirty: boolean) => {
    const scope = richTextView.current.scope;
    if (!dirty && richTextDraftDirty.current && sync.richTextAttempt?.intent === 'draft') sync.richTextAttempt = undefined;
    richTextDraftDirty.current = dirty && !sync.terminal && Boolean(scope && scope === richTextScopeKey(sync));
  }, [sync]);
  const onRichCellDraftChange = useCallback((dirty: boolean) => {
    richCellDraftDirty.current = dirty && !sync.terminal && sync.richTextCells;
  }, [sync]);
  const resetRichTextDraft = useCallback(() => {
    richTextDraftDirty.current = false;
    richCellDraftDirty.current = false;
    sync.richTextAttempt = undefined;
    finishRichTextWrite(sync);
    finishRichCellWrite(sync, 'conflict');
    richCellHistoryRetry.current = null;
    setRichTextEditRequest(undefined);
  }, [sync]);

  const confirmRecovery = useCallback((operation: BoardOperation, afterRevision: number) => {
    if (operation.kind !== 'create') return;
    const attempt = recoveryAttempts.current.get(operation.id);
    if (!attempt || attempt.committed || sync.draftScope !== attempt.scope || !sync.writeAllowed) return;
    attempt.committed = true;
    recoveryAttempts.current.delete(operation.id);
    const restored: HistoryEntry = {
      undo: [{ kind: 'delete', objectId: operation.object.id, expectedCreatedRevision: afterRevision }],
      redo: [{ kind: 'create', object: operation.object }], atomic: false, order: attempt.order, afterRevision,
    };
    setUndoHistory(history => [...history, restored].sort((first, second) => first.order - second.order).slice(-50));
    setRedoHistory([]);
    setNotice('Objet récupéré sur le tableau.');
    if (attempt.canReveal()) setRecoveredObject({ id: operation.object.id, revision: afterRevision, attempt });
  }, [sync]);

  const editorRole = board.role === 'owner' || board.role === 'editor';
  const organizationBoard = Boolean(initialBoard.organizationId);
  const canReadBoardFiles = board.role === 'owner' || !board.classification?.restrictReplication;
  const canReplicateContent = !accessLost && !loggingOut && !renewingSession && canReadBoardFiles && (!organizationBoard || status === 'live');
  const background = board.background ?? defaultBoardBackground;
  const currentEditScope = sync.draftScope;
  useLayoutEffect(() => {
    const attempts = pdfPageAttempts.current;
    if (accessLost || loggingOut || !editorRole || !canReadBoardFiles) attempts.clear();
    else if (currentEditScope) for (const [key, attempt] of attempts) {
      if (attempt.scope !== currentEditScope) attempts.delete(key);
    }
  }, [accessLost, canReadBoardFiles, currentEditScope, editorRole, loggingOut]);
  const replication = useRef({ role: board.role, restricted: Boolean(board.classification?.restrictReplication),
    connected: false, revoked: false, renewingSession: false, allowed: canReplicateContent, epoch: 0 });
  const tableViewAccess = useRef<AbortController | null>(null);
  const setReplicationAllowed = useCallback((allowed: boolean) => {
    if (replication.current.allowed === allowed) return;
    replication.current.allowed = allowed;
    if (!allowed) {
      replication.current.epoch++;
      pptxExport.current?.abort();
      documentPdfExport.current?.abort();
      tableViewAccess.current?.abort();
      tableViewAccess.current = null;
    }
  }, []);
  const protectTableViewAccess = useCallback((signal: AbortSignal) => {
    if (!replication.current.allowed) return AbortSignal.abort();
    tableViewAccess.current ??= new AbortController();
    return AbortSignal.any([signal, tableViewAccess.current.signal]);
  }, []);
  const hasReplicationAccess = useCallback(() => {
    const { role, restricted, connected, revoked, renewingSession } = replication.current;
    return !revoked && !renewingSession && (!organizationBoard || (connected && (!restricted || role === 'owner')));
  }, [organizationBoard]);
  const updateReplicationAccess = useCallback((change: Partial<Pick<typeof replication.current, 'role' | 'restricted' | 'connected' | 'revoked' | 'renewingSession'>>) => {
    Object.assign(replication.current, change);
    if (!hasReplicationAccess()) setReplicationAllowed(false);
    const { role, restricted } = replication.current;
    if (connectorStepRetry.current && role !== 'owner' && (role !== 'editor' || (organizationBoard && restricted))) {
      discardConnectorStep();
      setNotice('Vos droits actuels ne permettent plus de confirmer la commande de connecteur.');
    }
  }, [discardConnectorStep, hasReplicationAccess, organizationBoard, setReplicationAllowed]);
  // A server event can revoke access before React commits the corresponding controls.
  useLayoutEffect(() => {
    setReplicationAllowed(canReplicateContent && hasReplicationAccess());
    const invalid = (stored: { scope: string; epoch: number }) => !editorRole || status !== 'live' || !replication.current.allowed
      || !sync.writeAllowed || stored.scope !== sync.draftScope || stored.epoch !== replication.current.epoch;
    if (styleClipboard && invalid(styleClipboard)) setStyleClipboard(null);
    if (textStyleClipboard && invalid(textStyleClipboard)) setTextStyleClipboard(null);
  });
  useLayoutEffect(() => () => setReplicationAllowed(false), [setReplicationAllowed]);
  const navigationFrame = !accessLost && !loggingOut && editorRole && breakoutSession?.lockNavigation && breakoutSession.frameId
    ? presentationFrames.find(frame => frame.id === breakoutSession.frameId && frame.w > 0 && frame.h > 0) : undefined;
  breakoutNavigation.current = Boolean(navigationFrame);
  const canUseSharedTableView = canReplicateContent && contentReady && status === 'live'
    && !presenting && !navigationFrame && !privateRoundActive;
  const sharedTableViewAccess: SharedTableViewAccess | undefined = canUseSharedTableView ? {
    canPublish: board.role === 'owner' && sync.writeAllowed && !!sync.draftScope,
    protectAccess: protectTableViewAccess,
    assertCurrent(writing) {
      const { allowed, connected, revoked, renewingSession, role } = replication.current;
      const proof = organizationProofDeadline.current;
      if (!allowed || !connected || revoked || renewingSession || !sync.ready || sync.terminal
        || socket.current?.readyState !== WebSocket.OPEN || cursorChatPrivate.current || breakoutNavigation.current
        || (proof && (proof.monotonic <= performance.now() || proof.wall <= Date.now()))
        || (writing && (role !== 'owner' || !sync.writeAllowed || !sync.draftScope))) {
        throw new Error('Rouvrez la grille en direct pour utiliser sa vue partagée.');
      }
    },
    request(objectId, generation, change, signal) {
      const endpoint = `/boards/${encodeURIComponent(board.id)}/table-shared-view/${encodeURIComponent(objectId)}?generation=${generation}`;
      return request<SharedTableViewState>(endpoint, change ? 'PUT' : 'GET',
        change && { ...change, draftScope: sync.draftScope }, AbortSignal.any([signal, AbortSignal.timeout(8000)]), { 'X-MonApp-Account': user.id });
    },
  } : undefined;
  const canCompareVersion = board.role === 'owner' && canReplicateContent && contentReady && status === 'live'
    && !presenting && !navigationFrame && !privateRoundActive;
  function hasVersionComparisonAccess() {
    const access = replication.current;
    const proof = organizationProofDeadline.current;
    return canCompareVersion && access.role === 'owner' && access.connected && !access.revoked && !access.renewingSession
      && sync.ready && !sync.terminal && socket.current?.readyState === WebSocket.OPEN
      && !cursorChatPrivate.current && !breakoutNavigation.current
      && (!proof || (proof.monotonic > performance.now() && proof.wall > Date.now()));
  }
  function canReadVersionComparison() {
    return replication.current.allowed && hasVersionComparisonAccess();
  }
  function readConfirmedVersionScene() {
    if (!canReadVersionComparison()) return;
    return { revision: sync.revision, objects: sync.objects,
      ...(sync.richTextCells && { tableTextFormats: sync.tableTextFormats }),
      ...(sync.richTextLists && sync.richTextLinks && { textFormats: sync.richTextFormats,
        shapeLabels: richTextShapeLabelTypes.every(type => sync.richTextTypes.includes(type)) }) };
  }
  async function restoreVersionNote(versionId: string, input: { operationId: string; objectId: string; expectedText: string | null;
    expectedTextFormat?: BoardLabelTextFormat | null }, signal: AbortSignal) {
    const draftScope = sync.draftScope;
    if (!canReadVersionComparison() || !sync.writeAllowed || !draftScope) {
      throw new Error('Rouvrez le tableau en direct pour rétablir le texte.');
    }
    if (sync.pendingByObject.has(input.objectId)) {
      throw new Error('La note a changé depuis cette comparaison. Recalculez la comparaison.');
    }
    await request<{ revision: number }>(`/boards/${encodeURIComponent(board.id)}/versions/${encodeURIComponent(versionId)}`, 'PATCH',
      { ...input, draftScope }, AbortSignal.any([signal, AbortSignal.timeout(8000)]), { 'X-MonApp-Account': user.id });
  }

  const canEdit = !accessLost && !loggingOut && !renewingSession && contentReady && editingReady && editorRole;
  const noteEditorFiltersActive = panel === 'outline' && (outlineFilters || outlineEditor) && (outlineType === 'all' || outlineType === 'sticky');
  const noteEditorSurface = !accessLost && !loggingOut && !renewingSession && contentReady && status === 'live' && !presenting
    && !privateRoundActive && noteEditorBadges !== undefined;
  const noteEditorScope = noteEditorSurface && (noteEditorBadges || noteEditorFiltersActive)
    ? `${board.id}/${user.id}/${board.role}/${noteEditorFiltersActive ? 'all' : 'badges'}` : undefined;
  const loadNoteEditors = useCallback((signal: AbortSignal) =>
    request<NoteEditorSnapshot>(
      `/boards/${encodeURIComponent(board.id)}/note-last-editors${noteEditorFiltersActive ? '' : '?badges=1'}`,
      'GET', undefined, signal, { 'X-MonApp-Account': user.id }),
  [board.id, noteEditorFiltersActive, user.id]);
  const authorizeNoteEditor = useCallback(() => !logoutPending.current && checkOrganizationProof.current(), [logoutPending]);
  const { editors: latestNoteEditors, invalidate: noteEditorChange } = useNoteLastEditors(noteEditorScope, loadNoteEditors, authorizeNoteEditor);
  const noteEditorSnapshot = latestNoteEditors && latestNoteEditors.revision <= revision ? latestNoteEditors : undefined;
  const noteEditorLabels = useMemo(() => {
    if (noteEditorBadges && noteEditorSnapshot) {
      return new Map(noteEditorSnapshot.editors.filter(editor => editor.badge)
        .map(editor => [editor.objectId, noteEditorName(editor)]));
    }
  }, [noteEditorBadges, noteEditorSnapshot]);
  async function changeNoteEditorBadges(ids: string[], show: boolean) {
    const connection = socket.current;
    const scope = sync.draftScope;
    if (!noteEditorSurface || !canEdit || !scope || !sync.ready || !sync.writeAllowed
      || connection?.readyState !== WebSocket.OPEN || !authorizeNoteEditor()) return;
    try {
      await request(`/boards/${encodeURIComponent(board.id)}/note-last-editors`, 'PUT',
        { ids, show, observedRevision: sync.revision, draftScope: scope }, AbortSignal.timeout(8_000),
        { 'X-MonApp-Account': user.id });
    } catch (error) {
      if (socket.current === connection && sync.draftScope === scope && authorizeNoteEditor()) setNotice(errorText(error));
    }
  }
  const workshopLimits = board.role !== 'owner' && workshopTools?.active ? workshopTools : undefined;
  const workshopDrawingAllowed = workshopLimits?.drawing !== false;
  const workshopImagesAllowed = workshopLimits?.images !== false;
  const workshopShapesAllowed = workshopLimits?.shapes !== false;
  const workshopToolAllowed = useCallback((tool: 'images' | 'drawing' | 'shapes') => {
    const state = workshopToolsRef.current;
    return !state?.active || replication.current.role === 'owner' || state[tool] !== false;
  }, []);
  const workshopCreationAllowed = useCallback((tool: Tool | 'video') => workshopCanvasToolVisible(
    tool, workshopToolAllowed('drawing'), workshopToolAllowed('shapes')), [workshopToolAllowed]);
  const canInsertWordDocument = canEdit && status === 'live' && !presenting && !privateRoundActive;
  const canInsertDiagram = canInsertWordDocument && workshopShapesAllowed;
  const canInsertSyncedCopy = canEdit && status === 'live' && !presenting && Boolean(sync.draftScope);
  const allowSyncedCopy = useCallback((id: string) => {
    if (!sync.objects.has(id)) return false;
    const pending = sync.pendingByObject.get(id);
    if (pending) for (const operation of pending.values()) if (operation.kind !== 'update') return false;
    return true;
  }, [sync]);
  const { syncedCopies, linkedCopyIds, sources: syncedCopySources, projectionDeadline: linkedProjectionDeadline,
    projectionWallDeadline: linkedProjectionWallDeadline, textFormatsOmitted: linkedFormatsOmitted, getSource: getSyncedCopySource,
    refresh: refreshSyncedCopies, clear: clearSyncedCopies, retire: retireSyncedCopy } = useSyncedBoardCopies(board.id, user.id, board.role,
    !!board.hasSyncedCopies && status === 'live' && !accessLost && !loggingOut, allowSyncedCopy);
  const retireSyncedObject = useCallback((id: string) => {
    retireSyncedCopy(id);
    closeSyncedAction(id);
  }, [closeSyncedAction, retireSyncedCopy]);
  useEffect(() => {
    if (!canInsertSyncedCopy) {
      setSyncedPrefill(undefined);
      setDialog(current => current === 'synced-copy' ? null : current);
    }
  }, [canInsertSyncedCopy]);
  useEffect(() => {
    if (board.role === 'owner' && !accessLost && !loggingOut) return;
    setCoverDraft(undefined);
    setCoverRegion(undefined);
    setCoverAreaMode(null);
    setDialog(current => current === 'cover' ? null : current);
  }, [accessLost, board.role, loggingOut]);
  const canRecord = Boolean(initialSnapshot.recordingAvailable) && canEdit && canReplicateContent && status === 'live';
  useEffect(() => { if (!canRecord) setRecordingOpen(false); }, [canRecord]);
  const canComment = !accessLost && !loggingOut && contentReady && board.role !== 'viewer';
  const canLaser = !accessLost && !loggingOut && contentReady && editorRole && status === 'live'
    && (!sharedMode || sharedCanvas || (sharedPresentation?.id === sharedMode && Boolean(sharedPresentation.canControl)));
  const canChat = cursorChatAllowed && canEdit && status === 'live' && !privateRoundActive && !presenting;
  const sequencePath = `/boards/${encodeURIComponent(initialBoard.id)}/presentation-sequence`;
  const presentationOutlinePath = `/boards/${encodeURIComponent(initialBoard.id)}/presentation-outline`;
  const remoteOutline = sharedCanvas && sync.presentationOutlineFocus && sharedPresentation?.canControl === true
    && !sharedPresentation.veiled && !presentationOffer && canEdit && canReplicateContent && sync.writeAllowed && !!sync.draftScope;
  const outlineAvailable = contentReady && status === 'live' && sync.presentationOutline && !accessLost && !loggingOut && !renewingSession
    && !privateRoundActive && !breakoutSession && !navigationFrame && (remoteOutline || (!presentationOpen && !sharedMode));
  const outlineParagraphs = sync.presentationOutlineParagraphs && (!remoteOutline || sync.presentationOutlineParagraphFocus);
  const activeOutlineScope = outlineAvailable
    ? JSON.stringify([initialBoard.id, user.id, board.role, sync.draftScope, canReplicateContent, declaredCanvasBounds, showOutsideCanvas, outlineParagraphs,
      remoteOutline ? sharedPresentation?.id : null, remoteOutline ? sharedPresentation?.step : null])
    : undefined;
  outlineScope.current = activeOutlineScope;
  const scopedOutline = loadedOutlineScope.current === activeOutlineScope ? presentationOutline : undefined;
  const canEditOutline = outlineAvailable && !remoteOutline && canEdit && canReplicateContent && sync.writeAllowed && !!sync.draftScope;
  const outlineHeaders = useMemo<Record<string, string>>(() => ({ 'X-MonApp-Account': user.id, 'X-MonApp-Outline-Titles': '1',
    ...(outlineParagraphs && { 'X-MonApp-Outline-Paragraphs': '1' }) }), [outlineParagraphs, user.id]);
  const readPresentationOutline = useCallback((signal: AbortSignal) =>
    request<{ outline: PresentationOutlineState }>(presentationOutlinePath, 'GET', undefined,
      AbortSignal.any([signal, AbortSignal.timeout(8000)]), { ...outlineHeaders, 'X-MonApp-Outline-Instructions': '1' }),
  [presentationOutlinePath, outlineHeaders]);
  const readOutlineInstruction = useCallback((id: string, generation: number, signal: AbortSignal) => {
    const target = new URLSearchParams({ objectId: id, generation: String(generation) });
    return request<OutlineInstructionRecord>(`${presentationOutlinePath}/instructions?${target}`, 'GET', undefined,
      AbortSignal.any([signal, AbortSignal.timeout(8000)]), outlineHeaders);
  }, [presentationOutlinePath, outlineHeaders]);

  useLayoutEffect(() => () => { outlineAction.current?.controller.abort(); }, [activeOutlineScope]);

  useLayoutEffect(() => {
    if (dialog !== 'presentation-outline' && outlineAction.current?.dialogBound) outlineAction.current.controller.abort();
  }, [dialog]);

  useEffect(() => {
    if (dialog !== 'presentation-outline') return;
    if (!activeOutlineScope) {
      loadedOutlineScope.current = undefined;
      setPresentationOutline(undefined);
      setDialog(null);
      return;
    }
    if (loadedOutlineScope.current !== activeOutlineScope) setOutlineOrderStatus('');
    const controller = new AbortController();
    setOutlineError('');
    void readPresentationOutline(controller.signal).then(result => {
      if (!controller.signal.aborted && outlineScope.current === activeOutlineScope) {
        loadedOutlineScope.current = activeOutlineScope;
        setPresentationOutline(result.outline);
      }
    }, error => {
      if (!controller.signal.aborted && outlineScope.current === activeOutlineScope) setOutlineError(errorText(error));
    });
    return () => controller.abort();
  }, [activeOutlineScope, dialog, outlineRefresh, readPresentationOutline]);
  const milestonePath = `/boards/${encodeURIComponent(initialBoard.id)}/timeline-milestones`;
  const readMilestones = useCallback(async (signal: AbortSignal) => {
    const epoch = milestoneReadEpoch.current;
    const result = await request<TimelineMilestoneState>(milestonePath, 'GET', undefined,
      AbortSignal.any([signal, AbortSignal.timeout(8000)]), { 'X-MonApp-Account': user.id });
    signal.throwIfAborted();
    if (epoch === milestoneReadEpoch.current && (!knownMilestones.current || result.version >= knownMilestones.current.version)) {
      knownMilestones.current = result;
    }
    return result;
  }, [milestonePath, user.id]);
  const editMilestones = canEdit && status === 'live' && Boolean(currentEditScope);
  const saveMilestones = useCallback((expectedVersion: number, milestones: TimelineMilestone[], signal: AbortSignal) => {
    if (!editMilestones || !sync.draftScope || !sync.writeAllowed) return Promise.reject(new Error('Reconnectez le tableau avant de modifier ses jalons.'));
    return request<TimelineMilestoneState>(milestonePath, 'PUT', { expectedVersion, milestones, draftScope: sync.draftScope },
      AbortSignal.any([signal, AbortSignal.timeout(12_000)]), { 'X-MonApp-Account': user.id });
  }, [editMilestones, milestonePath, sync, user.id]);
  const milestoneAccess = useMemo<TimelineMilestoneAccess>(() => ({ revision: milestoneRevision, canEdit: editMilestones,
    read: readMilestones, save: saveMilestones }), [editMilestones, milestoneRevision, readMilestones, saveMilestones]);
  const refreshSequence = useCallback(async (signal?: AbortSignal) => {
    const reading = ++sequenceRead.current;
    const { sequence } = await request<{ sequence: PresentationSequence }>(sequencePath, 'GET', undefined, signal);
    if (!signal?.aborted && reading === sequenceRead.current) {
      setPresentationSequence(sequence);
      setSequenceError('');
    }
    return sequence;
  }, [sequencePath]);
  const hasFrames = presentationFrames.length > 0;
  useEffect(() => {
    if (!contentReady || !hasFrames) return;
    const controller = new AbortController();
    refreshSequence(controller.signal).catch(error => { if (!controller.signal.aborted) setSequenceError(errorText(error)); });
    return () => controller.abort();
  }, [contentReady, hasFrames, refreshSequence, sequenceRefresh]);
  const slideFrames = useMemo(() => orderedPresentationFrames(presentationFrames, presentationSequence), [presentationFrames, presentationSequence]);
  const breakoutEditors = useMemo(() => {
    if (dialog !== 'breakouts' || board.role !== 'owner') return [];
    const editIds = new Set(members.filter(member => member.role === 'editor' || member.role === 'owner').map(member => member.userId));
    return peers.filter(peer => editIds.has(peer.userId));
  }, [board.role, dialog, members, peers]);
  useEffect(() => {
    if (!canChat && cursorChatDraft !== null) closeCursorChat();
  }, [canChat, closeCursorChat, cursorChatDraft]);
  const hasPresenterDraft = useCallback(() => {
    for (const frameId of presenterDrafts.current.keys()) if (sync.objects.get(frameId)?.type === 'frame') return true;
    return false;
  }, [sync]);
  const hasConnectorStepWork = useCallback(() => {
    const pending = connectorStepRetry.current;
    return Boolean(pending && pending.input.draftScope === sync.draftScope && !sync.terminal);
  }, [sync]);
  const hasRichTextWork = useCallback(() => richTextDraftDirty.current || richCellDraftDirty.current
    || Boolean(sync.richTextWrite || sync.richCellWrite), [sync]);
  const hasLocalWork = useCallback(() => !sync.terminal && (sync.pending.size > 0 || fileJobs.current > 0 ||
    noteClusterWriting.current || gridAreaWriting.current || hasConnectorStepWork() || hasPresenterDraft() || hasRichTextWork()),
    [hasConnectorStepWork, hasPresenterDraft, hasRichTextWork, sync]);
  const canLeave = useCallback(() => {
    if (!hasLocalWork()) return true;
    if (hasConnectorStepWork()) setNotice('Confirmez la commande de connecteur avant de quitter le tableau.');
    else if (hasRichTextWork()) setNotice(richTextDraftDirty.current || richCellDraftDirty.current ? 'Enregistrez ou annulez le brouillon de texte avant de quitter le tableau.'
      : 'Attendez la confirmation du texte avant de quitter le tableau.');
    else setNotice(hasPresenterDraft() ? 'Enregistrez ou abandonnez vos notes de présentation avant de quitter le tableau.'
      : 'Attendez la synchronisation des modifications avant de quitter le tableau.');
    return false;
  }, [hasConnectorStepWork, hasLocalWork, hasPresenterDraft, hasRichTextWork]);

  const warnDraftStorage = useCallback(() => {
    if (draftWarningShown.current) return;
    draftWarningShown.current = true;
    setNotice('La sauvegarde locale est indisponible. Gardez cet onglet ouvert jusqu’à la synchronisation.');
  }, []);

  useEffect(() => {
    const unregister = registerLeaveGuard(canLeave);
    function beforeUnload(event: BeforeUnloadEvent) {
      if (sync.terminal || (!hasConnectorStepWork() && !hasPresenterDraft() && !hasRichTextWork() && !fileJobs.current && !gridAreaWriting.current
        && [...sync.pending.keys()].every(id => sync.draftStatus.get(id) === 'saved'))) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', beforeUnload);
    return () => { unregister(); window.removeEventListener('beforeunload', beforeUnload); };
  }, [canLeave, hasConnectorStepWork, hasPresenterDraft, hasRichTextWork, registerLeaveGuard, sync]);

  const readLocalFile = useCallback(async <T,>(load: () => Promise<T>) => {
    fileJobs.current++;
    setProcessingFiles(fileJobs.current);
    try { return await load(); }
    finally {
      fileJobs.current--;
      setProcessingFiles(fileJobs.current);
    }
  }, []);

  const readImage = useCallback((file: File, point: Point) => readLocalFile(async () => {
    const object = await imageFromFile(file, point);
    return { ...object, x: point.x - object.w / 2, y: point.y - object.h / 2 };
  }), [readLocalFile]);
  const publishScene = useCallback(() => {
    const formatsChanged = sync.richTextFormats !== sync.publishedRichTextFormats
      || sync.tableTextFormats !== sync.publishedTableTextFormats || sync.textBackgrounds !== sync.publishedTextBackgrounds;
    if (!sync.objectsDirty && !formatsChanged) return;
    const previous = sync.publishedObjects;
    const projection = sync.objectsDirty ? publishProjection(sync) : { objects: previous };
    sync.objectsDirty = false;
    prototypePublicationPending.current = false;
    if (projection.objects !== previous) {
      const opening = initialObjectOpening.current;
      // The first confirmed scene can be drawn while draft recovery is still pending.
      if (opening && !opening.focused && replication.current.connected && !sync.terminal) {
        const target = sync.objects.get(opening.link.id);
        if (target) {
          if (!checkOrganizationProof.current()) return;
          if (opening.open()) opening.focused = { object: target, revision: sync.revision };
        }
      }
      if (sync.framesDirty) setPresentationFrames(projection.objects.filter(object => object.type === 'frame'));
    }
    if (projection.objects !== previous || formatsChanged) {
      sync.publishedRichTextFormats = sync.richTextFormats;
      sync.publishedTableTextFormats = sync.tableTextFormats;
      sync.publishedTextBackgrounds = sync.textBackgrounds;
      setScene({ ...projection, prototype: prototypeProjection.current, richTextFormats: sync.richTextFormats,
        tableTextFormats: sync.tableTextFormats, textBackgrounds: sync.textBackgrounds, observedRevision: sync.revision });
    }
    sync.framesDirty = false;
  }, [sync]);
  const finishCanvasMove = useCallback(() => {
    // Replace the drag preview with the optimistic scene before the canvas paints again.
    if (sync.objectsDirty) flushSync(publishScene);
  }, [publishScene, sync]);
  const refresh = useCallback(() => {
    // Publish a finished live message's controls and their incarnations together, even when canvas RAF is delayed.
    if (prototypePublicationPending.current) publishScene();
    if (paint.current) return;
    paint.current = window.requestAnimationFrame(() => {
      paint.current = 0;
      publishScene();
      const selection = connectedShapeSelection.current;
      if (selection) {
        connectedShapeSelection.current = undefined;
        if (sync.ready && sync.writeAllowed && !sync.terminal && sync.draftScope === selection.scope
          && sync.publishedIndices.has(selection.targetId)) {
          // Keep the focused properties control mounted while publishing the new shape.
          setSelectedIds(ids => ids.length === 1 && ids[0] === selection.sourceId ? [selection.targetId] : ids);
        }
      }
      setRevision(sync.revision);
      setPendingCount(sync.pending.size);
      setPeers(sync.peers);
      if (sync.ready && !sync.readyPublished) {
        sync.readyPublished = true;
        setContentReady(true);
        setStatus('live');
      }
    });
  }, [publishScene, sync]);

  const dispatchPending = useCallback(() => {
    const state = sync;
    const connection = socket.current;
    if (!state.ready || !state.writeAllowed || !state.draftScope || connection?.readyState !== WebSocket.OPEN || !checkOrganizationProof.current()) return;
    const now = performance.now();
    const batch = sendWindow.current;
    if (now - batch.since >= 400) { batch.since = now; batch.count = 0; }
    for (const op of state.pending.values()) {
      if (state.sent.has(op.id)) continue;
      if (state.draftStatus.get(op.id) === 'writing') break;
      const diagramMove = isDiagramMove(op);
      if (diagramMove) {
        const { local, shared, offerId } = diagramPresentation.current;
        // The first send needs a current editing context. A prior send may only need its guarded receipt replayed.
        if (!state.diagramMoves || (!state.diagramMovesSent.has(op.id)
          && (cursorChatPrivate.current || breakoutNavigation.current || local || shared || offerId))) {
          const message = 'Le déplacement du diagramme ne peut pas reprendre dans le contexte actuel.';
          finishPending(state, op.id, undefined, message, 'diagram_move_unavailable');
          setNotice(message);
          refresh();
          continue;
        }
      }
      const documentMerge = isDocumentMerge(op);
      if (documentMerge && !state.documentMerges) {
        finishPending(state, op.id, undefined, 'Cette version du serveur ne permet pas la fusion de documents.', 'document_merge_unavailable');
        refresh();
        continue;
      }
      const batchId = state.batchByOperation.get(op.id);
      const atomic = batchId ? state.pendingBatches.get(batchId) : undefined;
      const frameDrop = isFrameDrop(op);
      if (frameDrop) {
        const { local, shared, offerId } = diagramPresentation.current;
        const supportsDrop = atomic ? state.frameObjectDropBatches : state.frameObjectDrops;
        if (!supportsDrop || (!state.frameDropsSent.has(op.id)
          && (cursorChatPrivate.current || breakoutNavigation.current || local || shared || offerId))) {
          const message = 'Le dépôt dans un cadre ne peut pas reprendre dans le contexte actuel.';
          if (batchId && atomic) rejectBatch(state, batchId, message, 'frame_drop_unavailable');
          else finishPending(state, op.id, undefined, message, 'frame_drop_unavailable');
          setNotice(message);
          refresh();
          continue;
        }
      }
      const gridSelection = atomic?.richSelection?.scene.gridAreas?.length;
      const cutGrid = atomic?.richSelection?.kind === 'delete' && atomic.richSelection.cutGrid;
      const cutSketch = atomic?.richSelection?.cutSketch;
      if (batchId && atomic?.richSelection?.kind === 'create' && atomic.richSelection.noteDrag
        && (!state.noteDragCopies || !state.objectDragCopies && atomic.richSelection.scene.objects.some(object => object.type !== 'sticky'))) {
        const message = 'Ce serveur ne peut pas reprendre la duplication de cette sélection par glisser.';
        rejectBatch(state, batchId, message, 'rich_copy_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (batchId && cutSketch && !state.stickySketchClipboard) {
        rejectBatch(state, batchId, sketchCutUnavailable, 'sticky_sketch_unavailable');
        setNotice(sketchCutUnavailable);
        refresh();
        continue;
      }
      if (batchId && atomic?.richSelection && !(atomic.richSelection.localRecovery ? state.richDeleteBatches
          : cutGrid ? state.gridAreaCutBatches : gridSelection ? state.gridAreaCopyBatches : state.richCopyBatches)) {
        const message = atomic.richSelection.localRecovery ? 'Ce serveur ne peut pas reprendre la suppression réversible.'
          : cutGrid ? gridCutUnavailable : gridSelection ? gridClipboardUnavailable
          : 'Cette version du serveur ne peut pas reprendre la commande de sélection enrichie.';
        rejectBatch(state, batchId, message, gridSelection ? 'grid_area_copy_unavailable' : 'rich_copy_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (batchId && atomic?.richSelection && !supportsShapeLabels(state) && hasShapeTextFormats(atomic.richSelection.scene)) {
        const message = 'Ce serveur ne peut pas reprendre une action sur des libellés de formes enrichis.';
        rejectBatch(state, batchId, message, 'rich_copy_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (batchId && atomic && gridSelection && !atomic.gridCopySent) {
        const { local, shared, offerId } = diagramPresentation.current;
        if (!replication.current.allowed || cursorChatPrivate.current || breakoutNavigation.current || local || shared || offerId) {
          const message = 'Le contexte de copie de la zone en grille a changé.';
          rejectBatch(state, batchId, message, 'grid_area_copy_unavailable');
          setNotice(message);
          refresh();
          continue;
        }
      }
      if (batchId && atomic && !state.stickyResizeBatches && atomic.operations.some(isStickyResize)) {
        const message = 'Le redimensionnement en attente exige une version compatible du tableau.';
        rejectBatch(state, batchId, message, 'sticky_resize_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (batchId && atomic && !state.stickyFillBatches && atomic.operations.some(isStickyFill)) {
        rejectBatch(state, batchId, stickyFillUnavailable, 'sticky_fill_unavailable');
        setNotice(stickyFillUnavailable);
        refresh();
        continue;
      }
      if (batchId && atomic && !state.stickyTypographyBatches && atomic.operations.some(isStickyTypography)) {
        rejectBatch(state, batchId, stickyTypographyUnavailable, 'sticky_typography_unavailable');
        setNotice(stickyTypographyUnavailable);
        refresh();
        continue;
      }
      if (batchId && atomic && !state.stickyTextSizeBatches && atomic.operations.some(isStickyTextSize)) {
        rejectBatch(state, batchId, stickyTextSizeUnavailable, 'sticky_text_size_unavailable');
        setNotice(stickyTextSizeUnavailable);
        refresh();
        continue;
      }
      if ((isStickyAppearance(op) && !state.stickyAppearance) || (isFrameAppearance(op) && !state.frameAppearance)) {
        const message = 'Reconnectez le tableau à un serveur compatible pour modifier cette apparence.';
        finishPending(state, op.id, undefined, message, 'appearance_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (atomic ? atomic.operations.some(operation => isUnsupportedRotation(state, operation)) : isUnsupportedRotation(state, op)) {
        const message = 'Reconnectez le tableau à un serveur compatible avec la rotation de cet objet.';
        if (batchId && atomic) rejectBatch(state, batchId, message, 'shape_rotation_unavailable');
        else finishPending(state, op.id, undefined, message, 'shape_rotation_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (batchId && atomic?.layerStep && (!state.layerStepBatches || atomic.layerStep.draftScope !== state.draftScope)) {
        const message = 'Reconnectez le tableau en édition à un serveur compatible avec les changements de niveau.';
        rejectBatch(state, batchId, message, 'layer_step_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (batchId && atomic && !state.imageSizeBatches && atomic.operations.some(isImageSizeEdit)) {
        const message = 'Reconnectez le tableau à un serveur compatible avec la taille groupée des images.';
        rejectBatch(state, batchId, message, 'image_size_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (isTextResize(op) && !state.textResize) {
        const message = 'Reconnectez le tableau à un serveur compatible avec le redimensionnement du texte.';
        finishPending(state, op.id, undefined, message, 'text_resize_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (isPictogramColor(op)) {
        const { local, shared, offerId } = diagramPresentation.current;
        if (!state.pictogramColors || !replication.current.allowed || !workshopToolAllowed('images') || cursorChatPrivate.current
          || liveBreakoutSession.current || breakoutNavigation.current || local || shared || offerId) {
          const message = 'Revenez au tableau en édition pour changer la couleur du pictogramme.';
          finishPending(state, op.id, undefined, message, 'pictogram_unavailable');
          setNotice(message);
          refresh();
          continue;
        }
      }
      if (isTextBackgroundEdit(op) && !state.textBackgroundEdits) {
        const message = 'Reconnectez le tableau à un serveur compatible avec le fond du texte.';
        finishPending(state, op.id, undefined, message, 'text_background_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (!state.stickySketches && (atomic?.richSelection && containsStickySketch(atomic.richSelection.scene.objects)
        || (atomic ? atomic.operations.some(usesStickySketch) : usesStickySketch(op)))) {
        const message = 'Revenez à une version compatible pour reprendre ce croquis de post-it.';
        if (batchId && atomic) rejectBatch(state, batchId, message, 'sticky_sketch_unavailable');
        else finishPending(state, op.id, undefined, message, 'sticky_sketch_unavailable');
        setNotice(message);
        refresh();
        continue;
      }
      if (!state.prototypeBranchAnd && (atomic ? atomic.operations.some(usesCompoundPrototype) : usesCompoundPrototype(op))) {
        const reason = 'Cette version du serveur ne prend pas en charge les conditions à deux cases.';
        if (batchId && atomic) rejectBatch(state, batchId, reason, 'prototype_branch_unavailable');
        else finishPending(state, op.id, undefined, reason, 'prototype_branch_unavailable');
        setNotice(reason);
        refresh();
        continue;
      }
      if (!state.tableFieldEdits || !state.tableRowFormulas || !state.tableRowRelations) {
        const requiresNewerGrid = (item: BoardOperation) => !state.tableFieldEdits && item.kind === 'update' && item.expectedTableFields !== undefined
          || !state.tableRowFormulas && (usesRowFormula(item) || state.formulaDrafts.has(item.id))
          || !state.tableRowRelations && (usesRowRelations(item) || state.relationDrafts.has(item.id));
        if (atomic ? atomic.operations.some(requiresNewerGrid) : requiresNewerGrid(op)) {
          setNotice('Les modifications de grille en attente reprendront avec une version du serveur compatible.');
          break;
        }
      }
      const cost = atomic ? Math.min(28, atomic.operations.length) : 1;
      const retryDelay = (atomic?.retryAt ?? state.retryAt.get(op.id) ?? 0) - now;
      if (batch.count + cost > 28 || connection.bufferedAmount >= 1024 * 1024 || retryDelay > 0) {
        if (!sendTimer.current) sendTimer.current = window.setTimeout(() => { sendTimer.current = 0; dispatchPending(); }, Math.max(50, 400 - (now - batch.since), retryDelay));
        break;
      }
      if (batchId && atomic) {
        connection.send(atomicBatchMessage(batchId, atomic.operations, state.draftScope, atomic.connectedShape, atomic.richSelection, atomic.layerStep));
        if (gridSelection) atomic.gridCopySent = true;
        for (const operation of atomic.operations) {
          if (state.pending.has(operation.id)) {
            state.sent.add(operation.id);
            if (frameDrop) state.frameDropsSent.add(operation.id);
          }
        }
      } else {
        const type = diagramMove ? 'op-diagram-move' : documentMerge ? 'op-document-merge'
          : isTextBackgroundEdit(op) ? 'op-text-background' : 'op';
        connection.send(JSON.stringify({ type, op, draftScope: state.draftScope }));
        state.sent.add(op.id);
        if (diagramMove) state.diagramMovesSent.add(op.id);
        if (frameDrop) state.frameDropsSent.add(op.id);
      }
      batch.count += cost;
    }
  }, [refresh, sync, workshopToolAllowed]);

  const publishView = useCallback(function sendView(immediate = false) {
    if (activeDiagram.current) return;
    const connection = socket.current;
    if (!sync.ready || connection?.readyState !== WebSocket.OPEN) return;
    const view = viewCenter.current;
    const previous = lastViewSent.current;
    if (previous?.connection === connection && previous.view === view) return;
    const now = performance.now();
    const delay = previous?.connection === connection ? 125 - (now - previous.time) : 0;
    if (!immediate && (delay > 0 || connection.bufferedAmount > 32_768)) {
      if (!viewTimer.current) viewTimer.current = window.setTimeout(() => {
        viewTimer.current = 0;
        sendView();
      }, Math.max(25, delay));
      return;
    }
    connection.send(JSON.stringify({ type: 'view', view }));
    lastViewSent.current = { view, connection, time: now };
  }, [sync]);

  const changeFollowing = useCallback((participant: BoardParticipant | null) => {
    if (participant && (breakoutNavigation.current || activeDiagram.current)) return;
    if (followingRef.current?.userId === participant?.userId) return;
    const connection = socket.current;
    if (participant && (!sync.ready || connection?.readyState !== WebSocket.OPEN)) return;
    followingRef.current = participant;
    setFollowing(participant);
    setFocusOffer(null);
    if (connection?.readyState === WebSocket.OPEN && sync.ready) {
      connection.send(JSON.stringify({ type: 'follow', userId: participant?.userId ?? null }));
    }
  }, [sync]);

  const resumeNavigation = useCallback(() => {
    localNavigationAt.current = performance.now();
    if (followingRef.current) changeFollowing(null);
  }, [changeFollowing]);

  useEffect(() => {
    let alive = true;
    let retryTimer: number | undefined;
    let recoveryTimer: number | undefined;
    let organizationProofTimer: number | undefined;
    let renewalRequest: AbortController | undefined;
    let outboxRequest: AbortController | undefined;
    let outboxKey: ProtectedBoardLocalDataKey | undefined;
    let refreshOutboxKey: (() => void) | undefined;
    let renewalSnapshotTimer: number | undefined;
    let renewalAttempt = 0;
    const renewalDelays = [0, 125, 350, 750, 0];
    let delay = 500;
    const state = sync;

    function clearSharedOutlineCue() {
      if (!currentSharedOutlineCue.current) return;
      currentSharedOutlineCue.current = undefined;
      setSharedOutlineCue(undefined);
    }

    function releaseOutboxKey() {
      const request = outboxRequest;
      outboxRequest = undefined;
      outboxKey = undefined;
      request?.abort();
    }

    function suspendProtectedOutbox() {
      if (!outboxRequest) return;
      state.outbox = null;
      state.writeAllowed = false;
      releaseOutboxKey();
      setEditingReady(false);
    }

    function invalidateRichTextScope() {
      state.richTextEpoch++;
      resetRichTextDraft();
    }

    function discardDrafts() {
      const previous = state.outbox;
      const scope = state.draftScope;
      state.outbox = null;
      state.draftScope = undefined;
      invalidateRichTextScope();
      discardConversion();
      discardConnectorStep();
      activityResultAttempts.clear();
      recoveryAttempts.current.clear();
      pendingGridStickyFollowers.current.clear();
      if (scope) void (previous ? previous.clear() : clearBoardDrafts(user.id, initialBoard.id, scope)).catch(() => {});
      if (!state.pending.size) return;
      clearPending(state);
      invalidateProjection(state);
    }

    function clearPresence() {
      state.peers = emptyPeerRoster;
      const overlay = cursorOverlay.current;
      overlay.peers = [];
      overlay.repaint?.();
    }

    function loseAccess(revoked: boolean) {
      clearPresence();
      setPeers(emptyPeerRoster);
      closeDiagram();
      livePresentationCanComment.current = false;
      discardPresentationCommentContext();
      setWorkshopTimer(null);
      clearSyncedCopies();
      closeSyncedAction();
      updateReplicationAccess({ revoked: true });
      window.clearTimeout(recoveryTimer);
      state.terminal = true;
      state.ready = false;
      state.writeAllowed = false;
      state.richTextTypes = [];
      state.richTextLists = false;
      state.richTextLinks = false;
      state.richCopyBatches = false;
      state.noteDragCopies = false;
      state.objectDragCopies = false;
      state.richDeleteBatches = false;
      state.richTextCells = false;
      state.richTextCellLists = false;
      state.richTextCellLinks = false;
      state.tableTextFormats = emptyTableTextFormats;
      state.publishedTableTextFormats = emptyTableTextFormats;
      state.gridAreaCopyBatches = false;
      state.gridAreaCutBatches = false;
      state.stickySketchClipboard = false;
      state.workshopShapeCopy = false;
      state.workshopShapeBatch = false;
      state.workshopShapeBatchMixed = false;
      state.workshopShapePaste = false;
      state.stickyLockBatches = false;
      state.stickyUnlockAll = false;
      state.imageSizeBatches = false;
      state.pictogramColors = false;
      state.pictogramSeries.clear();
      state.layerStepBatches = false;
      state.tableIndependentCopies = false;
      state.objectTypeConversions = false;
      state.objectShapeConversions = false;
      state.objectShapeConversionTargets = false;
      state.objectShapeParagraphs = false;
      state.shapeRotation = false;
      state.labelRotation = false;
      state.textResize = false;
      state.presentationOutline = false;
      state.presentationOutlineOrder = false;
      state.presentationOutlineParagraphs = false;
      state.presentationOutlineFocus = false;
      state.presentationOutlineParagraphFocus = false;
      clearSharedOutlineCue();
      state.richTextFormats = emptyRichTextFormats;
      state.publishedRichTextFormats = emptyRichTextFormats;
      state.textBackgrounds = emptyTextBackgrounds;
      state.publishedTextBackgrounds = emptyTextBackgrounds;
      state.textBackgroundEdits = false;
      state.richTextLocalCreations.clear();
      pendingGridStickyFollowers.current.clear();
      state.objects.clear();
      presenterDrafts.current.clear();
      clearPending(state);
      if (revoked) discardDrafts();
      else {
        invalidateRichTextScope();
        discardConversion();
        discardConnectorStep();
      }
      releaseOutboxKey();
      state.outbox = null;
      state.publishedObjects = [];
      state.publishedIndices.clear();
      state.positionEdits = null;
      setScene({ objects: state.publishedObjects });
      setPresentationFrames([]);
      setMembers([]);
      setComments([]);
      setEditingReady(false);
      setUndoHistory([]);
      setRedoHistory([]);
      setAccessLost(true);
    }

    function requireOrganizationVerification() {
      if (state.terminal) return;
      loseAccess(false);
      window.clearTimeout(organizationProofTimer);
      window.clearTimeout(retryTimer);
      window.clearTimeout(renewalSnapshotTimer);
      renewalRequest?.abort();
      socket.current?.close();
      socket.current = null;
      onOrganizationVerificationRequired(initialBoard.id, user.id);
    }

    function remainingOrganizationProof() {
      const deadline = organizationProofDeadline.current;
      return deadline ? Math.min(deadline.monotonic - performance.now(), deadline.wall - Date.now()) : Infinity;
    }

    function proofCurrent() {
      if (state.terminal) return false;
      if (remainingOrganizationProof() > 0) return true;
      requireOrganizationVerification();
      return false;
    }

    function scheduleProofCheck() {
      window.clearTimeout(organizationProofTimer);
      if (proofCurrent() && organizationProofDeadline.current) {
        // Poll the wall clock while protected so a clock jump is caught even without a socket event.
        organizationProofTimer = window.setTimeout(scheduleProofCheck, Math.min(1_000, Math.ceil(remainingOrganizationProof())));
      }
    }

    function connect(renewed = false) {
      if (!alive || !proofCurrent()) return;
      setWorkshopTimer(null);
      state.ready = false;
      state.readyPublished = false;
      updateReplicationAccess({ connected: false });
      setStatus('connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const liveQuery = new URLSearchParams({
        canvasBounds: '1',
        workshopTools: '1', workshopShapeTools: '1', workshopShapeCopy: '1', workshopShapeBatch: '1', workshopShapeBatchMixed: '1', workshopShapePaste: '1',
        stickyLockBatches: '1', stickyUnlockAll: '1', imageSizeBatches: '1', pictogramColors: '1', layerStepBatches: '1',
        tableIndependentCopies: '1',
        account: user.id, presentationVeil: '1', presentationComments: '1', presentationCommentPosting: '1',
        richText: '1', richTextLists: '1', richTextLinks: '1', richTextShapeLabels: '1', richTextCells: '1', richTextCellLists: '1',
        textBackgrounds: '1', textResize: '1',
        richTextCellLinks: '1',
        richCopy: '1', objectDragCopies: '1', gridAreaCopy: '1', gridAreaCut: '1', stickySketchClipboard: '1',
        noteStyleResets: '1', noteTextStyleResets: '1', objectConversionTagReset: '1', objectShapeConversions: '1',
        objectShapeConversionTargets: '1', objectShapeParagraphs: '1',
        presentationOutline: '1',
        presentationOutlineOrder: '1',
        presentationOutlineParagraphs: '1',
        presentationOutlineFocus: '1',
        presentationOutlineParagraphFocus: '1',
        stickyReactions: '1', stickyReactionCounts: '1', noteEditors: '1',
      });
      const handshakeStarted = { monotonic: performance.now(), wall: Date.now() };
      const connection = new WebSocket(`${protocol}//${window.location.host}/api/boards/${encodeURIComponent(initialBoard.id)}/live?${liveQuery}`);
      livePresentationCanComment.current = false;
      livePresentationCommentScope.current = undefined;
      socket.current = connection;
      let seenScope: string | null | undefined;
      let seenProtectedOutbox: boolean | undefined;
      let seenRole: Role | undefined;
      let liveOrganizationId = initialBoard.organizationId;
      let roleRevision = 0;
      let receivedSnapshot = false;
      refreshOutboxKey = () => {
        if (!receivedSnapshot || !seenRole || socket.current !== connection || connection.readyState !== WebSocket.OPEN || !proofCurrent()) return;
        const scope = seenScope ?? undefined;
        seenScope = undefined;
        applyRole(seenRole, scope);
      };
      if (renewed) renewalSnapshotTimer = window.setTimeout(() => {
        if (alive && socket.current === connection && !receivedSnapshot) connection.close();
      }, 5000);

      function activate() {
        if (!proofCurrent()) return;
        state.ready = true;
        publishView();
        dispatchPending();
        refresh();
      }

      function applyPresentationCommentRole(role: Role | undefined) {
        const allowed = role !== undefined && role !== 'viewer';
        if (!allowed) {
          // A role change invalidates the server's view lease, even if React batches a rapid regrant.
          discardPresentationCommentAttempt(livePresentationCanComment.current);
        }
        livePresentationCanComment.current = allowed;
      }

      function applyRole(role: Role, scope?: string) {
        const wasEditor = state.editorUnlockNeedsCommit;
        state.editorUnlockNeedsCommit = role === 'editor';
        if (state.editorUnlockNeedsCommit && !wasEditor) {
          const deferred = state.awaitingCommit;
          const previousSize = deferred.size;
          for (const operation of state.pending.values()) {
            if (waitsForEditorUnlock(state, operation)) deferred.add(operation.id);
          }
          if (deferred.size !== previousSize) invalidateProjection(state);
        }
        const mayWrite = role === 'owner' || role === 'editor';
        const nextScope = mayWrite ? scope ?? null : null;
        if (seenRole !== undefined && (seenRole !== role || seenScope !== nextScope)) {
          clearSyncedCopies();
          closeSyncedAction();
          if (seenRole === role) refreshSyncedCopies();
        }
        seenRole = role;
        const protectedOutbox = Boolean(nextScope && organizationProofDeadline.current);
        if (seenScope === nextScope && seenProtectedOutbox === protectedOutbox) return;
        seenScope = nextScope;
        seenProtectedOutbox = protectedOutbox;
        const revision = ++roleRevision;
        window.clearTimeout(recoveryTimer);
        if (state.draftScope && state.draftScope !== nextScope) {
          discardDrafts();
          setUndoHistory([]);
          setRedoHistory([]);
        }
        if (!nextScope) {
          releaseOutboxKey();
          state.writeAllowed = false;
          setEditingReady(false);
          setRecoveringDrafts(false);
          activate();
          return;
        }
        if (state.draftScope === nextScope && state.writeAllowed
          && (protectedOutbox ? outboxKey && !outboxKey.signal.aborted : !outboxKey)) {
          setEditingReady(true);
          activate();
          return;
        }
        releaseOutboxKey();
        state.outbox = null;
        state.draftScope = nextScope;
        state.writeAllowed = false;
        setEditingReady(false);
        const stillCurrent = () => alive && socket.current === connection && connection.readyState === WebSocket.OPEN && revision === roleRevision && proofCurrent();
        if (!globalThis.indexedDB || !globalThis.crypto?.subtle) {
          warnDraftStorage();
          state.writeAllowed = !protectedOutbox;
          setEditingReady(!protectedOutbox);
          activate();
          return;
        }
        let recoveryDelay = 500;
        async function recover() {
          if (!stillCurrent()) return;
          let key: ProtectedBoardLocalDataKey | undefined;
          try {
            if (liveOrganizationId || protectedOutbox) {
              outboxRequest?.abort();
              const controller = new AbortController();
              outboxRequest = controller;
              const response = await requestBoardLocalDataKey({ userId: user.id, boardId: initialBoard.id,
                purpose: 'outbox', draftScope: nextScope! }, controller.signal);
              if (!stillCurrent()) { controller.abort(); return; }
              if (protectedOutbox !== (response.mode === 'sso')) {
                requireOrganizationVerification();
                return;
              }
              if (response.mode === 'sso') key = response;
              else releaseOutboxKey();
            }
            const outbox = await BoardOutbox.open(user.id, initialBoard.id, nextScope!, key);
            if (!stillCurrent()) return;
            const recovered = await outbox.read();
            if (!stillCurrent()) return;
            if (key) {
              const interrupted = interruptedDrafts(state, recovered.entries);
              if (interrupted.length) await outbox.append(interrupted);
              if (!stillCurrent()) return;
              key.assertCurrent();
              confirmLocalDrafts(state, recovered.entries);
              confirmLocalDrafts(state, interrupted);
              outboxKey = key;
              const activeKey = key;
              activeKey.signal.addEventListener('abort', () => {
                if (outboxKey !== activeKey || state.terminal) return;
                suspendProtectedOutbox();
                refreshOutboxKey?.();
              }, { once: true });
            }
            state.outbox = outbox;
            restoreDrafts(state, recovered.entries);
            if (recovered.unreadable) setNotice('Certains brouillons illisibles ont été conservés à part.');
            state.writeAllowed = true;
            setEditingReady(true);
            setRecoveringDrafts(false);
            activate();
          } catch (error) {
            if (!stillCurrent()) return;
            if (error instanceof BoardLocalDataKeyError && error.verificationRequired) {
              requireOrganizationVerification();
              return;
            }
            setRecoveringDrafts(true);
            activate();
            recoveryTimer = window.setTimeout(recover, recoveryDelay);
            recoveryDelay = Math.min(recoveryDelay * 2, 8000);
          }
        }
        void recover();
      }

      function resumeRenewedSession() {
        const attempt = renewalAttempt++;
        const finalCheck = attempt === renewalDelays.length - 1;
        retryTimer = window.setTimeout(async () => {
          if (!alive || socket.current !== connection) return;
          const controller = new AbortController();
          renewalRequest = controller;
          let accountId: string | undefined;
          try {
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(1200)]);
            const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', signal });
            if (response.ok) {
              const { user: current } = await response.json() as { user: User | null };
              accountId = typeof current?.id === 'string' ? current.id : undefined;
            }
          } catch { /* The renewed cookie or the connection may still be in transit. */ }
          finally { if (renewalRequest === controller) renewalRequest = undefined; }
          if (!alive || socket.current !== connection || controller.signal.aborted) return;
          if (accountId === user.id && !finalCheck) {
            connect(true);
          } else if (accountId || finalCheck) {
            loseAccess(false);
            if (accountId !== user.id) onSessionEnded();
          } else resumeRenewedSession();
        }, renewalDelays[attempt]);
      }

      async function leave(event: CloseEvent) {
        if (!alive || socket.current !== connection) return;
        finishRichTextWrite(state, undefined, { retainAttempt: true });
        finishRichCellWrite(state, 'retry');
        window.clearTimeout(renewalSnapshotTimer);
        const sessionRenewed = event.code === 1008 && event.reason === 'Session renewed';
        if (sessionRenewed) {
          renewalAttempt = 0;
          suspendProtectedOutbox();
          updateReplicationAccess({ renewingSession: true });
          setRenewingSession(true);
        }
        setWorkshopTimer(null);
        clearSyncedCopies();
        closeSyncedAction();
        updateReplicationAccess({ connected: false });
        dismissBoardCall();
        setBoardCallStatus(undefined);
        sharingIntent.current = false;
        handoffIntent.current = false;
        handoffCommand.current = null;
        livePresentationCanComment.current = false;
        livePresentationCommentScope.current = undefined;
        diagramPresentation.current.shared = false;
        diagramPresentation.current.offerId = null;
        setSharedPresentation(null);
        clearSharedOutlineCue();
        liveBreakoutSession.current = null;
        setBreakoutSession(null);
        setPresentationOffer(null);
        setHandoffPendingSession(null);
        window.clearTimeout(recoveryTimer);
        state.ready = false;
        state.prototypeBranchAnd = false;
        state.stickyResizeBatches = false;
        state.stickyFillBatches = false;
        state.stickyTextSizeBatches = false;
        state.stickyTypographyBatches = false;
        state.stickyAppearance = false;
        state.shapeRotation = false;
        state.textBackgroundEdits = false;
        state.labelRotation = false;
        state.textResize = false;
        state.presentationOutline = false;
        state.presentationOutlineOrder = false;
        state.presentationOutlineParagraphs = false;
        state.presentationOutlineFocus = false;
        state.presentationOutlineParagraphFocus = false;
        state.stickySketches = false;
        state.stickySketchClipboard = false;
        state.workshopShapeCopy = false;
        state.workshopShapeBatch = false;
        state.workshopShapeBatchMixed = false;
        state.workshopShapePaste = false;
        state.stickyLockBatches = false;
        state.stickyUnlockAll = false;
        state.imageSizeBatches = false;
        state.pictogramColors = false;
        state.layerStepBatches = false;
        state.tableIndependentCopies = false;
        state.objectTypeConversions = false;
        state.objectShapeConversions = false;
        state.objectShapeConversionTargets = false;
        state.objectShapeParagraphs = false;
        state.frameObjectDrops = false;
        state.frameObjectDropBatches = false;
        state.gridAreas = false;
        state.gridAreaNoteCreation = false;
        state.gridAreaRoundNotes = false;
        state.gridAreaNoteAppearance = false;
        state.gridAreaCopyBatches = false;
        state.gridAreaCutBatches = false;
        state.nativeGridAreaArchive = false;
        for (const [id, operation] of state.pending) {
          if (!isPrototypeBranchOperation(operation)) continue;
          finishPending(state, id, undefined, prototypeWriteInterrupted, 'prototype_branch_interrupted');
          setNotice(prototypeWriteInterrupted);
        }
        state.sent.clear();
        clearPresence();
        changeFollowing(null);
        setFocusOffer(null);
        setReactions([]);
        resetCursorChat();
        laserOverlay.current.trails = [];
        laserOverlay.current.repaint?.();
        setStatus('offline');
        if (isOrganizationSsoClosure(event.code, event.reason)) {
          requireOrganizationVerification();
          return;
        }
        refresh();
        if (event.code === 1008 && ['Access revoked', 'Session ended', 'Session expired'].includes(event.reason)) {
          loseAccess(event.reason === 'Access revoked');
          if (event.reason !== 'Access revoked') onSessionEnded();
          return;
        }
        if (!proofCurrent()) return;
        if (sessionRenewed) {
          resumeRenewedSession();
          return;
        }
        const renewingBeforeSnapshot = renewed && !receivedSnapshot;
        if (event.code === 1006 && navigator.onLine) {
          const url = `/api/boards/${encodeURIComponent(initialBoard.id)}${boardOpeningQuery}`;
          const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(3000),
            headers: { 'X-MonApp-Account': user.id } }).catch(() => null);
          if (response?.status !== 403 && response?.body) void response.body.cancel().catch(() => {});
          if (!alive || socket.current !== connection) return;
          if (response?.status === 403) {
            if (!renewingBeforeSnapshot) setAccessLost(true);
            const details: unknown = await response.json().catch(() => undefined);
            if (!alive || socket.current !== connection) return;
            if (isOrganizationSsoDenial(response.status, details)) {
              requireOrganizationVerification();
              return;
            }
            if (typeof details === 'object' && details !== null && 'code' in details && details.code === 'board_account_changed') {
              loseAccess(false);
              onSessionEnded();
              return;
            }
            if (!renewingBeforeSnapshot) {
              // A truncated denial body cannot distinguish policy expiry from a durable revocation.
              loseAccess(details !== undefined);
              return;
            }
          }
          if (!renewingBeforeSnapshot && response && [401, 404].includes(response.status)) {
            loseAccess(response.status === 404);
            if (response.status === 401) onSessionEnded();
            return;
          }
        }
        if (renewingBeforeSnapshot) {
          resumeRenewedSession();
          return;
        }
        retryTimer = window.setTimeout(connect, delay);
        delay = Math.min(delay * 2, 8000);
      }

      function commit(operation: BoardOperation, revision: number, fields?: TableFieldState, textFormat?: BoardLabelTextFormat | null,
        tableTextFormat?: BoardCellTextFormat | null, textBackground?: string | null, authorId?: string) {
        if (revision > state.revision) {
          observePictogramCommit(state, operation, revision, authorId === user.id);
          const objectId = operationObjectId(operation);
          const leavesSticky = operation.kind === 'update' && operation.patch.type !== undefined && operation.patch.type !== 'sticky';
          if (operation.kind !== 'update' || leavesSticky) {
            stickyReactionViewer.current?.retire(objectId, revision);
            if (reactionToggle.current?.objectId === objectId) {
              reactionToggle.current.controller.abort();
              reactionToggle.current = null;
            }
            if (stickyReactionPanelId.current === objectId) setStickyReactionTarget(undefined);
          }
          if (operation.kind !== 'update' || leavesSticky) {
            setStickyInformation(current => current?.id === objectId ? undefined : current);
          }
          if ((operation.kind === 'create' ? operation.object : state.objects.get(objectId))?.type === 'sticky'
            && (operation.kind !== 'update' || textFormat !== undefined || Object.keys(operation.patch).some(field =>
              ['text', 'fill', 'color', 'stroke', 'strokeWidth', 'textColor', 'fontSize', 'fontWeight', 'fontStyle',
                'textAlign', 'opacity', 'tags', 'shape', 'stickySketch'].includes(field)))) {
            noteEditorChange.current?.(revision);
            if (operation.kind === 'update' && !leavesSticky) {
              setStickyInformation(current => current?.id === objectId ? { ...current } : current);
            }
          }
          if (operation.kind !== 'update') {
            for (const [sourceId, follower] of pendingGridStickyFollowers.current) {
              if (objectId === sourceId || objectId === follower.areaId || (objectId === follower.noteId && operation.kind === 'delete')) {
                follower.replaced = true;
              } else if (objectId === follower.noteId) {
                follower.createdRevision = revision;
              }
            }
          }
          if (operation.kind === 'delete' || leavesSticky) {
            setVisitorCommentObjectId(current => current === objectId ? undefined : current);
          }
          if (operation.kind === 'delete') {
            setBoardContext(current => current && (current.anchor ? current.selectedIds.includes(objectId) : current.objectId === objectId)
              ? { ...current, invalidated: true } : current);
          }
          const watch = tableFieldWatch.current;
          if (watch?.objectId === objectId) {
            watch.revision = revision;
            if (fields) {
              watch.applied = true;
              watch.fields = fields;
              setSelectedFields({ objectId: watch.objectId, state: fields });
            } else if (operation.kind !== 'update') {
              watch.applied = true;
              watch.fields = undefined;
              setSelectedFields(null);
              reloadTableFields(value => value + 1);
            }
          }
          if (prototypeReading.current) {
            const object = operation.kind === 'create' ? operation.object : state.objects.get(objectId);
            const hadLink = Boolean(object?.prototypeTargetId || object?.prototypeBranch);
            const interactive = object?.type === 'frame' || object?.prototypeControl === 'checkbox' || hadLink;
            const hasLink = operation.kind === 'update' ? Boolean(
              (operation.patch.prototypeTargetId === undefined ? object?.prototypeTargetId : operation.patch.prototypeTargetId)
              || (operation.patch.prototypeBranch === undefined ? object?.prototypeBranch : operation.patch.prototypeBranch))
              : hadLink;
            const linkPresenceChanged = operation.kind === 'update' && hadLink !== hasLink;
            if (interactive || linkPresenceChanged) {
              prototypePublicationPending.current = true;
              if (operation.kind !== 'update' || linkPresenceChanged) {
                const current = prototypeProjection.current;
                const incarnations = new Map(current.incarnations);
                if (operation.kind === 'create' || (operation.kind === 'update' && hasLink)) {
                  incarnations.set(objectId, revision);
                }
                else incarnations.delete(objectId);
                prototypeProjection.current = { ...current, incarnations };
              }
            }
          }
          if (operation.kind !== 'update') {
            if (activeDiagram.current?.frameId === objectId) closeDiagram();
            if (documentEditIdentity.current?.id === objectId) documentEditIdentity.current = { id: objectId, incarnation: {} };
            retireSyncedObject(objectId);
            state.richTextLocalCreations.delete(objectId);
            if (operation.kind === 'create' && richTextLabel(operation.object) && state.pending.has(operation.id)) {
              state.richTextLocalCreations.set(objectId, { operationId: operation.id, revision });
            }
          }
          const previousFormat = state.richTextFormats.get(objectId);
          const nextFormat = textFormat === undefined && operation.kind === 'update' ? previousFormat : textFormat ?? undefined;
          if (previousFormat !== nextFormat) {
            const formats = new Map(state.richTextFormats);
            if (nextFormat) formats.set(objectId, nextFormat);
            else formats.delete(objectId);
            state.richTextFormats = formats.size ? formats : emptyRichTextFormats;
          }
          const previousCells = state.tableTextFormats.get(objectId);
          const nextCells = tableTextFormat === undefined && operation.kind === 'update' ? previousCells : tableTextFormat ?? undefined;
          if (previousCells !== nextCells) {
            const formats = new Map(state.tableTextFormats);
            if (nextCells) formats.set(objectId, nextCells);
            else formats.delete(objectId);
            state.tableTextFormats = formats.size ? formats : emptyTableTextFormats;
          }
          if (operation.kind === 'create' && operation.object.type === 'frame') setSequenceRefresh(value => value + 1);
          if (operation.kind === 'delete' && state.objects.get(operation.objectId)?.type === 'frame') {
            presenterDrafts.current.delete(operation.objectId);
            setPresentationSequence(current => current && ({ ...current, frames: current.frames.filter(frame => frame.id !== operation.objectId) }));
            setSequenceRefresh(value => value + 1);
          }
          if (operation.kind !== 'update') {
            setPresentationOutline(current => {
              if (!current?.steps.some(step => step.id === objectId)) return current;
              return { ...current, steps: current.steps.filter(step => step.id !== objectId) };
            });
          }
        }
        commitOperation(state, operation, revision, textBackground);
        gridStickyCommit.current?.();
      }

      connection.addEventListener('message', event => {
        if (!alive || socket.current !== connection || !proofCurrent()) return;
        let data: ServerMessage;
        try { data = JSON.parse(String(event.data)) as ServerMessage; }
        catch { return; }
        switch (data.type) {
          case 'sticky-reaction-counts':
          case 'sticky-reaction-counts-changed':
          case 'sticky-reaction-counts-retry':
            return;
          case 'call-status':
            setBoardCallStatus(data);
            if ((!data.available && !data.pending) || (!data.active && boardCallId.current)) {
              const callId = boardCallId.current;
              boardCallId.current = null;
              boardCallIntent.current = false;
              if (callId) boardCallObserver.current?.({ type: 'call-ended', callId });
            }
            return;
          case 'call-roster':
          case 'call-group-roster':
            if (!boardCallIntent.current || !boardCallObserver.current) {
              sendBoardCall({ type: 'call-leave', callId: data.callId });
              return;
            }
            boardCallId.current = data.callId;
            boardCallObserver.current(data);
            return;
          case 'call-ended':
            if (boardCallId.current === data.callId) {
              boardCallId.current = null;
              boardCallIntent.current = false;
              boardCallObserver.current?.(data);
            }
            return;
          case 'call-group-media':
          case 'call-group-screen-state':
          case 'call-signal':
          case 'call-lease':
            if (boardCallId.current === data.callId) boardCallObserver.current?.(data);
            return;
          case 'call-error':
            if (!boardCallId.current) boardCallIntent.current = false;
            boardCallObserver.current?.(data);
            return;
          case 'snapshot': {
            if (data.board.id !== initialBoard.id) return;
            // A snapshot has no per-object creation revisions. Keep the retry, but drop the proof used to open its editor.
            for (const follower of pendingGridStickyFollowers.current.values()) follower.createdRevision = undefined;
            closeDiagram();
            liveOrganizationId = data.board.organizationId;
            const budget = data.organizationProofRemainingMs;
            if (budget !== undefined) {
              if (!Number.isSafeInteger(budget) || budget <= 0) {
                requireOrganizationVerification();
                return;
              }
              const previous = renewed && !receivedSnapshot ? undefined : organizationProofDeadline.current;
              // Count handshake time against the first budget. Later snapshots can only shorten it.
              const start = receivedSnapshot && previous ? { monotonic: performance.now(), wall: Date.now() } : handshakeStarted;
              organizationProofDeadline.current = {
                monotonic: Math.min(start.monotonic + budget, previous?.monotonic ?? Infinity),
                wall: Math.min(start.wall + budget, previous?.wall ?? Infinity),
              };
              scheduleProofCheck();
              if (state.terminal) return;
            }
            window.clearTimeout(renewalSnapshotTimer);
            setWorkshopTimer(workshopLiveDeadline(data.workshopTimer));
            receiveWorkshopTools(data.workshopTools, true);
            state.workshopShapeCopy = data.workshopShapeCopy === true;
            state.workshopShapeBatch = data.workshopShapeBatch === true;
            state.workshopShapeBatchMixed = data.workshopShapeBatchMixed === true;
            state.workshopShapePaste = data.workshopShapePaste === true;
            state.stickyLockBatches = data.stickyLockBatches === true;
            state.stickyUnlockAll = data.stickyUnlockAll === true;
            state.imageSizeBatches = data.imageSizeBatches === true;
            state.pictogramColors = data.pictogramColors === true;
            state.pictogramSeries.clear();
            if (!state.pictogramColors) {
              setUndoHistory(entries => entries.filter(entry => !entry.pictogramSeries));
              setRedoHistory(entries => entries.filter(entry => !entry.pictogramSeries));
            }
            state.layerStepBatches = data.layerStepBatches === true;
            state.tableIndependentCopies = data.tableIndependentCopies === true;
            if (!state.tableIndependentCopies) {
              setUndoHistory(entries => entries.filter(entry => !entry.tableIndependentCopy));
              setRedoHistory(entries => entries.filter(entry => !entry.tableIndependentCopy));
            }
            state.objectTypeConversions = data.objectTypeConversions === true;
            state.objectShapeConversions = data.objectShapeConversions === true;
            state.objectShapeConversionTargets = data.objectShapeConversionTargets === true;
            state.objectShapeParagraphs = data.objectShapeParagraphs === true && state.objectShapeConversionTargets;
            state.tableFieldEdits = data.tableFieldEdits === true;
            state.tableRowFormulas = data.tableRowFormulas === true;
            state.tableRowRelations = data.tableRowRelations === true;
            state.nativeTableFieldArchive = data.nativeTableFieldArchive === true;
            state.nativeGridAreaArchive = data.nativeGridAreaArchive === true;
            state.facilitatorLockShapes = data.facilitatorLockShapes === true;
            state.connectedShapeActions = data.connectedShapeActions === true;
            state.connectorStepActions = data.connectorStepActions === true;
            state.stickyResizeBatches = data.stickyResizeBatches === true;
            state.stickyFillBatches = data.stickyFillBatches === true;
            state.stickyTextSizeBatches = data.stickyTextSizeBatches === true;
            state.stickyTypographyBatches = data.stickyTypographyBatches === true;
            state.stickyAppearance = data.stickyAppearance === true;
            state.shapeRotation = data.shapeRotation === true;
            state.textBackgroundEdits = data.textBackgroundEdits === true && Array.isArray(data.textBackgrounds);
            state.labelRotation = state.shapeRotation && data.labelRotation === true;
            state.presentationOutline = data.presentationOutline === true;
            state.presentationOutlineOrder = state.presentationOutline && data.presentationOutlineOrder === true;
            state.presentationOutlineParagraphs = state.presentationOutline && data.presentationOutlineParagraphs === true;
            state.presentationOutlineFocus = state.presentationOutline && data.presentationOutlineFocus === true;
            state.presentationOutlineParagraphFocus = state.presentationOutlineFocus && state.presentationOutlineParagraphs
              && data.presentationOutlineParagraphFocus === true;
            state.textResize = data.textResize === true;
            if (!state.labelRotation || !state.textResize) {
              const compatible = (entry: HistoryEntry) => [...entry.undo, ...entry.redo].every(op =>
                !isUnsupportedRotation(state, op) && (state.textResize || !isTextResize(op)));
              setUndoHistory(entries => entries.filter(compatible));
              setRedoHistory(entries => entries.filter(compatible));
            }
            state.stickySketches = data.stickySketches === true;
            state.stickySketchClipboard = state.stickySketches && data.stickySketchClipboard === true;
            if (state.frameAppearance && data.frameAppearance !== true) {
              setUndoHistory(entries => entries.filter(entry => !entry.undo.some(isFrameAppearance)));
              setRedoHistory(entries => entries.filter(entry => !entry.redo.some(isFrameAppearance)));
            }
            state.frameAppearance = data.frameAppearance === true;
            state.frameObjectDrops = data.frameObjectDrops === true;
            state.frameObjectDropBatches = data.frameObjectDropBatches === true;
            state.gridAreas = data.gridAreas === true;
            state.gridAreaNoteCreation = state.gridAreas && data.gridAreaNoteCreation === true;
            state.gridAreaRoundNotes = state.gridAreaNoteCreation && data.gridAreaRoundNotes === true;
            state.gridAreaNoteAppearance = state.gridAreaNoteCreation && data.gridAreaNoteAppearance === true;
            state.gridAreaCopyBatches = state.gridAreas && data.gridAreaCopyBatches === true;
            state.gridAreaCutBatches = state.gridAreaCopyBatches && data.gridAreaCutBatches === true;
            state.diagramMoves = data.diagramMoves === true;
            state.documentMerges = data.documentMerges === true;
            state.prototypeBranchAnd = data.prototypeBranchAnd === true;
            const richTextTypes = data.richText?.version === 1 && Array.isArray(data.richText.labelTypes) && Array.isArray(data.textFormats)
              ? data.richText.labelTypes.filter(type => type === 'sticky' || type === 'text' || type === 'rect' || type === 'ellipse') : [];
            const richTextLists = richTextTypes.length > 0 && data.richText?.lists === true;
            const richTextLinks = richTextTypes.length > 0 && data.richText?.links === true;
            if (state.richTextTypes.some(type => !richTextTypes.includes(type)) || (state.richTextLists && !richTextLists)
              || (state.richTextLinks && !richTextLinks)) invalidateRichTextScope();
            state.richTextTypes = richTextTypes;
            state.richTextLists = richTextLists;
            state.richTextLinks = richTextLinks;
            state.richCopyBatches = richTextLists && richTextLinks && data.richText?.createBatch === true;
            state.richDeleteBatches = state.richCopyBatches && data.richText?.deleteBatch === true;
            state.noteDragCopies = state.richDeleteBatches && data.noteDragCopies === true;
            state.objectDragCopies = state.noteDragCopies && data.objectDragCopies === true;
            const richTextCells = data.richText?.version === 1 && data.richText.cells === true && Array.isArray(data.tableTextFormats);
            const richTextCellLists = richTextCells && data.richText?.cellLists === true;
            const richTextCellLinks = richTextCells && data.richText?.cellLinks === true;
            if (state.richTextCells && !richTextCells) {
              setUndoHistory(entries => entries.filter(entry => !entry.richCell));
              setRedoHistory(entries => entries.filter(entry => !entry.richCell));
              richCellDraftDirty.current = false;
              richCellHistoryRetry.current = null;
              finishRichCellWrite(state, 'conflict');
            } else if ((state.richTextCellLists && !richTextCellLists) || (state.richTextCellLinks && !richTextCellLinks)) {
              const canWrite = (operation: BoardRichCellOperation | undefined) => supportsRichCellFormat(operation, richTextCellLists, richTextCellLinks);
              const supported = (entry: HistoryEntry) => canWrite(entry.richCell?.op);
              setUndoHistory(entries => entries.filter(supported));
              setRedoHistory(entries => entries.filter(supported));
              if (!canWrite(richCellHistoryRetry.current?.entry.richCell?.op)) richCellHistoryRetry.current = null;
              if (!canWrite(state.richCellWrite?.op)) finishRichCellWrite(state, 'conflict');
            }
            state.richTextCells = richTextCells;
            state.richTextCellLists = richTextCellLists;
            state.richTextCellLinks = richTextCellLinks;
            if (state.richTextCells && data.tableTextFormats?.length) {
              const tables = new Set(data.objects.filter(object => object.type === 'table').map(object => object.id));
              state.tableTextFormats = new Map(data.tableTextFormats.filter(entry => tables.has(entry.objectId))
                .map(entry => [entry.objectId, entry.format]));
            } else {
              state.tableTextFormats = emptyTableTextFormats;
            }
            if (richTextTypes.length && data.textFormats?.length) {
              const labels = new Set(data.objects.filter(object => richTextLabel(object) && richTextTypes.includes(object.type)).map(object => object.id));
              state.richTextFormats = new Map(data.textFormats.filter(entry => labels.has(entry.objectId)).map(entry => [entry.objectId, entry.format]));
            } else {
              state.richTextFormats = emptyRichTextFormats;
            }
            if (Array.isArray(data.textBackgrounds) && data.textBackgrounds.length) {
              const textIds = new Set(data.objects.filter(object => object.type === 'text').map(object => object.id));
              state.textBackgrounds = new Map(data.textBackgrounds
                .filter(entry => textIds.has(entry?.objectId) && isTextBackgroundColor(entry.color))
                .map(entry => [entry.objectId, entry.color]));
            } else {
              state.textBackgrounds = emptyTextBackgrounds;
            }
            if (!state.connectedShapeActions) for (const [id, batch] of state.pendingBatches) {
              if (batch.connectedShape) {
                rejectBatch(state, id);
                setNotice('Cette version du serveur ne permet pas de prolonger une forme.');
              }
            }
            delay = 500;
            setSequenceRefresh(value => value + 1);
            milestoneReadEpoch.current++;
            knownMilestones.current = undefined;
            setMilestoneRevision(value => value + 1);
            receivedSnapshot = true;
            state.sent.clear();
            if (data.revision !== state.revision || data.objects.length !== state.objects.size) {
              setBoardContext(current => current?.objectId ? { ...current, invalidated: true } : current);
              if (prototypeReading.current) {
                prototypeProjection.current = { epoch: prototypeProjection.current.epoch + 1, incarnations: new Map() };
                prototypePublicationPending.current = true;
              }
              state.objects = objectIndex(data.objects);
              invalidateProjection(state);
              state.revision = data.revision;
              for (const frameId of presenterDrafts.current.keys()) if (!state.objects.has(frameId)) presenterDrafts.current.delete(frameId);
            } else {
              const assignments = new Map<string, string>();
              for (const object of data.objects) if (object.cardAssigneeId) assignments.set(object.id, object.cardAssigneeId);
              applyCardAssignees(state, assignments);
            }
            setVisitorCommentObjectId(current => current && state.objects.get(current)?.type === 'sticky' ? current : undefined);
            setNoteEditorBadges(data.noteEditorBadges);
            setStickyInformationSupported(data.stickyInformation === true);
            setImageCropSupported(data.imageCropActions === true);
            setConnectorAttachmentSupported(data.connectorAttachmentActions === true);
            setStickyInformation(undefined);
            noteEditorChange.current?.(data.revision);
            backgroundChanges.current++;
            setCanvasBounds(isBoardCanvasBoundsState(data.canvasBounds) ? data.canvasBounds : undefined);
            if (data.board.organizationId) {
              classificationChanges.current++;
              setClassificationRevision(value => value + 1);
              setVisitorAccessRevision(value => value + 1);
            }
            updateReplicationAccess({ role: data.board.role, restricted: Boolean(data.board.classification?.restrictReplication),
              connected: true, revoked: false, renewingSession: false });
            setRenewingSession(false);
            setBoard(data.board);
            applyPresentationCommentRole(data.board.role);
            diagramPresentation.current.shared = data.presentationIdle === false;
            if (data.privateRoundActive || data.presentationIdle === true) {
              discardPresentationCommentContext();
              clearSharedOutlineCue();
              setSharedPresentation(null);
            } else if (data.presentationIdle !== false) {
              // An older server did not confirm whether the presentation survived the interruption.
              discardPresentationCommentAttempt();
            }
            setAllowVisitorLinks(Boolean(data.visitorLinks));
            setAllowVisitorContribution(data.visitorContribution === true);
            setAllowVisitorNoteComments(data.visitorNoteComments === true);
            setStickyReactionsAvailable(data.stickyReactions === true);
            setStickyReactionCountsAvailable(data.stickyReactionCounts === true);
            setStickyReactionToggleAvailable(data.stickyReactionToggle === true);
            setAllowLiveBoardEmbeds(Boolean(data.liveBoardEmbeds));
            setAllowBoardNoteGrants(Boolean(data.boardNoteGrants));
            setAllowActivityAudience(Boolean(data.activityAudience));
            setAudienceRankingEnabled(Boolean(data.audienceQuizRanking));
            setMembers(data.members);
            setComments(data.comments);
            setCommentFollowsRevision(value => value + 1);
            inbox.refresh();
            if (cursorChatPrivate.current !== Boolean(data.privateRoundActive)) privateRoundEpoch.current++;
            cursorChatPrivate.current = Boolean(data.privateRoundActive);
            setPrivateRoundActive(cursorChatPrivate.current);
            if (cursorChatPrivate.current) clearCursorChatMessages();
            setPrivateWorkshopRevision(value => value + 1);
            setAccessRequestRevision(value => value + 1);
            applyRole(data.board.role, data.draftScope);
            break;
          }
          case 'op':
            commit(data.op, data.revision, data.tableFields && { ...data.tableFields,
              ...(data.tableRowLayout && { rowLayout: data.tableRowLayout }) }, data.textFormat, data.tableTextFormat, data.textBackground, data.userId);
            if (data.userId === user.id) {
              const cellWrite = state.richCellWrite;
              if (cellWrite?.op.id === data.op.id && data.tableTextFormat !== undefined) {
                const watch = tableFieldWatch.current;
                const fields = watch?.objectId === cellWrite.op.objectId && watch.fields ? watch.fields : cellWrite.op.expectedTableFields;
                const confirmed = data.revision === state.revision && confirmedRichCell(state, cellWrite.op, fields);
                if (confirmed) publishScene();
                finishRichCellWrite(state, confirmed ? { revision: data.revision, previousRevision: data.richCellPreviousRevision } : 'conflict');
              }
              const attempt = state.richTextWrite?.attempt;
              if (attempt?.op.id === data.op.id && data.textFormat !== undefined) {
                const object = state.objects.get(attempt.op.objectId);
                const confirmed = richTextLabel(object) && data.revision === state.revision;
                finishRichTextWrite(state, confirmed ? { text: object.text ?? null, format: data.textFormat, revision: data.revision } : undefined,
                  { retainAttempt: !confirmed });
              }
              confirmRecovery(data.op, data.revision);
              finishPending(state, data.op.id, data.revision);
            }
            break;
          case 'ops':
            for (const entry of data.operations) {
              commit(entry.op, entry.revision, entry.tableFields && { ...entry.tableFields,
                ...(entry.tableRowLayout && { rowLayout: entry.tableRowLayout }) }, entry.textFormat, entry.tableTextFormat, entry.textBackground, entry.userId);
              if (entry.userId === user.id) {
                confirmRecovery(entry.op, entry.revision);
                finishPending(state, entry.op.id, entry.revision);
              }
            }
            break;
          case 'ack': {
            const cellWrite = state.richCellWrite;
            if (cellWrite?.op.id === data.opId) {
              if (!Number.isSafeInteger(data.revision) || data.revision < 0 || data.revision > state.revision
                || data.richCellTargetCurrent === undefined) {
                finishRichCellWrite(state, 'retry');
              } else {
                const watch = tableFieldWatch.current;
                const fields = watch?.objectId === cellWrite.op.objectId ? watch.fields : undefined;
                const confirmed = data.richCellTargetCurrent && (fields ? confirmedRichCell(state, cellWrite.op, fields)
                  : data.richCellPreviousRevision !== undefined);
                if (confirmed) publishScene();
                finishRichCellWrite(state, confirmed ? { revision: data.revision, previousRevision: data.richCellPreviousRevision } : 'conflict');
              }
              break;
            }
            const attempt = state.richTextWrite?.attempt;
            if (attempt?.op.id === data.opId) {
              if (!Number.isSafeInteger(data.revision) || data.revision < 0 || data.revision > state.revision
                || data.richTextTargetCurrent === undefined) {
                finishRichTextWrite(state, undefined, { retainAttempt: true });
                break;
              }
              if (!data.richTextTargetCurrent) {
                finishRichTextWrite(state, 'object_replaced');
                break;
              }
              const object = state.objects.get(attempt.op.objectId);
              const confirmed = { text: object?.text ?? null, format: state.richTextFormats.get(attempt.op.objectId) ?? null };
              // The receipt proves the original write, while the snapshot proves the state available to the editor.
              finishRichTextWrite(state, richTextLabel(object) && sameRichTextValue(confirmed, attempt.after)
                ? { ...confirmed, revision: data.revision } : 'rich_text_changed');
              break;
            }
            const operation = state.pending.get(data.opId);
            if (operation?.kind === 'update' && operation.expectedTextBackground
              && (!data.textBackgroundTargetCurrent || !Number.isSafeInteger(data.revision) || data.revision < 0 || data.revision > state.revision
                || state.objects.get(operation.objectId)?.type !== 'text'
                || (state.textBackgrounds.get(operation.objectId) ?? null) !== operation.expectedTextBackground.color)) {
              const message = 'L’arrière-plan du texte a changé depuis cette commande.';
              finishPending(state, data.opId, undefined, message, 'text_background_changed');
              setNotice(message);
              break;
            }
            if (operation) {
              const fields = operation.kind === 'update' && operation.expectedTableFields
                ? { generation: operation.expectedTableFields.generation, fields: operation.patch.tableFields ?? null,
                  ...(operation.patch.tableRowLayout && { rowLayout: operation.patch.tableRowLayout }) } : undefined;
              commit(operation, data.revision, fields);
            }
            finishPending(state, data.opId, data.revision);
            break;
          }
          case 'presence': {
            const present = data.peers.filter(peer => peer.userId !== user.id);
            const overlay = cursorOverlay.current;
            overlay.peers = present;
            overlay.repaint?.();
            if (samePeerRoster(state.peers, present)) return;
            state.peers = present.map(({ userId, name, color }) => ({ userId, name, color }));
            break;
          }
          case 'follow-view':
            if (followingRef.current?.userId === data.userId) {
              setCameraCommand(current => ({ action: 'follow', view: data.view, token: (current?.token ?? 0) + 1 }));
            }
            break;
          case 'follow-ended':
            if (followingRef.current?.userId === data.userId) {
              changeFollowing(null);
              setNotice('Cette vue n’est plus disponible.');
            }
            break;
          case 'focus-request': {
            if (activeDiagram.current || breakoutNavigation.current || coverPickingRef.current) return;
            const participant = { userId: data.userId, name: data.name };
            const editing = document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
            if (editing || document.querySelector('dialog[open], .board-app.is-presenting') || performance.now() - localNavigationAt.current < 800) {
              setFocusOffer(participant);
            } else changeFollowing(participant);
            break;
          }
          case 'reactions': {
            const now = performance.now();
            setReactions(previous => [...previous.filter(reaction => reaction.expiresAt > now),
              ...data.reactions.map(reaction => ({ ...reaction, expiresAt: now + 3200 })),
            ].slice(-1600));
            break;
          }
          case 'private-workshop-changed':
            if (data.active) discardPresentationCommentContext();
            if (cursorChatPrivate.current !== data.active) privateRoundEpoch.current++;
            cursorChatPrivate.current = data.active;
            clearCursorChatMessages();
            setPrivateRoundActive(data.active);
            setPrivateWorkshopRevision(value => value + 1);
            break;
          case 'workshop-timer':
            if (receivedSnapshot && !state.terminal) setWorkshopTimer(workshopLiveDeadline(data.timer));
            return;
          case 'workshop-tools':
            if (receivedSnapshot && !state.terminal) receiveWorkshopTools(data.workshopTools);
            return;
          case 'cursor-chat-policy': applyCursorChatPolicy(data.epoch); return;
          case 'cursor-chat':
            if (!cursorChatPrivate.current) receiveCursorChat(data.updates, data.removed);
            return;
          case 'notifications-changed': inbox.refresh(); break;
          case 'comment-follows-changed': setCommentFollowsRevision(value => value + 1); break;
          case 'attachments-changed': setAttachmentsRevision(value => value + 1); return;
          case 'timeline-milestones-changed':
            milestoneReadEpoch.current++;
            knownMilestones.current = undefined;
            setMilestoneRevision(value => value + 1);
            return;
          case 'board-space-changed':
            setBoard(current => ({ ...current, spaceId: data.spaceId }));
            setVisitorAccessRevision(value => value + 1);
            return;
          case 'room-chat-changed':
            if (roomChatActive.current) setRoomChatRevision(value => value + 1);
            else setRoomChatUnread(true);
            return;
          case 'versions-changed': setVersionListRevision(value => value + 1); return;
          case 'laser': {
            const remote = data.trails.filter(trail => trail.userId !== user.id);
            if (!remote.length) return;
            const overlay = laserOverlay.current;
            overlay.trails = updateLaserTrails(overlay.trails, remote, performance.now());
            overlay.repaint?.();
            return;
          }
          case 'laser-clear': {
            const overlay = laserOverlay.current;
            overlay.trails = clearLaserTrails(overlay.trails, data.ids);
            overlay.repaint?.();
            return;
          }
          case 'access-requests-changed': setAccessRequestRevision(value => value + 1); break;
          case 'comment': setComments(current => mergeComment(current, data.comment)); break;
          case 'shared-presentation-comment-result':
            if (data.requestId === presentationCommentAttempt.current?.requestId) {
              if (data.accepted || data.code !== 'internal_error') presentationCommentAttempt.current = undefined;
              setPresentationCommentResult(data);
            }
            return;
          case 'members': {
            noteEditorChange.current?.();
            setStickyInformation(current => current ? { ...current } : current);
            const currentMember = data.members.find(member => member.userId === user.id);
            applyPresentationCommentRole(currentMember?.role);
            if (!currentMember) discardPresentationCommentContext();
            setMembers(data.members);
            if (currentMember) {
              updateReplicationAccess({ role: currentMember.role });
              setBoard(current => ({ ...current, role: currentMember.role }));
              if (receivedSnapshot) applyRole(currentMember.role, data.draftScope);
            } else {
              clearSyncedCopies();
              updateReplicationAccess({ revoked: true });
              invalidateRichTextScope();
            }
            break;
          }
          case 'synced-copies-invalidated':
            clearSyncedCopies();
            closeSyncedAction();
            refreshSyncedCopies();
            break;
          case 'synced-copies-added':
            setBoard(current => current.hasSyncedCopies ? current : { ...current, hasSyncedCopies: true });
            refreshSyncedCopies();
            return;
          case 'board-details': {
            const { name, description, status, updatedAt } = data;
            setBoard(current => ({ ...current, name, description, status, updatedAt }));
            break;
          }
          case 'board-background':
            if (isBoardBackground(data.background)) {
              backgroundChanges.current++;
              setBoard(current => ({ ...current, background: data.background }));
            }
            return;
          case 'board-canvas-bounds':
            if (isBoardCanvasBoundsState(data.canvasBounds)) {
              clearSharedOutlineCue();
              setCanvasBounds(current => current && current.version >= data.canvasBounds.version ? current : data.canvasBounds);
            }
            return;
          case 'board-cover-changed':
            coverChanges.current++;
            setBoard(current => ({ ...current, coverTag: data.tag ?? undefined }));
            return;
          case 'board-classification-changed':
          case 'board-classification-invalidated':
            clearSharedOutlineCue();
            classificationChanges.current++;
            setClassificationRevision(value => value + 1);
            setVisitorAccessRevision(value => value + 1);
            updateReplicationAccess({ restricted: Boolean(data.label?.restrictReplication) });
            setBoard(current => ({ ...current, classification: data.label ?? undefined }));
            return;
          case 'board-visitor-links-changed': setVisitorAccessRevision(value => value + 1); return;
          case 'note-editor-badges-changed':
            setNoteEditorBadges(data.hasBadges);
            noteEditorChange.current?.();
            return;
          case 'presentation-sequence-changed': setSequenceRefresh(value => value + 1); return;
          case 'presentation-outline-changed':
            clearSharedOutlineCue();
            setOutlineRefresh(value => value + 1);
            return;
          case 'presentation-outline-instructions-changed':
          case 'presentation-outline-titles-changed':
            setOutlineRefresh(value => value + 1);
            return;
          case 'document-suggestions-changed': {
            const subscription = documentSuggestionsRead.current;
            if (subscription?.id === data.objectId) subscription.notify();
            return;
          }
          case 'shared-presentation': {
            const next = data.presentation;
            const target = next?.canvas && state.presentationOutlineFocus ? next.outlineTarget : undefined;
            const kind = target?.kind ?? 'sticky';
            const note = target && typeof target.id === 'string' && Number.isSafeInteger(target.generation)
              && Number.isSafeInteger(target.sourceRevision) && target.sourceRevision === state.revision
              ? state.objects.get(target.id) : undefined;
            const cue = next && note?.type === kind && (kind === 'sticky' || (kind === 'text' && state.presentationOutlineParagraphFocus))
              && note.opacity !== 0
              ? { id: next.id, step: next.step, note,
                navigationAt: joinedSharedPresentation.current === next.id ? localNavigationAt.current : undefined }
              : undefined;
            currentSharedOutlineCue.current = cue;
            setSharedOutlineCue(cue);
            diagramPresentation.current.shared = Boolean(next);
            const scope = presentationCommentScope(user.id, initialBoard.id, next);
            livePresentationCommentScope.current = scope;
            if (presentationCommentAttempt.current?.scope !== scope) presentationCommentAttempt.current = undefined;
            setSharedPresentation(previous => {
              if (!next?.canControl || next.frameIds || next.id !== previous?.id || !previous.frameIds) return next;
              return { ...next, frameIds: previous.frameIds };
            });
            return;
          }
          case 'breakout-state':
            liveBreakoutSession.current = data.session;
            setBreakoutSession(data.session);
            return;
          case 'shared-presentation-offer':
            diagramPresentation.current.offerId = data.offer?.id ?? null;
            setPresentationOffer(data.offer);
            return;
          case 'shared-presentation-offer-status': {
            setHandoffPendingSession(current => data.pending ? data.sessionId : current === data.sessionId ? null : current);
            const awaiting = handoffCommand.current;
            if (awaiting?.sessionId === data.sessionId && awaiting.expecting === data.pending) {
              handoffCommand.current = null;
              setNotice(data.pending ? 'Proposition de pilotage envoyée.' : 'Proposition de pilotage retirée.');
            }
            return;
          }
          case 'card-assignees': {
            applyCardAssignees(state, new Map(data.assignments.map(({ objectId, assigneeId }) => [objectId, assigneeId])));
            break;
          }
          case 'table-independent-copy-ack':
            if (data.receipt?.id === tableCopyAttempt.current?.command.id) tableCopyReply.current(data.receipt);
            break;
          case 'error':
            if (data.opId && data.opId === tableCopyAttempt.current?.command.id && data.code !== 'write_scope_changed') {
              tableCopyReply.current(data);
              break;
            }
            if (data.code.startsWith('breakout_')) {
              setBreakoutError(data.message);
              setNotice(data.message);
              return;
            }
            if (data.code.startsWith('shared_presentation_')) {
              sharingIntent.current = false;
              handoffIntent.current = false;
              handoffCommand.current = null;
            }
            if (data.code === 'write_scope_changed') {
              state.writeAllowed = false;
              invalidateRichTextScope();
              setEditingReady(false);
              connection.close();
              break;
            }
            if (data.opId && state.richCellWrite?.op.id === data.opId) {
              const blocked = data.code === 'object_locked' || data.code === 'rich_cell_private_workshop';
              const result = blocked ? 'blocked' : data.code === 'rate_limited' || data.code === 'internal_error' ? 'retry' : 'conflict';
              finishRichCellWrite(state, result);
              setNotice(data.message);
              break;
            }
            if (data.opId && state.richTextWrite?.attempt.op.id === data.opId) {
              const { code } = data;
              if (code === 'rich_text_changed' || code === 'object_replaced' || code === 'object_not_found') finishRichTextWrite(state, code);
              else {
                finishRichTextWrite(state, undefined, { retainAttempt: code === 'rate_limited' || code === 'internal_error' });
                setNotice(data.message);
              }
              break;
            }
            if (data.opId && ['rate_limited', 'internal_error'].includes(data.code)) {
              if (state.pending.has(data.opId)) {
                state.retryAt.set(data.opId, performance.now() + 1000);
                state.sent.delete(data.opId);
                dispatchPending();
              }
              break;
            }
            if (data.opId && isPictogramColor(state.pending.get(data.opId))) {
              const message = ['frame_layout_changed', 'object_replaced', 'pictogram_changed', 'object_not_found'].includes(data.code)
                ? 'L’image ou son cadrage a changé. Sélectionnez de nouveau le pictogramme.' : data.message;
              finishPending(state, data.opId, undefined, message, data.code);
              setNotice(message);
              break;
            }
            if (data.opId && isDiagramMove(state.pending.get(data.opId))) {
              const message = data.code === 'frame_layout_changed' || data.code === 'object_replaced'
                ? 'Le cadre ou la forme a changé. Vérifiez sa position et réessayez.'
                : data.code === 'object_locked' ? 'Le cadre ou la forme est verrouillé.'
                : 'Le déplacement du diagramme a été refusé.';
              finishPending(state, data.opId, undefined, message, data.code);
              if (!activeDiagram.current) setNotice(message);
              break;
            }
            if (data.opId) finishPending(state, data.opId, undefined, data.message, data.code);
            setNotice(data.opId && !data.code.startsWith('card_dependency_') && !data.code.startsWith('frame_stage_') && !data.code.startsWith('synced_copy_') && !data.code.startsWith('prototype_branch_')
              && !['card_assignee_unavailable', 'object_replaced', 'text_changed', 'tags_changed', 'card_dates_changed', 'card_details_changed', 'card_has_dependencies'].includes(data.code) ? 'Une modification n’a pas pu être enregistrée.' : data.message);
            break;
          case 'batch-error':
            if (data.code === 'write_scope_changed') {
              state.writeAllowed = false;
              setEditingReady(false);
              connection.close();
              break;
            }
            if (['rate_limited', 'internal_error'].includes(data.code)) {
              const batch = state.pendingBatches.get(data.id);
              if (batch) {
                batch.retryAt = performance.now() + 1000;
                for (const operation of batch.operations) state.sent.delete(operation.id);
                dispatchPending();
              }
              break;
            }
            rejectBatch(state, data.id, data.message, data.code);
            setNotice(data.message || 'La modification groupée n’a pas pu être enregistrée.');
            break;
        }
        refresh();
      });
      connection.addEventListener('close', leave, { once: true });
    }

    checkOrganizationProof.current = proofCurrent;
    window.addEventListener('focus', scheduleProofCheck);
    window.addEventListener('pageshow', scheduleProofCheck);
    window.addEventListener('online', scheduleProofCheck);
    document.addEventListener('visibilitychange', scheduleProofCheck);
    scheduleProofCheck();
    setPeers(state.peers);
    connect();
    return () => {
      alive = false;
      finishRichTextWrite(state);
      finishRichCellWrite(state, 'conflict');
      clearPresence();
      window.removeEventListener('focus', scheduleProofCheck);
      window.removeEventListener('pageshow', scheduleProofCheck);
      window.removeEventListener('online', scheduleProofCheck);
      document.removeEventListener('visibilitychange', scheduleProofCheck);
      window.clearTimeout(organizationProofTimer);
      window.clearTimeout(retryTimer);
      window.clearTimeout(recoveryTimer);
      renewalRequest?.abort();
      window.clearTimeout(renewalSnapshotTimer);
      window.clearTimeout(viewTimer.current);
      viewTimer.current = 0;
      window.clearTimeout(sendTimer.current);
      sendTimer.current = 0;
      window.cancelAnimationFrame(paint.current);
      paint.current = 0;
      boardCallIntent.current = false;
      boardCallId.current = null;
      if (outboxRequest) {
        releaseOutboxKey();
        state.outbox = null;
        state.writeAllowed = false;
      }
      socket.current?.close();
      socket.current = null;
    };
  }, [initialBoard.id, user.id, refresh, publishScene, dispatchPending, publishView, changeFollowing, sync, warnDraftStorage, inbox.refresh, onSessionEnded, confirmRecovery, discardConnectorStep,
    discardConversion, discardPresentationCommentAttempt, discardPresentationCommentContext, closeDiagram,
    applyCursorChatPolicy, clearCursorChatMessages, receiveCursorChat, resetCursorChat, dismissBoardCall, sendBoardCall, updateReplicationAccess,
    clearSyncedCopies, closeSyncedAction, refreshSyncedCopies, retireSyncedObject, onOrganizationVerificationRequired, resetRichTextDraft, receiveWorkshopTools]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!reactions.length) return;
    const timer = window.setTimeout(() => {
      const now = performance.now();
      setReactions(previous => previous.filter(reaction => reaction.expiresAt > now));
    }, Math.max(1, Math.ceil(reactions[0].expiresAt - performance.now())));
    return () => window.clearTimeout(timer);
  }, [reactions]);

  const enqueueOperations = useCallback((operations: BoardOperation[], track = true, atomic?: PendingCompletion & {
    layerStep?: LayerStepCommand; styleBackground?: BoardBackground; connectedShape?: ConnectedShapeGuard; richSelection?: RichSelectionBatch; waitForCommit?: boolean;
  }, single?: PendingCompletion) => {
    if (!canEdit || replication.current.renewingSession || !sync.writeAllowed || !operations.length
      || !checkOrganizationProof.current()) return false;
    if (operations.some(op => op.kind === 'create'
      ? !workshopCreationAllowed(op.object.type) || op.object.type === 'image' && !workshopToolAllowed('images')
      : op.kind === 'update' && Object.hasOwn(op.patch, 'url') && getProjectedObject(sync, op.objectId)?.type === 'image' && !workshopToolAllowed('images'))) {
      setNotice(workshopToolUnavailable);
      return false;
    }
    const layerStep = atomic?.layerStep;
    if (layerStep && (!sync.layerStepBatches || !sync.ready || !sync.draftScope || sync.draftScope !== layerStep.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || cursorChatPrivate.current || liveBreakoutSession.current
      || presentationOpen || sharedPresentation || presentationOffer || sync.pending.size
      || operations.some(operation => linkedCopyIds.has(operationObjectId(operation))))) {
      setNotice('Attendez la synchronisation du tableau en édition pour changer de niveau.');
      return false;
    }
    if (layerStep && layerStep.guard.observedRevision !== sync.revision) {
      setNotice('Le tableau a changé. Vérifiez l’ordre des objets avant de réessayer.');
      return false;
    }
    const richSelection = atomic?.richSelection;
    const gridSelection = richSelection?.scene.gridAreas?.length;
    const cutGrid = richSelection?.kind === 'delete' && richSelection.cutGrid;
    const cutSketch = richSelection?.cutSketch;
    const localRecovery = richSelection?.localRecovery;
    if (cutSketch && !sync.stickySketchClipboard) {
      setNotice(sketchCutUnavailable);
      return false;
    }
    if (gridSelection && !(cutGrid ? sync.gridAreaCutBatches : sync.gridAreaCopyBatches)) {
      setNotice(cutGrid ? gridCutUnavailable : gridClipboardUnavailable);
      return false;
    }
    if (richSelection && ((localRecovery ? !sync.richDeleteBatches : !gridSelection && !sync.richCopyBatches)
      || !sync.ready || !sync.draftScope || (!localRecovery && !replication.current.allowed)
      || (gridSelection && (gridAreaWriting.current || presentationOpen || sharedPresentation || presentationOffer))
      || cursorChatPrivate.current || breakoutNavigation.current || socket.current?.readyState !== WebSocket.OPEN)) {
      setNotice(localRecovery ? 'Reconnectez-vous au tableau pour supprimer ou restaurer les objets avec leur mise en forme.'
        : gridSelection ? 'Attendez la synchronisation du tableau avant de reprendre cette action sur la zone en grille.'
        : 'Rouvrez le tableau en édition avec un accès à la copie pour confirmer la sélection enrichie.');
      return false;
    }
    if (richSelection && !supportsShapeLabels(sync) && hasShapeTextFormats(richSelection.scene)) {
      setNotice('Ce serveur ne peut pas conserver la mise en forme des libellés de formes.');
      return false;
    }
    const stickyResize = operations.some(isStickyResize);
    if (stickyResize && (!atomic || !sync.stickyResizeBatches)) {
      setNotice('Le redimensionnement de plusieurs post-it exige une version compatible du tableau.');
      return false;
    }
    const stickyTextSize = operations.some(isStickyTextSize);
    const stickyTypography = operations.some(isStickyTypography);
    const stickySelectionFormat = stickyTypography || stickyTextSize || operations.some(isStickyFill);
    const supportsFormat = stickyTypography ? sync.stickyTypographyBatches : stickyTextSize ? sync.stickyTextSizeBatches : sync.stickyFillBatches;
    if (stickySelectionFormat && (!atomic || !supportsFormat
      || !sync.ready || !sync.draftScope || socket.current?.readyState !== WebSocket.OPEN)) {
      setNotice(stickyTypography ? stickyTypographyUnavailable : stickyTextSize ? stickyTextSizeUnavailable : stickyFillUnavailable);
      return false;
    }
    if (stickySelectionFormat && (!replication.current.allowed || cursorChatPrivate.current || liveBreakoutSession.current
      || presentationOpen || sharedPresentation || presentationOffer)) {
      setNotice('Revenez au tableau en édition pour mettre en forme la sélection.');
      return false;
    }
    const stickyAppearance = operations.some(isStickyAppearance);
    const shapeRotation = operations.some(isShapeRotation);
    const textResize = operations.some(isTextResize);
    const textBackgroundEdit = operations.some(isTextBackgroundEdit);
    const pictogram = operations.find(isPictogramColor);
    let pictogramSeries: PictogramSeries | undefined;
    if (pictogram?.kind === 'update' && pictogram.expectedFrameLayout?.pictogramColor) {
      const id = pictogram.objectId;
      if (operations.length !== 1 || atomic || !sync.pictogramColors || !sync.ready || !sync.draftScope || !replication.current.allowed
        || socket.current?.readyState !== WebSocket.OPEN || sync.pendingByObject.has(id) || linkedCopyIds.has(id)
        || cursorChatPrivate.current || liveBreakoutSession.current || breakoutNavigation.current
        || presentationOpen || sharedPresentation || presentationOffer || activeDiagram.current || prototypeReading.current
        || coverPickingRef.current || single?.pictogramSeries && single.pictogramSeries.draftScope !== sync.draftScope) {
        setNotice('Rouvrez le tableau en édition pour changer la couleur du pictogramme.');
        return false;
      }
      pictogramSeries = single?.pictogramSeries ?? sync.pictogramSeries.get(id) ?? { draftScope: sync.draftScope, revision: sync.revision };
      if (single?.pictogramSeries) {
        const { pictogramColor, ...layout } = pictogram.expectedFrameLayout;
        operations = [{ ...pictogram, expectedFrameLayout: { ...layout, pictogramColor: { ...pictogramColor,
          observedRevision: single.pictogramSeries.revision } } }];
      }
    }
    const sizedOperation = operations.find(isImageSizeEdit);
    const imageSizing = sizedOperation?.kind === 'update' ? sizedOperation.expectedImageSizing : undefined;
    const zoneAppearance = operations.some(isFrameAppearance);
    if (operations.some(operation => isUnsupportedRotation(sync, operation))) {
      setNotice('Reconnectez le tableau à un serveur compatible avec la rotation de cet objet.');
      return false;
    }
    if ((stickyAppearance || zoneAppearance) && (operations.length !== 1 || atomic
      || (zoneAppearance ? !sync.frameAppearance : !sync.stickyAppearance) || !sync.ready || !sync.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || sync.pendingByObject.has(operationObjectId(operations[0]))
      || cursorChatPrivate.current || breakoutNavigation.current || presentationOpen || sharedPresentation || presentationOffer)) return false;
    if (textResize && !sync.textResize) return false;
    if ((shapeRotation || textResize) && (operations.length !== 1 || atomic || !sync.ready || !sync.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || sync.pendingByObject.has(operationObjectId(operations[0]))
      || cursorChatPrivate.current || breakoutNavigation.current || presentationOpen || sharedPresentation || presentationOffer)) return false;
    const first = operations[0];
    if (first.kind === 'update' && first.expectedFrameLayout?.textResize) {
      const current = sync.objects.get(first.objectId);
      const { x, y, textResize: expected } = first.expectedFrameLayout;
      if (current?.type !== 'text' || !isShapeRotationTarget(current) || current.locked || linkedCopyIds.has(current.id)
        || current.x !== x || current.y !== y || current.w !== expected.w || current.h !== expected.h
        || (current.fontSize ?? null) !== expected.fontSize || (current.rotation ?? 0) !== expected.rotation
        || (current.rotationActive === true) !== expected.active) {
        const message = 'Le texte a changé. La dernière version confirmée reste en place.';
        single?.reject?.(message, 'frame_layout_changed');
        setNotice(message);
        return false;
      }
    }
    if (imageSizing && (!atomic || !sync.imageSizeBatches || !sync.ready || !sync.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || cursorChatPrivate.current || liveBreakoutSession.current
      || presentationOpen || sharedPresentation || presentationOffer
      || imageSizing.images.some(image => sync.pendingByObject.has(image.id) || linkedCopyIds.has(image.id)))) {
      setNotice('Rouvrez le tableau en édition pour ajuster ces images.');
      return false;
    }
    if (textBackgroundEdit) {
      const id = operationObjectId(operations[0]);
      const source = sync.objects.get(id);
      if (operations.length !== 1 || atomic || !sync.textBackgroundEdits || !sync.ready || !sync.draftScope
        || socket.current?.readyState !== WebSocket.OPEN || sync.pendingByObject.has(id) || !isTextBackgroundTarget(source) || source.locked
        || linkedCopyIds.has(id) || cursorChatPrivate.current || liveBreakoutSession.current
        || presentationOpen || sharedPresentation || presentationOffer) {
        setNotice('Rouvrez le tableau en édition pour modifier l’arrière-plan du texte.');
        return false;
      }
    }
    const stickySketch = operations.some(usesStickySketch) || Boolean(richSelection && containsStickySketch(richSelection.scene.objects));
    if (stickySketch && (!sync.stickySketches || !sync.ready || !sync.draftScope || socket.current?.readyState !== WebSocket.OPEN)) {
      setNotice('Reconnectez le tableau à un serveur compatible avec les croquis.');
      return false;
    }
    if (operations.some(isStickySketchEdit) && (operations.length !== 1 || atomic
      || sync.pendingByObject.has(operationObjectId(operations[0])) || cursorChatPrivate.current || breakoutNavigation.current
      || presentationOpen || sharedPresentation || presentationOffer)) return false;
    const frameDrop = operations.some(isFrameDrop);
    const groupDrop = !!atomic;
    if (frameDrop && (!(groupDrop ? sync.frameObjectDropBatches && operations.length >= 2 : sync.frameObjectDrops && operations.length === 1)
      || !operations.every(op => isFrameDrop(op) && Object.hasOwn(op.expectedFrameLayout.drop, 'groupId') === groupDrop)
      || !sync.ready || !sync.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || cursorChatPrivate.current || breakoutNavigation.current
      || presentationOpen || sharedPresentation || presentationOffer)) {
      setNotice('Revenez à l’édition du tableau connecté pour modifier ce rattachement.');
      return false;
    }
    if (operations.some(op => op.kind === 'update' && op.patch.text !== undefined
      && (sync.richTextFormats.has(op.objectId) || sync.richTextWrite?.attempt.op.objectId === op.objectId)
      && op.patch.text !== sync.objects.get(op.objectId)?.text)) {
      setNotice('Modifiez ce libellé dans l’éditeur de texte enrichi.');
      return false;
    }
    if (richSelection?.kind !== 'delete' && operations.some(op => op.kind === 'delete' && richTextShapeLabel(sync.objects.get(op.objectId))
      && (sync.richTextFormats.has(op.objectId) || sync.richTextAttempt?.op.objectId === op.objectId))) {
      setNotice('Retirez la mise en forme du libellé avant cette suppression afin de pouvoir restaurer la forme.');
      return false;
    }
    const guarded = operations.some(isDiagramMove);
    const diagramOperation = guarded && operations.length === 1 && !atomic ? operations[0] : undefined;
    if ((activeDiagram.current || guarded) && !diagramOperation) return false;
    if (diagramOperation?.kind === 'update' && diagramOperation.expectedDiagramMove) {
      const guard = diagramOperation.expectedDiagramMove;
      if (!sync.diagramMoves || !sync.ready || !sync.draftScope || socket.current?.readyState !== WebSocket.OPEN
        || cursorChatPrivate.current || breakoutNavigation.current || presentationOpen || sharedPresentation || presentationOffer
        || (activeDiagram.current && activeDiagram.current.frameId !== guard.frameId)
        || sync.pendingByObject.has(diagramOperation.objectId) || sync.pendingByObject.has(guard.frameId)) return false;
    }
    const connectedShape = atomic?.connectedShape;
    if (connectedShape && (!sync.connectedShapeActions || !sync.ready || socket.current?.readyState !== WebSocket.OPEN
      || Array.from(sync.pendingBatches.values()).some(batch => batch.connectedShape))) return false;
    const guardedDocument = operations.some(isDocumentMerge);
    if (guardedDocument && (operations.length !== 1 || atomic || !sync.documentMerges || !sync.ready || !sync.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || sync.pendingByObject.has(operationObjectId(operations[0])))) return false;
    const guardedPrototype = operations.some(isPrototypeBranchOperation);
    const compoundPrototype = operations.some(usesCompoundPrototype);
    if (compoundPrototype && (!sync.prototypeBranchAnd || !sync.ready || !sync.draftScope || socket.current?.readyState !== WebSocket.OPEN)) {
      setNotice('Une condition à deux cases nécessite un tableau connecté à un serveur compatible.');
      return false;
    }
    if (guardedPrototype && (operations.length !== 1 || atomic || !sync.ready || !sync.draftScope
      || socket.current?.readyState !== WebSocket.OPEN || sync.pendingByObject.has(operationObjectId(operations[0]))
      || cursorChatPrivate.current || breakoutNavigation.current || presentationOpen || sharedPresentation || presentationOffer)) return false;
    const kind = operations[0].kind;
    const batchId = atomic ? (richSelection || frameDrop ? operations[0].id : crypto.randomUUID()) : null;
    if (batchId) {
      if (operations.length > 200 || operations.some(operation => operation.kind !== kind
        || operation.kind === 'delete' && operation.expectedCreatedRevision === undefined
          && (gridSelection && !cutGrid || richSelection?.kind !== 'delete'))) {
        setNotice('Une action groupée accepte jusqu’à 200 opérations compatibles.');
        return false;
      }
      const limit = kind === 'update' && !frameDrop ? atomicUpdateMessageLimit : atomicLifecycleMessageLimit;
      if (new TextEncoder().encode(atomicBatchMessage(batchId, operations, sync.draftScope, connectedShape, richSelection, layerStep)).byteLength > limit) {
        setNotice('Le lot dépasse la taille autorisée. Réduisez le nombre d’objets.');
        return false;
      }
    }
    const overlapsPending = operations.some(operation => {
      const pending = sync.pendingByObject.get(operationObjectId(operation));
      return pending && (atomic || Array.from(pending.keys()).some(id => sync.batchByOperation.has(id) || sync.recovered.has(id)));
    });
    if (overlapsPending) {
      setNotice('Attendez la fin de la synchronisation pour modifier à nouveau ces objets.');
      return false;
    }
    const undo: OperationBody[] = [];
    const redo: OperationBody[] = [];
    // Keep commands that need a newer decoder out of the outbox shared by historical clients.
    const outbox = layerStep || connectedShape || diagramOperation || guardedDocument || guardedPrototype || compoundPrototype || stickyResize
      || stickyAppearance || stickySketch || stickySelectionFormat || zoneAppearance || richSelection || frameDrop || shapeRotation || textResize || textBackgroundEdit || imageSizing || pictogram
      ? null : sync.outbox;
    let confirmed = Boolean(single);
    for (const operation of operations) {
      const id = operationObjectId(operation);
      const previous = getProjectedObject(sync, id);
      if (operation.kind !== 'update') retireSyncedObject(id);
      if (operations.length === 1) confirmed ||= confirmsSingleOperation(operation, previous);
      if (track) {
        const inverse = invertOperation(operation, previous, atomic?.styleBackground);
        if (inverse) {
          undo.push(inverse);
          const forward = bodyOf(operation);
          if (forward.kind === 'update' && forward.expectedText === null && inverse.kind === 'update' && inverse.patch.text === '') {
            forward.expectedText = '';
          }
          redo.push(forward);
        }
      }
      addPending(sync, operation, previous, Boolean(layerStep || diagramOperation || connectedShape || guardedDocument || compoundPrototype
        || richSelection || stickySelectionFormat || textBackgroundEdit || textResize && !track || imageSizing || pictogram || atomic?.waitForCommit || single?.waitForCommit));
      if (outbox) sync.draftStatus.set(operation.id, 'writing');
    }
    const entry: HistoryEntry | null = undo.length ? { undo: undo.reverse(), redo, atomic: !!atomic, order: ++sync.historyOrder,
      ...(atomic?.styleBackground !== undefined && { copiedStyle: true }), ...(connectedShape && { connectedShape }),
      ...(layerStep && { layerStep }), ...(pictogramSeries && { pictogramSeries }),
      ...(richSelection && sync.draftScope && { richSelection: {
        kind: richSelection.kind, scene: richSelection.scene, scope: sync.draftScope,
        ...(cutGrid && { cutGrid }), ...(cutSketch && { cutSketch }), ...(localRecovery && { localRecovery }),
      } }) } : null;
    const record = (revision?: number) => {
      if (!entry) return;
      const accepted = atomic && kind === 'create' && revision !== undefined ? historyForCreationBatch(entry, operations, revision)
        : (richSelection || stickySelectionFormat) && revision !== undefined ? { ...entry, afterRevision: revision } : entry;
      setUndoHistory(history => [...history, accepted].sort((a, b) => a.order - b.order).slice(-50));
      setRedoHistory([]);
    };
    if (batchId && atomic) {
      sync.pendingBatches.set(batchId, {
        operations, remaining: operations.length, connectedShape, richSelection, layerStep,
        accept: revision => { record(revision); atomic.accept?.(revision); }, reject: atomic.reject,
      });
      for (const operation of operations) sync.batchByOperation.set(operation.id, batchId);
    } else {
      const operation = operations[0];
      if (operations.length === 1 && confirmed) {
        sync.pendingCompletions.set(operation.id, { ...single, accept: revision => {
          if (pictogramSeries && operation.kind === 'update') {
            pictogramSeries.revision = revision;
            if (sync.revision === revision) sync.pictogramSeries.set(operation.objectId, pictogramSeries);
          }
          record();
          single?.accept?.(revision);
        } });
      } else record();
    }
    if (outbox) {
      const entries = batchId
        ? [{ id: batchId, atomic: true, operations }]
        : operations.map(operation => ({ id: operation.id, atomic: false, operations: [operation] }));
      const finishWriting = (saved: boolean) => {
        if (sync.outbox !== outbox || !sync.writeAllowed || sync.terminal) return;
        for (const operation of operations) {
          if (sync.draftStatus.get(operation.id) !== 'writing') continue;
          if (saved) sync.draftStatus.set(operation.id, 'saved');
          else sync.draftStatus.delete(operation.id);
        }
        if (!saved) warnDraftStorage();
        dispatchPending();
      };
      void outbox.append(entries).then(() => finishWriting(true), () => finishWriting(false));
    } else dispatchPending();
    refresh();
    return true;
  }, [canEdit, dispatchPending, linkedCopyIds, presentationOffer, presentationOpen, refresh, retireSyncedObject, sharedPresentation, sync, warnDraftStorage, workshopCreationAllowed, workshopToolAllowed]);

  const enqueue = useCallback((operation: BoardOperation, track = true) => enqueueOperations([operation], track), [enqueueOperations]);
  const enqueueAtomic = useCallback((operations: BoardOperation[]) => enqueueOperations(operations, true, {}), [enqueueOperations]);

  useEffect(() => {
    if (!seedDemo || !contentReady || seeded.current || status !== 'live') return;
    seeded.current = true;
    if (sync.objects.size === 0) {
      for (const object of demoObjects()) enqueue(newOperation({ kind: 'create', object }), false);
      setCameraCommand({ action: 'fit', token: 1 });
    }
    finishDemo();
  }, [seedDemo, contentReady, status, enqueue, finishDemo, sync]);

  const handlePresence = useCallback((point: Point | null) => {
    if (activeDiagram.current) return;
    if (point) moveCursorChatPointer(point);
    const connection = socket.current;
    if (!sync.ready || connection?.readyState !== WebSocket.OPEN || connection.bufferedAmount > 32_768) return;
    const now = performance.now();
    if (point && now - lastPresence.current < 42) return;
    lastPresence.current = now;
    connection.send(JSON.stringify({ type: 'presence', x: point?.x ?? 0, y: point?.y ?? 0, active: !!point }));
  }, [moveCursorChatPointer, sync]);

  const shareLaser = useCallback((points: Point[] | null) => {
    const connection = socket.current;
    if (!sync.ready || connection?.readyState !== WebSocket.OPEN || connection.bufferedAmount > 32_768) return;
    if (points && !canLaser) return;
    connection.send(JSON.stringify(points ? { type: 'laser', points } : { type: 'laser-clear' }));
  }, [canLaser, sync]);

  const rememberViewCenter = useCallback((point: Point, zoom: number) => {
    if (activeDiagram.current) return;
    viewCenter.current = { ...point, zoom };
    cursorChatLayer.current?.position(viewCenter.current);
    publishView();
  }, [publishView]);
  const getViewCenter = useCallback(() => ({ x: viewCenter.current.x, y: viewCenter.current.y }), []);

  const openVideo = useCallback((object: BoardObject, trigger: HTMLElement | null) => {
    if (!object.attachmentId) { setNotice('Cette tuile ne contient plus de fichier vidéo.'); return; }
    if (status !== 'live') { setNotice('Reconnectez le tableau pour lire cette vidéo.'); return; }
    attachmentOrigin.current = trigger;
    setAttachmentTarget(object.attachmentId);
    setDialog('attachments');
  }, [status]);

  const onSelection = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    setPanel(current => {
      if (ids.length && current === 'outline') return 'properties';
      if (!current && ids.length === 1 && getProjectedObject(sync, ids[0])?.type === 'table') return 'properties';
      if (!ids.length && current === 'properties') return 'outline';
      return current;
    });
  }, [sync]);

  useEffect(() => {
    if (!placedPdfFrame || revision < placedPdfFrame.revision) return;
    setPlacedPdfFrame(undefined);
    if (getProjectedObject(sync, placedPdfFrame.id)) onSelection([placedPdfFrame.id]);
  }, [onSelection, placedPdfFrame, revision, sync]);

  const revealMindMapObject = useCallback((object: BoardObject) => {
    const ancestors = mindMapAncestors(object, id => getProjectedObject(sync, id));
    if (!ancestors.size) return;
    setCollapsedMindMapBranches(current => {
      if (![...ancestors].some(id => current.has(id))) return current;
      const next = new Set(current);
      for (const id of ancestors) next.delete(id);
      return next;
    });
  }, [sync]);

  const addMindMapNode = useCallback((node: MindMapNode) => {
    if (!enqueue(newOperation({ kind: 'create', object: node }))) return false;
    revealMindMapObject(node);
    onSelection([node.id]);
    setTool('select');
    setNodeToEdit(node.id);
    return true;
  }, [enqueue, onSelection, revealMindMapObject]);

  const addMindMapBranch = useCallback((nodeId: string, relation: MindMapRelation) => {
    const selected = getProjectedObject(sync, nodeId);
    if (!canEdit || !isMindMapNode(selected) || selected.locked) return false;
    const node = createMindMapBranch(crypto.randomUUID(), projectObjects(sync), nodeId, relation);
    if (node) return addMindMapNode(node);
    setNotice('Ce nœud ne peut pas être ajouté à cet emplacement.');
    return false;
  }, [addMindMapNode, canEdit, sync]);

  useEffect(() => {
    if (accessLost || loggingOut || renewingSession) {
      setCollapsedMindMapBranches(current => current.size ? new Set() : current);
    } else if (mindMapView.collapsed !== collapsedMindMapBranches) {
      setCollapsedMindMapBranches(current => current === collapsedMindMapBranches ? mindMapView.collapsed : current);
    }
  }, [accessLost, collapsedMindMapBranches, loggingOut, mindMapView.collapsed, renewingSession]);

  useEffect(() => {
    if (!selectedIds.length) return;
    const existing = selectedIds.filter(id => !mindMapView.hidden.has(id) && getProjectedObject(sync, id));
    if (existing.length !== selectedIds.length) onSelection(existing);
  }, [objects, mindMapView.hidden, selectedIds, onSelection, sync]);

  const selectAndCenter = useCallback((id: string, destination: Panel | { frame?: BoardObject } = 'properties',
    propertyFocusFrom?: Element | null, animate = true) => {
    const object = getProjectedObject(sync, id);
    if (!object) return false;
    let bounds = { x: object.x, y: object.y, w: object.w, h: object.h };
    if (isConnectionLine(object)) {
      const linked = connectionLanePair(object)
        ? new Map(projectObjects(sync).map(item => [item.id, item])) : new Map<string, BoardObject>();
      for (const endpointId of [object.fromId, object.toId]) {
        if (!endpointId || linked.has(endpointId)) continue;
        const endpoint = getProjectedObject(sync, endpointId);
        if (endpoint) linked.set(endpoint.id, endpoint);
      }
      bounds = connectionLineBounds(object, linked);
    }
    if (typeof destination !== 'string' && destination.frame) {
      const { frame } = destination;
      const centerX = bounds.x + bounds.w / 2;
      const centerY = bounds.y + bounds.h / 2;
      if (centerX < frame.x || centerX > frame.x + frame.w || centerY < frame.y || centerY > frame.y + frame.h) {
        setNotice('Cet objet est en dehors du cadre de votre groupe.');
        return false;
      }
    }
    revealMindMapObject(object);
    resumeNavigation();
    onSelection([id]);
    setPanel(typeof destination === 'string' ? destination : null);
    setCameraCommand(current => ({ action: 'center', bounds, token: (current?.token ?? 0) + 1, propertyFocusFrom, animate }));
    return true;
  }, [onSelection, resumeNavigation, revealMindMapObject, sync]);

  useEffect(() => {
    if (!recoveredObject || revision < recoveredObject.revision) return;
    setRecoveredObject(undefined);
    if (sync.terminal || !sync.writeAllowed || sync.draftScope !== recoveredObject.attempt.scope
      || !recoveredObject.attempt.canReveal()) return;
    const object = getProjectedObject(sync, recoveredObject.id);
    if (!object || object.opacity === 0) return;
    const center = { x: object.x + object.w / 2, y: object.y + object.h / 2 };
    if (navigationFrame && !canvasBoundsContainPoint(navigationFrame, center)
      || declaredCanvasBounds && !showOutsideCanvas && !canvasBoundsContainPoint(declaredCanvasBounds, center)) return;
    selectAndCenter(object.id, 'history');
  }, [declaredCanvasBounds, navigationFrame, recoveredObject, revision, selectAndCenter, showOutsideCanvas, sync]);

  useEffect(() => {
    if (!placedNoteCluster || revision < placedNoteCluster.lastRevision) return;
    setPlacedNoteCluster(undefined);
    selectAndCenter(placedNoteCluster.frameId);
  }, [placedNoteCluster, revision, selectAndCenter]);

  const jumpToCursor = useCallback((point: Point) => {
    resumeNavigation();
    setCameraCommand(current => ({ action: 'center', bounds: { x: point.x, y: point.y, w: 0, h: 0 }, token: (current?.token ?? 0) + 1 }));
  }, [resumeNavigation]);

  const focusBoardSurface = useCallback(() => {
    canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (dialog !== 'presentation-outline' && outlineCanvasFocus.current) {
      outlineCanvasFocus.current = false;
      focusBoardSurface();
    }
  }, [dialog, focusBoardSurface]);

  const revealOutlineResult = useCallback((id: string) => {
    if (selectAndCenter(id, { frame: navigationFrame })) focusBoardSurface();
  }, [focusBoardSurface, navigationFrame, selectAndCenter]);

  function closeCursorChatAndFocus() {
    closeCursorChat();
    focusBoardSurface();
  }

  useLayoutEffect(() => {
    const opening = initialObjectOpening.current;
    if (contentReady) {
      if (!opening?.focused) initialObjectOpening.current = null;
      return;
    }
    if (opening?.focused && opening.link === linkedObject) return;
    initialObjectOpening.current = linkedObject
      ? { link: linkedObject, open: () => selectAndCenter(linkedObject.id, 'properties', undefined, false) }
      : null;
  }, [contentReady, linkedObject, selectAndCenter]);

  useEffect(() => {
    if (!contentReady || !linkedObject) return;
    const opening = initialObjectOpening.current;
    if (opening?.focused && opening.link === linkedObject && getProjectedObject(sync, linkedObject.id) === opening.focused.object
      && (!isConnectionLine(opening.focused.object) || (sync.revision === opening.focused.revision && !sync.pending.size))) return;
    if (!selectAndCenter(linkedObject.id)) setNotice('Cet objet n’est plus disponible sur le tableau.');
  }, [contentReady, linkedObject, selectAndCenter, sync]);

  useEffect(() => {
    if (!contentReady || !linkedComment || openedComment.current === linkedComment || (sharedMode && presenting)) return;
    openedComment.current = linkedComment;
    const comment = comments.find(item => item.id === linkedComment.id);
    setCommentsOnlySelection(false);
    setPanel('comments');
    if (comment?.objectId) selectAndCenter(comment.objectId, 'comments');
    if (!comment) setNotice('Ce commentaire n’est plus disponible sur le tableau.');
  }, [comments, contentReady, linkedComment, presenting, selectAndCenter, sharedMode]);

  useEffect(() => {
    if (cameraCommand?.action !== 'center' && !(cameraCommand?.action === 'selection' && cameraCommand.propertyFocusFrom)) return;
    const active = document.activeElement;
    const { propertyFocusFrom } = cameraCommand;
    if (propertyFocusFrom === undefined || active === propertyFocusFrom || active === document.body) {
      propertyHeading.current?.focus({ preventScroll: true });
    }
  }, [cameraCommand]);

  const openOutline = useCallback((target: OutlineFocus) => {
    setCanvasOnly(false);
    setPanel('outline');
    setOutlineFocusRequest({ target });
  }, []);

  useEffect(() => {
    if (outlineFocusRequest?.target === 'heading') outlineHeading.current?.focus({ preventScroll: true });
    if (outlineFocusRequest?.target === 'search') outlineSearchInput.current?.focus();
  }, [outlineFocusRequest]);

  const command = useCallback((action: Exclude<CameraCommand['action'], 'focus' | 'center' | 'follow' | 'start'>,
    selectionIds?: readonly string[], propertyFocusFrom?: Element) => {
    if (action === 'selection' && !selectionIds?.length) return;
    const keepRevealedBounds = Boolean(action === 'selection' && showOutsideCanvas && declaredCanvasBounds && selectionIds?.some(id => {
      const object = getProjectedObject(sync, id);
      return object && !canvasBoundsContainTarget(declaredCanvasBounds, object);
    }));
    resumeNavigation();
    setCameraCommand(current => ({ action, selectionIds, propertyFocusFrom, keepRevealedBounds, token: (current?.token ?? 0) + 1 }));
  }, [declaredCanvasBounds, resumeNavigation, showOutsideCanvas, sync]);
  const togglePanel = (value: Panel) => setPanel(current => current === value ? null : value);

  function requestFocus(participant?: BoardParticipant) {
    const connection = socket.current;
    if (!canEdit || !sync.ready || connection?.readyState !== WebSocket.OPEN) return;
    setDialog(null);
    const now = performance.now();
    if (now - focusRequestedAt.current < 5000) {
      setNotice('Patientez quelques secondes avant un nouveau rassemblement.');
      return;
    }
    focusRequestedAt.current = now;
    publishView(true);
    connection.send(JSON.stringify({ type: 'focus-request', userId: participant?.userId }));
    setNotice(participant ? `Vue partagée avec ${participant.name}.` : 'Vue partagée avec les participants présents.');
  }

  function sendReaction(kind: ReactionKind) {
    const connection = socket.current;
    if (!canComment || !sync.ready || connection?.readyState !== WebSocket.OPEN) {
      setReactionError('La connexion au tableau est nécessaire pour réagir.');
      return false;
    }
    const now = performance.now();
    if (now - reactedAt.current < 800) {
      setReactionError('Patientez avant de réagir de nouveau.');
      return false;
    }
    reactedAt.current = now;
    connection.send(JSON.stringify({ type: 'reaction', kind }));
    return true;
  }

  function openReactions(origin?: HTMLElement) {
    reactionOrigin.current = origin ?? null;
    setReactionError('');
    setDialog('reactions');
  }

  const enterPresentation = useCallback((sessionId: string | null, inCanvas = false) => {
    if (breakoutNavigation.current || coverPickingRef.current) return;
    resumeNavigation();
    previousPanel.current = panel;
    setMenu(false);
    if (!inCanvas) {
      setPanel(null);
      setSelectedIds([]);
      handlePresence(null);
    }
    canvasMode.current = inCanvas;
    joinedSharedPresentation.current = sessionId;
    setSharedMode(sessionId);
    diagramPresentation.current.local = true;
    setPresenting(true);
  }, [handlePresence, panel, resumeNavigation]);

  async function startPresentation() {
    if (navigationFrame) {
      setNotice('Quittez votre groupe pour présenter d’autres cadres.');
      return;
    }
    if (!hasFrames) return;
    try {
      const current = status === 'live' ? await refreshSequence(AbortSignal.timeout(5000)) : presentationSequence;
      if (!orderedPresentationFrames(presentationFrames, current).length) {
        setNotice('Incluez au moins un cadre dans la présentation.');
        return;
      }
    } catch (error) { setNotice(errorText(error)); return; }
    enterPresentation(null);
  }

  function sendSharedPresentation(action: { type: 'shared-presentation-start' }
    | { type: 'shared-presentation-frame'; id: string; step: number; frameId: string }
    | { type: 'shared-presentation-outline-focus' | 'shared-presentation-outline-paragraph-focus'; id: string; step: number; objectId: string; generation: number }
    | { type: 'shared-presentation-stop' | 'shared-presentation-cancel'; id: string }
    | { type: 'shared-presentation-mode'; id: string; step: number; mode: 'frames' | 'canvas' }
    | { type: 'shared-presentation-veil'; id: string; step: number; veiled: boolean }
    | { type: 'shared-presentation-comments'; id: string; step: number; enabled: boolean }
    | { type: 'shared-presentation-handoff'; id: string; step: number; targetUserId: string }
    | { type: 'shared-presentation-accept' | 'shared-presentation-decline'; id: string; offerId: string }) {
    const connection = socket.current;
    if (connection?.readyState !== WebSocket.OPEN || !sync.ready || !sync.writeAllowed || !sync.draftScope) return false;
    connection.send(JSON.stringify({ ...action, draftScope: sync.draftScope }));
    return true;
  }

  function startSharedPresentation() {
    setMenu(false);
    sharingIntent.current = sendSharedPresentation({ type: 'shared-presentation-start' });
    if (!sharingIntent.current) setNotice('Reconnectez le tableau pour lancer la présentation.');
  }

  function openBreakoutFrames(trigger: HTMLButtonElement) {
    breakoutOrigin.current = trigger;
    setBreakoutError('');
    setDialog('breakouts');
  }

  function sendBreakout(action: BreakoutAction) {
    setBreakoutError('');
    const connection = socket.current;
    if (!canEdit || connection?.readyState !== WebSocket.OPEN || !sync.ready || !sync.writeAllowed || !sync.draftScope) {
      setBreakoutError('Reconnectez le tableau pour accéder aux groupes.');
      return false;
    }
    connection.send(JSON.stringify({ ...action, draftScope: sync.draftScope }));
    return true;
  }

  async function savePresentationSequence(expectedVersion: string, frames: PresentationSequence['frames']) {
    const draftScope = sync.draftScope;
    if (!canEdit || status !== 'live' || !draftScope) throw new Error('La connexion est nécessaire pour enregistrer l’ordre de présentation.');
    const writing = ++sequenceRead.current;
    try {
      const { sequence } = await request<{ sequence: PresentationSequence }>(sequencePath, 'PATCH', { expectedVersion, draftScope, frames });
      if (writing === sequenceRead.current) {
        setPresentationSequence(sequence);
        setSequenceError('');
      }
      return sequence;
    } catch (failure) {
      if (failure instanceof ApiRequestError && failure.status === 409) setSequenceRefresh(value => value + 1);
      throw failure;
    }
  }

  function presentationOutlineSource(id: string) {
    const note = sync.objects.get(id);
    if (!note || (note.type !== 'sticky' && (!outlineParagraphs || note.type !== 'text' || note.mindMapParentId !== undefined))
      || note.opacity === 0 || note.groupId || note.frameParentId || linkedCopyIds.has(id)
      || note.prototypeTargetId || note.prototypeBranch || note.prototypeControl) return;
    if (remoteOutline && (note.w <= 0 || note.h <= 0
      || (declaredCanvasBounds && !canvasBoundsContainTarget(declaredCanvasBounds, rotatedShapeBounds(note))))) return;
    if (!remoteOutline && declaredCanvasBounds && !showOutsideCanvas
      && !canvasBoundsContainPoint(declaredCanvasBounds, { x: note.x + note.w / 2, y: note.y + note.h / 2 })) return;
    return note;
  }

  function openPresentationOutline() {
    if (!outlineAvailable) return;
    setPresentationOutline(undefined);
    setOutlineError('');
    setOutlineOrderStatus('');
    setMenu(false);
    setDialog('presentation-outline');
  }

  async function runPresentationOutlineAction(dialogBound: boolean, work: (signal: AbortSignal, current: () => boolean) => Promise<void>,
    onFailure = (error: unknown) => setNotice(errorText(error))) {
    const scope = outlineScope.current;
    if (!scope || outlineAction.current || !checkOrganizationProof.current()) return;
    const pending = { controller: new AbortController(), dialogBound };
    const { controller } = pending;
    const current = () => !controller.signal.aborted && outlineScope.current === scope && !sync.terminal
      && checkOrganizationProof.current();
    outlineAction.current = pending;
    setOutlineBusy(true);
    try { await work(controller.signal, current); }
    catch (error) {
      if (current()) {
        onFailure(error);
        if (error instanceof ApiRequestError && error.status === 409) setOutlineRefresh(value => value + 1);
      }
    } finally {
      if (outlineAction.current === pending) {
        outlineAction.current = undefined;
        setOutlineBusy(false);
      }
    }
  }

  function changePresentationOutline(action: 'add' | 'remove', id: string) {
    const note = presentationOutlineSource(id);
    const draftScope = sync.draftScope;
    const observedRevision = sync.revision;
    if (!canEditOutline || !note || !draftScope || sync.pendingByObject.has(id)) return;
    void runPresentationOutlineAction(action === 'remove', async (signal, current) => {
      const expectedVersion = action === 'remove' ? scopedOutline?.version
        : (await readPresentationOutline(signal)).outline.version;
      if (!current() || !expectedVersion || !replication.current.allowed || sync.draftScope !== draftScope
        || !sync.ready || !sync.writeAllowed || sync.objects.get(id) !== note || sync.pendingByObject.has(id)) return;
      await request<{ outline: PresentationOutlineState }>(presentationOutlinePath, 'PATCH',
        { action, objectId: id, observedRevision, expectedVersion, draftScope, ...(outlineParagraphs && action === 'add' && { kind: note.type }) },
        AbortSignal.any([signal, AbortSignal.timeout(8000)]), outlineHeaders);
      if (current()) {
        setOutlineRefresh(value => value + 1);
        setNotice(action === 'add' ? 'Repère ajouté au plan de présentation.' : 'Repère retiré du plan de présentation.');
      }
    });
  }

  function movePresentationOutlineStep(id: string, anchorId: string, side: 'before' | 'after') {
    const note = presentationOutlineSource(id);
    const anchor = presentationOutlineSource(anchorId);
    const draftScope = sync.draftScope;
    const expectedVersion = scopedOutline?.version;
    const observedRevision = sync.revision;
    if (!canEditOutline || !sync.presentationOutlineOrder || !note || !anchor || !draftScope || !expectedVersion
      || sync.pendingByObject.has(id) || sync.pendingByObject.has(anchorId)) return;
    void runPresentationOutlineAction(true, async (signal, current) => {
      if (!current() || !replication.current.allowed || sync.draftScope !== draftScope || !sync.ready || !sync.writeAllowed) return;
      setOutlineOrderStatus('');
      const { outline } = await request<{ outline: PresentationOutlineState }>(presentationOutlinePath, 'PATCH',
        { action: 'move', objectId: id, anchorId, side, expectedVersion, observedRevision, draftScope },
        AbortSignal.any([signal, AbortSignal.timeout(8000)]), { ...outlineHeaders, 'X-MonApp-Outline-Instructions': '1' });
      if (current()) {
        setPresentationOutline(previous => previous?.version === expectedVersion ? outline : previous);
        setOutlineRefresh(value => value + 1);
        const status = outline.version === expectedVersion ? 'Le repère est déjà à cette place.'
          : side === 'before' ? 'Repère monté dans le Plan.' : 'Repère descendu dans le Plan.';
        setOutlineOrderStatus(status);
      }
    }, error => setOutlineOrderStatus(errorText(error)));
  }

  async function saveOutlineInstruction(target: OutlineInstructionTarget, current: OutlineInstructionRecord, text: string, signal: AbortSignal) {
    const scope = outlineScope.current;
    const draftScope = sync.draftScope;
    if (!scope || !canEditOutline || !draftScope || !sync.ready || !replication.current.allowed || !checkOrganizationProof.current()
      || !presentationOutlineSource(target.id) || !scopedOutline?.instructionsSupported) {
      throw new Error('Rouvrez le Plan avant de modifier cette consigne.');
    }
    try {
      const result = await request<OutlineInstructionRecord>(`${presentationOutlinePath}/instructions`, 'PATCH',
        { objectId: target.id, generation: target.generation, text, expectedVersion: current.instruction.version,
          expectedOutlineVersion: current.outlineVersion, observedRevision: sync.revision, draftScope },
        AbortSignal.any([signal, AbortSignal.timeout(8000)]), outlineHeaders);
      signal.throwIfAborted();
      if (outlineScope.current !== scope) throw new Error('Le Plan actif a changé.');
      setOutlineRefresh(value => value + 1);
      return result;
    } catch (error) {
      if (!signal.aborted && outlineScope.current === scope && error instanceof ApiRequestError && error.status === 409) {
        setOutlineRefresh(value => value + 1);
      }
      throw error;
    }
  }

  async function readOutlineTitle(target: OutlineInstructionTarget, signal: AbortSignal): Promise<OutlineTitleProof> {
    const scope = outlineScope.current;
    const { outline } = await readPresentationOutline(signal);
    signal.throwIfAborted();
    const step = outline.steps.find(step => step.id === target.id && step.generation === target.generation);
    if (!scope || scope !== outlineScope.current || !outline.titlesSupported || !step) throw new Error('Ce repère ne figure plus dans le Plan.');
    return { title: step.title ?? null, titleVersion: step.titleVersion ?? null, outlineVersion: outline.version };
  }

  async function saveOutlineTitle(target: OutlineInstructionTarget, proof: OutlineTitleProof, text: string | null, signal: AbortSignal) {
    const scope = outlineScope.current;
    const draftScope = sync.draftScope;
    if (!scope || !canEditOutline || !draftScope || !sync.ready || !replication.current.allowed || !checkOrganizationProof.current()
      || !presentationOutlineSource(target.id) || !scopedOutline?.titlesSupported || sync.pendingByObject.has(target.id)) {
      throw new Error('Rouvrez le Plan avant de modifier ce titre.');
    }
    try {
      const { outline } = await request<{ outline: PresentationOutlineState }>(presentationOutlinePath, 'PATCH', {
        action: 'rename', objectId: target.id, generation: target.generation, text, expectedTitleVersion: proof.titleVersion,
        expectedVersion: proof.outlineVersion, observedRevision: sync.revision, draftScope,
      }, AbortSignal.any([signal, AbortSignal.timeout(8000)]), outlineHeaders);
      signal.throwIfAborted();
      if (outlineScope.current !== scope) throw new Error('Le Plan actif a changé.');
      const updated = outline.steps.find(step => step.id === target.id && step.generation === target.generation);
      if (updated) setPresentationOutline(previous => previous?.version === proof.outlineVersion ? {
        ...previous, steps: previous.steps.map(step => step.id === target.id && step.generation === target.generation
          && (step.titleVersion ?? null) === proof.titleVersion ? { ...step, title: updated.title, titleVersion: updated.titleVersion } : step),
      } : previous);
      setOutlineRefresh(value => value + 1);
    } catch (error) {
      if (!signal.aborted && outlineScope.current === scope && error instanceof ApiRequestError && error.status === 409) {
        setOutlineRefresh(value => value + 1);
      }
      throw error;
    }
  }

  function focusPresentationOutlineSource(id: string, generation: number) {
    const note = presentationOutlineSource(id);
    if (!note) return;
    if (remoteOutline && sharedPresentation) {
      if (!replication.current.allowed || !checkOrganizationProof.current() || sync.pendingByObject.has(id)) return;
      const type = note.type === 'text' ? 'shared-presentation-outline-paragraph-focus' : 'shared-presentation-outline-focus';
      if (sendSharedPresentation({ type, id: sharedPresentation.id,
        step: sharedPresentation.step, objectId: id, generation })) setDialog(null);
      else setNotice('Reconnectez le tableau pour présenter ce repère.');
      return;
    }
    void runPresentationOutlineAction(true, async (signal, current) => {
      const { outline } = await readPresentationOutline(signal);
      if (!current()) return;
      if (!outline.steps.some(step => step.id === id && step.generation === generation && (step.kind ?? 'sticky') === note.type)
        || sync.objects.get(id) !== note) {
        setPresentationOutline(outline);
        setNotice('Le repère a changé. Vérifiez le plan de présentation.');
        return;
      }
      outlineCanvasFocus.current = true;
      setDialog(null);
      setTool('select');
      onSelection([id]);
      command('selection', [id]);
    });
  }

  const focusPresentationFrame = useCallback((frame: BoardObject) => {
    window.cancelAnimationFrame(frameCamera.current);
    frameCamera.current = window.requestAnimationFrame(() => {
      setCameraCommand(current => ({ action: 'focus', bounds: { x: frame.x, y: frame.y, w: frame.w, h: frame.h }, token: (current?.token ?? 0) + 1 }));
    });
  }, []);

  const leavePresentation = useCallback(() => {
    window.cancelAnimationFrame(frameCamera.current);
    const fromCanvas = canvasMode.current;
    canvasMode.current = false;
    joinedSharedPresentation.current = null;
    appliedSharedOutlineStep.current = undefined;
    diagramPresentation.current.local = false;
    setPresenting(false);
    setSharedMode(null);
    if (!fromCanvas) {
      setTool(current => current === 'laser' ? 'select' : current);
      setPanel(previousPanel.current);
    }
    frameCamera.current = window.requestAnimationFrame(() => {
      if (fromCanvas) canvasArea.current?.querySelector<HTMLCanvasElement>('[data-testid="board-canvas"]')?.focus({ preventScroll: true });
      else { command('fit'); presentationButton.current?.focus(); }
    });
  }, [command]);

  const breakoutId = breakoutSession?.id;
  const breakoutFrame = breakoutSession?.frameId;
  const breakoutHost = breakoutSession?.canControl;
  useEffect(() => {
    if (!editorRole || !breakoutId || !breakoutFrame) {
      focusedBreakout.current = null;
      return;
    }
    const next = `${breakoutId}:${breakoutFrame}`;
    if (focusedBreakout.current === next) return;
    const frame = presentationFrames.find(item => item.id === breakoutFrame);
    if (!frame) return;
    focusedBreakout.current = next;
    if (presenting) leavePresentation();
    changeFollowing(null);
    setFocusOffer(null);
    if (navigationFrame) command('fit');
    else focusPresentationFrame(frame);
    if (!breakoutHost) setDialog(current => current === 'breakouts' ? null : current);
  }, [breakoutFrame, breakoutHost, breakoutId, changeFollowing, command, editorRole, focusPresentationFrame, leavePresentation, navigationFrame, presentationFrames, presenting]);

  function refocusBreakout(frameId: string) {
    const frame = presentationFrames.find(item => item.id === frameId);
    if (!frame) return;
    changeFollowing(null);
    setFocusOffer(null);
    setDialog(null);
    if (navigationFrame?.id === frameId) command('fit');
    else focusPresentationFrame(frame);
  }

  const activeShared = sharedMode === sharedPresentation?.id ? sharedPresentation : null;
  const canDriveShared = Boolean(activeShared?.canControl);
  useLayoutEffect(() => {
    joinedSharedPresentation.current = sharedMode;
    if (!sharedMode) appliedSharedOutlineStep.current = undefined;
  }, [sharedMode]);
  useLayoutEffect(() => {
    const cue = sharedOutlineCue;
    if (!cue || !sharedCanvas || activeShared?.id !== cue.id || activeShared.step !== cue.step || !contentReady
      || accessLost || loggingOut || renewingSession || !sync.ready || status !== 'live'
      || privateRoundActive || breakoutSession || navigationFrame) return;
    const applied = appliedSharedOutlineStep.current;
    if (applied?.id === cue.id && applied.step >= cue.step) return;
    const connection = socket.current;
    const view = viewCenter.current;
    const isCurrent = () => currentSharedOutlineCue.current === cue && joinedSharedPresentation.current === cue.id
      && socket.current === connection && connection?.readyState === WebSocket.OPEN && sync.ready && !sync.terminal
      && !replication.current.revoked && !replication.current.renewingSession && !logoutPending.current
      && !cursorChatPrivate.current && !liveBreakoutSession.current && viewCenter.current === view
      && (cue.navigationAt === undefined || localNavigationAt.current === cue.navigationAt)
      && sync.objects.get(cue.note.id) === cue.note && !sync.pendingByObject.has(cue.note.id) && checkOrganizationProof.current();
    if (!objects.includes(cue.note) || !isCurrent()) return;
    setCameraCommand(current => ({ action: 'selection', selectionIds: [cue.note.id], token: (current?.token ?? 0) + 1,
      canApply: () => {
        const applied = appliedSharedOutlineStep.current;
        if (!isCurrent() || (applied?.id === cue.id && applied.step >= cue.step)) return false;
        appliedSharedOutlineStep.current = { id: cue.id, step: cue.step };
        return true;
      } }));
  }, [accessLost, activeShared, breakoutSession, contentReady, loggingOut, logoutPending, navigationFrame, objects,
    privateRoundActive, renewingSession, sharedCanvas, sharedOutlineCue, status, sync]);
  const projectionVeiled = presenting && activeShared?.veiled === true;
  const commentProof = organizationProofDeadline.current;
  const presentationCommentSocket = socket.current;
  const commentScope = presentationCommentScope(user.id, initialBoard.id, activeShared);
  const presentationCommentFrame = activeShared && presenting && !projectionVeiled && contentReady
    && !accessLost && !loggingOut && !renewingSession && !privateRoundActive && !navigationFrame
    && status === 'live' && sync.ready && !sync.terminal && socket.current?.readyState === WebSocket.OPEN
    && (!commentProof || (commentProof.monotonic > performance.now() && commentProof.wall > Date.now()))
    ? sync.objects.get(activeShared.frameId) : undefined;
  const presentationComments = activeShared && presentationCommentFrame?.type === 'frame'
    && presentationCommentFrame.frameParentId == null && (activeShared.commentsAvailable || activeShared.commentsSupported)
    ? {
      key: activeShared.id + ':' + activeShared.step,
      available: activeShared.commentsAvailable === true,
      onAvailabilityChange: canDriveShared && activeShared.commentsSupported === true
        ? (enabled: boolean) => {
          if (!checkOrganizationProof.current()) return;
          if (!sendSharedPresentation({ type: 'shared-presentation-comments', id: activeShared.id, step: activeShared.step, enabled })) {
            setNotice('Reconnectez le tableau pour modifier les commentaires de présentation.');
          }
        } : undefined,
      render: () => <PresentationFrameComments frameId={presentationCommentFrame.id} objects={sync.objects} comments={comments}
        writer={commentScope && canComment && presentationCommentSocket ? {
          connection: presentationCommentSocket, id: activeShared.id, step: activeShared.step, frameId: presentationCommentFrame.id,
          viewEpoch: presentationCommentViewEpoch,
          priorAttempt: presentationCommentAttempt.current?.scope === commentScope ? presentationCommentAttempt.current : undefined,
          result: presentationCommentResult,
          submit: (draft, requestId) => {
            if (logoutPending.current || !livePresentationCanComment.current || livePresentationCommentScope.current !== commentScope
              || socket.current !== presentationCommentSocket
              || presentationCommentSocket.readyState !== WebSocket.OPEN || !sync.ready || sync.terminal
              || !checkOrganizationProof.current()) return;
            const previous = presentationCommentAttempt.current;
            // A retry never allocates a new ID if a receipt already consumed the original.
            if (requestId !== previous?.requestId || (previous && previous.scope !== commentScope)) return;
            const attempt = previous ?? { scope: commentScope, requestId: crypto.randomUUID(), text: draft };
            presentationCommentSocket.send(JSON.stringify({
              type: 'shared-presentation-comment-post', id: activeShared.id, step: activeShared.step,
              frameId: presentationCommentFrame.id, requestId: attempt.requestId, text: attempt.text,
            }));
            presentationCommentAttempt.current = attempt;
            return attempt;
          },
        } : undefined}/>,
    } : undefined;
  const canvasOnlyAvailable = contentReady && status === 'live' && !presenting && !presentationOpen
    && !boardCallOpen && !recordingOpen && !privateRoundActive && !navigationFrame;
  const canvasOnlyActive = canvasOnly && canvasOnlyAvailable;
  const showBoardPanel = Boolean(panel && !canvasOnlyActive && !(sharedMode && presenting && panel === 'comments'));
  const leaveCanvasOnly = useCallback(() => {
    restoreCanvasControlsFocus.current = true;
    setCanvasOnly(false);
  }, []);
  useLayoutEffect(() => {
    if (canvasOnlyActive || !restoreCanvasControlsFocus.current) return;
    restoreCanvasControlsFocus.current = false;
    canvasOnlyTrigger.current?.focus({ preventScroll: true });
  }, [canvasOnlyActive]);
  const canvasObjects = activeShared && presenting ? objects : mindMapView.objects;
  const visibleSlides = useMemo(() => {
    if (!activeShared) return slideFrames;
    const visible = new Map(presentationFrames.map(frame => [frame.id, frame]));
    return (activeShared.frameIds ?? [activeShared.frameId]).flatMap(id => {
      const frame = visible.get(id);
      return frame ? [frame] : [];
    });
  }, [activeShared, presentationFrames, slideFrames]);

  useEffect(() => {
    if (sharedMode && !activeShared) { leavePresentation(); return; }
    if (sharedPresentation?.canControl && (sharingIntent.current || handoffIntent.current)) {
      sharingIntent.current = false;
      handoffIntent.current = false;
      if (presentationOpen) setSharedMode(sharedPresentation.id);
      else enterPresentation(sharedPresentation.id, sharedPresentation.canvas);
    }
  }, [activeShared, enterPresentation, leavePresentation, presentationOpen, sharedMode, sharedPresentation]);

  useLayoutEffect(() => {
    if (!activeShared || sharedCanvas === canvasMode.current) return;
    canvasMode.current = sharedCanvas;
    if (sharedCanvas) setPanel(previousPanel.current);
    else {
      previousPanel.current = panel;
      setPanel(null);
      setSelectedIds([]);
      handlePresence(null);
    }
  }, [activeShared, handlePresence, panel, sharedCanvas]);

  useEffect(() => {
    if (!presentationOffer) return;
    const timeout = window.setTimeout(() => {
      if (diagramPresentation.current.offerId === presentationOffer.id) diagramPresentation.current.offerId = null;
      setPresentationOffer(current => current?.id === presentationOffer.id ? null : current);
    }, Math.max(0, Math.min(30_000, presentationOffer.expiresInMs)));
    return () => window.clearTimeout(timeout);
  }, [presentationOffer]);

  useEffect(() => {
    if (!canDriveShared) {
      handoffCommand.current = null;
      setHandoffPendingSession(null);
      setDialog(current => current === 'presentation-handoff' ? null : current);
    }
  }, [canDriveShared]);

  function answerPresentationOffer(accept: boolean) {
    if (!presentationOffer) return;
    const sent = sendSharedPresentation({ type: accept ? 'shared-presentation-accept' : 'shared-presentation-decline',
      id: presentationOffer.sessionId, offerId: presentationOffer.id });
    handoffIntent.current = sent && accept;
    if (sent) {
      diagramPresentation.current.offerId = null;
      setPresentationOffer(null);
    } else setNotice('Reconnectez le tableau pour répondre à la proposition.');
  }

  function closePresentation() {
    if (activeShared && canDriveShared) sendSharedPresentation({ type: 'shared-presentation-stop', id: activeShared.id });
    leavePresentation();
  }

  function switchPresentationMode(mode: 'frames' | 'canvas') {
    if (mode === 'canvas' && projectionVeiled) return;
    if (activeShared && canDriveShared) sendSharedPresentation({ type: 'shared-presentation-mode', id: activeShared.id, step: activeShared.step, mode });
  }

  function setSharedProjectionVeil(veiled: boolean) {
    if (!presenting || !activeShared?.canControl || activeShared.veilSupported !== true) return;
    if (!sendSharedPresentation({ type: 'shared-presentation-veil', id: activeShared.id, step: activeShared.step, veiled })) {
      setNotice('Reconnectez le tableau pour modifier le voile de projection.');
    }
  }

  function openPresentationHandOff(origin: HTMLButtonElement) {
    handoffOrigin.current = origin;
    setHandoffTarget('');
    setDialog('presentation-handoff');
  }

  useEffect(() => () => window.cancelAnimationFrame(frameCamera.current), []);

  const noteClusterPath = `/boards/${encodeURIComponent(board.id)}`;
  const gridAreaAvailable = Boolean(sync.gridAreas && canEdit && status === 'live' && !presenting && !presentationOffer
    && !sharedPresentation && !privateRoundActive && !navigationFrame);
  const gridAreaScope = useCallback(() => {
    const { local, shared, offerId } = diagramPresentation.current;
    return gridAreaAvailable && sync.ready && sync.writeAllowed && !sync.terminal && socket.current?.readyState === WebSocket.OPEN
      && !cursorChatPrivate.current && !breakoutNavigation.current && !local && !shared && !offerId
      && checkOrganizationProof.current() ? sync.draftScope : undefined;
  }, [gridAreaAvailable, sync]);

  const writeGridArea = useCallback(async (plan: GridAreaPlan, draftScope: string, id: string, canRetry?: () => boolean) => {
    const noteAppearance = plan.notes.flatMap(note => {
      const object = note.create ?? (note.remove ? sync.objects.get(note.id) : undefined);
      return object ? [object] : [];
    });
    const roundNoteChange = noteAppearance.some(note => note.shape === 'ellipse');
    const styledNoteChange = noteAppearance.some(needsGridNoteAppearance);
    const supportsAppearance = () => (!roundNoteChange || sync.gridAreaRoundNotes) && (!styledNoteChange || sync.gridAreaNoteAppearance);
    if (!supportsAppearance()) throw new Error(gridNoteAppearanceUnavailable);
    const pending = { draftScope, changes: gridAreaVisual(plan, sync.objects) };
    gridAreaWriting.current = true;
    setGridAreaBusy(true);
    setGridAreaPreview(pending);
    try {
      for (let retry = true; ; retry = false) {
        try {
          const { receipt } = await request<{ receipt: GridAreaReceipt }>(noteClusterPath + '/grid-areas', 'POST',
            { ...plan, id, draftScope }, AbortSignal.timeout(7500), { 'X-MonApp-Account': user.id });
          setGridAreaPreview(previous => previous === pending ? { ...pending, revision: receipt.lastRevision } : previous);
          return receipt;
        } catch (error) {
          if (!retry || gridAreaScope() !== draftScope || canRetry?.() === false
            || !supportsAppearance() || (error instanceof ApiRequestError && error.status < 500)) throw error;
        }
      }
    } catch (error) {
      setGridAreaPreview(previous => previous === pending ? undefined : previous);
      throw error;
    } finally {
      gridAreaWriting.current = false;
      setGridAreaBusy(false);
    }
  }, [gridAreaScope, noteClusterPath, sync, user.id]);

  const recordGridAreaHistory = useCallback((receipt: GridAreaReceipt, draftScope: string, order: number) => {
    const entry: HistoryEntry = { undo: [], redo: [], atomic: true, order, afterRevision: receipt.lastRevision,
      gridArea: { draftScope, plan: receipt.inverse, noteChange: receipt.noteChange } };
    setUndoHistory(history => [...history, entry].sort((a, b) => a.order - b.order).slice(-50));
    setRedoHistory([]);
  }, []);

  const editGridArea = useCallback((edit: GridAreaEdit) => {
    const draftScope = gridAreaScope();
    if (!draftScope || gridAreaWriting.current || (edit.kind === 'create-note' && !sync.gridAreaNoteCreation)) {
      setNotice('Attendez que la zone soit prête pour reprendre cette action.');
      return false;
    }
    try {
      const plan = gridAreaPlan(sync.objects, sync.revision, edit);
      if (!plan) return false;
      if (plan.areas.some(({ id }) => sync.pendingByObject.has(id)) || plan.notes.some(({ id }) => sync.pendingByObject.has(id))) {
        setNotice('Attendez la confirmation des objets avant de les ranger.');
        return false;
      }
      const order = ++sync.historyOrder;
      const selection = selectionContext.current;
      void writeGridArea(plan, draftScope, crypto.randomUUID()).then(receipt => {
        if (sync.draftScope !== draftScope || !sync.writeAllowed || sync.terminal) return;
        recordGridAreaHistory(receipt, draftScope, order);
        if (edit.kind === 'create') setCreatedGridArea({ id: edit.id, revision: receipt.lastRevision });
        if (edit.kind === 'create-note' && receipt.noteChange?.kind === 'create' && receipt.noteChange.id === edit.note.id) {
          setCreatedGridNote({ id: edit.note.id, areaId: edit.source.id, revision: receipt.lastRevision, draftScope, selection });
        }
      }, error => setNotice(errorText(error)));
      return true;
    } catch (error) {
      setNotice(errorText(error));
      return false;
    }
  }, [gridAreaScope, recordGridAreaHistory, sync, writeGridArea]);

  const changeGridAreaHistory = useCallback(async (entry: HistoryEntry, direction: 'undo' | 'redo') => {
    const draftScope = gridAreaScope();
    if (!entry.gridArea || !draftScope || entry.gridArea.draftScope !== draftScope || gridAreaWriting.current
      || (entry.gridArea.noteChange && !sync.gridAreaNoteCreation)) {
      setNotice('Revenez à la zone en grille pour modifier son historique.');
      return;
    }
    const previous = gridHistoryRetry.current;
    const id = previous?.entry === entry && previous.direction === direction ? previous.id : crypto.randomUUID();
    gridHistoryRetry.current = { entry, direction, id };
    const order = direction === 'redo' ? ++sync.historyOrder : sync.historyOrder;
    try {
      const receipt = await writeGridArea(entry.gridArea.plan, draftScope, id);
      gridHistoryRetry.current = undefined;
      if (sync.draftScope !== draftScope || !sync.writeAllowed || sync.terminal) return;
      const removed = entry.gridArea.noteChange;
      const created = receipt.noteChange;
      const confirmed = { ...entry, order, afterRevision: receipt.lastRevision,
        gridArea: { draftScope, plan: receipt.inverse, noteChange: receipt.noteChange } };
      if (direction === 'undo') {
        setUndoHistory(history => history.filter(candidate => candidate !== entry));
        if (order === sync.historyOrder) setRedoHistory(history => [...history, confirmed]);
      } else {
        setRedoHistory(history => {
          const remaining = history.filter(candidate => candidate !== entry);
          if (removed?.kind !== 'delete' || created?.kind !== 'create' || removed.id !== created.id) return remaining;
          const wasOriginalNote = (observed: number) => observed >= removed.createdRevision && observed < (entry.afterRevision ?? 0);
          // Retarget only this local note's actions, leaving the other objects' observations intact.
          return remaining.map(candidate => {
            const text = candidate.richText;
            if (text?.objectId === created.id && text.draftScope === draftScope && wasOriginalNote(text.observedRevision)) {
              return { ...candidate, richText: { ...text, observedRevision: created.createdRevision } };
            }
            const grid = candidate.gridArea;
            if (!grid || grid.draftScope !== draftScope) return candidate;
            const notes = grid.plan.notes.map(note => {
              if (note.id !== created.id || !note.expected || note.remove) return note;
              const matchesOriginal = note.expectedCreatedRevision === undefined
                ? wasOriginalNote(grid.plan.observedRevision) : note.expectedCreatedRevision === removed.createdRevision;
              return matchesOriginal ? { ...note, expectedCreatedRevision: created.createdRevision } : note;
            });
            return { ...candidate, gridArea: { ...grid, plan: { ...grid.plan, notes } } };
          });
        });
        setUndoHistory(history => [...history, confirmed].sort((a, b) => a.order - b.order).slice(-50));
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status < 500) gridHistoryRetry.current = undefined;
      const details = error instanceof ApiRequestError ? error.details : undefined;
      if (details && typeof details === 'object' && 'code' in details && details.code === 'grid_area_changed') {
        const from = direction === 'undo' ? setUndoHistory : setRedoHistory;
        from(history => history.filter(candidate => candidate !== entry));
      }
      setNotice(errorText(error));
    }
  }, [gridAreaScope, sync, writeGridArea]);

  useEffect(() => {
    if (!createdGridArea || revision < createdGridArea.revision) return;
    setCreatedGridArea(undefined);
    selectAndCenter(createdGridArea.id);
  }, [createdGridArea, revision, selectAndCenter]);

  useEffect(() => {
    if (!createdGridNote) return;
    const { id, areaId, revision: committedRevision, draftScope, selection } = createdGridNote;
    if (gridAreaScope() === draftScope && revision < committedRevision) return;
    setCreatedGridNote(undefined);
    if (gridAreaScope() !== draftScope || selectionContext.current !== selection || dialog) return;
    const surface = canvasArea.current?.querySelector('canvas[tabindex="0"]');
    if (!surface || surface.ownerDocument.activeElement !== surface) return;
    const note = sync.objects.get(id);
    if (note?.type !== 'sticky' || note.frameParentId !== areaId || note.locked || note.text !== '' || sync.richTextFormats.has(id)) return;
    if (selection.tool === 'sticky') setTool('select');
    onSelection([id]);
    setNodeToEdit(id);
  }, [createdGridNote, dialog, gridAreaScope, onSelection, revision, sync]);

  useEffect(() => {
    if (gridAreaPreview?.revision !== undefined && revision >= gridAreaPreview.revision) setGridAreaPreview(undefined);
  }, [gridAreaPreview, revision]);

  const writeNoteCluster = useCallback(async (endpoint: NoteClusterEndpoint, path: '' | '/history', payload: Record<string, unknown>, scope: string) => {
    if (noteClusterWriting.current) throw new Error('Attendez la confirmation du regroupement en cours.');
    noteClusterWriting.current = true;
    setNoteClusterBusy(true);
    try {
      for (let retry = true; ; retry = false) {
        try {
          const { receipt } = await request<{ receipt: NoteClusterReceipt }>(`${noteClusterPath}/${endpoint}${path}`, 'POST',
            { ...payload, draftScope: scope }, AbortSignal.timeout(7500), { 'X-MonApp-Account': user.id });
          return receipt;
        } catch (error) {
          if (!retry || sync.draftScope !== scope || (error instanceof ApiRequestError && error.status < 500)) throw error;
        }
      }
    } finally {
      noteClusterWriting.current = false;
      setNoteClusterBusy(false);
    }
  }, [noteClusterPath, sync, user.id]);

  const connectorStepContext = useCallback(() => {
    return canEdit && status === 'live' && sync.connectorStepActions && sync.ready && sync.writeAllowed && !sync.terminal
      && socket.current?.readyState === WebSocket.OPEN && !presenting && !sharedMode && !navigationFrame
      && !cursorChatPrivate.current && !breakoutNavigation.current && replication.current.allowed
      && !logoutPending.current && checkOrganizationProof.current();
  }, [canEdit, status, sync, presenting, sharedMode, navigationFrame]);

  const writeConnectorStep = useCallback(async (attempt: ConnectorStepAttempt) => {
    const { input } = attempt;
    if (!connectorStepContext() || connectorStepWriting.current || noteClusterWriting.current
      || sync.pendingBatches.size || sync.pendingCompletions.size || sync.draftScope !== input.draftScope) {
      setNotice('Attendez la synchronisation du tableau avant de modifier cette liaison.');
      return;
    }
    const waiting = connectorStepRetry.current;
    if (waiting && waiting !== attempt) {
      setNotice('Confirmez d’abord la dernière commande de connecteur.');
      return;
    }
    const propertyFocusFrom = document.activeElement;
    const epoch = replication.current.epoch;
    const flight = new AbortController();
    connectorStepRetry.current = attempt;
    connectorStepWriting.current = flight;
    setConnectorStepBusy(true);
    const current = () => connectorStepRetry.current === attempt && sync.draftScope === input.draftScope && !sync.terminal;
    try {
      for (let retry = true; ; retry = false) {
        try {
          const signal = AbortSignal.any([flight.signal, AbortSignal.timeout(7500)]);
          const { receipt } = await request<{ receipt: ConnectorStepReceipt }>(noteClusterPath + '/connector-steps', 'POST',
            input, signal, { 'X-MonApp-Account': user.id });
          if (!current()) return;
          if (replication.current.epoch !== epoch) {
            setNotice('Confirmez la commande de connecteur après la reconnexion.');
            return;
          }
          connectorStepRetry.current = undefined;
          attempt.accept(receipt, propertyFocusFrom);
          return;
        } catch (error) {
          if (!current()) return;
          if (replication.current.epoch !== epoch) {
            setNotice('Confirmez la commande de connecteur après la reconnexion.');
            return;
          }
          if (error instanceof ApiRequestError && error.status < 500) {
            const code = error.details && typeof error.details === 'object' && 'code' in error.details
              ? error.details.code : undefined;
            if (code !== 'connector_step_private_workshop') connectorStepRetry.current = undefined;
            if (error.status === 409 && attempt.conflict && code !== 'object_locked' && code !== 'connector_step_private_workshop') {
              attempt.conflict(error.message);
            } else setNotice(errorText(error));
            return;
          }
          if (!retry) {
            setNotice(errorText(error));
            return;
          }
        }
      }
    } finally {
      if (connectorStepWriting.current === flight) {
        connectorStepWriting.current = null;
        setConnectorStepBusy(false);
      }
    }
  }, [connectorStepContext, noteClusterPath, sync, user.id]);

  const changeConnectorStepHistory = useCallback((entry: HistoryEntry, direction: 'undo' | 'redo') => {
    const history = entry.connectorStep;
    if (!history || connectorStepWriting.current) return;
    if ((entry.afterRevision ?? 0) > sync.revision) {
      setNotice('Attendez la confirmation de cette liaison.');
      return;
    }
    const pending = connectorStepRetry.current;
    if (pending?.input.action === direction && pending.input.previousRequestId === history.requestId) {
      void writeConnectorStep(pending);
      return;
    }
    const order = direction === 'redo' ? ++sync.historyOrder : sync.historyOrder;
    setNoteClusterConflict(undefined);
    void writeConnectorStep({
      input: { action: direction, previousRequestId: history.requestId, requestId: crypto.randomUUID(), draftScope: history.draftScope },
      accept(receipt, propertyFocusFrom) {
        const confirmed = { ...entry, order, afterRevision: receipt.lastRevision,
          connectorStep: { ...history, requestId: receipt.requestId } };
        if (direction === 'undo') {
          setUndoHistory(entries => entries.filter(candidate => candidate !== entry));
          if (sync.historyOrder === order) setRedoHistory(entries => [...entries, confirmed]);
        } else {
          setRedoHistory(entries => entries.filter(candidate => candidate !== entry));
          setUndoHistory(entries => [...entries, confirmed].sort((a, b) => a.order - b.order).slice(-50));
          setPlacedConnectorStep({ ...receipt, scope: history.draftScope, propertyFocusFrom });
        }
        setNotice(direction === 'undo' ? 'Liaison initiale restaurée.' : 'Étape rétablie.');
      },
      conflict: message => setNoteClusterConflict({ entry, direction, message }),
    });
  }, [sync, writeConnectorStep]);

  const changeNoteClusterHistory = useCallback(async (entry: HistoryEntry, direction: NoteClusterDirection) => {
    const group = entry.noteCluster;
    if (!group || group.draftScope !== sync.draftScope || !sync.writeAllowed || status !== 'live' || presenting || navigationFrame) {
      setNotice('Reconnectez-vous au tableau en édition pour modifier ce regroupement.');
      return;
    }
    if (noteClusterWriting.current) return;
    setNoteClusterConflict(undefined);
    const order = direction === 'redo' ? ++sync.historyOrder : sync.historyOrder;
    const previousRequestId = group.requestId;
    const previousAttempt = noteClusterRetry.current;
    const requestId = previousAttempt?.previousRequestId === previousRequestId && previousAttempt.direction === direction && previousAttempt.endpoint === group.endpoint
      ? previousAttempt.requestId : crypto.randomUUID();
    noteClusterRetry.current = { previousRequestId, direction, requestId, endpoint: group.endpoint };
    try {
      const receipt = await writeNoteCluster(group.endpoint, '/history', { previousRequestId, requestId, direction }, group.draftScope);
      noteClusterRetry.current = undefined;
      if (sync.draftScope !== group.draftScope || sync.terminal) return;
      const confirmed = { ...entry, order, afterRevision: receipt.lastRevision,
        noteCluster: { ...group, requestId: receipt.requestId } };
      if (direction === 'undo') {
        setUndoHistory(history => history.filter(candidate => candidate !== entry));
        if (sync.historyOrder === order) setRedoHistory(history => [...history, confirmed]);
      } else {
        setRedoHistory(history => history.filter(candidate => candidate !== entry));
        setUndoHistory(history => [...history, confirmed].sort((a, b) => a.order - b.order).slice(-50));
        setPlacedNoteCluster(receipt);
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status < 500) noteClusterRetry.current = undefined;
      if (error instanceof ApiRequestError && error.status === 409) {
        setNoteClusterConflict({ entry, direction, message: error.message });
      } else setNotice(errorText(error));
    }
  }, [navigationFrame, presenting, status, sync, writeNoteCluster]);

  useEffect(() => {
    if (noteClusterConflict && !(noteClusterConflict.direction === 'undo' ? undoHistory : redoHistory).includes(noteClusterConflict.entry)) {
      setNoteClusterConflict(undefined);
    }
  }, [noteClusterConflict, redoHistory, undoHistory]);

  function skipNoteClusterHistory() {
    if (!noteClusterConflict) return;
    const { entry, direction } = noteClusterConflict;
    const setHistory = direction === 'undo' ? setUndoHistory : setRedoHistory;
    setHistory(history => history.filter(candidate => candidate !== entry));
    setNoteClusterConflict(undefined);
  }

  const richTextScope = !accessLost && !loggingOut && !replication.current.revoked && editorRole && !presenting && !sharedCanvas
    && !privateRoundActive && !navigationFrame ? richTextScopeKey(sync) : undefined;
  const richTextLinkedCopies = useRef(linkedCopyIds);
  useLayoutEffect(() => { richTextLinkedCopies.current = linkedCopyIds; }, [linkedCopyIds]);
  useLayoutEffect(() => {
    if (richTextView.current.scope === richTextScope) return;
    richTextView.current = { scope: richTextScope, epoch: richTextView.current.epoch + 1 };
    resetRichTextDraft();
  }, [richTextScope, resetRichTextDraft]);

  const writeRichCell = useCallback((scope: string, op: BoardRichCellOperation, signal?: AbortSignal): Promise<RichCellResult> => {
    const { objectId } = op;
    const connection = socket.current;
    const object = sync.objects.get(objectId);
    const draftScope = sync.draftScope;
    const role = replication.current.role;
    if (signal?.aborted || richTextView.current.scope !== scope || richTextScopeKey(sync) !== scope || !draftScope
      || sync.terminal || (role !== 'owner' && role !== 'editor') || replication.current.revoked || logoutPending.current
      || richTextLinkedCopies.current.has(objectId) || object?.type !== 'table' || !checkOrganizationProof.current()) return Promise.resolve('conflict');
    if (!supportsRichCellFormat(op, sync.richTextCellLists, sync.richTextCellLinks)) return Promise.resolve('conflict');
    if (object.locked || cursorChatPrivate.current || breakoutNavigation.current || activeDiagram.current) return Promise.resolve('blocked');
    if (!sync.ready || !sync.writeAllowed || !sync.richTextCells || replication.current.renewingSession
      || sync.richCellWrite || sync.richTextWrite || sync.pendingByObject.has(objectId)
      || connection?.readyState !== WebSocket.OPEN) return Promise.resolve('retry');

    return new Promise(resolve => {
      const onAbort = () => finishRichCellWrite(sync, 'conflict');
      const timer = window.setTimeout(() => finishRichCellWrite(sync, 'retry'), 8000);
      setRichCellWriting(true);
      sync.richCellWrite = { op, timer, finish: result => {
        signal?.removeEventListener('abort', onAbort);
        setRichCellWriting(false);
        resolve(result);
      } };
      signal?.addEventListener('abort', onAbort, { once: true });
      try { connection.send(JSON.stringify({ type: 'op-rich-cell', draftScope, op })); }
      catch { finishRichCellWrite(sync, 'retry'); }
    });
  }, [logoutPending, sync]);

  async function saveRichCell(objectId: string, scope: string, command: TableRichCellCommand,
    signal: AbortSignal): ReturnType<NonNullable<TableEditorRichCells['save']>> {
    const draftScope = sync.draftScope;
    const watch = tableFieldWatch.current;
    if (!draftScope) return 'conflict';
    if (watch?.objectId !== objectId || !watch.fields) return 'retry';
    const order = ++sync.historyOrder;
    const op = { ...command, objectId };
    const saved = await writeRichCell(scope, op, signal);
    if (signal.aborted || richTextView.current.scope !== scope || richTextScopeKey(sync) !== scope) return 'conflict';
    if (typeof saved === 'string') return saved;
    setRedoHistory([]);
    setUndoHistory(entries => {
      const previous = entries.find(candidate => candidate.richCell && candidate.afterRevision === saved.previousRevision);
      const entry: HistoryEntry = { order, afterRevision: saved.revision, undo: [], redo: [], atomic: false,
        richCell: { draftScope, op, originalRevision: saved.revision, previousRevision: previous?.richCell?.originalRevision } };
      return [...entries, entry].sort((a, b) => a.order - b.order).slice(-50);
    });
    return 'confirmed';
  }

  const writeRichText = useCallback((
    scope: string, viewEpoch: number, objectId: string, observedRevision: number, before: RichTextValue, after: RichTextValue,
    intent: RichTextIntent, verifyUnchanged = false,
  ) => {
    const connection = socket.current;
    const object = sync.objects.get(objectId);
    const currentScope = sync.draftScope;
    const role = replication.current.role;
    if (richTextView.current.epoch !== viewEpoch || richTextView.current.scope !== scope || richTextScopeKey(sync) !== scope
      || !currentScope || !sync.ready || !sync.writeAllowed || sync.terminal || sync.richTextWrite || sync.richCellWrite
      || (role !== 'owner' && role !== 'editor') || replication.current.revoked || replication.current.renewingSession
      || logoutPending.current || cursorChatPrivate.current || breakoutNavigation.current || activeDiagram.current
      || connection?.readyState !== WebSocket.OPEN || !checkOrganizationProof.current()
      || richTextLinkedCopies.current.has(objectId) || sync.pendingByObject.has(objectId)) return Promise.resolve(undefined);
    if (!object) return Promise.resolve<RichTextConflict>('object_not_found');
    if (!richTextLabel(object)) return Promise.resolve<RichTextConflict>('object_replaced');
    if (object.locked || !sync.richTextTypes.includes(object.type)
      || (!sync.richTextLists && (before.format?.label.list || after.format?.label.list))
      || (!sync.richTextLinks && (hasRichTextLink(before.format) || hasRichTextLink(after.format)))) return Promise.resolve(undefined);
    const confirmedFormat = sync.richTextFormats.get(objectId) ?? null;
    const previous = sync.richTextAttempt;
    const retry = previous?.scope === scope && previous.op.objectId === objectId && previous.op.observedRevision === observedRevision
      && previous.intent === intent && sameRichTextValue(previous.before, before) && sameRichTextValue(previous.after, after);
    if (!retry) {
      if (!sameRichTextValue({ text: object.text ?? null, format: confirmedFormat }, before)) {
        return Promise.resolve<RichTextConflict>('rich_text_changed');
      }
      if (!verifyUnchanged && sameRichTextValue(before, after)) {
        return Promise.resolve({ ...before, revision: sync.revision, order: sync.historyOrder });
      }
      if (after.text === null && before.text !== null) return Promise.resolve(undefined);
    }
    const attempt: RichTextAttempt = retry ? previous : {
      scope, before, after, intent, order: intent === 'undo' ? sync.historyOrder : ++sync.historyOrder,
      op: { id: crypto.randomUUID(), kind: 'update', objectId, observedRevision, expectedText: before.text,
        expectedTextFormat: confirmedFormat, patch: after.text === before.text ? {} : { text: after.text ?? '' }, textFormat: after.format },
    };
    return new Promise<(RichTextReceipt & { order: number }) | RichTextConflict | undefined>(resolve => {
      const timer = window.setTimeout(() => {
        finishRichTextWrite(sync, undefined, { retainAttempt: true });
        setNotice('L’enregistrement du texte n’a pas pu être confirmé. Vérifiez le tableau avant de réessayer.');
      }, 8000);
      setRichTextWriting(true);
      sync.richTextAttempt = attempt;
      sync.richTextWrite = { attempt, timer, finish: result => {
        setRichTextWriting(false);
        resolve(typeof result === 'object' ? { ...result, order: attempt.order } : result);
      } };
      try { connection.send(JSON.stringify({ type: 'op-rich-text', draftScope: currentScope, op: attempt.op })); }
      catch { finishRichTextWrite(sync, undefined, { retainAttempt: retry }); }
    });
  }, [logoutPending, sync]);

  const beginRichText = useCallback((draftObjectId: string): NonNullable<CanvasProps['submitRichText']> => {
    const view = richTextView.current;
    const observed = scene.observedRevision ?? initialSnapshot.revision;
    const pendingCreation = Array.from(sync.pendingByObject.get(draftObjectId)?.values() ?? [])
      .find(operation => operation.kind === 'create');
    return async (objectId, expectedText, expectedFormat, text, format, waitForCreation) => {
      const draftScope = sync.draftScope;
      if (!view.scope || !draftScope || objectId !== draftObjectId || waitForCreation?.aborted) return false;
      if (waitForCreation && pendingCreation && sync.pending.has(pendingCreation.id)) {
        if (!await waitForStickyCreation(sync, pendingCreation.id, waitForCreation)
          || waitForCreation.aborted || sync.draftScope !== draftScope || richTextView.current !== view) return false;
      }
      const creation = sync.richTextLocalCreations.get(objectId);
      const observedRevision = pendingCreation ? (creation?.operationId === pendingCreation.id ? creation.revision : undefined) : observed;
      if (observedRevision === undefined) return false;
      const before = { text: expectedText, format: expectedFormat };
      const after = { text: text === (expectedText ?? '') ? expectedText : text, format };
      const saved = await writeRichText(view.scope, view.epoch, objectId, observedRevision, before, after, 'draft', Boolean(waitForCreation));
      if (!saved || richTextView.current !== view || richTextScopeKey(sync) !== view.scope) return false;
      if (typeof saved === 'string') {
        setNotice(`${richTextConflictNotice[saved]} Relisez la version actuelle.`);
        return waitForCreation ? 'conflict' : false;
      }
      if (before.text === saved.text && sameRichTextFormat(before.format, saved.format)) return true;
      setRedoHistory([]);
      const initialShapeLabel = before.text === null && saved.text !== null && richTextShapeLabel(sync.objects.get(objectId));
      if (before.text !== null || saved.text === null || initialShapeLabel) {
        const entry: HistoryEntry = { order: saved.order, afterRevision: saved.revision, undo: [], redo: [], atomic: false,
          richText: { objectId, observedRevision, draftScope, before: initialShapeLabel ? { ...before, text: '' } : before,
            after: { text: saved.text, format: saved.format } } };
        setUndoHistory(history => [...history, entry].sort((a, b) => a.order - b.order).slice(-50));
      }
      return true;
    };
  }, [initialSnapshot.revision, scene.observedRevision, sync, writeRichText]);

  const submitRichText = useCallback<NonNullable<CanvasProps['submitRichText']>>((objectId, ...args) =>
    beginRichText(objectId)(objectId, ...args), [beginRichText]);

  const changeRichTextHistory = useCallback(async (entry: HistoryEntry, direction: 'undo' | 'redo') => {
    if (!entry.richText) return;
    const { draftScope, objectId, observedRevision, before, after } = entry.richText;
    const view = richTextView.current;
    const scope = view.scope;
    if (!scope || sync.draftScope !== draftScope || sync.revision < observedRevision) return;
    const order = sync.historyOrder;
    const saved = await writeRichText(scope, view.epoch, objectId, observedRevision,
      direction === 'undo' ? after : before, direction === 'undo' ? before : after, direction);
    if (!saved || richTextView.current !== view || richTextScopeKey(sync) !== scope) return;
    if (typeof saved === 'string') {
      const setHistory = direction === 'undo' ? setUndoHistory : setRedoHistory;
      setHistory(history => history.filter(candidate => candidate !== entry));
      setNotice(`${richTextConflictNotice[saved]} Cette modification ne peut plus être ${direction === 'undo' ? 'annulée' : 'rétablie'}.`);
      return;
    }
    if (direction === 'undo') {
      setUndoHistory(history => history.filter(candidate => candidate !== entry));
      if (sync.historyOrder === order) setRedoHistory(history => [...history, entry]);
    } else {
      setRedoHistory(history => history.filter(candidate => candidate !== entry));
      const redone = { ...entry, order: saved.order, afterRevision: saved.revision };
      setUndoHistory(history => [...history, redone].sort((a, b) => a.order - b.order).slice(-50));
    }
  }, [sync, writeRichText]);

  const changeRichCellHistory = useCallback(async (entry: HistoryEntry, direction: 'undo' | 'redo') => {
    const history = entry.richCell;
    const observedRevision = entry.afterRevision;
    const view = richTextView.current;
    if (!history || observedRevision === undefined || !view.scope || sync.draftScope !== history.draftScope) return;
    const undo = direction === 'undo';
    const currentAttempt = richCellHistoryRetry.current;
    const id = currentAttempt?.entry === entry && currentAttempt.direction === direction ? currentAttempt.id : crypto.randomUUID();
    const { expectedText, expectedTextFormat, text, textFormat } = history.op;
    const op = { ...history.op, id, observedRevision, ...(undo && {
      expectedText: text, expectedTextFormat: textFormat, text: expectedText, textFormat: expectedTextFormat,
    }) };
    const order = undo ? sync.historyOrder : ++sync.historyOrder;
    const attempt = { entry, direction, id };
    richCellHistoryRetry.current = attempt;
    const saved = await writeRichCell(view.scope, op);
    if (richTextView.current !== view || richCellHistoryRetry.current !== attempt || richTextScopeKey(sync) !== view.scope) return;
    if (saved === 'retry') {
      setNotice('Attendez la synchronisation de la cellule, puis réessayez.');
      return;
    }
    richCellHistoryRetry.current = null;
    if (saved === 'blocked') {
      setNotice('L’historique de la cellule sera disponible quand la grille pourra être modifiée.');
      return;
    }
    const from = undo ? setUndoHistory : setRedoHistory;
    if (saved === 'conflict') {
      from(entries => entries.filter(candidate => candidate !== entry));
      setNotice('La cellule a changé. La dernière version confirmée reste en place.');
      return;
    }
    from(entries => entries.filter(candidate => candidate !== entry).map(candidate => {
      const adjacent = candidate.richCell && (undo ? candidate.richCell.originalRevision === history.previousRevision
        : candidate.richCell.previousRevision === history.originalRevision);
      return adjacent ? { ...candidate, afterRevision: saved.revision } : candidate;
    }));
    const reversed = { ...entry, order, afterRevision: saved.revision };
    if (undo) {
      if (sync.historyOrder === order) setRedoHistory(entries => [...entries, reversed]);
    } else {
      setUndoHistory(entries => [...entries, reversed].sort((a, b) => a.order - b.order).slice(-50));
    }
  }, [sync, writeRichCell]);

  const changeRichSelectionHistory = useCallback((entry: HistoryEntry, direction: 'undo' | 'redo') => {
    const selection = entry.richSelection;
    const observedRevision = entry.afterRevision;
    if (!selection || observedRevision === undefined || sync.draftScope !== selection.scope || sync.revision < observedRevision) {
      setNotice('Rouvrez le tableau dans le même contexte pour reprendre cette commande.');
      return;
    }
    if (selection.cutGrid && !sync.gridAreaCutBatches) { setNotice(gridCutUnavailable); return; }
    if (selection.cutSketch && !sync.stickySketchClipboard) { setNotice(sketchCutUnavailable); return; }
    if (selection.localRecovery && !sync.richDeleteBatches) {
      setNotice('Rouvrez le tableau sur un serveur compatible pour restaurer les objets avec leur mise en forme.');
      return;
    }
    const creating = direction === 'undo' ? selection.kind === 'delete' : selection.kind === 'create';
    const gridSelection = selection.scene.gridAreas?.length;
    try {
      let scene = selection.scene;
      if (creating && direction === 'redo' && !gridSelection) {
        scene = copyClipboardScene(scene, clipboardSelectionCenter(scene.objects),
          { restoreExternalFrameParents: true, shapeLabels: supportsShapeLabels(sync) });
      }
      const deletionOrder = richSelectionDeletionOrder(scene.objects, selection.cutGrid || selection.cutSketch || selection.localRecovery);
      const operations = creating ? scene.objects.map(object => newOperation({ kind: 'create', object }))
        : richSelectionDeleteOperations(deletionOrder, gridSelection ? entry : undefined);
      const expectedDeletions = creating && (gridSelection || selection.kind === 'delete') ? deletionOrder
        .map(({ id }, index) => ({ objectId: id, revision: observedRevision - scene.objects.length + index + 1 })) : undefined;
      const mode = { localRecovery: selection.localRecovery, cutSketch: selection.cutSketch };
      const richSelection: RichSelectionBatch = creating ? { kind: 'create', scene, expectedDeletions, ...mode }
        : { kind: 'delete', scene, observedRevision, ...mode, ...(selection.cutGrid ? { cutGrid: true }
          : selection.kind === 'delete' ? { requireRecovery: true } : {}) };
      const order = direction === 'redo' ? ++sync.historyOrder : sync.historyOrder;
      const from = direction === 'redo' ? setRedoHistory : setUndoHistory;
      const to = direction === 'redo' ? setUndoHistory : setRedoHistory;
      enqueueOperations(operations, false, {
        richSelection,
        accept: afterRevision => {
          from(history => history.filter(candidate => candidate !== entry));
          if (direction === 'redo' || sync.historyOrder === order) {
            const confirmed = { ...entry, order, afterRevision, richSelection: { ...selection, scene } };
            const nextEntry = gridSelection && creating ? historyForCreationBatch(confirmed, operations, afterRevision) : confirmed;
            to(history => [...history, nextEntry].sort((a, b) => a.order - b.order).slice(-50));
          }
        },
        reject: (_message, code) => {
          if (code && (staleRichSelectionCodes.has(code) || selection.cutGrid && code === 'grid_cut_recovery_expired')) {
            from(history => history.filter(candidate => candidate !== entry));
          }
        },
      });
    } catch (error) { setNotice(errorText(error)); }
  }, [enqueueOperations, sync]);

  type WorkshopCopyAttempt = {
    input: WorkshopShapeCopyInput | WorkshopShapeBatchInput; sourceIds: string[]; order: number;
    redo?: HistoryEntry; selection: typeof selectionContext.current;
  };
  const shapeCopyAttempt = useRef<WorkshopCopyAttempt | undefined>(undefined);
  const [unconfirmedCopy, setUnconfirmedCopy] = useState<WorkshopCopyAttempt>();
  const shapeCopyFlight = useRef<AbortController | undefined>(undefined);
  const [placedShapeCopy, setPlacedShapeCopy] = useState<{
    objectIds: string[]; revision: number; scope: string; epoch: number; selection: typeof selectionContext.current;
  }>();
  useEffect(() => () => {
    shapeCopyAttempt.current = undefined;
    shapeCopyFlight.current?.abort();
    conversionAttempt.current = undefined;
    conversionFlight.current?.abort();
  }, []);
  useEffect(() => {
    if (!placedShapeCopy || revision < placedShapeCopy.revision) return;
    setPlacedShapeCopy(undefined);
    if (sync.draftScope === placedShapeCopy.scope && replication.current.epoch === placedShapeCopy.epoch
      && selectionContext.current === placedShapeCopy.selection && placedShapeCopy.objectIds.every(id => sync.objects.has(id))) {
      onSelection(placedShapeCopy.objectIds);
      setTool('select');
    }
  }, [onSelection, placedShapeCopy, revision, sync]);

  const tableCopyScope = useCallback(() => {
    const access = replication.current;
    const presentation = diagramPresentation.current;
    if (!canEdit || !sync.tableIndependentCopies || !sync.ready || !sync.writeAllowed || sync.terminal || !sync.draftScope
      || !access.allowed || access.revoked || access.renewingSession || socket.current?.readyState !== WebSocket.OPEN
      || !checkOrganizationProof.current() || logoutPending.current || cursorChatPrivate.current || liveBreakoutSession.current
      || presentation.local || presentation.shared || presentation.offerId || activeDiagram.current || prototypeReading.current
      || coverPickingRef.current || hasRichTextWork()) return null;
    return sync.draftScope;
  }, [canEdit, hasRichTextWork, sync]);

  const clearTableCopyAttempt = useCallback(() => {
    window.clearTimeout(tableCopyAttempt.current?.timer);
    tableCopyAttempt.current = undefined;
    setTableCopyBusy(false);
  }, []);

  const sendTableCopy = useCallback((attempt: TableIndependentCopyAttempt) => {
    const connection = socket.current;
    if (!connection || tableCopyScope() !== attempt.command.draftScope) return;
    attempt.connection = connection;
    window.clearTimeout(attempt.timer);
    setTableCopyBusy(true);
    connection.send(JSON.stringify({ type: 'table-independent-copy', command: attempt.command }));
    attempt.timer = window.setTimeout(() => {
      if (tableCopyAttempt.current !== attempt) return;
      attempt.timer = undefined;
      setTableCopyBusy(false);
      setNotice('La copie attend une confirmation. Réessayez la même commande.');
    }, 6500);
  }, [tableCopyScope]);

  useLayoutEffect(() => {
    tableCopyReply.current = result => {
      const attempt = tableCopyAttempt.current;
      if (!attempt || sync.draftScope !== attempt.command.draftScope || !sync.writeAllowed || sync.terminal) return;
      clearTableCopyAttempt();
      const { action, draftScope } = attempt.command;
      if ('code' in result) {
        if ((result.code === 'table_copy_changed' || result.code === 'table_copy_expired') && attempt.history) {
          setUndoHistory(entries => entries.filter(item => item !== attempt.history));
          setRedoHistory(entries => entries.filter(item => item !== attempt.history));
        }
        setNotice(result.message);
        return;
      }
      if (result.action !== action || result.objectId !== attempt.objectId || !Number.isSafeInteger(result.generation)
        || !Number.isSafeInteger(result.revision) || result.revision > sync.revision) {
        setNotice('La copie n’a pas pu être confirmée.');
        return;
      }
      const entry: HistoryEntry = { order: attempt.order, undo: [], redo: [], atomic: false, afterRevision: result.revision,
        tableIndependentCopy: { draftScope, requestId: result.id, objectId: result.objectId } };
      if (action === 'undo') {
        setUndoHistory(entries => entries.filter(item => item !== attempt.history));
        if (sync.historyOrder === attempt.order) setRedoHistory(entries => [...entries, entry]);
      } else {
        setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
        if (action === 'redo') setRedoHistory(entries => entries.filter(item => item !== attempt.history));
        else if (sync.historyOrder === attempt.order) setRedoHistory([]);
        if (selectionContext.current === attempt.selection && sync.objects.has(result.objectId)) {
          onSelection([result.objectId]);
          setTool('select');
        }
      }
    };
  }, [clearTableCopyAttempt, onSelection, sync]);

  useEffect(() => {
    const attempt = tableCopyAttempt.current;
    if (!attempt || status !== 'live') return;
    if (!sync.tableIndependentCopies || sync.draftScope !== attempt.command.draftScope || sync.terminal) clearTableCopyAttempt();
    else if (attempt.connection !== socket.current) sendTableCopy(attempt);
  }, [clearTableCopyAttempt, sendTableCopy, status, sync]);
  useEffect(() => () => {
    tableCopyLookup.current?.abort();
    window.clearTimeout(tableCopyAttempt.current?.timer);
  }, []);

  const changeTableIndependentCopy = useCallback(async (action: TableIndependentCopyCommand['action'], objectId: string, history?: HistoryEntry) => {
    const scope = tableCopyScope();
    if (!scope || (history && history.tableIndependentCopy?.draftScope !== scope)) {
      setNotice('La copie indépendante est disponible sur un tableau en édition avec un serveur compatible.');
      return;
    }
    if (tableCopyLookup.current) return;
    const retry = tableCopyAttempt.current;
    if (retry) {
      if (retry.timer === undefined) sendTableCopy(retry);
      return;
    }
    const base = { id: crypto.randomUUID(), draftScope: scope };
    const selection = selectionContext.current;
    const begin = (command: TableIndependentCopyCommand, target: string) => {
      const order = action === 'undo' ? sync.historyOrder : ++sync.historyOrder;
      const attempt = { command, objectId: target, selection, order, history };
      tableCopyAttempt.current = attempt;
      sendTableCopy(attempt);
    };
    if (action !== 'copy') {
      if (history?.tableIndependentCopy && !sync.pendingByObject.has(objectId)) {
        begin({ ...base, action, previousId: history.tableIndependentCopy.requestId }, objectId);
      }
      return;
    }
    const source = sync.objects.get(objectId);
    if (source?.type !== 'table' || source.locked || source.frameParentId != null || source.groupId != null
      || linkedCopyIds.has(objectId) || sync.pendingByObject.has(objectId)) {
      setNotice('Sélectionnez une grille autonome et déverrouillée.');
      return;
    }
    const observedRevision = sync.revision;
    const controller = new AbortController();
    const connection = socket.current;
    const roundEpoch = privateRoundEpoch.current;
    const replicationEpoch = replication.current.epoch;
    tableCopyLookup.current = controller;
    setTableCopyBusy(true);
    try {
      const value = await request<unknown>(`/boards/${encodeURIComponent(initialBoard.id)}/table-fields/${encodeURIComponent(objectId)}`,
        'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(6500)]), { 'X-MonApp-Account': user.id });
      const fields = normalizeTableFieldState(value);
      if (controller.signal.aborted || tableCopyScope() !== scope || socket.current !== connection
        || privateRoundEpoch.current !== roundEpoch || replication.current.epoch !== replicationEpoch) return;
      if (!fields || sync.objects.get(objectId) !== source || sync.pendingByObject.has(objectId)) {
        setNotice('La grille a changé. Sélectionnez de nouveau la grille.');
        return;
      }
      const target = crypto.randomUUID();
      begin({ ...base, action, sourceId: objectId, sourceGeneration: fields.generation, observedRevision, objectId: target }, target);
    } catch (error) {
      if (!controller.signal.aborted) setNotice(errorText(error));
    } finally {
      if (tableCopyLookup.current === controller) {
        tableCopyLookup.current = undefined;
        if (!tableCopyAttempt.current) setTableCopyBusy(false);
      }
    }
  }, [initialBoard.id, linkedCopyIds, sendTableCopy, sync, tableCopyScope, user.id]);

  const sendWorkshopCopy = useCallback(async (attempt: WorkshopCopyAttempt) => {
    const { input, order, redo, selection } = attempt;
    const history = redo?.workshopShapeCopy;
    const draftScope = sync.draftScope;
    const batch = 'items' in input;
    if (batch && input.paste && !sync.workshopShapePaste) {
      setNotice('Le collage de formes en atelier demande une version du serveur compatible.');
      return;
    }
    const supported = batch ? sync.workshopShapeBatch && sync.richDeleteBatches && workshopToolsRef.current?.version !== undefined
      && (!input.mixed || sync.workshopShapeBatchMixed) : sync.workshopShapeCopy;
    if (!canEdit || !supported || !sync.ready || !sync.writeAllowed || !draftScope || input.draftScope !== draftScope || sync.terminal
      || !replication.current.allowed || socket.current?.readyState !== WebSocket.OPEN || !checkOrganizationProof.current()
      || cursorChatPrivate.current || breakoutNavigation.current || navigationFrame || presenting || logoutPending.current
      || (history && history.draftScope !== draftScope)) {
      setNotice('Rouvrez le tableau en édition pour dupliquer la sélection.');
      return;
    }
    if (shapeCopyFlight.current) return;
    const requested = batch ? input.items : [input];
    const { requestId } = requested[0];
    const objectIds = requested.map(({ objectId }) => objectId);
    const epoch = replication.current.epoch;
    const flight = new AbortController();
    const resuming = shapeCopyAttempt.current === attempt;
    setUnconfirmedCopy(undefined);
    shapeCopyAttempt.current = attempt;
    shapeCopyFlight.current = flight;
    const current = () => !flight.signal.aborted && shapeCopyAttempt.current === attempt && sync.draftScope === draftScope
      && !sync.terminal && replication.current.allowed && replication.current.epoch === epoch;
    try {
      for (let retry = true; ; retry = false) {
        try {
          const signal = AbortSignal.any([flight.signal, AbortSignal.timeout(6500)]);
          const headers = { 'X-MonApp-Account': user.id };
          const { receipt } = batch
            ? await request<{ receipt: WorkshopShapeBatchReceipt }>(noteClusterPath + '/workshop/duplicate-shapes', 'POST', input, signal, headers)
            : await request<{ receipt: WorkshopShapeCopyReceipt }>(noteClusterPath + '/workshop/duplicate-shape', 'POST', input, signal, headers);
          if (!current()) return;
          const firstRevision = receipt && ('firstRevision' in receipt ? receipt.firstRevision : receipt.revision);
          const confirmed = receipt && ('objectIds' in receipt ? receipt.objectIds : [receipt.objectId]);
          if (!receipt || receipt.requestId !== requestId || !Array.isArray(confirmed) || confirmed.length !== objectIds.length
            || objectIds.some((id, index) => confirmed[index] !== id)
            || typeof firstRevision !== 'number' || !Number.isSafeInteger(firstRevision) || firstRevision <= input.observedRevision) {
            throw new Error('La duplication n’a pas pu être confirmée.');
          }
          shapeCopyAttempt.current = undefined;
          const afterRevision = firstRevision + objectIds.length - 1;
          const entry: HistoryEntry = { undo: objectIds.map((objectId, index) =>
            ({ kind: 'delete', objectId, expectedCreatedRevision: firstRevision + index })),
            redo: [], order, afterRevision, atomic: batch,
            workshopShapeCopy: { requestId, draftScope, sourceIds: attempt.sourceIds, observedRevision: input.observedRevision,
              ...(batch && input.mixed && { mixed: true }), ...(batch && input.paste && { paste: true }) } };
          setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
          if (redo) setRedoHistory(entries => entries.filter(item => item !== redo));
          else if (sync.historyOrder === order) setRedoHistory([]);
          setPlacedShapeCopy({ objectIds, revision: afterRevision, scope: draftScope, epoch, selection });
          if (resuming) setNotice(batch && input.paste ? 'Collage confirmé.' : 'Duplication confirmée.');
          return;
        } catch (error) {
          if (!current()) return;
          // A private round blocks receipt lookup even when the previous call committed.
          if ((resuming || !retry) && error instanceof ApiRequestError && error.status === 409
            && error.details && typeof error.details === 'object' && 'code' in error.details
            && error.details.code === 'rich_copy_private_workshop') {
            setNotice(errorText(error));
            return;
          }
          const definitive = error instanceof ApiRequestError && error.status < 500;
          if (definitive) shapeCopyAttempt.current = undefined;
          if (definitive || !retry) {
            setNotice(definitive ? errorText(error) : '');
            return;
          }
        }
      }
    } finally {
      if (shapeCopyFlight.current === flight) shapeCopyFlight.current = undefined;
      if (shapeCopyAttempt.current === attempt && !flight.signal.aborted) setUnconfirmedCopy(attempt);
    }
  }, [canEdit, navigationFrame, noteClusterPath, presenting, sync, user.id]);

  const duplicateWorkshopShape = useCallback((sourceIds: string[], observedRevision: number,
    { redo, mixedSelection = false, placement }: { redo?: HistoryEntry; mixedSelection?: boolean; placement?: WorkshopShapePaste } = {}) => {
    const draftScope = sync.draftScope;
    if (!draftScope || shapeCopyFlight.current) return;
    if (shapeCopyAttempt.current?.input.draftScope === draftScope) {
      setNotice('Confirmez d’abord la commande précédente.');
      return;
    }
    const history = redo?.workshopShapeCopy;
    const mixed = history ? history.mixed === true : mixedSelection;
    const paste = history?.paste ?? placement;
    const batch = Boolean(paste) || sourceIds.length > 1;
    const workshopVersion = workshopToolsRef.current?.version;
    if (batch && workshopVersion === undefined) { setNotice('Rouvrez le tableau en édition pour dupliquer la sélection.'); return; }
    const items = sourceIds.map(sourceId => ({ requestId: crypto.randomUUID(), sourceId, objectId: crypto.randomUUID() }));
    const scope = { draftScope, observedRevision, ...(history && { previousId: history.requestId }) };
    const input = batch && workshopVersion !== undefined
      ? { ...scope, items, workshopVersion, ...(mixed && { mixed: true as const }), ...(paste && { paste }) } : { ...scope, ...items[0] };
    return sendWorkshopCopy({ order: ++sync.historyOrder, sourceIds, input, redo, selection: selectionContext.current });
  }, [sendWorkshopCopy, sync]);

  const convertSelectedObject = useCallback(async (objectId: string, expectedType: ConversionObject['type'], options: ConversionOptions) => {
    const { direction, history, destination } = options;
    const saved = history?.objectConversion;
    const scope = sync.draftScope;
    const target = saved?.previousType ?? destination;
    if (!target) return;
    const shapeTargetConversion = isConversionShapeType(destination) || Boolean(saved?.shapeTargetConversion);
    const shapeConversion = isConversionShapeType(expectedType) || isConversionShapeType(target);
    const shapeParagraphConversion = !shapeTargetConversion && shapeConversion && (target === 'text' || expectedType === 'text');
    if (!canEdit || !sync.objectTypeConversions || !sync.ready || !sync.writeAllowed || !scope || sync.terminal
      || cursorChatPrivate.current || navigationFrame || presenting || breakoutNavigation.current || logoutPending.current
      || !checkOrganizationProof.current() || socket.current?.readyState !== WebSocket.OPEN || (saved && saved.draftScope !== scope)) {
      setNotice('Rouvrez le tableau en édition pour changer le type de l’objet.');
      return;
    }
    if (shapeConversion && (!sync.objectShapeConversions || !sync.richTextLists || !sync.richTextLinks || !workshopToolAllowed('shapes')
      || (shapeTargetConversion && !sync.objectShapeConversionTargets) || (shapeParagraphConversion && !sync.objectShapeParagraphs))) {
      setNotice('Rouvrez le tableau avec les outils de formes et le texte enrichi pour convertir cet objet.');
      return;
    }
    if (shapeCopyFlight.current || conversionFlight.current) return;
    if (hasRichTextWork() || sync.pendingByObject.has(objectId)) {
      setNotice('Enregistrez le texte et attendez la synchronisation de l’objet avant de le convertir.');
      return;
    }
    const currentObject = sync.objects.get(objectId);
    const moveFrom = direction === 'undo' ? setUndoHistory : setRedoHistory;
    let attempt = conversionAttempt.current;
    const resuming = Boolean(attempt);
    if (attempt && (attempt.input.draftScope !== scope || attempt.input.currentObject.id !== objectId
      || attempt.input.currentObject.type !== expectedType || attempt.input.target !== target
      || attempt.options.history !== history || attempt.options.direction !== direction)) {
      setNotice('Confirmez d’abord la dernière conversion.');
      return;
    }
    if (!attempt) {
      if (!isConvertibleBoardObject(currentObject) || currentObject.type !== expectedType || linkedCopyIds.has(currentObject.id)
        || (isConversionShapeType(target) && !isShapeConversionSource(currentObject))) {
        setNotice('L’objet a changé ou ne peut plus être converti.');
        return;
      }
      attempt = { order: ++sync.historyOrder, options, input: { requestId: crypto.randomUUID(), draftScope: scope,
        observedRevision: sync.revision, currentObject, currentFormat: sync.richTextFormats.get(objectId) ?? null,
        target, ...(saved && { previousId: saved.requestId }) } };
    }
    const { input, order } = attempt;
    const flight = new AbortController();
    const connection = socket.current;
    conversionAttempt.current = attempt;
    conversionFlight.current = flight;
    setPendingConversion(undefined);
    const current = () => !flight.signal.aborted && conversionAttempt.current === attempt && sync.draftScope === scope
      && !sync.terminal && sync.ready && sync.writeAllowed && socket.current === connection && connection.readyState === WebSocket.OPEN;
    try {
      for (let retry = true; ; retry = false) {
        try {
          const { receipt } = await request<{ receipt: BoardObjectConversionReceipt }>(
            noteClusterPath + '/object-conversion/' + encodeURIComponent(objectId), 'POST', input,
            AbortSignal.any([flight.signal, AbortSignal.timeout(6500)]), { 'X-MonApp-Account': user.id });
          if (!current()) return;
          if (!receipt || receipt.requestId !== input.requestId || receipt.objectId !== objectId || receipt.type !== input.target
            || !Number.isSafeInteger(receipt.revision) || receipt.revision <= input.observedRevision) {
            throw new Error('La conversion n’a pas pu être confirmée.');
          }
          conversionAttempt.current = undefined;
          const entry: HistoryEntry = { order, afterRevision: receipt.revision, undo: [], redo: [], atomic: false,
            objectConversion: { requestId: input.requestId, draftScope: scope, objectId, type: receipt.type,
              previousType: input.currentObject.type, ...(shapeTargetConversion && { shapeTargetConversion: true }) } };
          if (history) moveFrom(entries => entries.filter(item => item !== history));
          if (direction === 'undo') {
            if (sync.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
          } else {
            setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
            if (!direction && sync.historyOrder === order) setRedoHistory([]);
          }
          return;
        } catch (error) {
          if (!current()) return;
          const definitive = error instanceof ApiRequestError && error.status < 500;
          if (definitive) {
            const code = error.details && typeof error.details === 'object' && 'code' in error.details ? error.details.code : undefined;
            // A private round temporarily blocks lookup even when the previous call committed.
            if ((resuming || !retry) && error.status === 409 && code === 'object_conversion_private_workshop') {
              setNotice(errorText(error));
              return;
            }
            conversionAttempt.current = undefined;
            if (history && (code === 'object_conversion_changed' || code === 'object_conversion_unavailable')) {
              moveFrom(entries => entries.filter(item => item !== history));
            }
            setNotice(errorText(error));
            return;
          }
          if (!retry) return;
        }
      }
    } finally {
      if (conversionFlight.current === flight) {
        conversionFlight.current = undefined;
        // The socket may already have changed the object's type. Its old menu action can no longer confirm this receipt.
        if (conversionAttempt.current === attempt && sync.draftScope === scope && !sync.terminal) setPendingConversion(attempt);
      }
    }
  }, [canEdit, hasRichTextWork, linkedCopyIds, navigationFrame, noteClusterPath, presenting, sync, user.id, workshopToolAllowed]);

  const stickyLockFlight = useRef<AbortController | undefined>(undefined);
  const stickyLockAttempt = useRef<{ input: StickyLockBatchInput; order: number; history?: HistoryEntry } | undefined>(undefined);
  useEffect(() => () => { stickyLockFlight.current?.abort(); }, []);

  const changeStickyLocks = useCallback(async (items: StickyLockTarget[], observedRevision: number,
    history?: HistoryEntry, direction?: 'undo' | 'redo') => {
    const scope = sync.draftScope;
    const connection = socket.current;
    if (!canEdit || !sync.stickyLockBatches || !scope || !sync.ready || !sync.writeAllowed || sync.terminal
      || cursorChatPrivate.current || breakoutSession || presenting || navigationFrame || !checkOrganizationProof.current()
      || connection?.readyState !== WebSocket.OPEN || (history && history.stickyLockBatch?.draftScope !== scope)) {
      setNotice('Rouvrez le tableau en édition pour modifier les verrous des post-it.');
      return;
    }
    if (stickyLockFlight.current) return;
    let attempt = stickyLockAttempt.current;
    if (attempt?.input.draftScope !== scope) attempt = undefined;
    if (attempt && (attempt.history !== history || attempt.input.items.length !== items.length
      || attempt.input.items.some(target => !items.some(({ objectId }) => target.objectId === objectId)))) {
      setNotice('Confirmez d’abord le dernier changement de verrou de la sélection.');
      return;
    }
    attempt ??= { input: { requestId: crypto.randomUUID(), draftScope: scope, observedRevision, items }, order: ++sync.historyOrder, history };
    const { input, order } = attempt;
    const controller = new AbortController();
    const roundEpoch = privateRoundEpoch.current;
    stickyLockAttempt.current = attempt;
    stickyLockFlight.current = controller;
    const current = () => !controller.signal.aborted && stickyLockAttempt.current === attempt && socket.current === connection
      && sync.draftScope === scope && !sync.terminal && sync.writeAllowed && !logoutPending.current && privateRoundEpoch.current === roundEpoch;
    const from = direction === 'undo' ? setUndoHistory : setRedoHistory;
    try {
      for (let retry = true; ; retry = false) {
        try {
          const { receipt } = await request<{ receipt: StickyLockBatchReceipt }>(noteClusterPath + '/object-lock', 'POST', input,
            AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]), { 'X-MonApp-Account': user.id });
          if (!current()) return;
          const changedCount = input.items.filter(({ locked, expectedLocked }) => locked !== expectedLocked).length;
          if (receipt?.requestId !== input.requestId || !Number.isSafeInteger(receipt.firstRevision)
            || receipt.firstRevision <= input.observedRevision || receipt.lastRevision !== receipt.firstRevision + changedCount - 1) {
            throw new Error('Le changement de verrou n’a pas pu être confirmé.');
          }
          stickyLockAttempt.current = undefined;
          const entry: HistoryEntry = { order, afterRevision: receipt.lastRevision, atomic: true, undo: [], redo: [],
            stickyLockBatch: { draftScope: scope, items: input.items } };
          if (history) from(entries => entries.filter(item => item !== history));
          if (direction === 'undo') {
            if (sync.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
          } else {
            setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
            if (!direction && sync.historyOrder === order) setRedoHistory([]);
          }
          return;
        } catch (error) {
          if (!current()) return;
          const definitive = error instanceof ApiRequestError && error.status < 500;
          if (definitive) {
            stickyLockAttempt.current = undefined;
            if (history && error.details && typeof error.details === 'object' && 'code' in error.details
              && error.details.code === 'sticky_lock_changed') from(entries => entries.filter(item => item !== history));
          }
          if (definitive || !retry) {
            setNotice(errorText(error));
            return;
          }
        }
      }
    } finally {
      if (stickyLockFlight.current === controller) stickyLockFlight.current = undefined;
    }
  }, [breakoutSession, canEdit, navigationFrame, noteClusterPath, presenting, sync, user.id]);

  const changeStickyLockHistory = useCallback((entry: HistoryEntry, direction: 'undo' | 'redo') => {
    if (!entry.stickyLockBatch || entry.afterRevision === undefined) return;
    const items = entry.stickyLockBatch.items.map(({ objectId, locked, expectedLocked }) =>
      ({ objectId, locked: expectedLocked, expectedLocked: locked }));
    void changeStickyLocks(items, entry.afterRevision, entry, direction);
  }, [changeStickyLocks]);

  const [unlockAllPreview, setUnlockAllPreview] = useState<StickyUnlockAllPreview>();
  const [unlockAllError, setUnlockAllError] = useState('');
  const [unlockAllRefresh, setUnlockAllRefresh] = useState(0);
  const [unlockAllBusy, setUnlockAllBusy] = useState(false);
  const unlockAllFlight = useRef<AbortController | undefined>(undefined);
  const unlockAllAttempt = useRef<{ input: StickyUnlockAllInput; order: number; history?: HistoryEntry } | undefined>(undefined);
  const unlockAllPath = noteClusterPath + '/object-lock?all=1';
  const unlockAllScope = canEdit && status === 'live' && sync.stickyUnlockAll && sync.ready && sync.writeAllowed
    && !presenting && !sharedCanvas && !privateRoundActive && !breakoutSession && !navigationFrame ? sync.draftScope : undefined;
  const resumeUnlockAll = Boolean(unlockAllScope && unlockAllAttempt.current?.input.action === 'apply'
    && unlockAllAttempt.current.input.draftScope === unlockAllScope);
  const unlockAllCurrentScope = useRef(unlockAllScope);
  unlockAllCurrentScope.current = unlockAllScope;

  useLayoutEffect(() => () => { unlockAllFlight.current?.abort(); }, [unlockAllScope]);
  useEffect(() => {
    if (dialog !== 'sticky-unlock-all') return;
    if (!unlockAllScope) {
      setDialog(null);
      return;
    }
    if (resumeUnlockAll) return;
    const controller = new AbortController();
    setUnlockAllPreview(undefined);
    const current = () => !controller.signal.aborted && unlockAllCurrentScope.current === unlockAllScope;
    void request<{ preview: StickyUnlockAllPreview }>(unlockAllPath, 'GET', undefined,
      AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
      { 'X-MonApp-Account': user.id, 'X-MonApp-Draft-Scope': unlockAllScope }).then(result => {
      if (current()) setUnlockAllPreview(result.preview);
    }, error => {
      if (current()) setUnlockAllError(errorText(error));
    });
    return () => controller.abort();
  }, [dialog, resumeUnlockAll, unlockAllPath, unlockAllRefresh, unlockAllScope, user.id]);

  function openStickyUnlockAll() {
    setUnlockAllPreview(undefined);
    setUnlockAllError('');
    setDialog('sticky-unlock-all');
  }

  const changeStickyUnlockAll = useCallback(async (action: 'apply' | 'undo' | 'redo', history?: HistoryEntry) => {
    const scope = unlockAllScope;
    const connection = socket.current;
    if (!scope || scope !== unlockAllCurrentScope.current || unlockAllFlight.current || stickyLockFlight.current
      || sync.terminal || connection?.readyState !== WebSocket.OPEN || !checkOrganizationProof.current()
      || (history && history.stickyUnlockAll?.draftScope !== scope)) return;
    let attempt = unlockAllAttempt.current;
    if (attempt?.input.draftScope !== scope) attempt = undefined;
    if (attempt && (attempt.input.action !== action || attempt.history !== history)) {
      setNotice('Confirmez d’abord la dernière commande de déverrouillage global.');
      return;
    }
    if (!attempt) {
      const base = { requestId: crypto.randomUUID(), draftScope: scope };
      const input: StickyUnlockAllInput | undefined = action === 'apply'
        ? unlockAllPreview?.version ? { ...base, action, expectedVersion: unlockAllPreview.version } : undefined
        : history?.stickyUnlockAll && { ...base, action, previousId: history.stickyUnlockAll.requestId };
      if (!input) return;
      attempt = { input, order: ++sync.historyOrder, history };
    }
    const { input, order } = attempt;
    const controller = new AbortController();
    unlockAllAttempt.current = attempt;
    unlockAllFlight.current = controller;
    setUnlockAllBusy(true);
    setUnlockAllError('');
    const current = () => !controller.signal.aborted && unlockAllCurrentScope.current === scope && !sync.terminal
      && sync.writeAllowed && !logoutPending.current && socket.current === connection;
    const from = action === 'undo' ? setUndoHistory : setRedoHistory;
    try {
      for (let retry = true; ; retry = false) {
        try {
          const { receipt } = await request<{ receipt: StickyUnlockAllReceipt }>(unlockAllPath, 'POST', input,
            AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]), { 'X-MonApp-Account': user.id });
          if (!current()) return;
          if (receipt?.requestId !== input.requestId || !Number.isSafeInteger(receipt.firstRevision) || !Number.isSafeInteger(receipt.count)
            || receipt.count < 1 || receipt.count > stickyLockBatchLimit || receipt.lastRevision !== receipt.firstRevision + receipt.count - 1) {
            throw new Error('Le déverrouillage n’a pas pu être confirmé.');
          }
          unlockAllAttempt.current = undefined;
          const entry: HistoryEntry = { order, afterRevision: receipt.lastRevision, atomic: true, undo: [], redo: [],
            stickyUnlockAll: { draftScope: scope, requestId: receipt.requestId } };
          if (history) from(entries => entries.filter(item => item !== history));
          if (action === 'undo') {
            if (sync.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
          } else {
            setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
            if (action === 'apply' && sync.historyOrder === order) setRedoHistory([]);
          }
          if (action === 'apply') setDialog(mode => mode === 'sticky-unlock-all' ? null : mode);
          return;
        } catch (error) {
          if (!current()) return;
          const definitive = error instanceof ApiRequestError && error.status < 500;
          const changed = definitive && error.details && typeof error.details === 'object' && 'code' in error.details
            && error.details.code === 'sticky_unlock_all_changed';
          if (definitive) {
            unlockAllAttempt.current = undefined;
            if (history && changed) from(entries => entries.filter(item => item !== history));
          }
          if (definitive || !retry) {
            if (action === 'apply') {
              setUnlockAllError(errorText(error));
              if (changed) setUnlockAllRefresh(value => value + 1);
            } else setNotice(errorText(error));
            return;
          }
        }
      }
    } finally {
      if (unlockAllFlight.current === controller) {
        unlockAllFlight.current = undefined;
        setUnlockAllBusy(false);
      }
    }
  }, [sync, unlockAllPath, unlockAllPreview, unlockAllScope, user.id]);

  const [imageCropTarget, setImageCropTarget] = useState<ImageCropTarget>();
  const [imageCropSource, setImageCropSource] = useState<ImageCropSource>();
  const [imageCropError, setImageCropError] = useState('');
  const [imageCropWriting, setImageCropWriting] = useState(false);
  const imageCropRead = useRef<ImageCropTarget | undefined>(undefined);
  const imageCropFlight = useRef<AbortController | undefined>(undefined);
  const imageCropAttempt = useRef<{ key: string; scope: string; id: string } | undefined>(undefined);
  const imageCropScope = canEdit && canReplicateContent && imageCropSupported && workshopImagesAllowed && status === 'live' && sync.ready && sync.writeAllowed
    && !presenting && !sharedCanvas && !sharedPresentation && !presentationOffer && !privateRoundActive && !breakoutSession
    && !navigationFrame && !prototypeLink
    ? sync.draftScope : undefined;
  const imageCropCurrentScope = useRef(imageCropScope);
  imageCropCurrentScope.current = imageCropScope;
  const imageCropPath = useCallback((objectId: string) =>
    `/boards/${encodeURIComponent(board.id)}/image-crops/${encodeURIComponent(objectId)}`, [board.id]);
  const imageCropHeaders = useCallback((lease: ImageCropLease) =>
    ({ 'X-MonApp-Account': user.id, 'X-MonApp-Draft-Scope': lease.scope }), [user.id]);
  const isImageCropLeaseCurrent = useCallback((lease: ImageCropLease) => {
    const { local, shared, offerId } = diagramPresentation.current;
    return imageCropCurrentScope.current === lease.scope && sync.draftScope === lease.scope && !sync.terminal
      && sync.ready && sync.writeAllowed && replication.current.role === lease.role && replication.current.allowed
      && !logoutPending.current && workshopToolAllowed('images')
      && !cursorChatPrivate.current && !liveBreakoutSession.current && !breakoutNavigation.current && !local && !shared && !offerId
      && !activeDiagram.current && !prototypeReading.current && !coverPickingRef.current
      && socket.current === lease.connection && lease.connection.readyState === WebSocket.OPEN;
  }, [logoutPending, sync, workshopToolAllowed]);
  const authorizeImageCrop = useCallback((lease: ImageCropLease) =>
    isImageCropLeaseCurrent(lease) && checkOrganizationProof.current(), [isImageCropLeaseCurrent]);
  const captureImageCropLease = useCallback(() => {
    const scope = imageCropCurrentScope.current;
    const connection = socket.current;
    const role = replication.current.role;
    const lease = scope && connection ? { scope, connection, role } : undefined;
    return lease && authorizeImageCrop(lease) ? lease : undefined;
  }, [authorizeImageCrop]);
  const closeImageCrop = useCallback(() => {
    imageCropRead.current?.controller.abort();
    imageCropRead.current = undefined;
    setImageCropTarget(undefined);
    setImageCropSource(undefined);
    setImageCropError('');
    setDialog(current => current === 'image-crop' ? null : current);
  }, []);
  useLayoutEffect(() => () => {
    imageCropRead.current?.controller.abort();
    imageCropFlight.current?.abort();
  }, [imageCropScope]);

  const writeImageCrop = useCallback(async (lease: ImageCropLease, objectId: string, command: ImageCropCommand, key: string) => {
    if (!authorizeImageCrop(lease) || imageCropFlight.current) throw new Error('Rouvrez le tableau en édition pour recadrer cette image.');
    const existing = imageCropAttempt.current;
    const attempt = existing?.scope === lease.scope && existing.key === key ? existing : { scope: lease.scope, key, id: crypto.randomUUID() };
    imageCropAttempt.current = attempt;
    const controller = new AbortController();
    imageCropFlight.current = controller;
    setImageCropWriting(true);
    try {
      for (let retry = true; ; retry = false) {
        try {
          if (!authorizeImageCrop(lease)) throw new Error('Le droit de recadrage a changé.');
          const { receipt } = await request<{ receipt: ImageCropReceipt }>(imageCropPath(objectId), 'PUT', { ...command, requestId: attempt.id },
            AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), imageCropHeaders(lease));
          if (!authorizeImageCrop(lease) || controller.signal.aborted) throw new Error('Le droit de recadrage a changé.');
          if (receipt?.requestId !== attempt.id || receipt.objectId !== objectId || receipt.action !== ('action' in command ? command.action : 'crop')
            || !Number.isSafeInteger(receipt.revision) || receipt.revision < 1) throw new Error('Le recadrage n’a pas pu être confirmé.');
          imageCropAttempt.current = undefined;
          return receipt;
        } catch (error) {
          const definitive = error instanceof ApiRequestError && error.status < 500;
          if (definitive) imageCropAttempt.current = undefined;
          if (definitive || !retry || controller.signal.aborted || !authorizeImageCrop(lease)) throw error;
        }
      }
    } finally {
      if (imageCropFlight.current === controller) {
        imageCropFlight.current = undefined;
        setImageCropWriting(false);
      }
    }
  }, [authorizeImageCrop, imageCropHeaders, imageCropPath]);

  const changeImageCropHistory = useCallback(async (entry: HistoryEntry, action: 'undo' | 'redo') => {
    const saved = entry.imageCrop;
    const lease = captureImageCropLease();
    if (!saved || !lease || saved.draftScope !== lease.scope || (entry.afterRevision ?? 0) > sync.revision) {
      setNotice('Attendez la synchronisation du tableau avant de reprendre ce recadrage.');
      return;
    }
    if (sync.pendingByObject.has(saved.objectId)) return;
    const order = ++sync.historyOrder;
    try {
      const receipt = await writeImageCrop(lease, saved.objectId, { action, previousId: saved.requestId }, `${action}/${saved.requestId}`);
      const updated = { ...entry, order, afterRevision: receipt.revision, imageCrop: { ...saved, requestId: receipt.requestId } };
      if (action === 'undo') {
        setUndoHistory(entries => entries.filter(item => item !== entry));
        if (sync.historyOrder === order) setRedoHistory(entries => [...entries, updated]);
      } else {
        setRedoHistory(entries => entries.filter(item => item !== entry));
        setUndoHistory(entries => [...entries, updated].sort((a, b) => a.order - b.order).slice(-50));
      }
    } catch (error) {
      if (!authorizeImageCrop(lease)) return;
      if (error instanceof ApiRequestError && error.status === 409 && error.details && typeof error.details === 'object'
        && 'code' in error.details && error.details.code === 'image_crop_changed') {
        const from = action === 'undo' ? setUndoHistory : setRedoHistory;
        from(entries => entries.filter(item => item !== entry));
      }
      setNotice(errorText(error));
    }
  }, [authorizeImageCrop, captureImageCropLease, sync, writeImageCrop]);

  const [connectorAttachmentPending, setConnectorAttachmentPending] = useState<{ scope: string; revision?: number; preview?: ConnectorAttachmentPreview }>();
  const [connectorAttachmentError, setConnectorAttachmentError] = useState<string>();
  const connectorAttachmentFlight = useRef<AbortController | null>(null);
  const connectorAttachmentRetry = useRef<{ key: string; scope: string; requestId: string } | undefined>(undefined);
  const connectorAttachmentScope = connectorAttachmentSupported && canEdit && canReplicateContent && workshopShapesAllowed && status === 'live'
    && sync.ready && sync.writeAllowed && !declaredCanvasBounds && !privateRoundActive && !breakoutSession
    && !presenting && !sharedCanvas && !sharedPresentation && !presentationOffer && !prototypeLink && !coverPicking
    ? sync.draftScope : undefined;
  const connectorAttachmentScopeRef = useRef(connectorAttachmentScope);
  connectorAttachmentScopeRef.current = connectorAttachmentScope;
  useLayoutEffect(() => () => { connectorAttachmentFlight.current?.abort(); }, [connectorAttachmentScope]);
  const connectorAttachmentBusy = Boolean(connectorAttachmentPending && connectorAttachmentPending.scope === connectorAttachmentScope
    && (connectorAttachmentPending.revision === undefined || connectorAttachmentPending.revision > revision));
  const connectorAttachmentPreview = connectorAttachmentBusy ? connectorAttachmentPending?.preview : undefined;
  useLayoutEffect(() => {
    if (connectorAttachmentPending && !connectorAttachmentBusy) setConnectorAttachmentPending(undefined);
  }, [connectorAttachmentBusy, connectorAttachmentPending]);

  const connectorAttachmentCurrent = useCallback((scope: string, connection: WebSocket) => {
    const { local, shared, offerId } = diagramPresentation.current;
    return connectorAttachmentScopeRef.current === scope && sync.draftScope === scope && !sync.terminal && sync.ready && sync.writeAllowed
      && socket.current === connection && connection.readyState === WebSocket.OPEN && replication.current.allowed
      && !logoutPending.current && !cursorChatPrivate.current && !liveBreakoutSession.current && !breakoutNavigation.current
      && !local && !shared && !offerId && !activeDiagram.current && !prototypeReading.current && !coverPickingRef.current
      && workshopToolAllowed('shapes') && checkOrganizationProof.current();
  }, [logoutPending, sync, workshopToolAllowed]);

  const writeConnectorAttachment = useCallback(async (connectorId: string, command: ConnectorAttachmentInput,
    options: { history?: HistoryEntry; preview?: ConnectorAttachmentPreview } = {}) => {
    const { history, preview } = options;
    const scope = connectorAttachmentScopeRef.current;
    const connection = socket.current;
    if (!scope || !connection || !connectorAttachmentCurrent(scope, connection) || connectorAttachmentFlight.current || connectorAttachmentBusy
      || (history && ((history.afterRevision ?? 0) > sync.revision || history.connectorAttachment?.draftScope !== scope))) return;
    const key = JSON.stringify(command);
    const previous = connectorAttachmentRetry.current;
    const attempt = previous?.key === key && previous.scope === scope ? previous : { scope, key, requestId: crypto.randomUUID() };
    connectorAttachmentRetry.current = attempt;
    const controller = new AbortController();
    connectorAttachmentFlight.current = controller;
    const pending = { scope, preview };
    setConnectorAttachmentPending(pending);
    setConnectorAttachmentError(undefined);
    let confirmed = false;
    const order = ++sync.historyOrder;
    const current = () => !controller.signal.aborted && connectorAttachmentCurrent(scope, connection);
    try {
      for (let retry = true; ; retry = false) {
        try {
          const { receipt } = await request<{ receipt: ConnectorAttachmentReceipt }>(`${noteClusterPath}/connector-attachments`, 'POST',
            { ...command, draftScope: scope, requestId: attempt.requestId },
            AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]), { 'X-MonApp-Account': user.id });
          if (!current()) return;
          if (receipt?.requestId !== attempt.requestId || receipt.connectorId !== connectorId || !Number.isSafeInteger(receipt.revision)) {
            throw new Error('Le raccordement n’a pas pu être confirmé.');
          }
          connectorAttachmentRetry.current = undefined;
          confirmed = true;
          setConnectorAttachmentPending(previous => previous === pending ? { ...pending, revision: receipt.revision } : previous);
          const entry: HistoryEntry = { order, afterRevision: receipt.revision, undo: [], redo: [], atomic: false,
            connectorAttachment: { requestId: receipt.requestId, draftScope: scope, connectorId } };
          if (command.action === 'undo') {
            setUndoHistory(entries => entries.filter(item => item !== history));
            if (sync.historyOrder === order) setRedoHistory(entries => [...entries, entry]);
          } else {
            setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
            if (command.action === 'redo') setRedoHistory(entries => entries.filter(item => item !== history));
            else if (sync.historyOrder === order) setRedoHistory([]);
          }
          return true;
        } catch (error) {
          if (!current()) return;
          const definitive = error instanceof ApiRequestError && error.status < 500;
          if (definitive) {
            connectorAttachmentRetry.current = undefined;
            if (history && error.status === 409 && error.details && typeof error.details === 'object' && 'code' in error.details
              && error.details.code === 'connector_attachment_changed') {
              const from = command.action === 'undo' ? setUndoHistory : setRedoHistory;
              from(entries => entries.filter(item => item !== history));
            }
          }
          if (definitive || !retry) {
            const message = errorText(error);
            setConnectorAttachmentError(message);
            setNotice(message);
            return;
          }
        }
      }
    } finally {
      if (connectorAttachmentFlight.current === controller) {
        connectorAttachmentFlight.current = null;
        if (!confirmed) setConnectorAttachmentPending(previous => previous === pending ? undefined : previous);
      }
    }
  }, [connectorAttachmentBusy, connectorAttachmentCurrent, noteClusterPath, sync, user.id]);

  const changeLayerStepHistory = useCallback((entry: HistoryEntry, action: 'undo' | 'redo') => {
    const command = entry.layerStep;
    if (!command || !sync.ready || sync.pending.size) return;
    const undo = action === 'undo';
    const { guard, pair } = command;
    const expected = new Map([[guard.objectId, pair[0]], [guard.neighborId, pair[1]]]);
    for (const body of undo ? entry.redo : entry.undo) {
      if (body.kind === 'update' && body.patch.layer !== undefined) expected.set(body.objectId, body.patch.layer);
    }
    const from = undo ? setUndoHistory : setRedoHistory;
    const retire = () => from(history => history.filter(candidate => candidate !== entry));
    if (command.draftScope !== sync.draftScope || [...expected].some(([id, rank]) => {
      const current = sync.objects.get(id);
      return !current || (current.layer ?? 0) !== rank;
    })) {
      retire();
      setNotice('L’ordre des objets a changé. La dernière version confirmée reste en place.');
      return;
    }
    const order = undo ? sync.historyOrder : ++sync.historyOrder;
    const direction = undo ? (guard.direction === 1 ? -1 : 1) : guard.direction;
    enqueueOperations(entry[action].map(body => replayOperation(body, members)), false, {
      layerStep: { ...command, guard: { ...guard, direction, observedRevision: sync.revision } },
      accept: () => {
        retire();
        if (undo) {
          if (sync.historyOrder === order) setRedoHistory(history => [...history, entry]);
        } else setUndoHistory(history => [...history, { ...entry, order }].sort((a, b) => a.order - b.order).slice(-50));
      },
      reject: (_message, code) => {
        if (code === 'layer_step_changed' || code === 'object_locked' || code && staleLayoutHistoryCodes.has(code)) retire();
      },
    });
  }, [enqueueOperations, members, sync]);

  const performUndo = useCallback(() => {
    const entry = undoHistory.at(-1);
    if (!canEdit || !entry || shapeCopyFlight.current || conversionFlight.current || stickyLockFlight.current || unlockAllFlight.current
      || sync.pendingBatches.size || sync.pendingCompletions.size || sync.richTextWrite || sync.richCellWrite
      || noteClusterWriting.current || connectorStepWriting.current || gridAreaWriting.current || imageCropFlight.current || connectorAttachmentFlight.current
      || connectorAttachmentBusy) return;
    const tableCopy = tableCopyAttempt.current;
    if (tableCopy) { if (tableCopy.timer === undefined) sendTableCopy(tableCopy); return; }
    if (tableCopyLookup.current) return;
    if (entry.copiedStyle && (!replication.current.allowed || !sync.ready || breakoutNavigation.current)) {
      setNotice('L’annulation du style exige un accès courant à la copie du tableau.');
      return;
    }
    if ((entry.afterRevision ?? 0) > sync.revision) { setNotice('Attendez la synchronisation de l’objet avant d’annuler.'); return; }
    if (entry.objectConversion) {
      void convertSelectedObject(entry.objectConversion.objectId, entry.objectConversion.type, { direction: 'undo', history: entry });
      return;
    }
    if (entry.layerStep) { changeLayerStepHistory(entry, 'undo'); return; }
    if (entry.noteCluster) { void changeNoteClusterHistory(entry, 'undo'); return; }
    if (entry.stickyLockBatch) { changeStickyLockHistory(entry, 'undo'); return; }
    if (entry.stickyUnlockAll) { void changeStickyUnlockAll('undo', entry); return; }
    if (entry.tableIndependentCopy) { void changeTableIndependentCopy('undo', entry.tableIndependentCopy.objectId, entry); return; }
    if (entry.imageCrop) { void changeImageCropHistory(entry, 'undo'); return; }
    if (entry.gridArea) { void changeGridAreaHistory(entry, 'undo'); return; }
    if (entry.connectorStep) { void changeConnectorStepHistory(entry, 'undo'); return; }
    if (entry.connectorAttachment) {
      void writeConnectorAttachment(entry.connectorAttachment.connectorId, { action: 'undo', previousRequestId: entry.connectorAttachment.requestId }, { history: entry });
      return;
    }
    if (entry.richText) { void changeRichTextHistory(entry, 'undo'); return; }
    if (entry.richCell) { void changeRichCellHistory(entry, 'undo'); return; }
    if (entry.richSelection) { changeRichSelectionHistory(entry, 'undo'); return; }
    const order = sync.historyOrder;
    const accept = () => {
      setUndoHistory(history => history.filter(candidate => candidate !== entry));
      if (sync.historyOrder === order) setRedoHistory(history => [...history, entry]);
    };
    const operations = entry.undo.map(body => replayOperation(body, members));
    const guarded = operations.length === 1 && (entry.afterRevision !== undefined
      || confirmsSingleOperation(operations[0], getProjectedObject(sync, operationObjectId(operations[0]))));
    const stickyResize = operations.some(isStickyResize);
    const guardedLayout = stickyResize || operations.some(isFrameDrop) || operations.some(isStickyAppearance)
      || operations.some(isFrameAppearance) || operations.some(isStickySelectionFormat) || operations.some(isImageSizeEdit) || operations.some(isTextResize);
    const retireOnConflict = guarded || guardedLayout || operations.some(op => op.kind === 'update' && op.expectedText !== undefined);
    const reject = retireOnConflict || entry.connectedShape ? (_message?: string, code?: string) => {
      if (code === 'prototype_branch_interrupted' || code === 'prototype_branch_private_workshop' || code === 'text_background_unavailable'
        || code === 'pictogram_unavailable') return;
      if (guardedLayout && (!code || !staleLayoutHistoryCodes.has(code))) return;
      if (!entry.connectedShape || code === 'object_replaced') {
        setUndoHistory(history => history.filter(candidate => candidate !== entry));
      }
    } : undefined;
    const completion = { accept, reject, pictogramSeries: entry.pictogramSeries, waitForCommit: Boolean(entry.connectedShape) };
    const [undo] = operations;
    if (entry.workshopShapeCopy && undo.kind === 'delete' && (entry.atomic || sync.richTextFormats.has(undo.objectId))) {
      const confirmed = operations.flatMap(operation => {
        const object = operation.kind === 'delete' && sync.objects.get(operation.objectId);
        return object ? [object] : [];
      });
      if (confirmed.length !== operations.length || sync.draftScope !== entry.workshopShapeCopy.draftScope || !entry.afterRevision) return;
      try {
        const scene = selectionWithTextFormats(confirmed, sync);
        enqueueOperations(operations, false, { accept, waitForCommit: true,
          richSelection: { kind: 'delete', scene, observedRevision: entry.afterRevision, requireRecovery: true, localRecovery: true,
            ...(entry.atomic && { workshopCopyUndo: entry.workshopShapeCopy.requestId }) } });
      } catch (error) { setNotice(errorText(error)); }
      return;
    }
    const queued = enqueueOperations(operations, false, entry.atomic ? completion : undefined, guarded ? completion : undefined);
    if (queued && !entry.atomic && !guarded) accept();
    if (!queued && isDiagramMove(operations[0])) setNotice('Rouvrez le tableau en édition pour annuler ce déplacement.');
  }, [canEdit, changeConnectorStepHistory, changeGridAreaHistory, changeImageCropHistory, changeLayerStepHistory, changeNoteClusterHistory, changeRichTextHistory, changeRichCellHistory, changeRichSelectionHistory,
    connectorAttachmentBusy,
    changeStickyLockHistory, changeStickyUnlockAll, changeTableIndependentCopy, convertSelectedObject, sendTableCopy,
    enqueueOperations, members, sync, undoHistory, writeConnectorAttachment]);

  const performRedo = useCallback(() => {
    const entry = redoHistory.at(-1);
    if (!canEdit || !entry || shapeCopyFlight.current || conversionFlight.current || stickyLockFlight.current || unlockAllFlight.current
      || sync.pendingBatches.size || sync.pendingCompletions.size || sync.richTextWrite || sync.richCellWrite
      || noteClusterWriting.current || connectorStepWriting.current || gridAreaWriting.current || imageCropFlight.current || connectorAttachmentFlight.current
      || connectorAttachmentBusy) return;
    const tableCopy = tableCopyAttempt.current;
    if (tableCopy) { if (tableCopy.timer === undefined) sendTableCopy(tableCopy); return; }
    if (tableCopyLookup.current) return;
    if (entry.copiedStyle && (!replication.current.allowed || !sync.ready || breakoutNavigation.current)) {
      setNotice('Le rétablissement du style exige un accès courant à la copie du tableau.');
      return;
    }
    if (entry.layerStep) { changeLayerStepHistory(entry, 'redo'); return; }
    if (entry.noteCluster) { void changeNoteClusterHistory(entry, 'redo'); return; }
    if (entry.stickyLockBatch) {
      if ((entry.afterRevision ?? 0) <= sync.revision) changeStickyLockHistory(entry, 'redo');
      return;
    }
    if (entry.stickyUnlockAll) {
      if ((entry.afterRevision ?? 0) <= sync.revision) void changeStickyUnlockAll('redo', entry);
      return;
    }
    if (entry.tableIndependentCopy) { void changeTableIndependentCopy('redo', entry.tableIndependentCopy.objectId, entry); return; }
    if (entry.imageCrop) { void changeImageCropHistory(entry, 'redo'); return; }
    if (entry.gridArea) {
      if ((entry.afterRevision ?? 0) <= sync.revision) void changeGridAreaHistory(entry, 'redo');
      return;
    }
    if (entry.connectorStep) { void changeConnectorStepHistory(entry, 'redo'); return; }
    if (entry.connectorAttachment) {
      void writeConnectorAttachment(entry.connectorAttachment.connectorId, { action: 'redo', previousRequestId: entry.connectorAttachment.requestId }, { history: entry });
      return;
    }
    if (entry.objectConversion) {
      if ((entry.afterRevision ?? 0) <= sync.revision) {
        void convertSelectedObject(entry.objectConversion.objectId, entry.objectConversion.type, { direction: 'redo', history: entry });
      }
      return;
    }
    if (entry.workshopShapeCopy) {
      void duplicateWorkshopShape(entry.workshopShapeCopy.sourceIds, entry.workshopShapeCopy.observedRevision, { redo: entry });
      return;
    }
    if (entry.richText) { void changeRichTextHistory(entry, 'redo'); return; }
    if (entry.richCell) { void changeRichCellHistory(entry, 'redo'); return; }
    if (entry.richSelection) { changeRichSelectionHistory(entry, 'redo'); return; }
    let redone = { ...entry, order: ++sync.historyOrder };
    const replayed = entry.redo.map(body => replayOperation(body, members));
    let operations = replayed;
    const creationBatch = entry.atomic && replayed.every(operation => operation.kind === 'create');
    const connectedShape = entry.connectedShape;
    if (connectedShape) {
      const source = sync.objects.get(connectedShape.sourceId);
      if (!sync.connectedShapeActions || !sync.ready || socket.current?.readyState !== WebSocket.OPEN
        || presenting || privateRoundActive || navigationFrame) {
        setNotice('Revenez à l’édition du tableau connecté pour rétablir cette forme.');
        return;
      }
      if (!isConnectedShapeSource(source) || linkedCopyIds.has(source.id) || sync.pendingByObject.has(source.id)) {
        setNotice('La forme d’origine ne peut pas être prolongée.');
        return;
      }
      try {
        operations = connectedShapePair(source, connectedShape.direction, crypto.randomUUID(), crypto.randomUUID())
          .map(object => newOperation({ kind: 'create', object }));
      } catch (error) { setNotice(errorText(error)); return; }
    } else if (creationBatch) {
      const objects = replayed.map(operation => operation.object);
      try {
        operations = copyObjects(objects, clipboardSelectionCenter(objects), { restoreExternalFrameParents: true })
          .map(object => newOperation({ kind: 'create', object }));
      } catch (error) { setNotice(errorText(error)); return; }
    }
    const guarded = operations.length === 1 && (entry.afterRevision !== undefined
      || confirmsSingleOperation(operations[0], getProjectedObject(sync, operationObjectId(operations[0]))));
    const accept = (revision?: number) => {
      if (creationBatch && revision !== undefined) {
        redone = historyForCreationBatch(redone, operations, revision);
      } else if (entry.afterRevision !== undefined && revision !== undefined) {
        redone.afterRevision = revision;
        redone.undo = redone.undo.map(body => body.kind === 'delete' ? { ...body, expectedCreatedRevision: revision } : body);
      }
      setRedoHistory(history => history.filter(candidate => candidate !== entry));
      setUndoHistory(history => [...history, redone].sort((a, b) => a.order - b.order).slice(-50));
    };
    const stickyResize = operations.some(isStickyResize);
    const guardedLayout = stickyResize || operations.some(isFrameDrop) || operations.some(isStickyAppearance)
      || operations.some(isFrameAppearance) || operations.some(isStickySelectionFormat) || operations.some(isImageSizeEdit) || operations.some(isTextResize);
    const retireOnConflict = guarded || Boolean(connectedShape) || guardedLayout || operations.some(op => op.kind === 'update' && op.expectedText !== undefined);
    const reject = retireOnConflict ? (_message?: string, code?: string) => {
      if (code === 'prototype_branch_interrupted' || code === 'prototype_branch_private_workshop' || code === 'text_background_unavailable'
        || code === 'pictogram_unavailable') return;
      if (guardedLayout && (!code || !staleLayoutHistoryCodes.has(code))) return;
      setRedoHistory(history => history.filter(candidate => candidate !== entry));
    } : undefined;
    const completion = { accept, reject, pictogramSeries: entry.pictogramSeries, connectedShape };
    const queued = enqueueOperations(operations, false, entry.atomic ? completion : undefined, guarded ? completion : undefined);
    if (queued && !entry.atomic && !guarded) accept();
    if (!queued && isDiagramMove(operations[0])) setNotice('Rouvrez le tableau en édition pour rétablir ce déplacement.');
  }, [canEdit, changeConnectorStepHistory, changeGridAreaHistory, changeImageCropHistory, changeLayerStepHistory, changeNoteClusterHistory, changeRichTextHistory, changeRichCellHistory, changeRichSelectionHistory,
    connectorAttachmentBusy,
    changeStickyLockHistory, changeStickyUnlockAll, changeTableIndependentCopy, convertSelectedObject, duplicateWorkshopShape, enqueueOperations, linkedCopyIds, members, navigationFrame, sendTableCopy,
    presenting, privateRoundActive, redoHistory, sync, writeConnectorAttachment]);

  async function recoverHistoryObject(entry: HistoryRevision, operationId: string) {
    const draftScope = sync.draftScope;
    if (!canEdit || !sync.ready || !sync.writeAllowed || !draftScope || sync.pendingByObject.has(entry.objectId)) {
      throw new Error('Attendez la synchronisation de l’objet avant de le récupérer.');
    }
    const attempts = recoveryAttempts.current;
    const selection = selectionContext.current;
    const view = viewCenter.current;
    const context = contextWriteSession.current;
    const canReveal = () => context !== undefined && contextWriteSession.current === context
      && selectionContext.current === selection && selection.panel === 'history' && viewCenter.current === view;
    const attempt = attempts.get(operationId) ?? { scope: draftScope, order: ++sync.historyOrder, committed: false, canReveal };
    attempts.set(operationId, attempt);
    const oldest = attempts.keys().next().value;
    if (attempts.size > 100 && oldest) attempts.delete(oldest);
    const path = `/boards/${encodeURIComponent(board.id)}/history/${entry.revision}`;
    for (let tryAgain = true; ; tryAgain = false) {
      try {
        const { op, revision } = await request<{ op: BoardOperation; revision: number }>(path, 'POST', { operationId, draftScope }, AbortSignal.timeout(7500));
        confirmRecovery(op, revision);
        return;
      } catch (error) {
        if (attempt.committed) return;
        if (error instanceof ApiRequestError && error.status < 500) { attempts.delete(operationId); throw error; }
        if (!tryAgain || sync.draftScope !== draftScope) throw error;
      }
    }
  }

  const getSelection = useCallback(() => selectedIds.flatMap(id => {
    const object = getProjectedObject(sync, id);
    return object ? [object] : [];
  }), [selectedIds, sync]);

  const canExportDiagramSelection = canReplicateContent && contentReady && !presenting && !navigationFrame
    && !privateRoundActive && selectedIds.length > 0;
  const diagramExportAvailable = useRef(canExportDiagramSelection);
  useLayoutEffect(() => { diagramExportAvailable.current = canExportDiagramSelection; }, [canExportDiagramSelection]);
  const canReplicateSelection = canEdit && canReplicateContent && status === 'live' && !presenting && !navigationFrame;
  const styleObject = useCallback((object: BoardObject | undefined): object is BoardObject =>
    !!object && (object.type === 'text' || isShape(object)) && !linkedCopyIds.has(object.id), [linkedCopyIds]);

  const selectionReplicationAccess = useCallback(() => {
    const { draftScope: scope, ready, writeAllowed, terminal } = sync;
    const access = replication.current;
    const proof = organizationProofDeadline.current;
    if (proof && (proof.monotonic <= performance.now() || proof.wall <= Date.now())) return null;
    if (!canReplicateSelection || !scope || !ready || !writeAllowed || terminal || !access.allowed || breakoutNavigation.current
      || (access.role !== 'owner' && access.role !== 'editor') || socket.current?.readyState !== WebSocket.OPEN) return null;
    return { scope, epoch: access.epoch };
  }, [canReplicateSelection, sync]);

  const copySelectionStyle = useCallback(() => {
    const access = selectionReplicationAccess();
    if (!access || selectedIds.length !== 1) return;
    const source = getProjectedObject(sync, selectedIds[0]);
    if (!styleObject(source)) return;
    const style = copyBoardObjectStyle(source, background);
    if (!style) return;
    setStyleClipboard({ style, ...access });
    setNotice('Style copié.');
  }, [background, selectedIds, selectionReplicationAccess, styleObject, sync]);

  const applySelectionStyle = useCallback(() => {
    const access = selectionReplicationAccess();
    if (!access || !styleClipboard || styleClipboard.scope !== access.scope || styleClipboard.epoch !== access.epoch) return;
    const operations: BoardOperation[] = [];
    for (const id of selectedIds) {
      const target = getProjectedObject(sync, id);
      if (!styleObject(target) || target.locked) continue;
      const patch = boardStylePatch(styleClipboard.style, target, background);
      if (!patch) continue;
      if (operations.length === 200) { setNotice('Appliquez le style à 200 objets au maximum à la fois.'); return; }
      operations.push(newOperation({ kind: 'update', objectId: target.id, patch }));
    }
    if (!operations.length) return;
    enqueueOperations(operations, true, { styleBackground: background, accept: () => setNotice('Style appliqué.') });
  }, [background, enqueueOperations, selectedIds, selectionReplicationAccess, styleClipboard, styleObject, sync]);

  const copySelectionTextStyle = useCallback((style: BoardRichTextStyleSample) => {
    const access = selectionReplicationAccess();
    if (!access) return;
    setTextStyleClipboard({ style, ...access });
    setNotice('Style du texte copié.');
  }, [selectionReplicationAccess]);

  const readSelectionTextStyle = useCallback(() => {
    const access = selectionReplicationAccess();
    if (access && textStyleClipboard?.scope === access.scope && textStyleClipboard.epoch === access.epoch) return textStyleClipboard.style;
  }, [selectionReplicationAccess, textStyleClipboard]);

  const closeNoteSummary = useCallback(() => {
    setNoteSummary(undefined);
    setDialog(null);
  }, []);

  function openNoteSummary(origin?: HTMLButtonElement) {
    const access = selectionReplicationAccess();
    const notes = access && confirmedSummaryNotes(sync, selectedIds);
    if (!access || !notes?.some(note => note.text?.trim())) return;
    noteSummaryOrigin.current = origin ?? boardOptionsButton.current;
    setNoteSummary({ ...access, ids: [...selectedIds], notes });
    setDialog('note-summary');
  }

  function readNoteSummaryAccess() {
    const access = selectionReplicationAccess();
    return access && noteSummary?.scope === access.scope && noteSummary.epoch === access.epoch ? access : null;
  }

  function resolveNoteSummarySources() {
    const original = noteSummary?.ids;
    if (!original || original.length !== selectedIds.length || !original.every((id, index) => id === selectedIds[index])) return undefined;
    return confirmedSummaryNotes(sync, selectedIds);
  }

  function refreshNoteSummary() {
    const access = readNoteSummaryAccess();
    if (!access) { closeNoteSummary(); return; }
    const notes = resolveNoteSummarySources();
    if (notes) setNoteSummary({ ...access, ids: [...selectedIds], notes });
  }

  function openNoteSummarySource(id: string) {
    if (!readNoteSummaryAccess()) { closeNoteSummary(); return; }
    const notes = resolveNoteSummarySources();
    if (!notes || !notes.every((note, index) => note === noteSummary?.notes?.[index])) return;
    if (notes.some(note => note.id === id) && selectAndCenter(id)) closeNoteSummary();
  }

  function openNoteCluster(origin?: HTMLButtonElement) {
    noteClusterOrigin.current = origin ?? boardOptionsButton.current;
    noteClusterPreviewBinding.current = undefined;
    setNoteClusterIds([...selectedIds]);
    setDialog('note-cluster');
  }

  function noteClusterScope() {
    const scope = sync.draftScope;
    if (!canEdit || !scope || !sync.writeAllowed || status !== 'live' || presenting || navigationFrame ||
      noteClusterIds.some(id => sync.pendingByObject.has(id))) {
      throw new Error('Attendez la synchronisation des notes sélectionnées.');
    }
    return scope;
  }

  async function previewNoteCluster<E extends NoteClusterEndpoint>(endpoint: E, input: NoteClusterTransport[E]['input'], signal: AbortSignal) {
    const draftScope = noteClusterScope();
    const { preview } = await request<{ preview: NoteClusterTransport[E]['preview'] }>(`${noteClusterPath}/${endpoint}/preview`, 'POST',
      { ...input, draftScope, noteIds: noteClusterIds }, signal, { 'X-MonApp-Account': user.id });
    signal.throwIfAborted();
    noteClusterPreviewBinding.current = { requestId: input.requestId, draftScope, endpoint };
    return preview;
  }

  async function applyNoteCluster<E extends NoteClusterEndpoint>(endpoint: E, input: NoteClusterTransport[E]['input'] & { previewToken: string }) {
    const draftScope = noteClusterScope();
    const binding = noteClusterPreviewBinding.current;
    if (binding?.draftScope !== draftScope || binding.endpoint !== endpoint || binding.requestId !== input.requestId) {
      throw new ApiRequestError(409, 'Le regroupement doit être prévisualisé avec les droits actuels.');
    }
    const order = ++sync.historyOrder;
    const receipt = await writeNoteCluster(endpoint, '', { ...input, noteIds: noteClusterIds }, draftScope);
    if (sync.draftScope !== draftScope || sync.terminal) return;
    const entry: HistoryEntry = { undo: [], redo: [], atomic: false, order, afterRevision: receipt.lastRevision,
      noteCluster: { requestId: receipt.requestId, draftScope, endpoint } };
    setUndoHistory(history => [...history, entry].sort((a, b) => a.order - b.order).slice(-50));
    setRedoHistory([]);
    setPlacedNoteCluster(receipt);
    setNotice(noteClusterNotice[endpoint]);
  }

  const executeArrangement = useCallback((action: Arrangement) => {
    if (!canEdit || !selectedIds.length || pendingLayerStep(sync)) return;
    const boardObjects = projectObjects(sync);
    const selection = selectionWithGroups(boardObjects, selectedIds);
    if (selection.length > 200) { setNotice('Sélectionnez au maximum 200 objets pour les organiser.'); return; }
    if (selection.some(object => object.locked)) { setNotice('Déverrouillez tous les objets de la sélection pour les organiser.'); return; }
    if (action === 'group' && selection.some(object => object.rotationActive === true)) {
      setNotice('Remettez les formes à zéro degré avant de les grouper.');
      return;
    }
    try {
      const operations = arrange(boardObjects, selection, action).map(change => newOperation({ kind: 'update', ...change }));
      if (!isPackingArrangement(action)) { enqueueAtomic(operations); return; }
      if (!operations.length) { setNotice('Aucun objet à déplacer pour ce rangement.'); return; }
      enqueueOperations(operations, true, { waitForCommit: true, accept: () => setNotice('Sélection rangée.') });
    } catch (failure) { setNotice(errorText(failure)); }
  }, [canEdit, enqueueAtomic, enqueueOperations, selectedIds, sync]);

  const createObjects = useCallback((newObjects: BoardObject[], textFormats?: ClipboardScene['textFormats'],
    gridAreas?: ClipboardScene['gridAreas'], noteDrag?: NoteDragProof) => {
    if (!canEdit || sync.terminal || !newObjects.length) return false;
    const operations = newObjects.map(object => newOperation({ kind: 'create', object }));
    const selectCreatedObjects = () => {
      onSelection(newObjects.map(object => object.id));
      setTool('select');
    };
    const selectionBatch = noteDrag || textFormats?.length || gridAreas?.length || containsStickySketch(newObjects);
    if (selectionBatch || operations.some(usesCompoundPrototype)) {
      const context = selectionContext.current;
      return enqueueOperations(operations, true, { accept: () => {
        if (selectionContext.current === context) selectCreatedObjects();
      }, ...(selectionBatch && { richSelection: { kind: 'create', noteDrag, scene: {
        objects: newObjects, textFormats: textFormats ?? [], ...(gridAreas?.length && { gridAreas }),
      } } }) });
    }
    if (!enqueueOperations(operations)) return false;
    selectCreatedObjects();
    return true;
  }, [canEdit, enqueueOperations, onSelection, sync]);

  function createTableFromNotes() {
    const access = selectionReplicationAccess();
    const notes = access && confirmedSummaryNotes(sync, selectedIds);
    if (!access || !notes || cursorChatPrivate.current) return;
    try {
      const right = Math.max(...notes.map(note => note.x + note.w));
      const top = Math.min(...notes.map(note => note.y));
      const grid = tableFromNotes(notes, { x: 0, y: 0 });
      grid.x = right + 56;
      grid.y = top;
      const current = selectionReplicationAccess();
      if (current?.scope !== access.scope || current?.epoch !== access.epoch || cursorChatPrivate.current) return;
      if (!createObjects([grid])) throw new Error('La grille n’a pas pu être ajoutée. Attendez la synchronisation et réessayez.');
      resumeNavigation();
      setCameraCommand(command => ({ action: 'center', bounds: grid, token: (command?.token ?? 0) + 1 }));
    } catch (error) { setNotice(errorText(error)); }
  }

  function createWireframe(kind: WireframeKind) {
    if (!workshopToolAllowed('shapes')) { setWireframeError(workshopToolUnavailable); return; }
    if (!canEdit || presenting || sync.terminal) return;
    setWireframeError('');
    if (navigationFrame?.locked) {
      setWireframeError('Ce cadre d’atelier est verrouillé.');
      return;
    }
    const screen = kind === 'desktop' || kind === 'tablet' || kind === 'phone';
    const selected = selectedIds.length === 1 ? getProjectedObject(sync, selectedIds[0]) : undefined;
    const selectedFrame = selected?.type === 'frame' ? selected
      : selected?.frameParentId ? getProjectedObject(sync, selected.frameParentId) : undefined;
    const target = navigationFrame ?? (screen ? undefined : selectedFrame);
    const parent = target?.type === 'frame' && !target.locked ? target : undefined;
    const offset = (objects.length % 9) * 12;
    const center = parent ? { x: parent.x + parent.w / 2, y: parent.y + parent.h / 2 } : getViewCenter();
    if (!parent) { center.x += offset; center.y += offset; }
    const { objects: inserted, bounds } = wireframeObjects(kind, center, { parentFrameId: parent?.id });
    if (navigationFrame && (bounds.x < navigationFrame.x || bounds.y < navigationFrame.y
      || bounds.x + bounds.w > navigationFrame.x + navigationFrame.w || bounds.y + bounds.h > navigationFrame.y + navigationFrame.h)) {
      setWireframeError('Choisissez un composant qui tient dans le cadre d’atelier.');
      return;
    }
    const operations = inserted.map(object => newOperation({ kind: 'create', object }));
    if (!enqueueAtomic(operations)) {
      setWireframeError('La maquette n’a pas pu être ajoutée. Réessayez après la synchronisation.');
      return;
    }
    resumeNavigation();
    onSelection(inserted.map(object => object.id));
    setTool('select');
    setCameraCommand(current => ({ action: screen ? 'focus' : 'center', bounds, token: (current?.token ?? 0) + 1 }));
    setDialog(null);
    if (wireframeTrigger.current) requestAnimationFrame(focusBoardSurface);
  }

  async function createStickyBatch(submission: StickyBatchSubmission) {
    const count = submission.mode === 'lines' ? submission.notes.length : submission.layout.cells.length;
    if (!stickyBatchModule || !canEdit || presenting || !count) {
      throw new Error('Le tableau doit être ouvert en édition pour ajouter des notes.');
    }
    const center = getViewCenter();
    const { bounds, objects: newNotes } = submission.mode === 'lines'
      ? stickyBatchModule.stickyBatchPlacement(submission.notes, center, color, navigationFrame)
      : stickyBatchModule.stickyCellBatchPlacement(submission.layout, center, color, navigationFrame);
    const operations = newNotes.map(object => newOperation({ kind: 'create', object }));
    await new Promise<void>((resolve, reject) => {
      if (!enqueueOperations(operations, true, {
        accept: () => resolve(),
        reject: message => reject(new Error(message || 'Les notes n’ont pas pu être ajoutées.')),
      })) reject(new Error('Le tableau n’est pas prêt à recevoir les notes. Réessayez après la synchronisation.'));
      else {
        resumeNavigation();
        onSelection(newNotes.map(note => note.id));
        setTool('select');
        setCameraCommand(current => ({ action: 'center', bounds, token: (current?.token ?? 0) + 1 }));
      }
    });
    setNotice(count === 1 ? 'Note créée.' : `${count} notes créées.`);
  }

  async function insertBoardDiagram(scene: BoardObject[]) {
    if (!boardDiagramModule || !canInsertDiagram || !scene.length || scene.length > boardDiagramModule.boardDiagramLimit) {
      throw new Error('Choisissez un diagramme compatible sur un tableau ouvert en édition.');
    }
    const index = new Map(scene.map(object => [object.id, object]));
    const boxes = scene.map(object => isConnectionLine(object) ? connectionLineBounds(object, index) : object);
    const x = Math.min(...boxes.map(box => box.x));
    const y = Math.min(...boxes.map(box => box.y));
    const w = Math.max(...boxes.map(box => box.x + box.w)) - x;
    const h = Math.max(...boxes.map(box => box.y + box.h)) - y;
    const assigned = breakoutSession?.lockNavigation && breakoutSession.frameId;
    const parent = navigationFrame && getProjectedObject(sync, navigationFrame.id);
    if (assigned && (!parent || parent.type !== 'frame' || parent.locked || w > parent.w || h > parent.h)) {
      throw new Error('Le diagramme doit tenir dans le cadre d’atelier déverrouillé.');
    }
    const center = parent ? { x: parent.x + parent.w / 2, y: parent.y + parent.h / 2 } : getViewCenter();
    const bounds = { x: center.x - w / 2, y: center.y - h / 2, w, h };
    const placed = scene.map(object => ({ ...object, x: bounds.x + (object.x - x), y: bounds.y + (object.y - y),
      ...(parent && object.frameParentId == null && { frameParentId: parent.id }) }));
    const scope = sync.draftScope;
    const operations = placed.map(object => newOperation({ kind: 'create', object }));
    if (dialog === 'board-drawio' && new TextEncoder().encode(atomicBatchMessage('00000000-0000-0000-0000-000000000000', operations, scope)).byteLength > atomicLifecycleMessageLimit) {
      throw new Error('La page dépasse la taille de 512 Kio autorisée pour une insertion.');
    }
    await new Promise<void>((resolve, reject) => {
      if (!enqueueOperations(operations, true, {
        accept: () => resolve(),
        reject: message => reject(new Error(message || 'Le diagramme n’a pas pu être inséré.')),
      })) reject(new Error('Le tableau n’est pas prêt à recevoir le diagramme. Réessayez après la synchronisation.'));
    });
    if (sync.terminal || !sync.writeAllowed || sync.draftScope !== scope) return;
    resumeNavigation();
    onSelection(placed.map(object => object.id));
    setTool('select');
    setCameraCommand(current => ({ action: 'focus', bounds, token: (current?.token ?? 0) + 1 }));
    setNotice(dialog === 'org-chart' ? 'Organigramme ajouté.' : dialog === 'board-drawio' ? 'Page Draw.io insérée.' : 'Diagramme ajouté.');
    setDialog(null);
  }

  async function insertWordDocument(text: string) {
    if (!canInsertWordDocument || !sync.ready || socket.current?.readyState !== WebSocket.OPEN || cursorChatPrivate.current) {
      throw new Error('Choisissez un tableau ouvert en édition pour importer ce document.');
    }
    const w = 405;
    const h = 300;
    const parent = navigationFrame && getProjectedObject(sync, navigationFrame.id);
    if (navigationFrame && (!parent || parent.type !== 'frame' || parent.locked || parent.w < w || parent.h < h)) {
      throw new Error('Le document doit tenir dans le cadre d’atelier déverrouillé.');
    }
    const center = parent ? { x: parent.x + parent.w / 2, y: parent.y + parent.h / 2 } : getViewCenter();
    const bounds = { x: center.x - w / 2, y: center.y - h / 2, w, h };
    const object: BoardObject = { id: crypto.randomUUID(), type: 'document', text, ...bounds,
      ...(parent && { frameParentId: parent.id }) };
    const scope = sync.draftScope;
    const operation = newOperation({ kind: 'create', object });
    await new Promise<void>((resolve, reject) => {
      if (!enqueueOperations([operation], true, undefined, {
        accept: () => resolve(),
        reject: message => reject(new Error(message || 'Le document n’a pas pu être ajouté.')),
      })) reject(new Error('Le tableau n’est pas prêt à recevoir le document. Réessayez après la synchronisation.'));
    });
    if (sync.terminal || !sync.writeAllowed || sync.draftScope !== scope) return;
    resumeNavigation();
    onSelection([object.id]);
    setTool('select');
    setCameraCommand(current => ({ action: 'center', bounds, token: (current?.token ?? 0) + 1 }));
    setNotice('Document importé.');
  }

  function createPlanningCard(status: CardStatus, name = 'Carte') {
    const view = getViewCenter();
    const offset = (objects.length % 12) * 13;
    const id = crypto.randomUUID();
    return createObjects([{ id, type: 'card', x: view.x - 114 + offset, y: view.y - 62 + offset,
      w: 228, h: 125, text: name, cardStatus: status }]) ? id : null;
  }

  const cardLookup = useMemo(() => ({ get: (id: string) => getProjectedObject(sync, id) }), [sync]);

  function placeCardMirror(object: BoardObject) {
    const current = cardLookup.get(object.id);
    const source = isCardMirror(current) ? cardMirrorSource(current, cardLookup) : current;
    if (!canEdit || !current || !isPlanningCard(source)) return;
    const id = crypto.randomUUID();
    if (createObjects([{ id, type: 'card', cardMirrorOf: source.id, x: current.x + current.w + 40, y: current.y + 16,
      w: current.w, h: current.h }])) selectAndCenter(id);
  }

  const rememberStickyDimensions = useCallback((width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    confirmedStickySize.current = { w: width, h: height };
    saveStickySize(user.id, initialBoard.id, { w: width, h: height });
  }, [initialBoard.id, user.id]);

  const enqueueCanvasOperation = useCallback((operation: BoardOperation, localIntent?: 'sticky-resize') => {
    if (localIntent === 'sticky-resize' && operation.kind === 'update') {
      const note = getProjectedObject(sync, operation.objectId);
      if (note?.type !== 'sticky' || note.locked || linkedCopyIds.has(note.id)) return false;
      return enqueueOperations([operation], true, undefined, { accept: () => {
        const committed = sync.objects.get(operation.objectId);
        if (committed?.type !== 'sticky') return;
        rememberStickyDimensions(operation.patch.w ?? committed.w, operation.patch.h ?? committed.h);
      } });
    }
    if (operation.kind === 'update' && operation.patch.text !== undefined) {
      if (linkedCopyIds.has(operation.objectId)) return false;
      const mirror = cardLookup.get(operation.objectId);
      if (isCardMirror(mirror)) {
        const source = cardMirrorSource(mirror, cardLookup);
        if (!source || source.locked || mirror.locked || Object.keys(operation.patch).length !== 1) return false;
        return enqueue({ ...operation, objectId: source.id });
      }
    }
    return enqueue(operation);
  }, [cardLookup, enqueue, enqueueOperations, linkedCopyIds, rememberStickyDimensions, sync]);

  const getStickySizeForDoubleClick = useCallback(() => confirmedStickySize.current ?? readStickySize(user.id, initialBoard.id),
    [initialBoard.id, user.id]);

  const appendSticky = useCallback<NonNullable<CanvasProps['appendSticky']>>(async (sourceId, savedText, signal) => {
    const scope = richTextView.current;
    const draftScope = sync.draftScope;
    const connection = socket.current;
    const selection = selectionContext.current;
    const writeContext = contextWriteSession.current;
    const stillCurrent = () => !signal.aborted && connection?.readyState === WebSocket.OPEN && socket.current === connection
      && richTextView.current === scope && Boolean(scope.scope && scope.scope === richTextScopeKey(sync))
      && writeContext !== undefined && contextWriteSession.current === writeContext
      && sync.ready && sync.writeAllowed && !sync.terminal && !cursorChatPrivate.current && !breakoutNavigation.current
      && selectionContext.current === selection && selection.selectedIds.length === 1 && selection.selectedIds[0] === sourceId;
    const source = sync.objects.get(sourceId);
    if (!draftScope || !stillCurrent() || source?.type !== 'sticky' || source.locked || linkedCopyIds.has(sourceId)
      || (source.text ?? '') !== savedText || sync.pendingByObject.has(sourceId)) return undefined;
    const parent = source.frameParentId ? sync.objects.get(source.frameParentId) : undefined;
    if (isGridArea(parent)) return undefined;
    const pending = pendingStickyFollowers.current;
    const previous = pending.get(sourceId);
    if (previous?.scope === draftScope) {
      if (sync.pending.has(previous.operationId)) {
        if (previous.sourceText !== savedText || !await waitForStickyCreation(sync, previous.operationId, signal) || !stillCurrent()) return undefined;
      }
      const confirmed = sync.objects.get(previous.noteId);
      if (previous.sourceText === savedText && confirmed?.type === 'sticky'
        && (confirmed.locked || linkedCopyIds.has(confirmed.id) || (confirmed.text ?? '') !== ''
          || sync.richTextFormats.has(confirmed.id) || sync.pendingByObject.has(confirmed.id))) return undefined;
      pending.delete(sourceId);
      if (previous.sourceText === savedText) {
        return confirmed?.type === 'sticky' && !confirmed.locked && !linkedCopyIds.has(confirmed.id) ? confirmed : undefined;
      }
    }

    const gap = 24;
    let x = source.x + source.w + gap;
    const neighbours = projectObjects(sync).filter(object => object.id !== sourceId && object.type !== 'frame'
      && object.y < source.y + source.h && object.y + object.h > source.y && object.x + object.w + gap > x)
      .sort((a, b) => a.x - b.x);
    for (const neighbour of neighbours) {
      if (neighbour.x >= x + source.w + gap) break;
      x = Math.max(x, neighbour.x + neighbour.w + gap);
    }
    const frameParentId = parent?.type === 'frame' && !parent.locked && x >= parent.x && source.y >= parent.y
      && x + source.w <= parent.x + parent.w && source.y + source.h <= parent.y + parent.h ? parent.id : undefined;
    const note: BoardObject = { ...canvasModule.createCanvasSticky({ x, y: source.y }, source.color ?? color),
      w: source.w, h: source.h, fill: source.fill, stroke: source.stroke, strokeWidth: source.strokeWidth, shape: source.shape, textColor: source.textColor,
      fontWeight: source.fontWeight, fontStyle: source.fontStyle, textAlign: source.textAlign, fontSize: source.fontSize,
      ...(frameParentId && { frameParentId }) };
    const operation = newOperation({ kind: 'create', object: note });
    const attempt: StickyFollower = { scope: draftScope, sourceText: savedText, operationId: operation.id, noteId: note.id };
    return new Promise<BoardObject | undefined>(resolve => {
      let awaiting = true;
      const finish = (next?: BoardObject) => {
        if (!awaiting) return;
        awaiting = false;
        window.clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
        resolve(next);
      };
      const abort = () => finish();
      const release = () => { if (pending.get(sourceId) === attempt) pending.delete(sourceId); };
      const timeout = window.setTimeout(abort, 8000);
      signal.addEventListener('abort', abort, { once: true });
      pending.set(sourceId, attempt);
      if (!enqueueOperations([operation], true, undefined, { notifyScopeLoss: true, waitForCommit: true,
        accept: () => {
          const next = awaiting && stillCurrent() ? sync.objects.get(note.id) : undefined;
          // A receipt that arrives after the editor has left is available to the next explicit attempt.
          if (next) release();
          finish(next);
        },
        reject: () => { release(); finish(); },
      })) { release(); finish(); }
    });
  }, [canvasModule, color, enqueueOperations, linkedCopyIds, sync]);

  const prepareGridStickyFollower = useCallback<NonNullable<CanvasProps['prepareGridStickyFollower']>>((sourceId, areaId, savedText, observedRevision) => {
    const scope = gridAreaScope();
    const connection = socket.current;
    const selection = selectionContext.current;
    const view = richTextView.current;
    const writeContext = contextWriteSession.current;
    const pending = pendingGridStickyFollowers.current;
    const previous = pending.get(sourceId);
    const source = sync.objects.get(sourceId);
    const area = sync.objects.get(areaId);
    const unavailable = (message: string) => async () => { throw new Error(message); };
    if (!scope || !sync.gridAreaNoteCreation || source?.type !== 'sticky' || source.frameParentId !== areaId || !isGridArea(area)) {
      return unavailable('La zone ou le post-it a changé.');
    }
    const nextNoteAppearance = (note: BoardObject) => ({
      color: note.fill ?? note.color ?? '#fff1a5',
      ...(sync.gridAreaNoteAppearance ? gridNoteAppearance(note)
        : sync.gridAreaRoundNotes && note.w === note.h && note.shape === 'ellipse' ? { shape: 'ellipse' as const } : {}),
    });
    let follower: GridStickyFollower;
    if (previous?.scope === scope && previous.areaId === areaId) {
      follower = previous;
    } else {
      if (previous?.scope === scope && !previous.receipt) {
        return unavailable('Retrouvez la note suivante de la tentative précédente avant d’en ajouter une autre.');
      }
      const index = area.gridArea.noteIds.indexOf(sourceId);
      if (index < 0 || area.locked || source.locked || linkedCopyIds.has(sourceId)) return unavailable('La zone ou le post-it est indisponible.');
      if (area.gridArea.noteIds.length >= gridAreaLimit) return unavailable('Cette zone en grille est pleine.');
      const appearance = nextNoteAppearance(source);
      const note = { ...canvasModule.createCanvasSticky(source, appearance.color), ...appearance, w: source.w, h: source.h };
      try {
        const plan = gridAreaPlan(sync.objects, observedRevision, { kind: 'create-note', source: area, note, index: index + 1, observedRevision });
        if (!plan) return unavailable('La zone a changé.');
        follower = { scope, areaId, requestId: crypto.randomUUID(), noteId: note.id, plan };
      } catch (error) {
        return unavailable(errorText(error));
      }
    }

    return async signal => {
      const currentContext = () => connection?.readyState === WebSocket.OPEN && socket.current === connection
        && richTextView.current === view && writeContext !== undefined && contextWriteSession.current === writeContext
        && gridAreaScope() === scope && sync.gridAreaNoteCreation;
      const stillCurrent = () => !signal.aborted && currentContext()
        && selectionContext.current === selection && selection.selectedIds.length === 1 && selection.selectedIds[0] === sourceId;
      const release = () => { if (pending.get(sourceId) === follower) pending.delete(sourceId); };
      if (!stillCurrent()) return undefined;
      const saved = sync.objects.get(sourceId);
      if (saved?.type !== 'sticky' || saved.frameParentId !== areaId || saved.locked || saved.text !== savedText
        || linkedCopyIds.has(sourceId) || sync.pendingByObject.has(sourceId)) {
        throw new Error('La source a changé.');
      }
      if (!follower.receipt) {
        const planned = follower.plan.notes.find(item => item.id === follower.noteId)?.create;
        if (follower.order === undefined && planned
          && JSON.stringify(gridNoteAppearance(planned)) !== JSON.stringify(gridNoteAppearance(nextNoteAppearance(saved)))) {
          throw new Error('L’apparence du post-it a changé. Reprenez l’enchaînement depuis cette note.');
        }
        if (gridAreaWriting.current) throw new Error('Attendez la confirmation de la zone, puis réessayez.');
        const order = follower.order ??= ++sync.historyOrder;
        pending.set(sourceId, follower);
        let receipt: GridAreaReceipt;
        try {
          receipt = await writeGridArea(follower.plan, scope, follower.requestId, stillCurrent);
        } catch (error) {
          const code = error instanceof ApiRequestError && error.details && typeof error.details === 'object' && 'code' in error.details
            ? error.details.code : undefined;
          if (gridAreaScope() === scope && (code === 'grid_area_changed' || code === 'object_locked')) release();
          if (error instanceof Error && error.message === gridNoteAppearanceUnavailable) throw error;
          if (!(error instanceof ApiRequestError) || error.status >= 500) {
            throw new Error('La création de la note suivante reste à confirmer. Réessayez depuis cette note pour la retrouver.');
          }
          throw error;
        }
        if (pending.get(sourceId) !== follower || sync.draftScope !== scope || !sync.writeAllowed || sync.terminal) return undefined;
        if (receipt.id !== follower.requestId || receipt.noteChange?.id !== follower.noteId || receipt.noteChange.kind !== 'create') {
          throw new Error('La création de la note suivante n’a pas pu être confirmée.');
        }
        follower.receipt = receipt;
        recordGridAreaHistory(receipt, scope, order);
      }

      const { lastRevision, noteChange } = follower.receipt;
      if (stillCurrent() && sync.revision < lastRevision) {
        await new Promise<void>(resolve => {
          const finish = () => {
            window.clearTimeout(timeout);
            signal.removeEventListener('abort', finish);
            if (gridStickyCommit.current === onCommit) gridStickyCommit.current = undefined;
            resolve();
          };
          const onCommit = () => { if (sync.revision >= lastRevision || !stillCurrent()) finish(); };
          const timeout = window.setTimeout(finish, 8000);
          gridStickyCommit.current = onCommit;
          signal.addEventListener('abort', finish, { once: true });
        });
      }
      if (!stillCurrent()) return undefined;
      const confirmedNote = () => {
        const next = sync.objects.get(follower.noteId);
        const grid = sync.objects.get(areaId);
        if (!currentContext() || pending.get(sourceId) !== follower || sync.revision < lastRevision || follower.replaced
          || follower.createdRevision !== noteChange?.createdRevision || sync.objects.get(sourceId)?.frameParentId !== areaId
          || !isGridArea(grid) || !grid.gridArea.noteIds.includes(follower.noteId)
          || next?.type !== 'sticky' || next.frameParentId !== areaId || next.locked || next.text !== ''
          || sync.richTextFormats.has(next.id) || richTextLinkedCopies.current.has(next.id) || sync.pendingByObject.has(next.id)) return undefined;
        return next;
      };
      const note = confirmedNote();
      if (!note) {
        release();
        throw new Error('La note suivante est confirmée. Ouvrez-la dans la grille si elle est encore disponible.');
      }
      return { note, revision: lastRevision, consume: () => {
        const valid = confirmedNote() !== undefined;
        release();
        return valid;
      } };
    };
  }, [canvasModule, gridAreaScope, linkedCopyIds, recordGridAreaHistory, sync, writeGridArea]);

  function updateKanbanCard(id: string, patch: CardUpdate) {
    const card = getProjectedObject(sync, id);
    return canEdit && isPlanningCard(card) && !card.locked && enqueue(newOperation({ kind: 'update', objectId: id, patch,
      ...(hasCardDates(patch) ? { expectedCardDates: cardDates(card) } : {}) }));
  }

  function updateTimelineDates(id: string, dates: CardDates, expectedCardDates: CardDates, completion: PendingCompletion) {
    const card = getProjectedObject(sync, id);
    return canEdit && isPlanningCard(card) && !card.locked && enqueueOperations([
      newOperation({ kind: 'update', objectId: id, patch: dates, expectedCardDates }),
    ], true, undefined, completion);
  }

  function updateTableCard(id: string, edit: CardTableEdit, completion: PendingCompletion) {
    const card = getProjectedObject(sync, id);
    if (!canEdit || !isPlanningCard(card) || card.locked) return false;
    const fields = edit.field === 'title' ? { patch: { text: edit.next }, expectedText: edit.before }
      : edit.field === 'description' ? { patch: { cardDescription: edit.next }, expectedCardDetails: { cardDescription: edit.before } }
        : { patch: { cardEstimate: edit.next }, expectedCardDetails: { cardEstimate: edit.before } };
    return enqueueOperations([newOperation({ kind: 'update', objectId: id, ...fields })], true, undefined, completion);
  }

  function assignTableCard(id: string, userId: string | null, completion: PendingCompletion) {
    const card = getProjectedObject(sync, id);
    if (!canEdit || !isPlanningCard(card) || card.locked) return false;
    return enqueueOperations([newOperation({ kind: 'update', objectId: id, patch: { cardAssigneeId: userId } })],
      true, undefined, completion);
  }

  function openCardTable(cardId?: string) {
    const card = cardId ? cardLookup.get(cardId) : undefined;
    setTableCardId(isCardMirror(card) ? card.cardMirrorOf : cardId);
    setDialog('card-table');
  }

  function openTextFormat(object: BoardObject, trigger: HTMLElement | null) {
    if (object.type !== 'document' && object.type !== 'code' && object.type !== 'chart') return;
    formatOrigin.current = trigger;
    documentEditIdentity.current = object.type === 'document' ? { id: object.id, incarnation: {} } : undefined;
    setFormatId(object.id);
    setDialog(object.type === 'code' ? 'code-block' : object.type);
  }

  function getDocumentMergeAnchor(id: string): DocumentMergeAnchor | undefined {
    const identity = documentEditIdentity.current;
    const connection = socket.current;
    const object = sync.objects.get(id);
    const proof = organizationProofDeadline.current;
    if (identity?.id !== id || !connection || connection.readyState !== WebSocket.OPEN || !sync.documentMerges || !sync.ready || sync.terminal
      || !sync.writeAllowed || !sync.draftScope || sync.pendingByObject.has(id) || object?.type !== 'document'
      || object.locked || object.text === undefined || logoutPending.current
      || (proof && (proof.wall <= Date.now() || proof.monotonic <= performance.now()))) return;
    return { text: object.text, revision: sync.revision, incarnation: identity.incarnation, connection, draftScope: sync.draftScope };
  }

  function updateTextFormat(id: string, text: string, expectedText: string | null, completion: PendingCompletion, expectedDocumentRevision?: number) {
    const object = getProjectedObject(sync, id);
    if (!canEdit || !object || !['code', 'document', 'chart', 'table'].includes(object.type) || object.locked) return false;
    return enqueueOperations([newOperation({ kind: 'update', objectId: id, patch: { text }, expectedText,
      ...(expectedDocumentRevision !== undefined && { expectedDocumentRevision }) })], true, undefined, completion);
  }

  function tableResizeAnchor(table: BoardObject, fields: TableFieldState): TableTimelineResizeAnchor | undefined {
    const watch = tableFieldWatch.current;
    const connection = socket.current;
    const proof = organizationProofDeadline.current;
    if (!canEdit || status !== 'live' || logoutPending.current || !sync.ready || sync.terminal || !sync.draftScope || !sync.writeAllowed
      || !sync.tableFieldEdits || sync.pendingByObject.has(table.id) || table.locked || sync.objects.get(table.id) !== table
      || !connection || connection.readyState !== WebSocket.OPEN || watch?.objectId !== table.id || watch.fields !== fields
      || (proof && (proof.wall <= Date.now() || proof.monotonic <= performance.now()))) return;
    return { watch, revision: watch.revision, connection, scope: sync.draftScope };
  }

  function updateTableFormat(id: string, text: string, expectedText: string | null, completion: PendingCompletion, fieldChange?: TableFieldChange) {
    if (!fieldChange) return updateTextFormat(id, text, expectedText, completion);
    const object = getProjectedObject(sync, id);
    if (!canEdit || object?.type !== 'table' || object.locked || status !== 'live' || !sync.tableFieldEdits) return false;
    if (fieldChange.rowLayout !== undefined && !sync.tableRowRelations) return false;
    return enqueueOperations([newOperation({ kind: 'update', objectId: id, patch: { text, tableFields: fieldChange.fields,
      ...(fieldChange.rowLayout !== undefined && { tableRowLayout: fieldChange.rowLayout }) },
      expectedText, expectedTableFields: fieldChange.expected })], true, undefined, completion);
  }

  function openChartGrid(object: BoardObject, trigger: HTMLElement) {
    if (!canEdit || object.type !== 'table') return;
    formatOrigin.current = trigger;
    setFormatId(object.id);
    setDialog('chart-from-grid');
  }

  function changeCardDependency(change: DependencyChange, completion: PendingCompletion) {
    if (!canEdit) return false;
    const existing = 'id' in change ? getProjectedObject(sync, change.id) : undefined;
    const endpoints = 'id' in change ? isCardDependency(existing) ? existing : null : change;
    if (!endpoints || existing?.locked) return false;
    const from = getProjectedObject(sync, endpoints.fromId);
    const to = getProjectedObject(sync, endpoints.toId);
    if (!isPlanningCard(from) || !isPlanningCard(to) || from.locked || to.locked || from.id === to.id) return false;
    const operation = existing
      ? newOperation({ kind: 'delete', objectId: existing.id })
      : newOperation({ kind: 'create', object: createCardDependency(crypto.randomUUID(), from, to) });
    return enqueueOperations([operation], true, undefined, completion);
  }

  const duplicateSelection = useCallback(() => {
    const selection = getSelection();
    if (!canEdit || !selection.length) return;
    const content = selection.some(object => object.type === 'frame')
      ? frameContentSelection(projectObjects(sync), selection.map(object => object.id)) : selection;
    if (content.some(object => object.type === 'table')) {
      if (selection.length === 1 && selection[0].type === 'table') void changeTableIndependentCopy('copy', selection[0].id);
      else setNotice('Pour dupliquer une grille, sélectionnez-la seule.');
      return;
    }
    const sourceIds = selection.map(({ id }) => id);
    const attempt = shapeCopyAttempt.current;
    if (attempt && attempt.input.draftScope === sync.draftScope
      && sourceIds.length === attempt.sourceIds.length && sourceIds.every(id => attempt.sourceIds.includes(id))) {
      setNotice('Confirmez d’abord la commande précédente.');
      return;
    }
    if (!workshopToolAllowed('shapes') && selection.some(({ type }) => isWorkshopShapeTool(type))) {
      const mixed = selection.some(({ type }) => type === 'sticky' || type === 'text');
      if (mixed && !sync.workshopShapeBatchMixed) {
        setNotice('La duplication d’une sélection mixte demande une version du serveur compatible.');
        return;
      }
      if (mixed && selection.some(object => object.type === 'text' && sync.textBackgrounds.has(object.id))) {
        setNotice('Retirez le fond du paragraphe ou excluez-le de la sélection avant de dupliquer en atelier.');
        return;
      }
      if (!selectionReplicationAccess() || selection.length > workshopShapeBatchLimit
        || (mixed && !hasWorkshopMixedTypes(selection))
        || selection.some(object => !(mixed ? isWorkshopMixedCopySource(object) : isWorkshopCopySource(object, selection.length > 1))
          || linkedCopyIds.has(object.id) || sync.pendingByObject.has(object.id))) {
        setNotice(mixed ? 'Sélectionnez des formes simples, des paragraphes ou des post-it sans croquis, avec tous les membres de chaque groupe.'
          : 'Sélectionnez des rectangles ou des ellipses déverrouillés, avec tous les membres de leur groupe.');
        return;
      }
      void duplicateWorkshopShape(sourceIds, scene.observedRevision ?? initialSnapshot.revision, { mixedSelection: mixed });
      return;
    }
    try {
      if (content.some(isGridArea) && gridAreaWriting.current) {
        throw new Error('Attendez la synchronisation de la zone en grille avant de la dupliquer.');
      }
      const portable = selectionWithTextFormats(detachExternalLinks(content, id => getProjectedObject(sync, id)), sync);
      const duplicate = copyClipboardScene(portable, undefined, { shapeLabels: supportsShapeLabels(sync) });
      createObjects(duplicate.objects, duplicate.textFormats, duplicate.gridAreas);
    }
    catch (error) { setNotice(errorText(error)); }
  }, [canEdit, changeTableIndependentCopy, createObjects, duplicateWorkshopShape, getSelection, initialSnapshot.revision, linkedCopyIds, scene.observedRevision,
    selectionReplicationAccess, sync, workshopToolAllowed]);

  function duplicateFrameShell(frame: BoardObject, point?: Point) {
    if (!selectionReplicationAccess() || cursorChatPrivate.current || frame.type !== 'frame' || frame.locked
      || sync.objects.get(frame.id) !== frame || sync.pendingByObject.has(frame.id) || linkedCopyIds.has(frame.id)) return;
    let shell = frame;
    if (isGridArea(frame)) {
      if (!sync.gridAreaCopyBatches || gridAreaWriting.current) {
        setNotice('Attendez la synchronisation de la zone en grille avant de la dupliquer.');
        return;
      }
      const { w, h } = layoutGridArea(frame, []);
      shell = { ...frame, w, h, gridArea: { ...frame.gridArea, noteIds: [] } };
    }
    try {
      const copy = copyClipboardScene({ objects: detachExternalLinks([shell], id => getProjectedObject(sync, id)), textFormats: [] }, point);
      createObjects(copy.objects, copy.textFormats, copy.gridAreas);
    } catch (error) { setNotice(errorText(error)); }
  }

  function prepareFrameShellDrag(frame: BoardObject) {
    const observed = selectionReplicationAccess();
    if (!observed || cursorChatPrivate.current || frame.locked
      || sync.objects.get(frame.id) !== frame || sync.pendingByObject.has(frame.id) || linkedCopyIds.has(frame.id)) return;
    if (isGridArea(frame) && (!sync.gridAreaCopyBatches || gridAreaWriting.current)) return;
    const connection = socket.current;
    const roundEpoch = privateRoundEpoch.current;
    return (point: Point) => {
      const current = selectionReplicationAccess();
      if (current?.scope === observed.scope && current.epoch === observed.epoch && socket.current === connection
        && privateRoundEpoch.current === roundEpoch) {
        duplicateFrameShell(frame, point);
      }
    };
  }

  function prepareObjectDragCopy(sources: BoardObject[]) {
    const observed = selectionReplicationAccess();
    const selection = selectionContext.current;
    const connection = socket.current;
    const epoch = privateRoundEpoch.current;
    const observedRevision = sync.revision;
    const formats = sources.map(source => sync.richTextFormats.get(source.id));
    const current = () => {
      const access = selectionReplicationAccess();
      return Boolean(observed && access?.scope === observed.scope && access.epoch === observed.epoch
        && socket.current === connection && privateRoundEpoch.current === epoch && selectionContext.current === selection
        && !cursorChatPrivate.current && !diagramPresentation.current.local && !diagramPresentation.current.shared
        && !diagramPresentation.current.offerId && sync.noteDragCopies
        && sources.every((source, index) => isDragCopySource(source, sync.objectDragCopies) && workshopCreationAllowed(source.type)
          && sync.objects.get(source.id) === source
          && sync.richTextFormats.get(source.id) === formats[index] && !sync.pendingByObject.has(source.id)
          && sync.richTextAttempt?.op.objectId !== source.id && !getSyncedCopySource(source.id) && !linkedCopyIds.has(source.id)));
    };
    if (!sources.length || sources.length > 200 || !current()) return;
    return { current, place: (translation: Point) => {
      if (!current()) return;
      try {
        const { x, y } = clipboardSelectionCenter(sources);
        const portable = selectionWithTextFormats(sources, sync);
        const copy = copyClipboardScene(portable, {
          x: x + translation.x, y: y + translation.y,
        }, { shapeLabels: supportsShapeLabels(sync) });
        createObjects(copy.objects, copy.textFormats, undefined, { observedRevision, sources: sources.map(source => source.id) });
      } catch (error) { setNotice(errorText(error)); }
    } };
  }

  async function createBreakoutCopies(sourceId: string, count: number) {
    if (board.role !== 'owner' || !canEdit || status !== 'live') throw new Error('Ouvrez le tableau en tant que propriétaire pour préparer les copies.');
    const scene = projectObjects(sync);
    const branch = frameContentSelection(scene, [sourceId]);
    const formatted = branch.some(object => sync.richTextFormats.has(object.id) || sync.richTextAttempt?.op.objectId === object.id);
    const formats = formatted ? selectionWithTextFormats(branch, sync).textFormats : [];
    const { objects: copies, frameIds, textFormats } = buildBreakoutFrameCopies(scene, sourceId, count,
      { textFormats: formats, shapeLabels: supportsShapeLabels(sync) });
    const names = new Map(copies.map(object => [object.id, object.text ?? 'Cadre sans titre']));
    const groups = frameIds.map(frameId => ({ frameId, name: names.get(frameId) ?? 'Cadre sans titre' }));
    const operations = copies.map(object => newOperation({ kind: 'create', object }));
    const richSelection: RichSelectionBatch | undefined = textFormats.length ? {
      kind: 'create', scene: { objects: copies, textFormats },
    } : undefined;
    const packet = atomicBatchMessage(operations[0].id, operations, sync.draftScope, undefined, richSelection);
    if (new TextEncoder().encode(packet).byteLength > atomicLifecycleMessageLimit) {
      throw new Error('Les copies dépassent 512 Kio. Réduisez le nombre de copies ou allégez le cadre à copier.');
    }
    await new Promise<void>((resolve, reject) => {
      if (!enqueueOperations(operations, true, {
        richSelection,
        accept: () => resolve(),
        reject: message => reject(new Error(message || 'Les cadres n’ont pas pu être créés.')),
      })) reject(new Error('Attendez la synchronisation du tableau avant de créer les copies.'));
    });
    return groups;
  }

  async function captureCover(source: string, signal: AbortSignal) {
    if (!canEdit || !sync.ready || sync.pending.size) throw new Error('Attendez la synchronisation du tableau avant de capturer l’aperçu.');
    signal.throwIfAborted();
    const scene = projectObjects(sync);
    const area = canvasArea.current;
    const { x, y, zoom } = viewCenter.current;
    if (source === 'view' && (!area?.clientWidth || !area.clientHeight || zoom <= 0)) throw new Error('La vue du tableau est indisponible.');
    const selectedArea = source === 'area' ? coverRegion : undefined;
    const frame = source === 'view' || source === 'area' ? undefined : scene.find(object => object.id === source && object.type === 'frame' && object.w > 0 && object.h > 0);
    if (source !== 'view' && !frame && !selectedArea) throw new Error('Choisissez une nouvelle zone du tableau.');
    const w = (area?.clientWidth ?? 0) / zoom;
    const h = (area?.clientHeight ?? 0) / zoom;
    const bounds = selectedArea ?? frame ?? { x: x - w / 2, y: y - h / 2, w, h };
    const { image } = await canvasModule.renderBoardPage(frame ? frameContentSelection(scene, [frame.id]) : scene, bounds);
    signal.throwIfAborted();
    return image;
  }

  function closeCover() {
    setDialog(null);
    setCoverAreaMode(null);
    setCoverDraft(undefined);
    setCoverRegion(undefined);
  }

  function beginCoverArea() {
    if (!canEdit || presenting || coverPublishing) return;
    resumeNavigation();
    setFocusOffer(null);
    setCoverAreaMode('pick');
    setDialog(null);
  }

  function reviewCoverArea(area?: BoardCoverRegion) {
    if (area) setCoverRegion(area);
    setCoverAreaMode(area ? 'preview' : null);
    setDialog('cover');
  }

  async function publishCover(image: string | null, expectedTag: string | null, signal: AbortSignal) {
    const started = coverChanges.current;
    setCoverPublishing(true);
    try {
      const { cover } = await request<{ cover: { tag: string } | null }>(`/boards/${encodeURIComponent(board.id)}/cover`, 'PUT',
        { image, expectedTag, draftScope: sync.draftScope }, AbortSignal.any([signal, AbortSignal.timeout(12_000)]), { 'X-MonApp-Account': user.id });
      if (signal.aborted) return;
      if (started === coverChanges.current) setBoard(current => ({ ...current, coverTag: cover?.tag }));
      setNotice(cover ? 'Couverture enregistrée.' : 'Couverture retirée.');
    } finally { setCoverPublishing(false); }
  }

  async function changeBoardClassification(input: ClassificationChange, signal: AbortSignal) {
    if (!canEdit || !sync.draftScope) throw new Error('Reconnectez-vous au tableau pour modifier son niveau.');
    const started = classificationChanges.current;
    setClassificationSaving(true);
    try {
      const { classification } = await request<{ classification: BoardClassification }>(classificationPath, 'PUT',
        { ...input, draftScope: sync.draftScope }, signal, { 'X-MonApp-Account': user.id });
      if (signal.aborted) return;
      if (started === classificationChanges.current) {
        const label = classification.labels.find(item => item.id === classification.labelId);
        updateReplicationAccess({ restricted: Boolean(label?.restrictReplication) });
        setBoard(current => ({ ...current, classification: label }));
      }
      setNotice('Classification enregistrée.');
    } finally { setClassificationSaving(false); }
  }

  async function scanBoardDiscovery(signal: AbortSignal) {
    if (!canEdit || status !== 'live' || !sync.draftScope) throw new Error('Reconnectez-vous au tableau pour analyser ses textes.');
    const { result } = await request<{ result: BoardDiscoveryResult }>(
      `/boards/${encodeURIComponent(board.id)}/data-discovery`, 'POST', { draftScope: sync.draftScope }, signal,
      { 'X-MonApp-Account': user.id },
    );
    return result;
  }

  async function loadScheduledBoardDiscovery(signal: AbortSignal) {
    const scope = sync.draftScope;
    if (!canEdit || status !== 'live' || !scope) throw new Error('Reconnectez-vous au tableau pour consulter son dernier résultat.');
    const { scheduled } = await request<{ scheduled: ScheduledBoardDiscovery | null }>(
      `/boards/${encodeURIComponent(board.id)}/data-discovery`, 'GET', undefined, signal,
      { 'X-MonApp-Account': user.id, 'X-MonApp-Draft-Scope': scope },
    );
    return scheduled;
  }

  async function insertSyncedCopy(attempt: SyncedCopyAttempt, signal: AbortSignal) {
    const { draftScope } = sync;
    const connection = socket.current;
    if (!canInsertSyncedCopy || !sync.ready || !sync.writeAllowed || !draftScope || !navigator.onLine || connection?.readyState !== WebSocket.OPEN) {
      throw new Error('Reconnectez-vous au tableau pour insérer une copie liée.');
    }
    const receipt = await request<{ copyId: string; revision: number }>(`/boards/${encodeURIComponent(board.id)}/synced-copies`, 'POST',
      { ...attempt, draftScope }, signal, { 'X-MonApp-Account': user.id });
    signal.throwIfAborted();
    if (socket.current !== connection || connection.readyState !== WebSocket.OPEN || sync.draftScope !== draftScope || !sync.writeAllowed) {
      throw new Error('La confirmation est indisponible. Réessayez avec le même lien.');
    }
    return receipt;
  }

  const removeSelected = useCallback(() => {
    if (!canEdit) return;
    const removed = getSelection().filter(object => !object.locked);
    if (removed.length === 1 && isGridArea(removed[0])) {
      if (editGridArea({ kind: 'remove', source: removed[0] })) onSelection([]);
      return;
    }
    if (removed.some(object => isGridArea(object) || object.frameParentId && isGridArea(sync.objects.get(object.frameParentId)))) {
      setNotice('Retirez les post-it de la zone avant de supprimer la sélection.');
      return;
    }
    if (hasSelectedFrameContents(removed, sync)) {
      setNotice('Détachez ou réaffectez le contenu du cadre avant de le supprimer.');
      return;
    }
    const cards = new Set(removed.filter(isPlanningCard).map(object => object.id));
    if (cards.size) {
      const scene = projectObjects(sync);
      if (scene.some(object => isCardDependency(object) && (cards.has(object.fromId) || cards.has(object.toId)))) {
        setNotice('Retirez les dépendances des cartes avant de les supprimer.');
        return;
      }
      const selected = new Set(removed.map(object => object.id));
      if (scene.some(object => isCardMirror(object) && cards.has(object.cardMirrorOf) && !selected.has(object.id))) {
        setNotice('Sélectionnez aussi toutes les cartes synchronisées liées à la carte source.');
        return;
      }
    }
    if (removed.some(object => isCardDependency(object)
      && (getProjectedObject(sync, object.fromId)?.locked || getProjectedObject(sync, object.toId)?.locked))) {
      setNotice('Déverrouillez les cartes reliées avant de retirer leur dépendance.');
      return;
    }
    if (sync.richDeleteBatches && removed.some(object => sync.richTextFormats.has(object.id))) {
      try {
        const ordered = orderGridCutObjects(removed, { allowExternalFrames: true });
        const scene = selectionWithTextFormats(ordered, sync);
        enqueueOperations(richSelectionDeleteOperations(richSelectionDeletionOrder(ordered, true)), true, {
          richSelection: { kind: 'delete', scene, observedRevision: sync.revision, requireRecovery: true, localRecovery: true },
          accept: () => setSelectedIds(ids => ids.filter(id => !removed.some(object => object.id === id))),
        });
      } catch (error) { setNotice(errorText(error)); }
      return;
    }
    removed.sort((left, right) => Number(isCardMirror(right)) - Number(isCardMirror(left)));
    if (enqueueOperations(removed.map(object => newOperation({ kind: 'delete', objectId: object.id })))) onSelection([]);
  }, [canEdit, editGridArea, enqueueOperations, getSelection, onSelection, sync]);

  const eraseStrokes = useCallback((ids: string[]) => {
    if (!canEdit || ids.length > 200) return false;
    const strokes = ids.map(id => getProjectedObject(sync, id))
      .filter((object): object is BoardObject => !!object && object.type === 'pen' && !object.locked);
    const groups = new Set(strokes.flatMap(object => object.groupId ? [object.groupId] : []));
    const lockedGroups = new Set(groups.size ? projectObjects(sync).flatMap(object =>
      object.locked && object.groupId && groups.has(object.groupId) ? [object.groupId] : []) : []);
    return enqueueOperations(strokes.filter(stroke => !stroke.groupId || !lockedGroups.has(stroke.groupId))
      .map(stroke => newOperation({ kind: 'delete', objectId: stroke.id })));
  }, [canEdit, enqueueOperations, sync]);

  const workshopClipboard = useRef<{
    scope: string; epoch: number; round: number; sourceIds: string[]; observedRevision: number;
    mixed: boolean; encoded: string; written: boolean; confirmation: Promise<{ proof: string } | { error: string }>;
  } | undefined>(undefined);
  useLayoutEffect(() => {
    if (!canReplicateSelection || privateRoundActive) workshopClipboard.current = undefined;
  }, [canReplicateSelection, privateRoundActive]);
  const writeBoardSelection = useCallback((data: DataTransfer, selection: BoardObject[], cut: boolean) => {
    workshopClipboard.current = undefined;
    if (!replication.current.allowed || !checkOrganizationProof.current()) {
      throw new Error('Vérifiez votre accès au tableau avant de copier la sélection.');
    }
    const content = selection.some(object => object.type === 'frame')
      ? frameContentSelection(projectObjects(sync), selection.map(object => object.id)) : selection;
    if (content.some(isGridArea) && gridAreaWriting.current) {
      throw new Error('Attendez la synchronisation de la zone en grille avant de la copier.');
    }
    const encoded = writeClipboardScene(data, selectionWithTextFormats(detachExternalLinks(content, id => getProjectedObject(sync, id)), sync),
      { shapeLabels: supportsShapeLabels(sync) });
    if (cut || !sync.workshopShapePaste || replication.current.role !== 'editor' || cursorChatPrivate.current
      || content.length > workshopShapeBatchLimit || !content.some(({ type }) => type === 'rect' || type === 'ellipse')) return;
    const access = selectionReplicationAccess();
    const session = contextWriteSession.current;
    const mixed = hasWorkshopMixedTypes(content);
    if (!session || !access || (mixed && !sync.workshopShapeBatchMixed)
      || content.some(object => sync.objects.get(object.id) !== object || sync.pendingByObject.has(object.id) || linkedCopyIds.has(object.id)
        || !(mixed ? isWorkshopMixedCopySource(object) : isWorkshopCopySource(object, content.length > 1)))) return;
    const sourceIds = content.map(object => object.id);
    const observedRevision = sync.revision;
    const confirmation = request<{ proof: string }>(noteClusterPath + '/workshop/duplicate-shapes', 'POST',
      { draftScope: access.scope, observedRevision, preparePaste: sourceIds, ...(mixed && { mixed: true }) },
      AbortSignal.timeout(6500), { 'X-MonApp-Account': user.id }).catch(error => ({ error: errorText(error) }));
    const saved = { ...access, round: privateRoundEpoch.current, sourceIds, observedRevision, mixed, encoded, written: false, confirmation };
    workshopClipboard.current = saved;
    return () => { saved.written = contextWriteSession.current === session; };
  }, [linkedCopyIds, noteClusterPath, selectionReplicationAccess, sync, user.id]);

  const cutRichSelection = useCallback(async (selection: BoardObject[]) => {
    const cutSketch = containsStickySketch(selection);
    if (cutSketch && !sync.stickySketchClipboard) { setNotice(sketchCutUnavailable); return; }
    const activeSession = contextWriteSession.current;
    const connection = socket.current;
    const selectionAtStart = selectionContext.current;
    const scope = sync.draftScope;
    const epoch = replication.current.epoch;
    if (!activeSession || !scope || !sync.richCopyBatches || !sync.writeAllowed || !replication.current.allowed
      || cursorChatPrivate.current || breakoutNavigation.current || !checkOrganizationProof.current()) {
      setNotice('Rouvrez le tableau en édition avec un accès à la copie pour couper la sélection enrichie.');
      return;
    }
    try {
      const objects = cutSketch ? orderGridCutObjects(selection, { allowExternalFrames: true }) : selection;
      const scene = selectionWithTextFormats(objects, sync);
      if (selection.length > 100) throw new Error('Coupez au plus 100 objets à la fois pour pouvoir les restaurer.');
      if (selection.some(object => object.cardAssigneeId)) {
        throw new Error('Retirez les cartes assignées de la sélection pour pouvoir restaurer tous les objets après la coupe.');
      }
      const stillCurrent = () => contextWriteSession.current === activeSession && sync.draftScope === scope
        && sync.writeAllowed && replication.current.allowed && replication.current.epoch === epoch && checkOrganizationProof.current()
        && (!cutSketch || sync.stickySketchClipboard && socket.current === connection && selectionContext.current === selectionAtStart);
      const matchesSelection = () => selection.every(object => sync.objects.get(object.id) === object)
        && scene.textFormats.every(({ objectId, format }) => sync.richTextFormats.get(objectId) === format)
        && selection.filter(object => sync.richTextFormats.has(object.id)).length === scene.textFormats.length;
      if ((!scene.textFormats.length && !cutSketch) || selection.some(object => object.locked)
        || !matchesSelection() || hasSelectedFrameContents(selection, sync)) {
        setNotice('Sélectionnez à nouveau les objets modifiables avant de les couper.');
        return;
      }
      const observedRevision = sync.revision;
      const operations = richSelectionDeleteOperations(richSelectionDeletionOrder(objects, cutSketch));
      const richSelection: RichSelectionBatch = { kind: 'delete', scene, observedRevision, requireRecovery: true, ...(cutSketch && { cutSketch: true }) };
      if (cutSketch && new TextEncoder().encode(atomicBatchMessage(operations[0].id, operations, scope, undefined, richSelection)).byteLength
        > atomicLifecycleMessageLimit) throw new Error('La coupe dépasse 512 Kio. Réduisez la sélection.');
      const clipboard = new DataTransfer();
      writeBoardSelection(clipboard, selection, true);
      await navigator.clipboard.writeText(clipboard.getData('text/plain'));
      if (!stillCurrent() || !matchesSelection()) {
        setNotice('La sélection a changé. La copie est dans le presse-papiers et le tableau est intact.');
        return;
      }
      enqueueOperations(operations, true, {
        richSelection,
        accept: () => {
          const removed = new Set(selection.map(object => object.id));
          setSelectedIds(ids => ids.filter(id => !removed.has(id)));
          setNotice('Sélection coupée.');
        },
      });
    } catch (error) { setNotice(errorText(error)); }
  }, [enqueueOperations, sync, writeBoardSelection]);

  const cutGridSelection = useCallback(async (selection: BoardObject[]) => {
    if (gridCutWriting.current) return;
    if (!sync.gridAreaCutBatches) { setNotice(gridCutUnavailable); return; }
    const scope = gridAreaScope();
    const session = contextWriteSession.current;
    const connection = socket.current;
    const selected = selectionContext.current;
    const epoch = replication.current.epoch;
    const stillCurrent = () => contextWriteSession.current === session && socket.current === connection
      && selectionContext.current === selected && replication.current.epoch === epoch && replication.current.allowed
      && sync.gridAreaCutBatches && !gridAreaWriting.current && gridAreaScope() === scope;
    if (!scope || !session || !stillCurrent()) {
      setNotice('Attendez la synchronisation du tableau avant de couper cette zone en grille.');
      return;
    }
    gridCutWriting.current = true;
    setNotice('');
    try {
      const objects = orderGridCutObjects(frameContentSelection(projectObjects(sync), selection.map(object => object.id)));
      if (objects.some(object => object.locked || linkedCopyIds.has(object.id))) {
        throw new Error('Déverrouillez les objets de la zone et retirez les copies liées avant de la couper.');
      }
      if (objects.some(object => object.cardAssigneeId)) {
        throw new Error('Retirez les cartes assignées de la sélection pour pouvoir restaurer tous les objets après la coupe.');
      }
      const portable = selectionWithTextFormats(objects, sync);
      const formats = new Map(portable.textFormats.map(({ objectId, format }) => [objectId, format]));
      const matchesSelection = () => objects.every(object => sync.objects.get(object.id) === object
        && !sync.pendingByObject.has(object.id) && sync.richTextWrite?.attempt.op.objectId !== object.id
        && sync.richTextFormats.get(object.id) === formats.get(object.id));
      if (!matchesSelection()) throw new Error('Attendez la confirmation de tous les objets avant de les couper.');

      const clipboard = new DataTransfer();
      const clipboardOptions = { shapeLabels: supportsShapeLabels(sync) };
      writeClipboardScene(clipboard, portable, clipboardOptions);
      const text = clipboard.getData('text/plain');
      const scene = readClipboardScene(clipboard, text, clipboardOptions);
      if (!scene?.gridAreas?.length) throw new Error('La zone sélectionnée doit être complète pour être coupée.');
      const operations = richSelectionDeleteOperations(richSelectionDeletionOrder(scene.objects, true));
      const richSelection: RichSelectionBatch = { kind: 'delete', scene, observedRevision: sync.revision, cutGrid: true };
      const packet = atomicBatchMessage(operations[0].id, operations, scope, undefined, richSelection);
      if (new TextEncoder().encode(packet).byteLength > atomicLifecycleMessageLimit) {
        throw new Error('La coupe dépasse 512 Kio. Réduisez le nombre de zones ou allégez leur contenu.');
      }

      try { await navigator.clipboard.writeText(text); }
      catch {
        setNotice('Le navigateur n’a pas autorisé l’écriture dans le presse-papiers. La zone est intacte.');
        return;
      }
      if (!stillCurrent() || !matchesSelection()) {
        setNotice('La sélection a changé. La copie est dans le presse-papiers et le tableau est intact.');
        return;
      }
      if (!enqueueOperations(operations, true, {
        richSelection,
        accept: () => {
          const removed = new Set(scene.objects.map(object => object.id));
          setSelectedIds(ids => ids.filter(id => !removed.has(id)));
          setNotice('Zone en grille coupée.');
        },
      })) setNotice('La zone est copiée dans le presse-papiers. La coupe n’a pas été effectuée.');
    } catch (error) { setNotice(errorText(error)); }
    finally { gridCutWriting.current = false; }
  }, [enqueueOperations, gridAreaScope, linkedCopyIds, sync]);

  const pasteWorkshopSelection = useCallback(async (data: DataTransfer, point: Point) => {
    if (!sync.workshopShapePaste) {
      setNotice('Le collage de formes en atelier demande une version du serveur compatible.');
      return;
    }
    const saved = workshopClipboard.current;
    const session = contextWriteSession.current;
    const recopy = 'Pour coller des formes pendant l’atelier, copiez-les de nouveau dans cet onglet.';
    if (!session || !saved?.written || !matchesClipboardScene(data, saved.encoded)) { setNotice(recopy); return; }
    const confirmation = await saved.confirmation;
    if (workshopClipboard.current !== saved || contextWriteSession.current !== session) return;
    const access = selectionReplicationAccess();
    if (access?.scope !== saved.scope || access.epoch !== saved.epoch || saved.round !== privateRoundEpoch.current
      || cursorChatPrivate.current || workshopToolAllowed('shapes') || saved.sourceIds.some(id => sync.pendingByObject.has(id))) {
      setNotice(recopy);
      return;
    }
    if ('error' in confirmation) { setNotice(confirmation.error); return; }
    if (!confirmation.proof) { setNotice(recopy); return; }
    await duplicateWorkshopShape(saved.sourceIds, saved.observedRevision, {
      mixedSelection: saved.mixed, placement: { x: point.x, y: point.y, proof: confirmation.proof },
    });
  }, [duplicateWorkshopShape, selectionReplicationAccess, sync, workshopToolAllowed]);

  const pasteBoardContent = useCallback((data: DataTransfer, point: Point, stillCurrent?: () => boolean, anchor?: Point) => {
    const text = data.getData('text/plain');
    setExternalPaste(undefined);
    try {
      const clipboardOptions = { shapeLabels: supportsShapeLabels(sync) };
      const selection = readClipboardScene(data, text, clipboardOptions);
      if (selection) {
        if (!workshopToolAllowed('shapes') && selection.objects.some(({ type }) => isWorkshopShapeTool(type))) {
          void pasteWorkshopSelection(data, point);
          return true;
        }
        const pasted = copyClipboardScene(selection, point, clipboardOptions);
        createObjects(pasted.objects, pasted.textFormats, pasted.gridAreas);
        return true;
      }
      const image = Array.from(data.files).find(file => file.type.startsWith('image/'));
      if (image) {
        if (!workshopToolAllowed('images')) { setNotice(workshopToolUnavailable); return true; }
        void readImage(image, point).then(object => {
          if (!stillCurrent || stillCurrent()) createObjects([object]);
        }).catch(error => {
          if (!stillCurrent || stillCurrent()) setNotice(errorText(error));
        });
        return true;
      }
      const linked = syncedCopyLinkFromClipboard(text);
      if (linked) {
        if (!canInsertSyncedCopy) throw new Error('Reconnectez-vous au tableau pour insérer une copie liée.');
        setSyncedPrefill(linked);
        setDialog('synced-copy');
        return true;
      }
      if (!text.trim()) return false;
      const plan = prepareExternalBoardPaste(text);
      if (plan) {
        const session = contextWriteSession.current;
        const scope = sync.draftScope;
        if (!session || !scope || !sync.ready || !sync.writeAllowed || !checkOrganizationProof.current()) {
          throw new Error('Rouvrez le tableau en édition pour choisir un format de collage.');
        }
        if (cursorChatPrivate.current) throw new Error('Terminez la réflexion privée avant de coller des données dans le tableau.');
        const frame = navigationFrame ? sync.objects.get(navigationFrame.id) : undefined;
        if (navigationFrame && (frame?.type !== 'frame' || frame.locked)) throw new Error('Le cadre d’atelier ne peut pas recevoir ce collage.');
        const area = canvasArea.current?.getBoundingClientRect();
        setBoardContext(null);
        setAddMenuAnchor(null);
        setMenu(false);
        setExternalPaste({ plan, point, anchor: anchor ?? { x: area ? area.left + area.width / 2 : 8,
          y: area ? area.top + area.height / 2 : 8 }, session, scope, frame });
        return true;
      }
      if (text.length > 8192) throw new Error('Le texte dépasse les 8 192 caractères disponibles par objet.');
      const width = 320;
      const height = Math.max(64, text.split(/\r?\n/).reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / 24)), 0) * 32 + 20);
      createObjects([{ id: crypto.randomUUID(), type: 'text', text, x: point.x - width / 2, y: point.y - height / 2, w: width, h: height }]);
    } catch (error) {
      setNotice(errorText(error));
    }
    return true;
  }, [canInsertSyncedCopy, createObjects, navigationFrame, pasteWorkshopSelection, readImage, sync, workshopToolAllowed]);

  const authorizeTextLink = useCallback<NonNullable<CanvasProps['authorizeTextLink']>>((objectId, range) => {
    if (accessLost || logoutPending.current || replication.current.revoked || sync.terminal || !checkOrganizationProof.current()) return false;
    const object = sync.objects.get(objectId);
    const format = sync.richTextFormats.get(objectId);
    if (!object || !format) return false;
    return boardRichTextLinks(object.text ?? '', format).some(link => !range
      || (link.start === range.start && link.end === range.end && link.href === range.href));
  }, [accessLost, sync]);

  function authorizeCellLink(objectId: string, cell: TableRichCellIdentity, range?: CanvasTextLinkRange) {
    if (accessLost || logoutPending.current || replication.current.revoked || !sync.ready || sync.terminal
      || cursorChatPrivate.current || breakoutNavigation.current || !sync.richTextCellLinks || !checkOrganizationProof.current()) return false;
    const table = sync.objects.get(objectId);
    const watch = tableFieldWatch.current;
    const fields = watch?.objectId === objectId ? watch.fields : undefined;
    if (table?.type !== 'table' || fields?.generation !== cell.generation || !fields.rowLayout || !fields.fields) return false;
    const row = fields.rowLayout.ids.indexOf(cell.rowId);
    const column = fields.fields.findIndex(field => field.id === cell.columnId && field.kind === 'text' && !field.formula);
    if (row < 0 || column < 0) return false;
    const label = sync.tableTextFormats.get(objectId)?.cells.find(entry => entry.rowId === cell.rowId && entry.columnId === cell.columnId)?.format;
    if (!label) return false;
    const text = parseTableText(table.text)[row + 1]?.[column];
    return typeof text === 'string' && boardRichTextLinks(text, { version: 1, label }).some(link => !range
      || (link.start === range.start && link.end === range.end && link.href === range.href));
  }

  const authorizeTextClipboardCopy = useCallback(() => {
    if (replication.current.allowed) {
      if (checkOrganizationProof.current()) return true;
      setNotice('Reconnectez-vous pour vérifier vos droits de copie.');
      return false;
    }
    setNotice(organizationBoard && status !== 'live' ? 'Reconnectez-vous pour vérifier vos droits de copie.'
      : 'La classification réserve la copie du contenu au propriétaire du tableau.');
    return false;
  }, [organizationBoard, status]);

  useEffect(() => {
    function editingField(event: ClipboardEvent) {
      const element = event.target;
      return activeDiagram.current || dialog || presenting || coverPicking || event.defaultPrevented || isPlacementControl(element) ||
        (element instanceof Element && !!element.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])'));
    }

    function copy(event: ClipboardEvent) {
      workshopClipboard.current = undefined;
      if (editingField(event) || !event.clipboardData || event.isTrusted && document.getSelection()?.isCollapsed === false) return;
      const selection = getSelection();
      if (!selection.length) return;
      if (!authorizeTextClipboardCopy()) {
        event.preventDefault();
        return;
      }
      const cut = event.type === 'cut';
      if (cut && (!canEdit || selection.some(object => object.locked))) {
        if (canEdit) setNotice('Déverrouillez les objets pour couper la sélection.');
        return;
      }
      if (cut && selection.some(isGridArea)) {
        event.preventDefault();
        void cutGridSelection(selection);
        return;
      }
      if (cut && hasSelectedFrameContents(selection, sync)) {
        event.preventDefault();
        setNotice('Détachez ou réaffectez le contenu du cadre avant de le couper.');
        return;
      }
      event.preventDefault();
      if (cut && (containsStickySketch(selection) || selection.some(object => sync.richTextFormats.has(object.id)))) {
        void cutRichSelection(selection);
        return;
      }
      try {
        writeBoardSelection(event.clipboardData, selection, cut)?.();
        if (cut) removeSelected();
      } catch (error) { setNotice(errorText(error)); }
    }

    function paste(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (!canEdit || editingField(event) || !data) return;
      if (pasteBoardContent(data, viewCenter.current)) event.preventDefault();
      else if (workshopClipboard.current?.written && !workshopToolAllowed('shapes')) {
        setNotice('Le navigateur n’a pas transmis la sélection. Essayez « Coller ici » dans le menu du tableau.');
      }
    }

    window.addEventListener('copy', copy);
    window.addEventListener('cut', copy);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('copy', copy);
      window.removeEventListener('cut', copy);
      window.removeEventListener('paste', paste);
    };
  }, [authorizeTextClipboardCopy, canEdit, coverPicking, cutGridSelection, cutRichSelection, dialog, getSelection, pasteBoardContent,
    presenting, removeSelected, sync, workshopToolAllowed, writeBoardSelection]);

  const insertCanvasObject = useCallback((point: Point, variant: CanvasPlacementKind) => {
    if (!canEdit || sharedCanvas || prototypeLink || accessLost || loggingOut) return;
    if ((variant === 'rect' || variant === 'ellipse' || variant === 'line') && !workshopCreationAllowed(variant)) return;
    const label = { heading: 'le titre', paragraph: 'le paragraphe', rect: 'le rectangle', ellipse: 'l’ellipse',
      line: 'la ligne', frame: 'la zone libre' }[variant];
    if (hasRichTextWork()) {
      setNotice(`Terminez la saisie en cours avant d’ajouter ${label}.`);
      return;
    }
    const spacing = grid.snap && grid.style !== 'none' ? visibleGridSpacing(viewCenter.current.zoom) : 0;
    const object = canvasModule.createCanvasObjectAt(point, variant, color, variant === 'frame' ? 0 : spacing);
    const visibleBounds = navigationFrame ?? (showOutsideCanvas && variant !== 'frame' ? undefined : declaredCanvasBounds);
    if (visibleBounds && (variant === 'line' || variant === 'frame' ? !canvasBoundsContainTarget(visibleBounds, object)
      : !canvasBoundsContainPoint(visibleBounds, object))) {
      setNotice(`Choisissez un point dans la zone visible pour ajouter ${label}.`);
      return;
    }
    if (!enqueueCanvasOperation(newOperation({ kind: 'create', object }))) return;
    onSelection([object.id]);
    setTool('select');
    if (object.type === 'text') setNodeToEdit(object.id);
  }, [accessLost, canEdit, canvasModule, color, declaredCanvasBounds, enqueueCanvasOperation, grid.snap, grid.style, hasRichTextWork,
    loggingOut, navigationFrame, onSelection, prototypeLink, sharedCanvas, showOutsideCanvas, workshopCreationAllowed]);

  const selected = selectedIds.length === 1 ? mindMapView.objects.find(object => object.id === selectedIds[0]) : undefined;
  const selectedSyncedCopy = selected !== undefined && linkedCopyIds.has(selected.id);
  const quickDestinationScope = sync.draftScope;
  const quickDestinationTarget = canEdit && !presenting && !sharedCanvas && quickDestinationScope
    && !selectedSyncedCopy && selected && !selected.locked ? selected : undefined;
  const openQuickDestination = useCallback((object: BoardObject) => {
    if (quickDestinationTarget?.id !== object.id || !quickDestinationScope) return;
    setQuickDestination({ id: object.id, scope: quickDestinationScope });
    setDialog('quick-destination');
  }, [quickDestinationScope, quickDestinationTarget]);

  useLayoutEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      if (activeDiagram.current) {
        if (event.key === 'Escape' && !event.isComposing) {
          event.preventDefault();
          closeDiagram(true);
        }
        return;
      }
      if (event.target instanceof Element && event.target.closest('.board-call-panel, .board-call-loading, .board-call-trigger')) return;
      if (dialog || presenting || coverPicking || event.defaultPrevented || (event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)))) return;
      if (!sharedCanvas && !accessLost && !loggingOut && isCanvasFocusShortcut(event)
        && !(event.target instanceof Element && event.target.closest('form, dialog, [role="dialog"]'))) {
        event.preventDefault();
        if (!event.repeat) focusBoardSurface();
        return;
      }
      const canvasFocused = event.target instanceof HTMLCanvasElement && event.target.classList.contains('monapp-canvas__surface');
      if (canvasFocused && event.ctrlKey !== event.metaKey && event.altKey && !event.shiftKey && !event.isComposing
        && !event.getModifierState('AltGraph')) {
        if (event.code === 'Digit0') {
          event.preventDefault();
          if (!event.repeat) command('reset');
          return;
        }
        if ((event.code === 'KeyK' || event.key.toLowerCase() === 'k') && quickDestinationTarget) {
          event.preventDefault();
          if (!event.repeat) openQuickDestination(quickDestinationTarget);
          return;
        }
        const placement = event.ctrlKey ? canvasPlacementShortcuts.get(event.code) : undefined;
        if (placement && canEdit) {
          event.preventDefault();
          if (!event.repeat) insertCanvasObject(getViewCenter(), placement);
          return;
        }
      }
      if (canReplicateSelection && (event.ctrlKey || event.metaKey) && event.altKey && !event.shiftKey && !event.isComposing
        && !event.getModifierState('AltGraph') && canvasFocused) {
        const key = event.code === 'KeyC' ? 'c' : event.code === 'KeyV' ? 'v' : event.key.toLowerCase();
        if (key === 'c' || key === 'v') {
          event.preventDefault();
          if (!event.repeat) (key === 'c' ? copySelectionStyle : applySelectionStyle)();
          return;
        }
      }
      if (canvasFocused && canEdit && !sharedCanvas && selectedIds.length && (event.ctrlKey || event.metaKey)
        && !event.altKey && !event.isComposing && !event.getModifierState('AltGraph')) {
        const front = event.key === (event.shiftKey ? 'ArrowUp' : ']');
        const back = event.key === (event.shiftKey ? 'ArrowDown' : '[');
        if (front || back) {
          event.preventDefault();
          if (!event.repeat) executeArrangement(front ? 'front' : 'back');
          return;
        }
      }
      if (canvasFocused && canReplicateContent && !sharedCanvas && event.ctrlKey !== event.metaKey
        && !event.altKey && !event.shiftKey && !event.isComposing && !event.getModifierState('AltGraph') && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        if (!event.repeat) setDialog('export-commands');
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.isComposing && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDialog('commands');
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        openOutline('search');
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) performRedo(); else performUndo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); performRedo(); return; }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'x' && canEdit) {
        const selection = getSelection();
        if (selection.some(isGridArea)) {
          event.preventDefault();
          if (!event.repeat) void cutGridSelection(selection);
          return;
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd' && canEdit && selectedIds.length) {
        event.preventDefault();
        duplicateSelection();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g' && canEdit && selectedIds.length) {
        event.preventDefault();
        executeArrangement(event.shiftKey ? 'ungroup' : 'group');
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.isComposing
        && (event.code === 'Digit1' || event.code === 'Digit2') && canvasFocused) {
        if (event.code === 'Digit1') {
          event.preventDefault();
          if (!event.repeat) command('fit');
          return;
        }
        const ids = getSelection().map(object => object.id);
        if (ids.length) {
          event.preventDefault();
          if (!event.repeat) command('selection', ids);
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === ',' && canChat && !selectedIds.length && event.target instanceof HTMLCanvasElement && openCursorChat()) {
        event.preventDefault();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        if (!isPlacementControl(event.target)) removeSelected();
        return;
      }
      if (event.key === 'Escape') { resumeNavigation(); onSelection([]); setTool('select'); setMenu(false); return; }
      if (event.key === '?') { event.preventDefault(); setDialog('shortcuts'); return; }
      if (event.key === '/') { event.preventDefault(); setDialog('commands'); return; }
      if (event.key === '0') { event.preventDefault(); command('fit'); return; }
      if (event.key === '=' || event.key === '+') { event.preventDefault(); command('in'); return; }
      if (event.key === '-') { event.preventDefault(); command('out'); return; }
      const next = commandTools.find(item => item.shortcut?.toLowerCase() === event.key.toLowerCase());
      if (next?.id === 'hand' && (event.repeat || event.isComposing || event.shiftKey || event.getModifierState('AltGraph'))) return;
      if (next && workshopCreationAllowed(next.id) && (canEdit || next.id === 'select' || next.id === 'hand')) {
        if (next.id === 'rect') setShape('rounded-rectangle');
        setTool(next.id);
      }
    };
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [accessLost, applySelectionStyle, canChat, canEdit, canReplicateContent, canReplicateSelection, closeDiagram, command, copySelectionStyle, coverPicking, cutGridSelection,
    dialog, duplicateSelection, executeArrangement, focusBoardSurface, getSelection, getViewCenter, insertCanvasObject, loggingOut, presenting,
    onSelection, openCursorChat, openOutline, openQuickDestination, performRedo, performUndo, quickDestinationTarget, removeSelected,
    resumeNavigation, selectedIds.length, sharedCanvas, workshopCreationAllowed]);

  useEffect(() => {
    if (chosenTool === 'laser' ? !canLaser : !canEdit && chosenTool !== 'select' && chosenTool !== 'hand') setTool('select');
    if (!workshopCanvasToolVisible(chosenTool, workshopDrawingAllowed, workshopShapesAllowed)) setTool('select');
    if ((!canEdit && (dialog === 'shapes' || dialog === 'brushes')) || (!workshopDrawingAllowed && dialog === 'brushes')) setDialog(null);
    if (!workshopShapesAllowed && dialog === 'shapes') setDialog(null);
  }, [canEdit, canLaser, chosenTool, dialog, workshopDrawingAllowed, workshopShapesAllowed]);

  useEffect(() => {
    if ((dialog === 'sticky-batch' || dialog === 'note-cluster') && (!editorRole || accessLost || loggingOut || presenting)) setDialog(null);
    if (dialog === 'wireframe' && (!canEdit || presenting || !workshopShapesAllowed)) setDialog(null);
    if (boardDiagramDialog && (!canEdit || presenting || privateRoundActive || !workshopShapesAllowed)) setDialog(null);
    if (dialog === 'word-document' && !canInsertWordDocument) {
      setDialog(null);
      setWordImportSaving(false);
    }
  }, [accessLost, boardDiagramDialog, canEdit, canInsertWordDocument, dialog, editorRole, loggingOut, presenting, privateRoundActive, workshopShapesAllowed]);

  useEffect(() => {
    if (board.role !== 'owner' || accessLost || loggingOut) {
      stageDrafts.current.clear();
      if (dialog === 'preview-version' || dialog === 'start-view' || dialog === 'frame-stage') {
        setSelectedVersion(undefined);
        setDialog(null);
      }
    }
  }, [accessLost, board.role, dialog, loggingOut]);

  const stageFrame = dialog === 'frame-stage' && stageFrameId ? objects.find(object => object.type === 'frame' && object.id === stageFrameId) : undefined;
  const formatDialog = dialog === 'code-block' || dialog === 'document' || dialog === 'chart' || dialog === 'chart-from-grid';
  const editingObject = formatDialog && formatId ? getProjectedObject(sync, formatId) : undefined;
  const codeBlock = dialog === 'code-block' && editingObject?.type === 'code' ? editingObject : undefined;
  const boardDocument = dialog === 'document' && editingObject?.type === 'document' ? editingObject : undefined;
  const confirmedDocument = boardDocument && sync.objects.get(boardDocument.id);
  const openDocumentId = boardDocument?.id;
  const canExportPublishedDocument = confirmedDocument?.type === 'document' && canReplicateContent && contentReady
    && status === 'live' && !presentationOpen && !sharedMode && !privateRoundActive
    && !(breakoutSession?.lockNavigation && breakoutSession.frameId);
  useLayoutEffect(() => {
    setDocumentPdfFailure('');
  }, [openDocumentId]);
  useLayoutEffect(() => () => {
    documentPdfExport.current?.abort();
  }, [board.id, user.id, openDocumentId, canExportPublishedDocument]);
  const suggestionsId = confirmedDocument?.type === 'document' && canEdit && !boardDocument?.locked
    ? confirmedDocument.id : undefined;
  const suggestionsScope = sync.draftScope;
  const documentSuggestionTransport = useMemo<DocumentSuggestionTransport | undefined>(() => {
    if (!suggestionsId || !suggestionsScope) return;
    const path = `/boards/${encodeURIComponent(board.id)}/document-suggestions/${encodeURIComponent(suggestionsId)}`;
    const headers = { 'X-MonApp-Account': user.id };
    return {
      accountId: user.id,
      subscribe(notify) {
        const entry = { id: suggestionsId, notify };
        documentSuggestionsRead.current = entry;
        return () => { if (documentSuggestionsRead.current === entry) documentSuggestionsRead.current = null; };
      },
      read: signal => request(path, 'GET', undefined, signal, { ...headers, 'X-MonApp-Draft-Scope': suggestionsScope }),
      change: (change, signal) => request(path, 'POST', { ...change, draftScope: suggestionsScope }, signal, headers),
    };
  }, [board.id, suggestionsId, suggestionsScope, user.id]);
  const boardChart = dialog === 'chart' && editingObject?.type === 'chart' ? editingObject : undefined;
  const chartGrid = dialog === 'chart-from-grid' && editingObject?.type === 'table' ? editingObject : undefined;
  useEffect(() => {
    if (formatDialog && ((!codeBlock && !boardDocument && !boardChart && !chartGrid) || accessLost || loggingOut)) setDialog(null);
  }, [accessLost, boardChart, boardDocument, chartGrid, codeBlock, formatDialog, loggingOut]);
  useEffect(() => {
    if (dialog === 'frame-stage' && !stageFrame) {
      if (stageFrameId) stageDrafts.current.delete(stageFrameId);
      setDialog(null);
    }
  }, [dialog, stageFrame, stageFrameId]);

  const noteFrame = dialog === 'presenter-notes' && noteFrameId ? objects.find(object => object.type === 'frame' && object.id === noteFrameId) : undefined;
  useEffect(() => {
    if (dialog === 'presenter-notes' && !noteFrame) setDialog(null);
  }, [dialog, noteFrame]);

  function renderPresenterNotes(frame: BoardObject) {
    return <PresenterNotes key={frame.id} boardId={board.id} frameId={frame.id} frameName={frame.text?.trim()} userId={user.id}
      drafts={presenterDrafts.current} request={request}/>;
  }

  function requireExportAccess(epoch?: number) {
    const access = replication.current;
    if (!access.allowed) {
      throw new Error(organizationBoard && !access.connected ? 'Reconnectez-vous pour vérifier vos droits d’export.'
        : 'La classification réserve les exports au propriétaire du tableau.');
    }
    if (epoch !== undefined && access.epoch !== epoch) throw new Error('Les droits ont changé pendant cet export. Relancez-le pour utiliser les droits actuels.');
    return access.epoch;
  }

  function downloadBoardContent(epoch: number, blob: Blob, name: string) {
    requireExportAccess(epoch);
    downloadFile(blob, name);
  }

  function captureVisualExport() {
    const epoch = requireExportAccess();
    const roundEpoch = privateRoundEpoch.current;
    const scope = sync.draftScope;
    const connection = socket.current;
    const roomAvailable = () => {
      const { local, shared, offerId } = diagramPresentation.current;
      return sync.draftScope === scope && !sync.terminal && !logoutPending.current && privateRoundEpoch.current === roundEpoch
        && !cursorChatPrivate.current && !breakoutNavigation.current && !local && !shared && !offerId;
    };
    const backgroundAccess = () => roomAvailable() && !liveBreakoutSession.current && sync.ready
      && connection === socket.current && connection?.readyState === WebSocket.OPEN && checkOrganizationProof.current();
    const snapshotBackgrounds = scene.textBackgrounds?.size && backgroundAccess() ? scene.textBackgrounds : undefined;
    const includedBackgrounds = new Map<string, string>();
    const requireCurrent = () => {
      requireExportAccess(epoch);
      if (includedBackgrounds.size && (!backgroundAccess()
        || [...includedBackgrounds].some(([id, color]) => color !== sync.textBackgrounds.get(id)))) {
        throw new Error('Le tableau ou ses fonds de texte ont changé pendant cet export. Relancez-le depuis le canevas.');
      }
    };
    return {
      roomAvailable,
      textBackgroundsFor(targets: readonly BoardObject[], area?: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>) {
        if (!snapshotBackgrounds) {
          requireCurrent();
          return undefined;
        }
        const backgrounds = new Map<string, string>();
        for (const object of targets) {
          if (object.type !== 'text' || object.opacity === 0 || linkedCopyIds.has(object.id)) continue;
          const color = snapshotBackgrounds.get(object.id);
          if (!color) continue;
          if (area) {
            const box = rotatedShapeBounds(object);
            if (box.x >= area.x + area.w || box.y >= area.y + area.h || box.x + box.w <= area.x || box.y + box.h <= area.y) continue;
          }
          backgrounds.set(object.id, color);
          includedBackgrounds.set(object.id, color);
        }
        requireCurrent();
        return backgrounds.size ? backgrounds : undefined;
      },
      download(blob: Blob, name: string) {
        requireCurrent();
        downloadFile(blob, name);
      },
    };
  }

  async function exportPublishedDocumentPdf() {
    const identity = documentEditIdentity.current;
    const connection = socket.current;
    const draftScope = sync.draftScope;
    const proof = organizationProofDeadline.current;
    if (!canExportPublishedDocument || !identity || identity.id !== openDocumentId || documentPdfExport.current) return;
    const controller = new AbortController();
    documentPdfExport.current = controller;
    setExportingDocumentPdf(true);
    setDocumentPdfFailure('');
    try {
      const epoch = requireExportAccess();
      const assertCurrent = () => {
        controller.signal.throwIfAborted();
        requireExportAccess(epoch);
        if (documentEditIdentity.current !== identity || connection !== socket.current
          || connection?.readyState !== WebSocket.OPEN || sync.draftScope !== draftScope
          || !sync.ready || sync.terminal || logoutPending.current || organizationProofDeadline.current !== proof
          || !checkOrganizationProof.current()) {
          throw new Error('Rouvrez le document connecté pour vérifier vos droits d’export.');
        }
        if (diagramPresentation.current.local || diagramPresentation.current.shared
          || breakoutNavigation.current || cursorChatPrivate.current) {
          throw new Error('Quittez la présentation ou l’atelier avant d’exporter le document.');
        }
      };
      assertCurrent();
      const path = `/boards/${encodeURIComponent(board.id)}/document-export/${encodeURIComponent(identity.id)}`;
      const headers = { 'X-MonApp-Account': user.id };
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
      let validator: string | null = null;
      const snapshot = await request<{ text: string }>(path, 'GET', undefined, signal, headers, responseHeaders => {
        validator = responseHeaders.get('ETag');
      });
      assertCurrent();
      if (!validator || typeof snapshot?.text !== 'string') throw new Error('La version publiée du document ne peut pas être vérifiée.');
      const { renderPublishedDocumentPdf } = await import('./board-document-pdf');
      assertCurrent();
      const { blob, name } = await renderPublishedDocumentPdf(snapshot.text, signal);
      assertCurrent();
      let verifiedRevision = Number.NaN;
      const confirmation = await request<undefined>(path, 'GET', undefined, signal, { ...headers, 'If-Match': validator }, responseHeaders => {
        const revision = responseHeaders.get('X-MonApp-Board-Revision');
        const number = Number(revision);
        if (Number.isSafeInteger(number) && number >= 0 && String(number) === revision) verifiedRevision = number;
      });
      if (confirmation !== undefined || !Number.isSafeInteger(verifiedRevision)) {
        throw new Error('La vérification finale du document a échoué.');
      }
      assertCurrent();
      // Only a scene that has reached the server's verification point can contradict it.
      if (sync.revision >= verifiedRevision && sync.objects.get(identity.id)?.text !== snapshot.text) {
        throw new Error('Le document publié a changé. Relancez son export.');
      }
      downloadBoardContent(epoch, blob, name);
    } catch (error) {
      if (!controller.signal.aborted) setDocumentPdfFailure(errorText(error));
    } finally {
      if (documentPdfExport.current === controller) {
        documentPdfExport.current = null;
        setExportingDocumentPdf(false);
      }
    }
  }

  async function exportBoard() {
    setMenu(false);
    try {
      const epoch = requireExportAccess();
      const online = status === 'live' && sync.ready;
      const observedRevision = sync.revision;
      const observedFormats = sync.richTextFormats;
      const knownRichText = Boolean(sync.richTextFormats.size || scene.richTextFormats?.size || sync.richTextWrite || sync.richTextAttempt);
      if (!online && knownRichText) throw new Error('Reconnectez-vous pour exporter la mise en forme confirmée du tableau.');
      const cellFormats = online && sync.richTextCells;
      const knownCellFormats = Boolean(sync.tableTextFormats.size || scene.tableTextFormats?.size || sync.richCellWrite);
      const cellFormatsUnavailable = 'Reconnectez-vous pour exporter la mise en forme confirmée des cellules.';
      if (knownCellFormats && !cellFormats) throw new Error(cellFormatsUnavailable);
      const richArchive = online && (sync.richTextTypes.length > 0 || knownRichText || cellFormats);
      const gridArchive = online && sync.nativeGridAreaArchive;
      const shapeLabels = online && supportsShapeLabels(sync);
      const version = gridArchive ? 3 : richArchive ? 2 : undefined;
      const connection = socket.current;
      const requireArchiveSession = () => {
        if (!(gridArchive || cellFormats)) return;
        const stillReady = connection === socket.current && connection?.readyState === WebSocket.OPEN
          && sync.ready && !sync.terminal && !logoutPending.current && checkOrganizationProof.current();
        if (gridArchive && (!stillReady || !sync.nativeGridAreaArchive)) {
          throw new Error('Reconnectez-vous pour exporter les zones en grille confirmées du tableau.');
        }
        if (cellFormats && (!stillReady || !sync.richTextCells)) throw new Error(cellFormatsUnavailable);
      };
      requireArchiveSession();
      const signal = AbortSignal.timeout(5000);
      const [current, calendar, archiveScene] = await Promise.all([
        hasFrames && online ? refreshSequence(signal) : presentationSequence,
        online ? readMilestones(signal) : knownMilestones.current,
        online && (version || sync.nativeTableFieldArchive)
          ? request<{ revision: number; objects: BoardObject[]; archiveVersion?: unknown; textFormats?: unknown;
            gridAreas?: unknown; tableTextFormats?: unknown } & PortableTableFieldArchive>(
            `/boards/${encodeURIComponent(board.id)}/native-archive`, 'GET', undefined, signal,
            { 'X-MonApp-Account': user.id, ...(version && { 'X-MonApp-Native-Archive-Version': String(version) }),
              ...(version && (sync.richTextLinks || sync.richTextCellLinks) && { 'X-MonApp-Native-Archive-Links': '1' }),
              ...(version && shapeLabels && { 'X-MonApp-Native-Archive-Shape-Labels': '1' }),
              ...(cellFormats && { 'X-MonApp-Native-Archive-Cell-Formats': '1' }) })
          : undefined,
      ]);
      requireExportAccess(epoch);
      requireArchiveSession();
      let textFormats: ReturnType<typeof normalizeNativeRichTextFormats> = [];
      let tableTextFormats: ReturnType<typeof normalizeNativeTableTextFormats> = [];
      let gridAreas: ReturnType<typeof normalizeNativeGridAreas> = [];
      if (version || archiveScene?.archiveVersion !== undefined || archiveScene?.textFormats !== undefined || archiveScene?.gridAreas !== undefined) {
        if (archiveScene?.archiveVersion !== (version ?? 2) || (!gridArchive && archiveScene.gridAreas !== undefined)
          || !Number.isSafeInteger(archiveScene.revision) || archiveScene.revision < observedRevision
          || !Array.isArray(archiveScene.objects) || archiveScene.objects.length > 10_000) {
          throw new Error('Le serveur n’a pas confirmé une archive enrichie valide. Relancez l’export après reconnexion.');
        }
        textFormats = normalizeNativeRichTextFormats(archiveScene.textFormats, archiveScene.objects, { shapeLabels });
        const returned = new Set(textFormats.map(({ objectId }) => objectId));
        if (missingShapeFormats(archiveScene.objects, { has: id => observedFormats.has(id) || sync.richTextFormats.has(id) }, returned)) {
          throw new Error('Le serveur n’a pas confirmé les formats des libellés de forme. Relancez l’export après reconnexion.');
        }
        if (cellFormats) {
          if (!Array.isArray(archiveScene.tableTextFormats)) throw new Error(cellFormatsUnavailable);
          const fields = normalizeTableFieldArchive(archiveScene.tableFields, archiveScene.objects, archiveScene.tableFormulas, archiveScene.tableRowLayouts);
          tableTextFormats = normalizeNativeTableTextFormats(archiveScene.tableTextFormats, archiveScene.objects, fields);
        }
        if (gridArchive) gridAreas = normalizeNativeGridAreas(archiveScene.gridAreas, archiveScene.objects);
      } else if (sync.richTextFormats.size || sync.richTextWrite) {
        throw new Error('Reconnectez-vous pour exporter la mise en forme confirmée du tableau.');
      }
      const frames = archiveScene?.objects.filter(object => object.type === 'frame') ?? presentationFrames;
      const order = projectPresentationFrames(frames, current).map(({ frame, omitted }) => ({ id: frame.id, omitted }));
      const customized = order.some((entry, index) => entry.omitted || entry.id !== frames[index].id);
      const localObjectsById = !archiveScene && objects.some(object => object.prototypeBranch != null)
        ? new Map(objects.map(object => [object.id, object])) : undefined;
      const archiveObjects = (archiveScene?.objects ?? objects.map(object => detachVideoAttachment(stripCardAssignee(localObjectsById
        ? detachUnavailablePrototypeBranch(object, id => localObjectsById.get(id)) : object)))).map(staticGridArea);
      const archiveContents = { ...(board.description && { description: board.description }), ...(board.status && { status: board.status }),
        ...(board.background && board.background !== defaultBoardBackground && { background: board.background }),
        revision: archiveScene?.revision ?? revision, objects: archiveObjects,
        ...(archiveScene?.tableFields?.length && { tableFields: archiveScene.tableFields }), ...(archiveScene?.tableFormulas?.length && { tableFormulas: archiveScene.tableFormulas }),
        ...(archiveScene?.tableRowLayouts?.length && { tableRowLayouts: archiveScene.tableRowLayouts }), ...(customized && { presentationSequence: order }),
        ...(calendar?.milestones.length && { timelineMilestones: calendar.milestones }) };
      const richContents = { ...archiveContents, textFormats, ...(tableTextFormats.length && { tableTextFormats }) };
      const rich = Boolean(gridAreas.length || textFormats.length || tableTextFormats.length);
      const archive = gridAreas.length
        ? { format: nativeBoardFormat, version: 3, name: board.name, scene: { ...richContents, gridAreas } }
        : rich ? { format: nativeBoardFormat, version: 2, name: board.name, scene: richContents }
          : { name: board.name, ...archiveContents };
      const data = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
      if (data.size > nativeBoardFileLimit && (rich || archiveObjects.some(object => object.stickySketch?.length))) {
        throw new Error('L’archive enrichie dépasse la limite de 15 Mo.');
      }
      downloadBoardContent(epoch, data, `${board.name}.monapp.json`);
      if (!gridArchive && objects.some(isGridArea)) setNotice('L’archive conserve la disposition des zones en grille dans des cadres libres.');
    } catch (error) { setNotice(errorText(error)); }
  }

  async function exportImage() {
    setMenu(false);
    try {
      const output = captureVisualExport();
      output.download(await renderBoardImage(objects, scene.richTextFormats, objects, undefined, output.textBackgroundsFor(objects)), `${board.name}.png`);
    }
    catch (error) { setNotice(errorText(error)); }
  }

  async function exportSelectionImage(ids: readonly string[], format: 'png' | 'svg') {
    try {
      const output = captureVisualExport();
      if (!output.roomAvailable()) return;
      let selection = frameContentSelection(mindMapView.objects, ids).filter(object => object.opacity !== 0);
      let area: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'> | undefined;
      if (declaredCanvasBounds && !showOutsideCanvas) {
        const limits = declaredCanvasBounds;
        const indexed = new Map(objects.map(object => [object.id, object]));
        const visible = selection.map(object => ({ object, bounds: isConnectionLine(object)
          ? connectionLineBounds(object, indexed) : rotatedShapeBounds(object) }))
          .filter(({ bounds: box }) => box.x <= limits.x + limits.w && box.y <= limits.y + limits.h
            && box.x + box.w >= limits.x && box.y + box.h >= limits.y);
        selection = visible.map(({ object }) => object);
        if (visible.length) {
          const padding = 32;
          const x = Math.max(limits.x, Math.min(...visible.map(({ bounds: box }) => box.x)) - padding);
          const y = Math.max(limits.y, Math.min(...visible.map(({ bounds: box }) => box.y)) - padding);
          const right = Math.min(limits.x + limits.w, Math.max(...visible.map(({ bounds: box }) => box.x + box.w)) + padding);
          const bottom = Math.min(limits.y + limits.h, Math.max(...visible.map(({ bounds: box }) => box.y + box.h)) + padding);
          area = { x, y, w: right - x, h: bottom - y };
        }
      }
      if (!selection.length) throw new Error('Aucun objet visible à exporter.');
      const textBackgrounds = output.textBackgroundsFor(selection, area);
      const image = format === 'svg'
        ? await (await import('./board-svg')).renderRichBoardSvg(selection,
          { area, referenceScene: objects, textBackgrounds }, scene.richTextFormats)
        : await renderBoardImage(selection, scene.richTextFormats, objects, area, textBackgrounds);
      if (!output.roomAvailable()) throw new Error('Le tableau a changé de mode pendant cet export. Relancez-le depuis le canevas.');
      output.download(image, `${board.name}-selection.${format}`);
    } catch (error) { setNotice(errorText(error)); }
  }

  async function exportFrameImage(frame: BoardObject, format: 'jpg' | 'svg' = 'jpg') {
    try {
      const output = captureVisualExport();
      const frameObjects = frameContentSelection(objects, [frame.id]);
      const textBackgrounds = output.textBackgroundsFor(frameObjects, frame);
      const image = format === 'svg'
        ? await (await import('./board-svg')).renderRichBoardSvg(frameObjects,
          { area: frame, referenceScene: objects, textBackgrounds }, scene.richTextFormats)
        : (await canvasModule.renderBoardPage(frameObjects, frame, objects, scene.richTextFormats, textBackgrounds)).image;
      const title = Array.from(frame.text?.trim() || 'Cadre').slice(0, 100).join('');
      output.download(image, `${title}.${format}`);
    } catch (error) { setNotice(errorText(error)); }
  }

  async function exportSvg() {
    setMenu(false);
    try {
      const output = captureVisualExport();
      const { renderRichBoardSvg } = await import('./board-svg');
      output.download(await renderRichBoardSvg(objects, { textBackgrounds: output.textBackgroundsFor(objects) }, scene.richTextFormats), `${board.name}.svg`);
    } catch (error) { setNotice(errorText(error)); }
  }

  function exportTextCsv(selectionOnly = false) {
    setMenu(false);
    const chosen = selectionOnly ? getSelection() : [];
    if (selectionOnly && !chosen.length) return;
    const boardObjects = projectObjects(sync);
    const content = selectionOnly ? frameContentSelection(boardObjects, chosen.map(object => object.id))
      .map(object => resolveCardMirror(object, cardLookup)) : boardObjects;
    void downloadTextCsv(content, selectionOnly ? 'selection' : undefined);
  }

  async function downloadTextCsv(content: readonly BoardObject[], suffix?: 'selection' | 'post-it') {
    try {
      const epoch = requireExportAccess();
      const { boardTextCsv, stickyNotesCsv } = await import('./board-text-csv');
      const serialize = suffix === 'post-it' ? stickyNotesCsv : boardTextCsv;
      const csv = new Blob([serialize(content)], { type: 'text/csv;charset=utf-8' });
      downloadBoardContent(epoch, csv, `${board.name}${suffix ? `-${suffix}` : ''}.csv`);
      if (content.some(object => scene.richTextFormats?.has(object.id))) {
        setNotice('Le CSV contient le texte brut. L’archive JSON Canevif conserve la mise en forme et les liens enrichis.');
      }
    } catch (error) { setNotice(errorText(error)); }
  }

  function nativeDiagramSelection() {
    const chosen = getSelection();
    if (chosen.length !== selectedIds.length || chosen.some(object => linkedCopyIds.has(object.id))) {
      throw new Error('Sélectionnez des formes et connecteurs natifs disponibles sur ce tableau.');
    }
    return chosen;
  }

  function verifyDiagramExportContext() {
    if (sync.terminal || !checkOrganizationProof.current()) {
      throw new Error('Reconnectez-vous pour vérifier vos droits d’export.');
    }
    if (!diagramExportAvailable.current || breakoutNavigation.current || cursorChatPrivate.current) {
      throw new Error('L’export de la sélection est indisponible dans ce mode.');
    }
  }

  async function exportOrgChartSelection() {
    setMenu(false);
    if (!canExportDiagramSelection || breakoutNavigation.current || cursorChatPrivate.current) return;
    try {
      const epoch = requireExportAccess();
      verifyDiagramExportContext();
      const chosen = nativeDiagramSelection();
      const { boardSelectionOrgChartCsv } = await import('./org-chart-csv');
      requireExportAccess(epoch);
      verifyDiagramExportContext();
      const csv = boardSelectionOrgChartCsv(chosen);
      verifyDiagramExportContext();
      downloadBoardContent(epoch, new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'organigramme.csv');
      setNotice('');
    } catch (error) { setNotice(errorText(error)); }
  }

  function exportMermaidSelection() {
    setMenu(false);
    if (!canExportDiagramSelection || breakoutNavigation.current || cursorChatPrivate.current) return;
    try {
      const epoch = requireExportAccess();
      if (sync.terminal || !checkOrganizationProof.current()) {
        throw new Error('Reconnectez-vous pour vérifier vos droits d’export.');
      }
      const chosen = nativeDiagramSelection();
      let text: string;
      if (chosen.some(isMindMapNode)) {
        const scene = projectObjects(sync);
        const { hidden } = projectMindMapView(scene, collapsedMindMapBranches);
        text = boardMindmapSelectionMermaid(chosen, scene, hidden);
      } else {
        text = boardSelectionMermaid(chosen);
      }
      if (!checkOrganizationProof.current()) throw new Error('Reconnectez-vous pour vérifier vos droits d’export.');
      downloadBoardContent(epoch, new Blob([text], { type: 'text/plain;charset=utf-8' }), 'selection.mmd');
      setNotice('');
    } catch (error) { setNotice(errorText(error)); }
  }

  async function exportVisioSelection() {
    setMenu(false);
    if (!canExportDiagramSelection || breakoutNavigation.current || cursorChatPrivate.current) return;
    try {
      const epoch = requireExportAccess();
      verifyDiagramExportContext();
      const chosen = nativeDiagramSelection();
      const { boardSelectionVisio, visioExportMime } = await import('./board-visio-export');
      requireExportAccess(epoch);
      verifyDiagramExportContext();
      const drawing = boardSelectionVisio(chosen);
      verifyDiagramExportContext();
      downloadBoardContent(epoch, new Blob([drawing], { type: visioExportMime }), 'selection.vsdx');
      setNotice('');
    } catch (error) { setNotice(errorText(error)); }
  }

  async function exportPdf() {
    if (exportingPdf || pptxExport.current) return;
    setMenu(false);
    setExportingPdf(true);
    try {
      const output = captureVisualExport();
      const [module, sequence] = await Promise.all([
        import('./board-pdf'), hasFrames && status === 'live' ? refreshSequence(AbortSignal.timeout(5000)) : presentationSequence,
      ]);
      const pdf = await module.renderBoardPdf(objects, (page, area, referenceScene) => {
        return canvasModule.renderBoardPage(page, area, referenceScene, scene.richTextFormats, output.textBackgroundsFor(page, area));
      }, sequence ? orderedPresentationFrames(presentationFrames, sequence) : undefined);
      output.download(pdf, `${board.name}.pdf`);
    } catch (error) { setNotice(errorText(error)); }
    finally { setExportingPdf(false); }
  }

  async function exportSelectedFrames(frames: BoardObject[]) {
    if (exportingPdf || pptxExport.current) return;
    setExportingPdf(true);
    try {
      const output = captureVisualExport();
      const { renderSelectedFramesPdf } = await import('./board-pdf');
      const pdf = await renderSelectedFramesPdf(objects, frames, (page, area, referenceScene) => {
        return canvasModule.renderBoardPage(page, area, referenceScene, scene.richTextFormats, output.textBackgroundsFor(page, area));
      });
      output.download(pdf, `${board.name}-cadres.pdf`);
    } catch (error) { setNotice(errorText(error)); }
    finally { setExportingPdf(false); }
  }

  const canExportEditablePowerPoint = canReplicateContent && contentReady && status === 'live' && hasFrames
    && !presentationOpen && !sharedPresentation && !presentationOffer && !privateRoundActive
    && !(breakoutSession?.lockNavigation && breakoutSession.frameId);

  async function exportPptx(editable = false) {
    if (exportingPdf || pptxExport.current || !contentReady || (editable && !canExportEditablePowerPoint)) return;
    const controller = new AbortController();
    pptxExport.current = controller;
    setMenu(false);
    setNotice('');
    setExportingPptx(true);
    const exportObjects = objects;
    const formats = scene.richTextFormats;
    try {
      const epoch = requireExportAccess();
      if (editable) {
        const connection = socket.current;
        const assertEditableAccess = () => {
          controller.signal.throwIfAborted();
          requireExportAccess(epoch);
          if (pptxExport.current !== controller || logoutPending.current || !replication.current.connected
            || connection !== socket.current || connection?.readyState !== WebSocket.OPEN
            || !sync.ready || sync.terminal || !checkOrganizationProof.current()) {
            throw new Error('Reconnectez-vous au tableau pour vérifier les droits d’export PowerPoint.');
          }
          const presentation = diagramPresentation.current;
          const breakout = liveBreakoutSession.current;
          if (presentation.local || presentation.shared || presentation.offerId || cursorChatPrivate.current
            || (breakout?.lockNavigation && breakout.frameId)) {
            throw new Error('Quittez la présentation ou l’atelier avant d’exporter des objets modifiables.');
          }
        };
        assertEditableAccess();
        const signal = AbortSignal.any([AbortSignal.timeout(5000), controller.signal]);
        const [module, selector, snapshot] = await Promise.all([
          import('./board-pptx'),
          import('./board-pptx-editable-scene'),
          request<{ sequence: PresentationSequence; objects: BoardObject[]; linkedCopyIds: string[];
            textFormats?: EditablePowerPointTextFormat[] }>(
            sequencePath + '/editable-export', 'GET', undefined, signal,
            { 'X-MonApp-Account': user.id, 'X-MonApp-Pptx-Text-Formats': '1' }),
        ]);
        assertEditableAccess();
        const requireConfirmedFormats = () => {
          if (snapshot.objects.some(({ id }) => sync.objects.get(id)?.stickySketch?.length)) {
            throw new Error('Un post-it dessiné exige un export de présentation en image.');
          }
          const known = { has: (id: string) => Boolean(formats?.has(id) || sync.richTextFormats.has(id)) };
          const returned = new Set(snapshot.textFormats?.map(({ objectId }) => objectId));
          if ((snapshot.textFormats === undefined && snapshot.objects.some(({ id }) => known.has(id)))
            || missingShapeFormats(snapshot.objects, known, returned)) {
            throw new Error('Ce serveur ne confirme pas la mise en forme enrichie. Vous pouvez exporter la présentation en images.');
          }
        };
        requireConfirmedFormats();
        const slides = await selector.prepareEditablePowerPointScene(snapshot.objects, snapshot.sequence,
          new Set(snapshot.linkedCopyIds), snapshot.textFormats);
        assertEditableAccess();
        const file = await module.renderEditableBoardPresentationPptx(slides, controller.signal);
        assertEditableAccess();
        requireConfirmedFormats();
        downloadBoardContent(epoch, file, board.name + '-modifiable.pptx');
        return;
      }
      const [module, sequence] = await Promise.all([
        import('./board-pptx'),
        hasFrames && status === 'live' ? refreshSequence(AbortSignal.any([AbortSignal.timeout(5000), controller.signal])) : presentationSequence,
      ]);
      const { slides: maxSlides, imageBytes: maxImageBytes } = module.boardPresentationPptxLimits;
      const frames = orderedPresentationFrames(exportObjects, sequence);
      if (!frames.length && orderedPresentationFrames(exportObjects).length) throw new Error('Aucun cadre n’est inclus dans cette présentation.');
      if (frames.length > maxSlides) throw new Error(`Réduisez la présentation à ${maxSlides} cadres pour l’export PowerPoint.`);
      const areas = frames.length ? frames : [undefined];
      const slides = [];
      let bytes = 0;
      for (const [index, frame] of areas.entries()) {
        controller.signal.throwIfAborted();
        requireExportAccess(epoch);
        const rendered = await canvasModule.renderBoardPage(exportObjects, frame, undefined, formats);
        bytes += rendered.image.size;
        if (bytes > maxImageBytes) throw new Error('Les images dépassent la taille disponible pour cet export PowerPoint.');
        slides.push({ title: frame?.text?.trim() || (frame ? `Cadre ${index + 1}` : board.name), ...rendered });
      }
      const file = await module.renderBoardPresentationPptx(slides, controller.signal);
      controller.signal.throwIfAborted();
      downloadBoardContent(epoch, file, `${board.name}.pptx`);
    } catch (error) { if (!controller.signal.aborted) setNotice(errorText(error)); }
    finally {
      if (pptxExport.current === controller) {
        pptxExport.current = null;
        setExportingPptx(false);
      }
    }
  }

  function chooseLocalImage(replace: BoardObject | null = null) {
    if (!workshopToolAllowed('images')) { setNotice(workshopToolUnavailable); return; }
    replaceImage.current = replace;
    imageInput.current?.click();
  }

  function runCanvasCreationShortcut(action: CanvasCreationShortcut, point: Point) {
    if (!canEdit || activeDiagram.current || presenting || sharedCanvas || coverPicking || dialog
      || accessLost || loggingOut || prototypeLink || !sync.writeAllowed) return;
    if (action === 'line') {
      insertCanvasObject(point, 'line');
      return;
    }
    if (hasRichTextWork()) {
      setNotice('Terminez la saisie en cours avant d’ajouter un objet.');
      return;
    }
    if (action === 'connector') {
      if (workshopCreationAllowed('connector')) setTool('connector');
    } else if (!fileJobs.current) chooseLocalImage();
  }

  async function addLocalImage(file: File, replace: BoardObject | null) {
    if (!workshopToolAllowed('images')) { setNotice(workshopToolUnavailable); return; }
    try {
      const point = viewCenter.current;
      const object = await readImage(file, point);
      if (replace) {
        enqueue(newOperation({ kind: 'update', objectId: replace.id, patch: { url: object.url } }));
      } else {
        createObjects([object]);
      }
    } catch (error) { setNotice(errorText(error)); }
  }

  async function dropLocalImages(files: readonly File[], point: Point) {
    const session = contextWriteSession.current;
    const connection = socket.current;
    const scope = sync.draftScope;
    const role = replication.current.role;
    const breakout = liveBreakoutSession.current;
    const frameId = breakout?.lockNavigation ? breakout.frameId : undefined;
    const parent = frameId ? sync.objects.get(frameId) : undefined;
    const privateEpoch = privateRoundEpoch.current;
    const batch = files.length > 1;
    const stillCurrent = () => {
      const { revoked, renewingSession, role: currentRole } = replication.current;
      const presentation = diagramPresentation.current;
      const latestBreakout = liveBreakoutSession.current;
      return contextWriteSession.current === session && sync.draftScope === scope && sync.ready && sync.writeAllowed && !sync.terminal
        && socket.current === connection && connection?.readyState === WebSocket.OPEN
        && !revoked && !renewingSession && currentRole === role
        && !logoutPending.current && privateRoundEpoch.current === privateEpoch && !cursorChatPrivate.current
        && !presentation.local && !presentation.shared && !presentation.offerId && !activeDiagram.current
        && !coverPickingRef.current && !hasRichTextWork() && workshopToolAllowed('images') && checkOrganizationProof.current()
        && latestBreakout?.id === breakout?.id && latestBreakout?.lockNavigation === breakout?.lockNavigation
        && latestBreakout?.frameId === breakout?.frameId
        && (!parent || sync.objects.get(parent.id) === parent && !sync.pendingByObject.has(parent.id));
    };
    if (!files.length || !session || !scope || (role !== 'owner' && role !== 'editor') || fileJobs.current || !stillCurrent()) return;
    if (batch && breakout) return;
    if (frameId && (navigationFrame?.id !== frameId || parent?.type !== 'frame' || parent.locked)) return;
    const bounds = parent ?? declaredCanvasBoundsRef.current;
    if (bounds && !canvasBoundsContainPoint(bounds, point)) return;
    try {
      if (batch) {
        if (files.length > localImageDropBatchLimit || files.some(file => !isLocalImageType(file.type))
          || files.reduce((total, file) => total + file.size, 0) > localImageFileLimit) {
          throw new Error(`Déposez jusqu’à ${localImageDropBatchLimit} images PNG, JPEG, GIF, WebP ou AVIF, pour un total de 12 Mo maximum.`);
        }
        // The atomic creation message also carries operation identifiers, scope and geometry.
        const encodedLimit = Math.floor((atomicLifecycleMessageLimit - 4096) / files.length);
        const images = await readLocalFile(async () => {
          const decoded: BoardObject[] = [];
          for (const file of files) {
            if (!stillCurrent()) return [];
            decoded.push(await imageFromFile(file, point, encodedLimit));
          }
          return decoded;
        });
        if (!images.length || !stillCurrent()) return;
        const placements = placeImageDropBatch(images, point);
        const latestBounds = declaredCanvasBoundsRef.current;
        if (latestBounds && placements.some(image => !canvasBoundsContainTarget(latestBounds, image))) {
          setNotice('Toutes les images doivent tenir dans le canevas. Déposez-les plus près du centre.');
          return;
        }
        const selection = selectionContext.current;
        enqueueOperations(placements.map(object => newOperation({ kind: 'create', object })), true, {
          waitForCommit: true,
          accept: () => {
            if (selectionContext.current !== selection) return;
            onSelection(placements.map(image => image.id));
            setTool('select');
          },
        });
        return;
      }
      const object = await readImage(files[0], point);
      if (!stillCurrent()) return;
      const latestBounds = parent ?? declaredCanvasBoundsRef.current;
      if (latestBounds && !canvasBoundsContainTarget(latestBounds, object)) {
        setNotice(parent ? 'L’image doit tenir entièrement dans le cadre d’atelier.' : 'L’image doit tenir entièrement dans le canevas.');
        return;
      }
      if (parent) object.frameParentId = parent.id;
      createObjects([object]);
    } catch (error) {
      if (stillCurrent()) setNotice(errorText(error));
    }
  }

  function dropLocalPdf(file: File, point: Point) {
    const connection = socket.current;
    const scope = sync.draftScope;
    const role = replication.current.role;
    const privateEpoch = privateRoundEpoch.current;
    const authorize = () => {
      const access = replication.current;
      const presentation = diagramPresentation.current;
      return access.role === role && (role === 'owner' || role === 'editor') && access.allowed
        && !access.revoked && !access.renewingSession && !logoutPending.current
        && socket.current === connection && connection?.readyState === WebSocket.OPEN
        && sync.draftScope === scope && sync.ready && sync.writeAllowed && !sync.terminal
        && !declaredCanvasBoundsRef.current && !liveBreakoutSession.current && !cursorChatPrivate.current
        && privateRoundEpoch.current === privateEpoch && !coverPickingRef.current && !activeDiagram.current
        && !presentation.local && !presentation.shared && !presentation.offerId
        && workshopToolAllowed('images') && checkOrganizationProof.current();
    };
    if (!scope || !contextWriteSession.current || hasRichTextWork() || !authorize()) return;
    attachmentOrigin.current = canvasArea.current?.querySelector<HTMLCanvasElement>('canvas.monapp-canvas__surface') ?? null;
    setAttachmentTarget(undefined);
    setAttachmentPdfDrop({ file, point, authorize });
    setMenu(false);
    setDialog('attachments');
  }

  async function changeWorkshopTools(next: WorkshopToolsSelection, expectedVersion: number) {
    const draftScope = sync.draftScope;
    if (board.role !== 'owner' || !canEdit || !draftScope || status !== 'live') throw new Error('Rouvrez le tableau en direct pour modifier les outils.');
    const endpoint = `/boards/${encodeURIComponent(board.id)}/workshop/tools${next.shapes === undefined ? '' : '?shapeTools=1'}`;
    const headers = { 'X-MonApp-Account': user.id };
    try {
      const { workshopTools: confirmed } = await request<{ workshopTools: unknown }>(endpoint, 'PATCH',
        { ...next, expectedVersion, draftScope }, AbortSignal.timeout(6500), headers);
      if (!isWorkshopToolsState(confirmed)) throw new Error('Les outils de l’atelier n’ont pas pu être confirmés.');
      receiveWorkshopTools(confirmed);
    } catch (failure) {
      if (failure instanceof ApiRequestError && failure.status === 409) {
        const { workshopTools: current } = await request<{ workshopTools: unknown }>(endpoint, 'GET', undefined, AbortSignal.timeout(6500), headers);
        receiveWorkshopTools(current);
      }
      throw failure;
    }
  }

  async function addCsv(file: File) {
    const point = viewCenter.current;
    try { createObjects([await readLocalFile(() => tableFromCsv(file, point))]); }
    catch (failure) { setNotice(errorText(failure)); }
  }

  async function duplicateBoard() {
    setMenu(false);
    if (replication.current.renewingSession || !canLeave()) return;
    try {
      const data = await request<{ board: BoardSummary }>(`/boards/${encodeURIComponent(board.id)}/duplicate`, 'POST', {});
      openBoard(data.board.id);
    } catch (error) { setNotice(errorText(error)); }
  }

  const mindMapBranchId = isMindMapNode(selected) ? selected.id : undefined;
  const mindMapBranchSize = useMemo(() => mindMapBranchId ? mindMapDescendantCount(objects, mindMapBranchId) : 0, [objects, mindMapBranchId]);
  const mindMapBranchCollapsed = mindMapBranchId !== undefined && collapsedMindMapBranches.has(mindMapBranchId);
  function toggleMindMapBranch(id: string) {
    if (sync.terminal || !isMindMapNode(getProjectedObject(sync, id))) return;
    setCollapsedMindMapBranches(current => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  const mindMapFold = mindMapBranchId && mindMapBranchSize > 0 && !presenting && contentReady
    && !accessLost && !loggingOut && !renewingSession
    ? <button type="button" className="button button-secondary" aria-expanded={!mindMapBranchCollapsed}
        onClick={() => toggleMindMapBranch(mindMapBranchId)}>
        {mindMapBranchCollapsed ? 'Déplier la branche (' + mindMapBranchSize + ' '
          + (mindMapBranchSize === 1 ? 'nœud masqué' : 'nœuds masqués') + ')' : 'Replier la branche'}
      </button>
    : null;
  const stepConnector = selected?.type === 'connector' ? sync.objects.get(selected.id) : undefined;
  const stepFrom = stepConnector?.fromId ? sync.objects.get(stepConnector.fromId) : undefined;
  const stepTo = stepConnector?.toId ? sync.objects.get(stepConnector.toId) : undefined;
  const canShowConnectorStep = panel === 'properties' && canEdit && sync.connectorStepActions && selected?.type === 'connector';
  const pendingConnectorStep = hasConnectorStepWork() ? connectorStepRetry.current : undefined;
  const retryConnectorStep = !connectorStepBusy && pendingConnectorStep?.input.action === 'insert'
    && pendingConnectorStep.input.connectorId === selected?.id;
  const connectorStepUnavailable = canShowConnectorStep && !retryConnectorStep ? (() => {
    if (!workshopShapesAllowed) return workshopToolUnavailable;
    if (!canReplicateContent) return 'La classification réserve cette action au propriétaire.';
    if (status !== 'live' || !sync.ready || !sync.writeAllowed) return 'Reconnectez le tableau en édition.';
    if (presenting || sharedMode || privateRoundActive || navigationFrame) return 'Quittez la présentation ou l’atelier pour modifier cette liaison.';
    if ([stepConnector, stepFrom, stepTo].some(object => object && sync.pendingByObject.has(object.id))) {
      return 'Attendez la confirmation des modifications sur la liaison.';
    }
    if ([stepConnector, stepFrom, stepTo].some(object => object && linkedCopyIds.has(object.id))) {
      return 'Les copies liées ne peuvent pas servir à cette insertion.';
    }
    return connectorStepReason(stepConnector, stepFrom, stepTo);
  })() : undefined;
  const connectorStepHint = useId();
  useEffect(() => {
    if (!placedConnectorStep || revision < placedConnectorStep.lastRevision) return;
    setPlacedConnectorStep(undefined);
    if (sync.draftScope !== placedConnectorStep.scope || panel !== 'properties' || selectedIds.length !== 1
      || selectedIds[0] !== placedConnectorStep.connectorId || !sync.objects.has(placedConnectorStep.stepId)) return;
    selectAndCenter(placedConnectorStep.stepId, 'properties', placedConnectorStep.propertyFocusFrom);
  }, [panel, placedConnectorStep, revision, selectAndCenter, selectedIds, sync]);

  function insertConnectorStep() {
    const scope = sync.draftScope;
    if (!scope || connectorStepWriting.current || connectorStepUnavailable) return;
    if (retryConnectorStep && pendingConnectorStep) {
      void writeConnectorStep(pendingConnectorStep);
      return;
    }
    if (!stepConnector || !stepFrom || !stepTo) return;
    const order = ++sync.historyOrder;
    void writeConnectorStep({
      input: { action: 'insert', connectorId: stepConnector.id, observedRevision: sync.revision,
        anchor: connectorStepAnchor(stepConnector, stepFrom, stepTo), requestId: crypto.randomUUID(), draftScope: scope },
      accept(receipt, propertyFocusFrom) {
        const entry: HistoryEntry = { redo: [], undo: [], atomic: true, order, afterRevision: receipt.lastRevision,
          connectorStep: { requestId: receipt.requestId, draftScope: scope } };
        setUndoHistory(history => [...history, entry].sort((a, b) => a.order - b.order).slice(-50));
        if (sync.historyOrder === order) setRedoHistory([]);
        setPlacedConnectorStep({ ...receipt, scope, propertyFocusFrom });
        setNotice('Étape insérée dans la liaison.');
      },
    });
  }

  const canExtendShape = panel === 'properties' && workshopShapesAllowed && canEdit && status === 'live' && sync.connectedShapeActions
    && sync.ready && sync.writeAllowed && !sync.terminal && !presenting && !privateRoundActive && !navigationFrame
    && isConnectedShapeSource(selected) && !linkedCopyIds.has(selected.id) && !sync.pendingByObject.has(selected.id);
  const extendingShape = canExtendShape && Array.from(sync.pendingBatches.values()).some(batch => batch.connectedShape);
  function extendShape(sourceId: string, direction: ConnectedShapeDirection) {
    if (!canExtendShape || extendingShape) return;
    const source = sync.objects.get(sourceId);
    if (!isConnectedShapeSource(source) || linkedCopyIds.has(sourceId) || sync.pendingByObject.has(sourceId)) return;
    try {
      const pair = connectedShapePair(source, direction, crypto.randomUUID(), crypto.randomUUID());
      const connectedShape = { sourceId, sourceRevision: sync.revision, direction };
      const scope = sync.draftScope;
      enqueueOperations(pair.map(object => newOperation({ kind: 'create', object })), true, {
        connectedShape,
        accept: () => { connectedShapeSelection.current = { sourceId, targetId: pair[0].id, scope }; },
      });
    } catch (error) { setNotice(errorText(error)); }
  }
  const facilitatorTargetId = canEdit && board.role === 'owner' && status === 'live' && !selectedSyncedCopy
    && !presenting && !privateRoundActive && !navigationFrame && isRootFacilitatorLockTarget(selected, sync.facilitatorLockShapes)
    && !sync.pendingByObject.has(selected.id) ? selected.id : undefined;
  const facilitatorScope = sync.draftScope;
  const facilitatorReady = sync.ready && sync.writeAllowed && !sync.terminal;
  const facilitatorSync = useRef(sync);
  facilitatorSync.current = sync;
  const facilitatorSocket = socket.current;
  const facilitatorProof = organizationProofDeadline.current;
  const activeFacilitatorTransport = useRef<FacilitatorLockTransport | undefined>(undefined);
  const facilitatorTransport = useMemo<FacilitatorLockTransport | undefined>(() => {
    if (!facilitatorTargetId || !facilitatorScope || !facilitatorSocket || !facilitatorReady) return undefined;
    const targetId = facilitatorTargetId;
    const objectPath = '/boards/' + encodeURIComponent(board.id) + '/object-lock/' + encodeURIComponent(targetId);
    const headers = { 'X-MonApp-Account': user.id };
    function requireCurrentTarget(signal: AbortSignal) {
      signal.throwIfAborted();
      const state = facilitatorSync.current;
      const target = state.objects.get(targetId);
      if (activeFacilitatorTransport.current !== transport || socket.current !== facilitatorSocket
        || facilitatorSocket?.readyState !== WebSocket.OPEN || state.terminal || !state.ready || !state.writeAllowed
        || state.draftScope !== facilitatorScope || replication.current.role !== 'owner' || replication.current.renewingSession
        || organizationProofDeadline.current !== facilitatorProof || !checkOrganizationProof.current()
        || cursorChatPrivate.current || breakoutNavigation.current || state.pendingByObject.has(targetId)
        || !isRootFacilitatorLockTarget(target, state.facilitatorLockShapes)) {
        throw new Error('L’objet ou vos droits ont changé. Rouvrez ses propriétés.');
      }
      return target;
    }
    const transport: FacilitatorLockTransport = {
      async read(signal) {
        const target = requireCurrentTarget(signal);
        let result: unknown;
        try {
          const input = await request<unknown>(objectPath, 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(6500)]), headers);
          result = input ?? null;
        } catch (failure) {
          if (!(failure instanceof ApiRequestError && failure.status === 404 && failure.details
            && typeof failure.details === 'object' && 'code' in failure.details && failure.details.code === 'not_found')) throw failure;
        }
        if (requireCurrentTarget(signal) !== target) throw new Error('L’objet a changé. Relisez le verrou.');
        return result;
      },
      async write(change, signal) {
        requireCurrentTarget(signal);
        try {
          const receipt = await request<{ revision: number }>(objectPath, 'PUT', { ...change, draftScope: facilitatorScope },
            AbortSignal.any([signal, AbortSignal.timeout(7500)]), headers);
          if (!Number.isSafeInteger(receipt?.revision)) throw new Error('Reçu du verrou illisible.');
        } catch (failure) {
          if (failure instanceof ApiRequestError) throw failure;
          throw new Error('La demande n’a pas été confirmée. L’état du verrou va être relu.');
        }
        requireCurrentTarget(signal);
      },
    };
    return transport;
  }, [board.id, facilitatorTargetId, facilitatorProof, facilitatorReady, facilitatorScope, facilitatorSocket, user.id]);
  activeFacilitatorTransport.current = facilitatorTransport;
  const [quickLock, setQuickLock] = useState<{ object: BoardObject; transport: FacilitatorLockTransport } | null>(null);
  const closeQuickLock = useCallback(() => {
    setQuickLock(null);
    setDialog(mode => mode === 'facilitator-lock' ? null : mode);
  }, []);
  const quickLockCurrent = quickLock && quickLock.transport === facilitatorTransport && quickLock.object === selected
    && sync.objects.get(quickLock.object.id) === quickLock.object && !breakoutSession && !sharedCanvas;
  useLayoutEffect(() => {
    if (quickLock && (dialog !== 'facilitator-lock' || !quickLockCurrent)) closeQuickLock();
  }, [closeQuickLock, dialog, quickLock, quickLockCurrent]);
  const editorLockObject = board.role === 'editor' && isRootFacilitatorLockTarget(selected, sync.facilitatorLockShapes) && selected.locked ? selected : undefined;
  const confirmedEditorLock = editorLockObject && (panel === 'properties' || editorLockObject.type === 'sticky') && canEdit && status === 'live'
    && !presenting && !privateRoundActive && !navigationFrame ? sync.objects.get(editorLockObject.id) : undefined;
  const activeEditorUnlockTransport = useRef<EditorUnlockTransport | undefined>(undefined);
  const editorUnlockTransport = useMemo<EditorUnlockTransport | undefined>(() => {
    if (!isRootFacilitatorLockTarget(confirmedEditorLock, sync.facilitatorLockShapes) || !confirmedEditorLock.locked || !facilitatorReady
      || !facilitatorScope || !facilitatorSocket) return undefined;
    const target = confirmedEditorLock;
    const lockPath = '/boards/' + encodeURIComponent(board.id) + '/object-lock/' + encodeURIComponent(target.id);
    const headers = { 'X-MonApp-Account': user.id, 'X-MonApp-Draft-Scope': facilitatorScope };
    const transport: EditorUnlockTransport = {
      current() {
        const state = facilitatorSync.current;
        return activeEditorUnlockTransport.current === transport && socket.current === facilitatorSocket
          && facilitatorSocket?.readyState === WebSocket.OPEN && !state.terminal && state.ready && state.writeAllowed
          && state.draftScope === facilitatorScope && replication.current.role === 'editor' && !replication.current.renewingSession
          && organizationProofDeadline.current === facilitatorProof && checkOrganizationProof.current()
          && !cursorChatPrivate.current && !breakoutNavigation.current && state.objects.get(target.id) === target;
      },
      async read(signal) {
        signal.throwIfAborted();
        if (!transport.current()) throw new Error('L’objet ou vos droits ont changé. Rouvrez ses propriétés.');
        let result: unknown;
        try {
          result = await request<unknown>(lockPath, 'GET', undefined, AbortSignal.any([signal, AbortSignal.timeout(6500)]), headers);
        } catch (failure) {
          if (!(failure instanceof ApiRequestError && failure.status === 404 && failure.details
            && typeof failure.details === 'object' && 'code' in failure.details && failure.details.code === 'not_found')) throw failure;
          result = { ordinaryUnlockAllowed: true };
        }
        signal.throwIfAborted();
        if (!transport.current()) throw new Error('L’objet ou vos droits ont changé. Rouvrez ses propriétés.');
        if (result === null || typeof result !== 'object' || Object.keys(result).length !== 1
          || !('ordinaryUnlockAllowed' in result) || typeof result.ordinaryUnlockAllowed !== 'boolean') {
          throw new Error('L’état du verrou est illisible.');
        }
        return result.ordinaryUnlockAllowed;
      },
    };
    return transport;
  }, [board.id, confirmedEditorLock, facilitatorProof, facilitatorReady, facilitatorScope, facilitatorSocket, sync.facilitatorLockShapes, user.id]);
  activeEditorUnlockTransport.current = editorUnlockTransport;
  const selectedTableId = selected?.type === 'table' && panel === 'properties' && !accessLost && !loggingOut ? selected.id : undefined;
  useLayoutEffect(() => {
    setSelectedFields(null);
    if (!selectedTableId || status !== 'live') return;
    const watch: NonNullable<typeof tableFieldWatch.current> = { objectId: selectedTableId, applied: false, revision: sync.revision };
    tableFieldWatch.current = watch;
    const controller = new AbortController();
    void request<unknown>(`/boards/${encodeURIComponent(initialBoard.id)}/table-fields/${encodeURIComponent(selectedTableId)}`,
      'GET', undefined, controller.signal, { 'X-MonApp-Account': user.id, 'X-MonApp-Table-Relations': '1' }).then(value => {
      if (tableFieldWatch.current !== watch || watch.applied) return;
      watch.fields = normalizeTableFieldState(value);
      setSelectedFields({ objectId: selectedTableId, state: watch.fields });
    }).catch(() => {});
    return () => {
      tableFieldWatch.current = null;
      controller.abort();
    };
  }, [initialBoard.id, selectedTableId, status, tableFieldReload, user.id]);
  const gridExpanded = dialog === 'expanded-grid' && selected?.type === 'table' && selected.id === expandedGridId.current
    && panel === 'properties' && !accessLost && !loggingOut;
  useLayoutEffect(() => {
    if (dialog !== 'expanded-grid') expandedGridId.current = null;
    else if (!gridExpanded) setDialog(null);
  }, [dialog, gridExpanded]);
  const gridExpansion: TableEditorExpansion | undefined = selected?.type === 'table' && !accessLost && !loggingOut ? {
    expanded: gridExpanded,
    open: () => {
      if (dialog !== null) return;
      expandedGridId.current = selected.id;
      setDialog('expanded-grid');
    },
    render: content => <Dialog title="Grille du tableau" icon="expand" wide onClose={() => setDialog(null)}>{content}</Dialog>,
  } : undefined;
  const exportableFrame = canReplicateContent && selected?.type === 'frame' && selected.w > 0 && selected.h > 0 ? selected : undefined;
  const exportCommandMode = dialog === 'export-commands';
  const selectionForExport = canReplicateContent && selectedIds.length > 0
    && (panel === 'properties' || dialog === 'commands' || exportCommandMode) ? getSelection() : [];
  const exportableFrames = selectionForExport.length === selectedIds.length
    && selectionForExport.every(object => object.type === 'frame' && object.w > 0 && object.h > 0) ? selectionForExport : [];
  const showStyleActions = canReplicateSelection && (panel === 'properties' || dialog === 'commands');
  const canCopySelectionStyle = showStyleActions && styleObject(selected);
  const canApplySelectionStyle = showStyleActions && !!styleClipboard && styleClipboard.scope === currentEditScope
    && styleClipboard.epoch === replication.current.epoch && selectedIds.some(id => {
      const target = getProjectedObject(sync, id);
      return styleObject(target) && !target.locked;
    });
  const selectedSource = isCardMirror(selected) ? cardMirrorSource(selected, cardLookup) : undefined;
  const canListSyncedCopies = Boolean(selected && supportsSyncedCopy(selected.type) && sync.objects.has(selected.id))
    && status === 'live' && !accessLost && !loggingOut && !presenting;
  const canCopyForSync = canListSyncedCopies && canInsertSyncedCopy && canReplicateContent && !selectedSyncedCopy
    && selected?.rotationActive !== true;
  const navigationActive = canListSyncedCopies && syncedNavigation?.objectId === selected?.id && syncedNavigation?.role === board.role;
  const markerActive = canCopyForSync && syncedMarker?.objectId === selected?.id && syncedMarker?.role === board.role;
  useEffect(() => {
    if ((dialog === 'synced-navigation' && !navigationActive) || (dialog === 'synced-marker' && !markerActive)) closeSyncedAction();
  }, [closeSyncedAction, dialog, markerActive, navigationActive]);

  async function copyForSync(trigger: HTMLButtonElement) {
    const connection = socket.current;
    if (!selected || !canCopyForSync || !replication.current.allowed || !sync.writeAllowed || connection?.readyState !== WebSocket.OPEN) return;
    const url = boardLink(board.id);
    url.hash = new URLSearchParams({ object: selected.id }).toString();
    const text = syncedCopyClipboardText(url);
    const role = board.role;
    const currentScope = sync.draftScope;
    const anchor = { objectId: selected.id };
    syncedActionAnchor.current = anchor;
    const stillCurrent = () => syncedActionAnchor.current === anchor && socket.current === connection && connection.readyState === WebSocket.OPEN
      && sync.draftScope === currentScope && sync.writeAllowed && replication.current.role === role && replication.current.allowed;
    try {
      await navigator.clipboard.writeText(text);
      if (stillCurrent()) setNotice('Référence de copie liée copiée.');
      if (syncedActionAnchor.current === anchor) syncedActionAnchor.current = null;
    } catch {
      if (!stillCurrent()) {
        if (syncedActionAnchor.current === anchor) syncedActionAnchor.current = null;
        return;
      }
      syncedActionOrigin.current = trigger;
      setSyncedMarker({ text, role, objectId: selected.id });
      setDialog('synced-marker');
    }
  }
  const extraTool = moreTools.find(item => item.id === tool);
  const brushTool: BrushTool = tool === 'highlight' ? 'highlight' : 'pen';
  function updateBrush(preset: BrushPreset) {
    const next = { ...brushPresets, [brushTool]: preset };
    setBrushPresets(next);
    saveBrushPresets(user.id, next);
  }
  const replacing = replaceVisible && canEdit;
  const exactSearch = panel === 'outline' && (replacing || outlineCase || outlineWholeWord);
  const outlineQuery = panel === 'outline' && !exactSearch ? foldSearch(outlineSearch.trim()) : '';
  const searchPattern = useMemo(() => exactSearch ? textSearchPattern(outlineSearch.trim(), outlineCase, outlineWholeWord) : null,
    [exactSearch, outlineSearch, outlineCase, outlineWholeWord]);
  const activeOutlineType = panel === 'outline' ? outlineType : 'all';
  const activeOutlineTag = panel === 'outline' ? stickyTagKey(outlineTag.trim()) : '';
  const canFilterNoteColor = activeOutlineType === 'all' || activeOutlineType === 'sticky';
  const activeOutlineColor = panel === 'outline' && canFilterNoteColor ? outlineColor : '';
  const activeOutlineEditor = noteEditorScope && noteEditorFiltersActive ? outlineEditor : '';
  const [noteEditorIds, outlineEditors] = useMemo(() => {
    const ids = new Map<string, string>();
    const choices = new Map<string, { name: string; count: number }>();
    if (noteEditorSnapshot && noteEditorFiltersActive) {
      const editors = new Map(noteEditorSnapshot.editors.map(editor => [editor.objectId, editor]));
      for (const object of mindMapView.objects) {
        if (object.type !== 'sticky') continue;
        const editor = editors.get(object.id);
        const key = editor && 'key' in editor ? editor.key : editor?.kind ?? 'unknown';
        const name = noteEditorName(editor);
        ids.set(object.id, key);
        const choice = choices.get(key);
        if (choice) choice.count++;
        else choices.set(key, { name, count: 1 });
      }
    }
    return [ids, choices] as const;
  }, [mindMapView.objects, noteEditorFiltersActive, noteEditorSnapshot]);
  const outlineVisibleObjects = useMemo(() => {
    if (panel !== 'outline' || !syncedCopies.size) return mindMapView.objects;
    return mindMapView.objects.map(object => {
      const source = syncedCopies.get(object.id);
      if (!source) return object;
      const { type, text, shape, fill, color } = source;
      return { ...object, type, text, shape, fill, color };
    });
  }, [mindMapView.objects, panel, syncedCopies]);
  const outlineColors = useMemo(() => {
    const counts = new Map<string, number>();
    if (panel !== 'outline' || !outlineFilters || !canFilterNoteColor) return counts;
    if (outlineColor) counts.set(outlineColor, 0);
    for (const object of outlineVisibleObjects) {
      const color = stickySearchColor(object);
      if (color) counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    return counts;
  }, [canFilterNoteColor, outlineVisibleObjects, outlineColor, outlineFilters, panel]);
  const outlineObjects = useMemo(() => {
    if (!searchPattern && !outlineQuery && activeOutlineType === 'all' && !activeOutlineTag && !activeOutlineColor && !activeOutlineEditor) return outlineVisibleObjects;
    return outlineVisibleObjects.filter(object => {
      const unavailableCopy = linkedCopyIds.has(object.id) && !syncedCopies.has(object.id);
      if (activeOutlineType !== 'all' && (object.type !== activeOutlineType || unavailableCopy)) return false;
      if (activeOutlineTag && !object.tags?.some(tag => stickyTagKey(tag) === activeOutlineTag)) return false;
      if (activeOutlineColor && stickySearchColor(object) !== activeOutlineColor) return false;
      if (activeOutlineEditor && noteEditorIds.get(object.id) !== activeOutlineEditor) return false;
      if (searchPattern) return matchesObjectText(object, searchPattern, activeOutlineType);
      const text = object.type === 'document' ? boardDocumentPreview(object).text
        : object.type === 'chart' ? chartSearchText(object) : object.text ?? '';
      const type = unavailableCopy ? '' : objectLabel(object);
      return !outlineQuery || foldSearch(`${text} ${object.imageAlt ?? ''} ${object.cardDescription ?? ''} ${type} ${object.tags?.join(' ') ?? ''}`).includes(outlineQuery);
    });
  }, [outlineVisibleObjects, searchPattern, activeOutlineType, activeOutlineTag, activeOutlineColor, activeOutlineEditor,
    linkedCopyIds, syncedCopies, noteEditorIds, outlineQuery]);
  const replaceable = useMemo(() => replacing && searchPattern
    ? outlineObjects.filter(object => !linkedCopyIds.has(object.id) && !object.locked && object.type !== 'document' && object.type !== 'chart') : [],
    [replacing, searchPattern, outlineObjects, linkedCopyIds]);
  const outlinePageCount = Math.max(1, Math.ceil(outlineObjects.length / outlinePageSize));
  const currentOutlinePage = Math.min(outlinePage, outlinePageCount);
  const outlineSelection = useMemo(() => new Set(selectedIds), [selectedIds]);
  const activeOutlineResults = contentReady && showBoardPanel && panel === 'outline' && !navigationFrame
    && Boolean(outlineQuery || searchPattern || activeOutlineType !== 'all' || activeOutlineTag || activeOutlineColor || activeOutlineEditor);
  const outlineResultNavigation = activeOutlineResults && outlineObjects.length > 1;
  const outlineResultIndex = outlineResultNavigation && selectedIds.length === 1
    ? outlineObjects.findIndex(object => object.id === selectedIds[0]) : -1;
  function stepOutlineResult(step: -1 | 1) {
    if (!outlineResultNavigation) return;
    const total = outlineObjects.length;
    const index = outlineResultIndex < 0 ? (step === 1 ? 0 : total - 1) : (outlineResultIndex + step + total) % total;
    if (selectAndCenter(outlineObjects[index].id, 'outline')) setOutlinePage(Math.floor(index / outlinePageSize) + 1);
  }
  const canShowOutlineResults = activeOutlineResults && !accessLost && !loggingOut && !renewingSession
    && !presenting && !privateRoundActive;
  const outlineCanvasMatches = useMemo(() => {
    if (!canShowOutlineResults) return [];
    const area = showOutsideCanvas ? undefined : declaredCanvasBounds;
    const indexed = area && new Map(mindMapView.objects.map(object => [object.id, object]));
    return outlineObjects.filter(object => {
      if (object.opacity === 0) return false;
      if (!area || !indexed) return true;
      const bounds = isConnectionLine(object) ? connectionLineBounds(object, indexed) : object;
      return canvasBoundsContainPoint(area, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 });
    }).map(object => object.id);
  }, [canShowOutlineResults, declaredCanvasBounds, mindMapView.objects, outlineObjects, showOutsideCanvas]);
  const searchMatchIds = useMemo(() => outlineCanvasMatches.length ? new Set(outlineCanvasMatches) : undefined, [outlineCanvasMatches]);
  const outlineResultSelection = replacing ? [] : outlineCanvasMatches;
  function selectOutlineResults(trigger: HTMLButtonElement) {
    if (!outlineResultSelection.length || sync.terminal || breakoutNavigation.current || logoutPending.current) return;
    onSelection(outlineResultSelection);
    setTool('select');
    command('selection', outlineResultSelection, trigger);
  }
  const arrangementSelection = useMemo(() => canEdit && (panel === 'properties' || selectedIds.length > 1)
    ? selectionWithGroups(objects, selectedIds) : [], [canEdit, objects, panel, selectedIds]);
  const pendingStep = pendingLayerStep(sync);
  const arrangementPending = !!pendingStep || arrangementSelection.some(object => sync.pendingByObject.has(object.id));
  const packingLayout = arrangementSelection.some(object => object.type === 'frame')
    ? frameMoveSelection(objects, arrangementSelection.map(object => object.id)) : undefined;
  const canClusterNotes = canEdit && status === 'live' && !presenting && !navigationFrame && !noteClusterBusy &&
    selectedIds.length >= 2 && selectedIds.length <= maximumClusterNotes && selectedIds.every(id => {
      const object = getProjectedObject(sync, id);
      return object?.type === 'sticky' && !object.locked && object.frameParentId == null && object.groupId == null && !sync.pendingByObject.has(id);
    });
  const noteSelection = canReplicateSelection && (panel === 'properties' || dialog === 'commands')
    ? confirmedSummaryNotes(sync, selectedIds) : undefined;
  const canSummarizeNotes = noteSelection?.some(note => note.text?.trim());
  const canCreateTableFromNotes = !privateRoundActive && noteSelection?.some(note => note.text?.trim() || note.tags?.length);
  const noteSummaryAccess = dialog === 'note-summary' && !!readNoteSummaryAccess();
  const currentSummarySources = noteSummaryAccess ? resolveNoteSummarySources() : undefined;
  const summarySourcesFresh = currentSummarySources?.every((note, index) => note === noteSummary?.notes?.[index]);
  useLayoutEffect(() => {
    if (dialog === 'note-summary' && !noteSummaryAccess) closeNoteSummary();
    else if (dialog !== 'note-summary' && noteSummary) setNoteSummary(undefined);
    else if (noteSummary?.notes && !summarySourcesFresh) setNoteSummary({ ...noteSummary, notes: undefined });
  }, [closeNoteSummary, dialog, noteSummary, noteSummaryAccess, summarySourcesFresh]);
  const syncingBatch = sync.pendingBatches.size > 0;
  const pendingGridPreview = gridAreaAvailable && gridAreaPreview && gridAreaPreview.draftScope === sync.draftScope
    && (gridAreaPreview.revision === undefined || revision < gridAreaPreview.revision) ? gridAreaPreview.changes : undefined;
  const gridAreaSettling = gridAreaBusy || pendingGridPreview !== undefined;
  const historyBusy = syncingBatch || sync.pendingCompletions.size > 0 || richTextWriting || richCellWriting || noteClusterBusy
    || gridAreaSettling || unlockAllBusy || tableCopyBusy || imageCropWriting || connectorAttachmentBusy;
  const statusLabel = status === 'live' ? recoveringDrafts ? 'Récupération des brouillons…' : pendingCount || processingFiles ? 'Synchronisation' : 'En direct' : status === 'offline' ? 'Hors ligne' : 'Connexion…';
  const zoomLabel = `${zoomPercent}%`;
  const panelTitles: Record<Panel, string> = { outline: 'Plan du tableau', properties: 'Propriétés', comments: 'Commentaires', discussion: 'Discussion du tableau', history: 'Historique', workshop: 'Atelier' };
  const panelHeadingRef = panel === 'outline' ? outlineHeading : panel === 'properties' ? propertyHeading : panel === 'discussion' ? roomChatHeading : undefined;
  const panelIcons: Record<Panel, IconName> = { outline: 'layers', properties: 'settings', comments: 'comment', discussion: 'discussion', history: 'history', workshop: 'people' };
  function changeGrid(preferences: GridPreferences) {
    if (preferences.style !== 'none') lastVisibleGrid.current = preferences.style;
    setGrid(preferences);
    saveGridPreferences(user.id, preferences);
  }

  async function changeBackground(next: BoardBackground) {
    const draftScope = sync.draftScope;
    if (!canEdit || !draftScope || status !== 'live') throw new Error('Connectez-vous au tableau pour modifier le fond.');
    const observed = backgroundChanges.current;
    const result = await request<{ background: BoardBackground }>(`/boards/${encodeURIComponent(board.id)}/appearance`, 'PATCH', { background: next, draftScope }, AbortSignal.timeout(6500));
    if (observed === backgroundChanges.current && isBoardBackground(result.background)) {
      setBoard(current => ({ ...current, background: result.background }));
    }
  }

  async function changeCanvasBounds(bounds: BoardCanvasBounds | null, expectedVersion: number) {
    const draftScope = sync.draftScope;
    if (board.role !== 'owner' || !canEdit || !draftScope || status !== 'live') throw new Error('Rouvrez le tableau en direct pour modifier ses dimensions.');
    const endpoint = `/boards/${encodeURIComponent(board.id)}/appearance/canvas-bounds`;
    const headers = { 'X-MonApp-Account': user.id };
    function accept(value: unknown) {
      if (!isBoardCanvasBoundsState(value)) throw new Error('Le réglage du canevas n’a pas pu être confirmé.');
      setCanvasBounds(current => current && current.version >= value.version ? current : value);
    }
    try {
      const { canvasBounds: confirmed } = await request<{ canvasBounds: unknown }>(endpoint, 'PATCH',
        { bounds, expectedVersion, draftScope }, AbortSignal.timeout(6500), headers);
      accept(confirmed);
    } catch (failure) {
      if (failure instanceof ApiRequestError && failure.status === 409) {
        const { canvasBounds: current } = await request<{ canvasBounds: unknown }>(endpoint, 'GET', undefined, AbortSignal.timeout(6500), headers);
        accept(current);
      }
      throw failure;
    }
  }

  const selectedGridCandidate = selected?.frameParentId ? sync.objects.get(selected.frameParentId) : undefined;
  const selectedGridParent = isGridArea(selectedGridCandidate) ? selectedGridCandidate : undefined;
  const gridSourceIds = gridAreaAvailable && selectedIds.length <= gridAreaLimit ? selectedIds.filter(id => {
    const note = sync.objects.get(id);
    return note && canOrganizeGridNote(note) && note.frameParentId == null && !linkedCopyIds.has(id) && !sync.pendingByObject.has(id);
  }) : [];
  const canCreateGridFromSelection = gridAreaAvailable && !gridAreaBusy && gridSourceIds.length > 0
    && gridSourceIds.length === selectedIds.length;

  function createGridArea(noteIds: string[] = [], point?: Point) {
    const center = getViewCenter();
    const notes = noteIds.flatMap(id => {
      const object = sync.objects.get(id);
      return object ? [object] : [];
    }).sort((a, b) => a.y - b.y || a.x - b.x);
    const width = 420;
    const { h: emptyHeight } = layoutGridArea({ x: 0, y: 0, w: width }, []);
    const x = notes.length ? Math.min(...notes.map(note => note.x)) - 20 : point?.x ?? center.x - width / 2;
    const y = notes.length ? notes[0].y - 20 : point?.y ?? center.y - emptyHeight / 2;
    if (point && declaredCanvasBounds && !canvasBoundsContainTarget(declaredCanvasBounds, { x, y, w: width, h: emptyHeight })) {
      setNotice('Choisissez un emplacement où toute la zone en grille tient dans le canevas.');
      return;
    }
    if (editGridArea({ kind: 'create', id: crypto.randomUUID(),
      placement: { x, y, w: width, text: 'Zone en grille', noteIds: notes.map(note => note.id) } })) {
      setTool('select');
      focusBoardSurface();
    }
  }

  function moveGridNote(direction: -1 | 1 | 'outside') {
    if (!selected || !selectedGridParent) return;
    const currentIndex = selectedGridParent.gridArea.noteIds.indexOf(selected.id);
    if (currentIndex < 0) return;
    const destination: Extract<GridAreaEdit, { kind: 'note' }>['destination'] = direction === 'outside'
      ? { outside: { x: selectedGridParent.x + selectedGridParent.w + 24, y: selected.y, parentId: null } }
      : { areaId: selectedGridParent.id, index: currentIndex + direction };
    if ('index' in destination && (destination.index < 0 || destination.index >= selectedGridParent.gridArea.noteIds.length)) return;
    editGridArea({ kind: 'note', source: selected, destination, observedRevision: sync.revision });
  }

  function updateObject(patch: Extract<BoardOperation, { kind: 'update' }>['patch']) {
    if (!selected) return false;
    if (patch.x !== undefined || patch.y !== undefined || patch.w !== undefined || patch.h !== undefined) {
      if (isGridArea(selected)) {
        return editGridArea({ kind: 'geometry', source: selected, observedRevision: sync.revision,
          geometry: { x: patch.x ?? selected.x, y: patch.y ?? selected.y, w: patch.w ?? selected.w } });
      }
      if (selectedGridParent) return false;
    }
    if (isCardMirror(selected) && mirroredCardFields.some(key => Object.hasOwn(patch, key))) {
      if (!selectedSource || selectedSource.locked || selected.locked || Object.keys(patch).some(key => !mirroredCardFields.some(field => field === key))) return false;
      return enqueue(newOperation({ kind: 'update', objectId: selectedSource.id, patch,
        ...(patch.text !== undefined ? { expectedText: selectedSource.text ?? null } : {}),
        ...(hasCardDates(patch) ? { expectedCardDates: cardDates(selectedSource) } : {}) }));
    }
    if (selected.type === 'frame' && (patch.x !== undefined || patch.y !== undefined) && hasSelectedFrameContents([selected], sync)) {
      const current = getProjectedObject(sync, selected.id);
      const layout = frameMoveSelection(projectObjects(sync), [selected.id]);
      if (!layout.ok) { setNotice(layout.error.message); return false; }
      if (!current) return false;
      const movement = frameTranslation(layout.objects, { x: (patch.x ?? current.x) - current.x, y: (patch.y ?? current.y) - current.y });
      if (!movement.ok) { setNotice(movement.error.message); return false; }
      return enqueueAtomic(movement.operations.map(newOperation));
    }
    if (sync.textResize && selected.type === 'text' && isShapeRotationTarget(selected) && selected.fontSize === undefined
      && patch.fontSize != null && Object.keys(patch).length === 1 && !linkedCopyIds.has(selected.id)) {
      if (scene.observedRevision === undefined || sync.pendingByObject.has(selected.id)) {
        setNotice('Attendez la confirmation avant de modifier la taille du texte.');
        return false;
      }
      return enqueue(newOperation({ kind: 'update', objectId: selected.id, patch,
        expectedFrameLayout: { ...frameLayoutGuard(selected), textResize: {
          observedRevision: scene.observedRevision, w: selected.w, h: selected.h, fontSize: null,
          rotation: selected.rotation ?? 0, active: selected.rotationActive === true,
        } } }));
    }
    const expectedText = (isConnectionLine(selected) || isCard(selected) || selected.type === 'code' || selected.type === 'document' || selected.type === 'chart')
      && patch.text !== undefined ? selected.text ?? null : undefined;
    return enqueue(newOperation({ kind: 'update', objectId: selected.id, patch, ...(expectedText !== undefined && { expectedText }),
      ...(patch.frameParentId !== undefined ? { expectedFrameLayout: frameLayoutGuard(selected) } : {}),
      ...(patch.prototypeTargetId !== undefined ? { expectedPrototypeTargetId: selected.prototypeTargetId ?? null } : {}),
      ...(isCard(selected) && hasCardDates(patch) ? { expectedCardDates: cardDates(selected) } : {}) }));
  }

  function boardTags() {
    const choices = new Map<string, string>();
    for (const object of projectObjects(sync)) {
      for (const tag of object.tags ?? []) if (!choices.has(stickyTagKey(tag))) choices.set(stickyTagKey(tag), tag);
      if (choices.size >= 150) break;
    }
    return [...choices.values()].slice(0, 150).sort(new Intl.Collator('fr').compare);
  }

  function changeStickyTags(id: string, tags: string[], expectedTags: string[], completion: PendingCompletion) {
    return enqueueOperations([newOperation({ kind: 'update', objectId: id, patch: { tags }, expectedTags })], true, undefined, completion);
  }

  function replaceMatchingText(all: boolean) {
    if (!canEdit || !searchPattern || !replaceable.length || syncingBatch) return;
    const targets = all ? replaceable : [replaceable.find(object => selectedIds.includes(object.id)) ?? replaceable[0]];
    if (targets.length > 200) { setNotice('Affinez la recherche pour modifier au plus 200 objets à la fois.'); return; }
    const operations: BoardOperation[] = [];
    for (const object of targets) {
      const previous = object.text ?? '';
      const text = replaceObjectText(previous, searchPattern, replacement, all);
      if (text === previous) continue;
      if (text.length > 8192) { setNotice('Le remplacement dépasse la longueur autorisée pour un objet.'); return; }
      operations.push(newOperation({ kind: 'update', objectId: object.id, patch: { text }, expectedText: previous }));
    }
    if (!operations.length) { setNotice('Le texte est identique après remplacement.'); return; }
    enqueueOperations(operations, true, { accept: () => setNotice(operations.length === 1 ? 'Texte remplacé.' : `Texte remplacé dans ${operations.length} objets.`) });
  }

  function boardCanvasConnection() {
    const connection = socket.current;
    const access = replication.current;
    const proof = organizationProofDeadline.current;
    if (status !== 'live' || !contentReady || !sync.ready || sync.terminal || connection?.readyState !== WebSocket.OPEN
      || accessLost || loggingOut || logoutPending.current || renewingSession || !access.connected || access.revoked
      || access.renewingSession || access.role !== board.role
      || (proof && (proof.monotonic <= performance.now() || proof.wall <= Date.now()))
      || presentationOpen || diagramPresentation.current.shared || sharedPresentation || presentationOffer || breakoutSession?.lockNavigation || cursorChatPrivate.current
      || coverPicking || dialog) return null;
    return connection;
  }

  function diagramConnection() {
    return boardCallOpen || recordingOpen ? null : boardCanvasConnection();
  }

  function prototypeEditingConnection() {
    return canEdit && sync.writeAllowed && sync.draftScope && !privateRoundActive && !activeDiagram.current
      && showBoardPanel && panel === 'properties' ? boardCanvasConnection() : null;
  }

  const canLinkPrototypeOnCanvas = Boolean(prototypeEditingConnection()
    && selected && !selectedSyncedCopy && !selected.prototypeControl && !selected.prototypeBranch && canBePrototypeHotspot(selected)
    && !selected.locked && sync.objects.get(selected.id) === selected && !sync.pendingByObject.has(selected.id)
    && presentationFrames.some(frame => sync.objects.get(frame.id) === frame && !sync.pendingByObject.has(frame.id)));

  function updatePrototypeBranch(source: PrototypeLinkSource, after: PrototypeLinkDefinition, completion: PendingCompletion) {
    if (!selected || !prototypeEditingConnection() || selectedSyncedCopy || selected.locked
      || selected.prototypeControl || !canBePrototypeHotspot(selected)) return false;
    const confirmed = sync.objects.get(selected.id);
    if (confirmed !== source.object || sync.pendingByObject.has(selected.id)) {
      completion.reject?.('La liaison a changé. Annulez puis ouvrez de nouveau la commande.');
      return false;
    }
    const before = prototypeLinkDefinition(source.object);
    return enqueueOperations([newOperation({
      kind: 'update',
      objectId: selected.id,
      patch: { prototypeTargetId: after.targetId, prototypeBranch: after.branch },
      expectedPrototypeTargetId: before.targetId,
      expectedPrototypeBranch: before.branch,
      expectedPrototypeRevision: source.revision,
      ...(before.branch?.andCheckboxId !== undefined || after.branch?.andCheckboxId !== undefined ? { prototypeBranchVersion: 2 } : {}),
    })], true, undefined, { ...completion, notifyScopeLoss: true });
  }

  function startPrototypeLink() {
    const connection = prototypeEditingConnection();
    const draftScope = sync.draftScope;
    if (!canLinkPrototypeOnCanvas || !connection || !draftScope || !selected || activePrototypeLink.current) return;
    const frames = new Map<string, BoardObject>();
    for (const frame of canvasObjects) {
      if (frame.type === 'frame' && frame.w > 0 && frame.h > 0
        && sync.objects.get(frame.id) === frame && !sync.pendingByObject.has(frame.id)) frames.set(frame.id, frame);
    }
    const session = { source: selected, frames, connection, draftScope, role: board.role };
    activePrototypeLink.current = session;
    setPrototypeLink(session);
    setNotice(current => current === prototypeLinkChangedNotice ? '' : current);
    setTool('select');
    focusBoardSurface();
  }

  const prototypeLinkChangedNotice = 'Le contrôle ou l’écran a changé. Relancez la liaison.';

  function prototypeLinkSourceChanged(session: PrototypeLinkSession) {
    return sync.objects.get(session.source.id) !== session.source || sync.pendingByObject.has(session.source.id);
  }

  function prototypeLinkIsCurrent(session: PrototypeLinkSession) {
    return activePrototypeLink.current === session && selected === session.source && tool === 'select'
      && !prototypeLinkSourceChanged(session) && sync.draftScope === session.draftScope
      && prototypeEditingConnection() === session.connection && board.role === session.role;
  }

  function finishPrototypeLink(link: PrototypeCanvasLink, result?: BoardObject | 'changed') {
    const session = activePrototypeLink.current;
    if (!session || session !== link) return;
    const current = prototypeLinkIsCurrent(session);
    activePrototypeLink.current = null;
    setPrototypeLink(null);
    if (!result) return;
    if (result === 'changed' || !current || sync.objects.get(result.id) !== result || session.frames.get(result.id) !== result
      || sync.pendingByObject.has(result.id)) {
      setNotice(prototypeLinkChangedNotice);
      return;
    }
    if (result.id !== session.source.prototypeTargetId && !updateObject({ prototypeTargetId: result.id })) {
      setNotice('La liaison est indisponible pendant la synchronisation.');
    }
  }

  useLayoutEffect(() => {
    if (prototypeLink && !prototypeLinkIsCurrent(prototypeLink)) {
      finishPrototypeLink(prototypeLink, prototypeLinkSourceChanged(prototypeLink) ? 'changed' : undefined);
    }
  });

  function openDiagram(frameId: string) {
    const connection = diagramConnection();
    if (!connection || sync.objects.get(frameId)?.type !== 'frame') return;
    resumeNavigation();
    window.clearTimeout(viewTimer.current);
    viewTimer.current = 0;
    const current = { frameId, connection, role: board.role, draftScope: sync.draftScope, view: viewCenter.current };
    activeDiagram.current = current;
    setDiagramSession(current);
  }

  const diagramSessionCurrent = Boolean(diagramSession && activeDiagram.current === diagramSession
    && diagramConnection() === diagramSession.connection && board.role === diagramSession.role
    && sync.draftScope === diagramSession.draftScope);
  const diagramProjection = useMemo(() => {
    if (!diagramSessionCurrent || !diagramSession) return null;
    // The optimistic scene can keep the same array when the server confirms a move.
    return projectDiagramFrame(Array.from(sync.objects.values()), diagramSession.frameId, lastDiagramProjection.current);
  }, [diagramSession, diagramSessionCurrent, revision, sync]);

  useLayoutEffect(() => {
    lastDiagramProjection.current = diagramProjection;
    if (diagramSession && !diagramProjection) closeDiagram();
    if (accessLost) {
      restoreDiagramFocus.current = null;
      lostAccessReturn.current?.focus({ preventScroll: true });
      return;
    }
    const destination = restoreDiagramFocus.current;
    if (diagramSession || !destination) return;
    restoreDiagramFocus.current = null;
    if (dialog) return;
    if (destination === 'entry' && diagramEntry.current) diagramEntry.current.focus({ preventScroll: true });
    else focusBoardSurface();
  }, [accessLost, closeDiagram, diagramProjection, diagramSession, dialog, focusBoardSurface]);

  const destinationObject = dialog === 'quick-destination' && quickDestination && quickDestination.scope === quickDestinationScope
    && quickDestinationTarget?.id === quickDestination.id ? quickDestinationTarget : undefined;
  const canEditQuickNoteTags = canEdit && status === 'live' && sync.ready && sync.writeAllowed && !sync.terminal
    && !presenting && !sharedCanvas && !privateRoundActive && !navigationFrame && !coverPicking && !prototypeLink;
  const quickTagsNote = dialog === 'sticky-tags' && canEditQuickNoteTags && quickNoteTags?.scope === sync.draftScope
    && quickNoteTags?.connection === socket.current && quickNoteTags?.epoch === privateRoundEpoch.current
    && selected?.type === 'sticky' && selected.id === quickNoteTags?.id && !selected.locked && selected.opacity !== 0
    && !linkedCopyIds.has(selected.id) ? selected : undefined;
  const closeQuickNoteTags = useCallback(() => {
    restoreQuickTagsFocus.current = true;
    setQuickNoteTags(undefined);
    setDialog(current => current === 'sticky-tags' ? null : current);
  }, []);
  useLayoutEffect(() => {
    if (dialog === 'sticky-tags' && !quickTagsNote) closeQuickNoteTags();
    else if (dialog !== 'sticky-tags' && quickNoteTags) setQuickNoteTags(undefined);
    if (dialog === null && restoreQuickTagsFocus.current) {
      restoreQuickTagsFocus.current = false;
      focusBoardSurface();
    }
  }, [closeQuickNoteTags, dialog, focusBoardSurface, quickNoteTags, quickTagsNote]);
  const canReadStickyInformation = stickyInformationSupported && noteEditorSurface && !breakoutSession && !sharedCanvas;
  function stickyInformationObject(id: string) {
    const object = sync.objects.get(id);
    if (!object || object.type !== 'sticky' || object.opacity === 0 || linkedCopyIds.has(id) || mindMapView.hidden.has(id)) return;
    if (declaredCanvasBounds && !showOutsideCanvas
      && !canvasBoundsContainPoint(declaredCanvasBounds, { x: object.x + object.w / 2, y: object.y + object.h / 2 })) return;
    return object;
  }
  const stickyInformationObjectNow = stickyInformation && stickyInformationObject(stickyInformation.id);
  const activeStickyInformation = dialog === 'sticky-information' && canReadStickyInformation && stickyInformationObjectNow
    && stickyInformation?.connection === socket.current && stickyInformation.role === board.role ? stickyInformation : undefined;
  const currentStickyInformationResult = stickyInformationResult?.target === activeStickyInformation ? stickyInformationResult : undefined;
  const stickyInformationLabel = (currentStickyInformationResult?.data?.note.text ?? stickyInformationObjectNow?.text)?.trim() || 'Sans texte';
  const closeStickyInformation = useCallback(() => {
    setStickyInformation(undefined);
    setDialog(current => current === 'sticky-information' ? null : current);
  }, []);
  useLayoutEffect(() => {
    if (dialog === 'sticky-information' && !activeStickyInformation) closeStickyInformation();
  }, [activeStickyInformation, closeStickyInformation, dialog]);
  useLayoutEffect(() => {
    setStickyInformationResult(undefined);
    if (!activeStickyInformation) return;
    const target = activeStickyInformation;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && socket.current === target.connection
      && target.connection.readyState === WebSocket.OPEN && !sync.terminal && replication.current.role === target.role
      && !logoutPending.current && !cursorChatPrivate.current && !liveBreakoutSession.current && authorizeNoteEditor();
    if (current()) {
      const path = '/boards/' + encodeURIComponent(board.id) + '/note-last-editors/' + encodeURIComponent(target.id)
        + '?observedRevision=' + target.observedRevision;
      void request<StickyInformation>(path, 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        { 'X-MonApp-Account': user.id }).then(data => {
        if (current() && data.revision >= target.observedRevision && data.note?.id === target.id && data.note.type === 'sticky') {
          setStickyInformationResult({ target, data });
        }
      }).catch(error => {
        if (!current()) return;
        if (error instanceof ApiRequestError && [401, 403, 404, 409].includes(error.status)) closeStickyInformation();
        else setStickyInformationResult({ target });
      });
    }
    return () => controller.abort();
  }, [activeStickyInformation, authorizeNoteEditor, board.id, closeStickyInformation, logoutPending, sync, user.id]);

  function openStickyInformation(id: string) {
    const connection = socket.current;
    if (!canReadStickyInformation || !stickyInformationObject(id) || sync.pendingByObject.has(id)
      || connection?.readyState !== WebSocket.OPEN || !authorizeNoteEditor()) return;
    setStickyInformation({ id, observedRevision: sync.revision, role: board.role, connection });
    setDialog('sticky-information');
  }

  const contextMenuEnabled = contentReady && !accessLost && !loggingOut && !dialog && !presenting && !sharedCanvas && !coverPicking && !prototypeLink;
  const canDropPdf = canEdit && status === 'live' && canReadBoardFiles && workshopImagesAllowed && !declaredCanvasBounds
    && !privateRoundActive && !breakoutSession && !presentationOpen && !sharedPresentation && !presentationOffer && !coverPicking && !prototypeLink;
  useLayoutEffect(() => {
    if (!attachmentPdfDrop) return;
    if (dialog !== 'attachments') setAttachmentPdfDrop(undefined);
    else if (!canDropPdf || !attachmentPdfDrop.authorize()) {
      setAttachmentPdfDrop(undefined);
      setDialog(null);
    }
  }, [attachmentPdfDrop, canDropPdf, dialog, sync.draftScope]);
  const stickyReactionConnection = stickyReactionsAvailable && contentReady && !accessLost && !loggingOut && !renewingSession
    && status === 'live' && sync.ready && !privateRoundActive && !presenting && !sharedCanvas && !navigationFrame
    && !prototypeLink && socket.current?.readyState === WebSocket.OPEN ? socket.current : null;
  const { counts: stickyReactionCounts, viewer: stickyReactionViewer } = useStickyReactionCounts(
    stickyReactionCountsAvailable && !coverPicking ? stickyReactionConnection : null, board.role);
  const reportStickyReactionViewport = useCallback((objectIds: readonly string[]) => {
    if (stickyReactionConnection && scene.observedRevision !== undefined) stickyReactionViewer.current?.select(objectIds, scene.observedRevision);
  }, [board.role, scene.observedRevision, stickyReactionConnection, stickyReactionViewer]);
  const activeStickyReactions = stickyReactionConnection && stickyReactionTarget
    && sync.objects.get(stickyReactionTarget.id)?.type === 'sticky' && !linkedCopyIds.has(stickyReactionTarget.id) ? stickyReactionTarget : undefined;
  const directReactionConnection = stickyReactionToggleAvailable && canComment && contextMenuEnabled && !activeStickyReactions
    ? stickyReactionConnection : null;
  const reactionToggle = useRef<{ objectId: string; controller: AbortController } | null>(null);
  useLayoutEffect(() => () => {
    reactionToggle.current?.controller.abort();
    reactionToggle.current = null;
  }, [board.role, directReactionConnection]);
  const toggleStickyReaction = useCallback(async (objectId: string, kind: ReactionKind, observedRevision: number) => {
    if (!directReactionConnection || socket.current !== directReactionConnection || directReactionConnection.readyState !== WebSocket.OPEN
      || reactionToggle.current || logoutPending.current || !checkOrganizationProof.current()
      || sync.objects.get(objectId)?.type !== 'sticky' || linkedCopyIds.has(objectId) || sync.pendingByObject.has(objectId)) return;
    const requestScope = new AbortController();
    reactionToggle.current = { objectId, controller: requestScope };
    try {
      const { present } = await request<{ present: boolean }>(
        `/boards/${encodeURIComponent(board.id)}/sticky-reactions/${encodeURIComponent(objectId)}`, 'PATCH', { kind, observedRevision },
        AbortSignal.any([requestScope.signal, AbortSignal.timeout(8_000)]), { 'X-MonApp-Account': user.id });
      if (!requestScope.signal.aborted && socket.current === directReactionConnection && checkOrganizationProof.current()) {
        setNotice(present ? 'Votre réaction a été ajoutée.' : 'Votre réaction a été retirée.');
      }
    } catch (error) {
      if (!requestScope.signal.aborted && socket.current === directReactionConnection && checkOrganizationProof.current()) {
        setNotice(error instanceof ApiRequestError && error.status < 500 ? errorText(error)
          : 'La réaction n’a pas pu être confirmée. Ouvrez le panneau pour vérifier son état.');
      }
    } finally {
      if (reactionToggle.current?.controller === requestScope) reactionToggle.current = null;
    }
  }, [board.id, directReactionConnection, linkedCopyIds, logoutPending, sync, user.id]);
  const stickyReactionAction = useMemo(() => directReactionConnection && scene.observedRevision !== undefined
    ? { activate: toggleStickyReaction, observedRevision: scene.observedRevision } : undefined,
  [directReactionConnection, scene.observedRevision, toggleStickyReaction]);
  useLayoutEffect(() => { stickyReactionPanelId.current = activeStickyReactions?.id; }, [activeStickyReactions]);
  useEffect(() => {
    if (stickyReactionTarget && !activeStickyReactions) setStickyReactionTarget(undefined);
  }, [activeStickyReactions, stickyReactionTarget]);
  const canPlaceNote = contextMenuEnabled && canEdit && sync.ready && sync.writeAllowed && !privateRoundActive && !navigationFrame;
  const closeStickySketch = useCallback(() => {
    restoreStickySketchFocus.current = true;
    setStickySketchTarget(undefined);
    setDialog(current => current === 'sticky-sketch' ? null : current);
  }, []);
  useLayoutEffect(() => {
    if (dialog !== 'sticky-sketch' && restoreStickySketchFocus.current) {
      restoreStickySketchFocus.current = false;
      focusBoardSurface();
    }
  }, [dialog, focusBoardSurface]);
  const sketchSession = dialog === 'sticky-sketch' && stickySketchTarget && canEdit && !privateRoundActive
    && !presenting && !sharedCanvas && !navigationFrame && stickySketchTarget.scope === sync.draftScope ? stickySketchTarget : undefined;
  useEffect(() => {
    if (dialog === 'sticky-sketch' && !sketchSession) closeStickySketch();
  }, [closeStickySketch, dialog, sketchSession]);

  function stickySketchSource(id: string) {
    const note = sync.objects.get(id);
    if (!canPlaceNote || !sync.stickySketches || !sync.draftScope || note?.type !== 'sticky' || note.locked
      || linkedCopyIds.has(id) || sync.pendingByObject.has(id)) return;
    return { note, scope: sync.draftScope, observedRevision: scene.observedRevision ?? sync.revision };
  }

  function openStickySketch(id: string) {
    const source = stickySketchSource(id);
    if (!source) return;
    setStickySketchTarget(source);
    setDialog('sticky-sketch');
  }

  const canSketchOnCanvas = canPlaceNote && !sharedPresentation && !presentationOffer && !breakoutSession
    && workshopDrawingAllowed && !placingNote && !shapeRotationTarget && !activeDiagram.current;
  const stickySketchWithinBounds = useCallback((note: BoardObject) =>
    !declaredCanvasBounds || canvasBoundsContainTarget(declaredCanvasBounds, rotatedShapeBounds(note)), [declaredCanvasBounds]);
  const currentCanvasStickySketch = useCallback((source: NonNullable<typeof canvasStickySketch>) => {
    const presentation = diagramPresentation.current;
    const proof = organizationProofDeadline.current;
    return canSketchOnCanvas && workshopToolAllowed('drawing') && stickySketchWithinBounds(source.note)
      && !richTextDraftDirty.current && !cursorChatPrivate.current && !liveBreakoutSession.current && !presentation.local
      && !presentation.shared && !presentation.offerId && !logoutPending.current
      && (!proof || (proof.monotonic > performance.now() && proof.wall > Date.now()))
      && socket.current === source.connection && source.connection.readyState === WebSocket.OPEN
      && sync.stickySketches && sync.ready && sync.writeAllowed && !sync.terminal && sync.draftScope === source.scope
      && !linkedCopyIds.has(source.note.id) && sync.objects.get(source.note.id) === source.note
      && !sync.pendingByObject.has(source.note.id);
  }, [canSketchOnCanvas, linkedCopyIds, logoutPending, stickySketchWithinBounds, sync, workshopToolAllowed]);

  const canvasSketchScope = canvasStickySketch && canSketchOnCanvas
    && (stickySketchSaving || currentCanvasStickySketch(canvasStickySketch)) ? canvasStickySketch : undefined;
  const containerNavigationScope = contextMenuEnabled && !renewingSession && !privateRoundActive && !canvasSketchScope
    ? JSON.stringify([board.id, user.id, board.role, breakoutSession?.id, navigationFrame?.id]) : undefined;
  useLayoutEffect(() => {
    if (canvasStickySketch && !canvasSketchScope) setCanvasStickySketch(undefined);
  }, [canvasSketchScope, canvasStickySketch]);

  function canvasStickySketchSource(id: string) {
    const source = canSketchOnCanvas && stickySketchSource(id);
    const connection = socket.current;
    if (source && connection?.readyState === WebSocket.OPEN && source.note.opacity !== 0 && source.note.w > 0 && source.note.h > 0
      && stickySketchWithinBounds(source.note)) {
      return { ...source, connection };
    }
  }

  function openCanvasStickySketch(id: string) {
    const source = canvasStickySketchSource(id);
    if (!source || !currentCanvasStickySketch(source)) return;
    setBoardContext(null);
    setTool('select');
    onSelection([id]);
    setCanvasStickySketch(source);
    command('selection', [id]);
  }

  function closeCanvasStickySketch() {
    setCanvasStickySketch(undefined);
    focusBoardSurface();
  }

  async function saveStickySketch(source: typeof stickySketchTarget, strokes: StickySketch | null) {
    if (!source || source.scope !== sync.draftScope || !sync.ready || !sync.writeAllowed || sync.terminal) {
      return 'Reconnectez le tableau pour enregistrer le croquis.';
    }
    const { note, observedRevision } = source;
    setStickySketchSaving(true);
    try {
      return await new Promise<string | undefined>(resolve => {
        const command = newOperation({ kind: 'update', objectId: note.id, patch: { stickySketch: strokes },
          expectedFrameLayout: { ...frameLayoutGuard(note), stickySketch: { observedRevision, strokes: note.stickySketch ?? null } },
        });
        if (!enqueueOperations([command], true, undefined, { waitForCommit: true, notifyScopeLoss: true,
          accept: () => resolve(undefined), reject: message => resolve(message ?? 'Le croquis n’a pas pu être enregistré.'),
        })) resolve('Attendez la synchronisation du post-it avant d’enregistrer le croquis.');
      });
    } finally { setStickySketchSaving(false); }
  }

  async function finishCanvasStickySketch(strokes?: StickySketch | null) {
    if (!canvasSketchScope || !currentCanvasStickySketch(canvasSketchScope) || !checkOrganizationProof.current()) return;
    if (strokes === undefined) { closeCanvasStickySketch(); return; }
    const result = await saveStickySketch(canvasSketchScope, strokes);
    if (result) setNotice(result);
    else setCanvasStickySketch(current => current === canvasSketchScope ? undefined : current);
  }

  function changeStickyAppearance(note: BoardObject, patch: StickyAppearancePatch) {
    if (!canPlaceNote || !sync.stickyAppearance || note.locked || linkedCopyIds.has(note.id)
      || sync.pendingByObject.has(note.id)
      || (patch.w !== undefined && selectedGridParent)) return;
    if (sync.objects.get(note.id) !== note) {
      setNotice('Le post-it a changé. Vérifiez son apparence et réessayez.');
      return;
    }
    const operation = newOperation({ kind: 'update', objectId: note.id, patch, expectedFrameLayout: {
      ...frameLayoutGuard(note), stickyAppearance: { w: note.w, h: note.h, shape: shapeOf(note), strokeWidth: note.strokeWidth ?? 1,
        observedRevision: scene.observedRevision ?? sync.revision },
    } });
    enqueueOperations([operation], true, undefined, { accept: () => {
      if (patch.w !== undefined && patch.h !== undefined) rememberStickyDimensions(patch.w, patch.h);
    } });
  }
  function changeFrameAppearance(frame: BoardObject, patch: Partial<FrameStyle>, observedRevision: number, draftScope: string | undefined) {
    const liveFrame = sync.objects.get(frame.id);
    if (!canPlaceNote || !sync.frameAppearance || !draftScope || draftScope !== sync.draftScope
      || liveFrame?.type !== 'frame' || liveFrame.locked || linkedCopyIds.has(frame.id)
      || sync.pendingByObject.has(frame.id)) return;
    const style = frameAppearance(frame);
    const observed = Object.fromEntries(frameAppearanceProperties.filter(key => Object.hasOwn(patch, key)).map(key => [key, style[key]]));
    enqueueOperations([newOperation({ kind: 'update', objectId: frame.id, patch, expectedFrameLayout: {
      ...frameLayoutGuard(frame), frameAppearance: { observedRevision, style: observed },
    } })]);
  }
  const notePlacement = placingNote && !boardContext && tool === 'select' && canPlaceNote && selected?.id === placingNote.id
    && sync.objects.get(placingNote.id) === placingNote && !sync.pendingByObject.has(placingNote.id) ? placingNote : undefined;
  const selectionToolbarEnabled = contextMenuEnabled && tool === 'select' && selectedIds.length > 0
    && !notePlacement && !menu && !addMenuAnchor && !pictogramSession && !(compactBoard && showBoardPanel);
  const shapeMenuTarget = boardContext?.shapeTargetSource && boardContext.objectId ? getProjectedObject(sync, boardContext.objectId) : undefined;
  const canExportSelectionImages = canReplicateContent && !presenting && !presentationOpen && !sharedPresentation && !presentationOffer
    && !privateRoundActive && !navigationFrame;
  const layerStepEnabled = contextMenuEnabled && canEdit && status === 'live' && sync.ready && sync.writeAllowed
    && sync.layerStepBatches && !sync.terminal && !sync.pending.size && !privateRoundActive && !breakoutSession
    && !presentationOpen && !sharedPresentation && !presentationOffer && (panel === 'properties' || !!boardContext);
  const steps = useMemo(() => layerStepEnabled && selected
    ? layerSteps(objects, selected, revision, object => mindMapView.hidden.has(object.id) || linkedCopyIds.has(object.id))
    : {}, [layerStepEnabled, selected, objects, revision, mindMapView.hidden, linkedCopyIds]);
  function executeLayerStep({ guard, changes }: LayerStep) {
    if (!layerStepEnabled || !sync.draftScope || selected?.id !== guard.objectId) return;
    const pair = [guard.objectId, guard.neighborId].map(id => sync.objects.get(id)?.layer ?? 0);
    enqueueOperations(changes.map(change => newOperation({ kind: 'update', ...change })), true, {
      layerStep: { guard, draftScope: sync.draftScope, pair: [pair[0], pair[1]] },
    });
  }
  const arrangementUnits = arrangementUnitCount(arrangementSelection);
  const canArrangeSelected = contextMenuEnabled && canEdit && status === 'live' && sync.ready && sync.writeAllowed && !sync.terminal
    && !privateRoundActive && !navigationFrame
    && arrangementSelection.length === selectedIds.length && arrangementSelection.length <= 200
    && arrangementUnits > 1
    && arrangementSelection.every(object => !object.locked && object.opacity !== 0
      && !mindMapView.hidden.has(object.id) && !linkedCopyIds.has(object.id));
  const packingAvailable = canArrangeSelected && packingLayout?.ok !== false;
  const alignmentAvailable = canArrangeSelected
    && arrangementSelection.every(object => object.type !== 'frame' && object.frameParentId == null && !isConnectionLine(object));
  const canPackSelected = packingAvailable && !arrangementPending;
  const canAlignSelected = alignmentAvailable && !arrangementPending;
  const sizeableImages = canAlignSelected && sync.imageSizeBatches && arrangementSelection.length <= 32
    && !breakoutSession && !presentationOpen && !sharedPresentation && !presentationOffer
    && arrangementSelection.every(image => isImageSizeTarget(image) && sync.objects.get(image.id) === image
      && imageSizeWithinCanvas(image, canvasBounds?.bounds)) ? arrangementSelection : undefined;
  function imageSizeChoices(reference: BoardObject) {
    if (!sizeableImages) return [];
    return (['w', 'h'] as const).flatMap(axis => {
      const dimension = reference[axis];
      const images = sizeableImages.map(({ id, x, y, w, h }) => ({
        id, x, y, w, h,
        nextW: axis === 'w' ? dimension : h === dimension ? w : w * (dimension / h),
        nextH: axis === 'h' ? dimension : w === dimension ? h : h * (dimension / w),
      }));
      if (images.some(({ x, y, w, h, nextW, nextH }) => !proportionalImageSize(w, h, nextW, nextH)
        || !imageSizeWithinCanvas({ x, y, w: nextW, h: nextH }, canvasBounds?.bounds))) return [];
      const guard: ImageSizeGuard = { observedRevision: scene.observedRevision ?? sync.revision, images };
      return [{ label: `Même ${axis === 'w' ? 'largeur' : 'hauteur'} (${dimension.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} px)`, guard }];
    });
  }
  function applyImageSize(guard: ImageSizeGuard) {
    const changed = guard.images.filter(image => image.w !== image.nextW || image.h !== image.nextH);
    if (!changed.length) { setNotice('Les images ont déjà cette dimension.'); return; }
    const operations = changed.map(({ id, nextW, nextH }, index) => newOperation({
      kind: 'update', objectId: id, patch: { w: nextW, h: nextH }, ...(index === 0 && { expectedImageSizing: guard }),
    }));
    enqueueOperations(operations, true, { waitForCommit: true });
  }
  const imageSizeReference = sizeableImages?.find(image => image.id === selectedIds[0]);
  const imageSizeAvailable = !!imageSizeReference && imageSizeChoices(imageSizeReference).length > 0;
  const lockSelection = getSelection();
  const canFormatStickySelection = canPlaceNote && canReplicateContent && (sync.stickyFillBatches || sync.stickyTextSizeBatches || sync.stickyTypographyBatches)
    && !breakoutSession && !sharedPresentation && !presentationOffer && lockSelection.length >= 2 && lockSelection.length <= 200
    && lockSelection.length === selectedIds.length && arrangementSelection.length === selectedIds.length
    && lockSelection.every(note => note.type === 'sticky' && !note.locked && note.opacity !== 0 && note.w > 0 && note.h > 0
      && !linkedCopyIds.has(note.id) && !mindMapView.hidden.has(note.id) && (!declaredCanvasBounds
        || canvasBoundsContainPoint(declaredCanvasBounds, { x: note.x + note.w / 2, y: note.y + note.h / 2 })));
  const selectionFills = canFormatStickySelection && sync.stickyFillBatches
    ? new Set(lockSelection.map(note => objectBodyFill(note).toLowerCase())) : undefined;
  const selectionTextSizes = canFormatStickySelection && sync.stickyTextSizeBatches
    ? new Set(lockSelection.map(note => note.fontSize)) : undefined;
  const selectionFormatPending = canFormatStickySelection && lockSelection.some(note => sync.pendingByObject.has(note.id));

  function hasCurrentStickySelection() {
    return !selectionFormatPending && selectionContext.current.selectedIds === selectedIds
      && lockSelection.every(note => sync.objects.get(note.id) === note && !sync.pendingByObject.has(note.id));
  }

  const canStyleNotes = canFormatStickySelection && sync.stickyTypographyBatches;
  const noteAlignments = canStyleNotes ? new Set(lockSelection.map(note => note.textAlign ?? 'center')) : undefined;

  function noteStyleState(field: 'fontWeight' | 'fontStyle') {
    const values = new Set(lockSelection.map(note => note[field] ?? 'normal'));
    return values.size > 1 ? 'mixed' as const : !values.has('normal');
  }

  function applyStickyTypography<K extends StickyTypographyField>(field: K, value: NonNullable<BoardObject[K]>) {
    if (!canStyleNotes || !hasCurrentStickySelection()
      || lockSelection.every(note => (note[field] ?? (field === 'textAlign' ? 'center' : 'normal')) === value)) return;
    const observedRevision = sync.revision;
    const operations = lockSelection.map(note => newOperation({
      kind: 'update', objectId: note.id, patch: { [field]: value }, expectedFrameLayout: {
        ...frameLayoutGuard(note), stickyTypography: { observedRevision, field, value: note[field] ?? null },
      },
    }));
    enqueueOperations(operations, true, {});
  }

  const selectionContextValid = !boardContext || (!boardContext.invalidated
    && (!boardContext.shapeTargetSource || (canConvertToShape(shapeMenuTarget) && shapeMenuTarget.type === boardContext.shapeTargetSource))
    && (!boardContext.exportImages || canExportSelectionImages)
    && (boardContext.arrangement !== 'packing' || canPackSelected)
    && (boardContext.arrangement !== 'align' || canAlignSelected)
    && (boardContext.arrangement !== 'image-size' || !!sizeableImages?.some(image => image.id === boardContext.objectId
      && imageSizeChoices(image).length > 0))
    && (!boardContext.textAlignment || (boardContext.textAlignment.length > 1
      ? canStyleNotes && !selectionFormatPending && boardContext.textAlignment.length === selectedIds.length
        && boardContext.textAlignment.every((id, index) => id === selectedIds[index])
      : boardContext.objectId === selected?.id && canFormatObjectText(selected)))
    && (boardContext.anchor
    ? selectionToolbarEnabled && boardContext.scope === sync.draftScope && boardContext.frameId === navigationFrame?.id
      && boardContext.selectedIds.length === selectedIds.length && boardContext.selectedIds.every((id, index) =>
        id === selectedIds[index] && !mindMapView.hidden.has(id) && getProjectedObject(sync, id))
    : !boardContext.objectId || (selectedIds.includes(boardContext.objectId) && !mindMapView.hidden.has(boardContext.objectId)
      && Boolean(getProjectedObject(sync, boardContext.objectId)))));
  const addMenuEnabled = canEdit && !dialog && !presenting && !coverPicking && !prototypeLink;
  const canInsertPictograms = contentReady && !accessLost && !loggingOut && !presenting && !sharedCanvas
    && !coverPicking && !prototypeLink && canEdit && workshopImagesAllowed && status === 'live' && sync.ready
    && sync.writeAllowed && !presentationOffer && !sharedPresentation && !privateRoundActive && !breakoutSession
    && !navigationFrame && !canvasOnlyActive && !stickySketchTarget && !(compactBoard && showBoardPanel);
  const pictogramsAvailable = canInsertPictograms && contextMenuEnabled;
  const closePictograms = useCallback((focus: boolean) => {
    setPictogramSession(undefined);
    if (focus) focusBoardSurface();
  }, [focusBoardSurface]);
  const showPictograms = pictogramsAvailable && pictogramSession && pictogramSession === contextWriteSession.current
    && tool === 'select' && !temporaryLaser && !menu && !boardContext && !notePlacement && !addMenuAnchor;
  useLayoutEffect(() => {
    if (pictogramSession && (!showPictograms || contextWriteSession.current !== pictogramSession)) setPictogramSession(undefined);
  }, [pictogramSession, showPictograms, sync.draftScope]);
  function openPictograms() {
    if (!pictogramsAvailable || !contextWriteSession.current) return;
    if (hasRichTextWork()) {
      setNotice('Terminez la saisie en cours avant d’ajouter un pictogramme.');
      return;
    }
    setPlacingNote(null);
    setTool('select');
    setPictogramSession(contextWriteSession.current);
  }
  function createPictogram(object: BoardObject) {
    if (!showPictograms || contextWriteSession.current !== pictogramSession || !sync.ready || !sync.writeAllowed
      || sync.terminal || socket.current?.readyState !== WebSocket.OPEN || !workshopToolAllowed('images')
      || !checkOrganizationProof.current() || liveBreakoutSession.current || cursorChatPrivate.current || hasRichTextWork()) return false;
    const bounds = declaredCanvasBoundsRef.current;
    if (bounds && !canvasBoundsContainTarget(bounds, object)) {
      setNotice('Le pictogramme doit tenir entièrement dans le canevas.');
      return false;
    }
    return createObjects([object]);
  }
  const closeAddMenu = useCallback((restoreFocus: boolean) => {
    setAddMenuAnchor(null);
    if (restoreFocus) addMenuAnchor?.focus({ preventScroll: true });
  }, [addMenuAnchor]);
  const closeBoardContext = useCallback((restoreFocus: boolean) => {
    setBoardContext(null);
    if (restoreFocus) {
      const anchor = boardContext?.anchor;
      if (anchor?.isConnected && window.getComputedStyle(anchor).visibility === 'visible') anchor.focus({ preventScroll: true });
      else focusBoardSurface();
    }
  }, [boardContext?.anchor, focusBoardSurface]);

  useLayoutEffect(() => {
    if (!boardContext) return;
    if (!contextMenuEnabled) closeBoardContext(false);
    else if (!selectionContextValid) {
      closeBoardContext(false);
      if (document.activeElement === document.body) focusBoardSurface();
    }
  }, [boardContext, contextMenuEnabled, selectionContextValid, closeBoardContext, focusBoardSurface]);
  const finishNotePlacement = useCallback((source: BoardObject) => {
    setPlacingNote(current => current === source ? null : current);
  }, []);
  useLayoutEffect(() => {
    if (placingNote && !notePlacement) finishNotePlacement(placingNote);
  }, [finishNotePlacement, notePlacement, placingNote]);
  useEffect(() => {
    if (quickDestination && !destinationObject) {
      setQuickDestination(null);
      setDialog(current => current === 'quick-destination' ? null : current);
    }
  }, [destinationObject, quickDestination]);
  useLayoutEffect(() => () => {
    noteLockRequest.current?.abort();
    noteLockRequest.current = null;
  }, [dialog, selected]);
  useEffect(() => {
    if (!addMenuEnabled) setAddMenuAnchor(null);
  }, [addMenuEnabled]);

  useLayoutEffect(() => {
    setExternalPaste(undefined);
    contextWriteSession.current = contextMenuEnabled && canEdit ? Symbol() : undefined;
    setPictogramSession(pictogramCommand.current ? contextWriteSession.current : undefined);
    pictogramCommand.current = false;
    return () => { contextWriteSession.current = undefined; };
  }, [contextMenuEnabled, canEdit, status, navigationFrame?.id, sync.draftScope]);
  useLayoutEffect(() => {
    if (privateRoundActive) setExternalPaste(undefined);
  }, [privateRoundActive]);

  function openBoardContext(request: CanvasContextRequest) {
    const object = request.objectId ? getProjectedObject(sync, request.objectId) : undefined;
    if (!object) onSelection([]);
    else if (!selectedIds.includes(object.id)) {
      const group = object.groupId;
      onSelection(group ? canvasObjects.filter(candidate => candidate.groupId === group).map(candidate => candidate.id) : [object.id]);
    }
    setMenu(false);
    setAddMenuAnchor(null);
    setBoardContext(request);
  }

  function openWireframe(anchor: HTMLButtonElement | null = null) {
    if (!workshopToolAllowed('shapes')) { setNotice(workshopToolUnavailable); return; }
    wireframeTrigger.current = anchor;
    setWireframeError('');
    setDialog('wireframe');
  }

  async function copyBoardContext(cut = false) {
    workshopClipboard.current = undefined;
    const selection = getSelection();
    if (!selection.length || !replication.current.allowed) return;
    if (cut && selection.some(isGridArea)) { await cutGridSelection(selection); return; }
    const activeSession = contextWriteSession.current;
    const forCut = selection[0];
    const formatted = sync.richTextFormats.has(forCut.id);
    if (cut && (!activeSession || selection.length !== 1 || forCut.locked || forCut.groupId
      || (forCut.type !== 'sticky' && !(richTextLabel(forCut) && formatted)))) return;
    if (cut && (formatted || containsStickySketch(selection))) { await cutRichSelection(selection); return; }
    try {
      const data = new DataTransfer();
      const confirmWrite = writeBoardSelection(data, selection, cut);
      await navigator.clipboard.writeText(data.getData('text/plain'));
      confirmWrite?.();
      if (cut) {
        if (contextWriteSession.current !== activeSession || !sync.writeAllowed || !replication.current.allowed
          || getProjectedObject(sync, forCut.id) !== forCut || !checkOrganizationProof.current()) return;
        if (enqueue(newOperation({ kind: 'delete', objectId: forCut.id }))) {
          setSelectedIds(ids => ids.filter(id => id !== forCut.id));
          setNotice('Note coupée.');
        }
        return;
      }
      setNotice('Sélection copiée.');
    } catch (error) {
      setNotice(errorText(error));
    }
  }

  async function pasteBoardContext({ point, clientX, clientY }: CanvasContextRequest) {
    const activeSession = contextWriteSession.current;
    const scope = sync.draftScope;
    if (!activeSession || !sync.writeAllowed) return;
    const stillCurrent = () => contextWriteSession.current === activeSession && sync.draftScope === scope && sync.writeAllowed;
    const data = new DataTransfer();
    try {
      if (typeof navigator.clipboard.read === 'function') {
        const items = await navigator.clipboard.read();
        const text = items.find(item => item.types.includes('text/plain'));
        if (text) data.setData('text/plain', await (await text.getType('text/plain')).text());
        const image = items.find(item => item.types.some(type => type.startsWith('image/')));
        const imageType = image?.types.find(type => type.startsWith('image/'));
        if (image && imageType) data.items.add(new File([await image.getType(imageType)], 'image', { type: imageType }));
      } else {
        data.setData('text/plain', await navigator.clipboard.readText());
      }
    } catch {
      if (stillCurrent()) setNotice('Utilisez Ctrl+V ou ⌘V pour coller depuis le presse-papiers.');
      return;
    }
    if (!stillCurrent()) return;
    if (!pasteBoardContent(data, point, stillCurrent, { x: clientX, y: clientY })) setNotice('Le presse-papiers est vide.');
  }

  const closeExternalPaste = useCallback((restoreFocus: boolean) => {
    setExternalPaste(undefined);
    if (restoreFocus) focusBoardSurface();
  }, [focusBoardSurface]);

  function applyExternalPaste(draft: ExternalPasteDraft, mode: ExternalBoardPaste['modes'][number]) {
    const stillCurrent = () => contextWriteSession.current === draft.session && sync.draftScope === draft.scope
      && sync.ready && sync.writeAllowed && !cursorChatPrivate.current && checkOrganizationProof.current()
      && (!draft.frame || sync.objects.get(draft.frame.id) === draft.frame);
    if (!stillCurrent()) {
      setNotice('Le tableau ou le cadre a changé. Collez de nouveau après vérification.');
      return;
    }
    try {
      const { objects, bounds } = placeExternalBoardPaste(mode, draft.point, color, draft.frame);
      const operations = objects.map(object => newOperation({ kind: 'create', object }));
      const selectionScope = selectionContext.current;
      if (enqueueOperations(operations, true, {
        accept: () => {
          if (!stillCurrent() || selectionContext.current !== selectionScope) return;
          resumeNavigation();
          onSelection(objects.map(object => object.id));
          setTool('select');
          setCameraCommand(current => ({ action: 'center', bounds, token: (current?.token ?? 0) + 1 }));
        },
        reject: message => { if (stillCurrent()) setNotice(message || 'Le collage n’a pas été confirmé.'); },
      })) return;
      setNotice('Le tableau n’est pas prêt à recevoir ce collage. Réessayez après la synchronisation.');
    } catch (error) {
      setNotice(errorText(error));
      if (stillCurrent()) setExternalPaste(draft);
    }
  }

  function insertContextSticky(point: Point) {
    const spacing = grid.snap && grid.style !== 'none' ? visibleGridSpacing(viewCenter.current.zoom) : 0;
    const note = canvasModule.createCanvasSticky(point, color, spacing);
    if (!enqueueCanvasOperation(newOperation({ kind: 'create', object: note }))) return;
    onSelection([note.id]);
    setTool('select');
    setNodeToEdit(note.id);
  }

  async function copyContextObjectLink(objectId: string) {
    try {
      await navigator.clipboard.writeText(objectLink(board.id, objectId).href);
      setNotice('Lien vers l’objet copié.');
    } catch {
      setObjectLinkId(objectId);
      setDialog('object-link');
    }
  }

  function startNotePlacement(note: BoardObject) {
    if (!canPlaceNote || note.locked || note.groupId || sync.objects.get(note.id) !== note || sync.pendingByObject.has(note.id)) return;
    setTool('select');
    setPlacingNote(note);
    focusBoardSurface();
  }

  function closeQuickDestination() {
    setQuickDestination(null);
    setDialog(null);
    requestAnimationFrame(focusBoardSurface);
  }

  function openQuickNoteTags(note: BoardObject) {
    const connection = socket.current;
    const scope = sync.draftScope;
    if (!canEditQuickNoteTags || !connection || connection.readyState !== WebSocket.OPEN || !scope
      || selectedIds.length !== 1 || selected?.id !== note.id || linkedCopyIds.has(note.id)
      || note.locked || note.opacity === 0 || !sync.objects.has(note.id) || !checkOrganizationProof.current()) return;
    setQuickNoteTags({ id: note.id, scope, connection, epoch: privateRoundEpoch.current, token: Symbol() });
    setDialog('sticky-tags');
  }

  function writeQuickNoteTags(tags: string[], expectedTags: string[], accept?: () => void) {
    if (!quickNoteTags || !quickTagsNote) return false;
    const { id, scope, connection, epoch, token } = quickNoteTags;
    const note = sync.objects.get(id);
    const role = replication.current.role;
    if (!sync.writeAllowed || sync.terminal || sync.draftScope !== scope || socket.current !== connection
      || connection.readyState !== WebSocket.OPEN || note?.type !== 'sticky' || note.locked || note.opacity === 0
      || (role !== 'owner' && role !== 'editor') || replication.current.revoked || replication.current.renewingSession || logoutPending.current
      || epoch !== privateRoundEpoch.current || cursorChatPrivate.current || breakoutNavigation.current
      || selectionContext.current.selectedIds.length !== 1 || selectionContext.current.selectedIds[0] !== id) return false;
    const setError = (error?: string) => setQuickNoteTags(current => current?.token === token ? { ...current, error } : current);
    setError();
    return changeStickyTags(id, tags, expectedTags, { accept, reject: error => setError(error || 'L’étiquette n’a pas pu être enregistrée.') });
  }

  function openObjectComments(object: BoardObject) {
    if (!canComment) return;
    setCommentsOnlySelection(true);
    setCommentComposeRequest({ objectId: object.id });
    setPanel('comments');
  }

  const openFacilitatorLock = canPlaceNote && !breakoutSession && facilitatorTransport && selected
    && sync.objects.get(selected.id) === selected && !mindMapView.hidden.has(selected.id) ? () => {
      if (activeFacilitatorTransport.current !== facilitatorTransport || sync.objects.get(selected.id) !== selected
        || sync.pendingByObject.has(selected.id)) return;
      setQuickLock({ object: selected, transport: facilitatorTransport });
      setDialog(mode => mode ?? 'facilitator-lock');
    } : undefined;

  async function toggleNoteLock(note: BoardObject) {
    if (!canEdit || !sync.ready || !sync.writeAllowed || sync.objects.get(note.id) !== note || sync.pendingByObject.has(note.id)) return;
    if (!note.locked || !isRootFacilitatorLockTarget(note, sync.facilitatorLockShapes)) {
      updateObject({ locked: !note.locked });
      return;
    }
    if (noteLockRequest.current) return;
    const transport = board.role === 'owner' ? facilitatorTransport : editorUnlockTransport;
    if (!transport) { setNotice('Reconnectez-vous pour vérifier le verrou de la note.'); return; }
    const controller = new AbortController();
    noteLockRequest.current = controller;
    const isCurrent = () => !controller.signal.aborted && sync.objects.get(note.id) === note
      && !sync.pendingByObject.has(note.id) && sync.writeAllowed && (board.role === 'owner'
        ? activeFacilitatorTransport.current === transport : editorUnlockTransport?.current());
    try {
      const observed = await transport.read(controller.signal);
      if (!isCurrent()) return;
      const ordinary = observed === true || observed === undefined
        || (typeof observed === 'object' && observed !== null && 'mode' in observed && observed.mode === 'ordinary');
      if (ordinary) updateObject({ locked: false });
      else if (openFacilitatorLock && typeof observed === 'object' && observed !== null && 'mode' in observed && observed.mode === 'facilitator') {
        openFacilitatorLock();
      } else {
        setNotice('Le verrou d’animation se gère dans les propriétés.');
        setPanel('properties');
      }
    } catch (error) {
      if (isCurrent()) setNotice(errorText(error));
    } finally {
      if (noteLockRequest.current === controller) noteLockRequest.current = null;
    }
  }

  function openSelectionMenu(anchor: HTMLButtonElement, category?: 'shape' | 'packing' | 'align' | 'image-size' | 'text-alignment') {
    if (boardContext?.anchor === anchor) { closeBoardContext(true); return; }
    const selection = getSelection().filter(object => !mindMapView.hidden.has(object.id));
    const first = category === 'image-size' ? selection.find(image => image.id === selectedIds[0]) : selection[0];
    if (!first || selection.length !== selectedIds.length
      || (category === 'shape' && (selection.length !== 1 || !canConvertToShape(first)))
      || (category === 'packing' && !canPackSelected) || (category === 'align' && !canAlignSelected)
      || (category === 'image-size' && !imageSizeAvailable)
      || (category === 'text-alignment' && (selection.length === 1 ? !canFormatObjectText(first) : !canStyleNotes || selectionFormatPending))) return;
    const view = viewCenter.current;
    const halfWidth = (canvasArea.current?.clientWidth ?? 0) / view.zoom / 2;
    const halfHeight = (canvasArea.current?.clientHeight ?? 0) / view.zoom / 2;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const object of selection) {
      const visibleLeft = Math.max(object.x, view.x - halfWidth);
      const visibleTop = Math.max(object.y, view.y - halfHeight);
      const visibleRight = Math.min(object.x + object.w, view.x + halfWidth);
      const visibleBottom = Math.min(object.y + object.h, view.y + halfHeight);
      if (visibleRight < visibleLeft || visibleBottom < visibleTop) continue;
      left = Math.min(left, visibleLeft);
      top = Math.min(top, visibleTop);
      right = Math.max(right, visibleRight);
      bottom = Math.max(bottom, visibleBottom);
    }
    const point = Number.isFinite(left) ? { x: (left + right) / 2, y: (top + bottom) / 2 } : getViewCenter();
    setMenu(false);
    setAddMenuAnchor(null);
    const bounds = anchor.getBoundingClientRect();
    setBoardContext({ objectId: first.id, point,
      clientX: bounds.left, clientY: bounds.bottom, anchor, selectedIds, scope: sync.draftScope, frameId: navigationFrame?.id,
      ...(category === 'shape' && canConvertToShape(first) && { shapeTargetSource: first.type }),
      ...((category === 'packing' || category === 'align' || category === 'image-size') && { arrangement: category }),
      ...(category === 'text-alignment' && { textAlignment: selectedIds }) });
  }

  function supportsConversion(object: BoardObject | undefined): object is ConversionObject {
    return canEdit && sync.objectTypeConversions && sync.ready && sync.writeAllowed && !privateRoundActive && !navigationFrame
      && isConvertibleBoardObject(object) && !linkedCopyIds.has(object.id)
      && (!isConversionShapeType(object.type) || (sync.objectShapeConversions && sync.richTextLists && sync.richTextLinks && workshopShapesAllowed));
  }

  function supportsShapeConversion(object: BoardObject | undefined): object is BoardObject & { type: 'text' | 'sticky' } {
    return sync.objectShapeConversionTargets && sync.objectShapeConversions && sync.richTextLists && sync.richTextLinks
      && workshopShapesAllowed && isShapeConversionSource(object) && supportsConversion(object);
  }

  function canConvertToShape(object: BoardObject | undefined): object is BoardObject & { type: 'text' | 'sticky' } {
    return supportsShapeConversion(object) && !sync.pendingByObject.has(object.id);
  }

  function directConversions(object: BoardObject | undefined, surface: 'menu' | 'toolbar') {
    if (!supportsConversion(object) || (surface === 'menu' && sync.pendingByObject.has(object.id))) return [];
    const actions = [];
    if (object.type !== 'sticky') actions.push({ label: 'Convertir en post-it', icon: 'note' as const,
      run: () => void convertSelectedObject(object.id, object.type, { destination: 'sticky' }) });
    if (object.type === 'sticky' || (isConversionShapeType(object.type) && sync.objectShapeParagraphs)) {
      actions.push({ label: 'Convertir en paragraphe', icon: 'text' as const,
        run: () => void convertSelectedObject(object.id, object.type, { destination: 'text' }) });
    }
    return actions;
  }

  function supportsRotation(object: BoardObject | undefined): object is RotatableObject {
    return Boolean(object && canEdit && rotationAvailable(sync, object.type) && sync.ready && sync.writeAllowed && !sync.terminal
      && !privateRoundActive && !navigationFrame && (!declaredCanvasBounds || object.rotationActive === true)
      && !object.locked && !linkedCopyIds.has(object.id) && isShapeRotationTarget(object));
  }

  function canRotateShape(object: BoardObject | undefined): object is RotatableObject {
    return supportsRotation(object) && !sync.pendingByObject.has(object.id);
  }

  function openShapeRotation(shape: BoardObject, trigger?: HTMLElement) {
    if (canRotateShape(shape) && sync.draftScope && sync.objects.get(shape.id) === shape) {
      setShapeRotationTarget({ shape, scope: sync.draftScope, observedRevision: scene.observedRevision ?? sync.revision, trigger });
    }
  }

  function closeShapeRotation() {
    if (!shapeRotationTarget?.trigger) focusBoardSurface();
    setShapeRotationTarget(undefined);
  }

  function applyShapeRotation(shape: RotatableObject, observedRevision: number, angle: number) {
    if (angle === shapeRotationDegrees(shape)) return true;
    const operation = newOperation({ kind: 'update', objectId: shape.id, patch: { rotation: angle, rotationActive: angle !== 0 },
      expectedFrameLayout: { ...frameLayoutGuard(shape), shapeRotation: {
        observedRevision, w: shape.w, h: shape.h, type: shape.type, shape: shape.shape ?? null,
        rotation: shape.rotation ?? 0, active: shape.rotationActive === true,
      } },
    });
    if (enqueueOperations([operation])) return true;
    setNotice('Reconnectez le tableau avant de modifier la rotation.');
    return false;
  }

  function prepareShapeRotationDrag(shape: BoardObject) {
    if (!canRotateShape(shape) || !sync.draftScope || declaredCanvasBounds || getSyncedCopySource(shape.id)) return;
    const scope = sync.draftScope;
    const observedRevision = sync.revision;
    const selection = selectionContext.current;
    const connection = socket.current;
    const roundEpoch = privateRoundEpoch.current;
    const current = () => selectionContext.current === selection && privateRoundEpoch.current === roundEpoch
      && socket.current === connection && connection?.readyState === WebSocket.OPEN
      && sync.draftScope === scope && rotationAvailable(sync, shape.type) && sync.ready && sync.writeAllowed && !sync.terminal
      && sync.objects.get(shape.id) === shape && !sync.pendingByObject.has(shape.id);
    if (!current()) return;
    return { current, place: (angle: number) => {
      if (current() && applyShapeRotation(shape, observedRevision, angle)) finishCanvasMove();
    } };
  }

  function saveShapeRotation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = shapeRotationTarget;
    if (!target) return;
    const { shape, scope, observedRevision } = target;
    const angle = shapeRotationInput.current?.valueAsNumber;
    if (angle === undefined || !Number.isFinite(angle) || Math.abs(angle) > 180) return;
    if (sync.draftScope !== scope || sync.objects.get(shape.id) !== shape || !canRotateShape(shape)
      || selectedIds.length !== 1 || selectedIds[0] !== shape.id) {
      setNotice('L’objet ou vos droits ont changé. Rouvrez la rotation.');
      closeShapeRotation();
      return;
    }
    if (declaredCanvasBounds && angle !== 0) return;
    if (applyShapeRotation(shape, observedRevision, angle)) closeShapeRotation();
  }

  function stickySelectionLockAction(selection: BoardObject[], desiredLock?: boolean) {
    if (!canPlaceNote || !sync.stickyLockBatches || breakoutSession || selection.length !== selectedIds.length
      || selection.length < 2 || selection.length > stickyLockBatchLimit
      || selection.some(note => note.type !== 'sticky' || linkedCopyIds.has(note.id) || mindMapView.hidden.has(note.id)
        || sync.objects.get(note.id) !== note || sync.pendingByObject.has(note.id))) return;
    const locked = desiredLock ?? !selection.every(note => note.locked);
    if (selection.every(note => Boolean(note.locked) === locked)) return;
    const observedRevision = sync.revision;
    const items = selection.map(note => ({ objectId: note.id, locked, expectedLocked: Boolean(note.locked) }));
    return {
      label: locked ? 'Verrouiller les post-it' : 'Déverrouiller les post-it',
      icon: locked ? 'lock' as const : 'unlock' as const,
      run: () => void changeStickyLocks(items, observedRevision),
    };
  }

  function canFormatObjectText(object: BoardObject | undefined): object is BoardObject & { type: BoardRichTextLabelType } {
    return canEdit && Boolean(richTextScope) && richTextLabel(object) && sync.richTextTypes.includes(object.type)
      && !object.locked && !linkedCopyIds.has(object.id);
  }

  function supportsShapeChange(object: BoardObject | undefined): object is BoardObject {
    return Boolean(object && canEdit && workshopShapesAllowed && !privateRoundActive && isShape(object) && !object.locked
      && !linkedCopyIds.has(object.id));
  }

  function canChangeShape(object: BoardObject | undefined): object is BoardObject {
    return supportsShapeChange(object) && !sync.pendingByObject.has(object.id);
  }

  function connectorAttachmentSource(connector?: BoardObject) {
    if (!connectorAttachmentScope || !connector?.fromId || !connector.toId) return;
    const from = sync.objects.get(connector.fromId);
    const to = sync.objects.get(connector.toId);
    if (!from || !to || !connectorAttachmentEligible(connector, from, to)
      || [connector, from, to].some(object => sync.objects.get(object.id) !== object || sync.pendingByObject.has(object.id)
        || linkedCopyIds.has(object.id) || mindMapView.hidden.has(object.id))) return;
    return { connector, from, to };
  }

  function connectorAttachmentDestination(id: string, from: BoardObject, to: BoardObject) {
    const object = sync.objects.get(id);
    if (!object || object.id === from.id || object.id === to.id || !connectorAttachmentShape(object)
      || sync.pendingByObject.has(id) || linkedCopyIds.has(id) || mindMapView.hidden.has(id)) return;
    return object;
  }

  function prepareConnectorAttachment(connector: BoardObject, end: ConnectorAttachmentEnd) {
    const source = connectorAttachmentSource(connector);
    const scope = connectorAttachmentScope;
    const connection = socket.current;
    if (!source || !scope || !connection || connectorAttachmentBusy || !connectorAttachmentCurrent(scope, connection)) return;
    const { from, to } = source;
    const selection = selectionContext.current;
    const observedRevision = sync.revision;
    const confirmedObjects = [connector, from, to];
    const current = () => selectionContext.current === selection && connectorAttachmentCurrent(scope, connection)
      && confirmedObjects.every(object => sync.objects.get(object.id) === object && !sync.pendingByObject.has(object.id));
    const commit = (id: string) => {
      const destination = current() && connectorAttachmentDestination(id, from, to);
      if (!destination) return;
      return writeConnectorAttachment(connector.id, { action: 'reattach', connectorId: connector.id, observedRevision, end,
        destinationId: destination.id, anchor: connectorAttachmentAnchor(connector, from, to, destination) },
      { preview: { source: connector, patch: connectorAttachmentPatch(connector, from, to, destination, end).after } });
    };
    return { current, accepts: (id: string) => Boolean(connectorAttachmentDestination(id, from, to)),
      place: (id: string) => { void commit(id); }, commit };
  }

  const [connectorAttachmentDraft, setConnectorAttachmentDraft] = useState<{ connectorId: string; end: ConnectorAttachmentEnd; destinationId: string }>();
  const activeAttachment = dialog === 'connector-attachment' && connectorAttachmentDraft?.connectorId === selected?.id
    ? connectorAttachmentSource(selected) : undefined;
  const attachmentCandidates = activeAttachment ? objects.filter(object =>
    connectorAttachmentDestination(object.id, activeAttachment.from, activeAttachment.to)) : [];
  const closeConnectorAttachment = useCallback(() => {
    setConnectorAttachmentDraft(undefined);
    setDialog(mode => mode === 'connector-attachment' ? null : mode);
  }, []);
  useLayoutEffect(() => {
    if (dialog === 'connector-attachment' && !activeAttachment && !connectorAttachmentBusy) closeConnectorAttachment();
  }, [activeAttachment, closeConnectorAttachment, connectorAttachmentBusy, dialog]);

  function openConnectorAttachment(connector: BoardObject) {
    if (selected !== connector || connectorAttachmentBusy || !connectorAttachmentSource(connector)) return;
    setConnectorAttachmentError(undefined);
    setConnectorAttachmentDraft({ connectorId: connector.id, end: 'to', destinationId: '' });
    setDialog('connector-attachment');
  }

  const canRecolorPictogram = (object: BoardObject) => sync.pictogramColors && canCropImage(object)
    && isImageSizeTarget(object) && object.url.startsWith('data:image/png;base64,') && object.url.length <= 64_000
    && !imageCropFlight.current && sync.objects.get(object.id) === object;

  function recolorPictogram(object: BoardObject, url: string): void {
    if (object.url === url) return;
    if (!object.url || !url.startsWith('data:image/png;base64,') || url.length > 64_000
      || !canRecolorPictogram(object) || !captureImageCropLease()) {
      setNotice('Sélectionnez de nouveau le pictogramme dans le tableau en édition.');
      return;
    }
    enqueue(newOperation({ kind: 'update', objectId: object.id, patch: { url }, expectedFrameLayout: {
      ...frameLayoutGuard(object), pictogramColor: { observedRevision: scene.observedRevision ?? sync.revision,
        w: object.w, h: object.h, url: object.url },
    } }));
  }

  function canCropImage(object: BoardObject | undefined): object is BoardObject & { url: string } {
    return Boolean(imageCropScope && object?.type === 'image' && object.url && /^data:image\/(png|webp);base64,/iu.test(object.url)
      && !object.locked && object.opacity !== 0 && !object.frameParentId && !object.groupId && !object.rotationActive
      && !linkedCopyIds.has(object.id) && !sync.pendingByObject.has(object.id)
      && (!declaredCanvasBounds || canvasBoundsContainTarget(declaredCanvasBounds, object)));
  }

  function currentCropTarget(target: ImageCropTarget) {
    return imageCropRead.current === target && !target.controller.signal.aborted && authorizeImageCrop(target.lease);
  }

  async function openImageCrop(object: BoardObject, trigger?: HTMLElement) {
    const lease = captureImageCropLease();
    if (!lease || imageCropFlight.current || !canCropImage(object) || sync.objects.get(object.id) !== object) return;
    imageCropRead.current?.controller.abort();
    const target = { object, lease, controller: new AbortController(), trigger };
    imageCropRead.current = target;
    setImageCropTarget(target);
    setImageCropSource(undefined);
    setImageCropError('');
    setDialog('image-crop');
    try {
      const source = await request<ImageCropSource>(imageCropPath(object.id), 'GET', undefined,
        AbortSignal.any([target.controller.signal, AbortSignal.timeout(8_000)]), imageCropHeaders(lease));
      if (!currentCropTarget(target)) return;
      if (!source?.crop || !source.proof || !/^data:image\/(png|webp);base64,/iu.test(source.originalUrl)
        || !isImageCropRect(source.crop, { width: source.pixelWidth, height: source.pixelHeight })) {
        throw new Error('L’original de l’image n’a pas pu être lu.');
      }
      setImageCropSource(source);
    } catch (error) {
      if (currentCropTarget(target)) setImageCropError(errorText(error));
    }
  }

  async function confirmImageCrop(target: ImageCropTarget, source: ImageCropSource, crop: ImageCropRect) {
    const before = source.crop;
    if (crop.left === before.left && crop.top === before.top && crop.width === before.width && crop.height === before.height) return;
    if (!currentCropTarget(target)) throw new Error('Le droit de recadrage a changé.');
    const outputUrl = await encodeImageCrop(source.originalUrl, source.pixelWidth, source.pixelHeight, crop);
    if (!currentCropTarget(target) || sync.pendingByObject.has(target.object.id) || sync.objects.get(target.object.id) !== target.object) {
      throw new Error('L’image a changé pendant le recadrage.');
    }
    const order = ++sync.historyOrder;
    const receipt = await writeImageCrop(target.lease, target.object.id, { proof: source.proof, crop, outputUrl },
      JSON.stringify([target.object.id, source.proof, crop.left, crop.top, crop.width, crop.height]));
    const entry: HistoryEntry = { order, afterRevision: receipt.revision, atomic: false, undo: [], redo: [],
      imageCrop: { draftScope: target.lease.scope, requestId: receipt.requestId, objectId: target.object.id } };
    setUndoHistory(entries => [...entries, entry].sort((a, b) => a.order - b.order).slice(-50));
    if (sync.historyOrder === order) setRedoHistory([]);
  }

  const cropLiveObject = imageCropTarget && sync.objects.get(imageCropTarget.object.id);
  const activeImageCrop = dialog === 'image-crop' && imageCropTarget && !imageCropTarget.controller.signal.aborted
    && isImageCropLeaseCurrent(imageCropTarget.lease) && canCropImage(cropLiveObject)
    && (cropLiveObject === imageCropTarget.object || imageCropWriting) ? imageCropTarget : undefined;
  const imageCropFocus = activeImageCrop?.trigger?.isConnected ? activeImageCrop.trigger
    : canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[data-testid="board-canvas"]');
  useLayoutEffect(() => {
    if (imageCropTarget && (!activeImageCrop || !authorizeImageCrop(imageCropTarget.lease))) closeImageCrop();
  }, [activeImageCrop, authorizeImageCrop, closeImageCrop, imageCropTarget]);

  function openShapeChange(object: BoardObject) {
    if (selected !== object || !canChangeShape(object)) return;
    setShapeBeingChanged(object);
    setDialog('shapes');
  }

  const closeShapeChange = useCallback(() => {
    setShapeBeingChanged(undefined);
    setDialog(null);
    requestAnimationFrame(focusBoardSurface);
  }, [focusBoardSurface]);
  const editableShape = dialog === 'shapes' && selected === shapeBeingChanged && canChangeShape(selected) ? selected : undefined;
  useLayoutEffect(() => {
    if (!shapeBeingChanged) return;
    if (dialog !== 'shapes') setShapeBeingChanged(undefined);
    else if (!editableShape) closeShapeChange();
  }, [closeShapeChange, dialog, editableShape, shapeBeingChanged]);

  function contextActions(context: BoardContext): BoardContextAction[] {
    const selection = context.objectId ? getSelection().filter(object => !mindMapView.hidden.has(object.id)) : [];
    if (context.objectId) {
      const target = selection.find(object => object.id === context.objectId);
      if (!target) return [];
      const single = selection.length === 1 ? selection[0] : undefined;
      if (context.textAlignment) {
        if (!canFormatObjectText(single) && !noteAlignments) return [];
        const alignment = noteAlignments
          ? noteAlignments.size === 1 ? noteAlignments.values().next().value : undefined
          : single?.textAlign ?? (single?.type === 'sticky' ? 'center' : 'left');
        return textAlignmentCommands.map(([textAlign, label]) => ({
          label, icon: <Icon name={textAlign === alignment ? 'check' : 'alignText'} size={16}/>, checked: textAlign === alignment,
          run: () => {
            if (textAlign === alignment) return;
            if (noteAlignments) applyStickyTypography('textAlign', textAlign);
            else updateObject({ textAlign });
          },
        }));
      }
      if (context.arrangement === 'packing') return canPackSelected ? packingCommands.map(([command, label]) => ({
        label, icon: <Icon name="boards" size={16}/>, run: () => executeArrangement(command),
      })) : [];
      if (context.arrangement === 'align') return canAlignSelected ? selectionAlignmentCommands
        .filter(([command]) => arrangementUnits > 2 || (command !== 'spread-x' && command !== 'spread-y'))
        .map(([command, label, group]) => ({ label, group, icon: <Icon name="move" size={16}/>, run: () => executeArrangement(command) })) : [];
      if (context.arrangement === 'image-size') return imageSizeChoices(target).map(({ label, guard }) => ({
        label, icon: <Icon name="expand" size={16}/>, run: () => applyImageSize(guard),
      }));
      if (context.exportImages) {
        if (!canExportSelectionImages) return [];
        return (['png', 'svg'] as const).map(format => ({ label: `Télécharger en ${format.toUpperCase()}`,
          icon: <Icon name="download" size={16}/>, run: () => void exportSelectionImage(selection.map(object => object.id), format) }));
      }
      if (context.shapeTargetSource) {
        if (!canConvertToShape(single) || single.type !== context.shapeTargetSource) return [];
        return ([['rect', 'Rectangle', 'rectangle'], ['ellipse', 'Ellipse', 'ellipse']] as const).map(([shapeTarget, label, icon]) => ({
          label, icon: <Icon name={icon} size={16}/>, run: () => {
            focusBoardSurface();
            void convertSelectedObject(single.id, single.type, { destination: shapeTarget });
          },
        }));
      }
      const actions: BoardContextAction[] = [];
      const add = (group: string, label: string, name: IconName, run: () => void, danger?: boolean) => {
        actions.push({ group, label, icon: <Icon name={name} size={16}/>, run, danger });
      };
      const sticky = single?.type === 'sticky' ? single : undefined;
      const writable = canEdit && !selectedSyncedCopy && single && !single.locked;
      const noteCommands = canEdit && sticky && !selectedSyncedCopy && !sync.pendingByObject.has(sticky.id);
      add('Objet', 'Propriétés', 'settings', () => setPanel('properties'));
      if (sticky && canReadStickyInformation && stickyInformationObject(sticky.id) && !sync.pendingByObject.has(sticky.id)) {
        add('Objet', 'Informations du post-it', 'people', () => openStickyInformation(sticky.id));
      }
      if (single && context.announceSelection) add('Objet', 'Annoncer la sélection', 'keyboard', context.announceSelection);
      if (context.enterContainer) add('Objet', context.enterContainer.kind === 'frame' ? 'Entrer dans le cadre' : 'Entrer dans le groupe',
        'keyboard', context.enterContainer.run);
      if (context.leaveContainer) add('Objet', 'Sortir du conteneur', 'keyboard', context.leaveContainer);
      if (canEditOutline && single && presentationOutlineSource(single.id) && !sync.pendingByObject.has(single.id)) {
        add('Objet', 'Ajouter au plan de présentation', 'layers', () => changePresentationOutline('add', single.id));
      }
      if (canRotateShape(single)) add('Objet', objectRotationLabel(single), 'redo', () => openShapeRotation(single));
      for (const { label, icon, run } of directConversions(single, 'menu')) add('Objet', label, icon, run);
      if (canConvertToShape(single)) add('Objet', 'Convertir en forme', 'rectangle', () => {
        const { objectId, point, clientX, clientY } = context;
        setBoardContext({ objectId, point, clientX, clientY, shapeTargetSource: single.type });
      });
      add('Objet', 'Ajuster à la sélection', 'expand', () => command('selection', selection.map(object => object.id)));
      if (canPackSelected) add('Objet', 'Ranger la sélection', 'boards', () => setBoardContext({ ...context, arrangement: 'packing' }));
      if (canAlignSelected) add('Objet', 'Aligner la sélection', 'move', () => setBoardContext({ ...context, arrangement: 'align' }));
      if (imageSizeChoices(target).length > 0) {
        add('Objet', 'Ajuster les images', 'expand', () => setBoardContext({ ...context, arrangement: 'image-size' }));
      }
      if (canChangeShape(single)) add('Objet', 'Changer la forme', 'rectangle', () => openShapeChange(single));
      if (canCropImage(single)) add('Objet', 'Recadrer l’image', 'frame', () => void openImageCrop(single));
      if (single && connectorAttachmentSource(single) && !connectorAttachmentBusy) {
        add('Objet', 'Raccorder une extrémité', 'connector', () => openConnectorAttachment(single));
      }
      if (canFormatObjectText(single)) {
        add('Objet', 'Format du texte', 'text', () => setRichTextEditRequest({ id: single.id }));
      }
      if (canFormatObjectText(single) || canStyleNotes && !selectionFormatPending) {
        add('Objet', 'Alignement du texte', 'alignText', () => setBoardContext({ ...context, textAlignment: selectedIds }));
      }
      if (noteCommands) {
        if (!sticky.locked && !sticky.groupId && canPlaceNote) add('Objet', 'Déplacer la note', 'move', () => startNotePlacement(sticky));
        add('Objet', sticky.locked ? 'Déverrouiller la note' : 'Verrouiller la note', sticky.locked ? 'unlock' : 'lock', () => void toggleNoteLock(sticky));
      }
      if (single && openFacilitatorLock && (!sticky || !sticky.locked)) {
        add('Objet', single.locked ? 'Verrou d’animation' : 'Verrouiller pour l’animation', 'lock', openFacilitatorLock);
      }
      const locks = stickySelectionLockAction(selection);
      if (locks) add('Objet', locks.label, locks.icon, locks.run);
      if (resumeUnlockAll) add('Objet', 'Reprendre le déverrouillage global', 'unlock', openStickyUnlockAll);
      else if (target.type === 'sticky' && target.locked && unlockAllScope) add('Objet', 'Déverrouiller tous les post-it', 'unlock', openStickyUnlockAll);
      if (sticky && stickySketchSource(sticky.id)) {
        if (canvasStickySketchSource(sticky.id)) add('Objet', 'Dessiner sur le post-it', 'edit', () => openCanvasStickySketch(sticky.id));
        add('Objet', 'Croquis du post-it', 'edit', () => openStickySketch(sticky.id));
      }
      if (canEdit && noteEditorSurface && selection.length <= 200 && (!noteEditorBadges || noteEditorSnapshot)
        && selection.every(object => object.type === 'sticky' && !object.locked && !linkedCopyIds.has(object.id)
          && !sync.pendingByObject.has(object.id))) {
        const show = selection.some(object => !noteEditorLabels?.has(object.id));
        add('Objet', show ? 'Afficher le dernier éditeur' : 'Masquer le dernier éditeur', 'people',
          () => void changeNoteEditorBadges(selection.map(object => object.id), show));
      }
      if (canEdit && !pendingStep && selection.every(object => !object.locked)) {
        const { forward, backward } = steps;
        if (single && forward) add('Ordre', 'Avancer d’un niveau', 'layers', () => executeLayerStep(forward));
        if (single && backward) add('Ordre', 'Reculer d’un niveau', 'layers', () => executeLayerStep(backward));
        add('Ordre', 'Mettre au premier plan', 'layers', () => executeArrangement('front'));
        add('Ordre', 'Mettre à l’arrière-plan', 'layers', () => executeArrangement('back'));
      }
      if (single) {
        if (canComment) add('Échanges', sticky ? 'Commenter la note' : 'Commenter l’objet', 'comment', () => openObjectComments(single));
        if (sticky && stickyReactionConnection && !selectedSyncedCopy && !sync.pendingByObject.has(sticky.id)) {
          add('Échanges', 'Réactions du post-it', 'spark', () => setStickyReactionTarget({ id: sticky.id, observedRevision: sync.revision }));
        }
        if (sticky && allowVisitorNoteComments && !selectedSyncedCopy && !sync.pendingByObject.has(sticky.id)) {
          add('Échanges', 'Commentaires des invités', 'comment', () => setVisitorCommentObjectId(sticky.id));
        }
        if (quickDestinationTarget?.id === single.id) {
          add('Échanges', single.linkUrl ? 'Modifier le lien associé' : 'Ajouter un lien associé', 'link', () => openQuickDestination(single));
        }
        const url = normalizeObjectLink(single.linkUrl);
        if (url) add('Échanges', 'Ouvrir le lien associé', 'link', () => { window.open(url, '_blank', 'noopener,noreferrer'); });
      }
      if (canReplicateContent) add('Presse-papiers', 'Copier', 'copy', () => void copyBoardContext());
      const gridCut = canEdit && canReplicateContent && sync.gridAreaCutBatches && selection.some(isGridArea)
        && selection.every(object => !object.locked);
      if (gridCut || writable && !single.groupId && canReplicateContent && (sticky || (richTextLabel(single) && sync.richTextFormats.has(single.id)))) {
        add('Presse-papiers', 'Couper', 'edit', () => void copyBoardContext(true));
      }
      if (canEdit) {
        add('Presse-papiers', 'Coller ici', 'copy', () => void pasteBoardContext(context));
        add('Presse-papiers', 'Dupliquer', 'layers', duplicateSelection);
        if (writable && single.type === 'frame' && canReplicateSelection && !cursorChatPrivate.current
          && !sync.pendingByObject.has(single.id) && (!isGridArea(single) || sync.gridAreaCopyBatches && !gridAreaWriting.current)) {
          add('Presse-papiers', 'Dupliquer le cadre seul', 'layers', () => duplicateFrameShell(single));
        }
      }
      if (single) add('Presse-papiers', 'Copier le lien', 'link', () => void copyContextObjectLink(single.id));
      if (canExportSelectionImages) add('Export', 'Exporter la sélection en image', 'download', () => setBoardContext({ ...context, exportImages: true }));
      if (canReplicateContent && selection.every(object => object.type === 'sticky')) {
        add('Export', 'Exporter les post-it en CSV', 'download', () => void downloadTextCsv(selection, 'post-it'));
      }
      if (canEdit && selection.some(object => !object.locked)) {
        add('Suppression', 'Supprimer', 'trash', removeSelected, true);
      }
      return actions;
    }
    const actions: BoardContextAction[] = [];
    if (context.leaveContainer) actions.push({ label: 'Sortir du conteneur', icon: <Icon name="keyboard" size={16}/>, run: context.leaveContainer });
    if (resumeUnlockAll) {
      actions.push({ label: 'Reprendre le déverrouillage global', icon: <Icon name="unlock" size={16}/>, run: openStickyUnlockAll });
    }
    if (canEdit) {
      actions.push(
        { label: 'Ajouter une note', icon: <Icon name="note" size={16}/>, run: () => insertContextSticky(context.point) },
        { label: 'Ajouter un titre', icon: <Icon name="text" size={16}/>, run: () => insertCanvasObject(context.point, 'heading') },
      );
      if (canPlaceNote && !breakoutSession && !sharedPresentation && !presentationOffer) {
        actions.push({ label: 'Ajouter une zone libre', icon: <Icon name="frame" size={16}/>,
          run: () => insertCanvasObject(context.point, 'frame') });
        if (gridAreaAvailable && !gridAreaSettling) actions.push({ label: 'Ajouter une zone en grille', icon: <Icon name="boards" size={16}/>,
          run: () => createGridArea([], context.point) });
      }
      actions.push(
        { label: 'Coller ici', icon: <Icon name="copy" size={16}/>, run: () => void pasteBoardContext(context) },
      );
    }
    actions.push(
      { label: 'Ajuster au contenu', icon: <Icon name="expand" size={16}/>, run: () => command('fit') },
      { label: 'Navigation du canevas', icon: <Icon name="hand" size={16}/>, run: () => setDialog('canvas-navigation') },
    );
    return actions;
  }

  const availableContextActions = boardContext && contextMenuEnabled && selectionContextValid ? contextActions(boardContext) : [];
  const formattingTarget = selected && canEdit && !selectedSyncedCopy && (selected.type === 'sticky'
    || !selected.locked && (selected.type === 'text' || isShape(selected))) ? selected : undefined;
  const textBackgroundTarget = selectedIds.length === 1 && isTextBackgroundTarget(formattingTarget) && sync.textBackgroundEdits
    && sync.ready && status === 'live' && !privateRoundActive && !breakoutSession && !navigationFrame
    && !presenting && !sharedPresentation && !presentationOffer ? formattingTarget : undefined;
  const selectedTextBackground = textBackgroundTarget ? scene.textBackgrounds?.get(textBackgroundTarget.id) ?? '' : '';
  const toolbarFrame = selected?.type === 'frame' && selectedIds.length === 1 && canPlaceNote && !selectedSyncedCopy
    && !selected.locked && sync.frameAppearance ? selected : undefined;
  const zoneStyleScope = sync.draftScope;
  const zoneStyleRevision = scene.observedRevision ?? sync.revision;
  // Keep the anchor and hit targets stable while the server acknowledges a drag.
  const transformPending = Boolean(formattingTarget && sync.pendingByObject.has(formattingTarget.id));
  function stickyFontSize(note: BoardObject) {
    return note.fontSize ?? Math.round(canvasModule.stickyLabelFontSize(note, scene.richTextFormats?.get(note.id)));
  }
  const toolbarNote = formattingTarget?.type === 'sticky' ? formattingTarget : undefined;
  const toolbarNoteSize = toolbarNote && !toolbarNote.locked ? stickyFontSize(toolbarNote) : undefined;
  function applyStickySelectionFill(value: string) {
    if (!selectionFills || !hasCurrentStickySelection() || selectionFills.size === 1 && selectionFills.has(value)) return;
    const observedRevision = sync.revision;
    const operations = lockSelection.map(note => newOperation({
      kind: 'update', objectId: note.id, patch: { fill: value }, expectedFrameLayout: {
        ...frameLayoutGuard(note), stickyFill: { observedRevision, fill: note.fill ?? null, color: note.color ?? null },
      },
    }));
    enqueueOperations(operations, true, { accept: () => setColor(value) });
  }

  function applyStickySelectionTextSize(fontSize: number | null) {
    if (!selectionTextSizes || !hasCurrentStickySelection()
      || selectionTextSizes.size === 1 && selectionTextSizes.has(fontSize ?? undefined)) return;
    const observedRevision = sync.revision;
    const operations = lockSelection.map(note => newOperation({
      kind: 'update', objectId: note.id, patch: { fontSize }, expectedFrameLayout: {
        ...frameLayoutGuard(note), stickyTextSize: { observedRevision, fontSize: note.fontSize ?? null },
      },
    }));
    enqueueOperations(operations, true, {});
  }

  const sizeSelectionActions = selectionTextSizes && <>
    <StickyTextSizeInput key={JSON.stringify(selectedIds)} selection mixed={selectionTextSizes.size > 1} busy={selectionFormatPending}
      value={selectionTextSizes.size === 1 ? selectionTextSizes.values().next().value : undefined}
      commit={applyStickySelectionTextSize}/>
    <button type="button" className="selection-formatting__auto-size" aria-label="Ajuster automatiquement la taille du texte" title="Ajuster automatiquement la taille du texte"
      aria-pressed={selectionTextSizes.size === 1 && selectionTextSizes.has(undefined)}
      aria-disabled={selectionFormatPending || undefined}
      onClick={() => applyStickySelectionTextSize(null)}>Auto</button>
  </>;
  const stickySelectionLock = stickySelectionLockAction(lockSelection);
  const toggleStickyLock = canPlaceNote && !boardContext && !breakoutSession
    ? toolbarNote ? () => void toggleNoteLock(toolbarNote) : stickySelectionLockAction(lockSelection, !lockSelection.some(note => note.locked))?.run
    : undefined;
  const toolbarNoteActions = stickySelectionLock
    ? <IconButton icon={stickySelectionLock.icon} label={stickySelectionLock.label} onClick={stickySelectionLock.run}/>
    : toolbarNote && <>
    {toolbarNoteSize !== undefined && <>
      {([-2, 2] as const).map(step => {
        const label = step > 0 ? 'Augmenter la taille du texte' : 'Réduire la taille du texte';
        const original = toolbarNoteSize;
        const next = Math.max(8, Math.min(128, original + step));
        return <Fragment key={step}>
          <button type="button" aria-label={label} title={label} disabled={step < 0 ? next >= original : next <= original}
            onClick={() => updateObject({ fontSize: next })}>A{step > 0 ? '+' : '−'}</button>
          {step < 0 && <StickyTextSizeInput key={toolbarNote.id} value={toolbarNote.fontSize} fittedSize={original}
            commit={fontSize => updateObject({ fontSize })}/>}
        </Fragment>;
      })}
      <button type="button" className="selection-formatting__auto-size" aria-label="Ajuster automatiquement la taille du texte" title="Ajuster automatiquement la taille du texte"
        aria-pressed={toolbarNote.fontSize === undefined} onClick={() => {
          if (toolbarNote.fontSize !== undefined) updateObject({ fontSize: null });
        }}>Auto</button>
      {canPlaceNote && !toolbarNote.groupId && <IconButton icon="move" label="Déplacer la note"
        disabled={sync.pendingByObject.has(toolbarNote.id)} onClick={() => startNotePlacement(toolbarNote)}/>}
      {quickDestinationTarget?.id === toolbarNote.id && <IconButton icon="link"
        label={toolbarNote.linkUrl ? 'Modifier le lien associé' : 'Ajouter un lien associé'} onClick={() => openQuickDestination(toolbarNote)}/>}
      {canEditQuickNoteTags && toolbarNote.opacity !== 0 && <button type="button" ref={quickTagsButton}
        aria-label="Étiquettes du post-it" title="Étiquettes du post-it" aria-haspopup="dialog"
        onClick={() => openQuickNoteTags(toolbarNote)}><Icon name="tag" size={16}/></button>}
    </>}
    <IconButton icon={toolbarNote.locked ? 'unlock' : 'lock'} label={toolbarNote.locked ? 'Déverrouiller la note' : 'Verrouiller la note'}
      disabled={sync.pendingByObject.has(toolbarNote.id)} onClick={() => void toggleNoteLock(toolbarNote)}/>
  </>;
  const selectionMenuLabel = toolbarNote ? 'Plus d’actions pour la note' : 'Plus d’actions pour la sélection';
  const selectedReactionCounts = selectedIds.length === 1 && selected?.type === 'sticky' && stickyReactionCounts.get(selected.id);
  const selectedReactionSummary = selectedReactionCounts ? selectedReactionCounts.map(({ kind, count }) =>
    `${reactionChoices.find(choice => choice.kind === kind)?.label ?? ''} ${count}`).join(', ') : '';
  const cropToolbarImage = canCropImage(selected) ? selected : undefined;
  const pictogramTarget = cropToolbarImage && canRecolorPictogram(cropToolbarImage)
    && cropToolbarImage.url.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADABAMAAACg8nE0') ? cropToolbarImage : undefined;
  const attachmentToolbar = !connectorAttachmentBusy && connectorAttachmentSource(selected);
  const selectionToolbar = selectionToolbarEnabled && (formattingTarget || toolbarFrame || stickySelectionLock || cropToolbarImage || attachmentToolbar
    || canFormatStickySelection || packingAvailable || alignmentAvailable || imageSizeAvailable || canvasTouchInput || selectedReactionSummary)
    && (!boardContext || boardContext.anchor)
    && <SelectionFormatting object={formattingTarget} color={color} update={updateObject}
      rememberColor={setColor} focusCanvas={focusBoardSurface}
      noteActions={sizeSelectionActions ? <>{sizeSelectionActions}{toolbarNoteActions}</> : toolbarNoteActions}
      formatText={canFormatObjectText(formattingTarget) ? () => setRichTextEditRequest({ id: formattingTarget.id }) : undefined}
      textBackgroundControl={textBackgroundTarget && <select className="selection-formatting__text-background"
        aria-label="Arrière-plan du texte" title="Arrière-plan du texte" value={selectedTextBackground}
        disabled={sync.pendingByObject.has(textBackgroundTarget.id)}
        onChange={event => {
          const value = event.currentTarget.value;
          if (value === selectedTextBackground || value !== '' && !isTextBackgroundColor(value)
            || sync.objects.get(textBackgroundTarget.id) !== textBackgroundTarget) return;
          enqueue(newOperation({ kind: 'update', objectId: textBackgroundTarget.id, patch: {}, expectedTextBackground: {
            observedRevision: scene.observedRevision ?? sync.revision, expectedColor: selectedTextBackground || null, color: value || null,
          } }));
        }}>
        <option value="">Sans arrière-plan</option>
        {swatches.map(swatch => <option key={swatch.value} value={swatch.value}>{swatch.label}</option>)}
        {selectedTextBackground && !swatches.some(swatch => swatch.value === selectedTextBackground)
          && <option value={selectedTextBackground}>{selectedTextBackground}</option>}
      </select>}
      typography={canStyleNotes ? { bold: noteStyleState('fontWeight'), italic: noteStyleState('fontStyle'),
        pending: selectionFormatPending, apply: applyStickyTypography } : undefined}
      noteFills={selectionFills ? { activeColor: selectionFills.size === 1 ? selectionFills.values().next().value ?? null : null,
        disabled: selectionFormatPending, change: applyStickySelectionFill } : undefined}
      noteAppearance={toolbarNote && !toolbarNote.locked && canPlaceNote && sync.stickyAppearance
        && <StickyAppearance key={`${toolbarNote.id}:${sync.draftScope}`} note={toolbarNote} gridManaged={Boolean(selectedGridParent)}
          icon={<Icon name="settings" size={16}/>} change={patch => changeStickyAppearance(toolbarNote, patch)}/>}
      sketchAction={toolbarNote && !toolbarNote.locked && canPlaceNote && sync.stickySketches &&
        <button ref={stickySketchTrigger} type="button" className="sticky-sketch-trigger" aria-label="Croquis du post-it"
          title="Croquis du post-it" aria-haspopup="dialog" disabled={!stickySketchSource(toolbarNote.id)}
          onClick={() => openStickySketch(toolbarNote.id)}><Icon name="edit" size={16}/></button>}
      frameControls={toolbarFrame && <FrameAppearance key={`${toolbarFrame.id}:${zoneStyleScope}`} frame={toolbarFrame}
        icon={<Icon name="settings" size={16}/>} busy={sync.pendingByObject.has(toolbarFrame.id)}
        change={patch => changeFrameAppearance(toolbarFrame, patch, zoneStyleRevision, zoneStyleScope)}/>}
      menuAction={<>
        {pictogramTarget && <PictogramColors key={pictogramTarget.id} target={pictogramTarget}
          apply={next => recolorPictogram(pictogramTarget, next)}/>}
        {cropToolbarImage && <IconButton icon="frame" label="Recadrer l’image"
          onClick={event => void openImageCrop(cropToolbarImage, event.currentTarget)}/>}
        {attachmentToolbar && <IconButton icon="connector" label="Raccorder une extrémité"
          onClick={() => openConnectorAttachment(attachmentToolbar.connector)}/>}
        {supportsShapeChange(formattingTarget) && <IconButton disabled={transformPending} icon="rectangle" label="Changer la forme"
          onClick={() => openShapeChange(formattingTarget)}/>}
        {(canFormatObjectText(formattingTarget) || canStyleNotes) && <SelectionMenuButton disabled={selectionFormatPending} label="Alignement du texte" icon="alignText" large={canvasTouchInput}
          expanded={Boolean(boardContext?.anchor && boardContext.textAlignment && selectionContextValid)}
          onActivate={anchor => openSelectionMenu(anchor, 'text-alignment')}/>}
        {packingAvailable && <SelectionMenuButton label="Ranger la sélection" icon="boards" large={canvasTouchInput} disabled={!canPackSelected}
          expanded={Boolean(boardContext?.anchor && boardContext.arrangement === 'packing' && selectionContextValid)}
          onActivate={anchor => openSelectionMenu(anchor, 'packing')}/>}
        {alignmentAvailable && <SelectionMenuButton label="Aligner la sélection" icon="move" large={canvasTouchInput} disabled={!canAlignSelected}
          expanded={Boolean(boardContext?.anchor && boardContext.arrangement === 'align' && selectionContextValid)}
          onActivate={anchor => openSelectionMenu(anchor, 'align')}/>}
        {imageSizeAvailable && <SelectionMenuButton label="Ajuster les images" icon="expand" large={canvasTouchInput}
          expanded={Boolean(boardContext?.anchor && boardContext.arrangement === 'image-size' && selectionContextValid)}
          onActivate={anchor => openSelectionMenu(anchor, 'image-size')}/>}
        {selectedIds.length === 1 && supportsRotation(formattingTarget) &&
          <IconButton disabled={transformPending} icon="redo" label={objectRotationLabel(formattingTarget)} onClick={event => openShapeRotation(formattingTarget, event.currentTarget)}/>}
        {selectedIds.length === 1 && directConversions(formattingTarget, 'toolbar').map(({ label, icon, run }) =>
          <IconButton disabled={transformPending} key={label} icon={icon} label={label} onClick={() => {
            focusBoardSurface();
            run();
          }}/>)}
        {selectedIds.length === 1 && supportsShapeConversion(formattingTarget) &&
          <SelectionMenuButton disabled={transformPending} label="Convertir en forme" icon="rectangle" large={canvasTouchInput}
            expanded={Boolean(boardContext?.anchor && boardContext.shapeTargetSource && selectionContextValid)}
            onActivate={anchor => openSelectionMenu(anchor, 'shape')}/>}
        {selectedReactionSummary && selected && <button className="icon-button" type="button" aria-label="Réactions du post-it"
          title={selectedReactionSummary} aria-description={selectedReactionSummary}
          onClick={() => setStickyReactionTarget({ id: selected.id, observedRevision: scene.observedRevision ?? sync.revision })}>
          <Icon name="spark" size={16}/>
        </button>}
        {(toolbarNote || toolbarFrame || canvasTouchInput) && <SelectionMenuButton label={selectionMenuLabel}
          expanded={Boolean(boardContext?.anchor && !boardContext.shapeTargetSource && !boardContext.arrangement
            && !boardContext.textAlignment && selectionContextValid)}
          large={canvasTouchInput} onActivate={openSelectionMenu}/>}
      </>}/>;

  if (accessLost) return <main className="loading-page"><Mark large/><p role="alert">{renewingSession ? 'La connexion à ce tableau n’a pas pu reprendre.' : 'Vous n’avez plus accès à ce tableau.'}</p><button type="button" ref={lostAccessReturn} className="button button-primary" onClick={openLibrary}>Mes tableaux</button></main>;

  if (diagramProjection) {
    const moves: DiagramMoveControls | undefined = canEdit && sync.diagramMoves && sync.writeAllowed && !!sync.draftScope
      && diagramSession ? {
        allows(object) { return isMovableDiagramShape(diagramProjection.frame, object, linkedCopyIds); },
        send(object, direction, complete) {
          const unavailable = 'Le déplacement est indisponible pendant la synchronisation.';
          const frame = sync.objects.get(diagramSession.frameId);
          if (activeDiagram.current !== diagramSession || diagramConnection() !== diagramSession.connection
            || sync.draftScope !== diagramSession.draftScope || !sync.diagramMoves) return unavailable;
          if (sync.revision !== revision || sync.objects.get(object.id) !== object || frame !== diagramProjection.frame
            || !isMovableDiagramShape(frame, object, linkedCopyIds)) {
            return 'Le cadre ou la forme a changé. Vérifiez sa position et réessayez.';
          }
          const [dx, dy] = diagramMoveOffsets[direction];
          const x = object.x + dx;
          const y = object.y + dy;
          if (Math.max(Math.abs(x), Math.abs(y)) > 1e8) return 'La forme a atteint la limite du canevas.';
          const operation = newOperation({ kind: 'update', objectId: object.id, patch: { x, y },
            expectedDiagramMove: { frameId: frame.id, observedRevision: revision, x: object.x, y: object.y } });
          return enqueueOperations([operation], true, undefined, {
            accept: () => complete(), reject: message => complete(message || 'Le déplacement du diagramme a été refusé.'),
          }) ? undefined : unavailable;
        },
      } : undefined;
    return <DiagramFrameViewer BoardCanvas={Canvas} projection={diagramProjection} background={board.background}
      describe={objectLabel} moves={moves} exit={() => closeDiagram(true)}/>;
  }

  const exportCommands: CommandItem[] = canReplicateContent && (dialog === 'commands' || exportCommandMode) ? [
    { icon: 'download' as const, label: 'Exporter en PNG', action: () => void exportImage() },
    ...(exportableFrame ? [
      { icon: 'download' as const, label: 'Exporter le cadre en JPEG', action: () => void exportFrameImage(exportableFrame) },
      { icon: 'download' as const, label: 'Exporter le cadre en SVG', action: () => void exportFrameImage(exportableFrame, 'svg') },
    ] : []),
    { icon: 'download' as const, label: 'Exporter en SVG', action: () => void exportSvg() },
    { icon: 'download' as const, label: 'Exporter en CSV', action: () => void exportTextCsv() },
    ...(selectedIds.length ? [{ icon: 'download' as const, label: 'Exporter la sélection en CSV', action: () => void exportTextCsv(true) }] : []),
    ...(canExportDiagramSelection ? [{ icon: 'download' as const, label: 'Exporter l’organigramme en CSV', action: () => void exportOrgChartSelection() }] : []),
    ...(canExportDiagramSelection ? [{ icon: 'download' as const, label: 'Exporter la sélection en Mermaid', action: exportMermaidSelection }] : []),
    ...(canExportDiagramSelection ? [{ icon: 'download' as const, label: 'Exporter la sélection en Visio', action: () => void exportVisioSelection() }] : []),
    ...(!exportingPdf && !exportingPptx ? [
      ...(exportableFrames.length ? [{ icon: 'download' as const, label: 'Exporter les cadres sélectionnés en PDF', action: () => void exportSelectedFrames(exportableFrames) }] : []),
      { icon: 'download' as const, label: 'Exporter en PDF', action: () => void exportPdf() },
      ...(contentReady ? [{ icon: 'download' as const, label: 'Exporter en PowerPoint', action: () => void exportPptx() }] : []),
      ...(canExportEditablePowerPoint ? [{ icon: 'download' as const, label: 'Exporter en PowerPoint modifiable', action: () => void exportPptx(true) }] : []),
    ] : []),
    { icon: 'download' as const, label: 'Exporter le tableau (JSON)', action: exportBoard },
  ] : [];

  const confirmConversion = pendingConversion && pendingConversion.input.draftScope === sync.draftScope
    && !dialog && !privateRoundActive ? pendingConversion : undefined;
  const confirmCopy = unconfirmedCopy && unconfirmedCopy.input.draftScope === sync.draftScope
    && !dialog && canReplicateSelection && !privateRoundActive ? unconfirmedCopy : undefined;

  return <div className={`board-app${showBoardPanel ? ' has-panel' : ''}${presenting ? ' is-presenting' : ''}${canvasOnlyActive ? ' is-canvas-only' : ''}`} id="board-app" data-panel={showBoardPanel ? panel : undefined}>
    <header className="board-header">
      <div className="board-identity">
        <button type="button" className="home-mark" title="Mes tableaux" aria-label="Mes tableaux" onClick={openLibrary}><Mark/></button>
        <span className="header-divider divider-identity"/>
        <button type="button" className="breadcrumb-home" onClick={openLibrary}>Mes tableaux</button><Icon name="chevron" size={13}/>
        <h1 className="board-title">{board.name}</h1>
        {(board.role === 'viewer' || board.role === 'commenter') && <span className="board-access-mode">
          {board.role === 'viewer' ? 'Lecture seule' : 'Commentaire'}
        </span>}
        {board.role === 'owner' && <IconButton icon="edit" label="Renommer le tableau" className="rename-quick" onClick={() => setDialog('rename')}/>}
        {board.status && <span className="board-status board-status-identity" data-status={board.status}>{boardStatusLabels[board.status]}</span>}
        {!presenting && board.classification && <ClassificationBadge label={board.classification} inHeader/>}
      </div>
      <div className="header-actions">
        <div id="connection-status" className={`connection-status connection-${status}`} aria-live="polite"><span/>{statusLabel}</div>
        <span className="header-divider divider-actions"/>
        <button type="button" className="presence-stack" aria-label={`Participants en ligne (${peers.length + 1})`} aria-haspopup="dialog" onClick={() => setDialog('people')}><Avatar name={user.name}/>{peers.slice(0, 3).map(peer => <Avatar key={peer.userId} name={peer.name} color={peer.color}/>)}{peers.length > 3 && <span className="avatar avatar-extra" title={`${peers.length - 3} autres personnes`}>+{peers.length - 3}</span>}<Icon name="chevron" size={12}/></button>
        {boardCallStatus && <button type="button" ref={boardCallTrigger} className="icon-button board-call-trigger" aria-label="Appel du tableau" aria-expanded={boardCallOpen} title="Appel du tableau" data-active={boardCallStatus.active} onClick={() => {
          if (boardCallOpen) dismissBoardCall();
          else setBoardCallOpen(true);
        }}><Icon name="video"/>{boardCallStatus.active && <span className="sr-only">Appel en cours</span>}</button>}
        <button type="button" id="share-board" className="button button-primary share-button" onClick={() => setDialog('share')}><Icon name="share" size={16}/><span>Partager</span></button>
        <button type="button" className="icon-button room-chat-trigger" ref={roomChatTrigger} aria-label="Discussion du tableau" aria-expanded={panel === 'discussion'} aria-describedby={roomChatUnread ? 'room-chat-unread' : undefined} title="Discussion du tableau" onClick={() => togglePanel('discussion')}>
          <Icon name="discussion"/>{roomChatUnread && <><i aria-hidden="true"/><span className="sr-only" id="room-chat-unread">Nouveaux messages</span></>}
        </button>
        <InboxButton unread={inbox.unread} open={() => setDialog('inbox')}/>
         <div className="menu-anchor">
           <button type="button" className={`icon-button${menu ? ' is-active' : ''}`} title="Options du tableau" aria-label="Options du tableau"
             aria-expanded={menu} aria-controls={menu ? 'board-options-panel' : undefined}
             ref={boardOptionsButton} onClick={() => setMenu(!menu)}><Icon name="more"/></button>
           {menu && <BoardOptionsMenu dismiss={() => { setMenu(false); boardOptionsButton.current?.focus(); }}
             shortcuts={<>
              {!presenting && !sharedCanvas && <button type="button" aria-haspopup="dialog" onClick={() => {
                setMenu(false);
                setDialog('canvas-navigation');
              }}><Icon name="hand" size={16}/> Navigation du canevas</button>}
              <button type="button" onClick={() => { setMenu(false); setDialog('commands'); }}><Icon name="search" size={16}/> Palette de commandes</button>
              <button type="button" onClick={() => { setPanel('history'); setMenu(false); }}><Icon name="history" size={16}/> Historique</button>
             </>}
             groups={[
              { label: 'Gérer le tableau', icon: <Icon name="boards" size={16}/>, actions: <>
              <button type="button" onClick={() => { setMenu(false); setDialog('details'); }}><Icon name="boards" size={16}/> Informations du tableau</button>
              {board.organizationId && <button type="button" onClick={() => { setMenu(false); setDialog('classification'); }}><Icon name="settings" size={16}/> Classification du tableau</button>}
              {board.role === 'owner' && board.organizationId && board.spaceId && <button type="button" onClick={() => { setMenu(false); setDialog('space-move'); }}>
                <Icon name="boards" size={16}/> Déplacer vers un autre espace</button>}
               {board.role === 'owner' && <>
                 <button type="button" onClick={() => { setMenu(false); setDialog('rename'); }}><Icon name="edit" size={16}/> Renommer</button>
                 <button type="button" onClick={() => void duplicateBoard()}><Icon name="copy" size={16}/> Dupliquer</button>
                 <button type="button" onClick={() => { setMenu(false); setDialog('archive'); }}><Icon name="trash" size={16}/> Archiver</button>
               </>}
              </> },
              { label: 'Affichage', icon: <Icon name="settings" size={16}/>, actions: <>
              <button type="button" onClick={() => { setMenu(false); setDialog('appearance'); }}><Icon name="settings" size={16}/> Apparence du tableau</button>
              {board.role === 'owner' && <button type="button" onClick={() => { setMenu(false); closeCover(); setDialog('cover'); }}><Icon name="rectangle" size={16}/> Couverture du tableau</button>}
              {board.role === 'owner' && <button type="button" disabled={!contentReady} onClick={() => { setMenu(false); setDialog('start-view'); }}><Icon name="map" size={16}/> Vue de départ</button>}
              <button type="button" disabled={!contentReady} onClick={() => {
                setMenu(false);
                accessibilityOrigin.current = boardOptionsButton.current;
                setDialog('accessibility');
              }}><Icon name="settings" size={16}/> Vérifier l’accessibilité</button>
              <button type="button" onClick={() => { changeGrid({ ...grid, style: grid.style === 'none' ? lastVisibleGrid.current : 'none' }); setMenu(false); }}><Icon name="boards" size={16}/> {grid.style !== 'none' ? 'Masquer la grille' : 'Afficher la grille'}</button>
              <button type="button" onClick={() => { setShowCursors(value => !value); setMenu(false); }}><Icon name="select" size={16}/> {showCursors ? 'Masquer les curseurs' : 'Afficher les curseurs'}</button>
              </> },
              { label: 'Insérer et importer', icon: <Icon name="upload" size={16}/>, actions: <>
              <button type="button" onClick={() => {
                setMenu(false);
                attachmentOrigin.current = boardOptionsButton.current;
                setAttachmentTarget(undefined);
                setDialog('attachments');
              }}><Icon name="document" size={16}/> Fichiers du tableau</button>
              {canEdit && workshopImagesAllowed && <button type="button" onClick={() => { setMenu(false); chooseLocalImage(); }}><Icon name="rectangle" size={16}/> Importer une image</button>}
              {canEdit && <button type="button" onClick={() => { setMenu(false); csvInput.current?.click(); }}><Icon name="upload" size={16}/> Importer un CSV</button>}
              {canEdit && <button type="button" onClick={() => { setMenu(false); setDialog('excel-grid'); }}><Icon name="upload" size={16}/> Importer un classeur Excel</button>}
              {canInsertWordDocument && <button type="button" onClick={() => {
                wordImportOrigin.current = boardOptionsButton.current;
                setMenu(false);
                setDialog('word-document');
              }}><Icon name="document" size={16}/> Importer un document Word</button>}
              {canInsertSyncedCopy && <button type="button" onClick={() => { setMenu(false); setSyncedPrefill(undefined); setDialog('synced-copy'); }}><Icon name="link" size={16}/> Insérer une copie liée</button>}
              {canInsertDiagram && <>
                <button type="button" aria-haspopup="dialog" onClick={() => {
                  boardDiagramOrigin.current = boardOptionsButton.current;
                  setMenu(false);
                  setDialog('board-mermaid');
                }}><Icon name="connector" size={16}/> Insérer un diagramme Mermaid</button>
                <button type="button" aria-haspopup="dialog" onClick={() => {
                  boardDiagramOrigin.current = boardOptionsButton.current;
                  setMenu(false);
                  setDialog('board-drawio');
                }}><Icon name="connector" size={16}/> Insérer une page Draw.io</button>
                <button type="button" aria-haspopup="dialog" onClick={() => {
                  boardDiagramOrigin.current = boardOptionsButton.current;
                  setMenu(false);
                  setDialog('org-chart');
                }}><Icon name="connector" size={16}/> Importer un organigramme CSV</button>
              </>}
              </> },
              { label: 'Vues et présentation', icon: <Icon name="play" size={16}/>, actions: <>
              <button type="button" onClick={() => { setMenu(false); setDialog('kanban'); }}><Icon name="boards" size={16}/> Vue Kanban</button>
              <button type="button" onClick={() => { setMenu(false); setDialog('timeline'); }}><Icon name="history" size={16}/> Chronologie du tableau</button>
              <button type="button" onClick={() => { setMenu(false); openCardTable(); }}><Icon name="boards" size={16}/> Table des cartes</button>
              {hasFrames && <button type="button" onClick={() => { setMenu(false); setSequenceRefresh(value => value + 1); setDialog('presentation-sequence'); }}><Icon name="layers" size={16}/> Ordre de présentation</button>}
              {outlineAvailable && !remoteOutline && <button type="button" onClick={openPresentationOutline}><Icon name="layers" size={16}/> Plan de présentation</button>}
              {hasFrames && <button type="button" onClick={() => {
                setMenu(false);
                setPrototypeStart(selected?.type === 'frame' ? selected.id : selected?.frameParentId ?? undefined);
                setDialog('prototype');
              }}><Icon name="play" size={16}/> Prévisualiser le prototype</button>}
              {presentationFrames.length > 0 && <button type="button" onClick={startPresentation}><Icon name="play" size={16}/> Présenter les cadres</button>}
              {hasFrames && canEdit && status === 'live' && !privateRoundActive && !sharedPresentation && !breakoutSession && <button type="button" onClick={startSharedPresentation}><Icon name="people" size={16}/> Lancer une présentation commune</button>}
              {canRecord && <button type="button" aria-expanded={recordingOpen} onClick={() => { setMenu(false); setRecordingOpen(true); }}><Icon name="video" size={16}/> Enregistrer l’écran</button>}
              </> },
              { label: 'Accès et collaboration', icon: <Icon name="people" size={16}/>, actions: <>
              <button type="button" onClick={() => { setMenu(false); setDialog('people'); }}><Icon name="people" size={16}/> Participants en ligne</button>
              <button type="button" onClick={() => { setMenu(false); setDialog('comment-preferences'); }}><Icon name="bell" size={16}/> Notifications du tableau</button>
              {allowLiveBoardEmbeds && board.role === 'owner' && !board.organizationId && status === 'live' &&
                <button type="button" onClick={() => { setMenu(false); setDialog('live-embed'); }}><Icon name="link" size={16}/> Intégrer le tableau en direct</button>}
              {board.role === 'owner' && status === 'live' && <button type="button" onClick={() => { setMenu(false); setDialog('read-grants'); }}><Icon name="link" size={16}/> Jetons de lecture API</button>}
              {allowBoardNoteGrants && board.role === 'owner' && status === 'live' && <button type="button" onClick={() => { setMenu(false); setDialog('note-grants'); }}><Icon name="link" size={16}/> Jetons de création de notes</button>}
              </> },
              (canReplicateContent || organizationBoard) && { label: 'Exporter', icon: <Icon name="download" size={16}/>, actions: <>
              {canReplicateContent ? <>
                <button type="button" onClick={exportBoard}><Icon name="download" size={16}/> Exporter le tableau (JSON)</button>
                <button type="button" onClick={() => void exportImage()}><Icon name="download" size={16}/> Exporter en PNG</button>
                <button type="button" disabled={exportingPdf || exportingPptx} onClick={() => void exportPdf()}><Icon name="download" size={16}/> {exportingPdf ? 'Export PDF en cours…' : 'Exporter en PDF'}</button>
                <button type="button" disabled={exportingPdf || exportingPptx || !contentReady} onClick={() => void exportPptx()}><Icon name="download" size={16}/> {exportingPptx ? 'Export PowerPoint en cours…' : 'Exporter en PowerPoint'}</button>
                {canExportEditablePowerPoint && <button type="button" disabled={exportingPdf || exportingPptx} onClick={() => void exportPptx(true)}><Icon name="download" size={16}/> Exporter en PowerPoint modifiable</button>}
                <button type="button" onClick={() => void exportSvg()}><Icon name="download" size={16}/> Exporter en SVG</button>
                <button type="button" onClick={() => void exportTextCsv()}><Icon name="download" size={16}/> Exporter en CSV</button>
                {selectedIds.length > 0 && <button type="button" onClick={() => void exportTextCsv(true)}><Icon name="download" size={16}/> Exporter la sélection en CSV</button>}
                {canExportDiagramSelection && <button type="button" onClick={() => void exportOrgChartSelection()}
                  title="Exporte les rectangles et les liens sélectionnés pour réimporter l’organigramme."><Icon name="download" size={16}/> Exporter l’organigramme en CSV</button>}
                {canExportDiagramSelection && <button type="button" onClick={exportMermaidSelection}
                  title="Exporte les formes et liens ou une branche de carte mentale complète. La disposition et les couleurs sont recalculées à l’import."><Icon name="download" size={16}/> Exporter la sélection en Mermaid</button>}
                {canExportDiagramSelection && <button type="button" onClick={() => void exportVisioSelection()}
                  title="Exporte les formes simples et liens droits de la sélection en fichier modifiable."><Icon name="download" size={16}/> Exporter la sélection en Visio</button>}
              </> : organizationBoard && <p className="muted">{status === 'live' ? 'Exports réservés au propriétaire du tableau.'
                : 'Reconnectez-vous pour vérifier vos droits d’export.'}</p>}
              </> },
             ]}
             account={<button type="button" onClick={() => {
                setReplicationAllowed(false);
                setMenu(false);
                void logout(() => discardPresentationCommentAttempt(true)).catch(error => setNotice(errorText(error)));
               }}><Icon name="logout" size={16}/> Se déconnecter</button>}
           />}
         </div>
      </div>
    </header>
    <main className="work-area" aria-label={presenting ? `Présentation de ${board.name}` : `Tableau ${board.name}`}>
      <div className="canvas-area" ref={canvasArea} data-dark={'ink' in boardBackgrounds[background]} data-projection-veiled={projectionVeiled || undefined}
        onPointerDownCapture={event => {
          if (event.target instanceof HTMLCanvasElement) setCanvasTouchInput(event.pointerType === 'touch');
        }}>
        <Canvas objects={canvasObjects} layoutObjects={canvasObjects === objects ? undefined : objects}
          searchMatchIds={searchMatchIds}
          selectAllIncludesLocked
          onExitCanvasOnly={canvasOnlyActive ? leaveCanvasOnly : undefined}
          stickyReactionCounts={stickyReactionCounts}
          stickyReactionAction={stickyReactionAction}
          reportStickyReactionViewport={stickyReactionCountsAvailable && stickyReactionConnection && !coverPicking ? reportStickyReactionViewport : undefined}
          noteEditorLabels={sharedCanvas ? undefined : noteEditorLabels}
          textBackgrounds={privateRoundActive || breakoutSession ? undefined : scene.textBackgrounds}
          richTextFormats={scene.richTextFormats ?? emptyRichTextFormats} richTextScope={richTextScope}
          richTextLists={sync.richTextLists}
          richTextLinks={sync.richTextLinks}
          richTextShapeLabels={supportsShapeLabels(sync)}
          authorizeTextLink={authorizeTextLink}
          authorizeTextClipboardCopy={authorizeTextClipboardCopy}
          textStyleClipboard={richTextScope && canReplicateSelection ? { hasStyle: Boolean(textStyleClipboard),
            copy: copySelectionTextStyle, read: readSelectionTextStyle } : undefined}
          submitRichText={richTextScope ? submitRichText : undefined} beginRichText={richTextScope ? beginRichText : undefined}
          appendSticky={richTextScope && canEdit && status === 'live' && !dialog && !presenting ? appendSticky : undefined}
          prepareGridStickyFollower={prepareGridStickyFollower}
          workshopCreation={{ drawing: workshopDrawingAllowed, shapes: workshopShapesAllowed, allows: workshopCreationAllowed }}
          richTextEditRequest={richTextScope ? richTextEditRequest : undefined}
          onRichTextDraftChange={onRichTextDraftChange}
          positionChanges={canvasObjects === objects ? scene.positionChanges : undefined} syncedCopies={syncedCopies} linkedCopyIds={linkedCopyIds} selectedIds={presenting ? [] : selectedIds} tool={presenting && tool !== 'laser' ? 'hand' : tool} cursorOverlay={cursorOverlay.current} canEdit={canEdit && !presenting} canLaser={canLaser} laserOverlay={laserOverlay.current} onLaser={shareLaser} color={color} brushPresets={brushPresets} assistedDrawing={assistedDrawing && workshopShapesAllowed} shape={shape} nodeToEdit={nodeToEdit} onMindMapBranch={workshopShapesAllowed ? addMindMapBranch : undefined} onSelection={onSelection} onToolChange={setTool} onOperation={enqueueCanvasOperation} onOperations={enqueueAtomic} onEraseStrokes={eraseStrokes} onDeleteSelection={removeSelected} onImageRequest={workshopImagesAllowed ? chooseLocalImage : undefined}
          stickyResizeRevision={sync.stickyResizeBatches ? scene.observedRevision : undefined}
          textResizeRevision={sync.textResize ? scene.observedRevision : undefined}
          textResizeBusy={sync.textResize && (!sync.ready || !sync.writeAllowed || !!selected && sync.pendingByObject.has(selected.id))}
          onDropLocalImage={contextMenuEnabled && canEdit && status === 'live' && workshopImagesAllowed && !privateRoundActive
            && !navigationFrame?.locked ? (file, point) => void dropLocalImages([file], point) : undefined}
          onDropLocalImageBatch={contextMenuEnabled && canEdit && status === 'live' && workshopImagesAllowed && !privateRoundActive
            && !breakoutSession ? dropLocalImages : undefined}
          onDropLocalPdf={contextMenuEnabled && canDropPdf ? dropLocalPdf : undefined}
          frameDropRevision={sync.frameObjectDrops && status === 'live' && !privateRoundActive && !navigationFrame
            && !presenting && !presentationOffer ? scene.observedRevision : undefined}
          frameDropBatches={sync.frameObjectDropBatches}
          gridAreaControls={gridAreaAvailable && scene.observedRevision !== undefined
            ? { observedRevision: scene.observedRevision, edit: editGridArea, busy: gridAreaSettling,
              createNote: sync.gridAreaNoteCreation, roundNotes: sync.gridAreaRoundNotes } : undefined}
          gridAreaPreview={pendingGridPreview}
          prototypeLink={prototypeLink ?? undefined} onPrototypeLinkFinish={finishPrototypeLink} onMoveFinished={finishCanvasMove}
          prepareFrameShellDrag={privateRoundActive ? undefined : prepareFrameShellDrag}
          objectDragCopies={sync.objectDragCopies}
          prepareObjectDragCopy={sync.noteDragCopies && !privateRoundActive && !dialog && !coverPicking ? prepareObjectDragCopy : undefined}
          shapeRotationDrag={selectedIds.length === 1 && canRotateShape(selected) && !declaredCanvasBounds
            && !dialog && !shapeRotationTarget && !presenting && !presentationOffer && !sharedPresentation && !coverPicking
            ? { objectId: selected.id, prepare: prepareShapeRotationDrag } : undefined}
          connectorAttachmentDrag={attachmentToolbar && !dialog ? { objectId: attachmentToolbar.connector.id,
            prepare: end => prepareConnectorAttachment(attachmentToolbar.connector, end) } : undefined}
          connectorAttachmentPreview={connectorAttachmentPreview}
          stickySketchMode={canvasSketchScope ? {
            note: canvasSketchScope.note, saving: stickySketchSaving,
            isCurrent: () => currentCanvasStickySketch(canvasSketchScope),
            finish: finishCanvasStickySketch, cancel: closeCanvasStickySketch,
          } : undefined}
          getStickySizeForDoubleClick={getStickySizeForDoubleClick}
          notePlacement={notePlacement} onNotePlacementDone={finishNotePlacement}
          onToggleStickyLock={toggleStickyLock}
          onFacilitatorLock={selectionToolbarEnabled && !boardContext ? openFacilitatorLock : undefined}
          onCodeRequest={presenting ? undefined : openTextFormat} onDocumentRequest={presenting ? undefined : openTextFormat}
          onChartRequest={presenting ? undefined : openTextFormat} onVideoRequest={presenting ? undefined : openVideo} onInteractionError={setNotice}
          onPresence={presenting ? ignorePresence : handlePresence} onViewCenter={rememberViewCenter} onManualNavigate={() => {
            resumeNavigation();
            if (boardContext?.anchor) {
              const focusWasInMenu = document.activeElement?.closest('.board-context-menu');
              setBoardContext(null);
              if (focusWasInMenu) focusBoardSurface();
            }
          }} onZoomChange={displayZoom} cameraCommand={cameraCommand} navigationFrame={navigationFrame}
          canvasBounds={presenting || sharedCanvas ? undefined : declaredCanvasBounds} showOutsideCanvas={showOutsideCanvas}
          onContextMenu={contextMenuEnabled ? openBoardContext : undefined}
          selectionToolbar={canvasSketchScope ? undefined : selectionToolbar}
          selectionToolbarFocus={selectionToolbarFocusRequest}
          selectionToolbarTopBoundary={canvasActions}
          selectionToolbarBottomBoundary={canvasControls}
          wheelMode={presenting || sharedCanvas ? undefined : canvasWheelMode}
          keyboardPan={!presenting && !sharedCanvas && !coverPicking && !dialog && !accessLost && !loggingOut}
          keyboardLaser={canLaser && !coverPicking && !dialog && !projectionVeiled && !presentationOffer
            ? presenting ? 'presentation' : 'board' : undefined}
          onTemporaryLaser={setTemporaryLaser}
          onTemporaryConnector={setTemporaryConnector} toolBeforeConnector={temporaryConnector ? chosenTool : undefined}
          keyboardCreation={!presenting && !sharedCanvas && !coverPicking && !dialog && !accessLost && !loggingOut}
          onCreationShortcut={runCanvasCreationShortcut}
          onPlaceText={insertCanvasObject}
          pictogramPicker={showPictograms ? { create: createPictogram, close: closePictograms } : undefined}
          containerNavigationScope={containerNavigationScope}
          onKeyboardNavigationAnnouncement={text => setCanvasObjectAnnouncement(previous => ({ attempt: (previous?.attempt ?? 0) + 1, text }))}
          onSummarizeCanvas={scope => {
            const text = accessibleCanvasSummary(scope);
            setCanvasObjectAnnouncement(previous => ({ attempt: (previous?.attempt ?? 0) + 1, text }));
          }}
          onNavigateToObject={(id, scoped) => {
            if (scoped) {
              if (!containerNavigationScope || sync.terminal || !getProjectedObject(sync, id)) return false;
              onSelection([id]);
              setTool('select');
              if (scoped.announcement) {
                const text = scoped.announcement;
                setCanvasObjectAnnouncement(previous => ({ attempt: (previous?.attempt ?? 0) + 1, text }));
              }
              return true;
            }
            if (selectAndCenter(id, panel ?? { frame: navigationFrame })) setTool('select');
          }}
          background={board.background} gridStyle={presenting ? 'none' : grid.style} snapToGrid={!presenting && grid.snap} alignObjects={!presenting && grid.align} showCursors={!presenting && showCursors} showMinimap={!presenting && !canvasOnlyActive && showMinimap}
          onAnnounceObject={(object, content) => {
            let text = 'Aucun objet accessible sélectionné.';
            if (object) {
              const displayed = resolveCardMirror(object, cardLookup);
              const type = objectLabel(displayed);
              const label = outlineObjectLabel(displayed).replace(/\s+/gu, ' ').trim();
              text = label && label !== type ? `${type} · ${content ? label : label.slice(0, 120)}` : type;
            }
            setCanvasObjectAnnouncement(previous => ({ attempt: (previous?.attempt ?? 0) + 1, text }));
          }}
          showShapeDimensions={canEdit && !presenting && showShapeDimensions}/>
        <span className="sr-only" aria-live="polite" aria-atomic="true" data-testid="canvas-object-announcement">
          {!accessLost && !loggingOut && canvasObjectAnnouncement && <span key={canvasObjectAnnouncement.attempt}>{canvasObjectAnnouncement.text}</span>}
        </span>
        {canvasOnlyActive && <IconButton icon="panel" label="Afficher les commandes" className="restore-canvas-controls" onClick={leaveCanvasOnly}/>}
        {boardContext && availableContextActions.length > 0 && <BoardContextMenu
          {...(boardContext.anchor ? { anchor: boardContext.anchor } : { x: boardContext.clientX, y: boardContext.clientY })}
          label={boardContext.exportImages ? 'Exporter la sélection en image' : boardContext.shapeTargetSource ? 'Convertir en forme'
            : boardContext.arrangement === 'packing' ? 'Ranger la sélection' : boardContext.arrangement === 'align' ? 'Aligner la sélection'
            : boardContext.textAlignment ? 'Alignement du texte' : boardContext.objectId ? 'Actions de la sélection' : 'Actions du tableau'}
          actions={availableContextActions} close={closeBoardContext}/>}
        {externalPaste && contextMenuEnabled && canEdit && !privateRoundActive && <BoardContextMenu
          x={externalPaste.anchor.x} y={externalPaste.anchor.y} label="Collage externe" preview={externalPaste.plan.preview}
          actions={externalPaste.plan.modes.map(mode => ({
            label: { table: 'Coller en grille', 'cell-notes': 'Un post-it par cellule', 'row-notes': 'Un post-it par ligne',
              paragraphs: 'Paragraphes séparés', block: 'Un bloc de texte' }[mode.kind],
            icon: <Icon name={mode.kind === 'table' ? 'boards' : mode.kind.endsWith('notes') ? 'note' : 'document'} size={16}/>,
            run: () => applyExternalPaste(externalPaste, mode),
          }))} close={closeExternalPaste}/>}
        {notePlacement && <div className={`board-attention${focusOffer || following ? ' board-attention--second' : ''}`}>
          <Icon name="move" size={16}/><span role="status">Indiquez la nouvelle position ou utilisez les flèches.</span>
          <button type="button" className="button button-secondary" onClick={() => {
            finishNotePlacement(notePlacement);
            focusBoardSurface();
          }}>Annuler le déplacement</button>
        </div>}
        {projectionVeiled && <div className="presentation__veil" aria-hidden="true">Projection en pause.</div>}
        {!loggingOut && workshopTimer && <WorkshopLiveTimer key={'endsAt' in workshopTimer ? workshopTimer.endsAt : 'paused'} timer={workshopTimer}/>}
        {coverPicking && CoverPicker && board.role === 'owner' && !accessLost && !loggingOut
          && <CoverPicker currentView={() => viewCenter.current} onSelect={reviewCoverArea} onCancel={() => reviewCoverArea()}/>}
        {!presenting && navigationFrame && breakoutSession && <div className="board-attention">
          <Icon name="boards" size={16}/><span role="status">Navigation limitée au cadre du groupe.</span>
          <button type="button" className="button button-secondary" disabled={!canEdit || status !== 'live'}
            onClick={() => sendBreakout({ type: 'breakout-leave', id: breakoutSession.id })}>Quitter mon groupe</button>
        </div>}
        {!presenting && !navigationFrame && (focusOffer || following) && <div className="board-attention">
          <Icon name="people" size={17}/>
          {focusOffer ? <><span role="status">{focusOffer.name} vous invite à suivre sa vue.</span><button type="button" className="button button-primary" onClick={() => changeFollowing(focusOffer)}>Suivre</button><IconButton icon="close" label="Ignorer l’invitation" onClick={() => setFocusOffer(null)}/></>
            : <><span role="status">Suivi de {following?.name}</span><button type="button" className="button button-secondary" onClick={resumeNavigation}>Arrêter le suivi</button></>}
        </div>}
        {!presenting && !sharedMode && sharedPresentation && !presentationOffer && dismissedPresentation !== sharedPresentation.id && <div className={`board-attention${focusOffer || following ? ' board-attention--second' : ''}`}>
          <Icon name="play" size={16}/><span role="status">{sharedPresentation.host.name} présente les cadres.</span>
          <button type="button" className="button button-primary" onClick={() => enterPresentation(sharedPresentation.id, sharedPresentation.canvas)}>Rejoindre la présentation</button>
          <IconButton icon="close" label="Masquer l’invitation à présenter" onClick={() => setDismissedPresentation(sharedPresentation.id)}/>
        </div>}
        {presentationOffer && <div className={`board-attention presentation-handoff-offer${!presenting && (focusOffer || following) ? ' board-attention--second' : ''}`}>
          <Icon name="people" size={16}/><span role="status">{presentationOffer.host.name} vous propose de piloter la présentation.</span>
          <button type="button" className="button button-primary" onClick={() => answerPresentationOffer(true)}>Accepter le pilotage</button>
          <button type="button" className="button button-secondary" onClick={() => answerPresentationOffer(false)}>Refuser</button>
        </div>}
        {sharedCanvas && activeShared && !presentationOffer && <div className={`board-attention presentation-canvas-status${focusOffer || following ? ' board-attention--second' : ''}`}>
          <Icon name="boards" size={16}/><span role="status">{activeShared.host.name} a ouvert le canevas.</span>
          {canDriveShared && <>
            <button type="button" className="button button-primary" onClick={() => switchPresentationMode('frames')}>Revenir aux cadres</button>
            {outlineAvailable && remoteOutline && <button ref={outlineTrigger} type="button" className="button button-secondary"
              onClick={openPresentationOutline}>Plan de présentation</button>}
            <button type="button" className="button button-secondary" onClick={event => openPresentationHandOff(event.currentTarget)}>Passer la main</button>
          </>}
          <button type="button" className="button button-secondary" onClick={closePresentation}>{canDriveShared ? 'Arrêter la présentation commune' : 'Quitter la présentation'}</button>
        </div>}
        <BoardReactions reactions={reactions}/>
        {!privateRoundActive && !presenting && showCursors && !!cursorChatMessages.length && <CursorChatLayer messages={cursorChatMessages} view={viewCenter} jump={jumpToCursor} ref={cursorChatLayer}/>}
        {canChat && cursorChatDraft !== null && <CursorChatComposer value={cursorChatDraft} update={updateCursorChat} submit={submitCursorChat} close={closeCursorChatAndFocus} restoreFocus={focusBoardSurface}/>}
        {((contentReady && !canEdit) || extraTool || tool === 'rect' || canvasBounds?.bounds) && <div className="board-lens">
          <Icon name={extraTool?.icon ?? (tool === 'rect' ? 'rectangle' : 'boards')} size={13}/>
          {((contentReady && !canEdit) || extraTool || tool === 'rect') && <span>{tool === 'rect' ? shapeOptions[shape] : extraTool?.label ?? roles[board.role]}</span>}
          {canvasBounds?.bounds && <span>{canvasBounds.bounds.width} × {canvasBounds.bounds.height}</span>}
        </div>}
        {!presenting && panel !== 'properties' && selected?.linkUrl && <ObjectDestinationLink url={selected.linkUrl} className="board-object-destination"/>}
        {!canvasSketchScope && <div className="canvas-action-row" ref={canvasActions}>
          <IconButton icon="undo" label="Annuler (Ctrl+Z)" onClick={performUndo} disabled={!canEdit || historyBusy || !undoHistory.length}/>
          <IconButton icon="redo" label="Rétablir (Ctrl+Maj+Z)" onClick={performRedo} disabled={!canEdit || historyBusy || !redoHistory.length}/>
          <span className="action-divider"/>
          <button type="button" className={`atelier-button ${panel === 'workshop' ? 'is-active' : ''}`} onClick={() => togglePanel('workshop')} aria-pressed={panel === 'workshop'}><Icon name="people" size={15}/> Atelier{privateRoundActive && <><span className="workshop-activity" aria-hidden="true"/><span className="sr-only"> · Réflexion privée en cours</span></>}</button>
          {editorRole && (board.role === 'owner' || breakoutSession) && <button type="button" className="atelier-button"
            aria-haspopup="dialog" aria-label="Groupes d’atelier" onClick={event => openBreakoutFrames(event.currentTarget)}>
            <Icon name="boards" size={15}/> Groupes{breakoutSession && <span className="workshop-activity" aria-hidden="true"/>}
          </button>}
          {canComment && <IconButton icon="spark" label="Réagir" onClick={event => openReactions(event.currentTarget)} disabled={status !== 'live'}/>}
          {canChat && <IconButton icon="comment" label="Chat du curseur" active={cursorChatDraft !== null} onClick={cursorChatDraft === null ? openCursorChat : closeCursorChatAndFocus}/>}
          {presentationFrames.length > 0 && !sharedMode && !navigationFrame && <button type="button" id="present-board" ref={presentationButton} className="atelier-button" title="Présenter les cadres du tableau" onClick={startPresentation}><Icon name="play" size={15}/> Présenter</button>}
          {!sharedMode && sharedPresentation && dismissedPresentation === sharedPresentation.id && <button type="button" className="atelier-button" onClick={() => enterPresentation(sharedPresentation.id, sharedPresentation.canvas)}><Icon name="play" size={15}/> Rejoindre la présentation</button>}
        </div>}
        {!contentReady && <div className="canvas-empty"><p role="status">Chargement des objets du tableau…</p></div>}
        {contentReady && objects.length === 0 && <div className="canvas-empty"><span className="canvas-empty-icon"><Icon name="note" size={28}/></span><h2>{canEdit ? 'Un tableau à remplir' : 'Le tableau est vide'}</h2>{canEdit && <p>En mode Sélection, double-cliquez pour ajouter une note.</p>}</div>}
        <div className="canvas-bottom" ref={canvasControls}>
          <div className="shortcut-control"><IconButton icon="keyboard" label="Raccourcis clavier" onClick={() => setDialog('shortcuts')}/></div>
          <div className="tool-dock" role="toolbar" aria-label="Outils de tableau" onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
            const index = buttons.findIndex(button => button === event.target);
            if (index < 0 || !buttons.length) return;
            event.preventDefault();
            buttons[(index + (event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length].focus();
          }}>
            {tools.filter(item => workshopCanvasToolVisible(item.id, workshopDrawingAllowed, workshopShapesAllowed)).map((item, index) => <span className={index === 2 ? 'dock-separator' : 'dock-item'} key={item.id}><IconButton icon={item.icon} label={`${item.label} (${item.shortcut})`} onClick={() => {
              if (item.id === 'rect') setShape('rounded-rectangle');
              setTool(item.id);
            }} active={!temporaryLaser && tool === item.id} disabled={!canEdit && item.id !== 'select' && item.id !== 'hand'}/>
              {item.id === 'rect' && canEdit && <IconButton icon="chevron" label="Choisir une forme" className="shape-picker-button" onClick={() => setDialog('shapes')}/>}
              {item.id === 'pen' && canEdit && <IconButton icon="chevron" label="Choisir un outil de dessin" className="shape-picker-button" onClick={() => setDialog('brushes')}/>}
              {item.id === 'sticky' && canEdit && !presenting && <button ref={stickyBatchTrigger} type="button" className="icon-button shape-picker-button"
                aria-label="Ajouter des notes en série" title="Ajouter des notes en série" aria-haspopup="dialog" onClick={() => setDialog('sticky-batch')}>
                <Icon name="chevron"/>
              </button>}
            </span>)}
            {canEdit && !workshopDrawingAllowed && <span className="dock-item"><IconButton icon="eraser" label="Gomme (E)"
              active={!temporaryLaser && tool === 'eraser'} onClick={() => setTool('eraser')}/></span>}
            {canEdit && !presenting && <span className="dock-item">
              <button type="button" className={`icon-button dock-add${addMenuAnchor ? ' is-active' : ''}`}
                title="Ajouter" aria-label="Ajouter" aria-haspopup="menu" aria-expanded={Boolean(addMenuEnabled && addMenuAnchor)}
                disabled={!addMenuEnabled} onClick={event => {
                  const anchor = event.currentTarget;
                  setMenu(false);
                  setBoardContext(null);
                  setAddMenuAnchor(current => current ? null : anchor);
                }}><Icon name="plus"/><span>Ajouter</span></button>
              {addMenuAnchor && addMenuEnabled && <BoardContextMenu label="Ajouter" anchor={addMenuAnchor}
                close={closeAddMenu} actions={[
                  ...dockAddTools.map(item => ({ label: item.label, icon: <Icon name={item.icon} size={16}/>, run: () => {
                    setTool(item.id);
                    focusBoardSurface();
                  } })),
                  ...(pictogramsAvailable ? [{ label: 'Pictogrammes', icon: <Shapes aria-hidden="true" size={16}/>, run: openPictograms }] : []),
                  ...(gridAreaAvailable && !gridAreaBusy ? [{ label: 'Zone en grille', icon: <Icon name="boards" size={16}/>,
                    run: () => createGridArea() }] : []),
                  ...(workshopShapesAllowed ? [{ label: 'Composants de maquette', icon: <Icon name="frame" size={16}/>, run: () => openWireframe(addMenuAnchor) }] : []),
                ]}/>}
            </span>}
            <span className="dock-separator"><IconButton icon="comment" label="Ouvrir les commentaires" active={panel === 'comments'} onClick={() => togglePanel('comments')}/></span>
            <span className="dock-item"><IconButton icon="search" label="Palette de commandes (Ctrl+K)" onClick={() => setDialog('commands')}/></span>
          </div>
          <div className="zoom-control">
            {canvasBounds?.bounds && !presenting && !sharedCanvas && !navigationFrame && <IconButton icon="frame"
              label={showOutsideCanvas ? 'Revenir aux limites du canevas' : 'Voir hors limites'} active={showOutsideCanvas} onClick={() => {
                setRevealOutsideCanvas(!showOutsideCanvas);
                command('fit');
              }}/>}
            <IconButton icon="map" label="Vue d’ensemble" active={showMinimap} onClick={() => setShowMinimap(value => !value)}/>
            {canEdit && !presenting && <IconButton icon="ruler" label="Afficher les dimensions des formes" active={showShapeDimensions}
              onClick={() => setShowShapeDimensions(value => !value)}/>}
            <span className="zoom-divider"/>
            <IconButton icon="minus" label="Réduire le zoom" onClick={() => command('out')}/>
            <button type="button" className="zoom-percent" aria-label={`${zoomLabel} — Réinitialiser le zoom`} title="Réinitialiser le zoom" onClick={() => command('reset')}>{zoomLabel}</button>
            <IconButton icon="plus" label="Augmenter le zoom" onClick={() => command('in')}/>
            <span className="zoom-divider"/>
            <IconButton icon="expand" label="Ajuster au contenu (0)" onClick={() => command('fit')}/>
            {canvasOnlyAvailable && <button ref={canvasOnlyTrigger} type="button" className="icon-button"
              aria-label="Masquer les commandes" title="Masquer les commandes" onClick={() => {
                setMenu(false);
                setAddMenuAnchor(null);
                setBoardContext(null);
                setCanvasOnly(true);
                focusBoardSurface();
              }}><Icon name="panel" size={18}/></button>}
          </div>
        </div>
        {presenting && (!sharedMode || activeShared) && <Presentation frames={visibleSlides} onFocus={focusPresentationFrame} onExit={closePresentation}
          shared={activeShared ? { frameId: activeShared.frameId, index: activeShared.index, count: activeShared.count, hostName: activeShared.host.name, veiled: projectionVeiled,
            select: canDriveShared ? frameId => {
              if (activeShared.frameId !== frameId) sendSharedPresentation({ type: 'shared-presentation-frame', id: activeShared.id, step: activeShared.step, frameId });
            } : undefined } : undefined}
          onReact={canComment && status === 'live' ? openReactions : undefined} renderNotes={!activeShared || canDriveShared ? renderPresenterNotes : undefined}
          onHandOff={canDriveShared ? openPresentationHandOff : undefined} onCanvas={canDriveShared ? () => switchPresentationMode('canvas') : undefined}
          onVeil={canDriveShared && activeShared?.veilSupported === true ? setSharedProjectionVeil : undefined}
          comments={presentationComments}
          quiz={activeShared && presentationCommentFrame?.type === 'frame' && presentationCommentFrame.frameParentId == null
            ? { boardId: initialBoard.id, accountId: user.id, presentationId: activeShared.id, frameId: presentationCommentFrame.id,
              step: activeShared.step, moderator: canEdit, audienceRankingEnabled,
              canPublishAudienceRanking: board.role === 'owner' && canDriveShared,
              audienceOrganization: Boolean(board.organizationId) } : undefined}
          laserActive={temporaryLaser || tool === 'laser'} onLaser={canLaser ? () => setTool(current => current === 'laser' ? 'select' : 'laser') : undefined}/>}
      </div>
      {showBoardPanel && panel && <aside className="side-panel" aria-label={panelTitles[panel]}>
        <div className="panel-header"><div><Icon name={panelIcons[panel]} size={16}/><h2 ref={panelHeadingRef} tabIndex={panelHeadingRef ? -1 : undefined}>{panelTitles[panel]}</h2></div><IconButton icon="close" label="Fermer le volet" onClick={() => {
          setPanel(null);
          if (panel === 'discussion') roomChatTrigger.current?.focus({ preventScroll: true });
          else focusBoardSurface();
        }}/></div>
        <div className="panel-tabs" role="group" aria-label="Vues du tableau"><IconButton icon="layers" label="Plan du tableau" active={panel === 'outline'} onClick={() => setPanel('outline')}/><IconButton icon="settings" label="Propriétés" active={panel === 'properties'} onClick={() => setPanel('properties')}/><IconButton icon="comment" label="Commentaires" active={panel === 'comments'} onClick={() => setPanel('comments')}/><IconButton icon="discussion" label="Discussion" active={panel === 'discussion'} onClick={() => setPanel('discussion')}/><IconButton icon="history" label="Historique" active={panel === 'history'} onClick={() => setPanel('history')}/><IconButton icon="people" label="Animation d’atelier" active={panel === 'workshop'} onClick={() => setPanel('workshop')}/></div>
        {panel === 'outline' && <div className="panel-body outline-panel">
          <label className="panel-search"><Icon name="search" size={15}/><input ref={outlineSearchInput} type="search" aria-label="Rechercher un objet" placeholder="Rechercher un objet" maxLength={160} value={outlineSearch} onChange={event => { setOutlineSearch(event.target.value); setOutlinePage(1); }} onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (outlineResultNavigation && !event.ctrlKey && !event.metaKey && !event.altKey
              && (event.key === 'Enter' || (!event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')))) {
              event.preventDefault();
              stepOutlineResult(event.key === 'ArrowUp' || event.shiftKey ? -1 : 1);
              return;
            }
            if (event.key !== 'Enter' || outlineObjects.length !== 1) return;
            event.preventDefault();
            const { id } = outlineObjects[0];
            if (replacing || !compactBoard) selectAndCenter(id, replacing ? 'outline' : 'properties');
            else revealOutlineResult(id);
          }}/></label>
          <div className="outline-search-actions" role="group" aria-label="Outils du plan">
            <button type="button" className="button button-secondary" aria-pressed={outlineFilters}
              onClick={() => showOutlineFilters(current => !current)}>
              <ListFilter aria-hidden="true" size={15}/> Filtres
            </button>
            {canEdit && <button type="button" className="button button-secondary" aria-pressed={replacing}
              aria-label="Remplacer du texte" title="Remplacer du texte" onClick={() => {
                showReplace(current => !current);
                setOutlinePage(1);
              }}>
              <Replace aria-hidden="true" size={15}/> Remplacer
            </button>}
            {contentReady && <button type="button" className="button button-secondary" aria-label="Vérifier l’accessibilité"
              title="Vérifier l’accessibilité" aria-haspopup="dialog" onClick={event => {
                accessibilityOrigin.current = event.currentTarget;
                setDialog('accessibility');
              }}>
              <Accessibility aria-hidden="true" size={17}/>
            </button>}
          </div>
          {outlineFilters && <fieldset className="outline-search-options">
            <legend className="sr-only">Filtres de recherche</legend>
            <label>Type d’objet<select value={outlineType} onChange={event => {
              const next = event.currentTarget.value as TextSearchType;
              setOutlineType(next);
              if (next !== 'sticky' && next !== 'all') { setOutlineColor(''); setOutlineEditor(''); }
              setOutlinePage(1);
            }}>
              <option value="all">Tous les objets</option>
              {searchableObjectTypes.map(type => <option key={type} value={type}>{objectLabels[type]}</option>)}
            </select></label>
            <label className="checkbox-field"><input type="checkbox" checked={outlineCase} onChange={event => { setOutlineCase(event.currentTarget.checked); setOutlinePage(1); }}/>Respecter la casse</label>
            <label className="checkbox-field"><input type="checkbox" checked={outlineWholeWord} onChange={event => { setOutlineWholeWord(event.currentTarget.checked); setOutlinePage(1); }}/>Mot entier</label>
            <label className="outline-tag-filter">Étiquette exacte<input value={outlineTag} maxLength={stickyTagLength} onChange={event => { setOutlineTag(event.currentTarget.value); setOutlinePage(1); }}/></label>
            {canFilterNoteColor && <label className="outline-color-filter">Couleur du post-it<select value={outlineColor}
              onChange={event => { setOutlineColor(event.currentTarget.value); setOutlinePage(1); }}>
              <option value="">Toutes les couleurs</option>
              {[...outlineColors].sort(([first], [second]) => first.localeCompare(second)).map(([value, count]) =>
                <option key={value} value={value}>{swatches.find(swatch => swatch.value === value)?.label
                  ?? (value === '#fff1a5' ? 'Jaune' : value)} · {count}</option>)}
            </select></label>}
            {noteEditorScope && (noteEditorSnapshot || outlineEditor) && <label className="outline-color-filter">
              Dernier éditeur<select value={outlineEditor} onChange={event => { setOutlineEditor(event.currentTarget.value); setOutlinePage(1); }}>
                <option value="">Tous les éditeurs</option>
                {outlineEditor && !outlineEditors.has(outlineEditor) && <option value={outlineEditor}>Attribution indisponible</option>}
                {[...outlineEditors].sort(([, a], [, b]) => a.name.localeCompare(b.name, 'fr')).map(([key, { name, count }]) =>
                  <option key={key} value={key}>{name} · {count}</option>)}
              </select>
            </label>}
          </fieldset>}
          {replacing && <div className="outline-search-options outline-replace">
            <label>Remplacer par<input value={replacement} maxLength={8192} onChange={event => setReplacement(event.currentTarget.value)}/></label>
            <div className="outline-search-actions">
              <button type="button" className="button button-secondary" disabled={!replaceable.length || syncingBatch} onClick={() => replaceMatchingText(false)}>Remplacer une fois</button>
              <button type="button" className="button button-primary" disabled={!replaceable.length || syncingBatch} onClick={() => replaceMatchingText(true)}>Tout remplacer</button>
            </div>
            {searchPattern && replaceable.length < outlineObjects.length && <small>{outlineObjects.length - replaceable.length} résultat(s) en lecture seule.</small>}
          </div>}
          {outlineResultNavigation ? <nav className="outline-pages outline-result-steps" aria-label="Résultats de recherche">
            <IconButton icon="chevron" label="Résultat précédent" className="outline-prev" onClick={() => stepOutlineResult(-1)}/>
            <span aria-live="polite">{outlineResultIndex < 0 ? `${outlineObjects.length} résultats` : `Résultat ${outlineResultIndex + 1} sur ${outlineObjects.length}`}</span>
            <IconButton icon="chevron" label="Résultat suivant" onClick={() => stepOutlineResult(1)}/>
          </nav> : contentReady && <div className="outline-count">{outlineObjects.length} {outlineObjects.length === 1 ? 'élément' : 'éléments'}</div>}
          {outlineResultSelection.length > 0 && <button type="button" className="button button-secondary"
            onClick={event => selectOutlineResults(event.currentTarget)}>Sélectionner les résultats</button>}
          {contentReady && outlineObjects.length === 0 && <p className="panel-empty">{objects.length ? 'Aucun objet correspondant.' : 'Les objets apparaîtront ici.'}</p>}
          {outlinePageCount > 1 && <nav className="outline-pages" aria-label="Pages des objets">
            <IconButton icon="chevron" label="Page précédente" className="outline-prev" disabled={currentOutlinePage === 1} onClick={() => setOutlinePage(currentOutlinePage - 1)}/>
            <span aria-live="polite">Page {currentOutlinePage} / {outlinePageCount}</span>
            <IconButton icon="chevron" label="Page suivante" disabled={currentOutlinePage === outlinePageCount} onClick={() => setOutlinePage(currentOutlinePage + 1)}/>
          </nav>}
          <ul className="outline-list">{outlineObjects.slice((currentOutlinePage - 1) * outlinePageSize, currentOutlinePage * outlinePageSize).map(object =>
             <OutlineRow key={object.id} object={resolveCardMirror(object, cardLookup)} selected={outlineSelection.has(object.id)} select={replacing ? id => selectAndCenter(id, 'outline') : selectAndCenter} reveal={revealOutlineResult} play={openVideo}
               editorLabel={noteEditorLabels?.get(object.id)} unavailableCopy={linkedCopyIds.has(object.id) && !syncedCopies.has(object.id)}/>)}</ul>
        </div>}
        {panel === 'properties' && <ObjectProperties object={selected && resolveCardMirror(selected, cardLookup)} members={members} selectionCount={selectedIds.length} canEdit={canEdit} color={color} update={updateObject} setColor={setColor} remove={removeSelected} duplicate={duplicateSelection}
          stickyFontSize={stickyFontSize} hasRichTextFormat={Boolean(selected && scene.richTextFormats?.has(selected.id))}
          onRichTextEdit={canFormatObjectText(selected) ? () => setRichTextEditRequest({ id: selected.id }) : undefined}
          canReplicateContent={canReplicateContent} mindMapFold={mindMapFold}
          connectedShapeActions={canShowConnectorStep ? <fieldset className="arrangement-controls">
            <legend>Modifier la liaison</legend>
            <button type="button" className="button button-secondary" aria-disabled={connectorStepBusy || Boolean(connectorStepUnavailable)}
              aria-describedby={connectorStepUnavailable ? connectorStepHint : undefined} onClick={() => void insertConnectorStep()}>
              {retryConnectorStep ? 'Confirmer l’insertion' : 'Insérer une étape'}
            </button>
            {connectorStepUnavailable && <p id={connectorStepHint} className="field-hint">{connectorStepUnavailable}</p>}
          </fieldset> : canExtendShape && selected ? <fieldset className="arrangement-controls">
            <legend>Ajouter une forme connectée</legend>
            <div className="arrangement-buttons">
              {connectedShapeDirections.map(([direction, label]) => <button key={direction} type="button" className="button button-secondary"
                aria-disabled={extendingShape} onClick={() => extendShape(selected.id, direction)}>{label}</button>)}
            </div>
          </fieldset> : null}
          lockControl={dialog === 'facilitator-lock' ? <p role="status">Confirmation du verrou en cours.</p>
            : facilitatorTransport && selected ? <FacilitatorLock key={selected.id + ':' + facilitatorScope}
            locked={Boolean(selected.locked)} transport={facilitatorTransport} onOrdinaryLock={locked => updateObject({ locked })}/>
            : editorLockObject ? <EditorOrdinaryUnlock key={editorLockObject.id} transport={editorUnlockTransport}
              pending={sync.pendingByObject.has(editorLockObject.id)} unlock={completion => {
                const objectId = editorLockObject.id;
                if (!editorUnlockTransport?.current() || sync.pendingByObject.has(objectId)) return false;
                return enqueueOperations([newOperation({ kind: 'update', objectId, patch: { locked: false } })], true, undefined, completion);
              }}/> : undefined}
          confirmedTable={selected?.type === 'table' ? sync.objects.get(selected.id) : undefined}
          columnFields={selectedFields?.objectId === selectedTableId ? selectedFields?.state : undefined}
          richCells={selected?.type === 'table' && !selectedSyncedCopy && sync.richTextCells ? {
            formats: scene.tableTextFormats?.get(selected.id) ?? null,
            lists: sync.richTextCellLists,
            links: sync.richTextCellLinks,
            ...(sync.richTextCellLinks && { authorizeLink: (cell, range) => authorizeCellLink(selected.id, cell, range) }),
            observedRevision: Math.max(scene.observedRevision ?? initialSnapshot.revision,
              tableFieldWatch.current?.objectId === selected.id ? tableFieldWatch.current.revision : 0),
            ...(richTextScope && canEdit && { scope: richTextScope, onDraftChange: onRichCellDraftChange,
              save: (command, signal) => saveRichCell(selected.id, richTextScope, command, signal) }),
          } : undefined}
          gridExpansion={gridExpansion}
          rowFormulas={status === 'live' && sync.tableRowFormulas}
          rowRelations={status === 'live' && sync.tableRowRelations}
          tableScope={sync.draftScope ?? null}
          tableResizeAnchor={tableResizeAnchor}
          tableViewContext={{ accountId: user.id, boardId: board.id, protectAccess: protectTableViewAccess,
            localKeyMode: board.organizationId ? 'board' : 'account',
            shared: sharedTableViewAccess }}
          saveTable={updateTableFormat}
          frameDiagramAction={selected?.type === 'frame' && diagramConnection() && sync.objects.get(selected.id)?.type === 'frame'
            && <button type="button" ref={diagramEntry} className="button button-secondary" onClick={() => openDiagram(selected.id)}>
              <Icon name="frame" size={15}/> Ouvrir le diagramme
            </button>}
          frameExportActions={(exportableFrame || exportableFrames.length > 0) && <div className="property-actions">
            {exportableFrame && <>
              <button type="button" className="button button-secondary" onClick={() => void exportFrameImage(exportableFrame)}><Icon name="download" size={15}/> Exporter le cadre en JPEG</button>
              <button type="button" className="button button-secondary" onClick={() => void exportFrameImage(exportableFrame, 'svg')}><Icon name="download" size={15}/> Exporter le cadre en SVG</button>
            </>}
            {exportableFrames.length > 0 && <button type="button" className="button button-secondary" disabled={exportingPdf || exportingPptx}
              onClick={() => void exportSelectedFrames(exportableFrames)}><Icon name="download" size={15}/> Exporter les cadres sélectionnés en PDF</button>}
          </div>}
          styleActions={(canCopySelectionStyle || canApplySelectionStyle) && <div className="property-actions">
            {canCopySelectionStyle && <button type="button" className="button button-secondary" onClick={copySelectionStyle}><Icon name="copy" size={15}/> Copier le style</button>}
            {canApplySelectionStyle && <button type="button" className="button button-secondary" onClick={applySelectionStyle}><Icon name="edit" size={15}/> Appliquer le style</button>}
          </div>}
          imageAlternative={selected?.type === 'image' ? <ImageAltEditor key={selected.id} value={selected.imageAlt ?? null} canEdit={canEdit && !selected.locked}
            save={(imageAlt, expectedImageAlt, completion) => enqueueOperations([
              newOperation({ kind: 'update', objectId: selected.id, patch: { imageAlt }, expectedImageAlt }),
            ], true, undefined, completion)}/> : null}
          syncedCopy={selectedSyncedCopy && selected ? syncedCopies.get(selected.id)?.type ?? 'unavailable' : undefined}
          openSyncedSource={selected && syncedCopySources?.has(selected.id) ? () => {
            const source = getSyncedCopySource(selected.id);
            if (source) openBoard(source.boardId, undefined, source.objectId);
          } : undefined}
          syncedTableView={selected && selectedSyncedCopy && linkedProjectionDeadline !== undefined && linkedProjectionWallDeadline !== undefined
            && syncedCopies.get(selected.id)?.type === 'table'
            ? <SyncedTableReader key={selected.id} boardId={board.id} accountId={user.id} objectId={selected.id}
              projectionDeadline={linkedProjectionDeadline} projectionWallDeadline={linkedProjectionWallDeadline}
              canAdjustHere={canEdit && canReplicateContent} request={request} refreshProjection={refreshSyncedCopies}
              draftScope={canEdit && canReplicateContent && status === 'live' && !presenting && sync.writeAllowed && !selected.locked
                ? sync.draftScope : undefined}/>
            : undefined}
          linkedCopyActions={canListSyncedCopies && selected ? <>
            {canCopyForSync && <button type="button" className="button button-secondary" onClick={event => void copyForSync(event.currentTarget)}>
              <Icon name="copy" size={15}/> Copier pour synchroniser</button>}
            <button type="button" className="button button-secondary" onClick={event => {
              syncedActionOrigin.current = event.currentTarget;
              syncedActionAnchor.current = { objectId: selected.id };
              setSyncedNavigation({ objectId: selected.id, role: board.role });
              setDialog('synced-navigation');
            }}><Icon name="link" size={15}/> Voir les copies liées</button>
          </> : undefined}
          cardActions={isCard(selected) ? { canEditContent: !isCardMirror(selected) || !!selectedSource && !selectedSource.locked,
            addMirror: () => placeCardMirror(selected), openSource: selectedSource ? () => selectAndCenter(selectedSource.id) : undefined } : undefined}
          gridManagedNote={Boolean(selectedGridParent)}
          frameParent={selectedGridParent ? <fieldset className="arrangement-controls">
            <legend>Zone en grille</legend><p className="field-hint">{selectedGridParent.text}</p>
            {gridAreaAvailable && selected && !selected.locked && !selectedGridParent.locked && <div className="arrangement-buttons">
              <button type="button" className="button button-secondary" disabled={gridAreaBusy || selectedGridParent.gridArea.noteIds[0] === selected.id}
                onClick={() => moveGridNote(-1)}>Monter dans la zone</button>
              <button type="button" className="button button-secondary" disabled={gridAreaBusy || selectedGridParent.gridArea.noteIds.at(-1) === selected.id}
                onClick={() => moveGridNote(1)}>Descendre dans la zone</button>
              <button type="button" className="button button-secondary" disabled={gridAreaBusy}
                onClick={() => moveGridNote('outside')}>Retirer de la zone</button>
            </div>}
          </fieldset> : selected && selected.rotationActive !== true && !isGridArea(selected) && presentationFrames.some(frame => !isGridArea(frame))
            ? <FrameParentControl key={selected.id} object={selected} objects={objects} frames={presentationFrames}
              editable={canEdit && !selected.locked} update={frameParentId => updateObject({ frameParentId })}/> : null}
          prototypeTarget={selected && selected.rotationActive !== true && !selectedSyncedCopy && !selected.prototypeControl && canBePrototypeHotspot(selected)
            && (presentationFrames.length > 0 || selected.prototypeTargetId || selected.prototypeBranch) ? <PrototypeLinkControl
            key={JSON.stringify([selected.id, board.role, sync.draftScope])} object={selected} confirmed={sync.objects.get(selected.id)}
            readSource={() => {
              const object = sync.objects.get(selected.id);
              return object && { object, revision: sync.revision };
            }} frames={presentationFrames} objects={canvasObjects} frameLabel={frameChoiceLabel}
            editable={canEdit && !selected.locked} canSaveBranch={Boolean(prototypeEditingConnection())}
            canUseCompoundBranch={sync.prototypeBranchAnd}
            updateDirect={prototypeTargetId => updateObject({ prototypeTargetId })} updateBranch={updatePrototypeBranch}
            startCanvasLink={canLinkPrototypeOnCanvas ? startPrototypeLink : undefined}
            cancelCanvasLink={prototypeLink ? () => finishPrototypeLink(prototypeLink) : undefined}/> : null}
          arrangement={arrangementSelection.length ? <>
            <ArrangementControls selection={arrangementSelection} pending={arrangementPending}
              stepping={!!pendingStep && pendingStep.guard.objectId === selected?.id}
              forward={steps.forward} backward={steps.backward} step={executeLayerStep}
              packingIssue={packingLayout?.ok === false ? packingLayout.error.message : undefined} run={executeArrangement}/>
            {canClusterNotes && <button type="button" className="button button-secondary" aria-haspopup="dialog"
              onClick={event => openNoteCluster(event.currentTarget)}><Icon name="frame" size={15}/> Regrouper dans un cadre</button>}
            {canSummarizeNotes && <button type="button" className="button button-secondary" aria-haspopup="dialog"
              onClick={event => openNoteSummary(event.currentTarget)}><Icon name="note" size={15}/> Synthétiser la sélection</button>}
            {canCreateTableFromNotes && <button type="button" className="button button-secondary" onClick={createTableFromNotes}>
              <Icon name="boards" size={15}/> Créer une grille à partir des notes</button>}
            {canCreateGridFromSelection && <button type="button" className="button button-secondary" onClick={() => createGridArea(gridSourceIds)}>
              <Icon name="boards" size={15}/> Créer une zone en grille avec la sélection</button>}
          </> : null} stickyTags={selected?.type === 'sticky' ? <StickyTags key={`tags:${selected.id}`} tags={selected.tags ?? []} canEdit={canEdit && !selected.locked} available={boardTags}
          update={(tags, expectedTags, accept) => changeStickyTags(selected.id, tags, expectedTags, { accept })}/> : null} onPresenterNote={(frame, trigger) => {
          presenterNotesTrigger.current = trigger;
          setNoteFrameId(frame.id);
          setDialog('presenter-notes');
        }} onStageFrame={board.role === 'owner' ? (frame, trigger) => {
          stageOrigin.current = trigger;
          setStageFrameId(frame.id);
          setDialog('frame-stage');
        } : undefined} onEditCard={object => openCardTable(object.id)} onOpenFormat={openTextFormat} onOpenVideo={openVideo} onChartGrid={openChartGrid} onMindMapBranch={workshopShapesAllowed ? addMindMapBranch : undefined} onReplaceImage={workshopImagesAllowed ? chooseLocalImage : undefined} onLink={object => {
          setObjectLinkId(object.id);
          setDialog('object-link');
        }}/>}
        {panel === 'comments' && <CommentsPanel boardId={board.id} userId={user.id} comments={comments} hiddenObjectIds={mindMapView.hidden} members={members} followRevision={commentFollowsRevision} linkedComment={linkedComment} selectedId={selected?.id} showSelection={!!selected && commentsOnlySelection} setShowSelection={setCommentsOnlySelection} canComment={canComment} canResolveAny={editorRole} onComment={comment => setComments(existing => mergeComment(existing, comment))}
          composeRequest={commentComposeRequest ?? undefined} onComposeFocused={clearCommentComposeRequest}/>}
        {panel === 'discussion' && !loggingOut && (RoomChatPanel ? <RoomChatPanel boardId={board.id} userId={user.id} canPost={canComment} connected={status === 'live'}
          draft={roomChatDraft} refresh={roomChatRevision} privateWorkshop={privateRoundActive} request={request} onRead={readRoomChat}/>
          : roomChatLoadError ? <p className="panel-empty" role="alert">La discussion n’a pas pu être chargée. Rechargez le tableau pour réessayer.</p>
            : <p className="panel-empty" role="status">Chargement de la discussion…</p>)}
        {panel === 'history' && <HistoryPanel boardId={board.id} revision={revision} objects={objects} canRecover={canEdit && status === 'live'}
          openObject={id => selectAndCenter(id, 'history')} recoverObject={recoverHistoryObject}
          canManageVersions={board.role === 'owner'} versionListRevision={versionListRevision} onSaveVersion={() => setDialog('save-version')}
          onPreviewVersion={(version, trigger) => { setSelectedVersion(version); versionPreviewButton.current = trigger; setDialog('preview-version'); }}
          onRestoreVersion={version => { setSelectedVersion(version); setDialog('restore-version'); }}/>}
        {panel === 'workshop' && !loggingOut && (BoardWorkshop ? <BoardWorkshop key={`${board.id}/${user.id}`} boardId={board.id}
          role={board.role} accountId={user.id} privateRevision={privateWorkshopRevision}
          allowActivityAudience={allowActivityAudience && board.role === 'owner'} activityAudienceOrganization={Boolean(board.organizationId)}
          tools={workshopTools && { state: workshopTools, canSet: board.role === 'owner' && canEdit && status === 'live', save: changeWorkshopTools }}
          draftScope={canEdit && status === 'live' ? sync.draftScope : undefined} attemptCache={activityResultAttempts}
          getCenter={getViewCenter} onInserted={onSelection}/>
          : workshopLoadError ? <p className="panel-empty" role="alert">L’atelier n’a pas pu être chargé.</p>
            : <p className="panel-empty" role="status">Chargement de l’atelier…</p>)}
      </aside>}
      {!panel && <div className="show-panel"><IconButton icon="panel" label="Afficher le plan du tableau" onClick={() => openOutline('heading')}/></div>}
    </main>
    {boardCallOpen && boardCallStatus && (BoardCallPanel ? <BoardCallPanel status={boardCallStatus} canStart={editorRole} connected={status === 'live'}
      privateRoundActive={privateRoundActive}
      observe={observeBoardCall} send={sendBoardCall} cancelJoin={cancelBoardCallJoin}
      close={() => { dismissBoardCall(); boardCallTrigger.current?.focus(); }}/>
      : <section className="board-call-loading board-call-loading--call" aria-label="Appel du tableau">
        <p role={boardCallLoadError ? 'alert' : 'status'}>{boardCallLoadError ? 'L’appel n’a pas pu être chargé.' : 'Chargement de l’appel…'}</p>
        <button type="button" className="button button-secondary" onClick={dismissBoardCall}>Fermer</button>
      </section>)}
    {canRecord && recordingOpen && (BoardRecordingPanel ? <BoardRecordingPanel key={sync.draftScope} close={closeRecording}
      scope={sync.draftScope ? { boardId: board.id, accountId: user.id, draftScope: sync.draftScope } : undefined}/>
      : <section className="board-call-loading" aria-label="Enregistrer l’écran">
        <p role={recordingLoadError ? 'alert' : 'status'}>{recordingLoadError ? 'La capture n’a pas pu être chargée.' : 'Chargement de la capture…'}</p>
        <button type="button" className="button button-secondary" onClick={closeRecording}>Fermer</button>
      </section>)}
    <input type="file" ref={imageInput} accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden onChange={event => {
      const file = event.currentTarget.files?.[0];
      const replacement = replaceImage.current;
      event.currentTarget.value = '';
      replaceImage.current = null;
      if (file && canEdit) void addLocalImage(file, replacement);
    }}/>
    <input type="file" ref={csvInput} data-testid="board-csv-file" accept=".csv,text/csv" hidden onChange={event => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (file && canEdit) void addCsv(file);
    }}/>
    {shapeRotationTarget && <Dialog title={objectRotationLabel(shapeRotationTarget.shape)} icon="redo" initialFocus={shapeRotationInput}
      restoreFocus={shapeRotationTarget.trigger} onClose={closeShapeRotation}>
      <form className="stack-form" onSubmit={saveShapeRotation}>
        <label>Angle en degrés
          <input key={declaredCanvasBounds ? 'bounded' : 'free'} ref={shapeRotationInput} type="number"
            min={declaredCanvasBounds ? 0 : -180} max={declaredCanvasBounds ? 0 : 180} step="any" required
            defaultValue={declaredCanvasBounds ? 0 : shapeRotationDegrees(shapeRotationTarget.shape)} />
        </label>
        {declaredCanvasBounds && <p>Sur ce canevas de dimensions fixes, l’objet peut être remis à zéro degré.</p>}
        <div className="dialog-actions">
          <button type="button" className="button button-secondary" onClick={closeShapeRotation}>Annuler</button>
          <button className="button button-primary">Appliquer</button>
        </div>
      </form>
    </Dialog>}
    {dialog === 'excel-grid' && canEdit && <Dialog title="Importer un classeur Excel" icon="upload" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {ExcelGridImport ? <ExcelGridImport center={() => viewCenter.current} close={() => setDialog(null)} insert={object => createObjects([object])}/>
        : excelImportLoadError ? <p className="form-error" role="alert">L’import Excel n’a pas pu être chargé.</p>
          : <p className="field-hint" role="status">Chargement de l’import Excel…</p>}
    </Dialog>}
    {dialog === 'word-document' && canInsertWordDocument && <Dialog title="Importer un document Word" icon="document" wide
      restoreFocus={wordImportOrigin.current} dismissible={!wordImportSaving} onClose={() => setDialog(null)}>
      {WordDocumentImport ? <WordDocumentImport close={() => setDialog(null)} insert={insertWordDocument} setSaving={setWordImportSaving}/>
        : <p className="field-hint" role={wordImportLoadError ? 'alert' : 'status'}>{wordImportLoadError
          ? 'L’import Word n’a pas pu être chargé. Rechargez le tableau pour réessayer.' : 'Chargement de l’import Word…'}</p>}
    </Dialog>}
    {noteClusterConflict ? <div className="toast">
      <span role="status">{noteClusterConflict.message}</span>
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={() => setNoteClusterConflict(undefined)}>Fermer</button>
        <button type="button" className="button button-secondary" onClick={skipNoteClusterHistory}>Ignorer cette action</button>
      </div>
    </div> : pendingConnectorStep && !connectorStepBusy ? <div className="toast">
      <span role="status">{notice || 'Une commande de connecteur attend sa confirmation.'}</span>
      <button type="button" className="button button-secondary"
        aria-disabled={status !== 'live' || privateRoundActive || !canReplicateContent}
        onClick={() => void writeConnectorStep(pendingConnectorStep)}>Confirmer la commande</button>
    </div> : confirmConversion || confirmCopy ? <div className="toast">
      <span role="status">{notice || 'La confirmation du serveur n’a pas été reçue.'}</span>{' '}
      {confirmConversion && <button type="button" className="button button-secondary"
        disabled={!canEdit || status !== 'live' || presenting || Boolean(navigationFrame || shapeCopyFlight.current)}
        onClick={() => {
          if (conversionAttempt.current !== confirmConversion) return;
          setNotice('');
          const { id, type } = confirmConversion.input.currentObject;
          void convertSelectedObject(id, type, confirmConversion.options);
        }}>Confirmer la conversion</button>}{' '}
      {confirmCopy && <button type="button" className="button button-secondary" disabled={Boolean(conversionFlight.current)}
        onClick={() => {
          if (shapeCopyAttempt.current === confirmCopy && selectionReplicationAccess()) void sendWorkshopCopy(confirmCopy);
        }}>{'items' in confirmCopy.input && confirmCopy.input.paste ? 'Confirmer le collage' : 'Confirmer la duplication'}</button>}
    </div> : (notice || exportingPptx || linkedFormatsOmitted) && <div className="toast" role="status">{notice || (exportingPptx
      ? 'Préparation de la présentation PowerPoint…' : 'Certaines copies liées s’affichent sans toute leur mise en forme.')}</div>}
    {dialog === 'share' && <ShareDialog board={board} accountId={user.id} members={memberList} memberReadFailed={memberReadFailed} canShare={board.role === 'owner'} allowVisitorLinks={allowVisitorLinks}
      allowVisitorContribution={allowVisitorContribution} visitorAccessRevision={visitorAccessRevision} directGrants={initialSnapshot.directGrants ?? true} accessRequestRevision={accessRequestRevision} close={() => setDialog(null)} onMembers={setMembers} onBoard={next => {
      updateReplicationAccess({ role: next.role, restricted: Boolean(next.classification?.restrictReplication) });
      setBoard(next);
    }} notify={setNotice}/>}
    {dialog === 'attachments' && !loggingOut && <Dialog title="Fichiers du tableau" icon="document" wide restoreFocus={attachmentOrigin.current}
      dismissible={!publishingPdfPages} onClose={() => setDialog(null)}>
      {BoardAttachments ? <BoardAttachments boardId={board.id} accountId={user.id} revision={attachmentsRevision}
        initialVideoId={attachmentTarget} initialPdfDrop={attachmentPdfDrop} canEdit={canEdit && status === 'live'}
        canRetrieveFiles={!renewingSession && canReadBoardFiles}
        connected={status === 'live'} draftScope={canEdit && status === 'live' ? sync.draftScope : undefined}
        getViewCenter={getViewCenter} pdfPageAttempts={pdfPageAttempts.current} onPublishingPdfPages={setPublishingPdfPages} onPlacedPdfPages={receipt => {
          setPublishingPdfPages(false);
          setDialog(null);
          setPlacedPdfFrame({ id: receipt.objectIds[0], revision: receipt.lastRevision });
          const count = receipt.objectIds.length / 2;
          setNotice(count === 1 ? 'Page placée sur le tableau.' : `${count} pages placées sur le tableau.`);
        }}
        onPlaceVideo={(attachmentId, name) => {
          const center = getViewCenter();
          const object: BoardObject = { id: crypto.randomUUID(), type: 'video', attachmentId, text: name, x: center.x - 144, y: center.y - 86, w: 288, h: 172 };
          if (enqueue(newOperation({ kind: 'create', object }))) {
            onSelection([object.id]);
            setDialog(null);
          }
        }}/>
        : <p className="muted" role={attachmentsLoadError ? 'alert' : 'status'}>{attachmentsLoadError ? 'Les fichiers n’ont pas pu être chargés.' : 'Chargement des fichiers…'}</p>}
    </Dialog>}
    {dialog === 'prototype' && !loggingOut && <Dialog title="Prototype du tableau" icon="play" wide restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {contentReady && PrototypePlayer ? <PrototypePlayer key={`${prototypeStart ?? ''}:${prototypeOpening}:${prototypeScene.epoch}`}
        objects={objects} initialFrameId={prototypeStart} incarnations={prototypeScene.incarnations}
        renderPage={canvasModule.renderBoardPage} sameRaster={canvasModule.sameBoardPageRaster}
        close={() => setDialog(null)} copyPending={prototypeCopyPending} onShare={async frameId => {
          if (prototypeCopyInFlight.current) return false;
          prototypeCopyInFlight.current = true;
          setPrototypeCopyPending(true);
          try {
            const url = boardLink(board.id);
            url.hash = new URLSearchParams({ prototype: frameId }).toString();
            await navigator.clipboard.writeText(url.href);
            return true;
          } finally {
            prototypeCopyInFlight.current = false;
            setPrototypeCopyPending(false);
          }
        }}/>
        : <p className="muted" role={prototypeLoadError ? 'alert' : 'status'}>{prototypeLoadError ? 'Le prototype n’a pas pu être chargé.' : 'Chargement du prototype…'}</p>}
    </Dialog>}
    {dialog === 'people' && <ParticipantsDialog peers={peers} following={following?.userId} canGather={canEdit && status === 'live'} close={() => setDialog(null)} gather={requestFocus} follow={participant => { setDialog(null); changeFollowing(participant); }}/>}
    {dialog === 'breakouts' && editorRole && !accessLost && !loggingOut && <Dialog title="Groupes d’atelier" icon="boards" wide restoreFocus={breakoutOrigin.current} onClose={() => setDialog(null)}>
      {BreakoutFrames ? <BreakoutFrames session={breakoutSession} canManage={board.role === 'owner'} ready={canEdit && status === 'live'}
        blocked={privateRoundActive ? 'Terminez la réflexion privée pour ouvrir les groupes.'
          : sharedPresentation ? 'Terminez la présentation commune pour ouvrir les groupes.' : ''}
        error={breakoutError} frames={slideFrames} editors={breakoutEditors} copyFrames={createBreakoutCopies} send={sendBreakout} refocus={refocusBreakout}/>
        : breakoutLoadError ? <p className="form-error" role="alert">Les groupes d’atelier n’ont pas pu être chargés.</p>
          : <p className="field-hint" role="status">Ouverture des groupes d’atelier…</p>}
    </Dialog>}
    {dialog === 'reactions' && <Dialog title="Réagir" icon="spark" restoreFocus={reactionOrigin.current} onClose={() => setDialog(null)}><ReactionsPicker onSend={sendReaction} close={() => setDialog(null)}/>{reactionError && <p className="form-error" role="alert">{reactionError}</p>}</Dialog>}
    {dialog === 'inbox' && <InboxDialog inbox={inbox} close={() => setDialog(null)}/>}
    {dialog === 'rename' && <RenameDialog board={board} close={() => setDialog(null)} onBoard={setBoard}/>}
    {noteFrame && <Dialog title="Notes du présentateur" icon="note" restoreFocus={presenterNotesTrigger.current} onClose={() => setDialog(null)}>{renderPresenterNotes(noteFrame)}</Dialog>}
    {dialog === 'presentation-sequence' && <Dialog title="Ordre de présentation" icon="layers" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {sequenceError && <p className="form-error" role="alert">{sequenceError} <button type="button" className="text-button" onClick={() => setSequenceRefresh(value => value + 1)}>Réessayer</button></p>}
      {presentationSequence && PresentationSequenceEditor ? <PresentationSequenceEditor frames={presentationFrames} sequence={presentationSequence} canEdit={canEdit && status === 'live'} save={savePresentationSequence}/>
        : sequenceEditorLoadError ? <p className="form-error" role="alert">L’éditeur de présentation n’a pas pu être chargé.</p>
          : !sequenceError && <p className="muted" role="status">Chargement de l’ordre de présentation…</p>}
    </Dialog>}
    {dialog === 'presentation-outline' && outlineAvailable && <Dialog title="Plan de présentation" icon="layers"
      restoreFocus={remoteOutline ? outlineTrigger.current : boardOptionsButton.current} onClose={() => {
        if (outlineAction.current?.dialogBound) outlineAction.current.controller.abort();
        setDialog(null);
      }}>
      <PresentationOutline key={activeOutlineScope} rows={scopedOutline?.steps.flatMap(step => {
        const note = presentationOutlineSource(step.id);
        return note && note.type === (step.kind ?? 'sticky') ? [{ ...step, note }] : [];
      }) ?? []} loading={!scopedOutline && !outlineError} busy={outlineBusy} canEdit={canEditOutline} present={remoteOutline}
        orderStatus={outlineOrderStatus} onMove={canEditOutline && sync.presentationOutlineOrder ? movePresentationOutlineStep : undefined}
        instructionAccess={scopedOutline?.instructionsSupported ? { refresh: outlineRefresh, read: readOutlineInstruction,
          save: canEditOutline ? saveOutlineInstruction : undefined } : undefined}
        titleAccess={canEditOutline && scopedOutline?.titlesSupported ? { outlineVersion: scopedOutline.version,
          read: readOutlineTitle, save: saveOutlineTitle } : undefined}
        error={outlineError || undefined} onOpen={focusPresentationOutlineSource} onRemove={id => changePresentationOutline('remove', id)}
        onRetry={() => setOutlineRefresh(value => value + 1)}/>
    </Dialog>}
    {dialog === 'presentation-handoff' && activeShared && canDriveShared && <Dialog title="Passer la main" icon="people" restoreFocus={handoffOrigin.current} onClose={() => setDialog(null)}>
      <form className="presentation-handoff-form" onSubmit={event => {
        event.preventDefault();
        if (handoffTarget && sendSharedPresentation({ type: 'shared-presentation-handoff', id: activeShared.id, step: activeShared.step, targetUserId: handoffTarget })) {
          handoffCommand.current = { sessionId: activeShared.id, expecting: true };
          setNotice('Envoi de la proposition…');
          setDialog(null);
        }
      }}>
        <label>Éditeur en ligne <select required value={handoffTarget} onChange={event => setHandoffTarget(event.currentTarget.value)}>
          <option value="">Choisir un éditeur</option>
          {members.filter(member => member.userId !== user.id && (member.role === 'owner' || member.role === 'editor') && peers.some(peer => peer.userId === member.userId))
            .map(member => <option value={member.userId} key={member.userId}>{member.name} · {member.email}</option>)}
        </select></label>
        <div className="dialog-actions">
          {handoffPendingSession === activeShared.id && <button type="button" className="button button-secondary" onClick={() => {
            if (sendSharedPresentation({ type: 'shared-presentation-cancel', id: activeShared.id })) {
              handoffCommand.current = { sessionId: activeShared.id, expecting: false };
              setDialog(null);
            }
          }}>Retirer la proposition</button>}
          <button type="submit" className="button button-primary" disabled={!handoffTarget}>Proposer le pilotage</button>
        </div>
      </form>
    </Dialog>}
    {dialog === 'details' && <BoardDetailsDialog board={board} ownerName={members.find(member => member.userId === board.ownerId)?.name}
      canEdit={editorRole} trigger={boardOptionsButton.current} close={() => setDialog(null)} onSaved={next => {
        setBoard(current => current.updatedAt > next.updatedAt ? current : { ...current, name: next.name, description: next.description, status: next.status, updatedAt: next.updatedAt });
        setNotice('Informations du tableau enregistrées.');
      }}/>}
    {dialog === 'classification' && board.organizationId && !accessLost && !loggingOut && <Dialog title="Classification du tableau" icon="settings"
      restoreFocus={boardOptionsButton.current} dismissible={!classificationSaving} onClose={() => setDialog(null)}>
      {BoardClassificationDialog ? <BoardClassificationDialog load={loadBoardClassification} save={changeBoardClassification}
        scan={scanBoardDiscovery} loadScheduled={loadScheduledBoardDiscovery} scanScope={sync.draftScope} boardRevision={revision}
        revision={classificationRevision} editorRole={editorRole} canWrite={canEdit && status === 'live'}
        canLiftReplicationRestriction={board.role === 'owner'} onClose={() => setDialog(null)}/>
        : classificationLoadError ? <p className="form-error" role="alert">La classification n’a pas pu être chargée.</p>
          : <p className="field-hint" role="status">Chargement de la classification…</p>}
    </Dialog>}
    {dialog === 'space-move' && board.role === 'owner' && board.organizationId && !accessLost && !loggingOut &&
      <Dialog title="Déplacer vers un autre espace" icon="boards" restoreFocus={boardOptionsButton.current}
        dismissible={!movingBoardSpace} onClose={() => setDialog(null)}>
        {BoardSpaceMove ? <BoardSpaceMove boardId={board.id} accountId={user.id} draftScope={currentEditScope ?? null}
          connected={canEdit && status === 'live'} load={loadSpaceMove} preview={previewSpaceMove} move={moveBoardSpace} onMoving={setMovingBoardSpace}
          onClose={() => setDialog(null)} onMoved={({ board: moved }) => {
            if (moved.id !== board.id || !moved.spaceId) throw new Error('Le nouvel espace du tableau n’a pas pu être confirmé.');
            setBoard(current => ({ ...current, spaceId: moved.spaceId }));
            setDialog(null);
            setNotice('Tableau déplacé.');
          }}/>
          : spaceMoveLoadError ? <p className="form-error" role="alert">Le déplacement du tableau est indisponible.</p>
            : <p className="field-hint" role="status">Chargement des espaces…</p>}
      </Dialog>}
    {dialog === 'cover' && board.role === 'owner' && !accessLost && !loggingOut && <Dialog title="Couverture du tableau" icon="rectangle" wide
      restoreFocus={boardOptionsButton.current} dismissible={!coverPublishing} onClose={closeCover}>
      {CoverDialog ? <CoverDialog sourceUrl={boardCoverUrl(board)} coverTag={board.coverTag ?? null} draft={coverDraft} setDraft={setCoverDraft}
        frames={presentationFrames.filter(frame => frame.w > 0 && frame.h > 0).map(frame => ({ id: frame.id, title: frame.text?.trim() || 'Cadre sans titre' }))}
        hasArea={!!coverRegion} autoCaptureArea={coverAreaMode === 'preview'} selectArea={beginCoverArea}
        canWrite={canEdit && status === 'live' && Boolean(sync.draftScope)} capture={captureCover} publish={publishCover} close={closeCover}/>
        : coverLoadError ? <p className="form-error" role="alert">Le gestionnaire de couverture n’a pas pu être chargé.</p>
          : <p className="field-hint" role="status">Chargement de la couverture…</p>}
    </Dialog>}
    {dialog === 'archive' && <ArchiveDialog board={board} close={() => setDialog(null)} onArchive={openLibrary} canArchive={canLeave}/>}
    {dialog === 'preview-version' && selectedVersion && board.role === 'owner' && !loggingOut && <Dialog title={selectedVersion.name} icon="history" wide restoreFocus={versionPreviewButton.current} onClose={() => setDialog(null)}>
      {VersionPreview ? <VersionPreview Canvas={Canvas} boardId={board.id} accountId={user.id} versionId={selectedVersion.id} describe={objectLabel} request={request}
        comparison={{ available: hasVersionComparisonAccess(), liveRevision: revision,
          canRead: canReadVersionComparison, read: readConfirmedVersionScene,
          restoreNote: (input, signal) => restoreVersionNote(selectedVersion.id, input, signal) }}
        versionEmbeds={Boolean(initialSnapshot.versionEmbeds)} onRestore={() => setDialog('restore-version')}/>
        : versionLoadError ? <p className="form-error" role="alert">L’aperçu de la version n’a pas pu être chargé.</p>
          : <p className="field-hint" role="status">Chargement de l’aperçu…</p>}
    </Dialog>}
    {dialog === 'shared-replay' && linkedReplayId && !accessLost && !loggingOut && <Dialog title="Parcours partagé" icon="play" wide restoreFocus={boardOptionsButton.current}
      onClose={() => { setDialog(null); onReplayClosed(); }}>
      {VersionPreview ? <VersionPreview Canvas={Canvas} boardId={board.id} accountId={user.id} replayId={linkedReplayId} describe={objectLabel} request={request}/>
        : versionLoadError ? <p className="form-error" role="alert">Le parcours partagé n’a pas pu être chargé.</p>
          : <p className="field-hint" role="status">Chargement du parcours…</p>}
    </Dialog>}
    {(dialog === 'save-version' || dialog === 'restore-version') && <VersionDialog
      boardId={board.id}
      version={dialog === 'restore-version' ? selectedVersion : undefined}
      ready={board.role === 'owner' && status === 'live' && pendingCount === 0 && processingFiles === 0}
      canSubmit={() => board.role === 'owner' && sync.ready && canLeave()}
      close={() => setDialog(null)}
      onSaved={() => { setVersionListRevision(value => value + 1); setDialog(null); setNotice('Version enregistrée.'); }}
      openBoard={openBoard}
    />}
    {dialog === 'shortcuts' && <ShortcutsDialog canReplicateContent={canReplicateContent} canUseStyleClipboard={canReplicateSelection}
      workshopDrawingAllowed={workshopDrawingAllowed} workshopShapesAllowed={workshopShapesAllowed}
      canInsertImages={canEdit && workshopImagesAllowed} canCreateLines={canEdit && workshopShapesAllowed} canReorder={canEdit}
      canTogglePen={canEdit && workshopDrawingAllowed} canLaser={canLaser}
      close={() => setDialog(null)}/>}
    {dialog === 'shapes' && !shapeBeingChanged && canEdit && workshopShapesAllowed && <ShapePicker close={() => setDialog(null)} select={value => {
      setShape(value);
      setTool('rect');
      setDialog(null);
    }}/>}
    {editableShape && <ShapePicker current={shapeOf(editableShape)} close={closeShapeChange} select={value => {
      if (value === shapeOf(editableShape) || updateObject({ shape: value })) closeShapeChange();
    }}/>}
    {dialog === 'wireframe' && canEdit && !presenting && workshopShapesAllowed && <Dialog title="Composants de maquette" icon="frame"
      restoreFocus={wireframeTrigger.current} onClose={() => setDialog(null)}>
      {wireframeError && <p className="form-error" role="alert">{wireframeError}</p>}
      <WireframePicker insert={createWireframe}/>
    </Dialog>}
    {dialog === 'brushes' && canEdit && workshopDrawingAllowed && <Dialog title="Dessin à main levée" icon="pen" onClose={() => setDialog(null)}>
      <div className="button-row drawing-tools" role="group" aria-label="Outil de dessin">
        <button type="button" className="button button-secondary" aria-pressed={brushTool === 'pen'} onClick={() => setTool('pen')}><Icon name="pen"/> Crayon</button>
        <button type="button" className="button button-secondary" aria-pressed={brushTool === 'highlight'} onClick={() => setTool('highlight')}><Icon name="marker"/> Surligneur</button>
        <button type="button" className="button button-secondary" onClick={() => { setTool('eraser'); setDialog(null); }}><Icon name="eraser"/> Gomme</button>
      </div>
      <BrushSettings tool={brushTool} preset={brushPresets[brushTool]} paletteColor={color} swatches={swatches} onChange={updateBrush}/>
      {brushTool === 'pen' && <label className="checkbox-field">
        <input type="checkbox" disabled={!workshopShapesAllowed} checked={assistedDrawing && workshopShapesAllowed} onChange={event => setAssistedDrawing(event.target.checked)}/>
        Convertir les tracés réguliers en formes
      </label>}
      <div className="dialog-actions"><button type="button" className="button button-primary" onClick={() => { setTool(brushTool); setDialog(null); }}>{brushTool === 'highlight' ? 'Utiliser le surligneur' : 'Utiliser le crayon'}</button></div>
    </Dialog>}
    {dialog === 'facilitator-lock' && quickLockCurrent && <FacilitatorLock locked={Boolean(quickLock.object.locked)}
      transport={quickLock.transport} quick={{
        current: () => activeFacilitatorTransport.current === quickLock.transport && sync.objects.get(quickLock.object.id) === quickLock.object,
        close: closeQuickLock,
        render: (content, busy) => <Dialog title="Verrou d’animation" icon="lock" onClose={closeQuickLock} dismissible={!busy}
          restoreFocus={canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')}>{content}</Dialog>,
      }}/>}
    {dialog === 'sticky-unlock-all' && unlockAllScope && <Dialog title="Déverrouiller tous les post-it" icon="unlock"
      dismissible={!unlockAllBusy} onClose={() => setDialog(null)}>
      {unlockAllPreview && <div className="stack-form">
        <p>{unlockAllPreview.count === 0 ? 'Aucun verrou ordinaire de post-it à lever.'
          : `${unlockAllPreview.count} post-it à déverrouiller.`}</p>
        {unlockAllPreview.protectedCount > 0 && <p>{unlockAllPreview.protectedCount} post-it {unlockAllPreview.protectedCount === 1 ? 'protégé' : 'protégés'} par un verrou d’animation.</p>}
        {unlockAllPreview.skippedCount > 0 && <p>{unlockAllPreview.skippedCount} post-it {unlockAllPreview.skippedCount === 1
          ? 'lié ou dans un groupe incompatible' : 'liés ou dans des groupes incompatibles'}.</p>}
        {unlockAllPreview.count > unlockAllPreview.limit && <p>La commande est limitée à {unlockAllPreview.limit} post-it. Utilisez le verrouillage de la sélection pour les déverrouiller par lots.</p>}
      </div>}
      {resumeUnlockAll && !unlockAllBusy && <p>Reprenez la confirmation pour retrouver le reçu et pouvoir annuler le déverrouillage.</p>}
      {!unlockAllPreview && !unlockAllError && !resumeUnlockAll && <p role="status">Recherche des post-it verrouillés…</p>}
      {unlockAllError && <p className="form-error" role="alert">{unlockAllError}</p>}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" disabled={unlockAllBusy} onClick={() => setDialog(null)}>Annuler</button>
        <button type="button" className="button button-primary" disabled={unlockAllBusy || (!unlockAllPreview?.version && !resumeUnlockAll)}
          onClick={() => void changeStickyUnlockAll('apply')}>
          {unlockAllBusy ? 'Déverrouillage…' : resumeUnlockAll ? 'Reprendre la confirmation' : 'Confirmer le déverrouillage'}
        </button>
      </div>
    </Dialog>}
    {sketchSession && <Dialog title="Croquis du post-it" icon="edit" onClose={closeStickySketch} dismissible={!stickySketchSaving}>
      <StickySketchEditor note={sketchSession.note} save={strokes => saveStickySketch(sketchSession, strokes)} close={closeStickySketch}/>
    </Dialog>}
    {dialog === 'sticky-batch' && editorRole && !accessLost && !loggingOut && !presenting &&
      <Dialog title="Ajouter des notes en série" icon="note" restoreFocus={stickyBatchTrigger.current} onClose={() => setDialog(null)}>
        {StickyBatch ? <StickyBatch canCreate={canEdit} onSubmit={createStickyBatch} onClose={() => setDialog(null)}/>
          : <p className="field-hint" role={stickyBatchLoadError ? 'alert' : 'status'}>{stickyBatchLoadError
            ? 'La saisie en série n’a pas pu être ouverte. Fermez puis réessayez.' : 'Ouverture de la saisie en série…'}</p>}
      </Dialog>}
    {boardDiagramDialog && canEdit && !presenting && !privateRoundActive &&
      <Dialog title={dialog === 'org-chart' ? 'Importer un organigramme CSV' : dialog === 'board-drawio' ? 'Insérer une page Draw.io' : 'Insérer un diagramme Mermaid'}
        icon="connector" wide restoreFocus={boardDiagramOrigin.current} dismissible={!boardDiagramBusy} onClose={() => setDialog(null)}>
        {BoardDiagramImport ? <BoardDiagramImport close={() => setDialog(null)} setImporting={setBoardDiagramBusy} insert={insertBoardDiagram}/>
          : <p className="field-hint" role={boardDiagramLoadError ? 'alert' : 'status'}>{boardDiagramLoadError
            ? dialog === 'org-chart' ? 'L’import d’organigramme n’a pas pu être chargé. Rechargez le tableau pour réessayer.'
              : dialog === 'board-drawio' ? 'L’insertion Draw.io n’a pas pu être chargée. Rechargez le tableau pour réessayer.'
              : 'L’import Mermaid n’a pas pu être chargé. Rechargez le tableau pour réessayer.'
            : dialog === 'org-chart' ? 'Chargement de l’import d’organigramme…'
              : dialog === 'board-drawio' ? 'Chargement de l’insertion Draw.io…' : 'Chargement de l’import Mermaid…'}</p>}
      </Dialog>}
    {dialog === 'note-cluster' && editorRole && !accessLost && !loggingOut && !presenting &&
      <Dialog title="Regrouper des notes" icon="frame" restoreFocus={noteClusterOrigin.current} dismissible={!noteClusterBusy} onClose={() => setDialog(null)}>
        {NoteClusterDialog ? <NoteClusterDialog noteCount={noteClusterIds.length} canEdit={canEdit && status === 'live' && !navigationFrame}
          onPreview={(input, signal) => previewNoteCluster('note-clusters', input, signal)}
          onApply={input => applyNoteCluster('note-clusters', input)}
          onColorPreview={(input, signal) => previewNoteCluster('note-color-clusters', input, signal)}
          onColorApply={input => applyNoteCluster('note-color-clusters', input)}
          onTagPreview={(input, signal) => previewNoteCluster('note-tag-clusters', input, signal)}
          onTagApply={input => applyNoteCluster('note-tag-clusters', input)}
          onAuthorPreview={(input, signal) => previewNoteCluster('note-author-clusters', input, signal)}
          onAuthorApply={input => applyNoteCluster('note-author-clusters', input)}
          onKeywordPreview={(input, signal) => previewNoteCluster('note-keyword-clusters', input, signal)}
          onKeywordApply={input => applyNoteCluster('note-keyword-clusters', input)} onClose={() => setDialog(null)}/>
          : <p className="field-hint" role={noteClusterLoadError ? 'alert' : 'status'}>{noteClusterLoadError
            ? 'Le regroupement n’a pas pu être ouvert. Fermez puis réessayez.' : 'Ouverture du regroupement…'}</p>}
      </Dialog>}
    {noteSummaryAccess && <Dialog title="Synthèse de la sélection" icon="note" wide restoreFocus={noteSummaryOrigin.current} onClose={closeNoteSummary}>
      {NoteSummaryDialog ? <NoteSummaryDialog notes={summarySourcesFresh ? noteSummary?.notes : undefined}
        canRefresh={!!currentSummarySources} onRefresh={refreshNoteSummary} onSource={openNoteSummarySource}/>
        : <p className="field-hint" role={noteSummaryLoadError ? 'alert' : 'status'}>{noteSummaryLoadError
          ? 'L’aperçu n’a pas pu être ouvert. Fermez puis réessayez.' : 'Préparation de l’aperçu…'}</p>}
    </Dialog>}
    {dialog === 'object-link' && objectLinkId && <ObjectLinkDialog objectId={objectLinkId} boardId={board.id} close={() => setDialog(null)}/>}
    {activeStickyInformation && <Dialog title="Informations du post-it" icon="people" onClose={closeStickyInformation}
      restoreFocus={canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[data-testid="board-canvas"]')}>
      <p><strong>Type</strong> Post-it</p>
      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><strong>Libellé</strong> {stickyInformationLabel}</p>
      <p role="status"><strong>Dernière modification par</strong> {currentStickyInformationResult
        ? noteEditorName(currentStickyInformationResult.data?.editor ?? undefined) : 'Chargement…'}</p>
    </Dialog>}
    {activeImageCrop && (imageCropSource
      ? <ImageCropDialog DialogComponent={Dialog} sourceUrl={imageCropSource.originalUrl} pixelWidth={imageCropSource.pixelWidth}
          pixelHeight={imageCropSource.pixelHeight} initialCrop={imageCropSource.crop} onClose={closeImageCrop}
          restoreFocus={imageCropFocus}
          onConfirm={crop => confirmImageCrop(activeImageCrop, imageCropSource, crop)}/>
      : <Dialog title="Recadrer l’image" icon="frame" onClose={closeImageCrop}
          restoreFocus={imageCropFocus}>
          <p role={imageCropError ? 'alert' : 'status'}>{imageCropError || 'Chargement de l’image originale…'}</p>
        </Dialog>)}
    {activeAttachment && connectorAttachmentDraft && <Dialog title="Raccorder une extrémité" icon="connector"
      onClose={closeConnectorAttachment} dismissible={!connectorAttachmentBusy}
      restoreFocus={canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[data-testid="board-canvas"]')}>
      <form className="dialog-form" onSubmit={event => {
        event.preventDefault();
        const change = prepareConnectorAttachment(activeAttachment.connector, connectorAttachmentDraft.end);
        void change?.commit(connectorAttachmentDraft.destinationId)?.then(saved => { if (saved) closeConnectorAttachment(); });
      }}>
        <label>Extrémité<select value={connectorAttachmentDraft.end} disabled={connectorAttachmentBusy}
          onChange={event => setConnectorAttachmentDraft({ ...connectorAttachmentDraft,
            end: event.currentTarget.value === 'from' ? 'from' : 'to', destinationId: '' })}>
          <option value="from">Départ</option><option value="to">Arrivée</option>
        </select></label>
        <label>Nouvelle forme<select value={connectorAttachmentDraft.destinationId} disabled={connectorAttachmentBusy}
          onChange={event => setConnectorAttachmentDraft({ ...connectorAttachmentDraft, destinationId: event.currentTarget.value })}>
          <option value="">Sélectionner une forme</option>
          {attachmentCandidates.map(object => <option value={object.id} key={object.id}>
            {object.text?.trim() || `${objectLabels[object.type]} (${Math.round(object.x)}, ${Math.round(object.y)})`}
          </option>)}
        </select></label>
        {connectorAttachmentError && <p role="alert">{connectorAttachmentError}</p>}
        <div className="dialog-actions">
          <button type="submit" className="button button-primary" disabled={connectorAttachmentBusy || !connectorAttachmentDraft.destinationId}>
            {connectorAttachmentBusy ? 'Raccordement…' : 'Raccorder'}
          </button>
        </div>
      </form>
    </Dialog>}
    {quickTagsNote && <Dialog title="Étiquettes du post-it" icon="tag" onClose={closeQuickNoteTags} initialFocus={quickTagsInput}>
      <StickyTags key={quickTagsNote.id} tags={quickTagsNote.tags ?? []} canEdit available={boardTags} update={writeQuickNoteTags}
        inputRef={quickTagsInput} showHeading={false}/>
      {quickNoteTags?.error && <p className="form-error" role="alert">{quickNoteTags.error}</p>}
    </Dialog>}
    {destinationObject && <Dialog title={destinationObject.type === 'sticky' ? 'Lien du post-it' : 'Lien associé à l’objet'}
      icon="link" onClose={closeQuickDestination} initialFocus={quickDestinationInput}>
      <ObjectDestination key={destinationObject.id} url={destinationObject.linkUrl} editable inputRef={quickDestinationInput} update={linkUrl => {
        if (!updateObject({ linkUrl })) return false;
        closeQuickDestination();
        return true;
      }}/>
    </Dialog>}
    {dialog === 'synced-copy' && canInsertSyncedCopy && <Dialog title="Insérer une copie liée" icon="link" restoreFocus={syncedPrefill ? undefined : boardOptionsButton.current}
      onClose={() => { setSyncedPrefill(undefined); setDialog(null); }}>
      <SyncedCopyForm key={`${board.role}:${sync.draftScope}`} initialLink={syncedPrefill} getCenter={getViewCenter} insert={insertSyncedCopy}
        close={() => { setSyncedPrefill(undefined); setDialog(null); }} done={() => {
        setSyncedPrefill(undefined);
        setDialog(null);
        setNotice('Copie liée ajoutée.');
      }}/>
    </Dialog>}
    {dialog === 'synced-marker' && markerActive && syncedMarker && <Dialog title="Copier pour synchroniser" icon="copy" restoreFocus={syncedActionOrigin.current}
      onClose={() => closeSyncedAction()}>
      <div className="stack-form"><label>Référence de copie liée<textarea autoFocus readOnly rows={3} value={syncedMarker.text}
        onFocus={event => event.currentTarget.select()}/></label></div>
    </Dialog>}
    {dialog === 'synced-navigation' && navigationActive && syncedNavigation && <Dialog title="Copies liées" icon="link" restoreFocus={syncedActionOrigin.current}
      onClose={() => closeSyncedAction()}>
      <LinkedCopyNavigation boardId={board.id} objectId={syncedNavigation.objectId} accountId={user.id} openLocation={location => {
        if (syncedActionAnchor.current?.objectId !== syncedNavigation.objectId) return;
        if (location.boardId === board.id) selectAndCenter(location.objectId);
        else if (!openBoard(location.boardId, undefined, location.objectId)) return;
        closeSyncedAction();
      }}/>
    </Dialog>}
    {dialog === 'start-view' && board.role === 'owner' && <StartViewDialog boardId={board.id} saved={startView} currentView={() => viewCenter.current} close={() => setDialog(null)} onSave={view => {
      setStartView(view);
      setDialog(null);
      setNotice(view ? 'Vue de départ enregistrée.' : 'Vue de départ réinitialisée.');
    }}/>}
    {dialog === 'kanban' && <Dialog title="Kanban du tableau" icon="boards" wide onClose={() => setDialog(null)}>
      <Kanban objects={objects} members={members} canEdit={canEdit} addCard={createPlanningCard} update={updateKanbanCard} openCard={id => {
        if (selectAndCenter(id)) setDialog(null);
      }}/>
    </Dialog>}
    {dialog === 'timeline' && <Dialog title="Chronologie du tableau" icon="history" wide restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {TimelineView ? <TimelineView objects={objects} canEdit={canEdit} milestoneAccess={!accessLost && !loggingOut ? milestoneAccess : undefined}
        addCard={name => createPlanningCard('todo', name)} update={updateTimelineDates} changeDependency={changeCardDependency} openCard={id => {
        if (selectAndCenter(id)) setDialog(null);
      }}/> : timelineLoadError ? <p className="form-error" role="alert">La chronologie n’a pas pu être chargée. Rechargez le tableau pour réessayer.</p>
        : <p role="status">Chargement de la chronologie…</p>}
    </Dialog>}
    {dialog === 'accessibility' && !accessLost && !loggingOut && <Dialog title="Accessibilité du tableau" icon="settings" wide
      restoreFocus={accessibilityOrigin.current} onClose={() => setDialog(null)}>
      {BoardAccessibility ? <BoardAccessibility objects={objects} background={background} grid={grid.style} onSelect={id => {
        if (!selectAndCenter(id)) return false;
        setDialog(null);
        return true;
      }}/>
        : accessibilityLoadError ? <p role="alert" className="form-error">La vérification d’accessibilité n’a pas pu être chargée.</p>
          : <p role="status" className="field-hint">Chargement de la vérification…</p>}
    </Dialog>}
    {dialog === 'appearance' && <Dialog title="Apparence du tableau" icon="settings" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {AppearanceView ? <AppearanceView background={background} canSetBackground={canEdit && status === 'live'} grid={grid} onGrid={changeGrid} onBackground={changeBackground}
        canvasBounds={canvasBounds && { state: canvasBounds, editable: board.role === 'owner' && canEdit && status === 'live', save: changeCanvasBounds }}/>
        : appearanceLoadError ? <p className="form-error" role="alert">Les réglages n’ont pas pu être chargés. Rechargez le tableau pour réessayer.</p>
          : <p role="status">Chargement des réglages…</p>}
    </Dialog>}
    {dialog === 'canvas-navigation' && <Dialog title="Navigation du canevas" icon="hand" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      <div className="stack-form">
        <label>Périphérique de navigation<select value={canvasWheelMode} onChange={event => {
          const mode = event.currentTarget.value === 'trackpad' ? 'trackpad' : 'mouse';
          setCanvasWheelMode(mode);
          saveCanvasWheelMode(user.id, mode);
        }}>
          <option value="mouse">Souris · Molette pour zoomer</option>
          <option value="trackpad">Pavé tactile · Défilement pour déplacer la vue</option>
        </select></label>
        <p className="field-hint">Ctrl ou ⌘ et défilement pour zoomer dans les deux modes.</p>
        <div className="dialog-actions"><button type="button" className="button button-primary" onClick={() => setDialog(null)}>Terminé</button></div>
      </div>
    </Dialog>}
    {visitorCommentObjectId && sync.objects.get(visitorCommentObjectId)?.type === 'sticky'
      && allowVisitorNoteComments && !accessLost && !loggingOut && <Dialog title="Commentaires des invités" icon="comment" onClose={() => {
      setVisitorCommentObjectId(undefined);
      requestAnimationFrame(focusBoardSurface);
    }}>
      <MemberVisitorNoteComments key={visitorCommentObjectId} boardId={board.id} accountId={user.id} objectId={visitorCommentObjectId}
        connection={status === 'live' && sync.ready && socket.current?.readyState === WebSocket.OPEN ? socket.current : null}/>
    </Dialog>}
    {activeStickyReactions && stickyReactionConnection && <Dialog title="Réactions du post-it" icon="spark" onClose={() => {
      setStickyReactionTarget(undefined);
      requestAnimationFrame(focusBoardSurface);
    }}>
      <StickyNoteReactions key={`${board.id}/${user.id}/${board.role}/${activeStickyReactions.id}`} boardId={board.id} accountId={user.id}
        objectId={activeStickyReactions.id} observedRevision={activeStickyReactions.observedRevision} request={request} connection={stickyReactionConnection}
        toggleCurrent={stickyReactionToggleAvailable}/>
    </Dialog>}
    {dialog === 'comment-preferences' && !loggingOut && <Dialog title="Notifications du tableau" icon="bell" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {CommentPreferences ? <CommentPreferences key={`${board.id}/${user.id}`} boardId={board.id} accountId={user.id} revision={commentFollowsRevision} request={request}/>
        : commentPreferencesLoadError ? <p className="form-error" role="alert">Les préférences n’ont pas pu être chargées.</p>
          : <p className="muted" role="status">Chargement des préférences…</p>}
    </Dialog>}
    {dialog === 'live-embed' && allowLiveBoardEmbeds && board.role === 'owner' && !board.organizationId && status === 'live' && !loggingOut &&
      <Dialog title="Intégrer le tableau en direct" icon="link" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
        {LiveBoardEmbedControls ? <LiveBoardEmbedControls key={board.id + ':' + user.id} boardId={board.id} accountId={user.id} request={request}/>
          : liveEmbedLoadError ? <p className="form-error" role="alert">La publication n’a pas pu être chargée.</p>
            : <p role="status">Chargement de la publication…</p>}
      </Dialog>}
    {dialog === 'read-grants' && board.role === 'owner' && status === 'live' && !loggingOut &&
      <Dialog title="Jetons de lecture API" icon="link" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
        <BoardReadGrants boardId={board.id} accountId={user.id} request={request}/>
      </Dialog>}
    {dialog === 'note-grants' && allowBoardNoteGrants && board.role === 'owner' && status === 'live' && !loggingOut &&
      <Dialog title="Jetons de création de notes" icon="link" restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
        <BoardReadGrants boardId={board.id} accountId={user.id} request={request} scope="notes"/>
      </Dialog>}
    {dialog === 'card-table' && <Dialog title="Table des cartes" icon="boards" wide restoreFocus={boardOptionsButton.current} onClose={() => setDialog(null)}>
      {CardTableView ? <CardTableView boardName={board.name} initialCardId={tableCardId} objects={objects} members={members} canEdit={canEdit}
        canReplicateContent={canReplicateContent}
        addCard={name => createPlanningCard('todo', name)} update={updateTableCard} assign={assignTableCard} openCard={id => {
          if (selectAndCenter(id)) setDialog(null);
        }}/> : cardTableLoadError ? <p className="form-error" role="alert">La table des cartes n’a pas pu être chargée. Rechargez le tableau pour réessayer.</p>
          : <p role="status">Chargement des cartes…</p>}
    </Dialog>}
    {codeBlock && !accessLost && !loggingOut && <Dialog title="Bloc de code" icon="code" wide restoreFocus={formatOrigin.current} onClose={() => setDialog(null)}>
      {CodeEditor ? <CodeEditor key={codeBlock.id} text={codeBlock.text ?? null} readOnly={!canEdit || Boolean(codeBlock.locked)}
        canReplicateContent={canReplicateContent}
        close={() => setDialog(null)} save={(text, expectedText, completion) => updateTextFormat(codeBlock.id, text, expectedText, completion)}/>
        : codeLoadError ? <p className="form-error" role="alert">L’éditeur de code n’a pas pu être chargé.</p>
          : <p role="status">Chargement du bloc de code…</p>}
    </Dialog>}
    {boardDocument && !accessLost && !loggingOut && <Dialog title="Document" icon="document" wide restoreFocus={formatOrigin.current} dismissible={!documentSuggestionBusy} onClose={() => setDialog(null)}>
      {DocumentEditor ? <DocumentEditor key={boardDocument.id} text={boardDocument.text ?? ''} readOnly={!canEdit || Boolean(boardDocument.locked)}
        canReplicateContent={canReplicateContent} pdfExport={{ available: canExportPublishedDocument, busy: exportingDocumentPdf,
          failure: documentPdfFailure, start: exportPublishedDocumentPdf }}
        mergeAnchor={getDocumentMergeAnchor(boardDocument.id)} getMergeAnchor={() => getDocumentMergeAnchor(boardDocument.id)}
        suggestions={documentSuggestionTransport && confirmedDocument?.text !== undefined ? { transport: documentSuggestionTransport,
          text: confirmedDocument.text, busy: documentSuggestionBusy, setBusy: setDocumentSuggestionBusy } : undefined}
        close={() => setDialog(null)} save={(text, expectedText, completion, expectedDocumentRevision) =>
          updateTextFormat(boardDocument.id, text, expectedText, { ...completion, notifyScopeLoss: true }, expectedDocumentRevision)}/>
        : documentLoadError ? <p className="form-error" role="alert">L’éditeur de document n’a pas pu être chargé.</p>
          : <p role="status">Chargement du document…</p>}
    </Dialog>}
    {boardChart && !accessLost && !loggingOut && <Dialog title="Graphique" icon="chart" wide restoreFocus={formatOrigin.current} onClose={() => setDialog(null)}>
      {ChartEditor ? <ChartEditor key={boardChart.id} text={boardChart.text ?? ''} readOnly={!canEdit || Boolean(boardChart.locked)}
        canReplicateContent={canReplicateContent}
        close={() => setDialog(null)} save={(text, expectedText, completion) => updateTextFormat(boardChart.id, text, expectedText, completion)}/>
        : chartLoadError ? <p className="form-error" role="alert">L’éditeur de graphique n’a pas pu être chargé.</p>
          : <p role="status">Chargement du graphique…</p>}
    </Dialog>}
    {chartGrid && !accessLost && !loggingOut && <Dialog title="Graphique depuis la grille" icon="chart" restoreFocus={formatOrigin.current} onClose={() => setDialog(null)}>
      {ChartFromGrid ? <ChartFromGrid key={chartGrid.id} text={chartGrid.text} onCreate={text => {
        const right = chartGrid.x + chartGrid.w + 28;
        const x = right <= 1e8 ? right : chartGrid.x - 518;
        const chart: BoardObject = { id: crypto.randomUUID(), type: 'chart', text, x, y: chartGrid.y, w: 490, h: 300 };
        if (!createObjects([chart])) return false;
        selectAndCenter(chart.id);
        formatOrigin.current = document.getElementById('board-app')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]') ?? null;
        setFormatId(chart.id);
        setDialog('chart');
        return true;
      }}/> : chartLoadError ? <p className="form-error" role="alert">La conversion de la grille n’a pas pu être chargée.</p>
        : <p role="status">Chargement de la conversion…</p>}
    </Dialog>}
    {dialog === 'frame-stage' && stageFrame && board.role === 'owner' && <Dialog title="Préparer une révélation" icon="frame" restoreFocus={stageOrigin.current} onClose={() => setDialog(null)}>
      {StageView ? <StageView key={stageFrame.id} boardId={board.id} frameId={stageFrame.id} frameTitle={stageFrame.text} userId={user.id}
        draftScope={canEdit && status === 'live' ? sync.draftScope : undefined} drafts={stageDrafts.current} request={request} onReveal={count => {
          setDialog(null);
          setNotice(count === 1 ? 'Une note révélée.' : `${count} notes révélées.`);
        }}/> : stageLoadError ? <p className="form-error" role="alert">La préparation n’a pas pu être chargée. Rechargez le tableau pour réessayer.</p>
          : <p role="status">Chargement de la préparation…</p>}
    </Dialog>}
    {(dialog === 'commands' || exportCommandMode) && <CommandDialog title={exportCommandMode ? 'Exporter' : undefined}
      close={() => setDialog(null)} items={exportCommandMode ? exportCommands : [
      ...commandTools.filter(item => workshopCanvasToolVisible(item.id, workshopDrawingAllowed, workshopShapesAllowed)
        && (item.id === 'laser' ? canLaser : canEdit || item.id === 'select' || item.id === 'hand')).map(item => ({ icon: item.icon, label: item.label, action: () => {
        if (item.id === 'rect') setShape('rounded-rectangle');
        setTool(item.id);
      } })),
      ...(canEdit && workshopShapesAllowed ? [{ icon: 'rectangle' as const, label: 'Choisir une forme', action: () => setDialog('shapes') }] : []),
      ...(canEdit && !presenting ? [{ icon: 'note' as const, label: 'Ajouter des notes en série', action: () => setDialog('sticky-batch') }] : []),
      ...(canEdit && !presenting && workshopShapesAllowed ? [{ icon: 'frame' as const, label: 'Composants de maquette', action: () => openWireframe() }] : []),
      ...(canInsertDiagram ? [
        { icon: 'connector' as const, label: 'Insérer un diagramme Mermaid', action: () => {
          boardDiagramOrigin.current = null;
          setDialog('board-mermaid');
        } },
        { icon: 'connector' as const, label: 'Insérer une page Draw.io', action: () => {
          boardDiagramOrigin.current = null;
          setDialog('board-drawio');
        } },
        { icon: 'connector' as const, label: 'Importer un organigramme CSV', action: () => {
          boardDiagramOrigin.current = null;
          setDialog('org-chart');
        } },
      ] : []),
      ...(canInsertWordDocument ? [{ icon: 'document' as const, label: 'Importer un document Word', action: () => {
        wordImportOrigin.current = null;
        setDialog('word-document');
      } }] : []),
      ...(gridAreaAvailable && !gridAreaBusy ? [{ icon: 'boards' as const, label: 'Zone en grille', action: () => createGridArea() }] : []),
      ...(canClusterNotes ? [{ icon: 'frame' as const, label: 'Regrouper dans un cadre', action: () => openNoteCluster() }] : []),
      ...(canSummarizeNotes ? [{ icon: 'note' as const, label: 'Synthétiser la sélection', action: () => openNoteSummary() }] : []),
      ...(canCreateTableFromNotes ? [{ icon: 'boards' as const, label: 'Créer une grille à partir des notes', action: createTableFromNotes }] : []),
      ...(canEdit && workshopShapesAllowed ? [{ icon: 'connector' as const, label: 'Créer une carte mentale', action: () => addMindMapNode(createMindMapRoot(crypto.randomUUID(), getViewCenter())) }] : []),
      { icon: 'boards', label: 'Vue Kanban', action: () => setDialog('kanban') },
      { icon: 'history', label: 'Chronologie du tableau', action: () => setDialog('timeline') },
      { icon: 'boards', label: 'Table des cartes', action: () => openCardTable() },
      { icon: 'settings', label: 'Apparence du tableau', action: () => setDialog('appearance') },
      ...(board.role === 'owner' && status === 'live' ? [{ icon: 'link' as const, label: 'Jetons de lecture API', action: () => setDialog('read-grants') }] : []),
      ...(allowBoardNoteGrants && board.role === 'owner' && status === 'live' ? [{ icon: 'link' as const, label: 'Jetons de création de notes', action: () => setDialog('note-grants') }] : []),
      { icon: 'bell', label: 'Notifications du tableau', action: () => setDialog('comment-preferences') },
      ...(canCopySelectionStyle ? [{ icon: 'copy' as const, label: 'Copier le style', action: copySelectionStyle }] : []),
      ...(canApplySelectionStyle ? [{ icon: 'edit' as const, label: 'Appliquer le style', action: applySelectionStyle }] : []),
      ...(canEdit && selectedIds.length ? [{ icon: 'copy' as const, label: 'Dupliquer la sélection', action: duplicateSelection }] : []),
      ...(canInsertPictograms ? [{ icon: 'rectangle' as const, label: 'Pictogrammes', action: () => {
        setPlacingNote(null);
        setTool('select');
        pictogramCommand.current = true;
      } }] : []),
      ...(canEdit && workshopImagesAllowed ? [{ icon: 'rectangle' as const, label: 'Importer une image', action: () => chooseLocalImage() }] : []),
      ...(canEdit ? [
        { icon: 'upload' as const, label: 'Importer un CSV', action: () => csvInput.current?.click() },
        { icon: 'upload' as const, label: 'Importer un classeur Excel', action: () => setDialog('excel-grid') },
      ] : []),
      { icon: 'expand', label: 'Ajuster au contenu', action: () => command('fit') },
      ...(selectedIds.length ? [{ icon: 'expand' as const, label: 'Ajuster à la sélection', action: () => command('selection', selectedIds) }] : []),
      { icon: 'map', label: showMinimap ? 'Masquer la vue d’ensemble' : 'Afficher la vue d’ensemble', action: () => setShowMinimap(value => !value) },
      { icon: 'layers', label: 'Plan du tableau', action: () => openOutline('heading') },
      { icon: 'search', label: 'Rechercher un objet', action: () => openOutline('search') },
      { icon: 'comment', label: 'Commentaires', action: () => setPanel('comments') },
      { icon: 'discussion', label: 'Discussion du tableau', action: () => setPanel('discussion') },
      { icon: 'people', label: 'Atelier', action: () => setPanel('workshop') },
      { icon: 'people', label: 'Participants en ligne', action: () => setDialog('people') },
      ...(canChat ? [{ icon: 'comment' as const, label: 'Chat du curseur', action: openCursorChat }] : []),
      { icon: 'bell', label: 'Activité', action: () => setDialog('inbox') },
      ...(canComment && status === 'live' ? [{ icon: 'spark' as const, label: 'Réagir', action: openReactions }] : []),
      ...(hasFrames ? [{ icon: 'layers' as const, label: 'Ordre de présentation', action: () => { setSequenceRefresh(value => value + 1); setDialog('presentation-sequence'); } }] : []),
      ...(outlineAvailable && !remoteOutline ? [{ icon: 'layers' as const, label: 'Plan de présentation', action: openPresentationOutline }] : []),
      ...(presentationFrames.length ? [{ icon: 'play' as const, label: 'Présenter les cadres', action: startPresentation }] : []),
      ...exportCommands,
    ]}/>}
  </div>;
}

function ParticipantsDialog({ peers, following, canGather, close, gather, follow }: {
  peers: readonly BoardPeer[]; following?: string; canGather: boolean; close: () => void;
  gather: (person?: BoardParticipant) => void; follow: (person: BoardParticipant | null) => void;
}) {
  const [query, setQuery] = useState('');
  const filter = foldSearch(query.trim());
  const matches = peers.filter(peer => foldSearch(peer.name).includes(filter)).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return <Dialog title="Participants en ligne" icon="people" onClose={close}>
    {peers.length ? <>
      <div className="participants-tools">
        <label className="panel-search"><Icon name="search" size={15}/><input type="search" autoFocus value={query} onChange={event => setQuery(event.target.value)} aria-label="Rechercher un participant" placeholder="Rechercher un participant"/></label>
        {canGather && <button type="button" className="button button-primary" onClick={() => gather()}>Rassembler tout le monde</button>}
      </div>
      {!matches.length && <p className="dialog-subtitle" role="status">Aucun participant ne correspond à cette recherche.</p>}
      <ul className="participants-list">{matches.map(peer => <li key={peer.userId}>
        <Avatar name={peer.name} color={peer.color} small/><span className="participant-name">{peer.name}</span>
        <button type="button" className="button button-secondary" aria-label={following === peer.userId ? `Arrêter de suivre ${peer.name}` : `Suivre ${peer.name}`} onClick={() => follow(following === peer.userId ? null : peer)}>{following === peer.userId ? 'Arrêter' : 'Suivre'}</button>
        {canGather && <IconButton icon="arrow" label={`Rassembler ${peer.name} sur ma vue`} onClick={() => gather(peer)}/>}
      </li>)}</ul>
    </> : <p className="dialog-subtitle">Vous êtes seul sur ce tableau.</p>}
  </Dialog>;
}

function InboxButton({ unread, open }: { unread: number; open: () => void }) {
  const label = unread ? `Activité (${unread} ${unread === 1 ? 'notification non lue' : 'notifications non lues'})` : 'Activité';
  return <button type="button" className="icon-button inbox-trigger" aria-label={label} title={label} aria-haspopup="dialog" onClick={open}>
    <Icon name="bell"/>{unread > 0 && <span className="inbox-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </button>;
}

const inboxDescriptions: Record<InboxNotification['kind'], string> = {
  mention: 'vous a mentionné', 'board-mention': 'a mentionné le tableau', 'thread-reply': 'a répondu à un fil que vous suivez',
  'board-comment': 'a ouvert un fil sur un tableau que vous suivez', 'card-assignment': 'vous a attribué une carte',
};

function notificationAccountUnavailable(failure: unknown) {
  return failure instanceof ApiRequestError && (failure.status === 401 || failure.status === 403);
}

function InboxDialog({ inbox, close }: { inbox: InboxControls; close: () => void }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState<InboxPage | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const { accountId, revision, setUnread, refresh } = inbox;
  const reading = useRef<AbortController>(null);
  const writePending = useRef(false);

  const fetchPage = useCallback((signal: AbortSignal, cursor?: string) => {
    const query = new URLSearchParams({ limit: '30' });
    if (unreadOnly) query.set('unread', '1');
    if (cursor) query.set('cursor', cursor);
    return request<InboxPage>(`/notifications?${query}`, 'GET', undefined, signal, { 'X-MonApp-Account': accountId });
  }, [accountId, unreadOnly]);

  useEffect(() => {
    function update() {
      if (document.hidden || writePending.current) return;
      reading.current?.abort();
      const controller = new AbortController();
      reading.current = controller;
      setError('');
      fetchPage(controller.signal).then(result => {
        if (controller.signal.aborted) return;
        setPage(result);
        setUnread(result.unreadCount);
      }).catch(failure => {
        if (controller.signal.aborted) return;
        setPage(null);
        if (notificationAccountUnavailable(failure)) setUnread(0);
        setError(errorText(failure));
      });
    }
    update();
    const timer = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => {
      reading.current?.abort();
      reading.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, [fetchPage, revision, setUnread]);

  function filter(unread: boolean) {
    if (unreadOnly === unread || writePending.current) return;
    setPage(null);
    setUnreadOnly(unread);
  }

  function invalidatePage() {
    reading.current?.abort();
    setPage(null);
    setUnread(0);
  }

  async function loadMore() {
    const cursor = page?.nextCursor;
    const signal = reading.current?.signal;
    if (!cursor || !signal || loadingMore || writePending.current) return;
    setLoadingMore(true);
    setError('');
    try {
      const result = await fetchPage(signal, cursor);
      if (signal.aborted) return;
      setPage(previous => previous && {
        ...result,
        notifications: [...previous.notifications, ...result.notifications.filter(item => !previous.notifications.some(row => row.id === item.id))],
      });
      setUnread(result.unreadCount);
    } catch (failure) {
      if (signal.aborted) return;
      const cursorChanged = failure instanceof ApiRequestError && failure.status === 409;
      if (cursorChanged || notificationAccountUnavailable(failure)) invalidatePage();
      setError(errorText(failure));
      if (cursorChanged) refresh();
    } finally { setLoadingMore(false); }
  }

  async function setRead(item: InboxNotification, read: boolean) {
    if (writePending.current) return;
    writePending.current = true;
    reading.current?.abort();
    setSaving(item.id);
    setError('');
    let reload = false;
    try {
      const result = await request<{ notification: InboxNotification; unreadCount: number }>(`/notifications/${encodeURIComponent(item.id)}`,
        'PATCH', { read }, undefined, { 'X-MonApp-Account': accountId });
      setUnread(result.unreadCount);
      setPage(previous => previous && {
        ...previous,
        unreadCount: result.unreadCount,
        notifications: previous.notifications.flatMap(row => row.id !== item.id ? [row] : unreadOnly && read ? [] : [result.notification]),
      });
      reload = true;
    } catch (failure) {
      reload = failure instanceof ApiRequestError && failure.status === 404;
      if (reload || notificationAccountUnavailable(failure)) invalidatePage();
      setError(errorText(failure));
    } finally {
      writePending.current = false;
      setSaving(null);
      if (reload) refresh();
      else if (reading.current?.signal.aborted) reading.current = new AbortController();
    }
  }

  function open(item: InboxNotification) {
    if (!inbox.open(item)) {
      setError('Attendez la fin de la synchronisation du tableau ouvert.');
      return;
    }
    if (!item.read) void setRead(item, true);
    close();
  }

  return <Dialog title="Activité" icon="bell" onClose={close}>
    <div className="inbox-filters" role="group" aria-label="Filtrer l’activité">
      <button type="button" className="button button-secondary" aria-pressed={!unreadOnly} disabled={saving !== null} onClick={() => filter(false)}>Toutes</button>
      <button type="button" className="button button-secondary" aria-pressed={unreadOnly} disabled={saving !== null} onClick={() => filter(true)}>Non lues</button>
    </div>
    <InboxAssignmentPreferences accountId={inbox.accountId} request={request}/>
    {!page && !error && <p className="muted" role="status">Chargement de l’activité…</p>}
    {error && <div className="error-banner" role="alert">{error} <button type="button" className="text-button" onClick={refresh}>Réessayer</button></div>}
    {page?.notifications.length === 0 && <p className="muted" role="status">{unreadOnly ? 'Vous avez lu toutes vos notifications.' : 'Vous n’avez aucune notification.'}</p>}
    {!!page?.notifications.length && <ul className="inbox-list">{page.notifications.map(item => <li key={item.id} className={item.read ? '' : 'inbox-unread'}>
      <button type="button" className="inbox-entry" disabled={saving !== null} onClick={() => open(item)}>
        <strong>{item.boardName}</strong>
        <span>{item.authorName} {inboxDescriptions[item.kind]}</span>
        <span className="inbox-snippet">{item.snippet}</span>
        <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
      </button>
      <IconButton icon={item.read ? 'bell' : 'check'} label={item.read ? `Marquer comme non lue la notification de ${item.authorName}` : `Marquer comme lue la notification de ${item.authorName}`} disabled={saving !== null} onClick={() => void setRead(item, !item.read)}/>
    </li>)}</ul>}
    {page?.nextCursor && <button type="button" className="button button-secondary" disabled={loadingMore || saving !== null} onClick={() => void loadMore()}>{loadingMore ? 'Chargement…' : 'Afficher la suite'}</button>}
  </Dialog>;
}

function frameChoiceLabel(frame: BoardObject, index = -1) {
  return frame.text?.trim().replace(/\s+/gu, ' ').slice(0, 120) || (index >= 0 ? `Cadre ${index + 1}` : 'Cadre');
}

function FrameParentControl({ object, objects, frames, editable, update }: {
  object: BoardObject; objects: BoardObject[]; frames: BoardObject[]; editable: boolean; update: (frameId: string | null) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const parent = object.frameParentId ? frames.find(frame => frame.id === object.frameParentId) : undefined;
  const parents = open && editable ? frameParentCandidates(objects, object.id) : [];
  return <fieldset className="frame-parent-control">
    <legend>Cadre parent</legend>
    {open && editable ? <select aria-label="Cadre parent" autoFocus value={parent?.id ?? ''} onChange={event => {
      if (update(event.currentTarget.value || null)) {
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }
    }} onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }
    }}>
      <option value="">Sans cadre parent</option>
      {parents.map((frame, index) => <option key={frame.id} value={frame.id}>{frameChoiceLabel(frame, index)}</option>)}
    </select> : <>
      <span>{parent ? frameChoiceLabel(parent, frames.indexOf(parent)) : 'Sans cadre parent'}</span>
      {editable && <button type="button" ref={trigger} className="button button-secondary" onClick={() => setOpen(true)}>Modifier le cadre parent</button>}
    </>}
  </fieldset>;
}

function ObjectProperties({ object, gridManagedNote, stickyFontSize, hasRichTextFormat, onRichTextEdit, members, selectionCount, canEdit, canReplicateContent, syncedCopy, openSyncedSource, syncedTableView, linkedCopyActions, color, update, setColor, remove, duplicate, arrangement, styleActions, mindMapFold, connectedShapeActions, lockControl, stickyTags, imageAlternative, frameParent, prototypeTarget, cardActions, onPresenterNote, onStageFrame, frameDiagramAction, frameExportActions, onEditCard, onOpenFormat, onOpenVideo, onChartGrid, onMindMapBranch, onReplaceImage, onLink, confirmedTable, columnFields, richCells, rowFormulas, rowRelations, tableScope, tableResizeAnchor, tableViewContext, gridExpansion, saveTable }: { object: BoardObject | undefined; gridManagedNote?: boolean; stickyFontSize: (note: BoardObject) => number; hasRichTextFormat?: boolean; onRichTextEdit?: () => void; members: Member[]; selectionCount: number; canEdit: boolean; canReplicateContent: boolean; syncedCopy?: BoardObject['type'] | 'unavailable'; openSyncedSource?: () => void; syncedTableView?: ReactNode; linkedCopyActions?: ReactNode; color: string; update: (patch: Extract<BoardOperation, { kind: 'update' }>['patch']) => boolean; setColor: (color: string) => void; remove: () => void; duplicate: () => void; arrangement: ReactNode; styleActions?: ReactNode; mindMapFold?: ReactNode; connectedShapeActions?: ReactNode; lockControl?: ReactNode; stickyTags: ReactNode; imageAlternative?: ReactNode; frameParent: ReactNode; prototypeTarget: ReactNode; cardActions?: { canEditContent: boolean; addMirror: () => void; openSource?: () => void }; onPresenterNote: (frame: BoardObject, trigger: HTMLButtonElement) => void; onStageFrame?: (frame: BoardObject, trigger: HTMLButtonElement) => void; frameDiagramAction?: ReactNode; frameExportActions?: ReactNode; onEditCard: (card: BoardObject) => void; onOpenFormat: (object: BoardObject, trigger: HTMLButtonElement) => void; onOpenVideo: (object: BoardObject, trigger: HTMLButtonElement) => void; onChartGrid: (object: BoardObject, trigger: HTMLButtonElement) => void; onMindMapBranch?: (nodeId: string, relation: MindMapRelation) => boolean; onReplaceImage?: (object: BoardObject) => void; onLink: (object: BoardObject) => void; confirmedTable?: BoardObject; columnFields?: TableFieldState; richCells?: TableEditorRichCells; rowFormulas: boolean; rowRelations: boolean; tableScope: string | null; tableResizeAnchor: (table: BoardObject, fields: TableFieldState) => TableTimelineResizeAnchor | undefined; tableViewContext: TableViewContext; gridExpansion?: TableEditorExpansion; saveTable: (id: string, text: string, expectedText: string | null, completion: PendingCompletion, fieldChange?: TableFieldChange) => boolean }) {
  const activeColor = (object?.type === 'text' ? object.textColor : object?.fill) ?? object?.color ?? color;
  const canChange = canEdit && !object?.locked;
  const canChangeContent = canChange && cardActions?.canEditContent !== false;
  const format = object?.type === 'code' || object?.type === 'document' || object?.type === 'chart' ? object.type : null;
  const formatLabel = format === 'chart' ? 'graphique' : format;
  const labelIsEditable = object && !syncedCopy && !format && !['pen', 'image', 'table'].includes(object.type);
  const lineStyle = object && isConnectionLine(object) ? connectionStyle(object) : null;
  const title = syncedCopy === 'unavailable' ? 'Copie liée' : syncedCopy ? objectLabels[syncedCopy]
    : object ? isGridArea(object) ? 'Zone en grille' : objectLabel(object) : selectionCount ? `${selectionCount} objets` : 'Aucune sélection';
  const detail = object?.locked ? 'Objet verrouillé' : syncedCopy === 'unavailable' ? undefined : syncedCopy ? 'Copie liée'
    : object ? 'Objet du tableau' : selectionCount ? 'Sélection du tableau' : 'Propriétés des nouveaux objets';
  const icon = syncedCopy === 'unavailable' ? 'link' : syncedCopy ? objectIcons[syncedCopy] : object ? objectIcons[object.type] : 'settings';
  function setSwatch(value: string) {
    setColor(value);
    if (object) update(swatchPatch(object.type, value));
  }
  return <div className="panel-body properties-panel">
    <div className="property-object"><span className="outline-icon"><Icon name={icon} size={17}/></span>
      <div><strong>{title}</strong>{detail && <span>{detail}</span>}</div>
    </div>
    {syncedCopy && (openSyncedSource ? <button type="button" className="button button-secondary" onClick={openSyncedSource}><Icon name="arrow" size={15}/> Ouvrir l’original</button>
      : <p className="field-hint">Original indisponible.</p>)}
    {syncedTableView}
    {isMindMapNode(object) && (canChange || mindMapFold) && <fieldset className="arrangement-controls">
      <legend>Carte mentale</legend>
      <div className="arrangement-buttons">
        {mindMapFold}
        {canChange && onMindMapBranch && <button className="button button-secondary" type="button" onClick={() => onMindMapBranch(object.id, 'child')}>Ajouter un enfant</button>}
        {canChange && onMindMapBranch && object.mindMapParentId !== null && <button className="button button-secondary" type="button" onClick={() => onMindMapBranch(object.id, 'sibling')}>Ajouter un nœud frère</button>}
      </div>
    </fieldset>}
    {connectedShapeActions}
    {arrangement}
    {styleActions}
    {stickyTags}
    {object?.type === 'frame' && <button type="button" className="button button-secondary" onClick={event => onPresenterNote(object, event.currentTarget)}><Icon name="note" size={15}/> Notes du présentateur</button>}
    {object?.type === 'frame' && onStageFrame && <button type="button" className="button button-secondary" onClick={event => onStageFrame(object, event.currentTarget)}><Icon name="frame" size={15}/> Préparer une révélation</button>}
    {frameDiagramAction}
    {frameExportActions}
    {object?.type === 'table' && <TableEditor key={`table:${object.id}:${tableScope ?? 'lecture'}`} text={confirmedTable && !syncedCopy ? confirmedTable.text : object.text}
      canEdit={canChange && !syncedCopy && confirmedTable?.type === 'table'}
      canReplicateContent={canReplicateContent} expansion={gridExpansion} columnFields={columnFields} richCells={richCells} rowFormulas={rowFormulas} rowRelations={rowRelations}
      viewContext={syncedCopy ? undefined : { ...tableViewContext, objectId: object.id }}
      readTimelineResizeAnchor={confirmedTable && !syncedCopy ? fields => tableResizeAnchor(confirmedTable, fields) : undefined}
      onSave={(text, expectedText, completion, fieldChange) => saveTable(object.id, text, expectedText, completion, fieldChange)}/>}
    {object?.type === 'table' && canEdit && <button type="button" className="button button-secondary" onClick={event => onChartGrid(object, event.currentTarget)}><Icon name="chart" size={15}/> Créer un graphique depuis la grille</button>}
    {object && format && <button type="button" className="button button-secondary" onClick={event => onOpenFormat(object, event.currentTarget)}><Icon name={format} size={15}/> {canChange ? `Modifier le ${formatLabel}` : `Lire le ${formatLabel}`}</button>}
    {object?.type === 'video' && (object.attachmentId
      ? <button type="button" className="button button-secondary" onClick={event => onOpenVideo(object, event.currentTarget)}><Icon name="play" size={15}/> Lire la vidéo</button>
      : <p className="panel-empty">Cette tuile ne contient plus de fichier vidéo.</p>)}
    {isCard(object) && <>
      <CardFieldsEditor object={object} disabled={!canChangeContent} update={update}/>
      <CardAssigneePicker object={object} members={members} disabled={!canChangeContent} update={update}/>
      {(object.cardDescription || object.cardEstimate != null || canChangeContent) && <div className="card-property-details">
        {object.cardDescription && <p>{object.cardDescription}</p>}
        {object.cardEstimate != null && <p>Estimation · {object.cardEstimate} {object.cardEstimate === 1 ? 'point' : 'points'}</p>}
        {canChangeContent && <button type="button" className="button button-secondary" onClick={() => onEditCard(object)}>Modifier la fiche</button>}
      </div>}
      {cardActions?.openSource && <button type="button" className="button button-secondary" onClick={cardActions.openSource}><Icon name="arrow" size={15}/> Aller à la carte source</button>}
      {canChange && cardActions && <button type="button" className="button button-secondary" onClick={cardActions.addMirror}><Icon name="link" size={15}/> Poser une carte synchronisée</button>}
    </>}
    {object && <form key={`fields:${object.id}`} className="property-form" onSubmit={event => event.preventDefault()}>
      {labelIsEditable && <>
        {hasRichTextFormat ? <label>Texte<textarea value={object.text ?? ''} readOnly/></label>
          : <label>Texte<textarea key={`${object.id}:${object.text ?? ''}`} defaultValue={object.text ?? ''} maxLength={5000} readOnly={!canChangeContent} onBlur={event => { if (canChangeContent && event.target.value !== (object.text ?? '')) update({ text: event.target.value }); }}/></label>}
        {canChangeContent && onRichTextEdit && <button type="button" className="button button-secondary"
          onClick={onRichTextEdit}>Modifier le texte</button>}
      </>}
      {!syncedCopy && <fieldset disabled={!canChange}><legend>Apparence</legend><div className="style-fields">
        {lineStyle && <>
          <label>Trajet<select value={lineStyle.lineRoute} onChange={event => update({ lineRoute: event.currentTarget.value as LineRoute })}>
            <option value="straight">Direct</option><option value="elbow">À angle droit</option><option value="curve">Courbe</option>
          </select></label>
          <label>Trait<select value={lineStyle.linePattern} onChange={event => update({ linePattern: event.currentTarget.value as LinePattern })}>
            <option value="solid">Continu</option><option value="dashed">Tirets</option><option value="dotted">Pointillé</option>
          </select></label>
          <label>Flèche au départ<select value={lineStyle.lineStartArrow} onChange={event => update({ lineStartArrow: event.currentTarget.value as LineArrow })}>
            <option value="none">Aucune</option><option value="arrow">Flèche</option>
          </select></label>
          <label>Flèche à l’arrivée<select value={lineStyle.lineEndArrow} onChange={event => update({ lineEndArrow: event.currentTarget.value as LineArrow })}>
            <option value="none">Aucune</option><option value="arrow">Flèche</option>
          </select></label>
          <label>Couleur du trait<input type="color" value={colorInput(object.stroke ?? object.color, '#8065e9')} onChange={event => update({ stroke: event.currentTarget.value })}/></label>
          <StyleNumber label="Épaisseur du trait" value={object.strokeWidth ?? 2.5} min={0} max={32} step={0.1} update={strokeWidth => update({ strokeWidth })}/>
        </>}
        {isShape(object) && <>
          <label className="style-wide">Forme<select value={shapeOf(object)} onChange={event => update({ shape: event.target.value as ShapeKind })}>
            {shapeGroups.map(group => <optgroup key={group.label} label={group.label}>{group.values.map(value => <option value={value} key={value}>{shapeOptions[value]}</option>)}</optgroup>)}
          </select></label>
          <label>Remplissage<input type="color" value={colorInput(object.fill, '#ffffff')} onChange={event => update({ fill: event.target.value })}/></label>
          <label>Contour<input type="color" value={colorInput(object.stroke ?? object.color, '#8065e9')} onChange={event => update({ stroke: event.target.value })}/></label>
          <StyleNumber label="Épaisseur du contour" value={object.strokeWidth ?? 1.8} min={0} max={32} step={0.1} update={strokeWidth => update({ strokeWidth })}/>
        </>}
        <StyleNumber label="Opacité (%)" value={Math.round((object.opacity ?? 1) * 100)} min={0} max={100} update={value => update({ opacity: value / 100 })}/>
      </div></fieldset>}
      {labelIsEditable && object.type !== 'video' && <fieldset disabled={!canChange}><legend>Format du texte</legend><div className="style-fields">
        {object.type === 'sticky' && <label>Mode de taille du texte<select value={object.fontSize === undefined ? 'auto' : 'manual'}
          onChange={event => update({ fontSize: event.currentTarget.value === 'auto' ? null : Math.max(8, Math.min(128, stickyFontSize(object))) })}>
          <option value="auto">Automatique</option><option value="manual">Manuelle</option>
        </select></label>}
        {(object.type !== 'sticky' || object.fontSize !== undefined)
          && <StyleNumber label="Taille du texte" value={object.fontSize ?? defaultFontSize(object)} min={8} max={128} update={fontSize => update({ fontSize })}/>}
        <label>Couleur du texte<input type="color" value={colorInput(object.textColor, colorInput(defaultTextColor(object), '#29263d'))} onChange={event => update({ textColor: event.target.value })}/></label>
        {!lineStyle && <label>Alignement<select value={object.textAlign ?? (object.type === 'sticky' ? 'center' : 'left')} onChange={event => update({ textAlign: event.target.value as BoardObject['textAlign'] })}><option value="left">À gauche</option><option value="center">Centré</option><option value="right">À droite</option></select></label>}
        <div className="text-style-buttons"><button type="button" className="button button-secondary" aria-pressed={object.fontWeight === 'bold'} onClick={() => update({ fontWeight: object.fontWeight === 'bold' ? 'normal' : 'bold' })}>Gras</button><button type="button" className="button button-secondary" aria-pressed={object.fontStyle === 'italic'} onClick={() => update({ fontStyle: object.fontStyle === 'italic' ? 'normal' : 'italic' })}>Italique</button></div>
      </div></fieldset>}
      <fieldset disabled={!canChange || gridManagedNote}><legend>Position et taille</legend><div className="position-fields">{(['x', 'y', 'w', 'h'] as const).map((field, index) => <label key={field} title={['Position horizontale', 'Position verticale', 'Largeur', 'Hauteur'][index]}><span>{['X', 'Y', 'L', 'H'][index]}</span><input key={`${field}:${object[field]}`} aria-label={['Position horizontale', 'Position verticale', 'Largeur', 'Hauteur'][index]} type="number" defaultValue={Math.round(object[field] * 10) / 10} min={index >= 2 ? 1 : undefined} step="any" readOnly={field === 'h' && isGridArea(object)} onBlur={event => { const value = event.target.valueAsNumber; if (canChange && !gridManagedNote && (field !== 'h' || !isGridArea(object)) && Number.isFinite(value) && value !== Math.round(object[field] * 10) / 10 && (index < 2 || value > 0)) update({ [field]: value }); }}/></label>)}</div></fieldset>
    </form>}
    {frameParent}
    {prototypeTarget}
    {object?.type === 'image' && canChange && onReplaceImage && <button className="button button-secondary replace-image-button" type="button" onClick={() => onReplaceImage(object)}><Icon name="upload" size={15}/> Remplacer l’image</button>}
    {object?.type === 'image' && imageAlternative}
    {object && !syncedCopy && <ObjectDestination key={`destination:${object.id}`} url={object.linkUrl} editable={canChange} update={linkUrl => update({ linkUrl })}/>}
    {!syncedCopy && !format && object?.type !== 'video' && <fieldset className="swatch-field" disabled={!canChange}><legend>Couleur</legend><div className="swatch-grid">{swatches.map(swatch => <button type="button" className={`swatch ${activeColor.toLowerCase() === swatch.value ? 'is-active' : ''}`} key={swatch.value} title={swatch.label} aria-label={swatch.label} aria-pressed={activeColor.toLowerCase() === swatch.value} style={{ '--swatch': swatch.value } as CSSProperties} onClick={() => setSwatch(swatch.value)}/>)}</div></fieldset>}
    {object && <div className="property-actions">
      <button type="button" className="button button-secondary" onClick={() => onLink(object)}><Icon name="link" size={15}/> Lien vers l’objet</button>
      {linkedCopyActions}
      {canEdit && <><button type="button" className="button button-secondary" onClick={duplicate}><Icon name="copy" size={15}/> Dupliquer</button>{lockControl ?? <label className="checkbox-field"><input type="checkbox" checked={!!object.locked} onChange={event => update({ locked: event.target.checked })}/> Verrouiller l’objet</label>}<button type="button" className="button button-danger" onClick={remove} disabled={object.locked}><Icon name="trash" size={15}/> Supprimer</button></>}
    </div>}
    {!object && selectionCount > 1 && canEdit && <div className="property-actions"><button type="button" className="button button-secondary" onClick={duplicate}><Icon name="copy" size={15}/> Dupliquer la sélection</button><button type="button" className="button button-danger" onClick={remove}><Icon name="trash" size={15}/> Supprimer la sélection</button></div>}
  </div>;
}

const textAlignmentCommands = [
  ['left', 'Aligner le texte à gauche'], ['center', 'Centrer le texte'], ['right', 'Aligner le texte à droite'],
] as const;

const selectionAlignmentCommands: ReadonlyArray<[Arrangement, string, string]> = [
  ['left', 'Aligner à gauche', 'Horizontal'], ['center', 'Aligner au centre', 'Horizontal'],
  ['right', 'Aligner à droite', 'Horizontal'], ['spread-x', 'Espacer horizontalement', 'Horizontal'],
  ['top', 'Aligner en haut', 'Vertical'], ['middle', 'Aligner au milieu', 'Vertical'],
  ['bottom', 'Aligner en bas', 'Vertical'], ['spread-y', 'Espacer verticalement', 'Vertical'],
];

const packingCommands: ReadonlyArray<[PackingArrangement, string]> = [
  ['pack-row', 'Ranger en rangée'], ['pack-column', 'Ranger en colonne'],
  ['pack-grid', 'Ranger en grille'], ['pack-type', 'Ranger par type'],
];

function ArrangementControls({ selection, pending, packingIssue, run, stepping, forward, backward, step }: {
  stepping: boolean; forward?: LayerStep; backward?: LayerStep; step: (plan: LayerStep) => void;
  selection: BoardObject[]; pending: boolean; packingIssue?: string; run: (command: Arrangement) => void;
}) {
  const units = arrangementUnitCount(selection);
  const grouped = selection.some(object => !!object.groupId);
  const locked = selection.some(object => object.locked);
  const overLimit = selection.length > 200;
  const alignments: Array<[Arrangement, string]> = [
    ['left', 'À gauche'], ['center', 'Au centre'], ['right', 'À droite'],
    ['top', 'En haut'], ['middle', 'Au milieu'], ['bottom', 'En bas'],
  ];
  return <fieldset className="arrangement-controls" disabled={locked || overLimit || pending}>
    <legend>Disposition</legend>
    {locked && <p className="field-hint">La sélection contient un objet verrouillé.</p>}
    {overLimit && <p className="field-hint">La disposition accepte jusqu’à 200 objets.</p>}
    {(units > 1 || grouped) && <div className="arrangement-buttons">
      {units > 1 && <button type="button" className="button button-secondary" onClick={() => run('group')}>Grouper</button>}
      {grouped && <button type="button" className="button button-secondary" onClick={() => run('ungroup')}>Dissocier</button>}
    </div>}
    {units > 1 && <>
      {packingIssue && !locked && <p className="field-hint">{packingIssue}</p>}
      <div className="arrangement-buttons" role="group" aria-label="Ranger la sélection">{packingCommands.map(([command, label]) =>
        <button key={command} type="button" className="button button-secondary" disabled={Boolean(packingIssue)} onClick={() => run(command)}>{label}</button>)}</div>
    </>}
    {units > 1 && <div className="arrangement-align" role="group" aria-label="Aligner la sélection">{alignments.map(([command, label]) => <button key={command} type="button" className="button button-secondary" onClick={() => run(command)}>{label}</button>)}</div>}
    {units > 2 && <div className="arrangement-buttons" role="group" aria-label="Répartir la sélection">
      <button type="button" className="button button-secondary" onClick={() => run('spread-x')}>Espacer horizontalement</button>
      <button type="button" className="button button-secondary" onClick={() => run('spread-y')}>Espacer verticalement</button>
    </div>}
    <div className="arrangement-buttons" role="group" aria-label="Ordre des calques">
      {(stepping || forward || backward) && <>
        <button type="button" className="button button-secondary" disabled={!forward} onClick={() => forward && step(forward)}>Avancer d’un niveau</button>
        <button type="button" className="button button-secondary" disabled={!backward} onClick={() => backward && step(backward)}>Reculer d’un niveau</button>
      </>}
      <button type="button" className="button button-secondary" onClick={() => run('front')}>Premier plan</button>
      <button type="button" className="button button-secondary" onClick={() => run('back')}>Arrière-plan</button>
    </div>
  </fieldset>;
}

function StyleNumber({ label, value, min, max, step = 1, update }: { label: string; value: number; min: number; max: number; step?: number; update: (value: number) => boolean }) {
  return <label>{label}<input key={value} type="number" min={min} max={max} step={step} defaultValue={value} onBlur={event => {
    const next = event.currentTarget.valueAsNumber;
    if (event.currentTarget.validity.valid && Number.isFinite(next) && next !== value && update(next)) return;
    event.currentTarget.value = String(value);
  }}/></label>;
}

function BpmnShapePreview({ shape }: { shape: BpmnShapeKind }) {
  const { body, center, outline, radius, markers, strokeFactor } = bpmnGeometry(shape, { x: 3, y: 2, w: 26, h: 25 });
  const strokeWidth = 1.4;
  const diamond = shapeVertices.diamond.map(([x, y]) => `${body.x + x * body.w},${body.y + y * body.h}`).join(' ');
  return <svg className="bpmn-shape-preview" viewBox="0 0 32 30" width="28" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    {outline === 'ellipse' ? <ellipse cx={center.x} cy={center.y} rx={body.w / 2} ry={body.h / 2} strokeWidth={strokeWidth * strokeFactor}/>
      : outline === 'diamond' ? <polygon points={diamond} strokeWidth={strokeWidth * strokeFactor}/>
        : <rect x={body.x} y={body.y} width={body.w} height={body.h} rx={radius} strokeWidth={strokeWidth * strokeFactor}/>}
    {markers.map((marker, index) => marker.kind === 'ellipse'
      ? <ellipse key={index} cx={marker.cx} cy={marker.cy} rx={marker.rx} ry={marker.ry} strokeWidth={strokeWidth * marker.strokeFactor}/>
      : <polyline key={index} points={marker.points.map(({ x, y }) => `${x},${y}`).join(' ')} strokeWidth={strokeWidth * marker.strokeFactor}/>)}
  </svg>;
}

function ShapePicker({ close, select, current }: { close: () => void; select: (value: ShapeKind) => void; current?: ShapeKind }) {
  const currentOption = useRef<HTMLButtonElement>(null);
  return <Dialog title={current ? 'Changer la forme' : 'Choisir une forme'} icon="rectangle"
    initialFocus={current ? currentOption : undefined} onClose={close}>
    {shapeGroups.map(group => <fieldset className="shape-group" key={group.label}><legend>{group.label}</legend>
      <div className="shape-options">{group.values.map(value => {
        const bpmn = isBpmnShape(value);
        const points = bpmn ? undefined : shapeVertices[value];
        const clipPath = points && `polygon(${points.map(([x, y]) => `${x * 100}% ${y * 100}%`).join(', ')})`;
        return <button key={value} type="button" className="button button-secondary" ref={current === value ? currentOption : undefined}
          aria-pressed={current === undefined ? undefined : current === value} onClick={() => select(value)}>
          {bpmn ? <BpmnShapePreview shape={value}/> : <span className={`shape-preview shape-preview-${value}`} style={clipPath ? { clipPath } : undefined} aria-hidden="true"/>}{shapeOptions[value]}
        </button>;
      })}</div>
    </fieldset>)}
  </Dialog>;
}

function objectLink(boardId: string, objectId: string) {
  const url = boardLink(boardId);
  url.hash = new URLSearchParams({ object: objectId }).toString();
  return url;
}

function ObjectLinkDialog({ objectId, boardId, close }: { objectId: string; boardId: string; close: () => void }) {
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const url = objectLink(boardId, objectId);

  async function copy() {
    try { await navigator.clipboard.writeText(url.href); setCopied(true); }
    catch { input.current?.focus(); input.current?.select(); }
  }

  return <Dialog title="Lien vers l’objet" icon="link" onClose={close}>
    <p className="dialog-subtitle">Les personnes ayant accès au tableau ouvriront directement cet objet.</p>
    <div className="stack-form"><label>Adresse de l’objet<input ref={input} value={url.href} readOnly onFocus={event => event.currentTarget.select()}/></label></div>
    <div className="dialog-actions"><button type="button" className="button button-primary" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={15}/>{copied ? 'Lien copié' : 'Copier le lien'}</button></div>
  </Dialog>;
}

type PresentationCommentResult = Extract<ServerMessage, { type: 'shared-presentation-comment-result' }>;
type PresentationCommentAttempt = { scope: string; requestId: string; text: string };
type PresentationCommentWriter = {
  connection: WebSocket;
  id: string;
  step: number;
  frameId: string;
  viewEpoch: number;
  priorAttempt?: PresentationCommentAttempt;
  result?: PresentationCommentResult;
  submit: (draft: string, requestId?: string) => PresentationCommentAttempt | undefined;
};

function presentationCommentScope(userId: string, boardId: string, presentation: SharedPresentation | null) {
  if (!presentation?.commentsPosting || !presentation.commentsAvailable || presentation.veiled || presentation.canvas) return;
  return JSON.stringify([userId, boardId, presentation.id, presentation.step, presentation.frameId]);
}

function PresentationCommentComposer({ connection, id, step, frameId, priorAttempt, result, submit }: PresentationCommentWriter) {
  const [draft, setDraft] = useState('');
  const [attempt, setAttempt] = useState(priorAttempt);
  const [waiting, setWaiting] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const value = attempt?.text ?? draft;

  useLayoutEffect(() => {
    function view(open: boolean) {
      if (connection.readyState === WebSocket.OPEN) {
        connection.send(JSON.stringify({ type: 'shared-presentation-comment-view', id, step, frameId, open }));
      }
    }
    view(true);
    return () => view(false);
  }, [connection, frameId, id, step]);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      setWaiting(false);
      setError('La publication reste à confirmer. Vous pouvez réessayer cet envoi.');
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  useEffect(() => {
    if (!attempt || result?.requestId !== attempt.requestId) return;
    setWaiting(false);
    if (!result.accepted && result.code === 'internal_error') {
      setError('La publication reste à confirmer. Vous pouvez réessayer cet envoi.');
      return;
    }
    setAttempt(undefined);
    if (result.accepted || result.code === 'shared_presentation_comment_changed') {
      setConfirmation(result.accepted ? 'Commentaire publié.' : 'Le fil a déjà été publié et a changé depuis.');
      setError('');
    } else {
      setError('Impossible de confirmer la publication. Vérifiez le cadre et vos droits.');
    }
  }, [attempt, result]);

  function post(event: FormEvent) {
    event.preventDefault();
    if (!value.trim() || waiting) return;
    const sent = submit(value.trim(), attempt?.requestId);
    if (!sent) return;
    setAttempt(sent);
    setDraft('');
    setWaiting(true);
    setConfirmation('');
    setError('');
  }

  return <form className="comment-compose" onSubmit={post}>
    <label>Nouveau commentaire ancré au cadre
      <textarea value={value} maxLength={4000} readOnly={attempt !== undefined} onChange={event => setDraft(event.currentTarget.value)}/>
    </label>
    <div className="comment-compose-actions">
      <button className="button button-primary" disabled={!value.trim() || waiting}>
        {waiting ? 'Publication en cours…' : attempt ? 'Vérifier la publication' : 'Publier'}
      </button>
    </div>
    {confirmation && <p role="status">{confirmation}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}

function PresentationFrameComments({ frameId, objects, comments, writer }: {
  frameId: string; objects: ReadonlyMap<string, BoardObject>; comments: Comment[]; writer?: PresentationCommentWriter;
}) {
  const anchors = new Set(frameContentSelection([...objects.values()], [frameId]).map(object => object.id));
  const roots: Comment[] = [];
  const children = new Map<string, Comment[]>();
  for (const comment of comments) {
    if (!comment.objectId || !anchors.has(comment.objectId)) continue;
    if (!comment.parentId) roots.push(comment);
    else {
      const replies = children.get(comment.parentId);
      if (replies) replies.push(comment);
      else children.set(comment.parentId, [comment]);
    }
  }
  const threads = roots.flatMap(root => {
    const seen = new Set([root.id]);
    const messages = [root];
    for (const comment of messages) {
      for (const reply of children.get(comment.id) ?? []) {
        if (reply.objectId !== root.objectId || seen.has(reply.id)) continue;
        seen.add(reply.id);
        messages.push(reply);
      }
    }
    const replies = messages.slice(1).filter(comment => !comment.deletedAt)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return root.deletedAt && !replies.length ? [] : [{ root, replies }];
  });

  function message(comment: Comment) {
    return <div className="comment-message"><div>
      <strong>{comment.authorName}</strong> <time dateTime={comment.createdAt}>{formatDate(comment.createdAt)}</time>
      <p>{comment.deletedAt ? 'Commentaire supprimé' : comment.text}</p>
    </div></div>;
  }

  return <>
    <h2>Commentaires du cadre</h2>
    {writer ? <PresentationCommentComposer key={writer.id + ':' + writer.step + ':' + writer.viewEpoch} {...writer}/>
      : <p>Lecture seule pendant la présentation.</p>}
    {!threads.length && <p>Aucun commentaire dans ce cadre.</p>}
    {threads.map(({ root, replies }) => <article key={root.id} className="comment-thread">
      {message(root)}
      {replies.map(reply => <div key={reply.id} className="comment-reply">{message(reply)}</div>)}
    </article>)}
  </>;
}

type CommentFollowSnapshot = CommentFollowPreferences & { commentIds: string[] };

function CommentsPanel({ boardId, userId, comments, hiddenObjectIds, members, linkedComment, followRevision, selectedId, showSelection, setShowSelection, canComment, canResolveAny, onComment, composeRequest, onComposeFocused }: { boardId: string; userId: string; comments: Comment[]; hiddenObjectIds: ReadonlySet<string>; members: Member[]; linkedComment: CommentLink; followRevision: number; selectedId: string | undefined; showSelection: boolean; setShowSelection: (checked: boolean) => void; canComment: boolean; canResolveAny: boolean; onComment: (comment: Comment) => void; composeRequest?: { objectId: string }; onComposeFocused: () => void }) {
  const [draft, setDraft] = useState('');
  const [mentions, setMentions] = useState<CommentMention[]>([]);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [follows, setFollows] = useState<CommentFollowSnapshot | null>(null);
  const [updatingFollow, setUpdatingFollow] = useState<string | null>(null);
  const [followError, setFollowError] = useState('');
  const [followRetry, setFollowRetry] = useState(0);
  const followMutation = useRef(0);
  const commentTarget = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const focusedComment = useRef<CommentLink>(null);
  useLayoutEffect(() => {
    if (!composeRequest) return;
    if (composeRequest.objectId === selectedId && canComment) {
      setReplyTo(null);
      composer.current?.querySelector('textarea')?.focus({ preventScroll: true });
    }
    onComposeFocused();
  }, [canComment, composeRequest, onComposeFocused, selectedId]);
  const threadReplies = useMemo(() => {
    const index = new Map(comments.map(item => [item.id, item]));
    const replies = new Map<string, Comment[]>();
    for (const comment of comments) {
      if (!comment.parentId || (comment.deletedAt && comment.id !== linkedComment?.id)) continue;
      let root = comment.parentId;
      let parent = index.get(root)?.parentId;
      while (parent) {
        root = parent;
        parent = index.get(root)?.parentId;
      }
      const thread = replies.get(root);
      if (thread) thread.push(comment);
      else replies.set(root, [comment]);
    }
    return replies;
  }, [comments, linkedComment]);
  const roots = comments.filter(comment => !comment.parentId && (!showSelection || comment.objectId === selectedId)
    && (!comment.objectId || !hiddenObjectIds.has(comment.objectId))
    && (!comment.deletedAt || comment.id === linkedComment?.id || threadReplies.has(comment.id)));
  const followsPath = `/boards/${encodeURIComponent(boardId)}/comment-follows`;
  const explicitFollows = useMemo(() => new Set(follows?.commentIds), [follows]);
  const mutedThreads = useMemo(() => new Set(follows?.mutedCommentIds), [follows]);

  function followsThread(id: string) {
    return !!follows && !mutedThreads.has(id) && (follows.followAll || explicitFollows.has(id));
  }

  useEffect(() => {
    const controller = new AbortController();
    const started = followMutation.current;
    request<CommentFollowSnapshot>(followsPath, 'GET', undefined, controller.signal, { 'X-MonApp-Account': userId }).then(snapshot => {
      if (controller.signal.aborted || started !== followMutation.current) return;
      setFollows(snapshot);
      setFollowError('');
    }).catch(failure => {
      if (controller.signal.aborted || started !== followMutation.current) return;
      setFollows(null);
      setFollowError(errorText(failure));
    });
    return () => controller.abort();
  }, [followRevision, followRetry, followsPath, userId]);

  async function toggleFollow(root: Comment) {
    if (!follows || updatingFollow) return;
    followMutation.current++;
    setUpdatingFollow(root.id);
    setFollowError('');
    try {
      const method = followsThread(root.id) ? 'DELETE' : 'PUT';
      const result = await request<CommentFollowSnapshot>(`${followsPath}/${encodeURIComponent(root.id)}`, method, undefined, undefined, { 'X-MonApp-Account': userId });
      setFollows(result);
    } catch (failure) { setFollowError(errorText(failure)); }
    finally { setUpdatingFollow(null); }
  }

  useLayoutEffect(() => {
    const target = commentTarget.current;
    if (!linkedComment || !target || focusedComment.current === linkedComment) return;
    focusedComment.current = linkedComment;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
  }, [comments, linkedComment, showSelection]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    const available = new Set(members.map(member => member.userId));
    const validMentions = mentions.filter(mark => mark.userId ? available.has(mark.userId) : canResolveAny);
    if (validMentions.length !== mentions.length) {
      setMentions(validMentions);
      setError('Les destinataires d’une mention ont changé. Relisez le commentaire avant de le publier.');
      return;
    }
    setWorking(true);
    setError('');
    try {
      const recipients = [...new Set(mentions.flatMap(mark => mark.userId ? [mark.userId] : []))];
      const { comment } = await request<{ comment: Comment }>(`/boards/${encodeURIComponent(boardId)}/comments`, 'POST', {
        text: draft.trim(), objectId: replyTo ? replyTo.objectId : selectedId, parentId: replyTo?.id,
        ...(recipients.length && { mentions: recipients }),
        ...(mentions.some(mark => !mark.userId) && { mentionBoard: true }),
      });
      onComment(comment);
      setDraft('');
      setMentions([]);
      setReplyTo(null);
    } catch (error) { setError(errorText(error)); }
    finally { setWorking(false); }
  }

  async function resolve(comment: Comment) {
    setError('');
    try {
      const data = await request<{ comment: Comment }>(`/boards/${encodeURIComponent(boardId)}/comments/${encodeURIComponent(comment.id)}`, 'PATCH', { resolved: !comment.resolved });
      onComment(data.comment);
    } catch (error) { setError(errorText(error)); }
  }

  function message(comment: Comment) {
    const linked = comment.id === linkedComment?.id;
    return <div className={`comment-message${linked ? ' comment-linked' : ''}`} tabIndex={linked ? -1 : undefined} ref={linked ? commentTarget : undefined}>
      <Avatar name={comment.authorName} small/><div>
        <strong>{comment.authorName}</strong><time dateTime={comment.createdAt}>{formatDate(comment.createdAt)}</time>
        {comment.editedAt && !comment.deletedAt && <time dateTime={comment.editedAt} title={formatDate(comment.editedAt)}>Modifié</time>}
        <p className={comment.deletedAt ? 'comment-removed' : undefined}>{comment.deletedAt ? 'Commentaire supprimé' : comment.text}</p>
        {canComment && !comment.deletedAt && comment.userId === userId && <CommentRevisionActions comment={comment} request={request} onComment={onComment}/>}
      </div>
    </div>;
  }

  return <div className="comments-panel">
    <div className="panel-body comments-list">
      {followError && <p className="form-error" role="alert">{followError} <button type="button" className="text-button" onClick={() => setFollowRetry(value => value + 1)}>Réessayer</button></p>}
      {selectedId && <label className="checkbox-field selection-filter"><input type="checkbox" checked={showSelection} onChange={event => setShowSelection(event.target.checked)}/> Objet sélectionné uniquement</label>}
      {!roots.length && <p className="panel-empty">{showSelection ? 'Aucun commentaire sur cet objet.' : 'Aucun commentaire pour le moment.'}</p>}
      {roots.map(root => <article className="comment-thread" key={root.id}>
        {message(root)}
        {threadReplies.get(root.id)?.map(reply => <div className="comment-reply" key={reply.id}>{message(reply)}</div>)}
        <div className="thread-actions">
          {canComment && <><button type="button" className="text-button" onClick={() => setReplyTo(root)}>Répondre</button>{(canResolveAny || root.userId === userId) && <button type="button" className="text-button" onClick={() => void resolve(root)}>{root.resolved ? 'Rouvrir' : 'Résoudre'}</button>}</>}
          <button type="button" className="text-button" aria-pressed={followsThread(root.id)} disabled={!follows || updatingFollow !== null} onClick={() => void toggleFollow(root)}>{followsThread(root.id) ? 'Ne plus suivre le fil' : 'Suivre le fil'}</button>
        </div>
        {root.resolved && <span className="resolved-label"><Icon name="check" size={13}/> Résolu</span>}
      </article>)}
    </div>
    {canComment && <form className="comment-compose" ref={composer} onSubmit={submit}>
      {replyTo && <div className="reply-target">Réponse à {replyTo.authorName}<IconButton icon="close" label="Annuler la réponse" onClick={() => setReplyTo(null)}/></div>}
      <CommentMentionField value={draft} mentions={mentions} members={members} allowBoard={canResolveAny} reply={Boolean(replyTo)} disabled={working} onChange={(next, marks) => { setDraft(next); setMentions(marks); }}/>
      <div className="comment-compose-actions">{selectedId && !replyTo && <span>Lié à l’objet</span>}<button className="button button-primary" disabled={!draft.trim() || working}>Publier</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>}
  </div>;
}

function ShareDialog({ board, accountId, members, memberReadFailed, canShare, allowVisitorLinks, allowVisitorContribution, visitorAccessRevision,
  directGrants, accessRequestRevision, close, onMembers, onBoard, notify }: {
  board: BoardSummary; accountId: string; members?: Member[]; memberReadFailed: boolean; canShare: boolean;
  allowVisitorLinks: boolean; allowVisitorContribution: boolean; visitorAccessRevision: number; directGrants: boolean; accessRequestRevision: number;
  close: () => void; onMembers: (members: Member[]) => void; onBoard: (board: BoardSummary) => void; notify: (message: string) => void;
}) {
  const linkHeading = useId();
  const linkDescription = useId();
  const grantHeading = useId();
  const [error, setError] = useState('');
  const [linkError, setLinkError] = useState('');
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState<Exclude<Role, 'owner'>>('editor');
  const [invitationRole, setInvitationRole] = useState<Exclude<Role, 'owner'>>('editor');
  const [copied, setCopied] = useState(false);
  const [invitationCopied, setInvitationCopied] = useState(false);
  const [invitation, setInvitation] = useState<{ url: string; role: Exclude<Role, 'owner'> } | null>(null);
  const invitationInput = useRef<HTMLInputElement>(null);
  const invitationButton = useRef<HTMLButtonElement>(null);
  const [revokeMember, setRevokeMember] = useState<Member | null>(null);
  const openedAsOwner = useRef(canShare);
  const canManageGroups = canShare && Boolean(board.organizationId);
  const [organizationVisitorAccess, setOrganizationVisitorAccess] = useState<
    { scope: string; state: 'checked'; links: boolean; contribution: boolean }
    | { scope: string; state: 'unavailable' }>();
  const visitorAccessScope = JSON.stringify([board.id, board.organizationId, board.spaceId, board.classification?.id,
    board.classification?.restrictReplication, accountId, visitorAccessRevision]);
  const organizationAccess = organizationVisitorAccess?.scope === visitorAccessScope ? organizationVisitorAccess : undefined;
  const organizationPolicy = organizationAccess?.state === 'checked' ? organizationAccess : undefined;
  const showVisitorLinks = board.organizationId ? organizationPolicy?.links === true : allowVisitorLinks;
  const offerVisitorContribution = board.organizationId ? organizationPolicy?.contribution === true : allowVisitorContribution;
  let visitorAvailabilityMessage = 'Les liens sans compte sont désactivés sur cette instance.';
  if (board.organizationId) {
    if (!organizationAccess) visitorAvailabilityMessage = 'Vérification de l’accès sans compte…';
    else if (organizationAccess.state === 'unavailable') visitorAvailabilityMessage = 'Impossible de vérifier l’accès sans compte.';
    else visitorAvailabilityMessage = 'Les liens sans compte sont indisponibles pour ce tableau d’organisation.';
  }
  const [visitorModule, visitorLoadError] = useBoardModule(canShare && showVisitorLinks, loadVisitorLinkControls);
  const VisitorLinkControls = visitorModule?.default;
  const [groupModule, groupLoadError] = useBoardModule(canManageGroups, loadBoardGroupGrants);
  const BoardGroupGrants = groupModule?.default;

  useEffect(() => {
    if (!canManageGroups) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    const path = `/boards/${encodeURIComponent(board.id)}?metadata=1&members=0`;
    void request<Pick<Snapshot, 'visitorLinks' | 'visitorContribution'>>(path, 'GET', undefined, signal, { 'X-MonApp-Account': accountId })
      .then(data => {
        if (!signal.aborted) setOrganizationVisitorAccess({ scope: visitorAccessScope, state: 'checked',
          links: data.visitorLinks === true, contribution: data.visitorContribution === true });
      }).catch(() => {
        if (!controller.signal.aborted) setOrganizationVisitorAccess({ scope: visitorAccessScope, state: 'unavailable' });
      });
    return () => controller.abort();
  }, [accountId, board.id, canManageGroups, visitorAccessScope]);

  useEffect(() => {
    if (invitation && document.activeElement === invitationButton.current) invitationInput.current?.focus();
  }, [invitation]);

  useEffect(() => {
    if (canShare) { openedAsOwner.current = true; return; }
    if (!openedAsOwner.current) return;
    openedAsOwner.current = false;
    notify('Propriété transférée. Vous avez le rôle éditeur.');
    close();
  }, [canShare, close, notify]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!directGrants) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const data = await request<{ members: Member[] }>(`/boards/${encodeURIComponent(board.id)}/share`, 'POST', { email: String(fields.get('email') ?? '').trim(), role: fields.get('role') }, undefined, { 'X-MonApp-Account': accountId });
      onMembers(data.members);
      form.reset();
      setRole('editor');
      notify('Accès mis à jour.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  async function copyLink() {
    setLinkError('');
    try { await navigator.clipboard.writeText(boardLink(board.id).href); setCopied(true); }
    catch { setCopied(false); setLinkError('Le lien est disponible dans la barre d’adresse.'); }
  }

  async function createInvitation() {
    setError('');
    setBusy(true);
    setInvitationCopied(false);
    try {
      const { token } = await request<{ token: string; expiresAt: string }>(`/boards/${encodeURIComponent(board.id)}/invite`, 'POST', { role: invitationRole }, undefined, { 'X-MonApp-Account': accountId });
      const url = new URL(window.location.href);
      url.search = '';
      url.hash = `invite=${token}`;
      setInvitation({ url: url.href, role: invitationRole });
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  async function copyInvitation() {
    if (!invitation) return;
    try { await navigator.clipboard.writeText(invitation.url); setInvitationCopied(true); }
    catch { invitationInput.current?.select(); setError('Sélectionnez et copiez le lien affiché.'); }
  }

  async function revoke() {
    if (!revokeMember) return;
    setError('');
    setBusy(true);
    try {
      const data = await request<{ members: Member[] }>(`/boards/${encodeURIComponent(board.id)}/share?email=${encodeURIComponent(revokeMember.email)}`, 'DELETE', undefined, undefined, { 'X-MonApp-Account': accountId });
      onMembers(data.members);
      setRevokeMember(null);
      const remaining = data.members.find(member => member.userId === revokeMember.userId);
      notify(remaining ? `Accès direct retiré. Rôle actif · ${roles[remaining.role]}.` : 'Accès retiré.');
    } catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }

  return <Dialog title="Partager le tableau" icon="share" onClose={close}>
    <p className="dialog-subtitle">{board.name}</p>
    <section className="share-link-section" aria-labelledby={linkHeading}>
      <div>
        <h3 id={linkHeading}>Lien privé du tableau</h3>
        <p id={linkDescription} className="field-hint">Réservé aux personnes qui ont déjà accès.</p>
      </div>
      <button type="button" className="button button-secondary" aria-describedby={linkDescription} onClick={() => void copyLink()}><Icon name={copied ? 'check' : 'link'} size={16}/><span aria-live="polite">{copied ? 'Lien privé copié' : 'Copier le lien privé'}</span></button>
      {linkError && <p className="form-error" role="alert">{linkError}</p>}
    </section>
    {canShare && showVisitorLinks && (VisitorLinkControls ? <VisitorLinkControls boardId={board.id} accountId={accountId} request={request} canContribute={offerVisitorContribution}/>
      : visitorLoadError ? <p className="form-error" role="alert">Les réglages du lien visiteur n’ont pas pu être chargés.</p>
        : <p className="field-hint" role="status">Chargement des réglages du lien visiteur…</p>)}
    {canShare && !showVisitorLinks && <p className="field-hint" role="status">{visitorAvailabilityMessage}</p>}
    {!canShare && <p className="share-active-role">Votre rôle <strong>{roles[board.role]}</strong></p>}
    {(board.role === 'viewer' || board.role === 'commenter') && <RequestBoardAccess boardId={board.id} accountId={accountId} currentRole={board.role}/>}
    {canShare && directGrants && <section className="share-grant-section" aria-labelledby={grantHeading}>
      <h3 id={grantHeading}>Donner accès par e-mail</h3>
      <form className="share-form" onSubmit={submit}>
        <label>Adresse e-mail<input name="email" type="email" required autoComplete="off" placeholder="collègue@exemple.fr"/></label>
        <label>Rôle<select name="role" value={role} onChange={event => setRole(event.target.value as Exclude<Role, 'owner'>)} disabled={busy}><option value="editor">Éditeur</option><option value="commenter">Commentateur</option><option value="viewer">Lecteur</option></select></label>
        <button className="button button-primary" disabled={busy}>Donner accès</button>
        <p className="field-hint">La personne doit avoir un compte Canevif.</p>
      </form>
    </section>}
    <div className="share-members"><h3>Personnes ayant accès {members && <span>{members.length}</span>}</h3>{members ? <ul>{members.map(member => {
      const direct = canShare && member.role !== 'owner' && (!board.organizationId || member.directRole);
      const scope = member.inheritedRole || member.groupRole ? 'direct ' : '';
      return <li key={member.userId}><Avatar name={member.name} small/><span><strong>{member.name}</strong><small>{member.email}</small>
        {member.inheritedRole && <small>Espace · {roles[member.inheritedRole]}</small>}
        {member.groupRole && <small>Groupe · {roles[member.groupRole]}</small>}</span><span className="access-role">{roles[member.role]}</span>
        {direct && <IconButton icon="close" label={`Retirer l’accès ${scope}de ${member.name}`} onClick={() => setRevokeMember(member)} disabled={busy}/>}</li>;
    })}</ul> : <p className="field-hint" role="status">{memberReadFailed ? 'La liste des accès est indisponible.' : 'Chargement des accès…'}</p>}</div>
    {revokeMember && <div className="revoke-prompt"><p>Retirer l’accès {revokeMember.inheritedRole || revokeMember.groupRole ? 'direct ' : ''}de {revokeMember.name} à ce tableau ?</p><div className="button-row"><button type="button" className="button button-secondary" onClick={() => setRevokeMember(null)}>Annuler</button><button type="button" className="button button-danger" disabled={busy} onClick={() => void revoke()}>Retirer l’accès {(revokeMember.inheritedRole || revokeMember.groupRole) && 'direct'}</button></div></div>}
    {canShare && <>
      <OwnerAccessRequests boardId={board.id} accountId={accountId} revision={accessRequestRevision}/>
      <details className="share-advanced">
        <summary>Options avancées</summary>
        <div className="share-advanced-content">
          <div className="invite-link">
            <h3>Invitation à usage unique</h3>
            <p className="field-hint">La personne obtient le rôle sélectionné en utilisant ce lien dans les 24 h.</p>
            <div className="share-form invite-heading">
              <label>Rôle de l’invitation<select value={invitationRole} onChange={event => setInvitationRole(event.target.value as Exclude<Role, 'owner'>)} disabled={busy}><option value="editor">Éditeur</option><option value="commenter">Commentateur</option><option value="viewer">Lecteur</option></select></label>
              <button ref={invitationButton} type="button" className="button button-secondary" aria-disabled={busy} onClick={() => { if (!busy) void createInvitation(); }}><Icon name="link" size={15}/> Créer un lien d’invitation</button>
            </div>
            {invitation && <div className="invitation-output"><label>Invitation · {roles[invitation.role]}<input ref={invitationInput} readOnly data-testid="invite-link-output" value={invitation.url} onFocus={event => event.target.select()}/></label><button type="button" className="button button-primary" onClick={() => void copyInvitation()}><Icon name={invitationCopied ? 'check' : 'copy'} size={15}/>{invitationCopied ? 'Invitation copiée' : 'Copier l’invitation'}</button></div>}
          </div>
          {canManageGroups && (BoardGroupGrants ? <BoardGroupGrants boardId={board.id} accountId={accountId}/>
            : groupLoadError ? <p className="form-error" role="alert">Les accès par groupe n’ont pas pu être chargés.</p>
              : <p className="field-hint" role="status">Chargement des accès par groupe…</p>)}
          <BoardOwnership boardId={board.id} accountId={accountId} members={members ?? emptyMembers} onTransferred={result => {
            onBoard(result.board);
            onMembers(result.members);
            notify('Propriété transférée. Vous avez le rôle éditeur.');
            close();
          }}/>
        </div>
      </details>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button-primary" onClick={close}>Terminé</button></div>
  </Dialog>;
}

function BoardDetailsDialog({ board, ownerName, canEdit, trigger, close, onSaved }: { board: BoardSummary; ownerName?: string; canEdit: boolean; trigger: HTMLElement | null; close: () => void; onSaved: (board: BoardSummary) => void }) {
  const [draftDescription, setDraftDescription] = useState<string>();
  const [draftStatus, setDraftStatus] = useState<BoardStatus | null>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const description = draftDescription?.trim() || null;
  const descriptionChanged = draftDescription !== undefined && description !== board.description;
  const statusChanged = draftStatus !== undefined && draftStatus !== board.status;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || busy || (!descriptionChanged && !statusChanged)) return;
    setBusy(true);
    setError('');
    try {
      const { board: updated } = await request<{ board: BoardSummary }>(`/boards/${encodeURIComponent(board.id)}`, 'PATCH', {
        ...(descriptionChanged && { description }), ...(statusChanged && { status: draftStatus }),
      });
      onSaved(updated);
      close();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <Dialog title="Informations du tableau" icon="boards" restoreFocus={trigger} onClose={close}>
    <p className="dialog-subtitle">{board.name}</p>
    <dl className="board-details-facts">
      {ownerName && <div><dt>Propriétaire</dt><dd>{ownerName}</dd></div>}
      {formatDate(board.createdAt) && <div><dt>Création</dt><dd><time dateTime={board.createdAt}>{formatDate(board.createdAt)}</time></dd></div>}
      {formatDate(board.updatedAt) && <div><dt>Dernière modification</dt><dd><time dateTime={board.updatedAt}>{formatDate(board.updatedAt)}</time></dd></div>}
      {!canEdit && <>
        <div><dt>Statut du tableau</dt><dd>{board.status ? boardStatusLabels[board.status] : 'Sans statut'}</dd></div>
        {board.classification && <div><dt>Classification</dt><dd><ClassificationBadge label={board.classification}/></dd></div>}
        {board.description && <div className="board-details-description"><dt>Description</dt><dd>{board.description}</dd></div>}
      </>}
    </dl>
    {canEdit ? <form className="stack-form" onSubmit={submit}>
      <label>Description<textarea rows={4} value={draftDescription ?? board.description ?? ''} maxLength={2000} onChange={event => setDraftDescription(event.currentTarget.value)}/></label>
      <label>Statut du tableau<select value={(draftStatus !== undefined ? draftStatus : board.status) ?? ''} onChange={event => {
        const value = event.currentTarget.value;
        setDraftStatus(isBoardStatus(value) ? value : null);
      }}><option value="">Sans statut</option>{boardStatuses.map(value => <option key={value} value={value}>{boardStatusLabels[value]}</option>)}</select></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy || (!descriptionChanged && !statusChanged)}>Enregistrer</button></div>
    </form> : <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close}>Terminé</button></div>}
  </Dialog>;
}

function RenameDialog({ board, close, onBoard, accountId, restoreFocus }: {
  board: BoardSummary; close: () => void; onBoard: (board: BoardSummary) => void; accountId?: string; restoreFocus?: HTMLButtonElement;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  const librarySave = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => librarySave.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const lifetime = accountId ? new AbortController() : null;
    librarySave.current = lifetime;
    setBusy(true);
    setError('');
    try {
      const path = `/boards/${encodeURIComponent(board.id)}`;
      const headers = accountId ? { 'X-MonApp-Account': accountId } : undefined;
      if (lifetime) {
        const { board: current } = await request<{ board: BoardSummary }>(`${path}?metadata=1`, 'GET', undefined,
          AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)]), headers);
        lifetime.signal.throwIfAborted();
        if (current.role !== 'owner' || current.organizationId !== board.organizationId || current.spaceId !== board.spaceId) {
          throw new Error('Les droits ou l’espace de ce tableau ont changé. Rouvrez le tableau pour réessayer.');
        }
      }
      const data = await request<{ board: BoardSummary }>(path, 'PATCH', { name: String(form.get('name') ?? '').trim() },
        lifetime ? AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]) : undefined, headers);
      lifetime?.signal.throwIfAborted();
      onBoard(data.board);
      close();
    } catch (error) {
      if (!lifetime?.signal.aborted) setError(errorText(error));
    } finally {
      librarySave.current = null;
      if (!lifetime?.signal.aborted) setBusy(false);
    }
  }
  return <Dialog title="Renommer le tableau" icon="edit" initialFocus={nameInput} restoreFocus={restoreFocus}
    dismissible={!accountId || !busy} onClose={close}><form className="stack-form" onSubmit={submit}>
      <label>Nom du tableau<input name="name" defaultValue={board.name} ref={nameInput} maxLength={120} required/></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" disabled={Boolean(accountId && busy)} onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={busy}>Enregistrer</button>
      </div>
    </form></Dialog>;
}

function ArchiveDialog({ board, close, onArchive, canArchive }: { board: BoardSummary; close: () => void; onArchive: () => void; canArchive: () => boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function archive() {
    if (!canArchive()) { setError('Attendez la synchronisation avant d’archiver le tableau.'); return; }
    setBusy(true);
    setError('');
    try { await request(`/boards/${encodeURIComponent(board.id)}`, 'DELETE'); onArchive(); }
    catch (error) { setError(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Dialog title="Archiver le tableau" icon="trash" onClose={close}><p className="dialog-subtitle">« {board.name} » sera retiré de la liste de toutes les personnes qui y ont accès.</p>{error && <p className="form-error" role="alert">{error}</p>}<div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close} autoFocus>Annuler</button><button type="button" className="button button-danger" disabled={busy} onClick={() => void archive()}>Confirmer l’archivage</button></div></Dialog>;
}

function StartViewDialog({ boardId, saved, currentView, close, onSave }: { boardId: string; saved: BoardView | null; currentView: () => BoardView; close: () => void; onSave: (view: BoardView | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(view: BoardView | null) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await request<{ startView: BoardView | null }>(`/boards/${encodeURIComponent(boardId)}/start-view`, view ? 'PUT' : 'DELETE', view ?? undefined);
      onSave(result.startView);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <Dialog title="Vue de départ" icon="map" onClose={close} dismissible={!busy}>
    <p className="dialog-subtitle">La vue de départ fixe le centre et le zoom à l’ouverture du tableau. Les liens vers un objet ou un commentaire ouvrent leur emplacement.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {saved && <button className="button button-secondary" type="button" disabled={busy} onClick={() => void save(null)}>Rétablir la vue d’ensemble</button>}
      <button className="button button-primary" type="button" disabled={busy} onClick={() => void save(currentView())}>Enregistrer la vue actuelle</button>
    </div>
  </Dialog>;
}

interface HistoryRevision {
  revision: number;
  kind: BoardOperation['kind'];
  objectId: string;
  authorName: string;
  userId: string | null;
  createdAt: string;
  restorable?: boolean;
  restoredFromRevision?: number;
  visitorHistoryAction?: 'undo' | 'redo';
}
const historyLabels: Record<HistoryRevision['kind'], string> = { create: 'Objet ajouté', update: 'Objet modifié', delete: 'Objet supprimé' };
const visitorHistoryLabels = { undo: 'Contribution annulée', redo: 'Contribution rétablie' };

function historyLabel(entry: HistoryRevision) {
  if (entry.visitorHistoryAction) return visitorHistoryLabels[entry.visitorHistoryAction];
  return entry.restoredFromRevision === undefined ? historyLabels[entry.kind] : 'Objet récupéré';
}

function HistoryPanel({ boardId, revision, objects, canRecover, openObject, recoverObject, canManageVersions, versionListRevision, onSaveVersion, onPreviewVersion, onRestoreVersion }: { boardId: string; revision: number; objects: BoardObject[]; canRecover: boolean; openObject: (id: string) => boolean; recoverObject: (entry: HistoryRevision, operationId: string) => Promise<void>; canManageVersions: boolean; versionListRevision: number; onSaveVersion: () => void; onPreviewVersion: (version: BoardVersion, trigger: HTMLButtonElement) => void; onRestoreVersion: (version: BoardVersion) => void }) {
  const [entries, setEntries] = useState<HistoryRevision[] | null>(null);
  const [error, setError] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [filter, setFilter] = useState<'recent' | 'deleted'>('recent');
  const [updateList, setUpdateList] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const pendingRecovery = useRef(false);
  const retries = useRef(new Map<number, string>());
  const lookup = useMemo(() => new Set(objects.map(object => object.id)), [objects]);
  const deletedOnly = canRecover && filter === 'deleted';
  useEffect(() => {
    let active = true;
    let timer: number;
    async function refreshHistory() {
      try {
        const path = `/boards/${encodeURIComponent(boardId)}/history${deletedOnly ? '?kind=deleted' : ''}`;
        const { history } = await request<{ history: HistoryRevision[] }>(path);
        if (active) { setEntries(history); setError(''); }
      } catch (failure) { if (active) setError(errorText(failure)); }
      if (active) timer = window.setTimeout(refreshHistory, 2000);
    }
    void refreshHistory();
    return () => { active = false; window.clearTimeout(timer); };
  }, [boardId, deletedOnly, updateList]);

  async function recover(entry: HistoryRevision) {
    if (!canRecover || pendingRecovery.current) return;
    pendingRecovery.current = true;
    setRecovering(true);
    setRecoveryError('');
    const id = retries.current.get(entry.revision) ?? crypto.randomUUID();
    retries.current.set(entry.revision, id);
    const earliest = retries.current.keys().next().value;
    if (retries.current.size > 100 && earliest !== undefined) retries.current.delete(earliest);
    try { await recoverObject(entry, id); setUpdateList(value => value + 1); }
    catch (failure) { setRecoveryError(errorText(failure)); }
    finally { pendingRecovery.current = false; setRecovering(false); }
  }

  return <div className="panel-body">
    {canManageVersions && <VersionsList boardId={boardId} refresh={versionListRevision} onSave={onSaveVersion} onPreview={onPreviewVersion} onRestore={onRestoreVersion}/>}
    <h3 className="revision-label">Activité · Révision {revision}</h3>
    {canRecover && <label className="version-filter history-filter">Afficher l’activité<select value={filter} onChange={event => {
      setFilter(event.currentTarget.value === 'deleted' ? 'deleted' : 'recent');
      setEntries(null);
      setRecoveryError('');
    }}><option value="recent">Modifications récentes</option><option value="deleted">Suppressions récupérables</option></select></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {recoveryError && <p className="form-error" role="alert">{recoveryError}</p>}
    {!entries && !error && <p className="panel-empty" role="status">Chargement de l’historique…</p>}
    {entries?.length === 0 && <p className="panel-empty">{deletedOnly ? 'Aucune suppression récupérable.' : 'Les modifications du tableau apparaîtront ici.'}</p>}
    {entries && <ul className="history-list">{entries.map(entry => <li key={entry.revision}>
      <Icon name="history" size={15}/><span><strong>{historyLabel(entry)}</strong><small>{entry.authorName} · {formatDate(entry.createdAt)}</small></span>
      <div className="history-actions"><span className="history-number">#{entry.revision}</span>
        {entry.kind !== 'delete' && lookup.has(entry.objectId) && <button className="text-button" type="button" aria-label={`Voir l’objet de la révision ${entry.revision}`} onClick={() => openObject(entry.objectId)}>Voir</button>}
        {entry.restorable && canRecover && <button className="text-button" type="button" disabled={recovering} aria-label={`Récupérer l’objet de la révision ${entry.revision}`} onClick={() => void recover(entry)}>Récupérer</button>}
      </div>
    </li>)}</ul>}
  </div>;
}

function VersionsList({ boardId, refresh, onSave, onPreview, onRestore }: { boardId: string; refresh: number; onSave: () => void; onPreview: (version: BoardVersion, trigger: HTMLButtonElement) => void; onRestore: (version: BoardVersion) => void }) {
  const [versions, setVersions] = useState<BoardVersion[] | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<'all' | 'manual' | 'automatic'>('all');
  useEffect(() => {
    let active = true;
    request<{ versions: BoardVersion[] }>(`/boards/${encodeURIComponent(boardId)}/versions`).then(result => {
      if (active) { setVersions(result.versions); setError(''); }
    }).catch(failure => { if (active) setError(errorText(failure)); });
    return () => { active = false; };
  }, [boardId, refresh, retry]);

  const manualCount = versions?.filter(version => version.kind !== 'automatic').length ?? 0;
  const hasAutomatic = versions?.some(version => version.kind === 'automatic') ?? false;
  const visible = versions?.filter(version => !hasAutomatic || filter === 'all' || (version.kind ?? 'manual') === filter) ?? [];

  return <section className="versions-section" aria-labelledby="versions-heading">
    <h3 className="revision-label" id="versions-heading">Versions enregistrées</h3>
    <button type="button" className="button button-secondary" onClick={onSave} disabled={manualCount >= 20}><Icon name="plus" size={15}/> Enregistrer une version</button>
    {error && <p className="form-error" role="alert">{error} <button type="button" className="text-button" onClick={() => setRetry(value => value + 1)}>Réessayer</button></p>}
    {!versions && !error && <p className="panel-empty" role="status">Chargement des versions…</p>}
    {versions?.length === 0 && <p className="panel-empty">Enregistrez une version pour retrouver cet état du tableau.</p>}
    {manualCount === 20 && <p className="field-hint">Capacité de 20 versions nommées atteinte.</p>}
    {hasAutomatic && <label className="version-filter">Afficher<select value={filter} onChange={event => setFilter(event.currentTarget.value as typeof filter)}>
      <option value="all">Toutes les versions</option><option value="manual">Versions nommées</option><option value="automatic">Versions automatiques</option>
    </select></label>}
    {hasAutomatic && !visible.length && <p className="panel-empty">Aucune version dans cette catégorie.</p>}
    {!!visible.length && <ul className="version-list">{visible.map(version => <li key={version.id}>
      <button type="button" className="version-row" onClick={() => onRestore(version)} aria-label={`Ouvrir la version ${version.name}`}>
        <span><strong>{version.name}</strong><small>{formatDate(version.createdAt)} · Rév. {version.revision} · {version.objectCount} {version.objectCount === 1 ? 'objet' : 'objets'}</small></span>
        <Icon name="chevron" size={14}/>
      </button>
      <button type="button" className="text-button version-preview-entry" aria-label={`Aperçu de la version ${version.name}`} onClick={event => onPreview(version, event.currentTarget)}>Aperçu</button>
    </li>)}</ul>}
  </section>;
}

function VersionDialog({ boardId, version, ready, canSubmit, close, onSaved, openBoard }: { boardId: string; version: BoardVersion | undefined; ready: boolean; canSubmit: () => boolean; close: () => void; onSaved: () => void; openBoard: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState(() => version ? `${version.name.slice(0, 112).trimEnd()} (copie)` : '');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !canSubmit() || !name.trim()) return;
    const path = `/boards/${encodeURIComponent(boardId)}/versions`;
    setBusy(true);
    setError('');
    try {
      if (version) {
        const { board } = await request<{ board: BoardSummary }>(`${path}/${encodeURIComponent(version.id)}`, 'POST', { name: name.trim() });
        openBoard(board.id);
      } else {
        await request(path, 'POST', { name: name.trim() });
        onSaved();
      }
    } catch (failure) { setError(errorText(failure)); setBusy(false); }
  }

  return <Dialog title={version ? 'Restaurer en copie privée' : 'Enregistrer une version'} icon="history" onClose={close} dismissible={!busy}>
    <p className="dialog-subtitle">{version ? `La version « ${version.name} » sera ouverte dans un nouveau tableau privé.` : 'Donnez un nom à l’état actuel du tableau pour pouvoir le retrouver dans l’historique.'}</p>
    <form className="stack-form" onSubmit={submit}>
      <label>{version ? 'Nom de la copie' : 'Nom de la version'}<input value={name} onChange={event => setName(event.target.value)} maxLength={120} required autoFocus disabled={busy}/></label>
      {!ready && <p className="field-hint" role="status">Attente de la synchronisation du tableau.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={close}>Annuler</button><button className="button button-primary" disabled={!ready || !name.trim() || busy}>{version ? 'Créer la copie privée' : 'Enregistrer la version'}</button></div>
    </form>
  </Dialog>;
}

function ShortcutsDialog({ canReplicateContent, canUseStyleClipboard, workshopDrawingAllowed, workshopShapesAllowed,
  canInsertImages, canCreateLines, canReorder, canTogglePen, canLaser, close }: {
  canReplicateContent: boolean; canUseStyleClipboard: boolean; workshopDrawingAllowed: boolean; workshopShapesAllowed: boolean;
  canInsertImages: boolean; canCreateLines: boolean; canReorder: boolean; canTogglePen: boolean; canLaser: boolean; close: () => void;
}) {
  const clipboard = canReplicateContent ? { label: 'Copier, couper et coller', key: 'Ctrl / ⌘ + C, X, V' }
    : { label: 'Coller', key: 'Ctrl / ⌘ + V' };
  const style = canUseStyleClipboard ? [
    { label: 'Copier le style', key: 'Ctrl / ⌘ + Alt + C' },
    { label: 'Appliquer le style', key: 'Ctrl / ⌘ + Alt + V' },
  ] : [];
  const toolShortcuts = commandTools.flatMap(tool => tool.shortcut && workshopCanvasToolVisible(tool.id, workshopDrawingAllowed, workshopShapesAllowed)
    ? [{ label: tool.label, key: tool.shortcut }] : []);
  const shortcuts = [
    ...toolShortcuts,
    { label: 'Palette de commandes', key: 'Ctrl / ⌘ + K' },
    ...(canReplicateContent ? [{ label: 'Ouvrir les commandes d’export', key: 'Ctrl / ⌘ + E' }] : []),
    ...(canReorder ? [{ label: 'Modifier le lien associé à la sélection', key: 'Ctrl / ⌘ + Alt + K' }] : []),
    { label: 'Rechercher un objet', key: 'Ctrl / ⌘ + F' },
    { label: 'Ajuster au contenu', key: '0 ou Alt + 1' },
    { label: 'Ajuster à la sélection', key: 'Alt + 2' },
    { label: 'Revenir à la taille réelle', key: 'Ctrl / ⌘ + Alt + 0' },
    { label: 'Zoomer au pointeur ou cadrer une zone', key: 'Maintenir Z + clic ou glisser' },
    { label: 'Dézoomer au pointeur ou depuis une zone', key: 'Maintenir Alt + Z + clic ou glisser' },
    { label: 'Revenir au canevas', key: 'Alt + =' },
    { label: 'Déplacer la vue sans objet modifiable sélectionné', key: 'Flèches, plus vite avec Maj' },
    { label: 'Alterner la main et la sélection', key: 'Alt + M' },
    ...(canLaser ? [{ label: 'Pointeur laser temporaire', key: 'Maintenir H et survoler' }] : []),
    ...(canTogglePen ? [{ label: 'Alterner le crayon et la sélection', key: 'D' }] : []),
    { label: 'Parcourir les objets du canevas', key: 'Alt + ← / →' },
    { label: 'Changer l’ordre de lecture des objets', key: 'Alt + R' },
    { label: 'Alterner le parcours à plat et par niveau', key: 'Alt + N' },
    { label: 'Annoncer le nombre et les types d’objets accessibles', key: 'Alt + I' },
    { label: 'Annoncer le contenu du libellé sélectionné', key: 'Alt + C' },
    { label: 'Entrer dans le cadre ou le groupe sélectionné', key: 'Alt + H' },
    { label: 'Revenir au niveau précédent', key: 'Alt + Maj + H' },
    { label: 'Sélectionner le premier ou le dernier objet', key: 'Alt + Origine / Fin' },
    { label: 'Sélectionner les objets déverrouillés', key: 'Ctrl / ⌘ + A' },
    { label: 'Inclure les objets verrouillés dans la sélection', key: 'Ctrl / ⌘ + Maj + A' },
    { label: 'Ajouter ou retirer un objet', key: 'Ctrl / ⌘ ou Maj + clic' },
    { label: 'Étendre la sélection depuis le fond', key: 'Ctrl / ⌘ ou Maj + glisser' },
    { label: 'Inclure les verrous dans le rectangle', key: 'Ctrl / ⌘ + Maj + glisser' },
    ...(canReorder ? [{ label: 'Suspendre l’alignement sur les objets', key: 'Ctrl / ⌘ + déplacer' }] : []),
    ...(canReorder ? [
      { label: 'Mettre la sélection au premier plan', key: 'Ctrl / ⌘ + ] ou Ctrl / ⌘ + Maj + ↑' },
      { label: 'Mettre la sélection à l’arrière-plan', key: 'Ctrl / ⌘ + [ ou Ctrl / ⌘ + Maj + ↓' },
    ] : []),
    { label: 'Passer au type d’objet précédent ou suivant', key: 'Alt + ↑ / ↓' },
    { label: 'Annoncer la sélection (aussi dans le menu contextuel clavier)', key: 'Alt + D' },
    { label: 'Ouvrir les actions contextuelles du canevas', key: 'Ctrl / ⌘ + Entrée ou Maj + F10' },
    { label: 'Agrandir temporairement un objet', key: 'Maintenir X et survoler' },
    { label: 'Ajouter un post-it carré', key: 'Ctrl + Alt + N' },
    { label: 'Ajouter un post-it large', key: 'Ctrl + Alt + M' },
    { label: 'Ajouter un post-it rond', key: 'Ctrl + Alt + X' },
    { label: 'Redimensionner l’objet sélectionné', key: 'Ctrl / ⌘ + Alt + Maj avec + ou −' },
    { label: 'Ajouter un titre', key: 'Ctrl + Alt + H' },
    { label: 'Ajouter un paragraphe', key: 'Ctrl + Alt + T' },
    { label: 'Ajouter un rectangle', key: 'Ctrl + Alt + R' },
    { label: 'Ajouter une ellipse', key: 'Ctrl + Alt + O' },
    ...(canCreateLines ? [
      { label: 'Ajouter une ligne', key: 'Ctrl + Alt + L' },
      { label: 'Activer le connecteur sans sélection', key: 'Ctrl + Alt + C' },
      { label: 'Relier plusieurs objets à la suite', key: 'Maintenir C et glisser' },
    ] : []),
    ...(canInsertImages ? [{ label: 'Importer une image', key: 'Ctrl + Alt + U' }] : []),
    clipboard, ...style,
    { label: 'Dupliquer la sélection', key: 'Ctrl / ⌘ + D' },
    { label: 'Placer une copie des post-it sélectionnés', key: 'Alt + glisser' },
    { label: 'Grouper', key: 'Ctrl / ⌘ + G' },
    { label: 'Dissocier', key: 'Ctrl / ⌘ + Maj + G' },
    { label: 'Verrouiller ou déverrouiller les post-it', key: 'Ctrl / ⌘ + Maj + L' },
    { label: 'Verrou d’animation du propriétaire', key: 'Ctrl / ⌘ + Maj + S' },
    { label: 'Annuler', key: 'Ctrl / ⌘ + Z' },
    { label: 'Rétablir', key: 'Ctrl / ⌘ + Maj + Z' },
    { label: 'Supprimer la sélection', key: 'Suppr' },
  ];
  return <Dialog title="Raccourcis clavier" icon="keyboard" onClose={close}><dl className="shortcut-list">{shortcuts.map(shortcut => <div key={shortcut.label}><dt>{shortcut.label}</dt><dd><kbd>{shortcut.key}</kbd></dd></div>)}</dl></Dialog>;
}

type CommandItem = { icon: IconName; label: string; action: () => void };

function CommandDialog({ close, items, title = 'Palette de commandes' }: { close: () => void; items: CommandItem[]; title?: string }) {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const queryKey = foldSearch(query.trim());
  const results = items.filter(item => foldSearch(item.label).includes(queryKey));
  function choose(index: number) {
    const item = results[index];
    if (item) { close(); item.action(); }
  }
  return <Dialog title={title} icon="search" onClose={close} initialFocus={search}>
    <label className="panel-search"><Icon name="search" size={16}/><input ref={search} type="search" aria-label="Rechercher une commande" placeholder="Rechercher une commande" value={query} onChange={event => { setQuery(event.target.value); setSelectedIndex(0); }} onKeyDown={event => {
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
        event.preventDefault();
        const next = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
        setSelectedIndex(next);
        document.getElementById(`command-${next}`)?.scrollIntoView({ block: 'nearest' });
      } else if (event.key === 'Enter') { event.preventDefault(); choose(selectedIndex); }
    }}/></label>
    {results.length ? <ul className="command-list">{results.map((item, index) => <li key={item.label}><button type="button" id={`command-${index}`} className={index === selectedIndex ? 'is-active' : ''} onClick={() => choose(index)}><Icon name={item.icon} size={16}/>{item.label}</button></li>)}</ul> : <p className="panel-empty">Aucune commande correspondante.</p>}
  </Dialog>;
}
