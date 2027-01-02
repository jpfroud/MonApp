import { concealCovered } from './outline-covered-view.mjs';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { asker, goneError, unasked } from './asker.mjs';
import { canvasCommitLimit } from './canvas-commit-limit.mjs';
import { announcedTo, openDatabase, openScratchDatabase, runTransaction, transactionState } from './database.mjs';
import { accountColorPaletteSchema, installAccountColorPaletteTable } from './account-color-palette-schema.mjs';
import { createAccountColorPalette } from './account-color-palette.mjs';
import { setImmediate as yieldImportTurn } from 'node:timers/promises';
import { atomicLifecycleMessageLimit, boardObjectInput, connectionStyleBatch, coordinate, detachVideoAttachment, hasCardDates, hasCardFields, identifier, objectSignature, recordedStates, invalid, isFormattingUpdate, mindMapStyleBatch, operationInput, requireRecord, RequestError, signature, stickyFormattingBatch, stickyStyleBatch, stickyResizeBatchRevision, stripCardAssignee, validatePrototypeBranchMode, validatePrototypeControl,
  validateCardDateRange, validateChartText, validateDocumentText, validateGroupedFormattingTarget, validateLargeText, validateLineStyleTarget } from './validation.mjs';
import { createVisitorLinks, visitorSchema } from './visitor-links.mjs';
import { withoutRestingFields } from './table-rest.mjs';
import { prepareCompetingWrites, visitorHistoryV13Table, visitorHistoryV13Trigger, visitorNoteHistoryV13Schema } from './visitor-note-history.mjs';
import { stickyReactionCounterObjects, stickyReactionCounterSchema,
  stickyReactionIncarnationsCurrent } from './sticky-reaction-counter-schema.mjs';
import { stickyReactionCompensationObjects, stickyReactionCompensationSchema,
  discardEndedStickyReactionReceipts, stickyReactionCompensationConsistent } from './sticky-reaction-compensation-schema.mjs';
import { createVisitorComments } from './visitor-comments.mjs';
import { createWorkshopTools, hasWorkshopMixedTypes, initializeWorkshopTools, isWorkshopCopySource,
  isWorkshopMixedCopySource, workshopToolRestriction } from './workshop-tools.mjs';
import { createStickyReactions, stickyReactionsSchema } from './sticky-reactions.mjs';
import { isVisitorBasicShape, isVisitorBasicShapeType, isVisitorConnectorAnchor, isVisitorConnectorStyleField, isVisitorNoteTextStyleField,
  isVisitorRemovableNote, isVisitorShapeColorField, isVisitorStickyTagTarget, isVisitorStickyTagsValue, isVisitorStickyStrokeValue, isVisitorStickyStrokeWidthValue, isVisitorStickyShapeValue, isVisitorStyledConnector,
  visitorNoteBounds, visitorNoteColors, visitorNoteTextStyleField, visitorStickyTags, visitorStickyTagsValues, visitorStickyStrokeValues, visitorStickyStrokeWidthValues, visitorStickyShape, visitorStickyShapeValues }
  from './visitor-note-operations.mjs';
import { createOrganizationColorPalette } from './organization-color-palette.mjs';
import { createOrganizationFilePolicy } from './organization-file-policy.mjs';
import { createIdentityLinkGuard } from './identity-links-guard.mjs';
import { createOrganizationMemberRules, organizationMemberRulesSchema } from './organization-member-rules.mjs';
import { createBoardInviters, inviteAuthor, signedInvite } from './board-inviters.mjs';
import { createBoardAi } from './ai/board-ai.mjs';
import { planNoteThemeClusters } from './note-theme-cluster-layout.mjs';
import { createOrganizationVisitorPolicy, organizationVisitorPolicySchema } from './organization-visitor-policy.mjs';
import { copyShift, placesTaken } from './copy-place.mjs';
import { isTableContentField, tableObjectPatch } from './table-content-patch.mjs';
import { carryHighlights, hasRichTextLinks, isEditableRichTextLabelType, keepUnseenHighlights, normalizeEditableLabelFormat, projectEditableLabelFormat, richTextShapeLabelTypes,
  restoreEditableLabelLinks, seesFormat } from './board-rich-text.mjs';
import { highlightBytes, boardHighlightsSql, highlightColumn } from './board-text-highlights.mjs';
import { boardRichTextSchema, createBoardRichTextStore, richTextPermitRequired } from './board-rich-text-store.mjs';
import { boardRichTableCellsSchema, createBoardRichTableCells, normalizeTableRichCellFormats, preservesTableRichCellFormats, projectTableRichCellFormat,
  tableRichCellKey, tableRichCellPosition } from './board-rich-table-cells.mjs';
import { normalizeNativeRichTextFormats, normalizeNativeTableTextFormats } from './board-native-rich-text.mjs';
import { nativeArchiveBatchBytes, nativeArchiveBatchForbidden, nativeArchiveBatchTooLarge, nativeArchiveFileBytes,
  packNativeArchiveBatch } from './native-archive-batch.mjs';
import { carriedOthers, fitsUnderGrid, layoutGridArea, othersUnderGrid, widthOfOthers } from './grid-area-layout.mjs';
import { gridMembers } from './grid-area-settle.mjs';
import { phrase } from './phrase.mjs';
import { createProcessKeys, signedBy } from './process-keys.mjs';
import { boardWord } from './board-words.mjs';
import { columnTag, isPlanner, isPlannerColumn, plannersOf } from './planner.mjs';
import { createPlannerWrites } from './planner-writes.mjs';
import { gridNoteAppearance } from './grid-area-command.mjs';
import { createVisitorEdits, isVisitorEditable } from './visitor-board-edits.mjs';
import { createSeenWrites } from './seen-writes.mjs';
import { createGridAreaStore, gridAreaLimit, gridAreaNoteUndoField, gridAreaPermitRequired, gridAreaSchema, gridSettledField, withoutGridArea } from './grid-area-store.mjs';
import { coordinateLimit, createGridAreaWrites, fitsGrid, gridAreaFull, gridAreaManaged, gridAreaTooLarge } from './grid-area-writes.mjs';
import { frameAppearance, newFrameStyle, omitDefaultFrameAppearance, shownFrame } from './frame-appearance.mjs';
import { gridCutDependencies } from './board-grid-cut-order.mjs';
import { attachNativeGridAreas, gridAreaIds, nativeGridAreasFromObjects, normalizeNativeGridAreas } from './board-native-grid-areas.mjs';
import { anchoredConnector, connectedShapePair, isConnectedShapeSource, isConnectorDropSource } from './connected-shape.mjs';
import { connectorStepAnchor, connectorStepEndpointAnchor, connectorStepPlan, connectorStepReason } from './connector-step-layout.mjs';
import { connectorAttachmentAnchor, connectorAttachmentChanged, connectorAttachmentEligible, connectorAttachmentPatch,
  connectorAttachmentShape } from './connector-attachments.mjs';
import { connectorStepConflict, connectorStepDigest, connectorStepReceiptSchema, createConnectorStepReceipts } from './connector-step-receipts.mjs';
import { isSelectionLockTarget } from './sticky-lock-batch.mjs';
import { createFacilitatorLocks, facilitatorLockClaimSchema, initializeFacilitatorLocks, inspectFacilitatorLocks, requireFacilitatorLockPrincipal } from './facilitator-locks.mjs';
import { facilitatorLockV3, isFacilitatorLockTarget } from './facilitator-lock-contract.mjs';
import { createFacilitatorLockBatches } from './facilitator-lock-batches.mjs';
import { createStickyUnlockAll, stickyUnlockAllSchema } from './sticky-unlock-all.mjs';
import { accessRequestSchema, createAccessRequests } from './access-requests.mjs';
import { createAccountProfile, createUnprovenAddresses } from './account-profile.mjs';
import { createBoardInvitees, maskedAddress } from './board-invitees.mjs';
import { createBoardPeople } from './board-people.mjs';
import { activitiesSchema, createActivities, migrateActivities } from './activities.mjs';
import { createVisitorPresentation } from './visitor-presentation.mjs';
import { createVoting } from './voting.mjs';
import { createPresentationQuizzes, createPresentationQuizTiming, migratePresentationQuizTiming, presentationQuizSchema }
  from './presentation-quiz.mjs';
import { activityMaterializationsSchema, createActivityExportBudget, materializeActivity } from './activity-materialization.mjs';
import { activityAudienceSchema, createActivityAudience } from './activity-audience.mjs';
import { activityAudienceRankingSchema, createActivityAudienceRanking } from './activity-audience-ranking.mjs';
import { initializeGuestQuizProofBundles } from './activity-audience-proof-bundles.mjs';
import { createOrganizationActivityAudience, organizationActivityAudienceSchema } from './organization-activity-audience.mjs';
import { attachmentPageOperations, attachmentPageReceiptLimit, attachmentPageReceiptSchema, attachmentPagesTooLarge } from './attachment-pages.mjs';
import { attachmentTranscriptSchema, createAttachmentTranscripts } from './attachment-transcripts.mjs';
import { boardAppearanceSchema, createBoardAppearance, defaultBoardBackground } from './board-appearance.mjs';
import { carriedTagColors } from './board-tag-rules.mjs';
import { checkTableExtras, hasOwnWords, isTableExtra, keepTableExtras } from './table-extras.mjs';
import { boardTagsRejection, createBoardTags, isBoardTagsRejection, withoutBoardTags } from './board-tags.mjs';
import { boardCanvasBoundsSchema, createBoardCanvasBounds } from './board-canvas-bounds.mjs';
import { createBoardSettings } from './board-settings.mjs';
import { centeredOnCanvas, fitsOnCanvas } from './canvas-area.mjs';
import { clipboardSelectionCenter, isShapeRotationTarget, isValidTurn, shapeRotationDegrees, rotatedShapeBounds, shapeRotationPermitRequired, shapeRotationSchema } from './shape-rotation.mjs';
import { isTextBackgroundTarget } from './text-background.mjs';
import { createVersionExtras } from './version-extras.mjs';
import { colorBatchHash, isColorBatchTarget } from './text-background-batch.mjs';
import { imageSizeWithinCanvas, isImageSizeTarget } from './image-sizing.mjs';
import { checkStickyClearContent, stickyClearChanged, stickyClearFormats, stickyClearUnavailable } from './sticky-clear.mjs';
import { stickyLookStyles } from './sticky-look.mjs';
import { createStickyReactionCompensation, stickyClearReactionContentHash, stickyReactionCompensationChanged,
  stickyReactionCompensationFull, stickyReactionCompensationUnavailable } from './sticky-clear-reactions.mjs';
import { createObjectActivityReader } from './object-activity.mjs';
import { checkLayerStepOrder, layerStepChanged } from './layer-step.mjs';
import { outlinedObjectQuery, pasteChangePrivateWorkshop, pasteFormChanged, requirePastedType } from './paste-change.mjs';
import { strokeCutChanged } from './stroke-cut.mjs';
import { isHoldTarget } from './hold-target.mjs';
import { boardHoldsSql, heldObjectSql, objectHoldGuard } from './object-holds.mjs';
import { formatAsShape, isConversionShapeType, isConvertibleBoardObject, isPlainShape, isReshapableBoardObject, isShapeConversionSource, noteParagraphStyle,
  noteFormatStyle, paragraphNoteStyle, shapeNoteStyle, shapeParagraphStyle } from './board-object-conversion.mjs';
import { isDragCopySource } from './note-drag.mjs';
import { archiveRecoveryWindow, boardArchiveSchema, createBoardArchive, missingArchiveDates } from './board-archive.mjs';
import { expiredSessionBatch } from './paced-cleanup.mjs';
import { fillMissing } from './missing-rows.mjs';
import { boardRetentionSchema, boardUnderRetentionHold, createBoardRetention } from './board-retention.mjs';
import { createAttachmentPreviews, createAttachmentPreviewStore } from './attachment-previews.mjs';
import { boardAttachmentsSchema, createBoardAttachments, expiredFileBatch } from './board-attachments.mjs';
import { boardBatchImportDigest } from './board-batch-import-plan.mjs';
import { createHiddenBoards } from './hidden-boards.mjs';
import { boardBatchImportStagingSchema, createBoardBatchImportStaging, importedObjectChunkBytes, importedObjectChunkSize, importChunkEnd, importStagingBusy,
  maximumImportStages } from './board-batch-import-staging.mjs';
import { boardTableFieldsSchema, createBoardTableFields } from './board-table-fields.mjs';
import { boardTableSharedViewSchema, createBoardTableSharedViews } from './board-table-shared-view.mjs';
import { boardReadGrantSchema, createBoardReadGrants, initializeBoardReadGrantChangeFeed } from './board-read-grants.mjs';
import { boardNoteGrantSchema, createBoardNoteGrants, prepareActiveManagedNote } from './board-note-grants.mjs';
import { portableTableFields, sameTableFieldState, validateTableFieldCells } from './table-field-data.mjs';
import { parseTableText, serializeTableText, validateTableEditText } from './table-text.mjs';
import { applyTableFormulas } from './table-formula.mjs';
import { boardClassificationSchema, classificationWithFloor, createBoardClassification } from './board-classification.mjs';
import { boardCoversSchema, createBoardCovers } from './board-covers.mjs';
import { createMotionTargets } from './motion-targets.mjs';
import { createCurtainReader, createTypingTargets } from './typing-targets.mjs';
import { createBoardPreviews } from './board-preview.mjs';
import { boardDetailsSchema, createBoardDetails } from './board-details.mjs';
import { createBoardSharing } from './board-sharing.mjs';
import { boardCopyLinks } from './board-copy-links.mjs';
import { boardSpaceMoveChanged, boardSpaceMoveImpact, boardSpaceMoveSchema, createBoardSpaceMoveReceipts } from './board-space-move.mjs';
import { createSyncedTablePresentations, syncedTablePresentationSchema } from './board-synced-table-presentations.mjs';
import { attachSyncedCopyTextFormats, attachSyncedFrameSketches, attachSyncedFrameTableFormats, attachSyncedScalarSketches, attachSyncedScalarTableFormats, createBoardSyncedCopies, initializeBoardSyncedCopies, maximumSyncedCopies, syncedCopyContent, syncedFrameLimits, syncedFramePreview,
  validateSyncedTableEditText } from './board-synced-copies.mjs';
import { cardAssigneeSchema, createCardAssignees } from './card-assignees.mjs';
import { cardDependencyRejection, cardDependencySchema, createCardDependencies, isCardDependencyRejection, validateCardDependencyArchive } from './card-dependencies.mjs';
import { cardMirrorRejection, cardMirrorSchema, createCardMirrors, isCardMirrorRejection, validateCardMirrorArchive } from './card-mirrors.mjs';
import { commentFollowSchema, createCommentFollows } from './comment-follows.mjs';
import { changedComment, commentRevisionSchema, deletedComment } from './comment-revisions.mjs';
import { commentPlaceSummary, createObjectThreads, decodeCommentPoint, sameCommentPlace } from './comment-places.mjs';
import { createContentLibrary } from './content-library.mjs';
import { createScenePlacements } from './scene-placement.mjs';
import { createScenePlacementSets } from './scene-placement-sets.mjs';
import { createBoardTemplates } from './board-templates.mjs';
import { templateScene, withoutObjects } from './template-scene.mjs';
import { portableScene } from './portable-scene.mjs';
import { createDeletedObjectRecovery, deletedObjectRecoveryWindowMs, deletedObjectSchema, describedObject, historyPage } from './deleted-objects.mjs';
import { createTableCopyRecovery, tableCopyRecoverySchema } from './table-copy-recovery.mjs';
import { createTableSidecars } from './table-sidecars.mjs';
import { createImageCropStore, imageCropStoreSchema, imageCropVisibleDigest, validateImageCropMetadata } from './image-crop-store.mjs';
import { pictogramColor, recolorPictogram } from './icons/color.mjs';
import { isPictogram, recolorsPictogram } from './pictogram-png.mjs';
import { ImageCropError, inspectImageCropSource, validateCropBitmap } from './image-crop-codec.mjs';
import { drawingFrame, requireHonestCrop } from './image-crop-drawing.mjs';
import { createDocumentSuggestions, documentSuggestionsSchema } from './document-suggestions.mjs';
import { decodeBoardDocument } from './board-document.mjs';
import { createFrameStages, frameStageSchema } from './frame-stages.mjs';
import { createFrameHierarchy, frameHierarchyRejection, frameHierarchySchema, frameRootFrames, isFrameHierarchyRejection, validateFrameHierarchyArchive } from './frame-hierarchy.mjs';
import { relinksOf, tableWriteOf } from './area-batch.mjs';
import { createGroupBatch, groupChanged } from './group-batch.mjs';
import { followsTable, relinksTo } from './table-followers.mjs';
import { createLibrarySearch, librarySearchSchema } from './library-search.mjs';
import { normalizeMindMapArchive, validateMindMapCreation } from './mind-map.mjs';
import { changesMindMapLink, requireMindMapLink, settleMindMapLink } from './mind-map-link.mjs';
import { sameMindMapBranchStyle } from './mind-map-branch-style.mjs';
import { maximumClusterNotes, planNoteCluster } from './note-cluster-layout.mjs';
import { clusterAnchors, clusterCommits, clusterPositionOperations, createNoteClusterReceipts,
  noteClusterChanged, noteClusterLayoutDigest, noteClusterSchema } from './note-clusters.mjs';
import { colorClusterGroups, planNoteColorClusters } from './note-color-cluster-layout.mjs';
import { createNotePartitionClusterCommands, tagClusterSource } from './note-partition-clusters.mjs';
import { planNoteTagClusters } from './note-tag-cluster-layout.mjs';
import { createNoteAuthorAttribution, initializeNoteAuthorAttribution, noteAuthorAttributionSchema } from './note-author-attribution.mjs';
import { createNoteLastEditor, isNativeEditorPatch, isNoteEditorPatch, isObjectEditorPatch, isOtherEditorType, nativeEditorChanged, objectEditorChanged, noteEditorChanged, noteLastEditorSchema } from './note-last-editor.mjs';
import { planNoteAuthorClusters } from './note-author-cluster-layout.mjs';
import { planNoteKeywordClusters } from './note-keyword-cluster-layout.mjs';
import { cardAssignmentNotificationSchema, createNotifications, migrateNotificationKinds, notificationSchema } from './notifications.mjs';
import { createAdministratorRegister, createOrganizationAdministrators, selfAdvantage } from './organization-administrators.mjs';
import { createOrganizationAudit, organizationAuditSchema } from './organization-audit.mjs';
import { createOrganizationClassificationAutomation, organizationClassificationAutomationSchema } from './organization-classification-automation.mjs';
import { createOrganizationDiscovery, organizationDiscoverySchema } from './organization-discovery.mjs';
import { createOrganizationDiscoveryReport } from './organization-discovery-report.mjs';
import { createOrganizationDiscoverySchedule, organizationDiscoveryScheduleSchema } from './organization-discovery-schedule.mjs';
import { createOrganizationDiscoveryExecutor } from './organization-discovery-worker.mjs';
import { createOrganizationInvites } from './organization-invites.mjs';
import { createOrganizationSuspensions, createSuspensionRegister } from './organization-suspensions.mjs';
import { createOrganizationDepartures } from './organization-departures.mjs';
import { createRoomNotes } from './room-notes.mjs';
import { createMuralBulkImport } from './mural/bulk-import.mjs';
import { createOrganizations, organizationSchema, organizationLimits } from './organizations.mjs';
import { createOrganizationOverview } from './organization-overview.mjs';
import { createOrganizationSsoPreflight } from './organization-sso-preflight.mjs';
import { createOrganizationSsoGate, organizationSsoBoardVisibility } from './organization-sso-gate.mjs';
import { openOrganizationSsoPolicyRegistry, organizationSsoPolicySchema } from './organization-sso-policy.mjs';
import { isOrganizationSsoFingerprint, organizationSsoSubjectFingerprint } from './organization-sso-proof.mjs';
import { createGeneralAccess, personalInvite } from './general-access.mjs';
import { createOrganizationSsoOwnerCheck, requireOrganizationSsoRuntimeRegistry, organizationSsoOwnerReady } from './organization-sso-runtime.mjs';
import { createPresentationSequences, presentationSequenceSchema } from './presentation-sequence.mjs';
import { requireNoNewCover } from './outline-covers.mjs';
import { createPresentationOutline, presentationOutlineSchema } from './presentation-outline.mjs';
import { editablePresentationLimits } from './presentation-limits.mjs';
import { createTimelineMilestones, timelineMilestoneSchema } from './timeline-milestones.mjs';
import { createWholeReturns } from './whole-return.mjs';
import { createPresenterNotes, presenterNoteSchema } from './presenter-notes.mjs';
import { canBePrototypeHotspot, detachUnavailablePrototypeBranch, prototypeBranchAvailable, prototypeBranchUnavailable,
  prototypeTargetUnavailable, validatePrototypeArchive, validatePrototypeTarget } from './prototype-targets.mjs';
import { createFacilitation } from './facilitation.mjs';
import { lineLookFields, omitEmptyLooks } from './drawing-looks.mjs';
import { createLiveWorkshops, liveWorkshopsSchema } from './live-workshops.mjs';
import { anonymousWorkshopIdentity, createPrivateWorkshop, privateWorkshopSchema } from './private-workshop.mjs';
import { bornPrivate } from './private-object-style.mjs';
import { addedSketch, coverPrivateWorkshop, createWritingVisibility, drawnPrivateWorkshop, filePrivateWorkshop, imagePrivateWorkshop, picturedByUpdate, preparedPrivateWorkshop, tablePrivateWorkshop, textPrivateWorkshop, writtenByCreation, writtenByUpdate } from './private-writing.mjs';
import { createRoomChat, roomChatSchema } from './room-chat.mjs';
import { createScimDirectory, reissueDraftScopes, scimDirectorySchema } from './scim-directory.mjs';
import { createScimGroups, scimGroupsSchema } from './scim-groups-directory.mjs';
import { boardGroupGrantsSchema, createBoardGroupGrants } from './board-group-grants.mjs';
import { createSpaceGroupGrants, spaceGroupGrantsSchema } from './space-group-grants.mjs';
import { ScimError } from './scim-protocol.mjs';
import { createStartViews, startViewSchema } from './start-view.mjs';
import { createVersions, versionSchema } from './versions.mjs';
import { initializeVersionShapeFormats } from './version-shape-formats.mjs';
import { createVersionEmbeds, versionEmbedSchema } from './version-embeds.mjs';
import { createLiveBoardEmbeds, liveBoardEmbedSchema } from './live-board-embeds.mjs';
import { createVersionReplays, versionReplaySchema } from './version-replays.mjs';
import { createVersionManagement } from './version-management.mjs';
import { createWorkshop, workshopSchema } from './workshop.mjs';
import { createOrganizationVisitorOptions } from './organization-visitor-options.mjs';
import { inspectVisitorOptionsObjects, visitorOptionsContract, visitorOptionsSchema } from './organization-visitor-options-schema.mjs';
import { createApplicationAdministration } from './application-administration.mjs';
import { applicationAdministrationContract, applicationAdministrationSchema,
  inspectApplicationAdministrationObjects } from './application-administration-schema.mjs';
import { createApplicationRules } from './application-rules.mjs';
import { createJoinRegister, createSpaceOpenings } from './space-openings.mjs';
import { inspectSpaceOpeningsObjects, spaceOpeningsContract, spaceOpeningsSchema } from './space-openings-schema.mjs';
import { createVisitorLinkKey } from './visitor-link-key.mjs';
import { inspectWorkspaceAdministrationObjects, workspaceAdministrationContract, workspaceAdministrationSchema } from './workspace-administration-schema.mjs';

export const canEdit = (role) => role === 'owner' || role === 'editor';
export const canComment = (role) => canEdit(role) || role === 'commenter';
export const maximumTableCopies = 16;
/** Les colonnes partent avec le premier message d’une connexion, coupée au-delà de 8 Mio. */
const tableLayoutsLimit = 2 * 1024 * 1024;
const classificationIdentity = level => level && { id: level.id, name: level.name };

const forbidden = () => new RequestError(403, 'forbidden', 'Cette action requiert une autorisation supplémentaire.');
const missingBoard = () => new RequestError(404, 'board_not_found', 'Tableau introuvable.');
const missingObject = () => new RequestError(409, 'object_not_found', 'Cet objet a été supprimé ou n’existe plus.');
const terminalOperationErrors = new Set(['object_not_found', 'object_exists', 'object_locked', 'object_replaced', 'operation_id_conflict', 'invalid_request', 'card_assignee_unavailable', 'text_changed', 'table_fields_changed', 'image_alt_changed', 'tags_changed', 'card_dates_changed', 'card_details_changed', 'frame_stage_protected', 'frame_layout_changed', 'prototype_target_changed', 'prototype_target_unavailable', 'prototype_branch_changed', 'prototype_branch_unavailable', 'prototype_branch_private_workshop', 'prototype_branch_version_required', 'video_attachment_unavailable', 'synced_copy_read_only', 'board_replication_restricted', 'connected_shape_private_workshop', 'diagram_move_private_workshop', 'sticky_private_workshop', 'text_private_workshop']);
terminalOperationErrors.add('mind_map_style_changed');
terminalOperationErrors.add('mind_map_rich_style');
terminalOperationErrors.add('connection_style_changed');
terminalOperationErrors.add('sticky_style_changed');
terminalOperationErrors.add('grid_area_full');
terminalOperationErrors.add('grid_area_too_large');
terminalOperationErrors.add('paste_form_changed');
terminalOperationErrors.add('stroke_cut_changed');
terminalOperationErrors.add('group_changed');

const textChanged = () => new RequestError(409, 'text_changed', 'Le texte d’un objet vient de changer. Relisez-le avant de réessayer.');
const tableFieldsChanged = () => new RequestError(409, 'table_fields_changed', 'Les champs de la grille ont changé. Actualisez la grille avant de réessayer.');
const imageAltChanged = () => new RequestError(409, 'image_alt_changed', 'Le texte alternatif de l’image a changé. Relisez-le avant de réessayer.');
const tagsChanged = () => new RequestError(409, 'tags_changed', 'Les étiquettes du post-it ont changé. Vérifiez la liste avant de réessayer.');
const cardDatesChanged = () => new RequestError(409, 'card_dates_changed', 'Les dates de la carte ont changé. Vérifiez le début et l’échéance avant de réessayer.');
const cardDetailsChanged = () => new RequestError(409, 'card_details_changed', 'Les champs de la carte ont changé. Relisez leurs valeurs avant de réessayer.');
const connectorDropOutsideCanvas = () => new RequestError(409, 'connector_drop_out_of_bounds', 'L’objet relié doit tenir en entier dans le canevas.');
const connectedShapePrivateWorkshop = () => new RequestError(409, 'connected_shape_private_workshop', 'Terminez l’atelier privé avant d’ajouter une forme connectée.');
const diagramMovePrivateWorkshop = () => new RequestError(409, 'diagram_move_private_workshop', 'Terminez l’atelier privé avant de déplacer une forme dans le diagramme.');
const objectReplaced = () => new RequestError(409, 'object_replaced', 'L’objet récupéré n’est plus présent dans sa version d’origine.');
const richTextChanged = () => new RequestError(409, 'rich_text_changed', 'Le texte ou sa mise en forme a changé. Relisez la version actuelle.');
const mindMapStyleChanged = () => new RequestError(409, 'mind_map_style_changed', 'Le style d’un nœud a changé. Vérifiez la sélection avant de réessayer.');
const mindMapRichStyle = () => new RequestError(409, 'mind_map_rich_style', 'Ce réglage contient des marques de texte enrichi. Modifiez le texte de ce nœud individuellement.');
const connectionStyleChanged = () => new RequestError(409, 'connection_style_changed', 'Le style d’une connexion a changé. Vérifiez la sélection avant de réessayer.');
const richCopyRecoveryUnavailable = () => new RequestError(409, 'rich_copy_recovery_unavailable',
  'Cette action ne peut pas conserver tous les objets et leurs données pour l’annulation. Réduisez la sélection.');
const gridCutRecoveryExpired = () => new RequestError(409, 'grid_cut_recovery_expired', 'Le délai pour annuler cette coupe est dépassé.');
const gridCutNonportableObject = () => new RequestError(409, 'grid_cut_nonportable_object',
  'Le presse-papiers ne peut pas conserver certaines données de cette sélection. Aucun objet n’a été coupé.');
const richCopyPrivateWorkshop = () => new RequestError(409, 'rich_copy_private_workshop',
  'Terminez le tour privé avant de modifier cette sélection.');
const richCopyReferenced = () => new RequestError(409, 'rich_copy_referenced',
  'Un objet copié sert depuis à un lien, un commentaire ou un affichage partagé. La copie a été conservée.');
const richTextEditRequired = () => new RequestError(409, 'rich_text_edit_required', 'Ouvrez ce tableau dans une version de Canevif qui prend en charge le texte enrichi.');
const richCellEditRequired = () => new RequestError(409, 'rich_cell_edit_required', 'Ce changement ne conserve pas les cellules enrichies de la grille.');
const richCellChanged = () => new RequestError(409, 'rich_cell_changed', 'La grille ou la cellule a changé. Relisez la version actuelle.');
const richCellUnavailable = () => new RequestError(409, 'rich_cell_unavailable', 'Sélectionnez une cellule de texte hors en-tête dans une grille locale.');
const richTextListRequired = () => new RequestError(409, 'rich_text_list_required', 'Ouvrez une version de Canevif qui prend en charge les listes pour modifier ce texte.');
const richTextLinkRequired = () => new RequestError(409, 'rich_text_link_required', 'Ouvrez une version de Canevif qui prend en charge les liens de sélection pour modifier ce texte.');
const frameStageProtected = () => new RequestError(409, 'frame_stage_protected', 'Révélez ou effacez la préparation avant de modifier la géométrie ou de supprimer cette zone.');
const frameLayoutChanged = () => new RequestError(409, 'frame_layout_changed', 'Un objet ou son rattachement a changé. Vérifiez la disposition avant de réessayer.');
const heldOutsideAreas = () => new RequestError(409, 'object_locked',
  'Un objet réservé aux animateurs ne se range pas dans une zone : son verrou tomberait. Une personne qui anime doit d’abord le déverrouiller.');
const frameDropPrivateWorkshop = () => new RequestError(409, 'frame_drop_private_workshop', 'Quittez l’atelier privé pour modifier ce rattachement.');
const stickyAppearanceWorkshop = () => new RequestError(409, 'sticky_appearance_private_workshop', 'Quittez l’atelier privé pour modifier l’apparence de ce post-it.');
const stickyFillChanged = () => new RequestError(409, 'sticky_fill_changed', 'Le fond d’un post-it a changé. Vérifiez la sélection avant de réessayer.');
const stickyTypographyChanged = () => new RequestError(409, 'sticky_typography_changed', 'Le style de texte d’un post-it a changé. Vérifiez la sélection avant de réessayer.');
const stickyStyleChanged = () => new RequestError(409, 'sticky_style_changed', 'Le style d’un post-it a changé. Vérifiez la sélection avant de réessayer.');
const stickyTextSizeChanged = () => new RequestError(409, 'sticky_text_size_changed', 'La taille de texte d’un post-it a changé. Vérifiez la sélection avant de réessayer.');
const stickySketchChanged = () => new RequestError(409, 'sticky_sketch_changed', 'Le croquis de ce post-it a changé. Rouvrez l’éditeur pour le modifier.');
const stickySketchWorkshop = () => new RequestError(409, 'sticky_sketch_private_workshop', 'Quittez l’atelier privé pour modifier le croquis du post-it.');
const prototypeTargetChanged = () => new RequestError(409, 'prototype_target_changed', 'L’écran de cette interaction a changé. Relisez le lien avant de réessayer.');
const prototypeBranchChanged = () => new RequestError(409, 'prototype_branch_changed', 'La condition de cette interaction a changé. Relisez sa navigation avant de réessayer.');
const stickyPrivateWorkshop = () => new RequestError(409, 'sticky_private_workshop', 'Le mode privé est en cours : ce post-it n’a pas été montré aux autres. Rechargez la page pour l’écrire en privé.');
const prototypeBranchPrivateWorkshop = () => new RequestError(409, 'prototype_branch_private_workshop', 'Terminez l’atelier privé avant de modifier cette navigation conditionnelle.');
const prototypeBranchVersionRequired = () => new RequestError(409, 'prototype_branch_version_required', 'Rouvrez le tableau dans une version qui prend en charge les conditions composées.');
const videoAttachmentUnavailable = () => new RequestError(409, 'video_attachment_unavailable', 'Ce fichier est indisponible sur ce tableau.');
const frameGeometryFields = ['x', 'y', 'w', 'h', 'rotation', 'groupId', 'frameParentId'];
const syncedCopyLayoutFields = new Set([...frameGeometryFields, 'layer', 'locked']);
const sceneExpansionLimit = 6 * 1024 * 1024;
const syncedCopyReadOnly = () => new RequestError(409, 'synced_copy_read_only', 'Modifiez le contenu et le style sur l’objet d’origine.');
const formattingRestricted = () => new RequestError(403, 'board_replication_restricted', 'La classification réserve l’application groupée du style au propriétaire du tableau.');
const unavailableSyncSource = (status = 409) => new RequestError(status, 'synced_copy_source_unavailable', 'L’objet d’origine est indisponible pour cette copie.');

function requirePrototypeBranchVersion(operation, ...branches) {
  if (operation.prototypeBranchVersion !== 2 && branches.some(branch => branch?.andCheckboxId !== undefined)) {
    throw prototypeBranchVersionRequired();
  }
}

function operationSignature(input) {
  const { expectedTableExtras: _, joinedPoints: __, joinedBlock: ___, ...operation } = withoutBoardTags(input);
  if (operation.expectedText === undefined && operation.expectedImageAlt === undefined && operation.expectedTags === undefined
    && operation.expectedCardDates === undefined && operation.expectedCardDetails === undefined
    && operation.expectedFrameLayout === undefined && operation.expectedConnectionStyle === undefined && operation.expectedPrototypeTargetId === undefined
    && operation.expectedPrototypeBranch === undefined && operation.expectedPrototypeRevision === undefined && operation.expectedTableFields === undefined
    && operation.expectedDiagramMove === undefined && operation.expectedDocumentRevision === undefined
    && operation.prototypeBranchVersion === undefined) return signature(operation);
  const { expectedText, expectedImageAlt, expectedTags, expectedCardDates, expectedCardDetails, expectedFrameLayout, expectedConnectionStyle, expectedPrototypeTargetId,
    expectedPrototypeBranch, expectedPrototypeRevision, expectedTableFields, expectedDiagramMove, expectedDocumentRevision,
    prototypeBranchVersion, cellFormats, ...applied } = operation;
  const guardHash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  return signature({ ...applied,
    ...(cellFormats !== undefined && { cellFormatsHash: guardHash(cellFormats) }),
    ...(expectedText !== undefined ? { expectedTextHash: guardHash(expectedText) } : {}),
    ...(expectedImageAlt !== undefined ? { expectedImageAltHash: guardHash(expectedImageAlt) } : {}),
    ...(expectedTags !== undefined ? { expectedTagsHash: guardHash(expectedTags) } : {}),
    ...(expectedCardDates !== undefined ? { expectedCardDatesHash: guardHash(expectedCardDates) } : {}),
    ...(expectedCardDetails !== undefined ? { expectedCardDetailsHash: guardHash(expectedCardDetails) } : {}),
    ...(expectedFrameLayout !== undefined ? { expectedFrameLayoutHash: guardHash(expectedFrameLayout) } : {}),
    ...(expectedConnectionStyle !== undefined ? { expectedConnectionStyleHash: guardHash(expectedConnectionStyle) } : {}),
    ...(expectedPrototypeTargetId !== undefined ? { expectedPrototypeTargetIdHash: guardHash(expectedPrototypeTargetId) } : {}),
    ...(expectedPrototypeBranch !== undefined ? { expectedPrototypeBranchHash: guardHash(expectedPrototypeBranch) } : {}),
    ...(expectedPrototypeRevision !== undefined ? { expectedPrototypeRevisionHash: guardHash(expectedPrototypeRevision) } : {}),
    ...(prototypeBranchVersion !== undefined ? { prototypeBranchVersionHash: guardHash(prototypeBranchVersion) } : {}),
    ...(expectedTableFields !== undefined ? { expectedTableFieldsHash: guardHash(expectedTableFields) } : {}),
    ...(expectedDiagramMove !== undefined ? { expectedDiagramMoveHash: guardHash(expectedDiagramMove) } : {}),
    ...(expectedDocumentRevision !== undefined ? { expectedDocumentRevisionHash: guardHash(expectedDocumentRevision) } : {}),
  });
}

const busyTimeoutMilliseconds = 2500;
const sqliteBusy = 5;
const sqliteLocked = 6;
const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = ${busyTimeoutMilliseconds};
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS user_draft_keys (
    user_id TEXT NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    draft_key TEXT NOT NULL CHECK (length(draft_key) = 43)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS oidc_identities (
    issuer TEXT NOT NULL,
    subject TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    linked_at TEXT NOT NULL,
    PRIMARY KEY (issuer, subject),
    UNIQUE (issuer, user_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS sessions_by_account ON sessions(user_id, expires_at DESC, token_hash DESC);
  CREATE TABLE IF NOT EXISTS session_metadata (
    token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
    public_id TEXT NOT NULL UNIQUE CHECK (length(public_id) = 32),
    created_at INTEGER,
    auth_method TEXT CHECK (auth_method IN ('password', 'oidc'))
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS session_oidc_proofs (
    token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
    issuer TEXT NOT NULL CHECK (issuer <> ''),
    verified_at INTEGER NOT NULL CHECK (verified_at >= 0),
    auth_time INTEGER CHECK (auth_time >= 0),
    profile_fingerprint TEXT CHECK (length(profile_fingerprint) = 64 AND profile_fingerprint NOT GLOB '*[^0-9a-f]*'),
    subject_fingerprint TEXT CHECK (length(subject_fingerprint) = 64 AND subject_fingerprint NOT GLOB '*[^0-9a-f]*')
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
    revision INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    thumbnail_color TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE IF NOT EXISTS board_import_requests (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, request_digest TEXT NOT NULL,
    board_id TEXT REFERENCES boards(id) ON DELETE SET NULL,
    PRIMARY KEY (user_id, request_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_import_requests_by_board ON board_import_requests(board_id);
  CREATE TABLE IF NOT EXISTS board_batch_import_requests (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, request_digest TEXT NOT NULL, board_ids TEXT NOT NULL CHECK(json_valid(board_ids)),
    PRIMARY KEY (user_id, request_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_members (
    board_id TEXT NOT NULL REFERENCES boards(id), user_id TEXT NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK(role IN ('owner','editor','commenter','viewer')),
    PRIMARY KEY (board_id, user_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_members_by_user ON board_members(user_id, board_id);
  CREATE UNIQUE INDEX IF NOT EXISTS board_members_one_owner ON board_members(board_id) WHERE role = 'owner';
  CREATE TABLE IF NOT EXISTS board_ownership_transfers (
    id INTEGER PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id),
    actor_id TEXT NOT NULL REFERENCES users(id),
    target_id TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS board_ownership_transfers_by_board ON board_ownership_transfers(board_id, id);
  CREATE TABLE IF NOT EXISTS board_draft_scopes (
    board_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    draft_scope TEXT NOT NULL UNIQUE,
    PRIMARY KEY (board_id, user_id),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_local_data_keys (
    board_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('outbox', 'table-views')),
    draft_scope TEXT REFERENCES board_draft_scopes(draft_scope) ON DELETE CASCADE,
    key_id TEXT NOT NULL UNIQUE CHECK (length(key_id) = 36),
    data_key TEXT NOT NULL CHECK (length(data_key) = 43),
    PRIMARY KEY (board_id, user_id, organization_id, purpose),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE,
    CHECK ((purpose = 'outbox') = (draft_scope IS NOT NULL))
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_local_data_keys_by_user ON board_local_data_keys(user_id);
  CREATE TABLE IF NOT EXISTS board_operation_rejections (
    draft_scope TEXT NOT NULL REFERENCES board_draft_scopes(draft_scope) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('op','batch')),
    entry_id TEXT NOT NULL,
    code TEXT NOT NULL,
    PRIMARY KEY (draft_scope, kind, entry_id)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_favorites (
    board_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY (board_id, user_id),
    FOREIGN KEY (board_id, user_id) REFERENCES board_members(board_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_objects (
    board_id TEXT NOT NULL REFERENCES boards(id), id TEXT NOT NULL,
    payload TEXT NOT NULL, created_revision INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (board_id, id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS board_objects_visible ON board_objects(board_id, created_revision, id) WHERE deleted = 0;
  CREATE TABLE IF NOT EXISTS board_text_backgrounds (
    board_id TEXT NOT NULL, object_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    applied_revision INTEGER NOT NULL CHECK (applied_revision >= 0 AND applied_revision >= generation),
    color TEXT NOT NULL CHECK (length(color) = 7 AND substr(color, 1, 1) = '#' AND substr(color, 2) NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (board_id, object_id),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS board_operations (
    board_id TEXT NOT NULL REFERENCES boards(id), revision INTEGER NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id), operation_id TEXT NOT NULL,
    payload TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (board_id, revision), UNIQUE (board_id, user_id, operation_id)
  ) STRICT, WITHOUT ROWID;
  CREATE UNIQUE INDEX IF NOT EXISTS board_object_conversion_history_step ON board_operations
    (board_id, user_id, json_extract(payload, '$.objectTypeConversion.previousId'))
    WHERE json_extract(payload, '$.objectTypeConversion.previousId') IS NOT NULL;
  CREATE INDEX IF NOT EXISTS board_object_conversion_revision ON board_operations
    (board_id, json_extract(payload, '$.objectId'), revision) WHERE json_type(payload, '$.objectTypeConversion') = 'object';
  CREATE UNIQUE INDEX IF NOT EXISTS board_connector_attachment_history_step ON board_operations
    (board_id, user_id, json_extract(payload, '$.connectorAttachment.previousId'))
    WHERE json_extract(payload, '$.connectorAttachment.previousId') IS NOT NULL;
  CREATE INDEX IF NOT EXISTS board_sticky_lock_change_revision ON board_operations
    (board_id, json_extract(payload, '$.objectId'), revision)
    WHERE json_type(payload, '$.patch.locked') IS NOT NULL OR json_type(payload, '$.patch.type') IS NOT NULL;
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id), object_id TEXT,
    parent_id TEXT REFERENCES comments(id), user_id TEXT NOT NULL REFERENCES users(id),
    body TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS comments_by_board ON comments(board_id, created_at, id);
`;

const boardInviteSchema = `CREATE TABLE IF NOT EXISTS board_invites (
    token_hash TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id),
    role TEXT NOT NULL CHECK (role IN ('editor', 'commenter', 'viewer')),
    expires_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS board_invites_board ON board_invites(board_id);`;

const colors = ['#decff5', '#c7e9e0', '#fff0bc', '#f7cedf', '#c8dcfa'];
const now = () => new Date().toISOString();
const ownershipTransfersPerDay = 20;
const boardDeparturesPerDay = 20;
const userSummary = ({ id, name, email }) => ({ id, name, email });
const boardMemberJoins = `JOIN board_members m ON b.id = m.board_id
  LEFT JOIN organization_boards l ON l.board_id = b.id`;
const activeBoardAccess = `b.archived = 0
  AND NOT EXISTS (SELECT 1 FROM scim_directory_users s WHERE s.user_id = m.user_id AND s.active = 0)`;
const missingSessionMetadata = `SELECT s.token_hash, lower(hex(randomblob(16))), NULL FROM sessions s
  WHERE NOT EXISTS (SELECT 1 FROM session_metadata m WHERE m.token_hash = s.token_hash)`;
const missingDraftScopes = `SELECT m.board_id, m.user_id, lower(hex(randomblob(16))) FROM board_members m JOIN boards b ON b.id = m.board_id
  WHERE b.archived = 0 AND m.role IN ('owner', 'editor') AND NOT EXISTS (
    SELECT 1 FROM board_draft_scopes s WHERE s.board_id = m.board_id AND s.user_id = m.user_id
  ) AND NOT EXISTS (SELECT 1 FROM scim_directory_users s WHERE s.user_id = m.user_id AND s.active = 0)`;
const sessionProjection = `SELECT s.token_hash, s.expires_at, m.public_id, m.created_at, m.auth_method
  FROM sessions s JOIN session_metadata m ON m.token_hash = s.token_hash`;
const sessionSummary = ({ public_id, created_at, expires_at, token_hash, auth_method }, currentHash) => ({
  id: public_id, createdAt: created_at === null ? null : new Date(created_at).toISOString(),
  expiresAt: new Date(expires_at).toISOString(), current: token_hash === currentHash, authMethod: auth_method ?? 'legacy',
});
const commentProjection = `SELECT c.*, u.name AS author_name, coalesce(r.version, 0) AS comment_version, r.edited_at, r.deleted_at
  FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN comment_revisions r ON r.comment_id = c.id`;
const commentSummary = ({ id, board_id, object_id, parent_id, user_id, author_name, body, resolved, created_at, comment_version, edited_at, deleted_at }) => ({
  id, boardId: board_id, ...commentPlaceSummary(object_id), parentId: parent_id, userId: user_id,
  authorName: author_name, text: deleted_at ? '' : body, resolved: Boolean(resolved), createdAt: created_at,
  version: comment_version, editedAt: edited_at, deletedAt: deleted_at,
});

const visitorObjectProjection = `object.created_revision, rich.format AS text_format, ${highlightColumn('object')} AS text_highlight,
  CASE WHEN :contribution = 1 THEN EXISTS (SELECT 1 FROM board_facilitator_locks lock
    WHERE lock.board_id = object.board_id AND lock.object_id = object.id) OR ${heldObjectSql('object')} ELSE 0 END AS facilitator_locked,
  CASE WHEN :contribution = 1 THEN EXISTS (SELECT 1 FROM board_synced_copies copy
    WHERE copy.board_id = object.board_id AND copy.id = object.id AND copy.revision = object.created_revision) ELSE 0 END AS linked`;
const visitorObjectFormats = `LEFT JOIN board_rich_text rich
  ON rich.board_id = object.board_id AND rich.object_id = object.id AND rich.created_revision = object.created_revision`;

const damagedApplicationAdministration = 'The sqlite-application-administration-v1 contract is damaged. Repair it with: node server/postgres/manage.mjs repair (docs/operations/administration-generale.md)';
function incompatibleSchema(message = 'The database schema matches no known combination of this version.') {
  return Object.assign(new Error(message), {
    code: 'schema_incompatible',
  });
}

function schemaDefinition(db) {
  return JSON.stringify(db.prepare(`SELECT type, name, tbl_name, sql FROM main.sqlite_schema
    WHERE sql IS NOT NULL AND name NOT IN ('sqlite_stat1', 'sqlite_stat4') ORDER BY type, name`).all());
}

function hasNamedSchemaObjects(db, objects) {
  const placeholders = objects.map(() => '?').join(', ');
  return Boolean(db.prepare(`SELECT 1 FROM sqlite_schema WHERE lower(name) IN (${placeholders}) LIMIT 1`).get(...objects));
}

/** `completes` : un poste du serveur s’ouvre après la première connexion, qui a déjà complété les lignes. */
function installSchema(db, transaction, audienceQuizRankingEnabled, { completes = true } = {}) {
  db.exec(schema + workshopSchema + versionSchema + versionReplaySchema + privateWorkshopSchema + noteAuthorAttributionSchema + notificationSchema
    + cardAssignmentNotificationSchema
    + accessRequestSchema + organizationSchema + commentFollowSchema + organizationAuditSchema + organizationDiscoverySchema
    + boardClassificationSchema + organizationDiscoveryScheduleSchema + organizationClassificationAutomationSchema + scimDirectorySchema + scimGroupsSchema
    + boardGroupGrantsSchema + spaceGroupGrantsSchema + boardSpaceMoveSchema + activityMaterializationsSchema + versionEmbedSchema + liveBoardEmbedSchema
    + noteClusterSchema + boardReadGrantSchema + boardNoteGrantSchema + visitorSchema + organizationVisitorPolicySchema
    + noteLastEditorSchema);
  if (completes) {
    fillMissing(db, 'session_metadata (token_hash, public_id, created_at)', missingSessionMetadata);
    fillMissing(db, 'board_draft_scopes (board_id, user_id, draft_scope)', missingDraftScopes);
  }
  transaction(() => db.exec(stickyReactionsSchema));
  transaction(() => {
    initializeFacilitatorLocks(db);
    initializeWorkshopTools(db);
  });
  const hasAuthMethod = db.prepare("SELECT 1 FROM pragma_table_info('session_metadata') WHERE name = 'auth_method'");
  if (!hasAuthMethod.get()) transaction(() => {
    if (!hasAuthMethod.get()) db.exec("ALTER TABLE session_metadata ADD COLUMN auth_method TEXT CHECK (auth_method IN ('password', 'oidc'))");
  });
  const hasOidcProofColumn = db.prepare("SELECT 1 FROM pragma_table_info('session_oidc_proofs') WHERE name = ?");
  const oidcProofColumns = [
    ['auth_time', 'INTEGER CHECK (auth_time >= 0)'],
    ...['profile_fingerprint', 'subject_fingerprint'].map(column =>
      [column, `TEXT CHECK (length(${column}) = 64 AND ${column} NOT GLOB '*[^0-9a-f]*')`]),
  ];
  if (oidcProofColumns.some(([column]) => !hasOidcProofColumn.get(column))) transaction(() => {
    for (const [column, definition] of oidcProofColumns) {
      if (!hasOidcProofColumn.get(column)) db.exec(`ALTER TABLE session_oidc_proofs ADD COLUMN ${column} ${definition}`);
    }
  });
  initializeBoardReadGrantChangeFeed(db, transaction);
  initializeNoteAuthorAttribution(db);
  migrateNotificationKinds(db);
  db.exec(commentRevisionSchema);
  db.exec(boardDetailsSchema + librarySearchSchema + boardArchiveSchema + startViewSchema + boardAppearanceSchema + boardCanvasBoundsSchema + boardCoversSchema + stickyUnlockAllSchema
    + timelineMilestoneSchema + boardBatchImportStagingSchema + boardTableFieldsSchema + boardTableSharedViewSchema);
  if (completes) fillMissing(db, 'board_archive_dates (board_id, owner_id, archived_at)', missingArchiveDates);
  db.exec(cardAssigneeSchema + deletedObjectSchema + documentSuggestionsSchema + presenterNoteSchema + presentationSequenceSchema + presentationOutlineSchema + roomChatSchema);
  db.exec(cardDependencySchema + cardMirrorSchema + frameStageSchema + activitiesSchema + boardAttachmentsSchema + attachmentPageReceiptSchema
    + attachmentTranscriptSchema + frameHierarchySchema);
  transaction(() => db.exec(boardRetentionSchema));
  transaction(() => {
    initializeBoardSyncedCopies(db);
    db.exec(syncedTablePresentationSchema);
  });
  migrateActivities(db);
  db.exec(activityAudienceSchema + connectorStepReceiptSchema + presentationQuizSchema + organizationActivityAudienceSchema);
  transaction(() => migratePresentationQuizTiming(db));
  if (audienceQuizRankingEnabled) transaction(() => {
    db.exec(activityAudienceRankingSchema);
    initializeGuestQuizProofBundles(db);
  });
  transaction(() => {
    db.exec(boardRichTextSchema + boardRichTableCellsSchema + tableCopyRecoverySchema + imageCropStoreSchema + gridAreaSchema + shapeRotationSchema);
    initializeVersionShapeFormats(db);
  });
  db.exec(boardInviteSchema);
  db.exec(liveWorkshopsSchema);
  db.exec(organizationMemberRulesSchema);
}

/** Le schéma que déclare le produit, dans une base jetable : scripts/postgres-schema.mjs en tire les étapes figées. */
export function declareSchema(db) {
  const work = body => runTransaction(db, body);
  installSchema(db, work, true);
  work(() => installAccountColorPaletteTable(db));
  createLibrarySearch(db, work).initialize(); // Le socle porte aussi la version de la recherche.
}

function expectedSchemas(audienceQuizRankingEnabled, includeOrganizationSso) {
  const reference = openScratchDatabase();
  try {
    installSchema(reference, work => runTransaction(reference, work), audienceQuizRankingEnabled);
    if (includeOrganizationSso) reference.exec(organizationSsoPolicySchema);
    const variants = [];
    function record(features) {
      variants.push({ ...features, hasAdministration: false, hasVisitorOptions: false, hasSpaceOpenings: false, hasApplicationAdministration: false, definition: schemaDefinition(reference) });
      if (!features.hasPalette) return;
      reference.exec('SAVEPOINT administration_reference');
      try {
        reference.exec(workspaceAdministrationSchema);
        variants.push({ ...features, hasAdministration: true, hasVisitorOptions: false, hasSpaceOpenings: false, hasApplicationAdministration: false, definition: schemaDefinition(reference) });
        reference.exec(visitorOptionsSchema);
        variants.push({ ...features, hasAdministration: true, hasVisitorOptions: true, hasSpaceOpenings: false, hasApplicationAdministration: false, definition: schemaDefinition(reference) });
        reference.exec(spaceOpeningsSchema);
        variants.push({ ...features, hasAdministration: true, hasVisitorOptions: true, hasSpaceOpenings: true, hasApplicationAdministration: false, definition: schemaDefinition(reference) });
        reference.exec(applicationAdministrationSchema);
        variants.push({ ...features, hasAdministration: true, hasVisitorOptions: true, hasSpaceOpenings: true, hasApplicationAdministration: true, definition: schemaDefinition(reference) });
      } finally {
        reference.exec('ROLLBACK TO administration_reference; RELEASE administration_reference');
      }
    }
    function capture(hasPalette, hasV3 = false, hasV13 = false) {
      const features = { hasPalette, hasV3, hasV13, hasReactionCounters: false, hasReactionCompensation: false };
      record(features);
      if (!hasPalette) return;
      reference.exec('SAVEPOINT reaction_counter_reference');
      try {
        reference.exec(stickyReactionCounterSchema);
        record({ ...features, hasReactionCounters: true });
        reference.exec(stickyReactionCompensationSchema);
        record({ ...features, hasReactionCounters: true, hasReactionCompensation: true });
      } finally {
        reference.exec('ROLLBACK TO reaction_counter_reference; RELEASE reaction_counter_reference');
      }
    }
    reference.exec(accountColorPaletteSchema);
    capture(true);
    // Build exact references in memory; neither optional contract is installed by service startup.
    reference.exec(visitorNoteHistoryV13Schema);
    capture(true, false, true);
    reference.exec(`DROP TRIGGER facilitator_lock_claim_checked;\n${facilitatorLockClaimSchema(facilitatorLockV3)}`);
    capture(true, true, true);
    reference.exec(`DROP TRIGGER ${visitorHistoryV13Trigger}; DROP TABLE ${visitorHistoryV13Table};`);
    capture(true, true);
    return variants;
  } finally { reference.close(); }
}

function requireReactionCompensation(db) {
  if (!stickyReactionCompensationConsistent(db)) {
    throw Object.assign(new Error('A compensating receipt of reactions is inconsistent.'), { code: 'sqlite_integrity_failed' });
  }
}

function requireReactionIncarnations(db) {
  // Foreign keys establish the object identity; its active generation and type
  // are separate invariants of reaction history.
  if (!stickyReactionIncarnationsCurrent(db)) {
    throw Object.assign(new Error('A reaction belongs to an inactive incarnation of a note.'), { code: 'sqlite_integrity_failed' });
  }
}

export function createStore(dbPath, versionOptions = {}, { now: archiveNow = Date.now } = {}, deletedObjectOptions, {
  generalAccessAccounts = false, visitorLinksEnabled = false, visitorContributionEnabled = false, visitorHistoryV13StylesEnabled = false, activityAudienceEnabled = false,
  visitorBreakoutActive = () => false, publishComments = () => {},
  /** Un poste du serveur (board-desks.mjs) : `desk` ouvre une connexion de plus ; le reste annonce ce que ce fil retient aux autres. */
  desk, fence, processSecret, onPassages, onRestoredCovers, onObjectsForgotten,
  audienceQuizRankingEnabled = false, directoryScope = null,
  versionEmbedsOrigin = null, liveBoardEmbedsOrigin = null, discoveryScheduleNow, keywordPlanner,
  batchImportStageOptions, boardReadGrantNow, boardNoteGrantNow, boardNoteGrantsEnabled = false,
  organizationSsoProfile, organizationSsoNow, allowOrganizationSsoPolicySlice = false,
  discoveryScanExecutor, organizationSsoRuntime = false, mindMapBranchStyles = false, stickyClearReactionBatchesEnabled = false,
  stickyReactionNames = true,
} = {}) {
  if (allowOrganizationSsoPolicySlice && process.env.NODE_ENV !== 'test') throw new Error('SSO policy slice requires an isolated test');
  const db = openDatabase(dbPath, { serves: desk ?? true, fence });
  if ('asker' in db) db.asker = { now: asker, gone: goneError };
  const together = transactionState(db, () => ({ open: false }));
  const revisionTime = versionOptions.now ? () => new Date(versionOptions.now()).toISOString() : now;
  let librarySearch;
  let importStaging, hiddenBoards;
  let tableFields;
  let boardRichText;
  let boardRichCells;
  let gridAreas;
  let gridAreaWrites;
  let plannerWrites;
  let ssoRegistry;
  let readGrantSsoPolicies;
  let closedOrganizations = [];
  let flushCanvasWritesBeforeTransaction;
  let objectThreads;
  let settleCovers;
  // Les contrats facultatifs que porte la base ; ils ne changent pas pendant que le service la tient.
  let facilitatorV3Installed = false;
  let visitorV13Installed = false;
  let reactionCountersInstalled = false;
  let reactionCompensationInstalled = false;
  // Le contrat facultatif de l’administration avancée est installé : ses tables peuvent être lues.
  let administrationInstalled = false;
  let visitorOptionsInstalled = false;
  let spaceOpeningsInstalled = false;
  let applicationAdministrationInstalled = false;

  try {
    readGrantSsoPolicies = transaction(() => {
      const registry = openOrganizationSsoPolicyRegistry(db, {
        allowEnforced: allowOrganizationSsoPolicySlice || organizationSsoRuntime, includeDisabled: true,
      });
      if (organizationSsoRuntime) closedOrganizations = requireOrganizationSsoRuntimeRegistry(db, registry, organizationSsoProfile);
      return registry;
    }, 'DEFERRED');
    if (readGrantSsoPolicies?.hasEnforcedPolicies) ssoRegistry = readGrantSsoPolicies;
    facilitatorV3Installed = inspectFacilitatorLocks(db).contract === facilitatorLockV3;
    visitorV13Installed = Boolean(db.prepare('SELECT 1 FROM sqlite_schema WHERE lower(name) IN (?, ?) LIMIT 1').get(visitorHistoryV13Table, visitorHistoryV13Trigger));
    reactionCountersInstalled = hasNamedSchemaObjects(db, stickyReactionCounterObjects);
    reactionCompensationInstalled = hasNamedSchemaObjects(db, stickyReactionCompensationObjects);
    const administration = inspectWorkspaceAdministrationObjects(db);
    // Un verrou manquant rouvrirait l’espace à une personne désactivée : ne pas servir un contrat partiel ou modifié.
    if (administration === 'invalid') throw incompatibleSchema();
    administrationInstalled = administration === workspaceAdministrationContract;
    const visitorOptions = inspectVisitorOptionsObjects(db);
    if (visitorOptions === 'invalid' || visitorOptions === visitorOptionsContract && !administrationInstalled) throw incompatibleSchema();
    visitorOptionsInstalled = visitorOptions === visitorOptionsContract;
    const spaceOpenings = inspectSpaceOpeningsObjects(db);
    if (spaceOpenings === 'invalid' || spaceOpenings === spaceOpeningsContract && !visitorOptionsInstalled) throw incompatibleSchema();
    spaceOpeningsInstalled = spaceOpenings === spaceOpeningsContract;
    const applicationAdministration = inspectApplicationAdministrationObjects(db);
    if (applicationAdministration === 'invalid') throw incompatibleSchema(damagedApplicationAdministration);
    if (applicationAdministration === applicationAdministrationContract && !spaceOpeningsInstalled) throw incompatibleSchema();
    applicationAdministrationInstalled = applicationAdministration === applicationAdministrationContract;
    if (facilitatorV3Installed || visitorV13Installed || reactionCountersInstalled || reactionCompensationInstalled) {
      // Do not repair a migrated database or silently replace its guards with older definitions.
      // Une base PostgreSQL porte toujours les tables du classement ; l’option n’en change que l’usage.
      const variants = expectedSchemas(audienceQuizRankingEnabled || hasNamedSchemaObjects(db, ['board_presentation_quiz_guest_run_uses']), Boolean(readGrantSsoPolicies));
      const installed = schemaDefinition(db);
      const variant = variants.find(candidate => candidate.definition === installed);
      if (!variant
        || variant.hasV3 !== facilitatorV3Installed || variant.hasV13 !== visitorV13Installed || variant.hasReactionCounters !== reactionCountersInstalled
        || variant.hasReactionCompensation !== reactionCompensationInstalled || variant.hasAdministration !== administrationInstalled
        || variant.hasVisitorOptions !== visitorOptionsInstalled || variant.hasSpaceOpenings !== spaceOpeningsInstalled
        || variant.hasApplicationAdministration !== applicationAdministrationInstalled) throw incompatibleSchema();
      if (reactionCountersInstalled) requireReactionIncarnations(db);
      if (reactionCompensationInstalled) requireReactionCompensation(db);
    }
    installSchema(db, transaction, audienceQuizRankingEnabled, { completes: !desk });
    transaction(() => installAccountColorPaletteTable(db));
    librarySearch = createLibrarySearch(db, transaction, { ssoScoped: Boolean(ssoRegistry) });
    librarySearch.initialize();
    importStaging = createBoardBatchImportStaging(db, { ...batchImportStageOptions, onRemoved: boardId => hiddenBoards.forsake(searchAside(boardId)) });
    hiddenBoards = createHiddenBoards(db, { transaction, removeIndex: (boardId, ids) => librarySearch.removeObjects(boardId, ids) });
    tableFields = createBoardTableFields(db);
    boardRichText = createBoardRichTextStore(db);
    boardRichCells = createBoardRichTableCells(db);
    gridAreas = createGridAreaStore(db);
    gridAreaWrites = createGridAreaWrites({
      readObject(boardId, id) {
        const row = statement.objectById.get(boardId, id);
        return row && !row.deleted ? JSON.parse(row.payload) : undefined;
      },
      readMembers: (boardId, grid) => frameHierarchy.gridContents(boardId, grid.id),
      holdsOthers: (boardId, gridId) => frameHierarchy.gridHoldsOthers(boardId, gridId),
      withPermits: gridAreas.withPermits,
      heldByUndo: gridAreas.heldByUndo,
    });
    plannerWrites = createPlannerWrites(db, {
      readMembers: (boardId, column) => frameHierarchy.gridContents(boardId, column.id), withPermits: gridAreas.withPermits,
      isLocked(boardId, { id, locked }) {
        if (locked) return true;
        try { facilitatorLocks.requireMutable(boardId, id); return false; }
        catch (error) { if (error instanceof RequestError) return true; throw error; }
      },
    });
    // Une base servie jusqu’ici ne se refuse pas : les reçus sans objet partent, le reste ne change pas.
    if (reactionCompensationInstalled) transaction(() => discardEndedStickyReactionReceipts(db));
    db.exec(objectHoldGuard);
  } catch (error) {
    db.close();
    throw error;
  }

  const boardList = (predicate = '') => `SELECT b.*, d.description, d.status, a.background, c.tag AS cover_tag, m.role, l.organization_id, l.space_id, owned.name AS owner_name,
      k.label_id AS classification_label_id, automatic.base_label_id AS classification_floor_id, f.user_id IS NOT NULL AS favorite
      FROM boards b JOIN board_members m ON b.id = m.board_id JOIN users owned ON owned.id = b.owner_id
      LEFT JOIN board_details d ON d.board_id = b.id
      LEFT JOIN board_appearance a ON a.board_id = b.id
      LEFT JOIN board_covers c ON c.board_id = b.id
      LEFT JOIN organization_boards l ON l.board_id = b.id
      LEFT JOIN board_classifications k ON k.board_id = l.board_id AND k.organization_id = l.organization_id
      LEFT JOIN board_automatic_classifications automatic ON automatic.board_id = l.board_id AND automatic.organization_id = l.organization_id
      LEFT JOIN board_favorites f ON f.board_id = m.board_id AND f.user_id = m.user_id
      WHERE m.user_id = ? AND b.archived = 0${predicate} ORDER BY b.updated_at DESC, b.id`;
  const boardColumns = db.prepare('PRAGMA table_info(boards)').all().map(({ name }) => name).filter(name => name !== 'revision' && name !== 'updated_at');
  const statement = Object.fromEntries(Object.entries({
    userByEmail: 'SELECT * FROM users WHERE email = ?',
    userById: 'SELECT * FROM users WHERE id = ?',
    passwordHash: 'SELECT password_hash FROM users WHERE id = ?',
    oidcUser: `SELECT u.id, u.name, u.email FROM oidc_identities i JOIN users u ON u.id = i.user_id
      WHERE i.issuer = ? AND i.subject = ?`,
    oidcPrincipal: 'SELECT subject FROM oidc_identities WHERE issuer = ? AND user_id = ?',
    oidcLink: 'INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    insertUser: 'INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)',
    draftKey: 'SELECT draft_key FROM user_draft_keys WHERE user_id = ?',
    insertDraftKey: 'INSERT INTO user_draft_keys (user_id, draft_key) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING',
    boardLocalDataKey: 'SELECT key_id AS keyId, data_key AS key FROM board_local_data_keys WHERE board_id = ? AND user_id = ? AND organization_id = ? AND purpose = ? AND draft_scope IS ?',
    boardHasLocalDataKeys: 'SELECT 1 FROM board_local_data_keys WHERE board_id = ? AND organization_id = ? LIMIT 1',
    insertBoardLocalDataKey: 'INSERT INTO board_local_data_keys (board_id, user_id, organization_id, purpose, draft_scope, key_id, data_key) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING key_id AS keyId, data_key AS key',
    deleteBoardLocalDataKeys: 'DELETE FROM board_local_data_keys WHERE user_id = ?',
    insertSession: 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    insertSessionMetadata: 'INSERT INTO session_metadata (token_hash, public_id, created_at, auth_method) VALUES (?, ?, ?, ?)',
    // Chaque demande commence par elle : l’état du compte dans l’annuaire vient dans le même aller-retour.
    openSession: `SELECT u.id, u.name, u.email, s.expires_at, EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = u.id AND d.active = 0) AS retired
      FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
    openSessions: `SELECT s.token_hash, s.user_id FROM sessions s WHERE s.token_hash IN (SELECT value FROM json_each(?)) AND s.expires_at > ?
      AND NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = s.user_id AND d.active = 0)`,
    sessionUser: 'SELECT u.id, u.name, u.email, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
    currentSession: `${sessionProjection} WHERE s.user_id = ? AND s.token_hash = ? AND s.expires_at > ?`,
    insertSessionOidcProof: `INSERT INTO session_oidc_proofs
      (token_hash, issuer, verified_at, auth_time, profile_fingerprint, subject_fingerprint) VALUES (?, ?, ?, ?, ?, ?)`,
    sessionOidcProof: `SELECT p.issuer, p.verified_at AS verifiedAt, p.auth_time AS authTime,
      p.profile_fingerprint AS profileFingerprint, p.subject_fingerprint AS subjectFingerprint,
      s.expires_at AS expiresAt, m.auth_method AS authMethod FROM session_oidc_proofs p
      JOIN sessions s ON s.token_hash = p.token_hash JOIN session_metadata m ON m.token_hash = s.token_hash
      WHERE s.user_id = ? AND s.token_hash = ? AND s.expires_at > ? AND m.auth_method = 'oidc'`,
    sessionByPublicId: `${sessionProjection} WHERE s.user_id = ? AND m.public_id = ? AND s.expires_at > ?`,
    otherSessions: `${sessionProjection}
      WHERE s.user_id = ? AND s.token_hash <> ? AND s.expires_at > ?
      ORDER BY s.expires_at DESC, s.token_hash DESC LIMIT ?`,
    olderSessions: `${sessionProjection}
      WHERE s.user_id = ? AND s.token_hash <> ? AND s.expires_at > ? AND (s.expires_at, s.token_hash) < (?, ?)
      ORDER BY s.expires_at DESC, s.token_hash DESC LIMIT ?`,
    deleteSession: 'DELETE FROM sessions WHERE token_hash = ?',
    hasExpiredSessions: 'SELECT 1 FROM sessions WHERE expires_at <= ? LIMIT 1',
    deleteExpiredSessions: `DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires_at <= ? ORDER BY expires_at, token_hash LIMIT ${expiredSessionBatch})`,
    clock: "SELECT CAST(round(unixepoch('subsec') * 1000) AS INTEGER) AS time",
    deleteOtherSessions: `DELETE FROM sessions WHERE user_id = ? AND token_hash <> ? AND expires_at > ? RETURNING token_hash`,
    ...(ssoRegistry && { notificationBoardScope: `SELECT p.organization_id FROM boards b
      LEFT JOIN organization_boards p ON p.board_id = b.id WHERE b.id = ?` }),
    boardsByUser: boardList(),
    ...(ssoRegistry && { ssoBoardsByUser: boardList(` AND ${organizationSsoBoardVisibility('b.id', '?')}`) }),
    revisionAuthor: `SELECT u.id, u.name FROM board_operations o JOIN users u ON u.id = o.user_id
      WHERE o.board_id = ? AND o.revision = ? AND o.created_at = ? AND NOT EXISTS (SELECT 1
        FROM private_workshop_anonymous_operations a WHERE a.board_id = o.board_id AND a.revision = o.revision)`,
    boardByUser: `SELECT b.*, m.role, s.draft_scope, l.organization_id, l.space_id FROM boards b ${boardMemberJoins}
      LEFT JOIN board_draft_scopes s ON s.board_id = m.board_id AND s.user_id = m.user_id
      WHERE b.id = ? AND m.user_id = ? AND ${activeBoardAccess}`,
    /** Même lecture sans la révision ni sa date, seules à changer entre les gestes d’un envoi groupé. */
    boardRightsByUser: `SELECT ${boardColumns.map(column => `b.${column}`).join(', ')}, m.role, s.draft_scope, l.organization_id, l.space_id FROM boards b ${boardMemberJoins}
      LEFT JOIN board_draft_scopes s ON s.board_id = m.board_id AND s.user_id = m.user_id
      WHERE b.id = ? AND m.user_id = ? AND ${activeBoardAccess}`,
    accessTogether: `SELECT m.board_id, m.user_id, m.role, s.draft_scope FROM boards b ${boardMemberJoins}
      LEFT JOIN board_draft_scopes s ON s.board_id = m.board_id AND s.user_id = m.user_id
      WHERE b.id IN (SELECT value FROM json_each(?)) AND m.user_id IN (SELECT value FROM json_each(?)) AND ${activeBoardAccess}`,
    boardRevision: 'SELECT revision FROM boards WHERE id = ?',
    linkedCopySourcesByUser: `SELECT b.id, b.owner_id, b.revision, m.role, l.organization_id
      FROM json_each(?) source CROSS JOIN boards b ON b.id = source.value ${boardMemberJoins}
      WHERE m.user_id = ? AND ${activeBoardAccess}`,
    insertBoard: 'INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color) VALUES (?, ?, ?, ?, ?, ?)',
    insertStagedBoard: `INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived)
      VALUES (?, '', ?, ?, ?, ?, 2)`,
    activateStagedBoard: `UPDATE boards SET name = ?, created_at = ?, updated_at = ?, archived = 0
      WHERE id = ? AND owner_id = ? AND archived = 2 AND revision = 0`,
    mindMapLineage: `WITH RECURSIVE lineage(id, parentId, depth) AS (
      SELECT id, json_extract(payload, '$.mindMapParentId'), 1 FROM board_objects WHERE board_id = :boardId AND id = :id AND deleted = 0
      UNION ALL SELECT parent.id, json_extract(parent.payload, '$.mindMapParentId'), depth + 1 FROM lineage
        JOIN board_objects parent ON parent.board_id = :boardId AND parent.id = lineage.parentId AND parent.deleted = 0
      WHERE depth < 256) SELECT id, parentId FROM lineage`,
    readBoardImport: 'SELECT board_id, request_digest FROM board_import_requests WHERE user_id = ? AND request_id = ?',
    recordBoardImport: 'INSERT INTO board_import_requests (user_id, request_id, request_digest, board_id) VALUES (?, ?, ?, ?)',
    readBoardBatchImport: 'SELECT board_ids, request_digest FROM board_batch_import_requests WHERE user_id = ? AND request_id = ?',
    recordBoardBatchImport: 'INSERT INTO board_batch_import_requests (user_id, request_id, request_digest, board_ids) VALUES (?, ?, ?, ?)',
    insertMember: `INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)
      ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role WHERE board_members.role <> 'owner'`,
    deleteMember: "DELETE FROM board_members WHERE board_id = ? AND user_id = ? AND role <> 'owner'",
    deleteBoardMemberships: `DELETE FROM board_members
      WHERE user_id = ? AND board_id IN (SELECT value FROM json_each(?)) AND role <> 'owner'`,
    demoteOwner: "UPDATE board_members SET role = 'editor' WHERE board_id = ? AND user_id = ? AND role = 'owner'",
    updateOwner: 'UPDATE boards SET owner_id = ?, updated_at = ? WHERE id = ?',
    changeOwner: 'UPDATE boards SET owner_id = ? WHERE id = ?',
    changeArchiveOwner: 'UPDATE board_archive_dates SET owner_id = ? WHERE board_id = ?',
    memberRole: 'SELECT role FROM board_members WHERE board_id = ? AND user_id = ?',
    recentDepartures: "SELECT count(*) AS count FROM organization_audit WHERE organization_id = ? AND type = 'board.moved_out' AND actor_id = ? AND created_at > ?",
    recentOwnershipTransfers: 'SELECT count(*) AS count FROM board_ownership_transfers WHERE board_id = ? AND created_at > ?',
    recordOwnershipTransfer: 'INSERT INTO board_ownership_transfers (board_id, actor_id, target_id, created_at) VALUES (?, ?, ?, ?)',
    insertDraftScope: 'INSERT INTO board_draft_scopes (board_id, user_id, draft_scope) VALUES (?, ?, ?) ON CONFLICT (board_id, user_id) DO NOTHING',
    deleteDraftScope: 'DELETE FROM board_draft_scopes WHERE board_id = ? AND user_id = ?',
    deleteBoardDraftScopes: 'DELETE FROM board_draft_scopes WHERE board_id = ?',
    insertFavorite: 'INSERT INTO board_favorites (board_id, user_id) VALUES (?, ?) ON CONFLICT (board_id, user_id) DO NOTHING',
    isFavorite: 'SELECT 1 FROM board_favorites WHERE board_id = ? AND user_id = ?',
    deleteFavorite: 'DELETE FROM board_favorites WHERE board_id = ? AND user_id = ?',
    updateBoardDetails: 'UPDATE boards SET name = ?, updated_at = ? WHERE id = ?',
    archiveBoard: 'UPDATE boards SET archived = 1, updated_at = ? WHERE id = ?',
    restoreBoard: 'UPDATE boards SET archived = 0, updated_at = ? WHERE id = ?',
    removeBoardGuests: 'DELETE FROM board_members WHERE board_id = ? AND user_id <> ?',
    boardMembers: `SELECT u.id AS user_id, u.name, u.email, m.role, l.organization_id, l.space_id, g.role AS direct_role
      FROM board_members m JOIN users u ON m.user_id = u.id
      LEFT JOIN organization_boards l ON l.board_id = m.board_id
      LEFT JOIN organization_board_grants g ON g.board_id = m.board_id AND g.user_id = m.user_id
      WHERE m.board_id = ? ORDER BY m.role <> 'owner', u.name, u.id`,
    boardObjects: 'SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0 ORDER BY created_revision, id',
    layerRanks: `SELECT id, coalesce(json_extract(payload, '$.layer'), 0) AS layer FROM board_objects
      WHERE board_id = ? AND deleted = 0 AND (json_extract(payload, '$.type') = 'frame') = ? ORDER BY created_revision, id`,
    visibleTextBackgrounds: `SELECT t.object_id AS objectId, t.color FROM board_text_backgrounds AS t
      JOIN board_objects AS o ON o.board_id = t.board_id AND o.id = t.object_id AND o.created_revision = t.generation
      WHERE t.board_id = ? AND t.applied_revision <= ? AND o.deleted = 0 AND NOT EXISTS (
        SELECT 1 FROM board_operations AS h WHERE h.board_id = t.board_id AND h.revision > t.applied_revision
        AND json_type(h.payload, '$.objectTypeConversion') = 'object'
        AND json_extract(h.payload, '$.objectId') = t.object_id
      ) ORDER BY t.object_id`,
    textBackgroundById: `SELECT color, applied_revision FROM board_text_backgrounds
      WHERE board_id = ? AND object_id = ? AND generation = ?`,
    setTextBackground: `INSERT INTO board_text_backgrounds (board_id, object_id, generation, applied_revision, color) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (board_id, object_id) DO UPDATE SET generation = excluded.generation, applied_revision = excluded.applied_revision, color = excluded.color`,
    clearTextBackground: 'DELETE FROM board_text_backgrounds WHERE board_id = ? AND object_id = ?',
    boardHolds: boardHoldsSql,
    boardHighlights: boardHighlightsSql,
    visitorObjectBytes: 'SELECT coalesce(sum(octet_length(payload)), 0) AS bytes FROM board_objects WHERE board_id = ? AND deleted = 0',
    visitorObjects: `SELECT object.id, object.payload, object.created_revision, rich.format AS text_format,
      EXISTS (SELECT 1 FROM board_facilitator_locks lock WHERE lock.board_id = object.board_id AND lock.object_id = object.id) AS facilitator_locked,
      EXISTS (SELECT 1 FROM board_synced_copies copy
        WHERE copy.board_id = object.board_id AND copy.id = object.id AND copy.revision = object.created_revision) AS linked FROM board_objects object
      ${visitorObjectFormats}
      WHERE object.board_id = :boardId AND object.deleted = 0 ORDER BY object.created_revision, object.id`,
    visitorProjectionRevisions: `SELECT revision, NULL AS object_id,
      CASE WHEN length(CAST(payload AS BLOB)) <= 32768 THEN payload END AS payload FROM board_operations
      WHERE board_id = :boardId AND revision > :after AND revision <= :through
      UNION ALL SELECT revision, object_id, CASE WHEN length(CAST(payload AS BLOB)) <= 32768 THEN payload END AS payload
      FROM board_visitor_operations WHERE board_id = :boardId AND revision > :after AND revision <= :through
      ORDER BY revision LIMIT :limit`,
    visitorProjectionObjects: `SELECT object.id, CASE WHEN length(CAST(object.payload AS BLOB)) <= :maxPayloadBytes THEN object.payload END AS payload,
      ${visitorObjectProjection}
      FROM json_each(:ids) touched CROSS JOIN board_objects object
      ${visitorObjectFormats}
      WHERE object.board_id = :boardId AND object.id = touched.value AND object.deleted = 0`,
    liveFrames: `SELECT id, payload, created_revision FROM board_objects
      WHERE board_id = ? AND deleted = 0 AND json_extract(payload, '$.type') = 'frame'`,
    keepAnonymous: 'INSERT OR IGNORE INTO board_anonymous_note_attributions (board_id, object_id) VALUES (?, ?)',
    sharedText: 'SELECT 1 FROM board_objects WHERE board_id = ? AND deleted = 0 AND json_extract(payload, ?) = ? LIMIT 1',
    objectById: 'SELECT payload, deleted, created_revision FROM board_objects WHERE board_id = ? AND id = ?',
    objectPlaces: `SELECT id, json_extract(payload, '$.x') AS x, json_extract(payload, '$.y') AS y, json_extract(payload, '$.w') AS w, json_extract(payload, '$.h') AS h
      FROM board_objects WHERE board_id = ? AND deleted = 0 AND id IN (SELECT value FROM json_each(?))`,
    objectsChangedSince: `WITH targets AS (SELECT value AS id FROM json_each(:ids))
      SELECT 1 FROM board_operations WHERE board_id = :boardId AND revision > :revision
        AND coalesce(json_extract(payload, '$.objectId'), json_extract(payload, '$.object.id')) IN (SELECT id FROM targets)
      UNION ALL SELECT 1 FROM board_visitor_operations WHERE board_id = :boardId AND revision > :revision
        AND object_id IN (SELECT id FROM targets) LIMIT 1`,
    stickyLockChangedSince: `SELECT 1 FROM board_operations
      WHERE board_id = ? AND json_extract(payload, '$.objectId') = ? AND revision > ?
        AND (json_type(payload, '$.patch.locked') IS NOT NULL OR json_type(payload, '$.patch.type') IS NOT NULL) LIMIT 1`,
    imageFrameChangedByOthers: `SELECT 1 FROM board_operations WHERE board_id = ? AND revision > ? AND user_id <> ?
      AND json_extract(payload, '$.objectId') = ? AND json_extract(payload, '$.kind') = 'update'
      AND (json_type(payload, '$.patch.url') IS NOT NULL OR json_type(payload, '$.patch.x') IS NOT NULL OR json_type(payload, '$.patch.y') IS NOT NULL
        OR json_type(payload, '$.patch.w') IS NOT NULL OR json_type(payload, '$.patch.h') IS NOT NULL) LIMIT 1`,
    deletedAmong: `SELECT DISTINCT json_extract(payload, '$.objectId') AS id FROM board_operations WHERE board_id = ? AND json_extract(payload, '$.kind') = 'delete'
      AND json_extract(payload, '$.objectId') IN (SELECT value FROM json_each(?))`,
    operationAtRevision: 'SELECT payload, user_id, created_at FROM board_operations WHERE board_id = ? AND revision = ?',
    boardOwner: 'SELECT owner_id FROM boards WHERE id = ?',
    authorName: 'SELECT name FROM users WHERE id = ?',
    insertObject: 'INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, ?)',
    restoreObject: 'UPDATE board_objects SET payload = ?, created_revision = ?, deleted = 0 WHERE board_id = ? AND id = ?',
    updateObject: 'UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?',
    deleteObject: "UPDATE board_objects SET payload = '{}', deleted = 1 WHERE board_id = ? AND id = ?",
    operationById: `SELECT revision, payload, NULL AS code FROM board_operations WHERE board_id = ? AND user_id = ? AND operation_id = ?
      UNION ALL SELECT NULL, NULL, code FROM board_operation_rejections WHERE draft_scope = ? AND kind = 'op' AND entry_id = ?`,
    conversionContinued: `SELECT 1 FROM board_operations WHERE board_id = ? AND user_id = ?
      AND json_extract(payload, '$.objectTypeConversion.previousId') = ?`,
    connectorAttachmentContinued: `SELECT 1 FROM board_operations WHERE board_id = ? AND user_id = ?
      AND json_extract(payload, '$.connectorAttachment.previousId') = ?`,
    objectTypeConvertedSince: `SELECT 1 FROM board_operations WHERE board_id = ? AND json_extract(payload, '$.objectId') = ?
      AND revision > ? AND json_type(payload, '$.objectTypeConversion') = 'object' LIMIT 1`,
    imageReplacedSince: `SELECT 1 FROM board_operations WHERE board_id = ? AND revision > ?
      AND json_type(payload, '$.patch.url') IS NOT NULL
      AND json_extract(payload, '$.objectId') IN (SELECT value FROM json_each(?)) LIMIT 1`,
    batchRejection: "SELECT code FROM board_operation_rejections WHERE draft_scope = ? AND kind = 'batch' AND entry_id = ?",
    activityExportReceipt: `SELECT request_digest, receipt FROM board_activity_materializations
      WHERE board_id = ? AND user_id = ? AND request_id = ?`,
    recordActivityExport: `INSERT INTO board_activity_materializations (board_id, user_id, request_id, request_digest, receipt)
      VALUES (?, ?, ?, ?, ?)`,
    attachmentPageReceipt: `SELECT actor_id, request_digest, first_revision, last_revision FROM board_attachment_page_receipts
      WHERE board_id = ? AND request_id = ?`,
    attachmentPageBoardReceipts: 'SELECT count(*) AS count FROM board_attachment_page_receipts WHERE board_id = ?',
    attachmentPageSceneBytes: `SELECT coalesce(sum(length(CAST(payload AS BLOB)) + 1), 0) AS bytes
      FROM board_objects WHERE board_id = ? AND deleted = 0`,
    recordAttachmentPages: `INSERT INTO board_attachment_page_receipts
      (board_id, request_id, actor_id, request_digest, first_revision, last_revision) VALUES (?, ?, ?, ?, ?, ?)`,
    rememberRejection: 'INSERT INTO board_operation_rejections (draft_scope, kind, entry_id, code) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
    insertOperation: 'INSERT INTO board_operations (board_id, revision, user_id, operation_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    updateRevision: 'UPDATE boards SET revision = ?, updated_at = ? WHERE id = ?',
    anonymousRevision: 'SELECT 1 FROM private_workshop_anonymous_operations WHERE board_id = ? AND revision = ?',
    markAnonymousOperation: 'INSERT INTO private_workshop_anonymous_operations (board_id, revision) VALUES (?, ?)',
    // Chaque moitié s’arrête à une page : sans cela, tout le journal se trie pour en montrer cent lignes.
    boardHistory: `SELECT * FROM (SELECT o.revision, o.payload, o.created_at, u.id AS user_id, u.name AS author_name,
        a.revision IS NOT NULL AS anonymous,
        r.ordinal IS NOT NULL AND json_extract(o.payload, '$.${gridAreaNoteUndoField}') IS NOT 1 AS restorable, 0 AS visitor, r.ordinal IS NOT NULL AS kept
      FROM board_operations o JOIN users u ON u.id = o.user_id
      LEFT JOIN private_workshop_anonymous_operations a ON a.board_id = o.board_id AND a.revision = o.revision
      LEFT JOIN board_object_preimages r ON r.board_id = o.board_id AND r.delete_revision = o.revision AND r.expires_at > :time
      WHERE o.board_id = :boardId AND o.revision < :before AND json_extract(o.payload, '$.${gridSettledField}') IS NOT 1
      ORDER BY o.revision DESC LIMIT ${historyPage + 1}) members
      UNION ALL
      SELECT * FROM (SELECT v.revision, v.payload, v.created_at, NULL AS user_id, 'Visiteur ' || upper(substr(v.author_id, 1, 8)) AS author_name,
        0 AS anonymous, r.ordinal IS NOT NULL AS restorable, 1 AS visitor, r.ordinal IS NOT NULL AS kept FROM board_visitor_operations v
      LEFT JOIN board_object_preimages r ON r.board_id = v.board_id AND r.delete_revision = v.revision AND r.expires_at > :time
      WHERE v.board_id = :boardId AND v.revision < :before
      ORDER BY v.revision DESC LIMIT ${historyPage + 1}) visitors
      ORDER BY revision DESC LIMIT ${historyPage + 1}`,
    deletedHistory: `SELECT o.revision, o.payload, o.created_at, u.id AS user_id, u.name AS author_name, 1 AS restorable, 0 AS visitor, 1 AS kept
      FROM board_object_preimages r JOIN board_operations o ON o.board_id = r.board_id AND o.revision = r.delete_revision
      JOIN users u ON u.id = o.user_id
      WHERE r.board_id = :boardId AND r.expires_at > :time AND json_extract(o.payload, '$.${gridAreaNoteUndoField}') IS NOT 1
      UNION ALL
      SELECT v.revision, v.payload, v.created_at, NULL, 'Visiteur ' || upper(substr(v.author_id, 1, 8)), 1, 1, 1
      FROM board_object_preimages r JOIN board_visitor_operations v ON v.board_id = r.board_id AND v.revision = r.delete_revision
      WHERE r.board_id = :boardId AND r.expires_at > :time ORDER BY revision DESC LIMIT 100`,
    boardComments: `${commentProjection} WHERE c.board_id = ? ORDER BY c.created_at, c.id`,
    commentById: `${commentProjection} WHERE c.id = ? AND c.board_id = ?`,
    commentHasReplies: 'SELECT 1 FROM comments WHERE board_id = ? AND parent_id = ? LIMIT 1',
    insertComment: 'INSERT INTO comments (id, board_id, object_id, parent_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    setCommentResolved: 'UPDATE comments SET resolved = ? WHERE id = ? AND board_id = ?',
    setCommentBody: 'UPDATE comments SET body = ? WHERE id = ? AND board_id = ?',
    commentThread: `WITH RECURSIVE thread(id) AS (
      SELECT id FROM comments WHERE board_id = :boardId AND id = :rootId
      UNION SELECT c.id FROM comments c JOIN thread ON c.parent_id = thread.id WHERE c.board_id = :boardId
    ) ${commentProjection} JOIN thread ON thread.id = c.id ORDER BY c.created_at, c.id`,
    setCommentPlace: 'UPDATE comments SET object_id = ? WHERE id = ? AND board_id = ?',
    setCommentRevision: `INSERT INTO comment_revisions (comment_id, version, edited_at, deleted_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (comment_id) DO UPDATE SET version = excluded.version, edited_at = excluded.edited_at, deleted_at = excluded.deleted_at`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const cardDependencies = createCardDependencies(db, (boardId, objectId) => statement.objectById.get(boardId, objectId));
  const cardMirrors = createCardMirrors(db, (boardId, objectId) => statement.objectById.get(boardId, objectId));
  const requireCommentPlace = (boardId, place) => {
    if (!place || decodeCommentPoint(place)) return;
    const object = statement.objectById.get(boardId, place);
    if (!object || object.deleted) throw missingObject();
  };
  const frameHierarchy = createFrameHierarchy(db, (boardId, objectId) => statement.objectById.get(boardId, objectId));
  const facilitatorLocks = createFacilitatorLocks(db);

  // Une action de l’animation lit ses objets comme s’ils étaient libres : toutes les vérifications d’un geste ordinaire s’appliquent.
  const lifting = transactionState(db, () => ({ boardId: undefined, ids: new Set() }));
  const lifts = (boardId, id) => { const lifted = lifting(); return lifted !== undefined && lifted.boardId === boardId && lifted.ids.has(id); };
  const storedObjectById = statement.objectById;
  statement.objectById = { get(boardId, id) {
    const row = storedObjectById.get(boardId, id);
    if (!row || row.deleted || !lifts(boardId, id)) return row;
    return { ...row, payload: JSON.stringify({ ...JSON.parse(row.payload), locked: false }), stored: row.payload };
  } };

  function transaction(work, mode) {
    // Une lecture d’ensemble a déjà ouvert l’instantané ; une écriture n’y a pas sa place et y échoue.
    if (mode === 'DEFERRED' && together()?.open) return work();
    if (flushCanvasWritesBeforeTransaction) unasked(() => flushCanvasWritesBeforeTransaction(mode)); // Ces gestes sont ceux d’autres personnes.
    // Ce que ce travail tient en mémoire vit dans transactionState : une base distante peut le jouer deux fois.
    let recorded;
    const result = runTransaction(db, () => {
      const done = work();
      recorded = [objectThreads?.settle(), settleCovers?.()];
      return done;
    }, mode);
    for (const follow of recorded) follow?.();
    return result;
  }

  function requireFacilitatorV3Release() {
    if (!facilitatorV3Installed) throw new RequestError(404, 'facilitator_lock_v3_unavailable', 'Le retrait de ces protections n’est pas disponible sur ce service.');
  }

  function requireFacilitatorV3Placement() {
    if (!facilitatorV3Installed) throw new RequestError(404, 'facilitator_lock_v3_placement_unavailable', 'La protection des rectangles n’est pas disponible sur ce service.');
  }

  const activityBatch = transactionState(db, () => ({ open: false }));

  function activityTransaction(work, mode) {
    return activityBatch()?.open ? work() : transaction(work, mode);
  }

  function independentWrites(requests) {
    return requests.map(work => {
      db.exec('SAVEPOINT queued_write');
      try {
        const value = work();
        db.exec('RELEASE queued_write');
        return { ok: true, value };
      } catch (error) {
        if (!db.isTransaction) throw error;
        db.exec('ROLLBACK TO queued_write; RELEASE queued_write');
        return { ok: false, error };
      }
    });
  }

  /** `asked` : les demandes HTTP que ces écritures servent. */
  function commitActivityRequests(requests, asked) {
    return unasked(() => transaction(() => {
      activityBatch().open = true;
      return independentWrites(requests);
    }), asked);
  }

  /** Parmi ces tableaux, ceux que cette personne peut encore lire. */
  const stillReadable = (boardIds, userId, principal) => transaction(() => new Set(boardIds.filter(id => {
    const board = access(id, userId);
    return board && organizationSsoDecision(board.organization_id, userId, principal)?.allowed !== false;
  })), 'DEFERRED');
  function access(boardId, userId) {
    return statement.boardByUser.get(boardId, userId) ?? null;
  }

  function requireCurrentSession(userId, sessionHash, time) {
    const current = statement.currentSession.get(userId, sessionHash, time);
    if (!current || !accountActive(userId)) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
    return current;
  }

  function persistSession(previous, tokenHash, userId, createdAt, expiresAt, authMethod, oidcProof) {
    if (previous) statement.deleteSession.run(previous);
    statement.insertSession.run(tokenHash, userId, expiresAt);
    statement.insertSessionMetadata.run(tokenHash, randomBytes(16).toString('hex'), createdAt, authMethod);
    if (oidcProof !== null) {
      const { issuer, verifiedAt, authTime = null, profileFingerprint = null, subjectFingerprint = null } = oidcProof;
      statement.insertSessionOidcProof.run(tokenHash, issuer, verifiedAt, authTime, profileFingerprint, subjectFingerprint);
    }
  }

  // Un espace fermé au démarrage est réexaminé à chaque accès : il rouvre dès que son propriétaire revient, sans relance.
  const closedAtStartup = new Set(closedOrganizations.map(({ organizationId }) => organizationId));
  const currentOwnerProblem = closedAtStartup.size ? createOrganizationSsoOwnerCheck(db) : null;
  const hasSsoRegistry = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_sso_policies'");
  function readSsoEvidence(userId, sessionHash, time) {
    const proof = statement.sessionOidcProof.get(userId, sessionHash, time);
    if (!proof || !accountActive(userId)) return null;
    const subject = statement.oidcPrincipal.get(proof.issuer, userId)?.subject;
    return {
      proof: { ...proof, userId }, linkedSubjectFingerprint: organizationSsoSubjectFingerprint(proof.issuer, subject),
    };
  }
  const organizationSsoGate = ssoRegistry && createOrganizationSsoGate({
    ownerProblem: organizationId => closedAtStartup.has(organizationId) ? currentOwnerProblem(organizationId) : null,
    readPolicy: ssoRegistry.read, profile: organizationSsoProfile, now: organizationSsoNow,
    readSessionEvidence: readSsoEvidence,
  });

  function ssoVisibilityFor(userId, principal) {
    if (!organizationSsoGate) return null;
    if (principal?.accountId !== userId) return '[]';
    const allowed = [];
    const check = organizationSsoGate.forPrincipal(principal);
    for (const { id } of ssoRegistry.activeForMember(userId)) {
      if (check(id).allowed) allowed.push(id);
    }
    return JSON.stringify(allowed);
  }

  function organizationSsoDecision(organizationId, userId, principal) {
    return organizationSsoGate?.check(organizationId, principal?.accountId === userId ? principal : undefined);
  }

  function requireOrganizationSso(organizationId, userId, principal) {
    const decision = organizationSsoDecision(organizationId, userId, principal);
    if (!decision) return null;
    if (!decision.allowed) throw new RequestError(403, 'organization_sso_required', decision.reason === 'owner-unavailable'
      ? 'Cet espace est fermé pour le moment. Prévenez la personne qui gère Canevif.'
      : 'Vérifiez votre identité d’organisation pour accéder à cette ressource.');
    return decision.validUntil === null ? null : { validUntil: decision.validUntil, policyVersion: decision.policyVersion };
  }

  function requireOrganizationAdministratorWithSso(organizationId, userId, principal) {
    organizations.requireAdministrator(organizationId, userId);
    return requireOrganizationSso(organizationId, userId, principal);
  }

  /** Réservé aux gestes gardés au propriétaire : lever une conservation, ouvrir l’espace vers l’extérieur, le céder. */
  function requireOrganizationOwnerWithSso(organizationId, userId, principal) {
    organizations.requireOwner(organizationId, userId);
    return requireOrganizationSso(organizationId, userId, principal);
  }

  function requireBoard(boardId, userId, permits = () => true, find = access) {
    const board = find(boardId, userId);
    if (!board) throw missingBoard();
    if (!permits(board.role)) throw forbidden();
    return board;
  }

  /** Le rôle et l’avis qui l’annonçait partent ensemble. */
  function forgetFacilitator(boardId, userId) {
    facilitation.forget(boardId, userId);
    notifications.discardNotice(boardId, 'facilitator', userId);
  }

  function projectMember(boardId, userId, role) {
    if (!canEdit(role)) boardInviters.forgetOne(boardId, userId);
    if (!role) {
      const notificationsChanged = notifications.discardRecipient(boardId, userId);
      if (statement.deleteMember.run(boardId, userId).changes) forgetObjects(boardId);
      privateWorkshop.discardMember(boardId, userId);
      facilitation.forget(boardId, userId);
      accessRequests.discardMemberRequest(boardId, userId);
      return { notificationsChanged };
    }
    statement.insertMember.run(boardId, userId, role);
    if (canEdit(role) && accountActive(userId)) statement.insertDraftScope.run(boardId, userId, randomUUID());
    else {
      statement.deleteDraftScope.run(boardId, userId);
      privateWorkshop.discardMember(boardId, userId);
      forgetFacilitator(boardId, userId);
    }
    accessRequests.discardFulfilled(boardId, userId, role);
    return { notificationsChanged: false };
  }

  function projectGroupRevocations(userId, boardIds) {
    const boards = JSON.stringify(boardIds);
    const notificationsChanged = notifications.hasRecipientOnBoards(userId, boards);
    statement.deleteBoardMemberships.run(userId, boards);
    privateWorkshop.discardBoardNotesByMember(userId, boards);
    accessRequests.discardBoardRequestsByMember(userId, boards);
    for (const boardId of boardIds) {
      facilitation.forget(boardId, userId);
      boardInviters.forgetOne(boardId, userId);
      forgetObjects(boardId);
    }
    return notificationsChanged;
  }

  function recordBoardEvent(boardId, type, actorId, details = {}) {
    const scope = organizations.boardScope(boardId);
    if (scope) {
      organizationAudit.record(scope.organization_id, { type, actorId, boardId, spaceId: scope.space_id, ...details });
    }
  }

  /** Une seule fois par personne et par tableau, pour le propriétaire. Une personne ajoutée par lui, ou par un salon, n’en crée pas. */
  function noticeArrival(boardId, kind, userId) {
    const { owner_id: ownerId } = access(boardId, userId);
    if (ownerId !== userId && access(boardId, ownerId)) notifications.deliverNotice({ boardId, kind, authorId: userId, recipientId: ownerId, time: now() });
  }

  function updateMembership(boardId, userId, role, { auditActorId, preserveStronger } = {}) {
    const change = organizations.setDirectGrant(boardId, userId, role, { preserveStronger });
    // Un groupe peut maintenir le droit de modifier : le rôle, lui, part avec l’accès donné en propre.
    if (change.previousDirectRole !== change.directRole && change.directRole !== 'editor') forgetFacilitator(boardId, userId);
    if (auditActorId && change.previousDirectRole !== change.directRole) {
      recordBoardEvent(boardId, 'board.member.role_changed', auditActorId, {
        subjectId: userId, previousRole: change.previousDirectRole, role: change.directRole,
      });
    }
    return change;
  }

  /** `board` vient d’une lecture des droits de `userId` faite dans la même transaction. */
  function requireFacilitator(board, userId) {
    if (!facilitation.canFacilitate(board, userId) || board.role === 'owner' && board.owner_id !== userId) throw forbidden();
  }

  /** Un départ retire tout l’accès ou rien : une part donnée par un salon ou un groupe reviendrait aussitôt. */
  function departureRefusal(board, userId) {
    if (board.role === 'owner') {
      return new RequestError(409, 'board_owner_departure', 'Vous êtes propriétaire de ce tableau. Transmettez-le ou archivez-le pour le quitter.');
    }
    if (!board.organization_id) return null;
    const bySpace = board.space_id && spaceGroupGrants.effectiveRole(board.space_id, userId);
    if (!bySpace && !boardGroupGrants.role(board.id, userId)) return null;
    return new RequestError(409, 'board_inherited_access', bySpace
      ? 'Votre accès vient du salon de ce tableau. Demandez à la personne qui gère le salon de vous le retirer.'
      : 'Votre accès vient d’un groupe de votre organisation. Demandez au propriétaire du tableau de le retirer au groupe.');
  }

  function requireBoardWithSso(boardId, userId, permits, principal) {
    const board = requireBoard(boardId, userId, permits);
    requireOrganizationSso(board.organization_id, userId, principal);
    return board;
  }

  function requireWriteBoard(boardId, userId, scope, find) {
    const board = requireBoard(boardId, userId, canEdit, find);
    if (scope !== board.draft_scope) {
      throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
    }
    return board;
  }

  function previousRejection(code) {
    if (code === 'sticky_clear_changed') return stickyClearChanged();
    if (code === 'sticky_reaction_compensation_changed') return stickyReactionCompensationChanged();
    if (code === 'sticky_reaction_compensation_unavailable') return stickyReactionCompensationUnavailable();
    if (code === 'sticky_reaction_compensation_full') return stickyReactionCompensationFull();
    if (code === 'layer_step_changed') return layerStepChanged();
    if (code === 'paste_form_changed') return pasteFormChanged();
    if (code === 'stroke_cut_changed') return strokeCutChanged();
    if (code === 'workshop_tool_restricted') return workshopToolRestriction();
    if (code === 'rich_copy_recovery_unavailable') return richCopyRecoveryUnavailable();
    if (code === 'grid_cut_recovery_expired') return gridCutRecoveryExpired();
    if (code === 'grid_cut_nonportable_object') return gridCutNonportableObject();
    if (code === 'rich_copy_referenced') return richCopyReferenced();
    if (code === 'text_changed') return textChanged();
    if (code === 'rich_text_changed') return richTextChanged();
    if (code === 'rich_cell_changed') return richCellChanged();
    if (code === 'rich_cell_unavailable') return richCellUnavailable();
    if (code === 'rich_cell_edit_required') return richCellEditRequired();
    if (code === 'rich_text_list_required') return richTextListRequired();
    if (code === 'rich_text_link_required') return richTextLinkRequired();
    if (code === 'table_fields_changed') return tableFieldsChanged();
    if (code === 'image_alt_changed') return imageAltChanged();
    if (code === 'object_replaced') return objectReplaced();
    if (code === 'connector_drop_out_of_bounds') return connectorDropOutsideCanvas();
    if (code === 'pictogram_changed') return pictogramChanged();
    if (code === 'connected_shape_private_workshop') return connectedShapePrivateWorkshop();
  if (code === 'diagram_move_private_workshop') return diagramMovePrivateWorkshop();
    if (code === 'card_dates_changed') return cardDatesChanged();
    if (code === 'card_details_changed') return cardDetailsChanged();
    if (code === 'frame_stage_protected') return frameStageProtected();
    if (code === 'frame_layout_changed') return frameLayoutChanged();
    if (code === 'frame_drop_private_workshop') return frameDropPrivateWorkshop();
    if (code === 'sticky_appearance_private_workshop') return stickyAppearanceWorkshop();
    if (code === 'sticky_fill_changed') return stickyFillChanged();
    if (code === 'sticky_typography_changed') return stickyTypographyChanged();
    if (code === 'sticky_style_changed') return stickyStyleChanged();
    if (code === 'sticky_text_size_changed') return stickyTextSizeChanged();
    if (code === 'mind_map_style_changed') return mindMapStyleChanged();
    if (code === 'mind_map_rich_style') return mindMapRichStyle();
    if (code === 'connection_style_changed') return connectionStyleChanged();
    if (code === 'text_background_changed') return new RequestError(409, code, 'L’arrière-plan du texte a changé.');
    if (code === 'sticky_sketch_changed') return stickySketchChanged();
    if (code === 'sticky_sketch_private_workshop') return stickySketchWorkshop();
    if (code === 'group_changed') return groupChanged();
    if (code === 'grid_area_managed') return gridAreaManaged();
    if (code === 'grid_area_full') return gridAreaFull();
    if (code === 'grid_area_too_large') return gridAreaTooLarge();
    if (code === 'prototype_target_changed') return prototypeTargetChanged();
    if (code === 'prototype_target_unavailable') return prototypeTargetUnavailable();
    if (code === 'prototype_branch_changed') return prototypeBranchChanged();
    if (code === 'prototype_branch_unavailable') return prototypeBranchUnavailable();
    if (code === 'prototype_branch_private_workshop') return prototypeBranchPrivateWorkshop();
    if (code === 'sticky_private_workshop') return stickyPrivateWorkshop();
    if (code === 'text_private_workshop') return textPrivateWorkshop();
    if (code === 'prototype_branch_version_required') return prototypeBranchVersionRequired();
    if (code === 'video_attachment_unavailable') return videoAttachmentUnavailable();
    if (code === 'synced_copy_read_only') return syncedCopyReadOnly();
    if (code === 'board_replication_restricted') return formattingRestricted();
    return frameHierarchyRejection(code) ?? cardDependencyRejection(code) ?? cardMirrorRejection(code) ?? boardTagsRejection(code)
      ?? new RequestError(409, code, 'Cette modification avait déjà été refusée.');
  }

  function isTerminalFailure(error) {
    return error instanceof RequestError && (terminalOperationErrors.has(error.code) || error.code === 'workshop_tool_restricted'
      || error.code === 'sticky_clear_changed' || error.code === 'sticky_reaction_compensation_changed'
      || error.code === 'sticky_reaction_compensation_unavailable' || error.code === 'sticky_reaction_compensation_full'
      || error.code === 'layer_step_changed' || error.code === 'connector_drop_out_of_bounds'
      || error.code === 'frame_drop_private_workshop' || error.code === 'sticky_appearance_private_workshop' || error.code === 'grid_area_managed'
      || error.code === 'sticky_fill_changed' || error.code === 'sticky_text_size_changed' || error.code === 'sticky_typography_changed'
      || error.code === 'text_background_changed' || error.code === 'pictogram_changed' || error.code === 'pictogram_unavailable'
      || error.code === 'sticky_sketch_changed' || error.code === 'sticky_sketch_private_workshop'
      || error.code === 'rich_text_changed' || error.code === 'rich_text_list_required' || error.code === 'rich_text_link_required'
      || error.code === 'rich_cell_changed' || error.code === 'rich_cell_unavailable' || error.code === 'rich_cell_edit_required'
      || error.code === 'rich_copy_recovery_unavailable' || error.code === 'rich_copy_referenced'
      || error.code === 'grid_cut_recovery_expired' || error.code === 'grid_cut_nonportable_object'
      || isCardDependencyRejection(error.code) || isBoardTagsRejection(error.code)
      || isCardMirrorRejection(error.code) || isFrameHierarchyRejection(error.code));
  }

  /** Le serveur joint les mots mis en forme à un texte de tableau, d’après le tableau du moment : renvoyé, le même envoi se reconnaît sans eux. */
  function sameBesidesWords(stored, operation) {
    if (operation.kind !== 'update' || operation.patch?.text === undefined && !operation.joinedBlock || operation.patch.points !== undefined && !operation.joinedPoints && !operation.joinedBlock) return false;
    // Joint à un style de la page, seul le bloc vient du serveur : le reste se compare.
    const bare = ({ patch: { points, ...patch }, ...rest }) => signature({ ...rest, patch: { ...patch, ...(operation.joinedBlock && { points: (points ?? []).filter(point => !isTableExtra(point)) }) } });
    const saved = JSON.parse(stored);
    return saved.kind === 'update' && bare(saved) === bare(JSON.parse(operationSignature(operation)));
  }

  function operationEntry(boardId, userId, operation, scope, payload = operationSignature(operation),
    // Enregistrée par un pod de la 1.0.3, qui ignore la mise en forme jointe des cellules, puis renvoyée ici faute d’accusé : c’est la même.
    previousPayload = operation.cellFormats === undefined ? undefined : operationSignature({ ...operation, cellFormats: undefined })) {
    const previous = statement.operationById.get(boardId, userId, operation.id, scope, operation.id);
    if (previous?.code) throw previousRejection(previous.code);
    if (previous && previous.payload !== payload && previous.payload !== previousPayload && !sameBesidesWords(previous.payload, operation)) {
      throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
    }
    return { payload, previous };
  }

  function requireWriteBoardWithSso(boardId, userId, scope, principal, find) {
    const board = requireWriteBoard(boardId, userId, scope, find);
    requireOrganizationSso(board.organization_id, userId, principal);
    return board;
  }

  function checkFrameLayout(object, expected) {
    if (expected && (object.x !== expected.x || object.y !== expected.y || (object.frameParentId ?? null) !== expected.parentId)) {
      throw frameLayoutChanged();
    }
  }

  function checkDropMember(boardId, row, object, drop, expectedGroup) {
    if (row.created_revision > drop.observedRevision) throw objectReplaced();
    if (object.type === 'frame' || (object.groupId ?? null) !== expectedGroup
      || object.fromId || object.toId || Object.hasOwn(object, 'mindMapParentId')
      || object.w !== drop.w || object.h !== drop.h || (object.rotation ?? 0) !== drop.rotation
      || boardSyncedCopies.isLinked(boardId, object.id, row.created_revision)) throw frameLayoutChanged();
  }

  function checkDropWitnesses(boardId, frames, observedRevision) {
    for (const expected of frames) {
      const frameRow = statement.objectById.get(boardId, expected.id);
      if (!frameRow || frameRow.deleted || frameRow.created_revision > observedRevision) throw frameLayoutChanged();
      const frame = JSON.parse(frameRow.payload);
      if (frame.type !== 'frame' || frame.w !== expected.w || frame.h !== expected.h) throw frameLayoutChanged();
      if (frame.locked && !expected.locked) throw new RequestError(409, 'object_locked', 'Une zone du déplacement est verrouillée.');
      checkFrameLayout(frame, expected);
    }
  }

  function checkFrameObjectDrop(boardId, row, object, drop, previousBoardRevision) {
    if (row.created_revision > drop.observedRevision || drop.observedRevision > previousBoardRevision) throw objectReplaced();
    if (privateWorkshop.isActive(boardId)) throw frameDropPrivateWorkshop();
    checkDropMember(boardId, row, object, drop, null);
    checkDropWitnesses(boardId, drop.frames, drop.observedRevision);
  }

  function checkFrameDropBatch(board, { operations, frames, observedRevision }) {
    const boardId = board.id;
    if (observedRevision > board.revision) throw objectReplaced();
    if (privateWorkshop.isActive(boardId)) throw frameDropPrivateWorkshop();
    checkDropWitnesses(boardId, frames, observedRevision);
    const moves = operations.map(({ objectId, patch, expectedFrameLayout: expected }) => {
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted) throw missingObject();
      const object = JSON.parse(row.payload);
      facilitatorLocks.requireMutable(boardId, objectId);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      checkFrameLayout(object, expected);
      checkDropMember(boardId, row, object, expected.drop, expected.drop.groupId);
      return { object, patch };
    });
    frameHierarchy.validateLeafDrop(boardId, moves);
  }

  function checkDiagramMove(board, { objectId, expectedDiagramMove: { frameId, observedRevision, x, y } }) {
    if (privateWorkshop.isActive(board.id)) throw diagramMovePrivateWorkshop();
    const target = statement.objectById.get(board.id, objectId);
    const container = statement.objectById.get(board.id, frameId);
    if (!target || target.deleted || !container || container.deleted) throw missingObject();
    if (target.created_revision > observedRevision || container.created_revision > observedRevision || observedRevision > board.revision) {
      throw objectReplaced();
    }
    const object = JSON.parse(target.payload);
    const frame = JSON.parse(container.payload);
    if (frame.type !== 'frame' || (object.type !== 'rect' && object.type !== 'ellipse') || object.groupId != null
      || Object.hasOwn(object, 'mindMapParentId')) {
      throw invalid('Choisissez une forme native non groupée dans cette zone.');
    }
    if (object.locked || frame.locked) throw new RequestError(409, 'object_locked', 'La forme ou sa zone est verrouillée.');
    if (boardSyncedCopies.isLinked(board.id, objectId, target.created_revision)
      || boardSyncedCopies.isLinked(board.id, frameId, container.created_revision)) throw syncedCopyReadOnly();
    checkFrameLayout(object, { x, y, parentId: frameId });
  }

  function prototypeTarget(boardId, targetId) {
    const row = statement.objectById.get(boardId, targetId);
    return row && !row.deleted ? JSON.parse(row.payload) : undefined;
  }

  /**
   * Un objet verrouillé ne change de zone que si celle qui le prend naît ou s’agrandit autour de lui, ou si celle qui le tient part ou recule,
   * dans le même lot. Sa place ne change jamais ainsi.
   */
  function followsAreaResize(object, patch, batch, readObject, { created, deleted }) {
    if (Object.keys(patch).length !== 1 || !Object.hasOwn(patch, 'frameParentId')) return false;
    const left = object.frameParentId ? readObject(object.frameParentId) : undefined;
    if (left?.locked) return false;
    const free = area => area?.type === 'frame' && !area.locked && !area.gridArea;
    const box = rotatedShapeBounds(object);
    const target = patch.frameParentId === null ? undefined : created.get(patch.frameParentId) ?? readObject(patch.frameParentId);
    if (created.has(patch.frameParentId) || deleted.has(object.frameParentId) && free(left)) {
      return patch.frameParentId === null || !deleted.has(patch.frameParentId) && free(target) && holds(target, box);
    }
    const resized = id => {
      const change = id && batch.get(id)?.patch;
      const area = change && readObject(id);
      if (area?.type !== 'frame' || area.locked || area.gridArea) return undefined;
      const next = { ...area, ...change };
      return next.w === area.w && next.h === area.h ? undefined : next;
    };
    const [from, to] = [resized(object.frameParentId), resized(patch.frameParentId)];
    // Annulé, un agrandissement rend aussi l’objet que la zone recouvrait déjà sans le tenir.
    return Boolean(to && holds(to, box) || from && !holds(from, left));
  }
  function holds(area, box) {
    return area.x <= box.x && area.y <= box.y && area.x + area.w >= box.x + box.w && area.y + area.h >= box.y + box.h;
  }

  function checkFrameBatch(board, operations, stickyFormat, areaBatch, followers) {
    if (!operations.some(operation => operation.expectedFrameLayout)) return false;
    const boardId = board.id;
    const observedRevision = stickyResizeBatchRevision(operations);
    const batchRevision = stickyFormat?.observedRevision ?? observedRevision;
    if (batchRevision !== undefined && batchRevision > board.revision) throw objectReplaced();
    const fixedBounds = stickyFormat ? boardCanvasBounds.read(boardId).bounds : undefined;
    const formattedNotes = [];
    const updates = operations.filter(operation => operation.kind === 'update');
    const batch = new Map(updates.map(operation => [operation.objectId, operation]));
    if (batch.size !== updates.length) throw invalid('Un déplacement de zone exige des objets distincts.');
    const areas = { created: new Map(operations.flatMap(({ kind, object }) => kind === 'create' ? [[object.id, object]] : [])),
      deleted: new Set(operations.flatMap(({ kind, objectId }) => kind === 'delete' ? [objectId] : [])) };
    for (const operation of updates) {
      const current = statement.objectById.get(boardId, operation.objectId);
      if (!current || current.deleted) throw stickyFormat ? objectReplaced() : missingObject();
      const object = JSON.parse(current.payload);
      if (stickyFormat) {
        formattedNotes.push(object);
        if (current.created_revision > stickyFormat.observedRevision) throw objectReplaced();
        if (boardSyncedCopies.isLinked(boardId, operation.objectId, current.created_revision)) throw syncedCopyReadOnly();
        if (object.type !== 'sticky' || object.opacity === 0 || object.w <= 0 || object.h <= 0 || !centeredOnCanvas(fixedBounds, object)) {
          throw frameLayoutChanged();
        }
        if (stickyFormat.guard === 'stickyFill') {
          const { fill, color } = operation.expectedFrameLayout.stickyFill;
          if ((object.fill ?? null) !== fill || (object.color ?? null) !== color) throw stickyFillChanged();
        } else if (stickyFormat.guard === 'stickyTypography') {
          const { field, value } = operation.expectedFrameLayout.stickyTypography;
          if ((object[field] ?? null) !== value) throw stickyTypographyChanged();
        } else if (stickyFormat.guard === 'stickyTextSize' && (object.fontSize ?? null) !== operation.expectedFrameLayout.stickyTextSize.fontSize) {
          throw stickyTextSizeChanged();
        }
      }
      if (observedRevision !== undefined) {
        if (current.created_revision > observedRevision) throw objectReplaced();
        if (object.type !== 'sticky' || object.groupId != null || (object.rotation ?? 0) !== 0) throw frameLayoutChanged();
        if (boardSyncedCopies.isLinked(boardId, operation.objectId, current.created_revision)) throw syncedCopyReadOnly();
        const { w, h } = operation.expectedFrameLayout.stickyResize;
        if (object.w !== w || object.h !== h) throw frameLayoutChanged();
      }
      checkFrameLayout(object, operation.expectedFrameLayout);
      if (followers && object.locked) {
        // Une zone verrouillée ne bouge qu’avec celle qui la contient : l’écriture refuse tout objet que ce lot n’emporte pas.
        const read = id => {
          const row = statement.objectById.get(boardId, id);
          return row && !row.deleted ? JSON.parse(row.payload) : null;
        };
        // Un verrou d’animation n’existe pas dans une zone : y ranger l’objet le ferait tomber.
        if (operation.patch.frameParentId != null && facilitatorLocks.isHeld(boardId, object.id)) throw heldOutsideAreas();
        if (followsAreaResize(object, operation.patch, batch, read, areas) || followsTable(object, operation.patch, batch, read)) followers.add(object.id);
      } else if (object.type === 'frame') {
        frameHierarchy.validateTranslation(boardId, object, operation.patch, batch, { membersMayLeave: Boolean(areaBatch), followers });
      }
    }
    if (stickyFormat) requireIndependentCopyGroups(boardId, formattedNotes, frameLayoutChanged);
    return true;
  }

  function checkStickyStyleBatch(board, operations, { observedRevision }) {
    if (observedRevision > board.revision) throw objectReplaced();
    for (const operation of operations) {
      const current = statement.objectById.get(board.id, operation.objectId);
      if (!current || current.deleted || current.created_revision > observedRevision
        || statement.objectTypeConvertedSince.get(board.id, operation.objectId, observedRevision)) throw objectReplaced();
      const object = JSON.parse(current.payload);
      const guard = operation.expectedStickyStyle;
      if (boardSyncedCopies.isLinked(board.id, object.id, current.created_revision)) throw syncedCopyReadOnly();
      if (object.type !== 'sticky') throw stickyStyleChanged();
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      if (Object.entries(guard.fields).some(([field, value]) => (object[field] ?? null) !== value)
        || Object.hasOwn(guard, 'legacyColor') && (object.color ?? null) !== guard.legacyColor) throw stickyStyleChanged();
    }
    return true;
  }

  function checkMindMapStyleBatch(board, operations, format) {
    if (format.observedRevision > board.revision) throw objectReplaced();
    const bounds = boardCanvasBounds.read(board.id).bounds;
    const mark = { fontWeight: 'bold', fontStyle: 'italic', textColor: 'color' }[format.field];
    const nodes = operations.map(operation => {
      const current = statement.objectById.get(board.id, operation.objectId);
      if (!current || current.deleted || current.created_revision > format.observedRevision) throw objectReplaced();
      const object = JSON.parse(current.payload);
      const guard = operation.expectedFrameLayout.mindMapStyle;
      if (boardSyncedCopies.isLinked(board.id, object.id, current.created_revision)) throw syncedCopyReadOnly();
      if (object.type !== 'rect' || object.mindMapParentId === undefined || object.mindMapParentId !== guard.mindMapParentId
        || (object.groupId ?? null) !== guard.groupId || object.w !== guard.w || object.h !== guard.h
        || object.opacity === 0 || object.w <= 0 || object.h <= 0 || !centeredOnCanvas(bounds, object)) {
        throw frameLayoutChanged();
      }
      checkFrameLayout(object, operation.expectedFrameLayout);
      if ((object[format.field] ?? null) !== guard.value
        || format.field === 'stroke' && (object.color ?? null) !== guard.legacyColor) throw mindMapStyleChanged();
      if (mark && boardRichText.read(board.id, object.id, current.created_revision)?.label.runs?.some(run => Object.hasOwn(run, mark))) {
        throw mindMapRichStyle();
      }
      return object;
    });
    requireIndependentCopyGroups(board.id, nodes, frameLayoutChanged);
    return true;
  }

  function checkSelectionRichFontBatch(board, { observedRevision, items, marks }, target = 'mindMap') {
    if (observedRevision > board.revision) throw objectReplaced();
    const bounds = boardCanvasBounds.read(board.id).bounds;
    const objects = [];
    const targets = items.map(item => {
      const current = statement.objectById.get(board.id, item.objectId);
      if (!current || current.deleted || current.created_revision > observedRevision
        || statement.objectTypeConvertedSince.get(board.id, item.objectId, observedRevision)) throw objectReplaced();
      const object = JSON.parse(current.payload);
      if (boardSyncedCopies.isLinked(board.id, object.id, current.created_revision)) throw syncedCopyReadOnly();
      const incompatible = target === 'objects' ? object.type !== item.labelType || object.type !== 'text' && !richTextShapeLabelTypes.includes(object.type) && !(marks && object.type === 'sticky')
        || object.mindMapParentId !== undefined || object.prototypeControl != null
        || (object.shape ?? null) !== item.shape || (object.rotation ?? null) !== item.rotation || (object.rotationActive ?? null) !== item.rotationActive
        : target === 'sticky' ? object.type !== 'sticky' : object.type !== 'rect' || object.mindMapParentId !== item.mindMapParentId;
      if (incompatible
        || (object.groupId ?? null) !== item.groupId
        || object.w !== item.w || object.h !== item.h || object.opacity === 0 || object.w <= 0 || object.h <= 0
        || !centeredOnCanvas(bounds, object)) {
        throw frameLayoutChanged();
      }
      checkFrameLayout(object, item);
      facilitatorLocks.requireMutable(board.id, object.id);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      const format = boardRichText.read(board.id, object.id, current.created_revision);
      if ((object.text ?? null) !== item.text || !seesFormat(format, item.before)) throw richTextChanged();
      objects.push(object);
      return { guards: { expectedText: item.text }, generation: current.created_revision, format: keepUnseenHighlights(format, item.before, item.after, item.text),
        kept: signature(format) !== signature(item.before),
        formatChanged: signature(item.before) !== signature(item.after) };
    });
    requireIndependentCopyGroups(board.id, objects, frameLayoutChanged);
    return targets;
  }

  function checkConnectionStyleBatch(board, operations, format) {
    if (format.observedRevision > board.revision) throw objectReplaced();
    for (const operation of operations) {
      const current = statement.objectById.get(board.id, operation.objectId);
      const guard = operation.expectedConnectionStyle;
      if (!current || current.deleted || current.created_revision > format.observedRevision
        || statement.objectTypeConvertedSince.get(board.id, operation.objectId, format.observedRevision)) throw objectReplaced();
      const object = JSON.parse(current.payload);
      if (object.type !== guard.type || object.cardDependency) throw connectionStyleChanged();
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      if (boardSyncedCopies.isLinked(board.id, object.id, current.created_revision)) throw syncedCopyReadOnly();
      if (Object.entries(guard.fields).some(([field, value]) => (object[field] ?? null) !== value)
        || Object.hasOwn(guard, 'legacyColor') && (object.color ?? null) !== guard.legacyColor) throw connectionStyleChanged();
    }
    return true;
  }

  /** Pendant une manche privée, un objet neuf ne porte que des textes déjà lisibles sur ce tableau : la copie d’un objet, ou un retrait annulé. */
  function requireSharedText(boardId, object, previous) {
    const removal = previous?.deleted ? deletedObjects.latestRevision(boardId, object.id) : undefined;
    const saved = removal === undefined ? undefined : deletedObjects.find(boardId, removal);
    const removed = saved && JSON.parse(saved.payload);
    // Un identifiant retiré ne sert pas à montrer une autre forme ou un autre tracé.
    // Une image retirée revient telle qu’elle était ; toute autre serait neuve.
    if ((object.type === 'image' || object.url) && (removed?.type !== object.type || object.url !== removed.url)) throw imagePrivateWorkshop();
    if (object.type === 'table' && removed?.type !== 'table') throw tablePrivateWorkshop();
    // Sans trace du dessin retiré, rien ne dit que c’est le même.
    if (!removed && object.type === 'pen') throw drawnPrivateWorkshop();
    if (removed && bornPrivate(object) && (object.type !== removed.type || JSON.stringify(object.points) !== JSON.stringify(removed.points))) throw textPrivateWorkshop();
    if (writtenByCreation(object, removed).some(([field, value]) => !statement.sharedText.get(boardId, `$.${field}`, value))
      || addedSketch(object, removed)) throw textPrivateWorkshop();
  }

  /** Remonte une carte mentale ; la branche se lit d’un coup. `known` sert à tout un lot qui ne fait que créer : aucun parent n’y change. */
  function mindMapParents(boardId, known = new Map()) {
    return id => {
      if (!known.has(id)) for (const row of statement.mindMapLineage.all({ boardId, id })) known.set(row.id, row.parentId);
      return known.get(id) ?? null;
    };
  }

  /** Une règle ajoutée ici vaut aussi pour les écritures par ensembles : server/scene-placement-sets.mjs et server/group-batch.mjs. */
  function writeSceneOperation(boardId, userId, operation, revision, time, {
    requireUnlocked = false, colorFill = false, followsArea = false, validatedFrameBatch = false, validatedFrameDrop = false,
    validatedConnectionStyle = false,
    validatedStickyStyle = false,
    verifiedRecovery = false, savedReturn = false, restoredFrameParents, previousBoardRevision = revision - 1,
    richTextEdit = false, richCellEdit = false, noteFormatChanged, captureForRecovery = true, visitorStyleField = null, visitorRichTextReset = false, objectTypeConversion = false,
    verifiedTableCopyRemoval = false, areaMembers, revealed = false, visitorEdit = false, settledGrids, coverGuard, restoresCells = verifiedRecovery,
    stickyContentReset = false, recoveryRoom, returnRoom, cutUntil, returnsCut = false, mindMapLinks, newTexts, leftTexts,
  } = {}) {
    const writesPrototypeBranch = operation.kind === 'create' ? operation.object.prototypeBranch != null
      : operation.kind === 'update' && Object.hasOwn(operation.patch, 'prototypeBranch');
    if (writesPrototypeBranch && privateWorkshop.isActive(boardId)) throw prototypeBranchPrivateWorkshop();
    // `revealed` : l’identifiant vient d’être tiré au sort, rien ne le connaît encore.
    if (!revealed) facilitatorLocks.requireMutable(boardId, operation.kind === 'create' ? operation.object.id : operation.objectId);
    let fieldChange;
    let notificationRecipients;
    let returned;
    if (operation.kind === 'create') {
      const { object } = operation;
      if (object.mindMapBranchStyle && !mindMapBranchStyles) throw invalid('Les styles de liaison de carte mentale ne sont pas activés.');
      const previous = revealed ? undefined : statement.objectById.get(boardId, object.id);
      if (previous && !previous.deleted) {
        throw new RequestError(409, 'object_exists', 'Cet identifiant d’objet est déjà utilisé.');
      }
      if (previous && !savedReturn) facilitatorLocks.requireExactReturn(boardId, object, previous.created_revision);
      // Retiré avec des cellules mises en forme, un tableau attend un retour complet : une création ordinaire ne prend pas sa place.
      if (previous && !restoresCells && tableSidecars.hasCells(boardId, object.id, previous.created_revision)) throw objectReplaced();
      // Une page ancienne, ou une création restée en file, montrerait à tous un post-it que son auteur croit privé.
      if (object.type === 'sticky' && !previous && !revealed && hidesWriting(boardId)) throw stickyPrivateWorkshop();
      if (!previous && !revealed && bornPrivate(object) && !writingVisibility.open(boardId)) throw textPrivateWorkshop();
      if (!previous && (object.type === 'image' || object.url) && !revealed && !writingVisibility.open(boardId)) throw imagePrivateWorkshop();
      if (!revealed && !verifiedRecovery && !writingVisibility.open(boardId)) requireSharedText(boardId, object, previous);
      if (!verifiedRecovery && object.prototypeBranch) requirePrototypeBranchVersion(operation, object.prototypeBranch);
      if (object.type === 'video' && object.attachmentId && !boardAttachments.isActive(boardId, object.attachmentId)) {
        const deletionRevision = previous?.deleted ? deletedObjects.latestRevision(boardId, object.id) : undefined;
        const saved = deletionRevision === undefined ? undefined : deletedObjects.find(boardId, deletionRevision);
        const deleted = saved ? JSON.parse(saved.payload) : undefined;
        if (deleted?.type !== 'video' || deleted.attachmentId !== object.attachmentId) throw videoAttachmentUnavailable();
      }
      if (object.frameParentId) {
        if (previous?.deleted && !restoredFrameParents?.has(object.frameParentId)) {
          const parent = statement.objectById.get(boardId, object.frameParentId);
          const deletionRevision = deletedObjects.latestRevision(boardId, object.id);
          // Une zone recréée après coup, ou une suppression sortie du journal : elle ne reprend que l’objet qu’elle entoure.
          const sameArea = parent && deletionRevision !== undefined && parent.created_revision < deletionRevision;
          if (!sameArea && !settledGrids?.has(object.frameParentId) && !areaTakesBack(boardId, object.frameParentId, object)) {
            throw frameHierarchyRejection('frame_parent_unavailable');
          }
        }
        frameHierarchy.assign(boardId, lifts(boardId, object.id) ? { ...object, locked: false } : object, object.frameParentId, areaMembers);
      }
      if (object.prototypeTargetId !== undefined && !canBePrototypeHotspot(object)) throw invalid('Cet objet ne peut pas servir d’interaction de prototype.');
      if (object.prototypeTargetId) validatePrototypeTarget(object, prototypeTarget(boardId, object.prototypeTargetId));
      if (object.prototypeBranch && !prototypeBranchAvailable(object.prototypeBranch, id => prototypeTarget(boardId, id))) {
        throw prototypeBranchUnavailable();
      }
      if (object.cardDependency === true) cardDependencies.create(boardId, object, previous);
      if (object.cardMirrorOf !== undefined) cardMirrors.create(boardId, object, previous);
      const assignment = object.cardAssigneeId;
      if (assignment !== undefined) cardAssignees.validate(boardId, assignment);
      validateMindMapCreation(object, (parentId) => {
        const parent = statement.objectById.get(boardId, parentId);
        return parent && !parent.deleted ? JSON.parse(parent.payload) : undefined;
      }, { parentOf: mindMapParents(boardId, mindMapLinks), restored: returnsToParent(boardId, object, previous) });
      const stored = assignment === undefined ? object : stripCardAssignee(object);
      coverGuard?.watch(null, stored);
      if (previous) {
        const recoverable = stored.type === 'table' || (stored.type === 'card' && stored.cardMirrorOf === undefined);
        const deletedRevision = recoverable && !verifiedRecovery ? deletedObjects.latestRevision(boardId, object.id) : undefined;
        const recovered = deletedRevision === undefined ? undefined : deletedObjects.find(boardId, deletedRevision);
        const exactRecovery = verifiedRecovery || (recovered && objectSignature(stored) === objectSignature(JSON.parse(recovered.payload)));
        if (stored.type === 'card' && stored.cardMirrorOf === undefined && exactRecovery) {
          cardMirrors.recordRecovery(boardId, object, previous, revision);
        }
        if (statement.anonymousRevision.get(boardId, previous.created_revision)) statement.keepAnonymous.run(boardId, object.id);
        const rejoin = wholeReturns.recognize(boardId, stored, previous.created_revision, verifiedRecovery, returnRoom, returnsCut);
        statement.restoreObject.run(JSON.stringify(stored), revision, boardId, object.id);
        presentationOutline.restoreCover(boardId, userId, object.id, previous.created_revision, revision);
        returned = rejoin?.(userId, revision);
        objectThreads.rejoin(boardId, object.id);
        // Les colonnes tiennent à la création retirée et à l’empreinte de son texte : elles reviennent même sans la sauvegarde de l’objet.
        if (stored.type === 'table') {
          const prior = tableFields.read(boardId, object.id, previous.created_revision, stored.text);
          if (prior.fields) fieldChange = tableFields.write(boardId, object.id, revision, stored.text, prior.fields, prior.rowLayout);
        }
        deletedObjects.clearObject(boardId, object.id);
        facilitatorLocks.restore(boardId, object.id, previous.created_revision, savedReturn);
      } else {
        statement.insertObject.run(boardId, object.id, JSON.stringify(stored), revision);
      }
      boardRichText.settled(boardId, stored, revision);
      plannerWrites.watch(boardId, object.id, undefined, stored);
      if (assignment != null) cardAssignees.set(boardId, object.id, assignment);
      if (stored.text || stored.tags?.length || stored.cardDescription || stored.imageAlt || stored.mindMapBranchLabel) {
        if (newTexts && !previous) newTexts.push(stored); // Rangés ensemble à la fin du geste.
        else librarySearch.setObject(boardId, stored);
      }
    } else {
      const current = statement.objectById.get(boardId, operation.objectId);
      if (operation.kind === 'delete' && operation.expectedCreatedRevision !== undefined
        && (!current || current.deleted || current.created_revision !== operation.expectedCreatedRevision)) throw objectReplaced();
      const observedDocument = operation.expectedDocumentRevision;
      if (observedDocument !== undefined
        && (!current || current.deleted || current.created_revision > observedDocument || observedDocument >= revision)) throw objectReplaced();
      const observedPrototype = operation.expectedPrototypeRevision;
      if (observedPrototype !== undefined && (!current || current.deleted
        || current.created_revision > observedPrototype || observedPrototype > previousBoardRevision)) throw objectReplaced();
      const appearance = operation.expectedFrameLayout?.stickyAppearance;
      if (appearance && (!current || current.deleted || current.created_revision > appearance.observedRevision
        || appearance.observedRevision > previousBoardRevision)) throw objectReplaced();
      const stickyFill = operation.expectedFrameLayout?.stickyFill;
      const stickyTextSize = operation.expectedFrameLayout?.stickyTextSize;
      const stickyTypography = operation.expectedFrameLayout?.stickyTypography;
      const stickyTags = operation.expectedFrameLayout?.stickyTags;
      const mindMapStyle = operation.expectedFrameLayout?.mindMapStyle;
      const connectionStyleGuard = operation.expectedConnectionStyle;
      const stickyStyleGuard = operation.expectedStickyStyle;
      if (stickyStyleGuard && !validatedStickyStyle) throw invalid('Appliquez le format par le lot de post-it.');
      if ((stickyFill || stickyTextSize || stickyTypography || stickyTags) && !validatedFrameBatch) throw invalid('Appliquez le format par le lot de post-it.');
      if (mindMapStyle && !validatedFrameBatch) throw invalid('Appliquez le format par le lot de nœuds.');
      if (connectionStyleGuard && !validatedConnectionStyle) throw invalid('Appliquez le format par le lot de connexions.');
      const sketch = operation.expectedFrameLayout?.stickySketch;
      if (sketch && (!current || current.deleted || current.created_revision > sketch.observedRevision
        || sketch.observedRevision > previousBoardRevision)) throw objectReplaced();
      const zoneAppearance = operation.expectedFrameLayout?.frameAppearance;
      if (zoneAppearance && (!current || current.deleted || current.created_revision > zoneAppearance.observedRevision
        || zoneAppearance.observedRevision > previousBoardRevision)) throw objectReplaced();
      if (!current || current.deleted) throw missingObject();
      const object = JSON.parse(current.payload);
      if (operation.kind === 'update' && operation.patch.locked === true) facilitatorLocks.forget(boardId, object.id);
      // Une page qui ignore encore la manche, ou un envoi resté en file, montrerait à tous ce que son auteur croit privé.
      if (operation.kind === 'update' && writtenByUpdate(object, operation.patch) && !writingVisibility.open(boardId)) throw textPrivateWorkshop();
      // Quelle que soit la commande qui le porte.
      if (operation.kind === 'update' && operation.patch.stickySketch?.length && !writingVisibility.open(boardId)
        && signature(object.stickySketch ?? null) !== signature(operation.patch.stickySketch)) throw stickySketchWorkshop();
      if (operation.kind === 'update' && picturedByUpdate(object, operation.patch) && !writingVisibility.open(boardId)) {
        throw operation.patch.url ? imagePrivateWorkshop() : drawnPrivateWorkshop();
      }
      const branchStyle = operation.expectedFrameLayout?.mindMapBranchStyle;
      if (operation.kind === 'update' && Object.hasOwn(operation.patch, 'mindMapBranchStyle') && !branchStyle) {
        throw invalid('Indiquez le style observé avant de modifier la liaison de carte mentale.');
      }
      if (branchStyle) {
        if (!mindMapBranchStyles) throw invalid('Les styles de liaison de carte mentale ne sont pas activés.');
        const { observedRevision, mindMapParentId, style } = branchStyle;
        const parentRow = statement.objectById.get(boardId, mindMapParentId);
        if (current.created_revision > observedRevision || observedRevision > previousBoardRevision || !parentRow || parentRow.deleted
          || parentRow.created_revision > observedRevision) throw objectReplaced();
        const parent = JSON.parse(parentRow.payload);
        if (object.type !== 'rect' || object.mindMapParentId !== mindMapParentId || parent.type !== 'rect' || parent.mindMapParentId === undefined
          || !sameMindMapBranchStyle(object.mindMapBranchStyle, style)) throw frameLayoutChanged();
        if (object.locked || parent.locked) throw new RequestError(409, 'object_locked', 'Un nœud de la liaison est verrouillé.');
        facilitatorLocks.requireMutable(boardId, object.id);
        facilitatorLocks.requireMutable(boardId, parent.id);
        if (boardSyncedCopies.isLinked(boardId, object.id, current.created_revision)
          || boardSyncedCopies.isLinked(boardId, parent.id, parentRow.created_revision)) throw syncedCopyReadOnly();
        if (privateWorkshop.isActive(boardId)) throw frameDropPrivateWorkshop();
      }
      const mindMapLink = operation.kind === 'update' && operation.expectedMindMapLink;
      if (operation.kind === 'update' && !mindMapLink && changesMindMapLink(operation.patch)) throw invalid('Utilisez la commande de liaison de carte mentale.');
      if (mindMapLink) requireMindMapLink(operation, {
        object, createdRevision: current.created_revision, boardRevision: previousBoardRevision,
        read: id => {
          const row = statement.objectById.get(boardId, id);
          return row && !row.deleted ? { object: JSON.parse(row.payload), createdRevision: row.created_revision } : undefined;
        },
        parentOf: mindMapParents(boardId),
        requireMutable: id => facilitatorLocks.requireMutable(boardId, id),
        isLinked: (id, revision) => boardSyncedCopies.isLinked(boardId, id, revision),
        // Hors de la manche, seule une étiquette écrite pendant elle dirait quelque chose de neuf.
        privateRound: privateWorkshop.isActive(boardId) || Boolean(operation.patch.mindMapBranchLabel?.text) && operation.patch.mindMapBranchLabel.text !== object.mindMapBranchLabel?.text && hidesWriting(boardId),
        refuse: { replaced: objectReplaced, changed: frameLayoutChanged, privateRound: textPrivateWorkshop, linkedCopy: syncedCopyReadOnly },
      });
      const textResize = operation.expectedFrameLayout?.textResize;
      if (textResize) {
        if (current.created_revision > textResize.observedRevision || textResize.observedRevision > previousBoardRevision) throw objectReplaced();
        if (object.type !== 'text' || !isShapeRotationTarget(object) || boardSyncedCopies.isLinked(boardId, object.id, current.created_revision)) {
          throw invalid('Le redimensionnement doit viser un texte autonome.');
        }
        if (object.w !== textResize.w || object.h !== textResize.h || (object.fontSize ?? null) !== textResize.fontSize
          || (object.rotation ?? 0) !== textResize.rotation || (object.rotationActive === true) !== textResize.active) throw frameLayoutChanged();
      }
      const shapeRotation = operation.expectedFrameLayout?.shapeRotation;
      if (shapeRotation) {
        if (current.created_revision > shapeRotation.observedRevision || shapeRotation.observedRevision > previousBoardRevision) throw objectReplaced();
        if (object.w !== shapeRotation.w || object.h !== shapeRotation.h || object.type !== shapeRotation.type || (object.shape ?? null) !== shapeRotation.shape
          || (object.rotation ?? 0) !== shapeRotation.rotation || (object.rotationActive === true) !== shapeRotation.active) throw frameLayoutChanged();
        if (!isShapeRotationTarget(object) || object.turned || managedByGrid(boardId, object) || privateWorkshop.isActive(boardId)
          || (operation.patch.rotationActive && boardCanvasBounds.read(boardId).bounds)
          || boardSyncedCopies.isLinked(boardId, object.id, current.created_revision)
          || (operation.patch.rotationActive && boardSyncedCopies.isActiveOrigin(boardId, object.id, current.created_revision))) {
          throw invalid('La rotation est réservée aux objets compatibles sur un canevas libre.');
        }
      } else if (operation.kind === 'update' && Object.hasOwn(operation.patch, 'turned')) {
        // Entrer dans un groupe change l’écriture d’un angle sans tourner l’objet.
        const turns = operation.patch.turned && operation.patch.rotation !== shapeRotationDegrees(object);
        if (managedByGrid(boardId, object) || privateWorkshop.isActive(boardId)
          || turns && boardCanvasBounds.read(boardId).bounds
          || boardSyncedCopies.isLinked(boardId, object.id, current.created_revision)
          || operation.patch.turned && !isValidTurn({ ...object, ...operation.patch, rotationActive: undefined })
          || turns && boardSyncedCopies.isActiveOrigin(boardId, object.id, current.created_revision)) {
          throw invalid('La rotation est réservée aux objets compatibles sur un canevas libre.');
        }
      } else if (operation.kind === 'update' && object.turned === true && (Object.hasOwn(operation.patch, 'rotation')
        || !isValidTurn({ ...object, ...operation.patch }))) {
        throw invalid('Remettez l’objet à zéro degré avant de changer sa nature.');
      } else if (object.rotationActive === true && operation.kind === 'update') {
        const next = { ...object, ...operation.patch };
        if (!isShapeRotationTarget(next) || next.rotation !== object.rotation
          || next.shape !== object.shape && !(object.type === 'sticky' && appearance)) {
          throw invalid('Remettez l’objet à zéro degré avant de modifier sa silhouette ou son rattachement.');
        }
      }
      if (operation.kind === 'update' && object.type === 'frame' && !zoneAppearance && !visitorEdit
        && (Object.hasOwn(operation.patch, 'frameTitleHidden') || Object.hasOwn(operation.patch, 'linePattern'))) {
        throw invalid('Indiquez les réglages actuels de la zone.');
      }
      if (appearance) {
        if (object.type !== 'sticky') throw invalid('L’apparence doit viser un post-it.');
        if (privateWorkshop.isActive(boardId)) throw stickyAppearanceWorkshop();
        if (object.w !== appearance.w || object.h !== appearance.h || (object.shape ?? 'rounded-rectangle') !== appearance.shape
          || (object.strokeWidth ?? 1) !== appearance.strokeWidth) throw frameLayoutChanged();
      }
      if (sketch) {
        if (object.type !== 'sticky') throw invalid('Le croquis doit viser un post-it.');
        if (privateWorkshop.isActive(boardId)) throw stickySketchWorkshop();
        if (signature(object.stickySketch ?? null) !== signature(sketch.strokes)) throw stickySketchChanged();
      }
      if (zoneAppearance) {
        if (object.type !== 'frame') throw invalid('L’apparence doit viser une zone.');
        if (privateWorkshop.isActive(boardId)) throw frameDropPrivateWorkshop();
        if (boardSyncedCopies.isLinked(boardId, object.id, current.created_revision)) throw syncedCopyReadOnly();
        const style = frameAppearance(object);
        if (Object.entries(zoneAppearance.style).some(([field, value]) => style[field] !== value)) throw frameLayoutChanged();
      }
      if (observedDocument !== undefined && object.type !== 'document') throw invalid('La fusion doit viser un document.');
      if (operation.kind === 'update' && object.type === 'rect' && Object.keys(operation.patch).some(key => !syncedCopyLayoutFields.has(key))
        && boardSyncedCopies.isLinked(boardId, object.id, current.created_revision)) throw syncedCopyReadOnly();
      if (object.type === 'frame' && (operation.kind === 'delete' || frameGeometryFields.some(key => Object.hasOwn(operation.patch, key)))
        && frameStages.hasPreparedFrame(boardId, object.id)) throw frameStageProtected();
      if (operation.kind === 'update') checkTableExtras(operation, object);
      if (operation.kind === 'delete') {
        // Son texte vient d’entrer ailleurs : celui que quelqu’un corrige au même moment ne disparaît pas avec lui.
        if (operation.expectedText !== undefined && (object.text ?? null) !== operation.expectedText) throw textChanged();
        const curtain = coverGuard === undefined ? presentationOutline.coverGuard(boardId, userId) : coverGuard;
        curtain?.watch(object);
        if (object.type === 'table' && !verifiedTableCopyRemoval
          && boardRichCells.read(boardId, object.id, current.created_revision)) throw richCellEditRequired();
        if (requireUnlocked && operation.expectedCreatedRevision !== undefined && object.locked) {
          throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
        }
        if (object.type === 'frame') {
          frameHierarchy.assertCanDelete(boardId, object);
          areaMembers?.clear();
        }
        cardDependencies.remove(boardId, object);
        if (object.type === 'card') {
          cardMirrors.remove(boardId, object);
          const recipients = notifications.discardCardAssignments(boardId, object.id);
          if (recipients.length) notificationRecipients = recipients;
        }
        if (object.type === 'pen' && object.groupId) {
          const heir = presentationOutline.handOver(boardId, object, current.created_revision);
          // Le lot avait déjà lu qui portait quelque chose.
          if (heir !== undefined) recoveryRoom?.ids?.add(heir);
        }
        voting.concealBeforeRemoval(boardId, object.id);
        const format = boardRichText.read(boardId, object.id, current.created_revision);
        if (object.type === 'document' && userId !== null) {
          const count = documentSuggestions.pendingCount(boardId, object.id);
          if (count) returned = { clearedSuggestions: count };
        }
        let keep;
        if (captureForRecovery) {
          const kept = deletedObjects.capture(boardId, operation.objectId, revision, current.stored ?? current.payload, format ? Buffer.byteLength(JSON.stringify(format)) : 0, recoveryRoom);
          if (kept) keep = wholeReturns.leave(boardId, object, current.created_revision, revision, recoveryRoom);
        } else if (cutUntil !== undefined) keep = wholeReturns.leave(boardId, object, current.created_revision, revision, recoveryRoom, cutUntil);
        if (format) {
          boardRichText.withPermit(boardId, object.id, () => {
            if (captureForRecovery) boardRichText.captureDeleted(boardId, object.id, current.created_revision, revision);
            statement.deleteObject.run(boardId, operation.objectId);
          });
        } else statement.deleteObject.run(boardId, operation.objectId);
        keep?.();
        plannerWrites.watch(boardId, object.id, object, undefined);
        objectThreads.leave(boardId, object);
        if (leftTexts) leftTexts.push(operation.objectId); // Retirés ensemble à la fin du geste.
        else librarySearch.removeObject(boardId, operation.objectId);
      } else {
        if (visitorStyleField !== null) {
          const noteStyle = object.type === 'sticky' && (visitorStyleField === 'color' || visitorStyleField === 'fill'
            || isVisitorNoteTextStyleField(visitorStyleField) || (['tags', 'stroke', 'strokeWidth', 'shape'].includes(visitorStyleField) && isVisitorStickyTagTarget(object)));
          const freeTextStyle = object.type === 'text' && isVisitorNoteTextStyleField(visitorStyleField);
          const shapeStyle = isVisitorShapeColorField(visitorStyleField) && isVisitorBasicShape(object);
          const connectorStyle = isVisitorConnectorStyleField(visitorStyleField) && isVisitorStyledConnector(object);
          if ((!noteStyle && !freeTextStyle && !shapeStyle && !connectorStyle)
            || (visitorStyleField === 'shape' ? !isVisitorStickyShapeValue(operation.patch)
              : Object.keys(operation.patch).length !== 1 || !Object.hasOwn(operation.patch, visitorStyleField))) {
            throw new TypeError('Invalid internal visitor style edit');
          }
        }
        const resetsFontSize = operation.patch.fontSize === null;
        const restoresShapeSize = objectTypeConversion && object.type === 'text' && (operation.patch.type === 'sticky' || isConversionShapeType(operation.patch.type));
        const restoresVisitorTextSize = object.type === 'text' && visitorStyleField === 'fontSize';
        if (resetsFontSize && !['sticky', 'rect', 'ellipse'].includes(object.type) && !restoresShapeSize && !textResize && !restoresVisitorTextSize && !mindMapStyle && !connectionStyleGuard && !visitorEdit) throw invalid('La taille de texte automatique est réservée aux post-it et aux formes.');
        const changesNoteFontSize = object.type === 'sticky' && operation.patch.fontSize !== undefined;
        const updatesTableFields = Object.hasOwn(operation.patch, 'tableFields');
        if (updatesTableFields && (object.type !== 'table' || operation.expectedText === undefined || !operation.expectedTableFields ||
          !Object.hasOwn(operation.patch, 'text') || !Object.keys(operation.patch).every(isTableContentField))) {
          throw invalid('La modification des champs doit viser les cellules d’une grille.');
        }
        if (object.type === 'video' && Object.hasOwn(operation.patch, 'url')) throw invalid('Une vidéo utilise une pièce jointe du tableau.');
        if (object.cardDependency === true) cardDependencies.update(object, operation.patch);
        if (object.cardMirrorOf !== undefined || Object.hasOwn(operation.patch, 'cardMirrorOf')) cardMirrors.update(object, operation.patch);
        const cardPatch = hasCardFields(operation.patch);
        if (cardPatch && object.type !== 'card') throw invalid('Ces propriétés sont réservées aux cartes.');
        const tagPatch = Object.hasOwn(operation.patch, 'tags');
        const restoresTags = objectTypeConversion && operation.patch.type === 'sticky';
        if (tagPatch && object.type !== 'sticky' && !restoresTags) throw invalid('Les étiquettes sont réservées aux post-it.');
        const imageAltPatch = Object.hasOwn(operation.patch, 'imageAlt');
        if (imageAltPatch && object.type !== 'image') throw invalid('Le texte alternatif est réservé aux images.');
        const lineStylePatch = validateLineStyleTarget(objectTypeConversion && isConversionShapeType(operation.patch.type) ? operation.patch.type : object.type, operation.patch);
        if (requireUnlocked && !visitorEdit && visitorStyleField === null && !stickyFill && !stickyTextSize && !stickyTypography && !appearance && !connectionStyleGuard && !stickyStyleGuard) {
          if (!colorFill) validateGroupedFormattingTarget(object, operation.patch);
          else if (!isColorBatchTarget(object)) throw invalid('Les couleurs groupées visent des textes, des formes, des zones et des post-it.');
        }
        const comparesText = operation.expectedText !== undefined;
        const textPatch = Object.hasOwn(operation.patch, 'text');
        if (!richTextEdit && textPatch && operation.patch.text !== object.text
          && boardRichText.read(boardId, object.id, current.created_revision)) throw richTextEditRequired();
        const editsPrototypeControl = object.prototypeControl !== undefined && (textPatch || Object.hasOwn(operation.patch, 'shape'));
        if (textPatch) validateLargeText(object.type, operation.patch.text);
        const documentTextPatch = object.type === 'document' && textPatch;
        const chartTextPatch = object.type === 'chart' && textPatch;
        const tableTextPatch = object.type === 'table' && textPatch;
        const assignsFrame = Object.hasOwn(operation.patch, 'frameParentId');
        const linksPrototype = Object.hasOwn(operation.patch, 'prototypeTargetId');
        const changesPrototypeBranch = Object.hasOwn(operation.patch, 'prototypeBranch');
        if (object.type === 'code' && textPatch && !comparesText) {
          throw invalid('Indiquez le texte actuel pour modifier un bloc de code.');
        }
        if (documentTextPatch && !comparesText) throw invalid('Indiquez la version actuelle du document pour le modifier.');
        if (chartTextPatch && !comparesText) throw invalid('Indiquez les données actuelles du graphique pour le modifier.');
        if (tableTextPatch && !comparesText) throw invalid('Indiquez les cellules actuelles du tableau pour les modifier.');
        if (object.locked && !followsArea && (requireUnlocked || Object.hasOwn(operation.patch, 'turned') || cardPatch || tagPatch || imageAltPatch || lineStylePatch || comparesText || operation.expectedFrameLayout
          || assignsFrame || linksPrototype || editsPrototypeControl || changesNoteFontSize || Object.hasOwn(operation.patch, 'linkUrl'))) {
          throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
        }
        if (operation.expectedFrameLayout?.stickyResize && !validatedFrameBatch) {
          throw invalid('Le redimensionnement de plusieurs post-it doit être envoyé dans un lot.');
        }
        checkFrameLayout(object, operation.expectedFrameLayout);
        if (operation.expectedFrameLayout?.drop && !validatedFrameDrop) {
          checkFrameObjectDrop(boardId, current, object, operation.expectedFrameLayout.drop, previousBoardRevision);
        }
        if (linksPrototype) {
          if (!canBePrototypeHotspot(object)) throw invalid('Cet objet ne peut pas servir d’interaction de prototype.');
          if (operation.expectedPrototypeTargetId === undefined) throw invalid('Indiquez l’écran courant avant de modifier cette interaction.');
          if ((object.prototypeTargetId ?? null) !== operation.expectedPrototypeTargetId) throw prototypeTargetChanged();
          requirePrototypeBranchVersion(operation, object.prototypeBranch, operation.patch.prototypeBranch);
          if (changesPrototypeBranch) {
            if (signature(object.prototypeBranch ?? null) !== signature(operation.expectedPrototypeBranch)) throw prototypeBranchChanged();
            validatePrototypeBranchMode({ ...object, ...operation.patch });
            if (operation.patch.prototypeBranch && !prototypeBranchAvailable(operation.patch.prototypeBranch, id => prototypeTarget(boardId, id))) {
              throw prototypeBranchUnavailable();
            }
          } else if (object.prototypeBranch != null) throw prototypeBranchChanged();
          if (operation.patch.prototypeTargetId) validatePrototypeTarget(object, prototypeTarget(boardId, operation.patch.prototypeTargetId));
        }
        if (assignsFrame && (object.frameParentId ?? null) !== operation.patch.frameParentId) {
          if (!operation.expectedFrameLayout) throw invalid('Indiquez la zone et la position actuelles avant de modifier le rattachement.');
          // Mixed-parent drops have already checked the final capacity of every affected root.
          if (!validatedFrameDrop) frameHierarchy.assign(boardId, object, operation.patch.frameParentId, areaMembers, followsArea);
        }
        if (object.type === 'frame' && !validatedFrameBatch && (Object.hasOwn(operation.patch, 'x') || Object.hasOwn(operation.patch, 'y'))) {
          frameHierarchy.validateTranslation(boardId, object, operation.patch);
        }
        if (comparesText && (object.text ?? null) !== operation.expectedText) throw textChanged();
        if (tableTextPatch) {
          const state = tableFields.read(boardId, object.id, current.created_revision, object.text);
          if (updatesTableFields) {
            const guard = operation.expectedTableFields;
            if (!sameTableFieldState(state, guard)) throw tableFieldsChanged();
            if (state.rowLayout && !Object.hasOwn(operation.patch, 'tableRowLayout')) {
              throw invalid('Indiquez les identifiants des lignes parmi les champs de la grille.');
            }
          } else if (state.fields !== null) {
            throw invalid('Ouvrez la grille avec ses champs actuels pour modifier ses cellules.');
          }
          try {
            if (updatesTableFields && operation.patch.tableFields !== null) {
              validateTableFieldCells(operation.patch.text, operation.patch.tableFields);
            } else if (operation.patch.text !== object.text) {
              validateTableEditText(operation.patch.text);
            }
          } catch (cause) {
            throw invalid(cause.spoken ?? cause.message);
          }
        }
        if (imageAltPatch) {
          if (operation.expectedImageAlt === undefined) throw invalid('Indiquez le texte alternatif actuel et sa nouvelle valeur.');
          if ((object.imageAlt ?? null) !== operation.expectedImageAlt) throw imageAltChanged();
        }
        if (documentTextPatch) validateDocumentText(operation.patch.text);
        if (chartTextPatch) validateChartText(operation.patch.text);
        if (operation.expectedTags !== undefined) {
          const tags = object.tags ?? [];
          if (operation.expectedTags.length !== tags.length || operation.expectedTags.some((label, index) => label !== tags[index])) throw tagsChanged();
        }
        const expectedDates = operation.expectedCardDates;
        if (expectedDates && (expectedDates.cardStartDate !== (object.cardStartDate ?? null)
          || expectedDates.cardDueDate !== (object.cardDueDate ?? null))) throw cardDatesChanged();
        if (operation.expectedCardDetails && Object.entries(operation.expectedCardDetails)
          .some(([field, expected]) => (object[field] ?? null) !== expected)) throw cardDetailsChanged();
        const assignment = operation.patch.cardAssigneeId;
        if (assignment !== undefined) cardAssignees.validate(boardId, assignment);
        const storedPatch = updatesTableFields ? tableObjectPatch(operation.patch)
          : assignment === undefined ? operation.patch : stripCardAssignee(operation.patch);
        if (assignment === undefined || Object.keys(storedPatch).length) {
          const next = { ...object, ...storedPatch };
          omitDefaultFrameAppearance(next);
          if (next.rotationActive === false || Object.hasOwn(operation.patch, 'turned')) delete next.rotationActive;
          if (next.turned === false) delete next.turned;
          omitEmptyLooks(next);
          if (resetsFontSize) delete next.fontSize;
          if (next.fromId === null) delete next.fromId;
          if (next.toId === null) delete next.toId;
          if (next.gridArea === null) delete next.gridArea;
          if (next.labelPosition === null) delete next.labelPosition;
          if (mindMapLink) settleMindMapLink(next);
          if (sketch && storedPatch.stickySketch === null) delete next.stickySketch;
          if (stickyFill && storedPatch.fill === null) delete next.fill;
          if (stickyTypography && storedPatch[stickyTypography.field] === null) delete next[stickyTypography.field];
          if (stickyContentReset) for (const field of [...stickyLookStyles, 'stickySketch']) if (storedPatch[field] === null) delete next[field];
          if (stickyStyleGuard) for (const [field, value] of Object.entries(storedPatch)) if (value === null) delete next[field];
          if (mindMapStyle && storedPatch[mindMapStyle.field] === null) delete next[mindMapStyle.field];
          if (branchStyle && storedPatch.mindMapBranchStyle === null) delete next.mindMapBranchStyle;
          if (connectionStyleGuard) for (const [field, value] of Object.entries(storedPatch)) if (value === null) delete next[field];
          if (visitorStyleField !== null && storedPatch[visitorStyleField] === null) delete next[visitorStyleField];
          if (visitorRichTextReset) delete next.text;
          if (visitorEdit) for (const [field, value] of Object.entries(storedPatch)) if (value === null && field !== 'frameParentId') delete next[field];
          if (objectTypeConversion) {
            if (storedPatch.color === null) delete next.color;
            if (storedPatch.fill === null) delete next.fill;
            if (storedPatch.stroke === null) delete next.stroke;
            if (storedPatch.strokeWidth === null) delete next.strokeWidth;
            if (storedPatch.textColor === null) delete next.textColor;
            if (storedPatch.textAlign === null) delete next.textAlign;
            if (storedPatch.shape === null) delete next.shape;
            if (next.type !== 'sticky' && storedPatch.tags?.length === 0) delete next.tags;
          }
          if (hasCardDates(storedPatch)) validateCardDateRange(next);
          if (editsPrototypeControl || linksPrototype) validatePrototypeControl(next);
          if (changesPrototypeBranch && next.prototypeBranch === null) delete next.prototypeBranch;
          const curtain = coverGuard === undefined ? presentationOutline.coverGuard(boardId, userId, storedPatch) : coverGuard;
          curtain?.watch(object, next, noteFormatChanged === true);
          if (current.stored) next.locked = true;
          statement.updateObject.run(JSON.stringify(next), boardId, operation.objectId);
          boardRichText.settled(boardId, next, current.created_revision);
          plannerWrites.watch(boardId, object.id, object, next);
          objectThreads.displace(boardId, object, next);
          if (coverGuard === undefined) curtain?.check();
          if (objectTypeConversion || (object.type === 'sticky' && (noteFormatChanged !== undefined || isNoteEditorPatch(storedPatch)))) {
            noteLastEditor.remember(boardId, object.id, current.created_revision, revision, noteEditorChanged(object, next, noteFormatChanged));
          } else if (['text', 'rect', 'ellipse'].includes(object.type) && (noteFormatChanged !== undefined || isNativeEditorPatch(storedPatch))) {
            noteLastEditor.rememberNative(boardId, object.id, current.created_revision, revision, nativeEditorChanged(object, next, noteFormatChanged));
          } else if (isOtherEditorType(object.type) && (noteFormatChanged !== undefined || richCellEdit || updatesTableFields || isObjectEditorPatch(storedPatch))) {
            // Les réglages des colonnes et le style d’une cellule vivent à côté de l’objet : les écrire suffit à en être l’éditeur.
            noteLastEditor.rememberObject(boardId, next, current.created_revision, revision, objectEditorChanged(object, next,
              noteFormatChanged || richCellEdit || operation.cellFormats && signature(operation.cellFormats.expected) !== signature(operation.cellFormats.next) || updatesTableFields && signature(operation.expectedTableFields.fields) !== signature(operation.patch.tableFields)));
          }
          if (object.type !== next.type || object.text !== next.text || object.tags !== next.tags || (object.cardDescription ?? null) !== (next.cardDescription ?? null)
            || (object.imageAlt ?? null) !== (next.imageAlt ?? null) || object.mindMapBranchLabel !== next.mindMapBranchLabel) {
            librarySearch.setObject(boardId, next);
          }
        }
        if (assignment !== undefined) {
          const notify = assignment && assignment !== userId && accountActive(assignment)
            && cardAssignees.current(boardId, object.id) !== assignment;
          cardAssignees.set(boardId, operation.objectId, assignment);
          if (notify) {
            const delivered = notifications.deliverCardAssignment({ boardId, objectId: object.id, generation: current.created_revision, revision,
              authorId: userId, recipientId: assignment, time });
            if (delivered) notificationRecipients = [assignment];
          }
        }
        if (updatesTableFields) {
          fieldChange = tableFields.write(boardId, object.id, current.created_revision, operation.patch.text,
            operation.patch.tableFields, operation.patch.tableRowLayout);
        }
      }
    }
    if (fieldChange || notificationRecipients || returned) return { tableFields: fieldChange, notificationRecipients, ...returned };
  }

  // Une ancienne version ne doit pas rattacher un objet incliné; un rattachement comparé et sans texte le peut.
  function areaAround(boardId, areaId, object) {
    const row = statement.objectById.get(boardId, areaId);
    const area = row && !row.deleted ? JSON.parse(row.payload) : undefined;
    if (area?.type !== 'frame') return undefined;
    const { x, y, w, h } = rotatedShapeBounds(object);
    return x >= area.x && y >= area.y && x + w <= area.x + area.w && y + h <= area.y + area.h ? area : undefined;
  }

  function areaHolds(boardId, areaId, object) {
    const area = areaAround(boardId, areaId, object);
    return Boolean(area && !area.locked && !area.gridArea);
  }

  /** Cette zone l’entoure, ou il a été retiré alors qu’il était dans cette zone et en dépassait, comme un texte qui a grandi : revenue, elle le reprend s’il y touche encore. */
  function areaTakesBack(boardId, areaId, object) {
    if (areaHolds(boardId, areaId, object)) return true;
    const row = statement.objectById.get(boardId, areaId), deletionRevision = deletedObjects.latestRevision(boardId, object.id);
    const area = row && !row.deleted ? JSON.parse(row.payload) : undefined;
    if (area?.type !== 'frame' || area.locked || area.gridArea || deletionRevision === undefined) return false;
    const saved = deletedObjects.find(boardId, deletionRevision), former = saved && JSON.parse(saved.payload);
    if (former?.frameParentId !== area.id || ['x', 'y', 'w', 'h'].some(side => former[side] !== object[side])) return false;
    const { x, y, w, h } = rotatedShapeBounds(object);
    return x < area.x + area.w && y < area.y + area.h && x + w > area.x && y + h > area.y;
  }

  // Une copie posée hors de la zone d’origine n’en fait plus partie ; une sélection reste entière.
  function releaseOutsideAreas(boardId, objects) {
    if (objects.every(object => !object.frameParentId || areaHolds(boardId, object.frameParentId, object))) return;
    for (const object of objects) delete object.frameParentId;
  }

  function movesBetweenAreas({ kind, patch, expectedFrameLayout }) {
    return kind === 'update' && expectedFrameLayout !== undefined && Object.hasOwn(patch, 'frameParentId')
      && Object.keys(patch).every(field => field === 'frameParentId' || field === 'x' || field === 'y' || field === 'w' || field === 'h' || field === 'fontSize');
  }

  // Recréé sous le même identifiant avec le même texte, un objet reprend son style tant que le serveur le garde ; sinon, `null`.
  /** Rang d’un post-it récupéré dans une grille revenue avant lui : l’ordre qu’elle avait à sa suppression, écrit par son retour. */
  function returningPlace(boardId, object, deletionRevision) {
    const grid = statement.objectById.get(boardId, object.frameParentId);
    // Restée en place, la grille a pu être rangée depuis sa création : ce rang ne dirait plus rien.
    const now = grid && !grid.deleted && grid.created_revision > deletionRevision ? JSON.parse(grid.payload).gridArea?.noteIds : undefined;
    const back = now && statement.operationAtRevision.get(boardId, grid.created_revision);
    const former = back && JSON.parse(back.payload).object?.gridArea?.noteIds;
    const rank = former?.indexOf(object.id) ?? -1;
    if (rank < 0) return undefined;
    const after = former.slice(0, rank).findLast(id => now.includes(id)) ?? null;
    return { after, index: after === null ? 0 : now.indexOf(after) + 1 };
  }

  function returningTextFormat(boardId, { kind, object }) {
    if (kind !== 'create' || !boardRichText.awaitsReturn(boardId, object.id)) return undefined;
    const cutoff = deletedObjects.now();
    const deletion = deletedObjects.latestRevision(boardId, object.id, cutoff);
    const saved = deletion === undefined ? undefined : deletedObjects.find(boardId, deletion, cutoff);
    if (!saved) return null;
    const { type, text } = JSON.parse(saved.payload);
    return type === object.type && text === object.text ? boardRichText.readDeleted(boardId, deletion, cutoff) : null;
  }

  /** Le contenu d’un tableau change avec ses mots mis en forme : la page dit ce qu’elle voyait et ce qui reste. */
  function writeCellWords(boardId, { objectId, cellFormats: { expected, next } }, write) {
    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted) throw missingObject();
    // L’ordre des cellules ne dit rien : le serveur les range par identifiant, la page dans l’ordre du tableau.
    const inOrder = format => signature(format && { ...format, cells: format.cells.map(cell => signature(cell)).sort() });
    if (inOrder(boardRichCells.read(boardId, objectId, row.created_revision)) !== inOrder(expected)) throw richCellChanged();
    const written = boardRichText.withPermit(boardId, objectId, write);
    boardRichCells.write(boardId, objectId, row.created_revision, next);
    return { ...written, tableTextFormat: next };
  }

  function writeOperation(boardId, userId, operation, payload, revision, time, options) {
    const beyondLimits = workshopTools.requireOperation(boardId, userId, operation, options);
    const record = () => statement.insertOperation.run(boardId, revision, userId, operation.id, payload, time);
    const recorded = changes => {
      if (beyondLimits) workshopTools.withoutGuard(boardId, record);
      else record();
      return changes;
    };
    try {
      const write = () => writeSceneOperation(boardId, userId, operation, revision, time, options);
      if (operation.cellFormats) return recorded(writeCellWords(boardId, operation, write));
      let permit = Boolean(operation.expectedFrameLayout?.shapeRotation
        || operation.kind === 'update' && Object.hasOwn(operation.patch, 'turned')
        || operation.expectedFrameLayout?.stickyAppearance && Object.hasOwn(operation.patch, 'shape')
        || movesBetweenAreas(operation));
      if (!options?.richCellEdit && operation.kind === 'update' && Object.hasOwn(operation.patch, 'tableFields')) {
        const row = statement.objectById.get(boardId, operation.objectId);
        const format = row && !row.deleted && boardRichCells.read(boardId, operation.objectId, row.created_revision);
        if (format) {
          const beforeText = JSON.parse(row.payload).text;
          const beforeState = tableFields.read(boardId, operation.objectId, row.created_revision, beforeText);
          const patch = operation.patch;
          if (!preservesTableRichCellFormats(format, beforeText, beforeState, patch.text, patch.tableFields, patch.tableRowLayout)) {
            throw richCellEditRequired();
          }
          permit = true;
        }
      }
      // Une révélation tire ses identifiants au sort : aucun de ses objets n’est déjà venu ici.
      // Sous le permis de l’appelant, qui écrit lui-même la mise en forme, rien n’attend de retour : `returningTextFormat` ne le dirait qu’après deux lectures.
      const textFormat = options?.revealed || options?.formatFollows ? undefined : returningTextFormat(boardId, operation);
      const changes = textFormat !== undefined ? boardRichText.withPermit(boardId, operation.object.id, () => {
        const written = write();
        boardRichText.write(boardId, operation.object.id, revision, textFormat);
        return textFormat ? { ...written, textFormat } : written;
      }) : permit ? boardRichText.withPermit(boardId, operation.objectId, write) : write();
      return recorded(changes);
    } catch (error) {
      // Sans cette traduction, le navigateur renverrait la même modification sans fin.
      if (error?.code === 'ERR_SQLITE_ERROR' && error.message === shapeRotationPermitRequired) throw frameLayoutChanged();
      throw refusedGridGeometry(error);
    }
  }

  function refusedGridGeometry(error) {
    return error?.code === 'ERR_SQLITE_ERROR' && error.message === gridAreaPermitRequired ? gridAreaManaged() : error;
  }

  const gridAreaChanged = () => new RequestError(409, 'grid_area_changed', 'La zone ou un post-it a changé. Rechargez la sélection.');

  function gridAreaState(object) {
    return { x: object.x, y: object.y, w: object.w, h: object.h, text: object.text ?? '', noteIds: object.gridArea.noteIds };
  }

  function gridNoteState(object) {
    return { x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null };
  }

  function gridAreaNext({ h, ...shape }) { return shape; }

  function prepareGridAreaChanges(board, userId, plan) {
    const { id: boardId } = board;
    const { observedRevision } = plan;
    if (observedRevision > board.revision) throw gridAreaChanged();
    const notesById = new Map();
    const originalParents = new Map();
    const originalOutsideFrames = new Map();
    const outsideFrames = new Map();
    const placed = new Map();
    const othersByArea = new Map();
    const noteChange = plan.notes.find(note => note.create || note.remove);
    let restoredNote;

    if (noteChange?.remove) {
      const { id, remove: { requestId, createdRevision } } = noteChange;
      const saved = gridAreas.getReceipt(boardId, userId, requestId);
      const { inverse, noteChange: created } = saved ? JSON.parse(saved.response) : {};
      if (saved?.draftScope !== plan.draftScope || created?.kind !== 'create' || created.createdRevision !== createdRevision
        || created.id !== id || signature(inverse) !== signature({ observedRevision, areas: plan.areas, notes: plan.notes })) {
        throw gridAreaChanged();
      }
    }

    function editable(row, object, expectedCreatedRevision) {
      if (expectedCreatedRevision === undefined ? row.created_revision > observedRevision : row.created_revision !== expectedCreatedRevision) {
        throw gridAreaChanged();
      }
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la zone est verrouillé.');
      facilitatorLocks.requireMutable(boardId, object.id);
      if (boardSyncedCopies.isLinked(boardId, object.id, row.created_revision)) throw syncedCopyReadOnly();
    }

    function outsideFrame(id) {
      if (outsideFrames.has(id)) return outsideFrames.get(id);
      const row = statement.objectById.get(boardId, id);
      if (!row || row.deleted || row.created_revision > observedRevision) throw gridAreaChanged();
      const frame = JSON.parse(row.payload);
      if (frame.type !== 'frame' || frame.gridArea) throw gridAreaChanged();
      const geometry = gridNoteState(frame);
      outsideFrames.set(id, geometry);
      return geometry;
    }

    for (const { id, expected, next, deletedRevision } of plan.areas) {
      const row = statement.objectById.get(boardId, id);
      if (expected !== null) {
        if (!row || row.deleted) throw gridAreaChanged();
        const object = JSON.parse(row.payload);
        if (object.type !== 'frame' || object.frameParentId != null || object.groupId != null
          || object.gridArea?.version !== 1 || !Array.isArray(object.gridArea.noteIds)) throw gridAreaChanged();
        editable(row, object);
        // La hauteur d’une colonne de planificateur suit les autres colonnes : elle ne dit rien de ce que la page visait ici.
        const now = gridAreaState(object);
        if (signature(isPlannerColumn(object) ? { ...now, h: expected.h } : now) !== signature(expected)) throw gridAreaChanged();
        const { notes: members, others: below } = gridMembers(frameHierarchy.gridContents(boardId, id));
        // Un post-it que le plan sort d’une zone posée dessous ne la suit plus.
        const others = below.filter(object => !plan.notes.some(note => note.id === object.id));
        const expectedIds = new Set(expected.noteIds);
        if (members.length !== expectedIds.size || members.some(member => !expectedIds.has(member.id))) throw gridAreaChanged();
        // La page ne parle que des post-it : les objets posés dessous suivent, même si elle ne les a pas vus arriver.
        if (others.length) {
          if (next === null) throw gridAreaChanged();
          othersByArea.set(id, others);
        }
        for (const noteId of expected.noteIds) originalParents.set(noteId, id);
      } else if (row || deletedRevision !== undefined) {
        if (!row?.deleted || deletedRevision === undefined || deletedRevision > observedRevision
          || deletedObjects.latestRevision(boardId, id) !== deletedRevision) throw gridAreaChanged();
        const saved = deletedObjects.find(boardId, deletedRevision);
        if (!saved || saved.object_id !== id) throw gridAreaChanged();
        const tombstone = JSON.parse(saved.payload);
        if (tombstone.type !== 'frame' || tombstone.gridArea?.version !== 1
          || signature(gridAreaNext(gridAreaState(tombstone))) !== signature(next)) throw gridAreaChanged();
      }
    }
    for (const { id, expected, outside, create, remove, deletedRevision, expectedCreatedRevision } of plan.notes) {
      const row = statement.objectById.get(boardId, id);
      if (create) {
        if (row || deletedRevision !== undefined) {
          if (!row?.deleted || deletedRevision === undefined || deletedRevision > observedRevision
            || deletedObjects.latestRevision(boardId, id) !== deletedRevision) throw gridAreaChanged();
          const saved = deletedObjects.find(boardId, deletedRevision);
          const deletion = statement.operationAtRevision.get(boardId, deletedRevision);
          if (saved?.object_id !== id || deletion?.user_id !== userId || boardRichText.readDeleted(boardId, deletedRevision)) {
            throw gridAreaChanged();
          }
          restoredNote = JSON.parse(saved.payload);
        }
        notesById.set(id, { id, type: 'sticky', ...create });
        continue;
      }
      if (!row || row.deleted) throw gridAreaChanged();
      const object = JSON.parse(row.payload);
      editable(row, object, expectedCreatedRevision);
      if (object.type !== 'sticky' || object.groupId != null || (object.rotation ?? 0) !== 0
        || object.fromId || object.toId || Object.hasOwn(object, 'mindMapParentId')
        || signature(gridNoteState(object)) !== signature(expected)) throw gridAreaChanged();
      if (remove) {
        const creation = statement.operationAtRevision.get(boardId, remove.createdRevision);
        const original = creation && JSON.parse(creation.payload);
        const targets = JSON.stringify([id]);
        if (row.created_revision !== remove.createdRevision || original?.kind !== 'create'
          || objectSignature(original.object) !== objectSignature(object) || boardRichText.read(boardId, id, row.created_revision)
          || externalObjectLinks.get({ targets, boardId, excluded: targets, structures: 1 }) || clusterComment.get(boardId, targets)
          || isLinkedStep(boardId, id, row.created_revision) || visitorComments.has(boardId, id, row.created_revision)) {
          throw gridAreaChanged();
        }
      }
      const from = expected.parentId;
      if (from != null && !originalParents.has(id)) originalOutsideFrames.set(id, outsideFrame(from));
      if (outside?.parentId != null) {
        const frame = outsideFrame(outside.parentId);
        const held = [...othersByArea.values()].some(others => others.some(object => object.id === outside.parentId));
        if (outside.frame && signature(held ? { ...frame, x: 0, y: 0 } : frame) !== signature(held ? { ...outside.frame, x: 0, y: 0 } : outside.frame)) throw gridAreaChanged();
      }
      notesById.set(id, object);
      if (outside) placed.set(id, { x: outside.x, y: outside.y, frameParentId: outside.parentId });
    }
    const operations = [];
    const deletes = [];
    const followers = [];
    // Pas que fait chaque zone posée sous les post-it d’une grille du plan.
    const steps = new Map([...othersByArea.values()].flat().flatMap(({ id, type }) => type === 'frame' ? [[id, { x: 0, y: 0 }]] : []));
    const resultingAreas = new Map();
    for (const { id, expected, next } of plan.areas) {
      if (next === null) {
        deletes.push({ id: randomUUID(), kind: 'delete', objectId: id });
        resultingAreas.set(id, null);
        continue;
      }
      const ordered = next.noteIds.map(noteId => notesById.get(noteId));
      // Une colonne de planificateur garde la hauteur commune, que le plan ne porte pas.
      const stored = expected && JSON.parse(statement.objectById.get(boardId, id).payload);
      const points = isPlannerColumn(stored) ? stored.points : undefined;
      let layout = layoutGridArea({ ...next, points }, ordered);
      const others = othersByArea.get(id);
      if (others) {
        // Un bord ne coupe pas les objets du dessous, sauf ceux qui dépassaient déjà.
        const frame = { ...next, points, w: Math.max(next.w, Math.min(expected.w, widthOfOthers(expected, others))) };
        const { below: line } = layoutGridArea(expected, expected.noteIds.map(noteId => notesById.get(noteId)));
        const { below } = layoutGridArea(frame, ordered);
        const carried = carriedOthers(others, { x: expected.x, below: line }, { x: next.x, below });
        layout = layoutGridArea(frame, ordered, carried);
        for (const [index, { id: objectId, x, y }] of carried.entries()) {
          if (others[index].x === x && others[index].y === y) continue;
          if (steps.has(objectId)) steps.set(objectId, { x: x - others[index].x, y: y - others[index].y });
          followers.push({ id: randomUUID(), kind: 'update', objectId, patch: { x: coordinate(x), y: coordinate(y) } });
        }
      }
      const state = { ...next, w: coordinate(layout.w, 1e6), h: coordinate(layout.h, 1e6) };
      coordinate(state.x + state.w);
      coordinate(state.y + state.h);
      const { noteIds, ...geometry } = state;
      const gridArea = { version: 1, noteIds };
      resultingAreas.set(id, state);
      if (expected === null) {
        operations.push({ id: randomUUID(), kind: 'create', object: { ...boardObjectInput({ id, type: 'frame', ...newFrameStyle, ...geometry }), gridArea } });
      } else if (signature(state) !== signature(expected)) {
        operations.push({ id: randomUUID(), kind: 'update', objectId: id, patch: { ...geometry, gridArea } });
      }
      for (const point of layout.placements) {
        placed.set(point.id, { x: coordinate(point.x), y: coordinate(point.y), frameParentId: id });
      }
    }
    // Lâché dans une de ces zones, un post-it garde sa place par rapport à elle, où que le rangement l’ait menée depuis.
    for (const { id, outside } of plan.notes) {
      const step = outside && steps.get(outside.parentId);
      if (!step) continue;
      const { x, y } = outsideFrame(outside.parentId);
      const seen = outside.frame ?? { x, y };
      placed.set(id, { ...placed.get(id), x: coordinate(outside.x + (x - seen.x) + step.x), y: coordinate(outside.y + (y - seen.y) + step.y) });
    }
    for (const { id, expected, create, remove } of plan.notes) {
      if (remove) {
        deletes.push({ id: randomUUID(), kind: 'delete', objectId: id, expectedCreatedRevision: remove.createdRevision });
        continue;
      }
      const patch = placed.get(id);
      if (create) {
        const column = JSON.parse(statement.objectById.get(boardId, patch.frameParentId).payload);
        const tag = isPlannerColumn(column) && columnTag(column.text);
        const object = boardObjectInput({ id, type: 'sticky', ...create, ...patch, ...(tag && { tags: [tag] }),
          ...(restoredNote?.layer !== undefined && { layer: restoredNote.layer }) });
        if (restoredNote && objectSignature({ ...restoredNote, tags: null }) !== objectSignature({ ...object, tags: null })) throw gridAreaChanged();
        operations.push({ id: randomUUID(), kind: 'create', object });
        continue;
      }
      if (expected.x === patch.x && expected.y === patch.y && expected.parentId === patch.frameParentId) continue;
      operations.push({ id: randomUUID(), kind: 'update', objectId: id, patch,
        expectedFrameLayout: { x: expected.x, y: expected.y, parentId: expected.parentId } });
    }
    operations.push(...deletes);
    if (!operations.length) throw invalid('La disposition de la zone est déjà à jour.');
    operations.push(...followers);
    return { operations, followers: new Set(followers), noteChange, notesById, originalParents, originalOutsideFrames, placed, resultingAreas };
  }

  function writeGridAreaPlan(boardId, userId, plan, principal) {
    return transaction(() => {
      requireCurrentSession(userId, principal?.sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, plan.draftScope, principal);
      if (privateWorkshop.isActive(boardId)) {
        throw new RequestError(409, 'grid_area_context_unavailable', 'Quittez l’atelier privé pour organiser la zone.');
      }
      const digest = createHash('sha256').update(signature(plan)).digest('hex');
      const previous = gridAreas.getReceipt(boardId, userId, plan.id);
      if (previous) {
        if (previous.draftScope !== plan.draftScope || previous.digest !== digest) {
          throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre action de zone.');
        }
        return { receipt: JSON.parse(previous.response), commits: [] };
      }

      const { operations, followers, noteChange, notesById, originalParents, originalOutsideFrames, placed, resultingAreas } =
        prepareGridAreaChanges(board, userId, plan);
      const time = revisionTime();
      const firstRevision = board.revision + 1;
      const lastRevision = board.revision + operations.length;
      const deleted = new Map();
      const coverGuard = presentationOutline.coverGuard(boardId, userId);
      const commits = gridAreas.withPermits(boardId, operations.map(op => op.object?.id ?? op.objectId), () =>
        operations.map((op, index) => {
          const revision = firstRevision + index;
          const destination = op.patch?.frameParentId;
          const validatedFrameDrop = destination != null && resultingAreas.get(destination) != null;
          const compensatesCreation = op.kind === 'delete' && noteChange?.remove && op.objectId === noteChange.id;
          const follows = followers.has(op);
          const payload = follows ? signature({ ...op, [gridSettledField]: true })
            : operationSignature(compensatesCreation ? { ...op, [gridAreaNoteUndoField]: true } : op);
          writeOperation(boardId, userId, op, payload, revision, time, {
            requireUnlocked: !follows, validatedFrameBatch: true, validatedFrameDrop, previousBoardRevision: board.revision, coverGuard,
          });
          if (op.kind === 'delete') deleted.set(op.objectId, revision);
          return { op, revision, userId };
        }));
      coverGuard?.check();
      const settled = settlePlanners(boardId, userId, lastRevision, time, board.revision, new Map(plan.notes.flatMap(({ id, tags }) => tags ? [[id, tags]] : [])));
      const settledTags = new Map(settled.flatMap(({ op: { objectId, patch } }) => patch.tags ? [[objectId, patch.tags]] : []));
      commits.push(...settled);
      // Le reçu décrit la grille telle que son planificateur l’a rangée : l’annulation s’y compare.
      for (const { op: { objectId, patch } } of settled) {
        const { noteIds, ...area } = resultingAreas.get(objectId) ?? {};
        if (noteIds) resultingAreas.set(objectId, Object.fromEntries(Object.entries({ ...area, noteIds }).map(([field, value]) => [field, patch[field] ?? value])));
        if (placed.has(objectId)) placed.set(objectId, { ...placed.get(objectId), x: patch.x ?? placed.get(objectId).x, y: patch.y ?? placed.get(objectId).y });
      }
      const changedNote = noteChange && {
        id: noteChange.id, kind: noteChange.remove ? 'delete' : 'create',
        createdRevision: noteChange.remove?.createdRevision ?? commits.find(({ op }) => op.object?.id === noteChange.id).revision,
      };
      if (noteChange?.remove && !deletedObjects.find(boardId, deleted.get(noteChange.id))) throw gridAreaChanged();
      const finalRevision = settled.at(-1)?.revision ?? lastRevision;
      statement.updateRevision.run(finalRevision, time, boardId);
      const receipt = {
        id: plan.id, firstRevision, lastRevision: finalRevision,
        ...(changedNote && { noteChange: changedNote }),
        inverse: {
          observedRevision: finalRevision,
          areas: plan.areas.map(({ id, expected }) => ({ id, expected: resultingAreas.get(id),
            next: expected === null ? null : gridAreaNext(expected), ...(deleted.has(id) && { deletedRevision: deleted.get(id) }) })),
          notes: plan.notes.map(({ id, expected, create, remove }) => {
            if (remove) {
              const note = notesById.get(id);
              const { w, h, text } = note;
              const create = { w, h, text, ...gridNoteAppearance(note) };
              return { id, expected: null, create, deletedRevision: deleted.get(id) };
            }
            if (create) {
              const { x, y, frameParentId } = placed.get(id);
              return { id, expected: { x, y, w: create.w, h: create.h, parentId: frameParentId },
                remove: { createdRevision: changedNote.createdRevision, requestId: plan.id } };
            }
            const { x, y, w, h, parentId } = expected;
            const position = placed.get(id);
            const frame = originalOutsideFrames.get(id);
            const tags = settledTags.get(id);
            return { id, expected: { x: position.x, y: position.y, w, h, parentId: position.frameParentId },
              ...(tags && { tags: { expected: tags, next: notesById.get(id).tags ?? [] } }),
              ...(!originalParents.has(id) && { outside: { x, y, parentId, ...(frame && { frame }) } }) };
          }),
        },
      };
      gridAreas.record(boardId, userId, plan.id, plan.draftScope, digest, receipt);
      return { receipt, commits };
    });
  }

  function areaLayoutState(frame, notes) {
    return { x: frame.x, y: frame.y, w: frame.w, h: frame.h, parentId: frame.frameParentId ?? null,
      noteIds: frame.gridArea?.noteIds ?? null, notes: notes.map(({ id, x, y }) => ({ id, x, y })) };
  }

  const placementsById = layout => ({ ...layout, notes: [...layout.notes].sort((a, b) => a.id < b.id ? -1 : 1) });

  // La zone garde son identifiant, son titre et son style ; seul le rangement de ses post-it change.
  function writeAreaLayout(boardId, userId, command, principal) {
    return transaction(() => {
      requireCurrentSession(userId, principal?.sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, command.draftScope, principal);
      if (privateWorkshop.isActive(boardId)) {
        throw new RequestError(409, 'grid_area_context_unavailable', 'Quittez l’atelier privé pour organiser la zone.');
      }
      const digest = createHash('sha256').update(signature({ areaLayout: command })).digest('hex');
      const previous = gridAreas.getReceipt(boardId, userId, command.id);
      if (previous) {
        if (previous.draftScope !== command.draftScope || previous.digest !== digest) {
          throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre action de zone.');
        }
        return { receipt: JSON.parse(previous.response), commits: [] };
      }

      const { areaId, observedRevision, expected, next } = command;
      const row = statement.objectById.get(boardId, areaId);
      if (!row || row.deleted || observedRevision > board.revision) throw gridAreaChanged();
      const area = JSON.parse(row.payload);
      if (area.type !== 'frame') throw gridAreaChanged();
      if (isPlanner(area) || isPlannerColumn(area)) throw invalid('Un planificateur garde sa disposition en colonnes.');
      const rows = new Map(frameHierarchy.publishedDescendants(boardId, area).map(({ id }) => [id, statement.objectById.get(boardId, id)]));
      const members = [...rows.values()].map(({ payload }) => JSON.parse(payload));
      rows.set(areaId, row);
      const { notes, others } = gridMembers(members);
      if (area.groupId != null || notes.some(note => note.groupId != null || (note.rotation ?? 0) !== 0 || Object.hasOwn(note, 'mindMapParentId'))
        || others.some(object => object.frameParentId === areaId && !fitsUnderGrid(object))) {
        throw new RequestError(409, 'area_layout_unavailable', 'La grille range des post-it droits et hors groupe. Un planificateur n’y entre pas.');
      }
      if (!area.gridArea && underGrid(boardId, area)) {
        throw new RequestError(409, 'area_layout_unavailable', phrase('Une grille n’en contient pas d’autre. Sortez cette zone avant de changer sa disposition.'));
      }
      if (!area.gridArea && others.length) frameHierarchy.requireWholeGroups(boardId, others);
      for (const object of [area, ...members]) {
        const { created_revision: createdRevision } = rows.get(object.id);
        if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la zone est verrouillé.');
        facilitatorLocks.requireMutable(boardId, object.id);
        if (boardSyncedCopies.isLinked(boardId, object.id, createdRevision)) throw syncedCopyReadOnly();
      }
      // Contenu et positions suffisent : un post-it supprimé puis rétabli à sa place ne bloque pas l’annulation.
      if (signature(placementsById(areaLayoutState(area, members))) !== signature(placementsById(expected))) throw gridAreaChanged();

      let result = next;
      if (next.noteIds) {
        const byId = new Map(notes.map(note => [note.id, note]));
        if (byId.size !== next.noteIds.length || next.noteIds.some(id => !byId.has(id))) throw invalid('Contenu de zone invalide.');
        const ordered = next.noteIds.map(id => byId.get(id));
        const gathered = othersUnderGrid(next, ordered, others, next.notes);
        const { w, h, placements } = layoutGridArea(next, ordered, gathered);
        result = { ...next, w: coordinate(w, 1e6), h: coordinate(h, 1e6),
          notes: [...placements, ...gathered].map(({ id, x, y }) => ({ id, x: coordinate(x), y: coordinate(y) })) };
        coordinate(result.x + result.w);
        coordinate(result.y + result.h);
      } else if (next.parentId !== null) {
        const parent = statement.objectById.get(boardId, next.parentId);
        const frame = parent && !parent.deleted ? JSON.parse(parent.payload) : undefined;
        // La zone parente a disparu depuis : la zone redevient libre, sans parent.
        if (frame?.type !== 'frame' || frame.gridArea) result = { ...next, parentId: null };
        else frameHierarchy.assign(boardId, area, next.parentId);
      }
      const { x, y, w, h, parentId } = result;
      const operations = [{ id: randomUUID(), kind: 'update', objectId: areaId,
        patch: { x, y, w, h, ...(parentId !== expected.parentId && { frameParentId: parentId }),
          gridArea: result.noteIds && { version: 1, noteIds: result.noteIds } },
        expectedFrameLayout: { x: expected.x, y: expected.y, parentId: expected.parentId } }];
      const before = new Map(expected.notes.map(note => [note.id, note]));
      const homes = new Map(members.map(({ id, frameParentId }) => [id, frameParentId]));
      for (const { id, x, y } of result.notes) {
        const from = before.get(id);
        if (from.x === x && from.y === y) continue;
        operations.push({ id: randomUUID(), kind: 'update', objectId: id, patch: { x, y },
          expectedFrameLayout: { x: from.x, y: from.y, parentId: homes.get(id) } });
      }
      const time = revisionTime();
      const firstRevision = board.revision + 1;
      const lastRevision = board.revision + operations.length;
      const coverGuard = presentationOutline.coverGuard(boardId, userId);
      const commits = gridAreas.withPermits(boardId, operations.map(op => op.objectId), () => operations.map((op, index) => {
        const revision = firstRevision + index;
        writeOperation(boardId, userId, op, operationSignature(op), revision, time, {
          requireUnlocked: true, validatedFrameBatch: true, validatedFrameDrop: true, previousBoardRevision: board.revision, coverGuard,
        });
        return { op, revision, userId };
      }));
      coverGuard?.check();
      statement.updateRevision.run(lastRevision, time, boardId);
      const receipt = { id: command.id, firstRevision, lastRevision,
        inverse: { observedRevision: lastRevision, areaId, expected: result, next: expected } };
      gridAreas.record(boardId, userId, command.id, command.draftScope, digest, receipt);
      return { receipt, commits };
    });
  }

  function readVisitorNoteTarget(boardId, objectId, generation, objectType) {
    const current = statement.objectById.get(boardId, objectId);
    const object = current && !current.deleted ? JSON.parse(current.payload) : null;
    if (object?.type !== objectType) throw new RequestError(404, 'visitor_note_unavailable', 'Ce post-it n’est pas disponible.');
    if (current.created_revision !== generation) throw objectReplaced();
    if (object.groupId) {
      throw new RequestError(409, 'visitor_note_grouped', 'La contribution par lien ne modifie que les post-it hors groupe.');
    }
    if (boardSyncedCopies.isLinked(boardId, objectId, generation)) throw syncedCopyReadOnly();
    if (objectType === 'pen' && object.locked) throw new RequestError(409, 'object_locked', 'Ce trait est verrouillé.');
    if (isVisitorBasicShapeType(objectType)) {
      facilitatorLocks.requireMutable(boardId, objectId);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Cette forme est verrouillée.');
      if (!isVisitorBasicShape(object)) throw new RequestError(409, 'visitor_shape_unavailable', 'Cette forme ne peut pas être modifiée par lien.');
    }
    return object;
  }

  function requireVisitorTombstone(boardId, objectId, generation) {
    const row = statement.objectById.get(boardId, objectId);
    if (!row?.deleted || row.created_revision !== generation) throw objectReplaced();
  }

  function readVisitorConnectorAnchor(boardId, { objectId, createdRevision }) {
    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted) throw new RequestError(404, 'visitor_connector_anchor_unavailable', 'Cette extrémité n’est plus disponible.');
    if (row.created_revision !== createdRevision) throw objectReplaced();
    const object = JSON.parse(row.payload);
    facilitatorLocks.requireMutable(boardId, objectId);
    if (object.locked) throw new RequestError(409, 'object_locked', 'Cette extrémité est verrouillée.');
    if (boardSyncedCopies.isLinked(boardId, objectId, createdRevision)) throw syncedCopyReadOnly();
    if (!isVisitorConnectorAnchor(object)) {
      throw new RequestError(409, 'visitor_connector_anchor_unavailable', 'Cet objet ne peut pas servir d’extrémité.');
    }
    return object;
  }

  function requireVisitorConnectorAnchors(boardId, anchors, connector) {
    if (!anchors || connector.fromId !== anchors.from?.objectId || connector.toId !== anchors.to?.objectId) {
      throw new RequestError(409, 'visitor_connector_changed', 'Les extrémités de ce connecteur ont changé.');
    }
    readVisitorConnectorAnchor(boardId, anchors.from);
    readVisitorConnectorAnchor(boardId, anchors.to);
  }

  function readVisitorConnectorForStyle(boardId, objectId, generation, anchors) {
    const object = readVisitorNoteTarget(boardId, objectId, generation, 'connector');
    facilitatorLocks.requireMutable(boardId, objectId);
    if (!isVisitorStyledConnector(object)) {
      throw new RequestError(409, 'visitor_connector_unavailable', 'Ce connecteur ne peut plus être modifié.');
    }
    requireVisitorConnectorAnchors(boardId, anchors, object);
    return object;
  }

  function readVisitorStickyTagTarget(boardId, objectId, generation, field = 'tags') {
    const object = readVisitorNoteTarget(boardId, objectId, generation, 'sticky');
    facilitatorLocks.requireMutable(boardId, objectId);
    if (!isVisitorStickyTagTarget(object) || field === 'shape' && !isVisitorStickyShapeValue(visitorStickyShape(object))) {
      if (field === 'shape') throw new RequestError(409, 'visitor_note_shape_unavailable', 'Ce format ne peut plus être modifié.');
      if (field === 'stroke' || field === 'strokeWidth') throw new RequestError(409, 'visitor_note_stroke_unavailable', 'Ce contour ne peut plus être modifié.');
      throw new RequestError(409, 'visitor_note_tags_unavailable', 'Ces étiquettes ne sont plus modifiables.');
    }
    return object;
  }

  function requireVisitorReceiptTarget(boardId, objectId, generation, kind, objectType, connectorAnchors = null, connectorField = null, stickyAppearanceField = null) {
    if (['tags', 'stroke', 'strokeWidth', 'shape'].includes(stickyAppearanceField)) return readVisitorStickyTagTarget(boardId, objectId, generation, stickyAppearanceField);
    if (kind === 'delete') return requireVisitorTombstone(boardId, objectId, generation);
    if (connectorField) return readVisitorConnectorForStyle(boardId, objectId, generation, connectorAnchors);
    const object = readVisitorNoteTarget(boardId, objectId, generation, objectType);
    facilitatorLocks.requireMutable(boardId, objectId);
    if (object.locked) throw new RequestError(409, 'object_locked', 'Ce post-it est verrouillé.');
    if (objectType === 'connector') requireVisitorConnectorAnchors(boardId, connectorAnchors, object);
  }

  // Un invité ne choisit pas de zone : son objet quitte la sienne dès qu’il n’y tient plus entièrement.
  function followVisitorArea(boardId, operation) {
    if (operation.kind === 'create') {
      const { frameParentId, ...object } = operation.object;
      return frameParentId === undefined || areaHolds(boardId, frameParentId, object) ? operation : { ...operation, object };
    }
    if (operation.kind !== 'update' || !Object.hasOwn(operation.patch, 'x')) return operation;
    const object = JSON.parse(statement.objectById.get(boardId, operation.objectId).payload);
    const parentId = object.frameParentId;
    if (!parentId || inGrid(boardId, object) || areaAround(boardId, parentId, { ...object, ...operation.patch })) return operation;
    return { ...operation, patch: { ...operation.patch, frameParentId: null }, expectedFrameLayout: { x: object.x, y: object.y, parentId } };
  }

  function commitVisitorScene(session, request, createdRevision, before = null, visitorStyleField = null, textFormat = undefined,
    captureForRecovery = false, noteFormatChanged) {
    const operation = followVisitorArea(session.id, request);
    const revision = session.revision + 1;
    const time = revisionTime();
    const objectId = operation.objectId ?? operation.object.id;
    if (plannerWrites.refusesVisitor(session.id, operation)) throw gridAreaManaged();
    const write = () => {
      try {
        writeSceneOperation(session.id, null, operation, revision, time, {
          requireUnlocked: true, captureForRecovery, visitorStyleField, richTextEdit: textFormat !== undefined, noteFormatChanged,
          visitorRichTextReset: textFormat !== undefined && operation.kind === 'update' && operation.patch.text === null,
        });
      } catch (error) { throw refusedGridGeometry(error); }
    };
    if (textFormat === undefined && !operation.expectedFrameLayout) write();
    else boardRichText.withPermit(session.id, objectId, () => {
      write();
      if (textFormat !== undefined) {
        if (!writingVisibility.open(session.id)) throw textPrivateWorkshop();
        boardRichText.write(session.id, objectId, createdRevision, textFormat);
      }
    });
    statement.updateRevision.run(revision, time, session.id);
    const { expectedCreatedRevision, expectedFrameLayout, ...broadcast } = operation;
    // L’historique de l’invité retient son geste ; la sortie de zone n’en est qu’une conséquence.
    const recorded = expectedFrameLayout ? { ...broadcast, patch: request.patch } : broadcast;
    return { operation: recorded, broadcast, objectId, createdRevision, revision, time, before, textFormat };
  }

  function visitorRichTextState(object, canonical) {
    return { text: object.text ?? null, format: projectEditableLabelFormat(canonical, { lists: true, links: false }) };
  }

  function commitVisitorRichText(session, id, objectId, generation, canonical, before, next) {
    if (before.text !== next.text && hasRichTextLinks(canonical)) {
      throw new RequestError(409, 'visitor_rich_text_read_only', 'Vous pouvez modifier le style de ce post-it. Son texte doit rester identique.');
    }
    const carried = carryHighlights(canonical, restoreEditableLabelLinks(canonical, next.format, next.text), next.text);
    const textFormat = before.text === next.text ? carried : boardRichText.returning(session.id, objectId, generation, carried, next.text);
    const patch = before.text === next.text ? {} : { text: next.text };
    return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, { before, after: next }, null, textFormat,
      false, signature(canonical) !== signature(textFormat));
  }

  function hasVisitorNoteValues(object, expected) {
    if (Object.hasOwn(expected, 'color')) {
      const { color, fill } = visitorNoteColors(object);
      return color === expected.color && fill === expected.fill;
    }
    const style = visitorNoteTextStyleField(expected);
    if (style) return (object[style] ?? null) === expected[style];
    return Object.entries(expected).every(([field, value]) => (object[field] ?? '') === (value ?? ''));
  }

  const visitorNoteRemovalUnavailable = () => new RequestError(409, 'visitor_note_removal_unavailable',
    'Ce post-it est protégé ou ne peut plus être récupéré.');

  function visitorNoteState(object, format) {
    return createHash('sha256').update(signature({ object, format })).digest('hex');
  }

  function removeVisitorNote(session, id, objectId, generation, expectedState) {
    const boardId = session.id;
    const object = readVisitorNoteTarget(boardId, objectId, generation, 'sticky');
    facilitatorLocks.requireMutable(boardId, objectId);
    const format = boardRichText.read(boardId, objectId, generation);
    if (!isVisitorRemovableNote(object) || managedByGrid(boardId, object) || hasRichTextLinks(format) || clusterObjectsReferenced(boardId, [objectId])
      || isLinkedStep(boardId, objectId, generation) || visitorComments.has(boardId, objectId, generation)) {
      throw visitorNoteRemovalUnavailable();
    }
    const noteState = visitorNoteState(object, format);
    if (expectedState !== undefined && noteState !== expectedState) {
      throw new RequestError(409, 'visitor_history_conflict', 'Ce post-it a changé depuis sa restauration.');
    }
    const written = commitVisitorScene(session, { id, kind: 'delete', objectId, expectedCreatedRevision: generation }, generation,
      { noteState }, null, undefined, true);
    // A deletion requested by a visitor must have a recoverable native preimage at commit time.
    if (!deletedObjects.find(boardId, written.revision)) throw visitorNoteRemovalUnavailable();
    return written;
  }

  function restoreVisitorNote(session, id, step) {
    const { objectId, generation, before, originalRevision, redoRevision } = step;
    const boardId = session.id;
    requireVisitorTombstone(boardId, objectId, generation);
    const deletionRevision = redoRevision ?? originalRevision;
    const cutoff = deletedObjects.now();
    const saved = deletedObjects.find(boardId, deletionRevision, cutoff);
    if (!saved) return null;
    if (saved.object_id !== objectId) throw visitorNoteRemovalUnavailable();
    const object = JSON.parse(saved.payload);
    const format = boardRichText.readDeleted(boardId, deletionRevision, cutoff);
    if (object.id !== objectId || !isVisitorRemovableNote(object) || hasRichTextLinks(format)
      || visitorNoteState(object, format) !== before?.noteState) throw visitorNoteRemovalUnavailable();
    // La note se juge telle qu’elle reviendra : hors de sa zone, si elle n’y tient plus entièrement.
    const { object: returned } = followVisitorArea(boardId, { kind: 'create', object });
    presentationOutline.requireRecoverable(boardId, null, object, returned, beforeRemoval(boardId, cutoff));
    return commitVisitorScene(session, { id, kind: 'create', object }, session.revision + 1, null, null, format ?? undefined);
  }

  function mutateVisitorNote(session, request) {
    const boardId = session.id;
    if (request.kind === 'connect') {
      const { id, connectorId, from, to } = request;
      if (statement.objectById.get(boardId, connectorId)) throw objectReplaced();
      const object = anchoredConnector(readVisitorConnectorAnchor(boardId, from), readVisitorConnectorAnchor(boardId, to), connectorId);
      workshopTools.requireVisitorCreation(boardId, object);
      return { ...commitVisitorScene(session, { id, kind: 'create', object }, session.revision + 1), connectorAnchors: { from, to } };
    }
    if (request.kind === 'create') {
      if (statement.objectById.get(boardId, request.object.id)) throw objectReplaced();
      if (request.object.type === 'pen') requireVisitorPenBounds(boardId, request.object);
      workshopTools.requireVisitorCreation(boardId, request.object);
      return commitVisitorScene(session, { id: request.id, kind: 'create', object: request.object }, session.revision + 1);
    }
    const { id, objectId, expectedCreatedRevision, expected, patch, shapeColor, connectorField, stickyAppearanceField } = request;
    if (stickyAppearanceField === 'tags') {
      const object = readVisitorStickyTagTarget(boardId, objectId, expectedCreatedRevision);
      const values = visitorStickyTagsValues(expected, patch);
      const prior = visitorStickyTags(object);
      if (signature(prior) !== signature(values.expected.tags)) {
        throw new RequestError(409, 'visitor_note_changed', 'Les étiquettes ont changé depuis votre dernière lecture.');
      }
      if (signature(prior) === signature(values.patch.tags)) throw invalid('Les étiquettes sont déjà à jour.');
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch: values.patch },
        expectedCreatedRevision, { tags: prior }, 'tags');
    }
    if (stickyAppearanceField === 'stroke') {
      const object = readVisitorStickyTagTarget(boardId, objectId, expectedCreatedRevision, 'stroke');
      const values = visitorStickyStrokeValues(expected, patch);
      const prior = object.stroke ?? null;
      if (prior !== values.expected.stroke) throw new RequestError(409, 'visitor_note_changed', 'Le contour a changé depuis votre dernière lecture.');
      if (prior === values.patch.stroke) throw invalid('Le contour est déjà à jour.');
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch: values.patch }, expectedCreatedRevision, { stroke: prior }, 'stroke');
    }
    if (stickyAppearanceField === 'strokeWidth') {
      const object = readVisitorStickyTagTarget(boardId, objectId, expectedCreatedRevision, 'strokeWidth');
      const values = visitorStickyStrokeWidthValues(expected, patch);
      const prior = object.strokeWidth ?? null;
      if (prior !== values.expected.strokeWidth) throw new RequestError(409, 'visitor_note_changed', 'L’épaisseur du contour a changé.');
      if (prior === values.patch.strokeWidth) throw invalid('L’épaisseur est déjà à jour.');
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch: values.patch }, expectedCreatedRevision, { strokeWidth: prior }, 'strokeWidth');
    }
    if (stickyAppearanceField === 'shape') {
      const object = readVisitorStickyTagTarget(boardId, objectId, expectedCreatedRevision, 'shape');
      const values = visitorStickyShapeValues(expected, patch);
      const prior = visitorStickyShape(object);
      if (signature(prior) !== signature(values.expected)) throw new RequestError(409, 'visitor_note_changed', 'Le format du post-it a changé.');
      if (signature(prior) === signature(values.patch)) throw invalid('Le format est déjà à jour.');
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch: values.patch }, expectedCreatedRevision, prior, 'shape');
    }
    if (request.kind === 'delete' && request.removeNote === true) return removeVisitorNote(session, id, objectId, expectedCreatedRevision);
    if (connectorField) {
      const anchors = { from: request.from, to: request.to };
      const connector = readVisitorConnectorForStyle(boardId, objectId, expectedCreatedRevision, anchors);
      const before = connector[connectorField] ?? null;
      if (before !== expected[connectorField]) {
        throw new RequestError(409, 'visitor_note_changed', 'Ce réglage a changé depuis votre dernière lecture.');
      }
      const written = commitVisitorScene(session, { id, kind: 'update', objectId, patch },
        expectedCreatedRevision, { [connectorField]: before }, connectorField);
      return { ...written, connectorAnchors: anchors };
    }
    const object = readVisitorNoteTarget(boardId, objectId, expectedCreatedRevision, request.objectType ?? 'sticky');
    if (request.kind === 'rich-text') {
      const canonical = boardRichText.read(boardId, objectId, expectedCreatedRevision);
      const before = visitorRichTextState(object, canonical);
      if (before.text !== request.expectedText) throw richTextChanged();
      return commitVisitorRichText(session, id, objectId, expectedCreatedRevision, canonical, before, {
        text: request.text, format: request.textFormat,
      });
    }
    const matches = shapeColor ? (object[shapeColor] ?? null) === expected[shapeColor] : hasVisitorNoteValues(object, expected);
    if (!matches) {
      throw new RequestError(409, 'visitor_note_changed', 'Le post-it a changé depuis votre dernière lecture.');
    }
    if (shapeColor) {
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, expectedCreatedRevision, expected, shapeColor);
    }
    if (Object.hasOwn(expected, 'color')) {
      const field = expected.fill === null ? 'color' : 'fill';
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, expectedCreatedRevision, visitorNoteColors(object), field);
    }
    const style = visitorNoteTextStyleField(patch);
    if (style) {
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, expectedCreatedRevision, { [style]: object[style] ?? null }, style);
    }
    const before = Object.hasOwn(patch, 'text') ? { text: object.text ?? null }
      : Object.hasOwn(patch, 'w') ? visitorNoteBounds(object) : { x: object.x, y: object.y };
    return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, expectedCreatedRevision, before);
  }

  function requireVisitorPenBounds(boardId, { x, y, w, h, points, strokeWidth }) {
    const { bounds } = boardCanvasBounds.read(boardId);
    const inkRadius = strokeWidth / 2;
    // Canvas draws a single point as a short horizontal segment with round caps.
    const inkWidth = points.length === 1 ? 0.1 : w;
    if (!fitsOnCanvas(bounds, { x, y, w: inkWidth, h }, -inkRadius)) {
      throw new RequestError(409, 'visitor_pen_bounds', 'Déposez le trait entièrement dans le canevas.');
    }
  }

  function mutateVisitorNoteHistory(session, request, step) {
    const { id, kind, shapeColor, connectorField, removeNote, stickyAppearanceField } = request;
    const { objectId, generation, operation: source, before } = step;
    const conflict = () => new RequestError(409, 'visitor_history_conflict', 'Le post-it a changé depuis cette contribution.');
    if (stickyAppearanceField === 'tags') {
      const current = readVisitorStickyTagTarget(session.id, objectId, generation);
      if (source.kind !== 'update' || source.visitorStickyAppearanceField !== 'tags'
        || !isVisitorStickyTagsValue(source.patch?.tags) || !isVisitorStickyTagsValue(before?.tags)) throw conflict();
      const expected = kind === 'undo' ? source.patch.tags : before.tags;
      if (signature(visitorStickyTags(current)) !== signature(expected)) throw conflict();
      const patch = { tags: kind === 'undo' ? before.tags : source.patch.tags };
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, 'tags');
    }
    if (stickyAppearanceField === 'stroke') {
      const current = readVisitorStickyTagTarget(session.id, objectId, generation, 'stroke');
      if (source.kind !== 'update' || source.visitorStickyAppearanceField !== 'stroke'
        || !isVisitorStickyStrokeValue(source.patch?.stroke) || !isVisitorStickyStrokeValue(before?.stroke)) throw conflict();
      const expected = kind === 'undo' ? source.patch.stroke : before.stroke;
      if ((current.stroke ?? null) !== expected) throw conflict();
      const patch = { stroke: kind === 'undo' ? before.stroke : source.patch.stroke };
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, 'stroke');
    }
    if (stickyAppearanceField === 'strokeWidth') {
      const current = readVisitorStickyTagTarget(session.id, objectId, generation, 'strokeWidth');
      if (source.kind !== 'update' || source.visitorStickyAppearanceField !== 'strokeWidth'
        || !isVisitorStickyStrokeWidthValue(source.patch?.strokeWidth) || !isVisitorStickyStrokeWidthValue(before?.strokeWidth)) throw conflict();
      const expected = kind === 'undo' ? source.patch.strokeWidth : before.strokeWidth;
      if ((current.strokeWidth ?? null) !== expected) throw conflict();
      const patch = { strokeWidth: kind === 'undo' ? before.strokeWidth : source.patch.strokeWidth };
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, 'strokeWidth');
    }
    if (stickyAppearanceField === 'shape') {
      const current = readVisitorStickyTagTarget(session.id, objectId, generation, 'shape');
      if (source.kind !== 'update' || source.visitorStickyAppearanceField !== 'shape'
        || !isVisitorStickyShapeValue(source.patch) || !isVisitorStickyShapeValue(before)) throw conflict();
      const expected = kind === 'undo' ? source.patch : before;
      if (signature(visitorStickyShape(current)) !== signature(expected)) throw conflict();
      const patch = kind === 'undo' ? before : source.patch;
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, 'shape');
    }
    if (removeNote) {
      if (source.kind !== 'delete' || !before?.noteState) throw conflict();
      return kind === 'undo' ? restoreVisitorNote(session, id, step) : removeVisitorNote(session, id, objectId, generation, before.noteState);
    }
    if (source.kind === 'create' && kind === 'redo') {
      if (isVisitorBasicShapeType(request.objectType)
        && (source.object?.type !== request.objectType || !isVisitorBasicShape(source.object))) throw conflict();
      requireVisitorTombstone(session.id, objectId, generation);
      const connectorAnchors = source.visitorConnectorAnchors;
      if (request.objectType === 'connector') requireVisitorConnectorAnchors(session.id, connectorAnchors, source.object);
      if (request.objectType === 'pen') requireVisitorPenBounds(session.id, source.object);
      const restored = commitVisitorScene(session, { id, kind: 'create', object: source.object }, session.revision + 1);
      return connectorAnchors ? { ...restored, connectorAnchors } : restored;
    }
    if (connectorField) {
      const connectorAnchors = source.visitorConnectorAnchors;
      const connector = readVisitorConnectorForStyle(session.id, objectId, generation, connectorAnchors);
      const expected = kind === 'undo' ? source.patch[connectorField] : before[connectorField];
      if ((connector[connectorField] ?? null) !== expected) throw conflict();
      const patch = kind === 'undo' ? before : source.patch;
      const written = commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, connectorField);
      return { ...written, connectorAnchors };
    }
    const current = readVisitorNoteTarget(session.id, objectId, generation, request.objectType ?? 'sticky');
    if (source.kind === 'create') {
      if (objectSignature(current) !== objectSignature(source.object) || clusterObjectsReferenced(session.id, [objectId])
        || visitorComments.has(session.id, objectId, generation)) throw conflict();
      return commitVisitorScene(session, { id, kind: 'delete', objectId, expectedCreatedRevision: generation }, generation);
    }
    if (source.visitorRichText === true) {
      const canonical = boardRichText.read(session.id, objectId, generation);
      const actual = visitorRichTextState(current, canonical);
      const expected = kind === 'undo' ? before.after : before.before;
      if (signature(actual) !== signature(expected)) throw conflict();
      return commitVisitorRichText(session, id, objectId, generation, canonical, actual, kind === 'undo' ? before.before : before.after);
    }
    if (shapeColor) {
      const undo = kind === 'undo';
      const expected = undo ? source.patch[shapeColor] : before[shapeColor];
      if ((current[shapeColor] ?? null) !== expected) throw conflict();
      const patch = { [shapeColor]: undo ? before[shapeColor] : source.patch[shapeColor] };
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, shapeColor);
    }
    if (Object.hasOwn(before, 'color')) {
      const expected = kind === 'undo' ? { ...before, ...source.patch } : before;
      if (!hasVisitorNoteValues(current, expected)) throw conflict();
      const field = before.fill === null ? 'color' : 'fill';
      const patch = kind === 'undo' ? { [field]: before[field] } : source.patch;
      return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, field);
    }
    if (!hasVisitorNoteValues(current, kind === 'undo' ? source.patch : before)) throw conflict();
    const patch = kind === 'redo' ? source.patch : (Object.hasOwn(before, 'text') ? { text: before.text ?? '' } : before);
    visitorEdits.requireInside(session.id, { kind: 'update', objectId, patch });
    return commitVisitorScene(session, { id, kind: 'update', objectId, patch }, generation, null, visitorNoteTextStyleField(patch));
  }

  function writeVersionNoteText(board, userId, versionId, input, readSavedNote) {
    const { operationId, draftScope, objectId, expectedText, expectedTextFormat } = input;
    if (privateWorkshop.isActive(board.id)) {
      throw new RequestError(409, 'version_note_private_workshop', 'Terminez l’atelier privé avant de rétablir un texte.');
    }
    const richText = Object.hasOwn(input, 'expectedTextFormat');
    const expectedFormat = richText ? normalizeEditableLabelFormat(expectedTextFormat, expectedText, { lists: true, links: true, highlights: true }) : null;
    const basis = [versionId, draftScope, objectId, expectedText];
    if (richText) basis.push(expectedFormat);
    const requestHash = createHash('sha256').update(JSON.stringify(basis)).digest('hex');
    const previous = statement.operationById.get(board.id, userId, operationId, draftScope, operationId);
    if (previous) {
      if (previous.code || JSON.parse(previous.payload).versionNoteRestoreHash !== requestHash) {
        throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
      }
      return { revision: previous.revision };
    }
    const current = statement.objectById.get(board.id, objectId);
    if (!current || current.deleted) throw missingObject();
    const object = JSON.parse(current.payload);
    if (object.type !== 'sticky') throw objectReplaced();
    if (object.locked) throw new RequestError(409, 'object_locked', 'Ce post-it est verrouillé.');
    if ((object.text ?? null) !== expectedText) {
      throw new RequestError(409, 'text_changed', 'Le post-it a changé depuis cette comparaison. Recalculez la comparaison.');
    }
    const saved = readSavedNote();
    if (current.created_revision > saved.revision) throw objectReplaced();
    const currentFormat = boardRichText.read(board.id, objectId, current.created_revision);
    if (!richText && (currentFormat || saved.format)) {
      throw new RequestError(409, 'version_rich_text_required', 'Rouvrez cette version pour rétablir les formats du post-it.');
    }
    if (richText && !seesFormat(currentFormat, expectedFormat)) throw richTextChanged();
    if (saved.text === (object.text ?? '') && signature(currentFormat) === signature(saved.format)) {
      throw new RequestError(409, 'version_note_unchanged', 'Le post-it contient déjà le texte de cette version.');
    }
    const op = operationInput({ id: operationId, kind: 'update', objectId, expectedText, patch: { text: saved.text } });
    const revision = board.revision + 1;
    const time = revisionTime();
    const receipt = operationSignature({ ...op, versionNoteRestoreHash: requestHash });
    if (richText) {
      boardRichText.withPermit(board.id, objectId, () => {
        writeOperation(board.id, userId, op, receipt, revision, time, { requireUnlocked: true, richTextEdit: true,
          noteFormatChanged: signature(currentFormat) !== signature(saved.format) });
        boardRichText.write(board.id, objectId, current.created_revision, saved.format);
      });
    } else writeOperation(board.id, userId, op, receipt, revision, time);
    statement.updateRevision.run(revision, time, board.id);
    return { revision, commit: { op: { id: op.id, kind: 'update', objectId, patch: op.patch }, revision, userId },
      ...(richText && { textFormat: saved.format }) };
  }

  function publishNotes(board, notes, anonymous, time) {
    const newTexts = [];
    const commits = notes.map(({ userId, object }, index) => {
      const op = { id: randomUUID(), kind: 'create', object };
      const revision = board.revision + index + 1;
      writeOperation(board.id, userId, op, signature(op), revision, time, { revealed: true, newTexts });
      if (anonymous) statement.markAnonymousOperation.run(board.id, revision);
      return { op, revision, userId: anonymous ? anonymousWorkshopIdentity.userId : userId };
    });
    if (newTexts.length) librarySearch.addNewObjects(board.id, newTexts);
    statement.updateRevision.run(commits.at(-1).revision, time, board.id);
    return commits;
  }

  const writtenObject = (boardId, id) => JSON.parse(statement.objectById.get(boardId, id).payload);

  // Une note révélée rejoint la plus petite zone libre qui l’entoure, comme un post-it posé à la main.
  function publishPrivateNotes(board, notes, anonymous, time) {
    const members = new Map();
    const areas = statement.liveFrames.all(board.id)
      .filter(({ id, created_revision }) => !boardSyncedCopies.isLinked(board.id, id, created_revision))
      .map(({ payload }) => JSON.parse(payload)).filter(area => !area.locked && !area.gridArea).sort((a, b) => a.w * a.h - b.w * b.h);
    for (const { object } of notes) {
      const area = areas.find(({ id }) => areaHolds(board.id, id, object));
      if (!area) continue;
      try {
        frameHierarchy.assign(board.id, object, area.id, members);
        object.frameParentId = area.id;
      } catch (error) {
        // Une zone pleine ne doit pas empêcher la révélation : la note reste alors posée dessus.
        if (!isFrameHierarchyRejection(error.code)) throw error;
      }
    }
    const commits = publishNotes(board, notes, anonymous, time);
    // L’animation a choisi de montrer les auteurs : « Dernière modification par » les nomme aussi.
    for (const { op: { object }, revision } of commits) {
      if (anonymous) {
        // Comme un post-it, un objet révélé sans auteur le reste quand la même personne le corrige.
        if (object.type !== 'sticky') statement.keepAnonymous.run(board.id, object.id);
      } else if (object.type === 'sticky') noteLastEditor.remember(board.id, object.id, revision, revision, true);
      else if (isOtherEditorType(object.type)) noteLastEditor.rememberObject(board.id, writtenObject(board.id, object.id), revision, revision, true);
      else noteLastEditor.rememberNative(board.id, object.id, revision, revision, true);
    }
    return commits;
  }

  const facilitation = createFacilitation(db);
  const facilitates = (boardId, userId) => {
    const board = access(boardId, userId);
    return Boolean(board) && facilitation.canFacilitate(board, userId);
  };
  const privateWorkshop = createPrivateWorkshop(db, { canEdit, requireBoard: requireBoardWithSso, transaction, publish: publishPrivateNotes,
    votingOpen: boardId => voting.isOpen(boardId), canFacilitate: facilitation.canFacilitate, isIcon: isPictogram,
    canUseTool: (boardId, userId, tool) => !workshopTools.isHidden(boardId, userId, tool) });
  const liveWorkshops = createLiveWorkshops(db);
  /** Vrai le temps d’une écriture faite pendant une manche : les règles de la manche s’y appliquent, même arrivée après elle. */
  let fromPrivateRound = false;
  const hidesWriting = boardId => fromPrivateRound || privateWorkshop.isActive(boardId);
  const writingVisibility = createWritingVisibility({ privateRound: hidesWriting,
    hides: (boardId, objectId) => presentationOutline.hides(boardId, objectId) });
  const frameStages = createFrameStages(db, {
    requireBoard, requireWriteBoard, requireOrganizationSso, transaction,
    readBoardObject: (boardId, frameId) => statement.objectById.get(boardId, frameId),
    requireOpenWriting(boardId) { if (!writingVisibility.open(boardId)) throw preparedPrivateWorkshop(); },
    publish: (board, userId, objects) => publishNotes(board, objects.map(object => ({ userId, object })), false, revisionTime()),
  });
  const cardAssignees = createCardAssignees(db);
  const deletedObjects = createDeletedObjectRecovery(db, transaction, deletedObjectOptions);
  const commentPlace = db.prepare('SELECT object_id FROM comments WHERE id = ? AND board_id = ?');
  /** Une étape masquée ne se trouve pas par la recherche, sauf par qui peut la montrer : un résultat dirait déjà son texte. */
  function uncovered(userId, results) {
    const curtains = new Map();
    return results.filter(({ kind, boardId, sourceId }) => {
      if (kind === 'board') return true;
      if (!curtains.has(boardId)) {
        const curtain = presentationOutline.placeCurtain(boardId);
        curtains.set(boardId, curtain && !(facilitates(boardId, userId) && !replicationRestricted(access(boardId, userId))) ? curtain : null);
      }
      return !curtains.get(boardId)?.(kind === 'comment' ? commentPlace.get(sourceId, boardId)?.object_id : sourceId);
    });
  }
  const notifications = createNotifications(db, {
    canEdit, transaction, ssoVisibilityFor: organizationSsoGate ? ssoVisibilityFor : undefined, choices: () => spaceOpeningsInstalled,
    placeCurtain: boardId => presentationOutline.placeCurtain(boardId),
    tellPods: (kind, subject, detail) => db.tellPods?.(kind, subject, detail),
  });
  const commentFollows = createCommentFollows(db, { requireBoard: requireBoardWithSso, transaction });
  objectThreads = createObjectThreads(db, {
    objectById(boardId, id) {
      const row = statement.objectById.get(boardId, id);
      return row && !row.deleted ? JSON.parse(row.payload) : undefined;
    },
    hiddenSteps: boardId => presentationOutline.covers(boardId).map(({ id }) => id),
    move(boardId, id, place) {
      const { comment_version, edited_at, deleted_at } = statement.commentById.get(id, boardId);
      statement.setCommentPlace.run(place, id, boardId);
      statement.setCommentRevision.run(id, comment_version + 1, edited_at, deleted_at);
    },
    remember: onPassages,
    publish: (boardId, ids) => publishComments(boardId, ids.map(id => commentSummary(statement.commentById.get(id, boardId)))),
  });
  const administrators = createAdministratorRegister(db, () => administrationInstalled);
  const applicationRules = createApplicationRules(db, () => applicationAdministrationInstalled);
  const suspended = createSuspensionRegister(db, () => administrationInstalled);
  const organizationAudit = createOrganizationAudit(db, { transaction, administrators, requireOrganizationSso });

  function boardsOf(userId, principal) {
    const scope = ssoVisibilityFor(userId, principal);
    const rows = scope === null ? statement.boardsByUser.all(userId) : statement.ssoBoardsByUser.all(userId, scope);
    const organizationsWithLabels = new Set(rows.filter(row => row.classification_label_id !== null).map(row => row.organization_id));
    const labels = boardClassification.publishedLabels(organizationsWithLabels);
    return rows.map(row => {
      const catalog = labels.get(row.organization_id);
      const label = classificationWithFloor(catalog?.get(row.classification_label_id) ?? null, catalog?.get(row.classification_floor_id));
      // La dernière écriture date le tableau : un nouveau nom, un visiteur ou une manche anonyme ne désigne aucun auteur.
      const author = statement.revisionAuthor.get(row.id, row.revision, row.updated_at);
      return { ...boardSummary(row, label), favorite: Boolean(row.favorite), ownerName: row.owner_name,
        ...(author && { lastEditor: { id: author.id, name: author.name } }) };
    });
  }

  /** L’adresse d’une autre personne, telle que ce compte peut la lire : entière sur un tableau personnel ou pour qui administre l’espace. */
  const addressReader = (organizationId, userId) => organizationId && !organizations.administers(organizationId, userId) ? maskedAddress : email => email;

  function members(boardId, userId, role) {
    const rows = statement.boardMembers.all(boardId);
    const spaceId = role === 'owner' ? rows[0]?.space_id : null;
    const spaceRoles = spaceId ? new Map(spaceGroupGrants.roster(spaceId).map(({ userId, role }) => [userId, role])) : null;
    const facilitators = facilitation.facilitators(boardId);
    // Ajouter quelqu’un à son tableau ne donne pas son adresse : seuls ceux qui administrent l’espace la lisent en entier.
    const address = role === 'owner' ? addressReader(rows[0]?.organization_id, userId) : () => '';
    return rows.map(({ user_id, name, email, role: memberRole, organization_id, direct_role }) => {
      const member = { userId: user_id, name, role: memberRole, email: user_id === userId ? email : address(email),
        ...(memberRole === 'editor' && facilitators.has(user_id) && { facilitator: true }) };
      if (!organization_id || role !== 'owner') return member;
      const groupRole = memberRole === 'owner' ? null : boardGroupGrants.role(boardId, user_id);
      return { ...member, directRole: memberRole === 'owner' ? 'owner' : direct_role, inheritedRole: spaceRoles?.get(user_id) ?? null,
        ...(groupRole && { groupRole }) };
    });
  }

  const boardDetails = createBoardDetails(db);
  const boardAppearance = createBoardAppearance(db, { transaction, requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso });
  const boardTags = createBoardTags(db, boardId => privateWorkshop.isActive(boardId));
  const boardSettings = createBoardSettings(db, { transaction, requireWriteBoard: requireWriteBoardWithSso, invitesClosed: boardId => boardInviters.forgetBoard(boardId) });
  const boardInviters = createBoardInviters(db, {
    requireBoard: requireBoardWithSso, access, accountActive, roleLevels: () => roleLevels,
    canJoinBoard: (boardId, userId) => organizations.canJoinBoard(boardId, userId),
    isGuest: (boardId, userId) => organizations.isBoardGuest(boardId, userId),
    boardAllows: boardId => boardSettings.read(boardId).editorsInvite,
    spaceAllows: boardId => {
      const scope = organizations.boardScope(boardId);
      return !scope || organizationMemberRules.current(scope.organization_id).editorsInvite;
    },
  });
  const boardCanvasBounds = createBoardCanvasBounds(db, { transaction, requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso });
  const stickyUnlockAll = createStickyUnlockAll(db, {
    canvasBounds: boardCanvasBounds.read, linkedCopies: boardId => boardSyncedCopies.links(boardId),
  });
  const prepareFacilitatorLockBatch = createFacilitatorLockBatches({
    canvasBounds: boardCanvasBounds.read,
    changedSince: (boardId, revision, ids) => statement.objectsChangedSince.get({ boardId, revision, ids: JSON.stringify(ids) }),
    previousOperation: (boardId, userId, id, scope) => statement.operationById.get(boardId, userId, id, scope, id),
    readTarget(boardId, objectId, bounds, v3) {
      const row = statement.objectById.get(boardId, objectId);
      const object = row && !row.deleted ? JSON.parse(row.payload) : undefined;
      if (!object || !lockableTogether(object, bounds)
        || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) return null;
      return facilitatorLocks.state(boardId, objectId, row, v3 ? facilitatorLockV3 : undefined, false);
    },
  });

  /** Tous les types, une fois hors zone et hors groupe ; les post-it, textes et ellipses gardent les conditions de leur propre registre. */
  function lockableTogether(object, bounds) {
    return isSelectionLockTarget(object, bounds)
      || isHoldTarget(object) && !isFacilitatorLockTarget(object) && object.opacity !== 0 && centeredOnCanvas(bounds, object);
  }

  function requireLockSelection(board, { items, observedRevision, selection }) {
    const changed = () => new RequestError(409, 'sticky_lock_changed', 'Un objet ou son verrou a changé. Relisez la sélection.');
    if (observedRevision > board.revision) throw changed();
    const bounds = selection ? boardCanvasBounds.read(board.id).bounds : undefined;
    const sources = items.map(({ objectId, expectedLocked }) => {
      const row = statement.objectById.get(board.id, objectId);
      if (!row || row.deleted || row.created_revision > observedRevision) throw changed();
      const source = JSON.parse(row.payload);
      const eligible = selection ? lockableTogether(source, bounds) && !managedByGrid(board.id, source) : source.type === 'sticky';
      if (!eligible || boardSyncedCopies.isLinked(board.id, objectId, row.created_revision)) throw changed();
      facilitatorLocks.requireMutable(board.id, objectId);
      if (Boolean(source.locked) !== expectedLocked || statement.stickyLockChangedSince.get(board.id, objectId, observedRevision)) {
        throw changed();
      }
      return source;
    });
    requireIndependentCopyGroups(board.id, sources, () =>
      new RequestError(409, 'sticky_lock_incomplete_group', 'Sélectionnez tous les post-it de chaque groupe.'));
  }

  function requireStickyLockBoard(boardId, userId, scope, principal, contextBlocked) {
    requireFacilitatorLockPrincipal(userId, principal);
    requireCurrentSession(userId, principal.sessionHash, Date.now());
    const board = requireWriteBoardWithSso(boardId, userId, scope, principal);
    if (privateWorkshop.isActive(boardId) || contextBlocked) {
      throw new RequestError(409, 'sticky_lock_workshop', 'Terminez le tour privé, la présentation ou les sous-groupes pour modifier ces verrous.');
    }
    return board;
  }
  const workshopTools = createWorkshopTools(db, { isIcon: isPictogram, transaction, requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso,
    facilitation, now: deletedObjects.now });
  const timelineMilestones = createTimelineMilestones(db, { transaction, requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso });
  const boardCovers = createBoardCovers(db);
  const boardPreviews = createBoardPreviews(db, { readTags: boardId => boardTags.read(boardId).tags, readCovers: boardId => presentationOutline.covers(boardId) });
  const organizationDiscovery = createOrganizationDiscovery(db);
  const boardClassification = createBoardClassification(db, { archiveNow, discoveryLevelReferences: organizationDiscovery.levelReferences,
    ownerRules: organizationId => ({ aiBlocks: labelId => boardAi.blocks(organizationId, labelId), visitorsAdmit: organizationVisitorPolicy.admits(organizationId) }),
  });
  const boardReadGrants = createBoardReadGrants(db, {
    access, requireBoard: requireBoardWithSso, requireCurrentSession, accountActive, transaction, recordBoardEvent, now: boardReadGrantNow,
    readDetails: boardDetails.read,
    policy(board) {
      const organizationId = board.organization_id;
      if (!organizationId) return { restricted: false, guard: 'personal' };
      const sso = readGrantSsoPolicies?.read(organizationId);
      if (sso && sso.enforced !== 0 || organizations.guestSpaceOf(board.id, board.owner_id)) return { ssoRestricted: true };
      const policy = boardClassification.delegation(board.id, organizationId);
      const guard = [organizationId, board.space_id, policy.catalogVersion, policy.version];
      // A disabled policy still carries its version so an earlier bearer cannot regain access on a restart.
      if (sso) guard.push(sso.version);
      return { restricted: policy.restricted, guard: JSON.stringify(guard) };
    },
  });
  const boardNoteGrants = boardNoteGrantsEnabled ? createBoardNoteGrants(db, {
    access, requireBoard: requireBoardWithSso, requireCurrentSession, accountActive, transaction, now: boardNoteGrantNow,
    privateRound: privateWorkshop.isActive,
    readObject: (boardId, objectId) => statement.objectById.get(boardId, objectId),
    publishNote: (board, userId, object) => publishNotes(board, [{ userId, object }], false, revisionTime()),
    changeNote(board, userId, op) {
      const revision = board.revision + 1;
      const time = revisionTime();
      const { settled = [] } = writeWithGrids(board, userId, op, operationSignature(op), revision, time, { requireUnlocked: true }) ?? {};
      statement.updateRevision.run(settled.at(-1)?.revision ?? revision, time, board.id);
      return [{ op, revision, userId }, ...settled];
    },
  }) : undefined;
  const discoverySchedule = createOrganizationDiscoverySchedule(db, { transaction, now: discoveryScheduleNow });
  const discoveryReport = createOrganizationDiscoveryReport(db, {
    publishedLabels: boardClassification.publishedLabels, readSchedule: discoverySchedule.read,
  });
  const classificationAutomation = createOrganizationClassificationAutomation(db);
  const currentAutomaticBasis = db.prepare(`SELECT COALESCE(generation.version, 0) AS textGeneration, COALESCE(search.version, 0) AS indexVersion,
    COALESCE(rules.version, 0) AS discoveryVersion, COALESCE(catalog.published_version, 0) AS catalogVersion,
    COALESCE(policy.published_version, 0) AS automationVersion, COALESCE(assignment.version, 0) AS classificationVersion, policy.enabled
    FROM organization_boards scope JOIN boards b ON b.id = scope.board_id AND b.archived = 0
    LEFT JOIN library_search_object_generations generation ON generation.board_id = b.id
    LEFT JOIN library_search_state search ON search.id = 1
    LEFT JOIN organization_discovery rules ON rules.organization_id = scope.organization_id
    LEFT JOIN organization_classifications catalog ON catalog.organization_id = scope.organization_id
    LEFT JOIN organization_classification_automation policy ON policy.organization_id = scope.organization_id
    LEFT JOIN board_classifications assignment ON assignment.board_id = b.id AND assignment.organization_id = scope.organization_id
    WHERE scope.board_id = ? AND scope.organization_id = ?`);
  const rememberedManual = db.prepare('SELECT basis FROM board_classification_manual_overrides WHERE board_id = ? AND organization_id = ?');
  const rememberManual = db.prepare(`INSERT INTO board_classification_manual_overrides (board_id, organization_id, basis) VALUES (?, ?, ?)
    ON CONFLICT (board_id) DO UPDATE SET basis = excluded.basis WHERE organization_id = excluded.organization_id`);
  const forgetManual = db.prepare('DELETE FROM board_classification_manual_overrides WHERE board_id = ? AND organization_id = ?');
  const basisKey = basis => [basis.textGeneration, basis.indexVersion, basis.discoveryVersion, basis.catalogVersion, basis.automationVersion].join(':');
  const discoveryExecutor = discoveryScanExecutor ?? (dbPath === ':memory:' ? null : createOrganizationDiscoveryExecutor(dbPath));
  const discoveryUsage = new Map();
  let discoveryWindowEnd = 0;
  let discoveryScans = 0;

  function admitDiscovery(userId) {
    const time = performance.now();
    if (time >= discoveryWindowEnd) {
      discoveryUsage.clear();
      discoveryScans = 0;
      discoveryWindowEnd = time + 2_000;
    }
    const count = discoveryUsage.get(userId) ?? 0;
    if (count >= 4 || discoveryScans >= 24) {
      throw new RequestError(429, 'discovery_rate_limited', 'Patientez un instant avant de relancer l’analyse.');
    }
    discoveryUsage.set(userId, count + 1);
    discoveryScans++;
  }

  function requireDiscoveryOrganization(boardId, userId, scope, principal) {
    const { organization_id: organizationId } = requireWriteBoard(boardId, userId, scope);
    if (!organizationId) throw missingBoard();
    const lease = requireOrganizationAdministratorWithSso(organizationId, userId, principal);
    return { organizationId, policyVersion: lease?.policyVersion };
  }

  function discoveryAdminView(organizationId, discovery) {
    const classification = organizationDiscovery.published(organizationId);
    return { discovery, ...(classification && { classification }) };
  }

  function applyScheduledClassification(job, result, snapshot) {
    const { boardId, organizationId, automationVersion } = job;
    const current = currentAutomaticBasis.get(boardId, organizationId);
    if (current?.enabled !== 1) return null;
    const observed = { ...snapshot, discoveryVersion: result.version, automationVersion };
    const currentKey = basisKey(current);
    if (currentKey !== basisKey(observed) || current.classificationVersion !== snapshot.classificationVersion) {
      discoverySchedule.revisit(boardId, organizationId);
      return null;
    }
    const overridden = rememberedManual.get(boardId, organizationId);
    if (overridden?.basis === currentKey) return null;
    if (overridden) forgetManual.run(boardId, organizationId);
    const applied = boardClassification.applyAutomatic(boardId, organizationId, {
      catalogVersion: current.catalogVersion, classificationVersion: current.classificationVersion, suggestedId: result.suggestion?.id ?? null,
    });
    if (!applied.changed) return null;
    recordBoardEvent(boardId, 'board.classification.automatic_changed', 'system', {
      classification: { previous: classificationIdentity(applied.previous), label: classificationIdentity(applied.label), reason: null } });
    return { boardId, label: applied.label };
  }

  function boardSummary(row, classification = row.organization_id ? boardClassification.label(row.id, row.organization_id) : null) {
    const { id, name, role, owner_id, created_at, updated_at, thumbnail_color, organization_id, space_id } = row;
    const { description, status } = row.description === undefined ? boardDetails.read(id) : row;
    const background = row.background === undefined ? boardAppearance.read(id) : row.background;
    const coverTag = row.cover_tag === undefined ? boardCovers.metadata(id)?.tag : row.cover_tag;
    return {
      id, name, description, status, role, ownerId: owner_id, createdAt: created_at, updatedAt: updated_at, thumbnailColor: thumbnail_color,
      ...(background && background !== defaultBoardBackground ? { background } : {}),
      ...(coverTag && { coverTag }),
      ...(classification && { classification }),
      ...(organization_id ? { organizationId: organization_id } : {}),
      ...(space_id ? { spaceId: space_id } : {}),
    };
  }

  function initializeBoardRows(id, userId, name, {
    placement, details = {}, background, classificationLabelId, classificationFloorId,
  } = {}) {
    const { description = null, status = null } = details;
    if (description !== null || status !== null) boardDetails.set(id, description, status);
    if (background !== undefined && background !== defaultBoardBackground) boardAppearance.write(id, background);
    librarySearch.setBoard(id, name, description);
    if (placement) organizations.attachBoard(id, placement, userId);
    projectMember(id, userId, 'owner');
    const board = access(id, userId);
    if (board.organization_id) {
      boardClassification.initialize(id, board.organization_id, classificationLabelId, classificationFloorId);
      discoverySchedule.enqueue(id, board.organization_id);
    }
    return board;
  }

  function createBoardRows(userId, name, options = {}) {
    const { id = randomUUID(), thumbnailColor = colors[Math.floor(Math.random() * colors.length)] } = options;
    const time = now();
    statement.insertBoard.run(id, name, userId, time, time, thumbnailColor);
    return initializeBoardRows(id, userId, name, options);
  }

  function validateArchiveObjects(objects, { allowMissingBranches } = {}) {
    if (!mindMapBranchStyles && objects.some(object => object.mindMapBranchStyle)) throw invalid('Les styles de liaison de carte mentale ne sont pas activés.');
    validateCardDependencyArchive(objects);
    validateCardMirrorArchive(objects);
    validateFrameHierarchyArchive(objects);
    validatePrototypeArchive(objects, { allowMissingBranches });
  }

  const searchableImportedObject = object => object.text || object.tags?.length || object.cardDescription || object.imageAlt || object.mindMapBranchLabel;

  function writeTableCellSidecars(boardId, object, generation, layout, cellFormat) {
    if (cellFormat && (object.type !== 'table' || !layout?.rowLayout)) {
      throw invalid('Un format de cellule doit désigner une grille typée avec des identifiants de lignes.');
    }
    const written = layout && tableFields.write(boardId, object.id, generation, object.text, layout.fields, layout.rowLayout);
    if (cellFormat) boardRichCells.write(boardId, object.id, generation, cellFormat);
    return written;
  }

  /** Le contenu vérifié d’un tableau à créer, un objet par rang ; rien n’est écrit. */
  function boardContent(payloads, { columnLayouts, richTextFormats, richCellFormats, gridAreas: importedGridAreas, textBackgrounds = [], allowMissingBranches = true }) {
    const backgrounds = new Map(textBackgrounds.map(({ objectId, color }) => [objectId, color]));
    const sources = payloads.map(payload => JSON.parse(payload));
    const portableObjects = sources.map(withoutGridArea);
    validateArchiveObjects(portableObjects, { allowMissingBranches });
    const grids = importedGridAreas === undefined ? [] : normalizeNativeGridAreas(importedGridAreas, portableObjects);
    const gridObjectIds = new Set(gridAreaIds(grids, portableObjects));
    const objects = grids.length ? attachNativeGridAreas(portableObjects, grids) : portableObjects;
    if (richCellFormats?.size && objects.filter(({ id }) => richCellFormats.get(id)).length !== richCellFormats.size) throw invalid('Une grille du tableau de formats est absente.');
    return { gridObjectIds, rows: objects.map((object, index) => ({ object, source: sources[index], payload: payloads[index], bytes: payloads[index].length,
      background: backgrounds.get(object.id), layout: columnLayouts?.get(object.id), cellFormat: richCellFormats?.get(object.id), format: richTextFormats?.get(object.id) })) };
  }

  /** Les rangs `start` à `end` d’un contenu vérifié, avec leur mise en forme et leur recherche. */
  function writeBoardContent(boardId, { rows, gridObjectIds }, start, end, attachmentIds, takes = () => true) {
    const searchObjects = [];
    for (let index = start; index < end; index++) {
      if (!takes(index)) continue;
      const { object: source, source: given, payload: written, background, layout, cellFormat, format } = rows[index];
      const portable = stripCardAssignee(source);
      const attachmentId = portable.type === 'video' ? attachmentIds?.get(portable.attachmentId) : undefined;
      const object = attachmentId ? { ...portable, attachmentId } : detachVideoAttachment(portable);
      const generation = index - rows.length;
      const payload = object === given ? written : JSON.stringify(object);
      const insert = () => statement.insertObject.run(boardId, object.id, payload, generation);
      if (gridObjectIds.has(object.id)) gridAreas.withPermits(boardId, [object.id], insert); else insert();
      writeTableCellSidecars(boardId, object, generation, layout, cellFormat);
      if (format) {
        boardRichText.settled(boardId, object, generation, true);
        boardRichText.write(boardId, object.id, generation, format);
      }
      if (background !== undefined) statement.setTextBackground.run(boardId, object.id, generation, 0, background);
      if (searchableImportedObject(object)) searchObjects.push(object);
    }
    if (searchObjects.length) librarySearch.addNewObjects(boardId, searchObjects);
  }

  function publishPreparedBoard(userId, name, { id, thumbnailColor, ...options }) {
    const time = now();
    if (statement.activateStagedBoard.run(name, time, time, id, userId).changes !== 1) throw new Error('Prepared board could not be published');
    return initializeBoardRows(id, userId, name, options);
  }

  /**
   * Un tableau créé déjà rempli. `check()` relit les droits et rend ce qui dispense de créer ; `content()` rend [propriétaire, nom, contenus,
   * options] ; `after(board)` complète le tableau et rend la réponse. Tout tient dans une transaction, sauf `parts` : le contenu s’enregistre alors
   * par parts courtes dans un tableau caché, qui paraît d’un coup, droits relus. Entre deux parts, les autres écritures passent.
   */
  function createFilledBoard({ check, content, after }, parts) {
    const whole = () => transaction(() => check() ?? after(boardWithObjects(...content())));
    if (!parts) return whole();
    const begun = transaction(() => { const earlier = check(); return earlier ? { earlier } : { given: content() }; }, 'DEFERRED');
    if (begun.earlier) return begun.earlier;
    const [userId, name, payloads, options] = begun.given;
    if (payloads.length <= importedObjectChunkSize && payloads.every(payload => payload.length <= importedObjectChunkBytes) && payloads.reduce((sum, { length }) => sum + length, 0) <= importedObjectChunkBytes) return whole();
    const prepared = boardContent(payloads, options);
    // Une vidéo attend la copie de son fichier, qui n’appartient qu’au tableau publié : elle s’écrit avec lui.
    prepared.last = new Set(options.copyAttachmentsFrom ? prepared.rows.flatMap(({ object }, index) => object.attachmentId ? [index] : []) : []);
    const boardId = options.id ?? randomUUID();
    const { rows } = prepared;
    transaction(() => {
      const time = now();
      statement.insertStagedBoard.run(boardId, userId, time, time, options.thumbnailColor ?? colors[Math.floor(Math.random() * colors.length)]);
    });
    try {
      for (let start = 0; start < rows.length;) {
        const end = importChunkEnd(rows, start);
        transaction(() => {
          if (!hiddenBoards.touch(boardId)) throw importStagingBusy();
          writeBoardContent(boardId, prepared, start, end, undefined, index => !prepared.last.has(index));
        });
        start = end;
      }
      return transaction(() => {
        const earlier = check();
        if (earlier) { hiddenBoards.forsake(boardId); return earlier; }
        if (!hiddenBoards.complete(boardId, rows.length - prepared.last.size)) throw importStagingBusy();
        return after(boardWithObjects(userId, name, payloads, { ...options, id: boardId, prepared }));
      });
    } catch (error) {
      forsakeHidden(boardId);
      throw error;
    }
  }

  /** Le ménage suivant retire ce qui était écrit ; si la base ne répond plus, l’échéance s’en charge. */
  function forsakeHidden(boardId) {
    // La personne a pu se déconnecter : ce ménage n’est pas son geste.
    try { unasked(() => transaction(() => hiddenBoards.forsake(boardId))); } catch { /* L’échéance suffit. */ }
  }

  function archivedBoard(boardId, userId, principal) {
    const board = boardArchive.find(boardId, userId, archiveNow());
    if (!board) throw missingBoard();
    requireOrganizationSso(board.organization_id, userId, principal);
    if (board.organization_id) {
      const { labelId, labels, automatic } = boardClassification.read(boardId, board.organization_id);
      if ([labelId, automatic?.baseLabelId].some(id => id != null && !labels.some(label => label.id === id))) throw missingBoard();
    }
    return board;
  }

  function prepareArchivedSearch(boardId, ownerId, authorize) {
    const kept = transaction(() => {
      authorize();
      const payloads = statement.boardObjects.all(boardId);
      return { payloads, revision: statement.boardRevision.get(boardId).revision };
    }, 'DEFERRED');
    const id = randomUUID();
    transaction(() => {
      const time = now();
      statement.insertStagedBoard.run(id, ownerId, time, time, colors[0]);
    });
    try {
      for (let start = 0; start < kept.payloads.length; start += importedObjectChunkSize) transaction(() => {
        if (!hiddenBoards.touch(id)) throw importStagingBusy();
        librarySearch.addNewObjects(id, kept.payloads.slice(start, start + importedObjectChunkSize).map(({ payload }) => JSON.parse(payload)));
      });
    } catch (error) { forsakeHidden(id); throw error; }
    return { id, revision: kept.revision };
  }

  /** Une copie se range et se classe comme son origine : si celle-ci a changé d’espace pendant la préparation, tout est à refaire. */
  function requireSameOrigin(organizationId, source) {
    if ((source.organization_id ?? null) !== (organizationId ?? null)) throw new RequestError(409, 'board_copy_source_moved', 'Ce tableau vient de changer d’espace. Relancez la copie.');
  }

  /** `prepared` : ce que `boardContent` a rendu, déjà enregistré dans le tableau caché `id`. */
  function boardWithObjects(userId, name, payloads, { id, thumbnailColor, organizationId, placement = organizationId && { organizationId }, auditType, auditActorId = userId, details, presentationSequence, background,
    copyAttachmentsFrom, classificationSourceId, columnLayouts, richTextFormats, richCellFormats,
    gridAreas: importedGridAreas, stickyTags = [], textBackgrounds = [], hiddenSteps = [], allowMissingBranches = true, prepared } = {}) {
    const content = prepared ?? boardContent(payloads, { columnLayouts, richTextFormats, richCellFormats, gridAreas: importedGridAreas, textBackgrounds, allowMissingBranches });
    const sourceClassification = organizationId && classificationSourceId
      ? boardClassification.read(classificationSourceId, organizationId) : undefined;
    const board = (prepared ? publishPreparedBoard : createBoardRows)(userId, name, { id, thumbnailColor, placement, details, background,
      classificationLabelId: sourceClassification?.labelId, classificationFloorId: sourceClassification?.automatic?.baseLabelId });
    const attachmentIds = new Map();
    if (copyAttachmentsFrom) {
      boardAttachments.copyActive(copyAttachmentsFrom, board.id, userId, attachmentIds);
      attachmentTranscripts.copyActive(copyAttachmentsFrom, board.id, userId, attachmentIds);
    }
    if (!prepared || prepared.last.size) writeBoardContent(board.id, content, 0, content.rows.length, attachmentIds, prepared && (index => prepared.last.has(index)));
    boardTags.fill(board.id, stickyTags);
    // Dans la même transaction : la copie n’est jamais lisible à découvert.
    if (hiddenSteps.length) presentationOutline.cover(board.id, hiddenSteps);
    if (presentationSequence !== undefined) presentationSequences.import(board.id, presentationSequence);
    if (placement) recordBoardEvent(board.id, auditType, auditActorId, { role: 'owner', ...(auditActorId !== userId && { subjectId: userId }) });
    return boardSummary(board);
  }

  function authorizeBoardPlacement(spaceId, userId, principal) {
    if (!spaceId) return undefined;
    const placement = organizations.boardPlacement(spaceId, userId);
    requireOrganizationSso(placement.organizationId, userId, principal);
    return placement;
  }

  function readBoardBatchImport(userId, { requestId, digest }, principal) {
    const previous = statement.readBoardBatchImport.get(userId, requestId);
    if (!previous) return null;
    const assertDigest = () => {
      if (previous.request_digest !== digest) {
        throw new RequestError(409, 'board_import_request_changed', 'Cette tentative désigne un autre import.');
      }
    };
    if (!organizationSsoGate) assertDigest();
    const boards = JSON.parse(previous.board_ids).map(boardId => {
      const board = requireBoard(boardId, userId);
      requireOrganizationSso(board.organization_id, userId, principal);
      return board;
    });
    if (organizationSsoGate) assertDigest();
    return boards.map(board => boardSummary(board));
  }

  function writeBoardBatchImport(userId, inputs, { spaceId, requestId, digest, sessionHash, principal }) {
    return transaction(() => {
      if (sessionHash !== undefined) requireCurrentSession(userId, sessionHash, Date.now());
      const previous = readBoardBatchImport(userId, { requestId, digest }, principal);
      if (previous) return previous;
      const placement = authorizeBoardPlacement(spaceId, userId, principal);
      const reservation = importStaging.read(userId, requestId);
      if (reservation) {
        importStaging.assertCurrent(reservation, { digest, spaceId });
        throw new RequestError(409, 'board_import_staging_in_progress', 'Cet import est déjà en préparation. Relancez la même demande.');
      }
      const boards = inputs.map(({ name, objects }) => {
        const payloads = normalizeMindMapArchive(objects).map(object => JSON.stringify(object));
        return boardWithObjects(userId, name, payloads, { placement, auditType: 'board.created', allowMissingBranches: false });
      });
      if (placement) requireOrganizationSso(placement.organizationId, userId, principal);
      statement.recordBoardBatchImport.run(userId, requestId, digest, JSON.stringify(boards.map(board => board.id)));
      return boards;
    });
  }

  function prepareReservedScene({ name, objects }) {
    // Keep the legacy post-normalization representation, including the JSON round trip before validation.
    const encoded = normalizeMindMapArchive(objects).map(object => JSON.stringify(object));
    const parsed = encoded.map(payload => JSON.parse(payload));
    validateArchiveObjects(parsed, { allowMissingBranches: false });
    const searchObjects = [];
    const rows = parsed.map((source, index) => {
      const object = detachVideoAttachment(stripCardAssignee(source));
      const payload = object === source ? encoded[index] : JSON.stringify(object);
      const search = searchableImportedObject(object) ? object : undefined;
      if (search) searchObjects.push(object);
      return { id: object.id, payload, bytes: Buffer.byteLength(payload), search };
    });
    return { name, rows, searchObjects };
  }

  function reserveBoardBatchImport(userId, sessionHash, plan, scenes, principal) {
    return transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const previous = readBoardBatchImport(userId, plan, principal);
      if (previous) return { boards: previous };
      authorizeBoardPlacement(plan.spaceId, userId, principal);
      const reservation = importStaging.read(userId, plan.requestId);
      if (reservation) {
        importStaging.assertCurrent(reservation, plan);
        return { stageId: reservation.id };
      }
      const id = randomUUID();
      importStaging.open(id, userId, plan);
      for (const [ordinal, scene] of scenes.entries()) {
        const boardId = randomUUID();
        const time = now();
        statement.insertStagedBoard.run(boardId, userId, time, time, colors[Math.floor(Math.random() * colors.length)]);
        importStaging.stageBoard(id, ordinal, boardId, scene.rows.length);
      }
      return { stageId: id };
    });
  }

  const searchAside = boardId => `${boardId}/recherche`;
  function advanceBoardBatchImport(userId, sessionHash, plan, prepared, stageId, principal) {
    return transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const previous = readBoardBatchImport(userId, plan, principal);
      if (previous) return { boards: previous };
      const placement = authorizeBoardPlacement(plan.spaceId, userId, principal);
      const reservation = importStaging.read(userId, plan.requestId);
      if (reservation?.id !== stageId) {
        throw new RequestError(409, 'board_import_staging_expired', 'Cette préparation a expiré. Relancez l’import.');
      }
      importStaging.assertCurrent(reservation, plan);
      const stagedBoards = importStaging.rows(reservation);
      if (stagedBoards.length !== prepared.length || stagedBoards.some((board, index) => board.ordinal !== index ||
        board.object_count !== prepared[index].rows.length)) throw new Error('Invalid import reservation');
      const pending = stagedBoards.find(board => board.written < board.object_count);
      if (pending) {
        const { rows } = prepared[pending.ordinal];
        const end = importChunkEnd(rows, pending.written);
        for (let index = pending.written; index < end; index++) {
          const row = rows[index];
          statement.insertObject.run(pending.board_id, row.id, row.payload, index - rows.length);
        }
        const searched = rows.slice(pending.written, end).flatMap(({ search }) => search ?? []);
        if (searched.length) {
          // À l’écart jusqu’à la publication : la version d’avant reprend ou efface alors cette préparation sans rien y trouver d’inconnu.
          const aside = searchAside(pending.board_id);
          if (!hiddenBoards.touch(aside)) {
            const time = now();
            statement.insertStagedBoard.run(aside, userId, time, time, colors[0]);
          }
          librarySearch.addNewObjects(aside, searched);
        }
        importStaging.advance(stageId, pending, end);
        return { progress: { boardId: pending.board_id, written: end, total: pending.object_count } };
      }

      const boards = stagedBoards.map((staged, index) => {
        if (!importStaging.complete(staged)) throw new Error('Reserved import content is incomplete');
        const { name, searchObjects } = prepared[index];
        const time = now();
        if (statement.activateStagedBoard.run(name, time, time, staged.board_id, userId).changes !== 1) {
          throw new Error('Reserved import board could not be activated');
        }
        const board = initializeBoardRows(staged.board_id, userId, name, { placement });
        // Ce qui manque : une préparation commencée par la version d’avant, ou restée longtemps sans progrès.
        librarySearch.adoptObjects(searchAside(board.id), board.id);
        hiddenBoards.discard(searchAside(board.id));
        const indexed = librarySearch.indexedObjects(board.id);
        const late = searchObjects.filter(({ id }) => !indexed.has(id));
        if (late.length) librarySearch.addNewObjects(board.id, late);
        if (placement) recordBoardEvent(board.id, 'board.created', userId, { role: 'owner' });
        return boardSummary(board);
      });
      if (placement) requireOrganizationSso(placement.organizationId, userId, principal);
      statement.recordBoardBatchImport.run(userId, plan.requestId, plan.digest, JSON.stringify(boards.map(board => board.id)));
      importStaging.finish(stageId);
      return { boards };
    });
  }

  async function runStagedBoardBatch(userId, sessionHash, plan, signal, checkRequest, principal) {
    const previous = transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const replay = readBoardBatchImport(userId, plan, principal);
      if (replay) return replay;
      authorizeBoardPlacement(plan.spaceId, userId, principal);
      const reservation = importStaging.read(userId, plan.requestId);
      if (reservation) importStaging.assertCurrent(reservation, plan);
      return null;
    }, 'DEFERRED');
    if (previous) return previous;

    const prepared = [];
    for (const scene of plan.inputs) {
      await yieldImportTurn();
      checkRequest();
      prepared.push(prepareReservedScene(scene));
    }
    checkRequest();
    const reserved = reserveBoardBatchImport(userId, sessionHash, plan, prepared, principal);
    if (reserved.boards) return reserved.boards;
    while (true) {
      await yieldImportTurn();
      checkRequest();
      const step = advanceBoardBatchImport(userId, sessionHash, plan, prepared, reserved.stageId, principal);
      if (step.boards) return step.boards;
      if (batchImportStageOptions?.afterChunk) await batchImportStageOptions.afterChunk({ ...step.progress, signal });
    }
  }

  const stagedImportAccounts = new Set();
  async function importStagedBoardBatch(userId, sessionHash, plan, { signal, checkConnection, principal } = {}) {
    const checkRequest = checkConnection ?? (() => signal?.throwIfAborted());
    const scopedPrincipal = principal?.sessionHash === sessionHash ? principal : undefined;
    checkRequest();
    if (plan.encodedBytes <= importedObjectChunkBytes &&
      plan.inputs.reduce((count, scene) => count + scene.objects.length, 0) <= importedObjectChunkSize) {
      return writeBoardBatchImport(userId, plan.inputs, { ...plan, sessionHash: sessionHash ?? null, principal: scopedPrincipal });
    }
    if (stagedImportAccounts.has(userId) || stagedImportAccounts.size >= maximumImportStages) throw importStagingBusy();
    stagedImportAccounts.add(userId);
    try { return await runStagedBoardBatch(userId, sessionHash, plan, signal, checkRequest, scopedPrincipal); }
    finally { stagedImportAccounts.delete(userId); }
  }

  const objectSnapshots = new Map();
  /** Une carte perd sa personne désignée sans nouvelle révision du tableau : tout ce qui se garde par révision s’oublie. */
  /** Un changement sans nouvelle révision : les autres fils et, avec cette transaction, les autres pods l’oublient aussi (pod-echo.mjs). */
  function forgetObjects(boardId) { objectSnapshots.delete(boardId); onObjectsForgotten?.(boardId); db.tellPods?.('objects', boardId); }
  const tableLayoutsByScene = new WeakMap();
  /** Les lignes que `visitorObjectProjection` donnerait objet par objet : verrous et surlignages se lisent une seule fois, sans relire les images. */
  function* visitorObjects(boardId, contribution) {
    const highlights = new Map(statement.boardHighlights.all(boardId).map(row => [row.id, row]));
    const holds = contribution && new Map(statement.boardHolds.all(boardId).map(({ id, generation }) => [id, generation]));
    for (const { id, ...row } of statement.visitorObjects.iterate({ boardId })) {
      const highlight = highlights.get(id);
      row.text_highlight = highlight?.generation === row.created_revision ? highlight.payload : null;
      if (!contribution) row.facilitator_locked = row.linked = 0;
      else if (!row.facilitator_locked && holds.get(id) === row.created_revision && JSON.parse(row.payload).locked === true) row.facilitator_locked = 1;
      yield row;
    }
  }

  function snapshotObjects(board) {
    const cached = objectSnapshots.get(board.id);
    if (cached?.revision === board.revision) return cached.objects;
    const rows = statement.boardObjects.all(board.id);
    const assignments = new Map(cardAssignees.list(board.id).map(({ objectId, assigneeId }) => [objectId, assigneeId]));
    const objects = rows.map(({ payload }) => {
      const object = stripCardAssignee(JSON.parse(payload));
      const assigneeId = assignments.get(object.id);
      return assigneeId && object.type === 'card' ? { ...object, cardAssigneeId: assigneeId } : object;
    });
    objectSnapshots.delete(board.id);
    if (rows.reduce((bytes, { payload }) => bytes + Buffer.byteLength(payload), assignments.size * 60) <= 6 * 1024 * 1024) {
      objectSnapshots.set(board.id, { revision: board.revision, objects });
      if (objectSnapshots.size > 4) objectSnapshots.delete(objectSnapshots.keys().next().value);
    }
    return objects;
  }

  const insertInvite = db.prepare('INSERT INTO board_invites (token_hash, board_id, role, expires_at) VALUES (?, ?, ?, ?)');
  const clearInvites = db.prepare('DELETE FROM board_invites WHERE expires_at <= ?');
  const useInvite = db.prepare('DELETE FROM board_invites WHERE token_hash = ?');
  const expireBoardInvites = db.prepare('DELETE FROM board_invites WHERE board_id = ?');
  const revokeBoardReadGrants = db.prepare('DELETE FROM board_read_grants WHERE board_id = ?');
  const activeBoardInvites = db.prepare(`SELECT token_hash, role, expires_at FROM board_invites
    WHERE board_id = ? AND expires_at > ? ORDER BY token_hash`);
  const roleLevels = new Map([['viewer', 1], ['commenter', 2], ['editor', 3], ['owner', 4]]);
  const accessRequests = createAccessRequests(db, {
    requireBoard: requireBoardWithSso, transaction, updateMembership, roleLevels,
    canRequestBoard: (boardId, userId) => organizations.canJoinBoard(boardId, userId),
    addressFor: (boardId, userId, email) => addressReader(organizations.boardScope(boardId)?.organization_id, userId)(email),
    ssoVisibilityFor: organizationSsoGate ? ssoVisibilityFor : undefined,
    canSubmit(boardId, userId, principal) {
      if (!organizationSsoGate) return true;
      const organizationId = organizations.boardScope(boardId)?.organization_id ?? null;
      return organizationSsoDecision(organizationId, userId, principal).allowed;
    },
  });
  const boardGroupGrants = createBoardGroupGrants(db, { roleLevels });
  const spaceGroupGrants = createSpaceGroupGrants(db, { roleLevels });
  const organizations = createOrganizations(db, {
    transaction, roleLevels, projectMember, projectGroupRevocations,
    audit: organizationAudit, boardGroupGrants, spaceGroupGrants, administrators, suspended, memberRules: organizationId => organizationMemberRules.current(organizationId), joinRegister: createJoinRegister(db, () => spaceOpeningsInstalled),
    ssoVisibilityFor: organizationSsoGate ? ssoVisibilityFor : undefined, requireOrganizationSso, now: archiveNow,
    mayCreateSpace: userId => applicationRules.allowsSpaceCreation(userId),
  });
  const generalAccess = createGeneralAccess(db, {
    accountsEnabled: generalAccessAccounts, transaction, requireBoard: requireBoardWithSso, access, requireOrganizationSso, accountActive,
    boardScope: boardId => organizations.boardScope(boardId), canJoinBoard: (boardId, userId) => organizations.canJoinFreely(boardId, userId),
    updateMembership, roleLevels, recordEvent: recordBoardEvent, missingBoard,
    entered: (boardId, userId) => noticeArrival(boardId, 'board-entered', userId),
  });
  const processKey = createProcessKeys(processSecret);
  const spaceMoveReceipts = createBoardSpaceMoveReceipts(db, processKey('space-move'));
  const noteClusterReceipts = createNoteClusterReceipts(db, 'manual', processKey('note-clusters'));
  const noteColorClusterReceipts = createNoteClusterReceipts(db, 'color', processKey('note-clusters:color'));
  const noteTagClusterReceipts = createNoteClusterReceipts(db, 'tags', processKey('note-clusters:tags'));
  const noteAuthorClusterReceipts = createNoteClusterReceipts(db, 'authors', processKey('note-clusters:authors'));
  const noteKeywordClusterReceipts = createNoteClusterReceipts(db, 'keywords', processKey('note-clusters:keywords'));
  const noteThemeClusterReceipts = createNoteClusterReceipts(db, 'themes', processKey('note-clusters:themes'));
  const noteAuthorAttribution = createNoteAuthorAttribution(db, {
    activeName: (boardId, authorId) => access(boardId, authorId) ? statement.authorName.get(authorId)?.name : undefined,
  });
  const noteLastEditor = createNoteLastEditor(db, (boardId, authorId) =>
    accountActive(authorId) && access(boardId, authorId) ? statement.authorName.get(authorId)?.name : undefined, processKey('note-last-editor'));
  const clusterComment = db.prepare(`SELECT 1 FROM comments c LEFT JOIN comment_revisions r ON r.comment_id = c.id
    WHERE c.board_id = ? AND c.object_id IN (SELECT value FROM json_each(?)) AND r.deleted_at IS NULL LIMIT 1`);
  const clusterObjectLinks = db.prepare(`WITH targets AS (SELECT value FROM json_each(?))
    SELECT 1 FROM board_objects WHERE board_id = ? AND deleted = 0 AND (
      json_extract(payload, '$.fromId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.toId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeTargetId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.checkboxId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.andCheckboxId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.checkedTargetId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.uncheckedTargetId') IN (SELECT value FROM targets)
    ) LIMIT 1`);
  const clusterLocalSyncedCopies = db.prepare(`SELECT /* board ?0 */ 1 FROM board_synced_copies copy
    JOIN board_objects source ON source.board_id = copy.source_board_id AND source.id = copy.source_object_id
      AND source.created_revision = copy.source_generation AND source.deleted = 0
    JOIN board_objects target ON target.board_id = copy.board_id AND target.id = copy.id
      AND target.created_revision = copy.revision AND target.deleted = 0
    WHERE copy.source_board_id = ? AND copy.board_id = copy.source_board_id
      AND copy.source_object_id IN (SELECT value FROM json_each(?)) LIMIT 1`);

  function clusterObjectsReferenced(boardId, ids) {
    const targets = JSON.stringify(ids);
    return Boolean(clusterObjectLinks.get(targets, boardId) || clusterComment.get(boardId, targets) || clusterLocalSyncedCopies.get(boardId, targets));
  }

  const connectorStepReceipts = createConnectorStepReceipts(db);
  /** `lines` : les liaisons comptent aussi ; un objet relié qui change de type les garde. */
  const objectLinks = (lines, chosen = '1', limit = ' LIMIT 1') => db.prepare(`WITH targets AS (SELECT value FROM json_each(@targets))
    SELECT ${chosen} FROM board_objects WHERE board_id = @boardId AND deleted = 0
      AND id NOT IN (SELECT value FROM json_each(@excluded)) AND (
      ${lines ? `json_extract(payload, '$.fromId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.toId') IN (SELECT value FROM targets) OR` : ''}
      json_extract(payload, '$.mindMapParentId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeTargetId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.checkboxId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.andCheckboxId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.checkedTargetId') IN (SELECT value FROM targets) OR
      json_extract(payload, '$.prototypeBranch.uncheckedTargetId') IN (SELECT value FROM targets) OR
      (@structures = 1 AND (
        json_extract(payload, '$.frameParentId') IN (SELECT value FROM targets) OR
        json_extract(payload, '$.cardMirrorOf') IN (SELECT value FROM targets)
      ))
    )${limit}`);
  const externalObjectLinks = objectLinks(true);
  const linkFields = ['fromId', 'toId', 'mindMapParentId', 'prototypeTargetId', 'prototypeBranch.checkboxId', 'prototypeBranch.andCheckboxId', 'prototypeBranch.checkedTargetId', 'prototypeBranch.uncheckedTargetId', 'frameParentId', 'cardMirrorOf'];
  /** Les mêmes liens, tous, lus en une fois : `field0`, `field1`… */
  const allExternalLinks = objectLinks(true, linkFields.map((field, index) => `json_extract(payload, '$.${field}') AS field${index}`).join(', '), '');
  const commentedAmong = db.prepare(`SELECT DISTINCT c.object_id AS id FROM comments c LEFT JOIN comment_revisions r ON r.comment_id = c.id
    WHERE c.board_id = ? AND c.object_id IN (SELECT value FROM json_each(?)) AND r.deleted_at IS NULL`);
  const conversionLinks = objectLinks(false);
  const externalGroupMember = db.prepare(`SELECT 1 FROM board_objects WHERE board_id = ? AND deleted = 0
    AND id NOT IN (SELECT value FROM json_each(?))
    AND json_extract(payload, '$.groupId') IN (SELECT value FROM json_each(?)) LIMIT 1`);
  const externalGroups = db.prepare(`SELECT DISTINCT json_extract(payload, '$.groupId') AS groupId FROM board_objects WHERE board_id = ? AND deleted = 0
    AND id NOT IN (SELECT value FROM json_each(?)) AND json_extract(payload, '$.groupId') IN (SELECT value FROM json_each(?))`);
  const rankedParentArea = db.prepare(`SELECT 1 FROM board_presentation_sequences manifest JOIN json_each(manifest.frames) rank
    WHERE manifest.board_id = ? AND json_extract(rank.value, '$.id') = ? AND json_extract(rank.value, '$.generation') = ? LIMIT 1`);
  const pinnedClusterFrame = db.prepare(`SELECT 1 FROM board_presentation_outlines outline
    JOIN json_each(outline.steps) rank
    JOIN board_objects item ON item.board_id = outline.board_id AND item.id = json_extract(rank.value, '$.id')
      AND item.created_revision = json_extract(rank.value, '$.generation')
    WHERE outline.board_id = ? AND json_extract(rank.value, '$.kind') = 'frame'
      AND item.id IN (SELECT value FROM json_each(?)) LIMIT 1`);

  function requireUnpinnedClusterFrames(boardId, ids) {
    if (pinnedClusterFrame.get(boardId, JSON.stringify(ids))) {
      throw new RequestError(409, 'note_cluster_referenced', 'Retirez la zone du plan de présentation avant d’annuler le regroupement.');
    }
  }

  const gridCutProtectedMetadata = db.prepare(`WITH /* board @boardId */ targets AS (SELECT value AS id FROM json_each(@targets))
    SELECT 1 WHERE EXISTS (
      SELECT 1 FROM targets JOIN board_document_suggestions proposal ON proposal.board_id = @boardId AND proposal.object_id = targets.id
    ) OR EXISTS (
      SELECT 1 FROM board_presentation_sequences manifest JOIN json_each(manifest.frames) rank
      JOIN targets ON targets.id = json_extract(rank.value, '$.id')
      JOIN board_objects object ON object.board_id = manifest.board_id AND object.id = targets.id
        AND object.created_revision = json_extract(rank.value, '$.generation') AND object.deleted = 0
      WHERE manifest.board_id = @boardId
    ) OR (@protectReactions AND EXISTS (
      SELECT 1 FROM targets JOIN board_sticky_reactions reaction ON reaction.board_id = @boardId AND reaction.object_id = targets.id
      JOIN board_objects object ON object.board_id = reaction.board_id AND object.id = reaction.object_id
        AND object.created_revision = reaction.created_revision AND object.deleted = 0
    ))`);
  const copiedStep = db.prepare('SELECT 1 FROM board_synced_copies WHERE source_board_id = ? AND source_object_id = ? AND source_generation = ? LIMIT 1');
  const linkedStep = db.prepare(`SELECT 1 FROM board_synced_copies c JOIN board_objects target
    ON target.board_id = c.board_id AND target.id = c.id
    AND target.created_revision = c.revision AND target.deleted = 0
    WHERE c.source_board_id = ? AND c.source_object_id = ? AND c.source_generation = ? LIMIT 1`);
  const copiedAmong = db.prepare('SELECT 1 FROM board_synced_copies WHERE source_board_id = ? AND source_object_id IN (SELECT value FROM json_each(?)) LIMIT 1');
  /** Sans copie, le geste reste dans son tableau : lire la cible d’une copie fait attendre tous les autres. */
  const isLinkedStep = (boardId, objectId, generation) => Boolean(copiedStep.get(boardId, objectId, generation) && linkedStep.get(boardId, objectId, generation));

  function connectorStepObject(boardId, id, changed = connectorStepConflict) {
    const row = id && statement.objectById.get(boardId, id);
    if (!row || row.deleted) throw changed();
    const object = JSON.parse(row.payload);
    if (object.locked) throw new RequestError(409, 'object_locked', 'Le connecteur ou une de ses formes est verrouillé.');
    if (boardSyncedCopies.isLinked(boardId, id, row.created_revision)) throw syncedCopyReadOnly();
    return { object, generation: row.created_revision };
  }

  function applyConnectorStepWithinTransaction(board, userId, input) {
    const boardId = board.id;
    const previous = input.action === 'insert' ? undefined : connectorStepReceipts.previous(boardId, userId, input);
    const connector = connectorStepObject(boardId, previous?.connectorId ?? input.connectorId);
    const from = connectorStepObject(boardId, previous?.fromId ?? connector.object.fromId);
    const to = connectorStepObject(boardId, previous?.toId ?? connector.object.toId);
    if (input.action !== 'undo') {
      const reason = connectorStepReason(connector.object, from.object, to.object);
      if (reason) throw new RequestError(409, 'connector_step_incompatible', reason);
    }
    const endpoints = connectorStepEndpointAnchor(from.object, to.object);
    const before = connectorStepDigest(connector.object);
    if (previous) {
      if (previous.connectorGeneration !== connector.generation || previous.fromGeneration !== from.generation
        || previous.toGeneration !== to.generation || previous.endpoints !== endpoints
        || before !== (input.action === 'undo' ? previous.after : previous.before)) throw connectorStepConflict();
    } else if (input.observedRevision > board.revision || [connector, from, to].some(row => row.generation > input.observedRevision)
      || connectorStepAnchor(connector.object, from.object, to.object) !== input.anchor) throw connectorStepConflict();

    let operations;
    let state;
    if (input.action === 'undo') {
      const step = connectorStepObject(boardId, previous.stepId);
      const upstream = connectorStepObject(boardId, previous.upstreamId);
      if (step.generation !== previous.stepGeneration || upstream.generation !== previous.upstreamGeneration
        || connectorStepDigest(step.object) !== previous.stepDigest || connectorStepDigest(upstream.object) !== previous.upstreamDigest) {
        throw connectorStepConflict();
      }
      const removed = JSON.stringify([previous.stepId, previous.upstreamId]);
      if (externalObjectLinks.get({ targets: removed, boardId, excluded: JSON.stringify([previous.connectorId, previous.upstreamId]), structures: 0 })
        || clusterComment.get(boardId, removed)
        || isLinkedStep(boardId, previous.stepId, step.generation) || isLinkedStep(boardId, previous.upstreamId, upstream.generation)) {
        throw connectorStepConflict();
      }
      operations = [
        { id: input.requestId, kind: 'update', objectId: previous.connectorId, patch: previous.restore },
        { id: randomUUID(), kind: 'delete', objectId: previous.upstreamId, expectedCreatedRevision: upstream.generation },
        { id: randomUUID(), kind: 'delete', objectId: previous.stepId, expectedCreatedRevision: step.generation },
      ];
      state = { ...previous, action: input.action };
    } else {
      const stepId = randomUUID();
      const upstreamId = randomUUID();
      const plan = connectorStepPlan(connector.object, from.object, to.object, stepId, upstreamId, boardWord('step'));
      const { frameParentId } = from.object;
      if (frameParentId && frameParentId === to.object.frameParentId && areaHolds(boardId, frameParentId, plan.step)) {
        plan.step.frameParentId = frameParentId;
      }
      operations = [
        { id: input.requestId, kind: 'create', object: plan.step },
        { id: randomUUID(), kind: 'create', object: plan.upstream },
        { id: randomUUID(), kind: 'update', objectId: connector.object.id, patch: plan.redirect },
      ];
      state = { action: input.action, scope: input.draftScope, connectorId: connector.object.id, connectorGeneration: connector.generation,
        fromId: from.object.id, fromGeneration: from.generation, toId: to.object.id, toGeneration: to.generation, endpoints, before,
        after: connectorStepDigest({ ...connector.object, ...plan.redirect }), restore: plan.restore,
        stepId, stepGeneration: board.revision + 1, stepDigest: connectorStepDigest(plan.step),
        upstreamId, upstreamGeneration: board.revision + 2, upstreamDigest: connectorStepDigest(plan.upstream) };
    }
    const normalized = operations.map(operationInput);
    const result = writeOperationBatch(board, userId, normalized, input.requestId, input.draftScope);
    if (result.rejection) throw result.rejection;
    const saved = connectorStepObject(boardId, state.connectorId).object;
    if (connectorStepDigest(saved) !== (input.action === 'undo' ? state.before : state.after)) throw connectorStepConflict();
    const receipt = { requestId: input.requestId, connectorId: state.connectorId, stepId: state.stepId,
      lastRevision: result.revisions.at(-1) };
    connectorStepReceipts.record(boardId, userId, input, { ...state, receipt });
    const commits = normalized.map(({ expectedCreatedRevision, ...op }, index) => ({ op, userId, revision: result.revisions[index] }));
    return { receipt, commits };
  }

  function requireNoteClusterContext(boardId, userId, sessionHash, scope, time, principal) {
    requireCurrentSession(userId, sessionHash, time);
    const board = requireWriteBoard(boardId, userId, scope);
    const lease = requireOrganizationSso(board.organization_id, userId, principal);
    const authorization = JSON.stringify([board.organization_id, board.space_id, board.role, lease?.policyVersion ?? null]);
    return { board, authorization };
  }

  const notePartitionPolicy = {
    transaction, readSelection: clusterSelection, objectRow: (boardId, id) => statement.objectById.get(boardId, id),
    writeOperationBatch, objectsReferenced: clusterObjectsReferenced, requireContext: requireNoteClusterContext,
    requireCopy(board) {
      if (replicationRestricted(board)) {
        throw new RequestError(403, 'board_replication_restricted', 'La classification réserve la copie de contenu au propriétaire du tableau.');
      }
    },
    requireSceneBudget(boardId, created, positionGrowth) {
      const incomingBytes = created.reduce((bytes, object) => bytes + Buffer.byteLength(JSON.stringify(object)) + 1, 0);
      if (statement.attachmentPageSceneBytes.get(boardId).bytes + incomingBytes + positionGrowth > sceneExpansionLimit) {
        throw new RequestError(413, 'note_tag_cluster_scene_too_large', 'Le tableau dépasserait sa capacité avec ces copies. Réduisez la sélection.');
      }
    },
  };
  const noteTagClusters = createNotePartitionClusterCommands(noteTagClusterReceipts, { ...notePartitionPolicy,
    namespace: 'note-tag-cluster', planNotes: planNoteTagClusters, readSource: tagClusterSource });
  const noteAuthorClusters = createNotePartitionClusterCommands(noteAuthorClusterReceipts, { ...notePartitionPolicy,
    namespace: 'note-author-cluster',
    planNotes: (notes, options, authors) => planNoteAuthorClusters(notes, authors, options),
    readSource(boardId, selection) {
      const data = noteAuthorAttribution(boardId, selection);
      const evidence = selection.map(({ anchor: { id } }) => ({ id, attribution: data.get(id) }));
      return { data, evidence };
    },
    readOptions: ({ publishNames }) => ({ publishNames }),
    requirePlan(board, options, { groups }) {
      if (options.publishNames && groups.some(({ kind }) => kind === 'active')) notePartitionPolicy.requireCopy(board);
    },
  });
  const noteKeywordClusters = createNotePartitionClusterCommands(noteKeywordClusterReceipts, { ...notePartitionPolicy,
    namespace: 'note-keyword-cluster', planNotes: planNoteKeywordClusters, dispatchPlan: keywordPlanner?.plan,
    checkPlanCapacity: keywordPlanner?.checkCapacity,
    readSource(_boardId, selection) {
      return { evidence: selection.map(({ anchor, object }) => ({ id: anchor.id, text: object.text ?? '' })) };
    },
    requirePlan(board, _options, { groups }) {
      if (groups.some(({ keyword }) => keyword !== null)) notePartitionPolicy.requireCopy(board);
    },
  });

  const placedObjects = db.prepare(`SELECT id, json_extract(payload, '$.type') AS type, json_extract(payload, '$.x') AS x, json_extract(payload, '$.y') AS y,
    json_extract(payload, '$.w') AS w, json_extract(payload, '$.h') AS h FROM board_objects WHERE board_id = ? AND deleted = 0`);
  const copyNeighbours = db.prepare(`SELECT id, json_extract(payload, '$.type') AS type, json_extract(payload, '$.x') AS x, json_extract(payload, '$.y') AS y,
    json_extract(payload, '$.w') AS w, json_extract(payload, '$.h') AS h, json_extract(payload, '$.opacity') AS opacity, json_extract(payload, '$.rotation') AS rotation,
    json_extract(payload, '$.rotationActive') AS active, json_extract(payload, '$.turned') AS turned FROM board_objects WHERE board_id = ? AND deleted = 0`);
  const flagged = value => value === true || value === 1 || value === 'true';
  /** Ce qu’une copie ne doit pas couvrir, tel que la page le voit : angle et transparence compris. */
  const neighbours = boardId => copyNeighbours.all(boardId).map(({ active, turned, opacity, rotation, ...row }) => ({ ...row, rotation: rotation === null ? null : Number(rotation), rotationActive: flagged(active), turned: flagged(turned), ...(opacity !== null && { opacity: Number(opacity) }) }));
  const noteThemeClusters = createNotePartitionClusterCommands(noteThemeClusterReceipts, { ...notePartitionPolicy,
    namespace: 'note-theme-cluster', planNotes: planNoteThemeClusters, readOptions: ({ groups }) => ({ groups }),
    readSource(boardId, selection) {
      const chosen = new Set(selection.map(({ anchor }) => anchor.id));
      // Le reste du tableau ne fait que repousser les zones : il peut changer sans invalider la proposition.
      const data = placedObjects.all(boardId).filter(({ id, type, x, y, w, h }) => !chosen.has(id) && !['connector', 'line', 'arrow'].includes(type) && [x, y, w, h].every(Number.isFinite));
      return { data, evidence: selection.map(({ anchor, object }) => ({ id: anchor.id, text: object.text ?? '' })) };
    },
    requirePlan: notePartitionPolicy.requireCopy,
  });

  function clusterSelection(boardId, noteIds) {
    return noteIds.map(id => {
      const row = statement.objectById.get(boardId, id);
      if (!row || row.deleted) throw noteClusterChanged();
      const object = JSON.parse(row.payload);
      if (inGrid(boardId, object)) throw gridAreaManaged();
      return { object, anchor: { id, generation: row.created_revision, x: object.x, y: object.y, w: object.w, h: object.h,
        parentId: object.frameParentId ?? null, groupId: object.groupId ?? null, type: object.type, locked: Boolean(object.locked) } };
    });
  }

  function manualClusterSelection(boardId, noteIds, parentArea, contextBlocked) {
    if (!parentArea) return clusterSelection(boardId, noteIds);
    if (privateWorkshop.isActive(boardId)) throw frameDropPrivateWorkshop();
    if (contextBlocked) {
      throw new RequestError(409, 'parent_area_workshop', 'Terminez la présentation ou les sous-groupes pour modifier cette zone.');
    }
    const selection = clusterSelection(boardId, noteIds);
    frameHierarchy.requireWholeGroups(boardId, selection.map(({ object }) => object));
    const selected = new Set(noteIds);
    let members = selection.length;
    for (const { object, anchor } of selection) {
      checkMember(object, anchor.generation);
      // Include even empty branches so neither tokens nor receipts cross over to the legacy command.
      anchor.descendants = frameHierarchy.parentAreaDescendants(boardId, object);
      if (anchor.descendants.some(({ id }) => selected.has(id))) throw noteClusterChanged();
      members += anchor.descendants.length;
      if (members > maximumClusterNotes) {
        throw new RequestError(409, 'frame_hierarchy_limit', phrase('Choisissez jusqu’à {max} objets à la fois.', { max: maximumClusterNotes }));
      }
      for (const child of anchor.descendants) checkMember(child, child.generation);
    }
    return selection;

    function checkMember(object, generation) {
      facilitatorLocks.requireMutable(boardId, object.id);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      if (object.gridArea) throw gridAreaManaged();
      if (shapeRotationDegrees(object)) throw noteClusterChanged();
      if (boardSyncedCopies.isLinked(boardId, object.id, generation)) throw syncedCopyReadOnly();
      if (object.type === 'frame' && frameStages.hasPreparedFrame(boardId, object.id)) throw frameStageProtected();
    }
  }

  function manualClusterFrame(boardId, selection, frameId, title, parentArea) {
    const { frame } = planNoteCluster(selection.map(({ object }) => object), { frameId, title, parentArea });
    if (parentArea && !imageSizeWithinCanvas(frame, boardCanvasBounds.read(boardId).bounds)) {
      throw new RequestError(409, 'parent_area_out_of_bounds', 'La nouvelle zone doit tenir en entier dans le canevas.');
    }
    return frame;
  }

  function prepareManualCluster(boardId, userId, hash, input, authorization, principal, contextBlocked) {
    const { requestId, draftScope, title, noteIds, parentArea, addToOutline } = input;
    if (statement.objectById.get(boardId, requestId)) throw noteClusterChanged();
    const selection = manualClusterSelection(boardId, noteIds, parentArea, contextBlocked);
    const binding = [boardId, userId, hash, draftScope, requestId, title, authorization, selection.map(({ anchor }) => anchor)];
    const outline = addToOutline && presentationOutline.prepareParentArea(boardId, userId, input, principal, contextBlocked);
    if (outline) binding.push({ addToOutline, version: outline.version });
    return { selection, binding, outline };
  }

  function clusterUpdates(selection, parentFor) {
    return selection.map(({ anchor }) => operationInput({ id: randomUUID(), kind: 'update', objectId: anchor.id,
      patch: { frameParentId: parentFor(anchor.id) }, expectedFrameLayout: { x: anchor.x, y: anchor.y, parentId: anchor.parentId } }));
  }

  function saveClusterAction(board, userId, action, input, frame, selection, operations, parentArea = input.parentArea, previousParents = {}) {
    const result = writeOperationBatch(board, userId, operations, `note-cluster-${input.requestId}`, input.draftScope);
    if (result.rejection) return result;
    if (result.duplicate) throw noteClusterChanged();
    const { revisions } = result;
    const receipt = { requestId: input.requestId, frameId: frame.id, firstRevision: revisions[0], lastRevision: revisions.at(-1) };
    const undone = action === 'undo';
    // Zone d’où vient chaque objet, pour l’y rendre à l’annulation.
    const parents = Object.fromEntries(selection.flatMap(({ anchor }) => !undone && anchor.parentId !== null ? [[anchor.id, anchor.parentId]] : []));
    noteClusterReceipts.record(board.id, userId, action, input, { action, draftScope: input.draftScope, frame, receipt, parentArea,
      ...(Object.keys(parents).length && { parents }),
      notes: selection.map(({ anchor }) => ({ ...anchor, parentId: undone ? previousParents[anchor.id] ?? null : frame.id })) });
    return { receipt, commits: clusterCommits(operations, userId, revisions[0]), parentArea };
  }

  function colorClusterAnchorDigest(selection, placements) {
    return noteClusterLayoutDigest(clusterAnchors(selection, placements));
  }

  function colorClusterFills(selection) {
    return selection.map(({ anchor, object }) => [anchor.id, object.fill ?? object.color ?? null]);
  }

  function colorClusterFillDigest(selection) {
    return createHash('sha256').update(signature(colorClusterFills(selection))).digest('hex');
  }

  function colorClusterBinding(boardId, userId, hash, { draftScope, requestId, noteIds, titles }, selection, authorization) {
    return [boardId, userId, hash, draftScope, requestId, noteIds, titles, authorization, clusterAnchors(selection), colorClusterFills(selection)];
  }

  function checkedColorClusterPlan(boardId, selection, { requestId, titles }) {
    const notes = selection.map(({ object }) => object);
    const requested = titles ?? colorClusterGroups(notes).map(({ color }, index) => ({ color, title: boardWord('groupTitle', { number: index + 1 }) }));
    const plan = planNoteColorClusters(notes, { requestId, titles: requested });
    if (plan.groups.some(({ frame }) => statement.objectById.get(boardId, frame.id))) throw noteClusterChanged();
    return plan;
  }

  function saveColorClusterAction(board, userId, action, input, { groups, original, selection, placements, operations, fillDigest }) {
    const result = writeOperationBatch(board, userId, operations, `note-color-cluster-${input.requestId}`, input.draftScope);
    if (result.rejection) return result;
    if (result.duplicate) throw noteClusterChanged();
    const { revisions } = result;
    const frameIds = groups.map(({ frame }) => frame.id);
    const receipt = { requestId: input.requestId, frameId: frameIds[0], frameIds, firstRevision: revisions[0], lastRevision: revisions.at(-1) };
    noteColorClusterReceipts.record(board.id, userId, action, input, { action, draftScope: input.draftScope, groups, original, receipt,
      selectionDigest: colorClusterAnchorDigest(selection, placements), fillDigest });
    return { receipt, commits: clusterCommits(operations, userId, revisions[0]) };
  }

  function putNoteColorClusters(board, userId, action, input, selection, { groups, notes }) {
    const operations = [...groups.map(({ frame }) => ({ id: randomUUID(), kind: 'create', object: frame })), ...clusterPositionOperations(selection, notes)];
    const original = notes.map(({ id, before: { x, y, parentId = null } }) => ({ id, x, y, parentId }));
    const byId = new Map(selection.map(item => [item.anchor.id, item]));
    const ordered = original.map(({ id }) => byId.get(id));
    return saveColorClusterAction(board, userId, action, input, { groups, original, selection: ordered, placements: notes, operations,
      fillDigest: colorClusterFillDigest(ordered) });
  }

  function takeNoteColorClustersApart(board, userId, input, selection, previous) {
    const removed = previous.groups.map(({ frame }, index) => {
      const row = statement.objectById.get(board.id, frame.id);
      if (!row || row.deleted || row.created_revision !== previous.receipt.firstRevision + index ||
        signature(JSON.parse(row.payload)) !== signature(frame)) throw noteClusterChanged();
      return { id: randomUUID(), kind: 'delete', objectId: frame.id, expectedCreatedRevision: row.created_revision };
    });
    requireUnpinnedClusterFrames(board.id, previous.receipt.frameIds);
    if (clusterObjectsReferenced(board.id, previous.receipt.frameIds)) {
      throw new RequestError(409, 'note_cluster_referenced', 'Une zone est utilisée par un lien, un connecteur ou un commentaire. Retirez cette référence avant d’annuler le regroupement.');
    }
    const operations = [...clusterPositionOperations(selection, previous.original), ...removed];
    return saveColorClusterAction(board, userId, 'undo', input, { groups: previous.groups, original: previous.original, selection,
      placements: previous.original, operations, fillDigest: previous.fillDigest });
  }

  function ownedBoardForMove(boardId, userId, sessionHash, time, scope, principal) {
    requireCurrentSession(userId, sessionHash, time);
    const board = scope === undefined ? requireBoard(boardId, userId) : requireWriteBoard(boardId, userId, scope);
    if (board.role !== 'owner' || board.owner_id !== userId) throw forbidden();
    if (!organizations.canJoinBoard(boardId, userId)) throw missingBoard();
    requireOrganizationSso(board.organization_id, userId, movePrincipal(sessionHash, principal));
    return board;
  }

  const movePrincipal = (sessionHash, principal) => principal?.sessionHash === sessionHash ? principal : undefined;

  /** Quitter l’espace vaut une copie au dehors : la même classification l’interdit, au propriétaire du tableau aussi, comme pour un modèle. */
  const confinedBoard = board => Boolean(board.organization_id) && boardClassification.label(board.id, board.organization_id)?.restrictReplication === true;

  function boardMoveTarget(board, userId, sessionHash, spaceId, principal) {
    const destination = organizations.boardMoveTarget(board, userId, spaceId, { confined: confinedBoard(board) });
    if (organizations.spaceOrganization(destination.id) !== board.organization_id) requireOrganizationSso(organizations.spaceOrganization(destination.id), userId, movePrincipal(sessionHash, principal));
    return destination;
  }

  /** Niveau de classification d’un tableau personnel qui entre dans un salon : celui que le salon donne aux nouveaux. */
  function enteringClassification(spaceId, organizationId) {
    const { overrideId, organizationDefaultId, labels, catalogVersion, version } = boardClassification.spaceDefault(spaceId, organizationId);
    return { version, catalogVersion, labels, labelId: overrideId ?? organizationDefaultId };
  }

  function inspectBoardMove(board, destination, binding, version, time) {
    const plan = organizations.planBoardMove(board, destination);
    const entering = !board.organization_id || plan.leaving;
    const state = !entering ? boardClassification.read(board.id, board.organization_id) : enteringClassification(destination.id, plan.organizationId);
    const assigned = state.labels.find(label => label.id === state.labelId) ?? null;
    const manual = state.automatic ? state.labels.find(label => label.id === state.automatic.baseLabelId) ?? null : assigned;
    const effective = classificationWithFloor(assigned, manual);
    const summary = label => label && { id: label.id, name: label.name, color: label.color,
      ...(label.restrictReplication && { restrictReplication: true }) };
    const classification = { effective: summary(effective), manual: summary(manual) };
    const invitations = activeBoardInvites.all(board.id, time);
    const syncedCopiesToCut = !entering ? 0 : boardSyncedCopies.outerCount(board.id);
    const basis = [binding, version, syncedCopiesToCut, plan.source, destination, plan.rows, plan.destinationActiveBoards, plan.organizationFull, classification,
      state.version, state.catalogVersion, state.labelId, state.automatic?.baseLabelId ?? null, invitations];
    return { plan, basis, classification, syncedCopiesToCut,
      invitationsToExpire: invitations.filter(({ token_hash: token }) => !token.startsWith('general:')).length,
      closesGeneralAccess: invitations.some(({ token_hash: token }) => token.startsWith('general:')) };
  }

  function boardMoveBinding(board, userId, sessionHash, destinationId) {
    return [board.id, organizations.spaceOrganization(destinationId), userId, sessionHash, board.draft_scope, destinationId];
  }

  const boardArchive = createBoardArchive(db, transaction, archiveNow, organizationSsoGate ? ssoVisibilityFor : undefined,
    (boardId, userId) => organizations.archivedBoardSpace(boardId, userId));
  /** Partagé par l’archivage du propriétaire et l’annulation d’un import en masse ; les droits sont vérifiés avant l’appel. */
  function archiveBoardRows(boardId, ownerId, actorId) {
    facilitatorLocks.requireArchiveAllowed(boardId);
    const archivedAt = archiveNow();
    const time = new Date(archivedAt).toISOString();
    const assignmentRecipients = notifications.cardAssignmentBoardRecipients(boardId);
    statement.archiveBoard.run(time, boardId);
    boardGroupGrants.clearBoard(boardId);
    boardArchive.mark(boardId, ownerId, archivedAt);
    librarySearch.removeBoard(boardId);
    deletedObjects.clearBoard(boardId);
    const recipients = clearArchivedBoardState(boardId);
    recordBoardEvent(boardId, 'board.archived', actorId, { ...(actorId !== ownerId && { subjectId: ownerId }), createdAt: time });
    return assignmentRecipients.length ? [...new Set([...recipients, ...assignmentRecipients])] : recipients;
  }
  const muralBulkImport = createMuralBulkImport(db, {
    transaction, requireOwner: requireOrganizationOwnerWithSso, requireCurrentSession, accountActive, organizations, now: archiveNow,
    spacePeople: spaceId => spaceGroupGrants.roster(spaceId),
    createFilledBoard,
    archiveBoard: archiveBoardRows,
  });
  const boardRetention = createBoardRetention(db, { transaction, requireAdministrator: requireOrganizationAdministratorWithSso, requireOwner: requireOrganizationOwnerWithSso,
    isOwner: (organizationId, userId) => organizations.roleOf(organizationId, userId) === 'owner', requireCurrentSession,
    audit: organizationAudit, now: archiveNow, key: processKey('retention') });
  const groupMember = db.prepare('SELECT 1 FROM scim_group_members WHERE group_id = ? AND user_id = ? LIMIT 1');
  const organizationAdministrators = createOrganizationAdministrators(db, {
    transaction, installed: () => administrationInstalled, organizations, audit: organizationAudit, accountActive, requireCurrentSession, now: archiveNow,
    forgetBoardLinks: (organizationId, userId) => boardInviters.forgetMember(organizationId, userId),
    ownerReady: (organizationId, userId) => organizationSsoOwnerReady(db, readGrantSsoPolicies, organizationId, userId),
  });
  const organizationFilePolicy = createOrganizationFilePolicy(db, {
    transaction, installed: () => administrationInstalled, organizations, requireCurrentSession, recordEvent: organizationAudit.record,
  });
  const organizationMemberRules = createOrganizationMemberRules(db, {
    transaction, requireMembership: organizations.requireMembership, requireCurrentSession, recordEvent: organizationAudit.record,
    invitesClosed: organizationId => boardInviters.forgetSpace(organizationId),
  });
  const organizationColorPalette = createOrganizationColorPalette(db, {
    transaction, installed: () => administrationInstalled, organizations, requireCurrentSession, requireBoard: requireBoardWithSso, canEdit, recordEvent: organizationAudit.record,
  });
  const spaceOpenings = createSpaceOpenings(db, {
    transaction, installed: () => spaceOpeningsInstalled, organizations, audit: organizationAudit, accountActive, requireCurrentSession, now: archiveNow,
    organizationVisible: (organizationId, principal) => organizationSsoDecision(organizationId, principal.accountId, principal)?.allowed !== false,
  });
  const organizationInvites = createOrganizationInvites(db, { transaction, organizations, audit: organizationAudit });
  const expirePersonalInvites = db.prepare(`DELETE FROM board_invites WHERE board_id = ? AND ${personalInvite}`);
  const expireOwnerInvites = db.prepare(`DELETE FROM board_invites WHERE board_id IN (SELECT id FROM boards WHERE owner_id = ?) AND ${personalInvite}`);
  const organizationSuspensions = createOrganizationSuspensions(db, {
    transaction, installed: () => administrationInstalled, suspended, organizations, audit: organizationAudit, requireCurrentSession, receipts: spaceMoveReceipts, projectMember, now: archiveNow,
    organizationVisible: (organizationId, principal) => organizationSsoDecision(organizationId, principal.accountId, principal)?.allowed !== false,
    /** Le tableau reste à la personne ; la ligne qui le lui ouvre et tout ce qu’elle a ouvert vers l’extérieur partent. */
    closeOwnedBoard(boardId, ownerId) {
      statement.demoteOwner.run(boardId, ownerId);
      projectMember(boardId, ownerId, null);
      expirePersonalInvites.run(boardId);
      revokeBoardReadGrants.run(boardId);
      visitorLinks.revokeBoard(boardId);
      activityAudience.revokeBoard(boardId);
      accessRequests.discardBoard(boardId);
    },
  });
  const roomNotes = createRoomNotes(db, { transaction, requireCurrentSession, requireVisibleSpace: organizations.requireVisibleSpace });
  const organizationDepartures = createOrganizationDepartures(db, {
    transaction, organizations, roomNotes, roleLevels, spaceGroupGrants, frameStages, receipts: spaceMoveReceipts, audit: organizationAudit, accountActive, requireCurrentSession, now: archiveNow,
    /** Mêmes effets qu’un déplacement : les liens d’invitation en attente expirent. */
    boardMoved(board, previousSpaceId, actorId, createdAt) {
      expireBoardInvites.run(board.id);
      recordBoardEvent(board.id, 'board.moved', actorId, { previousSpaceId, createdAt });
    },
    /** Départ d’un propriétaire : le tableau change de mains, sans rien lui laisser, et tout lien vers l’extérieur s’arrête. */
    transferBoard(boardId, fromId, toId, time, actorId = fromId) {
      const { role: previousRole = null } = statement.memberRole.get(boardId, toId) ?? {};
      statement.demoteOwner.run(boardId, fromId);
      projectMember(boardId, fromId, null);
      projectMember(boardId, toId, 'owner');
      notifications.discardNotice(boardId, 'facilitator', toId);
      facilitation.transfer(boardId, [fromId, toId], () => {
        statement.changeOwner.run(toId, boardId);
        statement.recordOwnershipTransfer.run(boardId, fromId, toId, time);
      });
      statement.changeArchiveOwner.run(toId, boardId);
      expireBoardInvites.run(boardId);
      revokeBoardReadGrants.run(boardId);
      visitorLinks.revokeBoard(boardId);
      activityAudience.revokeBoard(boardId);
      accessRequests.discardBoard(boardId);
      recordBoardEvent(boardId, 'board.ownership.transferred', actorId, { subjectId: toId, previousRole, role: 'owner', createdAt: time });
    },
  });
  const boardSyncedCopies = createBoardSyncedCopies(db);
  const syncedTablePresentation = createSyncedTablePresentations(db);
  const tableSharedViews = createBoardTableSharedViews(db);
  const syncedCopyValidatorKey = processKey('synced-copy');

  function replicationRestricted(board) {
    return board.role !== 'owner' && board.organization_id && boardClassification.label(board.id, board.organization_id)?.restrictReplication === true;
  }

  function digestCopyFormat(format) {
    return format ? createHash('sha256').update(signature(format)).digest('hex') : null;
  }

  const competingObjectChanges = prepareCompetingWrites(db);
  const requireSeen = createSeenWrites(db);
  /** Ce que voyait l’auteur de l’écriture en cours (seen-writes.mjs). */
  let seenWrites;
  const activeManagedNote = prepareActiveManagedNote(db, boardNoteGrantNow);
  const visitorConnectorAnchorInUse = db.prepare(`SELECT 1 FROM board_objects connector
    JOIN board_visitor_operations creation ON creation.board_id = connector.board_id AND creation.revision = connector.created_revision
      AND creation.object_id = connector.id
    WHERE connector.board_id = :boardId AND connector.deleted = 0 AND json_extract(connector.payload, '$.type') = 'connector'
      AND json_extract(creation.payload, '$.visitorObjectType') = 'connector'
      AND (json_extract(connector.payload, '$.fromId') = :objectId OR json_extract(connector.payload, '$.toId') = :objectId)
    LIMIT 1`);
  const visitorConnectorCreation = db.prepare(`SELECT 1 FROM board_visitor_operations
    WHERE board_id = ? AND revision = ? AND object_id = ? AND json_extract(payload, '$.visitorObjectType') = 'connector'`);
  const connectorAttachmentDigest = value => createHash('sha256').update(signature(value)).digest('hex');

  function attachmentTarget(boardId, objectId) {
    const target = connectorStepObject(boardId, objectId, connectorAttachmentChanged);
    facilitatorLocks.requireMutable(boardId, objectId);
    return target;
  }

  function attachmentProof(board, userId, requestId) {
    const row = statement.operationById.get(board.id, userId, requestId, board.draft_scope, requestId);
    if (!row) return null;
    const op = row.payload && JSON.parse(row.payload);
    const proof = op?.connectorAttachment;
    if (!proof || proof.scopeDigest !== connectorAttachmentDigest(board.draft_scope)) throw connectorAttachmentChanged();
    return { proof, connectorId: op.objectId, revision: row.revision };
  }

  function writeConnectorAttachment(board, userId, input) {
    const { id: boardId } = board;
    const { action, requestId, previousRequestId } = input;
    const requestDigest = connectorAttachmentDigest(input);
    const replay = attachmentProof(board, userId, requestId);
    if (replay) {
      if (replay.proof.requestDigest !== requestDigest) throw connectorAttachmentChanged();
      return { receipt: { requestId, connectorId: replay.connectorId, revision: replay.revision } };
    }

    const previous = previousRequestId ? attachmentProof(board, userId, previousRequestId) : undefined;
    if (previousRequestId && (!previous || (action === 'undo') === (previous.proof.action === 'undo')
      || statement.connectorAttachmentContinued.get(boardId, userId, previousRequestId))) throw connectorAttachmentChanged();
    const connectorId = previous?.connectorId ?? input.connectorId;
    const link = attachmentTarget(boardId, connectorId);
    const connector = link.object;
    if (visitorConnectorCreation.get(boardId, link.generation, connectorId)) throw connectorAttachmentChanged();
    const ids = previous?.proof.ids ?? [connector.fromId, connector.toId, input.destinationId];
    if (ids.some(id => !id || id === connectorId) || new Set(ids).size !== 3) throw connectorAttachmentChanged();
    const targets = ids.map(id => attachmentTarget(boardId, id));
    const resolved = new Map(targets.map(({ object }) => [object.id, object]));
    const from = resolved.get(connector.fromId);
    const to = resolved.get(connector.toId);
    if (!connectorAttachmentEligible(connector, from, to) || targets.some(({ object }) => !connectorAttachmentShape(object))) {
      throw connectorAttachmentChanged();
    }
    const forms = targets.map(({ object }) => object);
    const generations = [link, ...targets].map(({ generation }) => generation);
    const current = connectorAttachmentAnchor(connector, ...forms);
    const old = previous?.proof;
    if (old ? current !== old.afterAnchor || generations.some((generation, index) => generation !== old.generations[index])
      : current !== input.anchor || input.observedRevision > board.revision || generations.some(generation => generation > input.observedRevision)) {
      throw connectorAttachmentChanged();
    }
    const { before, after } = old ? { before: old.after, after: old.before }
      : connectorAttachmentPatch(connector, from, to, resolved.get(input.destinationId), input.end);
    const op = operationInput({ id: requestId, kind: 'update', objectId: connectorId, patch: after });
    const afterAnchor = connectorAttachmentAnchor({ ...connector, ...op.patch }, ...forms);
    const proof = { action, requestDigest, scopeDigest: connectorAttachmentDigest(board.draft_scope), ids, generations, before, after: op.patch, afterAnchor,
      ...(previousRequestId && { previousId: previousRequestId }) };
    const revision = board.revision + 1;
    const time = revisionTime();
    const { settled = [] } = writeWithGrids(board, userId, op, operationSignature({ ...op, connectorAttachment: proof }), revision, time, { requireUnlocked: true }) ?? {};
    statement.updateRevision.run(settled.at(-1)?.revision ?? revision, time, boardId);
    return { receipt: { requestId, connectorId, revision }, commit: { op, userId, revision }, settled };
  }
  const changedConversionCodes = new Set(['object_conversion_changed', 'object_conversion_unavailable', 'object_conversion_note_dependencies', 'object_conversion_shape_dependencies',
    'object_conversion_note_reactions']);
  const conversionChanged = () => new RequestError(409, 'object_conversion_changed', 'L’objet a changé. Relisez la sélection avant de la convertir.');

  function requirePortableNoteForConversion(boardId, userId, object, generation, releases = []) {
    const reject = message => { throw new RequestError(409, 'object_conversion_note_dependencies', message); };
    const { id: objectId } = object;
    if (object.stickySketch !== undefined) reject('Retirez le croquis avant de convertir ce post-it.');
    if (object.tags?.length && !releases.includes('tags')) reject('Retirez les étiquettes avant de convertir ce post-it.');
    if (visitorComments.has(boardId, objectId, generation)) reject('Ce post-it contient une conversation avec des invités.');
    if (noteLastEditor.hasObjectBadge(boardId, objectId, generation)) reject('Masquez le badge de dernier éditeur avant de convertir ce post-it.');
    if (activeManagedNote(boardId, objectId, generation)) reject('Ce post-it est géré par un jeton de post-it actif.');
    if (visitorConnectorAnchorInUse.get({ boardId, objectId })) reject('Ce post-it sert d’extrémité à un connecteur créé par un invité.');
    // En dernier : la page ne demande de perdre les réactions que si rien d’autre n’empêche la conversion.
    if (!releases.includes('reactions') && stickyReactions.read(boardId, objectId, generation, userId, false).reactions.length) {
      if (!releases.length) reject('Ce post-it contient des réactions.');
      throw new RequestError(409, 'object_conversion_note_reactions', 'Ce post-it porte des réactions, que le nouveau type ne garde pas.');
    }
  }

  function convertBoardObject(boardId, userId, objectId, input, principal) {
    return transaction(() => {
      requireCurrentSession(userId, principal.sessionHash, Date.now());
      return convertObject(boardId, userId, objectId, input, principal);
    });
  }

  /** Annuler nomme les objets qui ne peuvent plus reprendre leur type : rien n’est écrit, la page redemande sans eux. */
  function convertBoardObjects(boardId, userId, inputs, principal) {
    return transaction(() => {
      requireCurrentSession(userId, principal.sessionHash, Date.now());
      const undoing = inputs.some(({ previousId }) => previousId);
      const refused = [];
      let refusal;
      const results = inputs.map(input => {
        try { return convertObject(boardId, userId, input.currentObject.id, input, principal); } catch (error) {
          if (!undoing || !changedConversionCodes.has(error.code)) throw error;
          refusal ??= error;
          refused.push(input.currentObject.id);
          return undefined;
        }
      });
      if (refusal) throw Object.assign(refusal, { objectIds: refused });
      return results;
    });
  }

  function convertObject(boardId, userId, objectId, input, principal) {
    const { requestId, draftScope, observedRevision, currentObject, currentFormat, target, previousId, releases, look, textSize, noteFormat } = input;
    const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
    if (privateWorkshop.isActive(boardId)) {
      throw new RequestError(409, 'object_conversion_private_workshop', 'Terminez l’atelier privé avant de convertir l’objet.');
    }
    if (objectId !== currentObject.id) throw invalid('La cible de la conversion est invalide.');
    const requestDigest = createHash('sha256').update(signature(input)).digest('hex');
    const recorded = statement.operationById.get(boardId, userId, requestId, draftScope, requestId);
    if (recorded) {
      const proof = recorded.payload && JSON.parse(recorded.payload).objectTypeConversion;
      if (proof?.requestDigest !== requestDigest) throw conversionChanged();
      return { receipt: { requestId, objectId, revision: recorded.revision, type: target } };
    }

    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted || row.created_revision > observedRevision || observedRevision > board.revision
      || board.revision - observedRevision > 2048) throw conversionChanged();
    const original = JSON.parse(row.payload);
    facilitatorLocks.requireMutable(boardId, objectId);
    if (original.locked) throw new RequestError(409, 'object_locked', 'Déverrouillez l’objet avant de le convertir.');
    const looks = look !== undefined;
    const reshaping = looks && target === original.type;
    if (!(reshaping ? isReshapableBoardObject(original) : isConvertibleBoardObject(original, looks) && !inGrid(boardId, original))
      || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)
      || boardSyncedCopies.isActiveOrigin(boardId, objectId, row.created_revision)) {
      throw new RequestError(409, 'object_conversion_unavailable', 'Sélectionnez un paragraphe, un post-it ou une forme simple autonome.');
    }
    const format = boardRichText.read(boardId, objectId, row.created_revision);
    if (objectSignature(original) !== objectSignature(currentObject) || !seesFormat(format, currentFormat)
      || competingObjectChanges({ boardId, objectId, revision: observedRevision, field: 'all' }, null)) throw conversionChanged();
    if (original.type === 'sticky') requirePortableNoteForConversion(boardId, userId, original, row.created_revision, releases);

    const shapeConversion = isConversionShapeType(original.type) || isConversionShapeType(target);
    if (shapeConversion) {
      if (!reshaping && isConversionShapeType(target) && !isShapeConversionSource(original)) {
        throw new RequestError(409, 'object_conversion_unavailable', 'Sélectionnez un paragraphe ou un post-it sans rotation pour le convertir.');
      }
      if (!previousId && workshopTools.isHidden(boardId, userId, 'shapes')) throw workshopToolRestriction();
      const ids = JSON.stringify([objectId]);
      if (!reshaping && (looks ? conversionLinks : externalObjectLinks).get({ targets: ids, boardId, excluded: ids, structures: 0 })) {
        throw new RequestError(409, 'object_conversion_shape_dependencies', 'Détachez les connecteurs ou interactions de cet objet avant de le convertir.');
      }
    }

    const scopeHash = createHash('sha256').update(draftScope).digest('hex');
    const digest = text => createHash('sha256').update(text).digest('hex');
    const stateDigest = object => digest(signature([object, format]));
    const contentDigest = object => digest(`[${objectSignature(object)},${signature(format)}]`);
    let shapeTargetConversion = isConversionShapeType(target);
    let shapeParagraphConversion = isConversionShapeType(original.type) && target === 'text';
    let style;
    if (previousId) {
      const previous = statement.operationById.get(boardId, userId, previousId, draftScope, previousId);
      const preceding = previous?.payload && JSON.parse(previous.payload);
      const proof = preceding?.objectTypeConversion;
      const priorType = proof?.sourceType ?? (preceding?.patch?.type === 'sticky' ? 'text' : 'sticky');
      shapeParagraphConversion = proof?.shapeParagraphDigest !== undefined || proof?.shapeParagraph === true;
      // Supprimé puis remis par la même personne, l’objet a une nouvelle création : son contenu, comparé juste après, dit s’il est resté le même.
      const same = row.created_revision === proof?.generation || statement.operationAtRevision.get(boardId, row.created_revision)?.user_id === userId;
      if (!proof || target !== priorType || preceding.objectId !== objectId || proof.scopeHash !== scopeHash || !same
        || preceding.patch.type !== original.type
        // La 1.0.5 n’a noté que l’objet entier, rang compris.
        || (proof.contentDigest === undefined ? !recordedStates(original).some(object => (proof.lookDigest ?? proof.shapeParagraphDigest ?? proof.afterDigest) === stateDigest(object)) : proof.contentDigest !== contentDigest(original))
        || (shapeParagraphConversion && original.type === 'text' && visibleTextBackground(boardId, objectId, row.created_revision))
        || statement.conversionContinued.get(boardId, userId, previousId)) throw conversionChanged();
      style = proof.inverseStyle;
      shapeTargetConversion = proof.shapeTargetConversion === true;
    } else if (shapeTargetConversion) style = formatAsShape(original, target, look);
    else if (shapeParagraphConversion) style = shapeParagraphStyle(original);
    else if (original.type === 'sticky') style = noteParagraphStyle(original);
    else if (shapeConversion) style = shapeNoteStyle(original);
    else style = paragraphNoteStyle(original);
    if (textSize !== undefined) style = { ...style, fontSize: textSize };
    if (noteFormat !== undefined) style = { ...style, ...noteFormatStyle(original, noteFormat) };
    const patch = { type: target, ...style };
    const next = { ...original, ...patch };
    const inverseStyle = {};
    for (const field of Object.keys(style)) {
      inverseStyle[field] = original[field] ?? (field === 'tags' ? [] : null);
      if (next[field] === null || (target !== 'sticky' && field === 'tags')) delete next[field];
    }
    const approved = boardObjectInput(next);
    // L’invité ne pourrait plus reprendre son connecteur si l’extrémité devenait un type qu’il ne relie pas.
    if (!reshaping && isVisitorConnectorAnchor(original) && !isVisitorConnectorAnchor(approved) && visitorConnectorAnchorInUse.get({ boardId, objectId })) {
      throw new RequestError(409, 'object_conversion_shape_dependencies', 'Cet objet sert d’extrémité à un connecteur créé par un invité.');
    }
    if (voting.leaves(boardId, original, approved)) {
      throw new RequestError(409, 'object_conversion_voting_open', 'Cet objet fait partie du vote en cours. Terminez le vote avant de changer son type.');
    }
    const op = { id: requestId, kind: 'update', objectId, patch };
    // Older binaries check afterDigest. They must reject inverses with the new style reset rules.
    const drawn = reshaping || [original, approved].some(object => isConversionShapeType(object.type) && !isPlainShape(object));
    const digestField = drawn ? 'lookDigest' : shapeParagraphConversion ? 'shapeParagraphDigest' : 'afterDigest';
    const payload = signature({ ...op, objectTypeConversion: { requestDigest, scopeHash, sourceType: original.type, inverseStyle,
      generation: row.created_revision, [digestField]: stateDigest(approved), contentDigest: contentDigest(approved), ...(drawn && shapeParagraphConversion && { shapeParagraph: true }), ...(previousId && { previousId }),
      ...(shapeTargetConversion && { shapeTargetConversion: true }) } });
    const time = revisionTime();
    const revision = board.revision + 1;
    boardRichText.withPermit(boardId, objectId, () =>
      writeOperation(boardId, userId, op, payload, revision, time, { requireUnlocked: true, objectTypeConversion: true, verifiedRepeat: Boolean(previousId) }));
    statement.updateRevision.run(revision, time, boardId);
    return { receipt: { requestId, objectId, revision, type: target }, commit: { op, revision, userId },
      shapeConversion, shapeTargetConversion, shapeParagraphConversion };
  }

  const workshopCopyConflict = () => new RequestError(409, 'workshop_shape_copy_changed', 'La sélection a changé ou la duplication a déjà été reprise.');

  function visibleTextBackground(boardId, objectId, generation) {
    const saved = statement.textBackgroundById.get(boardId, objectId, generation);
    return saved && !statement.objectTypeConvertedSince.get(boardId, objectId, saved.applied_revision) ? saved.color : null;
  }

  function requireWorkshopCopyBackground(boardId, object, generation) {
    if (object.type === 'text' && visibleTextBackground(boardId, object.id, generation)) {
      throw new RequestError(409, 'workshop_text_background', 'Le fond d’un paragraphe empêche de dupliquer, coller ou annuler cette sélection en atelier.');
    }
  }

  function workshopCopySource(board, { sourceId, observedRevision, objectId }, mode = 'single') {
    const { id: boardId } = board;
    const current = statement.objectById.get(boardId, sourceId);
    if (!current || current.deleted || current.created_revision > observedRevision || observedRevision > board.revision
      || (objectId !== undefined && statement.objectById.get(boardId, objectId))) throw workshopCopyConflict();
    const source = JSON.parse(current.payload);
    facilitatorLocks.requireMutable(boardId, sourceId);
    if (source.locked) throw new RequestError(409, 'object_locked', 'Déverrouillez les objets avant de les dupliquer.');
    const compatible = mode === 'mixed' ? isWorkshopMixedCopySource(source) : isWorkshopCopySource(source, mode === 'batch');
    if (!compatible || boardSyncedCopies.isLinked(boardId, sourceId, current.created_revision)) {
      throw new RequestError(409, 'workshop_shape_copy_unavailable', mode === 'mixed'
        ? 'Sélectionnez des rectangles, des ellipses, des post-it sans croquis ou des paragraphes simples.'
        : 'Sélectionnez des rectangles ou des ellipses sans rattachement externe.');
    }
    requireWorkshopCopyBackground(boardId, source, current.created_revision);
    return { source, generation: current.created_revision };
  }

  function restoreWorkshopCopy(boardId, userId, previousId, input, generation, batch) {
    const previous = workshopTools.shapeCopyReceipt(boardId, userId, previousId);
    if (!previous || previous.draftScope !== input.draftScope || previous.sourceId !== input.sourceId
      || previous.sourceGeneration !== generation) throw workshopCopyConflict();
    if (batch && (previous.digest !== batch.digest || previous.revision !== batch.revision)) throw workshopCopyConflict();
    const tombstone = statement.objectById.get(boardId, previous.objectId);
    const created = statement.operationAtRevision.get(boardId, previous.revision);
    if (!tombstone?.deleted || tombstone.created_revision !== previous.revision || created?.user_id !== userId) throw workshopCopyConflict();
    const original = JSON.parse(created.payload);
    if (original.kind !== 'create' || original.id !== previousId || original.object.id !== previous.objectId) throw workshopCopyConflict();
    let textFormat;
    if (previous.formatDigest !== null) {
      const deletion = deletedObjects.latestRevision(boardId, previous.objectId);
      textFormat = deletion === undefined ? undefined : boardRichText.readDeleted(boardId, deletion, deletedObjects.now());
      if (!textFormat || digestCopyFormat(textFormat) !== previous.formatDigest) throw workshopCopyConflict();
    }
    return { object: { ...original.object, id: input.objectId }, textFormat };
  }

  function writeWorkshopCopy(boardId, userId, input, digest, revision, time, generation, object, textFormat) {
    const op = { id: input.requestId, kind: 'create', object };
    const { payload, previous } = operationEntry(boardId, userId, op, input.draftScope);
    if (previous || !workshopTools.recordShapeCopy(boardId, userId, input, digest, revision, generation, digestCopyFormat(textFormat))) {
      throw workshopCopyConflict();
    }
    const write = () => writeOperation(boardId, userId, op, payload, revision, time, { verifiedRepeat: true });
    if (textFormat) {
      boardRichText.withPermit(boardId, object.id, () => {
        write();
        boardRichText.write(boardId, object.id, revision, textFormat);
      });
    } else write();
    return { op, revision, userId };
  }

  /** Même place que dans la page : à droite de la sélection, et dans sa zone libre si elle y tient. */
  function workshopCopyShift(boardId, sources) {
    const [{ frameParentId }] = sources;
    const row = frameParentId && sources.every(source => source.frameParentId === frameParentId) ? statement.objectById.get(boardId, frameParentId) : undefined;
    const area = row && !row.deleted ? JSON.parse(row.payload) : undefined;
    return copyShift(sources.map(source => rotatedShapeBounds(source)), { bounds: boardCanvasBounds.read(boardId).bounds,
      zone: area && !area.locked && !area.gridArea ? area : undefined, taken: placesTaken(sources, () => neighbours(boardId)) });
  }

  function duplicateWorkshopShape(boardId, userId, input, principal) {
    return transaction(() => {
      requireCurrentSession(userId, principal.sessionHash, Date.now());
      const { requestId, draftScope, sourceId, objectId, previousId } = input;
      const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
      requireReplication(board);
      if (privateWorkshop.isActive(boardId)) throw richCopyPrivateWorkshop();
      const digest = createHash('sha256').update(signature(input)).digest('hex');
      const existing = workshopTools.shapeCopyReceipt(boardId, userId, requestId);
      if (existing) {
        if (existing.draftScope !== draftScope || existing.digest !== digest) throw workshopCopyConflict();
        return { receipt: { requestId, objectId, revision: existing.revision } };
      }
      const { source, generation } = workshopCopySource(board, input);
      const shift = workshopCopyShift(boardId, [source]);
      const { object, textFormat } = previousId ? restoreWorkshopCopy(boardId, userId, previousId, input, generation) : {
        object: { ...source, id: objectId, x: source.x + shift.x, y: source.y + shift.y, locked: false },
        textFormat: boardRichText.read(boardId, sourceId, generation),
      };
      if (!previousId) releaseOutsideAreas(boardId, [object]);
      const revision = board.revision + 1;
      const time = revisionTime();
      const commit = writeWorkshopCopy(boardId, userId, input, digest, revision, time, generation, boardObjectInput(object), textFormat);
      statement.updateRevision.run(revision, time, boardId);
      return { receipt: { requestId, objectId, revision }, commit, textFormat: textFormat ?? undefined };
    });
  }

  function workshopBatchBoard(boardId, userId, draftScope, principal) {
    requireCurrentSession(userId, principal.sessionHash, Date.now());
    const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
    requireReplication(board);
    if (privateWorkshop.isActive(boardId)) throw richCopyPrivateWorkshop();
    return board;
  }

  function workshopBatchSources(board, { items, observedRevision, mixed }) {
    const mode = mixed ? 'mixed' : items.length === 1 ? 'single' : 'batch';
    const origins = items.map(item => workshopCopySource(board, { ...item, observedRevision }, mode));
    const sources = origins.map(({ source }) => source);
    if (mixed && !hasWorkshopMixedTypes(sources)) {
      throw new RequestError(409, 'workshop_shape_copy_unavailable', 'Sélectionnez au moins une forme simple et un post-it ou un paragraphe.');
    }
    requireIndependentCopyGroups(board.id, sources);
    return origins;
  }

  // Like the linked-copy validator, this proof lives as long as the key: one server process, or the shared keys of several pods.
  const workshopPasteKey = processKey('workshop-paste');
  const pasteChanged = () => new RequestError(409, 'workshop_paste_changed', 'La sélection a changé ou la copie a expiré. Copiez-la de nouveau.');
  function workshopPasteProof(boardId, userId, principal, { draftScope, observedRevision, mixed }, origins, key = workshopPasteKey) {
    const content = origins.map(({ source, generation }) => {
      if (competingObjectChanges({ boardId, objectId: source.id, revision: observedRevision, field: 'all' }, null)) throw pasteChanged();
      return [source, generation, boardRichText.read(boardId, source.id, generation)];
    });
    return createHmac('sha256', key).update(signature([boardId, userId, principal.sessionHash,
      draftScope, observedRevision, Boolean(mixed), content])).digest();
  }

  function prepareWorkshopShapePaste(boardId, userId, input, principal) {
    return transaction(() => {
      const board = workshopBatchBoard(boardId, userId, input.draftScope, principal);
      const items = input.preparePaste.map(sourceId => ({ sourceId }));
      const origins = workshopBatchSources(board, { ...input, items });
      return { proof: workshopPasteProof(boardId, userId, principal, input, origins).toString('hex') };
    }, 'DEFERRED');
  }

  function requireWorkshopPasteBounds(bounds, object) {
    const { x, y, w, h } = rotatedShapeBounds(object);
    coordinate(x);
    coordinate(y);
    coordinate(x + w);
    coordinate(y + h);
    if (!fitsOnCanvas(bounds, { x, y, w, h })) {
      throw invalid('Collez toute la sélection à l’intérieur du canevas.');
    }
  }

  function duplicateWorkshopShapeBatch(boardId, userId, input, principal) {
    return transaction(() => {
      const { draftScope, items, previousId, workshopVersion, mixed, paste } = input;
      const { requestId } = items[0];
      const board = workshopBatchBoard(boardId, userId, draftScope, principal);
      const digest = createHash('sha256').update(signature(input)).digest('hex');
      const existing = workshopTools.shapeBatchReceipt(boardId, userId, requestId);
      const firstRevision = existing?.firstRevision ?? board.revision + 1;
      const receipt = { requestId, objectIds: items.map(({ objectId }) => objectId), firstRevision };
      if (existing) {
        if (existing.draftScope !== draftScope || existing.digest !== digest) throw workshopCopyConflict();
        return { receipt };
      }
      const policy = workshopTools.read(boardId);
      if (policy.version !== workshopVersion || (!previousId && !workshopTools.isHidden(boardId, userId, 'shapes'))) {
        throw new RequestError(409, 'workshop_tools_changed', 'Rouvrez la sélection avec les outils actuels de l’atelier.');
      }
      const previous = previousId && workshopTools.shapeBatchReceipt(boardId, userId, previousId);
      if (previousId && (!previous || previous.draftScope !== draftScope || previous.size !== items.length)) throw workshopCopyConflict();

      const origins = workshopBatchSources(board, input);
      const bounds = paste && boardCanvasBounds.read(boardId).bounds;
      let { x: dx, y: dy } = workshopCopyShift(boardId, origins.map(({ source }) => source));
      if (paste && !previous) {
        const given = Buffer.from(paste.proof, 'hex');
        if (!signedBy(workshopPasteKey, key => timingSafeEqual(workshopPasteProof(boardId, userId, principal, input, origins, key), given))) throw pasteChanged();
        const center = clipboardSelectionCenter(origins.map(({ source }) => source));
        dx = paste.x - center.x;
        dy = paste.y - center.y;
      }
      const newGroups = new Map();
      const copies = items.map((item, index) => {
        const { source, generation } = origins[index];
        const revision = previous ? previous.firstRevision + index : undefined;
        const prior = revision === undefined ? undefined : statement.operationAtRevision.get(boardId, revision);
        const priorId = prior?.user_id === userId ? JSON.parse(prior.payload).id : undefined;
        if (previous && !priorId) throw workshopCopyConflict();
        // Keep receipts specific to their mode, including on server rollback.
        const entry = { ...item, sourceId: `${paste ? 'paste' : 'batch'}/${mixed ? 'mixed/' : ''}${item.sourceId}`, draftScope, previousId: priorId };
        const { object, textFormat } = previous ? restoreWorkshopCopy(boardId, userId, priorId, entry, generation, { ...previous, revision }) : {
          object: { ...source, id: item.objectId, x: source.x + dx, y: source.y + dy, locked: false },
          textFormat: boardRichText.read(boardId, source.id, generation),
        };
        if (object.groupId) {
          if (!newGroups.has(object.groupId)) newGroups.set(object.groupId, randomUUID());
          object.groupId = newGroups.get(object.groupId);
        }
        if (paste) requireWorkshopPasteBounds(bounds, object);
        return { entry, generation, object, textFormat };
      });
      if (!previous) releaseOutsideAreas(boardId, copies.map(({ object }) => object));
      for (const copy of copies) copy.object = boardObjectInput(copy.object);
      const formats = copies.flatMap(({ object, textFormat }) => textFormat ? [{ objectId: object.id, format: textFormat }] : []);
      const lastRevision = firstRevision + items.length - 1;
      const undoId = '00000000-0000-0000-0000-000000000000';
      // Measure the normal history packet, using the same fixed-size UUIDs for every generated deletion ID.
      const undoSize = Buffer.byteLength(JSON.stringify({
        type: 'op-batch-remove-with-text-formats', id: undoId, draftScope,
        operations: copies.map(({ object }, index) => ({
          id: undoId, kind: 'delete', objectId: object.id, expectedCreatedRevision: firstRevision + index,
        })),
        expectedScene: { observedRevision: lastRevision, objects: copies.map(({ object }) => object), textFormats: formats,
          requireRecovery: true, workshopCopyUndo: requestId },
      }));
      if (undoSize > atomicLifecycleMessageLimit) throw invalid('La sélection dépasse la taille que le tableau peut annuler en une fois.');
      const time = revisionTime();
      if (!workshopTools.recordShapeBatch(boardId, userId, requestId, draftScope, digest, firstRevision, items.length, previousId)) {
        throw workshopCopyConflict();
      }
      const commits = copies.map(({ entry, generation, object, textFormat }, index) =>
        writeWorkshopCopy(boardId, userId, entry, digest, firstRevision + index, time, generation, object, textFormat));
      statement.updateRevision.run(lastRevision, time, boardId);
      return { receipt, commits, formats };
    });
  }

  // Garder un contenu demande le droit de le copier, comme le presse-papiers : tout rôle, sauf si la classification réserve la copie.
  function requireLibraryCopy(boardId, userId, principal) {
    const board = requireBoardWithSso(boardId, userId, undefined, principal);
    if (replicationRestricted(board)) {
      throw new RequestError(403, 'board_replication_restricted', 'La classification réserve la copie de contenu au propriétaire du tableau.');
    }
    return { organizationId: board.organization_id ?? null };
  }

  function requireReplication(board) {
    if (replicationRestricted(board)) {
      throw new RequestError(403, 'board_replication_restricted', 'La classification réserve l’accès aux fichiers au propriétaire du tableau.');
    }
  }

  const imageCrops = createImageCropStore(db);
  const imageCropConflict = () => new RequestError(409, 'image_crop_changed', 'L’image ou son cadrage a changé. Rouvrez l’image.');

  function imageCropBoard(boardId, userId, draftScope, principal, blocked = false) {
    if (principal?.kind !== 'member' || principal.accountId !== userId || principal.accountPins?.length !== 1
      || principal.accountPins[0] !== userId) throw new RequestError(403, 'image_crop_account_changed', 'Rouvrez le tableau avec le compte actif.');
    requireCurrentSession(userId, principal.sessionHash, Date.now());
    const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
    requireReplication(board);
    if (blocked || privateWorkshop.isActive(boardId)) {
      throw new RequestError(409, 'image_crop_workshop', 'Quittez l’atelier ou la présentation avant de recadrer cette image.');
    }
    if (workshopTools.isHidden(boardId, userId, 'images')) throw workshopToolRestriction();
    return board;
  }

  function imageCropTarget(boardId, objectId) {
    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted) throw missingObject();
    const object = JSON.parse(row.payload);
    if (object.type !== 'image' || !object.url || object.opacity === 0 || object.w <= 0 || object.h <= 0
      || object.groupId != null || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) {
      throw invalid('Sélectionnez une image autonome et visible.');
    }
    if (object.locked) throw new RequestError(409, 'object_locked', 'Cette image est verrouillée.');
    facilitatorLocks.requireMutable(boardId, objectId);
    return { object, generation: row.created_revision };
  }

  const pictogramChanged = () => new RequestError(409, 'pictogram_changed', 'L’image ou son cadrage a changé. Sélectionnez de nouveau le pictogramme.');

  function checkPictogramColor(board, operation) {
    requireReplication(board);
    if (privateWorkshop.isActive(board.id)) {
      throw new RequestError(409, 'pictogram_unavailable', 'Quittez la réflexion privée avant de changer la couleur.');
    }
    const { object, generation } = imageCropTarget(board.id, operation.objectId);
    const { observedRevision, w, h, url } = operation.expectedFrameLayout.pictogramColor;
    if (generation > observedRevision || observedRevision > board.revision) throw objectReplaced();
    // Une écriture d’URL supprime l’annexe de recadrage, même à octets identiques : une icône vérifiée retrouve seule son original.
    if (object.url !== url || object.w !== w || object.h !== h || !isImageSizeTarget(object)
      || imageCrops.stamp(board.id, object.id, generation) > observedRevision
      || !imageSizeWithinCanvas(object, boardCanvasBounds.read(board.id).bounds)) throw pictogramChanged();
    // Only the palette may change. The known pixel data, dimensions and every checksum must match.
    if (!recolorsPictogram(url, operation.patch.url)) throw invalid('La couleur doit conserver le pictogramme d’origine.');
    const crop = imageCrops.read(board.id, object.id, generation, url);
    return crop && { objectId: object.id, generation, crop };
  }

  /** L’original enregistré suit la couleur : une version précédente retrouve ainsi l’icône entière. */
  function recolorRecordedCrop(boardId, { objectId, generation, crop }, url, revision) {
    const originalUrl = recolorPictogram(crop.originalUrl, pictogramColor(url));
    if (isPictogram(originalUrl)) imageCrops.write(boardId, objectId, generation, revision, crop.sourceRevision, originalUrl, url, crop);
  }

  function carriedCrop(url) {
    const frame = drawingFrame(url);
    return frame ? { ...frame, sourceRevision: null, cropRevision: null } : null;
  }

  function imageCropSourceState(board, objectId) {
    const { object, generation } = imageCropTarget(board.id, objectId);
    // Sans original enregistré, une icône ou un émoji porte lui-même son cadrage.
    const crop = imageCrops.read(board.id, objectId, generation, object.url) ?? carriedCrop(object.url);
    return { object, generation, observedRevision: board.revision, editStamp: imageCrops.stamp(board.id, objectId, generation),
      visibleDigest: imageCropVisibleDigest(object.url), crop };
  }

  function readImageCropSource(boardId, userId, objectId, draftScope, principal, blocked = false) {
    return transaction(() => imageCropSourceState(imageCropBoard(boardId, userId, draftScope, principal, blocked), objectId), 'DEFERRED');
  }

  function validateImageCropPlacement(boardId, { x, y, w, h }) {
    if (w <= 0 || h <= 0) throw invalid('La zone de recadrage est vide.');
    coordinate(x + w);
    coordinate(y + h);
    const canvas = boardCanvasBounds.read(boardId).bounds;
    if (!fitsOnCanvas(canvas, { x, y, w, h })) {
      throw imageCropConflict();
    }
  }

  function publishPreparedImageCrop(board, userId, state, operation, crop, payload) {
    const { object, generation, crop: current } = state;
    validateImageCropPlacement(board.id, operation.patch);
    const revision = board.revision + 1;
    const time = revisionTime();
    // The URL write invalidates the old sidecar. Publish its successor before committing the transaction.
    const { settled = [] } = writeWithGrids(board, userId, operation, payload, revision, time, { requireUnlocked: true }) ?? {};
    imageCrops.write(board.id, object.id, generation, revision, current?.sourceRevision ?? revision,
      current?.originalUrl ?? object.url, operation.patch.url, crop);
    statement.updateRevision.run(settled.at(-1)?.revision ?? revision, time, board.id);
    return { op: operation, revision, userId, settled };
  }

  // The command boundary prepares and validates the raster and its geometry outside the write transaction.
  function savePreparedImageCrop(boardId, userId, input, principal) {
    const { id, objectId, draftScope, generation, observedRevision, editStamp, expectedCropRevision, visibleDigest, patch, crop } = input;
    if (!Number.isSafeInteger(generation) || !Number.isSafeInteger(editStamp) || !Number.isSafeInteger(observedRevision) || observedRevision < 0
      || (expectedCropRevision !== null && (!Number.isSafeInteger(expectedCropRevision) || expectedCropRevision <= 0))
      || typeof visibleDigest !== 'string' || !/^[0-9a-f]{64}$/u.test(visibleDigest)) throw invalid('Référence de recadrage invalide.');
    const projection = requireRecord(patch);
    if (Object.keys(projection).length !== 5 || !['x', 'y', 'w', 'h', 'url'].every(key => Object.hasOwn(projection, key))) {
      throw invalid('Projection de recadrage invalide.');
    }
    validateImageCropMetadata(requireRecord(crop));
    const operation = operationInput({ id, objectId, kind: 'update', patch: projection });
    const proof = createHash('sha256').update(signature([draftScope, generation, editStamp, observedRevision, expectedCropRevision, visibleDigest, crop])).digest('hex');
    return transaction(() => {
      const board = imageCropBoard(boardId, userId, draftScope, principal);
      const { payload, previous } = operationEntry(boardId, userId, operation, draftScope, signature({ ...operation, imageCropDigest: proof }));
      if (previous) return { receipt: { id, generation, revision: previous.revision } };
      const state = imageCropSourceState(board, objectId);
      if (state.generation !== generation || state.editStamp !== editStamp || editStamp > observedRevision || observedRevision > board.revision
        || state.visibleDigest !== visibleDigest) throw imageCropConflict();
      const current = state.crop;
      if ((current?.cropRevision ?? null) !== expectedCropRevision || (current &&
        (current.sourceWidth !== crop.sourceWidth || current.sourceHeight !== crop.sourceHeight))) throw imageCropConflict();
      const commit = publishPreparedImageCrop(board, userId, state, operation, crop, payload);
      return { receipt: { id, generation, revision: commit.revision }, commit };
    });
  }

  const imageCropDigest = value => createHash('sha256').update(signature(value)).digest('hex');
  const imageCropRegion = ({ left, top, width, height }) => ({ left, top, width, height });
  const imageCropGeometry = ({ x, y, w, h }) => ({ x, y, w, h });
  const imageCropFullRegion = ({ width, height }) => ({ left: 0, top: 0, width, height });

  function imageCropProof(boardId, userId, draftScope, state) {
    return imageCropDigest([boardId, userId, draftScope, state.object.id, state.generation, state.editStamp, state.visibleDigest,
      state.crop?.cropRevision ?? null, imageCropGeometry(state.object)]);
  }

  function imageCropCodec(verify) {
    try { return verify(); }
    catch (error) {
      if (error instanceof ImageCropError) throw new RequestError(400, error.code, error.message);
      throw error;
    }
  }

  function getImageCropAction(boardId, userId, objectId, draftScope, principal, blocked) {
    const state = readImageCropSource(boardId, userId, objectId, draftScope, principal, blocked);
    const originalUrl = state.crop?.originalUrl ?? state.object.url;
    const source = imageCropCodec(() => inspectImageCropSource(originalUrl));
    return { originalUrl, pixelWidth: source.width, pixelHeight: source.height,
      crop: state.crop ? imageCropRegion(state.crop) : imageCropFullRegion(source),
      proof: imageCropProof(boardId, userId, draftScope, state), version: state.crop?.cropRevision ?? null };
  }

  function imageCropActionInput(value) {
    const { requestId, action, previousId, proof, crop, outputUrl } = requireRecord(value);
    if ((action === 'undo' || action === 'redo') && Object.keys(value).length === 3) {
      return { requestId: identifier(requestId), action, previousId: identifier(previousId) };
    }
    if (action !== undefined || Object.keys(value).length !== 4 || typeof proof !== 'string' || !/^[0-9a-f]{64}$/u.test(proof)
      || typeof outputUrl !== 'string' || outputUrl.length > 750_000 || Object.keys(requireRecord(crop)).length !== 4) {
      throw invalid('Commande de recadrage invalide.');
    }
    const region = imageCropRegion(crop);
    if (!Object.values(region).every(Number.isSafeInteger)) throw invalid('Rectangle de recadrage invalide.');
    return { requestId: identifier(requestId), action: 'crop', proof, crop: region, outputUrl };
  }

  function imageCropActionReceipt(board, userId, objectId, id) {
    const row = statement.operationById.get(board.id, userId, id, board.draft_scope, id);
    if (!row) return null;
    const op = row.payload && JSON.parse(row.payload);
    const journal = op?.imageCropAction;
    if (op?.objectId !== objectId || journal?.scopeDigest !== imageCropDigest(board.draft_scope)) throw imageCropConflict();
    return { op, journal, receipt: { requestId: id, objectId, generation: journal.generation,
      revision: row.revision, version: row.revision, action: journal.action } };
  }

  function replayImageCropAction(board, userId, objectId, id, digest) {
    const previous = imageCropActionReceipt(board, userId, objectId, id);
    if (!previous) return null;
    if (previous.journal.commandDigest !== digest) throw imageCropConflict();
    return { receipt: previous.receipt };
  }

  function imageCropPlacement(object, before, next) {
    const scale = Math.min(object.w / before.width, object.h / before.height);
    return {
      x: object.x + (object.w - before.width * scale) / 2 + (next.left - before.left) * scale,
      y: object.y + (object.h - before.height * scale) / 2 + (next.top - before.top) * scale,
      w: next.width * scale, h: next.height * scale,
    };
  }

  function imageCropValueDigest(crop, object) {
    return imageCropDigest([imageCropRegion(crop), imageCropGeometry(object), imageCropVisibleDigest(object.url)]);
  }

  function activeImageCropJournal(boardId, { object, generation, crop }) {
    if (!crop) return null;
    const row = statement.operationAtRevision.get(boardId, crop.cropRevision);
    const operation = row && JSON.parse(row.payload);
    const journal = operation?.imageCropAction;
    return operation?.objectId === object.id && journal?.generation === generation && journal.sourceRevision === crop.sourceRevision
      ? { userId: row.user_id, ...journal } : null;
  }

  /** L’image que ce recadrage a écrite est au journal. Sinon, l’original est revenu avec son objet après une suppression (whole-return.mjs). */
  function imageCropWritten(boardId, objectId, revision) {
    const row = statement.operationAtRevision.get(boardId, revision);
    const operation = row && JSON.parse(row.payload);
    return operation?.objectId === objectId && typeof operation.patch?.url === 'string' ? operation : undefined;
  }

  /** Vrai si l’original vient d’une vie précédente de l’objet : aucun premier recadrage ne l’a rangé depuis son retour. */
  function imageCropReturned(boardId, { object, generation, crop }) {
    if (!crop || crop.sourceRevision !== generation + 1) return false;
    const first = imageCropWritten(boardId, object.id, crop.sourceRevision);
    return !first || Boolean(first.imageCropAction) && (first.imageCropAction.action !== 'crop' || first.imageCropAction.before.url !== undefined);
  }

  function restoreImageCropAction(board, userId, state, command) {
    const { object, generation, crop } = state;
    const previous = imageCropActionReceipt(board, userId, object.id, command.previousId);
    // Après un changement de couleur défait, l’annexe ne vient plus d’un recadrage : l’image, le cadre et le cadrage identiques suffisent alors,
    // si personne d’autre n’a écrit cette image entre-temps, même à l’identique.
    const active = activeImageCropJournal(board.id, state);
    const carried = Boolean(crop) && !active && Boolean(carriedCrop(object.url));
    if (previous && crop?.cropRevision === null) crop.sourceRevision = previous.journal.sourceRevision;
    // Revenue après une suppression, l’image a une nouvelle création : ses recadrages d’avant valent encore, sur le même original.
    const returned = imageCropReturned(board.id, state);
    const sameOriginal = ({ receipt, journal }) => receipt.generation === generation ? journal.sourceRevision === crop.sourceRevision
      : returned && receipt.generation < generation && (journal.after ? journal.after.sourceWidth === crop.sourceWidth && journal.after.sourceHeight === crop.sourceHeight : true);
    // La suite des étapes s’interrompt au retour : la même image, sans geste d’une autre personne, en tient lieu.
    if ((carried || returned) && previous && statement.imageFrameChangedByOthers.get(board.id, previous.receipt.revision, userId, object.id)) throw imageCropConflict();
    // L’état réel décide : une image déplacée puis remise à sa place, même cadrage et mêmes pixels, est celle que ce recadrage a laissée.
    if (!previous || !crop || !sameOriginal(previous) || !carried && !returned && (active?.userId !== userId || active.stateToken !== previous.journal.stateToken)
      || previous.journal.valueDigest !== imageCropValueDigest(crop, object)
      || (previous.journal.action === 'undo') !== (command.action === 'redo')) throw imageCropConflict();
    const original = previous.journal.action === 'crop' ? previous : imageCropActionReceipt(board, userId, object.id, previous.journal.originalId);
    if (original?.journal.action !== 'crop' || !sameOriginal(original)) throw imageCropConflict();
    const originalId = original.receipt.requestId;
    if (command.action === 'redo') return { crop: original.journal.after, patch: original.op.patch, originalId, stateToken: originalId };
    const { rectangle, geometry, bitmapRevision } = original.journal.before;
    let url = original.journal.before.url ?? crop.originalUrl;
    if (bitmapRevision !== null) {
      const entry = statement.operationAtRevision.get(board.id, bitmapRevision);
      const operation = entry && JSON.parse(entry.payload);
      if (operation?.objectId !== object.id || typeof operation.patch?.url !== 'string') throw imageCropConflict();
      url = operation.patch.url;
    }
    return { crop: rectangle, patch: { ...geometry, url }, originalId, stateToken: original.journal.before.stateToken };
  }

  function changeImageCropAction(boardId, userId, objectId, draftScope, input, principal, blocked) {
    const command = imageCropActionInput(input);
    const { requestId, action } = command;
    const digest = imageCropDigest([boardId, userId, objectId, draftScope, command]);
    let prepared;
    if (action === 'crop') {
      const preflight = transaction(() => {
        const board = imageCropBoard(boardId, userId, draftScope, principal, blocked);
        return replayImageCropAction(board, userId, objectId, requestId, digest) ?? imageCropSourceState(board, objectId);
      }, 'DEFERRED');
      if (preflight.receipt) return preflight;
      if (imageCropProof(boardId, userId, draftScope, preflight) !== command.proof) throw imageCropConflict();
      const originalUrl = preflight.crop?.originalUrl ?? preflight.object.url;
      const { source } = imageCropCodec(() => {
        requireHonestCrop(originalUrl, command.crop, command.outputUrl);
        return validateCropBitmap(originalUrl, command.crop, command.outputUrl);
      });
      const before = preflight.crop ? imageCropRegion(preflight.crop) : imageCropFullRegion(source);
      const crop = { ...command.crop, sourceWidth: source.width, sourceHeight: source.height };
      const { cropRevision = null } = preflight.crop ?? {};
      const written = cropRevision !== null && Boolean(imageCropWritten(boardId, objectId, cropRevision));
      prepared = { crop, patch: { ...imageCropPlacement(preflight.object, before, crop), url: command.outputUrl },
        before: { bitmapRevision: written ? preflight.crop.cropRevision : null,
          // Sans annexe, l’original se reconstruit et peut différer de quelques octets : l’annulation rend l’image d’avant telle quelle.
          ...(preflight.crop && !written && { url: preflight.object.url }), geometry: imageCropGeometry(preflight.object),
          rectangle: { ...before, sourceWidth: source.width, sourceHeight: source.height } } };
    }
    return transaction(() => {
      const board = imageCropBoard(boardId, userId, draftScope, principal, blocked);
      const replay = replayImageCropAction(board, userId, objectId, requestId, digest);
      if (replay) return replay;
      const state = imageCropSourceState(board, objectId);
      if (action === 'crop' && imageCropProof(boardId, userId, draftScope, state) !== command.proof) throw imageCropConflict();
      const next = prepared ?? restoreImageCropAction(board, userId, state, command);
      const operation = operationInput({ id: requestId, objectId, kind: 'update', patch: next.patch });
      const journal = { action, scopeDigest: imageCropDigest(draftScope), commandDigest: digest, generation: state.generation,
        sourceRevision: state.crop?.sourceRevision ?? board.revision + 1, stateToken: prepared ? requestId : next.stateToken,
        valueDigest: imageCropValueDigest(next.crop, operation.patch),
        ...(prepared ? { before: { ...prepared.before, stateToken: activeImageCropJournal(board.id, state)?.stateToken ?? null },
          after: prepared.crop } : { originalId: next.originalId }) };
      const payload = signature({ ...operation, imageCropAction: journal });
      const commit = publishPreparedImageCrop(board, userId, state, operation, next.crop, payload);
      return { commit, receipt: { requestId, objectId, generation: state.generation, revision: commit.revision, version: commit.revision, action } };
    });
  }

  /** Fonds des textes encore sur le tableau, prêts à le suivre ailleurs. */
  const currentTextBackgrounds = board => statement.visibleTextBackgrounds.all(board.id, board.revision).flatMap(({ objectId, color }) =>
    JSON.parse(statement.objectById.get(board.id, objectId).payload).type === 'text' ? [{ objectId, color }] : []);

  const versionExtras = createVersionExtras(db);

  /**
   * Ce qu’une archive emporte des étapes masquées : tout, avec leur masque, pour qui peut les révéler ; rien, et leur nombre, pour les autres.
   */
  function archivedCovers(boardId, userId) {
    const steps = presentationOutline.covers(boardId).map(({ id }) => id);
    if (!steps.length) return {};
    return facilitates(boardId, userId) ? { hiddenSteps: steps } : { omittedSteps: steps.length, curtain: presentationOutline.curtain(boardId) };
  }

  /** Une grille à laquelle il manque un post-it devient une zone libre. */
  function wholeGrids(objects) {
    const known = new Set(objects.map(({ id }) => id));
    return objects.map(object => object.gridArea?.noteIds?.some(id => id !== null && !known.has(id)) ? withoutGridArea(object) : object);
  }

  function readNativeArchiveScene(board, userId, version, { links, shapeLabels, cellFormats, highlights = false }) {
    const boardId = board.id;
    const { hiddenSteps, omittedSteps, curtain } = archivedCovers(boardId, userId);
    if (version >= 2 && !cellFormats && boardRichCells.has(boardId)) {
      throw new RequestError(409, 'native_archive_rich_cells_unavailable', 'Ouvrez une version de Canevif qui exporte les formats enrichis des cellules.');
    }
    const whole = snapshotObjects(board);
    const all = curtain && new Map(whole.map(object => [object.id, object]));
    const scene = curtain ? wholeGrids(withoutObjects(whole, ({ id }) => curtain(id, other => all.get(other)))) : whole;
    const byId = scene.some(object => object.prototypeBranch != null) ? new Map(scene.map(object => [object.id, object])) : undefined;
    const objects = scene.map(object => withoutGridArea(detachVideoAttachment(stripCardAssignee(byId
      ? detachUnavailablePrototypeBranch(object, id => byId.get(id)) : object))));
    const kept = curtain && new Set(scene.map(({ id }) => id));
    const layouts = Array.from(tableFields.active(boardId), ([objectId, layout]) => ({ objectId, ...layout })).filter(({ objectId }) => !kept || kept.has(objectId));
    const formats = version >= 2 ? boardTextFormatsForSnapshot(boardId, objects, { shapeLabels: true, highlights }) : undefined;
    if (!shapeLabels && formats?.length) {
      const formatted = new Set(formats.map(({ objectId }) => objectId));
      if (objects.some(({ id, type }) => richTextShapeLabelTypes.includes(type) && formatted.has(id))) {
        throw new RequestError(409, 'native_archive_shape_labels_required', 'Ouvrez une version de Canevif qui exporte les libellés enrichis des formes.');
      }
    }
    const richCells = version >= 2 && cellFormats ? normalizeNativeTableTextFormats(boardRichCells.active(boardId).filter(({ objectId }) => !kept || kept.has(objectId)), objects, layouts) : undefined;
    if (!links && (formats?.some(({ format }) => hasRichTextLinks(format))
      || richCells?.some(({ format }) => format.cells.some(({ format: label }) => hasRichTextLinks({ label }))))) {
      throw new RequestError(409, 'native_archive_links_required', 'Ouvrez une version de Canevif qui exporte les liens de sélection.');
    }
    const { tags: every } = boardTags.read(boardId);
    const tags = curtain ? carriedTagColors(every, objects) : every;
    const backgrounds = version >= 2 ? currentTextBackgrounds(board).filter(({ objectId }) => !kept || kept.has(objectId)) : [];
    return { revision: board.revision, objects,
      ...(backgrounds.length && { textBackgrounds: backgrounds }),
      ...(hiddenSteps && { hiddenSteps }), ...(omittedSteps && { omittedSteps }),
      ...portableTableFields(layouts),
      ...(formats && { archiveVersion: version, textFormats: normalizeNativeRichTextFormats(formats, objects, { shapeLabels }) }),
      ...(richCells && { tableTextFormats: richCells }),
      ...(tags.length && { stickyTags: tags }),
      ...(version === 3 && { gridAreas: normalizeNativeGridAreas(nativeGridAreasFromObjects(scene), objects) }) };
  }

  const nativeArchiveBatchSourceSize = db.prepare(`SELECT count(*) AS objects, coalesce(sum(length(CAST(payload AS BLOB)) + 1), 0)
      + (SELECT coalesce(sum(length(CAST(format AS BLOB))), 0) FROM board_rich_text WHERE board_id = :id)
      + ${highlightBytes.replaceAll(':boardId', ':id')}
      + (SELECT coalesce(sum(length(CAST(format AS BLOB))), 0) FROM board_rich_table_cells WHERE board_id = :id)
      + (SELECT coalesce(sum(length(CAST(fields AS BLOB))), 0) FROM board_table_fields WHERE board_id = :id)
      + (SELECT coalesce(sum(length(CAST(definitions AS BLOB))), 0) FROM board_table_formula_layouts WHERE board_id = :id)
      + (SELECT coalesce(sum(length(CAST(layout AS BLOB))), 0) FROM board_table_row_layouts WHERE board_id = :id)
      + coalesce((SELECT length(CAST(frames AS BLOB)) FROM board_presentation_sequences WHERE board_id = :id), 0)
      AS bytes FROM board_objects WHERE board_id = :id AND deleted = 0`);

  function nativeArchiveBatchBoards(boardIds, principal, hasActiveBreakout) {
    const { accountId, sessionHash, accountPins } = principal;
    if (accountPins?.length !== 1 || accountPins[0] !== accountId) throw nativeArchiveBatchForbidden();
    requireCurrentSession(accountId, sessionHash, Date.now());
    return boardIds.map(id => {
      const board = access(id, accountId);
      if (!board || replicationRestricted(board) || privateWorkshop.isActive(id) || hasActiveBreakout(id)
        || organizationSsoDecision(board.organization_id, accountId, principal)?.allowed === false) {
        throw nativeArchiveBatchForbidden();
      }
      organizations.refuseBoardGuest(id, accountId);
      return board;
    });
  }

  function readNativeArchiveFile(board, userId) {
    const { name, description, status, background } = boardSummary(board, null);
    const { revision, objects, tableFields, tableFormulas, tableRowLayouts, textFormats, tableTextFormats, stickyTags, gridAreas, textBackgrounds, hiddenSteps, omittedSteps } =
      readNativeArchiveScene(board, userId, 3, { links: true, shapeLabels: true, cellFormats: true, highlights: true });
    const present = omittedSteps && new Set(objects.map(({ id }) => id));
    const presentationSequence = presentationSequences.captureNativeOrder(board.id)?.filter(({ id }) => !present || present.has(id));
    const timeline = JSON.parse(timelineMilestones.capture(board.id));
    return { format: 'canevif-board', version: 3, name, scene: {
      revision, objects, textFormats, gridAreas,
      ...(description && { description }), ...(status && { status }), ...(background && { background }),
      ...(tableFields?.length && { tableFields }), ...(tableFormulas?.length && { tableFormulas }),
      ...(tableRowLayouts?.length && { tableRowLayouts }), ...(tableTextFormats.length && { tableTextFormats }), ...(stickyTags && { stickyTags }), ...(hiddenSteps && { hiddenSteps }),
      ...(textBackgrounds && { textBackgrounds }),
      ...(presentationSequence && { presentationSequence }), ...(timeline.length && { timelineMilestones: timeline }),
    } };
  }

  const tableCopyConflict = () => new RequestError(409, 'table_copy_changed', 'La grille ou son historique a changé. Relisez le tableau.');
  const tableCopyRecovery = createTableCopyRecovery(db, transaction, {
    now: deletedObjects.now,
    removeSidecars(boardId, objectId, generation) {
      boardRichCells.write(boardId, objectId, generation, null);
      tableFields.write(boardId, objectId, generation, '', null);
    },
  });
  const tableSidecars = createTableSidecars({ tableFields, boardRichCells, boardRichText, tableCopyRecovery });

  function tableCopyInput(value) {
    const { action, id, draftScope, sourceId, sourceGeneration, observedRevision, objectId, previousId } = requireRecord(value);
    const command = { action, id: identifier(id), draftScope: identifier(draftScope) };
    if (action === 'copy' && Object.keys(value).length === 7 && Number.isSafeInteger(sourceGeneration)
      && Number.isSafeInteger(observedRevision) && observedRevision >= 0) {
      return { ...command, sourceId: identifier(sourceId), sourceGeneration, observedRevision, objectId: identifier(objectId) };
    }
    if ((action === 'undo' || action === 'redo') && Object.keys(value).length === 4) {
      return { ...command, previousId: identifier(previousId) };
    }
    if (action === 'undo' && Object.keys(value).length === 5 && Number.isSafeInteger(observedRevision) && observedRevision >= 0) {
      return { ...command, previousId: identifier(previousId), observedRevision };
    }
    throw invalid('Commande de copie de grille invalide.');
  }

  const tableCopyDigest = value => createHash('sha256').update(signature(value)).digest('hex');

  const tableCopyGroupMemberId = (id, index) => tableCopyDigest(['table-independent-copy-group', id, index]);
  const tableCopyScopeDigest = (scope, groupId) => tableCopyDigest(groupId ? [scope, groupId] : scope);

  function tableCopyReceipt(board, userId, id, groupId) {
    const row = statement.operationById.get(board.id, userId, id, board.draft_scope, id);
    if (!row) return null;
    const op = row.payload && JSON.parse(row.payload);
    const proof = op?.tableIndependentCopy;
    if (proof?.scopeDigest !== tableCopyScopeDigest(board.draft_scope, groupId) || proof.groupId !== groupId) throw tableCopyConflict();
    return { op, proof, receipt: { id, action: proof.action, objectId: op.object?.id ?? op.objectId,
      generation: proof.generation, revision: row.revision } };
  }

  function tableCopyState(boardId, object, generation) {
    const { fields, rowLayout } = tableFields.read(boardId, object.id, generation, object.text);
    const format = boardRichCells.read(boardId, object.id, generation);
    if (format && (!rowLayout || !fields
      || signature(normalizeTableRichCellFormats(format.cells, object.text, fields, rowLayout)) !== signature(format))) throw tableCopyConflict();
    return { layout: fields ? { fields, ...(rowLayout && { rowLayout }) } : undefined,
      format, digest: tableCopyDigest([object, fields, rowLayout ?? null, format]) };
  }

  function activeTableCopyTarget(board, objectId, generation, observedRevision) {
    const row = statement.objectById.get(board.id, objectId);
    if (!row || row.deleted || row.created_revision !== generation || generation > observedRevision || observedRevision > board.revision
      || boardSyncedCopies.isLinked(board.id, objectId, generation)
      || competingObjectChanges({ boardId: board.id, objectId, revision: observedRevision, field: 'all' }, null)) throw tableCopyConflict();
    const object = JSON.parse(row.payload);
    if (object.type !== 'table' || object.groupId != null || object.rotationActive === true
      || object.opacity === 0 || object.locked || object.w <= 0 || object.h <= 0) throw tableCopyConflict();
    facilitatorLocks.requireMutable(board.id, objectId);
    return object;
  }

  function requireTableCopyBounds(boardId, object) {
    const { bounds } = boardCanvasBounds.read(boardId);
    if (!fitsOnCanvas(bounds, object)) throw tableCopyConflict();
  }

  function requireTableCopyRemovable(board, object, generation, fields) {
    const ids = JSON.stringify([object.id]);
    const view = tableSharedViews.state(board, object.id, generation, fields);
    if (view.tag !== null || externalObjectLinks.get({ targets: ids, boardId: board.id, excluded: ids, structures: 1 })
      || clusterComment.get(board.id, ids) || isLinkedStep(board.id, object.id, generation)
      || visitorComments.has(board.id, object.id, generation)) throw tableCopyConflict();
    requireReversibleRemoval(board.id, [object], [{ objectId: object.id, generation }], ids, tableCopyConflict);
  }

  function requireTableCopyPrincipal(userId, principal) {
    if (principal?.kind !== 'member' || principal.accountId !== userId || principal.accountPins?.length !== 1
      || principal.accountPins[0] !== userId) throw new RequestError(403, 'table_copy_account_changed', 'Rouvrez le tableau avec le compte actif.');
  }

  function tableCopyBoard(boardId, userId, draftScope, principal) {
    requireCurrentSession(userId, principal.sessionHash, Date.now());
    const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
    requireReplication(board);
    if (privateWorkshop.isActive(boardId)) throw richCopyPrivateWorkshop();
    return board;
  }

  /** Naissance de la copie à retirer : la sienne, ou celle que cette même personne lui a rendue après l’avoir supprimée. */
  function returnedTableCopy(board, userId, { op: { object }, receipt: { generation } }, seen) {
    const row = seen === undefined ? undefined : statement.objectById.get(board.id, object.id);
    if (!row || row.deleted || row.created_revision <= generation) return generation;
    const removed = () => new Set(statement.deletedAmong.all(board.id, JSON.stringify([object.id])).map(({ id }) => id));
    return returnedCopy(board.id, userId, row.created_revision, object.id, removed) ? row.created_revision : generation;
  }

  function applyIndependentTableCopy(board, userId, command, group) {
    const boardId = board.id;
    const { id, action, draftScope, previousId } = command;
    const commandDigest = group?.digest ?? tableCopyDigest(command);
    const replay = tableCopyReceipt(board, userId, id, group?.id);
    if (replay) {
      if (replay.proof.commandDigest !== commandDigest) throw tableCopyConflict();
      return { receipt: replay.receipt };
    }

    const revision = board.revision + 1;
    const previous = previousId && tableCopyReceipt(board, userId, previousId, group?.previousId);
    const origin = action === 'redo' && previous?.proof.action === 'undo'
      ? tableCopyReceipt(board, userId, previous.proof.creationId, previous.proof.creationGroupId) : previous;
    if (action !== 'copy' && (!origin?.op.object || origin.op.kind !== 'create')) throw tableCopyConflict();

    let object, state, generation, retiredGeneration;
    if (action === 'copy') {
      const { sourceId, sourceGeneration, observedRevision, objectId } = command;
      if (board.revision - observedRevision > 2048 || statement.objectById.get(boardId, objectId)) throw tableCopyConflict();
      const source = activeTableCopyTarget(board, sourceId, sourceGeneration, observedRevision);
      requireTableCopyBounds(boardId, source);
      const shift = group?.shift ?? copyShift([rotatedShapeBounds(source)], { bounds: boardCanvasBounds.read(boardId).bounds,
        taken: placesTaken([source], () => neighbours(boardId)) });
      const copy = { ...source, id: objectId, x: source.x + shift.x, y: source.y + shift.y, locked: false };
      releaseOutsideAreas(boardId, [copy]);
      object = boardObjectInput(copy);
      state = tableCopyState(boardId, source, sourceGeneration);
      generation = revision;
    } else {
      object = origin.op.object;
      // Supprimée puis remise, une copie a une autre naissance : l’annulation la note, et le rétablissement repart d’elle.
      const oldGeneration = action === 'undo' ? returnedTableCopy(board, userId, origin, command.observedRevision) : previous.receipt.generation;
      if (action === 'undo') {
        // `observedRevision` : la page répond de tout ce qui a changé la copie jusque-là. Elle doit être revenue à son état d’origine.
        const seen = command.observedRevision;
        if (seen !== undefined && seen < origin.receipt.revision) throw tableCopyConflict();
        object = activeTableCopyTarget(board, object.id, oldGeneration, seen ?? origin.receipt.revision);
        generation = oldGeneration;
      } else {
        const row = statement.objectById.get(boardId, object.id);
        if (previous.proof.action !== 'undo' || previous.receipt.objectId !== object.id || previous.receipt.generation !== oldGeneration
          || !row?.deleted || row.created_revision !== oldGeneration) throw tableCopyConflict();
        if (!tableCopyRecovery.has(boardId, object.id, oldGeneration, previous.receipt.revision)) {
          throw new RequestError(409, 'table_copy_expired', 'Le délai de rétablissement de cette grille est écoulé.');
        }
        retiredGeneration = oldGeneration;
        generation = revision;
      }
      state = tableCopyState(boardId, object, oldGeneration);
      const settled = action === 'undo' && command.observedRevision !== undefined
        && signature(withoutRestingFields(object)) === signature(withoutRestingFields(origin.op.object));
      const digest = settled ? tableCopyDigest([origin.op.object, state.layout?.fields ?? null, state.layout?.rowLayout ?? null, state.format]) : state.digest;
      if (digest !== origin.proof.snapshotDigest) throw tableCopyConflict();
    }

    if (action === 'undo') requireTableCopyRemovable(board, object, generation, state.layout?.fields);
    else requireTableCopyBounds(boardId, object);
    const op = action === 'undo' ? { id, kind: 'delete', objectId: object.id, expectedCreatedRevision: generation }
      : { id, kind: 'create', object };
    const snapshotDigest = tableCopyDigest([object, state.layout?.fields ?? null, state.layout?.rowLayout ?? null, state.format]);
    const proof = { action, scopeDigest: tableCopyScopeDigest(draftScope, group?.id), commandDigest, snapshotDigest, generation,
      ...(group && { groupId: group.id, groupSize: group.size, groupIndex: group.index }),
      ...(action === 'undo' && { creationId: previousId, ...(group && { creationGroupId: group.previousId }) }) };
    const payload = JSON.stringify({ ...op, tableIndependentCopy: proof });
    const time = revisionTime();
    let fields;
    const write = () => {
      writeOperation(boardId, userId, op, payload, revision, time,
        { requireUnlocked: true, captureForRecovery: false, verifiedRepeat: action !== 'undo', restoresCells: action === 'redo',
          verifiedTableCopyRemoval: action === 'undo' });
      if (action !== 'undo') {
        fields = writeTableCellSidecars(boardId, object, generation, state.layout, state.format);
        if (retiredGeneration !== undefined && state.format) boardRichCells.write(boardId, object.id, retiredGeneration, null);
      }
    };
    if (state.format && action !== 'copy') boardRichText.withPermit(boardId, object.id, write);
    else write();
    if (action === 'undo') tableCopyRecovery.hold(boardId, object.id, generation, revision);
    if (action === 'redo') tableCopyRecovery.restored(boardId, object.id);
    const commit = { op, revision, userId, ...(fields && { tableFields: fields }) };
    const tableTextFormat = action === 'undo' ? undefined : state.format ?? undefined;
    if (Buffer.byteLength(JSON.stringify({ type: 'op', ...commit, tableTextFormat })) > atomicLifecycleMessageLimit) {
      throw invalid('La grille dépasse la taille disponible pour cette copie.');
    }
    statement.updateRevision.run(revision, time, boardId);
    return { receipt: { id, action, objectId: object.id, generation, revision }, commit, tableTextFormat };
  }

  function changeIndependentTableCopy(boardId, userId, value, principal) {
    const command = tableCopyInput(value);
    requireTableCopyPrincipal(userId, principal);
    return transaction(() => applyIndependentTableCopy(tableCopyBoard(boardId, userId, command.draftScope, principal), userId, command));
  }

  function tableCopyGroupInput(value) {
    const raw = requireRecord(value);
    const { id, draftScope, action, previousId, observedRevision, items } = raw;
    const base = { id: identifier(id), draftScope: identifier(draftScope), action };
    if (action === 'copy' && Object.keys(raw).length === 5 && Number.isSafeInteger(observedRevision) && observedRevision >= 0
      && Array.isArray(items) && items.length >= 2 && items.length <= maximumTableCopies) {
      const normalized = items.map(value => {
        const item = requireRecord(value);
        if (Object.keys(item).length !== 3 || !Number.isSafeInteger(item.sourceGeneration)) throw invalid('Grille de copie invalide.');
        return { sourceId: identifier(item.sourceId), sourceGeneration: item.sourceGeneration, objectId: identifier(item.objectId) };
      });
      if (new Set(normalized.map(item => item.sourceId)).size !== normalized.length
        || new Set(normalized.map(item => item.objectId)).size !== normalized.length) throw invalid('La sélection de grilles contient un doublon.');
      return { ...base, observedRevision, items: normalized };
    }
    if ((action === 'undo' || action === 'redo') && Object.keys(raw).length === 4) return { ...base, previousId: identifier(previousId) };
    if (action === 'undo' && Object.keys(raw).length === 5 && Number.isSafeInteger(observedRevision) && observedRevision >= 0) {
      return { ...base, previousId: identifier(previousId), observedRevision };
    }
    throw invalid('Commande groupée de copie de grilles invalide.');
  }

  function tableCopyGroupReceipts(board, userId, id) {
    const first = tableCopyReceipt(board, userId, tableCopyGroupMemberId(id, 0), id);
    if (!first) return null;
    const { groupSize, action, commandDigest } = first.proof;
    if (!Number.isInteger(groupSize) || groupSize < 2 || groupSize > maximumTableCopies) throw tableCopyConflict();
    return Array.from({ length: groupSize }, (_, index) => {
      const receipt = index === 0 ? first : tableCopyReceipt(board, userId, tableCopyGroupMemberId(id, index), id);
      if (!receipt || receipt.proof.groupSize !== groupSize || receipt.proof.groupIndex !== index
        || receipt.proof.action !== action || receipt.proof.commandDigest !== commandDigest
        || receipt.receipt.revision !== first.receipt.revision + index) throw tableCopyConflict();
      return receipt;
    });
  }

  function changeIndependentTableCopyGroup(boardId, userId, value, principal) {
    const command = tableCopyGroupInput(value);
    const { id, draftScope, action, previousId } = command;
    const digest = tableCopyDigest(command);
    requireTableCopyPrincipal(userId, principal);
    return transaction(() => {
      let board = tableCopyBoard(boardId, userId, draftScope, principal);
      const groupReceipt = receipts => ({ id, action, objects: receipts.map(({ objectId, generation, revision }) => ({ objectId, generation, revision })),
        revision: receipts.at(-1).revision });
      const replay = tableCopyGroupReceipts(board, userId, id);
      if (replay) {
        if (replay[0].proof.commandDigest !== digest) throw tableCopyConflict();
        return { receipt: groupReceipt(replay.map(item => item.receipt)), commits: [] };
      }
      const previous = previousId ? tableCopyGroupReceipts(board, userId, previousId) : undefined;
      const size = command.items?.length ?? previous?.length;
      if (!size || action === 'undo' && previous?.[0].proof.action === 'undo'
        || action === 'redo' && previous?.[0].proof.action !== 'undo') throw tableCopyConflict();
      const commits = [], receipts = [];
      let bytes = 0;
      // Les copies gardent leur disposition : tout le groupe se décale ensemble.
      const sources = command.items?.flatMap(({ sourceId }) => {
        const row = statement.objectById.get(boardId, sourceId);
        return row && !row.deleted ? [JSON.parse(row.payload)] : [];
      });
      const shift = sources?.length ? copyShift(sources.map(source => rotatedShapeBounds(source)), { bounds: boardCanvasBounds.read(boardId).bounds,
        taken: placesTaken(sources, () => neighbours(boardId)) }) : undefined;
      for (let index = 0; index < size; index++) {
        const itemId = tableCopyGroupMemberId(id, index);
        // A partial receipt can never be resumed as a new group.
        if (tableCopyReceipt(board, userId, itemId, id)) throw tableCopyConflict();
        const item = { id: itemId, action, draftScope, ...(action === 'copy' ? { ...command.items[index], observedRevision: command.observedRevision }
          : { previousId: tableCopyGroupMemberId(previousId, index), ...(command.observedRevision !== undefined && { observedRevision: command.observedRevision }) }) };
        const result = applyIndependentTableCopy(board, userId, item, { id, previousId, index, size, digest, shift });
        receipts.push(result.receipt);
        commits.push({ commit: result.commit, tableTextFormat: result.tableTextFormat });
        bytes += Buffer.byteLength(JSON.stringify({ type: 'op', ...result.commit, tableTextFormat: result.tableTextFormat }));
        if (bytes > atomicLifecycleMessageLimit) throw invalid('La copie des grilles dépasse la taille disponible pour cette action.');
        board = { ...board, revision: result.receipt.revision };
      }
      return { receipt: groupReceipt(receipts), commits };
    });
  }

  const stickyReactions = createStickyReactions(db, { namesAvailable: stickyReactionNames });
  const objectActivity = createObjectActivityReader(db);

  function canReceiveStickyReactions(board) {
    return Boolean(board && !privateWorkshop.isActive(board.id));
  }

  function readStickyReactionTarget(boardId, userId, principal, objectId, writing) {
    requireCurrentSession(userId, principal.sessionHash, Date.now());
    const board = requireBoardWithSso(boardId, userId, writing ? canComment : undefined, principal);
    if (privateWorkshop.isActive(boardId)) {
      throw new RequestError(409, 'sticky_reactions_private_workshop', 'Les réactions aux post-it sont suspendues pendant l’atelier privé.');
    }
    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted || JSON.parse(row.payload).type !== 'sticky') throw missingObject();
    if (boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) throw syncedCopyReadOnly();
    return { board, generation: row.created_revision };
  }

  function projectBoardTextFormat({ type, text }, format, capabilities) {
    if (!isEditableRichTextLabelType(type, capabilities?.shapeLabels) || format?.label?.basis !== (text ?? '').replace(/\r\n?/gu, '\n')) return null;
    return projectEditableLabelFormat(format, capabilities);
  }

  function boardTextFormatsForSnapshot(boardId, objects, capabilities) {
    const formats = boardRichText.active(boardId);
    const visibleFormats = [];
    for (const object of objects) {
      const projection = projectBoardTextFormat(object, formats.get(object.id), capabilities);
      if (projection) visibleFormats.push({ objectId: object.id, format: projection });
    }
    return visibleFormats;
  }

  function syncedCopySso(userId, principal) {
    if (!organizationSsoGate) return () => null;
    const leases = new Map();
    return board => {
      const organizationId = board.organization_id;
      if (!leases.has(organizationId)) leases.set(organizationId, requireOrganizationSso(organizationId, userId, principal));
      return leases.get(organizationId);
    };
  }

  function syncedCopyScope(source, target) {
    if (target.organization_id) return source.organization_id === target.organization_id
      ? { organizationId: target.organization_id, personalOwnerId: null } : null;
    return !source.organization_id && source.owner_id === target.owner_id
      ? { organizationId: null, personalOwnerId: target.owner_id } : null;
  }
  function readableSyncedOriginal(board, userId, objectId, requireSso, linkedOnly = false) {
    const anchor = statement.objectById.get(board.id, objectId);
    if (!anchor || anchor.deleted) throw unavailableSyncSource(404);
    const link = boardSyncedCopies.origin(board.id, objectId, anchor.created_revision);
    if (linkedOnly && !link) throw unavailableSyncSource(404);
    const source = link ? access(link.boardId, userId) : board;
    if (!source || replicationRestricted(source)) throw unavailableSyncSource(404);
    const scope = syncedCopyScope(source, board);
    if (!scope || (link && (scope.organizationId !== link.organizationId || scope.personalOwnerId !== link.personalOwnerId))) {
      throw unavailableSyncSource(404);
    }
    const sourceObjectId = link?.objectId ?? objectId;
    const original = link ? statement.objectById.get(source.id, sourceObjectId) : anchor;
    if (!original || original.deleted || (link && original.created_revision !== link.generation)) {
      throw unavailableSyncSource(404);
    }
    requireSso(source);
    const content = syncedCopyContent(original.payload);
    if (!content || link && presentationOutline.curtain(source.id)?.(sourceObjectId)) throw unavailableSyncSource(404);
    return { source, scope, sourceObjectId, generation: original.created_revision, content, anchor, original };
  }

  function syncedTable(board, userId, objectId, requireSso) {
    const { source, sourceObjectId, generation, content, anchor, original, scope } = readableSyncedOriginal(board, userId, objectId, requireSso, true);
    if (content.type !== 'table') throw unavailableSyncSource(404);
    const locked = Boolean(JSON.parse(anchor.payload).locked || JSON.parse(original.payload).locked);
    const table = {
      text: content.text ?? null,
      columnFields: tableFields.read(source.id, sourceObjectId, generation, content.text),
      adjustable: !locked && canEdit(source.role) && canEdit(board.role) && !replicationRestricted(board),
    };
    return { table, source, sourceObjectId, generation, copyGeneration: anchor.created_revision, locked, scope };
  }

  const attachmentAccess = { requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso, requireReplication, transaction };
  const attachmentPreviewStore = createAttachmentPreviewStore(db);
  const boardAttachments = createBoardAttachments(db, { ...attachmentAccess, boardUnderRetentionHold, previews: attachmentPreviewStore, blockedFor: organizationFilePolicy.blockedFor,
    requireUpload: (boardId, userId) => {
      workshopTools.requireTool(boardId, userId, 'import');
      if (privateWorkshop.isActive(boardId)) throw filePrivateWorkshop();
    } });
  function requireAttachmentPageSource(boardId, userId, scope, fileId, fileVersion, principal) {
    const board = requireWriteBoardWithSso(boardId, userId, scope, principal);
    requireReplication(board);
    boardAttachments.requirePdf(boardId, userId, fileId, fileVersion);
    return board;
  }
  const attachmentPreviews = createAttachmentPreviews(attachmentPreviewStore, { ...attachmentAccess,
    requirePdf: boardAttachments.requirePdf, requireActive: boardAttachments.requireActive,
    requireOpenRound: boardId => { if (privateWorkshop.isActive(boardId)) throw filePrivateWorkshop(); } });
  const attachmentTranscripts = createAttachmentTranscripts(db, {
    ...attachmentAccess, requireVideo: boardAttachments.requireVideo,
    requireOpenWriting(boardId) { if (!writingVisibility.open(boardId)) throw textPrivateWorkshop(); },
  });
  const documentSuggestions = createDocumentSuggestions(db, {
    // Une suggestion se lit aussitôt chez les autres, avec le nom de son auteur.
    requireOpenWriting(boardId) { if (!writingVisibility.open(boardId)) throw textPrivateWorkshop(); },
    transaction, requireWriteBoard: requireWriteBoardWithSso, readBoardObject: (boardId, objectId) => statement.objectById.get(boardId, objectId),
    writeDocument(board, userId, operation) {
      const revision = board.revision + 1;
      const time = revisionTime();
      writeOperation(board.id, userId, operation, operationSignature(operation), revision, time, { requireUnlocked: true });
      statement.updateRevision.run(revision, time, board.id);
      return revision;
    },
  });
  const startViews = createStartViews(db, { requireBoard: requireBoardWithSso, transaction, recordBoardEvent });
  const presenterNotes = createPresenterNotes(db, { requireBoard: requireBoardWithSso, transaction, now: deletedObjects.now });
  const presentationSequences = createPresentationSequences(db, { requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso,
    canFacilitate: facilitation.canFacilitate, transaction });
  const mayRevealSteps = (boardId, userId) => facilitates(boardId, userId) && !replicationRestricted(access(boardId, userId));
  /** Ce qu’un export doit cacher à cette personne : `hidden`, le nom du rideau de chaque étape, et le tableau tel qu’elle peut l’obtenir. Rien si rien n’est masqué. */
  function exportCurtains(boardId, userId) {
    const covers = presentationOutline.covers(boardId);
    if (!covers.length || mayRevealSteps(boardId, userId)) return undefined;
    const { hidden, names, objects } = concealCovered(Array.from(statement.boardObjects.iterate(boardId), ({ payload }) => JSON.parse(payload)), covers);
    return { hidden, names, shown: new Map(objects.map(object => [object.id, object])) };
  }
  const presentationOutline = createPresentationOutline(db, {
    transaction, requireBoard: requireBoardWithSso, requireWriteBoard: requireWriteBoardWithSso, replicationRestricted,
    canFacilitate: facilitation.canFacilitate,
    // Quand la classification réserve le plan au propriétaire, une personne désignée n’ouvre pas non plus un rideau par un autre geste.
    mayReveal: mayRevealSteps,
    privateRoundActive: boardId => privateWorkshop.isActive(boardId),
    linkedCopy: (boardId, id, generation) => boardSyncedCopies.isLinked(boardId, id, generation),
    hasLinkedCopies: boardId => boardSyncedCopies.has(boardId),
    readableElsewhere: boardId => boardReadGrants.hasActive(boardId) || versionEmbeds.isPublished(boardId),
    recordEvent: recordBoardEvent, coverChanged: (boardId, stepId) => objectThreads.restart(boardId, stepId), announceRestored: onRestoredCovers, now: deletedObjects.now,
  });
  const wholeReturns = createWholeReturns(db, { deletedObjects, imageCrops, outline: presentationOutline, notes: presenterNotes, syncedCopies: boardSyncedCopies,
    convertedSince: (...place) => Boolean(statement.objectTypeConvertedSince.get(...place)),
    // Une suppression de visiteur n’a pas de compte : seul son historique, ou une personne du tableau, la défait.
    remover: (boardId, revision) => statement.operationAtRevision.get(boardId, revision)?.user_id ?? null,
    mayPlan: (boardId, userId) => userId !== null && facilitates(boardId, userId) && !replicationRestricted(access(boardId, userId)),
    mayShareView: (boardId, userId) => userId !== null && access(boardId, userId)?.role === 'owner',
    mayLink(sourceId, userId) {
      const source = userId === null ? undefined : access(sourceId, userId);
      if (!source || !canEdit(source.role) || replicationRestricted(source)) return false;
      try { organizations.refuseBoardGuest(sourceId, userId); return true; }
      catch (error) { if (error instanceof RequestError) return false; throw error; }
    } });
  settleCovers = presentationOutline.settleCovers;
  const boardAi = createBoardAi(db, {
    transaction, access, organizations, requireCurrentSession, requireWriteBoard: requireWriteBoardWithSso, canEdit, replicationRestricted,
    privateRound: privateWorkshop.isActive, curtain: presentationOutline.curtain, linkedCopy: (boardId, id, generation) => boardSyncedCopies.isLinked(boardId, id, generation),
    mayReveal: mayRevealSteps,
    levelOf: boardClassification.delegation, recordEvent: organizationAudit.record, closedVotes: (...place) => voting.closedTotals(...place), keepsVotes: (...place) => voting.keepsClosed(...place),
    labelsOf: organizationId => Array.from(boardClassification.publishedLabels([organizationId]).get(organizationId)?.values() ?? [], ({ id, name }) => ({ id, name })),
  });
  const liveTargets = { privateRoundActive: privateWorkshop.isActive, linkedCopies: boardId => boardSyncedCopies.has(boardId), curtain: createCurtainReader(db, presentationOutline.curtain),
    linkedCopy: (boardId, id, generation) => boardSyncedCopies.isLinked(boardId, id, generation) };
  // Les gestes des visiteurs se préparent plus bas : cette règle ne se lit qu’à l’envoi.
  const typingTargets = createTypingTargets(db, { ...liveTargets, visitorWrites: (...place) => visitorEdits.writesText(...place) });
  const motionTargets = createMotionTargets(db, { ...liveTargets, 
    visitorMoves: (boardId, object) => isVisitorEditable(object) && !isPlanner(object) && !isPlannerColumn(object),
    // Depuis un lien, une grille et ce qu’elle range ne bougent qu’avec une zone qui les emporte.
    visitorCarried: (boardId, object) => Boolean(object.gridArea) || inGrid(boardId, object) });
  /** `covered` : une étape masquée peut cacher un objet, et toute écriture du tableau compte alors pour ces aperçus. */
  const liveVerdicts = (boardId, streams, shows) => {
    const time = performance.now();
    return { covered: Boolean(liveTargets.curtain(boardId)), shown: streams.map(({ visitor, ...stream }) => shows({ ...stream, visitor, client: { visitor } }, time)) };
  };
  const versionReplays = createVersionReplays(db, {
    requireBoard: requireBoardWithSso, requireOrganizationSso, transaction, recordEvent: recordBoardEvent,
  });
  const workshop = createWorkshop(db, requireBoardWithSso, transaction, facilitation);
  const readTags = boardId => boardTags.read(boardId).tags;
  const versionEmbeds = createVersionEmbeds(db, { transaction, appOrigin: versionEmbedsOrigin, now: versionOptions.now, readTags,
    requireOwner: (boardId, userId) => requireBoard(boardId, userId, role => role === 'owner'),
  });
  const liveBoardEmbeds = createLiveBoardEmbeds(db, { transaction, requireCurrentSession, appOrigin: liveBoardEmbedsOrigin, now: versionOptions.now,
    requireOwner: (boardId, userId) => requireBoard(boardId, userId, role => role === 'owner'), readBackground: boardAppearance.read,
    readOutlineCovers: presentationOutline.covers,
  });
  const roomChat = createRoomChat(db, { requireBoard: requireBoardWithSso, canComment, transaction });
  const quizTiming = createPresentationQuizTiming(db);
  const audienceRanking = audienceQuizRankingEnabled ? createActivityAudienceRanking(db, { quizTiming }) : undefined;
  const activities = createActivities(db, requireBoardWithSso, activityTransaction, quizTiming, audienceRanking);
  const organizationActivityAudience = createOrganizationActivityAudience(db, {
    enabled: activityAudienceEnabled, ownedByGuest: organizations.guestSpaceOf, transaction, requireOrganizationOwner: requireOrganizationOwnerWithSso, requireOrganizationAdministrator: requireOrganizationAdministratorWithSso,
    requireCurrentSession, readSsoPolicy: readGrantSsoPolicies?.read, classification: boardClassification.delegation,
    recordEvent: organizationAudit.record,
  });
  const activityAudience = createActivityAudience(db, {
    transaction: activityTransaction, requireBoard: requireBoardWithSso, organization: organizationActivityAudience, activities, recordBoardEvent,
    ranking: audienceRanking,
  });
  const presentationQuizzes = createPresentationQuizzes(db, {
    requireBoard: requireBoardWithSso, requireCurrentSession, transaction: activityTransaction, presentationSequences, activities,
    deferPublicationCleanup: dbPath !== ':memory:', quizTiming, activityAudience, audienceRanking,
  });
  const limitActivityExports = createActivityExportBudget();
  const readVisitorSsoPolicy = readGrantSsoPolicies?.read;
  const memberOf = (principal, organizationId, requireRole) => {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    requireRole(organizationId, principal.accountId, principal);
  };
  const organizationVisitorOptions = createOrganizationVisitorOptions(db, {
    transaction, rules: applicationRules, installed: () => visitorOptionsInstalled, readSsoPolicy: readVisitorSsoPolicy, ssoGuarded: () => Boolean(ssoRegistry), ownerProblem: readVisitorSsoPolicy && createOrganizationSsoOwnerCheck(db), recordEvent: organizationAudit.record,
    authorizeOwner: (principal, organizationId) => memberOf(principal, organizationId, requireOrganizationOwnerWithSso),
    authorizeReader: (principal, organizationId) => memberOf(principal, organizationId, requireOrganizationAdministratorWithSso),
    retireLinks: organizationId => organizationVisitorPolicy.retireLinks(organizationId),
  });
  const organizationVisitorPolicy = createOrganizationVisitorPolicy(db, {
    options: organizationVisitorOptions, rules: applicationRules,
    enabled: visitorLinksEnabled, contributionEnabled: visitorContributionEnabled, ownedByGuest: organizations.guestSpaceOf,
    transaction, requireOrganizationOwner: requireOrganizationOwnerWithSso, requireOrganizationAdministrator: requireOrganizationAdministratorWithSso, requireCurrentSession,
    readSsoPolicy: readGrantSsoPolicies?.read, classification: boardClassification.delegation,
    publishedLabels: organizationId => boardClassification.admin(organizationId).published?.labels ?? [],
    recordEvent: organizationAudit.record,
  });
  const visitorComments = createVisitorComments(db, processKey('visitor-comments'));
  /** Rend un objet du tableau, ou ce qu’il était avant d’être supprimé. */
  const beforeRemoval = (boardId, cutoff) => id => {
    const row = statement.objectById.get(boardId, id);
    const lost = row?.deleted ? deletedObjects.find(boardId, deletedObjects.latestRevision(boardId, id) ?? 0, cutoff) : row;
    return lost && JSON.parse(lost.payload);
  };
  const writeGroupBatch = createGroupBatch(db, {
    requireSeen, hasPreparedFrame: (...frame) => frameStages.hasPreparedFrame(...frame), frameProtected: frameStageProtected, isPlannerPart: object => isPlanner(object) || isPlannerColumn(object),
    coverGuard: presentationOutline.coverGuard, curtain: presentationOutline.curtain, revisionTime, updateRevision: statement.updateRevision,
    observeGrids: (...observed) => gridAreaWrites.observe(...observed), withGridPermits: (...permitted) => gridAreas.withPermits(...permitted), settleGrids: settleGridAreas,
    writeOperation, settlePlanners, watchPlanner: (...change) => plannerWrites.watch(...change), displaceThreads: (...change) => objectThreads.displace(...change),
    threads: { mark: () => objectThreads.mark(), rewind: mark => objectThreads.rewind(mark) }, isTerminalFailure, previousRejection,
    objectNotFound: missingObject, gridManaged: gridAreaManaged,
  });
  const visitorEdits = createVisitorEdits({
    db, objectById: statement.objectById, updateRevision: statement.updateRevision, writeSceneOperation, revisionTime, boardRichText,
    deletedObjects, facilitatorLocks, boardSyncedCopies, frameHierarchy, boardCanvasBounds, workshopTools,
    hasComments: visitorComments.has,
    isReferenced: (boardId, ids) => [clusterComment, clusterLocalSyncedCopies].some(kept => kept.get(boardId, JSON.stringify(ids))),
    isLinkedStep,
    hasCellRules: (boardId, { id, text }, generation) => tableFields.read(boardId, id, generation, text).fields !== null
      || Boolean(boardRichCells.read(boardId, id, generation)),
    areaAround, areaHolds, areaTakesBack, managedByGrid: inGrid, gridAreaManaged, plannerManaged: (boardId, operation) => plannerWrites.refusesVisitor(boardId, operation), objectReplaced, syncedCopyReadOnly, gridPermitRequired: gridAreaPermitRequired,
    withGridPermits: (...writes) => gridAreas.withPermits(...writes),
    coverGuard: presentationOutline.coverGuard,
    requireCovered: (boardId, saved, object, cutoff) => presentationOutline.requireRecoverable(boardId, null, saved, object, beforeRemoval(boardId, cutoff)),
  });
  const visitorLinks = createVisitorLinks(db, {
    transaction, linkKey: createVisitorLinkKey(dbPath, processSecret), requireOwner: (boardId, userId) => requireBoard(boardId, userId, (role) => role === 'owner'),
    organizationPolicy: organizationVisitorPolicy, allowsVisitors: applicationRules.allowsVisitors, requireCurrentSession, contributionEnabled: visitorContributionEnabled, recordEvent: recordBoardEvent,
    readOutlineCovers: presentationOutline.covers, readCanvasBounds: boardId => boardCanvasBounds.read(boardId).bounds,
    readAvatars: boardId => boardSettings.read(boardId).avatars,
    historyV13Available: () => visitorV13Installed, historyV13StylesEnabled: visitorHistoryV13StylesEnabled,
    accountActive, privateRound: privateWorkshop.isActive,
    breakoutActive: visitorBreakoutActive,
    edits: visitorEdits,
    allowPen: boardId => !workshopTools.hiddenFromParticipants(boardId).includes('drawing'),
    hiddenTools: workshopTools.hiddenFromParticipants,
    mutateNote: mutateVisitorNote, mutateNoteHistory: mutateVisitorNoteHistory, requireReceiptTarget: requireVisitorReceiptTarget,
    visitorComments,
    hidesObject: presentationOutline.hides,
    requireCommentTarget: (boardId, objectId, generation) => requireVisitorReceiptTarget(boardId, objectId, generation, 'update', 'sticky'),
    readBackground: boardAppearance.read, readStartView: startViews.read, readTags,
    iterateObjects: visitorObjects,
    objectBytes: boardId => statement.visitorObjectBytes.get(boardId).bytes,
    projectionRevisions: (boardId, after, through, limit) => statement.visitorProjectionRevisions.iterate({ boardId, after, through, limit }),
    projectionObjects: (boardId, ids, maxPayloadBytes) => statement.visitorProjectionObjects.iterate({
      boardId, ids: JSON.stringify(ids), maxPayloadBytes, contribution: 1,
    }),
    projectTextFormat: (object, format) => projectBoardTextFormat(object, format, { lists: true, links: false, highlights: true }),
  });
  const voting = createVoting(db, { requireBoard: requireBoardWithSso, canFacilitate: facilitation.canFacilitate, transaction: activityTransaction,
    recordDeletion: (boardId, userId) => recordBoardEvent(boardId, 'board.voting.deleted', userId),
    authorizeVisitor: visitorLinks.votingBoard, authorizeVisitorReader: visitorLinks.votesBoard, curtain: presentationOutline.curtain, covers: presentationOutline.covers,
    privateRoundActive: privateWorkshop.isActive });
  const visitorPresentation = createVisitorPresentation({ transaction: activityTransaction, authorize: visitorLinks.votingBoard, requireTurn: voting.requireVisitorTurn,
    breakoutActive: visitorBreakoutActive, outline: presentationOutline, sequences: presentationSequences });

  function memberVisitorCommentTopic(boardId, userId, principal, objectId, createdRevision) {
    if (principal?.kind !== 'member' || principal.accountId !== userId || !principal.sessionHash
      || (principal.accountPins && (principal.accountPins.length !== 1 || principal.accountPins[0] !== userId))) {
      throw new RequestError(403, 'visitor_comment_account_changed', 'Rouvrez le tableau avec le compte actif.');
    }
    requireCurrentSession(userId, principal.sessionHash, Date.now());
    requireBoardWithSso(boardId, userId, undefined, principal);
    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted || JSON.parse(row.payload).type !== 'sticky') throw missingObject();
    if (createdRevision !== undefined && createdRevision !== row.created_revision) throw objectReplaced();
    return { boardId, objectId, createdRevision: row.created_revision };
  }
  // Une image antérieure a pu créer des liens plus larges que le plafond.
  if (applicationRules.settings().revision) transaction(() => applicationRules.retireVisitorLinks());
  /** Tout ce qu’un compte suspendu, par l’annuaire ou par l’administration générale, avait ouvert vers l’extérieur. */
  function revokeOwnedAccess(userId) {
    organizations.closeInvitesOf(userId);
    expireOwnerInvites.run(userId);
    boardInviters.forgetAuthor(userId);
    visitorLinks.revokeOwner(userId);
    organizationVisitorOptions.retireGivenBy(userId);
    activityAudience.revokeOwner(userId);
  }
  const scimDirectory = createScimDirectory(db, {
    transaction, eraseBoardLocalDataKeys: userId => statement.deleteBoardLocalDataKeys.run(userId),
    revokeOwnedVisitorLinks: revokeOwnedAccess,
    enrollOrganizationMember(organizationId, userId) {
      try { organizations.enrollDirectoryMember(organizationId, userId); }
      catch (error) {
        if (error instanceof RequestError && error.code === 'organization_not_found') {
          throw new ScimError(404, undefined, 'Directory organization not found.');
        }
        if (error instanceof RequestError && error.code === 'organization_limit') return;
        throw error;
      }
    },
  });
  const scimGroups = createScimGroups(db, {
    transaction, ensureDirectory: scimDirectory.ensure,
    linkedTargets(directoryId, groupId) {
      const spaceIds = spaceGroupGrants.linkedSpaces(directoryId, groupId);
      const boardIds = new Set([...boardGroupGrants.linkedBoards(directoryId, groupId), ...spaceGroupGrants.boardsForSpaces(spaceIds)]);
      return { boardIds: [...boardIds], spaceIds };
    },
    updateMemberships: organizations.applyGroupMemberships,
  });

  function groupGrantContext(boardId, userId, principal) {
    requireBoardWithSso(boardId, userId, role => role === 'owner', principal);
    const scope = organizations.boardScope(boardId);
    if (!scope) throw missingBoard();
    const { organization_id: organizationId } = scope;
    const canAdd = directoryScope?.organizationId === organizationId && organizations.administers(organizationId, userId);
    return { organizationId, canAdd, spaceId: scope.space_id };
  }

  const groupedPatchFields = new Set(['x', 'y', 'text']);
  const groupedOperationFields = new Set(['kind', 'id', 'objectId', 'patch', 'expectedText']);

  /** Un nœud supprimé qui revient sous le même parent. Son identifiant seul ne dit rien : il pourrait servir à allonger une branche. */
  function returnsToParent(boardId, object, previous) {
    if (!previous || !object.mindMapParentId) return false;
    const deletedRevision = deletedObjects.latestRevision(boardId, object.id);
    const kept = deletedRevision !== undefined && deletedObjects.find(boardId, deletedRevision);
    return Boolean(kept) && JSON.parse(kept.payload).mindMapParentId === object.mindMapParentId;
  }

  /** Ce que l’écriture seule permet de dire, sans lire son objet. */
  function mayGroupCanvasOperation(operation) {
    if (operation.kind !== 'update' || Object.keys(operation).some(key => !groupedOperationFields.has(key))) return false;
    const fields = Object.keys(operation.patch);
    return fields.length > 0 && fields.every(key => groupedPatchFields.has(key));
  }

  const listedPatchFields = new Set(['x', 'y', 'w', 'h', 'text', 'fill', 'color', 'stroke', 'strokeWidth', 'textColor', 'opacity', 'locked']);
  /** Un grand geste arrive en listes : seules les écritures qui n’en entraînent pas d’autres y passent. */
  function canListOperation(boardId, operation) {
    if (operation.kind !== 'update' || Object.keys(operation).some(key => !groupedOperationFields.has(key))
      || Object.keys(operation.patch).some(key => !listedPatchFields.has(key))) return false;
    const row = statement.objectById.get(boardId, operation.objectId);
    // Retiré entre-temps : l’écriture se refuse sans rien entraîner.
    return !row || Boolean(row.deleted) || JSON.parse(row.payload).type !== 'frame'
      && !gridAreaWrites.observe(boardId, [operation]) && !plannerWrites.concerns(boardId, operation);
  }

  function canGroupCanvasOperation(boardId, operation) {
    if (!mayGroupCanvasOperation(operation)) return false;
    const row = statement.objectById.get(boardId, operation.objectId);
    if (!row || row.deleted) return false;
    const object = JSON.parse(row.payload);
    return object.type === 'sticky' && !managedByGrid(boardId, object);
  }

  // Les post-it d’une zone en grille gardent la place et la silhouette que la grille leur donne ; les objets posés dessous restent libres.
  const managedByGrid = (boardId, object) => object.type === 'sticky' && inGrid(boardId, object);

  function inGrid(boardId, object) {
    if (!object.frameParentId) return false;
    const parent = statement.objectById.get(boardId, object.frameParentId);
    return Boolean(parent && !parent.deleted && JSON.parse(parent.payload).gridArea);
  }

  /** Une grille tient cet objet, directement ou par les zones où il se trouve. */
  function underGrid(boardId, object) {
    const seen = new Set();
    for (let id = object.frameParentId; id && !seen.has(id);) {
      seen.add(id);
      const row = statement.objectById.get(boardId, id);
      const area = row && !row.deleted ? JSON.parse(row.payload) : undefined;
      if (area?.gridArea) return true;
      id = area?.frameParentId;
    }
    return false;
  }

  // Range les grilles touchées par une écriture, à la suite de ses révisions et dans la même transaction.
  function settleGridAreas(boardId, userId, changes, lastRevision, time, previousBoardRevision) {
    let revision = lastRevision;
    // Toute une grille bouge : le rideau d’une étape masquée se vérifie une fois, quand elle est rangée.
    const coverGuard = presentationOutline.coverGuard(boardId, userId);
    const settled = gridAreaWrites.settle(boardId, changes, ({ objectId, patch }) => {
      const op = { id: randomUUID(), kind: 'update', objectId, patch };
      revision += 1;
      writeOperation(boardId, userId, op, signature({ ...op, [gridSettledField]: true }), revision, time, { validatedFrameBatch: true, previousBoardRevision, coverGuard });
      return { op, revision, userId };
    });
    coverGuard?.check();
    return settled;
  }

  // Étiquettes, rang et taille des colonnes d’un planificateur, à la suite des révisions du geste.
  function settlePlanners(boardId, userId, lastRevision, time, previousBoardRevision, formerTags) {
    let revision = lastRevision;
    let coverGuard;
    const settled = plannerWrites.settle(boardId, ({ objectId, patch }) => {
      coverGuard ??= presentationOutline.coverGuard(boardId, userId);
      const op = { id: randomUUID(), kind: 'update', objectId, patch };
      revision += 1;
      writeOperation(boardId, userId, op, signature({ ...op, [gridSettledField]: true }), revision, time, { validatedFrameBatch: true, previousBoardRevision, coverGuard });
      return { op, revision, userId };
    }, { tags: !privateWorkshop.isActive(boardId), formerTags });
    coverGuard?.check();
    return settled;
  }

  // Une création ou une suppression dans une grille : l’opération et le rangement passent ensemble ou pas du tout.
  function writeWithGrids(board, userId, operation, payload, revision, time, options) {
    const grids = gridAreaWrites.observe(board.id, [operation]);
    const planner = plannerWrites.concerns(board.id, operation);
    if (!grids && !planner) return writeOperation(board.id, userId, operation, payload, revision, time, options);
    db.exec('SAVEPOINT grid_change');
    try {
      const changes = grids ? gridAreas.withPermits(board.id, grids.permits, () =>
        writeOperation(board.id, userId, operation, payload, revision, time, { ...options, settledGrids: grids.grids }))
        : writeOperation(board.id, userId, operation, payload, revision, time, options);
      const settled = grids ? settleGridAreas(board.id, userId, grids, revision, time, board.revision) : [];
      settled.push(...settlePlanners(board.id, userId, settled.at(-1)?.revision ?? revision, time, board.revision));
      db.exec('RELEASE grid_change');
      return { ...changes, settled };
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK TO grid_change; RELEASE grid_change;');
      throw error;
    }
  }

  /** `touched` : révisions qu’un envoi groupé n’écrira qu’une fois, après son dernier geste. */
  function applyOperationWithinTransaction(board, userId, operation, scope, touched) {
    const boardId = board.id;
    const { payload, previous } = operationEntry(boardId, userId, operation, scope);
    if (previous) return { duplicate: true, revision: previous.revision };
    if (seenWrites) requireSeen(board, userId, [operation], seenWrites);
    const revision = board.revision + 1;
    const time = revisionTime();
    let changes;
    let tags;
    const threadsBefore = objectThreads.mark();
    try {
      if (operation.expectedDiagramMove) checkDiagramMove(board, operation);
      const recorded = operation.expectedFrameLayout?.pictogramColor && checkPictogramColor(board, operation);
      const write = () => {
        const written = writeWithGrids(board, userId, operation, payload, revision, time);
        if (recorded) recolorRecordedCrop(boardId, recorded, operation.patch.url, revision);
        return written;
      };
      if (operation.boardTags) ({ written: changes, tags } = boardTags.write(boardId, operation.boardTags, write));
      else changes = write();
    }
    catch (error) {
      if (!isTerminalFailure(error)) throw error;
      objectThreads.rewind(threadsBefore);
      statement.rememberRejection.run(scope, 'op', operation.id, error.code);
      return { rejection: error };
    }
    const reached = changes?.settled?.at(-1)?.revision ?? revision;
    if (touched) touched.set(boardId, [reached, time]);
    else statement.updateRevision.run(reached, time, boardId);
    return { duplicate: false, revision, ...(changes?.settled?.length && { settled: changes.settled }), ...(tags && { boardTags: tags }), ...(changes?.tableFields && { tableFields: changes.tableFields }),
      ...(changes?.textFormat && { textFormat: changes.textFormat }), ...(changes?.returnedBackground && { returnedBackground: changes.returnedBackground }), ...(changes?.returnedStep && { returnedStep: true }), ...(changes?.clearedSuggestions && { clearedSuggestions: changes.clearedSuggestions }), ...(changes?.tableTextFormat !== undefined && { tableTextFormat: changes.tableTextFormat }),
      ...(changes?.notificationRecipients && { notificationRecipients: changes.notificationRecipients }) };
  }

  function applyOperation(boardId, userId, operation, scope, principal, sessionHash) {
    const result = transaction(() => {
      if (sessionHash) requireCurrentSession(userId, sessionHash, Date.now());
      if (operation.expectedFrameLayout?.pictogramColor) {
        if (principal?.kind !== 'member' || principal.accountId !== userId || principal.accountPins?.length !== 1
          || principal.accountPins[0] !== userId) throw invalid('Rouvrez le tableau avec le compte actif.');
        requireCurrentSession(userId, principal.sessionHash, Date.now());
      }
      return applyOperationWithinTransaction(requireWriteBoardWithSso(boardId, userId, scope, principal), userId, operation, scope);
    });
    if (result.rejection) throw result.rejection;
    return result;
  }

  function applyCurrentSessionOperation(boardId, userId, operation, scope, sessionHash, principal) {
    const result = transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
      return applyOperationWithinTransaction(board, userId, operation, scope);
    });
    if (result.rejection) throw result.rejection;
    return result;
  }

  const textBackgroundUnavailable = () => new RequestError(409, 'text_background_unavailable', 'Quittez l’atelier privé pour modifier ce fond.');

  function requireTextBackgroundTarget(board, objectId, { observedRevision, expectedColor }) {
    const boardId = board.id;
    const row = statement.objectById.get(boardId, objectId);
    if (!row || row.deleted) throw missingObject();
    if (row.created_revision > observedRevision || observedRevision > board.revision
      || statement.objectTypeConvertedSince.get(boardId, objectId, observedRevision)) throw objectReplaced();
    const object = JSON.parse(row.payload);
    if (object.locked) throw new RequestError(409, 'object_locked', 'Ce texte est verrouillé.');
    if (!isTextBackgroundTarget(object)) throw invalid('Sélectionnez un texte autonome et visible pour modifier son fond.');
    if (boardSyncedCopies.isLinked(boardId, object.id, row.created_revision)
      || boardSyncedCopies.isActiveOrigin(boardId, object.id, row.created_revision)) throw syncedCopyReadOnly();
    if (visibleTextBackground(boardId, object.id, row.created_revision) !== expectedColor) {
      throw new RequestError(409, 'text_background_changed', 'L’arrière-plan du texte a changé.');
    }
    return row.created_revision;
  }

  function writeTextBackground(boardId, userId, { id, objectId }, generation, color, payload, revision, time) {
    if (color === null) statement.clearTextBackground.run(boardId, objectId);
    else statement.setTextBackground.run(boardId, objectId, generation, revision, color);
    noteLastEditor.rememberNative(boardId, objectId, generation, revision, true);
    statement.insertOperation.run(boardId, revision, userId, id, payload, time);
  }

  /** Fonds de textes et d’autres objets : tous changent, ou aucun. */
  function applyColorBatch(boardId, userId, batch, id, scope, sessionHash, principal) {
    const result = transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
      if (privateWorkshop.isActive(boardId)) throw textBackgroundUnavailable();
      return writeOperationBatch(board, userId, batch.operations, id, scope, { colorBatch: batch });
    });
    if (result.rejection) throw result.rejection;
    return result;
  }

  function applyTextBackground(boardId, userId, operation, scope, sessionHash, principal) {
    const result = transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
      if (privateWorkshop.isActive(boardId)) {
        throw textBackgroundUnavailable();
      }

      const { expectedTextBackground, ...plain } = operation;
      const { observedRevision, expectedColor, color } = expectedTextBackground;
      const textBackgroundHash = createHash('sha256').update(signature([scope, observedRevision, expectedColor, color])).digest('hex');
      const { payload, previous } = operationEntry(boardId, userId, plain, scope, operationSignature({ ...plain, textBackgroundHash }));
      const row = statement.objectById.get(boardId, plain.objectId);
      const sameIncarnation = Boolean(row && !row.deleted && row.created_revision <= observedRevision && observedRevision <= board.revision
        && !statement.objectTypeConvertedSince.get(boardId, plain.objectId, observedRevision));
      if (previous) return { duplicate: true, revision: previous.revision, textBackgroundTargetCurrent: sameIncarnation };

      try {
        requireTextBackgroundTarget(board, plain.objectId, expectedTextBackground);
      } catch (error) {
        if (!isTerminalFailure(error)) throw error;
        statement.rememberRejection.run(scope, 'op', plain.id, error.code);
        return { rejection: error };
      }

      const revision = board.revision + 1;
      const time = revisionTime();
      writeTextBackground(boardId, userId, plain, row.created_revision, color, payload, revision, time);
      statement.updateRevision.run(revision, time, boardId);
      return { duplicate: false, revision, textBackground: color };
    });
    if (result.rejection) throw result.rejection;
    return result;
  }

  function applyRichText(boardId, userId, operation, scope, sessionHash, principal, { lists = false, links = false, shapeLabels = false, highlights = false } = {}) {
    const result = transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
      const { observedRevision, expectedTextFormat, textFormat, ...plain } = operation;
      const expected = normalizeEditableLabelFormat(expectedTextFormat, plain.expectedText, { lists, links, highlights });
      const chosen = normalizeEditableLabelFormat(textFormat, plain.patch.text ?? plain.expectedText, { lists, links, highlights });
      const richTextHash = createHash('sha256').update(signature([observedRevision, expected, chosen])).digest('hex');
      const { payload, previous } = operationEntry(boardId, userId, plain, scope, operationSignature({ ...plain, richTextHash }));
      const convertedSinceObservation = statement.objectTypeConvertedSince.get(boardId, plain.objectId, observedRevision);
      if (previous) {
        const target = statement.objectById.get(boardId, plain.objectId);
        const richTextTargetCurrent = Boolean(target && !target.deleted && target.created_revision <= observedRevision && !convertedSinceObservation);
        return { duplicate: true, revision: previous.revision, richTextTargetCurrent };
      }

      const revision = board.revision + 1;
      const time = revisionTime();
      let shapeLabel;
      let settled;
      let next;
      try {
        // La mise en forme porte aussi des adresses écrites à la main.
        if (!writingVisibility.open(boardId)) throw textPrivateWorkshop();
        const row = statement.objectById.get(boardId, plain.objectId);
        if (!row || row.deleted) throw missingObject();
        if (row.created_revision > observedRevision || observedRevision > board.revision || convertedSinceObservation) throw objectReplaced();
        const object = JSON.parse(row.payload);
        if (!isEditableRichTextLabelType(object.type, shapeLabels)) throw invalid('Sélectionnez un libellé compatible avec le texte enrichi.');
        shapeLabel = richTextShapeLabelTypes.includes(object.type);
        if (shapeLabel && boardSyncedCopies.isLinked(boardId, object.id, row.created_revision)) throw syncedCopyReadOnly();
        const current = boardRichText.read(boardId, object.id, row.created_revision);
        if (!lists && current?.label?.list) throw richTextListRequired();
        if (!links && hasRichTextLinks(current)) throw richTextLinkRequired();
        if ((object.text ?? null) !== plain.expectedText || !seesFormat(current, expected)) throw richTextChanged();
        const text = plain.patch.text ?? plain.expectedText;
        next = keepUnseenHighlights(current, expected, chosen, text);
        if (!highlights && text !== plain.expectedText) next = boardRichText.returning(boardId, object.id, row.created_revision, next, text);

        boardRichText.withPermit(boardId, object.id, () => {
          settled = writeWithGrids(board, userId, plain, payload, revision, time, { requireUnlocked: true, richTextEdit: true,
            noteFormatChanged: signature(current) !== signature(next) })?.settled;
          boardRichText.write(boardId, object.id, row.created_revision, next);
        });
      } catch (error) {
        if (!isTerminalFailure(error)) throw error;
        statement.rememberRejection.run(scope, 'op', plain.id, error.code);
        return { rejection: error };
      }
      statement.updateRevision.run(settled?.at(-1)?.revision ?? revision, time, boardId);
      return { duplicate: false, revision, textFormat: next, ...(settled?.length && { settled }), ...(shapeLabel && { shapeLabel }) };
    });
    if (result.rejection) throw result.rejection;
    return result;
  }

  function applyRichCell(boardId, userId, operation, scope, sessionHash, principal, { cellLists, cellLinks } = {}) {
    const result = transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
      if (hidesWriting(boardId)) {
        throw new RequestError(409, 'rich_cell_private_workshop', 'Terminez l’atelier privé avant de modifier cette cellule.');
      }
      const { id, objectId, observedRevision, expectedTableFields, rowId, columnId, expectedText, text } = operation;
      const codec = { lists: cellLists, links: cellLinks };
      const expected = normalizeEditableLabelFormat(operation.expectedTextFormat, expectedText, codec);
      const next = normalizeEditableLabelFormat(operation.textFormat, text, codec);
      const op = { id, kind: 'update', objectId, patch: {} };
      const richCellHash = createHash('sha256').update(signature([scope, observedRevision, expectedTableFields,
        rowId, columnId, expectedText, expected, text, next])).digest('hex');
      const richCellKey = tableRichCellKey(rowId, columnId);
      const { payload, previous } = operationEntry(boardId, userId, op, scope,
        signature({ ...op, richCellHash, richCellKey }), signature({ ...op, richCellHash }));
      const row = statement.objectById.get(boardId, objectId);
      const object = row && !row.deleted ? JSON.parse(row.payload) : null;
      const state = object?.type === 'table' ? tableFields.read(boardId, objectId, row.created_revision, object.text) : null;
      const cell = state ? tableRichCellPosition(state.fields, state.rowLayout, rowId, columnId) : null;
      const richCellPreviousRevision = boardRichCells.lastCompetingRevision(boardId, objectId, previous ? previous.revision - 1 : board.revision, richCellKey);
      if (previous) {
        const sameCell = cell && state.generation === expectedTableFields.generation;
        const stored = sameCell ? boardRichCells.read(boardId, objectId, row.created_revision) : null;
        const entry = stored?.cells.find(item => item.rowId === rowId && item.columnId === columnId);
        const currentFormat = entry ? { version: 1, label: entry.format } : null;
        return { duplicate: true, revision: previous.revision, richCellPreviousRevision,
          richCellTargetCurrent: Boolean(sameCell && parseTableText(object.text)[cell.row]?.[cell.column] === text
            && signature(currentFormat) === signature(next)) };
      }

      const revision = board.revision + 1;
      const time = revisionTime();
      let tableTextFormat;
      let changes;
      try {
        if (!object) throw missingObject();
        if (row.created_revision !== expectedTableFields.generation || row.created_revision > observedRevision) throw objectReplaced();
        if (!state || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) throw richCellUnavailable();
        if (observedRevision > board.revision || observedRevision < richCellPreviousRevision
          || !sameTableFieldState(state, expectedTableFields)) throw richCellChanged();
        if (!cell) throw richCellUnavailable();
        // Ses mots sont rangés avec le tableau, et l’éditeur des propriétés ne les montre pas : il les effacerait sans le dire.
        if (hasOwnWords(object, cell.row, cell.column)) throw richCellUnavailable();
        const rows = parseTableText(object.text);
        const stored = boardRichCells.read(boardId, objectId, row.created_revision);
        const entries = [];
        let current = null;
        for (const entry of stored?.cells ?? []) {
          if (entry.rowId === rowId && entry.columnId === columnId) current = { version: 1, label: entry.format };
          else entries.push(entry);
        }
        if (rows[cell.row]?.[cell.column] !== expectedText || signature(current) !== signature(expected)) throw richCellChanged();
        if (next) entries.push({ rowId, columnId, format: next.label });
        let nextText = object.text;
        if (text !== expectedText) {
          rows[cell.row][cell.column] = text;
          try { nextText = serializeTableText(applyTableFormulas(rows, state.fields)); }
          catch (error) { throw invalid(error.spoken ?? error.message); }
          op.patch = { text: nextText, tableFields: state.fields, tableRowLayout: state.rowLayout };
          op.expectedText = object.text;
          op.expectedTableFields = state;
        }
        tableTextFormat = normalizeTableRichCellFormats(entries, nextText, state.fields, state.rowLayout);
        changes = boardRichText.withPermit(boardId, objectId, () => {
          const written = writeOperation(boardId, userId, op, payload, revision, time, { requireUnlocked: true, richCellEdit: true });
          boardRichCells.write(boardId, objectId, row.created_revision, tableTextFormat);
          return written;
        });
      } catch (error) {
        if (!isTerminalFailure(error)) throw error;
        statement.rememberRejection.run(scope, 'op', id, error.code);
        return { rejection: error };
      }
      statement.updateRevision.run(revision, time, boardId);
      return { duplicate: false, revision, op, tableTextFormat, richCellPreviousRevision,
        ...(changes?.tableFields && { tableFields: changes.tableFields }) };
    });
    if (result.rejection) throw result.rejection;
    return result;
  }

  /** L’objet vient d’être remis par cette personne après une suppression, et non créé par la copie d’une grille. */
  function returnedCopy(boardId, userId, revision, objectId, removedBefore) {
    const row = statement.operationAtRevision.get(boardId, revision);
    const entry = row?.user_id === userId && JSON.parse(row.payload);
    return entry && entry.kind === 'create' && entry.object.id === objectId && !entry.gridAreaClipboard && removedBefore().has(objectId)
      ? { returned: true } : undefined;
  }

  const liveObject = (boardId, id) => {
    const row = statement.objectById.get(boardId, id);
    return row && !row.deleted ? JSON.parse(row.payload) : undefined;
  };

  function gridCopyObjectDigest(object, format) {
    return createHash('sha256').update(signature([object, format ?? null])).digest('hex');
  }
  /** L’empreinte enregistrée reste celle de la 1.0.5, rang et champs vidés compris ; c’est la lecture qui n’en tient pas compte. */
  const provesGridCopy = (digest, format, ...states) => states.some(object => recordedStates(object).some(state => digest === gridCopyObjectDigest(state, format)));

  function requireIndependentCopyGroups(boardId, objects, incomplete = richCopyReferenced) {
    const groups = new Set(objects.flatMap(({ groupId }) => groupId == null ? [] : [groupId]));
    if (groups.size && externalGroupMember.get(boardId, JSON.stringify(objects.map(({ id }) => id)), JSON.stringify([...groups]))) {
      throw incomplete();
    }
  }

  function gridCopyJournalEntry(boardId, userId, revision, kind, objectId, size) {
    const row = statement.operationAtRevision.get(boardId, revision);
    if (row?.user_id !== userId) throw objectReplaced();
    const entry = JSON.parse(row.payload);
    const proof = entry.gridAreaClipboard;
    if (entry.kind !== kind || (entry.object?.id ?? entry.objectId) !== objectId || proof?.size !== size) throw objectReplaced();
    return { ...proof, publishedAt: row.created_at };
  }

  function requireReversibleRemoval(boardId, objects, targets, serializedIds, unavailable = gridCutNonportableObject) {
    if (gridCutProtectedMetadata.get({ boardId, targets: serializedIds,
      protectReactions: Number(objects.some(object => object.stickySketch !== undefined)) })) throw unavailable();
    const selected = new Map(targets.map(({ objectId, generation }, index) => [objectId, { generation, object: objects[index] }]));
    const external = new Map();
    function current(id) {
      if (selected.has(id)) return selected.get(id);
      if (!external.has(id)) {
        const row = statement.objectById.get(boardId, id);
        external.set(id, row && !row.deleted ? { generation: row.created_revision, object: JSON.parse(row.payload) } : null);
      }
      return external.get(id);
    }
    const currentObject = id => current(id)?.object;

    for (const object of objects) {
      const dependencies = gridCutDependencies(object);
      if (dependencies.some(id => !current(id))) throw unavailable();
      const generation = selected.get(object.id).generation;
      if (object.cardDependency && [object.fromId, object.toId].some(id => {
        const card = current(id);
        // A restored endpoint would have a newer creation revision than the connector's deleted generation.
        return selected.has(id) || card?.object.type !== 'card' || card.object.cardMirrorOf !== undefined
          || card.generation > Math.max(0, generation);
      })) throw unavailable();
      try {
        if (object.prototypeTargetId) validatePrototypeTarget(object, currentObject(object.prototypeTargetId));
        if (object.prototypeBranch && !prototypeBranchAvailable(object.prototypeBranch, currentObject)) throw unavailable();
        validateMindMapCreation(object, currentObject, { restored: true });
        if (object.cardMirrorOf !== undefined) cardMirrors.create(boardId, object, { deleted: 1, created_revision: generation });
      } catch (error) {
        if (error instanceof RequestError) throw unavailable();
        throw error;
      }
    }
  }

  function checkRichCopyDelete(board, userId, { operations, expected, gridIds, gridCut, localRemoval, sketchCut }, formats, tables) {
    if (expected.observedRevision > board.revision) throw objectReplaced();
    const workshopUndo = expected.workshopCopyUndo;
    const workshopBatch = workshopUndo && workshopTools.shapeBatchReceipt(board.id, userId, workshopUndo);
    if (workshopUndo && (!workshopBatch || workshopBatch.draftScope !== board.draft_scope || workshopBatch.size !== operations.length
      || workshopBatch.firstRevision + workshopBatch.size - 1 !== expected.observedRevision)) throw workshopCopyConflict();
    let creationBatch;
    // Une grille ordinaire, jamais supprimée, ne se retire pas par ce chemin. Une seule lecture du journal, et seulement pour un objet remis.
    let removed;
    const removedBefore = () => removed ??= new Set(statement.deletedAmong.all(board.id, JSON.stringify(operations.map(({ objectId }) => objectId))).map(({ id }) => id));
    const targets = operations.map(({ objectId, expectedCreatedRevision }, index) => {
      const current = statement.objectById.get(board.id, objectId);
      if (!current || current.deleted) throw missingObject();
      if (current.created_revision > expected.observedRevision
        || (expectedCreatedRevision !== undefined && current.created_revision !== expectedCreatedRevision)) throw objectReplaced();
      if (boardSyncedCopies.isLinked(board.id, objectId, current.created_revision)) throw syncedCopyReadOnly();
      const raw = JSON.parse(current.payload);
      const wholeArea = expected.requireRecovery && !localRemoval && raw.gridArea !== undefined;
      const object = boardObjectInput(gridIds || wholeArea ? withoutGridArea(raw) : raw);
      if (gridIds && raw.gridArea !== undefined) object.gridArea = raw.gridArea;
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      if ((gridCut || localRemoval) && object.type === 'video' && object.attachmentId) {
        throw localRemoval ? richCopyRecoveryUnavailable() : gridCutNonportableObject();
      }
      if (object.type === 'table') checkTableRemoval(board, object, current.created_revision, tables.get(objectId), { expected, gridCut, localRemoval });
      if (localRemoval && (object.type === 'frame' || isLinkedStep(board.id, objectId, current.created_revision)
        || visitorComments.has(board.id, objectId, current.created_revision))) throw richCopyRecoveryUnavailable();
      if (localRemoval && object.frameParentId != null) frameHierarchy.assign(board.id, object, object.frameParentId);
      if (object.type === 'card') {
        const assignee = cardAssignees.current(board.id, objectId);
        if (assignee && (expected.requireRecovery || gridCut)) throw richCopyRecoveryUnavailable();
        if (assignee) object.cardAssigneeId = assignee;
      }
      const currentFormat = boardRichText.read(board.id, objectId, current.created_revision);
      const format = formats.get(objectId) ?? null;
      const seen = expected.objects[index];
      // Une grille a pu se ranger depuis : la place d’un post-it lui revient, son contenu seul est celui que l’auteur voyait.
      // Le planificateur range ses colonnes et leur contenu juste après leur arrivée : l’auteur n’a vu que la place qu’il demandait.
      const arranged = isPlannerColumn(raw) ? ['x', 'y', 'w', 'h', 'points'] : gridIds && raw.frameParentId && isPlannerColumn(liveObject(board.id, raw.frameParentId))
        ? ['x', 'y', ...plannerWrites.settledTags(board.id, liveObject(board.id, raw.frameParentId), expected.objects[index].tags, object.tags) ? ['tags'] : []] : [];
      const placed = arranged.length ? { ...seen, ...Object.fromEntries(arranged.flatMap(field => object[field] === undefined && !Object.hasOwn(seen, field) ? [] : [[field, object[field]]])) } : wholeArea ? { ...seen, w: object.w, h: object.h }
        : !gridIds && inGrid(board.id, object) ? { ...seen, x: object.x, y: object.y } : seen;
      if (objectSignature(object) !== objectSignature(placed) || !seesFormat(currentFormat, format)) throw richTextChanged();
      if (workshopBatch) {
        requireWorkshopCopyBackground(board.id, object, current.created_revision);
        const revision = workshopBatch.firstRevision + index;
        const created = statement.operationAtRevision.get(board.id, revision);
        const prior = created && JSON.parse(created.payload);
        const proof = prior && workshopTools.shapeCopyReceipt(board.id, userId, prior.id);
        if (created?.user_id !== userId || prior?.kind !== 'create' || prior.object?.id !== objectId || current.created_revision !== revision
          || proof?.digest !== workshopBatch.digest || objectSignature(prior.object) !== objectSignature(object)
          || proof.formatDigest !== digestCopyFormat(currentFormat)) throw workshopCopyConflict();
      }
      if (gridIds && !gridCut) {
        const origin = returnedCopy(board.id, userId, current.created_revision, objectId, removedBefore)
          ?? gridCopyJournalEntry(board.id, userId, current.created_revision, 'create', objectId, operations.length);
        // Supprimée puis remise par la même personne, la copie se retire comme elle : son contenu, comparé ci-dessus, est encore celui qu’elle voit.
        if (!origin.returned) creationBatch ??= origin.id;
        if (!origin.returned && (origin.id !== creationBatch || !provesGridCopy(origin.digest, format, seen, ...arranged.length ? [] : [object]))) throw objectReplaced();
      }
      return { objectId, generation: current.created_revision };
    });
    if (localRemoval) {
      requireReversibleRemoval(board.id, expected.objects, targets,
        JSON.stringify(targets.map(({ objectId }) => objectId)), richCopyRecoveryUnavailable);
    }
    if (!expected.requireRecovery || sketchCut || workshopBatch) {
      const ids = JSON.stringify(targets.map(({ objectId }) => objectId));
      if (gridIds || sketchCut || workshopBatch) requireIndependentCopyGroups(board.id, expected.objects);
      if (gridCut) requireReversibleRemoval(board.id, expected.objects, targets, ids);
      if (externalObjectLinks.get({ targets: ids, boardId: board.id, excluded: ids, structures: 1 })
        || clusterComment.get(board.id, ids)
        || targets.some(({ objectId, generation }) => isLinkedStep(board.id, objectId, generation)
          || visitorComments.has(board.id, objectId, generation))) throw richCopyReferenced();
    }
  }

  // Une page ancienne ne décrit pas les colonnes. Son lot passe là où le serveur sait les rendre seul, sinon il est refusé comme avant.
  function checkTableRemoval(board, table, generation, described, { expected, gridCut, localRemoval }) {
    if (!tableSidecars.matches(board.id, table, generation, described)) {
      if (!described && localRemoval) throw richCopyRecoveryUnavailable();
      if (!described && gridCut) throw gridCutNonportableObject();
      if (described || !expected.requireRecovery || tableSidecars.hasCells(board.id, table.id, generation)) throw richTextChanged();
    }
    // Annuler une copie ne doit pas emporter l’affichage que quelqu’un lui a choisi depuis.
    if (!expected.requireRecovery && !gridCut
      && tableSharedViews.state(board, table.id, generation, described?.fields ?? null).tag !== null) throw richCopyReferenced();
  }

  function checkNoteDragSources(board, { noteDrag, operations, includeSimpleDragObjects }, formats) {
    const { id: boardId } = board;
    const { observedRevision, sources } = noteDrag;
    const changed = () => new RequestError(409, 'note_drag_changed', 'La sélection a changé. Reprenez la duplication depuis le tableau.');
    if (observedRevision > board.revision || board.revision - observedRevision > 2048) throw changed();
    let translation;
    for (const [index, objectId] of sources.entries()) {
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted || row.created_revision > observedRevision
        || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) throw changed();
      const source = JSON.parse(row.payload);
      facilitatorLocks.requireMutable(boardId, objectId);
      if (!isDragCopySource(source, includeSimpleDragObjects) || managedByGrid(boardId, source)
        || competingObjectChanges({ boardId, objectId, revision: observedRevision, field: 'all' }, null)) {
        throw changed();
      }
      const { object } = operations[index];
      const { groupId, ...fields } = source;
      const expected = boardObjectInput({ ...fields, id: object.id, x: object.x, y: object.y, locked: false });
      const format = boardRichText.read(boardId, objectId, row.created_revision);
      if (signature(expected) !== signature(object) || !seesFormat(format, formats.get(object.id) ?? null)) throw changed();
      const delta = { x: object.x - source.x, y: object.y - source.y };
      translation ??= delta;
      if (Math.abs(delta.x - translation.x) > 1e-7 || Math.abs(delta.y - translation.y) > 1e-7) throw changed();
    }
  }

  function checkRichCopyCreate(boardId, userId, scope, { operations, deletions, gridIds, localRemoval, sketchCut }, formats, tables, keptFormats) {
    const cutoff = deletions && deletedObjects.now();
    const scopeHash = (gridIds || localRemoval) && deletions && createHash('sha256').update(scope).digest('hex');
    if (gridIds) requireIndependentCopyGroups(boardId, operations.map(({ object }) => object));
    const cutFrames = gridIds && deletions ? new Map() : undefined;
    let deletionBatch;
    operations.forEach(({ object, gridPlace }, index) => {
      const current = statement.objectById.get(boardId, object.id);
      if (!deletions) {
        if (current?.deleted) throw objectReplaced();
        return;
      }
      const { revision } = deletions[index];
      if (!current?.deleted) throw objectReplaced();
      if (object.type === 'table' && !tableSidecars.matches(boardId, object, current.created_revision, tables.get(object.id))
        && (tables.has(object.id) || tableSidecars.hasCells(boardId, object.id, current.created_revision))) throw richTextChanged();
      if (gridIds) {
        const deletion = gridCopyJournalEntry(boardId, userId, revision, 'delete', object.id, operations.length);
        deletionBatch ??= deletion.id;
        if (deletion.id !== deletionBatch) throw objectReplaced();
        if (deletion.cut !== undefined && deletion.cut?.version !== 2) throw objectReplaced();
        const cut = deletion.cut ?? (deletion.cutScopeHash === undefined ? undefined : {
          scopeHash: deletion.cutScopeHash, observedRevision: deletion.observedRevision, createdRevision: deletion.createdRevision,
        });
        if (cut) {
          // The recorded deletion ended the incarnation observed by the cut. Any subsequent incarnation starts after it.
          if (cut.scopeHash !== scopeHash || !Number.isSafeInteger(cut.observedRevision)
            || cut.observedRevision >= revision || current.created_revision > cut.observedRevision
            || (cut.createdRevision !== undefined && cut.createdRevision !== current.created_revision)) throw objectReplaced();
          const cutTime = Date.parse(deletion.publishedAt);
          if (!Number.isFinite(cutTime) || cutoff >= cutTime + deletedObjectRecoveryWindowMs) throw gridCutRecoveryExpired();
          if (deletion.cut && object.type === 'frame') cutFrames.set(object.id, revision);
        } else if (deletion.createdRevision !== current.created_revision) throw objectReplaced();
        if (!provesGridCopy(deletion.digest, formats.get(object.id), object)) throw richTextChanged();
        // Grid members use the exact compensating receipt rather than compete for the general recovery quota.
        // Une copie annulée tient aussi tout entière dans ce reçu : ses objets hors grille ne sont pas l’original.
        if (!cut || gridIds.has(object.id)) {
          const base = formats.get(object.id) ?? null;
          const format = boardRichText.returning(boardId, object.id, current.created_revision, base, object.text);
          if (signature(format) !== signature(base)) {
            formats.set(object.id, format);
            keptFormats.push({ objectId: object.id, format });
          }
          return;
        }
      }
      if (deletedObjects.latestRevision(boardId, object.id, cutoff) !== revision) throw objectReplaced();
      const saved = deletedObjects.find(boardId, revision, cutoff);
      if (saved?.object_id !== object.id) throw objectReplaced();
      if (localRemoval) {
        const row = statement.operationAtRevision.get(boardId, revision);
        if (row?.user_id !== userId) throw objectReplaced();
        const entry = JSON.parse(row.payload);
        const proof = entry.richRemoval;
        if (entry.kind !== 'delete' || entry.objectId !== object.id || proof?.size !== operations.length
          || Boolean(proof.sketchCut) !== Boolean(sketchCut)
          || proof.scopeHash !== scopeHash || current.created_revision > proof.observedRevision) throw objectReplaced();
        deletionBatch ??= proof.id;
        if (deletionBatch !== proof.id) throw objectReplaced();
      }
      const savedFormat = boardRichText.readDeleted(boardId, revision, cutoff);
      const { x, y, w, h } = object;
      const removed = boardObjectInput({ ...withoutGridArea(JSON.parse(saved.payload)), ...(gridPlace && { x, y }), ...(object.gridArea && { w, h }) });
      if (objectSignature(removed) !== objectSignature(withoutGridArea(object))
        || !seesFormat(savedFormat, formats.get(object.id) ?? null)) throw richTextChanged();
      // Une page qui ne voit pas le surlignage rétablit le reste : il revient avec lui.
      if (savedFormat && signature(savedFormat) !== signature(formats.get(object.id) ?? null)) {
        formats.set(object.id, savedFormat);
        keptFormats.push({ objectId: object.id, format: savedFormat });
      }
    });
    return cutFrames?.size ? { cutFrames, cutoff } : undefined;
  }

  function checkImageSizeBatch(board, { observedRevision, images }) {
    if (observedRevision > board.revision
      || statement.imageReplacedSince.get(board.id, observedRevision, JSON.stringify(images.map(image => image.id)))) throw objectReplaced();
    const limits = boardCanvasBounds.read(board.id).bounds;
    for (const { id, x, y, w, h, nextW, nextH } of images) {
      const current = statement.objectById.get(board.id, id);
      if (!current || current.deleted || current.created_revision > observedRevision) throw objectReplaced();
      const image = JSON.parse(current.payload);
      if (image.locked) throw new RequestError(409, 'object_locked', 'Une image de la sélection est verrouillée.');
      if (!isImageSizeTarget(image) || image.x !== x || image.y !== y || image.w !== w || image.h !== h
        || !imageSizeWithinCanvas(image, limits) || !imageSizeWithinCanvas({ x, y, w: nextW, h: nextH }, limits)) throw frameLayoutChanged();
      if (boardSyncedCopies.isLinked(board.id, id, current.created_revision)) throw syncedCopyReadOnly();
      facilitatorLocks.requireMutable(board.id, id);
    }
  }

  function checkLayerStepBatch(board, batch) {
    const { objectId, neighborId, observedRevision, originRevision } = batch.guard;
    if (board.revision !== observedRevision) throw layerStepChanged();
    const writes = new Set(batch.operations.map(operation => operation.objectId));
    let frames;
    for (const id of new Set([objectId, neighborId, ...writes])) {
      const row = statement.objectById.get(board.id, id);
      if (!row || row.deleted || row.created_revision > originRevision) throw layerStepChanged();
      const object = JSON.parse(row.payload);
      const frame = object.type === 'frame';
      if (id === objectId) frames = frame;
      const moves = id === objectId || writes.has(id);
      if (frames !== frame || moves && (object.groupId || object.mindMapParentId) || managedByGrid(board.id, object) || object.opacity === 0) {
        throw layerStepChanged();
      }
      if (boardSyncedCopies.isLinked(board.id, id, row.created_revision)) throw syncedCopyReadOnly();
      if (id === objectId || writes.has(id)) {
        if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
        facilitatorLocks.requireMutable(board.id, id);
      }
    }
    checkLayerStepOrder(statement.layerRanks.all(board.id, Number(frames)), batch, id => {
      const object = JSON.parse(statement.objectById.get(board.id, id).payload);
      return Boolean(object.groupId || object.mindMapParentId) && object.opacity !== 0;
    });
  }

  function checkStickyClearBatch(board, batch) {
    const { direction, observedRevision, items, operations } = batch;
    const formats = stickyClearFormats(batch);
    const boardId = board.id;
    const ids = JSON.stringify(items.map(item => item.objectId));
    if (observedRevision > board.revision || statement.objectsChangedSince.get({ boardId, revision: observedRevision, ids })) {
      throw stickyClearChanged();
    }
    const bounds = boardCanvasBounds.read(boardId).bounds;
    const objects = [];
    const clear = direction === 'clear';
    const targets = items.map((item, index) => {
      const { objectId } = item;
      const { patch } = operations[index];
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted || row.created_revision > observedRevision) throw stickyClearChanged();
      const object = JSON.parse(row.payload);
      if (boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) throw syncedCopyReadOnly();
      if (object.type !== 'sticky' || object.opacity === 0 || object.w <= 0 || object.h <= 0 || !centeredOnCanvas(bounds, object)) {
        throw stickyClearChanged();
      }
      facilitatorLocks.requireMutable(boardId, objectId);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      objects.push(object);
      const current = boardRichText.read(boardId, objectId, row.created_revision);
      const guards = checkStickyClearContent(object, current, item, clear, patch);
      // Un post-it sorti du tableau ne pourrait plus être rétabli.
      if (item.look && !centeredOnCanvas(bounds, { ...object, ...patch })) throw stickyClearChanged();
      // Vidé puis rétabli par une page qui ne voit pas le surlignage, le texte le retrouve.
      const format = boardRichText.returning(boardId, objectId, row.created_revision, formats[index].format, patch.text ?? object.text);
      const kept = signature(format) !== signature(formats[index].format);
      return { guards, generation: row.created_revision, format, kept,
        formatChanged: kept || (item.before ? signature(item.before.textFormat) !== signature(item.after.textFormat) : item.textFormat !== null) };
    });
    requireIndependentCopyGroups(boardId, objects, stickyClearChanged);
    return targets;
  }

  // Vérifié seulement pour un lot nouveau : un envoi répété retrouve sa confirmation. Renvoie les objets des zones en grille déplacées.
  function checkAreaBatch(boardId, operations) {
    if (privateWorkshop.isActive(boardId)) throw frameDropPrivateWorkshop();
    const whole = operations.every(({ kind }) => kind === 'delete');
    const table = tableWriteOf(operations);
    if (table) {
      const row = statement.objectById.get(boardId, table.objectId);
      if (!row || row.deleted) throw missingObject();
      if (JSON.parse(row.payload).type !== 'table') throw invalid('Une action de zone modifie seulement la position, la taille et le rattachement.');
    }
    for (const { objectId, patch } of relinksOf(operations)) {
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted) throw missingObject();
      if (!relinksTo(JSON.parse(row.payload), patch, table?.objectId)) throw invalid('Une liaison ne change de cellule qu’avec le tableau où elle est attachée.');
    }
    let areas = 0, present = 0;
    for (const { kind, objectId, expectedText } of operations) {
      if (kind !== 'delete') continue;
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted) continue;
      const object = JSON.parse(row.payload);
      present += 1;
      if (object.type === 'frame' && !table || whole && (object.type === 'table' || inGrid(boardId, object))) areas += 1;
      else if (table ? object.type === 'frame' || inGrid(boardId, object) : !whole) throw invalid('Une action de zone ne peut supprimer que des zones.');
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
      // Son texte entre dans le tableau : ce qu’une cellule ne garde pas, ajouté pendant le geste ou non, ne se perd pas.
      if (expectedText !== undefined && (object.type !== 'sticky' || object.stickySketch?.length || object.tags?.length || object.linkUrl
        || boardRichText.read(boardId, objectId, row.created_revision) || visitorComments.has(boardId, objectId, row.created_revision)
        || gridCutProtectedMetadata.get({ boardId, targets: JSON.stringify([objectId]), protectReactions: 1 }))) {
        throw new RequestError(409, 'note_not_plain', 'Un post-it avec une étiquette, un lien, un dessin, une mise en forme ou des réactions reste posé sur le tableau.');
      }
    }
    if (whole && present && !areas) throw invalid('Une action de zone doit supprimer une zone, un tableau ou un post-it d’une grille.');
    return movedGridAreas(boardId, operations);
  }

  const outlinedObject = db.prepare(outlinedObjectQuery);

  // Rien de ce qui a été ajouté ou modifié sur un objet collé ne doit disparaître avec l’ancienne forme.
  function checkPasteChange(board, operations, observedRevision) {
    const boardId = board.id;
    if (privateWorkshop.isActive(boardId)) throw pasteChangePrivateWorkshop();
    if (observedRevision > board.revision || board.revision - observedRevision > 2048) throw pasteFormChanged();
    const removed = operations.flatMap(({ kind, objectId }) => kind === 'delete' ? [objectId] : []);
    for (const objectId of removed) {
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted || row.created_revision > observedRevision
        || competingObjectChanges({ boardId, objectId, revision: observedRevision, field: 'all' }, null)) throw pasteFormChanged();
      const object = JSON.parse(row.payload);
      requirePastedType(object);
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet du collage est verrouillé.');
      if (boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) throw syncedCopyReadOnly();
      if (isLinkedStep(boardId, objectId, row.created_revision) || visitorComments.has(boardId, objectId, row.created_revision)
        || object.type === 'table' && (boardRichCells.read(boardId, objectId, row.created_revision)
          || tableFields.read(boardId, objectId, row.created_revision, object.text).fields)) throw pasteFormChanged();
    }
    if (clusterObjectsReferenced(boardId, removed) || outlinedObject.get(boardId, JSON.stringify(removed))
      || gridCutProtectedMetadata.get({ boardId, targets: JSON.stringify(removed), protectReactions: 1 })
      || voting.covers(boardId, removed)) throw pasteFormChanged();
  }

  /** Les traits gommés sont encore ceux que l’auteur voyait, et aucun n’est verrouillé : l’écriture ne vérifierait pas le verrou d’une suppression. */
  function checkStrokeCut(board, operations, observedRevision) {
    const boardId = board.id;
    if (observedRevision > board.revision || board.revision - observedRevision > 2048) throw strokeCutChanged();
    for (const { kind, objectId } of operations) {
      if (kind === 'create') continue;
      const row = statement.objectById.get(boardId, objectId);
      if (!row || row.deleted || row.created_revision > observedRevision
        || competingObjectChanges({ boardId, objectId, revision: observedRevision, field: 'all' }, null)) throw strokeCutChanged();
      const object = JSON.parse(row.payload);
      if (object.type !== 'pen') throw invalid('La gomme ne change que des traits.');
      if (object.locked) throw new RequestError(409, 'object_locked', 'Un trait de ce dessin est verrouillé.');
    }
  }

  // Une zone en grille posée dans une zone libre la suit : la grille et tous ses post-it glissent du même pas, sans autre changement.
  function movedGridAreas(boardId, operations) {
    const permitted = new Set();
    const updates = new Map(operations.flatMap(operation => operation.kind === 'update' ? [[operation.objectId, operation]] : []));
    const step = ({ patch, expectedFrameLayout: { x, y } }) => [(patch.x ?? x) - x, (patch.y ?? y) - y];
    for (const { objectId, ...operation } of updates.values()) {
      const row = statement.objectById.get(boardId, objectId);
      const grid = row && !row.deleted ? JSON.parse(row.payload) : undefined;
      if (!grid?.gridArea) continue;
      const [dx, dy] = step(operation);
      const members = frameHierarchy.gridContents(boardId, objectId);
      for (const { id } of [grid, ...members]) {
        const moved = updates.get(id);
        if (!moved || Object.keys(moved.patch).some(field => field !== 'x' && field !== 'y')) throw gridAreaManaged();
        const [x, y] = step(moved);
        if (Math.abs(x - dx) > 1e-6 || Math.abs(y - dy) > 1e-6) throw gridAreaManaged();
        permitted.add(id);
      }
      // Même borne que pour un déplacement direct ; une grille qui la dépasse déjà peut revenir.
      if (dx > 0) coordinate(grid.x + dx + grid.w);
      if (dy > 0) coordinate(grid.y + dy + grid.h);
    }
    return permitted;
  }

  function writeCopiedTable(boardId, { kind, object, objectId = object.id }, table, revision, restores, write) {
    const generation = kind === 'delete' || restores ? statement.objectById.get(boardId, objectId).created_revision : undefined;
    if (kind === 'delete') return tableSidecars.remove(boardId, objectId, generation, revision, write);
    if (restores) return tableSidecars.restore(boardId, objectId, generation, revision, write);
    const written = write();
    return { ...written, tableFields: writeTableCellSidecars(boardId, object, revision, table, table.format), tableTextFormat: table.format };
  }

  function writeOperationBatch(board, userId, operations, id, scope,
    { connectedShape, richCopy, frameDropBatch, imageSizeBatch, layerStepBatch, stickyClearBatch, reactionCompensation, mindMapRichFontBatch, stickyRichFontBatch, objectRichFontBatch, areaBatch, pasteChange, strokeCut, colorBatch, liveWorkshop, usedTools } = {}) {
    const boardId = board.id;
    const stickyFormat = stickyFormattingBatch(operations);
    const stickyStyleFormat = stickyStyleBatch(operations);
    const mindMapFormat = mindMapStyleBatch(operations);
    const connectionFormat = connectionStyleBatch(operations);
    // A frame drop uses the first operation ID as its batch ID. Its per-operation receipts also hold terminal rejections.
    const rejected = !frameDropBatch && statement.batchRejection.get(scope, id);
    if (rejected) throw previousRejection(rejected.code);
    let fresh = false;
    const threadsBefore = objectThreads.mark();
    db.exec('SAVEPOINT arrangement');
    try {
      const frameDropBatchHash = frameDropBatch && createHash('sha256').update(signature([id, operations])).digest('hex');
      const imageSizeBatchHash = imageSizeBatch && createHash('sha256').update(signature([id, scope, imageSizeBatch])).digest('hex');
      const stickyClearBatchHash = stickyClearBatch && createHash('sha256').update(signature([id, scope, stickyClearBatch])).digest('hex');
      const reactionBatchHash = reactionCompensation && createHash('sha256').update(signature(['sticky-clear-reactions-v2', id, scope, stickyClearBatch])).digest('hex');
      const reactionContentHash = reactionCompensation && stickyClearReactionContentHash(stickyClearBatch);
      const stickyStyleBatchHash = stickyStyleFormat && createHash('sha256').update(signature([id, scope, operations])).digest('hex');
      const mindMapRichFontHash = mindMapRichFontBatch && createHash('sha256').update(signature([id, scope, mindMapRichFontBatch])).digest('hex');
      const stickyRichFontHash = stickyRichFontBatch && createHash('sha256').update(signature(['sticky-rich-font', id, scope, stickyRichFontBatch])).digest('hex');
      const objectRichFontHash = objectRichFontBatch && createHash('sha256').update(signature(['object-rich-font', id, scope, objectRichFontBatch])).digest('hex');
      const layerStepBatchHash = layerStepBatch && createHash('sha256').update(signature([id, scope, layerStepBatch])).digest('hex');
      const stickyFormatHash = stickyFormat && {
        [`${stickyFormat.guard}BatchHash`]:
          createHash('sha256').update(signature([id, operations.map(withoutBoardTags)])).digest('hex'),
      };
      const mindMapStyleBatchHash = mindMapFormat && createHash('sha256').update(signature([id, operations])).digest('hex');
      const connectionStyleBatchHash = connectionFormat && createHash('sha256').update(signature([id, scope, operations])).digest('hex');
      const colorsHash = colorBatch && colorBatchHash(id, scope, colorBatch);
      // Formats écrits qui diffèrent de ceux demandés : le surlignage que l’auteur ne voyait pas.
      const keptFormats = [];
      const formats = richCopy && new Map(richCopy.textFormats.map(({ objectId, format }) => [objectId, format]));
      const tables = new Map(richCopy?.tables?.map(table => [table.objectId, table]));
      const gridIds = richCopy?.gridIds;
      const cutScopeHash = richCopy?.gridCut && createHash('sha256').update(scope).digest('hex');
      const richRemoval = richCopy?.localRemoval && richCopy.expected && {
        id, size: operations.length, scopeHash: createHash('sha256').update(scope).digest('hex'),
        observedRevision: richCopy.expected.observedRevision,
        ...(richCopy.sketchCut && { sketchCut: true }),
      };
      const entries = operations.map((operation, index) => {
        const object = gridIds && (operation.object ?? richCopy.expected.objects[index]);
        const generation = operation.expectedCreatedRevision === undefined ? {} : { createdRevision: operation.expectedCreatedRevision };
        // Older engines must refuse every new cut restoration, including cuts without private notes.
        const cut = cutScopeHash && { version: 2, scopeHash: cutScopeHash, observedRevision: richCopy.expected.observedRevision, ...generation };
        const gridProof = object && { id, size: operations.length, digest: gridCopyObjectDigest(object, formats.get(object.id)) };
        const richPayload = gridAreaClipboard => operationSignature({ ...operation, richCopyHash: richCopy.digest,
          ...(gridAreaClipboard && { gridAreaClipboard }),
          ...(richRemoval && { richRemoval }),
          ...(gridIds && operation.kind === 'delete' && { [gridAreaNoteUndoField]: true }),
        });
        const { expectedStickyStyle, ...withoutStickyStyle } = operation;
        const payload = stickyStyleBatchHash ? operationSignature({ ...withoutStickyStyle, stickyStyleBatchHash })
          : richCopy ? richPayload(gridProof && { ...gridProof, ...(cut ? { cut } : generation) })
          : frameDropBatchHash ? operationSignature({ ...operation, frameDropBatchHash })
            : imageSizeBatchHash ? operationSignature({ ...operation, imageSizeBatchHash })
            : reactionBatchHash ? operationSignature({ ...operation, stickyClearReactionBatchHash: reactionBatchHash, stickyClearReactionContentHash: reactionContentHash })
            : stickyClearBatchHash ? operationSignature({ ...operation, stickyClearBatchHash })
            : mindMapRichFontHash ? operationSignature({ ...operation, richTextHash: mindMapRichFontHash })
            : stickyRichFontHash ? operationSignature({ ...operation, richTextHash: stickyRichFontHash })
            : objectRichFontHash ? operationSignature({ ...operation, richTextHash: objectRichFontHash })
            : layerStepBatchHash ? operationSignature({ ...operation, layerStepBatchHash })
            : colorsHash ? operationSignature({ ...operation, colorBatchHash: colorsHash })
            : stickyFormatHash ? operationSignature({ ...operation, ...stickyFormatHash })
              : mindMapStyleBatchHash ? operationSignature({ ...operation, mindMapStyleBatchHash })
                : connectionStyleBatchHash ? operationSignature({ ...operation, connectionStyleBatchHash }) : undefined;
        // Exact old receipts remain replayable, but every fresh cut publishes the new proof.
        const previousPayload = cut ? richPayload({ ...gridProof, ...generation, cutScopeHash,
          observedRevision: richCopy.expected.observedRevision }) : undefined;
        return operationEntry(boardId, userId, operation, scope, payload, previousPayload);
      });
      const previousEntries = entries.filter(({ previous }) => previous);
      if (previousEntries.length === entries.length) {
        db.exec('RELEASE arrangement');
        return { duplicate: true, revisions: entries.map(({ previous }) => previous.revision),
          ...(reactionCompensation && { reactionCompensation: reactionCompensation.confirmed(boardId, userId, scope, operations[0].id) }) };
      }
      if (previousEntries.length) {
        throw new RequestError(409, 'operation_id_conflict', 'Cette action mêle des opérations déjà enregistrées et de nouvelles opérations.');
      }
      if (seenWrites) requireSeen(board, userId, operations, seenWrites);
      // A workshop can start after commit but before the author receives the receipt.
      if (stickyClearBatch && (liveWorkshop || privateWorkshop.isActive(boardId))) throw stickyClearUnavailable();
      if (mindMapRichFontBatch && (liveWorkshop || privateWorkshop.isActive(boardId))) {
        throw new RequestError(409, 'mind_map_style_unavailable', 'Quittez l’atelier privé, la présentation ou les sous-groupes pour mettre en forme les nœuds.');
      }
      if (stickyRichFontBatch && (liveWorkshop || privateWorkshop.isActive(boardId))) {
        throw new RequestError(409, 'sticky_rich_font_unavailable', 'Quittez l’atelier privé, la présentation ou les sous-groupes pour changer la police des post-it.');
      }
      if (objectRichFontBatch && (liveWorkshop || privateWorkshop.isActive(boardId))) {
        throw new RequestError(409, 'object_rich_font_unavailable', 'Quittez l’atelier privé, la présentation ou les sous-groupes pour changer la police de la sélection.');
      }
      if (stickyStyleFormat && (liveWorkshop || privateWorkshop.isActive(boardId))) {
        throw new RequestError(409, 'sticky_style_unavailable', 'Quittez l’atelier privé, la présentation ou les sous-groupes avant d’appliquer le style.');
      }
      if (richCopy?.gridCut && privateWorkshop.isActive(boardId)) throw richCopyPrivateWorkshop();
      fresh = true;
      const movedGrids = areaBatch && checkAreaBatch(boardId, operations);
      if (pasteChange) checkPasteChange(board, operations, pasteChange.observedRevision);
      if (strokeCut) checkStrokeCut(board, operations, strokeCut.observedRevision);
      const gridChanges = gridIds ? undefined : gridAreaWrites.observe(boardId, operations);
      let cutRecovery;
      if (richCopy?.noteDrag) checkNoteDragSources(board, richCopy, formats);
      if (richCopy?.expected) checkRichCopyDelete(board, userId, richCopy, formats, tables);
      else if (richCopy) cutRecovery = checkRichCopyCreate(boardId, userId, scope, richCopy, formats, tables, keptFormats);
      if (connectedShape) {
        if (privateWorkshop.isActive(boardId)) throw connectedShapePrivateWorkshop();
        const { sourceId, sourceRevision, direction, drop } = connectedShape;
        const row = statement.objectById.get(boardId, sourceId);
        if (!row || row.deleted) throw missingObject();
        if (row.created_revision > sourceRevision || sourceRevision > board.revision) throw objectReplaced();
        const source = JSON.parse(row.payload);
        if (drop) {
          if (replicationRestricted(board)) throw formattingRestricted();
          facilitatorLocks.requireMutable(boardId, sourceId);
          if (board.revision - sourceRevision > 2048
            || competingObjectChanges({ boardId, objectId: sourceId, revision: sourceRevision, field: 'all' }, null)) {
            throw objectReplaced();
          }
        }
        if (!(drop ? isConnectorDropSource(source) : isConnectedShapeSource(source))
          || boardSyncedCopies.isLinked(boardId, sourceId, row.created_revision)) {
          throw invalid('Cette forme ne peut plus être prolongée.');
        }
        const [{ frameParentId, ...shape }, connector] = operations.map(operation => operation.object);
        if (frameParentId !== undefined && !areaHolds(boardId, frameParentId, shape)) throw frameLayoutChanged();
        const bounds = drop && boardCanvasBounds.read(boardId).bounds;
        if (bounds && !fitsOnCanvas(bounds, shape)) {
          throw connectorDropOutsideCanvas();
        }
        const expected = connectedShapePair(source, drop ?? direction, shape.id, connector.id);
        if (signature([shape, connector]) !== signature(expected)) {
          throw new RequestError(409, 'object_replaced', 'La forme a changé. Sélectionnez-la à nouveau pour la prolonger.');
        }
      }
      if ((colorBatch ? colorBatch.backgrounds.size < operations.length : isFormattingUpdate(operations[0])) && replicationRestricted(board)) throw formattingRestricted();
      const textGenerations = colorBatch && new Map(operations.flatMap(({ id, objectId }) => {
        const background = colorBatch.backgrounds.get(id);
        return background ? [[id, requireTextBackgroundTarget(board, objectId, background)]] : [];
      }));
      if (imageSizeBatch) checkImageSizeBatch(board, imageSizeBatch);
      const formatTargets = stickyClearBatch ? checkStickyClearBatch(board, stickyClearBatch)
        : mindMapRichFontBatch ? checkSelectionRichFontBatch(board, mindMapRichFontBatch)
          : stickyRichFontBatch ? checkSelectionRichFontBatch(board, stickyRichFontBatch, 'sticky')
            : objectRichFontBatch && checkSelectionRichFontBatch(board, objectRichFontBatch, 'objects');
      // Le refus d’un branchement dit pourquoi le lot entier attend, avant celui des textes qui l’accompagnent.
      if (operations.some(({ object }) => object?.prototypeBranch != null) && privateWorkshop.isActive(boardId)) throw prototypeBranchPrivateWorkshop();
      const applyReactionCompensation = reactionCompensation?.prepare(boardId, userId, scope, stickyClearBatch, reactionContentHash);
      if (layerStepBatch) checkLayerStepBatch(board, layerStepBatch);
      if (frameDropBatch) checkFrameDropBatch(board, frameDropBatch);
      const followers = areaBatch ? new Set() : undefined;
      const validatedFrameBatch = !frameDropBatch && (mindMapFormat
        ? checkMindMapStyleBatch(board, operations, mindMapFormat) : checkFrameBatch(board, operations, stickyFormat, areaBatch, followers));
      const validatedConnectionStyle = connectionFormat && checkConnectionStyleBatch(board, operations, connectionFormat);
      const validatedStickyStyle = stickyStyleFormat && checkStickyStyleBatch(board, operations, stickyStyleFormat);
      for (const [index, { format, kept }] of (formatTargets || []).entries()) if (kept) keptFormats.push({ objectId: operations[index].objectId, format });
      const time = revisionTime();
      let fieldChanges;
      const [cellFormats, returnedFormats, returnedBackgrounds] = [[], [], []];
      let clearedSuggestions = 0;
      let returnedStep = false;
      let notificationRecipients;
      const restoredFrameParents = richCopy?.deletions || areaBatch ? new Set() : undefined;
      const cutExpiry = cutScopeHash ? Date.parse(time) + deletedObjectRecoveryWindowMs : undefined;
      const areaMembers = areaBatch ? new Map() : undefined;
      const coverGuard = operations.some(({ kind }) => kind !== 'create') ? presentationOutline.coverGuard(boardId, userId) : null;
      const recoveryRoom = operations.every(({ kind }) => kind === 'delete') ? {} : undefined;
      const mindMapLinks = operations.every(({ kind }) => kind === 'create') ? new Map() : undefined;
      const returnRoom = mindMapLinks && {};
      const writeBatch = () => operations.map((operation, index) => {
        const revision = board.revision + index + 1;
        if (textGenerations?.has(operation.id)) {
          writeTextBackground(boardId, userId, operation, textGenerations.get(operation.id), colorBatch.backgrounds.get(operation.id).color, entries[index].payload, revision, time);
          return revision;
        }
        const target = formatTargets?.[index];
        const format = operation.kind === 'create' ? formats?.get(operation.object.id) : target?.format;
        if (cutExpiry !== undefined && richCopy.expected.objects[index].type === 'frame') {
          presenterNotes.captureCut(boardId, operation.objectId, revision, cutExpiry);
        }
        const guarded = target ? { ...operation, ...target.guards } : operation;
        const write = () => writeOperation(boardId, userId, guarded, entries[index].payload, revision, time, {
          usedTools,
          ...(target && { richTextEdit: true, noteFormatChanged: target.formatChanged, stickyContentReset: Boolean(stickyClearBatch) }),
          requireUnlocked: true, colorFill: Boolean(colorBatch), followsArea: Boolean(followers?.has(operation.objectId)), validatedFrameBatch, validatedConnectionStyle, validatedStickyStyle, validatedFrameDrop: Boolean(frameDropBatch), previousBoardRevision: board.revision,
          // Une copie annulée revient par son reçu : elle ne chasse pas ce que d’autres peuvent encore récupérer.
          restoredFrameParents, settledGrids: gridChanges?.grids, captureForRecovery: !gridIds || Boolean(cutScopeHash) && !gridIds.has(operation.objectId),
          verifiedRecovery: Boolean(richCopy?.localRemoval && richCopy.deletions), areaMembers, coverGuard, recoveryRoom, returnRoom, cutUntil: gridIds?.has(operation.objectId) ? cutExpiry : undefined, returnsCut: Boolean(cutRecovery), mindMapLinks,
          verifiedTableCopyRemoval: tables.has(operation.objectId), ...(richCopy?.deletions && { restoresCells: true }),
        });
        const objectId = operation.object?.id ?? operation.objectId;
        const changes = (target?.formatChanged || format) ? boardRichText.withPermit(boardId, objectId, () => {
          const written = write();
          boardRichText.write(boardId, objectId, target?.generation ?? revision, format);
          return written;
        }) : tables.has(objectId) ? writeCopiedTable(boardId, operation, tables.get(objectId), revision, Boolean(richCopy.deletions), write) : write();
        if (changes?.tableTextFormat !== undefined) cellFormats.push({ objectId, format: changes.tableTextFormat });
        if (changes?.textFormat) returnedFormats.push({ objectId, format: changes.textFormat });
        clearedSuggestions += changes?.clearedSuggestions ?? 0;
        returnedStep ||= changes?.returnedStep === true;
        if (changes?.returnedBackground) returnedBackgrounds.push([objectId, changes.returnedBackground]);
        if (operation.object?.type === 'frame') {
          restoredFrameParents?.add(operation.object.id);
          const cutRevision = cutRecovery?.cutFrames.get(operation.object.id);
          if (cutRevision !== undefined) presenterNotes.restoreCut(boardId, operation.object.id, cutRevision, cutRecovery.cutoff);
        }
        if (changes?.tableFields) (fieldChanges ??= [])[index] = changes.tableFields;
        if (changes?.notificationRecipients) {
          notificationRecipients ??= new Set();
          for (const recipient of changes.notificationRecipients) notificationRecipients.add(recipient);
        }
        return revision;
      });
      // Restoring ordinary objects from the same undo also requires a permit so no item can be recovered separately.
      const permittedIds = gridIds && (richCopy.deletions ? operations.map(({ object }) => object.id) : gridIds)
        || gridChanges && new Set([...movedGrids || [], ...gridChanges.permits]) || movedGrids;
      const revisions = permittedIds ? gridAreas.withPermits(boardId, permittedIds, writeBatch) : writeBatch();
      if (wholeReturns.settle(boardId, returnRoom)) returnedStep = true;
      coverGuard?.check();
      const tags = operations[0].boardTags && boardTags.apply(boardId, operations[0].boardTags);
      if (richCopy?.expected && (richCopy.expected.requireRecovery || richCopy.gridCut)) {
        const cutoff = deletedObjects.now();
        const missing = operations.some(({ objectId }, index) => {
          const revision = revisions[index];
          return !gridIds?.has(objectId) && (deletedObjects.find(boardId, revision, cutoff)?.object_id !== objectId
            || (formats.has(objectId) && !boardRichText.readDeleted(boardId, revision, cutoff)));
        });
        if (missing) throw richCopyRecoveryUnavailable();
      }
      const compensationReceipt = applyReactionCompensation?.(operations[0].id);
      const settled = gridChanges ? settleGridAreas(boardId, userId, gridChanges, revisions.at(-1), time, board.revision) : [];
      settled.push(...settlePlanners(boardId, userId, settled.at(-1)?.revision ?? revisions.at(-1), time, board.revision));
      statement.updateRevision.run(settled.at(-1)?.revision ?? revisions.at(-1), time, boardId);
      db.exec('RELEASE arrangement');
      return { duplicate: false, revisions, ...(tags && { boardTags: tags }), ...(settled.length && { settled }),
        ...(reactionCompensation && { reactionCompensation: compensationReceipt }), ...(fieldChanges && { tableFields: fieldChanges }),
        ...(cellFormats.length && { tableTextFormats: cellFormats }), ...(returnedFormats.length && { textFormats: returnedFormats }), ...(returnedBackgrounds.length && { returnedBackgrounds }), ...(clearedSuggestions && { clearedSuggestions }), ...(returnedStep && { returnedStep }),
        ...(keptFormats.length && { keptFormats }),
        ...(notificationRecipients && { notificationRecipients }) };
    } catch (error) {
      const failure = richCopy && error?.code === 'ERR_SQLITE_ERROR' && error.message === richTextPermitRequired
        ? richTextChanged() : error;
      if (!isTerminalFailure(failure)) throw failure;
      db.exec('ROLLBACK TO arrangement; RELEASE arrangement;');
      objectThreads.rewind(threadsBefore);
      if (!frameDropBatch && ((!richCopy && !stickyClearBatch && !mindMapRichFontBatch && !stickyRichFontBatch && !objectRichFontBatch) || fresh)) statement.rememberRejection.run(scope, 'batch', id, failure.code);
      if (fresh) for (const { id: operationId } of operations) statement.rememberRejection.run(scope, 'op', operationId, failure.code);
      return { rejection: failure };
    }
  }

  function accountActive(userId) { return scimDirectory.managed(userId)?.active !== false && applicationRules.suspendedAt(userId) === null; }

  function clearArchivedBoardState(boardId) {
    statement.deleteBoardDraftScopes.run(boardId);
    facilitation.forget(boardId);
    expireBoardInvites.run(boardId);
    visitorLinks.revokeBoard(boardId);
    activityAudience.revokeBoard(boardId);
    versionReplays.revokeBoard(boardId);
    privateWorkshop.discardRound(boardId);
    liveWorkshops.discard(boardId);
    activities.discardActive(boardId);
    roomChat.discard(boardId);
    accessRequests.discardBoard(boardId);
    commentFollows.discardBoard(boardId);
    cardAssignees.clear(boardId);
    forgetObjects(boardId);
    boardPreviews.forget(boardId);
    return notifications.discardBoard(boardId);
  }

  /** La dernière écriture date le tableau : un nouveau nom, un visiteur ou une manche anonyme ne désigne aucun auteur. */
  function lastEditorOf(board) {
    const author = statement.revisionAuthor.get(board.id, board.revision, board.updated_at);
    return author && { lastEditor: { id: author.id, name: author.name } };
  }

  function readSnapshot(boardId, userId, board, { metadataOnly = false, includeMembers = true, includeWorkshopTimer = false } = {}) {
    const visitorOwner = visitorLinksEnabled && board.role === 'owner' && visitorLinks.eligible(boardId, userId);
    const visitorRefusals = board.role === 'owner' ? visitorLinks.refusals(boardId, userId) : null;
    return {
      board: { ...boardSummary(board), ...(statement.isFavorite.get(boardId, userId) && { favorite: true }), ...(boardSyncedCopies.has(boardId) && { hasSyncedCopies: true }), ...(metadataOnly && lastEditorOf(board)), ...(organizations.guestSpaceOf(boardId, userId) && { guest: true }), ...(organizationColorPalette.offered(boardId) && { spaceColors: true }) }, revision: board.revision,
      ...(canEdit(board.role) && board.draft_scope ? { draftScope: board.draft_scope } : {}),
      // Quel que soit le rôle du moment : promu éditeur en direct, on n’a rien à relire. Le réglage du tableau arrive avec les autres.
      ...(boardInviters.spaceAllows(boardId, userId) && { editorsInvite: true, ...(metadataOnly && { boardSettings: boardSettings.read(boardId) }) }),
      ...(visitorOwner && { visitorLinks: true, ...(visitorLinks.eligible(boardId, userId, 'contribute') && { visitorContribution: true }) }),
      ...(visitorRefusals && { visitorRefusals: { ...visitorRefusals, ...(board.organization_id && organizations.roleOf(board.organization_id, userId) === 'owner' && { manages: true }) } }),
      visitorNoteComments: true,
      ...(!metadataOnly && { boardTags: boardTags.read(boardId) }),
      stickyResizeBatches: true,
      stickyFillBatches: true,
      stickyTextSizeBatches: true,
      stickyTypographyBatches: true,
      stickyAppearance: true,
      stickySketches: true,
      frameAppearance: true,
      frameObjectDrops: true,
      frameObjectDropBatches: true,
      gridAreas: true,
      gridAreaNoteCreation: true,
      gridAreaRoundNotes: true,
      gridAreaNoteAppearance: true,
      nativeGridAreaArchive: true,
      ...(board.role === 'owner' && versionEmbeds.eligible(boardId) ? { versionEmbeds: true } : {}),
      ...(board.role === 'owner' && liveBoardEmbeds.eligible(boardId) ? { liveBoardEmbeds: true } : {}),
      ...(boardNoteGrants && board.role === 'owner' && !board.organization_id ? { boardNoteGrants: true } : {}),
      ...(activityAudienceEnabled && board.role === 'owner' ? { activityAudience: true } : {}),
      ...(audienceRanking && { audienceQuizRanking: true }),
      privateRoundActive: privateWorkshop.isActive(boardId),
      anonymousRounds: privateWorkshop.anonymousRounds(boardId),
      // Animateurs désignés, une case par outil, son commun et départ volontaire : la page ne les propose qu’à ce signal.
      facilitation: true,
      ...(includeWorkshopTimer && { workshopTimer: workshop.liveTimer(boardId) }),
      startView: startViews.read(boardId),
      objects: metadataOnly ? [] : snapshotObjects(board),
      ...(includeMembers && { members: members(boardId, userId, board.role) }),
      comments: metadataOnly ? [] : statement.boardComments.all(boardId).map(commentSummary),
    };
  }

  const ssoPreflight = createOrganizationSsoPreflight(db, {
    transaction, requireOwner: requireOrganizationAdministratorWithSso, requireCurrentSession,
  });
  const identityLinks = createIdentityLinkGuard(db, {
    transaction, requireAdministrator: requireOrganizationAdministratorWithSso, requireCurrentSession, managed: scimDirectory.managed, accountActive, recordEvent: organizationAudit.record,
  });
  const organizationOverview = createOrganizationOverview(db, { awaitsLink: identityLinks.waiting, guestInvites: organizations.guestInvites,
    transaction, requireOwner: requireOrganizationAdministratorWithSso, requireCurrentSession,
    spaceRoster: spaceGroupGrants.roster, roleOf: organizations.roleOf, limits: organizationLimits, visitorLinksEnabled, now: archiveNow,
  });
  const syncedCopyIds = db.prepare('SELECT DISTINCT id FROM board_synced_copies WHERE board_id = ?');
  const boardTemplates = createBoardTemplates(db, {
    transaction, requireCurrentSession, requireOrganizationSso, requireMembership: organizations.requireMembership,
    administers: organizations.administers, roleOf: organizations.roleOf, spaces: organizations.visibleTo,
    requireCopy(boardId, userId, principal) {
      requireLibraryCopy(boardId, userId, principal);
      return access(boardId, userId);
    },
    /** Lu au moment de servir : la restriction peut arriver après la publication, et repartir. */
    opens(boardId, userId, principal) {
      if (!access(boardId, userId)) return false;
      const scope = organizations.boardScope(boardId);
      try { if (scope?.organization_id) requireOrganizationSso(scope.organization_id, userId, principal); }
      catch (error) { if (error.code !== 'organization_sso_required') throw error; return false; }
      return true;
    },
    nowReserved: boardId => {
      const scope = organizations.boardScope(boardId);
      if (!scope?.organization_id) return false;
      return boardClassification.label(boardId, scope.organization_id)?.restrictReplication === true;
    },
    reservesCopies: board => Boolean(board.organization_id) && boardClassification.label(board.id, board.organization_id)?.restrictReplication === true,
    privateRound: boardId => privateWorkshop.isActive(boardId),
    audit: organizationAudit.record,
    /** Une vidéo garde son fichier et une copie liée sa source : elles restent sur le tableau, comme ce que le plan masque. */
    capture(board) {
      const objects = snapshotObjects(board);
      const linked = new Set(syncedCopyIds.all(board.id).flatMap(({ id }) => {
        const row = statement.objectById.get(board.id, id);
        return row && !row.deleted && boardSyncedCopies.isLinked(board.id, id, row.created_revision) ? [id] : [];
      }));
      const curtain = presentationOutline.curtain(board.id);
      const byId = new Map(objects.map(object => [object.id, object]));
      const layouts = Array.from(tableFields.active(board.id), ([objectId, layout]) => ({ objectId, ...layout }));
      return {
        ...templateScene({
          objects, layouts, textFormats: boardTextFormatsForSnapshot(board.id, objects, { shapeLabels: true, highlights: true }),
          tableTextFormats: normalizeNativeTableTextFormats(boardRichCells.active(board.id), objects, layouts),
          stickyTags: boardTags.read(board.id).tags,
          textBackgrounds: currentTextBackgrounds(board),
        }, object => object.type === 'video' || linked.has(object.id) || Boolean(curtain?.(object.id, id => byId.get(id)))),
        background: boardAppearance.read(board.id),
      };
    },
    createBoard(userId, name, stored, { spaceId, organizationId, sourceId, background, origin, principal }) {
      const placement = organizationId ? organizations.boardPlacementWithoutSpace(organizationId, userId, principal) : authorizeBoardPlacement(spaceId, userId, principal);
      const id = randomUUID();
      const relink = sourceId ? boardCopyLinks(sourceId, id, origin) : value => value;
      const scene = portableScene(stored);
      const board = boardWithObjects(userId, name, scene.objects.map(object => JSON.stringify(relink(object))), {
        id, placement, auditType: 'board.created', background, allowMissingBranches: false,
        gridAreas: scene.gridAreas, stickyTags: scene.stickyTags, textBackgrounds: scene.textBackgrounds,
        columnLayouts: new Map(scene.tableFields.map(({ objectId, ...layout }) => [objectId, layout])),
        richTextFormats: new Map(scene.textFormats.map(({ objectId, format }) => [objectId, relink(format)])),
        richCellFormats: scene.tableTextFormats.length ? new Map(scene.tableTextFormats.map(({ objectId, format }) => [objectId, relink(format)])) : undefined,
      });
      return board;
    },
  });
  const scenePlacements = createScenePlacements({
    db, sceneLimit: sceneExpansionLimit, boardBytes: id => nativeArchiveBatchSourceSize.get({ id }).bytes,
    transaction, statement, revisionTime, writeOperation, areaHolds, textFormats: boardRichText, boardTags,
    privateRound: hidesWriting, coverGuard: presentationOutline.coverGuard,
    indexTexts(boardId, added, left) {
      if (added.length) librarySearch.addNewObjects(boardId, added);
      if (left.length) librarySearch.removeObjects(boardId, left);
    },
    requireTool: (boardId, userId) => workshopTools.requireTool(boardId, userId, 'library'),
    hasCurtain: boardId => presentationOutline.curtain(boardId) !== null, limitsTools: workshopTools.limits, refusedWrite: refusedGridGeometry,
    sets: createScenePlacementSets(db, {
      requireAllMutable: facilitatorLocks.requireAllMutable, watchPlanner: (...change) => plannerWrites.watch(...change),
      leaveThreads: (...departure) => objectThreads.leave(...departure), threadsAwaiting: (...objects) => objectThreads.awaiting(...objects),
    }),
    withGridPermits(boardId, ids, write) {
      if (ids.some(id => gridAreas.heldByUndo(boardId, id))) throw gridAreaManaged();
      return gridAreas.withPermits(boardId, ids, write);
    },
    requireBoard: (boardId, userId, principal) => requireBoardWithSso(boardId, userId, canEdit, principal),
    requireWriteBoard(boardId, userId, scope, principal) {
      requireCurrentSession(userId, principal.sessionHash, Date.now());
      return requireWriteBoardWithSso(boardId, userId, scope, principal);
    },
    /** `among` : ce qui part ensemble, dont les liens entre eux ne retiennent rien. */
    /** Ceux de ces objets que le reste du tableau relie ou groupe, ou qu’un fil commente, en trois lectures. */
    referencedAmong(boardId, targets, among) {
      const [ids, excluded] = [targets, among].map(list => JSON.stringify(list.map(({ object }) => object.id)));
      const wanted = new Set(targets.map(({ object }) => object.id));
      const links = allExternalLinks.all({ targets: ids, boardId, excluded, structures: 1 }).flatMap(row => Object.values(row)).filter(id => wanted.has(id));
      // Quelqu’un a ajouté un objet à l’un de ces groupes : le groupe reste.
      const groups = [...new Set(targets.flatMap(({ object }) => object.groupId ? [object.groupId] : []))];
      const joined = new Set(groups.length ? externalGroups.all(boardId, excluded, JSON.stringify(groups)).map(row => row.groupId) : []);
      return new Set([...links, ...commentedAmong.all(boardId, ids).map(({ id }) => id), ...targets.flatMap(({ object }) => joined.has(object.groupId) ? [object.id] : [])]);
    },
    requireUnreferenced(boardId, targets, referenced, among = targets) {
      const objects = targets.map(({ object }) => object);
      const objectIds = objects.map(({ id }) => id);
      const ids = JSON.stringify(objectIds);
      // `among` : une partie de la pose, dont `referencedAmong` a déjà lu les liens et les fils.
      const whole = among === targets;
      if (whole) requireIndependentCopyGroups(boardId, objects, referenced);
      if (gridCutProtectedMetadata.get({ boardId, targets: ids, protectReactions: 1 }) || clusterComment.get(boardId, ids)
        || whole && externalObjectLinks.get({ targets: ids, boardId, excluded: ids, structures: 1 })
        || outlinedObject.get(boardId, ids)
        || copiedAmong.get(boardId, ids) && targets.some(({ object, generation }) => isLinkedStep(boardId, object.id, generation))
        || visitorComments.among(boardId, ids) && targets.some(({ object, generation }) => visitorComments.has(boardId, object.id, generation))) throw referenced();
    },
    inVote: (boardId, objectIds) => voting.covers(boardId, objectIds),
    tables: {
      read: (boardId, { id, text }, generation) => ({ ...tableFields.read(boardId, id, generation, text), format: boardRichCells.read(boardId, id, generation) }),
      write: (boardId, object, generation, { format, ...layout }) => writeTableCellSidecars(boardId, object, generation, layout, format),
      remove(boardId, objectId, generation) {
        boardRichCells.write(boardId, objectId, generation, null);
        tableFields.write(boardId, objectId, generation, '', null);
      },
    },
  });

  // Même preuve que pour entrer dans les espaces en connexion obligatoire, sans regarder si l’un d’eux est fermé faute de propriétaire.
  const applicationSsoGate = ssoRegistry && createOrganizationSsoGate({
    readPolicy: ssoRegistry.read, profile: organizationSsoProfile, now: organizationSsoNow, readSessionEvidence: readSsoEvidence,
  });
  const applicationAdministration = createApplicationAdministration(db, {
    transaction, rules: applicationRules, requireCurrentSession, managed: scimDirectory.managed,
    requireVerifiedIdentity(principal) {
      if (!hasSsoRegistry.get()) return;
      const enforced = db.prepare('SELECT organization_id AS id FROM main.organization_sso_policies WHERE enforced IS NOT 0').all();
      if (!enforced.length) return;
      const check = applicationSsoGate?.forPrincipal(principal);
      if (!check || enforced.some(({ id }) => !check(id).allowed)) {
        throw new RequestError(403, 'organization_sso_required', 'Vérifiez votre identité d’organisation pour administrer Canevif.');
      }
    },
    createSpace: organizations.createFor,
    closeAccount(userId) {
      db.prepare('DELETE FROM board_draft_scopes WHERE user_id = ?').run(userId);
      const ended = db.prepare('DELETE FROM sessions WHERE user_id = ? RETURNING token_hash').all(userId).map(row => row.token_hash);
      db.prepare('DELETE FROM user_draft_keys WHERE user_id = ?').run(userId);
      statement.deleteBoardLocalDataKeys.run(userId);
      revokeOwnedAccess(userId);
      return ended;
    },
    reopenAccount: userId => reissueDraftScopes(db, userId),
    state: () => ({
      visitors: { linksEnabled: Boolean(visitorLinksEnabled), contributionEnabled: Boolean(visitorContributionEnabled),
        ...db.prepare(`SELECT count(*) AS spaces, count(p.organization_id) AS openSpaces FROM organizations o
          LEFT JOIN organization_visitor_link_policies p ON p.organization_id = o.id AND p.mode <> 'closed'`).get() },
      identity: {
        enforcedSpaces: hasSsoRegistry.get() ? db.prepare('SELECT count(*) AS total FROM main.organization_sso_policies WHERE enforced IS NOT 0').get().total : 0,
        directoryAccounts: db.prepare('SELECT count(*) AS total FROM scim_directory_users').get().total,
        directorySuspended: db.prepare('SELECT count(*) AS total FROM scim_directory_users WHERE active = 0').get().total,
      },
    }),
  });

  /** Le tableau qu’une demande de création ou d’import a déjà produit, si la même personne peut encore l’ouvrir. */
  function earlierBoard(userId, requestId, digest, principal) {
    const previous = statement.readBoardImport.get(userId, requestId);
    if (!previous) return undefined;
    const board = requireBoard(previous.board_id, userId);
    requireOrganizationSso(board.organization_id, userId, principal);
    if (previous.request_digest !== digest) throw new RequestError(409, 'board_import_request_changed', 'Cette tentative désigne un autre import.');
    return boardSummary(board);
  }

  return announcedTo(db, {
    /** Une base distante peut se couper ou passer à un autre processus ; un fichier SQLite, jamais. */
    onDatabaseLost(listener) { if ('onLost' in db) db.onLost = listener; },
    isDatabaseReady() {
      try {
        return runTransaction(db, () => {
          db.prepare('SELECT id FROM boards LIMIT 1').get();
          return true;
          // Une base distante se contrôle par une lecture : la sonde ne fait attendre ni les postes, ni l’écrivain.
        }, 'DEFERRED');
      } catch {
        return false;
      }
    },
    close() {
      discoveryExecutor?.close();
      db.close();
    },
    accountColorPalette: createAccountColorPalette(db, transaction, requireCurrentSession),
    contentLibrary: createContentLibrary(db, { transaction, requireCurrentSession, requireCopy: requireLibraryCopy, requireOrganizationSso, recordBoardEvent }),
    scenePlacements,
    boardTemplates,
    organizationVisitorOptions, spaceOpenings,
    applicationAdministration, administrationInstalled: () => administrationInstalled, organizationAdministrators, organizationSuspensions,
    scimDirectory, scimGroups, noteTagClusters, noteAuthorClusters, noteKeywordClusters, noteThemeClusters, boardAi, ssoPreflight, organizationOverview,
    directoryGroups(organizationId, userId, cursor, principal) {
      return transaction(() => {
        requireOrganizationAdministratorWithSso(organizationId, userId, principal);
        const page = scimGroups.catalog(organizationId, cursor);
        if (!page) throw new RequestError(409, 'directory_group_cursor_changed', 'Actualisez le catalogue des groupes.');
        return page;
      }, 'DEFERRED');
    },
    groupGrants(boardId, userId, principal) {
      return transaction(() => {
        const { organizationId, canAdd } = groupGrantContext(boardId, userId, principal);
        return boardGroupGrants.list(boardId, organizationId, directoryScope, canAdd);
      }, 'DEFERRED');
    },
    changeGroupGrant(boardId, userId, groupId, role, expectedRole, principal) {
      return transaction(() => {
        const { organizationId, canAdd, spaceId } = groupGrantContext(boardId, userId, principal);
        const { previousRole, userIds, changed } = boardGroupGrants.change(boardId, organizationId, groupId, role, expectedRole, directoryScope, canAdd);
        const access = changed ? organizations.applyGroupMemberships([boardId], userIds) : null;
        if (changed) organizationAudit.record(organizationId, {
          type: 'board.group.role_changed', actorId: userId, subjectId: groupId, boardId, spaceId, previousRole, role,
        });
        return { access, catalog: boardGroupGrants.list(boardId, organizationId, directoryScope, canAdd) };
      });
    },
    spaceGroupGrants(spaceId, userId, principal) {
      return transaction(() => {
        const organizationId = organizations.organizationForAdministeredSpace(spaceId, userId, principal);
        return spaceGroupGrants.list(spaceId, organizationId, directoryScope, true);
      }, 'DEFERRED');
    },
    changeSpaceGroupGrant(spaceId, userId, groupId, role, expectedRole, principal) {
      return transaction(() => {
        const organizationId = organizations.organizationForAdministeredSpace(spaceId, userId, principal);
        if (groupMember.get(groupId, userId) && organizations.roleOf(organizationId, userId) !== 'owner') throw selfAdvantage();
        const { previousRole, userIds, changed } = spaceGroupGrants.change(spaceId, organizationId, groupId, role, expectedRole, directoryScope, true);
        const access = changed ? organizations.applyGroupMemberships(spaceGroupGrants.boardsForSpaces([spaceId]), userIds, [spaceId]) : null;
        if (changed && role) organizationAudit.admitAccess(organizationId, userId, { role, previousRole });
        if (changed) organizationAudit.record(organizationId, {
          type: 'space.group.role_changed', actorId: userId, subjectId: groupId, spaceId, previousRole, role,
        });
        return { access, catalog: spaceGroupGrants.list(spaceId, organizationId, directoryScope, true) };
      });
    },
    accessRequests,
    boardAppearance,
    boardCanvasBounds,
    boardSettings,
    workshopTools,
    duplicateWorkshopShape,
    prepareWorkshopShapePaste,
    duplicateWorkshopShapeBatch,
    changeIndependentTableCopy,
    changeIndependentTableCopyGroup,
    readImageCropSource,
    savePreparedImageCrop,
    getImageCropAction,
    changeImageCropAction,
    convertBoardObject,
    convertBoardObjects,
    boardReadGrants, boardNoteGrants,
    timelineMilestones,
    frameStages,
    commentFollows,
    cardAssignees: cardAssignees.list,
    organizations, organizationDepartures, roomNotes, organizationInvites, muralBulkImport,
    presentationSequences,
    presentationOutline,
    /** Ordre du plan pour une présentation commune. Hors du canevas, une étape n’est pas montrée. */
    sharedPresentationPlan(boardId) {
      const plan = presentationOutline.sharedDeck(boardId);
      const { bounds } = boardCanvasBounds.read(boardId);
      if (!bounds || !plan.steps.length) return plan;
      const places = new Map(statement.objectPlaces.all(boardId, JSON.stringify(plan.steps.map(({ id }) => id))).map(place => [place.id, place]));
      return { ...plan, bounded: true, steps: plan.steps.filter(({ id }) => places.has(id) && centeredOnCanvas(bounds, places.get(id))) };
    },
    typingTargets, motionTargets,
    resolvePresentationOutlineFocus(boardId, userId, scope, id, generation, principal, kind = 'sticky') {
      return transaction(() => {
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal);
        if (privateWorkshop.isActive(boardId) || replicationRestricted(board)) return null;
        const source = presentationOutline.pinnedObject(boardId, id, generation, kind);
        if (!source || !Number.isFinite(source.w) || !Number.isFinite(source.h) || source.w <= 0 || source.h <= 0) return null;
        if (!fitsOnCanvas(boardCanvasBounds.read(boardId).bounds, rotatedShapeBounds(source))) return null;
        return { id, generation, sourceRevision: board.revision, ...(kind !== 'sticky' && { kind }) };
      }, 'DEFERRED');
    },
    presentationQuizzes,
    /** Ce dont dépend le contenu qu’un export livre à cette personne, en plus des objets : mode privé, étapes masquées et droit de les révéler. */
    exportVeil: (boardId, userId) => JSON.stringify([privateWorkshop.isActive(boardId), mayRevealSteps(boardId, userId), presentationOutline.covers(boardId)]),
    editablePresentationScene(boardId, userId, principal, { includeTextFormats = false, includeHighlights = false, includePlanners = false, includeTables = false, includeMedia = false } = {}) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        requireReplication(board);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'editable_presentation_private_workshop', 'Terminez le tour privé avant d’exporter des objets modifiables.');
        }
        const sequence = presentationSequences.editableRootOrder(boardId);
        const { slides, objects: objectLimit, sceneBytes } = editablePresentationLimits;
        if (sequence.frames.length > slides) {
          throw new RequestError(409, 'editable_presentation_limit', phrase('Réduisez la présentation à {max} zones pour l’export PowerPoint modifiable.', { max: slides }));
        }
        // Qui ne peut pas révéler une étape masquée n’en reçoit que le rideau, qu’elle soit une diapositive ou dans l’une d’elles.
        const view = exportCurtains(boardId, userId);
        const objects = [];
        const linkedCopyIds = [];
        const textFormats = [];
        const plannerColumnIds = [];
        let planners;
        const plannerColumns = zoneId => {
          if (!planners) {
            const rows = new Map(statement.liveFrames.all(boardId).map(row => [row.id, row]));
            const held = plannersOf(Array.from(rows.values(), ({ payload }) => JSON.parse(payload)));
            planners = new Map(held.map(({ zone, columns }) => [zone.id, columns.map(({ id }) => rows.get(id))]));
          }
          return planners.get(zoneId);
        };
        const fields = ['id', 'type', 'shape', 'x', 'y', 'w', 'h', 'frameParentId', 'groupId', 'mindMapParentId',
          'rotation', 'opacity', 'layer', 'text', 'fill', 'stroke', 'strokeWidth', 'color', 'textColor',
          'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'frameTitleHidden', 'figure', 'linePattern', 'rotationActive', 'turned', ...(includeMedia ? ['stickySketch'] : [])];
        // Couleurs, fusions, tailles et colonnes d’un tableau de cellules.
        const tableFields = [...fields, 'points'];
        // Une image, une liaison ou un dessin ne donne que sa place et son texte : la page, qui les montre déjà, a l’image et le tracé.
        const mediaTypes = new Set(['image', 'line', 'arrow', 'connector', 'pen']);
        const mediaFields = [...fields, 'imageAlt'];
        let bytes = includeTextFormats ? Buffer.byteLength(',"textFormats":[]') : 0;
        for (const { id } of sequence.frames) {
          if (view?.hidden.has(id)) {
            addCurtain(id);
            continue;
          }
          const row = statement.objectById.get(boardId, id);
          const frame = JSON.parse(row.payload);
          const planner = isPlanner(frame);
          if (planner && !includePlanners) {
            throw new RequestError(409, 'editable_presentation_object', phrase('Le planificateur « {name} » ne peut pas être exporté en PowerPoint modifiable. Choisissez « Exporter en PowerPoint ».',
              { name: frame.text?.trim().slice(0, 160) || phrase('sans titre') }));
          }
          const columns = planner ? plannerColumns(id) : [];
          const members = [frame, ...columns.map(column => JSON.parse(column.payload))].flatMap(area => frameHierarchy.publishedDescendants(boardId, area)).sort((a, b) =>
            a.generation - b.generation || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
          if (objects.length + columns.length + members.length + 1 > objectLimit) {
            throw new RequestError(409, 'editable_presentation_limit', phrase('La présentation dépasse {max} objets, zones comprises.', { max: objectLimit }));
          }
          add(row, frame);
          // Ses colonnes ne lui sont pas rattachées sur le tableau ; sur la diapositive, il les porte.
          for (const column of columns) {
            if (view?.hidden.has(column.id)) {
              addCurtain(column.id, id);
              continue;
            }
            plannerColumnIds.push(column.id);
            add(column, { ...JSON.parse(column.payload), frameParentId: id });
          }
          for (const member of members) {
            if (view?.hidden.has(member.id)) {
              addCurtain(member.id, member.frameParentId ?? id);
              continue;
            }
            // Only native candidate objects can contribute content to this projection.
            const supported = member.type === 'rect' || member.type === 'ellipse' || member.type === 'text'
              || (includeTextFormats && member.type === 'sticky') || includeTables && member.type === 'table'
              || includeMedia && mediaTypes.has(member.type);
            if (!supported) {
              const name = frame.text?.trim().slice(0, 160) || phrase('sans titre');
              throw new RequestError(409, 'editable_presentation_object', member.type === 'image'
                ? phrase('La zone « {name} » ne peut pas être exportée en PowerPoint modifiable : elle contient une image que ce format ne reprend pas. Choisissez « Exporter en PowerPoint ».', { name })
                : phrase('La zone « {name} » ne peut pas être exportée en PowerPoint modifiable : elle contient un objet que ce format ne reprend pas. Choisissez « Exporter en PowerPoint ».', { name }));
            }
            add(statement.objectById.get(boardId, member.id), view?.shown.get(member.id));
          }
        }
        const shownSequence = view ? { ...sequence, frames: sequence.frames.flatMap(entry => {
          const id = view.hidden.has(entry.id) ? view.names.get(entry.id) : entry.id;
          return id ? [{ ...entry, id }] : [];
        }) } : sequence;
        return { sequence: shownSequence, objects, linkedCopyIds, ...(includeTextFormats && { textFormats }), ...(includePlanners && { plannerColumnIds }) };

        /** Ce format ne connaît pas de zone dans une zone : le rideau d’un contenu y est une forme. */
        function addCurtain(id, parent) {
          const curtain = view.shown.get(view.names.get(id));
          if (!curtain) return;
          charge(256);
          objects.push(parent ? { ...curtain, type: 'rect', shape: 'rectangle', frameParentId: parent } : curtain);
        }
        function charge(cost) {
          bytes += cost;
          if (bytes > sceneBytes) {
            throw new RequestError(409, 'editable_presentation_limit', 'La présentation dépasse la taille disponible pour l’export PowerPoint modifiable.');
          }
        }

        function add(row, object) {
          const source = object ?? JSON.parse(row.payload);
          const media = mediaTypes.has(source.type);
          // Les octets d’une image ne partent pas : ils ne comptent pas.
          charge(media ? Buffer.byteLength(JSON.stringify({ ...source, url: undefined })) : Buffer.byteLength(row.payload));
          if (source.stickySketch?.length && !includeMedia) {
            throw new RequestError(409, 'editable_presentation_object', 'Ouvrez une version de Canevif qui exporte les post-it dessinés en PowerPoint modifiable.');
          }
          const linked = boardSyncedCopies.isLinked(boardId, source.id, row.created_revision);
          if (linked) linkedCopyIds.push(source.id);
          const shown = shownFrame(source);
          objects.push(Object.fromEntries((source.type === 'table' ? tableFields : media ? mediaFields : fields).filter(field => Object.hasOwn(shown, field)).map(field => [field, shown[field]])));
          const shapeLabel = richTextShapeLabelTypes.includes(source.type);
          if (linked || (!shapeLabel && (!includeTextFormats || !isEditableRichTextLabelType(source.type)))) return;
          const format = projectBoardTextFormat(source, boardRichText.read(boardId, source.id, row.created_revision), { shapeLabels: true, highlights: includeHighlights });
          if (!format) return;
          if (!includeTextFormats) {
            throw new RequestError(409, 'editable_presentation_shape_labels_required',
              'Ouvrez une version de Canevif qui exporte les libellés enrichis des formes en PowerPoint modifiable.');
          }
          const entry = { objectId: source.id, format };
          charge(Buffer.byteLength(JSON.stringify(entry)) + (textFormats.length ? 1 : 0));
          textFormats.push(entry);
        }
      }, 'DEFERRED');
    },
    visitorLinks,
    canReceiveStickyReactions,
    stickyReactions: {
      namesAvailable: stickyReactions.namesAvailable,
      readView(boardId, userId, principal, objectIds, observedRevision) {
        return transaction(() => {
          requireCurrentSession(userId, principal.sessionHash, Date.now());
          const board = requireBoardWithSso(boardId, userId, undefined, principal);
          if (!canReceiveStickyReactions(board) || observedRevision > board.revision) return null;
          return stickyReactions.readView(boardId, objectIds, observedRevision, userId);
        }, 'DEFERRED');
      },
      read(boardId, userId, principal, objectId, observedRevision, named) {
        return transaction(() => {
          const { board, generation } = readStickyReactionTarget(boardId, userId, principal, objectId, false);
          if (observedRevision < generation || observedRevision > board.revision) throw objectReplaced();
          return stickyReactions.read(boardId, objectId, generation, userId, canComment(board.role), named);
        }, 'DEFERRED');
      },
      toggle(boardId, userId, principal, objectId, { kind, observedRevision }) {
        return transaction(() => {
          const { board, generation } = readStickyReactionTarget(boardId, userId, principal, objectId, true);
          if (generation > observedRevision || observedRevision > board.revision) throw objectReplaced();
          const present = stickyReactions.toggle(boardId, objectId, generation, userId, kind);
          return { present, createdRevision: generation };
        });
      },
      write(boardId, userId, principal, objectId, { createdRevision, kind, present }) {
        return transaction(() => {
          const { generation } = readStickyReactionTarget(boardId, userId, principal, objectId, true);
          if (generation !== createdRevision) throw objectReplaced();
          const changed = stickyReactions.write(boardId, objectId, generation, userId, kind, present);
          return { changed, state: stickyReactions.read(boardId, objectId, generation, userId, true) };
        });
      },
    },
    readMemberVisitorComments(boardId, userId, principal, { objectId, createdRevision, cursor }) {
      if (cursor != null && !Number.isSafeInteger(createdRevision)) throw invalid('Incarnation de commentaire invalide.');
      return transaction(() => {
        const topic = memberVisitorCommentTopic(boardId, userId, principal, objectId, createdRevision);
        return visitorComments.page(topic, ['member', userId, principal.sessionHash], cursor);
      }, 'DEFERRED');
    },
    canWatchMemberVisitorComments(boardId, userId, principal, { objectId, createdRevision }) {
      if (!Number.isSafeInteger(createdRevision)) return null;
      try {
        return transaction(() => memberVisitorCommentTopic(boardId, userId, principal, objectId, createdRevision), 'DEFERRED');
      } catch (error) {
        if (error instanceof RequestError) return null;
        throw error;
      }
    },
    presenterNotes,
    roomChat,
    organizationAudit,
    discovery: {
      report(organizationId, userId, filters, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return discoveryReport(organizationId, userId, filters);
        }, 'DEFERRED');
      },
      admin(organizationId, userId, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return discoveryAdminView(organizationId, organizationDiscovery.read(organizationId));
        }, 'DEFERRED');
      },
      save(organizationId, userId, input, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          const { discovery, changed } = organizationDiscovery.save(organizationId, input);
          if (changed) {
            discoverySchedule.refresh(organizationId);
            organizationAudit.record(organizationId, { type: 'organization.discovery.changed', actorId: userId });
          }
          return discoveryAdminView(organizationId, discovery);
        });
      },
      async scan(boardId, userId, scope, signal, principal) {
        signal?.throwIfAborted();
        const { organizationId, policyVersion } = transaction(() => {
          const authorized = requireDiscoveryOrganization(boardId, userId, scope, principal);
          admitDiscovery(userId);
          return authorized;
        }, 'DEFERRED');
        const result = discoveryExecutor ? await discoveryExecutor.scan(boardId, organizationId, signal)
          : organizationDiscovery.scan(boardId, organizationId);
        signal?.throwIfAborted();
        transaction(() => {
          const current = requireDiscoveryOrganization(boardId, userId, scope, principal);
          if (current.organizationId !== organizationId) throw missingBoard();
          if (current.policyVersion !== policyVersion) {
            throw new RequestError(409, 'discovery_sso_policy_changed', 'La politique SSO a changé. Relancez l’analyse.');
          }
        }, 'DEFERRED');
        return result;
      },
    },
    discoverySchedule: {
      read(organizationId, userId, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return discoverySchedule.read(organizationId);
        }, 'DEFERRED');
      },
      save(organizationId, userId, input, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          const { schedule, changed } = discoverySchedule.save(organizationId, input);
          if (changed) organizationAudit.record(organizationId, {
            type: schedule.enabled ? 'organization.discovery.schedule_enabled' : 'organization.discovery.schedule_disabled', actorId: userId,
          });
          return schedule;
        });
      },
      latest(boardId, userId, scope, principal) {
        return transaction(() => {
          const { organizationId } = requireDiscoveryOrganization(boardId, userId, scope, principal);
          return discoverySchedule.latest(boardId, organizationId);
        }, 'DEFERRED');
      },
      claim() {
        const job = discoverySchedule.claim();
        if (!job) return null;
        return { ...job, automationVersion: classificationAutomation.read(job.organizationId).publishedVersion };
      },
      scan({ boardId, organizationId }, signal) {
        signal.throwIfAborted();
        return discoveryExecutor ? discoveryExecutor.scanSnapshot(boardId, organizationId, signal)
          : organizationDiscovery.scanSnapshot(boardId, organizationId);
      },
      finish(job, analysis) {
        let changed = null;
        const done = discoverySchedule.finish(job, analysis, (result, snapshot) => { changed = applyScheduledClassification(job, result, snapshot); });
        return done ? changed : null;
      },
      fail: discoverySchedule.fail,
    },
    classificationAutomation: {
      read(organizationId, userId, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return classificationAutomation.read(organizationId);
        }, 'DEFERRED');
      },
      impact(organizationId, userId, input, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return classificationAutomation.impact(organizationId, input, userId);
        }, 'DEFERRED');
      },
      edit(organizationId, userId, input, action, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          if (action === 'save') return classificationAutomation.save(organizationId, input);
          if (action === 'discard') return classificationAutomation.discard(organizationId, input);
          const { automation, changed } = classificationAutomation.publish(organizationId, input);
          if (changed) {
            if (automation.enabled) discoverySchedule.refresh(organizationId);
            organizationAudit.record(organizationId, {
              type: automation.enabled ? 'organization.classification.automation_enabled' : 'organization.classification.automation_disabled', actorId: userId,
            });
          }
          return automation;
        });
      },
    },
    startViews,
    notifications,
    workshop,
    activities,
    voting,
    visitorPresentation,
    activityAudience,
    organizationActivityAudience,
    organizationVisitorPolicy,
    organizationColorPalette,
    organizationFilePolicy,
    organizationMemberRules,
    commitActivityRequests,
    attachments: {
      list: boardAttachments.list, put: boardAttachments.put, download: boardAttachments.download,
      transcriptionSource: boardAttachments.transcriptionSource,
      remove: boardAttachments.remove, restore: boardAttachments.restore,
      requireWrite(boardId, userId, scope, principal) {
        return transaction(() => requireWriteBoardWithSso(boardId, userId, scope, principal), 'DEFERRED');
      },
      requirePageSource(boardId, userId, scope, fileId, fileVersion, principal) {
        transaction(() => requireAttachmentPageSource(boardId, userId, scope, fileId, fileVersion, principal), 'DEFERRED');
      },
      pruneExpired: () => boardAttachments.pruneExpired({ limit: expiredFileBatch, archivedBefore: archiveNow() - archiveRecoveryWindow }),
    },
    attachmentPreviews,
    attachmentTranscripts,
    documentSuggestions,
    privateWorkshop,
    liveWorkshops,
    writtenInPrivate(run) {
      fromPrivateRound = true;
      try { return run(); } finally { fromPrivateRound = false; }
    },
    /** Une écriture qui a attendu, avec ce que voyait son auteur. */
    withSeen(seen, run) {
      const outer = seenWrites;
      seenWrites = seen;
      try { return run(); } finally { seenWrites = outer; }
    },
    writingVisibility,
    versionEmbeds,
    liveBoardEmbeds,
    versionReplays,
    generalAccess,
    unprovenAddresses: createUnprovenAddresses(db),
    accountProfile: createAccountProfile(db, { transaction, requireCurrentSession, managed: scimDirectory.managed }),
    boardInviters,
    boardInvitees: createBoardInvitees(db, {
      inviters: boardInviters, boardScope: boardId => organizations.boardScope(boardId),
      canJoinBoard: (boardId, memberId) => organizations.canJoinBoard(boardId, memberId), accountActive, access, members, updateMembership, transaction,
    }),
    boardPeople: createBoardPeople(db, {
      requireBoard: requireBoardWithSso, members, isGuest: (boardId, memberId) => organizations.isBoardGuest(boardId, memberId),
      accountActive: memberId => Boolean(accountActive(memberId)), transaction, boardsOf,
    }),
    boardSharing: createBoardSharing(db, {
      requireBoard: requireBoardWithSso, inviters: boardInviters, members, canJoinBoard: (boardId, memberId) => organizations.canJoinBoard(boardId, memberId), updateMembership, transaction, recordEvent: recordBoardEvent,
      restrictGeneralAccess: generalAccess.restrict,
    }),
    versionManagement: createVersionManagement(db, {
      requireBoard: requireBoardWithSso, requireOrganizationSso, requireCurrentSession, transaction, recordEvent: recordBoardEvent, versionReplays,
      forgetHighlights(boardId) {
        boardRichText.highlights.forgetVersions(boardId);
        versionExtras.forget(boardId);
      },
    }),
    versions: createVersions(db, {
      requireBoard: requireBoardWithSso, requireOrganizationSso, requireCurrentSession, transaction,
      iterateObjects: (boardId) => statement.boardObjects.iterate(boardId), createFilledBoard, requireSameOrigin, earlierBoard, recordBoard: (...receipt) => statement.recordBoardImport.run(...receipt),
      readTimelineMilestones: timelineMilestones.capture, restoreTimelineMilestones: timelineMilestones.restoreSnapshot,
      readTableFields: tableFields.active, writeVersionNoteText, boardRichText, readTags, hiddenSteps: presentationOutline.everHidden,
      readPresentation(boardId, snapshot) {
        const ordered = presentationSequences.captureFrameOrder(boardId);
        if (!ordered.length) return null;
        const roots = new Set(frameRootFrames(JSON.parse(snapshot)).map(frame => frame.id));
        const frameIds = ordered.filter(id => roots.has(id));
        return frameIds.length ? { frameIds, background: boardAppearance.read(boardId) } : null;
      },
      now: versionOptions.now, limits: versionOptions.limits,
    }),
    userByEmail: (email) => statement.userByEmail.get(email),
    /** Pour prévenir sa page : n’accorde rien. */
    boardOwner: boardId => statement.boardOwner.get(boardId)?.owner_id,
    setNotificationPreferences(userId, sessionHash, cardAssignments) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        return notifications.setPreferences(userId, cardAssignments);
      });
    },
    setNotificationChoice(userId, sessionHash, choice) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        return notifications.setChoice(userId, choice);
      });
    },
    createUser(name, email, passwordHash) {
      if (statement.userByEmail.get(email)) throw new RequestError(409, 'email_taken', 'Un compte utilise déjà cette adresse e-mail. Connectez-vous avec ce compte. Si vous n’avez plus son mot de passe, demandez à la personne qui gère Canevif.');
      const id = randomUUID();
      try {
        statement.insertUser.run(id, name, email, passwordHash);
      } catch (error) {
        if (statement.userByEmail.get(email)) throw new RequestError(409, 'email_taken', 'Un compte utilise déjà cette adresse e-mail. Connectez-vous avec ce compte. Si vous n’avez plus son mot de passe, demandez à la personne qui gère Canevif.');
        throw error;
      }
      return { id, name, email };
    },
    replaceSession(previous, tokenHash, userId, createdAt, expiresAt, authMethod = null, oidcProof = null, passwordHash) {
      if (oidcProof !== null && authMethod !== 'oidc') throw new TypeError('OIDC proof requires an OIDC login');
      transaction(() => {
        if (!accountActive(userId)) throw new RequestError(401, 'unauthorized', 'Connexion indisponible.');
        // Un mot de passe changé pendant sa vérification n’ouvre plus rien.
        if (passwordHash !== undefined && statement.passwordHash.get(userId)?.password_hash !== passwordHash) {
          throw new RequestError(401, 'invalid_credentials', 'Adresse e-mail ou mot de passe incorrect.');
        }
        // Une identité retirée pendant le retour du fournisseur n’ouvre plus rien.
        if (oidcProof?.subject !== undefined && statement.oidcUser.get(oidcProof.issuer, oidcProof.subject)?.id !== userId) {
          throw new RequestError(401, 'unauthorized', 'Connexion indisponible.');
        }
        // Only the explicit verification path can persist signed authentication and binding fields.
        const loginProof = oidcProof && { issuer: oidcProof.issuer, verifiedAt: oidcProof.verifiedAt };
        persistSession(previous, tokenHash, userId, createdAt, expiresAt, authMethod, loginProof);
      });
    },
    completeOidcLogin(previous, tokenHash, createdAt, expiresAt, identity, local) {
      return transaction(() => {
        if (previous && statement.sessionUser.get(previous, Date.now())) return null;
        const { issuer, subject, verifiedAt } = identity;
        // A suspended identity must not look like a new user, even if its claims have changed.
        let user = statement.oidcUser.get(issuer, subject);
        if (user) {
          if (local || !accountActive(user.id)) return null;
        } else {
          const email = identity.emailVerified === true && identity.email ? identity.email : null;
          // Some providers omit email_verified. A reported address can require a password challenge,
          // but never assign an address or confer a permission on its own.
          const existing = identity.email && statement.userByEmail.get(identity.email);
          if (existing) {
            if (scimDirectory.managed(existing.id) || existing.password_hash.startsWith('!')
              || statement.oidcPrincipal.get(issuer, existing.id)) return null;
            if (!local) return { associationRequired: true, accountId: existing.id };
            // Recheck the account and credential under the write lock after scrypt.
            if (existing.id !== local.accountId || existing.password_hash !== local.passwordHash) return null;
            if (!identityLinks.allows(existing.id, local.cleared)) return { associationReserved: true };
            user = existing;
          } else {
            if (local) return null;
            user = { id: randomUUID(), name: identity.name || 'Membre', email: email ?? `${randomUUID()}@oidc.invalid` };
            const disabled = `!${randomBytes(16).toString('hex')}:${randomBytes(64).toString('hex')}`;
            statement.insertUser.run(user.id, user.name, user.email, disabled);
          }
          if (!statement.oidcLink.run(issuer, subject, user.id, now()).changes) {
            throw new RequestError(401, 'unauthorized', 'Connexion indisponible.');
          }
        }
        persistSession(previous, tokenHash, user.id, createdAt, expiresAt, 'oidc', { issuer, verifiedAt });
        return userSummary(user);
      });
    },
    replaceVerifiedOidcSession(previous, tokenHash, userId, createdAt, expiresAt, proof) {
      if (!Number.isSafeInteger(proof.authTime) || proof.authTime < 0
        || !isOrganizationSsoFingerprint(proof.profileFingerprint) || !isOrganizationSsoFingerprint(proof.subjectFingerprint)) {
        throw new TypeError('Verified OIDC session requires a bound authentication proof');
      }
      return transaction(() => {
        requireCurrentSession(userId, previous, createdAt);
        const subject = statement.oidcPrincipal.get(proof.issuer, userId)?.subject;
        if (organizationSsoSubjectFingerprint(proof.issuer, subject) !== proof.subjectFingerprint) return null;
        const user = statement.oidcUser.get(proof.issuer, subject);
        if (user?.id !== userId) return null;
        persistSession(previous, tokenHash, userId, createdAt, expiresAt, 'oidc', proof);
        db.tellPods?.('renewed', null, previous); // L’empreinte d’une session qui n’existe plus.
        return userSummary(user);
      });
    },
    sessions(userId, currentHash, { cursor, limit }) {
      return transaction(() => {
        const time = Date.now();
        const current = requireCurrentSession(userId, currentHash, time);
        let rows;
        if (cursor === null) {
          rows = [current, ...statement.otherSessions.all(userId, currentHash, time, limit)];
        } else if (cursor === current.public_id) {
          rows = statement.otherSessions.all(userId, currentHash, time, limit + 1);
        } else {
          const position = statement.sessionByPublicId.get(userId, cursor, time);
          if (!position) throw new RequestError(409, 'session_cursor_changed', 'Actualisez la liste des sessions.');
          rows = statement.olderSessions.all(userId, currentHash, time, position.expires_at, position.token_hash, limit + 1);
        }
        const sessions = rows.slice(0, limit).map((row) => sessionSummary(row, currentHash));
        return { sessions, nextCursor: rows.length > limit ? sessions.at(-1).id : null };
      }, 'DEFERRED');
    },
    endSessions(userId, currentHash, publicId) {
      return transaction(() => {
        const time = Date.now();
        const current = requireCurrentSession(userId, currentHash, time);
        if (publicId === null) {
          return statement.deleteOtherSessions.all(userId, currentHash, time).map(({ token_hash }) => token_hash);
        }
        if (publicId === current.public_id) {
          throw new RequestError(409, 'current_session', 'Cette action conserve la session en cours.');
        }
        const selected = statement.sessionByPublicId.get(userId, publicId, time);
        if (!selected) throw new RequestError(404, 'session_not_found', 'Session introuvable.');
        statement.deleteSession.run(selected.token_hash);
        return [selected.token_hash];
      });
    },
    oidcUser(issuer, subject) {
      const row = statement.oidcUser.get(issuer, subject);
      return row && accountActive(row.id) ? userSummary(row) : null;
    },
    oidcLinked: (issuer, userId) => Boolean(statement.oidcPrincipal.get(issuer, userId)),
    oidcSubject: (issuer, userId) => statement.oidcPrincipal.get(issuer, userId)?.subject ?? null,
    accountEmail: userId => statement.userById.get(userId)?.email,
    identityLinks,
    /** `cleared` : `true` ou les espaces à SSO obligatoire qui ont autorisé cette association (identity-links-guard.mjs). */
    linkOidcIdentity(issuer, subject, sessionHash, userId, cleared) {
      return transaction(() => {
        const session = statement.sessionUser.get(sessionHash, Date.now());
        if (session?.id !== userId || scimDirectory.managed(userId) || !identityLinks.allows(userId, cleared)) return false;
        statement.oidcLink.run(issuer, subject, userId, now());
        return statement.oidcUser.get(issuer, subject)?.id === userId;
      });
    },
    draftKey(userId) {
      if (!accountActive(userId)) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
      const stored = statement.draftKey.get(userId);
      if (stored) return stored.draft_key;
      return transaction(() => {
        statement.insertDraftKey.run(userId, randomBytes(32).toString('base64url'));
        return statement.draftKey.get(userId).draft_key;
      });
    },
    boardLocalDataKey(boardId, principal, purpose, draftScope) {
      return transaction(() => {
        const userId = principal.accountId;
        const session = requireCurrentSession(userId, principal.sessionHash, Date.now());
        const outbox = purpose === 'outbox';
        const board = outbox ? requireWriteBoard(boardId, userId, draftScope) : requireBoard(boardId, userId);
        const organizationId = board.organization_id;
        const lease = requireOrganizationSso(organizationId, userId, principal);
        if (!outbox) requireReplication(board);
        if (!lease) {
          if (organizationId !== null && statement.boardHasLocalDataKeys.get(boardId, organizationId)) {
            throw new RequestError(403, 'organization_sso_required', 'Vérifiez votre identité d’organisation pour accéder à cette ressource.');
          }
          return { mode: 'account' };
        }

        const scope = outbox ? draftScope : null;
        const context = [boardId, userId, organizationId, purpose, scope];
        const stored = statement.boardLocalDataKey.get(...context)
          ?? statement.insertBoardLocalDataKey.get(...context, randomUUID(), randomBytes(32).toString('base64url'));
        const leaseMs = Math.floor(Math.min(lease.validUntil - (organizationSsoNow ?? Date.now)(), session.expires_at - Date.now()));
        if (!Number.isSafeInteger(leaseMs) || leaseMs < 1) {
          throw new RequestError(403, 'organization_sso_required', 'Vérifiez votre identité d’organisation pour accéder à cette ressource.');
        }
        return { mode: 'sso', userId, boardId, organizationId, purpose,
          ...(outbox && { draftScope }), ...stored, leaseMs };
      });
    },
    /** `time` : la même heure pour plusieurs sessions lues ensemble. */
    sessionInfo(tokenHash, time = Date.now()) {
      const row = tokenHash ? statement.openSession.get(tokenHash, time) : null;
      return row && !row.retired && applicationRules.suspendedAt(row.id) === null ? { user: userSummary(row), expiresAt: row.expires_at } : null;
    },
    /** Celles de ces sessions que `sessionInfo` admettrait encore, d’une seule lecture. */
    openSessions(hashes, time = Date.now()) {
      const suspended = applicationRules.suspendedAccounts();
      return new Set(statement.openSessions.all(JSON.stringify(hashes), time).filter(row => !suspended.has(row.user_id)).map(row => row.token_hash));
    },
    sessionOidcProof(userId, tokenHash, time = Date.now()) {
      if (!tokenHash) return null;
      const proof = statement.sessionOidcProof.get(userId, tokenHash, time);
      if (!proof || !accountActive(userId)) return null;
      const { issuer, verifiedAt, authTime, profileFingerprint, subjectFingerprint } = proof;
      return {
        issuer, verifiedAt, ...(authTime !== null && { authTime }),
        ...(profileFingerprint !== null && { profileFingerprint }), ...(subjectFingerprint !== null && { subjectFingerprint }),
      };
    },
    deleteSession: (tokenHash) => statement.deleteSession.run(tokenHash),
    /** Avance de ce serveur sur l’heure de la base, en millisecondes. */
    clockGap: () => Date.now() - statement.clock.get().time,
    deleteExpiredSessions() {
      const time = Date.now();
      // This synchronous maintenance pass skips contention and leaves the normal write timeout in place.
      db.exec('PRAGMA busy_timeout = 0');
      try {
        if (statement.hasExpiredSessions.get(time)) return statement.deleteExpiredSessions.run(time);
      } catch (error) {
        const primaryCode = error.errcode & 0xff;
        if (error.code !== 'ERR_SQLITE_ERROR' || (primaryCode !== sqliteBusy && primaryCode !== sqliteLocked)) throw error;
      } finally {
        db.exec(`PRAGMA busy_timeout = ${busyTimeoutMilliseconds}`);
      }
    },
    boards: (userId, principal) => transaction(() => boardsOf(userId, principal), 'DEFERRED'),
    archivedBoards: boardArchive.list,
    /** Lecture d’un tableau archivé et encore récupérable, par son seul propriétaire. Rien ne s’y écrit. */
    archivedBoard(boardId, userId, principal) {
      return transaction(() => {
        const board = boardArchive.find(boardId, userId, archiveNow());
        if (!board) throw missingBoard();
        requireOrganizationSso(board.organization_id, userId, principal);
        const objects = statement.boardObjects.all(boardId).map(({ payload }) => stripCardAssignee(JSON.parse(payload)));
        const space = organizations.archivedBoardSpace(boardId, userId);
        return { id: boardId, name: board.name, archivedAt: new Date(board.archived_at).toISOString(), ...(space && { space }),
          background: boardAppearance.read(boardId), boardTags: boardTags.read(boardId), objects,
          textFormats: boardTextFormatsForSnapshot(boardId, objects, { lists: true, links: true, shapeLabels: true, highlights: true }) };
      }, 'DEFERRED');
    },
    boardRetention,
    completeSearchForms: (limit, build) => librarySearch.completeForms(limit, build),
    searchLibrary(userId, query, principal, filter) {
      const shown = results => uncovered(userId, results);
      if (!organizationSsoGate) return librarySearch.search(userId, query, null, shown, filter);
      return transaction(() => librarySearch.search(userId, query, ssoVisibilityFor(userId, principal), shown, filter), 'DEFERRED');
    },
    setFavorite(boardId, userId, favorite, principal) {
      return transaction(() => {
        requireBoardWithSso(boardId, userId, undefined, principal);
        const change = favorite ? statement.insertFavorite : statement.deleteFavorite;
        change.run(boardId, userId);
        return favorite;
      });
    },
    /** Dans un salon, dans un espace sans salon (`organizationId`), ou personnel. Hors d’un salon, seule la personne qui crée y a accès. */
    createBoard: (userId, name, spaceId, principal, organizationId, requestId) => transaction(() => {
      // La réponse d’une première demande a pu se perdre : la même demande rend le tableau déjà créé.
      const digest = requestId && createHash('sha256').update(signature({ creation: name, spaceId: spaceId ?? null, organizationId: organizationId ?? null })).digest('hex');
      const earlier = requestId && earlierBoard(userId, requestId, digest, principal);
      if (earlier) return earlier;
      if (spaceId && organizationId) throw invalid('Choisissez un salon ou un espace de travail.');
      const placement = organizationId ? organizations.boardPlacementWithoutSpace(organizationId, userId, principal) : authorizeBoardPlacement(spaceId, userId, principal);
      const board = createBoardRows(userId, name, { placement });
      if (placement) recordBoardEvent(board.id, 'board.created', userId, { role: 'owner' });
      if (requestId) statement.recordBoardImport.run(userId, requestId, digest, board.id);
      return boardSummary(board);
    }),
    importBoard(userId, name, objects, { shapeLabels, tableTextFormats: cellInput, ...options } = {}, requestId, principal, parts) {
      const textFormats = options.textFormats === undefined ? undefined : normalizeNativeRichTextFormats(options.textFormats, objects, { shapeLabels });
      const importedGrids = options?.gridAreas === undefined ? undefined : normalizeNativeGridAreas(options.gridAreas, objects);
      const tableTextFormats = cellInput === undefined ? [] : normalizeNativeTableTextFormats(cellInput, objects, options.tableFields);
      const digest = requestId && createHash('sha256').update(signature({
        name, objects, ...options, ...(textFormats && { textFormats }), ...(importedGrids && { gridAreas: importedGrids }),
        ...(tableTextFormats.length && { tableTextFormats }),
      })).digest('hex');
      return createFilledBoard({ check() {
        if (textFormats || importedGrids || tableTextFormats.length) requireCurrentSession(userId, principal?.sessionHash, Date.now());
        return requestId ? earlierBoard(userId, requestId, digest, principal) : undefined;
      }, content() {
        const payloads = normalizeMindMapArchive(objects).map(object => JSON.stringify(object));
        const columnLayouts = options?.tableFields && new Map(options.tableFields.map(({ objectId, ...layout }) => [objectId, layout]));
        const richTextFormats = textFormats?.length ? new Map(textFormats.map(({ objectId, format }) => [objectId, format])) : undefined;
        const richCellFormats = tableTextFormats.length ? new Map(tableTextFormats.map(({ objectId, format }) => [objectId, format])) : undefined;
        return [userId, name, payloads, {
          ...options, columnLayouts, richTextFormats, richCellFormats, gridAreas: importedGrids, allowMissingBranches: false,
        }];
      }, after(board) {
        if (options?.timelineMilestones !== undefined) {
          timelineMilestones.restoreSnapshot(board.id, JSON.stringify(options.timelineMilestones));
        }
        if (requestId) statement.recordBoardImport.run(userId, requestId, digest, board.id);
        return board;
      } }, parts);
    },
    importBoardBatch(userId, inputs, { spaceId, requestId }) {
      return writeBoardBatchImport(userId, inputs, { spaceId, requestId, digest: boardBatchImportDigest(inputs, spaceId) });
    },
    importPreparedBoardBatch(userId, sessionHash, { inputs, spaceId, requestId, digest }, principal) {
      const scopedPrincipal = principal?.sessionHash === sessionHash ? principal : undefined;
      return writeBoardBatchImport(userId, inputs, { spaceId, requestId, digest, sessionHash: sessionHash ?? null, principal: scopedPrincipal });
    },
    importStagedBoardBatch,
    abandonBoardBatchImport(userId, sessionHash, requestId) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        return importStaging.abandon(userId, requestId);
      });
    },
    pruneExpiredBoardBatchImports() {
      // D’abord ce qui ne lève jamais : une préparation abîmée n’y retient rien.
      return hiddenBoards.prune() || importStaging.hasExpired() && transaction(() => importStaging.prune());
    },
    access,
    canFacilitate: facilitates,
    members,
    previewStickyUnlockAll(boardId, userId, draftScope, principal, breakoutActive) {
      return transaction(() => {
        requireStickyLockBoard(boardId, userId, draftScope, principal, breakoutActive);
        return stickyUnlockAll.preview(boardId, userId, draftScope);
      }, 'DEFERRED');
    },
    applyStickyUnlockAll(boardId, userId, input, principal, breakoutActive) {
      return transaction(() => {
        const { requestId, draftScope, action } = input;
        const board = requireStickyLockBoard(boardId, userId, draftScope, principal, breakoutActive);
        const prepared = stickyUnlockAll.prepare(boardId, userId, input, board.revision);
        const { receipt, targets } = prepared;
        if (!targets) return { receipt };
        const time = revisionTime();
        const commits = targets.map(({ id }, index) => {
          facilitatorLocks.requireMutable(boardId, id);
          const revision = receipt.firstRevision + index;
          const op = { id: index === 0 ? requestId : randomUUID(), kind: 'update', objectId: id, patch: { locked: action === 'undo' } };
          const entry = operationEntry(boardId, userId, op, draftScope);
          if (entry.previous) throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          writeOperation(boardId, userId, op, entry.payload, revision, time);
          return { op, revision, userId };
        });
        stickyUnlockAll.record(boardId, userId, input, prepared);
        statement.updateRevision.run(receipt.lastRevision, time, boardId);
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        requireOrganizationSso(board.organization_id, userId, principal);
        return { receipt, commits };
      });
    },
    changeStickyLocks(boardId, userId, input, principal, contextBlocked) {
      const result = transaction(() => {
        const { requestId, draftScope, items } = input;
        const board = requireStickyLockBoard(boardId, userId, draftScope, principal, contextBlocked);
        const digest = createHash('sha256').update(signature(input)).digest('hex');
        const previous = statement.operationById.get(boardId, userId, requestId, draftScope, requestId);
        const changes = items.filter(({ locked, expectedLocked }) => locked !== expectedLocked);
        const firstRevision = previous?.revision ?? board.revision + 1;
        const receipt = { requestId, firstRevision, lastRevision: firstRevision + changes.length - 1 };
        if (previous) {
          if (input.selection && previous.code) throw previousRejection(previous.code);
          if (previous.code || JSON.parse(previous.payload).stickyLockBatchDigest !== digest) {
            throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          }
          return { receipt };
        }
        try {
          requireLockSelection(board, input);
        } catch (error) {
          // No scene writes yet. A retry of a rejected selection must not apply after a later ungroup.
          if (!input.selection || !(error instanceof RequestError) || error.status !== 409) throw error;
          statement.rememberRejection.run(draftScope, 'op', requestId, error.code);
          return { rejection: error.code === 'object_locked'
            ? new RequestError(409, error.code, 'Le propriétaire doit lever le verrou d’animation dans les propriétés de l’objet.')
            : error };
        }
        const time = revisionTime();
        const commits = changes.map(({ locked, objectId }, index) => {
          const revision = firstRevision + index;
          const op = { id: index === 0 ? requestId : randomUUID(), kind: 'update', objectId, patch: { locked } };
          const payload = index === 0 ? operationSignature({ ...op, stickyLockBatchDigest: digest }) : operationSignature(op);
          const entry = operationEntry(boardId, userId, op, draftScope, payload);
          if (entry.previous) throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          writeOperation(boardId, userId, op, entry.payload, revision, time);
          return { op, revision, userId };
        });
        statement.updateRevision.run(receipt.lastRevision, time, boardId);
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        requireOrganizationSso(board.organization_id, userId, principal);
        return { receipt, commits };
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    facilitatorLockBatch(boardId, userId, input, principal, contextBlocked, v3 = false) {
      return transaction(() => {
        if (v3) requireFacilitatorV3Placement();
        const { requestId, draftScope, mode } = input;
        const board = requireStickyLockBoard(boardId, userId, draftScope, principal, contextBlocked);
        requireFacilitator(board, userId);
        const { preview, receipt, changes, proof } = prepareFacilitatorLockBatch(board, userId, input, v3);
        if (preview) return { preview };
        if (!changes) return { receipt };
        const time = revisionTime();
        const locked = mode === 'facilitator';
        const commits = changes.map((state, index) => {
          const { objectId } = state;
          const revision = receipt.firstRevision + index;
          const op = { id: index === 0 ? requestId : randomUUID(), kind: 'update', objectId, patch: { locked } };
          const payload = operationSignature(index === 0 ? { ...op, facilitatorLockBatch: proof } : op);
          const entry = operationEntry(boardId, userId, op, draftScope, payload);
          if (entry.previous) throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          if (!locked) facilitatorLocks.release(boardId, objectId, state);
          writeOperation(boardId, userId, op, entry.payload, revision, time);
          if (locked) facilitatorLocks.place(boardId, objectId, state.generation, v3 ? facilitatorLockV3 : undefined);
          return { op, revision, userId };
        });
        statement.updateRevision.run(receipt.lastRevision, time, boardId);
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        requireOrganizationSso(board.organization_id, userId, principal);
        return { receipt, commits };
      }, input.requestId ? 'IMMEDIATE' : 'DEFERRED');
    },
    facilitatorLockV3ReleaseSupported() {
      return facilitatorV3Installed;
    },
    facilitatorLockV3PlacementSupported() {
      return facilitatorV3Installed;
    },
    facilitatorV3ReleaseList(boardId, userId, principal, draftScope, after, contextBlocked) {
      return transaction(() => {
        requireFacilitatorV3Release();
        const board = requireStickyLockBoard(boardId, userId, draftScope, principal, contextBlocked);
        requireFacilitator(board, userId);
        return { version: 1, ...facilitatorLocks.listV3(boardId, after, boardCanvasBounds.read(boardId).bounds) };
      }, 'DEFERRED');
    },
    facilitatorLock(boardId, userId, objectId, principal, change, editorDraftScopes, { releaseOnlyV3 = false, placementV3 = false, contextBlocked = false } = {}) {
      return transaction(() => {
        if (releaseOnlyV3) requireFacilitatorV3Release();
        if (placementV3) requireFacilitatorV3Placement();
        const v3 = releaseOnlyV3 || placementV3;
        requireFacilitatorLockPrincipal(userId, principal);
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, canEdit, principal);
        const facilitates = facilitation.canFacilitate(board, userId);
        if (change || board.role === 'owner') requireFacilitator(board, userId);
        if ((!facilitates || v3 && !change) && (!board.draft_scope || !Array.isArray(editorDraftScopes)
            || editorDraftScopes.length !== 1 || editorDraftScopes[0] !== board.draft_scope)) {
          throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
        }
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'facilitator_lock_private_workshop', 'Terminez l’atelier privé avant de gérer ce verrou.');
        }
        if (v3 && contextBlocked) throw new RequestError(409, 'facilitator_lock_workshop', 'Terminez la présentation ou les sous-groupes avant de gérer ce verrou.');
        const read = () => {
          const row = statement.objectById.get(boardId, objectId);
          if (row && !row.deleted && (v3 || !isFacilitatorLockTarget(JSON.parse(row.payload))) && boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) throw syncedCopyReadOnly();
          return facilitatorLocks.state(boardId, objectId, row, v3 ? facilitatorLockV3 : undefined);
        };
        if (!change) {
          const state = read();
          return facilitates ? state : { ordinaryUnlockAllowed: state.mode === 'ordinary' };
        }
        const { operationId, draftScope, expectedGeneration, expectedToken, mode } = change;
        if (releaseOnlyV3 && mode !== 'open') throw forbidden();
        if (!board.draft_scope || draftScope !== board.draft_scope) {
          throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
        }
        const requestHash = createHash('sha256').update(JSON.stringify([objectId, draftScope, expectedGeneration, expectedToken, mode,
          ...(releaseOnlyV3 ? ['v3-release'] : placementV3 ? ['v3-placement'] : [])])).digest('hex');
        const previous = statement.operationById.get(boardId, userId, operationId, draftScope, operationId);
        if (previous) {
          if (previous.code || JSON.parse(previous.payload).facilitatorLockRequestHash !== requestHash) {
            throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          }
          return { revision: previous.revision };
        }
        const state = read();
        facilitatorLocks.requireTransition(state, change);
        const locked = mode === 'facilitator';
        if (placementV3 && locked && !isSelectionLockTarget(JSON.parse(statement.objectById.get(boardId, objectId).payload), boardCanvasBounds.read(boardId).bounds)) {
          throw new RequestError(409, 'facilitator_lock_v3_target_unavailable', 'Choisissez une forme autonome visible dans les limites du canevas.');
        }
        if (!locked) facilitatorLocks.release(boardId, objectId, state);
        const op = operationInput({ id: operationId, kind: 'update', objectId, patch: { locked } });
        const revision = board.revision + 1;
        const time = revisionTime();
        writeOperation(boardId, userId, op, operationSignature({ ...op, facilitatorLockRequestHash: requestHash }), revision, time);
        if (locked) facilitatorLocks.place(boardId, objectId, state.generation, v3 ? facilitatorLockV3 : undefined);
        statement.updateRevision.run(revision, time, boardId);
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        requireOrganizationSso(board.organization_id, userId, principal);
        return { revision, commit: { op, revision, userId } };
      }, change ? 'IMMEDIATE' : 'DEFERRED');
    },
    tableSharedView(boardId, userId, objectId, generation, principal, change) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, change ? role => role === 'owner' : undefined, principal);
        requireReplication(board);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'shared_table_view_private_workshop', 'Terminez l’atelier privé avant d’utiliser une vue partagée.');
        }
        const row = statement.objectById.get(boardId, objectId);
        const object = row && !row.deleted ? JSON.parse(row.payload) : null;
        if (object?.type !== 'table' || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)) {
          throw new RequestError(404, 'table_not_found', 'Grille d’origine introuvable.');
        }
        if (row.created_revision !== generation) {
          throw new RequestError(409, 'shared_table_view_generation', 'La grille a été remplacée. Rouvrez-la.');
        }
        if (change) {
          if (change.draftScope !== board.draft_scope) {
            throw new RequestError(403, 'write_scope_changed', 'Les droits d’édition ont changé. Rouvrez le tableau.');
          }
          if (object.locked) throw new RequestError(409, 'shared_table_view_locked', 'Déverrouillez la grille avant de modifier sa vue partagée.');
        }
        const { fields } = tableFields.read(boardId, objectId, generation, object.text);
        return tableSharedViews.state(board, objectId, generation, fields, change);
      }, change ? 'IMMEDIATE' : 'DEFERRED');
    },
    readTableFields(boardId, userId, objectId, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId);
        requireOrganizationSso(board.organization_id, userId, principal);
        const row = statement.objectById.get(boardId, objectId);
        const object = row && !row.deleted ? JSON.parse(row.payload) : null;
        if (object?.type !== 'table') throw new RequestError(404, 'table_not_found', 'Grille introuvable.');
        return tableFields.read(boardId, objectId, row.created_revision, object.text);
      }, 'DEFERRED');
    },
    publishedDocumentExport(boardId, userId, objectId, principal, validator) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        requireReplication(board);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'document_export_private_workshop', 'Terminez le tour privé avant d’exporter le document.');
        }
        const row = statement.objectById.get(boardId, objectId);
        if (!row || row.deleted) throw missingObject();
        const object = JSON.parse(row.payload);
        if (object.type !== 'document' || !decodeBoardDocument(object.text)) throw missingObject();
        if (exportCurtains(boardId, userId)?.hidden.has(objectId)) {
          throw new RequestError(409, 'presentation_outline_step_hidden', 'Ce document est sous une étape masquée. Une personne qui anime le tableau doit d’abord la révéler.');
        }

        const digest = createHash('sha256').update(JSON.stringify([
          'published-document-export/1', boardId, board.draft_scope, objectId, row.created_revision,
          userId, principal.sessionHash, object.text,
        ])).digest('hex');
        const etag = '"document-' + digest + '"';
        if (validator) {
          if (validator !== etag) {
            throw new RequestError(412, 'document_export_changed', 'Le document publié a changé. Relancez son export.');
          }
          return { revision: board.revision };
        }
        return { text: object.text, etag };
      }, 'DEFERRED');
    },
    nativeArchiveScene(boardId, userId, principal, version = 1, { links = false, shapeLabels = false, cellFormats = false, highlights = false } = {}) {
      return transaction(() => {
        if (version >= 2) requireCurrentSession(userId, principal?.sessionHash, Date.now());
        const board = requireBoard(boardId, userId);
        requireOrganizationSso(board.organization_id, userId, principal);
        requireReplication(board);
        return readNativeArchiveScene(board, userId, version, { links, shapeLabels, cellFormats, highlights });
      }, 'DEFERRED');
    },
    /** Étapes masquées que cette personne ne peut pas emporter dans ces sauvegardes. */
    omittedSteps: (boardIds, userId) => boardIds.reduce((sum, id) => sum + (archivedCovers(id, userId).omittedSteps ?? 0), 0),
    /** Relu juste avant l’envoi quand un poste a préparé le fichier. */
    requireNativeArchiveBatch: (boardIds, principal, hasActiveBreakout) => { transaction(() => nativeArchiveBatchBoards(boardIds, principal, hasActiveBreakout), 'DEFERRED'); },
    nativeArchiveBatch(boardIds, principal, hasActiveBreakout, mode) {
      // Hold the writer reservation across the snapshot, packing and final checks.
      // No request handler can publish a membership or classification change in this synchronous section.
      // Un poste lit sur un instantané, sans retenir personne : l’appelant relit alors les droits avant d’envoyer.
      return transaction(() => {
        const authorized = () => nativeArchiveBatchBoards(boardIds, principal, hasActiveBreakout);
        const boards = authorized();
        let total = 0;
        for (const { id } of boards) {
          const { bytes, objects } = nativeArchiveBatchSourceSize.get({ id });
          total += bytes;
          if (objects > 10_000 || bytes > nativeArchiveFileBytes || total > nativeArchiveBatchBytes) {
            throw nativeArchiveBatchTooLarge();
          }
        }
        const zip = packNativeArchiveBatch((function* () {
          for (const board of boards) yield readNativeArchiveFile(board, principal.accountId);
        })());
        authorized();
        return zip;
      }, mode);
    },
    /** Un tableau sans espace n’a pas de journal, et un seul téléchargement s’inscrit par jour : le plus souvent rien n’est à écrire, et rien n’attend. Vrai si une ligne est écrite. */
    recordExport(boardIds, userId) {
      const each = act => {
        const placed = boardIds.flatMap(boardId => {
          const scope = organizations.boardScope(boardId);
          return scope ? [{ boardId, spaceId: scope.space_id, organizationId: scope.organization_id }] : [];
        });
        return [...Map.groupBy(placed, board => board.organizationId)].map(([organizationId, boards]) => act(organizationId, userId, boards)).some(Boolean);
      };
      if (!transaction(() => each(organizationAudit.exportsToRecord), 'DEFERRED')) return false;
      return transaction(() => each(organizationAudit.recordExports));
    },
    organizationSsoActive: Boolean(organizationSsoGate),
    closedOrganizations,
    snapshot(boardId, userId, options, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId);
        const lease = requireOrganizationSso(board.organization_id, userId, principal);
        const snapshot = readSnapshot(boardId, userId, board, options);
        // `proof` : la page qui ouvre un tableau protégé doit savoir jusqu’à quand elle peut le montrer.
        return options?.proof && lease ? { ...snapshot, organizationProofRemainingMs: Math.max(1, Math.floor(lease.validUntil - (organizationSsoNow ?? Date.now)())) } : snapshot;
      }, 'DEFERRED');
    },
    liveAdmission(boardId, principal) {
      return transaction(() => {
        const userId = principal.accountId;
        const board = requireBoard(boardId, userId);
        const ssoLease = requireOrganizationSso(board.organization_id, userId, principal);
        return { ssoLease, snapshot: readSnapshot(boardId, userId, board, { includeWorkshopTimer: true }) };
      }, 'DEFERRED');
    },
    boardRevision: boardId => statement.boardRevision.get(boardId)?.revision,
    liveAccess(boardId, principal) {
      return transaction(() => {
        const userId = principal.accountId;
        const board = access(boardId, userId);
        return board ? { board, ssoLease: requireOrganizationSso(board.organization_id, userId, principal) } : null;
      }, 'DEFERRED');
    },
    mayReceiveBoardHint(boardId, principal) {
      if (!organizationSsoGate) return true;
      if (!boardId || !principal) return false;
      return transaction(() => {
        const scope = statement.notificationBoardScope.get(boardId);
        return Boolean(scope && organizationSsoGate.check(scope.organization_id, principal).allowed);
      }, 'DEFERRED');
    },
    syncedCopies: {
      table(boardId, userId, objectId, principal, includePresentation = false) {
        return transaction(() => {
          if (includePresentation) requireCurrentSession(userId, principal.sessionHash, Date.now());
          const board = requireBoard(boardId, userId);
          const requireSso = syncedCopySso(userId, principal);
          const ssoLease = requireSso(board);
          const origin = syncedTable(board, userId, objectId, requireSso);
          const { table } = origin;
          if (includePresentation && table.adjustable && table.columnFields.fields) {
            table.savedPresentation = syncedTablePresentation(board, objectId, origin);
          }
          return { table, ssoLease };
        }, 'DEFERRED');
      },
      setTablePresentation(boardId, userId, sessionHash, objectId, change, principal) {
        return transaction(() => {
          requireCurrentSession(userId, sessionHash, Date.now());
          const board = requireWriteBoard(boardId, userId, change.draftScope);
          if (board.role !== 'owner') throw forbidden();
          const requireSso = syncedCopySso(userId, principal);
          const ssoLease = requireSso(board);
          const origin = syncedTable(board, userId, objectId, requireSso);
          if (!origin.table.adjustable) throw forbidden();
          if (!origin.table.columnFields.fields) throw tableFieldsChanged();
          return { savedPresentation: syncedTablePresentation(board, objectId, origin, change), ssoLease };
        });
      },
      editTable(boardId, userId, sessionHash, objectId, { id, draftScope, expectedText, expectedTableFields, text }, principal) {
        return transaction(() => {
          const time = revisionTime();
          requireCurrentSession(userId, sessionHash, Date.now());
          const board = requireWriteBoard(boardId, userId, draftScope);
          const requireSso = syncedCopySso(userId, principal);
          const ssoLease = requireSso(board);
          const { table, source, sourceObjectId, generation, copyGeneration, locked } = syncedTable(board, userId, objectId, requireSso);
          requireReplication(board);
          if (!canEdit(source.role) || !source.draft_scope) throw forbidden();
          if (locked) throw new RequestError(409, 'object_locked', 'La grille ou sa copie est verrouillée.');
          const digest = createHash('sha256').update(JSON.stringify([
            boardId, objectId, copyGeneration, draftScope, source.id, sourceObjectId, generation, source.draft_scope,
            expectedText, expectedTableFields, text,
          ])).digest('hex');
          const conflict = () => new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          const receipt = boardSyncedCopies.tableEditReceipt(userId, id);
          if (receipt) {
            if (receipt.digest !== digest) throw conflict();
            return { table, revision: receipt.revision, ssoLease };
          }
          // La manche est celle du tableau qui montre la copie : l’origine, elle, contrôle la sienne à l’écriture.
          if (!writingVisibility.open(boardId)) throw textPrivateWorkshop();

          if (table.text !== expectedText) throw textChanged();
          if (!sameTableFieldState(table.columnFields, expectedTableFields)) throw tableFieldsChanged();
          validateSyncedTableEditText(expectedText, text);
          // La copie n’envoie que le contenu : les mots mis en forme de l’original suivent leur texte.
          const original = JSON.parse(statement.objectById.get(source.id, sourceObjectId).payload);
          const { points } = keepTableExtras({ kind: 'update', objectId: sourceObjectId, patch: { text } }, () => original).patch;
          const op = operationInput({
            id, kind: 'update', objectId: sourceObjectId, expectedText, expectedTableFields,
            patch: { text, ...(points && { points }), tableFields: table.columnFields.fields,
              ...(table.columnFields.rowLayout && { tableRowLayout: table.columnFields.rowLayout }) },
          });
          const { payload, previous } = operationEntry(source.id, userId, op, source.draft_scope);
          if (previous) throw conflict();
          const revision = source.revision + 1;
          const changes = writeOperation(source.id, userId, op, payload, revision, time);
          statement.updateRevision.run(revision, time, source.id);
          boardSyncedCopies.recordTableEdit(userId, id, boardId, objectId, digest, revision);
          return {
            table: { ...table, text, columnFields: changes.tableFields }, revision, sourceBoardId: source.id, ssoLease,
            commit: { op: { id, kind: 'update', objectId: sourceObjectId, patch: { text, ...(points && { points }) } }, revision, userId, tableFields: changes.tableFields },
          };
        });
      },
      /** Les tableaux d’où viennent les copies de celui-ci, parmi ceux que cette personne lit. */
      readableSources(boardId, userId, principal) {
        return [...stillReadable(boardSyncedCopies.sources(boardId), userId, principal)];
      },
      /** Le tableau d’origine d’une copie liée : son pod reçoit ce qui l’écrit. Ne dit rien des droits, que `editTable` contrôle. */
      sourceOf: (boardId, copyId) => boardSyncedCopies.sourceOf(boardId, copyId),
      relatedBoards(changedBoardId, activeBoards) {
        return boardSyncedCopies.relatedBoards(changedBoardId, activeBoards);
      },
      navigation(boardId, userId, objectId, cursor, principal) {
        return transaction(() => {
          const board = requireBoard(boardId, userId);
          const requireSso = syncedCopySso(userId, principal);
          const ssoLease = requireSso(board);
          const { source, scope, sourceObjectId, generation } = readableSyncedOriginal(board, userId, objectId, requireSso);
          const items = boardSyncedCopies.navigation({ ...cursor, ...scope, userId,
            sourceBoardId: source.id, sourceObjectId, generation });
          return { original: { boardId: source.id, boardName: source.name, objectId: sourceObjectId }, ...items, ...(ssoLease && { ssoLease }) };
        }, 'DEFERRED');
      },
      /** `wanted` : ne prépare le contenu que si cette copie est ici et que l’empreinte est celle-là. */
      read(boardId, userId, validator, compact, frameVersion, principal, includeTextFormats = false, includeHighlights = false, wanted = undefined) {
        return transaction(() => {
          const board = requireBoard(boardId, userId);
          const requireSso = syncedCopySso(userId, principal);
          const ssoLease = requireSso(board);
          const rows = boardSyncedCopies.rows(boardId, userId);
          if (wanted && !rows.some(({ id, sourceAvailable }) => id === wanted.copyId && sourceAvailable)) return { unknown: true };
          const sourceBoards = new Set(rows.filter(row => row.sourceAvailable).map(row => row.sourceBoardId));
          const origins = new Map();
          if (sourceBoards.size) {
            for (const source of statement.linkedCopySourcesByUser.all(JSON.stringify([...sourceBoards]), userId)) {
              const scope = syncedCopyScope(source, board);
              if (scope) {
                requireSso(source);
                origins.set(source.id, { ...scope, revision: source.revision, role: source.role });
              }
            }
          }
          if (board.organization_id && origins.size) {
            const classify = new Set();
            for (const [id, origin] of origins) if (origin.role !== 'owner') classify.add(id);
            if (classify.size) {
              const classified = new Map(boardClassification.labelsForActiveBoards(board.organization_id, classify)
                .map(({ boardId, label }) => [boardId, label]));
              for (const id of classify) {
                if (!classified.has(id) || classified.get(id)?.restrictReplication === true) origins.delete(id);
              }
            }
          }
          const lineLooks = frameVersion === '11' ? lineLookFields : frameVersion === '10' ? ['handRoute'] : [];
          const handRoutes = lineLooks.length > 0;
          const includeCellLinks = (handRoutes || frameVersion === '9') && includeTextFormats;
          const includeScalarSketches = handRoutes || frameVersion === '8' || frameVersion === '9';
          // Une étape masquée dans le tableau d’origine l’est aussi dans ses copies liées. Sans étape masquée, rien d’autre n’est lu.
          const curtains = new Map([...origins.keys()].map(id => [id, presentationOutline.curtain(id)]));
          const visible = rows.map(row => {
            const { id, sourceBoardId } = row;
            if (!row.sourceAvailable) return { id, origin: null };
            const origin = origins.get(sourceBoardId);
            if (!origin || origin.organizationId !== row.organizationId || origin.personalOwnerId !== row.personalOwnerId) return { id, origin: null };
            const curtain = curtains.get(sourceBoardId);
            if (curtain?.(row.sourceObjectId)) return { id, origin: null };
            const { revision, ...accessScope } = origin;
            // Formats and direct sketches can change without altering the historical scalar projection.
            const version = includeTextFormats || includeScalarSketches || row.sourceVersion === null
              ? ['board', revision] : ['scalar', row.sourceVersion];
            return { id, origin: accessScope, version, sourceBoardId, sourceObjectId: row.sourceObjectId, generation: row.sourceGeneration,
              ...(includeCellLinks && { targetGeneration: row.targetGeneration }),
              ...(curtain && { covers: presentationOutline.covers(sourceBoardId) }) };
          });
          const includeScalarTableFormats = (includeScalarSketches || frameVersion === '7') && includeTextFormats;
          const includeTableFormats = includeScalarTableFormats || frameVersion === '6' && includeTextFormats;
          const includeSketches = includeScalarSketches || ['5', '6', '7'].includes(frameVersion);
          const framePatterns = includeSketches || frameVersion === '4';
          const rankIds = framePatterns || frameVersion === '3';
          const drawings = rankIds || frameVersion === '2';
          const variant = handRoutes ? `linked-copy-projection/frames-v${frameVersion}` : frameVersion === '9' ? 'linked-copy-projection/frames-v9' : includeScalarSketches ? 'linked-copy-projection/frames-v8'
            : frameVersion === '7' ? 'linked-copy-projection/frames-v7'
            : frameVersion === '6' ? 'linked-copy-projection/frames-v6'
            : includeSketches ? 'linked-copy-projection/frames-v5'
            : framePatterns ? 'linked-copy-projection/frames-v4' : rankIds ? 'linked-copy-projection/frames-v3' : drawings ? 'linked-copy-projection/frames-v2'
            : frameVersion ? 'linked-copy-projection/frames' : compact ? 'linked-copy-projection/compact' : 'linked-copy-projection/v1';
          const basis = [includeTextFormats ? `${variant}/text-formats-v${includeHighlights ? 2 : 1}` : variant,
            userId, boardId, board.role, board.draft_scope, board.organization_id, visible];
          // A v9 link opened as a navigation can reach a different server sharing the session database.
          // Bind its witness to the current session on all replicas; historical cache validators stay unchanged.
          const validatorKey = includeCellLinks && principal?.sessionHash || syncedCopyValidatorKey;
          const digest = createHmac('sha256', validatorKey).update(JSON.stringify(basis)).digest('hex');
          const etag = `"linked-${digest}"`;
          if (validator === etag || wanted && wanted.witness !== etag) return { etag, ...(ssoLease && { ssoLease }) };
          const originsWithContent = new Map();
          const materials = [];
          const formats = includeTextFormats ? [] : null;
          const sketches = includeSketches ? [] : null;
          const scalarSketches = includeScalarSketches ? [] : null;
          const linked = new Map();
          let projectedFrames = 0;
          let frameBytes = 0;
          function projectFrame(boardId, original) {
            const available = Math.min(syncedFrameLimits.perFrameBytes, syncedFrameLimits.totalBytes - frameBytes);
            if (++projectedFrames > syncedFrameLimits.origins || available < 2) {
              return { preview: { width: original.w, height: original.h } };
            }
            const descendants = frameHierarchy.publishedDescendants(boardId, original);
            if (!linked.has(boardId)) linked.set(boardId, boardSyncedCopies.links(boardId));
            const payloadOf = boardSyncedCopies.sourcePayloads(boardId, descendants);
            const frame = syncedFramePreview(original, descendants, available, child => {
              if (linked.get(boardId).get(child.id) === child.generation || curtains.get(boardId)?.(child.id)) return null;
              return payloadOf(child);
            }, drawings, rankIds, includeTextFormats || includeSketches, framePatterns, includeSketches, lineLooks);
            frameBytes += frame.bytes;
            return frame;
          }
          const copies = visible.map(({ id, origin, sourceBoardId, sourceObjectId, generation }) => {
            if (!origin) return { id };
            const key = JSON.stringify([sourceBoardId, sourceObjectId, generation]);
            if (!originsWithContent.has(key)) {
              const raw = boardSyncedCopies.sourcePayload(sourceBoardId, sourceObjectId, generation);
              const original = raw ? JSON.parse(raw) : null;
              const content = syncedCopyContent(original, false, framePatterns, includeScalarSketches);
              const frame = content?.type === 'frame' && frameVersion ? projectFrame(sourceBoardId, original) : null;
              const projected = content?.type === 'frame'
                ? (frame ? { ...content, framePreview: frame.preview } : null) : content;
              const body = projected ? { content: projected, source: { boardId: sourceBoardId, objectId: sourceObjectId } } : null;
              originsWithContent.set(key, content ? { body, index: materials.length } : null);
              if (body && compact) materials.push(body);
              if (formats && body && (frame?.nodes || isEditableRichTextLabelType(content.type, true)
                || includeScalarTableFormats && content.type === 'table')) {
                formats.push({ body, boardId: sourceBoardId, objectId: sourceObjectId, generation, frame });
              }
              if (sketches && frame?.sketchIndices?.length) sketches.push({ boardId: sourceBoardId, frame });
              if (scalarSketches && body && content.type === 'sticky' && Object.hasOwn(original, 'stickySketch')) {
                scalarSketches.push({ body, boardId: sourceBoardId, objectId: sourceObjectId, generation });
              }
            }
            const material = originsWithContent.get(key);
            if (!material?.body) return { id };
            return compact ? { id, material: material.index } : { id, ...material.body };
          });
          const valid = [...originsWithContent.values()].every(Boolean);
          const asked = new Map();
          for (const { boardId: id, objectId, frame } of formats ?? []) {
            if (!asked.has(id)) asked.set(id, []);
            asked.get(id).push(...frame ? frame.nodes?.map(node => node.id) ?? [] : [objectId]);
          }
          const formatOf = new Map([...asked].map(([id, ids]) => [id, boardRichText.several(id, ids)]));
          const textFormatBudget = formats && attachSyncedCopyTextFormats(formats, frameBytes, (id, objectId, generation, content) =>
            isEditableRichTextLabelType(content.type, true)
              ? projectBoardTextFormat(content, formatOf.get(id)(objectId, generation), { shapeLabels: true, lists: true, links: false, highlights: includeHighlights })
              : null);
          const availableForSketches = textFormatBudget?.room ?? syncedFrameLimits.totalBytes - frameBytes;
          const room = sketches?.length ? attachSyncedFrameSketches(sketches, availableForSketches, boardSyncedCopies.sourcePayload)
            : availableForSketches;
          const readTableCells = (id, objectId, generation, text) => {
            const format = projectTableRichCellFormat(boardRichCells.read(id, objectId, generation), { cellLists: true, cellLinks: includeCellLinks });
            if (!format) return null;
            const { fields, rowLayout } = tableFields.read(id, objectId, generation, text);
            return format.cells.flatMap(({ rowId, columnId, format: label }) => {
              const position = tableRichCellPosition(fields, rowLayout, rowId, columnId);
              return position ? [{ ...position, format: { version: format.version, label } }] : [];
            });
          };
          const frameTableBudget = includeTableFormats
            ? attachSyncedFrameTableFormats(formats.filter(source => source.frame?.nodes), room, readTableCells) : undefined;
          const scalarTableBudget = includeScalarTableFormats
            ? attachSyncedScalarTableFormats(formats, frameTableBudget.room, readTableCells) : undefined;
          if (scalarSketches?.length) {
            attachSyncedScalarSketches(scalarSketches, scalarTableBudget?.room ?? frameTableBudget?.room ?? room, boardSyncedCopies.sourcePayload);
          }
          const textFormatsOmitted = textFormatBudget?.omitted || frameTableBudget?.omitted || scalarTableBudget?.omitted;
          return { etag: valid ? etag : undefined, copies, ...(compact && { materials }), ...(textFormatsOmitted && { textFormatsOmitted }),
            sources: [...new Set(visible.flatMap(({ sourceBoardId }) => sourceBoardId ?? []))], ...(ssoLease && { ssoLease }) };
        }, 'DEFERRED');
      },
      create(boardId, userId, input, principal) {
        const { id, sourceBoardId, sourceObjectId, draftScope, x, y } = input;
        const digest = createHash('sha256').update(signature([sourceBoardId, sourceObjectId, x, y])).digest('hex');
        return transaction(() => {
          const board = requireWriteBoard(boardId, userId, draftScope);
          const requireSso = syncedCopySso(userId, principal);
          requireSso(board);
          const source = requireBoard(sourceBoardId, userId, canEdit);
          const scope = syncedCopyScope(source, board);
          if (!scope) throw unavailableSyncSource(404);
          requireSso(source);
          for (const id of [boardId, sourceBoardId]) organizations.refuseBoardGuest(id, userId);
          if (replicationRestricted(source)) {
            throw new RequestError(403, 'board_replication_restricted', 'La classification réserve la copie au propriétaire du tableau d’origine.');
          }
          const previous = boardSyncedCopies.find(boardId, id);
          if (previous) {
            if (previous.actorId !== userId || previous.digest !== digest) {
              throw new RequestError(409, 'synced_copy_request_changed', 'Cette tentative désigne déjà une autre copie liée.');
            }
            return { copyId: id, revision: previous.revision, commit: null };
          }
          const original = statement.objectById.get(sourceBoardId, sourceObjectId);
          if (!original || original.deleted || boardSyncedCopies.isLinked(sourceBoardId, sourceObjectId, original.created_revision)
            || JSON.parse(original.payload).rotationActive === true || JSON.parse(original.payload).turned === true || !syncedCopyContent(original.payload)) throw unavailableSyncSource();
          if (statement.objectById.get(boardId, id)) throw new RequestError(409, 'synced_copy_request_changed', 'Cet identifiant est déjà utilisé.');
          if (boardSyncedCopies.activeCount(boardId) >= maximumSyncedCopies) {
            throw new RequestError(409, 'synced_copy_limit', 'Ce tableau contient déjà 200 copies liées.');
          }
          const { w, h } = JSON.parse(original.payload);
          const op = operationInput({ id, kind: 'create', object: {
            id, type: 'rect', x, y, w: Math.max(w, 36), h: Math.max(h, 28), text: boardWord('linkedCopy'), fill: '#e6e2f2', stroke: '#7157a6',
          } });
          const { payload, previous: previousOperation } = operationEntry(boardId, userId, op, draftScope);
          if (previousOperation) {
            throw new RequestError(409, 'synced_copy_request_changed', 'Cet identifiant est déjà utilisé.');
          }
          const revision = board.revision + 1;
          const time = revisionTime();
          writeOperation(boardId, userId, op, payload, revision, time, { usedTools: workshopTools.toolsOf(JSON.parse(original.payload)) });
          boardSyncedCopies.add({ boardId, id, revision, sourceBoardId, sourceObjectId, sourceGeneration: original.created_revision,
            actorId: userId, digest, ...scope });
          statement.updateRevision.run(revision, time, boardId);
          recordBoardEvent(boardId, 'board.synced_copy.created', userId);
          return { copyId: id, revision, commit: { op, revision, userId } };
        });
      },
    },
    updateBoardDetails(boardId, userId, patch, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, canEdit);
        if (patch.name !== undefined && board.role !== 'owner') throw forbidden();
        requireOrganizationSso(board.organization_id, userId, principal);
        const current = boardDetails.read(boardId);
        const { name = board.name, description = current.description, status = current.status } = patch;
        const nameChanged = name !== board.name;
        const descriptionChanged = description !== current.description;
        const detailsChanged = descriptionChanged || status !== current.status;
        if (!nameChanged && !detailsChanged) return { board: boardSummary({ ...board, ...current }), changed: false };

        const time = now();
        statement.updateBoardDetails.run(name, time, boardId);
        if (detailsChanged) boardDetails.set(boardId, description, status);
        if (nameChanged || descriptionChanged) librarySearch.setBoard(boardId, name, description);
        if (nameChanged) recordBoardEvent(boardId, 'board.renamed', userId, { createdAt: time });
        if (detailsChanged) recordBoardEvent(boardId, 'board.details_changed', userId, { createdAt: time });
        return { board: boardSummary({ ...board, name, description, status, updated_at: time }), changed: true };
      });
    },
    /** `onSpent(millisecondes)` : ce que la préparation a coûté ; rien si l’aperçu était prêt. */
    boardPreview(boardId, userId, principal, onSpent) {
      return transaction(() => boardPreviews.read(boardId, requireBoardWithSso(boardId, userId, undefined, principal).revision, userId, onSpent), 'DEFERRED');
    },
    boardCover(boardId, userId, principal) {
      return transaction(() => {
        requireBoardWithSso(boardId, userId, undefined, principal);
        return boardCovers.get(boardId);
      }, 'DEFERRED');
    },
    classifications: {
      /** Où sont rangés ces tableaux et leur étiquette, pour les pages déjà ouvertes d’un autre pod (pod-echo.mjs). */
      placesOf(boardIds) {
        return transaction(() => boardIds.map(boardId => {
          const { organization_id: organizationId, space_id: spaceId } = organizations.boardScope(boardId) ?? {};
          return { boardId, organizationId, spaceId, label: organizationId ? boardClassification.label(boardId, organizationId) : null };
        }), 'DEFERRED');
      },
      forOpenBoards(organizationId, boardIds) {
        return transaction(() => boardClassification.labelsForActiveBoards(organizationId, boardIds), 'DEFERRED');
      },
      admin(organizationId, userId, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return boardClassification.admin(organizationId);
        }, 'DEFERRED');
      },
      impact(organizationId, userId, expectedVersion, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return boardClassification.impact(organizationId, expectedVersion, userId);
        }, 'DEFERRED');
      },
      save(organizationId, userId, expectedVersion, catalog, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return boardClassification.save(organizationId, expectedVersion, catalog);
        });
      },
      publish(organizationId, userId, expectedVersion, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          const result = boardClassification.publish(organizationId, expectedVersion, { reader: userId, keepRestrictions: organizations.roleOf(organizationId, userId) !== 'owner' });
          if (result.publishedChanged) {
            discoverySchedule.refresh(organizationId);
            organizationAudit.record(organizationId, { type: 'organization.classification.published', actorId: userId });
            for (const { boardId, previous, label } of result.raised) {
              recordBoardEvent(boardId, 'board.classification.automatic_changed', 'system', {
                classification: { previous: classificationIdentity(previous), label: classificationIdentity(label), reason: null } });
            }
          }
          return result;
        });
      },
      discard(organizationId, userId, expectedVersion, principal) {
        return transaction(() => {
          requireOrganizationAdministratorWithSso(organizationId, userId, principal);
          return boardClassification.discard(organizationId, expectedVersion);
        });
      },
      read(boardId, userId, principal) {
        return transaction(() => {
          const board = requireBoardWithSso(boardId, userId, undefined, principal);
          const classification = boardClassification.read(boardId, board.organization_id);
          const canAnalyzeDiscovery = board.organization_id && canEdit(board.role) && organizations.administers(board.organization_id, userId);
          return { classification, ...(canAnalyzeDiscovery && { canAnalyzeDiscovery: true }) };
        }, 'DEFERRED');
      },
      spaceDefault(spaceId, userId, principal) {
        return transaction(() => {
          const organizationId = organizations.organizationForAdministeredSpace(spaceId, userId, principal);
          return boardClassification.spaceDefault(spaceId, organizationId);
        }, 'DEFERRED');
      },
      setSpaceDefault(spaceId, userId, input, principal) {
        return transaction(() => {
          const organizationId = organizations.organizationForAdministeredSpace(spaceId, userId, principal);
          const { classification, changed, previous, label } = boardClassification.setSpaceDefault(spaceId, organizationId, input);
          if (changed) organizationAudit.record(organizationId, {
            type: 'space.classification.default_changed', actorId: userId, spaceId,
            classification: { previous: classificationIdentity(previous), label: classificationIdentity(label), reason: null },
          });
          return classification;
        });
      },
      assign(boardId, userId, scope, input, principal) {
        return transaction(() => {
          const board = requireWriteBoardWithSso(boardId, userId, scope, principal);
          organizations.refuseBoardGuest(boardId, userId);
          const result = boardClassification.assign(boardId, board.organization_id, input);
          if (board.role !== 'owner' && result.previous?.restrictReplication && !result.label?.restrictReplication) {
            throw new RequestError(403, 'classification_replication_protected', 'Le propriétaire du tableau doit confirmer un niveau qui lève la restriction de réplication.');
          }
          if (board.role !== 'owner' && result.lifted) {
            throw new RequestError(403, 'classification_rules_protected', 'Ce niveau rouvrirait l’IA ou les liens visiteurs : seul le propriétaire du tableau peut le choisir.');
          }
          if (result.changed) {
            const basis = currentAutomaticBasis.get(boardId, board.organization_id);
            if (basis?.enabled === 1) rememberManual.run(boardId, board.organization_id, basisKey(basis));
            const classification = { previous: classificationIdentity(result.previous), label: classificationIdentity(result.label), reason: result.reason };
            recordBoardEvent(boardId, 'board.classification.changed', userId, { classification });
            if (result.lifted) {
              organizationAudit.admitLift(board.organization_id, userId);
              recordBoardEvent(boardId, 'board.restriction.lifted', userId, { classification: { ...classification, lifted: result.lifted } });
            }
          }
          return result;
        });
      },
    },
    changeBoardCover(boardId, userId, scope, expectedTag, bytes, principal) {
      return transaction(() => {
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal);
        if (board.role !== 'owner') throw forbidden();
        if (bytes !== null && privateWorkshop.isActive(boardId)) throw coverPrivateWorkshop();
        const result = bytes === null ? boardCovers.clear(boardId, expectedTag) : boardCovers.set(boardId, expectedTag, bytes);
        if (result.changed) recordBoardEvent(boardId, 'board.details_changed', userId, { createdAt: now() });
        return result;
      });
    },
    boardMoveDestinations(boardId, userId, sessionHash, principal) {
      return transaction(() => {
        const board = ownedBoardForMove(boardId, userId, sessionHash, Date.now(), undefined, principal);
        return organizations.boardMoveDestinations(board, userId, movePrincipal(sessionHash, principal), { confined: confinedBoard(board) });
      }, 'DEFERRED');
    },
    previewBoardMove(boardId, userId, sessionHash, { destinationSpaceId, draftScope }, principal) {
      return transaction(() => {
        const time = Date.now();
        const board = ownedBoardForMove(boardId, userId, sessionHash, time, draftScope, principal);
        const destination = boardMoveTarget(board, userId, sessionHash, destinationSpaceId, principal);
        if (destination.id === board.space_id) throw boardSpaceMoveChanged();
        const binding = boardMoveBinding(board, userId, sessionHash, destination.id);
        const version = spaceMoveReceipts.read(boardId)?.version ?? 0;
        const { plan, basis, classification, syncedCopiesToCut, invitationsToExpire, closesGeneralAccess } = inspectBoardMove(board, destination, binding, version, time);
        return { source: plan.source, destination, access: boardSpaceMoveImpact(plan.rows, roleLevels), classification,
          invitationsToExpire, ...(closesGeneralAccess && { closesGeneralAccess }), destinationActiveBoards: plan.destinationActiveBoards, destinationBoardLimit: plan.destinationBoardLimit,
          canMove: plan.destinationActiveBoards < plan.destinationBoardLimit && !plan.organizationFull,
          ...((!board.organization_id || plan.leaving) && { entersOrganization: true, syncedCopiesToCut }),
          ...(plan.leaving && { leavesOrganization: true, organizationName: organizations.nameOf(plan.organizationId) }), ...spaceMoveReceipts.issue(time, basis) };
      }, 'DEFERRED');
    },
    moveBoard(boardId, userId, sessionHash, { destinationSpaceId, draftScope, previewToken }, principal) {
      return transaction(() => {
        const time = Date.now();
        const board = ownedBoardForMove(boardId, userId, sessionHash, time, draftScope, principal);
        const destination = boardMoveTarget(board, userId, sessionHash, destinationSpaceId, principal);
        const binding = boardMoveBinding(board, userId, sessionHash, destination.id);
        const previous = spaceMoveReceipts.read(boardId);
        if (destination.id === board.space_id) {
          if (!spaceMoveReceipts.matches(previous, time, previewToken, binding)) throw boardSpaceMoveChanged();
          return { board: boardSummary(board), changed: false };
        }
        const { plan, basis } = inspectBoardMove(board, destination, binding, previous?.version ?? 0, time);
        const expires = spaceMoveReceipts.verify(time, previewToken, basis);
        if (plan.leaving) {
          if (statement.recentDepartures.get(board.organization_id, userId, new Date(time - 24 * 60 * 60 * 1000).toISOString()).count >= boardDeparturesPerDay) {
            throw new RequestError(429, 'board_departure_limited', 'Vous avez sorti 20 tableaux de cet espace en une journée. Réessayez demain.');
          }
          // Dit à l’espace quitté avant que le tableau n’en sorte ; il n’y apprend ni l’espace ni le salon d’arrivée.
          recordBoardEvent(boardId, 'board.moved_out', userId, { classification: organizationAudit.lastLift(board.organization_id, boardId), createdAt: new Date(time).toISOString() });
        }
        const changes = organizations.placeBoard(board, destination, plan);
        expireBoardInvites.run(boardId);
        if (plan.leaving) boardSyncedCopies.followOrganization(boardId, plan.organizationId);
        if (!board.organization_id || plan.leaving) {
          revokeBoardReadGrants.run(boardId);
          accessRequests.discardBoard(boardId);
          boardSyncedCopies.adoptByOrganization(boardId, plan.organizationId);
          boardClassification.initialize(boardId, plan.organizationId);
          discoverySchedule.enqueue(boardId, plan.organizationId);
        }
        spaceMoveReceipts.record(boardId, expires, previewToken, binding);
        if (plan.leaving) recordBoardEvent(boardId, 'board.moved_in', userId, { createdAt: new Date(time).toISOString() });
        else recordBoardEvent(boardId, 'board.moved', userId, { previousSpaceId: plan.source?.id, createdAt: new Date(time).toISOString() });
        const moved = requireBoardWithSso(boardId, userId, undefined, principal);
        return { board: boardSummary(moved), changed: true, ...changes };
      });
    },
    changeFacilitator(boardId, actorId, targetId, facilitator, principal) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, actorId, (role) => role === 'owner', principal);
        if (board.owner_id !== actorId) throw forbidden();
        const target = access(boardId, targetId);
        if (!target) throw new RequestError(404, 'board_member_not_found', 'Membre du tableau introuvable.');
        if (facilitator && target.role !== 'editor') {
          throw new RequestError(409, 'facilitator_editor_required', 'Donnez d’abord le droit de modification à cette personne.');
        }
        const changed = target.role === 'editor' && facilitation.designate(boardId, targetId, target.draft_scope, facilitator);
        if (changed) {
          recordBoardEvent(boardId, facilitator ? 'board.facilitator.added' : 'board.facilitator.removed', actorId, { subjectId: targetId });
          notifications.discardNotice(boardId, 'facilitator', targetId);
          if (facilitator) notifications.deliverNotice({ boardId, kind: 'facilitator', authorId: actorId, recipientId: targetId, time: now() });
        }
        return { members: members(boardId, actorId, board.role), changed };
      });
    },
    membership(boardId, userId, principal) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        const refusal = departureRefusal(board, userId);
        return { role: board.role, canLeave: !refusal, ...(refusal && { reason: refusal.message }) };
      }, 'DEFERRED');
    },
    leaveBoard(boardId, userId, principal) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        const refusal = departureRefusal(board, userId);
        if (refusal) throw refusal;
        const { notificationsChanged } = updateMembership(boardId, userId, null, { auditActorId: userId });
        if (access(boardId, userId)) throw new Error('Leaving a board must remove the access');
        return { notificationsChanged };
      });
    },
    transferOwnership(boardId, actorId, targetId, principal) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, actorId, (role) => role === 'owner', principal);
        if (board.owner_id !== actorId) throw forbidden();
        if (actorId === targetId) {
          return { board: boardSummary(board), members: members(boardId, actorId, board.role), changed: false };
        }
        const target = access(boardId, targetId);
        if (!target || !organizations.canJoinBoard(boardId, targetId)) {
          throw new RequestError(404, 'board_member_not_found', 'Membre du tableau introuvable.');
        }
        if (!accountActive(targetId)) throw new RequestError(409, 'account_suspended', 'Ce compte est suspendu : il ne peut pas recevoir ce tableau.');
        // Deux comptes qui se passent un tableau en boucle rempliraient le journal. Un départ, lui, ne se refuse jamais.
        if (statement.recentOwnershipTransfers.get(boardId, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).count >= ownershipTransfersPerDay) {
          throw new RequestError(429, 'ownership_transfer_limited', 'Ce tableau a changé de propriétaire 20 fois en une journée. Réessayez demain.');
        }
        organizations.refuseGuestTransfer(boardId, targetId);
        organizations.requireLooseTransfer(boardId, targetId);
        if (frameStages.hasPreparedBoard(boardId)) {
          throw new RequestError(409, 'frame_stage_transfer_blocked', 'Révélez ou effacez les préparations privées avant de transmettre ce tableau.');
        }

        const time = now();
        statement.demoteOwner.run(boardId, actorId);
        updateMembership(boardId, actorId, 'editor');
        projectMember(boardId, targetId, 'owner');
        for (const kind of ['board-entered', 'invitation-used']) notifications.discardNotice(boardId, kind, actorId);
        notifications.discardNotice(boardId, 'facilitator', targetId);
        facilitation.transfer(boardId, [actorId, targetId], () => {
          statement.updateOwner.run(targetId, time, boardId);
          statement.recordOwnershipTransfer.run(boardId, actorId, targetId, time);
        });
        expireBoardInvites.run(boardId);
        visitorLinks.revokeBoard(boardId);
        activityAudience.revokeBoard(boardId);
        recordBoardEvent(boardId, 'board.ownership.transferred', actorId, {
          subjectId: targetId, previousRole: target.role, role: 'owner', createdAt: time,
        });

        const updated = requireBoard(boardId, actorId);
        return { board: boardSummary(updated), members: members(boardId, actorId, updated.role), changed: true };
      });
    },
    archiveBoard(boardId, userId, principal) {
      return transaction(() => {
        const board = requireBoard(boardId, userId, (role) => role === 'owner');
        if (board.owner_id !== userId) throw forbidden();
        requireOrganizationSso(board.organization_id, userId, principal);
        return archiveBoardRows(boardId, userId, userId);
      });
    },
    /** Assez d’objets pour que leur recherche se refasse d’avance. */
    restoresInParts: (boardId, userId, principal) => transaction(() => {
      archivedBoard(boardId, userId, principal);
      return hiddenBoards.exceeds(boardId, importedObjectChunkSize);
    }, 'DEFERRED'),
    /** Refait la recherche d’un tableau archivé par parts courtes, sous un tableau caché : elle ne rend rien tant qu’il n’a pas paru. */
    prepareArchivedRestore: (boardId, userId, principal, announcedSpaceId) => prepareArchivedSearch(boardId, userId, () => {
      // Tout ce qui refuserait la réouverture la refuse avant ce travail.
      archivedBoard(boardId, userId, principal);
      organizations.prepareRestore(boardId, userId, announcedSpaceId, { checkOnly: true });
    }),
    /** La réouverture n’a pas eu lieu : ce qui la préparait s’efface au prochain ménage. */
    forsakeArchivedRestore: ({ id }) => forsakeHidden(id),
    /** `prepared` : ce que `prepareArchivedRestore` a rendu. */
    restoreArchivedBoard(boardId, userId, principal, announcedSpaceId, prepared) {
      return transaction(() => {
        const restoredAt = archiveNow();
        const board = archivedBoard(boardId, userId, principal);
        const time = new Date(restoredAt).toISOString();
        const space = organizations.prepareRestore(boardId, userId, announcedSpaceId);
        clearArchivedBoardState(boardId);
        deletedObjects.clearBoard(boardId);
        statement.removeBoardGuests.run(boardId, userId);
        statement.restoreBoard.run(time, boardId);
        projectMember(boardId, userId, 'owner');
        if (space) organizations.projectSpaceMembers(boardId, space.id, userId);
        const restored = boardSummary(requireBoard(boardId, userId));
        // Un tableau archivé ne change pas ; s’il avait tout de même changé, sa recherche se refait ici.
        const ready = prepared && hiddenBoards.touch(prepared.id) && statement.boardRevision.get(boardId).revision === prepared.revision ? prepared.id : undefined;
        librarySearch.restoreBoard(boardId, restored.name, restored.description, ready);
        if (ready) hiddenBoards.discard(ready); else if (prepared) hiddenBoards.forsake(prepared.id);
        if (board.organization_id) discoverySchedule.enqueue(boardId, board.organization_id);
        boardArchive.unmark(boardId);
        recordBoardEvent(boardId, 'board.restored', userId, { createdAt: time });
        return restored;
      });
    },
    /** `spaceId` : salon choisi, `null` pour aucun ; absent, la copie reste hors de tout salon. `origin` : adresse des liens internes. */
    duplicateBoard(boardId, userId, name, principal, { spaceId, origin, requestId } = {}, parts) {
      const digest = requestId && createHash('sha256').update(signature({ duplicate: boardId, name: name ?? null, spaceId: spaceId ?? null })).digest('hex');
      const authorized = () => {
        const source = requireBoardWithSso(boardId, userId, (role) => role === 'owner', principal);
        const copyName = name ?? `${source.name.slice(0, 111).toWellFormed().replace(/\uFFFD$/u, '')} (copie)`;
        const placement = authorizeBoardPlacement(spaceId, userId, principal);
        if (placement && source.organization_id && placement.organizationId !== source.organization_id) {
          throw new RequestError(404, 'space_not_found', 'Salon introuvable.');
        }
        return { source, copyName, placement };
      };
      const hiddenHere = () => presentationOutline.covers(boardId).map(({ id }) => id);
      let startedIn, settle, covered;
      return createFilledBoard({ check() {
        // Une réponse perdue : la même demande rend la copie déjà faite.
        const earlier = requestId && earlierBoard(userId, requestId, digest, principal);
        if (earlier) return earlier;
        authorized();
        return undefined;
      }, content() {
        const { source, copyName, placement } = authorized();
        startedIn = source.organization_id;
        // Lus avec les objets : par parts, le tableau peut changer avant que la copie ne paraisse.
        settle = [timelineMilestones, boardSettings, startViews, boardCanvasBounds, boardCovers].map(part => part.copying(boardId));
        const copyId = randomUUID();
        const relink = boardCopyLinks(boardId, copyId, origin);
        const payloads = statement.boardObjects.all(boardId).map(({ payload }) => payload.includes(boardId) || payload.includes('"type":"table"') ? JSON.stringify(relink(JSON.parse(payload))) : payload);
        const objects = payloads.map(payload => JSON.parse(payload));
        const richTextFormats = new Map(boardTextFormatsForSnapshot(boardId, objects, { shapeLabels: true, highlights: true })
          .map(({ objectId, format }) => [objectId, relink(format)]));
        const columnLayouts = tableFields.active(boardId);
        const formats = normalizeNativeTableTextFormats(boardRichCells.active(boardId), objects,
          Array.from(columnLayouts, ([objectId, layout]) => ({ objectId, ...layout })));
        const richCellFormats = new Map(formats.map(({ objectId, format }) => [objectId, relink(format)]));
        return [userId, copyName, payloads, {
          id: copyId, thumbnailColor: source.thumbnail_color, organizationId: source.organization_id, ...(placement && { placement }),
          auditType: 'board.duplicated', details: boardDetails.read(boardId),
          background: boardAppearance.read(boardId), copyAttachmentsFrom: boardId,
          classificationSourceId: boardId, columnLayouts, richTextFormats, richCellFormats, gridAreas: nativeGridAreasFromObjects(objects),
          stickyTags: boardTags.read(boardId).tags, textBackgrounds: currentTextBackgrounds(source),
          hiddenSteps: covered = hiddenHere(),
        }];
      }, after(copy) {
        requireNoNewCover(covered, hiddenHere());
        presentationSequences.copy(boardId, copy.id);
        for (const write of settle) write(copy.id);
        requireSameOrigin(startedIn, authorized().source);
        if (requestId) statement.recordBoardImport.run(userId, requestId, digest, copy.id);
        return copy;
      } }, parts);
    },
    grant(boardId, userId, email, role, principal) {
      return transaction(() => {
        const { role: ownRole } = boardInviters.require(boardId, userId, principal, role);
        const member = statement.userByEmail.get(email);
        if (!member || !organizations.canJoinBoard(boardId, member.id)) {
          throw new RequestError(404, 'user_not_found', 'Aucun compte accessible ne correspond à cette adresse.');
        }
        // Un éditeur fait entrer quelqu’un ; changer un droit déjà donné revient au propriétaire.
        if (member.id === userId || ownRole !== 'owner' && access(boardId, member.id)) throw forbidden();
        updateMembership(boardId, member.id, role, { auditActorId: userId });
        return members(boardId, userId, ownRole);
      });
    },
    createInvite(boardId, userId, role, tokenHash, expiresAt, principal) {
      return transaction(() => {
        const byOwner = boardInviters.require(boardId, userId, principal, role).role === 'owner';
        clearInvites.run(Date.now());
        boardInviters.requireRoom(boardId, byOwner ? null : userId);
        const stored = byOwner ? tokenHash : signedInvite(tokenHash, userId);
        insertInvite.run(stored, boardId, role, expiresAt);
        recordBoardEvent(boardId, 'board.invite.created', userId, { role });
        return stored;
      });
    },
    /** Ce que l’invitation ouvrirait à ce compte, sans rien accepter ni consommer. Le jeton prouve déjà que l’on a reçu le lien. */
    previewInvite(tokenHash, userId, principal) {
      return transaction(() => {
        const invite = boardInviters.find(tokenHash, Date.now());
        if (!invite || organizations.guestSpaceOf(invite.board_id, invite.owner_id)) {
          throw new RequestError(404, 'invite_unavailable', 'Cette invitation a expiré ou a déjà été utilisée.');
        }
        if (!organizations.canJoinBoard(invite.board_id, userId)) {
          throw new RequestError(403, 'invite_account_mismatch', 'Ce tableau est réservé aux membres de son espace de travail, et ce compte n’en fait pas partie.');
        }
        requireOrganizationSso(organizations.boardScope(invite.board_id)?.organization_id ?? null, userId, principal);
        const member = access(invite.board_id, userId);
        const role = member && (inviteAuthor(invite.token_hash) || roleLevels.get(member.role) >= roleLevels.get(invite.role)) ? member.role : invite.role;
        return { name: invite.name, role, member: Boolean(member) };
      }, 'DEFERRED');
    },
    /** `unchanged` est appelé quand le lien n’apporte rien à qui a déjà un accès : personne n’est à prévenir. */
    redeemInvite(tokenHash, userId, principal) {
      return transaction(() => {
        const invite = boardInviters.find(tokenHash, Date.now());
        if (!invite || !organizations.canJoinBoard(invite.board_id, userId) || organizations.guestSpaceOf(invite.board_id, invite.owner_id)) {
          throw new RequestError(404, 'invite_unavailable', 'Cette invitation a expiré ou a déjà été utilisée.');
        }
        const placement = organizations.boardScope(invite.board_id);
        requireOrganizationSso(placement?.organization_id ?? null, userId, principal);
        const member = access(invite.board_id, userId);
        const author = inviteAuthor(invite.token_hash);
        // Qui l’a créée peut l’essayer : elle attend toujours la personne invitée. Un membre, lui, la consomme : gardée, elle le ferait revenir après un retrait.
        if (member?.role === 'owner' || author && author === userId) return { ...boardSummary(member), inviteKept: true };
        // Un éditeur fait entrer quelqu’un, il ne relève personne.
        if (author && member) { /* Son accès reste tel quel. */ }
        else if (placement) {
          // Le journal nomme l’éditeur qui a donné cet accès, et la personne entrée.
          updateMembership(invite.board_id, userId, invite.role, { preserveStronger: true, auditActorId: author ?? userId });
        } else if (!member || roleLevels.get(member.role) < roleLevels.get(invite.role)) {
          updateMembership(invite.board_id, userId, invite.role);
        }
        useInvite.run(invite.token_hash);
        if (!member) noticeArrival(invite.board_id, 'invitation-used', userId);
        const updated = access(invite.board_id, userId);
        recordBoardEvent(invite.board_id, 'board.invite.redeemed', userId, {
          subjectId: userId, previousRole: member?.role, role: updated.role,
        });
        return boardSummary(updated);
      });
    },
    /** `target` : l’adresse d’un compte, ou `{ userId }` quand la page ne la connaît pas en entier. */
    revoke(boardId, userId, target, principal, { restrict = false } = {}) {
      return transaction(() => {
        requireBoardWithSso(boardId, userId, (role) => role === 'owner', principal);
        const member = typeof target === 'string' ? statement.userByEmail.get(target) : statement.userById.get(target.userId);
        if (member?.id === userId) throw forbidden();
        if (restrict) generalAccess.restrict(boardId, userId);
        if (member) organizations.forgetSuspendedAccess(boardId, member.id);
        const notified = member && organizations.canJoinBoard(boardId, member.id)
          && updateMembership(boardId, member.id, null, { auditActorId: userId }).notificationsChanged;
        return { members: members(boardId, userId, 'owner'), notificationRecipients: notified ? [member.id] : [] };
      });
    },
    mayGroupCanvasOperation,
    canGroupCanvasOperation,
    /** Une modification dont la suite range les colonnes d’un planificateur et ce qu’elles contiennent. */
    movesPlanner: (boardId, operation) => plannerWrites.concerns(boardId, operation),
    mindMapBranchStyles,
    setCanvasWriteBarrier(flush) { flushCanvasWritesBeforeTransaction = flush; },
    /** Ce que `work` écrit reste dans ce tableau : une base distante laisse alors d’autres tableaux écrire en même temps. */
    withinBoard: (boardId, work) => db.withinBoard ? db.withinBoard(boardId, work) : work(),
    /**
     * Plusieurs lectures sur le même instantané, comme un seul appel : une base distante les groupe. `kind` et `args` lui disent quoi prévoir.
     * Sous SQLite, elles se jouent une à une, comme avant.
     */
    readTogether: (kind, args, work) => db.announced ? transaction(() => { together().open = true; return work(); }, 'DEFERRED') : work(),
    /** Avant d’envoyer ce qu’un poste a lu (board-reads.mjs) : la session et, s’il s’agit d’un tableau, l’accès d’aujourd’hui. */
    confirmRead: ({ userId, sessionHash, boardId, principal, right }) => transaction(() => {
      requireCurrentSession(userId, sessionHash, Date.now());
      if (!boardId) return;
      const board = requireBoardWithSso(boardId, userId, { owner: role => role === 'owner', edit: canEdit }[right], principal);
      if (right === 'replicate') {
        organizations.refuseBoardGuest(boardId, userId);
        requireReplication(board);
      }
      if (right === 'open' && privateWorkshop.isActive(boardId)) {
        throw new RequestError(409, 'object_editor_unavailable', 'Le dernier éditeur est indisponible pendant l’atelier.');
      }
    }, 'DEFERRED'),
    /** Parmi ces tableaux, ceux que cette personne peut encore lire. */
    /** Cette personne peut atteindre ce tableau (board-requests.mjs) ; archivé, seule celle qui peut le rouvrir. */
    reaches: (boardId, userId) => transaction(() => Boolean(access(boardId, userId) ?? boardArchive.find(boardId, userId, archiveNow())), 'DEFERRED'),
    stillReadable,
    /** Numéro de service sous lequel d’autres connexions peuvent seconder celle-ci ; undefined pour un fichier SQLite. */
    serviceEpoch: () => db.epoch,
    /** Annonce aux autres pods, enregistrée avec la transaction en cours (pod-news.mjs) ; sans effet quand un seul pod sert. */
    tellPods: (kind, subject, detail) => db.tellPods?.(kind, subject, detail),
    onPodNews(listener) { if ('onNews' in db) db.onNews = listener; },
    /** `listener(token)` : un retrait de droit vient de s’enregistrer ; les autres pods vivants doivent le confirmer (pod-rights.mjs). */
    /** Un poste vient d’enregistrer ce retrait : le fil principal l’applique et l’attend comme l’un des siens. */
    withdrawnByDesk(token) { db.onRights?.(token); },
    onRights(listener) { if ('onRights' in db) db.onRights = listener; },
    otherPods: () => db.otherPods(),
    /**
     * Ce que valent encore ces pages ouvertes, lu d’un trait : { open: sessions encore valables, access: { tableau: { compte: [rôle, brouillons] } }, barred }.
     * `barred` : rang des pages que la connexion de leur organisation n’admet plus.
     */
    standing: pages => transaction(() => {
      const every = name => JSON.stringify([...new Set(pages.map(page => page[name]))]);
      const open = statement.openSessions.all(every('sessionHash'), Date.now()).filter(row => applicationRules.suspendedAt(row.user_id) === null).map(row => row.token_hash);
      const access = {};
      for (const { board_id: boardId, user_id: userId, role, draft_scope: scope } of statement.accessTogether.all(every('boardId'), every('userId'))) {
        (access[boardId] ??= {})[userId] = [role, scope];
      }
      const barred = [];
      if (organizationSsoGate) for (const [index, { boardId, userId, principal }] of pages.entries()) {
        const board = access[boardId]?.[userId] && statement.boardRightsByUser.get(boardId, userId);
        if (board && organizationSsoDecision(board.organization_id, userId, principal)?.allowed === false) barred.push(index);
      }
      return { open, access, barred };
    }, 'DEFERRED'),
    onDatabaseWrite(listener) { if ('beforeWrite' in db) db.beforeWrite = listener; },
    forgetObjects: boardId => { objectSnapshots.delete(boardId); },
    recallPassages: passages => objectThreads.recall(passages),
    noteRestoredCovers: boardId => presentationOutline.noteRestoredCovers(boardId),
    typingVerdicts: (boardId, streams) => liveVerdicts(boardId, streams, typingTargets(boardId, streams.map(({ objectId }) => objectId))),
    motionVerdicts: (boardId, streams) => liveVerdicts(boardId, streams, motionTargets(boardId, streams.flatMap(({ ids }) => ids))),
    commitCanvasOperations(requests) {
      if (requests.length < 1 || requests.length > canvasCommitLimit) throw new RangeError(`1–${canvasCommitLimit} canvas operations expected`);
      return unasked(() => transaction(() => {
        // Chaque geste vérifie toujours sa session, son accès et son étendue. L’heure et la révision, communes à l’envoi, ne se relisent pas.
        const time = Date.now();
        const revisions = new Map();
        const settled = new Map();
        const touched = new Map();
        // Un objet qui n’accepte pas l’envoi groupé l’arrête : ce geste et les suivants reviennent sans avoir rien écrit.
        let stopped = false;
        const find = (boardId, userId) => {
          const board = statement.boardRightsByUser.get(boardId, userId);
          if (!board) return null;
          if (!revisions.has(boardId)) {
            revisions.set(boardId, statement.boardRevision.get(boardId).revision);
            settled.set(boardId, revisions.get(boardId));
          }
          return { ...board, revision: revisions.get(boardId), settled: settled.get(boardId) };
        };
        const outcomes = independentWrites(requests.map(({ boardId, userId, sessionHash, operation, scope, principal, listed, seen }) => () => {
          if (stopped) return { alone: true };
          requireCurrentSession(userId, sessionHash, time);
          if (organizationSsoGate && (principal?.accountId !== userId || principal?.sessionHash !== sessionHash)) {
            throw new RequestError(403, 'organization_sso_required',
              'Vérifiez votre identité d’organisation pour accéder à cette ressource.');
          }
          const board = requireWriteBoardWithSso(boardId, userId, scope, principal, find);
          if (listed ? !canListOperation(boardId, operation) : !canGroupCanvasOperation(boardId, operation)) {
            stopped = true;
            return { alone: true };
          }
          const outer = seenWrites; // Cet envoi peut partir au milieu d’une autre écriture, qui garde la sienne.
          seenWrites = seen;
          let result;
          try { result = applyOperationWithinTransaction(board, userId, operation, scope, touched); } finally { seenWrites = outer; }
          if (!result.duplicate && !result.rejection) revisions.set(boardId, result.settled?.at(-1)?.revision ?? result.revision);
          return result;
        }));
        for (const [boardId, [revision, time]] of touched) statement.updateRevision.run(revision, time, boardId);
        return outcomes;
      }));
    },
    /** Une de ces écritures rend-elle à une forme sa taille de texte automatique ? */
    resetsShapeTextSize(boardId, operations) {
      return operations.some(({ kind, objectId, patch }) => {
        if (kind !== 'update' || patch.fontSize !== null) return false;
        const row = statement.objectById.get(boardId, objectId);
        return Boolean(row) && !row.deleted && ['rect', 'ellipse'].includes(JSON.parse(row.payload).type);
      });
    },
    /** Depuis une page : l’opération a pu attendre, sa session se relit donc avec ses droits. */
    applyMemberOperation: (boardId, userId, sessionHash, operation, scope, principal) => applyOperation(boardId, userId, operation, scope, principal, sessionHash),
    applyOperation: (boardId, userId, operation, scope, principal) => applyOperation(boardId, userId, operation, scope, principal),
    writeGridAreaPlan,
    writeAreaLayout,
    applyDiagramMove: applyCurrentSessionOperation,
    applyDocumentMerge: applyCurrentSessionOperation,
    applyTextBackground,
    applyColorBatch,
    applyRichText,
    boardTextFormatsForSnapshot,
    textBackgroundsForSnapshot(boardId, revision, objects) {
      const backgrounds = statement.visibleTextBackgrounds.all(boardId, revision);
      if (!backgrounds.length) return backgrounds;
      const visibleText = new Set(objects.filter(object => object.type === 'text').map(object => object.id));
      return backgrounds.filter(entry => visibleText.has(entry.objectId));
    },
    applyRichCell,
    /** Colonnes de tous les tableaux visibles ; rien au-delà de la limite, et la page se passe alors de les copier. */
    boardTableLayoutsForSnapshot(boardId, objects) {
      // Un tableau blanc inchangé rend les mêmes objets d’une ouverture à l’autre : ses colonnes ne se relisent pas.
      if (!tableLayoutsByScene.has(objects)) {
        const tables = objects.filter(object => object.type === 'table');
        const active = tables.length ? tableFields.active(boardId) : new Map();
        const layouts = tables.flatMap(({ id }) => active.has(id) ? [{ objectId: id, ...active.get(id) }] : []);
        tableLayoutsByScene.set(objects, Buffer.byteLength(JSON.stringify(layouts)) > tableLayoutsLimit ? undefined : layouts);
      }
      return tableLayoutsByScene.get(objects);
    },
    boardTableTextFormatsForSnapshot(boardId, objects) {
      const formats = boardRichCells.active(boardId);
      if (!formats.length) return formats;
      const visibleTables = new Set(objects.filter(object => object.type === 'table').map(object => object.id));
      return formats.filter(({ objectId }) => visibleTables.has(objectId));
    },
    applyOperationBatch(boardId, userId, operations, id, scope, principal, sessionHash) {
      if (operations.some(operation => operation.expectedConnectionStyle !== undefined)) throw invalid('Utilisez la commande groupée de style de connexion.');
      if (operations.some(operation => operation.expectedStickyStyle !== undefined)) throw invalid('Utilisez la commande groupée de style de post-it.');
      const result = transaction(() => {
        // Depuis une page, le lot a pu attendre son tour.
        if (sessionHash) requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoard(boardId, userId, scope);
        requireOrganizationSso(board.organization_id, userId, principal);
        return writeOperationBatch(board, userId, operations, id, scope);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyStickyFormattingBatch(boardId, userId, operations, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (privateWorkshop.isActive(boardId)) throw stickyAppearanceWorkshop();
        if (replicationRestricted(board)) throw formattingRestricted();
        return writeOperationBatch(board, userId, operations, id, scope);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyStickyStyleBatch(boardId, userId, operations, id, scope, sessionHash, principal, liveWorkshop) {
      if (!stickyStyleBatch(operations)) throw invalid('Indiquez les témoins de style des post-it.');
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        return writeOperationBatch(board, userId, operations, id, scope, { liveWorkshop });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyMindMapStyleBatch(boardId, userId, operations, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (privateWorkshop.isActive(boardId)) throw new RequestError(409, 'mind_map_style_unavailable', 'Quittez l’atelier privé pour mettre en forme les nœuds.');
        if (replicationRestricted(board)) throw formattingRestricted();
        return writeOperationBatch(board, userId, operations, id, scope);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyMindMapRichFontBatch(boardId, userId, batch, id, scope, sessionHash, principal, liveWorkshop) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (replicationRestricted(board)) throw formattingRestricted();
        return writeOperationBatch(board, userId, batch.operations, id, scope, { mindMapRichFontBatch: batch, liveWorkshop });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyStickyRichFontBatch(boardId, userId, batch, id, scope, sessionHash, principal, liveWorkshop) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (replicationRestricted(board)) throw formattingRestricted();
        return writeOperationBatch(board, userId, batch.operations, id, scope, { stickyRichFontBatch: batch, liveWorkshop });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyObjectRichFontBatch(boardId, userId, batch, id, scope, sessionHash, principal, liveWorkshop) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (replicationRestricted(board)) throw formattingRestricted();
        return writeOperationBatch(board, userId, batch.operations, id, scope, { objectRichFontBatch: batch, liveWorkshop });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyConnectionStyleBatch(boardId, userId, operations, id, scope, sessionHash, principal) {
      if (!connectionStyleBatch(operations)) throw invalid('Indiquez les témoins de style des connexions.');
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (privateWorkshop.isActive(boardId)) throw new RequestError(409, 'connection_style_unavailable', 'Quittez l’atelier privé pour appliquer le style des connexions.');
        if (replicationRestricted(board)) throw formattingRestricted();
        return writeOperationBatch(board, userId, operations, id, scope);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyStickyClearBatch(boardId, userId, batch, id, scope, sessionHash, principal, liveWorkshop) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (batch.direction !== 'swap' && replicationRestricted(board)) {
          throw new RequestError(403, 'board_replication_restricted', 'La classification réserve le vidage des post-it au propriétaire du tableau.');
        }
        return writeOperationBatch(board, userId, batch.operations, id, scope, { stickyClearBatch: batch, liveWorkshop });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    // Store-only entry until negotiation, public projection and invalidation are qualified.
    applyStickyClearReactionBatch(boardId, userId, batch, id, scope, sessionHash, principal, liveWorkshop) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const sessionPrincipal = principal?.sessionHash === sessionHash ? principal : undefined;
        const board = requireWriteBoardWithSso(boardId, userId, scope, sessionPrincipal);
        if (!stickyClearReactionBatchesEnabled || !reactionCompensationInstalled || !batch.reactions) {
          throw new RequestError(404, 'sticky_clear_reactions_unsupported', 'Le vidage des réactions n’est pas disponible sur ce service.');
        }
        if (replicationRestricted(board)) throw formattingRestricted();
        const reactionCompensation = createStickyReactionCompensation(db, {
          now: archiveNow,
          eligibleReactor(targetBoardId, reactorId) {
            const reactorBoard = access(targetBoardId, reactorId);
            if (!reactorBoard || !canComment(reactorBoard.role) || !accountActive(reactorId)) return false;
            // Eligibility under an enforced SSO policy must be proven. The
            // requester cannot supply or impersonate another reactor's session.
            const decision = organizationSsoDecision(reactorBoard.organization_id, reactorId, reactorId === userId ? sessionPrincipal : undefined);
            return !decision || decision.allowed;
          },
        });
        return writeOperationBatch(board, userId, batch.operations, id, scope, { stickyClearBatch: batch, reactionCompensation, liveWorkshop });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyLayerStepBatch(boardId, userId, batch, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'layer_step_unavailable', 'Quittez l’atelier privé pour changer de niveau.');
        }
        return writeOperationBatch(board, userId, batch.operations, id, scope, { layerStepBatch: batch });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyImageSizeBatch(boardId, userId, batch, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'image_size_unavailable', 'Quittez l’atelier privé pour ajuster les images.');
        }
        return writeOperationBatch(board, userId, batch.operations, id, scope, { imageSizeBatch: batch });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyFrameDropBatch(boardId, userId, batch, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        return writeOperationBatch(board, userId, batch.operations, id, scope, { frameDropBatch: batch });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    liveObject(boardId, id) {
      const row = statement.objectById.get(boardId, id);
      return row && !row.deleted ? JSON.parse(row.payload) : undefined;
    },
    applyAreaBatch(boardId, userId, operations, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        return writeOperationBatch(board, userId, operations, id, scope, { areaBatch: true });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyGroupBatch(boardId, userId, operations, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        return writeGroupBatch(board, userId, operations, id, scope, seenWrites);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyPasteChange(boardId, userId, batch, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        return writeOperationBatch(board, userId, batch.operations, id, scope, { pasteChange: batch });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    /** L’animation agit sur des objets verrouillés sans les libérer : tout se fait dans une transaction, qui remet chaque verrou à son niveau. */
    applyHeldEdit(boardId, userId, operations, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        requireFacilitator(board, userId);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'facilitator_lock_private_workshop', 'Terminez l’atelier privé avant d’agir sur des objets verrouillés.');
        }
        const ids = operations.map(({ object, objectId }) => object?.id ?? objectId);
        const stored = ids.map(id => storedObjectById.get(boardId, id));
        const [{ kind }] = operations;
        // Rétablir ne sert qu’à annuler un retrait : un objet neuf se crée par le chemin ordinaire.
        if (kind === 'create' && stored.some(row => !row)) throw missingObject();
        const live = ids.flatMap((id, index) => stored[index] && !stored[index].deleted ? [{ id, ...JSON.parse(stored[index].payload) }] : []);
        const types = kind === 'create' ? operations.map(({ object }) => object.type) : live.map(({ type }) => type);
        // Une grille range son contenu en partant et en revenant : son retrait garde ses propres commandes.
        if (kind === 'delete' && live.some(({ gridArea }) => gridArea)) throw gridAreaManaged();
        const resume = facilitatorLocks.suspend(boardId, ids);
        const lifted = lifting();
        lifted.boardId = boardId;
        lifted.ids = new Set(kind === 'create' ? ids : live.filter(({ locked }) => locked).map(({ id }) => id));
        try {
          const written = writeOperationBatch(board, userId, operations, id, scope, { areaBatch: types.includes('frame') });
          resume();
          return written;
        } finally { lifted.ids = new Set(); }
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyStrokeCut(boardId, userId, batch, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        return writeOperationBatch(board, userId, batch.operations, id, scope, { strokeCut: batch });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyRichCopyBatch(boardId, userId, batch, id, scope, sessionHash, principal) {
      const result = transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal?.sessionHash === sessionHash ? principal : undefined);
        if (!batch.localRemoval || batch.sketchCut) requireReplication(board);
        if (!batch.gridCut && privateWorkshop.isActive(boardId)) throw richCopyPrivateWorkshop();
        return writeOperationBatch(board, userId, batch.operations, id, scope, { richCopy: batch });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    applyConnectedShapeBatch(boardId, userId, operations, id, scope, principal, connectedShape, sessionHash) {
      const result = transaction(() => {
        if (sessionHash) requireCurrentSession(userId, sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, scope, principal);
        if (operations.length !== 2 || operations[0].kind !== 'create' || operations[1].kind !== 'create'
          || operations[1].object.fromId !== connectedShape.sourceId || operations[1].object.toId !== operations[0].object.id) {
          throw invalid('Cette action exige exactement une nouvelle forme et son connecteur.');
        }
        return writeOperationBatch(board, userId, operations, id, scope, { connectedShape });
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    connectorStep(boardId, userId, input, principal) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, input.draftScope, principal);
        requireReplication(board);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'connector_step_private_workshop', 'Terminez le tour privé avant de modifier cette liaison.');
        }
        const receipt = connectorStepReceipts.replay(boardId, userId, input);
        if (receipt) return { receipt, commits: [] };
        if (statement.operationById.get(boardId, userId, input.requestId, input.draftScope, input.requestId)) throw connectorStepConflict();
        return applyConnectorStepWithinTransaction(board, userId, input);
      });
    },
    connectorAttachment(boardId, userId, input, principal, blocked) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, input.draftScope, principal);
        requireReplication(board);
        if (blocked || privateWorkshop.isActive(boardId) || boardCanvasBounds.read(boardId).bounds) {
          throw new RequestError(409, 'connector_attachment_unavailable',
            'Ouvrez le canevas libre hors atelier et présentation pour reconnecter cette liaison.');
        }
        if (workshopTools.isHidden(boardId, userId, 'shapes')) throw workshopToolRestriction();
        return writeConnectorAttachment(board, userId, input);
      });
    },
    previewNoteCluster(boardId, userId, sessionHash, input, principal, contextBlocked) {
      return transaction(() => {
        const time = Date.now();
        const { authorization } = requireNoteClusterContext(boardId, userId, sessionHash, input.draftScope, time, principal);
        const { selection, binding, outline } = prepareManualCluster(boardId, userId, sessionHash, input, authorization, principal, contextBlocked);
        const frame = manualClusterFrame(boardId, selection, input.requestId, input.title, input.parentArea);
        const token = noteClusterReceipts.issue(time, binding);
        const preview = { frame, noteCount: selection.length, token };
        if (outline) {
          preview.addToOutline = true;
          preview.nestedStepCount = outline.nestedStepCount;
        }
        if (input.parentArea) {
          preview.members = selection.flatMap(({ object, anchor }) => [object, ...anchor.descendants])
            .map(({ id, type, frameParentId = null, x, y, w, h }) => ({ id, type, frameParentId, x, y, w, h }));
        }
        return preview;
      }, 'DEFERRED');
    },
    applyNoteCluster(boardId, userId, sessionHash, input, principal, contextBlocked) {
      const result = transaction(() => {
        const time = Date.now();
        const { board, authorization } = requireNoteClusterContext(boardId, userId, sessionHash, input.draftScope, time, principal);
        const replay = noteClusterReceipts.replay(boardId, userId, 'apply', input);
        if (replay) return { receipt: replay, commits: [] };
        const { selection, binding, outline } = prepareManualCluster(boardId, userId, sessionHash, input, authorization, principal, contextBlocked);
        noteClusterReceipts.verify(time, input.previewToken, binding);
        const frame = manualClusterFrame(boardId, selection, input.requestId, input.title, input.parentArea);
        const operations = [{ id: randomUUID(), kind: 'create', object: frame }, ...clusterUpdates(selection, () => frame.id)];
        const saved = saveClusterAction(board, userId, 'apply', input, frame, selection, operations);
        if (outline && !saved.rejection) outline.append(saved.receipt.firstRevision);
        return saved;
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    changeNoteClusterHistory(boardId, userId, sessionHash, input, principal, contextBlocked) {
      const result = transaction(() => {
        const { board } = requireNoteClusterContext(boardId, userId, sessionHash, input.draftScope, Date.now(), principal);
        const { direction } = input;
        const replay = noteClusterReceipts.replay(boardId, userId, direction, input);
        if (replay) return { receipt: replay, commits: [] };
        const previous = noteClusterReceipts.previous(boardId, userId, input.previousRequestId, input.draftScope);
        if ((direction === 'redo') !== (previous.action === 'undo')) throw noteClusterChanged();
        const noteIds = previous.noteIds ?? previous.notes.map(({ id }) => id);
        const selection = manualClusterSelection(boardId, noteIds, previous.parentArea, contextBlocked);
        const anchors = selection.map(({ anchor }) => anchor);
        const matches = previous.noteIds ? noteClusterLayoutDigest(anchors) === previous.layoutDigest : signature(anchors) === signature(previous.notes);
        if (!matches) throw noteClusterChanged();

        if (direction === 'undo') {
          const { frame } = previous;
          const row = statement.objectById.get(boardId, frame.id);
          if (!row || row.deleted || row.created_revision !== previous.receipt.firstRevision ||
            signature(JSON.parse(row.payload)) !== signature(frame)) throw noteClusterChanged();
          if (previous.parentArea && rankedParentArea.get(boardId, frame.id, row.created_revision)) {
            throw new RequestError(409, 'note_cluster_referenced', 'La séquence de présentation utilise cette zone. Son ordre et sa visibilité sont protégés.');
          }
          requireUnpinnedClusterFrames(boardId, [frame.id]);
          if (clusterObjectsReferenced(boardId, [frame.id])) {
            throw new RequestError(409, 'note_cluster_referenced', 'La zone est utilisée par un lien, un connecteur ou un commentaire. Retirez cette référence avant d’annuler le regroupement.');
          }
          const operations = [...clusterUpdates(selection, id => previous.parents?.[id] ?? null), { id: randomUUID(), kind: 'delete', objectId: frame.id,
            expectedCreatedRevision: row.created_revision }];
          return saveClusterAction(board, userId, direction, input, frame, selection, operations, previous.parentArea, previous.parents);
        }

        if (statement.objectById.get(boardId, input.requestId)) throw noteClusterChanged();
        const frame = manualClusterFrame(boardId, selection, input.requestId, previous.frame.text, previous.parentArea);
        const operations = [{ id: randomUUID(), kind: 'create', object: frame }, ...clusterUpdates(selection, () => frame.id)];
        return saveClusterAction(board, userId, direction, input, frame, selection, operations, previous.parentArea);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    previewNoteColorClusters(boardId, userId, sessionHash, input, principal) {
      return transaction(() => {
        const time = Date.now();
        const { authorization } = requireNoteClusterContext(boardId, userId, sessionHash, input.draftScope, time, principal);
        const selection = clusterSelection(boardId, input.noteIds);
        const { groups, notes } = checkedColorClusterPlan(boardId, selection, input);
        const dimensions = new Map(selection.map(({ anchor }) => [anchor.id, { w: anchor.w, h: anchor.h }]));
        const token = noteColorClusterReceipts.issue(time, colorClusterBinding(boardId, userId, sessionHash, input, selection, authorization));
        return { groups, notes: notes.map(note => ({ ...note, ...dimensions.get(note.id) })), token };
      }, 'DEFERRED');
    },
    applyNoteColorClusters(boardId, userId, sessionHash, input, principal) {
      const result = transaction(() => {
        const time = Date.now();
        const { board, authorization } = requireNoteClusterContext(boardId, userId, sessionHash, input.draftScope, time, principal);
        const replay = noteColorClusterReceipts.replay(boardId, userId, 'apply', input);
        if (replay) return { receipt: replay, commits: [] };
        const selection = clusterSelection(boardId, input.noteIds);
        noteColorClusterReceipts.verify(time, input.previewToken, colorClusterBinding(boardId, userId, sessionHash, input, selection, authorization));
        return putNoteColorClusters(board, userId, 'apply', input, selection, checkedColorClusterPlan(boardId, selection, input));
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    changeNoteColorClusterHistory(boardId, userId, sessionHash, input, principal) {
      const result = transaction(() => {
        const { board } = requireNoteClusterContext(boardId, userId, sessionHash, input.draftScope, Date.now(), principal);
        const { direction } = input;
        const replay = noteColorClusterReceipts.replay(boardId, userId, direction, input);
        if (replay) return { receipt: replay, commits: [] };
        const previous = noteColorClusterReceipts.previous(boardId, userId, input.previousRequestId, input.draftScope);
        if ((direction === 'redo') !== (previous.action === 'undo')) throw noteClusterChanged();
        const selection = clusterSelection(boardId, previous.original.map(({ id }) => id));
        if (colorClusterAnchorDigest(selection) !== previous.selectionDigest) throw noteClusterChanged();
        if (direction === 'undo') return takeNoteColorClustersApart(board, userId, input, selection, previous);
        if (colorClusterFillDigest(selection) !== previous.fillDigest) throw noteClusterChanged();
        const titles = previous.groups.map(({ color, frame }) => ({ color, title: frame.text }));
        const plan = checkedColorClusterPlan(boardId, selection, { requestId: input.requestId, titles });
        return putNoteColorClusters(board, userId, direction, input, selection, plan);
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    publishAttachmentPages(boardId, userId, sessionHash, scope, fileId, fileVersion, input, principal) {
      const { requestId } = input;
      const digest = createHash('sha256').update(JSON.stringify([fileId, fileVersion, input])).digest('hex');
      const operations = attachmentPageOperations(boardId, userId, input);
      const objectIds = operations.map(operation => operation.object.id);
      const changed = () => new RequestError(409, 'attachment_pages_request_changed', 'Cette tentative désigne une autre extraction.');
      const result = transaction(() => {
        const session = typeof sessionHash === 'string' ? statement.sessionUser.get(sessionHash, Date.now()) : null;
        if (session?.id !== userId) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
        const board = requireAttachmentPageSource(boardId, userId, scope, fileId, fileVersion,
          principal?.sessionHash === sessionHash ? principal : undefined);
        const previous = statement.attachmentPageReceipt.get(boardId, requestId);
        if (previous) {
          if (previous.actor_id !== userId || previous.request_digest !== digest) throw changed();
          return { receipt: { objectIds, firstRevision: previous.first_revision, lastRevision: previous.last_revision }, commits: [] };
        }
        workshopTools.requireTool(boardId, userId, 'import');
        if (statement.attachmentPageBoardReceipts.get(boardId).count >= attachmentPageReceiptLimit) {
          throw new RequestError(409, 'attachment_pages_quota', 'Le nombre maximal d’extractions de pages a été atteint.');
        }
        if (objectIds.some(id => statement.objectById.get(boardId, id))) throw changed();
        const commits = operations.map((op, index) => ({ op, revision: board.revision + index + 1, userId }));
        if (Buffer.byteLength(JSON.stringify({ type: 'ops', operations: commits })) > atomicLifecycleMessageLimit) throw attachmentPagesTooLarge();
        // This budget covers active object payloads. Snapshot comments and metadata are additional.
        const incomingBytes = operations.reduce((bytes, { object }) => bytes + Buffer.byteLength(JSON.stringify(object)) + 1, 0);
        if (statement.attachmentPageSceneBytes.get(boardId).bytes + incomingBytes > sceneExpansionLimit) {
          throw new RequestError(413, 'attachment_pages_scene_too_large', 'Le tableau dépasserait sa capacité pour cette extraction. Réduisez la sélection.');
        }
        const written = writeOperationBatch(board, userId, operations, `attachment-pages-${requestId}`, scope, { usedTools: ['import'] });
        if (written.rejection) return written;
        if (written.duplicate) throw changed();
        const receipt = { objectIds, firstRevision: written.revisions[0], lastRevision: written.revisions.at(-1) };
        statement.recordAttachmentPages.run(boardId, requestId, userId, digest, receipt.firstRevision, receipt.lastRevision);
        return { receipt, commits };
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    exportActivity(boardId, userId, input, principal) {
      const { activityId, requestId, draftScope, format, x, y } = input;
      const digest = createHash('sha256').update(JSON.stringify([activityId, format, x, y])).digest('hex');
      const result = transaction(() => {
        const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
        const previous = statement.activityExportReceipt.get(boardId, userId, requestId);
        if (previous) {
          if (previous.request_digest !== digest) throw new RequestError(409, 'activity_export_request_changed', 'Cette tentative désigne une autre insertion.');
          return { receipt: JSON.parse(previous.receipt), commits: [] };
        }
        const activity = activities.closedResult(boardId, activityId);
        const operations = materializeActivity(activity, input).map(operationInput);
        limitActivityExports(boardId, userId, operations.length);
        if (operations.some(operation => statement.objectById.get(boardId, operation.object.id))) {
          throw new RequestError(409, 'activity_export_object_exists', 'Les identifiants de ce lot sont déjà utilisés sur ce tableau.');
        }
        const written = writeOperationBatch(board, userId, operations, `activity-export-${requestId}`, draftScope);
        if (written.rejection) return written;
        if (written.duplicate) throw new RequestError(409, 'activity_export_request_changed', 'Cette tentative correspond déjà à des objets du tableau.');
        const { revisions } = written;
        const receipt = { objectIds: operations.map(operation => operation.object.id), firstRevision: revisions[0], lastRevision: revisions.at(-1) };
        statement.recordActivityExport.run(boardId, userId, requestId, digest, JSON.stringify(receipt));
        return { receipt, commits: operations.map((op, index) => ({ op, revision: revisions[index], userId })) };
      });
      if (result.rejection) throw result.rejection;
      return result;
    },
    hasNoteLastEditorBadges: noteLastEditor.hasBadges,
    readNoteLastEditors(boardId, userId, principal, badgesOnly, native = false, contextBlocked = false) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        if (native && (contextBlocked || privateWorkshop.isActive(boardId))) {
          throw new RequestError(409, 'object_editor_unavailable', 'Le dernier éditeur est indisponible pendant l’atelier.');
        }
        const editors = noteLastEditor.read(boardId, board.revision, badgesOnly, undefined, native);
        if (!native) return { revision: board.revision, editors };
        const { bounds } = boardCanvasBounds.read(boardId);
        return { revision: board.revision, nativeObjects: true, ...(native === 'all' && { allObjects: true }), editors: editors.filter(({ objectId }) => {
          const row = statement.objectById.get(boardId, objectId);
          const object = row && JSON.parse(row.payload);
          return object && object.cardMirrorOf === undefined && (object.type === 'sticky' || (object.opacity !== 0 && !boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)
            && centeredOnCanvas(bounds, object)));
        }) };
      }, 'DEFERRED');
    },
    readStickyInformation(boardId, userId, principal, id, observedRevision, contextBlocked, native = false) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        if (contextBlocked || privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'note_information_unavailable', native ? 'Les informations de l’objet sont suspendues pendant l’atelier.'
            : 'Les informations du post-it sont suspendues pendant l’atelier.');
        }
        const row = statement.objectById.get(boardId, id);
        if (!row || row.deleted) throw missingObject();
        if (row.created_revision > observedRevision || observedRevision > board.revision
          || statement.objectTypeConvertedSince.get(boardId, id, observedRevision)) throw objectReplaced();
        const object = JSON.parse(row.payload);
        if (object.opacity === 0 || object.cardMirrorOf !== undefined || boardSyncedCopies.isLinked(boardId, id, row.created_revision)) throw missingObject();
        if (native) {
          const { bounds } = boardCanvasBounds.read(boardId);
          if ((native === 'all' ? object.type === 'sticky' : !['text', 'rect', 'ellipse'].includes(object.type))
            || !centeredOnCanvas(bounds, object)) throw missingObject();
          const [editor] = noteLastEditor.read(boardId, board.revision, false, id, native);
          return { scope: 'native-object-information-v1', revision: board.revision,
            object: { id, type: object.type, text: object.text ?? '' }, editor: editor ?? null };
        }
        if (object.type !== 'sticky') throw missingObject();
        const [editor] = noteLastEditor.read(boardId, board.revision, false, id);
        return { revision: board.revision, note: { id, type: 'sticky', text: object.text ?? '' }, editor: editor ?? null };
      }, 'DEFERRED');
    },
    setNoteLastEditorBadges(boardId, userId, principal, { ids, show, observedRevision, draftScope }) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireWriteBoardWithSso(boardId, userId, draftScope, principal);
        if (privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'private_workshop_active', 'Terminez le tour privé pour modifier ces objets.');
        }
        if (observedRevision > board.revision) throw objectReplaced();
        let changed = false;
        for (const id of ids) {
          const row = statement.objectById.get(boardId, id);
          if (!row || row.deleted) throw missingObject();
          if (row.created_revision > observedRevision) throw objectReplaced();
          const object = JSON.parse(row.payload);
          if (object.locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
          if (object.cardMirrorOf !== undefined || boardSyncedCopies.isLinked(boardId, id, row.created_revision)) throw syncedCopyReadOnly();
          facilitatorLocks.requireMutable(boardId, id);
          changed = noteLastEditor.setBadge(boardId, id, row.created_revision, show) || changed;
        }
        return { changed, hasBadges: noteLastEditor.hasBadges(boardId) };
      });
    },
    readObjectActivity(boardId, userId, principal, objectId, query, breakoutActive) {
      return transaction(() => {
        requireCurrentSession(userId, principal.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, undefined, principal);
        if (breakoutActive || privateWorkshop.isActive(boardId)) {
          throw new RequestError(409, 'object_activity_unavailable', 'L’activité de l’objet est suspendue pendant l’atelier.');
        }
        const row = statement.objectById.get(boardId, objectId);
        if (!row || row.deleted) throw missingObject();
        const object = JSON.parse(row.payload);
        const { bounds } = boardCanvasBounds.read(boardId);
        if (object.opacity === 0 || object.cardMirrorOf !== undefined || boardSyncedCopies.isLinked(boardId, objectId, row.created_revision)
          || !centeredOnCanvas(bounds, object)) {
          throw missingObject();
        }
        if (row.created_revision > query.observedRevision || query.observedRevision > board.revision
          || (query.createdRevision !== undefined && query.createdRevision !== row.created_revision)
          || statement.objectTypeConvertedSince.get(boardId, objectId, query.observedRevision)) throw objectReplaced();
        return objectActivity(boardId, objectId, row.created_revision, query);
      }, 'DEFERRED');
    },
    /** Journal du plus récent au plus ancien, par pages ; `more` dit s’il reste des lignes avant la dernière rendue. */
    history(boardId, userId, deletedOnly = false, principal, before = Number.MAX_SAFE_INTEGER) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, userId, deletedOnly ? canEdit : undefined, principal);
        const time = deletedObjects.now();
        const rows = deletedOnly ? statement.deletedHistory.all({ time, boardId }) : statement.boardHistory.all({ time, boardId, before });
        const more = !deletedOnly && rows.length > historyPage;
        const history = (more ? rows.slice(0, historyPage) : rows).map(({ revision, payload, created_at, user_id, author_name, anonymous, restorable, visitor, kept }) => {
          const operation = JSON.parse(payload);
          const identity = anonymous ? anonymousWorkshopIdentity : { userId: user_id, authorName: author_name };
          const visitorHistoryAction = visitor && operation.visitorHistoryAction;
          const object = kept ? deletedObjects.describe(boardId, revision) : describedObject(operation.object);
          return { revision, kind: operation.kind, objectId: operation.objectId ?? operation.object.id,
            ...identity, createdAt: created_at, ...(object && { object }),
            ...(visitor ? { authorKind: 'visitor' } : {}),
            ...(visitorHistoryAction === 'undo' || visitorHistoryAction === 'redo' ? { visitorHistoryAction } : {}),
            ...(canEdit(board.role) && restorable ? { restorable: true } : {}),
            ...(operation.restoredFromRevision === undefined ? {} : { restoredFromRevision: operation.restoredFromRevision }),
          };
        });
        return { history, ...(more && { more }) };
      }, 'DEFERRED');
    },
    restoreDeletedObject(boardId, userId, { deletionRevision, operationId, draftScope }, principal) {
      return transaction(() => {
        const board = requireWriteBoard(boardId, userId, draftScope);
        requireOrganizationSso(board.organization_id, userId, principal);
        const previous = statement.operationById.get(boardId, userId, operationId, draftScope, operationId);
        if (previous?.code) throw previousRejection(previous.code);
        if (previous) {
          const { restoredFromRevision, ...op } = JSON.parse(previous.payload);
          if (op.kind !== 'create' || restoredFromRevision !== deletionRevision) {
            throw new RequestError(409, 'operation_id_conflict', 'Cet identifiant désigne déjà une autre opération.');
          }
          return { op, revision: previous.revision, userId, duplicate: true };
        }
        const cutoff = deletedObjects.now();
        const saved = deletedObjects.find(boardId, deletionRevision, cutoff);
        if (!saved) throw new RequestError(404, 'object_restore_unavailable', 'Cette suppression ne peut plus être récupérée.');
        const deletion = statement.operationAtRevision.get(boardId, deletionRevision);
        if (deletion && JSON.parse(deletion.payload)[gridAreaNoteUndoField] === true) {
          throw new RequestError(409, 'grid_area_managed', 'Rétablissez le post-it depuis l’historique de la zone en grille.');
        }
        const recovered = detachUnavailablePrototypeBranch(JSON.parse(saved.payload), id => prototypeTarget(boardId, id));
        const object = stripCardAssignee(boardObjectInput(withoutGridArea(recovered)));
        // Une grille revient en grille ; le rangement retire de son ordre les post-it qu’elle n’a plus.
        if (recovered.gridArea) object.gridArea = recovered.gridArea;
        if (object.id !== saved.object_id) throw new Error('Deleted object preimage has an inconsistent id');
        if (object.frameParentId) {
          const parent = statement.objectById.get(boardId, object.frameParentId);
          const { gridArea, w } = parent ? JSON.parse(parent.payload) : {};
          // Même identifiant : une zone revenue après ce retrait reprend son contenu, en grille ou là où elle l’entoure encore.
          const remains = parent && !parent.deleted && (parent.created_revision < deletionRevision || gridArea
            || areaTakesBack(boardId, object.frameParentId, object));
          let returns = remains && !(gridArea && (object.type === 'sticky' ? !fitsGrid(object) || gridArea.noteIds.length >= gridAreaLimit : !fitsUnderGrid(object)));
          if (returns) {
            try { frameHierarchy.assign(boardId, object, object.frameParentId); }
            catch (error) {
              if (!(error instanceof RequestError) || (!isFrameHierarchyRejection(error.code) && error.code !== 'object_locked')) throw error;
              returns = false;
            }
          }
          if (!returns) {
            delete object.frameParentId;
            // Une grille pleine ou verrouillée, ou une zone devenue une grille, garde sa place : l’objet revient à côté d’elle.
            if (remains && gridArea) object.x = Math.min(object.x + w + 24, coordinateLimit - object.w);
          }
        }
        presentationOutline.requireRecoverable(boardId, userId, recovered, object, beforeRemoval(boardId, cutoff));
        if (object.prototypeTargetId && prototypeTarget(boardId, object.prototypeTargetId)?.type !== 'frame') delete object.prototypeTargetId;
        const op = { id: operationId, kind: 'create', object };
        const place = object.type === 'sticky' && object.frameParentId ? returningPlace(boardId, object, deletionRevision) : undefined;
        const revision = board.revision + 1;
        const time = revisionTime();
        const textFormat = boardRichText.readDeleted(boardId, deletionRevision, cutoff);
        const payload = signature({ ...op, restoredFromRevision: deletionRevision });
        const generation = statement.objectById.get(boardId, object.id).created_revision;
        let restored;
        try {
          boardRichText.withPermit(boardId, object.id, () => {
            const written = writeWithGrids(board, userId, place ? { ...op, gridPlace: place } : op, payload, revision, time, { verifiedRecovery: true, savedReturn: true });
            restored = tableSidecars.moveCells(boardId, object.id, generation, revision, written);
            boardRichText.write(boardId, object.id, revision, textFormat);
          });
        } catch (error) {
          if (error instanceof RequestError && error.code === 'object_not_found') {
            throw new RequestError(409, 'restore_dependency_missing', 'Récupérez d’abord le nœud parent de la carte mentale.');
          }
          throw error;
        }
        const { settled, tableFields: fields, tableTextFormat, returnedBackground, returnedStep } = restored ?? {};
        statement.updateRevision.run(settled?.at(-1)?.revision ?? revision, time, boardId);
        return { op, revision, userId, duplicate: false, ...(settled?.length && { settled }), ...(textFormat && { textFormat }),
          ...(returnedBackground && { returnedBackground }), ...(returnedStep && { returnedStep }),
          ...(fields && { tableFields: fields }), ...(tableTextFormat && { tableTextFormat }) };
      });
    },
    /** Vrai s’il reste sans doute des copies expirées. */
    pruneDeletedObjects() {
      const more = deletedObjects.prune(boardRichText.highlights.forgetDeleted);
      tableCopyRecovery.prune();
      presenterNotes.pruneCuts();
      if (stickyClearReactionBatchesEnabled) transaction(() => {
        if (reactionCompensationInstalled) createStickyReactionCompensation(db, { now: archiveNow }).prune();
      });
      return more;
    },
    createComment(boardId, userId, { text, objectId: askedPlace, parentId, mentions = [], mentionBoard = false, requestId }, principal, presentation) {
      return transaction(() => {
        if (presentation) requireCurrentSession(userId, presentation.sessionHash, Date.now());
        const board = requireBoardWithSso(boardId, userId, canComment, principal);
        let objectId = askedPlace;
        let id;
        if (presentation) {
          const { state, frame } = presentation.currentContext();
          const { host, scope } = state;
          try {
            const { user, hash } = host.session;
            requireCurrentSession(user.id, hash, Date.now());
            const hostBoard = requireBoardWithSso(boardId, user.id, canEdit, host.ssoPrincipal);
            if (hostBoard.draft_scope !== scope) throw forbidden();
          } catch (error) {
            if (!(error instanceof RequestError)) throw error;
            throw new RequestError(409, 'shared_presentation_host_unavailable', 'L’animation de cette présentation est terminée.');
          }
          if (privateWorkshop.isActive(boardId) || !presentationSequences.isLiveRootFrame(boardId, frame.id, frame.generation)) {
            throw new RequestError(409, 'shared_presentation_comments_unavailable', 'Les commentaires de la zone sont indisponibles.');
          }
          objectId = frame.id;
          // The same request can be acknowledged again without writing or broadcasting.
          const fingerprint = createHash('sha256').update(JSON.stringify([
            boardId, state.id, state.step, frame.id, frame.generation, userId, presentation.requestId,
          ])).digest('hex');
          id = 'presentation-' + fingerprint.slice(0, 32);
          const previous = statement.commentById.get(id, boardId);
          if (previous) {
            if (previous.user_id !== userId || previous.object_id !== objectId || previous.parent_id !== null
              || previous.comment_version !== 0 || previous.body !== text) {
              throw new RequestError(409, 'shared_presentation_comment_changed', 'Ce commentaire a déjà été envoyé ou modifié.');
            }
            return { comment: commentSummary(previous), duplicate: true };
          }
        } else if (requestId) {
          // Un envoi dont la réponse s’est perdue revient avec le même identifiant : son commentaire est déjà écrit.
          id = createHash('sha256').update(JSON.stringify([boardId, userId, requestId])).digest('hex')
            .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/u, '$1-$2-$3-$4-$5');
          const previous = statement.commentById.get(id, boardId);
          if (previous) {
            if (previous.parent_id !== parentId || !previous.edited_at && !previous.deleted_at && previous.body !== text) {
              throw new RequestError(409, 'comment_request_reused', 'Cet envoi porte déjà un autre commentaire.');
            }
            return { comment: commentSummary(previous), duplicate: true };
          }
        }
        let parent;
        if (parentId) {
          parent = statement.commentById.get(parentId, boardId);
          if (!parent) throw new RequestError(404, 'comment_not_found', 'Commentaire introuvable.');
          if (parent.deleted_at && !statement.commentHasReplies.get(boardId, parentId)) throw deletedComment();
          if (objectId !== null && !sameCommentPlace(objectId, parent.object_id)) {
            throw invalid('Une réponse garde la place de son fil.');
          }
          objectId = parent.object_id;
        } else requireCommentPlace(boardId, objectId);
        // Une mention refusée laisse sa place à l’avis de réponse, s’il est accepté.
        const withheld = [];
        const recipients = notifications.withoutRefused(notifications.recipientsFor(board, userId, { mentions, mentionBoard }, withheld));
        if (parent) commentFollows.notifyReply(boardId, parent, userId, recipients);
        else commentFollows.notifyRoot(boardId, userId, recipients);
        // Une personne qui suit le fil ou le tableau est prévenue à ce titre, comme pour tout commentaire.
        const unreached = withheld.filter(person => !recipients.has(person));
        id ??= randomUUID();
        statement.insertComment.run(id, boardId, objectId, parentId, userId, text, now());
        if (!parent) commentFollows.followOwn(boardId, id, userId);
        librarySearch.setComment(boardId, id, text);
        notifications.deliver(boardId, id, notifications.withoutRefused(recipients));
        return { comment: commentSummary(statement.commentById.get(id, boardId)), notificationRecipients: [...recipients.keys()],
          ...(unreached.length && { withheld: unreached }) };
      });
    },
    updateComment(boardId, userId, commentId, { text, expectedVersion }, principal) {
      return transaction(() => {
        requireBoardWithSso(boardId, userId, canComment, principal);
        const current = statement.commentById.get(commentId, boardId);
        if (!current) throw new RequestError(404, 'comment_not_found', 'Commentaire introuvable.');
        if (current.user_id !== userId) throw forbidden();
        const remove = text === null;
        if (current.deleted_at && !remove) return { comment: commentSummary(current), conflict: deletedComment() };
        if (!current.deleted_at && current.comment_version !== expectedVersion) {
          return { comment: commentSummary(current), conflict: changedComment() };
        }
        if (current.deleted_at || current.body === text) {
          return { comment: commentSummary(current), changed: false, notificationRecipients: [], followRecipients: [] };
        }

        const time = now();
        statement.setCommentBody.run(text ?? '', commentId, boardId);
        librarySearch.setComment(boardId, commentId, text);
        statement.setCommentRevision.run(commentId, expectedVersion + 1, remove ? current.edited_at : time, remove ? time : null);
        const notificationRecipients = notifications.commentRecipients(boardId, commentId, { remove });
        const followRecipients = remove && current.parent_id === null && !statement.commentHasReplies.get(boardId, commentId)
          ? commentFollows.discardRoot(boardId, commentId) : [];
        return { comment: commentSummary(statement.commentById.get(commentId, boardId)), changed: true, notificationRecipients, followRecipients };
      });
    },
    resolveComment(boardId, userId, commentId, resolved, principal) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, userId, canComment, principal);
        const comment = statement.commentById.get(commentId, boardId);
        if (!comment) throw new RequestError(404, 'comment_not_found', 'Commentaire introuvable.');
        if (!canEdit(board.role) && comment.user_id !== userId) throw forbidden();
        if (Boolean(comment.resolved) === resolved) return commentSummary(comment);
        statement.setCommentResolved.run(Number(resolved), commentId, boardId);
        statement.setCommentRevision.run(commentId, comment.comment_version + 1, comment.edited_at, comment.deleted_at);
        return commentSummary(statement.commentById.get(commentId, boardId));
      });
    },
    moveComment(boardId, userId, commentId, { place, expectedVersion }, principal) {
      return transaction(() => {
        const board = requireBoardWithSso(boardId, userId, canComment, principal);
        const root = statement.commentById.get(commentId, boardId);
        if (!root) throw new RequestError(404, 'comment_not_found', 'Commentaire introuvable.');
        if (!canEdit(board.role) && root.user_id !== userId) throw forbidden();
        if (root.parent_id !== null) throw invalid('Une réponse garde la place de son fil.');
        if (root.deleted_at && !statement.commentHasReplies.get(boardId, commentId)) {
          return { comment: commentSummary(root), conflict: deletedComment() };
        }
        if (root.object_id === place) return { comment: commentSummary(root), replies: [], changed: false };
        if (root.comment_version !== expectedVersion) return { comment: commentSummary(root), conflict: changedComment() };
        requireCommentPlace(boardId, place);
        const thread = statement.commentThread.all({ boardId, rootId: commentId });
        for (const { id, comment_version, edited_at, deleted_at } of thread) {
          statement.setCommentPlace.run(place, id, boardId);
          statement.setCommentRevision.run(id, comment_version + 1, edited_at, deleted_at);
        }
        return { comment: commentSummary(statement.commentById.get(commentId, boardId)), changed: true,
          replies: thread.filter(({ id }) => id !== commentId).map(({ id }) => commentSummary(statement.commentById.get(id, boardId))) };
      });
    },
  });
}
