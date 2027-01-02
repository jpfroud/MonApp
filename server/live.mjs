import { isFormerLivePage } from './former-name.mjs';
import { errorName, placeLost } from './error-name.mjs';
import { keepTableExtras, tableExtrasMark } from './table-extras.mjs';
import { keepDynamicTable, keepTableView, refuseLargeTable } from './table-view-keep.mjs';
import { randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { spoken } from './phrase.mjs';
import { createBoardCalls } from './board-calls.mjs';
import { createBoardDesks } from './board-desks.mjs';
import { comesBack, createWorkshopKeeper, returnDelay, tabName, touchInterval } from './live-workshops.mjs';
import { databaseLinkLost, isLeaseLost } from './database.mjs';
import { workshopToolsProjection } from './workshop-tools.mjs';
import { connectedShapeBatchType, connectedShapeGuardInput } from './connected-shape.mjs';
import { breakoutTypes, createBreakoutFrames } from './breakout-frames.mjs';
import { createCursorChat, cursorChatInput } from './cursor-chat.mjs';
import { createTypingPreviews, typingInput } from './typing-previews.mjs';
import { createObjectMotions, motionInput } from './object-motions.mjs';
import { createCursorPaths, createSenderClock } from './cursor-paths.mjs';
import { createLivePace, quickInterval } from './live-pace.mjs';
import { latePrivateWriting } from './private-writing.mjs';
import { createByteBudget, heavyMessage, liveBytes, watchPresence } from './live-health.mjs';
import { createStandstill } from './standstill.mjs';
import { createFollowControl, createFollowRoom, focusRequestInterval, startsCycle } from './follow-control.mjs';
import { followedView, viewTimes } from './followed-view.mjs';
import { createLiveSnapshotEncoder, snapshotParts } from './live-snapshot.mjs';
import { originCanvasBounds } from './board-canvas-bounds.mjs';
import { canvasCommitLimit } from './canvas-commit-limit.mjs';
import { copiesTables, createOpenings, createSessionReads, openingExtras, openingRequest } from './live-opening.mjs';
import { imageSizeBatchType } from './image-sizing.mjs';
import { withoutBoardTags } from './board-tags.mjs';
import { stickyClearBatchInput, stickyClearBatchType, stickyClearFormats } from './sticky-clear.mjs';
import { mindMapRichFontInput, mindMapRichFontBatchType, stickyRichFontInput, stickyRichFontBatchType,
  objectRichFontInput, objectRichFontBatchType } from './mind-map-rich-font.mjs';
import { mindMapLinkOperationInput } from './mind-map-link.mjs';
import { legacyMindMapBranchProjection } from './mind-map-branch-style.mjs';
import { layerStepBatchInput, layerStepBatchType } from './layer-step.mjs';
import { editableRichTextLabelTypes, projectEditableLabelFormat, richTextShapeLabelTypes } from './board-rich-text.mjs';
import { tableObjectPatch } from './table-content-patch.mjs';
import { projectTableRichCellFormat } from './board-rich-table-cells.mjs';
import { richCopyBatchInput } from './board-rich-copy.mjs';
import { noteDragBatchType } from './note-drag.mjs';
import { isVisitorCommentWatch } from './visitor-comment-live.mjs';
import { visitorNoteTextStyleField } from './visitor-note-operations.mjs';
import { scenePlacementRuns } from './scene-placement.mjs';
import { firstReactions, liveReactionInput, liveReactionLimits, paceReaction } from './live-reactions.mjs';
import { createSharedPresentations, presentsRootFrame, sharedPresentationTypes } from './shared-presentation.mjs';
import { stickyReactionCountsInput, stickyReactionCountsLimit, stickyReactionCountsMessageLimit } from './sticky-reactions.mjs';
import { canComment, canEdit, maximumTableCopies } from './store.mjs';
import { areaBatchLimit, areaBatchOperations, areaBatchType } from './area-batch.mjs';
import { groupBatchLimit, groupBatchOperations, groupBatchType } from './group-batch.mjs';
import { pasteChangeBatchType, pasteChangeInput } from './paste-change.mjs';
import { seenWritesInput } from './seen-writes.mjs';
import { heldEditBatchType, heldEditInput } from './held-edit.mjs';
import { strokeCutBatchType, strokeCutInput } from './stroke-cut.mjs';
import { updateBatchLimit } from './turn-batch.mjs';
import { atomicLifecycleMessageLimit, atomicLifecycleOperations, atomicUpdateMessageLimit, atomicUpdateOperations,
  coordinate, diagramMoveOperationInput, documentMergeOperationInput, frameDropBatchInput, frameDropBatchType,
  identifier, imageSizeBatchInput, invalid, operationInput, pictogramColorOperationInput, RequestError, requireRecord, requiredText,
  richCellOperationInput, richTextOperationInput, stickyStyleBatchInput, textBackgroundOperationInput } from './validation.mjs';
import { colorBatchInput, colorBatchType } from './text-background-batch.mjs';
import { freePresenceColor } from './presence-colors.mjs';
import { startAutomaticVersions } from './versions.mjs';
import { pacedCleanup } from './paced-cleanup.mjs';

const presenceInterval = 100;
const cursorChatBusyInterval = 1000;
const cursorChatBusyNotice = JSON.stringify({
  type: 'error', code: 'cursor_chat_busy', message: 'Le chat du curseur est ouvert dans un autre onglet.',
});
const reactionCountReadsPerSecond = 8;
const laserInterval = 50;
const laserLifetime = 900;
const laserPointLimit = 24;
const laserMessageLimit = 2048;
const laserStreamLimit = 16;
/** Aperçus d’une personne retenus derrière ses propres écritures : une base lente ne les fait pas s’accumuler. */
const heldPreviewLimit = 64;
const messagesPerSecond = 120;
/** Écritures d’un compte qui attendent la base, toutes ses connexions ensemble. */
const waitingWriteLimit = 128;
/** Travail d’une page qui peut attendre, en millisecondes, selon la durée de ses dernières écritures ; avant la première, on la suppose lente. */
const waitingWorkLimit = 1000;
const supposedWriteTime = 60;
/** Écritures seules d’une page dans la file, celle qui part comprise : une seule peut durer une demi-seconde, et le tableau les joue de toute façon une à une. */
const waitingApart = 2;
/** Messages d’une page gardés derrière ses écritures : bien plus qu’un curseur pendant la plus longue attente de la base. */
/** Temps laissé aux écritures en cours avant de céder un tableau à un autre pod. */
const releaseLimit = 5000;
const inboxLimit = { messages: 6000, bytes: 8 * 1024 * 1024 };
const laserBurst = 2;
const operationInterval = 12;
/** Caractères d’un tableau encodé que le serveur garde pour les prochaines arrivées. */
const sceneCacheLimit = 6 * 1024 * 1024;
const operationBatchLimit = 128 * 1024;
const documentMergeMessageLimit = 64 * 1024;
const richTextMessageLimit = 128 * 1024;
const atomicOperationLimit = 400;
const areaOperationLimit = 2 * areaBatchLimit;
/** Deux grands groupes par seconde et par connexion : grouper, puis annuler aussitôt. */
const groupOperationLimit = 2 * groupBatchLimit;
/** Onglets d’un même compte, tous tableaux compris : chacun reçoit un tableau entier et compte son propre débit. */
const accountConnectionLimit = 40;
const lifecycleBatchKinds = new Map([['op-batch-create', 'create'], ['op-batch-delete', 'delete']]);
const richCopyBatchKinds = new Map([['op-batch-create-rich-text', 'create'], ['op-batch-delete-rich-text', 'delete'], [noteDragBatchType, 'create']]);
const richRemovalBatchKinds = new Map([
  ['op-batch-remove-with-text-formats', 'delete'],
  ['op-batch-restore-removed-with-text-formats', 'create'],
]);
const sketchCutBatchKinds = new Map([
  ['op-batch-cut-with-sketches', 'delete'],
  ['op-batch-restore-cut-with-sketches', 'create'],
]);
const gridCutBatchType = 'op-batch-cut-grid-areas';
const gridCopyBatchKinds = new Map([['op-batch-create-grid-areas', 'create'], ['op-batch-delete-grid-areas', 'delete'], [gridCutBatchType, 'delete']]);
const heartbeatInterval = 25_000;
const sessionCheckInterval = 5_000;
/** Moins que le contrôle de présence : une liaison retenue doit pouvoir répondre. */
const longestHold = 20_000;
const ephemeralBufferLimit = 256 * 1024;
const ephemeralBackpressure = Symbol('ephemeralBackpressure');
const durableBufferLimit = 8 * 1024 * 1024;
/** Une manche privée pleine, avec ses autres notes. */
const sharedLimit = 48 * 1024 * 1024;
/** Attente la plus longue entre deux parts d’une révélation, quand une liaison lente n’a pas fini de recevoir. */
const revealPauseMs = 250;
/** Une révélation en compte des dizaines de parts : à chacune, tous ses auteurs reliraient leur manche. */
const revealNewsMs = 500;
const callTypes = new Set(['call-start', 'call-join', 'call-leave', 'call-signal', 'call-screen', 'call-group-screen']);

function rejectUpgrade(socket, status, reason) {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export function publicOperation(operation) {
  if (operation.gridPlace !== undefined) {
    const { gridPlace, ...applied } = operation;
    operation = applied;
  }
  operation = withoutBoardTags(operation);
  if (operation.expectedGroupId !== undefined) {
    const { expectedGroupId, ...applied } = operation;
    return applied;
  }
  if (operation.expectedTableExtras !== undefined || operation.joinedPoints || operation.joinedBlock) {
    const { expectedTableExtras, joinedPoints, joinedBlock, ...applied } = operation;
    operation = applied;
  }
  if (operation.stickyClearReactionBatchHash !== undefined || operation.stickyClearReactionContentHash !== undefined) {
    const { stickyClearReactionBatchHash, stickyClearReactionContentHash, ...applied } = operation;
    operation = applied;
  }
  if (operation.stickyStyleBatchHash !== undefined || operation.expectedStickyStyle !== undefined) {
    const { stickyStyleBatchHash, expectedStickyStyle, ...applied } = operation;
    return applied;
  }
  if (operation.connectorAttachment !== undefined) {
    const { connectorAttachment, ...applied } = operation;
    return applied;
  }
  if (operation.stickyLockBatchDigest !== undefined || operation.facilitatorLockBatch !== undefined
    || operation.facilitatorLockRequestHash !== undefined) {
    const { stickyLockBatchDigest, facilitatorLockBatch, facilitatorLockRequestHash, ...applied } = operation;
    return applied;
  }
  if (operation.expectedMindMapLink !== undefined) {
    const { expectedMindMapLink, ...applied } = operation;
    return applied;
  }
  if (operation.expectedTableFields !== undefined) {
    const { expectedText, expectedTableFields, cellFormats, patch, ...applied } = operation;
    return { ...applied, patch: tableObjectPatch(patch) };
  }
  if (operation.expectedText !== undefined || operation.expectedImageAlt !== undefined || operation.expectedTags !== undefined || operation.expectedCardDates !== undefined
    || operation.expectedCardDetails !== undefined || operation.expectedFrameLayout !== undefined || operation.expectedPrototypeTargetId !== undefined
    || operation.expectedConnectionStyle !== undefined || operation.expectedConnectionStyleHash !== undefined || operation.connectionStyleBatchHash !== undefined
    || operation.expectedPrototypeBranch !== undefined || operation.expectedPrototypeRevision !== undefined || operation.prototypeBranchVersion !== undefined
    || operation.expectedDocumentRevision !== undefined || operation.stickyFillBatchHash !== undefined || operation.stickyClearBatchHash !== undefined
    || operation.stickyTextSizeBatchHash !== undefined || operation.stickyTypographyBatchHash !== undefined
    || operation.stickyTagsBatchHash !== undefined || operation.stickyAppearanceBatchHash !== undefined || operation.mindMapStyleBatchHash !== undefined) {
    const { expectedText, expectedImageAlt, expectedTags, expectedCardDates, expectedCardDetails, expectedFrameLayout, expectedPrototypeTargetId,
      expectedPrototypeBranch, expectedPrototypeRevision, prototypeBranchVersion, expectedDocumentRevision, expectedConnectionStyle, expectedConnectionStyleHash,
      connectionStyleBatchHash,
      stickyFillBatchHash, stickyTextSizeBatchHash, stickyTypographyBatchHash, stickyTagsBatchHash, stickyAppearanceBatchHash, stickyClearBatchHash, mindMapStyleBatchHash, ...applied } = operation;
    return applied;
  }
  if (operation.expectedCreatedRevision !== undefined) {
    const { expectedCreatedRevision, ...applied } = operation;
    return applied;
  }
  if (operation.expectedDiagramMove !== undefined) {
    const { expectedDiagramMove, ...applied } = operation;
    return applied;
  }
  return operation;
}

/** Ces lots se jugent aussi sur l’atelier en cours, que seule la salle connaît. */
const knowsLiveWorkshop = new Set(['applyStickyClearBatch', 'applyMindMapRichFontBatch', 'applyStickyRichFontBatch', 'applyObjectRichFontBatch', 'applyStickyStyleBatch']);

function publicCommit(commit) {
  if (!commit.tableFields?.rowLayout) return commit;
  const { rowLayout, ...tableFields } = commit.tableFields;
  // T212 clients use the field state as an edit guard. The new sibling is safe for them to ignore.
  return { ...commit, tableFields, tableRowLayout: rowLayout };
}

export function createLive(store, auth, versionOptions, allowsOrigin, allowsCalls, sharedPresentationOptions,
  organizationSsoNow = Date.now, issueTurnCredentials, allowsBoardNoteGrants, groupCanvasWrites = false, groupCalls, visitorComments, visitorPresence, visitorAudience, commentRate = () => {}, desks = createBoardDesks({ store }), pods, relay = () => undefined, rightsEpoch = () => 0) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024, perMessageDeflate: false });
  const rooms = new Map();
  const sessions = new Map();
  const connectedUsers = new Map();
  /** Ouvertures en cours de lecture, par compte. */
  const opening = new Map();
  const openBoard = createOpenings(desks);
  const readSession = createSessionReads(desks);
  let closing = false;
  const encodeSnapshot = createLiveSnapshotEncoder();
  const organizationSsoActive = store.organizationSsoActive === true;
  const canvasWriteGroupEnabled = groupCanvasWrites === true;
  /** Gestes d’un même envoi : peu quand il occupe ce fil, davantage quand un poste s’en charge. */
  const groupLimit = () => desks.parallel ? canvasCommitLimit : 32;
  /** Salles dont des gestes groupés attendent leur envoi. */
  const waitingRooms = new Set();
  /** Derniers objets encodés de quelques tableaux : une arrivée ne les demande qu’une fois par révision. */
  const scenes = new Map();
  // Une lecture à un instant donné ne change rien pour personne : seules les écritures de ce fil attendent les postes.
  if (canvasWriteGroupEnabled) store.setCanvasWriteBarrier(mode => { if (mode !== 'DEFERRED' || !desks.parallel) flushCanvasWrites(); });
  store.onDatabaseWrite?.(() => settleDesks());
  const ssoCloseReason = 'Organization verification required';

  function closeExpiredSso(client) {
    if (client.closed || client.accessRevoked) return;
    // Sending can run inside a broadcast traversal. Fence delivery before detaching.
    client.accessRevoked = true;
    queueMicrotask(() => disconnect(client, ssoCloseReason, 1008, false));
  }

  function leaseCurrent(client) {
    if (!client.ssoLease || client.ssoLease.validUntil > organizationSsoNow()) return true;
    closeExpiredSso(client);
    return false;
  }

  function setSsoLease(client, lease) {
    if (client.ssoLease?.validUntil === lease?.validUntil) {
      client.ssoLease = lease;
      return;
    }
    clearTimeout(client.ssoTimer);
    client.ssoLease = lease;
    if (!lease) return;

    function schedule() {
      if (!leaseCurrent(client) || client.closed) return;
      client.ssoTimer = setTimeout(schedule, Math.max(1, lease.validUntil - organizationSsoNow())).unref();
    }
    schedule();
  }

  /**
   * Retard d’un client, sans compter le contenu complet que le serveur vient de lui remettre : un tableau chargé de photos le dépasse à lui seul.
   * Un seul est excusé à la fois : un client qui ne lit plus est coupé au lieu d’empiler des tableaux entiers.
   */
  function lagging(client) {
    return client.socket.bufferedAmount - (client.snapshotBytes ?? 0) > durableBufferLimit;
  }

  /** `opening` : ce qu’un poste vient de lire pour cette arrivée, session et accès compris (live-opening.mjs). */
  function sendSnapshot(client, snapshot, opening) {
    const remaining = client.ssoLease ? Math.floor(client.ssoLease.validUntil - organizationSsoNow()) : undefined;
    if (remaining !== undefined && remaining <= 0) return closeExpiredSso(client);
    // La page efface ses aperçus à chaque état complet : elle les reçoit de nouveau ensuite.
    if (client.typingPreviews) client.room.typingPending.add(client);
    if (client.objectMotions) client.room.motionPending.add(client);
    const richText = client.richTextSupported;
    if (!opening && (richText || client.textBackgrounds) && (!hasPresentationSession(client) || !workshopRights(client))) {
      return disconnect(client, 'Board access ended');
    }
    const extras = opening?.extras ?? openingExtras(store, client.boardId, client, snapshot);
    const content = { type: 'snapshot', ...snapshot, tableFieldEdits: true, tableLookEdits: true, tableRowFormulas: true, tableRowRelations: true,
      ...(client.canvasBounds && { canvasBounds: extras.canvasBounds }),
      ...(client.canvasCenter && { canvasCenter: true }),
      ...(client.boardSettings && { boardSettings: extras.boardSettings }),
      ...(client.colorBatches && { colorBatches: true }),
      ...(client.textBackgrounds && { textBackgroundEdits: true, textBackgrounds: extras.textBackgrounds }),
      nativeTableFieldArchive: true, facilitatorLockShapes: true, connectedShapeActions: true, connectorDropActions: true, connectorDropLines: true, lineEndRelease: true, areaBatches: true, groupBatches: true, largeScenes: true, privateWrites: true, areaRemovals: true, areaGrids: true, areaLayouts: true, gridNoteEdits: true, gridAreaRemovals: true, gridAreaOthers: true, gridAreaBlocks: true, areaLockedContent: true, areaLockedPicks: true, tableContents: true, connectorCells: true, planners: true, tableViews: true, dynamicTables: true, tableColumns: true, largeTables: true, connectorStepActions: true, pasteChanges: true, strokeCuts: true, objectHolds: true, seenWrites: true, operationLists: true, turnBatches: true, scaleBatches: true,
      stickyTagBatches: true,
      commentPlaces: true,
      stickyAppearanceBatches: true,
      connectorAttachmentActions: true, diagramMoves: true, documentMerges: true,
      contentLibrary: true,
      templates: true,
      fileTiles: true,
      imageCropActions: true,
      ...(client.pictogramColorPrincipal && { pictogramColors: true, iconLibrary: true, croppedIcons: true }),
      ...(client.stickyLockBatches && { stickyLockBatches: true }),
      ...(client.selectionLockBatches && { selectionLockBatches: true }),
      ...(client.facilitatorLockBatches && { facilitatorLockBatches: true }),
      ...(client.facilitatorLockV3Release && store.facilitatorLockV3ReleaseSupported() && { facilitatorLockV3Release: true }),
      ...(client.facilitatorLockV3Placement && store.facilitatorLockV3PlacementSupported() && { facilitatorLockV3Placement: true }),
      ...(client.parentAreas && { parentAreas: true }),
      ...(client.parentAreas && { parentAreaObjects: true }),
      ...(client.parentAreaOutline && { parentAreaOutline: true }),
      ...(client.stickyUnlockAll && { stickyUnlockAll: true }),
      ...(client.imageSizeBatches && { imageSizeBatches: true }),
      ...(client.textResize && { textResize: true }),
      ...(client.stickyClearBatches && { stickyClearBatches: true, stickyClearLook: true, stickyContentSwap: true }),
      ...(client.stickyStyleBatches && { stickyStyleBatches: true }),
      ...(client.mindMapStyleBatches && { mindMapStyleBatches: true }),
      ...(client.mindMapBranchStyles && { mindMapBranchStyles: true }),
      ...(client.mindMapRichFontBatches && { mindMapRichFontBatches: true }),
      ...(client.stickyRichFontBatches && { stickyRichFontBatches: true }),
      ...(client.objectRichFontBatches && { objectRichFontBatches: true, richMarkBatches: true }),
      ...(client.connectionStyleBatches && { connectionStyleBatches: true }),
      ...(client.layerStepBatches && { layerStepBatches: true }),
      ...(client.followControls && { followControls: true, reactionPolicy: true }),
      ...(client.typingPreviews && { typingPreviews: true }),
      ...(client.objectMotions && { objectMotions: true }),
      ...(client.reactionBursts && { reactionBursts: true }),
      ...(client.tableIndependentCopyPrincipal && { tableIndependentCopies: true }),
      ...(client.tableIndependentCopyPrincipal && client.tableIndependentCopyBatches && { tableIndependentCopyBatches: true }),
      prototypeBranchAnd: true, largeText: true,
      objectTypeConversions: true, shapeRotation: true, labelRotation: true, shapeLinkChoices: true, drawingChoices: true, handRoutes: true,
      ...(client.presentationOutline && { presentationOutline: true }),
      ...(client.presentationOutlineOrder && { presentationOutlineOrder: true }),
      ...(client.outlineCovers && { outlineCovers: extras.outlineCovers }),
      ...(client.presentationOutlineParagraphs && { presentationOutlineParagraphs: true }),
      ...(client.presentationOutlineFrames && { presentationOutlineFrames: true, presentationOutlineObjects: true, presentationOutlineSketches: true }),
      ...(client.presentationOutlineFocus && { presentationOutlineFocus: true }),
      ...(client.presentationOutlineParagraphFocus && { presentationOutlineParagraphFocus: true }),
      ...(client.presentationOutlineFrameFocus && { presentationOutlineFrameFocus: true }),
      ...(client.presentationPlan && { presentationPlan: true }),
      ...(client.presentationOutlineFrameVeil && { presentationOutlineFrameVeil: true }),
      ...(client.objectShapeConversions && { objectShapeConversions: true }),
      ...(client.objectShapeConversionTargets && { objectShapeConversionTargets: true }),
      ...(client.objectShapeParagraphs && { objectShapeParagraphs: true }),
      ...(client.noteConversionReleases && { noteConversionReleases: true }),
      ...(client.objectConversionLooks && { objectConversionLooks: true, conversionTextSize: true, conversionNoteFormats: true }),
      ...(client.gridAreaCopy && { gridAreaCopyBatches: true }),
      ...(client.gridAreaCut && { gridAreaCutBatches: true }),
      ...(client.workshopTools && { workshopTools: extras.workshopTools }),
      ...(client.workshopShapeCopy && { workshopShapeCopy: true }),
      ...(client.workshopShapeBatch && { workshopShapeBatch: true }),
      ...(client.workshopShapeBatchMixed && { workshopShapeBatchMixed: true }),
      ...(client.workshopShapePaste && { workshopShapePaste: true }),
      ...(client.richCopy && { noteDragCopies: true }),
      ...(client.objectDragCopies && { objectDragCopies: true }),
      ...(client.stickySketchClipboard && { stickySketchClipboard: true }),
      ...(client.stickyReactions && { stickyReactions: true }),
      ...(client.stickyReactions && client.stickyReactionNames && store.stickyReactions.namesAvailable && { stickyReactionNames: true }),
      ...(client.stickyReactionCountsPrincipal && { stickyReactionCounts: true, stickyReactionCountsLimit, stickyReactionToggle: true }),
      ...(client.nativeObjectEditors && { nativeObjectEditors: true }),
      ...(client.nativeObjectInformation && { nativeObjectInformation: true }),
      ...(client.objectEditors && { objectEditors: true }),
      ...(client.noteEditors && { noteEditorBadges: extras.noteEditorBadges, stickyInformation: true }),
      ...(client.objectActivity && { objectActivity: true }),
      boardNoteGrants: client.noteGrantsAvailable ? snapshot.boardNoteGrants : undefined,
      ...(richText && { richText: { version: 1, labelTypes: client.richTextFeatures.shapeLabels
        ? [...editableRichTextLabelTypes, ...richTextShapeLabelTypes] : editableRichTextLabelTypes,
        ...(client.richTextFeatures.lists && { lists: true }), ...(client.richTextFeatures.links && { links: true }),
        ...(client.richTextFeatures.highlights && { highlights: true }),
        ...(client.richTextFeatures.cells && { cells: true }),
        ...(client.richTextFeatures.cellLists && { cellLists: true }),
        ...(client.richTextFeatures.cellLinks && { cellLinks: true }),
        ...(client.richCopy && { createBatch: true, deleteBatch: true }) },
      textFormats: extras.textFormats }),
      ...(client.richTextFeatures.cells && { tableTextFormats: extras.tableTextFormats
        .flatMap(({ objectId, format }) => {
          const projected = projectTableRichCellFormat(format, client.richTextFeatures);
          return projected ? [{ objectId, format: projected }] : [];
        }) }),
      ...(copiesTables(client) && { tableLayouts: extras.tableLayouts }),
      ...(client.presentationCommentPosting && client.presentationVeil && { presentationIdle: !client.room.sharedPresentation }),
      ...(client.tab && { breakoutIdle: !client.room.breakoutSession }),
      organizationProofRemainingMs: remaining };
    sendWhole(client, opening?.scene ? snapshotParts(content, opening.scene) : encodeSnapshot(content));
  }

  /** Un contenu lourd mais unique, que le serveur vient de remettre : il n’est pas un retard de ce client. */
  function sendWhole(client, content) {
    if (client.snapshotQueued) return send(client, content);
    client.snapshotQueued = Boolean(sendExcused(client, content, () => { client.snapshotQueued = false; }));
  }

  /** Un contenu lourd dont tous reçoivent les mêmes octets : chaque part s’ajoute à ce que ce client n’a pas à rattraper, jusqu’à `sharedLimit`. */
  function sendShared(client, content) {
    if ((client.snapshotBytes ?? 0) > sharedLimit) return send(client, content);
    sendExcused(client, content);
  }

  /** Parti du serveur, ce contenu n’excuse plus que lui-même : un autre peut encore attendre derrière. */
  function sendExcused(client, content, gone) {
    const queued = client.socket.bufferedAmount;
    let excused = 0;
    if (!send(client, content, false, () => { client.snapshotBytes -= excused; gone?.(); })) return;
    excused = client.socket.bufferedAmount - queued;
    client.snapshotBytes = (client.snapshotBytes ?? 0) + excused;
    return true;
  }

  /** Une révélation, images comprises : encodée une fois pour tous, comme un collage d’images. */
  function broadcastRevealed(room, operations) {
    broadcastOperationBatch(room, operations, (_room, message) => {
      const payload = Buffer.from(JSON.stringify(message));
      for (const client of room.clients) if (canReceiveContribution(client)) sendShared(client, payload);
    });
  }

  function deliveryOpen(client) {
    if (client.closed || client.accessRevoked || client.adrift || client.socket.readyState !== WebSocket.OPEN) return false;
    if (!pods || pods.alive()) return true;
    // Un pod isolé de la base ne sait plus qui a encore le droit de lire. La page aura manqué ceci : elle recommence, même si le bail revient.
    client.adrift = true;
    queueMicrotask(() => disconnect(client, 'Board moved', 1012, false));
    return false;
  }

  function canDeliver(client) {
    return deliveryOpen(client) && (!organizationSsoActive || leaseCurrent(client));
  }
  function hasPresentationSession(client) {
    return canDeliver(client) && store.sessionInfo(client.session.hash)?.user.id === client.session.user.id;
  }

  function workshopRights(client) {
    if (!organizationSsoActive) return store.access(client.boardId, client.session.user.id);
    try {
      return store.liveAccess(client.boardId, client.ssoPrincipal)?.board ?? null;
    } catch (error) {
      if (error instanceof RequestError && error.code === 'organization_sso_required') closeExpiredSso(client);
      else console.error('Canevif workshop scope:', errorName(error));
      return null;
    }
  }

  /** Le temps laissé à une page coupée pour revenir ; un essai le raccourcit. */
  const { graceMs = returnDelay } = sharedPresentationOptions ?? {};
  /** L’atelier en cours s’enregistre à mesure : le pod suivant, ou celui-ci après un redémarrage, le reprend (live-workshops.mjs). */
  const workshops = createWorkshopKeeper({
    alive: boardId => rooms.has(boardId),
    save(boardId, kind, kept, done) {
      const run = () => desks.run(boardId, 'workshop', [kind, kept], done, 'write');
      try { if (pods) pods.guard(boardId, run); else run(); } catch (error) { done(error); }
    },
    onError(boardId, error) {
      if (isLeaseLost(error)) {
        pods?.doubt();
        closeBoard(boardId);
        return true;
      }
      console.error('Canevif live workshop:', errorName(error));
      return closing;
    },
  });
  const workshopTimer = setInterval(() => {
    for (const boardId of [...rooms.keys()]) workshops.refresh(boardId);
  }, touchInterval).unref();
  const keeps = kind => ({
    keep: (room, kept, then) => workshops.keep(room.boardId, kind, kept, then),
    whenKept: (room, then) => workshops.settled(room.boardId, kind, then),
  });
  /** La salle se ferme sans que l’atelier soit fini : ses délais s’arrêtent, et la base garde de quoi le reprendre. */
  function abandonWorkshops(room) {
    presentations.abandon(room);
    breakouts.abandon(room);
  }
  /** Une salle neuve retrouve l’atelier enregistré avant que la première page reçoive le tableau : un voile est déjà posé, un curseur déjà masqué. */
  function resumeWorkshops(room, read) {
    const { boardId } = room;
    const found = read ?? store.liveWorkshops.read(boardId);
    for (const [kind, activity] of [['follow', followControl], ['presentation', presentations], ['breakout', breakouts]]) {
      // Ce qui n’est pas encore en base est plus récent que ce qu’on y a lu : une fin, ou un voile.
      const pending = workshops.pending(boardId, kind);
      const saved = pending ? pending.kept && { ...pending.kept, hostName: store.liveWorkshops.hostName(pending.kept.hostId) } : found[kind];
      if (saved) {
        const { hostName, ...kept } = saved;
        if (!pending) workshops.adopt(boardId, kind, kept);
        try { activity.resume(room, saved, Date.now()); continue; } catch (error) {
          // La base ne répond pas : l’appelant n’ouvre pas la salle. Une ligne mal formée, elle, le resterait à chaque essai.
          if (!(error instanceof TypeError)) throw error;
          console.error('Canevif live workshop:', error.name);
        }
      } else if (pending || saved === undefined) continue;
      // Illisible : une page sous voile y reste d’elle-même, et les curseurs restent masqués.
      activity.abandon?.(room);
      const hidden = kind === 'follow' ? { hostId: null, held: false, hideCursors: true } : null;
      if (hidden) followControl.resume(room, hidden, Date.now());
      workshops.keep(boardId, kind, hidden);
    }
    // Repris tard, l’atelier serait bientôt pris pour abandonné : il s’enregistre de nouveau avant de se montrer.
    workshops.refresh(boardId);
  }

  const presentations = createSharedPresentations({
    ...keeps('presentation'),
    send: sendGroupEvent, distribute: distributeGroupEvent, flushOperations,
    readDeck: store.presentationSequences.sharedDeck, readPlan: store.sharedPresentationPlan,
    isLiveRootFrame: store.presentationSequences.isLiveRootFrame,
    requireFreeView: client => followControl.requireFreeView(client),
    announce({ boardId }) {
      visitorPresence?.presentationChanged(boardId);
      visitorAudience?.presentationChanged(boardId);
    },
    canReceiveOutlineTarget(client) {
      return client.presentationOutlineFocus && !client.room.privateRoundActive && !client.room.breakoutSession
        && hasPresentationSession(client) && Boolean(workshopRights(client));
    },
    resolveOutlineTarget(client, id, generation, kind) {
      if (client.room.privateRoundActive || client.room.breakoutSession || !hasPresentationSession(client)) return null;
      const { user, hash } = client.session;
      const principal = client.ssoPrincipal ?? { kind: 'member', accountId: user.id, sessionHash: hash, accountPins: [user.id] };
      try { return store.resolvePresentationOutlineFocus(client.boardId, user.id, client.draftScope, id, generation, principal, kind); }
      catch (error) {
        if (error instanceof RequestError) return null;
        throw error;
      }
    },
    editorScope(client) {
      // L’animateur absent n’a plus de session à relire : seul son accès au tableau compte, et rien sous une connexion d’entreprise.
      if (client.away) {
        const rights = organizationSsoActive ? null : store.access(client.boardId, client.session.user.id);
        return rights && canEdit(rights.role) ? rights.draft_scope : null;
      }
      if (!hasPresentationSession(client)) return null;
      const rights = workshopRights(client);
      return rights && canEdit(rights.role) && rights.draft_scope === client.draftScope ? rights.draft_scope : null;
    },
    verifyEditor(client, scope) {
      if (!hasPresentationSession(client)) return disconnect(client, 'Session ended');
      const rights = workshopRights(client);
      if (!rights) return disconnect(client, client.accessRevoked ? ssoCloseReason : 'Access revoked', 1008, false);
      if (!canEdit(rights.role)) {
        presentations.detach(client);
        throw new RequestError(403, 'forbidden', 'Ce tableau est en lecture seule pour ce compte.');
      }
      if (client.room.sharedPresentation?.host === client && client.room.sharedPresentation.scope !== rights.draft_scope) {
        presentations.detach(client);
      }
      if (scope !== client.draftScope || scope !== rights.draft_scope) {
        throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
      }
    },
  }, sharedPresentationOptions);
  const breakouts = createBreakoutFrames({
    ...keeps('breakout'),
    send: sendGroupEvent,
    flushOperations,
    readDeck: store.presentationSequences.sharedDeck,
    isLiveRootFrame: store.presentationSequences.isLiveRootFrame,
    editorRole(client, scope) {
      const rights = hasPresentationSession(client) && workshopRights(client);
      if (!rights || !canEdit(rights.role)) {
        throw new RequestError(403, 'breakout_forbidden', 'Les groupes d’atelier sont réservés aux éditeurs du tableau.');
      }
      if (scope !== client.draftScope || scope !== rights.draft_scope) {
        throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
      }
      return rights.role;
    },
    editorScope(boardId, userId) {
      const rights = store.access(boardId, userId);
      return rights && canEdit(rights.role) ? rights.draft_scope : null;
    },
    canFacilitate: store.canFacilitate,
  }, { graceMs });
  function callDeadline(client) {
    if (!canDeliver(client)) return null;
    const session = store.sessionInfo(client.session.hash);
    if (session?.user.id !== client.session.user.id) return null;
    if (!organizationSsoActive) return session.expiresAt;
    try {
      const current = store.liveAccess(client.boardId, client.ssoPrincipal);
      if (!current) return null;
      setSsoLease(client, current.ssoLease);
      return Math.min(session.expiresAt, current.ssoLease?.validUntil ?? Infinity);
    } catch (error) {
      if (error instanceof RequestError && error.code === 'organization_sso_required') closeExpiredSso(client);
      else console.error('Canevif call session scope:', errorName(error));
      return null;
    }
  }

  const groupAdmissionTimers = new WeakMap();

  function watchGroupAdmission(admission, roomName) {
    const { socket: client, mediaIdentity, accountId, sessionId } = admission;
    const scope = { roomName, mediaIdentity, accountId, sessionId };
    const watch = { timer: null };
    groupAdmissionTimers.set(admission, watch);
    function check() {
      if (groupAdmissionTimers.get(admission) !== watch) return;
      const deadline = callDeadline(client);
      const now = Date.now();
      if (!Number.isSafeInteger(deadline) || deadline <= now || calls.resolveGroupAdmission(scope) !== admission) {
        calls.detach(client);
        return;
      }
      watch.timer = setTimeout(check, Math.min(0x7fffffff, deadline - now)).unref();
    }
    check();
  }

  async function sendGroupMediaTicket(admission, roomName) {
    if (!groupCalls?.issueParticipant) return;
    const { socket: client, mediaIdentity, accountId, sessionId } = admission;
    const scope = { roomName, mediaIdentity, accountId, sessionId };
    const now = Date.now();
    const lease = callDeadline(client);
    if (!Number.isSafeInteger(lease) || lease <= now) return;
    const leaseExpiresAt = Math.min(lease, now + 60_000);
    const ticket = await groupCalls.issueParticipant({ roomName, mediaIdentity, leaseExpiresAt });
    if (!ticket || typeof ticket.token !== 'string' || !ticket.token || !Number.isSafeInteger(ticket.expiresAt)
      || ticket.expiresAt > leaseExpiresAt || calls.resolveGroupAdmission(scope) !== admission || ticket.expiresAt > callDeadline(client)
      || ticket.expiresAt <= Date.now()) return;
    send(client, JSON.stringify({ type: 'call-group-media', callId: admission.generation, url: groupCalls.signalUrl,
      token: ticket.token, expiresAt: ticket.expiresAt }));
  }

  const calls = allowsCalls ? createBoardCalls({
    issueTurnCredentials,
    ...groupCalls,
    turnDeadline: callDeadline,
    onGroupAdmissionActive(admission, roomName) {
      watchGroupAdmission(admission, roomName);
      void sendGroupMediaTicket(admission, roomName).catch(() => {
        console.error('Canevif group media ticket issuance failed');
      });
    },
    onGroupAdmissionClosed(admission) {
      clearTimeout(groupAdmissionTimers.get(admission)?.timer);
      groupAdmissionTimers.delete(admission);
      groupCalls?.onGroupAdmissionClosed?.(admission);
    },
    eligible(client) {
      if (!client.callsEnabled || !canDeliver(client) || client.session.expiresAt <= Date.now()) return null;
      if (groupCalls) {
        const session = store.sessionInfo(client.session.hash);
        if (session?.user.id !== client.session.user.id || session.expiresAt <= Date.now()) return null;
        return workshopRights(client)?.role ?? null;
      }
      return store.access(client.boardId, client.session.user.id)?.role ?? null;
    },
    send(client, message) {
      if (!canDeliver(client) || client.session.expiresAt <= Date.now()) return false;
      if (message.type === 'call-status' ? lagging(client) : client.socket.bufferedAmount > ephemeralBufferLimit) {
        if (message.type === 'call-ended' || message.type === 'call-status') client.socket.terminate();
        return false;
      }
      client.socket.send(JSON.stringify(message));
      return true;
    },
    broadcast(room, message) {
      const payload = JSON.stringify(message);
      for (const client of room.clients) if (client.callsEnabled) send(client, payload);
    },
  }) : null;
  const callTimer = calls ? setInterval(() => calls.tick(), 5000).unref() : undefined;
  const automaticVersions = startAutomaticVersions(store.versions, {
    ...versionOptions, onChange: publishVersionsChanged,
  });

  function publishVersionsChanged(boardId) {
    for (const client of rooms.get(boardId)?.clients ?? []) {
      if (client.role === 'owner') send(client, '{"type":"versions-changed"}');
    }
  }

  /** Un second onglet garde la couleur du premier ; deux personnes présentes n’ont pas la même tant qu’il en reste. */
  function arrivalColor(room, userId) {
    for (const { presence } of room.clientsByUser.get(userId) ?? []) return presence.color;
    return freePresenceColor(userId, new Set([...[...room.clients].map(({ presence }) => presence.color), ...visitorPresence?.colors(room.boardId) ?? []]));
  }

  /** `returns` : la page n’a pas voulu partir et se reconnecte ; sa place dans l’atelier l’attend. */
  function detach(client, editingDeparture = true, returns = false) {
    // Une page ancienne ne dit pas son nom d’onglet : rien ne la reconnaîtrait à son retour.
    if (!client.tab) returns = false;
    if (client.closed) return;
    client.closed = true;
    visitorComments?.forget(client);
    if (client.ssoTimer) clearTimeout(client.ssoTimer);
    const { room, session } = client;
    const userId = session.user.id;
    room.clients.delete(client);
    room.presencePending.delete(client);
    calls?.detach(client);
    if (room.sharedPresentation) presentations.detach(client, returns);
    if (returns) followControl.dropped(client, Date.now());
    room.awaiting.delete(client);
    room.presenceDirty = true;
    if (canEdit(client.role) && --room.editors === 0 && editingDeparture) automaticVersions.editorDeparted(client.boardId);
    unfollow(client);
    clearLaser(client);
    room.cursorChat?.clear(client);
    room.typing?.clear(client);
    room.typingPending.delete(client);
    room.motions?.clear(userId, client);
    room.motionPending.delete(client);
    const tabs = room.clientsByUser.get(userId);
    tabs.delete(client);
    if (!tabs.size) {
      room.clientsByUser.delete(userId);
      room.dirtyViews.delete(userId);
      room.reactions.delete(userId);
      if (returns) awaitGuide(room, userId); else endFollowing(room, userId);
    } else if (client.view) {
      if (room.followers.has(userId)) room.dirtyViews.add(userId);
      visitorPresence?.viewChanged(client.boardId, userId);
    }
    if (room.breakoutSession) breakouts.detach(client, returns);
    if (!room.clients.size) {
      // Personne n’est parti exprès, ou d’autres reviennent encore d’une coupure : l’atelier les attend en base.
      const awaited = room.sharedPresentation?.host.away || room.breakoutSession?.waiting || room.follow.returning
        || (room.follow.hideCursors || room.follow.muteReactions) && !client.animator;
      if (returns || awaited) abandonWorkshops(room);
      else {
        // La dernière personne s’en va d’elle-même : l’atelier est fini.
        if (room.sharedPresentation) presentations.stop(room);
        if (room.breakoutSession) breakouts.stop(room);
        if (workshops.holds(room.boardId) || workshops.busy(room.boardId, 'follow')) workshops.keep(room.boardId, 'follow', null);
      }
      clearTimeout(room.laser?.timer);
      rooms.delete(client.boardId);
      workshops.forget(client.boardId);
      room.lease?.();
      cursorPaths.forget(client.boardId);
      livePace.forget(client.boardId);
      visitorPresence?.members(client.boardId, []);
      // Plus de salle, plus de réglage : les visiteurs restés réagissent de nouveau.
      if (room.follow.muteReactions || room.follow.reactionsMuted) visitorPresence?.muteReactions(client.boardId, false);
      visitorPresence?.typed(client.boardId, []);
      visitorPresence?.motions(client.boardId, []);
    }
    const connections = sessions.get(client.session.hash);
    connections?.delete(client);
    if (!connections?.size) sessions.delete(client.session.hash);
    const userConnections = connectedUsers.get(userId);
    userConnections?.delete(client);
    if (!userConnections?.size) connectedUsers.delete(userId);
  }

  /** Fermées avec des données encore en file : sorties de leur salle, plus rien ne les revoit. Un retrait ou un bail perdu les coupe (pod-rights.mjs). */
  const unsent = new Set();
  function cutUnsent() { for (const { socket } of unsent) if (socket.bufferedAmount) socket.terminate(); }
  /** `returns` : la page revient d’elle-même, bien que le serveur la ferme. */
  function disconnect(client, reason, code = 1008, editingDeparture = true, returns = false) {
    if (client.adrift) [reason, code] = ['Board moved', 1012];
    detach(client, editingDeparture, returns || comesBack(code));
    // Une page qui a elle-même demandé la fin lit encore sa file pendant 30 s.
    if (client.socket.readyState !== WebSocket.OPEN && !client.socket.bufferedAmount) return;
    if (client.socket.readyState !== WebSocket.OPEN && pods) return client.socket.terminate();
    // À plusieurs pods, la réponse d’un retrait n’attend pas ce qui reste en file : rien n’en part, et la page apprend pourquoi en revenant.
    if (pods && client.socket.bufferedAmount) {
      if (code === 1008 || client.adrift || !pods.alive()) return client.socket.terminate();
      unsent.add(client);
      client.socket.once('close', () => unsent.delete(client));
    }
    // À un seul pod, le motif a une seconde pour partir. Une page trop lente pour le recevoir demande au serveur ce qu’elle peut encore ouvrir.
    if (!pods && client.socket.bufferedAmount) {
      const deadline = setTimeout(() => client.socket.terminate(), 1000).unref();
      client.socket.once('close', () => clearTimeout(deadline));
    }
    client.socket.close(code, reason);
  }

  let lastLegacyBranchPayload, lastSearched, lastStyled;
  /** Le même contenu part à toute la salle : on n’y cherche qu’une fois, une révélation pouvant peser trente mégaoctets. */
  function carriesBranchStyle(message) {
    if (lastSearched?.deref() !== message) {
      lastSearched = new WeakRef(message);
      lastStyled = message.includes('"mindMapBranchStyle"');
    }
    return lastStyled;
  }
  function send(client, message, ephemeral = false, sent = undefined) {
    if (!canDeliver(client)) return;
    if (client.session.expiresAt <= Date.now()) {
      disconnect(client, 'Session expired');
      return;
    }
    const queued = client.socket.bufferedAmount;
    // Une page d’avant les styles de branche reçoit une projection : elle demande le texte entier.
    if (Array.isArray(message) && !client.mindMapBranchStyles && carriesBranchStyle(message[1])) message = message.map(String).join('');
    if (lagging(client)) {
      disconnect(client, 'Reconnect to resync', 1013);
      return;
    }
    if (ephemeral) {
      if (queued > ephemeralBufferLimit) return ephemeralBackpressure;
      if (typeof message === 'function') message = message();
    }
    if (!client.mindMapBranchStyles && !ephemeral && (typeof message === 'string' ? message.includes('"mindMapBranchStyle"') : Buffer.isBuffer(message) && carriesBranchStyle(message))) {
      if (lastLegacyBranchPayload?.source !== message) {
        lastLegacyBranchPayload = { source: message, payload: JSON.stringify(legacyMindMapBranchProjection(JSON.parse(message.toString()))) };
      }
      message = lastLegacyBranchPayload.payload;
    }
    if (Array.isArray(message)) {
      // Un seul message pour la page : rien d’autre ne peut s’écrire entre ses morceaux.
      const [envelope, scene, end] = message;
      client.socket.send(envelope, { binary: false, fin: false });
      client.socket.send(scene, { binary: false, fin: false });
      client.socket.send(end, { binary: false }, sent);
      return true;
    }
    client.socket.send(message, Buffer.isBuffer(message) ? { binary: false } : {}, sent);
    return true;
  }

  function distribute(room, payload, ephemeral = false) {
    if (!room?.clients.size) return;
    for (const client of room.clients) send(client, payload, ephemeral);
  }

  function broadcast(room, message, ephemeral = false) {
    distribute(room, JSON.stringify(message), ephemeral);
  }

  function canReceiveContribution(client, permits) {
    if (!organizationSsoActive) return !permits || permits(client.role);
    if (!canDeliver(client)) return false;
    try {
      const current = store.liveAccess(client.boardId, client.ssoPrincipal);
      return Boolean(current && (!permits || permits(current.board.role)));
    } catch (error) {
      if (error instanceof RequestError && error.code === 'organization_sso_required') closeExpiredSso(client);
      else console.error('Canevif contribution scope:', errorName(error));
      return false;
    }
  }

  function broadcastContribution(room, message) {
    if (!room?.clients.size) return;
    if (!organizationSsoActive) return broadcast(room, message);
    const payload = JSON.stringify(message);
    for (const client of room.clients) if (canReceiveContribution(client)) send(client, payload);
  }

  function broadcastNoteStyleReset(room, message, capability = 'noteStyleResets') {
    const payload = JSON.stringify(message);
    for (const client of room.clients) {
      if (!canReceiveContribution(client)) continue;
      if (capability && client[capability]) {
        send(client, payload);
        continue;
      }
      try {
        const snapshot = store.snapshot(client.boardId, client.session.user.id, { includeWorkshopTimer: true }, client.ssoPrincipal);
        sendSnapshot(client, snapshot);
      } catch (error) {
        if (error instanceof RequestError && error.code === 'organization_sso_required') closeExpiredSso(client);
        else if (error instanceof RequestError && (error.status === 403 || error.status === 404)) disconnect(client, 'Access revoked', 1008, false);
        else {
          console.error('Canevif note style refresh:', errorName(error));
          disconnect(client, 'Reconnect to resync', 1013);
        }
      }
    }
  }

  function sendGroupEvent(client, payload) {
    if (!canReceiveContribution(client)) return false;
    return send(client, payload);
  }

  function distributeGroupEvent(room, payload) {
    if (!organizationSsoActive) return distribute(room, payload);
    for (const client of room?.clients ?? []) sendGroupEvent(client, payload);
  }

  function publishNotifications(userIds, boardId) {
    if (!userIds) return;
    const hint = '{"type":"notifications-changed"}';
    for (const userId of userIds) sendToUser(userId, hint, boardId);
  }

  function sendToUser(userId, payload, boardId) {
    for (const client of connectedUsers.get(userId) ?? []) {
      if (organizationSsoActive) {
        if (!boardId || !canDeliver(client)) continue;
        try {
          if (!store.mayReceiveBoardHint(boardId, client.ssoPrincipal)) continue;
        } catch (error) {
          // The triggering write may already be committed. Drop the hint if its scope cannot be established.
          console.error('Canevif notification scope:', errorName(error));
          continue;
        }
      }
      send(client, payload);
    }
  }

  function publishAccountHint(userId, type) {
    const message = JSON.stringify({ type });
    for (const client of connectedUsers.get(userId) ?? []) send(client, message);
  }

  function unfollow(client) {
    const { room, following: userId } = client;
    if (!userId) return;
    const followers = room.followers.get(userId);
    followers?.delete(client);
    if (!followers?.size) room.followers.delete(userId);
    client.following = null;
    followControl.followersChanged(client, userId);
  }

  function sendFollowEnded(client, userId, reason) {
    send(client, JSON.stringify({ type: 'follow-ended', userId, ...(client.followControls && { reason }) }));
  }

  function endFollowing(room, userId, reason = 'left') {
    visitorPresence?.release(room.boardId, userId, reason);
    forgetAwaited(room, reason, awaiting => awaiting.userId === userId);
    const followers = room.followers.get(userId);
    if (!followers) return;
    room.followers.delete(userId);
    followControl.followingEnded(room, userId);
    for (const follower of followers) {
      follower.following = null;
      sendFollowEnded(follower, userId, reason);
    }
  }

  /** Celui que l’on suit revient peut-être : ses abonnés gardent leur vue et le retrouvent à son retour. Les visiteurs suivent leur propre règle. */
  function awaitGuide(room, userId) {
    visitorPresence?.release(room.boardId, userId, 'left');
    const followers = room.followers.get(userId);
    room.followers.delete(userId);
    for (const follower of followers ?? []) {
      follower.following = null;
      awaitReturn(follower, userId);
    }
  }
  function awaitReturn(client, userId) {
    client.awaiting = { userId, until: Date.now() + graceMs };
    client.room.awaiting.add(client);
  }
  function forgetAwaited(room, reason, concerns) {
    for (const client of [...room.awaiting]) {
      const { awaiting } = client;
      if (!concerns(awaiting)) continue;
      room.awaiting.delete(client);
      client.awaiting = undefined;
      sendFollowEnded(client, awaiting.userId, reason);
    }
  }

  // Un mode privé ou un vote rend à chacun sa navigation. La liste des abonnés ne dit donc plus qui bouge, ni quand.
  function pauseFollowing(room) {
    room.dirtyViews.clear();
    forgetAwaited(room, 'paused', () => true);
    for (const userId of [...room.followers.keys()]) endFollowing(room, userId, 'paused');
  }

  function latestView(room, userId) {
    if (visitorPresence?.has(room.boardId, userId)) return visitorPresence.view(room.boardId, userId);
    const guide = followControl.holdingTab(room, userId);
    if (guide?.view) return guide.view;
    let latest;
    for (const tab of room.clientsByUser.get(userId) ?? []) {
      if (tab.view && (!latest || tab.viewSequence > latest.viewSequence)) latest = tab;
    }
    return latest?.view;
  }

  /** L’heure du geste suit une vue qui vient de changer, quand la page l’a donnée. Celle d’une vue déjà ancienne ferait croire à un réseau lent. */
  const followMessage = (userId, view) => JSON.stringify({ type: 'follow-view', userId, view, ...(viewTimes.has(view) && { at: viewTimes.get(view) }) });

  const followedBy = room => userId => [...[...room.clientsByUser.get(userId) ?? []].flatMap(({ following }) => following ?? []),
    ...visitorPresence?.following(room.boardId, userId) ?? []];

  /** `resume` : la page suivait déjà cette personne avant une coupure ; si elle n’est pas encore revenue, on l’attend. */
  function follow(client, target, resume = false) {
    const userId = target === null ? null : identifier(target);
    const { room, session } = client;
    room.awaiting.delete(client);
    client.awaiting = undefined;
    if (client.following === userId) return;
    unfollow(client);
    if (userId === null) return;
    if (followControl.paused(client)) return sendFollowEnded(client, userId, 'paused');
    if (!room.clientsByUser.has(userId) && !visitorPresence?.has(room.boardId, userId)) return resume ? awaitReturn(client, userId) : sendFollowEnded(client, userId, 'left');
    if (startsCycle(session.user.id, userId, followedBy(room))) return sendFollowEnded(client, userId, 'cycle');
    let followers = room.followers.get(userId);
    if (!followers) {
      followers = new Set();
      room.followers.set(userId, followers);
    }
    followers.add(client);
    client.following = userId;
    followControl.followersChanged(client, userId);
    const view = latestView(room, userId);
    if (view) send(client, JSON.stringify({ type: 'follow-view', userId, view }), true);
  }

  function updateView(client, input, at) {
    const view = followedView(requireRecord(input));
    // La vue d’une personne montrerait où elle écrit ; rien n’en est gardé pour la suite.
    if (client.room.privateRoundActive) return;
    if (at !== undefined) viewTimes.set(view, at);
    client.view = view;
    client.viewSequence = ++client.room.viewSequence;
    const userId = client.session.user.id;
    if (client.room.followers.has(userId)) {
      client.room.dirtyViews.add(userId);
      livePace.soon(client.boardId, 'views');
    }
    if (visitorPresence?.viewChanged(client.boardId, userId)) livePace.soon(client.boardId, 'views');
  }

  function receiveReaction(client, input, time) {
    if (!canComment(client.role)) throw new RequestError(403, 'forbidden', 'Ce rôle permet de voir les réactions du tableau.');
    const reaction = liveReactionInput(input);
    if (followControl.reactionsClosed(client)) throw new RequestError(409, 'reactions_closed', 'L’animation a coupé les réactions.');
    const { room, session: { user } } = client;
    // Elle porte un nom : un applaudissement au moment d’écrire désignerait son auteur.
    if (room.privateRoundActive) throw new RequestError(403, 'reactions_paused', 'Les réactions sont suspendues pendant le mode privé.');
    const pace = paceReaction(room.reactionTimes.get(user.id), reaction.kind, time);
    if (!pace) {
      throw new RequestError(429, 'reaction_rate_limited', 'Patientez avant de réagir de nouveau.');
    }
    if (room.reactions.size >= liveReactionLimits.waiting) throw new RequestError(429, 'reaction_rate_limited', 'Les réactions sont nombreuses. Réessayez dans un instant.');
    room.reactionTimes.set(user.id, pace);
    room.reactions.set(user.id, { id: randomUUID(), userId: user.id, name: user.name, ...reaction });
  }

  function notifyStickyReactions(client) {
    if (client.stickyReactionObject && hasPresentationSession(client) && store.canReceiveStickyReactions(workshopRights(client))) {
      send(client, JSON.stringify({ type: 'sticky-reactions-changed', objectId: client.stickyReactionObject }));
    }
  }

  function scheduleLaserFlush(room) {
    const laser = room.laser;
    // Le premier tracé part tout de suite ; les suivants gardent leur intervalle.
    laser.timer ??= setTimeout(() => flushLaser(room), Math.max(0, Math.ceil(laserInterval - (performance.now() - (laser.sentAt ?? -Infinity))))).unref();
  }

  function clearLaser(client, time = Date.now()) {
    const { room, session: { user } } = client;
    const laser = room.laser;
    const stream = laser?.streams.get(user.id);
    if (stream?.client !== client) return;
    if (stream.visibleUntil > time && room.clients.size) {
      laser.cleared.add(stream.id);
      scheduleLaserFlush(room);
    }
    stream.client = null;
    stream.id = null;
    stream.pending = [];
    stream.visibleUntil = 0;
  }

  function pruneLaserStreams(laser, time) {
    for (const [userId, stream] of laser.streams) {
      const retention = stream.client ? laserLifetime : laserBurst * laserInterval;
      if (stream.visibleUntil <= time && time - stream.updatedAt >= retention) laser.streams.delete(userId);
    }
  }

  function receiveLaser(client, input, byteLength, time, at) {
    requireFacilitator(client, 'Seules les personnes qui animent le tableau utilisent le pointeur laser.');
    const { points } = input;
    if (byteLength > laserMessageLimit || !Array.isArray(points) || points.length < 1 || points.length > laserPointLimit) {
      throw invalid('Traînée du pointeur invalide.');
    }
    const path = points.map(point => {
      const { x, y } = requireRecord(point);
      return { x: coordinate(x), y: coordinate(y) };
    });
    const { room, session: { user } } = client;
    if (room.privateRoundActive) return;
    const laser = room.laser ??= { streams: new Map(), cleared: new Set(), timer: null };
    pruneLaserStreams(laser, time);
    let stream = laser.streams.get(user.id);
    if (!stream) {
      if (laser.streams.size >= laserStreamLimit) return;
      stream = { client: null, id: null, pending: [], visibleUntil: 0, credits: laserBurst, updatedAt: time };
      laser.streams.set(user.id, stream);
    }
    if (stream.client && stream.client !== client) return;
    const credits = Math.min(laserBurst, stream.credits + (time - stream.updatedAt) / laserInterval);
    if (credits < 1) {
      if (stream.client !== client) return;
      const latest = stream.pending.at(-1);
      if (latest) {
        const end = latest.points.at(-1);
        if (end.x !== path[0].x || end.y !== path[0].y) return;
        latest.points = [...latest.points, ...path.slice(1)].slice(-laserPointLimit);
        latest.time = time;
        latest.at = at;
      } else stream.pending.push({ points: path, time, at });
      scheduleLaserFlush(room);
      return;
    }
    stream.credits = credits - 1;
    stream.updatedAt = time;
    stream.client = client;
    stream.id ??= randomUUID();
    if (stream.pending.length === laserBurst) stream.pending.shift();
    stream.pending.push({ points: path, time, at });
    scheduleLaserFlush(room);
  }

  function flushLaser(room) {
    const laser = room.laser;
    if (!laser) return;
    laser.timer = null;
    if (laser.cleared.size) {
      const ids = Array.from(laser.cleared);
      laser.cleared.clear();
      broadcast(room, { type: 'laser-clear', ids }, true);
      visitorPresence?.laserCleared(room.boardId, ids);
    }
    const time = Date.now();
    pruneLaserStreams(laser, time);
    const trails = [];
    for (const [userId, stream] of laser.streams) {
      if (!stream.pending.length) continue;
      const { client, id, pending } = stream;
      if (client.session.expiresAt <= time) {
        disconnect(client, 'Session expired');
        continue;
      }
      stream.pending = [];
      for (const frame of pending) {
        if (time - frame.time >= laserLifetime) continue;
        stream.visibleUntil = time + laserLifetime;
        trails.push({ id, userId, color: client.presence.color, points: frame.points, ...(frame.at !== undefined && { at: frame.at }) });
      }
    }
    if (!trails.length) return;
    laser.sentAt = performance.now();
    broadcast(room, { type: 'laser', trails }, true);
    visitorPresence?.laser(room.boardId, trails);
  }

  function flushViews(room) {
    if (!room.dirtyViews.size) return;
    const dirty = [...room.dirtyViews];
    room.dirtyViews.clear();
    for (const userId of dirty) {
      const followers = room.followers.get(userId);
      if (!followers?.size) continue;
      const view = latestView(room, userId);
      if (!view) continue;
      const message = followMessage(userId, view);
      for (const follower of followers) send(follower, message, true);
    }
  }

  function flushOperations(room) {
    if (!room?.operations.length) return;
    const operations = room.operations;
    room.operations = [];
    room.operationBytes = 0;
    const payload = operations.length === 1
      ? `{\"type\":\"op\",${operations[0].slice(1)}`
      : `{\"type\":\"ops\",\"operations\":[${operations.join(',')}]}`;
    // Share encoded bytes across recipients, retaining the text framing in send().
    distribute(room, Buffer.from(payload, 'utf8'));
  }

  function refreshSharedPresentation(room, commits) {
    if (!room.sharedPresentation) return;
    try { presentations.sceneChanged(room, commits); }
    catch (error) {
      console.error('Canevif shared presentation:', errorName(error));
      presentations.stop(room);
    }
  }

  /** La modification est déjà enregistrée : une relecture qui échoue arrête la présentation, sans la faire passer pour refusée. */
  function refreshSharedOutline(room) {
    try { presentations.outlineChanged(room); }
    catch (error) {
      console.error('Canevif shared presentation:', errorName(error));
      presentations.stop(room);
    }
  }

  function refreshBreakouts(room, commits) {
    try { breakouts.sceneChanged(room, commits); }
    catch (error) {
      console.error('Canevif breakout groups:', errorName(error));
      breakouts.stop(room);
    }
  }

  function publishVisitorCommits(boardId, commits) {
    const room = rooms.get(boardId);
    const clears = ({ op }) => op.kind === 'update' && Object.entries(op.patch)
      .some(([field, value]) => value === null && !['frameParentId', 'fromId', 'toId'].includes(field));
    const operations = commits.map(({ op, revision, userId }) => ({ op, revision, userId }));
    if (commits.some(clears)) return broadcastOperationBatch(room, operations, (target, message) => broadcastNoteStyleReset(target, message, null));
    const formatted = commits.filter(({ textFormat }) => textFormat !== undefined);
    const painted = commits.filter(({ returnedBackground }) => returnedBackground);
    if (!formatted.length && !painted.length) return broadcastOperationBatch(room, operations, broadcastContribution);
    const shapes = formatted.filter(({ objectType }) => richTextShapeLabelTypes.includes(objectType)).map(({ op }) => op.objectId);
    broadcastRichBatch(room, operations, formatted.map(({ op, textFormat }) => ({ objectId: op.objectId ?? op.object.id, format: textFormat })),
      false, false, new Set(shapes), [], painted.length ? new Map(painted.map(({ op, returnedBackground }) => [op.object.id, returnedBackground])) : undefined);
  }

  function publishPresentationOutline(boardId, metadata) {
    const room = rooms.get(boardId);
    const message = JSON.stringify({ type: metadata ? `presentation-outline-${metadata}-changed` : 'presentation-outline-changed' });
    for (const client of room?.clients ?? []) {
      if (client.presentationOutline && canDeliver(client) && canReceiveContribution(client)) send(client, message);
    }
    if (room && !metadata) refreshSharedOutline(room);
  }

  function publishOutlineCovers(boardId, covers) {
    visitorAudience?.presentationChanged(boardId);
    const message = JSON.stringify({ type: 'presentation-outline-covers-changed', covers });
    for (const client of rooms.get(boardId)?.clients ?? []) {
      if (client.outlineCovers && canDeliver(client) && canReceiveContribution(client)) send(client, message);
    }
  }

  // Avant l’objet : une étape masquée rétablie ne doit pas se montrer, même un instant.
  function announceRestoredCovers(room, operations) {
    const [client] = room.clients;
    if (!client || !operations.some(({ op }) => op.kind === 'create')) return;
    const covers = store.presentationOutline.takeRestoredCovers(client.boardId);
    if (!covers) return;
    presentations.stepRestored(room);
    // Une suppression encore en file ôterait le rideau que l’on annonce : elle part d’abord.
    flushOperations(room);
    publishOutlineCovers(client.boardId, covers);
  }

  /** Le fond d’un texte remis part avec lui, aux seules pages qui savent le peindre. */
  function painting(backgrounds) {
    const drawn = new Map();
    const paint = entry => { const color = backgrounds.get(entry.op.object?.id); return color ? { ...entry, textBackground: color } : entry; };
    return (client, payload) => {
      if (!client.textBackgrounds) return send(client, payload);
      if (!drawn.has(payload)) {
        const message = JSON.parse(payload.toString());
        drawn.set(payload, JSON.stringify(message.type === 'ops' ? { ...message, operations: message.operations.map(paint) } : paint(message)));
      }
      return send(client, drawn.get(payload));
    };
  }

  function commitOperation(room, commit, textFormat, shapeLabel = richTextShapeLabelTypes.includes(commit.op.object?.type), richCell, backgrounds) {
    if (backgrounds && textFormat === undefined && !richCell) return broadcastRichBatch(room, [commit], [], false, false, undefined, [], backgrounds);
    const deliver = backgrounds ? painting(backgrounds) : send;
    announceRestoredCovers(room, [commit]);
    const affectsPresentation = room.sharedPresentation && presentations.affects(room, commit.op);
    const affectsBreakout = room.breakoutSession && breakouts.affects(room, commit.op);
    if (textFormat !== undefined || richCell) {
      flushOperations(room);
      const applied = { type: 'op', ...publicCommit(commit) };
      const raw = JSON.stringify(applied);
      const byCapability = new Map();
      const cellsByCapability = new Map();
      for (const client of room.clients) {
        if (client.richTextSupported) {
          if (!hasPresentationSession(client) || !workshopRights(client)) continue;
          const features = client.richTextFeatures;
          if (richCell) {
            if (!features.cells) send(client, raw);
            else {
              const isAuthor = client === richCell.author;
              const key = Number(features.cellLists) + 2 * Number(features.cellLinks) + 4 * Number(isAuthor);
              if (!cellsByCapability.has(key)) cellsByCapability.set(key, JSON.stringify({ ...applied,
                tableTextFormat: projectTableRichCellFormat(richCell.format, features),
                ...(isAuthor && { richCellPreviousRevision: richCell.previousRevision }),
              }));
              send(client, cellsByCapability.get(key));
            }
            continue;
          }
          if (shapeLabel && !features.shapeLabels) {
            send(client, raw);
            continue;
          }
          const key = Number(features.lists) + 2 * Number(features.links) + 4 * Number(features.highlights);
          let projected = byCapability.get(key);
          if (!projected) {
            projected = JSON.stringify({ ...applied, textFormat: projectEditableLabelFormat(textFormat, features) });
            byCapability.set(key, projected);
          }
          deliver(client, projected);
        } else if (canReceiveContribution(client)) deliver(client, raw);
      }
      if (affectsPresentation) refreshSharedPresentation(room, [commit]);
      if (affectsBreakout) refreshBreakouts(room, [commit]);
      return;
    }
    if (room.clients.size < 24 || affectsPresentation || affectsBreakout) {
      flushOperations(room);
      broadcast(room, { type: 'op', ...publicCommit(commit) });
      if (affectsPresentation) refreshSharedPresentation(room, [commit]);
      if (affectsBreakout) refreshBreakouts(room, [commit]);
      return;
    }
    const serialized = JSON.stringify(publicCommit(commit));
    const bytes = Buffer.byteLength(serialized);
    if (room.operationBytes + bytes > operationBatchLimit) flushOperations(room);
    if (bytes > operationBatchLimit) {
      broadcast(room, { type: 'op', ...publicCommit(commit) });
      return;
    }
    room.operations.push(serialized);
    room.operationBytes += bytes;
  }

  function broadcastOperationBatch(room, operations, publish = broadcast) {
    if (!room || !operations.length) return;
    flushOperations(room);
    announceRestoredCovers(room, operations);
    publish(room, { type: 'ops', operations: operations.map(publicCommit) });
    if (room.sharedPresentation) refreshSharedPresentation(room, operations);
    if (room.breakoutSession && operations.some(({ op }) => breakouts.affects(room, op))) refreshBreakouts(room, operations);
  }

  /** Le fond d’un texte ne part qu’aux pages qui savent le peindre, sous les mêmes droits qu’une commande seule. */
  function broadcastColors(room, message, backgrounds) {
    const plain = JSON.stringify(message);
    const painted = JSON.stringify({ ...message, operations: message.operations.map(entry => {
      const background = backgrounds.get(entry.op.id);
      return background ? { ...entry, textBackground: background.color } : entry;
    }) });
    for (const client of room.clients) {
      if (client.textBackgrounds) {
        if (hasPresentationSession(client) && workshopRights(client)) send(client, painted);
      } else if (canReceiveContribution(client)) send(client, plain);
    }
  }

  function broadcastRichBatch(room, operations, formats, shapeUpdates = false, stickyFontUpdates = false, objectFontShapes, cellFormats = [], backgrounds) {
    const deliver = backgrounds ? painting(backgrounds) : send;
    const byId = new Map(formats.map(({ objectId, format }) => [objectId, format]));
    const cellsById = new Map(cellFormats.map(({ objectId, format }) => [objectId, format]));
    broadcastOperationBatch(room, operations, (currentRoom, frame) => {
      const byCapability = new Map();
      const plain = JSON.stringify(frame);
      for (const client of currentRoom.clients) {
        if (!hasPresentationSession(client) || !workshopRights(client)) continue;
        if (!client.richTextSupported) {
          deliver(client, plain);
          continue;
        }
        const features = client.richTextFeatures;
        const grouped = Boolean(client.richCopy || (client.stickyClearBatches && operations[0].op.kind === 'update')
          || shapeUpdates && client.mindMapRichFontBatches || stickyFontUpdates && client.stickyRichFontBatches
          || objectFontShapes && client.objectRichFontBatches);
        const key = Number(features.lists) + 2 * Number(features.links)
          + 4 * Number(grouped) + 8 * Number(features.shapeLabels) + 128 * Number(features.highlights)
          + (cellsById.size && 16 * Number(features.cells) + 32 * Number(features.cellLists) + 64 * Number(features.cellLinks));
        let payloads = byCapability.get(key);
        if (!payloads) {
          const entries = frame.operations.map(entry => {
            const cells = features.cells && cellsById.get(entry.op.object?.id ?? entry.op.objectId);
            if (cells !== undefined && cells !== false) return { ...entry, tableTextFormat: projectTableRichCellFormat(cells, features) };
            if (!features.shapeLabels && (shapeUpdates || objectFontShapes?.has(entry.op.objectId) || richTextShapeLabelTypes.includes(entry.op.object?.type))) return entry;
            const format = byId.get(entry.op.object?.id ?? entry.op.objectId);
            return format === undefined ? entry : { ...entry, textFormat: projectEditableLabelFormat(format, features) };
          });
          // Encodé une fois pour tous : un contenu de plusieurs images ne se recopie pas pour chaque participant.
          payloads = (grouped ? [{ type: 'ops', operations: entries }] : entries.map(entry => ({ type: 'op', ...entry })))
            .map(message => Buffer.from(JSON.stringify(message)));
          byCapability.set(key, payloads);
        }
        for (const payload of payloads) deliver(client, payload);
      }
    });
  }

  const followControl = createFollowControl({ send, unfollow, votingOpen: boardId => store.voting.isOpen(boardId), refreshCursorChat, guests: visitorPresence,
    facilitates: ({ boardId, session }) => store.canFacilitate(boardId, session.user.id),
    keep: keeps('follow').keep, isKept: room => !workshops.busy(room.boardId, 'follow') }, { graceMs });

  const cursorPaths = createCursorPaths();
  /** Heure du geste, dite par la page et ramenée à celle du serveur. */
  const sentAt = (client, { at }) => at === undefined ? undefined : (client.stamp ??= createSenderClock())(at);
  const livePace = createLivePace({
    size: boardId => (rooms.get(boardId)?.clients.size ?? 0) + (visitorPresence?.size(boardId) ?? 0),
    flush(boardId, kinds) {
      if (kinds.has('cursors')) flushCursors(boardId);
      const room = rooms.get(boardId);
      if (kinds.has('views')) {
        if (room) flushViews(room);
        visitorPresence?.showViews(boardId);
      }
      if (room && kinds.has('motions')) flushMotions(room);
    },
  });

  const forGuests = (boardId, change) => { const room = rooms.get(boardId); return room && change(room); };
  visitorAudience?.connect(boardId => forGuests(boardId, presentations.audience));
  visitorPresence?.connect({
    view: (boardId, userId) => forGuests(boardId, room => latestView(room, userId)),
    following: (boardId, userId) => forGuests(boardId, room => [...room.clientsByUser.get(userId) ?? []].flatMap(({ following }) => following ?? [])) ?? [],
    holding: boardId => forGuests(boardId, followControl.guide),
    cursorsHidden: boardId => Boolean(rooms.get(boardId)?.follow.hideCursors || rooms.get(boardId)?.follow.cursorsHidden),
    reactionsMuted: boardId => Boolean(rooms.get(boardId)?.follow.muteReactions),
    refresh: boardId => forGuests(boardId, presencePayload),
    changed: boardId => forGuests(boardId, room => { room.presenceDirty = true; }),
    pointed: (boardId, id, cursor, before, at) => {
      forGuests(boardId, room => { room.placesDirty = true; });
      pointCursor(boardId, id, cursor, before, at);
    },
    followed: (boardId, userId) => forGuests(boardId, ({ follow }) => { follow.changed.add(userId); }),
    moved: (boardId, id, watched) => {
      const followed = forGuests(boardId, room => room.followers.has(id) && room.dirtyViews.add(id));
      if (followed || watched) livePace.soon(boardId, 'views');
    },
    followersOf: (boardId, id) => forGuests(boardId, room => [...new Set([...room.followers.get(id) ?? []].map(({ session }) => session.user.id))]) ?? [],
    left: (boardId, id, reason) => forGuests(boardId, room => endFollowing(room, id, reason)),
    reacted: (boardId, reaction) => forGuests(boardId, ({ reactions }) => { if (reactions.size < liveReactionLimits.waiting) reactions.set(reaction.userId, reaction); }),
    presentation: boardId => forGuests(boardId, presentations.audience),
    moving: (boardId, owner, source, input, at) => forGuests(boardId, room => moveObjects(room, owner, source, input, 0, at, true)),
    stilled: (boardId, owner, source) => forGuests(boardId, ({ motions }) => motions?.clear(owner, source)),
    typing: (boardId, writer, input) => forGuests(boardId, room => receiveVisitorTyping(room, writer, input)),
    typed: (boardId, writer) => forGuests(boardId, ({ typing }) => typing?.clear(writer)),
  });

  const cursorChatAllowed = client => canEdit(client.role) && !client.room.privateRoundActive && !followControl.cursorHidden(client);

  function sendCursorChatPolicy(client, publish = send) {
    const epoch = cursorChatAllowed(client) ? randomUUID() : null;
    client.cursorChatEpoch = epoch;
    publish(client, JSON.stringify({ type: 'cursor-chat-policy', epoch }));
  }

  function refreshCursorChat(client) {
    if (cursorChatAllowed(client) === Boolean(client.cursorChatEpoch)) return;
    if (client.cursorChatEpoch) {
      client.room.cursorChat?.clear(client);
      client.room.typing?.clear(client);
    }
    sendCursorChatPolicy(client);
  }

  /**
   * Aperçus et gestes gardent leur place derrière ce que la même personne enregistre : sinon la fin d’un déplacement arriverait avant la
   * place enregistrée, et l’objet reculerait un instant chez les autres.
   */
  function onceSaved(client, show) {
    if (!client.saving) show();
    else {
      // La fin d’un geste arrive en dernier : ce sont les plus anciens qui se perdent.
      if (client.afterSave.length >= heldPreviewLimit) client.afterSave.shift();
      client.afterSave.push(show);
    }
  }
  /** Une base lente ralentit qui écrit beaucoup : ses messages suivants attendent hors de la file, que le reste du serveur doit vider avant d’écrire. */
  function writesAllowed(client) {
    const tabs = connectedUsers.get(client.session.user.id)?.size || 1;
    return Math.max(1, Math.min(waitingWriteLimit / tabs, waitingWorkLimit / client.writeTime));
  }
  const standstill = createStandstill(messagesPerSecond);
  const received = createByteBudget();
  function tooMany(client) {
    const time = Date.now();
    if (time - client.messageWindow >= 1000) {
      client.messageWindow = time;
      client.messages = 0;
    }
    if (++client.messages <= messagesPerSecond || standstill.forgives(client.standstill)) return false;
    // Ce que l’autre bout a envoyé pendant une retenue arrive d’un coup.
    if (!(client.heldCredit >= 1) || performance.now() > client.heldUntil) return true;
    client.heldCredit--;
    return false;
  }
  /** Budget épuisé : ce message se traite, les suivants attendent chez l’autre bout que le budget revienne. Rien n’est perdu. */
  function hold(client, waitMs) {
    if (!waitMs || client.held || client.closed) return;
    const since = performance.now();
    client.held = setTimeout(() => {
      client.held = undefined;
      // Une courte retenue s’ajoute à la précédente, dont la file n’est pas toujours lue ; sans suite, ce crédit s’oublie.
      const now = performance.now();
      const former = now > client.heldUntil ? 0 : client.heldCredit ?? 0;
      client.heldCredit = Math.min(longestHold * messagesPerSecond / 1000, former + (now - since) * messagesPerSecond / 1000);
      client.heldUntil = now + 10_000;
      client.socket.resume();
    }, Math.min(waitMs, longestHold)).unref();
    client.socket.pause();
  }
  function intake(client, raw, binary) {
    if (tooMany(client)) return disconnect(client, 'Message limit exceeded');
    // Avant toute lecture. Un lecteur n’écrit rien : ses messages sont petits.
    const now = performance.now();
    if (canEdit(client.role)) client.editedAt = now;
    // Ce qui était en route quand le rôle a baissé compte encore comme une écriture : la page doit lire son refus.
    const weight = now - (client.editedAt ?? -Infinity) < 60_000 ? 1 : liveBytes.readerWeight;
    hold(client, received.spend(client.session.user.id, raw.length * weight));
    // Le tableau part vers un autre pod : sans accusé, la page renverra ce geste là-bas.
    if (client.room.moving) return;
    if (!client.inbox) return receive(client, raw, binary);
    client.inboxBytes += raw.length;
    if (client.inbox.length >= inboxLimit.messages || client.inboxBytes > inboxLimit.bytes) return disconnect(client, 'Message limit exceeded');
    client.inbox.push([raw, binary]);
  }
  function saving(client) {
    if (++client.saving < writesAllowed(client) && client.apart < waitingApart || client.inbox) return;
    client.inbox = [];
    client.inboxBytes = 0;
  }
  /** Hors de l’écriture en cours : un message peut demander la sienne au fil principal. */
  function readInbox(client) {
    const waiting = client.inbox;
    client.inbox = undefined;
    while (waiting.length && !client.closed) {
      const [raw, binary] = waiting.shift();
      client.inboxBytes -= raw.length;
      receive(client, raw, binary);
      if (client.inbox) { client.inbox.push(...waiting); client.inboxBytes = client.inbox.reduce((total, [{ length }]) => total + length, 0); return; }
    }
    if (client.departing && !client.saving) detach(client, true, client.returns);
  }
  /** Reprend ce qui attend, sous le bail du tableau comme un message qui arrive. */
  function resumeInbox(client) {
    const read = () => { client.reading = false; readInbox(client); };
    client.reading = true;
    setImmediate(pods ? () => pods.guard(client.boardId, read) : read);
  }
  const readsOn = client => client.inbox && !client.reading && client.saving <= writesAllowed(client) / 2 && client.apart < waitingApart;
  /** Remet ce message en tête : il se rejoue quand le crédit de la page revient, et tout ce qui le suit attend derrière lui. */
  function awaitCredit(client, raw) {
    client.inbox = [[raw, false], ...client.inbox ?? []];
    client.inboxBytes = client.inbox.reduce((total, [{ length }]) => total + length, 0);
    client.creditTimer ??= setTimeout(() => { client.creditTimer = undefined; if (!client.closed && readsOn(client)) resumeInbox(client); }, 100).unref();
  }
  /** Une page fermée juste après ses dernières écritures : celles que le serveur a déjà reçues s’enregistrent d’abord, à leur rythme. */
  function leave(client, returns) {
    client.returns = returns;
    if ((client.inbox || client.saving) && !client.closed && !client.accessRevoked) client.departing = true;
    else detach(client, true, returns);
  }
  function saved(client, writeTime) {
    client.saving--;
    if (writeTime !== undefined) client.writeTime = Math.max(1, (client.writeTime + writeTime) / 2);
    if (client.departing && !client.inbox && !client.saving) setImmediate(() => { if (!client.saving && !client.inbox) detach(client, true, client.returns); });
    if (readsOn(client)) resumeInbox(client);
    if (client.saving || !client.afterSave.length) return;
    const waiting = client.afterSave;
    client.afterSave = [];
    if (!client.closed) for (const show of waiting) show();
  }

  /** Un aperçu refusé s’ignore sans réponse : la frappe continue, et son enregistrement dira ce qui ne va pas. */
  function receiveTyping(client, input, byteLength) {
    if (!cursorChatAllowed(client) || !client.cursorChatEpoch || input.epoch !== client.cursorChatEpoch) return;
    const update = typingInput(input, byteLength);
    if (!update) return;
    client.room.typing ??= createTypingPreviews();
    client.room.typing.update(client, update, performance.now());
  }

  const visitorsMayShowTyping = room => !room.privateRoundActive && !room.follow.cursorsHidden;

  /** La frappe d’un visiteur, au débit que sa salle a déjà contrôlé : les mêmes gardes que celle d’un membre. */
  function receiveVisitorTyping(room, writer, input) {
    if (!visitorsMayShowTyping(room)) return;
    room.typing ??= createTypingPreviews();
    room.typing.update(writer, input, performance.now());
  }

  /**
   * Demande à la base ce qui peut se montrer, puis appelle `show` avec un verdict par aperçu ou geste ; undefined pour un nouveau venu.
   * Sans étape masquée, seules les écritures du fil principal peuvent cacher un objet : la réponse se lit à côté des gestes en cours
   * d’enregistrement. Avec une, elle prend son tour derrière eux.
   */
  function askPreviews(room, name, previews, asked, sent, show) {
    if (room.asking[name]) return;
    pushWrites(room, true);
    if (!asked.length) return show(() => undefined);
    room.asking[name] = true;
    const beside = room.uncovered;
    desks.run(room.boardId, name, [asked.map(sent)], (error, verdicts, stale) => {
      room.asking[name] = false;
      if (error) {
        // Sans contrôle possible, rien ne se montre.
        console.error(name === 'typing' ? 'Canevif typing previews:' : 'Canevif object motions:', errorName(error));
        previews.clearAll();
        return show(() => false);
      }
      // Une écriture seule, pendant une lecture à côté de la file, a pu remettre une étape masquée.
      if (stale || beside && !room.uncovered) return;
      room.uncovered = !verdicts.covered;
      const known = new Map(asked.map((stream, index) => [stream, verdicts.shown[index]]));
      show(stream => known.get(stream));
    }, beside ? 'loose' : 'read');
  }

  function flushTyping(room) {
    const { typing, typingPending } = room;
    if (!typing) return typingPending.clear();
    // Une écriture en attente peut cacher l’objet : elle part avant le contrôle.
    askPreviews(room, 'typing', typing, typing.asked(), ({ objectId, cell, client }) => ({ objectId, cell, visitor: client.visitor }), shows => {
      if (room.typing === typing) showTyping(room, shows);
    });
  }

  function showTyping(room, shows) {
    const { typing, typingPending } = room;
    const time = Date.now();
    const frame = typing.flush(performance.now(), stream => (stream.client.visitor ? stream.client.writes() && visitorsMayShowTyping(room)
      : !stream.client.closed && stream.client.session.expiresAt > time && cursorChatAllowed(stream.client)) && shows(stream));
    // Le texte enregistré part avant que son aperçu s’efface : il prend sa place sans que l’ancien revienne un instant.
    if (frame?.removed.length) flushOperations(room);
    const payload = frame && JSON.stringify(frame);
    let full;
    for (const client of room.clients) {
      const late = typingPending.has(client);
      if (!client.typingPreviews || !late && !payload || !canReceiveContribution(client)) continue;
      // Qui reçoit lentement saute des envois, effacements compris : tout l’état du moment les remplace dès que sa liaison se vide.
      const message = late ? () => full ??= JSON.stringify(typing.current()) : payload;
      if (send(client, message, true) === ephemeralBackpressure) typingPending.add(client);
      else typingPending.delete(client);
    }
    const reachedGuests = visitorPresence?.typed(room.boardId, typing.shown()) ?? true;
    if (typing.idle && !typingPending.size && reachedGuests) room.typing = undefined;
  }

  function moveObjects(room, owner, source, input, byteLength, at, visitor) {
    const update = !room.privateRoundActive && motionInput(input, byteLength);
    if (!update) return;
    room.motions ??= createObjectMotions();
    room.motions.update(owner, source, { ...update, ...(visitor && { visitor }) }, performance.now(), at);
    livePace.soon(room.boardId, 'motions');
  }

  /** Un geste refusé s’ignore sans réponse, comme un aperçu : son enregistrement dira ce qui ne va pas. */
  function receiveMotion(client, input, byteLength, at) {
    if (!canEdit(client.role)) return;
    // Une place refusée ne se garde pas : l’objet revient chez les autres comme chez son auteur.
    const refused = input.kept && client.refusedWrite;
    // Un refus d’avant ce geste ne dit rien de lui.
    if (input.kept || input.ids) client.refusedWrite = false;
    moveObjects(client.room, client.session.user.id, client, refused ? { ...input, kept: undefined } : input, byteLength, at);
  }

  function flushMotions(room) {
    const { motions, motionPending } = room;
    if (!motions) return motionPending.clear();
    room.motionsAskedAt = performance.now();
    askPreviews(room, 'motions', motions, motions.asked(performance.now()), ({ ids, visitor }) => ({ ids, visitor }), shows => {
      if (room.motions === motions) showMotions(room, shows);
    });
  }

  function showMotions(room, shows) {
    const { motions, motionPending } = room;
    const time = Date.now();
    const frame = motions.flush(performance.now(), stream => (stream.visitor ? stream.source.moves()
      : !stream.source.closed && stream.source.session.expiresAt > time && canEdit(stream.source.role)) && shows(stream));
    // La place enregistrée part avant que le geste s’efface, et avant le geste suivant sur le même objet.
    if (frame?.ended.length || frame?.started.length) flushOperations(room);
    const payload = frame && JSON.stringify(frame);
    let full;
    for (const client of room.clients) {
      const late = motionPending.has(client);
      if (!client.objectMotions || !late && !payload || !canReceiveContribution(client)) continue;
      const message = late ? () => full ??= JSON.stringify(motions.current()) : payload;
      if (send(client, message, true) === ephemeralBackpressure) motionPending.add(client);
      else motionPending.delete(client);
    }
    const reachedGuests = visitorPresence?.motions(room.boardId, motions.shown(), frame?.kept) ?? true;
    if (motions.idle && !motionPending.size && reachedGuests) room.motions = undefined;
  }

  function receiveCursorChat(client, input, byteLength) {
    requireEditor(client);
    const { room } = client;
    if (room.privateRoundActive) throw new RequestError(403, 'cursor_chat_paused', 'Le chat de curseur est suspendu pendant l’atelier privé.');
    if (!cursorChatAllowed(client)) throw new RequestError(403, 'cursor_chat_paused', 'Les curseurs des participants sont masqués.');
    if (input.epoch !== client.cursorChatEpoch) throw new RequestError(409, 'cursor_chat_policy_changed', 'Le chat de curseur a changé. Rouvrez le champ.');
    const update = cursorChatInput(input, byteLength);
    if (!update) return room.cursorChat?.clear(client);
    room.cursorChat ??= createCursorChat();
    const time = performance.now();
    if (room.cursorChat.update(client, update, time) === 'busy'
      && time - (client.cursorChatBusyAnnouncedAt ?? -Infinity) >= cursorChatBusyInterval) {
      client.cursorChatBusyAnnouncedAt = time;
      send(client, cursorChatBusyNotice);
    }
  }

  function presencePayload(room) {
    const peers = new Map();
    const now = Date.now();
    const proofNow = organizationSsoActive ? organizationSsoNow() : undefined;
    for (const client of room.clients) {
      // A tab can lose its lease before the asynchronous socket detach.
      if (!deliveryOpen(client) || client.session.expiresAt <= now
          || (organizationSsoActive && client.ssoLease && client.ssoLease.validUntil <= proofNow)) continue;
      const previous = peers.get(client.session.user.id);
      if (!previous || previous.changedAt < client.presence.changedAt) {
        peers.set(client.session.user.id, followControl.cursorHidden(client)
          ? { ...client.presence, x: 0, y: 0, active: false } : client.presence);
      }
    }
    const presence = Array.from(peers.values(), ({ changedAt, ...peer }) => ({
      ...peer, active: peer.active && now - changedAt < 30_000,
    }));
    visitorPresence?.members(room.boardId, presence);
    return JSON.stringify({ type: 'presence', peers: [...presence, ...visitorPresence?.guests(room.boardId) ?? []] });
  }

  /** Ce curseur vient de bouger, ou de quitter le tableau. */
  function pointCursor(boardId, id, { x, y, active }, before, at) {
    if (active) cursorPaths.point(boardId, id, x, y, at);
    else if (before) cursorPaths.gone(boardId, id);
    else return;
    livePace.soon(boardId, 'cursors');
  }

  /** Une personne peut avoir plusieurs onglets : le dernier qui a bougé dit où elle est, comme dans la liste des personnes. */
  function cursorShown(room, userId, now, proofNow) {
    let latest;
    for (const client of room?.clientsByUser.get(userId) ?? []) {
      if (!deliveryOpen(client) || client.session.expiresAt <= now
        || organizationSsoActive && client.ssoLease && client.ssoLease.validUntil <= proofNow) continue;
      if (!latest || latest.presence.changedAt < client.presence.changedAt) latest = client;
    }
    return Boolean(latest?.presence.active) && !room.privateRoundActive && !followControl.cursorHidden(latest);
  }

  function flushCursors(boardId) {
    const room = rooms.get(boardId);
    const now = Date.now();
    const proofNow = organizationSsoActive ? organizationSsoNow() : undefined;
    let guests;
    const packet = cursorPaths.take(boardId, id => cursorShown(room, id, now, proofNow) || (guests ??= visitorPresence?.pointing(boardId) ?? new Set()).has(id));
    if (!packet) return;
    visitorPresence?.pointed(boardId, packet);
    // Seule sur son tableau, une page n’a personne à montrer.
    if (!room || room.clients.size === 1 && packet.moves.every(([id]) => room.clientsByUser.has(id))) return;
    const payload = JSON.stringify({ type: 'cursors', ...packet });
    for (const client of room.clients) {
      // Qui reçoit lentement manque ce bout de chemin : la liste complète le remettra d’accord.
      if (client.cursorPaths && send(client, payload, true) === ephemeralBackpressure) room.presencePending.add(client);
    }
  }

  function flushPresence() {
    standstill.beat();
    for (const boardId of cursorPaths.waiting()) if (!livePace.awaits(boardId, 'cursors')) flushCursors(boardId);
    for (const room of rooms.values()) {
      if (room.awaiting.size) { const time = Date.now(); forgetAwaited(room, 'left', ({ until }) => until <= time); }
      followControl.flush(room, Date.now());
      flushViews(room);
      flushTyping(room);
      // Une petite salle vient peut-être de les envoyer : une seconde lecture de la base n’apprendrait rien.
      if (!livePace.awaits(room.boardId, 'motions') && performance.now() - (room.motionsAskedAt ?? -Infinity) >= quickInterval) flushMotions(room);
      if (room.cursorChat) {
        const time = Date.now();
        const frame = room.cursorChat.flush(performance.now(), client => (
          !client.closed && client.session.expiresAt > time && cursorChatAllowed(client)
        ));
        if (room.cursorChat.idle) room.cursorChat = undefined;
        if (frame) broadcast(room, frame, true);
      }
      if (room.privateRoundActive) room.reactions.clear();
      if (room.reactions.size) {
        const reactions = Array.from(room.reactions.values());
        room.reactions.clear();
        const current = JSON.stringify({ type: 'reactions', reactions });
        const first = firstReactions(reactions);
        const earlier = first.length && JSON.stringify({ type: 'reactions', reactions: first });
        for (const client of room.clients) {
          const payload = client.reactionBursts ? current : earlier;
          if (payload) send(client, payload, true);
        }
        visitorPresence?.reacted(room.boardId, reactions);
      }
      const dirty = room.presenceDirty;
      // Une page plus ancienne ne connaît que la liste complète : elle la reçoit encore à chaque mouvement.
      const former = !dirty && room.placesDirty ? [...room.clients].filter(client => !client.cursorPaths) : [];
      room.placesDirty = false;
      if (!dirty && !former.length && !room.presencePending.size) continue;
      room.presenceDirty = false;
      // Le chemin d’abord : la liste dit ensuite où il s’est arrêté.
      if (dirty) flushCursors(room.boardId);
      let payload = dirty ? presencePayload(room) : undefined;
      // Quiet retries build one fresh projection only after the send guards accept a recipient.
      const message = payload ?? (() => payload ??= presencePayload(room));
      // L’heure de la liste ne va qu’aux pages qui savent s’en servir.
      let dated;
      const datedMessage = () => dated ??= '{"at":' + Math.round(performance.now()) + ',' + (payload ??= presencePayload(room)).slice(1);
      for (const client of dirty ? room.clients : new Set([...room.presencePending, ...former])) {
        if (send(client, client.cursorPaths ? datedMessage : message, true) === ephemeralBackpressure) room.presencePending.add(client);
        else room.presencePending.delete(client);
      }
    }
  }

  function requireEditor(client) {
    if (!canEdit(client.role)) throw new RequestError(403, 'forbidden', 'Ce tableau est en lecture seule pour ce compte.');
  }

  /** Relu à chaque commande : le rôle d’animateur se donne et se retire en direct, parfois depuis une autre instance. */
  function requireFacilitator(client, message) {
    requireEditor(client);
    if (!store.canFacilitate(client.boardId, client.session.user.id)) throw new RequestError(403, 'forbidden', message);
  }

  function writeScope(client, supplied) {
    const scope = supplied === undefined ? client.draftScope : identifier(supplied);
    if (scope !== client.draftScope) {
      throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
    }
    return scope;
  }

  function receiveOperationBatch(client, input, byteLength, id, lifecycleKind, richCopyKind) {
    const frameDrop = input.type === frameDropBatchType;
    const area = input.type === areaBatchType;
    const grouping = input.type === groupBatchType;
    const pasteChange = input.type === pasteChangeBatchType;
    const strokeCut = input.type === strokeCutBatchType;
    const heldEdit = input.type === heldEditBatchType;
    const imageSize = input.type === imageSizeBatchType;
    const layerStep = input.type === layerStepBatchType;
    const stickyClear = input.type === stickyClearBatchType;
    const mindMapRichFont = input.type === mindMapRichFontBatchType;
    const stickyRichFont = input.type === stickyRichFontBatchType;
    const objectRichFont = input.type === objectRichFontBatchType;
    const stickyStyle = input.type === 'op-batch-sticky-style';
    const connectionStyleCommand = input.type === 'op-batch-connection-style';
    const colors = input.type === colorBatchType;
    const explicitScope = lifecycleKind || frameDrop || area || grouping || pasteChange || strokeCut || heldEdit || imageSize || layerStep || stickyClear || mindMapRichFont || stickyRichFont || objectRichFont
      || connectionStyleCommand || stickyStyle || colors;
    const scope = writeScope(client, explicitScope ? identifier(input.draftScope) : input.draftScope);
    requireEditor(client);
    const largeTagBatch = input.type === 'op-batch' && Array.isArray(input.operations)
      && input.operations[0]?.expectedFrameLayout?.stickyTags !== undefined;
    const largeMindMapStyle = client.mindMapStyleBatches && input.type === 'op-batch' && Array.isArray(input.operations)
      && input.operations[0]?.expectedFrameLayout?.mindMapStyle !== undefined;
    const largeConnectionStyle = client.connectionStyleBatches && connectionStyleCommand;
    const byteLimit = lifecycleKind || frameDrop || area || grouping || pasteChange || strokeCut || heldEdit || largeTagBatch || largeMindMapStyle || largeConnectionStyle || mindMapRichFont && client.mindMapRichFontBatches
      || stickyRichFont && client.stickyRichFontBatches
      || objectRichFont && client.objectRichFontBatches
      || stickyStyle && client.stickyStyleBatches || colors && client.colorBatches
      ? atomicLifecycleMessageLimit : input.type === 'op-batch' ? updateBatchLimit(input.operations) : atomicUpdateMessageLimit;
    if (byteLength > byteLimit) throw invalid('Cette action groupée est trop volumineuse.');
    if (colors && !client.colorBatches) throw invalid('Cette connexion ne prend pas en charge les couleurs groupées des textes.');
    if (colors && (client.room.breakoutSession || client.room.sharedPresentation)) {
      throw new RequestError(409, 'text_background_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant de changer ces fonds.');
    }
    if (stickyClear !== Object.hasOwn(input, 'stickyClear') || (stickyClear && !client.stickyClearBatches)) {
      throw invalid('Cette connexion ne prend pas en charge le vidage des post-it.');
    }
    if (mindMapRichFont !== Object.hasOwn(input, 'mindMapRichFont') || mindMapRichFont && !client.mindMapRichFontBatches) {
      throw invalid('Cette connexion ne prend pas en charge la police groupée des nœuds.');
    }
    if (stickyRichFont !== Object.hasOwn(input, 'stickyRichFont') || stickyRichFont && !client.stickyRichFontBatches) {
      throw invalid('Cette connexion ne prend pas en charge la police groupée des post-it.');
    }
    if (objectRichFont !== Object.hasOwn(input, 'objectRichFont') || objectRichFont && !client.objectRichFontBatches) {
      throw invalid('Cette connexion ne prend pas en charge la police groupée des textes et formes.');
    }
    if (stickyStyle && (!client.stickyStyleBatches || Object.keys(input).length !== 4)) {
      throw invalid('Cette connexion ne prend pas en charge la copie du style des post-it.');
    }
    if (layerStep !== Object.hasOwn(input, 'layerStep') || (layerStep && !client.layerStepBatches)) {
      throw invalid('Cette connexion ne prend pas en charge les changements de niveau.');
    }
    if (layerStep && (client.room.breakoutSession || client.room.sharedPresentation)) {
      throw new RequestError(409, 'layer_step_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant de changer de niveau.');
    }
    const gridCopy = gridCopyBatchKinds.has(input.type);
    const gridCut = input.type === gridCutBatchType;
    const sketchCut = sketchCutBatchKinds.has(input.type);
    if (gridCut && !client.gridAreaCut) throw invalid('Cette connexion ne prend pas en charge la coupe de zones en grille.');
    if (gridCopy && !client.gridAreaCopy) throw invalid('Cette connexion ne prend pas en charge les copies de zones en grille.');
    if (richCopyKind && !client.richCopy) throw invalid('Cette connexion ne prend pas en charge les copies enrichies.');
    if (sketchCut && !client.stickySketchClipboard) throw invalid('Cette connexion ne prend pas en charge la coupe de croquis.');
    // Relire les textes, les colonnes et les cellules d’un lot enrichi coûte autant que l’écrire, même s’il est refusé ensuite.
    if (richCopyKind) {
      client.checkedOperations += Array.isArray(input.operations) ? input.operations.length : 1;
      if (client.checkedOperations > 2 * atomicOperationLimit) {
        throw new RequestError(429, 'rate_limited', 'Trop de modifications groupées. Réessayez dans un instant.');
      }
    }
    if (imageSize && (!client.imageSizeBatches || Object.keys(input).length !== 4)) {
      throw invalid('Cette connexion ne prend pas en charge la taille groupée des images.');
    }
    if (imageSize && (client.room.breakoutSession || client.room.sharedPresentation)) {
      throw new RequestError(409, 'image_size_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant d’ajuster les images.');
    }
    const richCopy = richCopyKind && richCopyBatchInput(input, id, richCopyKind,
      gridCut ? 'cut' : gridCopy ? 'copy' : undefined,
      { shapeLabels: client.richTextFeatures.shapeLabels, localRemoval: sketchCut || richRemovalBatchKinds.has(input.type),
        sketchCut, dragNotes: input.type === noteDragBatchType, includeSimpleDragObjects: client.objectDragCopies });
    if (area && Object.keys(input).length !== 4) throw invalid('Action de zone invalide.');
    if (grouping && Object.keys(input).length !== 4) throw invalid('Action de groupe invalide.');
    const frameDropBatch = frameDrop ? frameDropBatchInput(input, id) : undefined;
    const pasteChangeBatch = pasteChange ? pasteChangeInput(input) : undefined;
    const strokeCutBatch = strokeCut ? strokeCutInput(input) : undefined;
    const heldEditOperations = heldEdit ? heldEditInput(input) : undefined;
    const imageSizeBatch = imageSize ? imageSizeBatchInput(input.operations) : undefined;
    const stickyClearBatch = stickyClear ? stickyClearBatchInput(input) : undefined;
    const mindMapRichFontBatch = mindMapRichFont ? mindMapRichFontInput(input) : undefined;
    const stickyRichFontBatch = stickyRichFont ? stickyRichFontInput(input) : undefined;
    const objectRichFontBatch = objectRichFont ? objectRichFontInput(input) : undefined;
    const layerStepBatch = layerStep ? layerStepBatchInput(input) : undefined;
    const colorBatch = colors ? colorBatchInput(input) : undefined;
    const operations = colorBatch?.operations ?? richCopy?.operations ?? pasteChangeBatch?.operations ?? strokeCutBatch?.operations ?? heldEditOperations ?? frameDropBatch?.operations ?? imageSizeBatch?.operations ?? layerStepBatch?.operations
      ?? stickyClearBatch?.operations ?? mindMapRichFontBatch?.operations ?? stickyRichFontBatch?.operations ?? objectRichFontBatch?.operations
      ?? (stickyStyle ? stickyStyleBatchInput(input.operations) : undefined)
      ?? (grouping ? groupBatchOperations(input.operations) : undefined)
      ?? (area ? areaBatchOperations(input.operations).map((operation, index) => knownView(client, operation, input.operations[index])) : undefined)
      ?? (lifecycleKind ? atomicLifecycleOperations(input.operations, lifecycleKind) : atomicUpdateOperations(input.operations).map((operation, index) => knownView(client, operation, input.operations[index])));
    const stickyFillBatch = operations[0].expectedFrameLayout?.stickyFill !== undefined;
    const stickyTextSizeBatch = operations[0].expectedFrameLayout?.stickyTextSize !== undefined;
    const stickyTypographyBatch = operations[0].expectedFrameLayout?.stickyTypography !== undefined;
    const stickyTagBatch = operations[0].expectedFrameLayout?.stickyTags !== undefined;
    const stickyAppearanceBatch = operations[0].expectedFrameLayout?.stickyAppearance !== undefined;
    const mindMapStyle = operations[0].expectedFrameLayout?.mindMapStyle;
    const connectionStyle = operations[0].expectedConnectionStyle !== undefined;
    if (connectionStyle !== connectionStyleCommand) throw invalid('Utilisez la commande groupée de style de connexion.');
    const stickyFormatting = stickyFillBatch || stickyTextSizeBatch || stickyTypographyBatch || stickyTagBatch || stickyAppearanceBatch;
    if (stickyFormatting) {
      if (input.draftScope === undefined || Object.keys(input).length !== 4) {
        throw invalid('Indiquez la portée d’édition pour mettre en forme les post-it.');
      }
      if (client.room.breakoutSession || client.room.sharedPresentation) {
        if (stickyAppearanceBatch) throw new RequestError(409, 'sticky_appearance_unavailable',
          'Quittez l’atelier en sous-groupes ou la présentation avant de modifier l’apparence de la sélection.');
        if (stickyTagBatch) throw new RequestError(409, 'sticky_tags_unavailable',
          'Quittez l’atelier en sous-groupes ou la présentation avant de modifier les étiquettes.');
        if (stickyTypographyBatch) throw new RequestError(409, 'sticky_typography_unavailable',
          'Quittez l’atelier en sous-groupes ou la présentation avant de changer ces styles de texte.');
        throw stickyFillBatch
          ? new RequestError(409, 'sticky_fill_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant de changer ces fonds.')
          : new RequestError(409, 'sticky_text_size_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant de changer ces tailles de texte.');
      }
    }
    if (mindMapStyle) {
      if (!client.mindMapStyleBatches || input.type !== 'op-batch' || input.draftScope === undefined || Object.keys(input).length !== 4) {
        throw invalid('Cette connexion ne prend pas en charge la mise en forme groupée des nœuds.');
      }
      if (client.room.breakoutSession || client.room.sharedPresentation) throw new RequestError(409, 'mind_map_style_unavailable',
        'Quittez l’atelier en sous-groupes ou la présentation avant de mettre en forme les nœuds.');
    }
    if (connectionStyle) {
      if (!client.connectionStyleBatches || !connectionStyleCommand || input.draftScope === undefined || Object.keys(input).length !== 4) {
        throw invalid('Cette connexion ne prend pas en charge le style groupé des connexions.');
      }
      if (client.room.breakoutSession || client.room.sharedPresentation) throw new RequestError(409, 'connection_style_unavailable',
        'Quittez l’atelier en sous-groupes ou la présentation avant d’appliquer le style des connexions.');
    }
    const userId = client.session.user.id;
    const liveWorkshop = Boolean(client.room.breakoutSession || client.room.sharedPresentation);
    const { hash } = client.session;
    const { ssoPrincipal: principal } = client;
    let method;
    let content = operations;
    let more = [scope, hash, principal];
    if (richCopy) [method, content] = ['applyRichCopyBatch', richCopy];
    else if (colorBatch) [method, content] = ['applyColorBatch', colorBatch];
    else if (frameDropBatch) [method, content] = ['applyFrameDropBatch', frameDropBatch];
    else if (area) method = 'applyAreaBatch';
    else if (grouping) method = 'applyGroupBatch';
    else if (pasteChangeBatch) [method, content] = ['applyPasteChange', pasteChangeBatch];
    else if (strokeCutBatch) [method, content] = ['applyStrokeCut', strokeCutBatch];
    else if (heldEdit) method = 'applyHeldEdit';
    else if (stickyClearBatch) [method, content] = ['applyStickyClearBatch', stickyClearBatch];
    else if (mindMapRichFontBatch) [method, content] = ['applyMindMapRichFontBatch', mindMapRichFontBatch];
    else if (stickyRichFontBatch) [method, content] = ['applyStickyRichFontBatch', stickyRichFontBatch];
    else if (objectRichFontBatch) [method, content] = ['applyObjectRichFontBatch', objectRichFontBatch];
    else if (stickyStyle) method = 'applyStickyStyleBatch';
    else if (layerStepBatch) [method, content] = ['applyLayerStepBatch', layerStepBatch];
    else if (imageSizeBatch) [method, content] = ['applyImageSizeBatch', imageSizeBatch];
    else if (stickyFormatting) method = 'applyStickyFormattingBatch';
    else if (mindMapStyle) method = 'applyMindMapStyleBatch';
    else if (connectionStyle) method = 'applyConnectionStyleBatch';
    else if (input.type === connectedShapeBatchType) {
      method = 'applyConnectedShapeBatch';
      more = [scope, principal, connectedShapeGuardInput(input.connectedShape), hash];
    } else {
      method = 'applyOperationBatch';
      more = [scope, principal, hash];
    }
    if (knowsLiveWorkshop.has(method)) more.push(liveWorkshop);
    writeApart(client, method, () => {
      // Compté au départ : ce que les lots précédents ont rangé en plus de leurs objets pèse déjà.
      renewCredit(client, Date.now());
      if (client.atomicOperations + operations.length > (grouping ? groupOperationLimit : area ? areaOperationLimit : atomicOperationLimit)) {
        throw new RequestError(429, 'rate_limited', 'Trop de modifications groupées. Réessayez dans un instant.');
      }
      client.atomicOperations += operations.length;
      return [userId, content, id, ...more];
    }, publish, { batchId: id });

    function publish(result) {
      publishCommits(result);
      tellConsequences(client, result);
    }
    function publishCommits(result) {
      const { duplicate, revisions, tableFields, tableTextFormats, textFormats, returnedBackgrounds, notificationRecipients, settled = [], keptFormats = [] } = result;
      const backgrounds = returnedBackgrounds && new Map(returnedBackgrounds);
      client.atomicOperations += settled.length;
      if (duplicate) {
        flushOperations(client.room);
        operations.forEach((op, index) => send(client, JSON.stringify({ type: 'ack', opId: op.id, revision: revisions[index] })));
      } else {
        broadcastBoardTags(client.room, result);
        const commits = operations.map((op, index) => ({
          op: publicOperation(op), revision: revisions[index], userId,
          ...(tableFields?.[index] && { tableFields: tableFields[index] }),
        }));
        // Le rangement d’une grille part dans le même message : chacun voit la grille déjà en ordre.
        commits.push(...settled);
        // Ce qui est écrit fait foi : un surlignage que l’auteur ne voyait pas reste au texte.
        const written = formats => {
          const kept = new Map(keptFormats.map(({ objectId, format }) => [objectId, format]));
          return kept.size ? formats.filter(({ objectId }) => !kept.has(objectId)).concat(keptFormats) : formats;
        };
        if (colorBatch) {
          broadcastOperationBatch(client.room, commits, (room, message) => broadcastColors(room, message, colorBatch.backgrounds));
        } else if (richCopyKind === 'create' && (richCopy.textFormats.length || keptFormats.length || tableTextFormats || backgrounds)) {
          broadcastRichBatch(client.room, commits, written(richCopy.textFormats), false, false, undefined, tableTextFormats, backgrounds);
        } else if (stickyClearBatch) {
          broadcastRichBatch(client.room, commits, written(stickyClearFormats(stickyClearBatch)));
        } else if (mindMapRichFontBatch) {
          broadcastRichBatch(client.room, commits, written(mindMapRichFontBatch.items.map(({ objectId, after: format }) => ({ objectId, format }))), true);
        } else if (stickyRichFontBatch) {
          broadcastRichBatch(client.room, commits, written(stickyRichFontBatch.items.map(({ objectId, after: format }) => ({ objectId, format }))), false, true);
        } else if (objectRichFontBatch) {
          const shapeIds = new Set(objectRichFontBatch.items.filter(item => richTextShapeLabelTypes.includes(item.labelType)).map(item => item.objectId));
          broadcastRichBatch(client.room, commits, written(objectRichFontBatch.items.map(({ objectId, after: format }) => ({ objectId, format }))), false, false, shapeIds);
        } else if (stickyStyle && operations.some(operation => Object.values(operation.patch).includes(null))) {
          broadcastOperationBatch(client.room, commits, (room, message) => broadcastNoteStyleReset(room, message, 'stickyStyleBatches'));
        } else if (mindMapStyle && operations.some(operation => operation.patch[mindMapStyle.field] === null)) {
          broadcastOperationBatch(client.room, commits, (room, message) => broadcastNoteStyleReset(room, message, 'mindMapStyleBatches'));
        } else if (connectionStyle && operations.some(operation => Object.values(operation.patch).includes(null))) {
          broadcastOperationBatch(client.room, commits, (room, message) => broadcastNoteStyleReset(room, message, 'connectionStyleBatches'));
        } else if (textFormats || tableTextFormats || backgrounds) broadcastRichBatch(client.room, commits, textFormats ?? [], false, false, undefined, tableTextFormats, backgrounds);
        else if (store.resetsShapeTextSize(client.boardId, operations)) {
          broadcastOperationBatch(client.room, commits, (room, message) => broadcastNoteStyleReset(room, message, 'shapeSizeResets'));
        } else broadcastOperationBatch(client.room, commits);
        publishNotifications(notificationRecipients, client.boardId);
      }
    }
  }

  // Les étiquettes du tableau précèdent les post-it qui les portent, pour que leur couleur soit déjà connue.
  function broadcastBoardTags(room, { boardTags }) {
    if (boardTags) broadcast(room, { type: 'board-tags', ...boardTags });
  }

  /** Après les objets : le plan ouvert reprend l’étape revenue, et la personne qui supprime apprend ce qui ne reviendra pas. */
  function tellConsequences(client, { clearedSuggestions: count, returnedStep }) {
    if (returnedStep) publishPresentationOutline(client.boardId);
    if (count) send(client, JSON.stringify({ type: 'document-suggestions-cleared', count }));
  }

  function publishSingleOperation(client, operation, result) {
    publishSingleCommit(client, operation, result);
    tellConsequences(client, result);
  }

  function publishSingleCommit(client, operation, result) {
    client.atomicOperations += result.settled?.length ?? 0;
    broadcastBoardTags(client.room, result);
    if (result.duplicate) {
      flushOperations(client.room);
      send(client, JSON.stringify({ type: 'ack', opId: operation.id, revision: result.revision,
        ...(result.textBackgroundTargetCurrent !== undefined && { textBackgroundTargetCurrent: result.textBackgroundTargetCurrent }),
        ...(result.richTextTargetCurrent !== undefined && { richTextTargetCurrent: result.richTextTargetCurrent }),
        ...(result.richCellTargetCurrent !== undefined && { richCellTargetCurrent: result.richCellTargetCurrent,
          richCellPreviousRevision: result.richCellPreviousRevision }) }));
    } else if (operation.expectedFrameLayout?.textResize && operation.patch.fontSize === null) {
      // Older clients ignore a font reset on plain text. Resynchronize them from the snapshot.
      const commit = { op: publicOperation(operation), revision: result.revision, userId: client.session.user.id };
      broadcastOperationBatch(client.room, [commit], (room, message) => broadcastNoteStyleReset(room, message, 'textResize'));
      if (result.settled) broadcastOperationBatch(client.room, result.settled);
      publishNotifications(result.notificationRecipients, client.boardId);
    } else if (store.resetsShapeTextSize(client.boardId, [operation])) {
      // Une page ancienne ne sait pas rendre à une forme sa taille automatique : elle relit le tableau.
      const commit = { op: publicOperation(operation), revision: result.revision, userId: client.session.user.id };
      broadcastOperationBatch(client.room, [commit, ...result.settled ?? []], (room, message) => broadcastNoteStyleReset(room, message, 'shapeSizeResets'));
      publishNotifications(result.notificationRecipients, client.boardId);
    } else if (result.textBackground !== undefined) {
      flushOperations(client.room);
      const applied = { type: 'op', op: operation, revision: result.revision, userId: client.session.user.id };
      const current = JSON.stringify({ ...applied, textBackground: result.textBackground });
      const legacy = JSON.stringify(applied);
      for (const listener of client.room.clients) {
        if (listener.textBackgrounds) {
          if (hasPresentationSession(listener) && workshopRights(listener)) send(listener, current);
        } else if (canReceiveContribution(listener)) send(listener, legacy);
      }
    } else {
      const richCell = result.tableTextFormat === undefined ? undefined : {
        author: client, format: result.tableTextFormat, previousRevision: result.richCellPreviousRevision,
      };
      const commit = { op: publicOperation(operation), revision: result.revision, userId: client.session.user.id,
        ...(result.tableFields && { tableFields: result.tableFields }) };
      const backgrounds = result.returnedBackground && new Map([[operation.object.id, result.returnedBackground]]);
      if (result.settled && operation.kind === 'update' && (result.textFormat !== undefined || richCell)) {
        // Un texte mis en forme a changé de hauteur sous une grille : elle s’ajuste juste après lui.
        commitOperation(client.room, commit, result.textFormat, result.shapeLabel, richCell);
        broadcastOperationBatch(client.room, result.settled);
      } else if (result.settled && (result.textFormat || backgrounds)) {
        broadcastRichBatch(client.room, [commit, ...result.settled], result.textFormat ? [{ objectId: operation.object.id, format: result.textFormat }] : [], false, false, undefined, [], backgrounds);
      } else if (result.settled) broadcastOperationBatch(client.room, [commit, ...result.settled]);
      else commitOperation(client.room, commit, result.textFormat, result.shapeLabel, richCell, backgrounds);
      publishNotifications(result.notificationRecipients, client.boardId);
    }
  }

  function receiveIndependentTableCopy(client, input, byteLength) {
    const principal = client.tableIndependentCopyPrincipal;
    const group = input.type === 'table-independent-copy-group';
    if (!principal || group && !client.tableIndependentCopyBatches || byteLength > (group ? 64 * 1024 : 2048)
      || Object.keys(input).length !== 2) throw invalid('Copie de grille incompatible avec cette connexion.');
    if (client.room.privateRoundActive || client.room.breakoutSession || client.room.sharedPresentation) {
      throw new RequestError(409, 'table_copy_workshop_unavailable', 'Quittez l’atelier ou la présentation avant de dupliquer cette grille.');
    }
    requireEditor(client);
    const command = requireRecord(input.command);
    const { id } = command;
    if (group) {
      // The exact history cohort is only known from its durable receipts. Charge
      // the maximum group size against the existing atomic-write budget.
      if (client.atomicOperations + maximumTableCopies > atomicOperationLimit) {
        throw new RequestError(429, 'rate_limited', 'Trop de modifications groupées. Réessayez dans un instant.');
      }
      client.atomicOperations += maximumTableCopies;
    }
    writeScope(client, identifier(command.draftScope));
    writeApart(client, group ? 'changeIndependentTableCopyGroup' : 'changeIndependentTableCopy', () => [client.session.user.id, command, principal],
      result => publishTableCopies(client, group, result), { opId: id });
  }
  function publishTableCopies(client, group, result) {
    const commits = group ? result.commits : result.commit ? [{ commit: result.commit, tableTextFormat: result.tableTextFormat }] : [];
    for (const { commit, tableTextFormat } of commits) {
      const richCell = tableTextFormat && { format: tableTextFormat };
      commitOperation(client.room, commit, undefined, false, richCell);
    }
    flushOperations(client.room);
    send(client, JSON.stringify({ type: group ? 'table-independent-copy-group-ack' : 'table-independent-copy-ack', receipt: result.receipt }));
  }

  function sendOperationError(client, error, opId, batchId) {
    const expected = error instanceof RequestError;
    if (expected && error.code === 'organization_sso_required') {
      closeExpiredSso(client);
      return;
    }
    // Le tableau est passé à un autre pod et rien n’a été écrit : la page se reconnecte, puis renvoie ce geste. Le refuser le ferait perdre.
    if (isLeaseLost(error)) {
      pods?.doubt();
      return closeBoard(client.boardId);
    }
    if (!expected) console.error('Canevif live operation:', errorName(error));
    client.refusedWrite = true;
    send(client, JSON.stringify({
      ...(batchId ? { type: 'batch-error', id: batchId } : { type: 'error', opId }),
      code: expected ? error.code : 'internal_error',
      ...(expected && Array.isArray(error.objectIds) && { objectIds: error.objectIds }),
      ...spoken(expected ? error.spoken : placeLost(error) ? 'Le serveur n’a plus de place : rien ne s’enregistre pour l’instant. Prévenez la personne qui gère Canevif.' : 'L’opération n’a pas pu être enregistrée.'),
    }));
  }

  /** Le tableau n’est plus à ce pod : ses pages repartent, sans que rien ne s’enregistre ici. */
  function closeBoard(boardId) {
    scenes.delete(boardId);
    const room = rooms.get(boardId);
    if (room) abandonWorkshops(room);
    for (const client of [...room?.clients ?? []]) disconnect(client, 'Board moved', 1012, false);
  }
  /** Avant de céder un tableau (pod-relay.mjs) : ce qui est reçu s’enregistre et part avec ses accusés, puis chaque page se reconnecte. */
  async function releaseBoard(boardId, until = Infinity) {
    const room = rooms.get(boardId);
    if (!room) return;
    room.moving = true;
    pushWrites(room, true);
    const busy = () => room.writes.length || room.writing || room.alone || workshops.busy(boardId) || [...room.clients].some(({ saving: count, inbox }) => count || inbox);
    // Au-delà, une écriture sans accusé n’est pas perdue : la page la renvoie, et son reçu évite de la refaire.
    for (const limit = Math.min(until, performance.now() + releaseLimit); busy() && performance.now() < limit;) await new Promise(resolve => setTimeout(resolve, 5));
    flushOperations(room);
    closeBoard(boardId);
  }
  pods?.onLost(boards => boards.forEach(closeBoard));
  // Un autre pod a pu y écrire entre-temps : rien de ce que ce processus gardait de lui ne vaut plus, postes compris.
  pods?.onTaken(boardId => { scenes.delete(boardId); workshops.abandon(boardId); store.forgetObjects(boardId); desks.tell([['objects', boardId]]); });

  /** Toute écriture du fil principal peut montrer ou cacher un objet : les aperçus reprennent leur tour derrière elle. */
  function settleDesks() {
    if (!desks.parallel) return;
    for (const room of rooms.values()) room.uncovered = false;
    desks.settle();
  }
  /** Tout ce qui attendait est enregistré et publié au retour. */
  function flushCanvasWrites() {
    for (const room of [...waitingRooms]) pushWrites(room, true);
    settleDesks();
  }
  /** Ce qui attend encore dans la salle part maintenant : l’écriture que l’appelant demande à un poste passera derrière. */
  function leadWrites(boardId) {
    const room = rooms.get(boardId);
    if (!room) return;
    pushWrites(room, true);
    room.group = undefined;
  }
  function settleRoom(room) {
    pushWrites(room, true);
    if (desks.parallel) desks.settleBoard(room.boardId);
  }

  /**
   * Envoie les gestes qui attendent. Pendant qu’un envoi s’enregistre, les suivants se groupent, sauf si l’appelant est pressé. Un envoi qui
   * attend encore son tour prend tout ce qui arrive avant son départ.
   */
  function pushWrites(room, now = false) {
    if (!room.writes.length || room.writing && !now) return;
    clearTimeout(room.writeTimer);
    room.writeTimer = undefined;
    waitingRooms.delete(room);
    const pending = room.writes;
    const limit = groupLimit();
    room.writes = [];
    if (room.group) room.group.push(...pending.splice(0, Math.max(0, limit - room.group.length)));
    for (let from = 0; from < pending.length; from += limit) {
      const group = pending.slice(from, from + limit);
      room.group = group.length < limit ? group : undefined;
      commitCanvasWrites(room, group);
    }
  }

  /** Enregistre ces gestes d’un coup. L’objet de l’un d’eux peut ne pas accepter un envoi groupé : il passe seul, à sa place. */
  function commitCanvasWrites(room, group, front = false) {
    if (!group.length) return;
    let current;
    let departed;
    const depart = () => {
      departed = performance.now();
      if (room.group === group) room.group = undefined;
      const time = Date.now();
      current = group.filter(({ client }) => !client.accessRevoked && (!organizationSsoActive || leaseCurrent(client)) && client.session.expiresAt > time && rooms.get(client.boardId) === room);
      return [current.map(({ request }) => request)];
    };
    room.writing++;
    desks.run(room.boardId, 'group', depart, (failure, results) => {
      room.writing--;
      if (failure) {
        flushOperations(room);
        for (const { client, request: { operation } } of current ?? group) sendOperationError(client, failure, operation.id);
        for (const { client } of group) saved(client);
      } else {
        // Un geste écarté au départ n’attend plus rien.
        for (const waiting of group) if (!current.includes(waiting)) saved(waiting.client);
        publishWrites(room, current, results, (performance.now() - departed) / current.length);
      }
      pushWrites(room);
    }, 'write', front);
  }
  function publishWrites(room, current, results, writeTime) {
    for (const [index, { client, request: { operation, scope, seen } }] of current.entries()) {
      const outcome = results[index];
      if (outcome.value?.alone) {
        // Rien n’a été écrit pour ce geste ni pour les suivants : il passe seul, à sa place, et les autres repartent après lui.
        if (room.writtenAlone.size >= 1000) room.writtenAlone.clear();
        room.writtenAlone.add(operation.objectId);
        writeAlone(client, operation, scope, true, seen);
        saved(client);
        return commitCanvasWrites(room, current.slice(index + 1), true);
      }
      const error = outcome.ok ? outcome.value.rejection : outcome.error;
      try {
        if (error) throw error;
        publishSingleOperation(client, operation, outcome.value);
      } catch (thrown) {
        flushOperations(room);
        sendOperationError(client, thrown, operation.id);
      }
      saved(client, writeTime);
    }
    // La base a tout enregistré. Le minuteur de publication réunit ces révisions et les suivantes.
  }

  function queueCanvasWrite(client, operation, scope, byteLength) {
    const room = client.room;
    if (client.fromPrivateRound || !canvasWriteGroupEnabled || byteLength > 16 * 1024 || room.clients.size < 24 || room.privateRoundActive || room.sharedPresentation ||
      room.breakoutSession || !store.mayGroupCanvasOperation(operation)) return false;
    // Seul l’objet dit s’il accepte un envoi groupé. La transaction le vérifie ; ici, on ne le relit que s’il a déjà refusé.
    if (room.writtenAlone.has(operation.objectId)) {
      if (!store.canGroupCanvasOperation(client.boardId, operation)) return false;
      room.writtenAlone.delete(operation.objectId);
    }
    const { boardId, session: { user: { id: userId }, hash: sessionHash }, ssoPrincipal: principal } = client;
    const request = { boardId, userId, sessionHash, operation, scope, principal, seen: client.seenWrites };
    room.writes.push({ client, request });
    saving(client);
    waitingRooms.add(room);
    if (room.writes.length >= groupLimit()) pushWrites(room);
    else room.writeTimer ??= setTimeout(() => { room.writeTimer = undefined; pushWrites(room); }, 10).unref();
    return true;
  }

  /**
   * Un geste sur beaucoup d’objets, en une fois : chaque écriture garde son reçu et son refus. Celle qui en entraînerait d’autres passe seule,
   * à sa place (`publishWrites`). Entre deux listes, les écritures des autres passent.
   */
  function receiveOperationList(client, input, bytes, raw) {
    requireEditor(client);
    const scope = writeScope(client, identifier(input.draftScope));
    const { room, boardId, seenWrites: seen } = client;
    if (client.fromPrivateRound || Object.keys(input).length !== 3 || bytes > atomicUpdateMessageLimit
      || !Array.isArray(input.ops) || !input.ops.length || input.ops.length > canvasCommitLimit) throw invalid('Liste de modifications invalide.');
    const ids = input.ops.map(op => identifier(op?.id));
    if (new Set(ids).size !== ids.length) throw invalid('Liste de modifications invalide.');
    renewCredit(client, Date.now());
    const refuse = (error, id) => sendOperationError(client, error, id);
    // Refusée, elle repasserait après la suivante, peut-être déjà partie, et rendrait à ses objets leur état d’avant.
    if (client.atomicOperations + ids.length > atomicOperationLimit) return awaitCredit(client, raw);
    client.atomicOperations += ids.length;
    const operations = input.ops.flatMap((op, index) => {
      try {
        const operation = operationInput(op);
        if (operation.kind !== 'update' || Object.keys(operation).some(key => key.startsWith('expected') && key !== 'expectedText')) throw invalid('Cette modification ne passe pas dans une liste.');
        return [knownView(client, operation, op)];
      } catch (error) { refuse(error, ids[index]); return []; }
    });
    if (!operations.length) return;
    if (room.privateRoundActive || room.sharedPresentation || room.breakoutSession) {
      for (const operation of operations) writeAlone(client, operation, scope, false);
      return;
    }
    const { session: { user: { id: userId }, hash: sessionHash }, ssoPrincipal: principal } = client;
    // Ce qui attendait passe d’abord : la même personne a pu écrire ces objets juste avant.
    pushWrites(room, true);
    room.group = undefined;
    for (const _ of operations) saving(client);
    commitCanvasWrites(room, operations.map(operation => ({ client, request: { boardId, userId, sessionHash, operation, scope, principal, listed: true, seen } })));
  }

  function presentationCommentView(client, input, bytes) {
    if (bytes > 1_024 || Object.keys(input).length !== 5 || typeof input.open !== 'boolean') {
      throw invalid('Ouverture du volet de commentaires invalide.');
    }
    const key = presentationCommentKey(input);
    if (!input.open) {
      if (client.presentationCommentView === key) client.presentationCommentView = undefined;
      return;
    }
    if (!canComment(client.role)) throw new RequestError(403, 'forbidden', 'Ce tableau est en lecture seule pour ce compte.');
    presentations.commentContext(client, input);
    client.presentationCommentView = key;
  }

  function presentationCommentKey({ id, step, frameId }) {
    if (!Number.isSafeInteger(step) || step < 0) throw invalid('Étape de présentation invalide.');
    return JSON.stringify([identifier(id), step, identifier(frameId)]);
  }

  function postPresentationComment(client, input, bytes) {
    const { requestId } = input;
    if (typeof requestId !== 'string' || requestId.length !== 36 ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
      throw invalid('Identifiant de commentaire invalide.');
    }
    const { room, boardId, session: { user, hash }, ssoPrincipal } = client;
    const respond = result => send(client, JSON.stringify({ type: 'shared-presentation-comment-result', requestId, ...result }));
    try {
      if (bytes > 32 * 1024 || Object.keys(input).length !== 6) throw invalid('Commentaire de présentation invalide.');
      const text = requiredText(input.text, 'Le commentaire', 4000);
      if (client.presentationCommentView !== presentationCommentKey(input)) {
        throw new RequestError(409, 'shared_presentation_comments_unavailable', 'Ouvrez les commentaires de la zone avant de publier.');
      }
      commentRate(user.id);
      flushOperations(room);
      const { comment, duplicate, notificationRecipients } = store.createComment(boardId, user.id, {
        text, parentId: null,
      }, ssoPrincipal, { sessionHash: hash, requestId, currentContext: () => presentations.commentContext(client, input) });
      if (!duplicate) {
        broadcastContribution(room, { type: 'comment', comment });
        publishNotifications(notificationRecipients, boardId);
      }
      respond({ accepted: true });
    } catch (error) {
      const expected = error instanceof RequestError;
      if (expected && error.code === 'organization_sso_required') return closeExpiredSso(client);
      if (expected && error.code === 'shared_presentation_host_unavailable') presentations.stop(room);
      if (!expected) console.error('Canevif presentation comment:', errorName(error));
      respond({ accepted: false, code: expected ? error.code : 'internal_error' });
    }
  }

  function receive(client, raw, binary) {
    if (client.closed || client.accessRevoked || (organizationSsoActive && !leaseCurrent(client))) return;
    const time = Date.now();
    if (client.session.expiresAt <= time) return disconnect(client, 'Session expired');
    if (binary) return disconnect(client, 'Use JSON messages', 1003);
    client.lastSeen = time;
    client.health.heard();
    client.lastMessageAt = time;
    renewCredit(client, time);

    let opId;
    let batchId;
    try {
      let input;
      try { input = requireRecord(JSON.parse(raw.toString('utf8'))); } catch { throw invalid('Message JSON invalide.'); }
      if (raw.length > liveBytes.light && !heavyMessage(input.type)) return disconnect(client, 'Message limit exceeded');
      if (organizationSsoActive && !leaseCurrent(client)) return;
      if (input.type === 'presence') {
        const active = input.active === undefined ? true : input.active;
        if (typeof active !== 'boolean') throw invalid('Présence invalide.');
        const x = active || input.x !== undefined ? coordinate(input.x) : client.presence.x;
        const y = active || input.y !== undefined ? coordinate(input.y) : client.presence.y;
        const before = client.presence.active;
        // Pendant une manche privée, un curseur désignerait l’auteur d’un contour : seule la présence reste.
        client.presence = client.room.privateRoundActive || followControl.cursorHidden(client) ? { ...client.presence, x: 0, y: 0, active: false, changedAt: time }
          : { ...client.presence, x, y, active, changedAt: time };
        client.room.placesDirty = true;
        pointCursor(client.boardId, client.session.user.id, client.presence, before, sentAt(client, input));
        if (active) client.room.cursorChat?.move(client, x, y);
        return;
      }
      if (input.type === 'cursor-chat') return receiveCursorChat(client, input, raw.length);
      if (input.type === 'typing') return onceSaved(client, () => receiveTyping(client, input, raw.length));
      if (input.type === 'object-motion') {
        const at = sentAt(client, input);
        return onceSaved(client, () => receiveMotion(client, input, raw.length, at));
      }
      if (input.type === 'shared-presentation-comment-view') return presentationCommentView(client, input, raw.length);
      if (input.type === 'shared-presentation-comment-post') return postPresentationComment(client, input, raw.length);
      if (visitorComments && isVisitorCommentWatch(input)) {
        const { boardId, session, visitorCommentPrincipal } = client;
        return visitorComments.receive(client, input, raw.length, anchor => {
          if (!canDeliver(client) || !visitorCommentPrincipal) return null;
          const topic = store.canWatchMemberVisitorComments(boardId, session.user.id, visitorCommentPrincipal, anchor);
          return topic?.boardId === boardId && topic.linkId === undefined ? topic : null;
        }, (type, watchId) => send(client, JSON.stringify({ type, watchId })));
      }
      if (client.callsEnabled && callTypes.has(input.type)) return calls.handle(client, input, raw.length);
      if (input.type === 'view') return updateView(client, input.view, sentAt(client, input));
      if (input.type === 'follow') return follow(client, input.userId, input.resume === true);
      if (input.type === 'focus-request') {
        requireEditor(client);
        return followControl.requestFocus(client, input, time);
      }
      if (client.followControls) {
        if (input.type === 'follow-release') return endFollowing(client.room, client.session.user.id, 'released');
        if (input.type === 'follow-hold') return followControl.setHold(client, input.active, time);
        if (input.type === 'cursor-policy') return followControl.setCursorPolicy(client, input.animatorsOnly, time);
        if (input.type === 'reaction-policy') return followControl.setReactionPolicy(client, input.animatorsOnly, time);
      }
      if (input.type === 'reaction') return receiveReaction(client, input, time);
      if (input.type === 'sticky-reactions-watch' && client.stickyReactions) {
        if (raw.length > 256 || Object.keys(input).length !== 2) throw invalid('Abonnement aux réactions invalide.');
        client.stickyReactionObject = input.objectId === null ? null : identifier(input.objectId);
        notifyStickyReactions(client);
        return;
      }
      if (input.type === 'sticky-reaction-counts-watch' && client.stickyReactionCountsPrincipal) {
        if (raw.length > stickyReactionCountsMessageLimit) throw invalid('Vue des réactions trop grande.');
        const view = stickyReactionCountsInput(input);
        if (time - (client.stickyReactionCountWindow ?? 0) >= 1000) {
          client.stickyReactionCountWindow = time;
          client.stickyReactionCountReads = 0;
        }
        if (view.objectIds.size && (client.stickyReactionCountReads ?? 0) >= reactionCountReadsPerSecond) {
          return send(client, JSON.stringify({ type: 'sticky-reaction-counts-retry', watchId: view.watchId }));
        }
        client.stickyReactionCountsWatch = undefined;
        if (!view.objectIds.size) return;
        client.stickyReactionCountReads = (client.stickyReactionCountReads ?? 0) + 1;
        const notes = store.stickyReactions.readView(client.boardId, client.session.user.id,
          client.stickyReactionCountsPrincipal, view.objectIds, view.observedRevision);
        if (notes) client.stickyReactionCountsWatch = { ...view, invalidated: false };
        return send(client, JSON.stringify({ type: 'sticky-reaction-counts', watchId: view.watchId, notes: notes ?? [] }));
      }
      if (input.type === 'laser') return receiveLaser(client, input, raw.length, time, sentAt(client, input));
      if (input.type === 'laser-clear') {
        if (raw.length > laserMessageLimit) throw invalid('Message du pointeur invalide.');
        return clearLaser(client, time);
      }
      client.fromPrivateRound = false;
      client.seenWrites = undefined;
      if (input.type === 'table-independent-copy' || input.type === 'table-independent-copy-group') {
        opId = identifier(input.command?.id);
        return receiveIndependentTableCopy(client, input, raw.length);
      }
      client.fromPrivateRound = input.privateRound === true;
      delete input.privateRound;
      let bytes = raw.length;
      if (input.seen !== undefined) {
        if (typeof input.op?.id === 'string' && input.op.id.length <= 128) opId = input.op.id;
        else if (typeof input.id === 'string') batchId = identifier(input.id);
        bytes -= Buffer.byteLength(JSON.stringify(input.seen)) + 8; // Les limites portent sur l’écriture, pas sur ce que voyait son auteur.
        client.seenWrites = seenWritesInput(input.seen, input.type === groupBatchType ? groupBatchLimit : undefined);
        delete input.seen;
      }
      if (input.type === 'op-list') return receiveOperationList(client, input, bytes, raw);
      const richCopyKind = gridCopyBatchKinds.get(input.type) ?? richCopyBatchKinds.get(input.type)
        ?? richRemovalBatchKinds.get(input.type) ?? sketchCutBatchKinds.get(input.type);
      const lifecycleKind = input.type === connectedShapeBatchType ? 'create' : richCopyKind ?? lifecycleBatchKinds.get(input.type);
      if (input.type === 'op-batch' || lifecycleKind || input.type === frameDropBatchType || input.type === areaBatchType || input.type === groupBatchType || input.type === pasteChangeBatchType || input.type === strokeCutBatchType || input.type === heldEditBatchType
        || input.type === imageSizeBatchType || input.type === layerStepBatchType || input.type === stickyClearBatchType || input.type === mindMapRichFontBatchType
        || input.type === stickyRichFontBatchType || input.type === objectRichFontBatchType || input.type === 'op-batch-connection-style' || input.type === 'op-batch-sticky-style'
        || input.type === colorBatchType) {
        batchId = identifier(input.id);
        if (Object.hasOwn(input, 'expectedDiagramMove')) throw invalid('Utilisez la commande de déplacement du diagramme.');
        if (Object.hasOwn(input, 'expectedDocumentRevision')) throw invalid('Utilisez la commande de fusion du document.');
        return receiveOperationBatch(client, input, bytes, batchId, lifecycleKind, richCopyKind);
      }
      const diagramMove = input.type === 'op-diagram-move';
      const documentMerge = input.type === 'op-document-merge';
      const richText = input.type === 'op-rich-text';
      const richCell = input.type === 'op-rich-cell';
      const textBackground = input.type === 'op-text-background';
      if (input.type !== 'op' && !diagramMove && !documentMerge && !richText && !richCell && !textBackground) {
        // Le type et le droit d’abord, puis sa place derrière les gestes déjà reçus.
        const director = breakoutTypes.has(input.type) ? breakouts : sharedPresentationTypes.has(input.type) ? presentations : undefined;
        if (!director) throw invalid('Message inconnu.');
        director.admit(client, input, raw.length);
        if (client.closed) return;
        return inTurn(client, () => director.handle(client, input, raw.length, time));
      }
      if (typeof input.op?.id === 'string' && input.op.id.length <= 128) opId = input.op.id;
      if (diagramMove) {
        requireEditor(client);
        const scope = writeScope(client, identifier(input.draftScope));
        if (raw.length > 2048 || Object.keys(input).length !== 3) throw invalid('Déplacement de diagramme invalide.');
        const operation = diagramMoveOperationInput(input.op);
        return writeApart(client, 'applyDiagramMove', () => [client.session.user.id, operation, scope, client.session.hash, client.ssoPrincipal],
          result => publishSingleOperation(client, operation, result), { opId });
      }
      if (documentMerge) {
        requireEditor(client);
        const scope = writeScope(client, identifier(input.draftScope));
        if (raw.length > documentMergeMessageLimit || Object.keys(input).length !== 3) {
          throw invalid('Enregistrement de la fusion du document invalide.');
        }
        const operation = documentMergeOperationInput(input.op);
        return writeApart(client, 'applyDocumentMerge', () => [client.session.user.id, operation, scope, client.session.hash, client.ssoPrincipal],
          result => publishSingleOperation(client, operation, result), { opId });
      }
      if (richText) {
        requireEditor(client);
        const scope = writeScope(client, identifier(input.draftScope));
        if (!client.richTextSupported || raw.length > richTextMessageLimit || Object.keys(input).length !== 3) {
          throw invalid('Modification du texte enrichi invalide.');
        }
        const operation = richTextOperationInput(input.op);
        const { observedRevision, expectedTextFormat, textFormat, ...plain } = operation;
        return writeApart(client, 'applyRichText', () => [client.session.user.id, operation, scope, client.session.hash, client.ssoPrincipal, client.richTextFeatures],
          result => publishSingleOperation(client, plain, result), { opId });
      }
      if (richCell) {
        requireEditor(client);
        const scope = writeScope(client, identifier(input.draftScope));
        if (!client.richTextFeatures.cells || raw.length > richTextMessageLimit || Object.keys(input).length !== 3) {
          throw invalid('Modification du texte enrichi de la cellule invalide.');
        }
        const operation = richCellOperationInput(input.op);
        return writeApart(client, 'applyRichCell', () => [client.session.user.id, operation, scope, client.session.hash, client.ssoPrincipal, client.richTextFeatures],
          result => publishSingleOperation(client, result.op ?? operation, result), { opId });
      }
      if (textBackground) {
        requireEditor(client);
        const scope = writeScope(client, identifier(input.draftScope));
        if (!client.textBackgrounds || raw.length > 2048 || Object.keys(input).length !== 3) {
          throw invalid('Modification du fond du texte invalide.');
        }
        if (client.room.breakoutSession || client.room.sharedPresentation) {
          throw new RequestError(409, 'text_background_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant de changer ce fond.');
        }
        const operation = textBackgroundOperationInput(input.op);
        const { expectedTextBackground, ...plain } = operation;
        return writeApart(client, 'applyTextBackground', () => [client.session.user.id, operation, scope, client.session.hash, client.ssoPrincipal],
          result => publishSingleOperation(client, plain, result), { opId });
      }
      const scope = writeScope(client, input.draftScope);
      requireEditor(client);
      if (Object.hasOwn(input, 'expectedDiagramMove')) throw invalid('Utilisez la commande de déplacement du diagramme.');
      if (Object.hasOwn(input, 'expectedDocumentRevision')) throw invalid('Utilisez la commande de fusion du document.');
      if (input.op?.expectedFrameLayout?.pictogramColor !== undefined) {
        if (!client.pictogramColorPrincipal || !input.draftScope || raw.length > 130_000 || Object.keys(input).length !== 3) {
          throw invalid('Cette connexion ne permet pas de modifier la couleur du pictogramme.');
        }
        if (client.room.breakoutSession || client.room.sharedPresentation) {
          throw new RequestError(409, 'pictogram_unavailable', 'Quittez les sous-groupes ou la présentation avant de changer la couleur.');
        }
        const operation = pictogramColorOperationInput(input.op);
        return writeApart(client, 'applyOperation', () => [client.session.user.id, operation, scope, client.pictogramColorPrincipal],
          result => publishSingleOperation(client, operation, result), { opId });
      }
      const operation = input.op?.expectedMindMapLink === undefined ? knownView(client, operationInput(input.op), input.op) : mindMapLinkOperationInput(input.op);
      if (operation.expectedFrameLayout?.textResize && !client.textResize) throw invalid('Redimensionnement du texte indisponible.');
      if (operation.expectedFrameLayout?.mindMapBranchStyle && (!client.mindMapBranchStyles || client.room.breakoutSession || client.room.sharedPresentation)) {
        throw invalid('Style de liaison de carte mentale indisponible dans cette connexion.');
      }
      if (operation.expectedMindMapLink && (client.room.breakoutSession || client.room.sharedPresentation)) {
        throw new RequestError(409, 'mind_map_link_unavailable', 'Quittez l’atelier en sous-groupes ou la présentation avant de changer cette liaison.');
      }
      if (queueCanvasWrite(client, operation, scope, bytes)) return;
      applyAlone(client, operation, scope);
    } catch (error) {
      sendOperationError(client, error, opId, batchId);
    }
  }

  /** Retirer un post-it peut en déplacer 198 autres, déplacer un planificateur tout ce qu’il contient : la connexion attend quand ces écritures ont épuisé sa seconde. */
  function requireCascadeCredit(client, operation) {
    renewCredit(client, Date.now());
    if (client.atomicOperations >= areaOperationLimit && (operation.kind !== 'update' || store.movesPlanner(client.boardId, operation))) {
      throw new RequestError(429, 'rate_limited', 'Trop de modifications groupées. Réessayez dans un instant.');
    }
  }
  /**
   * Le temps que prennent ses propres écritures ne renouvelle pas le crédit d’une personne : sinon, plus la base est lente, moins la limite
   * protège les autres. Son horloge s’arrête donc pendant qu’elle écrit, même si d’autres messages arrivent d’elle.
   */
  function renewCredit(client, time) {
    const own = time - client.writingTime - (client.writingSince === undefined ? 0 : Math.max(0, time - client.writingSince));
    if (own - client.creditWindow < 1000) return;
    client.creditWindow = own;
    client.atomicOperations = 0;
    client.checkedOperations = 0;
  }

  function applyAlone(client, operation, scope) {
    requireCascadeCredit(client, operation);
    writeAlone(client, operation, scope, false);
  }
  /**
   * Joue `work` à sa place derrière les gestes déjà reçus du tableau, une fois ceux-ci enregistrés et publiés. Le fil principal n’attend pas ;
   * les messages suivants de cette connexion, si.
   */
  function inTurn(client, work) {
    const { room, boardId } = client;
    pushWrites(room, true);
    if (!desks.parallel) return work();
    room.group = undefined;
    client.apart++;
    saving(client);
    if (!client.inbox) {
      client.inbox = [];
      client.inboxBytes = 0;
    }
    room.alone++;
    desks.turn(boardId, () => {
      room.alone--;
      client.apart--;
      try {
        if (!client.closed && !client.accessRevoked && (!organizationSsoActive || leaseCurrent(client)) && client.session.expiresAt > Date.now()) work();
      } catch (error) { sendOperationError(client, error); }
      saved(client);
    });
  }
  /** `front` : à la place d’un envoi groupé qui vient de l’écarter, avant ce qui attend. */
  function writeAlone(client, operation, scope, front, seen) {
    writeApart(client, 'applyMemberOperation', () => {
      // Ce que les écritures précédentes ont déplacé est compté : un envoi en rafale ne passe pas avant son addition.
      requireCascadeCredit(client, operation);
      return [client.session.user.id, client.session.hash, operation, scope, client.ssoPrincipal];
    }, result => publishSingleOperation(client, operation, result), { opId: operation.id, front, seen });
  }

  /**
   * Une écriture qui part seule, à sa place dans la file du tableau. Session et droits se relisent dans sa transaction. `args` rend ses
   * arguments au départ, ou lève un refus ; `publish` reçoit la réponse, avant tout ce que le fil principal écrit ensuite.
   */
  function writeApart(client, method, args, publish, { opId, batchId, front = false, seen = front ? undefined : client.seenWrites }) {
    const { room, session } = client;
    const fromPrivateRound = !front && client.fromPrivateRound;
    if (!front) {
      // Ce qui attendait passe d’abord : la même personne a pu écrire cet objet juste avant.
      pushWrites(room, true);
      room.group = undefined;
    }
    client.apart++;
    saving(client);
    room.alone++;
    let departed;
    const depart = () => {
      departed = performance.now();
      if (client.accessRevoked || session.expiresAt <= Date.now()) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
      const given = args();
      client.writingSince = Date.now(); // Un tableau écrit un geste à la fois : jamais deux ensemble pour une même connexion.
      return [method, ...given];
    };
    const job = seen ? 'seenCommand' : fromPrivateRound ? 'privateCommand' : 'command';
    desks.run(client.boardId, job, () => seen ? [seen, fromPrivateRound, ...depart()] : depart(), (failure, result) => {
      room.alone--;
      client.apart--;
      // La page est partie et une autre a rouvert le tableau entre-temps : cette écriture se publie à ceux qui y sont.
      if (client.closed) client.room = rooms.get(client.boardId) ?? client.room;
      // Un objet rétabli ou déplacé peut ramener une étape masquée.
      client.room.uncovered = false;
      try {
        if (failure) throw fromPrivateRound && !client.room.privateRoundActive ? latePrivateWriting(failure) : failure;
        publish(result);
      } catch (error) { sendOperationError(client, error, opId, batchId); }
      if (client.writingSince !== undefined) client.writingTime += Math.max(0, Date.now() - client.writingSince);
      client.writingSince = undefined;
      saved(client, performance.now() - departed);
    }, 'write', front);
  }

  /** Une page plus ancienne ne connaît pas les lignes figées ou masquées d’un tableau : ce qu’elle récrit les garde. */
  const joined = (sent, kept, read) => kept === sent ? sent : { ...kept, joinedPoints: true, expectedTableExtras: tableExtrasMark(read(sent.objectId).points, true) };
  const knownView = (client, operation, sent) => {
    const read = id => {
      // Une écriture de cet objet attend peut-être encore : la page ancienne se juge sur ce qu’elle laisse.
      if (client.room.writing || client.room.alone || client.room.writes.some(({ request }) => request.operation.objectId === id)) settleRoom(client.room);
      return store.liveObject(client.boardId, id);
    };
    if (!client.largeTables) refuseLargeTable(operation, read);
    const viewed = client.tableViews ? operation : keepTableView(operation, read);
    const typed = client.dynamicTables ? viewed : keepDynamicTable(viewed, read);
    if (!client.tableColumns) {
      const kept = keepTableExtras(typed, read);
      if (typed.kind !== 'update' || kept === typed) return kept;
      return typed.patch.points === undefined ? joined(typed, kept, read) : { ...kept, joinedBlock: true };
    }
    const expected = sent?.expectedTableExtras;
    // Une saisie, son annulation ou un envoi repris après une coupure ne porte que le texte : les mots mis en forme depuis par d’autres le suivent.
    if (typed.kind === 'update' && typed.patch.text !== undefined && typed.patch.points === undefined) return joined(typed, keepTableExtras(typed, read), read);
    return typeof expected === 'string' && expected.length < 40 && typed.kind === 'update' && typed.patch.points ? { ...typed, expectedTableExtras: expected } : typed;
  };

  function upgrade(request, socket, head, url) {
    socket.on('error', () => socket.destroy());
    const match = /^\/api\/boards\/([^/]+)\/live$/.exec(url.pathname);
    if (!match || request.method !== 'GET') return rejectUpgrade(socket, 404, 'Not Found');
    if (!allowsOrigin(request)) return rejectUpgrade(socket, 403, 'Forbidden');
    if (isFormerLivePage(url.searchParams)) return rejectUpgrade(socket, 409, 'Conflict');

    try {
      const boardId = identifier(decodeURIComponent(match[1]));
      if (!desks.parallel) return enter(request, socket, head, url, boardId, auth.readSession(request));
      const hash = auth.sessionHash(request);
      if (!hash) return rejectUpgrade(socket, 401, 'Unauthorized');
      readSession(hash, (error, session) => error ? refuseUpgrade(socket, error) : enter(request, socket, head, url, boardId, session && { ...session, hash }));
    } catch (error) { return refuseUpgrade(socket, error); }
  }

  function enter(request, socket, head, url, boardId, session) {
    let ssoPrincipal, accounts;
    try {
      if (!session) return rejectUpgrade(socket, 401, 'Unauthorized');
      if (closing || socket.destroyed) return socket.destroy();
      accounts = url.searchParams.getAll('account');
      if (accounts.length && (accounts.length !== 1 || accounts[0] !== session.user.id)) return rejectUpgrade(socket, 403, 'Forbidden');
      if (connectionsOf(session.user.id) >= accountConnectionLimit) return rejectUpgrade(socket, 429, 'Too Many Requests');
      if (organizationSsoActive) ssoPrincipal = { kind: 'member', accountId: session.user.id, sessionHash: session.hash, accountPins: accounts };
    } catch (error) { return refuseUpgrade(socket, error); }
    // Ce que la page sait lire, connu avant de lire le tableau.
    const client = (() => {
      const { user } = session;
      const tableViews = url.searchParams.getAll('tableViews');
      const dynamicTables = url.searchParams.getAll('dynamicTables');
      const tableColumns = url.searchParams.getAll('tableColumns');
      const largeTables = url.searchParams.getAll('largeTables');
      const canvasBounds = url.searchParams.getAll('canvasBounds');
      const canvasCenter = url.searchParams.getAll('canvasCenter');
      const boardSettings = url.searchParams.getAll('boardSettings');
      const workshopTools = url.searchParams.getAll('workshopTools');
      const workshopShapeTools = url.searchParams.getAll('workshopShapeTools');
      const participantTools = url.searchParams.getAll('participantTools');
      const workshopShapeCopy = url.searchParams.getAll('workshopShapeCopy');
      const workshopShapeBatch = url.searchParams.getAll('workshopShapeBatch');
      const workshopShapeBatchMixed = url.searchParams.getAll('workshopShapeBatchMixed');
      const workshopShapePaste = url.searchParams.getAll('workshopShapePaste');
      const stickyLockBatches = url.searchParams.getAll('stickyLockBatches');
      const selectionLockBatches = url.searchParams.getAll('selectionLockBatches');
      const facilitatorLockBatches = url.searchParams.getAll('facilitatorLockBatches');
      const facilitatorLockV3Release = url.searchParams.getAll('facilitatorLockV3Release');
      const facilitatorLockV3Placement = url.searchParams.getAll('facilitatorLockV3Placement');
      const parentAreas = url.searchParams.getAll('parentAreas');
      const parentAreaOutline = url.searchParams.getAll('parentAreaOutline');
      const stickyUnlockAll = url.searchParams.getAll('stickyUnlockAll');
      const pictogramColors = url.searchParams.getAll('pictogramColors');
      const imageSizeBatches = url.searchParams.getAll('imageSizeBatches');
      const textResize = url.searchParams.getAll('textResize');
      const stickyClearBatches = url.searchParams.getAll('stickyClearBatches');
      const stickyStyleBatches = url.searchParams.getAll('stickyStyleBatches');
      const layerStepBatches = url.searchParams.getAll('layerStepBatches');
      const followControls = url.searchParams.getAll('followControls');
      const reactionBursts = url.searchParams.getAll('reactionBursts');
      const tableIndependentCopies = url.searchParams.getAll('tableIndependentCopies');
      const tableIndependentCopyBatches = url.searchParams.getAll('tableIndependentCopyBatches');
      const canUseWorkshopTools = accounts.length === 1 && workshopTools.length === 1 && workshopTools[0] === '1';
      const presentationVeil = url.searchParams.getAll('presentationVeil');
      const presentationComments = url.searchParams.getAll('presentationComments');
      const presentationCommentPosting = url.searchParams.getAll('presentationCommentPosting');
      const richText = url.searchParams.getAll('richText');
      const textBackgrounds = url.searchParams.getAll('textBackgrounds');
      const colorBatches = url.searchParams.getAll('colorBatches');
      const richTextLists = url.searchParams.getAll('richTextLists');
      const richTextLinks = url.searchParams.getAll('richTextLinks');
      const richTextHighlights = url.searchParams.getAll('richTextHighlights');
      const richTextShapeLabels = url.searchParams.getAll('richTextShapeLabels');
      const richTextCells = url.searchParams.getAll('richTextCells');
      const richTextCellLists = url.searchParams.getAll('richTextCellLists');
      const richTextCellLinks = url.searchParams.getAll('richTextCellLinks');
      const richCopy = url.searchParams.getAll('richCopy');
      const objectDragCopies = url.searchParams.getAll('objectDragCopies');
      const gridAreaCopy = url.searchParams.getAll('gridAreaCopy');
      const gridAreaCut = url.searchParams.getAll('gridAreaCut');
      const stickySketchClipboard = url.searchParams.getAll('stickySketchClipboard');
      const noteStyleResets = url.searchParams.getAll('noteStyleResets');
      const noteTextStyleResets = url.searchParams.getAll('noteTextStyleResets');
      const shapeSizeResets = url.searchParams.getAll('shapeSizeResets');
      const mindMapStyleBatches = url.searchParams.getAll('mindMapStyleBatches');
      const mindMapBranchStyles = url.searchParams.getAll('mindMapBranchStyles');
      const mindMapRichFontBatches = url.searchParams.getAll('mindMapRichFontBatches');
      const stickyRichFontBatches = url.searchParams.getAll('stickyRichFontBatches');
      const objectRichFontBatches = url.searchParams.getAll('objectRichFontBatches');
      const connectionStyleBatches = url.searchParams.getAll('connectionStyleBatches');
      const objectConversionTagReset = url.searchParams.getAll('objectConversionTagReset');
      const objectShapeConversions = url.searchParams.getAll('objectShapeConversions');
      const objectShapeConversionTargets = url.searchParams.getAll('objectShapeConversionTargets');
      const objectShapeParagraphs = url.searchParams.getAll('objectShapeParagraphs');
      const noteConversionReleases = url.searchParams.getAll('noteConversionReleases');
      const objectConversionLooks = url.searchParams.getAll('objectConversionLooks');
      const presentationOutline = url.searchParams.getAll('presentationOutline');
      const presentationOutlineOrder = url.searchParams.getAll('presentationOutlineOrder');
      const outlineCovers = url.searchParams.getAll('outlineCovers');
      const presentationOutlineParagraphs = url.searchParams.getAll('presentationOutlineParagraphs');
      const presentationOutlineFrames = url.searchParams.getAll('presentationOutlineFrames');
      const presentationOutlineFocus = url.searchParams.getAll('presentationOutlineFocus');
      const presentationOutlineParagraphFocus = url.searchParams.getAll('presentationOutlineParagraphFocus');
      const presentationOutlineFrameFocus = url.searchParams.getAll('presentationOutlineFrameFocus');
      const presentationOutlineFrameVeil = url.searchParams.getAll('presentationOutlineFrameVeil');
      const presentationPlan = url.searchParams.getAll('presentationPlan');
      const stickyReactions = url.searchParams.getAll('stickyReactions');
      const stickyReactionNames = url.searchParams.getAll('stickyReactionNames');
      const stickyReactionCounts = url.searchParams.getAll('stickyReactionCounts');
      const noteEditors = url.searchParams.getAll('noteEditors');
      const nativeObjectEditors = url.searchParams.getAll('nativeObjectEditors');
      const nativeObjectInformation = url.searchParams.getAll('nativeObjectInformation');
      const objectEditors = url.searchParams.getAll('objectEditors');
      const objectActivity = url.searchParams.getAll('objectActivity');
      const richTextSupported = accounts.length === 1 && richText.length === 1 && richText[0] === '1';
      const lists = richTextSupported && richTextLists.length === 1 && richTextLists[0] === '1';
      const links = richTextSupported && richTextLinks.length === 1 && richTextLinks[0] === '1';
      const highlights = richTextSupported && richTextHighlights.length === 1 && richTextHighlights[0] === '1';
      const shapeLabels = richTextSupported && richTextShapeLabels.length === 1 && richTextShapeLabels[0] === '1';
      const canConvertShapes = shapeLabels && objectShapeConversions.length === 1 && objectShapeConversions[0] === '1';
      const canConvertToShapes = shapeLabels && objectShapeConversionTargets.length === 1 && objectShapeConversionTargets[0] === '1';
      const cells = richTextSupported && richTextCells.length === 1 && richTextCells[0] === '1';
      const cellLists = cells && richTextCellLists.length === 1 && richTextCellLists[0] === '1';
      const cellLinks = cells && richTextCellLinks.length === 1 && richTextCellLinks[0] === '1';
      const canCopyRichText = lists && links && richCopy.length === 1 && richCopy[0] === '1';
      const canUseWorkshopShapeBatch = canUseWorkshopTools && canCopyRichText && shapeLabels
        && workshopShapeBatch.length === 1 && workshopShapeBatch[0] === '1';
      const canCopyGridArea = canCopyRichText && gridAreaCopy.length === 1 && gridAreaCopy[0] === '1';
      const commentsSupported = presentationComments.length === 1 && presentationComments[0] === '1';
      const outlineSupported = accounts.length === 1 && presentationOutline.length === 1 && presentationOutline[0] === '1';
      const outlineParagraphs = outlineSupported && presentationOutlineParagraphs.length === 1 && presentationOutlineParagraphs[0] === '1';
      const outlineFrames = outlineParagraphs && presentationOutlineFrames.length === 1 && presentationOutlineFrames[0] === '1';
      const canCreateParentAreas = accounts.length === 1 && parentAreas.length === 1 && parentAreas[0] === '1';
      const outlineFocus = outlineSupported && presentationOutlineFocus.length === 1 && presentationOutlineFocus[0] === '1';
      const outlineParagraphFocus = outlineParagraphs && outlineFocus && presentationOutlineParagraphFocus.length === 1
        && presentationOutlineParagraphFocus[0] === '1';
      const outlineFrameFocus = outlineFrames && outlineParagraphFocus && presentationOutlineFrameFocus.length === 1
        && presentationOutlineFrameFocus[0] === '1';
      const veilSupported = presentationVeil.length === 1 && presentationVeil[0] === '1';
      return {
        boardId, session, ssoPrincipal,
        canvasBounds: accounts.length === 1 && canvasBounds.length === 1 && canvasBounds[0] === '1',
        boardSettings: accounts.length === 1 && boardSettings.length === 1 && boardSettings[0] === '1',
        canvasCenter: canvasBounds.length === 1 && canvasCenter.length === 1 && canvasCenter[0] === '1',
        textBackgrounds: accounts.length === 1 && textBackgrounds.length === 1 && textBackgrounds[0] === '1',
        colorBatches: accounts.length === 1 && textBackgrounds.length === 1 && textBackgrounds[0] === '1' && colorBatches.length === 1 && colorBatches[0] === '1',
        workshopTools: canUseWorkshopTools,
        workshopShapeTools: canUseWorkshopTools && workshopShapeTools.length === 1 && workshopShapeTools[0] === '1',
        participantTools: canUseWorkshopTools && participantTools.length === 1 && participantTools[0] === '1',
        workshopShapeCopy: canUseWorkshopTools && workshopShapeCopy.length === 1 && workshopShapeCopy[0] === '1',
        workshopShapeBatch: canUseWorkshopShapeBatch,
        workshopShapeBatchMixed: canUseWorkshopShapeBatch && workshopShapeBatchMixed.length === 1 && workshopShapeBatchMixed[0] === '1',
        workshopShapePaste: canUseWorkshopShapeBatch && workshopShapeTools.length === 1 && workshopShapeTools[0] === '1'
          && workshopShapePaste.length === 1 && workshopShapePaste[0] === '1',
        stickyLockBatches: accounts.length === 1 && stickyLockBatches.length === 1 && stickyLockBatches[0] === '1',
        selectionLockBatches: accounts.length === 1 && selectionLockBatches.length === 1 && selectionLockBatches[0] === '1',
        facilitatorLockBatches: accounts.length === 1 && facilitatorLockBatches.length === 1 && facilitatorLockBatches[0] === '1',
        facilitatorLockV3Release: accounts.length === 1 && facilitatorLockV3Release.length === 1 && facilitatorLockV3Release[0] === '1',
        facilitatorLockV3Placement: accounts.length === 1 && facilitatorLockV3Placement.length === 1 && facilitatorLockV3Placement[0] === '1',
        parentAreas: canCreateParentAreas,
        parentAreaOutline: canCreateParentAreas && outlineFrames && parentAreaOutline.length === 1 && parentAreaOutline[0] === '1',
        stickyUnlockAll: accounts.length === 1 && stickyUnlockAll.length === 1 && stickyUnlockAll[0] === '1',
        textResize: accounts.length === 1 && textResize.length === 1 && textResize[0] === '1',
        pictogramColorPrincipal: accounts.length === 1 && pictogramColors.length === 1 && pictogramColors[0] === '1'
          ? ssoPrincipal ?? { kind: 'member', accountId: user.id, sessionHash: session.hash, accountPins: accounts } : null,
        imageSizeBatches: accounts.length === 1 && imageSizeBatches.length === 1 && imageSizeBatches[0] === '1',
        stickyClearBatches: lists && links && stickyClearBatches.length === 1 && stickyClearBatches[0] === '1',
        stickyStyleBatches: accounts.length === 1 && stickyStyleBatches.length === 1 && stickyStyleBatches[0] === '1',
        tableViews: tableViews.length === 1 && tableViews[0] === '1',
        dynamicTables: dynamicTables.length === 1 && dynamicTables[0] === '1',
        tableColumns: tableColumns.length === 1 && tableColumns[0] === '1',
        largeTables: largeTables.length === 1 && largeTables[0] === '1',
        layerStepBatches: accounts.length === 1 && layerStepBatches.length === 1 && layerStepBatches[0] === '1',
        reactionBursts: reactionBursts.length === 1 && reactionBursts[0] === '1',
        followControls: accounts.length === 1 && followControls.length === 1 && followControls[0] === '1',
        tableIndependentCopyBatches: accounts.length === 1 && tableIndependentCopyBatches.length === 1 && tableIndependentCopyBatches[0] === '1',
        tableIndependentCopyPrincipal: cellLists && cellLinks && tableIndependentCopies.length === 1 && tableIndependentCopies[0] === '1'
          ? ssoPrincipal ?? { kind: 'member', accountId: user.id, sessionHash: session.hash, accountPins: accounts } : null,
        visitorCommentPrincipal: visitorComments && accounts.length === 1
          ? ssoPrincipal ?? { kind: 'member', accountId: user.id, sessionHash: session.hash, accountPins: accounts } : null,
        presentationVeil: veilSupported,
        presentationComments: commentsSupported,
        presentationOutline: outlineSupported,
        presentationOutlineOrder: outlineSupported && presentationOutlineOrder.length === 1 && presentationOutlineOrder[0] === '1',
        typingPreviews: url.searchParams.get('typingPreviews') === '1',
        objectMotions: url.searchParams.get('objectMotions') === '1',
        cursorPaths: url.searchParams.get('cursorPaths') === '1',
        outlineCovers: outlineSupported && outlineCovers.length === 1 && outlineCovers[0] === '1',
        presentationOutlineParagraphs: outlineParagraphs,
        presentationOutlineFrames: outlineFrames,
        presentationOutlineFocus: outlineFocus,
        presentationOutlineParagraphFocus: outlineParagraphFocus,
        presentationOutlineFrameFocus: outlineFrameFocus,
        presentationPlan: outlineFrames && presentationPlan.length === 1 && presentationPlan[0] === '1',
        presentationOutlineFrameVeil: outlineFrameFocus && veilSupported && presentationOutlineFrameVeil.length === 1
          && presentationOutlineFrameVeil[0] === '1',
        noteStyleResets: noteStyleResets.length === 1 && noteStyleResets[0] === '1',
        noteTextStyleResets: noteTextStyleResets.length === 1 && noteTextStyleResets[0] === '1',
        shapeSizeResets: shapeSizeResets.length === 1 && shapeSizeResets[0] === '1',
        mindMapStyleBatches: accounts.length === 1 && mindMapStyleBatches.length === 1 && mindMapStyleBatches[0] === '1',
        mindMapBranchStyles: store.mindMapBranchStyles && accounts.length === 1 && mindMapBranchStyles.length === 1 && mindMapBranchStyles[0] === '1',
        mindMapRichFontBatches: accounts.length === 1 && shapeLabels && lists && links && mindMapRichFontBatches.length === 1 && mindMapRichFontBatches[0] === '1',
        stickyRichFontBatches: accounts.length === 1 && lists && links && stickyRichFontBatches.length === 1 && stickyRichFontBatches[0] === '1',
        objectRichFontBatches: accounts.length === 1 && shapeLabels && lists && links && objectRichFontBatches.length === 1 && objectRichFontBatches[0] === '1',
        connectionStyleBatches: accounts.length === 1 && connectionStyleBatches.length === 1 && connectionStyleBatches[0] === '1',
        objectConversionTagReset: objectConversionTagReset.length === 1 && objectConversionTagReset[0] === '1',
        objectShapeConversions: canConvertShapes,
        objectShapeConversionTargets: canConvertToShapes,
        objectShapeParagraphs: canConvertShapes && canConvertToShapes && lists && links
          && objectShapeParagraphs.length === 1 && objectShapeParagraphs[0] === '1',
        noteConversionReleases: noteConversionReleases.length === 1 && noteConversionReleases[0] === '1',
        objectConversionLooks: canConvertShapes && canConvertToShapes && lists && links && objectConversionLooks.length === 1 && objectConversionLooks[0] === '1',
        stickyReactions: accounts.length === 1 && stickyReactions.length === 1 && stickyReactions[0] === '1',
        stickyReactionNames: accounts.length === 1 && stickyReactionNames.length === 1 && stickyReactionNames[0] === '1',
        stickyReactionCountsPrincipal: accounts.length === 1 && stickyReactionCounts.length === 1 && stickyReactionCounts[0] === '1'
          ? ssoPrincipal ?? { kind: 'member', accountId: user.id, sessionHash: session.hash, accountPins: accounts } : null,
        noteEditors: accounts.length === 1 && noteEditors.length === 1 && noteEditors[0] === '1',
        nativeObjectEditors: accounts.length === 1 && nativeObjectEditors.length === 1 && nativeObjectEditors[0] === '1',
        objectEditors: accounts.length === 1 && noteEditors.length === 1 && noteEditors[0] === '1' && objectEditors.length === 1 && objectEditors[0] === '1',
        nativeObjectInformation: accounts.length === 1 && nativeObjectInformation.length === 1 && nativeObjectInformation[0] === '1',
        objectActivity: accounts.length === 1 && objectActivity.length === 1 && objectActivity[0] === '1',
        richTextSupported,
        richTextFeatures: { lists, links, highlights, shapeLabels, cells, cellLists, cellLinks },
        richCopy: canCopyRichText,
        objectDragCopies: canCopyRichText && objectDragCopies.length === 1 && objectDragCopies[0] === '1',
        gridAreaCopy: canCopyGridArea,
        gridAreaCut: canCopyGridArea && gridAreaCut.length === 1 && gridAreaCut[0] === '1',
        stickySketchClipboard: canCopyRichText && stickySketchClipboard.length === 1 && stickySketchClipboard[0] === '1',
        presentationCommentPosting: accounts.length === 1 && commentsSupported
          && presentationCommentPosting.length === 1 && presentationCommentPosting[0] === '1',
        callsEnabled: allowsCalls?.(request) === true,
        noteGrantsAvailable: allowsBoardNoteGrants?.(request) === true,
        closed: false,
        saving: 0, apart: 0, writeTime: supposedWriteTime, writingTime: 0, writingSince: undefined, inbox: undefined, reading: false, afterSave: [], messages: 0, atomicOperations: 0, checkedOperations: 0,
        following: null, awaiting: undefined, viewSequence: 0,
        tab: tabName(url.searchParams.getAll('tab')), returns: false,
      };
    })();
    // Session, accès et contenu se lisent ensemble, sans écriture du tableau ni du fil principal entre deux (board-desks.mjs).
    let known, epoch;
    const { id: accountId } = session.user;
    opening.set(accountId, (opening.get(accountId) ?? 0) + 1);
    const asked = () => {
      if (closing || socket.destroyed) throw new URIError('closed'); // Refus sans suite : plus personne n’écoute.
      known = scenes.get(boardId);
      epoch = rightsEpoch();
      return { userId: session.user.id, sessionHash: session.hash, principal: ssoPrincipal, request: openingRequest(client), known: known?.revision, workshops: !rooms.has(boardId) };
    };
    const forgetOpening = () => {
      if (opening.get(accountId) > 1) opening.set(accountId, opening.get(accountId) - 1);
      else opening.delete(accountId);
    };
    const finish = (error, opened) => {
      forgetOpening();
      if (error) return refuseUpgrade(socket, error);
      if (closing || socket.destroyed) return socket.destroy();
      if (opened.ended) return rejectUpgrade(socket, 401, 'Unauthorized');
      if (opened.ssoLease && opened.ssoLease.validUntil <= organizationSsoNow()) return rejectUpgrade(socket, 403, 'Forbidden');
      const { revision } = opened.snapshot;
      if (opened.scene === undefined) opened.scene = known.scene;
      else if (opened.scene.length <= sceneCacheLimit) {
        scenes.delete(boardId);
        scenes.set(boardId, { revision, scene: opened.scene });
        if (scenes.size > 4) scenes.delete(scenes.keys().next().value);
      }
      try { wss.handleUpgrade(request, socket, head, websocket => admit(client, websocket, opened)); }
      catch (failure) { socket.destroy(); throw failure; }
    };
    if (!pods) return openBoard(boardId, asked, finish);
    let answered = false;
    const once = (error, opened) => { answered = true; finish(error, opened); };
    relay().connect(boardId, request, socket, head, {
      // Le droit de lire se vérifie d’abord : à qui ne l’a pas, rien ne dit que le tableau est ouvert ailleurs, ni même qu’il existe.
      person: () => session.user.id,
      right: () => ({ boardId, userId: session.user.id, sessionHash: session.hash, principal: ssoPrincipal }),
      allowed: () => store.stillReadable([boardId], session.user.id, ssoPrincipal).has(boardId),
      stranger: () => openBoard(boardId, asked, (error, opened) => once(error || opened.ended ? error : movedBoard(), opened)),
      here(leave) {
        const lease = pods.lease(boardId);
        let reads = 0;
        const read = () => openBoard(boardId, asked, (error, opened) => {
          // Un droit a changé quelque part pendant la lecture. La page entre aussitôt après cette relecture ; elle ne recommence que pour les siens.
          if (!error && !opened.ended && rightsEpoch() !== epoch) try {
            if (!sameRights(boardId, session, ssoPrincipal, opened)) {
              if (++reads < 5) return read();
              error = movedBoard();
            }
          } catch (failure) { error = failure; }
          try {
            // Le bail a pu passer, et même revenir, pendant la lecture : ce qui a été lu ne vaut alors plus rien.
            if (!error && !opened.ended && (lease === undefined || pods.lease(boardId) !== lease || relay().leaves(boardId))) once(movedBoard());
            else once(error, opened);
          } finally { leave(); }
        });
        read();
      },
    }).then(carried => { if (carried && !answered) forgetOpening(); }, error => { if (!answered) once(error); })
      .catch(error => { console.error('Canevif live upgrade:', errorName(error)); socket.destroy(); });
  }
  /** Vrai si cette page garde ce qu’elle a lu : la liste des personnes et l’échéance de sa preuve d’identité sont alors remises à jour. */
  function sameRights(boardId, { user, hash }, principal, opened) {
    const { board, draftScope } = opened.snapshot;
    const { open, access, barred } = store.standing([{ boardId, userId: user.id, sessionHash: hash, principal }]);
    const [role, scope] = access[boardId]?.[user.id] ?? [];
    if (!open.length || barred.length || role !== board.role || (scope ?? undefined) !== draftScope) return false;
    if (organizationSsoActive) opened.ssoLease = store.liveAccess(boardId, principal)?.ssoLease;
    if (opened.snapshot.members) opened.snapshot.members = store.members(boardId, user.id, role);
    return true;
  }
  const movedBoard = () => Object.assign(new Error('Board held by another pod'), { code: 'board_elsewhere' });
  /** Les ouvertures en cours tiennent déjà leur place : en lancer cent à la fois n’en fait pas lire plus. */
  const connectionsOf = accountId => (connectedUsers.get(accountId)?.size ?? 0) + (opening.get(accountId) ?? 0);
  function refuseUpgrade(socket, error) {
    if (error.code === 'board_moving' || error.code === 'board_elsewhere') return rejectUpgrade(socket, 503, 'Service Unavailable');
    if (error instanceof RequestError && error.code === 'organization_sso_required') return rejectUpgrade(socket, 403, 'Forbidden');
    if (error instanceof RequestError || error instanceof URIError) return rejectUpgrade(socket, 404, 'Not Found');
    console.error('Canevif live upgrade:', errorName(error));
    // Base injoignable, comme pour les autres demandes : la page réessaie.
    if (error.code === databaseLinkLost || isLeaseLost(error)) return rejectUpgrade(socket, 503, 'Service Unavailable');
    return rejectUpgrade(socket, 500, 'Internal Server Error');
  }

  function admit(client, websocket, { snapshot, ssoLease, animator, workshops: saved, ...opening }) {
    const { boardId, session, session: { user } } = client;
    // The snapshot already contains these revisions. Send them to existing peers before adding this one.
    flushOperations(rooms.get(boardId));
    let room = rooms.get(boardId);
    if (!room) {
      room = {
        boardId, clients: new Set(), clientsByUser: new Map(), editors: 0, presenceDirty: true, presencePending: new Set(), typingPending: new Set(), motionPending: new Set(), writtenAlone: new Set(), operations: [], operationBytes: 0,
        writes: [], group: undefined, writing: 0, alone: 0, writeTimer: undefined, asking: {}, uncovered: false,
        privateRoundActive: snapshot.privateRoundActive,
        anonymousRounds: snapshot.anonymousRounds,
        reactions: new Map(), reactionTimes: new Map(),
        followers: new Map(), dirtyViews: new Set(), viewSequence: 0, focusRequests: new Map(), follow: createFollowRoom(), awaiting: new Set(),
      };
      rooms.set(boardId, room);
      room.lease = pods?.hold(boardId);
      try { resumeWorkshops(room, saved); } catch (error) {
        // Mieux vaut une page qui se reconnecte qu’un tableau montré sans son voile.
        console.error('Canevif live workshop:', errorName(error));
        abandonWorkshops(room);
        if (room.follow.muteReactions) visitorPresence?.muteReactions(boardId, false);
        rooms.delete(boardId);
        workshops.forget(boardId);
        room.lease?.();
        websocket.on('error', () => {});
        return websocket.close(1012, 'Board moved');
      }
    }
    Object.assign(client, {
      socket: websocket, room, role: snapshot.board.role, draftScope: snapshot.draftScope, lastSeen: Date.now(), lastMessageAt: Date.now(), messageWindow: Date.now(), standstill: standstill.account(), creditWindow: Date.now(),
      presence: { userId: user.id, name: user.name, color: arrivalColor(room, user.id), x: 0, y: 0, active: false, changedAt: 0 },
    });
    room.clients.add(client);
    if (canEdit(client.role) && ++room.editors === 1) automaticVersions.editorConnected(boardId);
    if (!room.clientsByUser.has(user.id)) room.clientsByUser.set(user.id, new Set());
    room.clientsByUser.get(user.id).add(client);
    room.presenceDirty = true;
    if (!sessions.has(session.hash)) sessions.set(session.hash, new Set());
    sessions.get(session.hash).add(client);
    if (!connectedUsers.has(user.id)) connectedUsers.set(user.id, new Set());
    connectedUsers.get(user.id).add(client);
    websocket.on('error', () => {
      detach(client, true, true);
      websocket.terminate();
    });
    websocket.once('close', code => leave(client, comesBack(code)));
    client.health = watchPresence(websocket);
    // Le serveur répond à chaque « ping » reçu : ils comptent comme des messages.
    const control = () => { if (tooMany(client)) disconnect(client, 'Message limit exceeded'); };
    websocket.on('ping', control);
    websocket.on('pong', control);
    websocket.on('message', pods ? (raw, binary) => pods.guard(boardId, () => intake(client, raw, binary)) : (raw, binary) => intake(client, raw, binary));
    if (ssoLease) setSsoLease(client, ssoLease);
    // Avant d’envoyer le tableau : une arrivée refusée ne laisse rien en attente, et sa page espace ses retours.
    if (!relieve(user.id)) return disconnect(client, 'Account busy', 1013, true, true);
    hold(client, received.spend(user.id, 0)); // Une liaison neuve n’efface pas la dette du compte.
    sendSnapshot(client, snapshot, opening);
    sendCursorChatPolicy(client);
    followControl.attach(client, animator);
    for (const follower of [...room.awaiting]) if (follower.awaiting.userId === user.id) follow(follower, user.id);
    calls?.attach(client);
    if (room.sharedPresentation) presentations.attach(client);
    if (room.breakoutSession) breakouts.attach(client);
  }

  /**
   * Au-delà de ce qu’un compte peut laisser en attente, ses liaisons arrêtées depuis un battement cèdent. Un envoi qui avance n’est jamais coupé :
   * s’il ne reste que ceux-là, rend faux, et c’est la nouvelle arrivée qui reviendra plus tard.
   */
  function relieve(userId) {
    const own = [...connectedUsers.get(userId) ?? []];
    // Les liaisons déjà fermées dont la file n’est pas partie comptent encore, et cèdent d’abord.
    const closing = [...unsent].filter(({ session }) => session.user.id === userId);
    let waiting = [...own, ...closing].reduce((total, { socket }) => total + socket.bufferedAmount, 0);
    if (waiting <= liveBytes.waiting) return true;
    for (const { socket } of closing) {
      waiting -= socket.bufferedAmount;
      socket.terminate();
      if (waiting <= liveBytes.waiting) return true;
    }
    for (const { health } of own) health.measure();
    // Une page partie dont les écritures s’enregistrent encore reste : plus personne ne les renverrait.
    const stopped = own.filter(({ socket, health, departing, held }) => socket.bufferedAmount && !departing && !held && health.silentFor() > heartbeatInterval * 1.5);
    for (const client of stopped.sort((left, right) => left.health.aliveAt() - right.health.aliveAt())) {
      waiting -= client.socket.bufferedAmount;
      detach(client, true, true);
      client.socket.terminate();
      if (waiting <= liveBytes.waiting) return true;
    }
    return false;
  }

  /** `renewed` : la même personne vient de prouver de nouveau son identité. Sa page revient avec sa nouvelle session ; sa place l’attend, ses droits se relisent à son retour. */
  function endSession(hash, { renewed = false } = {}) {
    const connections = sessions.get(hash);
    if (!connections) return;
    const reason = renewed ? 'Session renewed' : 'Session ended';
    for (const client of connections) client.accessRevoked = true;
    for (const client of connections) disconnect(client, reason, 1008, true, renewed);
  }

  const timer = setInterval(flushPresence, presenceInterval);
  const operationTimer = setInterval(() => {
    for (const room of rooms.values()) flushOperations(room);
  }, operationInterval);
  const expiredCopies = pacedCleanup(store.pruneDeletedObjects, { parts: 18,
    allowed: () => versionOptions?.maintenanceAllowed?.() !== false && versionOptions?.tends?.() !== false,
    report: error => console.error('Canevif deleted-object recovery cleanup:', errorName(error)) });
  const recoveryTimer = setInterval(expiredCopies.run, 5000).unref();
  // Une commande d’exploitation ferme des sessions sans passer par ce processus : une seule lecture pour toutes, donc souvent.
  const sessionTimer = setInterval(() => {
    if (!sessions.size) return;
    try {
      const open = store.openSessions([...sessions.keys()]);
      for (const hash of [...sessions.keys()]) if (!open.has(hash)) endSession(hash);
    } catch (error) { console.error('Canevif session check:', errorName(error)); }
  }, sessionCheckInterval).unref();
  const heartbeat = setInterval(() => {
    const time = Date.now();
    for (const room of rooms.values()) {
      if (room.laser) {
        pruneLaserStreams(room.laser, time);
        if (!room.laser.timer && !room.laser.streams.size) room.laser = undefined;
      }
      for (const [request, lastRequest] of room.focusRequests) {
        if (time - lastRequest >= focusRequestInterval) room.focusRequests.delete(request);
      }
      for (const [userId, lastReaction] of room.reactionTimes) {
        if (time - lastReaction.at >= liveReactionLimits.confetti) room.reactionTimes.delete(userId);
      }
      for (const client of room.clients) {
        client.lastSeen = Math.max(client.lastSeen, client.health.aliveAt());
        if (client.health.silentFor() > heartbeatInterval * 3 || client.session.expiresAt <= time) {
          detach(client);
          client.socket.terminate();
          continue;
        }
        if (organizationSsoActive && !leaseCurrent(client)) continue;
        client.health.beat();
        if (client.presence.active && time - client.presence.changedAt >= 30_000) {
          client.presence.active = false;
          room.presenceDirty = true;
        }
      }
    }
  }, heartbeatInterval);
  timer.unref();
  operationTimer.unref();
  heartbeat.unref();

  return {
    ...(groupCalls && {
      beginPrivateCallTransition: calls.beginPrivateTransition,
      commitPrivateCallTransition: calls.commitPrivateTransition,
      abortPrivateCallTransition: calls.abortPrivateTransition,
      resolveGroupAdmission: calls.resolveGroupAdmission,
      groupRelayUnavailable() {
        calls.relayUnavailable();
        for (const room of rooms.values()) calls.pause(room);
      },
      groupRelayAvailable() {
        calls.relayAvailable();
        for (const room of rooms.values()) calls.pause(room);
      },
    }),
    ...(groupCalls?.groupScreens && {
      allowNewGroupScreenTransport: calls.allowNewScreenTransport,
      groupScreenTransportLost: calls.screenTransportLost,
    }),
    upgrade,
    /** Les objets d’un tableau ont changé sans nouvelle révision. */
    forgetScene(boardId) { scenes.delete(boardId); },
    /** À plusieurs pods, la salle peut être ailleurs : la base dit alors si des groupes y travaillent. */
    hasActiveBreakout(boardId) {
      const room = rooms.get(boardId);
      return room || !pods ? Boolean(room?.breakoutSession) : store.liveWorkshops.has(boardId, 'breakout');
    },
    nativeObjectEditContextBlocked(boardId) {
      const room = rooms.get(boardId);
      return Boolean(room?.privateRoundActive || room?.breakoutSession || room?.sharedPresentation);
    },
    publishPresentationOutline,
    publishOutlineCovers,
    publishVersionsChanged,
    presentationQuizContext(boardId, { presentation, frame, step }) {
      const room = rooms.get(boardId);
      const current = room?.sharedPresentation;
      const active = current?.frames[current.index];
      if (!active || current.id !== presentation || active.id !== frame || current.step !== step || current.veiled
        || current.mode !== 'frames' || !presentsRootFrame(current) || room.privateRoundActive || room.breakoutSession || current.host.away || !hasPresentationSession(current.host)) return null;
      return { frame: active, deck: current.byId, host: current.host, scope: current.scope };
    },
    broadcast(boardId, message) {
      const room = rooms.get(boardId);
      broadcast(room, message);
      if (room && message.type === 'board-classification-changed') refreshSharedOutline(room);
    },
    /** Pour un lien en lecture (visitor-animators.mjs) : les animateurs présents, et ce qu’ils regardent. */
    animatorsRoom: {
      present: boardId => forGuests(boardId, room => [...room.clientsByUser].flatMap(([userId, tabs]) => {
        const tab = [...tabs].find(client => client.animator && !client.closed);
        return tab ? [{ userId, name: tab.session.user.name, color: tab.presence.color }] : [];
      })) ?? [],
      view: (boardId, userId) => forGuests(boardId, room => room.privateRoundActive || ![...room.clientsByUser.get(userId) ?? []].some(client => client.animator && !client.closed) ? undefined : latestView(room, userId)),
    },
    publishBoardSettings(boardId, settings) {
      const message = JSON.stringify({ type: 'board-settings', settings });
      for (const client of rooms.get(boardId)?.clients ?? []) if (client.boardSettings && canReceiveContribution(client)) send(client, message);
    },
    publishCanvasBounds(boardId, canvasBounds) {
      const room = rooms.get(boardId);
      const encode = state => JSON.stringify({ type: 'board-canvas-bounds', canvasBounds: state });
      const [placed, origin] = [encode(canvasBounds), encode(originCanvasBounds(canvasBounds))];
      for (const client of room?.clients ?? []) {
        if (client.canvasBounds && canReceiveContribution(client)) send(client, client.canvasCenter ? placed : origin);
      }
      if (room) refreshSharedOutline(room);
    },
    broadcastContribution(boardId, message) { broadcastContribution(rooms.get(boardId), message); },
    publishWorkshopTools(boardId, workshopTools) {
      const messages = new Map();
      for (const client of rooms.get(boardId)?.clients ?? []) {
        if (!client.workshopTools || !canReceiveContribution(client)) continue;
        const variant = `${client.workshopShapeTools}${client.participantTools}`;
        if (!messages.has(variant)) messages.set(variant, JSON.stringify({ type: 'workshop-tools',
          workshopTools: workshopToolsProjection(workshopTools, client.workshopShapeTools, client.participantTools) }));
        send(client, messages.get(variant));
      }
    },
    publishOperation(boardId, commit, textFormat, tableTextFormat, background) {
      const room = rooms.get(boardId);
      if (room) commitOperation(room, commit, textFormat, undefined, tableTextFormat && { format: tableTextFormat },
        background && new Map([[commit.op.object.id, background]]));
    },
    publishObjectConversion(boardId, { commit, shapeConversion, shapeTargetConversion, shapeParagraphConversion }) {
      const room = rooms.get(boardId);
      if (!room) return;
      if (shapeConversion) {
        const capability = shapeParagraphConversion ? 'objectShapeParagraphs'
          : shapeTargetConversion ? 'objectShapeConversionTargets' : 'objectShapeConversions';
        return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, capability));
      }
      if (commit.op.patch.type === 'text' && commit.op.patch.tags?.length === 0) {
        return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, 'objectConversionTagReset'));
      }
      commitOperation(room, commit);
    },
    /** Des objets convertis ensemble : une page qui sait les montrer reçoit tout d’un bloc, les autres relisent le tableau. */
    publishObjectConversions(boardId, results) {
      if (results.length) broadcastOperationBatch(rooms.get(boardId), results.map(({ commit }) => commit),
        (target, message) => broadcastNoteStyleReset(target, message, 'objectConversionLooks'));
    },
    publishWorkshopShapeBatch(boardId, operations, formats) {
      broadcastRichBatch(rooms.get(boardId), operations, formats);
    },
    publishScenePlacement(boardId, placed, boardTags) {
      const room = rooms.get(boardId);
      if (!room) return;
      broadcastBoardTags(room, { boardTags });
      for (const { commits, formats, tableTextFormat } of scenePlacementRuns(placed)) {
        if (tableTextFormat) commitOperation(room, commits[0], undefined, false, { format: tableTextFormat });
        else broadcastRichBatch(room, commits, formats);
      }
    },
    publishOperations(boardId, operations) { broadcastOperationBatch(rooms.get(boardId), operations); },
    publishContributionOperations(boardId, operations) {
      broadcastOperationBatch(rooms.get(boardId), operations, broadcastContribution);
    },
    /** Un geste d’invité arrive d’un bloc, avec ses mises en forme. Seul un style retiré demande une relecture complète. */
    publishVisitorEdits(boardId, commits) {
      publishVisitorCommits(boardId, commits);
      if (commits.some(({ returnedStep }) => returnedStep)) publishPresentationOutline(boardId);
    },
    publishVisitorNoteOperation(boardId, commit, textFormat, shapeColor, connectorField, freeTextStyle, stickyAppearanceField) {
      const { op } = commit;
      const room = rooms.get(boardId);
      if (!room) return;
      if (stickyAppearanceField && op.kind === 'update' && op.patch[stickyAppearanceField] === null) {
        return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, null));
      }
      if (textFormat !== undefined) {
        if (op.kind === 'update' && op.patch.text === null) {
          return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, null));
        }
        return commitOperation(room, commit, textFormat);
      }
      if (shapeColor && op.kind === 'update' && op.patch[shapeColor] === null) {
        return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, null));
      }
      if (connectorField && op.kind === 'update' && op.patch[connectorField] === null) {
        return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, null));
      }
      const style = op.kind === 'update' ? visitorNoteTextStyleField(op.patch) : null;
      // Older member clients only understand a style reset on a sticky. Refresh their canonical view.
      if (freeTextStyle && style && op.patch[style] === null) {
        return broadcastOperationBatch(room, [commit], (target, message) => broadcastNoteStyleReset(target, message, null));
      }
      if (style && style !== 'fontSize' && op.patch[style] === null) {
        return broadcastOperationBatch(room, [commit],
          (room, message) => broadcastNoteStyleReset(room, message, 'noteTextStyleResets'));
      }
      const resetsStyle = op.kind === 'update' && (op.patch.color === null || op.patch.fill === null || op.patch.fontSize === null);
      broadcastOperationBatch(room, [commit], resetsStyle ? broadcastNoteStyleReset : broadcastContribution);
    },
    publishDocumentSuggestionChange(boardId, objectId) {
      const room = rooms.get(boardId);
      if (!room?.clients.size) return;
      const hint = JSON.stringify({ type: 'document-suggestions-changed', objectId });
      for (const client of room.clients) if (canReceiveContribution(client, canEdit)) send(client, hint);
    },
    publishNoteLastEditorBadges(boardId, hasBadges) {
      const room = rooms.get(boardId);
      if (!room?.clients.size) return;
      const hint = JSON.stringify({ type: 'note-editor-badges-changed', hasBadges });
      for (const client of room.clients) {
        if (client.noteEditors && hasPresentationSession(client) && canReceiveContribution(client)) send(client, hint);
      }
    },
    publishAccessRequests(userId, boardId) { sendToUser(userId, '{"type":"access-requests-changed"}', boardId); },
    publishOrganizationChange(userId) { publishAccountHint(userId, 'organizations-changed'); },
    /** Nouveau nom : curseurs et présence aussitôt, puis la liste des personnes de chaque tableau ouvert. */
    renameAccount(userId, name, boardIds) {
      const renamed = new Set();
      for (const client of connectedUsers.get(userId) ?? []) {
        if (client.session.user.name !== name) renamed.add(client.room);
        client.session = { ...client.session, user: { ...client.session.user, name } };
        client.presence = { ...client.presence, name, changedAt: Date.now() };
        client.room.presenceDirty = true;
        send(client, JSON.stringify({ type: 'account-renamed', userId, name }));
      }
      // Qui présente ou anime peut être parti un instant : sa place, gardée, porte aussi le nouveau nom.
      for (const boardId of boardIds) if (rooms.has(boardId)) renamed.add(rooms.get(boardId));
      for (const room of renamed) { presentations.renamed(room, userId, name); breakouts.renamed(room, userId, name); }
      for (const boardId of boardIds) if (rooms.has(boardId)) this.refreshMembers(boardId, { sceneUnchanged: true });
    },
    publishAccountNotificationsChange(userId) { publishAccountHint(userId, 'notifications-changed'); },
    refreshClassifications(organizationId) {
      if (!rooms.size) return;
      for (const { boardId, label } of store.classifications.forOpenBoards(organizationId, rooms.keys())) {
        const room = rooms.get(boardId);
        broadcast(room, { type: 'board-classification-invalidated', label });
        if (room) refreshSharedOutline(room);
      }
    },
    /** Sans espace nommé, le plafond de l’installation a changé : tous les tableaux ouverts sont concernés. */
    refreshVisitorLinks(organizationId) {
      if (!rooms.size) return;
      if (organizationId === undefined) {
        for (const room of rooms.values()) broadcast(room, { type: 'board-visitor-links-changed' });
        return;
      }
      for (const { boardId } of store.classifications.forOpenBoards(organizationId, rooms.keys())) {
        broadcast(rooms.get(boardId), { type: 'board-visitor-links-changed' });
      }
    },
    publishCommentFollowChange(userId, boardId) { sendToUser(userId, '{"type":"comment-follows-changed"}', boardId); },
    leadWrites,
    /** Les pages des salles de ce pod, relayées comprises, avec les droits que chacune croit avoir. */
    pages: () => [...rooms.values()].flatMap(({ clients }) => [...clients]).map(({ boardId, session, role, draftScope, animator, ssoPrincipal }) =>
      ({ boardId, userId: session.user.id, sessionHash: session.hash, role, draftScope, animator, principal: ssoPrincipal })),
    /** Ses pages se reconnectent (1012), sans rien enregistrer ici. */
    closeBoard,
    cutUnsent,
    /** Pour le relais entre pods (pod-relay.mjs). */
    rooms: {
      release: releaseBoard,
      people: boardId => boardId === undefined ? [...rooms.values()].reduce((total, { clients }) => total + clients.size, 0) : rooms.get(boardId)?.clients.size ?? 0,
      /** Un atelier s’enregistre et se reprend (live-workshops.mjs) ; seul un appel vit encore en mémoire. */
      movable: boardId => { const room = rooms.get(boardId); return !room || !calls?.holds(room); },
    },
    publishStickyReactions(boardId, objectId, createdRevision) {
      for (const client of rooms.get(boardId)?.clients ?? []) {
        if (client.stickyReactionObject === objectId) notifyStickyReactions(client);
        const view = client.stickyReactionCountsWatch;
        if (view && !view.invalidated && createdRevision <= view.observedRevision && view.objectIds.has(objectId)
          && hasPresentationSession(client) && store.canReceiveStickyReactions(workshopRights(client))) {
          view.invalidated = true;
          send(client, JSON.stringify({ type: 'sticky-reaction-counts-changed', watchId: view.watchId }));
        }
      }
    },
    disconnectMember(boardId, userId) {
      const room = rooms.get(boardId);
      const clients = room?.clientsByUser.get(userId);
      if (clients) {
        for (const client of clients) client.accessRevoked = true;
        for (const client of clients) disconnect(client, 'Access revoked', 1008, false);
      }
      if (room?.breakoutSession) breakouts.revalidate(room);
    },
    publishNotifications,
    /** Personnes présentes qui peuvent voter : membres par compte, visiteurs contributeurs par session. */
    voters: boardId => ({ users: [...rooms.get(boardId)?.clientsByUser.keys() ?? []], sessions: visitorPresence?.contributors(boardId) ?? [] }),
    votingStarted(boardId) {
      const room = rooms.get(boardId);
      if (room) pauseFollowing(room);
    },
    /**
     * Un vote commence, finit ou s’efface : chacun le relit avec ses propres droits. Au départ, le signal désigne le compte qui le lance,
     * s’il est dans la liste des présents ; rien n’en est gardé.
     */
    votingChanged(boardId, startedBy) {
      const room = rooms.get(boardId);
      if (room) distributeGroupEvent(room, JSON.stringify({ type: 'voting-changed', ...(startedBy && room.clientsByUser.has(startedBy) && { startedBy }) }));
    },
    /** Une activité s’ouvre ou se clôt. Le signal ne dit rien de plus : chacun la relit avec ses propres droits. */
    activitiesChanged(boardId) {
      const room = rooms.get(boardId);
      if (room) distributeGroupEvent(room, '{"type":"activities-changed"}');
    },
    /** Une part d’une révélation en cours, puis le temps de la laisser partir : le reste du travail passe entre deux parts. */
    /** Les parts d’une révélation. Leurs notes ne sont plus privées : leurs auteurs, et eux seuls, relisent ce qui leur reste, une fois par `revealNewsMs` au plus. */
    revealNews(boardId) {
      const awaited = new Set();
      let next = 0;
      const tell = () => {
        for (const author of awaited) for (const client of rooms.get(boardId)?.clientsByUser.get(author) ?? []) sendGroupEvent(client, '{"type":"private-workshop-changed","active":true}');
        awaited.clear();
        next = performance.now() + revealNewsMs;
      };
      return {
        publish(operations, authors) {
          const room = rooms.get(boardId);
          if (room) broadcastRevealed(room, operations);
          for (const author of authors) awaited.add(author);
          if (performance.now() >= next) tell();
        },
        /** Finie, la manche s’annonce à tous ; interrompue, il reste des auteurs à prévenir. */
        end() { if (awaited.size && rooms.get(boardId)?.privateRoundActive) tell(); },
      };
    },
    async revealPause(boardId) {
      const limit = performance.now() + revealPauseMs;
      do await new Promise(resolve => setTimeout(resolve, 20));
      while (performance.now() < limit && [...rooms.get(boardId)?.clients ?? []].some(({ socket }) => socket.bufferedAmount > ephemeralBufferLimit));
    },
    publishPrivateWorkshop(boardId, operations, active, authorId) {
      const room = rooms.get(boardId);
      if (!room) return;
      if (room.privateRoundActive !== active) {
        flushOperations(room);
        room.privateRoundActive = active;
        if (active) {
          room.cursorChat?.clearAll();
          room.typing?.clearAll();
          room.motions?.clearAll();
          pauseFollowing(room);
          for (const stream of room.laser?.streams.values() ?? []) stream.pending = [];
          for (const client of room.clients) client.presence = { ...client.presence, x: 0, y: 0, active: false };
          cursorPaths.forget(room.boardId);
          room.presenceDirty = true;
        }
        if (active && room.breakoutSession) breakouts.stop(room);
        calls?.pause(room);
        if (room.sharedPresentation) presentations.pause(room);
        for (const client of room.clients) sendCursorChatPolicy(client, sendGroupEvent);
      }
      broadcastRevealed(room, operations);
      const change = JSON.stringify({ type: 'private-workshop-changed', active, ...(active && { anonymousRounds: store.privateWorkshop.anonymousRounds(boardId) }) });
      if (authorId) {
        for (const client of room.clientsByUser.get(authorId) ?? []) sendGroupEvent(client, change);
      } else {
        distributeGroupEvent(room, change);
      }
    },
    refreshMembers(boardId, { sceneUnchanged = false } = {}) {
      if (organizationSsoActive && rooms.size) {
        for (const { boardId: targetId } of store.syncedCopies.relatedBoards(boardId, [...rooms.keys()])) {
          broadcast(rooms.get(targetId), { type: 'synced-copies-invalidated' });
        }
      }
      const room = rooms.get(boardId);
      if (!room) return;
      const revoked = [];
      const retained = [];
      // Detaching even one socket may send room state. Update all delivery gates first.
      for (const client of room.clients) {
        const userId = client.session.user.id;
        let access;
        try {
          if (organizationSsoActive) {
            const validated = store.liveAccess(boardId, client.ssoPrincipal);
            access = validated?.board;
            if (validated) setSsoLease(client, validated.ssoLease);
          } else access = store.access(boardId, userId);
        } catch (error) {
          if (!(error instanceof RequestError) || error.code !== 'organization_sso_required') throw error;
          client.accessRevoked = true;
          revoked.push([client, ssoCloseReason]);
          continue;
        }
        if (!access) {
          client.accessRevoked = true;
          revoked.push([client, 'Access revoked']);
          continue;
        }
        const previousRole = client.role;
        const wasEditing = canEdit(previousRole);
        client.role = access.role;
        client.draftScope = access.draft_scope ?? undefined;
        const isEditing = canEdit(client.role);
        if (wasEditing && !isEditing) room.editors--;
        if (!wasEditing && isEditing && ++room.editors === 1) automaticVersions.editorConnected(boardId);
        retained.push({ client, userId, previousRole, wasEditing, isEditing });
      }
      for (const [client, reason] of revoked) disconnect(client, reason, 1008, false);
      flushOperations(room);
      for (const { client, userId, previousRole, wasEditing, isEditing } of retained) {
        if (client.closed || (organizationSsoActive && !leaseCurrent(client))) continue;
        const roleChanged = client.role !== previousRole;
        const ownershipChanged = roleChanged && (client.role === 'owner' || previousRole === 'owner');
        if (!canComment(client.role)) {
          room.reactions.delete(userId);
          client.presentationCommentView = undefined;
        }
        followControl.refreshAnimator(client);
        if (!client.animator) clearLaser(client);
        if (!isEditing) {
          room.cursorChat?.clear(client);
          room.typing?.clear(client);
          room.motions?.clear(userId, client);
        }
        if (room.sharedPresentation) presentations.revalidate(client, isEditing);
        let members;
        if (roleChanged && (!sceneUnchanged || ownershipChanged)) {
          let snapshot;
          try { snapshot = store.snapshot(boardId, userId, { includeWorkshopTimer: true }, client.ssoPrincipal); }
          catch (error) {
            if (!(error instanceof RequestError) || error.code !== 'organization_sso_required') throw error;
            closeExpiredSso(client);
            continue;
          }
          sendSnapshot(client, snapshot);
          members = snapshot.members;
        } else {
          members = store.members(boardId, userId, client.role);
        }
        refreshCursorChat(client);
        send(client, JSON.stringify({ type: 'members', members, draftScope: client.draftScope }));
      }
      if (room.clients.size) {
        if (room.breakoutSession) breakouts.revalidate(room);
        if (calls) calls.revalidate(room.clients.values().next().value);
        flushOperations(room);
        broadcast(room, { type: 'card-assignees', assignments: store.cardAssignees(boardId) });
      }
    },
    endSession,
    restartConnections() {
      flushCanvasWrites();
      for (const room of rooms.values()) flushOperations(room);
      for (const room of [...rooms.values()]) {
        abandonWorkshops(room);
        for (const client of [...room.clients]) disconnect(client, 'Service restart', 1012, false);
      }
    },
    close() {
      closing = true;
      flushCanvasWrites();
      for (const room of rooms.values()) flushOperations(room);
      automaticVersions.close();
      clearInterval(timer);
      clearInterval(operationTimer);
      clearInterval(recoveryTimer);
      expiredCopies.stop();
      clearInterval(heartbeat);
      clearInterval(sessionTimer);
      clearInterval(callTimer);
      clearInterval(workshopTimer);
      livePace.close();
      calls?.close();
      for (const room of rooms.values()) {
        clearTimeout(room.laser?.timer);
        room.laser = undefined;
        abandonWorkshops(room);
      }
      workshops.close();
      for (const socket of wss.clients) socket.terminate();
      wss.close();
    },
  };
}
