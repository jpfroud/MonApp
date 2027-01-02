import { strictTransportSecurity } from './strict-transport.mjs';
import { sealedName } from './former-name.mjs';
import { errorName, placeLost } from './error-name.mjs';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessRequestDecision, accessRequestRole } from './access-requests.mjs';
import { profileInput } from './account-profile.mjs';
import { inviteeQuery, invitationId, invitationLifetime, isInvitationId } from './board-invitees.mjs';
import { votingAction, votingSessionId } from './voting.mjs';
import { activityAction, activityExportInput, activityHistoryQuery } from './activities.mjs';
import { presentationQuizAction, presentationQuizAudienceAction, presentationQuizQuery, presentationQuizUnavailable } from './presentation-quiz.mjs';
import { refuseFormerInstallation } from './former-installation.mjs';
import { formerCookies, isFormerPage, stopOnFormerSettings } from './former-name.mjs';
import { createPresentationQuizPublisher } from './presentation-quiz-publisher.mjs';
import { organizationActivityAudienceInput } from './organization-activity-audience.mjs';
import { administratorRoleInput, ownershipOfferInput } from './organization-administrators.mjs';
import { reactivationInput, suspensionInput } from './organization-suspensions.mjs';
import { organizationFilePolicyInput } from './organization-file-policy.mjs';
import { organizationMemberRulesInput } from './organization-member-rules.mjs';
import { httpsConfig, prepareHttps } from './https.mjs';
import { createAssistant } from './ai/assistant.mjs';
import { features as aiFeatures } from './ai/features.mjs';
import { aiReaches } from './ai/board-ai.mjs';
import { answerBoardAi } from './ai/board-ai-http.mjs';
import { organizationVisitorOptionsInput } from './organization-visitor-options.mjs';
import { organizationVisitorPolicyInput } from './organization-visitor-policy.mjs';
import { audienceAdvanceInput, audienceCodeInput, audienceCookie, audienceIssueInput, audienceRequestHash, audienceScope, createAudienceRateLimits } from './activity-audience-http.mjs';
import { createActivityWriteQueue, createBoardWriteQueues } from './activity-write-queue.mjs';
import { readAt, reads, visits } from './asker.mjs';
import { createAuth, passwordRegistrationOpen, publicSessionId, sessionCookieName, sessionQuery } from './auth.mjs';
import { boardAppearanceInput } from './board-appearance.mjs';
import { boardCanvasBoundsInput } from './board-canvas-bounds.mjs';
import { boardSettingsInput } from './board-settings.mjs';
import { archiveQuery } from './board-archive.mjs';
import { boardRetentionHoldInput, boardRetentionQuery } from './board-retention.mjs';
import { attachmentPagesBodyLimit, attachmentPagesInput } from './attachment-pages.mjs';
import { attachmentId, expiredFileBatch } from './board-attachments.mjs';
import { createTransferPlaces, sendSteadily, transferPace as defaultTransferPace } from './steady-transfers.mjs';
import { attachmentUploadInfo, attachmentVersion, attachmentWriteScope, createAttachmentTransfers, readAttachmentBytes, sendAttachment,
  attachmentPreviewLength, sendAttachmentPreview } from './board-attachments-http.mjs';
import { createTranscriber, transcriptionConfig } from './attachment-transcription.mjs';
import { attachmentTranscriptInput, attachmentTranscriptRemoval, transcriptBodyLimit } from './attachment-transcripts.mjs';
import { createBoardBatchImportExecutor } from './board-batch-import-executor.mjs';
import { boardBatchImportBodyLimit } from './board-batch-import-plan.mjs';
import { nativeArchiveCellFormats, nativeArchiveShapeLabels, requireImportAccount } from './board-import-input.mjs';
import { createBoardCreations } from './board-creations.mjs';
import { muralBoardBodyLimit, muralPlanBodyLimit, muralPlanInput, passIdentifier } from './mural/bulk-import-input.mjs';
import { nativeArchiveBatchFilename, nativeArchiveBatchForbidden, nativeArchiveBatchInput } from './native-archive-batch.mjs';
import { areaLayoutInput } from './area-layout-command.mjs';
import { gridAreaPlanInput, gridAreaRequestLimit } from './grid-area-command.mjs';
import { boardUpdateInput } from './board-details.mjs';
import { boardReadChangesQuery, boardReadGrantInput, boardReadPageQuery, delegatedBoardBearer } from './board-read-grants.mjs';
import { boardNoteGrantInput, delegatedNoteBearer, delegatedNoteChange, delegatedNoteInput } from './board-note-grants.mjs';
import { boardCoverBodyLimit, decodeBoardCoverBase64 } from './board-covers.mjs';
import { boardSpaceMoveInput } from './board-space-move.mjs';
import { sharedTableViewGeneration, sharedTableViewUpdate } from './board-table-shared-view.mjs';
import { latePrivateWriting } from './private-writing.mjs';
import { syncedTablePresentationInput } from './board-synced-table-presentations.mjs';
import { syncedCellLinkInput, syncedCopyInput, syncedCopyNavigationCursor, syncedTableEditBodyLimit, syncedTableEditInput } from './board-synced-copies.mjs';
import { createBoardVersionCaptureExecutor } from './board-version-capture.mjs';
import { commentMoveInput, commentPlaceInput } from './comment-places.mjs';
import { commentDeleteVersion, commentVersion } from './comment-revisions.mjs';
import { answerContentLibrary, isContentLibraryPath } from './content-library-http.mjs';
import { answerBoardTemplates, isBoardTemplatesPath } from './board-templates-http.mjs';
import { roomSettingsInput } from './room-notes.mjs';
import { createMutationRate } from './mutation-rate.mjs';
import { createSceneBudget } from './scene-budget.mjs';
import { scenePlacementBodyLimit, scenePlacementInput } from './scene-placement.mjs';
import { deletedObjectRestoreInput, historyBefore, historyFilter } from './deleted-objects.mjs';
import { createObjectActivityRateLimit, objectActivityQuery } from './object-activity.mjs';
import { documentSuggestionBodyLimit, documentSuggestionInput } from './document-suggestions.mjs';
import { facilitatorLockChange, requireFacilitatorLockPrincipal } from './facilitator-locks.mjs';
import { facilitatorLockBatchInput } from './facilitator-lock-batches.mjs';
import { stickyLockBatchInput } from './sticky-lock-batch.mjs';
import { stickyUnlockAllInput } from './sticky-unlock-all.mjs';
import { frameStageBodyLimit, frameStageRevealInput, frameStageSaveInput } from './frame-stages.mjs';
import { emojiDrawingsAnswer } from './emojis/drawings.mjs';
import { iconPathsAnswer } from './icons/http.mjs';
import { createLive, publicOperation } from './live.mjs';
import { freePresenceColor } from './presence-colors.mjs';
import { commentMentions, notificationChoiceInput, notificationQuery } from './notifications.mjs';
import { answerApplicationAdministration } from './application-administration-http.mjs';
import { spaceEntryInput, spaceOpeningInput, spaceRequestInput } from './space-openings.mjs';
import { noteClusterBodyLimit, noteClusterInput } from './note-clusters.mjs';
import { connectorStepInput } from './connector-step-receipts.mjs';
import { connectorAttachmentInput } from './connector-attachments.mjs';
import { createNoteKeywordExecutor } from './note-keyword-executor.mjs';
import { createOidc, oidcCallbackPath, oidcOptions } from './oidc.mjs';
import { callTurnCredentials } from './call-turn.mjs';
import { createBoardCallAdmissions } from './board-call-admissions.mjs';
import { callsLost, startBoardCallGroup } from './board-call-group-runtime.mjs';
import { boardCallSignalRoute } from './board-call-signal.mjs';
import { createBoardCallSignalGateway } from './board-call-signal-gateway.mjs';
import { organizationSsoProfileFingerprint } from './organization-sso-proof.mjs';
import { closedOrganizationReport, organizationSsoRuntimeEnabled } from './organization-sso-runtime.mjs';
import { auditChangesQuery, auditQuery } from './organization-audit.mjs';
import { guestForbidden, guestMay } from './organization-guests.mjs';
import { handoverInput, spaceRemovalInput } from './organization-departures.mjs';
import { discoveryReportQuery } from './organization-discovery-report.mjs';
import { completeSearchForms } from './library-search-completion.mjs';
import { runOrganizationDiscoverySchedule } from './organization-discovery-schedule-runner.mjs';
import { presentationSequenceBodyLimit, presentationSequenceInput } from './presentation-sequence.mjs';
import { presentationOutlineInput } from './presentation-outline.mjs';
import { outlineCoverInput } from './outline-covers.mjs';
import { outlineInstructionBodyLimit, outlineInstructionInput, outlineInstructionTarget } from './presentation-outline-instructions.mjs';
import { presenterNoteInput } from './presenter-notes.mjs';
import { facilitatorInput } from './facilitation.mjs';
import { generalAccessInput } from './general-access.mjs';
import { heldBodyLimit } from './private-held-content.mjs';
import { privateWorkshopAction } from './private-workshop.mjs';
import { createPublicIngress, encryptedOf, requireCanonicalOrigin } from './public-ingress.mjs';
import { createResponseProgress } from './response-progress.mjs';
import { createRoomChatHints, roomChatBodyLimit, roomChatInput, roomChatQuery } from './room-chat.mjs';
import { createScimHandler, scimOptions } from './scim-http.mjs';
import { startViewInput } from './start-view.mjs';
import { stickyReactionInput, stickyReactionNamesInput, stickyReactionToggleInput } from './sticky-reactions.mjs';
import { timelineMilestoneBodyLimit, timelineMilestonesInput } from './timeline-milestones.mjs';
import { createBoardDesks, deskCount, deskOptions } from './board-desks.mjs';
import { createPodEcho } from './pod-echo.mjs';
import { createClockWatch } from './clock-watch.mjs';
import { unknownSettings } from './known-settings.mjs';
import { pacedCleanup } from './paced-cleanup.mjs';
import { createVisitPlaces } from './visit-places.mjs';
import { createPodRelay, podBoard } from './pod-relay.mjs';
import { openPods, podSettings } from './pods.mjs';
import { createPodRights } from './pod-rights.mjs';
import { createLastingAnswers } from './lasting-answers.mjs';
import { confirmArchives, createBoardReads } from './board-reads.mjs';
import { createBoardRequests } from './board-requests.mjs';
import { noteClusters } from './desk-work.mjs';
import { configuredDatabase, databaseLinkLost, databaseTaken, isLeaseLost, openShared } from './database.mjs';
import { createStore } from './store.mjs';
import { answered } from './english.mjs';
import { askedLanguage, fallbackLanguage, fallbackLanguageCookie } from './language.mjs';
import { spoken } from './phrase.mjs';
import { createProcessKeys, processSecret } from './process-keys.mjs';
import { createSharedLimits } from './shared-limits.mjs';
import { searchFilter, searchTerms } from './library-search.mjs';
import { departureDelay, ignoredSwitches, listeningPort, startupFailure } from './startup.mjs';
import { previewShare } from './board-preview.mjs';
import { previousAsset, previousStaticRoot } from './previous-assets.mjs';
import { pageLanguage, withPageLanguage } from './board-words.mjs';
import { emailAddress, identifier, invalid, nameText, requiredText, RequestError, requireRecord } from './validation.mjs';
import { versionEmbedBearer, versionEmbedId, versionEmbedOrigin } from './version-embeds.mjs';
import { liveBoardEmbedOrigin } from './live-board-embeds.mjs';
import { networksOf } from './networks.mjs';
import { createBodyBudget, createEmbedAnswers, placeWith } from './embed-answers.mjs';
import { createPassphraseTries } from './passphrase-tries.mjs';
import { createVisitorRateLimits, visitorBasicShapesCapability, visitorBoardVersion, visitorConnectorsCapability, visitorConnectorStylesCapability,
  visitorCookie, visitorEntryCookies, visitorLinkCheck, visitorEditsCapability, visitorWideProjectionCapability, visitorFreeTextCapability, visitorFreeTextStyleCapability, visitorStickyTagsHistoryCapability, visitorStickyTagsCapability, visitorStickyStrokeCapability, visitorStickyStrokeHistoryCapability, visitorStickyStrokeWidthCapability, visitorStickyStrokeWidthHistoryCapability, visitorStickyShapeCapability, visitorStickyShapeHistoryCapability, visitorLinkCapacityCapability, visitorLinkChange, visitorLinkIssue, visitorLinkOrigin, visitorLinkPin,
  visitorLinkRedemption, visitorNoteRemovalCapability, visitorPassphraseRequired, visitorPenCapability, visitorRoundNotesCapability,
  visitorScopePin, visitorSessionHash, visitorShapeColorsCapability, visitHolds, expiredLinkBatch } from './visitor-links.mjs';
import { createReadTurns } from './read-turns.mjs';
import { createVisitorLive, visitorProjectionChannel } from './visitor-live.mjs';
import { createVisitorAnimators } from './visitor-animators.mjs';
import { createVisitorPresence } from './visitor-presence.mjs';
import { createVisitorAudience } from './visitor-audience.mjs';
import { createVisitorCommentLive } from './visitor-comment-live.mjs';
import { visitorCommentQuery } from './visitor-comment-input.mjs';
import { visitorCommentInput } from './visitor-comments.mjs';
import { isVisitorEdit, visitorEditBodyLimit, visitorEditInput } from './visitor-board-edits.mjs';
import { visitorNoteOperation } from './visitor-note-operations.mjs';
import { createVisitorPasswordVerifier } from './visitor-passwords.mjs';
import { workshopAction } from './workshop.mjs';
import { hiddenToolsInput, workshopShapeBatchInput, workshopShapeCopyInput, workshopToolsInput, workshopToolsProjection } from './workshop-tools.mjs';
import { objectConversionBatchInput, objectConversionInput } from './board-object-conversion.mjs';

const defaultStaticDir = fileURLToPath(new URL('../dist/', import.meta.url));
const bodyLimit = 32 * 1024;
const roles = new Set(['editor', 'viewer', 'commenter']);
const inviteLifetime = 24 * 60 * 60 * 1000;

function inviteDigest(token) {
  return createHash('sha256').update(token).digest('hex');
}
const organizationInviteDigest = (token) => createHash('sha256').update(`${sealedName}:organization-invite:`).update(token).digest('hex');
const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'], ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'], ['.png', 'image/png'],
  ['.webp', 'image/webp'], ['.jpg', 'image/jpeg'], ['.ico', 'image/x-icon'], ['.woff2', 'font/woff2'], ['.ttf', 'font/ttf'],
]);

function json(response, status, data, place) {
  const payload = JSON.stringify(data);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  if (place) sendSteadily(response, payload, place);
  else response.end(payload);
}

function organizationMemberPrincipal(request, user, sessionHash, { requireAccountPin = false } = {}) {
  const pins = request.headersDistinct['x-canevif-account'];
  return { kind: 'member', accountId: user.id, sessionHash, accountPins: pins ?? (requireAccountPin ? [] : undefined) };
}

/** Une page ouverte ne modifie pas l’espace au nom du compte qui l’a remplacée. Quand plusieurs personnes administrent, toute écriture nomme le compte affiché. */
function administrationPrincipal(request, user, sessionHash, { pinRequired = false, ...options } = {}) {
  const principal = organizationMemberPrincipal(request, user, sessionHash, options);
  const pins = request.headersDistinct['x-canevif-account'];
  if (request.method !== 'GET' && (pins || pinRequired) && (pins?.length !== 1 || pins[0] !== user.id)) {
    throw new RequestError(403, 'administration_account_changed', 'Rouvrez l’administration avec le compte actif.');
  }
  return principal;
}

/** Quitter ou supprimer engage le compte affiché : son en-tête est exigé, même pour l’aperçu. */
function departurePrincipal(request, user, sessionHash) {
  const principal = organizationMemberPrincipal(request, user, sessionHash, { requireAccountPin: true });
  if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
    throw new RequestError(403, 'membership_account_changed', 'Le compte actif a changé. Rouvrez cette page pour continuer.');
  }
  return principal;
}

/** Son propre compte : l’en-tête évite qu’une page ouverte change celui qui l’a remplacé. */
/** Une identité associée depuis moins longtemps se signale à la personne. */
const identityNoticePeriod = 30 * 24 * 60 * 60 * 1000;

function accountPrincipal(request, user, sessionHash) {
  const principal = organizationMemberPrincipal(request, user, sessionHash, { requireAccountPin: true });
  if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
    throw new RequestError(403, 'account_changed', 'Le compte actif a changé. Rouvrez votre profil.');
  }
  return principal;
}

function notificationPrincipal(request, user, sessionHash) {
  const principal = organizationMemberPrincipal(request, user, sessionHash);
  const pins = principal.accountPins;
  if (pins && (pins.length !== 1 || pins[0] !== user.id)) {
    throw new RequestError(403, 'notification_account_changed', 'Rouvrez l’activité avec le compte actif.');
  }
  return principal;
}

/** Une invitation lue ou acceptée au nom du compte affiché ne sert pas celui qui l’a remplacé dans un autre onglet. */
function invitationPrincipal(request, user, sessionHash, options) {
  const principal = organizationMemberPrincipal(request, user, sessionHash, options);
  const pins = principal.accountPins;
  if (pins && (pins.length !== 1 || pins[0] !== user.id)) {
    throw new RequestError(403, 'invitation_account_changed', 'Le compte actif a changé. Rouvrez l’invitation avec le compte voulu.');
  }
  return principal;
}

function requireBoardAccount({ accountPins }, userId) {
  if (accountPins?.length !== 1 || accountPins[0] !== userId) {
    throw new RequestError(403, 'board_account_changed', 'Rouvrez le tableau avec le compte actif.');
  }
}

function requireVisitorCommentAccount(request, userId) {
  const pins = request.headersDistinct['x-canevif-account'];
  if (pins?.length !== 1 || pins[0] !== userId) {
    throw new RequestError(403, 'visitor_comment_account_changed', 'Rouvrez le tableau avec le compte actif.');
  }
}

function failNotFound() {
  throw new RequestError(404, 'not_found', 'Ressource introuvable.');
}

/** Le chemin que lira la route : « /./api/… » et une adresse entière y mènent aussi. Vide si l’adresse est illisible. */
function addressOf(request) {
  try { return new URL(request.url, 'http://canevif.local').pathname; } catch { return ''; }
}

function requestUrl(request) {
  try { return new URL(request.url, 'http://canevif.local'); } catch { throw invalid('Adresse de requête invalide.'); }
}

function requireVersionAccount(request, userId) {
  const pins = request.headersDistinct['x-canevif-account'];
  if (pins?.length !== 1 || pins[0] !== userId) {
    throw new RequestError(403, 'version_account_changed', 'Le compte actif a changé. Rouvrez la version.');
  }
}

function segment(value) {
  try { return identifier(decodeURIComponent(value)); } catch { throw invalid('Identifiant invalide.'); }
}

/**
 * À plusieurs pods, ce qu’une visite demande à son tableau se sert dans le pod qui le tient : lui seul sait quels sous-groupes sont en cours et ce qu’une
 * présentation cache. Ouvrir ou quitter une visite, et le public d’une activité, ne dépendent que de la base : chaque pod y répond.
 */
const linkedCopyPath = /^\/api\/boards\/[^/]+\/synced-copies\/([^/]+)$/u;
const visitedPath = /^\/api\/visitors\/(?:board|notes|voting|presentation|comments|live)(?:\/|$)/u;

async function readJson(request, optional = false, maximum = bodyLimit, transfer = false, place) {
  const contentLength = request.headers['content-length'];
  const hasBody = Number(contentLength) > 0 || Boolean(request.headers['transfer-encoding']);
  if (!hasBody && optional) return {};
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'unsupported_media_type', 'Les données doivent être au format JSON.');
  }
  const tooLarge = () => new RequestError(413, 'body_too_large', 'Requête trop volumineuse.');
  if (Number(contentLength) > maximum) throw tooLarge();
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maximum) throw tooLarge();
    chunks.push(chunk);
    place?.moved(chunk.length);
  }
  if (transfer) {
    // Own the backing store so transferring it never exposes unrelated Buffer slab bytes.
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes.buffer;
  }
  try { return requireRecord(JSON.parse(Buffer.concat(chunks, length).toString('utf8'))); } catch { throw invalid('Données JSON invalides.'); }
}

/** Une page d’avant refuserait un format surligné : seule celle qui l’annonce le reçoit. */
const readsHighlights = request => {
  const support = request.headersDistinct['x-canevif-text-highlights'];
  return support?.length === 1 && support[0] === '1';
};

function libraryPrincipal(request, user, hash) {
  const principal = organizationMemberPrincipal(request, user, hash);
  const pins = principal.accountPins;
  if (pins && (pins.length !== 1 || pins[0] !== user.id)) {
    throw new RequestError(403, 'library_account_changed', 'Le compte actif a changé. Rouvrez la bibliothèque avec ce compte.');
  }
  return principal;
}

/** Les liaisons en direct partent vers cette même adresse, et aucune autre. Un navigateur ancien ne les compte pas dans « 'self' ». */
function liveSources(request) {
  const { host } = request.headers;
  return /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/iu.test(host ?? '') ? ` ws://${host} wss://${host}` : '';
}

async function fileInfo(path) {
  try {
    const info = await stat(path);
    return info.isFile() ? info : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'ENAMETOOLONG') return null;
    throw error;
  }
}

/** Le fichier et la réponse se ferment ensemble, envoi fini ou interrompu. */
function sendFile(path, response) { pipeline(createReadStream(path), response, () => {}); }

async function serveStatic(request, response, url, root, memberPage, { defaultLanguage, secureCookies, previousRoot } = {}) {
  if (!root || (request.method !== 'GET' && request.method !== 'HEAD')) return failNotFound();
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return failNotFound(); }
  if (pathname.includes('\\') || pathname.includes('\0')) return failNotFound();
  let path = resolve(root, `.${pathname}`);
  if (path !== root && !path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)) return failNotFound();
  let info = await fileInfo(path);
  if (!info && previousRoot) {
    const previous = previousAsset(previousRoot, pathname);
    const found = previous && await fileInfo(previous);
    if (found) [path, info] = [previous, found];
  }
  if (!info && (!extname(pathname) || request.headers.accept?.includes('text/html'))) {
    path = resolve(root, 'index.html');
    info = await fileInfo(path);
  }
  if (!info) return failNotFound();
  const ext = extname(path);
  response.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", `connect-src 'self'${liveSources(request)}`, "object-src 'none'",
    ...(memberPage ? ['media-src blob:'] : []),
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
  ].join('; '));
  // Un repli retiré par l’exploitation s’efface aussi des navigateurs qui le gardaient.
  if (ext === '.html' && (defaultLanguage || request.headers.cookie?.includes('canevif_fallback_language='))) response.setHeader('Set-Cookie', fallbackLanguageCookie(defaultLanguage, secureCookies));
  response.writeHead(200, {
    'Content-Type': mimeTypes.get(ext) ?? 'application/octet-stream', 'Content-Length': info.size,
    'Cache-Control': /[/\\]assets[/\\]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (request.method === 'HEAD') response.end();
  else sendFile(path, response);
}

export function createCanevifServer({
  dbPath = configuredDatabase(), staticDir = defaultStaticDir, previousStaticDir = process.env.CANEVIF_PREVIOUS_STATIC,
  secureCookies = process.env.CANEVIF_SECURE_COOKIES === '1', authRateLimit = true, oidcTest, transcriptionTest, aiOptions, versionOptions, archiveOptions, deletedObjectOptions,
  sharedPresentationOptions, discoveryScheduleOptions, searchFormsOptions, batchImportExecutor = createBoardBatchImportExecutor(), batchImportStageOptions, boardReadGrantNow, boardNoteGrantNow,
  groupCanvasWrites, answerLimits, groupCallTest, groupCallRuntime, onDatabaseTaken, https, podEnv, podLimits, transferPace,
  mindMapBranchStyles = process.env.CANEVIF_MIND_MAP_BRANCH_STYLES === '1',
  generalAccessAccounts = process.env.CANEVIF_GENERAL_ACCESS_ACCOUNTS === '1',
  passwordRegistration = passwordRegistrationOpen(oidcTest?.env ?? process.env),
} = {}) {
  const env = oidcTest?.env ?? process.env;
  const defaultLanguage = fallbackLanguage(env);
  let maintenance = true;
  const canvasWriteBatching = groupCanvasWrites ?? (env.CANEVIF_CANVAS_WRITE_BATCHING !== '0');
  const ingress = createPublicIngress(env);
  const answers = createResponseProgress({ ...answerLimits, owner(request) {
    // La session seule, jamais l’en-tête entier : un témoin de plus ne donne pas une part de plus.
    // Un visiteur garde un témoin par lien : c’est sa visite, et non un témoin qu’il pourrait omettre ou inventer, qui compte.
    if (addressOf(request).startsWith('/api/visitors/')) return visitorSessionHash(request);
    const name = `${sessionCookieName(secureCookies || encryptedOf(request))}=`;
    return request.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(name));
  } });
  const hasPublicOrigin = Boolean(env.CANEVIF_PUBLIC_ORIGIN);
  const strictTransport = strictTransportSecurity(env);
  const allowsBoardReadGrants = hasPublicOrigin
    ? request => secureCookies && ingress.allowsHost(request)
    : ingress.allowsLoopback;
  const allowsBoardNoteGrants = env.CANEVIF_BOARD_NOTE_API === '1' ? allowsBoardReadGrants : undefined;
  if (allowsBoardNoteGrants && hasPublicOrigin && !secureCookies) {
    throw new Error('CANEVIF_BOARD_NOTE_API needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1.');
  }
  const noteApiOrigin = allowsBoardNoteGrants && hasPublicOrigin ? new URL(env.CANEVIF_PUBLIC_ORIGIN).origin : null;
  const callsEnabled = env.CANEVIF_BOARD_CALLS === '1';
  const allowsCalls = callsEnabled || groupCallRuntime ? (hasPublicOrigin ? ingress.allowsHost : ingress.allowsLoopback) : undefined;
  if (callsEnabled && hasPublicOrigin && !secureCookies) {
    throw new Error('CANEVIF_BOARD_CALLS needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1.');
  }
  if (groupCallTest && (!allowsCalls || !hasPublicOrigin || !secureCookies || !groupCallTest.groupRelay)) {
    throw new Error('Group call tests need an injected relay and a canonical HTTPS origin with secure cookies');
  }
  const groupAdapter = groupCallRuntime?.adapter ?? groupCallTest;
  const groupSignalOptions = groupAdapter?.signal;
  if (groupSignalOptions && (typeof groupSignalOptions.tokens?.issueParticipant !== 'function'
    || typeof groupSignalOptions.tokens?.verifyParticipant !== 'function')) {
    throw new Error('Group signal tests need an injected participant token issuer and verifier');
  }
  const setScreenSources = groupAdapter?.setScreenSources;
  if (setScreenSources !== undefined && (!groupSignalOptions || typeof setScreenSources !== 'function')) {
    throw new Error('Group screen tests need live signal checks and a private media source control');
  }
  const groupSignals = groupSignalOptions && createBoardCallSignalGateway({
    publicOrigin: env.CANEVIF_PUBLIC_ORIGIN, relayOrigin: groupSignalOptions.relayOrigin,
    verifyMediaToken: token => groupSignalOptions.tokens.verifyParticipant(token),
    resolveAdmission(request, scope) {
      const session = auth.readSession(request);
      if (!session) return null;
      const admission = live.resolveGroupAdmission({ ...scope, accountId: session.user.id, sessionId: session.hash });
      return admission ? { admission, roomName: scope.roomName } : null;
    },
    isCurrentAdmission(admission, scope) {
      return live.resolveGroupAdmission({ ...scope, accountId: admission.accountId, sessionId: admission.sessionId }) === admission;
    },
    ...(setScreenSources && {
      allowNewTransport: admission => live.allowNewGroupScreenTransport(admission),
      onEstablishedTransportLost: (admission, transport) => live.groupScreenTransportLost(admission, transport),
    }),
  });
  const groupCalls = groupAdapter && { createGroupAdmissions: createBoardCallAdmissions, groupRelay: groupAdapter.groupRelay,
    confirmGroupCutoff: groupAdapter.confirmGroupCutoff, onGroupAdmissionClosed: admission => groupSignals?.fence(admission),
    ...(groupSignalOptions && { signalUrl: new URL('/signal', env.CANEVIF_PUBLIC_ORIGIN).href.replace(/^https:/u, 'wss:'),
      issueParticipant: parameters => groupSignalOptions.tokens.issueParticipant(parameters) }),
    ...(setScreenSources && { groupScreens: { setSources: setScreenSources,
      establishedTransportFor: admission => groupSignals.establishedTransportFor(admission) } }) };
  const issueTurnCredentials = allowsCalls && !groupCallRuntime ? callTurnCredentials(env) : undefined;
  const allowsRecording = env.CANEVIF_BOARD_RECORDING === '1' ? hasPublicOrigin ? ingress.allowsHost : ingress.allowsLoopback : undefined;
  if (allowsRecording && hasPublicOrigin && !secureCookies) {
    throw new Error('CANEVIF_BOARD_RECORDING needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1.');
  }
  const transcriber = transcriptionTest ?? createTranscriber(transcriptionConfig(env));
  const allowsTranscription = transcriber.enabled ? hasPublicOrigin ? ingress.allowsHost : ingress.allowsLoopback : undefined;
  if (allowsTranscription && hasPublicOrigin && !secureCookies) {
    throw new Error('CANEVIF_TRANSCRIPTION_CONFIG needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1.');
  }
  const oidcConfig = oidcOptions(env, secureCookies, oidcTest);
  const organizationSsoNow = oidcConfig?.now ?? Date.now;
  function setSyncedCopyLease(response, lease) {
    if (!lease) return;
    const remaining = Math.floor(lease.validUntil - organizationSsoNow());
    if (remaining <= 0) throw new RequestError(403, 'organization_sso_required',
      'Vérifiez votre identité d’organisation pour accéder à cette ressource.');
    response.setHeader('X-Canevif-View-Lease-Ms', String(remaining));
  }
  const organizationSsoProfile = oidcConfig && {
    issuer: oidcConfig.issuer,
    fingerprint: organizationSsoProfileFingerprint({
      publicOrigin: oidcConfig.publicOrigin.origin, issuer: oidcConfig.issuer, clientId: oidcConfig.clientId,
    }),
  };
  const organizationSsoRuntime = organizationSsoRuntimeEnabled(env, organizationSsoProfile);
  const scimConfig = scimOptions(env, secureCookies, oidcConfig);
  const visitorOrigin = visitorLinkOrigin(env, secureCookies);
  const visitorContributionEnabled = visitorOrigin !== null && env.CANEVIF_VISITOR_CONTRIBUTION === '1';
  const visitorHistoryV13StylesEnabled = visitorContributionEnabled && env.CANEVIF_VISITOR_HISTORY_V13_STYLES === '1';
  const versionEmbedsOrigin = versionEmbedOrigin(env, secureCookies);
  const liveBoardEmbedsOrigin = liveBoardEmbedOrigin(env, secureCookies);
  const audienceEnabled = env.CANEVIF_ACTIVITY_AUDIENCE === '1';
  const audienceQuizRankingEnabled = env.CANEVIF_AUDIENCE_QUIZ_RANKING === '1';
  if (audienceQuizRankingEnabled && !audienceEnabled) {
    throw new Error('CANEVIF_AUDIENCE_QUIZ_RANKING needs CANEVIF_ACTIVITY_AUDIENCE.');
  }
  if (audienceEnabled && (!secureCookies || !hasPublicOrigin)) {
    throw new Error('CANEVIF_ACTIVITY_AUDIENCE needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1.');
  }
  const audienceOrigin = audienceEnabled ? new URL(env.CANEVIF_PUBLIC_ORIGIN).origin : null;
  const directoryScope = scimConfig && { id: scimConfig.id, organizationId: scimConfig.organizationId, oidcIssuer: scimConfig.oidcIssuer };
  const keywordExecutor = createNoteKeywordExecutor();
  const publishComments = (boardId, comments) => { for (const comment of comments) live.broadcastContribution(boardId, { type: 'comment', comment }); };
  // Plusieurs pods (pods.mjs) : sans réglage, `pods` est vide et ce processus sert seul, comme toujours.
  const podSetting = podSettings(podEnv ?? env);
  /** Les mêmes règles pour le stockage de ce fil et pour celui des postes. */
  const storeRules = {
    // À plusieurs pods, chacun doit relire ce que signe un autre.
    processSecret: processSecret(env, { required: Boolean(podSetting) }),
    mindMapBranchStyles, stickyReactionNames: env.CANEVIF_STICKY_REACTION_NAMES !== '0',
    generalAccessAccounts,
    visitorLinksEnabled: visitorOrigin !== null, visitorContributionEnabled, visitorHistoryV13StylesEnabled, activityAudienceEnabled: audienceEnabled, audienceQuizRankingEnabled,
    directoryScope, versionEmbedsOrigin, liveBoardEmbedsOrigin,
    discoveryScheduleNow: discoveryScheduleOptions?.now,
    batchImportStageOptions, boardReadGrantNow, boardNoteGrantNow, boardNoteGrantsEnabled: Boolean(allowsBoardNoteGrants),
    organizationSsoProfile, organizationSsoNow: oidcConfig?.now,
    organizationSsoRuntime, allowOrganizationSsoPolicySlice: oidcTest?.allowOrganizationSsoPolicySlice === true,
  };
  let desks, live, podRelay, podRights;
  // Le média d’un appel de groupe et ses admissions vivent dans un seul processus.
  if (podSetting && groupAdapter) throw Object.assign(new Error('CANEVIF_POD_PORT: group calls do not work with several pods yet.'), { code: 'pods_refused' });
  const pods = podSetting && openPods(dbPath, podSetting, { onFailed: error => onDatabaseTaken?.(error) });
  /** Les tâches de fond communes ne tournent que sur un pod. */
  const tends = () => (!pods || pods.tends()) && clockAgrees();
  const store = createStore(dbPath, versionOptions, archiveOptions, deletedObjectOptions, {
    ...storeRules, publishComments, fence: pods?.fence,
    visitorBreakoutActive: boardId => live.hasActiveBreakout(boardId),
    discoveryScanExecutor: discoveryScheduleOptions?.executor, keywordPlanner: keywordExecutor,
    onPassages: passages => desks?.tell([['passages', passages]]), onRestoredCovers: boardId => desks?.tell([['covers', boardId]]),
    onObjectsForgotten(boardId) { desks?.tell([['objects', boardId]]); live?.forgetScene(boardId); },
  });
  const clockAgrees = createClockWatch(store.clockGap);
  desks = createBoardDesks({
    store, dbPath, options: deskOptions([versionOptions, archiveOptions, deletedObjectOptions, storeRules]), count: deskCount(env), publishComments,
    forgetScene: boardId => live.forgetScene(boardId),
    onLost: error => databaseLost(error), pods,
  });
  if (pods) store.onPodNews(pods.wake);
  // Un nombre, jamais une adresse.
  const unproven = oidcConfig?.autoLogin ? store.unprovenAddresses.count() : 0;
  if (unproven) console.error(`Canevif sign-in: ${unproven} password account(s) hold an address that nothing proves; the person who owns it could not sign in through the organization. List and release them: docs/operations/sso-installation.md`
    + (passwordRegistration ? '. Password registration is still open: close it with CANEVIF_PASSWORD_REGISTRATION=0.' : ''));
  for (const closed of store.closedOrganizations) console.error(closedOrganizationReport(closed));
  const versionCapture = dbPath === ':memory:' ? null : (versionOptions?.captureExecutor ?? createBoardVersionCaptureExecutor(dbPath));
  const sharedState = openShared(dbPath);
  const sharedLimits = createSharedLimits({ state: sharedState, secret: createProcessKeys(storeRules.processSecret)('limits') });
  const assistant = createAssistant(aiOptions?.env ?? env, { ...aiOptions, ...pods && { limits: sharedLimits } });
  if (assistant.config.problems.length) console.error('Canevif AI: incomplete settings, run node server/ai/check.mjs');
  if (assistant.enabled && !assistant.offer.personalBoards && !assistant.offer.spaces?.length) console.error('Canevif AI: CANEVIF_AI_PERSONAL_BOARDS=0 without CANEVIF_AI_SPACES, AI is closed everywhere. Name the allowed workspaces in CANEVIF_AI_SPACES.');
  const auth = createAuth(store, { secureCookies, authRateLimit, limits: sharedLimits, clientAddress: ingress.clientAddress, passwordRegistration,
    deviceKey: createProcessKeys(storeRules.processSecret)('known-device'), formerCookie: Boolean(pods) });
  /** Vrai si une ligne vient de s’écrire. Un téléchargement que le journal de l’espace ne peut pas noter ne part pas, et la page dit quoi faire. */
  function recordExport(boardIds, userId) {
    try { return store.recordExport(boardIds, userId); } catch (error) {
      if (error instanceof RequestError || placeLost(error)) throw error;
      if (isLeaseLost(error)) pods?.doubt();
      console.error('Canevif export record:', errorName(error));
      throw Object.assign(new RequestError(503, 'export_unrecorded', 'Ce téléchargement n’a pas pu être noté dans le journal de l’espace : rien n’est parti. Réessayez dans un instant.'), { retryAfter: 1 });
    }
  }
  const nativeArchivePlaces = createTransferPlaces({ account: 1, total: 6,
    busy: () => new RequestError(429, 'native_archive_batch_busy', 'Un téléchargement est en cours. Réessayez dans un instant.') });
  // Ce que le public a déjà envoyé passe avant ce qu’une personne qui anime décide ensuite.
  const commitActivities = (...asked) => { boardRequests.flushGuests(); return store.commitActivityRequests(...asked); };
  const activityWrites = pods ? createBoardWriteQueues(commitActivities, { boardOf: pods.fence.board, guard: pods.guard })
    : createActivityWriteQueue(commitActivities);
  const quizPublisher = dbPath === ':memory:' ? null : createPresentationQuizPublisher({
    databasePath: dbPath, store: store.presentationQuizzes,
    // Les réponses déjà reçues comptent : elles s’enregistrent avant le relevé.
    queue: { write: activityWrites.write, flush() { activityWrites.flush(); if (boardRequests.flushGuests() && desks.parallel) desks.settle(); } },
    report: phase => console.error('Canevif quiz publication cleanup:', phase), enter: pods?.enter,
  });
  const oidc = createOidc(oidcConfig, auth, store, sharedState, createProcessKeys(storeRules.processSecret)('oidc-start'));
  const visitorComments = createVisitorCommentLive();
  const withinBudget = createSceneBudget();
  // Chaque commentaire part à toute la salle et revient à chaque ouverture ; une version ou un contenu gardé se relit en entier.
  const commentRate = createMutationRate({ limit: 120, window: 60_000, maxUsers: 10_000, message: 'Trop de commentaires en peu de temps. Réessayez dans une minute.' });
  const refusedReads = () => new RequestError(429, 'rate_limited', 'Trop de lectures en peu de temps. Réessayez dans une minute.');
  const heavyReads = sharedLimits.budget('heavy-reads', { most: 120, window: 60_000, refuse: refusedReads });
  // Une page relit ses derniers éditeurs à chaque modification du tableau, quelques fois par seconde au plus.
  const editorReads = sharedLimits.budget('editor-reads', { most: 900, window: 60_000, refuse: refusedReads });
  // Parcourir toute la bibliothèque relit chaque modèle livré, déjà en mémoire : une limite à part, plus large.
  const deliveredReads = sharedLimits.budget('delivered-template-reads', { most: 900, window: 60_000, refuse: refusedReads });
  const searches = sharedLimits.budget('searches', { most: 20, window: 10_000, refuse: () => new RequestError(429, 'rate_limited', 'Patientez avant de relancer la recherche.') });
  // En millisecondes de préparation : un aperçu déjà prêt ne coûte rien.
  const previews = sharedLimits.budget('previews', { most: previewShare.time, window: previewShare.window, refuse: () => new RequestError(429, 'rate_limited', 'Patientez avant de relire les aperçus des tableaux.') });
  const templateRate = createMutationRate({ limit: 120, window: 60_000, maxUsers: 10_000, message: 'Trop de demandes sur les modèles en peu de temps. Réessayez dans une minute.' });
  const roomRate = createMutationRate({ limit: 120, window: 60_000, maxUsers: 10_000, message: 'Trop de demandes sur les salons en peu de temps. Réessayez dans une minute.' });
  const visitorPresence = visitorContributionEnabled ? createVisitorPresence({ colorOf: freePresenceColor, suspended: store.privateWorkshop.isActive, revision: store.boardRevision,
    paused: boardId => store.privateWorkshop.isActive(boardId) || store.voting.isOpen(boardId), timer: store.workshop.liveTimer, theme: boardId => store.boardSettings.read(boardId).avatars,
    report: error => console.error('Canevif visitor presence:', errorName(error)) }) : undefined;
  const visitorAudience = visitorContributionEnabled ? createVisitorAudience({ timer: store.workshop.liveTimer, hides: store.presentationOutline.hides,
    report: error => console.error('Canevif visitor audience:', errorName(error)) }) : undefined;
  const visitorAnimators = visitorContributionEnabled ? createVisitorAnimators({ allowed: boardId => store.boardSettings.read(boardId).animatorsShown,
    paused: boardId => store.privateWorkshop.isActive(boardId) || store.voting.isOpen(boardId),
    report: error => console.error('Canevif visitor animators:', errorName(error)) }) : undefined;
  live = createLive(store, auth, { ...versionOptions, captureExecutor: versionCapture, maintenanceAllowed: () => maintenance, tends }, ingress.allowsOrigin, allowsCalls,
    sharedPresentationOptions, oidcConfig?.now, issueTurnCredentials, allowsBoardNoteGrants, canvasWriteBatching, groupCalls, visitorComments, visitorPresence, visitorAudience, commentRate, desks, pods, () => podRelay, () => podRights?.epoch() ?? 0);
  visitorAnimators?.connect(live.animatorsRoom);
  const boardRequests = createBoardRequests({ desks, lead: live.leadWrites, voters: live.voters, reaches: store.reaches });
  const creating = createBoardCreations({ desks, lead: live.leadWrites, told: boardRequests.told });
  const inboxTurn = createReadTurns();
  const creationBodies = createTransferPlaces({ account: 4, total: Infinity,
    busy: () => new RequestError(429, 'rate_limited', 'Plusieurs contenus sont déjà en route. Réessayez dans une minute.'), pace: { ...defaultTransferPace, bytesPerSecond: 16 * 1024, ...transferPace } });
  /** La taille annoncée réserve la mémoire de tous : un envoi arrêté, ou presque, rend sa place. Un gros import par une liaison lente aboutit. */
  async function readCreation(request, userId, maximum) {
    const place = creationBodies(userId);
    place.cutWith(() => request.destroy());
    try { return await readJson(request, false, maximum, true, place); } finally { place(); }
  }
  const readBoard = createBoardReads({ store, desks, epoch: () => podRights?.withdrawn() ?? 0 });
  // Le stockage garde aussi cette borne, mais chaque poste compte pour lui.
  const timerRate = createMutationRate({ limit: 60, window: 10_000, maxUsers: 10_000, message: 'Trop de commandes d’atelier à la suite. Réessayez dans un instant.' });
  let probeRefused = false;
  let ending = false; // L’arrêt voulu coupe aussi le relais : ce n’est pas une panne.
  groupCallRuntime?.onUnavailable(() => { live.groupRelayUnavailable(); if (!ending) console.error(callsLost(env)); });
  groupCallRuntime?.onAvailable?.(live.groupRelayAvailable);
  const scim = createScimHandler(scimConfig, {
    directory: store.scimDirectory, groups: store.scimGroups, allowsOrigin: ingress.allowsOrigin, endSessions, publishGroupAccess,
  });
  const chatHints = createRoomChatHints(boardId => live.broadcastContribution(boardId, { type: 'room-chat-changed' }));
  const reserveAttachmentTransfer = createAttachmentTransfers();
  const transferShare = boardId => store.organizations.organizationOfBoard(boardId);
  const cleans = () => maintenance && tends();
  const sessionFailed = error => console.error('Canevif session cleanup:', errorName(error), error.errcode ?? '');
  const expiredSessions = pacedCleanup(auth.cleanup, { parts: 80, allowed: cleans, report: sessionFailed });
  const sessionCleanup = setInterval(() => {
    if (!maintenance) return;
    expiredSessions.run();
    Promise.all([sharedLimits.sweep(), oidc.cleanup()]).catch(sessionFailed);
  }, 25_000).unref();
  const expiredFiles = pacedCleanup(() => store.attachments.pruneExpired() >= expiredFileBatch,
    { allowed: cleans, report: error => console.error('Canevif attachment cleanup:', errorName(error)) });
  const attachmentCleanup = setInterval(() => {
    expiredFiles.run();
    if (!cleans()) return;
    try { store.liveWorkshops.sweep(); } catch (error) { console.error('Canevif live workshop cleanup:', errorName(error)); }
  }, 60_000).unref();
  // La page construite change de contenu à chaque version : elle la nomme.
  let builtPage = '';
  try { builtPage = createHash('sha256').update(readFileSync(resolve(staticDir, 'index.html'))).digest('hex').slice(0, 16); }
  catch (error) { if (staticDir && error.code !== 'ENOENT') throw error; }
  const searchForms = completeSearchForms(limit => store.completeSearchForms(limit, builtPage), { tends: () => maintenance && tends(), ...searchFormsOptions });
  const batchImportLifetime = new AbortController();
  const batchImportCleanup = setInterval(() => {
    if (!maintenance || !tends()) return;
    try { store.pruneExpiredBoardBatchImports(); } catch (error) { console.error('Canevif import cleanup:', errorName(error)); }
  }, 1000).unref();
  const staticRoot = staticDir ? resolve(staticDir) : null;
  const previousRoot = previousStaticRoot(previousStaticDir);
  const limitVisitors = visitorOrigin ? createVisitorRateLimits(sharedLimits, 'visitors', { reads: 1200, open: true }) : null;
  const visitorReadTurn = createReadTurns();
  const visitorLive = visitorContributionEnabled ? createVisitorLive({
    origin: visitorOrigin, allowsHost: ingress.allowsHost,
    limit: request => limitVisitors('live', ingress.clientAddress(request)),
    readStates: store.visitorLinks.liveStates,
    projectionSnapshot: store.visitorLinks.projectionSnapshot,
    projectionDeltas: visits => store.visitorLinks.projectionDeltas(visits),
    visitorComments,
    canWatchComments: store.visitorLinks.canWatchComments,
    presence: visitorPresence, animators: visitorAnimators,
    audience: visitorAudience,
    alive: pods?.alive,
  }) : null;
  podRights = pods && createPodRights({ pods, store, desks, live, visitorLive, endSessions, carried: () => podRelay?.carried() ?? [] });
  /** La réponse montre ce que voit cette visite : elle s’arrête si le lien ne vaut plus. */
  const visitAsks = visit => visits(() => visitHolds(store.visitorLinks.liveStates([visit])[0], visit), visit);
  const lastingAnswers = pods ? undefined : createLastingAnswers({ store });
  pods?.onLost(boards => { for (const boardId of boards) visitorLive?.moveBoard(boardId); });
  pods?.onTaken(boardId => visitorLive?.boardArrived(boardId));
  const podEcho = createPodEcho({ pods, store, live, desks });
  const startDiscovery = () => runOrganizationDiscoverySchedule({ ...store.discoverySchedule, claim: () => tends() ? store.discoverySchedule.claim() : undefined }, {
    pollMilliseconds: discoveryScheduleOptions?.pollMilliseconds,
    onClassification: ({ boardId, label }) => {
      live.broadcast(boardId, { type: 'board-classification-changed', label });
      podEcho.board(boardId, 'classification');
      visitorLive?.invalidate();
    },
  });
  let scheduledDiscovery = startDiscovery();
  const passphraseTries = visitorOrigin ? createPassphraseTries(sharedLimits) : null;
  const limitEmbeds = versionEmbedsOrigin ? createVisitorRateLimits(sharedLimits, 'embeds', { reads: 1200, open: true }) : null;
  const limitLiveEmbeds = liveBoardEmbedsOrigin ? createVisitorRateLimits(sharedLimits, 'live-embeds', { reads: 6000, open: true }) : null;
  const limitBoardReadGrants = createVisitorRateLimits(sharedLimits, 'board-read-grants', { open: true });
  const limitReadTokens = createVisitorRateLimits(sharedLimits, 'board-read-tokens');
  const limitPeople = createVisitorRateLimits(sharedLimits, 'people', { reads: 120 });
  const limitPeoplePage = createVisitorRateLimits(sharedLimits, 'people-page', { reads: 120 });
  // À part : tout compte lit la page d’une personne, et ne doit pas priver un propriétaire de la sienne.
  const limitPersonPage = createVisitorRateLimits(sharedLimits, 'person-page', { reads: 120 });
  // Une liste de 50 adresses passe d’un trait ; deux dans la même minute attendent.
  // Avant toute recherche : le refus ne dit rien de l’espace visé.
  const limitOpenings = createVisitorRateLimits(sharedLimits, 'openings', { reads: 60 });
  const limitApplication = createVisitorRateLimits(sharedLimits, 'application', { reads: 120 });
  const limitInvitations = createVisitorRateLimits(sharedLimits, 'invitations', { reads: 60 });
  const limitStickyReactions = createVisitorRateLimits(sharedLimits, 'sticky-reactions');
  const limitObjectActivity = createObjectActivityRateLimit();
  const limitBoardNoteGrants = allowsBoardNoteGrants ? createVisitorRateLimits(sharedLimits, 'board-note-grants', { open: true }) : undefined;
  const limitNoteTokens = allowsBoardNoteGrants ? createVisitorRateLimits(sharedLimits, 'board-note-tokens') : undefined;
  // Un jeton inconnu ne prend rien au compte des autres : le magasin le refuse ensuite.
  const countToken = async (limit, action, grants, token, boardId) => { const id = grants.counted(token, boardId); if (id) await limit(action, id); };
  // Tous les lecteurs d’une publication reçoivent les mêmes octets : ils sont nombreux à la fois, souvent derrière la même adresse. Une
  // publication très suivie ne prend pas la place des autres.
  const embedBusy = () => Object.assign(new RequestError(429, 'embed_busy', 'Trop de lectures en ce moment. Réessayez dans un instant.'), { retryAfter: 2 });
  // Une salle de 250 lecteurs partage souvent une liaison : 16 Kio/s chacun lui suffisent.
  const embedPlaces = createTransferPlaces({ account: 250, total: 900, share: 300, yields: true, busy: embedBusy,
    pace: { ...defaultTransferPace, bytesPerSecond: 16 * 1024, crowded: { ...defaultTransferPace.crowded, bytesPerSecond: 32 * 1024 } } });
  const holdEmbedBody = createBodyBudget({ busy: embedBusy });
  const sendEmbed = (response, body, place) => {
    const held = placeWith(place, holdEmbedBody(body));
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
    sendSteadily(response, body, held);
  };
  const embedAnswer = createEmbedAnswers({ prepare: ({ live: isLive, id, token, language }) => new Promise((resolve, reject) => {
    desks.run(id, 'embed', [isLive, id, token, language], (error, value) => error ? reject(error)
      : resolve({ ...value, body: Buffer.from(value.body.buffer, value.body.byteOffset, value.body.byteLength) }), 'long');
  }) });
  const limitActivity = createAudienceRateLimits(sharedLimits);
  const visitorVerifier = visitorOrigin ? createVisitorPasswordVerifier() : null;
  const expiredLinks = pacedCleanup(() => store.visitorLinks.prune() >= expiredLinkBatch,
    { parts: 20, allowed: cleans, report: error => console.error('Canevif visitor link cleanup:', errorName(error)) });
  const visitorCleanup = visitorOrigin ? setInterval(expiredLinks.run, 60_000).unref() : undefined;
  const audienceCleanup = audienceOrigin ? setInterval(() => {
    if (!maintenance || !tends()) return;
    try { store.activityAudience.prune(); } catch (error) {
      console.error('Canevif activity audience cleanup:', errorName(error));
    }
  }, 60_000).unref() : undefined;
  const embedCleanup = versionEmbedsOrigin ? setInterval(() => {
    if (!maintenance || !tends()) return;
    try { store.versionEmbeds.pruneExpired(); } catch (error) {
      console.error('Canevif version embed cleanup:', errorName(error));
    }
  }, 60_000).unref() : undefined;

  const liveEmbedCleanup = liveBoardEmbedsOrigin ? setInterval(() => {
    if (!maintenance || !tends()) return;
    try { store.liveBoardEmbeds.pruneExpired(); } catch (error) {
      console.error('Canevif live board embed cleanup:', errorName(error));
    }
  }, 60_000).unref() : undefined;

  /** Cette session vient-elle de prouver son identité auprès du fournisseur ? Relu dans la transaction qui s’en sert. */
  const freshIdentity = (userId, sessionHash) => () => {
    const expiresAt = oidc.enabled ? store.sessionInfo(sessionHash)?.expiresAt : undefined;
    return expiresAt !== undefined && oidc.verificationOwner({ userId, sessionHash, expiresAt }).status === 'fresh';
  };

  function endSessions(hashes, { renewed = false } = {}) {
    const ended = hashes.filter(Boolean);
    void oidc.endSessions(ended).catch(error => console.error('Canevif sign-in cleanup:', errorName(error)));
    for (const hash of ended) live.endSession(hash, { renewed });
  }

  function refreshOrganizationAccess(change, userId) {
    for (const boardId of change.revokedBoardIds) live.disconnectMember(boardId, userId);
    for (const boardId of change.boardIds) live.refreshMembers(boardId);
    if (change.notificationsChanged) live.publishAccountNotificationsChange(userId);
    if (change.changed) {
      live.publishOrganizationChange(userId);
      visitorLive?.invalidate();
    }
  }

  /** Le tableau d’une visite, pour ranger sa demande derrière les gestes de ce tableau ; sans poste, rien n’en dépend. */
  /** Ce tableau, si ce pod le tient ; sinon, l’arrivée ou le départ passe dans une file à part et ne prétend à aucun bail. */
  const visitedHere = boardId => boardId && (!pods || pods.fence.lease(boardId) !== undefined) ? boardId : undefined;
  const visitedBoard = (sessionHash, linkPin) => boardRequests.parallel ? store.visitorLinks.boardOf(sessionHash, linkPin) : undefined;

  function publishOutlineCovers(boardId, covers) {
    live.publishOutlineCovers(boardId, covers);
    visitorLive?.invalidate();
  }

  function publishGroupAccess(access) {
    for (const boardId of access.boardIds) live.refreshMembers(boardId, { sceneUnchanged: true });
    const affectedAccounts = new Set(access.spaceAccounts);
    for (const change of access.changes) {
      if (change.notificationsChanged) live.publishAccountNotificationsChange(change.userId);
      affectedAccounts.add(change.userId);
    }
    for (const userId of affectedAccounts) live.publishOrganizationChange(userId);
  }

  async function readGroupGrant(request) {
    const input = await readJson(request, false, 512);
    auth.requireSession(request);
    const { role, expectedRole } = input;
    if (Object.keys(input).length !== 2 || (role !== null && !roles.has(role)) || (expectedRole !== null && !roles.has(expectedRole))) {
      throw invalid('Rôle de groupe invalide.');
    }
    return { role, expectedRole };
  }

  function publishCommentUpdate(boardId, update) {
    const { comment, conflict, changed, replies, notificationRecipients = [], followRecipients = [] } = update;
    if (!conflict && changed) {
      for (const next of [comment, ...replies ?? []]) live.broadcastContribution(boardId, { type: 'comment', comment: next });
      live.publishNotifications(notificationRecipients, boardId);
      for (const userId of followRecipients) live.publishCommentFollowChange(userId, boardId);
    }
    return update;
  }
  function commentUpdateResponse(response, { comment, conflict, replies }) {
    if (conflict) return json(response, conflict.status, { code: conflict.code, ...spoken(conflict.spoken ?? conflict.message), comment });
    return json(response, 200, { comment, replies });
  }

  function requireAttachmentAccount(request, userId) {
    const pins = request.headersDistinct['x-canevif-account'];
    if (pins?.length !== 1 || pins[0] !== userId) {
      throw new RequestError(403, 'attachment_account_changed', 'Le compte actif a changé. Rouvrez les fichiers du tableau.');
    }
  }

  /** Une écriture latérale dit dans quel mode elle a été saisie : `run`, sans attente, suit alors les mêmes règles que le direct. */
  function writtenDuring(request, boardId, run) {
    const mark = request.headersDistinct['x-canevif-private-round'];
    if (!mark) return run();
    if (mark.length !== 1 || mark[0] !== '1') throw invalid('Le mode de cette écriture est invalide.');
    try { return store.writtenInPrivate(run); }
    catch (error) { throw store.privateWorkshop.isActive(boardId) ? error : latePrivateWriting(error); }
  }

  function requirePrincipalSession(request, principal) {
    const current = auth.requireSession(request);
    if (current.user.id !== principal.accountId || current.hash !== principal.sessionHash) failNotFound();
  }

  async function transcribeAttachment(request, response, boardId, principal, scope, fileId, version) {
    const userId = principal.accountId;
    const input = await readJson(request, false, 64);
    if (Object.keys(input).length) throw invalid('Demande de transcription invalide.');
    function check(headOnly) {
      requirePrincipalSession(request, principal);
      const media = store.attachments.transcriptionSource(boardId, userId, scope, fileId, headOnly, principal);
      if (media.file.version !== version) throw new RequestError(409, 'attachment_changed', 'Le fichier a changé. Ouvrez de nouveau la vidéo.');
      return media;
    }
    const { file } = check(true);
    if (file.mediaType !== 'video/webm' && file.mediaType !== 'video/mp4') {
      throw new RequestError(415, 'transcription_media_type', 'Choisissez une vidéo WebM ou MP4.');
    }
    const lifetime = new AbortController();
    const disconnected = () => lifetime.abort(new DOMException('The request is over.', 'AbortError'));
    response.once('close', disconnected);
    if (response.destroyed) disconnected();
    const validation = setInterval(() => {
      try { check(true); } catch (error) { lifetime.abort(error); }
    }, 1000).unref();
    try {
      const result = await transcriber.transcribe(() => check(false).bytes, file.mediaType, lifetime.signal, () => check(true), userId);
      lifetime.signal.throwIfAborted();
      check(true);
      return json(response, 200, result);
    } finally {
      clearInterval(validation);
      response.off('close', disconnected);
    }
  }

  /** Une réponse déjà écrite en JSON (board-reads.mjs) ; rien si la page n’attend plus. */
  function sendWritten(response, answer) {
    if (!answer) return;
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': answer.body.length, 'Cache-Control': 'no-store' });
    response.end(answer.body);
  }

  function versionRequestId(value) {
    if (typeof value !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(value)) throw invalid('Identifiant invalide.');
    return value;
  }

  async function saveNamedVersion(response, boardId, userId, sessionHash, name, principal, requestId) {
    // La réponse d’une première demande a pu se perdre : la même demande rend la version déjà faite.
    const earlier = requestId && store.versions.earlier(boardId, userId, requestId, principal);
    if (earlier) return earlier;
    if (!versionCapture) return store.versions.save(boardId, userId, name, principal, requestId);
    const { anchor, byteBudget } = store.versions.prepareNamedCapture(boardId, userId, sessionHash, principal);
    const lifetime = new AbortController();
    const disconnected = () => lifetime.abort(new DOMException('The request is over.', 'AbortError'));
    response.once('close', disconnected);
    if (response.destroyed) disconnected();
    try {
      const capture = await versionCapture.capture(boardId, anchor, { byteBudget, signal: lifetime.signal });
      lifetime.signal.throwIfAborted();
      return await boardRequests.write(boardId, 'saveVersion', { userId, sessionHash }, () => {
        lifetime.signal.throwIfAborted(); // Partie pendant que l’écriture attendait son tour.
        return [sessionHash, name, anchor, capture, principal, requestId];
      });
    } finally {
      response.off('close', disconnected);
    }
  }

  async function route(request, response) {
    const groupSignalRoute = boardCallSignalRoute(request.url);
    if (groupSignalRoute) {
      if (!groupSignals || groupSignalRoute !== 'validate') return failNotFound();
      return groupSignals.validate(request, response);
    }
    const url = requestUrl(request);
    const { method } = request;
    const path = url.pathname;
    if (path === '/scim/v2' || path.startsWith('/scim/v2/')) return scim(request, response, url);
    if (path === '/embed' || path.startsWith('/embed/') || path === '/embed.html') {
      response.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const presentation = /^\/embed\/(?:(live)\/)?([a-f0-9-]{36})$/u.exec(path);
      const liveBoard = presentation?.[1] === 'live';
      const origin = liveBoard ? liveBoardEmbedsOrigin : versionEmbedsOrigin;
      if (!origin || !staticRoot || !presentation || url.search || !ingress.allowsHost(request)
        || (method !== 'GET' && method !== 'HEAD')) return failNotFound();
      await (liveBoard ? limitLiveEmbeds : limitEmbeds)('read', ingress.clientAddress(request));
      const entry = resolve(staticRoot, 'embed.html');
      const info = await fileInfo(entry);
      if (!info) return failNotFound();
      const id = presentation[2];
      const { parentOrigin } = (liveBoard ? store.liveBoardEmbeds : store.versionEmbeds).frame(id);
      response.removeHeader('X-Frame-Options');
      response.setHeader('Content-Security-Policy', [
        "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", 'img-src data:', "font-src 'self'",
        `connect-src ${origin}/api/embeds/${liveBoard ? 'live/' : ''}${id}`, `frame-ancestors ${parentOrigin}`,
        "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
        'sandbox allow-scripts allow-same-origin',
      ].join('; '));
      response.setHeader('Permissions-Policy', 'camera=(), microphone=(), display-capture=()');
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Length': info.size, 'Cache-Control': 'no-store',
      });
      if (method === 'HEAD') return response.end();
      return sendFile(entry, response);
    }
    const audiencePage = /^\/participer\/?$/u.test(path);
    const visitorPage = /^\/visiteur\/?$/u.test(path);
    if (audiencePage || visitorPage || path.startsWith('/api/visitors/') || path.startsWith('/api/audience/')) {
      response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    if (!path.startsWith('/api/')) {
      if (audiencePage && (!audienceOrigin || !ingress.allowsHost(request))) return failNotFound();
      const memberPage = !visitorPage && !audiencePage;
      const callsAllowed = memberPage && Boolean(allowsCalls?.(request)) && groupAdapter?.groupRelay.available?.() !== false;
      const recordingAllowed = memberPage && Boolean(allowsRecording?.(request));
      const camera = callsAllowed ? '(self)' : '()';
      const capture = callsAllowed || recordingAllowed ? '(self)' : '()';
      response.setHeader('Permissions-Policy', `camera=${camera}, microphone=${capture}, display-capture=${capture}`);
      return serveStatic(request, response, url, staticRoot, memberPage, { defaultLanguage, secureCookies, previousRoot });
    }
    if (method === 'GET' && path === oidcCallbackPath && oidc.enabled) {
      const { location, previous } = ingress.allowsHost(request)
        ? await oidc.callback(request, response, url)
        : { location: '/?oidc=error' };
      endSessions([previous]);
      response.writeHead(303, { Location: location, 'Cache-Control': 'no-store' });
      return response.end();
    }
    if (!ingress.allowsOrigin(request)) {
      // Une sonde refusée fait redémarrer le pod sans fin : le journal doit dire pourquoi, une fois.
      if (!probeRefused && (path === '/api/health' || path === '/api/ready') && !ingress.allowsHost(request)) {
        probeRefused = true;
        console.error(`Canevif: a request to ${path} was refused because its Host is not ${ingress.host}, the name in CANEVIF_PUBLIC_ORIGIN. If this is a health probe, give it this Host: on Kubernetes, list components/adresse after the overlay that sets the address.`);
      }
      throw new RequestError(403, 'invalid_origin', 'Origine de requête refusée.');
    }

    if (path === '/api/icons') {
      const answer = method === 'GET' && iconPathsAnswer(url);
      if (!answer) return failNotFound();
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(answer.body), 'Cache-Control': answer.cache });
      return response.end(answer.body);
    }

    if (path === '/api/emojis') {
      const answer = method === 'GET' && await emojiDrawingsAnswer(url, /\bgzip\b/u.test(String(request.headers['accept-encoding'])));
      if (!answer) return failNotFound();
      response.writeHead(200, { ...answer.headers, 'Content-Length': answer.body.length });
      return response.end(answer.body);
    }

    if (path.startsWith('/api/v1/')) {
      const route = /^\/api\/v1\/boards(?:\/([^/]+)(?:\/(?:(items)(?:\/([^/]+))?|(changes)))?)?$/u.exec(path);
      const note = /^\/api\/v1\/boards\/([^/]+)\/sticky-notes(?:\/([^/]+))?$/u.exec(path);
      const noteMethod = note?.[2] ? ['GET', 'PATCH', 'DELETE'].includes(method) : method === 'POST';
      try {
        if (note && noteMethod && !url.search && allowsBoardNoteGrants?.(request)) {
          await limitBoardNoteGrants('redeem', ingress.clientAddress(request));
          const token = delegatedNoteBearer(request);
          const boardId = identifier(segment(note[1]));
          if (method === 'POST') {
            const input = delegatedNoteInput(request, await readJson(request, false, 16 * 1024));
            await countToken(limitNoteTokens, 'issue', store.boardNoteGrants, token, boardId);
            const { receipt, commits } = await boardRequests.tokenNote(boardId, token, 'create', [input], result => {
              if (result.commits.length) live.publishOperations(boardId, result.commits);
              return result;
            });
            return json(response, commits.length ? 201 : 200, receipt);
          }
          const objectId = identifier(segment(note[2]));
          if (method === 'GET') {
            await countToken(limitNoteTokens, 'issue', store.boardNoteGrants, token, boardId);
            const { item, etag } = store.boardNoteGrants.item(token, boardId, objectId);
            response.setHeader('ETag', etag);
            return json(response, 200, { item });
          }
          const input = delegatedNoteChange(request, await readJson(request, method === 'DELETE', 16 * 1024));
          await countToken(limitNoteTokens, 'issue', store.boardNoteGrants, token, boardId);
          const { receipt, etag } = await boardRequests.tokenNote(boardId, token, 'change', [objectId, input], result => {
            if (result.commits.length) live.publishOperations(boardId, result.commits.map(commit => ({ ...commit, op: publicOperation(commit.op) })));
            return result;
          });
          if (etag) response.setHeader('ETag', etag);
          return json(response, 200, receipt);
        }
        if (!route || method !== 'GET' || !allowsBoardReadGrants(request)) return failNotFound();
        await limitBoardReadGrants('read', ingress.clientAddress(request));
        const digest = delegatedBoardBearer(request);
        const [, rawBoard, collection, rawItem, changes] = route;
        if (((!collection && !changes) || rawItem) && url.search) throw invalid('Cette lecture ne prend pas de paramètres.');
        await countToken(limitReadTokens, 'read', store.boardReadGrants, digest, rawBoard && identifier(segment(rawBoard)));
        if (!rawBoard) return json(response, 200, store.boardReadGrants.boards(digest));
        const boardId = identifier(segment(rawBoard));
        if (changes) return json(response, 200, store.boardReadGrants.changes(digest, boardId, boardReadChangesQuery(url.searchParams)));
        if (!collection) return json(response, 200, store.boardReadGrants.board(digest, boardId));
        if (rawItem) return json(response, 200, store.boardReadGrants.item(digest, boardId, identifier(segment(rawItem))));
        return json(response, 200, store.boardReadGrants.items(digest, boardId, boardReadPageQuery(url.searchParams)));
      } catch (error) {
        if (error instanceof RequestError) {
          if (error.status === 401) response.setHeader('WWW-Authenticate', 'Bearer realm="Canevif"');
          if (error.status === 429) response.setHeader('Retry-After', '60');
        }
        throw error;
      }
    }

    if (path === '/api/embeds' || path.startsWith('/api/embeds/')) {
      response.setHeader('X-Robots-Tag', 'noindex, nofollow');
      response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (path === '/api/embeds/live' || path.startsWith('/api/embeds/live/')) {
        const embed = /^\/api\/embeds\/live\/([a-f0-9-]{36})$/u.exec(path);
        if (!liveBoardEmbedsOrigin || !embed || url.search || !ingress.allowsHost(request)
          || (method !== 'GET' && method !== 'HEAD')) return failNotFound();
        const address = ingress.clientAddress(request);
        await limitLiveEmbeds('read', address);
        const [, id] = embed, token = versionEmbedBearer(request);
        const authorize = () => store.liveBoardEmbeds.authorize(id, token);
        authorize();
        const place = embedPlaces(networksOf(address).near, id);
        try {
          const { body, etag, leaseMs } = await embedAnswer(id, authorize, { live: true, id, token });
          if (response.destroyed) return place();
          const headers = { ETag: etag, 'X-Canevif-View-Lease-Ms': String(leaseMs), 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
          if (request.headersDistinct['if-none-match']?.length === 1 && request.headersDistinct['if-none-match'][0] === etag) {
            place();
            response.writeHead(304, headers);
            return response.end();
          }
          if (method === 'HEAD') {
            place();
            response.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length });
            return response.end();
          }
          for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
          return sendEmbed(response, body, place);
        } catch (error) { place(); throw error; }
      }
      const embed = /^\/api\/embeds\/([a-f0-9-]{36})$/u.exec(path);
      if (!versionEmbedsOrigin || !embed || url.search || (method !== 'GET' && method !== 'HEAD')) return failNotFound();
      const address = ingress.clientAddress(request);
      await limitEmbeds('read', address);
      const token = versionEmbedBearer(request);
      if (method === 'HEAD') {
        store.versionEmbeds.authorize(embed[1], token);
        response.writeHead(200, { 'Cache-Control': 'no-store' });
        return response.end();
      }
      const [, id] = embed, language = pageLanguage() === 'fr' ? 'fr' : 'en';
      const authorize = () => store.versionEmbeds.authorize(id, token);
      authorize();
      const place = embedPlaces(networksOf(address).near, id);
      try {
        // Le titre d’une zone sans nom suit la langue de la page.
        const { body } = await embedAnswer(`${id}/${language}`, authorize, { live: false, id, token, language });
        if (response.destroyed) return place();
        response.setHeader('Cache-Control', 'no-store');
        return sendEmbed(response, body, place);
      } catch (error) { place(); throw error; }
    }

    if (method === 'GET' && path === '/api/health') return json(response, 200, { ok: true });
    if (method === 'GET' && path === '/api/ready') {
      const ok = ready();
      response.setHeader('Cache-Control', 'no-store');
      return json(response, ok ? 200 : 503, { ok });
    }
    if (method === 'GET' && path === '/api/auth/me') {
      const user = auth.readSession(request)?.user ?? null;
      const linked = user && store.accountProfile.recentIdentity(user.id, Date.now() - identityNoticePeriod);
      return json(response, 200, { user, ...(linked && { identityLinked: linked }), ...(user && store.applicationAdministration.isAdministrator(user.id) && { applicationAdministrator: true }) });
    }
    if (method === 'GET' && path === '/api/auth/oidc/config') {
      return json(response, 200, { enabled: oidc.enabled, linked: oidc.enabled && oidc.isLinked(request),
        ...(oidcConfig?.autoLogin && { autoLogin: true }), ...(!passwordRegistration && { registration: false }) });
    }
    if (method === 'POST' && (path === '/api/auth/oidc/start' || path === '/api/auth/oidc/link')) {
      if (!oidc.enabled) return failNotFound();
      const linking = path.endsWith('/link');
      const input = await readJson(request, !linking, 1024);
      if (!linking && Object.keys(input).length) throw invalid('Cette connexion ne prend pas de paramètres.');
      return json(response, 200, await oidc.start(request, response, linking ? 'link' : 'login', input.password));
    }
    if (method === 'POST' && ['/api/auth/oidc/complete-login', '/api/auth/oidc/associate', '/api/auth/oidc/cancel'].includes(path)) {
      if (!oidcConfig?.autoLogin || url.search) return failNotFound();
      requireCanonicalOrigin(request, oidcConfig.publicOrigin.origin);
      const action = path.slice(path.lastIndexOf('/') + 1);
      const input = await readJson(request, false, 4096);
      const fields = action === 'complete-login' ? [] : action === 'cancel' ? ['associationId'] : ['associationId', 'email', 'password'];
      if (Object.keys(input).length !== fields.length || fields.some(key => typeof input[key] !== 'string')) throw invalid();
      const { previous, ...result } = await oidc.finishLogin(request, response, action, input);
      if (previous) endSessions([previous]);
      return json(response, 200, result);
    }
    if (method === 'POST' && (path === '/api/auth/oidc/verify' || path === '/api/auth/oidc/complete-verification')) {
      if (!oidc.enabled || url.search) return failNotFound();
      requireCanonicalOrigin(request, oidcConfig.publicOrigin.origin);
      const input = await readJson(request, false, 256);
      if (Object.keys(input).length) throw invalid('Cette vérification ne prend pas de paramètres.');
      if (path === '/api/auth/oidc/verify') return json(response, 200, await oidc.start(request, response, 'verify'));
      const { user, previous } = await oidc.completeVerification(request, response);
      try { return json(response, 200, { user }); }
      finally { endSessions([previous], { renewed: true }); }
    }
    if (method === 'POST' && (path === '/api/auth/register' || path === '/api/auth/login')) {
      const input = await readJson(request);
      const registering = path.endsWith('/register');
      const authenticate = registering ? auth.register : auth.login;
      const { user, previous } = await authenticate(request, response, input);
      endSessions([previous]);
      await oidc.cancel(request, response);
      return json(response, registering ? 201 : 200, { user });
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      endSessions([auth.logout(request, response)]);
      await oidc.cancel(request, response);
      return json(response, 200, { ok: true });
    }
    if (path.startsWith('/api/visitors/')) {
      if (!visitorOrigin) return failNotFound();
      if (method === 'POST' && path === '/api/visitors/redeem') {
        requireCanonicalOrigin(request, visitorOrigin);
        const address = ingress.clientAddress(request);
        const check = visitorLinkCheck(request);
        await limitVisitors(check ? 'check' : 'redeem', address);
        const { token, passphrase } = visitorLinkRedemption(await readJson(request, false, 1_024));
        const opened = store.visitorLinks.linkOf(token);
        const previous = visitorSessionHash(request, opened);
        const counted = store.visitorLinks.recognized(token, previous);
        if (counted) await limitVisitors('redeem-link', counted);
        const challenge = store.visitorLinks.passwordChallenge(token, previous);
        if (challenge) {
          if (check || passphrase === null) throw visitorPassphraseRequired();
          let wrong;
          // Avant d’attendre son tour, puis juste avant le calcul : des essais envoyés ensemble ne passent pas devant le compte des premiers.
          const admit = async () => { wrong = await passphraseTries.admit(address, challenge.linkId); };
          if (!await visitorVerifier.verify(passphrase, challenge, { address, gone: () => response.destroyed, before: admit, due: admit })) {
            wrong?.();
            throw visitorPassphraseRequired();
          }
          if (response.destroyed) return;
        }
        if (check) return json(response, 200, { linkId: opened });
        // Une visite précédente se ferme : ce qu’elle a déjà envoyé passe avant.
        const left = previous && visitedHere(store.visitorLinks.seatOf(previous));
        const result = await boardRequests.pass(left, 'enter', previous, [token, previous, challenge]);
        const { linkId, expiresAt, role } = result;
        if (result.token) {
          const { answers, left: forgotten } = visitorEntryCookies(request, linkId, result.token, result.maxAgeSeconds, store.visitorLinks.visitedLink);
          for (const answer of answers) response.appendHeader('Set-Cookie', answer);
          for (const session of forgotten) await boardRequests.pass(visitedHere(store.visitorLinks.seatOf(session)), 'leave', session, [session, null]);
          if (previous || forgotten.length) visitorLive?.invalidate();
        }
        return json(response, 200, { linkId, expiresAt, ...(role && { role }) });
      }
      if (method === 'GET' && path === '/api/visitors/board') {
        await limitVisitors('read', ingress.clientAddress(request));
        const sessionHash = visitorSessionHash(request);
        const version = visitorBoardVersion(url);
        const linkId = visitorLinkPin(request);
        visitAsks({ sessionHash, linkId });
        const channel = visitorProjectionChannel(request);
        const caps = { freeText: visitorFreeTextCapability(request), basicShapes: visitorBasicShapesCapability(request),
          shapeColors: visitorShapeColorsCapability(request), connectors: visitorConnectorsCapability(request),
          connectorStyles: visitorConnectorStylesCapability(request), noteRemoval: visitorNoteRemovalCapability(request), pen: visitorPenCapability(request),
          roundNotes: visitorRoundNotesCapability(request), freeTextStyle: visitorFreeTextStyleCapability(request),
          stickyTagsHistory: visitorStickyTagsHistoryCapability(request), stickyTags: visitorStickyTagsCapability(request), stickyStrokeHistory: visitorStickyStrokeHistoryCapability(request), stickyStroke: visitorStickyStrokeCapability(request), stickyStrokeWidthHistory: visitorStickyStrokeWidthHistoryCapability(request), stickyStrokeWidth: visitorStickyStrokeWidthCapability(request), stickyShapeHistory: visitorStickyShapeHistoryCapability(request), stickyShape: visitorStickyShapeCapability(request), edits: visitorEditsCapability(request),
          wide: visitorWideProjectionCapability(request) };
        // En lecture seule, une page récente suit aussi le tableau en direct ; les précédentes continuent de le relire.
        const answer = snapshot => json(response, 200, visitorLive && caps.edits && !snapshot.unchanged && snapshot.role !== 'contribute'
          ? { ...snapshot, live: true } : snapshot);
        const gone = () => response.destroyed;
        if (channel && version === null) {
          if (!visitorLive) throw new RequestError(409, 'visitor_projection_channel_unavailable', 'Reconnectez le flux de ce tableau.');
          return await visitorReadTurn(() => answer(visitorLive.snapshotForProjection(channel, sessionHash, linkId, caps)), gone);
        }
        return await visitorReadTurn(() => answer(store.visitorLinks.snapshot(sessionHash, version, linkId, caps.freeText, caps.basicShapes,
          caps.shapeColors, caps.connectors, caps.connectorStyles, caps.noteRemoval, caps.pen, caps.roundNotes, caps.freeTextStyle, caps.stickyTagsHistory, caps.stickyTags, caps.stickyStrokeHistory, caps.stickyStroke, caps.stickyStrokeWidthHistory, caps.stickyStrokeWidth, caps.stickyShapeHistory, caps.stickyShape, caps.edits)), gone);
      }
      if (method === 'POST' && path === '/api/visitors/notes' && visitorContributionEnabled) {
        requireCanonicalOrigin(request, visitorOrigin);
        const linkPin = visitorLinkPin(request);
        const scopePin = visitorScopePin(request);
        const address = ingress.clientAddress(request);
        await limitVisitors('write', address);
        const acceptsEdits = visitorEditsCapability(request);
        // Un envoi n’est lu que d’une visite qui peut écrire.
        const sessionHash = visitorSessionHash(request);
        const allowed = store.visitorLinks.requireWritable(sessionHash, linkPin, scopePin);
        const writable = acceptsEdits ? allowed : undefined;
        const writeVisit = (asked, publish) => {
          // Un poste peut s’ouvrir pendant que le corps arrive : le tableau se cherche ici, pas avant.
          const visited = writable ?? visitedBoard(sessionHash, linkPin);
          return boardRequests.visit(visited, 'note', sessionHash, () => {
            // Les reprises parties avant celle-ci ont été comptées : elle attend si elles ont tout pris.
            if (acceptsEdits) limitVisitors.check('object', address);
            return [linkPin, asked, scopePin, visited && live.hasActiveBreakout(visited)];
          }, result => { publish(result); return result; }).catch(error => {
            // Un refus peut faire avancer la pile de cette visite sans nouvelle révision : ses autres pages la relisent.
            if (error.code === 'visitor_history_conflict' || error.code === 'visitor_note_removal_unavailable') visitorLive.stir(sessionHash);
            throw error;
          });
        };
        const input = await readJson(request, false, acceptsEdits ? visitorEditBodyLimit : 128 * 1024);
        if (acceptsEdits && isVisitorEdit(input)) {
          const edit = visitorEditInput(input);
          const images = edit.operations?.filter(({ kind, object }) => kind === 'create' && object.type === 'image').length;
          if (images) await limitVisitors('image', address, images);
          await limitVisitors('object', address, edit.operations?.length);
          const { receipt } = await writeVisit(edit, ({ commit, commits, boardId, textFormat }) => {
            if (commit || commits) visitorLive.invalidate();
            if (commits) {
              // Le nombre d’objets repris n’est connu qu’après coup : il compte pour la suite.
              if (!edit.operations) limitVisitors.charge('object', address, commits.length - 1);
              live.publishVisitorEdits(boardId, commits);
            } else if (commit) live.publishVisitorEdits(commit.boardId, [{ ...commit, ...(textFormat !== undefined && { textFormat }) }]);
          });
          return json(response, 200, receipt);
        }
        const operation = visitorNoteOperation(input,
          visitorFreeTextCapability(request), visitorBasicShapesCapability(request), visitorShapeColorsCapability(request),
          visitorConnectorsCapability(request), visitorConnectorStylesCapability(request), visitorNoteRemovalCapability(request), visitorPenCapability(request),
          visitorRoundNotesCapability(request), visitorFreeTextStyleCapability(request), visitorStickyTagsHistoryCapability(request), visitorStickyTagsCapability(request),
          visitorStickyStrokeHistoryCapability(request), visitorStickyStrokeCapability(request),
          visitorStickyStrokeWidthHistoryCapability(request), visitorStickyStrokeWidthCapability(request),
          visitorStickyShapeHistoryCapability(request), visitorStickyShapeCapability(request));
        const { receipt } = await writeVisit(operation, ({ commit, textFormat }) => {
          if (!commit) return;
          const { boardId, ...applied } = commit;
          visitorLive.invalidate();
          live.publishVisitorNoteOperation(boardId, applied, textFormat, operation.shapeColor, operation.connectorField, operation.freeTextStyle, operation.stickyAppearanceField);
        });
        return json(response, 200, receipt);
      }
      if (path === '/api/visitors/voting' && visitorContributionEnabled) {
        const linkId = visitorLinkPin(request);
        const scope = visitorScopePin(request);
        const address = ingress.clientAddress(request);
        const sessionHash = visitorSessionHash(request);
        visitAsks({ sessionHash, linkId, scope });
        if (method === 'GET') {
          const followed = url.searchParams.get('session');
          await limitVisitors('voting', address);
          return json(response, 200, store.voting.readVisitor(sessionHash, linkId, scope, followed && votingSessionId(followed), live.voters));
        }
        if (method === 'POST' && !url.search) {
          requireCanonicalOrigin(request, visitorOrigin);
          await limitVisitors('write', address);
          store.visitorLinks.requireSending(sessionHash, linkId, scope, false);
          const input = votingAction(await readJson(request, false, 4 * 1024));
          if (response.destroyed) return;
          if (boardRequests.parallel) {
            const { state } = await boardRequests.vote(visitedBoard(sessionHash, linkId), { visitor: [sessionHash, linkId, scope], input });
            return json(response, 200, state);
          }
          return json(response, 200, await activityWrites.write(() => store.voting.voteVisitor(sessionHash, linkId, scope, input, live.voters)));
        }
        return failNotFound();
      }
      const visitedVote = /^\/api\/visitors\/voting\/([^/]+)$/u.exec(path)?.[1];
      if ((visitedVote || path === '/api/visitors/presentation') && visitorContributionEnabled) {
        if (method !== 'GET' || url.search) return failNotFound();
        const visit = [visitorSessionHash(request), visitorLinkPin(request), visitorScopePin(request)];
        await limitVisitors(visitedVote ? 'voting' : 'read', ingress.clientAddress(request));
        visitAsks({ sessionHash: visit[0], linkId: visit[1], scope: visit[2] });
        const voteId = visitedVote && visitedVote !== 'history' && votingSessionId(segment(visitedVote));
        // Un grand plan se relit en entier : ces lectures attendent leur tour, comme celles du tableau.
        return await visitorReadTurn(() => json(response, 200, !visitedVote ? store.visitorPresentation.read(...visit)
          : voteId ? store.voting.visitorResults(visit, voteId) : store.voting.visitorHistory(visit)), () => response.destroyed);
      }
      if (path === '/api/visitors/comments' && visitorContributionEnabled) {
        const linkId = visitorLinkPin(request);
        const scope = visitorScopePin(request);
        const address = ingress.clientAddress(request);
        if (method === 'GET') {
          await limitVisitors('read', address);
          const sessionHash = visitorSessionHash(request);
          visitAsks({ sessionHash, linkId, scope, comments: true });
          return json(response, 200, store.visitorLinks.readComments(sessionHash, linkId, scope,
            visitorCommentQuery(url.searchParams)));
        }
        if (method === 'POST' && !url.search) {
          requireCanonicalOrigin(request, visitorOrigin);
          await limitVisitors('write', address);
          const sessionHash = visitorSessionHash(request);
          store.visitorLinks.requireSending(sessionHash, linkId, scope, true);
          const input = visitorCommentInput(await readJson(request));
          if (response.destroyed) return;
          const { comment, duplicate } = await boardRequests.visit(visitedBoard(sessionHash, linkId), 'comment', sessionHash, [linkId, scope, input], result => {
            if (result.topic) visitorComments.publish(result.topic);
            return result;
          });
          return json(response, duplicate ? 200 : 201, { comment, duplicate });
        }
        return failNotFound();
      }
      if (method === 'DELETE' && path === '/api/visitors/session') {
        requireCanonicalOrigin(request, visitorOrigin);
        const linkPin = visitorLinkPin(request);
        await limitVisitors('leave', ingress.clientAddress(request));
        const sessionHash = visitorSessionHash(request);
        const visited = sessionHash && store.visitorLinks.seatOf(sessionHash);
        if (visited) await boardRequests.pass(visitedHere(visited), 'leave', sessionHash, [sessionHash, linkPin], ended => { if (ended) visitorLive?.invalidate(); });
        else if (linkPin !== null) store.visitorLinks.boardOf(sessionHash, linkPin); // Refuse, comme le départ d’une visite que ce lien n’a pas ouverte.
        response.appendHeader('Set-Cookie', visitorCookie('', 0, linkPin ?? undefined));
        return json(response, 200, { ok: true });
      }
      return failNotFound();
    }

    if (path.startsWith('/api/audience/')) {
      if (!audienceOrigin) return failNotFound();
      const address = ingress.clientAddress(request);
      if (path === '/api/audience/quiz-ranking') {
        if (!audienceQuizRankingEnabled) return failNotFound();
        if (method === 'GET') {
          await limitActivity('read', address);
          const scope = audienceScope(request);
          if (url.searchParams.size > 1 || (url.searchParams.size === 1 && !url.searchParams.has('cursor'))) {
            throw invalid('Page de classement invité invalide.');
          }
          return json(response, 200, store.activityAudience.readQuizRanking(audienceRequestHash(request), scope,
            url.searchParams.get('cursor')));
        }
        if (method === 'POST' && !url.search) {
          requireCanonicalOrigin(request, audienceOrigin);
          await limitActivity('answer', address);
          const scope = audienceScope(request);
          const input = await readJson(request, false, 512);
          if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'consent') || input.consent !== true) {
            throw invalid('Confirmez votre inscription au classement.');
          }
          const hash = audienceRequestHash(request);
          const ranking = await boardRequests.guest('rank', [hash, scope]);
          return json(response, 200, ranking);
        }
        return failNotFound();
      }
      if (url.search) return failNotFound();
      if (method === 'POST' && path === '/api/audience/join') {
        requireCanonicalOrigin(request, audienceOrigin);
        await limitActivity('join', address);
        const input = await readJson(request, false, 512);
        const { token, maxAgeSeconds, ...participation } = await limitActivity.guess(address, () => store.activityAudience.requireCode(audienceCodeInput(input)),
          () => boardRequests.guest('join', [audienceCodeInput(input), audienceRequestHash(request)]));
        if (token) response.appendHeader('Set-Cookie', audienceCookie(token, maxAgeSeconds));
        return json(response, 200, participation);
      }
      if (method === 'GET' && path === '/api/audience/round') {
        await limitActivity('read', address);
        const conditions = request.headersDistinct['if-none-match'];
        const { tag, notModified, ...participation } = store.activityAudience.read(
          audienceRequestHash(request), audienceScope(request), conditions?.length === 1 ? conditions[0] : null,
        );
        if (tag) response.setHeader('ETag', tag);
        if (notModified) {
          response.writeHead(304, { 'Cache-Control': 'no-store' });
          return response.end();
        }
        return json(response, 200, participation);
      }
      if (method === 'POST' && path === '/api/audience/round') {
        requireCanonicalOrigin(request, audienceOrigin);
        await limitActivity('answer', address);
        const scope = audienceScope(request);
        const input = activityAction(await readJson(request, false, 4 * 1024));
        if (input.action !== 'answer') throw invalid('Seule une réponse peut être envoyée depuis cette session.');
        const participation = await boardRequests.guest('answer', [audienceRequestHash(request), scope, input]);
        return json(response, 200, participation);
      }
      if (method === 'DELETE' && path === '/api/audience/session') {
        requireCanonicalOrigin(request, audienceOrigin);
        const scope = audienceScope(request);
        const hash = audienceRequestHash(request);
        if (hash) {
          await limitActivity('leave', address);
          await boardRequests.guest('leave', [hash, scope]);
        }
        return json(response, 200, { ok: true });
      }
      return failNotFound();
    }

    const { user, hash } = auth.requireSession(request);
    const member = { userId: user.id, sessionHash: hash };
    const reader = { response, ...member };
    /** Une limite a pu attendre la base : la session, contrôlée avant, se relit. Une personne déconnectée entre-temps n’obtient plus rien. */
    const signedIn = async limited => {
      if (await limited && auth.requireSession(request).hash !== hash) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
    };
    if (path === '/api/account/color-palette') {
      if (url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
      const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
      if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
        throw new RequestError(403, 'color_palette_account_changed', 'Rouvrez la palette avec le compte actif.');
      }
      if (method === 'GET') return json(response, 200, store.accountColorPalette.read(user.id, hash));
      const input = await readJson(request, false, 1024);
      return json(response, 200, store.accountColorPalette.replace(user.id, hash, input));
    }
    if (isContentLibraryPath(path)) {
      return answerContentLibrary({ request, response, url, user, hash, library: store.contentLibrary, withinBudget, heavyReads, json, readJson, segment,
        principal: organizationMemberPrincipal(request, user, hash, { requireAccountPin: true }) });
    }
    if (isBoardTemplatesPath(path)) {
      return answerBoardTemplates({ request, response, url, user, hash, templates: store.boardTemplates, breakoutActive: live.hasActiveBreakout, withinBudget, heavyReads, deliveredReads, templateRate, creating, json, readJson, segment,
        principal: organizationMemberPrincipal(request, user, hash, { requireAccountPin: true }) });
    }
    if (path === '/api/auth/sessions' && method === 'GET') {
      return json(response, 200, store.sessions(user.id, hash, sessionQuery(url.searchParams)));
    }
    const sessionMatch = /^\/api\/auth\/sessions(?:\/([^/]+))?$/.exec(path);
    if (sessionMatch && method === 'DELETE') {
      const pins = request.headersDistinct['x-canevif-account'];
      // Une page ouverte avant cette version n’envoie pas d’en-tête : sa session suffit.
      if (pins && (pins.length !== 1 || pins[0] !== user.id)) {
        throw new RequestError(403, 'account_changed', 'Le compte actif a changé. Rouvrez vos sessions.');
      }
      const publicId = sessionMatch[1] === undefined ? null : publicSessionId(segment(sessionMatch[1]));
      const ended = store.endSessions(user.id, hash, publicId);
      endSessions(ended);
      return json(response, 200, { endedCount: ended.length });
    }
    if (path === '/api/auth/profile' && !url.search) {
      const principal = accountPrincipal(request, user, hash);
      if (method === 'GET') return json(response, 200, store.accountProfile.read(user.id, hash, freshIdentity(user.id, hash)));
      if (method === 'PATCH') {
        await signedIn(limitPeople('issue', user.id));
        const name = profileInput(await readJson(request, false, 1024));
        requirePrincipalSession(request, principal);
        const { user: renamed, changed, boardIds } = store.accountProfile.rename(user.id, hash, name);
        if (changed) {
          live.renameAccount(user.id, name, boardIds);
          podEcho.renamed(user.id);
        }
        return json(response, 200, { user: renamed });
      }
      return failNotFound();
    }
    if (path === '/api/auth/password' && method === 'PUT' && !url.search) {
      accountPrincipal(request, user, hash);
      const ended = await auth.changePassword(request, await readJson(request, false, 4096), freshIdentity(user.id, hash));
      endSessions(ended);
      return json(response, 200, { endedCount: ended.length });
    }
    if (path === '/api/auth/oidc/unlink' && method === 'POST' && !url.search) {
      accountPrincipal(request, user, hash);
      const ended = await auth.removeIdentity(request, await readJson(request, false, 1024), freshIdentity(user.id, hash));
      endSessions(ended);
      return json(response, 200, { endedCount: ended.length });
    }
    if (path === '/api/search' && method === 'POST') {
      const principal = libraryPrincipal(request, user, hash);
      const { query, ...narrowed } = await readJson(request, false, 2048);
      const filter = searchFilter(narrowed);
      requirePrincipalSession(request, principal);
      if (searchTerms(query).length) await signedIn(searches.take(user.id));
      const found = await readBoard('search', reader, { query, principal, filter });
      if (!found) return;
      // Un tableau quitté pendant la recherche n’y paraît plus.
      const readable = desks.parallel && found.results.length ? store.stillReadable([...new Set(found.results.map(({ boardId }) => boardId))], user.id, principal) : undefined;
      return json(response, 200, { results: readable ? found.results.filter(({ boardId }) => readable.has(boardId)) : found.results });
    }
    if (path === '/api/organizations') {
      if (method === 'GET') {
        const organizations = store.organizations.list(user.id, libraryPrincipal(request, user, hash));
        // `boardsInSpace` : un tableau peut naître dans un espace sans salon. Un serveur plus ancien le rangerait dans les tableaux personnels.
        const boardsInSpace = true;
        const ai = id => assistant.enabled && aiReaches(id, assistant.offer) && { ai: true };
        if (!store.administrationInstalled()) return json(response, 200, { organizations: organizations.map(item => ({ ...item, ...ai(item.id) })), boardsInSpace });
        // Liste à part : une page plus ancienne ne prend pas un espace fermé pour un espace ouvert.
        const suspended = store.organizationSuspensions.mine(libraryPrincipal(request, user, hash));
        return json(response, 200, { organizations: organizations.map(item => ({ ...item, administrators: true, ...ai(item.id) })), boardsInSpace, ...(suspended.length && { suspended }) });
      }
      if (method === 'POST') {
        const { name, requestId } = await readJson(request, false, 1024);
        auth.requireSession(request);
        const organization = store.organizations.create(user.id, nameText(name, 'Le nom de l’organisation', 120), requestId == null ? undefined : identifier(requestId),
          libraryPrincipal(request, user, hash));
        return json(response, 201, { organization });
      }
      return failNotFound();
    }
    if (path.startsWith('/api/application/')) {
      return answerApplicationAdministration({
        request, response, url, administration: store.applicationAdministration, assistant, json, readJson, segment, failNotFound,
        principal: () => departurePrincipal(request, user, hash), requirePrincipalSession,
        limit: kind => signedIn(limitApplication(kind, user.id)),
        endSessions,
        visitorsChanged() {
          visitorLive?.invalidate();
          live.refreshVisitorLinks();
          podEcho.space(undefined, 'links');
        },
        spaceChanged: people => { for (const id of people) live.publishOrganizationChange(id); },
      });
    }
    const personMatch = /^\/api\/people\/([^/]+)$/.exec(path);
    if (personMatch) {
      if (url.search || method !== 'GET') return failNotFound();
      const principal = departurePrincipal(request, user, hash);
      await signedIn(limitPersonPage('read', user.id));
      const page = store.boardPeople.person(segment(personMatch[1]), user.id, principal);
      return page ? json(response, 200, page) : failNotFound();
    }
    const openingMatch = /^\/api\/organization-openings(?:\/([^/]+))?$/.exec(path);
    if (openingMatch) {
      const target = openingMatch[1];
      if (url.search || method !== (target ? 'POST' : 'GET')) return failNotFound();
      const principal = departurePrincipal(request, user, hash);
      await signedIn(limitOpenings(target ? 'issue' : 'read', user.id));
      if (!target) return json(response, 200, { openings: store.spaceOpenings.list(principal) });
      const action = spaceEntryInput(await readJson(request, false, 128));
      requirePrincipalSession(request, principal);
      const { entered, administrators, ...change } = store.spaceOpenings.enter(segment(target), principal, action);
      if (entered) refreshOrganizationAccess(change, user.id);
      for (const userId of administrators) {
        live.publishOrganizationChange(userId);
        live.publishAccountNotificationsChange(userId);
      }
      return json(response, 200, { entered });
    }
    if (['/api/invites/preview', '/api/organization-invites/preview'].includes(path) && method === 'POST') {
      const principal = invitationPrincipal(request, user, hash, { requireAccountPin: true });
      const { token } = await readJson(request, false, 1024);
      requirePrincipalSession(request, principal);
      if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw invalid('Lien d’invitation invalide.');
      return json(response, 200, { invitation: path === '/api/invites/preview' ? store.previewInvite(inviteDigest(token), user.id, principal)
        : store.organizations.previewInvite(organizationInviteDigest(token), user.id, principal) });
    }
    if (path === '/api/organization-invites/redeem' && method === 'POST') {
      const principal = invitationPrincipal(request, user, hash);
      const { token } = await readJson(request, false, 1024);
      requirePrincipalSession(request, principal);
      if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw invalid('Lien d’invitation invalide.');
      const change = store.organizations.redeemInvite(organizationInviteDigest(token), user.id, principal);
      refreshOrganizationAccess(change, user.id);
      return json(response, 200, { organization: change.organization, ...change.inviteKept && { inviteKept: true } });
    }
    const organizationMatch = /^\/api\/organizations\/([^/]+)\/(overview|members|spaces|invites|audit|directory-groups|classification|data-discovery|sso|retention|activity-audience-policy|visitor-options|visitor-link-policy|ai-policy|member-rules|identity-links|file-policy|color-palette|name|membership|administrators|ownership|suspensions|reactivation|mural-import|openings)(?:\/([^/]+))?$/.exec(path);
    if (organizationMatch) {
      const [, encodedOrg, section, target] = organizationMatch;
      const organizationId = segment(encodedOrg);
      if (section === 'overview' || section === 'members' && !target && method === 'GET' && url.search === '?details=1') {
        if (target || method !== 'GET' || section === 'overview' && url.search) return failNotFound();
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'administration_account_changed', 'Rouvrez l’administration avec le compte actif.');
        }
        return json(response, 200, section === 'overview' ? { overview: store.organizationOverview.read(organizationId, principal) }
          : { members: store.organizationOverview.members(organizationId, principal) });
      }
      if (section === 'name') {
        if (target || url.search || method !== 'PUT') return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        roomRate(user.id);
        const { name } = await readJson(request, false, 1024);
        requirePrincipalSession(request, principal);
        const { organization, people } = store.organizations.rename(organizationId, user.id, nameText(name, 'Le nom de l’organisation', 120), principal);
        for (const id of people) live.publishOrganizationChange(id);
        return json(response, 200, { organization });
      }
      if (section === 'mural-import') {
        if (url.search || method !== 'POST') return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        const importer = store.muralBulkImport;
        importer.authorize(organizationId, principal);
        if (target === 'plan') {
          const murals = muralPlanInput(await readJson(request, false, muralPlanBodyLimit));
          requirePrincipalSession(request, principal);
          return json(response, 200, importer.plan(organizationId, principal, murals));
        }
        if (target === 'boards') {
          const { created, already } = await creating({ userId: user.id, sessionHash: hash }, { request, response }, async create => {
            const bytes = await readCreation(request, user.id, muralBoardBodyLimit);
            requirePrincipalSession(request, principal);
            return create('importMural', [organizationId, principal, bytes]);
          });
          return json(response, created ? 201 : 200, { created, already });
        }
        if (target === 'undo') {
          const { passId } = await readJson(request, false, 256);
          requirePrincipalSession(request, principal);
          const { removed, kept } = importer.undo(organizationId, principal, passIdentifier(passId));
          for (const { boardId, recipients } of removed) {
            live.refreshMembers(boardId);
            live.publishNotifications(recipients, boardId);
          }
          return json(response, 200, { removed: removed.length, kept });
        }
        return failNotFound();
      }
      if (section === 'openings') {
        if (url.search || method !== (target ? 'POST' : 'GET') && (target || method !== 'PUT')) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, { opening: store.spaceOpenings.read(organizationId, principal) });
        const input = await readJson(request, false, 256);
        requirePrincipalSession(request, principal);
        if (method === 'PUT') return json(response, 200, { opening: store.spaceOpenings.change(organizationId, principal, spaceOpeningInput(input)) });
        const memberId = segment(target);
        const { change, opening } = store.spaceOpenings.decide(organizationId, principal, memberId, spaceRequestInput(input));
        // Un refus ne se dit pas : rien n’est envoyé à la personne.
        if (change) refreshOrganizationAccess(change, memberId);
        return json(response, 200, { opening });
      }
      if (section === 'suspensions' || section === 'reactivation') {
        if (url.search) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        const suspensions = store.organizationSuspensions;
        const memberId = target && segment(target);
        if (section === 'reactivation') {
          // Sans cible, la personne désactivée demande pour elle-même ; avec une cible, qui administre refuse la demande.
          if (method !== (memberId ? 'DELETE' : 'POST')) return failNotFound();
          await readJson(request, true, 256);
          requirePrincipalSession(request, principal);
          if (!memberId) return json(response, 200, suspensions.request(organizationId, principal));
          suspensions.decline(organizationId, principal, memberId);
          live.publishOrganizationChange(memberId);
          return json(response, 200, { ok: true });
        }
        if (method === 'GET') return json(response, 200, memberId ? { reactivation: suspensions.preview(organizationId, principal, memberId) }
          : { suspensions: suspensions.list(organizationId, principal) });
        if (method !== (memberId ? 'DELETE' : 'POST')) return failNotFound();
        const input = await readJson(request, false, 4096);
        requirePrincipalSession(request, principal);
        const changed = [];
        if (memberId) {
          refreshOrganizationAccess({ revokedBoardIds: [], ...suspensions.reactivate(organizationId, principal, memberId, reactivationInput(input)) }, memberId);
          changed.push(memberId);
        } else for (const { userId, ...change } of suspensions.suspend(organizationId, principal, suspensionInput(input))) {
          refreshOrganizationAccess(change, userId);
          changed.push(userId);
        }
        if (oidc.enabled) await Promise.all(changed.map(userId => oidc.forgetLink(organizationId, userId)));
        return json(response, 200, { ok: true });
      }
      if (section === 'administrators' || section === 'ownership') {
        if (url.search) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        const administrators = store.organizationAdministrators;
        if (section === 'administrators') {
          if (!target || method !== 'PUT') return failNotFound();
          const memberId = segment(target);
          const input = administratorRoleInput(await readJson(request, false, 256));
          requirePrincipalSession(request, principal);
          const { role, changed } = administrators.setRole(organizationId, principal, memberId, input);
          if (changed) live.publishOrganizationChange(memberId);
          return json(response, 200, { role });
        }
        if (!target && method === 'GET') return json(response, 200, { ownership: { offer: administrators.readOffer(organizationId, principal) } });
        if (!target && method === 'PUT') {
          const memberId = ownershipOfferInput(await readJson(request, false, 256));
          requirePrincipalSession(request, principal);
          const offer = administrators.offer(organizationId, principal, memberId);
          live.publishOrganizationChange(memberId);
          return json(response, 200, { offer });
        }
        const accepted = target === 'accept' && method === 'POST';
        if (!accepted && (target || method !== 'DELETE')) return failNotFound();
        await readJson(request, true, 256);
        requirePrincipalSession(request, principal);
        const { people } = administrators[accepted ? 'accept' : 'withdraw'](organizationId, principal);
        for (const id of people) live.publishOrganizationChange(id);
        return json(response, 200, { ok: true });
      }
      if (section === 'activity-audience-policy') {
        if (target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'activity_audience_account_changed', 'Rouvrez cette politique avec le compte actif.');
        }
        if (method === 'GET') return json(response, 200, { policy: store.organizationActivityAudience.read(organizationId, principal) });
        if (audienceOrigin) requireCanonicalOrigin(request, audienceOrigin);
        const input = organizationActivityAudienceInput(await readJson(request, false, 512));
        requirePrincipalSession(request, principal);
        return json(response, 200, { policy: store.organizationActivityAudience.change(organizationId, principal, input) });
      }
      if (section === 'ai-policy') {
        if (!assistant.enabled || target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, { policy: store.boardAi.readPolicy(organizationId, principal) });
        const input = await readJson(request, false, 4096);
        requirePrincipalSession(request, principal);
        return json(response, 200, { policy: store.boardAi.changePolicy(organizationId, principal, input) });
      }
      if (section === 'file-policy') {
        if (target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, { policy: store.organizationFilePolicy.read(organizationId, principal) });
        const input = organizationFilePolicyInput(await readJson(request, false, 1024));
        requirePrincipalSession(request, principal);
        const { policy, boardIds } = store.organizationFilePolicy.change(organizationId, principal, input);
        for (const boardId of boardIds) live.broadcast(boardId, { type: 'attachments-changed' });
        if (boardIds.length) podEcho.space(organizationId, 'files');
        return json(response, 200, { policy });
      }
      if (section === 'identity-links') {
        if (!target || url.search || method !== 'POST') return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        const memberId = segment(target);
        const until = oidc.enabled ? await oidc.linkAllowedUntil(organizationId, memberId) : undefined;
        store.identityLinks.authorize(organizationId, memberId, principal, { standing: !oidc.enabled || until !== undefined });
        if (!oidc.enabled) return failNotFound();
        const expiresAt = until ?? await oidc.allowLink(organizationId, memberId);
        // Partie ou désactivée pendant ce temps : son oubli a pu passer avant l’autorisation.
        if (!store.identityLinks.stillWaits(organizationId, memberId)) {
          await oidc.forgetLink(organizationId, memberId);
          throw new RequestError(409, 'identity_link_unneeded', 'Cette personne n’attend aucune autorisation dans cet espace.');
        }
        return json(response, 200, { expiresAt: new Date(expiresAt).toISOString() });
      }
      if (section === 'member-rules') {
        if (target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, { rules: store.organizationMemberRules.read(organizationId, principal) });
        const input = organizationMemberRulesInput(await readJson(request, false, 1024));
        requirePrincipalSession(request, principal);
        return json(response, 200, { rules: store.organizationMemberRules.change(organizationId, principal, input) });
      }
      if (section === 'color-palette') {
        if (target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = departurePrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, { palette: store.organizationColorPalette.read(organizationId, principal) });
        const input = await readJson(request, false, 1024);
        requirePrincipalSession(request, principal);
        return json(response, 200, { palette: store.organizationColorPalette.change(organizationId, principal, input) });
      }
      if (section === 'visitor-options') {
        if (target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'visitor_link_account_changed', 'Rouvrez ce réglage avec le compte actif.');
        }
        if (method === 'GET') return json(response, 200, { options: store.organizationVisitorOptions.read(organizationId, principal) });
        if (visitorOrigin) requireCanonicalOrigin(request, visitorOrigin);
        const input = organizationVisitorOptionsInput(await readJson(request, false, 1024));
        requirePrincipalSession(request, principal);
        const options = store.organizationVisitorOptions.change(organizationId, principal, input);
        if (options.revision !== input.expectedRevision) {
          visitorLive?.invalidate();
          live.refreshVisitorLinks(organizationId);
          podEcho.space(organizationId, 'links');
        }
        return json(response, 200, { options });
      }
      if (section === 'visitor-link-policy') {
        if (target || url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'visitor_link_account_changed', 'Rouvrez cette politique avec le compte actif.');
        }
        if (method === 'GET') return json(response, 200, { policy: store.organizationVisitorPolicy.read(organizationId, principal) });
        if (visitorOrigin) requireCanonicalOrigin(request, visitorOrigin);
        const input = organizationVisitorPolicyInput(await readJson(request, false, 4096));
        requirePrincipalSession(request, principal);
        const policy = store.organizationVisitorPolicy.change(organizationId, principal, input);
        if (policy.version !== input.expectedVersion) {
          visitorLive?.invalidate();
          live.refreshVisitorLinks(organizationId);
          podEcho.space(organizationId, 'links');
        }
        return json(response, 200, { policy });
      }
      if (section === 'retention') {
        if (target ? method !== 'PUT' || url.search : method !== 'GET') return failNotFound();
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'board_retention_account_changed', 'Rouvrez la rétention avec le compte actif.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (!target) return json(response, 200, store.boardRetention.list(organizationId, principal, boardRetentionQuery(url.searchParams)));
        const boardId = segment(target);
        const input = boardRetentionHoldInput(await readJson(request, false, 512));
        requirePrincipalSession(request, principal);
        return json(response, 200, store.boardRetention.setHold(organizationId, boardId, principal, input));
      }
      if (section === 'sso') {
        if (target !== 'preflight' || method !== 'GET' || url.search) return failNotFound();
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'sso_preflight_account_changed', 'Rouvrez le bilan SSO avec le compte actif.');
        }
        return json(response, 200, { preflight: store.ssoPreflight(organizationId, organizationMemberPrincipal(request, user, hash), {
          issuer: oidcConfig?.issuer ?? null, verificationOwner: oidc.verificationOwner, scim: scimConfig,
        }) });
      }
      if (section === 'data-discovery') {
        const reportRequest = target === 'report' && method === 'GET';
        if (!reportRequest && ((target && target !== 'schedule') || url.search || (method !== 'GET' && method !== 'PUT'))) return failNotFound();
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'discovery_account_changed', 'Rouvrez la détection avec le compte actif.');
        const principal = organizationMemberPrincipal(request, user, hash);
        if (reportRequest) {
          return json(response, 200, { report: store.discovery.report(organizationId, user.id, discoveryReportQuery(url.searchParams), principal) });
        }
        if (method === 'GET') return json(response, 200, target ? { schedule: store.discoverySchedule.read(organizationId, user.id, principal) }
          : store.discovery.admin(organizationId, user.id, principal));
        const input = await readJson(request, false, target ? 512 : 256 * 1024);
        requirePrincipalSession(request, principal);
        return json(response, 200, target ? { schedule: store.discoverySchedule.save(organizationId, user.id, input, principal) }
          : store.discovery.save(organizationId, user.id, input, principal));
      }
      if (section === 'classification') {
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'classification_account_changed', 'Rouvrez la classification avec le compte actif.');
        const principal = organizationMemberPrincipal(request, user, hash);
        if (target === 'automation-impact' && method === 'GET') {
          const expected = url.searchParams.get('version');
          if (url.searchParams.size !== 1 || expected === null || !/^(0|[1-9][0-9]{0,15})$/u.test(expected)) {
            throw invalid('Version de la politique automatique invalide.');
          }
          return json(response, 200, { impact: store.classificationAutomation.impact(organizationId, user.id, { expectedVersion: Number(expected) }, principal) });
        }
        if (target === 'automation') {
          if (url.search) return failNotFound();
          if (method === 'GET') return json(response, 200, { automation: store.classificationAutomation.read(organizationId, user.id, principal) });
          const action = { PUT: 'save', POST: 'publish', DELETE: 'discard' }[method];
          if (!action) return failNotFound();
          const input = await readJson(request, false, 1_024);
          requirePrincipalSession(request, principal);
          return json(response, 200, { automation: store.classificationAutomation.edit(organizationId, user.id, input, action, principal) });
        }
        if (!target && method === 'GET') {
          return json(response, 200, { state: store.classifications.admin(organizationId, user.id, principal) });
        }
        if (target === 'impact' && method === 'GET') {
          const version = url.searchParams.get('version');
          if (url.searchParams.size !== 1 || version === null || !/^(0|[1-9][0-9]{0,15})$/u.test(version)) throw invalid('Version de l’aperçu de classification invalide.');
          return json(response, 200, { impact: store.classifications.impact(organizationId, user.id, Number(version), principal) });
        }
        if (!target && method === 'PUT') {
          const input = requireRecord(await readJson(request, false, 128 * 1024));
          if (Object.keys(input).length !== 2 || !Object.hasOwn(input, 'expectedVersion') || !Object.hasOwn(input, 'catalog')) {
            throw invalid('Brouillon de classification invalide.');
          }
          requirePrincipalSession(request, principal);
          const { state } = store.classifications.save(organizationId, user.id, input.expectedVersion, input.catalog, principal);
          return json(response, 200, { state });
        }
        const publish = target === 'publish' && method === 'POST';
        const discard = target === 'draft' && method === 'DELETE';
        if (publish || discard) {
          const input = requireRecord(await readJson(request, false, 256));
          if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'expectedVersion')) throw invalid('Version de classification requise.');
          requirePrincipalSession(request, principal);
          const result = publish ? store.classifications.publish(organizationId, user.id, input.expectedVersion, principal)
            : store.classifications.discard(organizationId, user.id, input.expectedVersion, principal);
          if (result.publishedChanged) {
            live.refreshClassifications(organizationId);
            podEcho.space(organizationId, 'classification');
            visitorLive?.invalidate();
          }
          return json(response, 200, { state: result.state });
        }
        return failNotFound();
      }
      if (section === 'audit' && !target && method === 'GET') {
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        return json(response, 200, store.organizationAudit.list(organizationId, user.id, auditQuery(url.searchParams), principal));
      }
      if (section === 'audit' && (target === 'export' || target === 'changes') && method === 'GET') {
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'audit_account_changed', 'Le compte actif a changé. Rouvrez le journal d’audit.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (target === 'changes') {
          return json(response, 200, store.organizationAudit.changes(organizationId, user.id, auditChangesQuery(url.searchParams), principal));
        }
        const csv = store.organizationAudit.exportCsv(organizationId, user.id, auditQuery(url.searchParams, { exportFile: true }), principal);
        return response.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="journal-audit.csv"',
          'Content-Length': Buffer.byteLength(csv), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        }).end(csv);
      }
      if (section === 'directory-groups' && !target && method === 'GET') {
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'directory_group_account_changed', 'Le compte actif a changé. Rouvrez le catalogue des groupes.');
        }
        const cursors = url.searchParams.getAll('cursor');
        if (url.searchParams.size !== cursors.length || cursors.length > 1) throw invalid('Pagination du catalogue invalide.');
        const cursor = cursors.length ? identifier(cursors[0]) : null;
        return json(response, 200, store.directoryGroups(organizationId, user.id, cursor,
          organizationMemberPrincipal(request, user, hash)));
      }
      if (section === 'members') {
        const principal = administrationPrincipal(request, user, hash, { requireAccountPin: true, pinRequired: store.administrationInstalled() });
        if (!target && method === 'GET') return json(response, 200, { members: store.organizations.members(organizationId, user.id, principal) });
        if (target && method === 'GET') {
          const heirs = url.searchParams.getAll('heir');
          if (url.searchParams.size !== 1 || heirs.length !== 1) throw invalid('Indiquez qui reçoit les tableaux.');
          return json(response, 200, store.organizationDepartures.previewHandover(organizationId, user.id, segment(target), identifier(heirs[0]), departurePrincipal(request, user, hash)));
        }
        if (target && method === 'DELETE') {
          const memberId = segment(target);
          const input = await readJson(request, true, 1024);
          requirePrincipalSession(request, principal);
          if (Object.keys(input).length) {
            const handover = handoverInput(input);
            const { transferred, ...change } = store.organizationDepartures.handOver(organizationId, user.id, memberId, hash, handover, departurePrincipal(request, user, hash));
            refreshOrganizationAccess(change, memberId);
            if (transferred) live.publishOrganizationChange(handover.heirId);
            if (oidc.enabled) await oidc.forgetLink(organizationId, memberId);
            return json(response, 200, { ok: true });
          }
          refreshOrganizationAccess(store.organizations.revokeMember(organizationId, user.id, memberId, principal), memberId);
          if (oidc.enabled) await oidc.forgetLink(organizationId, memberId);
          return json(response, 200, { ok: true });
        }
      }
      if (section === 'membership' && !target && !url.search && (method === 'GET' || method === 'DELETE')) {
        const principal = departurePrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.organizationDepartures.membership(organizationId, user.id, principal));
        const { token } = await readJson(request, false, 1024);
        requirePrincipalSession(request, principal);
        const { heirId, ...change } = store.organizationDepartures.leaveOrganization(organizationId, user.id, hash, token, principal);
        refreshOrganizationAccess(change, user.id);
        live.publishOrganizationChange(heirId);
        if (oidc.enabled) await oidc.forgetLink(organizationId, user.id);
        return json(response, 200, { ok: true });
      }
      if (section === 'spaces' && !target) {
        const principal = administrationPrincipal(request, user, hash, { requireAccountPin: true, pinRequired: store.administrationInstalled() });
        if (method === 'GET') return json(response, 200, { spaces: store.roomNotes.annotate(user.id, store.organizations.listSpaces(organizationId, user.id, principal)), roomNotes: true });
        if (method === 'POST') {
          const { name, requestId, outside } = await readJson(request, false, 1024);
          requirePrincipalSession(request, principal);
          const space = store.organizations.createSpace(organizationId, user.id, nameText(name, 'Le nom du salon', 120), principal, requestId == null ? undefined : identifier(requestId), { outside: outside === true });
          return json(response, 201, { space: store.roomNotes.annotate(user.id, [space])[0] });
        }
      }
      if (section === 'invites' && !url.search && (target ? method === 'DELETE' : method === 'GET')) {
        const principal = departurePrincipal(request, user, hash);
        if (!target) return json(response, 200, { invites: store.organizationInvites.list(organizationId, user.id, principal) });
        store.organizationInvites.revoke(organizationId, user.id, segment(target), principal);
        return json(response, 200, { ok: true });
      }
      if (section === 'invites' && !target && method === 'POST') {
        const principal = administrationPrincipal(request, user, hash, { pinRequired: store.administrationInstalled() });
        const { role = 'member' } = await readJson(request, true, 1024) ?? {};
        if (role !== 'member' && role !== 'guest') throw invalid('Type d’invitation invalide.');
        requirePrincipalSession(request, principal);
        const token = randomBytes(32).toString('hex');
        const expiry = Date.now() + inviteLifetime;
        store.organizations.createInvite(organizationId, user.id, organizationInviteDigest(token), expiry, principal, role);
        return json(response, 201, { token, expiresAt: new Date(expiry).toISOString() });
      }
      return failNotFound();
    }
    const spaceSettings = /^\/api\/spaces\/([^/]+)(?:\/(membership|removal|favorite))?$/.exec(path);
    if (spaceSettings) {
      const spaceId = segment(spaceSettings[1]);
      const section = spaceSettings[2];
      const departures = store.organizationDepartures;
      const principal = departurePrincipal(request, user, hash);
      if (section === 'removal' && method === 'GET') {
        // `destination=` vide : les tableaux restent sans salon.
        const destination = url.searchParams.get('destination');
        return json(response, 200, departures.previewSpaceRemoval(spaceId, user.id, destination === null ? undefined : destination ? identifier(destination) : null, principal));
      }
      if (url.search) return failNotFound();
      if (section === 'membership' && method === 'GET') return json(response, 200, departures.spaceMembership(spaceId, user.id, principal));
      if (section === 'membership' && method === 'DELETE') {
        const { token } = await readJson(request, false, 1024);
        requirePrincipalSession(request, principal);
        refreshOrganizationAccess(departures.leaveSpace(spaceId, user.id, hash, token, principal), user.id);
        return json(response, 200, { ok: true });
      }
      if (section === 'favorite' && (method === 'PUT' || method === 'DELETE')) {
        roomRate(user.id);
        return json(response, 200, store.roomNotes.favorite(user.id, hash, spaceId, method === 'PUT', principal));
      }
      if (section || (method !== 'PATCH' && method !== 'DELETE')) return failNotFound();
      const input = await readJson(request, false, 4096);
      requirePrincipalSession(request, principal);
      if (method === 'PATCH') {
        roomRate(user.id);
        const { space, changed, people } = departures.renameSpace(spaceId, user.id, roomSettingsInput(input), principal);
        if (changed) for (const id of new Set([user.id, ...people])) live.publishOrganizationChange(id);
        return json(response, 200, { space: store.roomNotes.annotate(user.id, [space])[0] });
      }
      const { organizationId, spaceId: destinationId, moved, people } = departures.removeSpace(spaceId, user.id, hash, spaceRemovalInput(input), principal);
      for (const { boardId, notifications } of moved) {
        live.refreshMembers(boardId, { sceneUnchanged: true });
        if (notifications.length) live.publishNotifications(notifications, boardId);
        live.broadcast(boardId, { type: 'board-space-changed', spaceId: destinationId, organizationId });
      }
      if (moved.length) podEcho.space(organizationId, 'space');
      visitorLive?.invalidate();
      for (const id of new Set([user.id, ...people])) live.publishOrganizationChange(id);
      return json(response, 200, { ok: true });
    }
    const spaceMatch = /^\/api\/spaces\/([^/]+)\/(members|group-grants|classification-default)(?:\/([^/]+))?$/.exec(path);
    if (spaceMatch) {
      const [, encodedSpace, section, target] = spaceMatch;
      const spaceId = segment(encodedSpace);
      if (section === 'classification-default') {
        if (target || (method !== 'GET' && method !== 'PUT')) return failNotFound();
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'classification_account_changed', 'Rouvrez la classification avec le compte actif.');
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') {
          return json(response, 200, { classification: store.classifications.spaceDefault(spaceId, user.id, principal) });
        }
        const input = await readJson(request, false, 1024);
        requirePrincipalSession(request, principal);
        return json(response, 200, { classification: store.classifications.setSpaceDefault(spaceId, user.id, input, principal) });
      }
      const principal = (section === 'members' ? administrationPrincipal : organizationMemberPrincipal)(request, user, hash, { requireAccountPin: true, ...(section === 'members' && { pinRequired: store.administrationInstalled() }) });
      if (section === 'group-grants') {
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'space_group_account_changed', 'Le compte actif a changé. Rouvrez le partage du salon.');
        }
        if (!target && method === 'GET') return json(response, 200, store.spaceGroupGrants(spaceId, user.id, principal));
        if (!target || method !== 'PUT') return failNotFound();
        const groupId = segment(target);
        const { role, expectedRole } = await readGroupGrant(request);
        const { access, catalog } = store.changeSpaceGroupGrant(spaceId, user.id, groupId, role, expectedRole, principal);
        if (access) publishGroupAccess(access);
        return json(response, 200, catalog);
      }
      if (!target && method === 'GET') return json(response, 200, { members: store.organizations.spaceMembers(spaceId, user.id, principal) });
      if (target && (method === 'PUT' || method === 'DELETE')) {
        const { role = null, expectedRole } = await readJson(request, method === 'DELETE', 1024);
        requirePrincipalSession(request, principal);
        if (method === 'PUT' ? !roles.has(role) : role !== null) throw invalid('Rôle dans le salon invalide.');
        // À plusieurs administrateurs, chacun dit l’accès qu’il a sous les yeux.
        if (expectedRole === undefined ? store.administrationInstalled() : expectedRole !== null && !roles.has(expectedRole)) throw invalid('Rôle affiché invalide.');
        const memberId = segment(target);
        const change = store.organizations.changeSpaceMember(spaceId, user.id, memberId, role, principal, expectedRole);
        refreshOrganizationAccess(change, memberId);
        return json(response, 200, { members: change.members });
      }
      return failNotFound();
    }
    if (path === '/api/auth/draft-key' && method === 'POST') {
      return json(response, 200, { userId: user.id, key: store.draftKey(user.id) });
    }
    if (path === '/api/notifications/preferences') {
      if (url.search || (method !== 'GET' && method !== 'PUT')) return failNotFound();
      const pins = request.headersDistinct['x-canevif-account'];
      if (pins?.length !== 1 || pins[0] !== user.id) {
        throw new RequestError(403, 'notification_preferences_account_changed', 'Rouvrez l’activité avec le compte actif.');
      }
      if (method === 'GET') return json(response, 200, store.notifications.preferences(user.id));
      const input = await readJson(request, false, 128);
      if (Object.hasOwn(input, 'kind')) return json(response, 200, store.setNotificationChoice(user.id, hash, notificationChoiceInput(input)));
      if (Object.keys(input).length !== 1 || typeof input.cardAssignments !== 'boolean') {
        throw invalid('La préférence d’attribution doit être activée ou désactivée.');
      }
      return json(response, 200, store.setNotificationPreferences(user.id, hash, input.cardAssignments));
    }
    if (path === '/api/notifications' && method === 'GET') {
      const principal = notificationPrincipal(request, user, hash);
      const query = notificationQuery(url.searchParams);
      // Lu ici et envoyé aussitôt, droits compris ; quarante relevés demandés ensemble laissent passer le reste entre deux.
      return void await inboxTurn(() => {
        readAt(podRights?.withdrawn() ?? 0); // Tout se relit ici : un retrait survenu pendant l’attente ne coupe pas la réponse.
        requirePrincipalSession(request, principal);
        const page = store.notifications.list(user.id, query, principal);
        // Les demandes d’accès accompagnent la première page ; elles ne se marquent pas comme lues.
        const accessRequests = query.cursor || query.boardId ? null : store.accessRequests.notices(user.id, principal);
        const spaceRequests = accessRequests ? store.spaceOpenings.waiting(principal) : [];
        json(response, 200, { ...page, ...(accessRequests && (accessRequests.received.length || accessRequests.accepted.length) && { accessRequests }),
          ...(spaceRequests.length && { spaceRequests }) });
      }, () => response.destroyed);
    }
    const notificationMatch = /^\/api\/notifications\/([^/]+)$/.exec(path);
    if (notificationMatch && method === 'PATCH') {
      const principal = notificationPrincipal(request, user, hash);
      const { read } = await readJson(request);
      requirePrincipalSession(request, principal);
      if (typeof read !== 'boolean') throw invalid('État de lecture invalide.');
      const { notification, unreadCount, changed } = store.notifications.setRead(user.id, segment(notificationMatch[1]), read, principal);
      if (changed) live.publishNotifications([user.id], notification.boardId);
      return json(response, 200, { notification, unreadCount });
    }
    if (path === '/api/invites/redeem' && method === 'POST') {
      const principal = invitationPrincipal(request, user, hash);
      const { token } = await readJson(request);
      requirePrincipalSession(request, principal);
      if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw invalid('Lien d’invitation invalide.');
      await signedIn(limitInvitations('read', user.id));
      requirePrincipalSession(request, principal);
      const { inviteKept, ...board } = store.redeemInvite(inviteDigest(token), user.id, principal);
      if (inviteKept) return json(response, 200, { board, inviteKept });
      live.refreshMembers(board.id);
      live.publishNotifications([store.boardOwner(board.id)], board.id);
      return json(response, 200, { board });
    }
    if (path === '/api/boards/import' && method === 'POST') {
      const board = await creating({ userId: user.id, sessionHash: hash }, { request, response }, async create => {
        const bytes = await readCreation(request, user.id, 16 * 1024 * 1024);
        auth.requireSession(request);
        const { headersDistinct } = request;
        return create('importBoard', [bytes, {
          account: headersDistinct['x-canevif-account'], shapeLabels: headersDistinct['x-canevif-native-archive-shape-labels'],
          cellFormats: headersDistinct['x-canevif-native-archive-cell-formats'],
        }, organizationMemberPrincipal(request, user, hash)]);
      });
      return json(response, 201, { board });
    }
    if (path === '/api/boards/import-batch' && method === 'DELETE') {
      requireImportAccount(request.headersDistinct['x-canevif-account'], user.id);
      const { importId } = await readJson(request);
      const abandoned = store.abandonBoardBatchImport(user.id, hash, identifier(importId));
      return json(response, 200, { abandoned });
    }
    if (path === '/api/boards/import-batch' && method === 'POST') {
      requireImportAccount(request.headersDistinct['x-canevif-account'], user.id);
      const lifetime = new AbortController();
      const signal = AbortSignal.any([lifetime.signal, batchImportLifetime.signal]);
      const disconnected = () => lifetime.abort(new DOMException('The request is over.', 'AbortError'));
      response.once('close', disconnected);
      const checkConnection = () => {
        if (response.destroyed) disconnected();
        signal.throwIfAborted();
      };
      try {
        checkConnection();
        const bytes = await readJson(request, false, boardBatchImportBodyLimit, true);
        checkConnection();
        requireImportAccount(request.headersDistinct['x-canevif-account'], auth.requireSession(request).user.id);
        const plan = await batchImportExecutor.prepare(bytes, { signal });
        checkConnection();
        requireImportAccount(request.headersDistinct['x-canevif-account'], user.id);
        const boards = await store.importStagedBoardBatch(user.id, hash, plan, {
          signal, checkConnection, principal: organizationMemberPrincipal(request, user, hash),
        });
        return json(response, 201, { boards });
      } finally {
        response.off('close', disconnected);
      }
    }
    if (path === '/api/boards/archived' && method === 'GET') {
      return json(response, 200, store.archivedBoards(user.id, archiveQuery(url.searchParams),
        organizationMemberPrincipal(request, user, hash)));
    }
    const archivedMatch = /^\/api\/boards\/archived\/([^/]+)$/.exec(path);
    if (archivedMatch && method === 'GET' && !url.search) {
      return json(response, 200, { archive: store.archivedBoard(segment(archivedMatch[1]), user.id, departurePrincipal(request, user, hash)) });
    }
    if (path === '/api/boards/native-archive-batch' && method === 'POST' && !url.search) {
      const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
      if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) throw nativeArchiveBatchForbidden();
      const boardIds = nativeArchiveBatchInput(await readJson(request, false, 2048));
      requirePrincipalSession(request, principal);
      reads(boardIds, principal);
      if (boardIds.some(id => store.organizations.isBoardGuest(id, user.id))) throw guestForbidden();
      if (request.aborted || response.destroyed) return;
      // La place se prend avant la préparation, qu’un poste peut faire pendant que d’autres demandes arrivent.
      const place = nativeArchivePlaces(user.id);
      let zip, omitted = 0;
      try {
        // Des sous-groupes ouverts dans un autre pod se lisent en base ; la dernière lecture voit ceux qui ont commencé pendant la préparation.
        const busy = id => live.hasActiveBreakout(id);
        const packed = await readBoard('archives', reader, () => ({ boardIds, principal, busy: boardIds.filter(busy) }));
        const confirm = () => confirmArchives(store, { boardIds, userId: user.id, principal, busy }, packed);
        if (packed && (pods || desks.parallel)) confirm();
        // L’inscription au journal a pu attendre : les droits et les étapes masquées se relisent avant l’envoi.
        if (packed && !response.destroyed && recordExport(boardIds, user.id)) confirm();
        zip = packed?.body;
        omitted = packed?.omitted ?? 0;
      } catch (error) { place(); throw error; }
      if (!zip || response.destroyed) return place();
      response.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': zip.byteLength,
        'Content-Disposition': `attachment; filename="${nativeArchiveBatchFilename}"`,
        ...(omitted && { 'X-Canevif-Omitted-Steps': omitted }),
        'Cache-Control': 'private, no-store, no-transform',
      });
      return sendSteadily(response, zip, place);
    }
    if (path === '/api/boards') {
      if (method === 'GET') return sendWritten(response, await readBoard('boards', reader, { principal: libraryPrincipal(request, user, hash),
        extra: { nativeArchiveBatch: true, boardDeparture: true, personPage: true, templates: true } }));
      if (method === 'POST') {
        const principal = libraryPrincipal(request, user, hash);
        const { name, spaceId, organizationId, requestId } = await readJson(request);
        auth.requireSession(request);
        const board = store.createBoard(user.id, nameText(name, 'Le nom du tableau', 120),
          spaceId == null ? undefined : identifier(spaceId), principal,
          organizationId == null ? undefined : identifier(organizationId), requestId == null ? undefined : identifier(requestId));
        return json(response, 201, { board });
      }
      return failNotFound();
    }

    const boardMatch = /^\/api\/boards\/([^/]+)(?:\/(share|group-grants|invite|visitor-link|local-data-key|visitor-comments|comments|comment-follows|sticky-reactions|history|object-history|note-last-editors|note-clusters|note-color-clusters|note-tag-clusters|note-author-clusters|note-keyword-clusters|note-theme-clusters|ai|connector-steps|connector-attachments|grid-areas|area-layouts|versions|replays|version-embed|live-embed|duplicate|archive|restore|favorite|workshop|activities|voting|private-workshop|access-requests|general-access|ownership|facilitators|membership|people|start-view|preview|presenter-notes|presentation-sequence|presentation-outline|presentation-quiz|timeline-milestones|room-chat|appearance|cover|classification|data-discovery|synced-copies|frame-stages|attachments|attachment-pages|attachment-transcripts|attachment-previews|document-suggestions|document-export|space-move|table-fields|table-shared-view|native-archive|read-grants|note-grants|object-lock|object-conversion|image-crops|scene-placements|space-colors)(?:\/([^/]+))?)?$/.exec(path);
    if (!boardMatch) return failNotFound();
    const boardId = segment(boardMatch[1]);
    const [, , section, itemId] = boardMatch;
    if (method === 'GET' || method === 'HEAD' || section === 'voting') reads([boardId], organizationMemberPrincipal(request, user, hash));
    if (store.organizations.isBoardGuest(boardId, user.id) && !guestMay(method, section, itemId)) throw guestForbidden();

    switch (section) {
      case 'image-crops': {
        if (!itemId || url.search || (method !== 'GET' && method !== 'PUT')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        const scopes = request.headersDistinct['x-canevif-draft-scope'];
        if (scopes?.length !== 1) throw new RequestError(403, 'write_scope_changed', 'Rouvrez le tableau en édition.');
        const scope = identifier(scopes[0]);
        const objectId = identifier(segment(itemId));
        const input = method === 'PUT' ? await readJson(request, false, 768 * 1024) : undefined;
        requirePrincipalSession(request, principal);
        if (method === 'GET') return json(response, 200, store.getImageCropAction(boardId, user.id, objectId, scope, principal, live.nativeObjectEditContextBlocked(boardId)));
        const { receipt } = await boardRequests.write(boardId, 'imageCrop', member, () => [objectId, scope, input, principal, live.nativeObjectEditContextBlocked(boardId)], result => {
          if (result.commit) {
            const { settled, ...applied } = result.commit;
            live.publishOperations(boardId, [applied, ...settled]);
          }
          return result;
        });
        return json(response, 200, { receipt });
      }
      case 'object-conversion': {
        if (method !== 'POST' || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'object_conversion_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        if (!itemId) {
          const inputs = objectConversionBatchInput(await readJson(request, false, 1024 * 1024));
          requirePrincipalSession(request, principal);
          const results = await boardRequests.write(boardId, 'convertObjects', member, [inputs, principal], converted => {
            live.publishObjectConversions(boardId, converted.filter(({ commit }) => commit));
            return converted;
          });
          return json(response, results.some(({ commit }) => commit) ? 201 : 200, { receipts: results.map(({ receipt }) => receipt) });
        }
        const objectId = identifier(segment(itemId));
        const input = objectConversionInput(await readJson(request, false, 96 * 1024));
        requirePrincipalSession(request, principal);
        const result = await boardRequests.write(boardId, 'convertObject', member, [objectId, input, principal], converted => {
          if (converted.commit) live.publishObjectConversion(boardId, converted);
          return converted;
        });
        return json(response, result.commit ? 201 : 200, { receipt: result.receipt });
      }
      case 'sticky-reactions': {
        if (!itemId || (method !== 'GET' && method !== 'PUT' && method !== 'PATCH')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'sticky_reaction_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        const objectId = identifier(segment(itemId));
        if (method === 'GET') {
          const revision = url.searchParams.get('revision');
          const named = store.stickyReactions.namesAvailable && stickyReactionNamesInput(url.searchParams.get('names'));
          if (url.searchParams.size !== (named ? 2 : 1) || !/^(?:0|[1-9][0-9]*)$/u.test(revision ?? '') || !Number.isSafeInteger(Number(revision))) {
            throw invalid('Révision du post-it invalide.');
          }
          // Survoler les réactions n’épuise pas les lectures du volet.
          await signedIn(limitStickyReactions(typeof named === 'string' ? 'names' : 'read', user.id));
          return json(response, 200, store.stickyReactions.read(boardId, user.id, principal, objectId, Number(revision), named));
        }
        if (url.search) break;
        await signedIn(limitStickyReactions('write', user.id));
        if (method === 'PATCH') {
          const input = stickyReactionToggleInput(await readJson(request, false, 256));
          requirePrincipalSession(request, principal);
          const { present } = await boardRequests.write(boardId, 'toggleReaction', member, [principal, objectId, input], result => {
            live.publishStickyReactions(boardId, objectId, result.createdRevision);
            return result;
          });
          return json(response, 200, { present });
        }
        const input = stickyReactionInput(await readJson(request, false, 256));
        requirePrincipalSession(request, principal);
        const { state } = await boardRequests.write(boardId, 'writeReaction', member, [principal, objectId, input], result => {
          if (result.changed) live.publishStickyReactions(boardId, objectId, result.state.createdRevision);
          return result;
        });
        return json(response, 200, state);
      }
      case 'read-grants':
      case 'note-grants': {
        const notes = section === 'note-grants';
        const allowsGrants = notes ? allowsBoardNoteGrants : allowsBoardReadGrants;
        // La personne qui possède le tableau a la commande sous les yeux : lui dire ce qui manque, sans rien ouvrir. Les autres lisent un tableau sans jetons.
        if (!notes && !allowsGrants(request) && method === 'GET' && !itemId && !url.search && store.boardOwner(boardId) === user.id) {
          throw new RequestError(409, 'read_grants_need_https', 'Les jetons de lecture demandent une adresse en https://. Qui gère Canevif la règle avec CANEVIF_PUBLIC_ORIGIN et CANEVIF_SECURE_COOKIES=1, comme le décrit le guide d’installation.');
        }
        if (!allowsGrants?.(request) || url.search || (itemId ? method !== 'DELETE' : !['GET', 'POST'].includes(method))) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          const code = notes ? 'note_grant_account_changed' : 'read_grant_account_changed';
          throw new RequestError(403, code, 'Rouvrez le tableau avec le compte actif.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        const grants = notes ? store.boardNoteGrants : store.boardReadGrants;
        if (method === 'GET') return json(response, 200, grants.list(boardId, user.id, principal));
        if (notes && noteApiOrigin) requireCanonicalOrigin(request, noteApiOrigin);
        if (method === 'DELETE') return json(response, 200, grants.revoke(boardId, user.id, hash, identifier(segment(itemId)), principal));
        const limit = notes ? limitBoardNoteGrants : limitBoardReadGrants;
        await signedIn(limit('issue', user.id));
        const parse = notes ? boardNoteGrantInput : boardReadGrantInput;
        const input = parse(await readJson(request, false, 1024));
        requirePrincipalSession(request, principal);
        return json(response, 201, grants.issue(boardId, user.id, hash, input, principal));
      }
      case 'native-archive': {
        if (method !== 'GET' || itemId || url.search) break;
        const versions = request.headersDistinct['x-canevif-native-archive-version'];
        if (versions && (versions.length !== 1 || !['1', '2', '3'].includes(versions[0]))) {
          throw invalid('La version demandée de l’archive native est inconnue.');
        }
        const version = versions ? Number(versions[0]) : 1;
        const shapeLabels = nativeArchiveShapeLabels(request.headersDistinct['x-canevif-native-archive-shape-labels'], version >= 2);
        const cellFormats = nativeArchiveCellFormats(request.headersDistinct['x-canevif-native-archive-cell-formats'], version >= 2);
        const links = request.headersDistinct['x-canevif-native-archive-links'];
        if (links && (version < 2 || links.length !== 1 || links[0] !== '1')) {
          throw invalid('L’export des liens de sélection exige une archive native de version 2 ou 3.');
        }
        const pins = request.headersDistinct['x-canevif-account'];
        if ((version >= 2 || pins) && (pins?.length !== 1 || pins[0] !== user.id)) {
          throw new RequestError(403, 'native_archive_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: version >= 2 });
        const readArchive = () => readBoard('archive', reader, { boardId, principal, version, options: { links: Boolean(links), shapeLabels, cellFormats,
          highlights: readsHighlights(request) } });
        let archive = await readArchive();
        // L’inscription au journal a pu attendre : les droits et les étapes masquées se relisent avant l’envoi.
        if (archive && recordExport([boardId], user.id)) archive = await readArchive();
        return sendWritten(response, archive);
      }
      case 'object-lock': {
        const publishLocks = result => {
          if (result.commits) live.publishOperations(boardId, result.commits);
          return result;
        };
        const changeLock = (objectId, principal, rest) => boardRequests.write(boardId, 'facilitatorLock', member,
          () => [objectId, principal, ...typeof rest === 'function' ? rest() : rest], ({ commit, ...receipt }) => {
            if (commit) live.publishOperation(boardId, commit);
            return receipt;
          });
        const placementV3 = itemId && url.search === '?v3=1';
        if (url.searchParams.get('v3-release') === '1' || placementV3) {
          const after = url.searchParams.get('after');
          const expected = after === null ? 1 : 2;
          if (url.searchParams.size !== expected || url.searchParams.getAll(placementV3 ? 'v3' : 'v3-release').length !== 1
            || (after !== null && url.searchParams.getAll('after').length !== 1) || (itemId && after !== null)) break;
          if ((!itemId && method !== 'GET') || (itemId && method !== 'GET' && method !== 'PUT')) break;
          const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
          requireFacilitatorLockPrincipal(user.id, principal);
          const contextBlocked = live.nativeObjectEditContextBlocked(boardId);
          const scopes = request.headersDistinct['x-canevif-draft-scope'];
          if (!itemId) {
            if (scopes?.length !== 1) throw new RequestError(403, 'write_scope_changed', 'Rouvrez le tableau en édition.');
            requirePrincipalSession(request, principal);
            return json(response, 200, store.facilitatorV3ReleaseList(boardId, user.id, principal, identifier(scopes[0]),
              after === null ? undefined : identifier(after), contextBlocked));
          }
          const change = method === 'PUT' ? facilitatorLockChange(await readJson(request, false, 2048)) : undefined;
          requirePrincipalSession(request, principal);
          const objectId = identifier(segment(itemId));
          const lockOptions = () => ({ releaseOnlyV3: !placementV3, placementV3: Boolean(placementV3), contextBlocked: contextBlocked || live.nativeObjectEditContextBlocked(boardId) });
          if (method === 'GET') return json(response, 200, store.facilitatorLock(boardId, user.id, objectId, principal, undefined, scopes, lockOptions()));
          return json(response, 200, await changeLock(objectId, principal, () => [change, undefined, lockOptions()]));
        }
        if (!itemId && ['?facilitator=1', '?facilitator=3'].includes(url.search) && (method === 'POST' || method === 'PUT')) {
          const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
          requireFacilitatorLockPrincipal(user.id, principal);
          const input = facilitatorLockBatchInput(await readJson(request, false, 8192), method === 'PUT');
          requirePrincipalSession(request, principal);
          const { preview, receipt, commits } = await boardRequests.write(boardId, 'facilitatorLockBatch', member,
            () => [input, principal, live.nativeObjectEditContextBlocked(boardId), url.search === '?facilitator=3'], publishLocks);
          if (preview) return json(response, 200, { preview });
          return json(response, commits ? 201 : 200, { receipt });
        }
        if (!itemId && url.search === '?all=1' && (method === 'GET' || method === 'POST')) {
          const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
          requireFacilitatorLockPrincipal(user.id, principal);
          const input = method === 'POST' ? stickyUnlockAllInput(await readJson(request, false, 1024)) : undefined;
          requirePrincipalSession(request, principal);
          if (!input) {
            const scopes = request.headersDistinct['x-canevif-draft-scope'];
            if (scopes?.length !== 1) throw new RequestError(403, 'write_scope_changed', 'Rouvrez le tableau en édition.');
            const scope = identifier(scopes[0]);
            return sendWritten(response, await readBoard('unlockPreview', reader, () => ({ boardId, scope, principal, breakoutActive: live.hasActiveBreakout(boardId) })));
          }
          const { receipt, commits } = await boardRequests.write(boardId, 'unlockAll', member, () => [input, principal, live.hasActiveBreakout(boardId)], publishLocks);
          return json(response, commits ? 201 : 200, { receipt });
        }
        if (!itemId && !url.search && method === 'POST') {
          const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
          requireFacilitatorLockPrincipal(user.id, principal);
          const input = stickyLockBatchInput(await readJson(request, false, 8192));
          requirePrincipalSession(request, principal);
          const blocked = () => input.selection ? live.nativeObjectEditContextBlocked(boardId) : live.hasActiveBreakout(boardId);
          const { receipt, commits } = await boardRequests.write(boardId, 'stickyLocks', member, () => [input, principal, blocked()], publishLocks);
          return json(response, commits ? 201 : 200, { receipt });
        }
        if (!itemId || url.search || (method !== 'GET' && method !== 'PUT')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        requireFacilitatorLockPrincipal(user.id, principal);
        const objectId = segment(itemId);
        const change = method === 'PUT' ? facilitatorLockChange(await readJson(request, false, 2048)) : undefined;
        const editorDraftScopes = method === 'GET' ? request.headersDistinct['x-canevif-draft-scope'] : undefined;
        requirePrincipalSession(request, principal);
        if (method === 'GET') return json(response, 200, store.facilitatorLock(boardId, user.id, objectId, principal, change, editorDraftScopes));
        return json(response, 200, await changeLock(objectId, principal, [change]));
      }
      case 'table-shared-view': {
        if (!itemId || (method !== 'GET' && method !== 'PUT')) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'shared_table_view_account_changed', 'Rouvrez la grille avec le compte actif.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        const generation = sharedTableViewGeneration(url.searchParams);
        const change = method === 'PUT' ? sharedTableViewUpdate(await readJson(request, false, 8192)) : undefined;
        requirePrincipalSession(request, principal);
        return json(response, 200, store.tableSharedView(boardId, user.id, segment(itemId), generation, principal, change));
      }
      case 'table-fields': {
        if (method !== 'GET' || !itemId || url.search) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins && (pins.length !== 1 || pins[0] !== user.id)) {
          throw new RequestError(403, 'table_fields_account_changed', 'Rouvrez la grille avec le compte actif.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        const { rowLayout, ...fields } = store.readTableFields(boardId, user.id, identifier(segment(itemId)), principal);
        return json(response, 200, { ...fields, ...(rowLayout && request.headers['x-canevif-table-relations'] === '1' && { rowLayout }) });
      }
      case 'space-move': {
        const isPreview = itemId === 'preview';
        if (url.search || (itemId && !isPreview) || (method !== 'POST' && (method !== 'GET' || itemId))) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'board_space_move_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.boardMoveDestinations(boardId, user.id, hash, principal));
        const input = boardSpaceMoveInput(await readJson(request, false, 768), isPreview);
        const session = auth.requireSession(request);
        if (session.hash !== hash || session.user.id !== user.id) return failNotFound();
        if (isPreview) return json(response, 200, { preview: store.previewBoardMove(boardId, user.id, hash, input, principal) });
        const { board, changed, notifications } = store.moveBoard(boardId, user.id, hash, input, principal);
        if (changed) {
          live.refreshMembers(boardId, { sceneUnchanged: true });
          if (notifications.length) live.publishNotifications(notifications, boardId);
          live.broadcast(boardId, { type: 'board-space-changed', spaceId: board.spaceId, organizationId: board.organizationId });
          visitorLive?.invalidate();
        }
        return json(response, 200, { board, changed });
      }
      case 'synced-copies': {
        if (method === 'GET') reads([boardId, ...store.syncedCopies.readableSources(boardId, user.id, organizationMemberPrincipal(request, user, hash))], organizationMemberPrincipal(request, user, hash));
        const writesPresentation = itemId && method === 'PUT' && url.searchParams.get('view') === 'table-presentation';
        if (itemId ? !writesPresentation && method !== 'GET' && (method !== 'PATCH' || !url.search)
          : url.search || (method !== 'GET' && method !== 'POST')) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (itemId && method === 'GET' && url.searchParams.get('view') === 'cell-link') {
          response.setHeader('Referrer-Policy', 'no-referrer');
          const input = syncedCellLinkInput(url.searchParams);
          if (input.accountId !== user.id || pins && (pins.length !== 1 || pins[0] !== user.id)) {
            throw new RequestError(403, 'synced_copy_account_changed', 'Rouvrez le tableau avec le compte actif.');
          }
          const principal = { kind: 'member', accountId: user.id, sessionHash: hash, accountPins: [user.id] };
          requirePrincipalSession(request, principal);
          const answer = await readBoard('cellLink', reader, { boardId, copyId: identifier(segment(itemId)), link: input, principal });
          if (!answer) return;
          response.writeHead(303, { Location: answer.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
          return response.end();
        }
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'synced_copy_account_changed', 'Rouvrez le tableau avec le compte actif.');
        const principal = organizationMemberPrincipal(request, user, hash);
        if (writesPresentation) {
          if (url.searchParams.size !== 1) throw invalid('Vue de copie liée invalide.');
          const change = syncedTablePresentationInput(await readJson(request, false, 1024));
          requirePrincipalSession(request, principal);
          const { savedPresentation, ssoLease } = store.syncedCopies.setTablePresentation(boardId, user.id, hash, segment(itemId), change, principal);
          setSyncedCopyLease(response, ssoLease);
          return json(response, 200, { savedPresentation });
        }
        if (itemId && (method === 'PATCH' || url.searchParams.has('view'))) {
          if (url.searchParams.size !== 1 || url.searchParams.get('view') !== 'table') throw invalid('Vue de copie liée invalide.');
          const copyId = identifier(segment(itemId));
          if (method === 'GET') {
            const format = request.headersDistinct['x-canevif-table-presentation'];
            if (format && (format.length !== 1 || format[0] !== '1')) throw invalid('Format de disposition invalide.');
            const includePresentation = !!format && request.headers['x-canevif-table-relations'] === '1';
            const { table, ssoLease } = store.syncedCopies.table(boardId, user.id, copyId, principal, includePresentation);
            setSyncedCopyLease(response, ssoLease);
            const { rowLayout, ...fields } = table.columnFields;
            if (rowLayout && request.headers['x-canevif-table-relations'] !== '1') {
              return json(response, 200, { table: { ...table, columnFields: fields, adjustable: false } });
            }
            return json(response, 200, { table });
          }
          const input = syncedTableEditInput(await readJson(request, false, syncedTableEditBodyLimit));
          const { table, revision, commit, sourceBoardId, ssoLease } = writtenDuring(request, boardId,
            () => store.syncedCopies.editTable(boardId, user.id, hash, copyId, input, principal));
          if (commit) live.publishOperation(sourceBoardId, commit);
          setSyncedCopyLease(response, ssoLease);
          return json(response, 200, { table, revision });
        }
        if (itemId) {
          const { ssoLease, ...navigation } = store.syncedCopies.navigation(boardId, user.id, identifier(segment(itemId)),
            syncedCopyNavigationCursor(url.searchParams), principal);
          setSyncedCopyLease(response, ssoLease);
          return json(response, 200, { navigation });
        }
        if (method === 'GET') {
          const validators = request.headersDistinct['if-none-match'];
          const formats = request.headersDistinct['x-canevif-projection'];
          const frames = request.headersDistinct['x-canevif-frame-projection'];
          const richText = request.headersDistinct['x-canevif-synced-text-formats'];
          if (formats && (formats.length !== 1 || formats[0] !== 'compact')) throw invalid('Format de projection invalide.');
          if (frames && (!formats || frames.length !== 1 || !['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'].includes(frames[0]))) throw invalid('Format d’aperçu de zone invalide.');
          if (richText && (!formats || richText.length !== 1 || richText[0] !== '1')) throw invalid('Format de texte de copie liée invalide.');
          const answer = await readBoard('linkedCopies', reader, { boardId, validator: validators?.length === 1 ? validators[0] : undefined,
            compact: Boolean(formats), frames: frames?.[0], principal, richText: Boolean(richText), highlights: readsHighlights(request) });
          if (!answer) return;
          const { etag, body, ssoLease } = answer;
          setSyncedCopyLease(response, ssoLease);
          response.setHeader('Vary', formats ? 'X-Canevif-Projection, X-Canevif-Frame-Projection, X-Canevif-Synced-Text-Formats, X-Canevif-Text-Highlights' : 'X-Canevif-Projection');
          if (richText) response.setHeader('X-Canevif-Synced-Text-Formats', '1');
          if (etag) response.setHeader('ETag', etag);
          if (body) return sendWritten(response, answer);
          response.writeHead(304, { 'Cache-Control': 'no-store' });
          response.end();
          return;
        }
        const input = syncedCopyInput(await readJson(request, false, 1_024));
        const active = auth.requireSession(request);
        if (active.user.id !== user.id || active.hash !== hash) return failNotFound();
        const { copyId, revision, commit } = store.syncedCopies.create(boardId, user.id, input, principal);
        if (commit) {
          live.publishOperation(boardId, commit);
          live.broadcast(boardId, { type: 'synced-copies-added' });
        }
        return json(response, commit ? 201 : 200, { copyId, revision });
      }
      case 'data-discovery': {
        if (itemId || url.search || (method !== 'POST' && method !== 'GET')) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'discovery_account_changed', 'Rouvrez le tableau avec le compte actif.');
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') {
          const scopes = request.headersDistinct['x-canevif-draft-scope'];
          if (scopes?.length !== 1) throw invalid('Portée d’analyse du tableau manquante.');
          return json(response, 200, { scheduled: store.discoverySchedule.latest(boardId, user.id, identifier(scopes[0]), principal) });
        }
        const input = await readJson(request, false, 512);
        if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'draftScope')) throw invalid('Portée d’analyse du tableau manquante.');
        requirePrincipalSession(request, principal);
        const lifetime = new AbortController();
        const disconnected = () => lifetime.abort();
        response.once('close', disconnected);
        if (response.destroyed) disconnected();
        try {
          const result = await store.discovery.scan(boardId, user.id, identifier(input.draftScope), lifetime.signal, principal);
          if (response.destroyed) return;
          requirePrincipalSession(request, principal);
          return json(response, 200, { result });
        } finally {
          response.off('close', disconnected);
        }
      }
      case undefined: {
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins && (pins.length !== 1 || pins[0] !== user.id)) {
          throw new RequestError(403, 'board_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        if (method === 'GET') {
          const metadataOnly = url.searchParams.get('metadata') === '1';
          const includeMembers = !metadataOnly || url.searchParams.get('members') !== '0';
          return sendWritten(response, await readBoard('board', reader, { boardId, metadataOnly, includeMembers, principal: organizationMemberPrincipal(request, user, hash),
            extra: { directGrants: !secureCookies, memberInvitations: true, peoplePage: true, personPage: true, memberRoleChanges: true, generalAccess: true,
              ...(allowsRecording?.(request) ? { recordingAvailable: true } : {}) },
            grants: Boolean(allowsBoardNoteGrants?.(request)),
            ai: assistant.enabled && { where: assistant.offer, offer: { features: Object.keys(aiFeatures), ...(Object.keys(assistant.labels).length && { labels: assistant.labels }) } },
          }));
        }
        if (method === 'PATCH') {
          const input = await readJson(request);
          auth.requireSession(request);
          const { board, changed } = store.updateBoardDetails(boardId, user.id, boardUpdateInput(input),
            organizationMemberPrincipal(request, user, hash));
          if (changed) {
            const { name, description, status, updatedAt } = board;
            live.broadcast(boardId, { type: 'board-details', name, description, status, updatedAt });
          }
          return json(response, 200, { board });
        }
        if (method === 'DELETE') {
          const recipients = store.archiveBoard(boardId, user.id, organizationMemberPrincipal(request, user, hash));
          live.refreshMembers(boardId);
          live.publishNotifications(recipients, boardId);
          return json(response, 200, { ok: true });
        }
        break;
      }
      case 'share': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'POST' && !itemId) {
          if (secureCookies) throw new RequestError(403, 'invite_required', 'Créez un lien d’invitation pour ajouter une personne.');
          await signedIn(limitInvitations('read', user.id));
          const { email, role } = await readJson(request);
          requirePrincipalSession(request, principal);
          if (!roles.has(role)) throw invalid('Rôle de partage invalide.');
          const members = store.grant(boardId, user.id, emailAddress(email), role, principal);
          live.refreshMembers(boardId);
          return json(response, 200, { members });
        }
        if (method === 'PATCH' && !itemId) {
          requireBoardAccount(principal, user.id);
          const { userId: memberId, role, expectedRole, restrict, ...rest } = await readJson(request, false, 1_024);
          requirePrincipalSession(request, principal);
          if (Object.keys(rest).length || !roles.has(role) || !roles.has(expectedRole) || (restrict !== undefined && restrict !== true)) throw invalid('Rôle de partage invalide.');
          const members = store.boardSharing.changeRole(boardId, user.id, identifier(memberId), role, expectedRole, principal, { restrict: restrict === true });
          live.refreshMembers(boardId);
          return json(response, 200, { members });
        }
        if (method === 'DELETE' && !itemId) {
          const restrict = url.searchParams.get('restrict');
          if (restrict !== null && restrict !== '1') throw invalid('Retrait invalide.');
          // Une page qui dit pour quel compte elle agit ne retire rien sous un autre ; les appels anciens, sans cet en-tête, restent admis.
          if (principal.accountPins !== undefined) requireBoardAccount(principal, user.id);
          const [memberId, email] = ['member', 'email'].map(key => url.searchParams.get(key));
          if ((memberId === null) === (email === null)) throw invalid('Retrait invalide.');
          if (email?.includes('…')) throw invalid('Actualisez la page, puis recommencez le retrait.');
          const target = memberId === null ? emailAddress(email) : { userId: identifier(memberId) };
          const { members, notificationRecipients } = store.revoke(boardId, user.id, target, principal, { restrict: restrict === '1' });
          live.refreshMembers(boardId);
          live.publishNotifications(notificationRecipients, boardId);
          return json(response, 200, { members });
        }
        if (itemId === 'members' && method === 'POST' && !url.search) {
          requireBoardAccount(principal, user.id);
          await signedIn(limitInvitations('read', user.id));
          const { userId: memberId, role, ...rest } = await readJson(request, false, 1_024);
          requirePrincipalSession(request, principal);
          if (Object.keys(rest).length || !roles.has(role)) throw invalid('Rôle de partage invalide.');
          const result = store.boardInvitees.add(boardId, user.id, identifier(memberId), role, principal);
          if (!result.already) live.refreshMembers(boardId);
          return json(response, 200, result);
        }
        // Le texte cherché voyage dans le corps : une adresse se retrouve dans les journaux du proxy.
        if (itemId === 'candidates' && method === 'POST' && !url.search) {
          requireBoardAccount(principal, user.id);
          await signedIn(limitPeople('read', user.id));
          const query = inviteeQuery(await readJson(request, false, 1_024));
          requirePrincipalSession(request, principal);
          return json(response, 200, { people: store.boardInvitees.search(boardId, user.id, query, principal) });
        }
        break;
      }
      case 'group-grants': {
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'board_group_account_changed', 'Le compte actif a changé. Rouvrez le partage du tableau.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (!itemId && method === 'GET') return json(response, 200, store.groupGrants(boardId, user.id, principal));
        if (!itemId || method !== 'PUT') break;
        const groupId = segment(itemId);
        const { role, expectedRole } = await readGroupGrant(request);
        const { access, catalog } = store.changeGroupGrant(boardId, user.id, groupId, role, expectedRole, principal);
        if (access) publishGroupAccess(access);
        return json(response, 200, catalog);
      }
      case 'space-colors': {
        if (itemId || url.search || method !== 'GET') break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        requireBoardAccount(principal, user.id);
        return json(response, 200, { colors: store.organizationColorPalette.forBoard(boardId, user.id, principal) });
      }
      case 'general-access': {
        const asks = method === 'GET' && url.search === '?covered=1';
        if (itemId || url.search && !asks) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        requireBoardAccount(principal, user.id);
        if (asks) {
          // Même limite que l’entrée : cette question ne permet pas d’essayer des adresses plus vite.
          await signedIn(auth.limitBoardJoin(request, user.id));
          return json(response, 200, { covered: store.generalAccess.covers(boardId, user.id, principal) });
        }
        if (method === 'GET') return json(response, 200, store.generalAccess.read(boardId, user.id, principal));
        if (method === 'PUT') {
          const next = generalAccessInput(await readJson(request, false, 256));
          requirePrincipalSession(request, principal);
          const result = store.generalAccess.set(boardId, user.id, next, principal);
          // Chaque connexion ouverte relit ses droits : une page qui n’en a plus se ferme avec l’entrée.
          live.refreshMembers(boardId);
          return json(response, 200, result);
        }
        if (method === 'POST') {
          await signedIn(auth.limitBoardJoin(request, user.id));
          if (Object.keys(await readJson(request, true, 64)).length) throw invalid('Entrée invalide.');
          requirePrincipalSession(request, principal);
          const { changed, arrived } = store.generalAccess.join(boardId, user.id, principal);
          if (changed) live.refreshMembers(boardId);
          if (arrived) live.publishNotifications([store.boardOwner(boardId)], boardId);
          return json(response, 200, { changed, arrived });
        }
        break;
      }
      case 'invite':
        if (method === 'POST' && !itemId) {
          const principal = organizationMemberPrincipal(request, user, hash);
          await signedIn(limitInvitations('read', user.id));
          const { role, durationHours } = await readJson(request);
          requirePrincipalSession(request, principal);
          if (!roles.has(role)) throw invalid('Rôle d’invitation invalide.');
          const token = randomBytes(32).toString('hex');
          const expiry = Date.now() + invitationLifetime(durationHours);
          const stored = store.createInvite(boardId, user.id, role, inviteDigest(token), expiry, principal);
          return json(response, 201, { token, id: invitationId(stored), expiresAt: new Date(expiry).toISOString() });
        }
        if (method === 'GET' && !itemId && !url.search) {
          const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
          requireBoardAccount(principal, user.id);
          return json(response, 200, { invitations: store.boardInvitees.invitations(boardId, user.id, principal) });
        }
        if (method === 'DELETE' && !itemId) {
          const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
          requireBoardAccount(principal, user.id);
          // Le jeton voyage dans le corps : une adresse se retrouve dans les journaux du proxy.
          const { token, id, ...rest } = await readJson(request, true, 256);
          requirePrincipalSession(request, principal);
          if (Object.keys(rest).length || id !== undefined && (token !== undefined || !isInvitationId(id)) || token !== undefined && (typeof token !== 'string' || !/^[a-f0-9]{64}$/u.test(token))) throw invalid('Invitation invalide.');
          return json(response, 200, { cancelled: store.boardSharing.cancelInvites(boardId, user.id, { id, tokenHash: token === undefined ? undefined : inviteDigest(token) }, principal) });
        }
        break;
      case 'visitor-link': {
        if (!visitorOrigin) return failNotFound();
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (method === 'GET' && !itemId) {
          const commentCapabilities = request.headersDistinct['x-canevif-visitor-note-comments'];
          if (commentCapabilities && (commentCapabilities.length !== 1 || commentCapabilities[0] !== '1')) {
            throw invalid('Capacité de commentaire invalide.');
          }
          if (commentCapabilities) requireVisitorCommentAccount(request, user.id);
          const link = store.visitorLinks.current(boardId, user.id, principal);
          const commentAvailable = commentCapabilities && visitorContributionEnabled && store.visitorLinks.eligible(boardId, user.id, 'contribute');
          const token = link && store.visitorLinks.recall(boardId, user.id, link.id, principal);
          return json(response, 200, { link, ...(token && { token }), ...(commentAvailable && { noteCommentsAvailable: true }),
            ...(visitorLinkCapacityCapability(request) && { largeWorkshopAvailable: true, maxHours: store.visitorLinks.maximumHours(boardId) }) });
        }
        if (method === 'POST' && !itemId) {
          requireCanonicalOrigin(request, visitorOrigin);
          const { end, passphrase, role, noteComments, maxSessions } = visitorLinkIssue(await readJson(request, false, 1_024));
          if (noteComments) requireVisitorCommentAccount(request, user.id);
          requirePrincipalSession(request, principal);
          await signedIn(limitVisitors('issue', user.id));
          let secret = null;
          let expectedBasis;
          if (passphrase !== null) {
            expectedBasis = store.visitorLinks.prepareIssue(boardId, user.id, role, principal);
            secret = await visitorVerifier.derive(passphrase, { address: ingress.clientAddress(request) });
            if (response.destroyed) return;
            requirePrincipalSession(request, principal);
          }
          return json(response, 201, store.visitorLinks.create(boardId, user.id, end, secret, role,
            { principal, expectedBasis, noteComments, maxSessions }));
        }
        if (method === 'PATCH' && itemId) {
          requireCanonicalOrigin(request, visitorOrigin);
          const linkId = identifier(segment(itemId));
          const { end, passphrase, role, noteComments } = visitorLinkChange(await readJson(request, false, 1_024));
          if (noteComments) requireVisitorCommentAccount(request, user.id);
          requirePrincipalSession(request, principal);
          await signedIn(limitVisitors('issue', user.id));
          if (role) {
            const link = store.visitorLinks.changeRole(boardId, user.id, linkId, { role, noteComments }, principal);
            visitorLive?.invalidate();
            return json(response, 200, { link });
          }
          // Le droit se vérifie avant le calcul de l’empreinte, puis de nouveau en écrivant.
          store.visitorLinks.requireLink(boardId, user.id, linkId, principal);
          const secret = typeof passphrase === 'string' ? await visitorVerifier.derive(passphrase, { address: ingress.clientAddress(request) }) : passphrase;
          if (response.destroyed) return;
          requirePrincipalSession(request, principal);
          const link = store.visitorLinks.change(boardId, user.id, linkId, { end, secret }, principal);
          visitorLive?.invalidate();
          return json(response, 200, { link });
        }
        if (method === 'DELETE' && itemId) {
          requireCanonicalOrigin(request, visitorOrigin);
          if (store.visitorLinks.revoke(boardId, user.id, identifier(segment(itemId)), principal)) visitorLive?.invalidate();
          return json(response, 200, { ok: true });
        }
        break;
      }
      case 'access-requests': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'POST' && !itemId) {
          const { role } = await readJson(request, false, 1024);
          requirePrincipalSession(request, principal);
          const ownerId = store.accessRequests.submit(boardId, user.id, accessRequestRole(role), principal);
          if (ownerId) live.publishAccessRequests(ownerId, boardId);
          return json(response, 202, { ok: true });
        }
        if (method === 'GET' && !itemId) {
          return json(response, 200, { requests: store.accessRequests.list(boardId, user.id, principal) });
        }
        if (method === 'PATCH' && itemId) {
          const decision = accessRequestDecision(await readJson(request, false, 1024));
          requirePrincipalSession(request, principal);
          const requesterId = store.accessRequests.decide(boardId, user.id, segment(itemId), decision, principal);
          if (requesterId) {
            live.refreshMembers(boardId);
            live.publishAccessRequests(requesterId, boardId);
          }
          return json(response, 200, { ok: true });
        }
        break;
      }
      case 'visitor-comments': {
        if (method !== 'GET' || itemId) break;
        requireVisitorCommentAccount(request, user.id);
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        requirePrincipalSession(request, principal);
        return json(response, 200, store.readMemberVisitorComments(boardId, user.id, principal,
          visitorCommentQuery(url.searchParams, { resolveGeneration: true })));
      }
      case 'comments': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'POST' || method === 'PATCH') commentRate(user.id);
        if (method === 'POST' && !itemId) {
          if (principal.accountPins) requireBoardAccount(principal, user.id);
          const input = await readJson(request);
          requirePrincipalSession(request, principal);
          const { text, parentId } = input;
          const { comment, duplicate, withheld } = await boardRequests.write(boardId, 'createComment', member, [{
            text: requiredText(text, 'Le commentaire', 4000), objectId: commentPlaceInput(input),
            parentId: parentId == null ? null : identifier(parentId), requestId: input.requestId == null ? undefined : identifier(input.requestId),
            ...commentMentions(input),
          }, principal], result => {
            if (!result.duplicate) {
              live.broadcastContribution(boardId, { type: 'comment', comment: result.comment });
              live.publishNotifications(result.notificationRecipients, boardId);
            }
            return result;
          });
          return json(response, duplicate ? 200 : 201, { comment, ...(withheld && { withheld }) });
        }
        // Un compte connecté entre-temps dans le même navigateur ne modifie rien à la place de celui que la page affiche.
        if (itemId && (method === 'PATCH' || method === 'DELETE') && principal.accountPins) requireBoardAccount(principal, user.id);
        if (method === 'PATCH' && itemId) {
          const input = await readJson(request);
          requirePrincipalSession(request, principal);
          const id = segment(itemId);
          if (Object.hasOwn(input, 'place')) {
            if (Object.hasOwn(input, 'text') || Object.hasOwn(input, 'resolved')) throw invalid('Déplace le commentaire dans une requête à part.');
            return commentUpdateResponse(response, await boardRequests.write(boardId, 'moveComment', member, [id, {
              place: commentMoveInput(input.place), expectedVersion: commentVersion(input.expectedVersion),
            }, principal], update => publishCommentUpdate(boardId, update)));
          }
          if (Object.hasOwn(input, 'text')) {
            if (Object.hasOwn(input, 'resolved')) throw invalid('Modifie le texte ou l’état de résolution dans une seule requête.');
            return commentUpdateResponse(response, await boardRequests.write(boardId, 'updateComment', member, [id, {
              text: requiredText(input.text, 'Le commentaire', 4000), expectedVersion: commentVersion(input.expectedVersion),
            }, principal], update => publishCommentUpdate(boardId, update)));
          }
          const { resolved } = input;
          if (typeof resolved !== 'boolean') throw invalid('État de résolution invalide.');
          const comment = await boardRequests.write(boardId, 'resolveComment', member, [id, resolved, principal], saved => {
            live.broadcastContribution(boardId, { type: 'comment', comment: saved });
            return saved;
          });
          return json(response, 200, { comment });
        }
        if (method === 'DELETE' && itemId) {
          return commentUpdateResponse(response, await boardRequests.write(boardId, 'updateComment', member, [segment(itemId), {
            text: null, expectedVersion: commentDeleteVersion(url.searchParams),
          }, principal], update => publishCommentUpdate(boardId, update)));
        }
        break;
      }
      case 'comment-follows': {
        const pinned = request.headers['x-canevif-account'];
        if ((method === 'PATCH' || pinned !== undefined) && pinned !== user.id) {
          throw new RequestError(403, 'comment_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour ajuster vos notifications.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        const followState = () => ({ commentIds: store.commentFollows.list(boardId, user.id, principal),
          ...store.commentFollows.preferences(boardId, user.id, principal) });
        if (method === 'GET' && !itemId) {
          return json(response, 200, pinned ? followState() : { commentIds: store.commentFollows.list(boardId, user.id, principal) });
        }
        if (method === 'PATCH' && !itemId) {
          const body = await readJson(request, false, 1024);
          if (Object.keys(body).length !== 1 || typeof body.followAll !== 'boolean') throw invalid('Préférence de suivi invalide.');
          requirePrincipalSession(request, principal);
          const { followAll, mutedCommentIds, changed } = store.commentFollows.setFollowAll(boardId, user.id, body.followAll, principal);
          if (changed) live.publishCommentFollowChange(user.id, boardId);
          return json(response, 200, { followAll, mutedCommentIds });
        }
        if (itemId && (method === 'PUT' || method === 'DELETE')) {
          const { commentId, following, changed } = store.commentFollows.set(boardId, user.id, segment(itemId), method === 'PUT', principal);
          if (changed) live.publishCommentFollowChange(user.id, boardId);
          return json(response, 200, { commentId, following, ...(pinned ? followState() : {}) });
        }
        break;
      }
      case 'note-last-editors': {
        if ((method !== 'GET' && method !== 'PUT') || (itemId && method !== 'GET')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'note_editor_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        if (method === 'GET') {
          await signedIn(editorReads.take(user.id));
          if (itemId) {
            const value = url.searchParams.get('observedRevision');
            const observedRevision = Number(value);
            const native = { 1: true, all: 'all' }[url.searchParams.get('objects')] ?? false;
            if (url.searchParams.size !== (native ? 2 : 1) || value !== String(observedRevision)
              || !Number.isSafeInteger(observedRevision) || observedRevision < 0) throw invalid('Révision de l’objet invalide.');
            return json(response, 200, store.readStickyInformation(boardId, user.id, principal,
              identifier(segment(itemId)), observedRevision, native ? live.nativeObjectEditContextBlocked(boardId) : live.hasActiveBreakout(boardId), native));
          }
          const badgesOnly = url.search === '?badges=1' || url.search === '?badges=all';
          const native = url.search === '?objects=1' || (url.search === '?objects=all' || url.search === '?badges=all') && 'all';
          if (url.search && !badgesOnly && !native) break;
          return sendWritten(response, await readBoard('editors', reader, () => ({ boardId, principal, badgesOnly, native, blocked: native && live.nativeObjectEditContextBlocked(boardId) })));
        }
        if (url.search) break;
        const input = requireRecord(await readJson(request, false, 32 * 1024));
        const { ids, show, observedRevision, draftScope } = input;
        if (Object.keys(input).length !== 4 || !Array.isArray(ids) || ids.length < 1 || ids.length > 200
          || new Set(ids).size !== ids.length || typeof show !== 'boolean'
          || !Number.isSafeInteger(observedRevision) || observedRevision < 0 || typeof draftScope !== 'string') {
          throw invalid('Réglage d’attribution invalide.');
        }
        requirePrincipalSession(request, principal);
        const { changed, hasBadges } = store.setNoteLastEditorBadges(boardId, user.id, principal,
          { ids: ids.map(id => identifier(id)), show, observedRevision, draftScope: identifier(draftScope) });
        if (changed) live.publishNoteLastEditorBadges(boardId, hasBadges);
        return json(response, 200, { hasBadges });
      }
      case 'object-history': {
        if (method !== 'GET' || !itemId) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'object_activity_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        limitObjectActivity(user.id);
        return json(response, 200, store.readObjectActivity(boardId, user.id, principal,
          identifier(segment(itemId)), objectActivityQuery(url.searchParams), live.nativeObjectEditContextBlocked(boardId)));
      }
      case 'history':
        if (method === 'GET' && !itemId) {
          const principal = organizationMemberPrincipal(request, user, hash);
          if (principal.accountPins) requireBoardAccount(principal, user.id);
          return sendWritten(response, await readBoard('history', reader, { boardId, filter: historyFilter(url.searchParams), principal, before: historyBefore(url.searchParams) }));
        }
        if (method === 'POST' && itemId) {
          const input = deletedObjectRestoreInput(segment(itemId), await readJson(request, false, 2048));
          auth.requireSession(request);
          const { duplicate, textFormat, tableTextFormat, returnedBackground, returnedStep, settled = [], ...commit } = store.restoreDeletedObject(boardId, user.id, input, organizationMemberPrincipal(request, user, hash));
          if (!duplicate) live.publishOperation(boardId, commit, textFormat, tableTextFormat, returnedBackground);
          if (settled.length) live.publishOperations(boardId, settled);
          if (returnedStep) live.publishPresentationOutline(boardId);
          return json(response, 200, commit);
        }
        break;
      case 'area-layouts':
      case 'grid-areas': {
        if (method !== 'POST' || itemId || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'grid_area_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        const body = await readJson(request, false, gridAreaRequestLimit);
        const layout = section === 'area-layouts';
        const input = layout ? areaLayoutInput(body) : gridAreaPlanInput(body);
        requirePrincipalSession(request, principal);
        const { receipt } = await boardRequests.write(boardId, layout ? 'areaLayout' : 'gridAreaPlan', member, [input, principal], result => {
          if (result.commits.length) live.publishOperations(boardId, result.commits.map(commit => ({ ...commit, op: publicOperation(commit.op) })));
          return result;
        });
        return json(response, 200, { receipt });
      }
      case 'connector-steps': {
        if (method !== 'POST' || itemId || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'connector_step_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        const input = connectorStepInput(await readJson(request, false, noteClusterBodyLimit));
        requirePrincipalSession(request, principal);
        const { receipt, commits } = store.connectorStep(boardId, user.id, input, principal);
        if (commits.length) live.publishOperations(boardId, commits);
        return json(response, input.action === 'insert' && commits.length ? 201 : 200, { receipt });
      }
      case 'connector-attachments': {
        if (method !== 'POST' || itemId || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'connector_attachment_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        const input = connectorAttachmentInput(await readJson(request, false, 8192));
        requirePrincipalSession(request, principal);
        const { receipt, commit } = await boardRequests.write(boardId, 'connectorAttachment', member, () => [input, principal, live.nativeObjectEditContextBlocked(boardId)], result => {
          if (result.commit) live.publishOperations(boardId, [result.commit, ...result.settled ?? []]);
          return result;
        });
        return json(response, commit && input.action === 'reattach' ? 201 : 200, { receipt });
      }
      case 'note-clusters':
      case 'note-color-clusters':
      case 'note-tag-clusters':
      case 'note-author-clusters':
      case 'note-keyword-clusters':
      case 'note-theme-clusters': {
        if (method !== 'POST' || url.search || (itemId && itemId !== 'preview' && itemId !== 'history')) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'note_cluster_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        const action = itemId ?? 'apply';
        const mode = { 'note-clusters': 'manual', 'note-color-clusters': 'color', 'note-tag-clusters': 'tags', 'note-author-clusters': 'authors',
          'note-keyword-clusters': 'keywords', 'note-theme-clusters': 'themes' }[section];
        const options = noteClusters(store, mode);
        // Une annulation reste possible quand l’IA a été débranchée depuis.
        if (mode === 'themes' && !assistant.enabled && action !== 'history') return failNotFound();
        // Jusqu’à 200 post-it relus et rangés à chaque demande.
        await signedIn(heavyReads.take(user.id));
        const input = noteClusterInput(await readJson(request, false, noteClusterBodyLimit), action, mode);
        requirePrincipalSession(request, principal);
        let prepared;
        if (options.preparePlan && input.direction !== 'undo') {
          const lifetime = new AbortController();
          const disconnected = () => lifetime.abort(new DOMException('The request is over.', 'AbortError'));
          response.once('close', disconnected);
          if (response.destroyed) disconnected();
          try {
            prepared = await options.preparePlan(action, boardId, user.id, hash, input, lifetime.signal, principal);
            if (response.destroyed) disconnected();
            lifetime.signal.throwIfAborted();
            requirePrincipalSession(request, principal);
          } finally {
            response.off('close', disconnected);
          }
        }
        const context = () => mode === 'manual' ? live.nativeObjectEditContextBlocked(boardId) : prepared;
        const clusterArgs = () => [mode, action, hash, input, principal, context()];
        if (action === 'preview') {
          reads([boardId], principal);
          const preview = await boardRequests.read(boardId, 'cluster', member, clusterArgs);
          requirePrincipalSession(request, principal);
          return json(response, 200, { preview });
        }
        const { receipt, commits } = await boardRequests.write(boardId, 'cluster', member, clusterArgs, result => {
          if (result.commits.length) {
            live.publishOperations(boardId, result.commits);
            if (result.parentArea) live.publishPresentationOutline(boardId);
          }
          return result;
        });
        return json(response, action === 'apply' && commits.length ? 201 : 200, { receipt });
      }
      case 'ai': {
        if (!assistant.enabled || method !== 'POST' || !itemId || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'ai_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        reads([boardId], principal);
        await signedIn(heavyReads.take(user.id));
        return answerBoardAi({ request, response, feature: itemId, boardId, assistant, boardAi: store.boardAi, principal, readJson, requirePrincipalSession });
      }
      case 'versions': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (!itemId && method === 'GET') return sendWritten(response, await readBoard('versions', reader, { boardId, principal }));
        if (itemId && method === 'DELETE' && !url.search) {
          requireVersionAccount(request, user.id);
          requirePrincipalSession(request, principal);
          const removed = store.versionManagement.remove(boardId, user.id, hash, segment(itemId), principal);
          live.publishVersionsChanged(boardId);
          return json(response, 200, removed);
        }
        if (itemId && method === 'GET') {
          const pins = request.headersDistinct['x-canevif-account'];
          if (pins && (pins.length !== 1 || pins[0] !== user.id)) throw new RequestError(403, 'version_account_changed', 'Le compte actif a changé. Rouvrez la version.');
          const formats = request.headersDistinct['x-canevif-version-text-formats'];
          const textFormats = formats?.length === 1 && formats[0] === '1';
          const shapes = request.headersDistinct['x-canevif-version-shape-labels'];
          if (shapes && (!textFormats || shapes.length !== 1 || shapes[0] !== '1')) {
            throw invalid('Les libellés de forme exigent les formats de texte de la version.');
          }
          const cells = request.headersDistinct['x-canevif-version-table-text-formats'];
          if (cells && (!textFormats || cells.length !== 1 || cells[0] !== '1')) {
            throw invalid('Les formats de cellule exigent les formats de texte de la version.');
          }
          const cellLinks = request.headersDistinct['x-canevif-version-table-text-links'];
          if (cellLinks && (!cells || cellLinks.length !== 1 || cellLinks[0] !== '1')) {
            throw invalid('Les liens de cellule exigent les formats de cellule de la version.');
          }
          if (textFormats && pins?.length !== 1) {
            throw new RequestError(403, 'version_account_changed', 'Le compte actif a changé. Rouvrez la version.');
          }
          if (textFormats) requirePrincipalSession(request, principal);
          await signedIn(heavyReads.take(user.id));
          return sendWritten(response, await readBoard('version', reader, { boardId, versionId: segment(itemId), principal,
            options: { textFormats, shapeLabels: Boolean(shapes), tableTextFormats: Boolean(cells), tableTextLinks: Boolean(cellLinks), highlights: readsHighlights(request),
              textBackgrounds: request.headersDistinct['x-canevif-version-text-backgrounds']?.[0] === '1' } }));
        }
        if (itemId && method === 'PATCH' && !url.search) {
          requireVersionAccount(request, user.id);
          const input = requireRecord(await readJson(request, false, 96 * 1024));
          if (Object.hasOwn(input, 'name')) {
            if (Object.keys(input).length !== 2 || typeof input.expectedName !== 'string') throw invalid('Renommage de la version invalide.');
            const name = nameText(input.name, 'Le nom de la version', 120);
            requirePrincipalSession(request, principal);
            const version = store.versionManagement.rename(boardId, user.id, hash, segment(itemId), { name, expectedName: input.expectedName }, principal);
            live.publishVersionsChanged(boardId);
            return json(response, 200, { version });
          }
          const { operationId, draftScope, objectId, expectedText, expectedTextFormat } = input;
          const richText = Object.hasOwn(input, 'expectedTextFormat');
          if (Object.keys(input).length !== (richText ? 5 : 4)
            || !(expectedText === null || typeof expectedText === 'string' && expectedText.length <= 8192)) {
            throw invalid('Rétablissement du texte invalide.');
          }
          requirePrincipalSession(request, principal);
          const { revision, commit, textFormat } = store.versions.restoreNoteText(boardId, user.id, hash, segment(itemId), {
            operationId: identifier(operationId), draftScope: identifier(draftScope), objectId: identifier(objectId), expectedText,
            ...(richText && { expectedTextFormat }),
          }, principal);
          if (commit) live.publishOperation(boardId, commit, textFormat);
          return json(response, 200, { revision });
        }
        if (method === 'POST') {
          const { name, requestId } = await readJson(request, Boolean(itemId));
          auth.requireSession(request);
          if (itemId) {
            const copyName = name === undefined ? undefined : nameText(name, 'Le nom du tableau', 120);
            return json(response, 201, {
              board: await creating({ userId: user.id, sessionHash: hash }, { request, response }, create => create('restoreVersion', [boardId, segment(itemId), copyName, principal, requestId === undefined ? undefined : identifier(requestId)], boardId)),
            });
          }
          const version = await saveNamedVersion(response, boardId, user.id, hash, nameText(name, 'Le nom de la version', 120), principal,
            requestId === undefined ? undefined : versionRequestId(requestId));
          live.publishVersionsChanged(boardId);
          return json(response, 201, { version });
        }
        break;
      }
      case 'replays': {
        const principal = organizationMemberPrincipal(request, user, hash);
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'replay_account_changed', 'Le compte actif a changé. Rouvrez le parcours.');
        }
        if (method === 'GET' && itemId) {
          const metadataOnly = url.searchParams.size === 1 && url.searchParams.get('metadata') === '1';
          if (url.search && !metadataOnly) throw invalid('Paramètre de lecture du parcours invalide.');
          if (metadataOnly) return json(response, 200, store.versionReplays.read(boardId, user.id, segment(itemId), { metadataOnly }, principal));
          return sendWritten(response, await readBoard('replay', reader, { boardId, replayId: segment(itemId), principal }));
        }
        if (url.search) throw invalid('Paramètre de partage du parcours invalide.');
        if (method === 'GET' && !itemId) return json(response, 200, store.versionReplays.list(boardId, user.id, principal));
        if (method === 'POST' && !itemId) {
          const body = await readJson(request, false, 512);
          if (Object.keys(body).length !== 1) throw invalid('Indiquez la version dont le parcours sera partagé.');
          auth.requireSession(request);
          const result = store.versionReplays.publish(boardId, user.id, identifier(body.versionId), principal);
          return json(response, result.created ? 201 : 200, result);
        }
        if (method === 'DELETE' && itemId) {
          store.versionReplays.revoke(boardId, user.id, segment(itemId), principal);
          return json(response, 200, { ok: true });
        }
        break;
      }
      case 'live-embed': {
        if (!liveBoardEmbedsOrigin || itemId || url.search || !ingress.allowsHost(request) || !['GET', 'POST', 'DELETE'].includes(method)) return failNotFound();
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'live_board_embed_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        if (method === 'GET') return json(response, 200, store.liveBoardEmbeds.current(boardId, user.id, hash));
        requireCanonicalOrigin(request, liveBoardEmbedsOrigin);
        const input = requireRecord(await readJson(request, false, 1_024));
        const current = auth.requireSession(request);
        if (current.user.id !== user.id || current.hash !== hash) return failNotFound();
        if (method === 'POST') {
          await signedIn(limitLiveEmbeds('issue', user.id));
          const result = store.liveBoardEmbeds.publish(boardId, current.user.id, current.hash, input);
          return json(response, result.created ? 201 : 200, result);
        }
        if (Object.keys(input).length !== 1) throw invalid('Indiquez la publication à retirer.');
        return json(response, 200, store.liveBoardEmbeds.revoke(boardId, current.user.id, current.hash, versionEmbedId(input.id)));
      }
      case 'version-embed': {
        if (!versionEmbedsOrigin || itemId || url.search || !['GET', 'POST', 'DELETE'].includes(method)) return failNotFound();
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'version_embed_account_changed', 'Le compte actif a changé. Rouvrez le tableau.');
        }
        if (method === 'GET') return json(response, 200, store.versionEmbeds.current(boardId, user.id));
        requireCanonicalOrigin(request, versionEmbedsOrigin);
        const payload = await readJson(request, false, 1_024);
        auth.requireSession(request);
        if (method === 'POST') {
          await signedIn(limitEmbeds('issue', user.id));
          const result = store.versionEmbeds.publish(boardId, user.id, payload);
          return json(response, result.created ? 201 : 200, result);
        }
        if (Object.keys(payload).length !== 1) throw invalid('Indiquez la publication à retirer.');
        return json(response, 200, store.versionEmbeds.revoke(boardId, user.id, versionEmbedId(payload.id)));
      }
      case 'duplicate':
        if (method === 'POST' && !itemId) {
          const { name, spaceId, requestId } = await readJson(request, true);
          auth.requireSession(request);
          const copyName = name === undefined ? undefined : nameText(name, 'Le nom du tableau', 120);
          const placement = { spaceId: spaceId == null ? null : identifier(spaceId), origin: request.headers.origin, requestId: requestId === undefined ? undefined : identifier(requestId) };
          const principal = organizationMemberPrincipal(request, user, hash);
          return json(response, 201, {
            board: await creating({ userId: user.id, sessionHash: hash }, { request, response }, create => create('duplicateBoard', [boardId, copyName, principal, placement], boardId)),
          });
        }
        break;
      case 'facilitators': {
        if (!itemId || method !== 'PUT' || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'facilitator_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        const facilitator = facilitatorInput(await readJson(request, false, 256));
        requirePrincipalSession(request, principal);
        const { members, changed } = store.changeFacilitator(boardId, user.id, identifier(segment(itemId)), facilitator, principal);
        if (changed) {
          live.refreshMembers(boardId);
          visitorAnimators?.refresh(boardId);
          live.publishNotifications([identifier(segment(itemId))], boardId);
        }
        return json(response, 200, { members });
      }
      case 'people': {
        if (itemId || url.search || method !== 'GET') break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'people_account_changed', 'Rouvrez cette page avec le compte actif.');
        }
        await signedIn(limitPeoplePage('read', user.id));
        return sendWritten(response, await readBoard('people', reader, { boardId, principal }));
      }
      case 'membership': {
        if (itemId || url.search || (method !== 'GET' && method !== 'DELETE')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'membership_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour continuer.');
        }
        if (method === 'GET') return json(response, 200, store.membership(boardId, user.id, principal));
        requirePrincipalSession(request, principal);
        const { notificationsChanged } = store.leaveBoard(boardId, user.id, principal);
        live.refreshMembers(boardId);
        if (notificationsChanged) live.publishNotifications([user.id], boardId);
        return json(response, 200, { ok: true });
      }
      case 'ownership':
        if (method === 'POST' && !itemId) {
          const principal = organizationMemberPrincipal(request, user, hash);
          const { userId } = await readJson(request, false, 1024);
          requirePrincipalSession(request, principal);
          const { board, members, changed } = store.transferOwnership(boardId, user.id, identifier(userId), principal);
          if (changed) live.refreshMembers(boardId);
          return json(response, 200, { board, members });
        }
        break;
      case 'classification': {
        if (itemId || (method !== 'GET' && method !== 'PUT')) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'classification_account_changed', 'Rouvrez la classification avec le compte actif.');
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.classifications.read(boardId, user.id, principal));
        const input = requireRecord(await readJson(request, false, 4096));
        const required = ['expectedVersion', 'catalogVersion', 'labelId', 'draftScope'];
        if (!required.every(key => Object.hasOwn(input, key)) || Object.keys(input).some(key => key !== 'reason' && !required.includes(key))) {
          throw invalid('Modification de classification invalide.');
        }
        requirePrincipalSession(request, principal);
        const { draftScope, ...assignment } = input;
        const { classification, label, changed } = store.classifications.assign(boardId, user.id, identifier(draftScope), assignment, principal);
        if (changed) {
          live.broadcast(boardId, { type: 'board-classification-changed', label });
          visitorLive?.invalidate();
        }
        return json(response, 200, { classification });
      }
      case 'start-view':
        if (!itemId && (method === 'PUT' || method === 'DELETE')) {
          const principal = organizationMemberPrincipal(request, user, hash);
          const view = method === 'PUT' ? startViewInput(await readJson(request, false, 1024)) : null;
          requirePrincipalSession(request, principal);
          return json(response, 200, { startView: store.startViews.set(boardId, user.id, view, principal) });
        }
        break;
      case 'appearance': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (itemId === 'canvas-bounds' && !url.search && (method === 'GET' || method === 'PATCH')) {
          if (principal.accountPins?.length !== 1 || principal.accountPins[0] !== user.id) {
            throw new RequestError(403, 'board_canvas_account_changed', 'Rouvrez le tableau avec le compte actif.');
          }
          if (method === 'GET') return json(response, 200, { canvasBounds: store.boardCanvasBounds.get(boardId, user.id, principal) });
          const input = boardCanvasBoundsInput(await readJson(request, false, 512));
          requirePrincipalSession(request, principal);
          const { state, changed } = store.boardCanvasBounds.update(boardId, user.id, input, principal);
          if (changed) live.publishCanvasBounds(boardId, state);
          return json(response, 200, { canvasBounds: state });
        }
        if (itemId === 'settings' && !url.search && method === 'PATCH') {
          if (principal.accountPins?.length !== 1 || principal.accountPins[0] !== user.id) {
            throw new RequestError(403, 'board_settings_account_changed', 'Rouvrez le tableau avec le compte actif.');
          }
          const input = boardSettingsInput(await readJson(request, false, 512));
          requirePrincipalSession(request, principal);
          const { settings, changed, avatarsChanged } = store.boardSettings.update(boardId, user.id, input, principal);
          if (changed) live.publishBoardSettings(boardId, settings);
          if (changed) visitorAnimators?.refresh(boardId);
          if (avatarsChanged) {
            visitorPresence?.themeChanged(boardId);
            visitorLive?.invalidate();
          }
          return json(response, 200, { settings });
        }
        if (!itemId && method === 'GET') return json(response, 200, { background: store.boardAppearance.get(boardId, user.id, principal) });
        if (!itemId && method === 'PATCH') {
          const input = boardAppearanceInput(await readJson(request, false, 1024));
          requirePrincipalSession(request, principal);
          const { background, changed } = store.boardAppearance.update(boardId, user.id, input, principal);
          if (changed) live.broadcast(boardId, { type: 'board-background', background });
          return json(response, 200, { background });
        }
        break;
      }
      case 'preview': {
        if (itemId || method !== 'GET' || url.search) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'board_account_changed', 'Rouvrez l’accueil avec le compte actif.');
        const asked = { boardId, principal: organizationMemberPrincipal(request, user, hash) };
        await signedIn(previews.ready(user.id));
        // Relu au départ de la lecture : les précédentes ont pu tout prendre.
        const answer = await readBoard('preview', reader, () => { previews.check(user.id); return asked; });
        if (answer) previews.charge(user.id, Math.ceil(answer.spent));
        return sendWritten(response, answer);
      }
      case 'cover': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (!itemId && (method === 'GET' || method === 'HEAD')) {
          const cover = store.boardCover(boardId, user.id, principal);
          if (!cover) return failNotFound();
          response.writeHead(200, {
            'Content-Type': 'image/jpeg', 'Content-Length': cover.byteLength, 'Cache-Control': 'private, no-store',
            'Cross-Origin-Resource-Policy': 'same-origin',
          });
          return response.end(method === 'HEAD' ? undefined : cover.bytes);
        }
        if (!itemId && method === 'PUT') {
          const pins = request.headersDistinct['x-canevif-account'];
          if (pins?.length !== 1 || pins[0] !== user.id) throw new RequestError(403, 'board_cover_account_changed', 'Rouvrez la couverture avec le compte actif.');
          const input = requireRecord(await readJson(request, false, boardCoverBodyLimit));
          if (Object.keys(input).length !== 3 || !Object.hasOwn(input, 'image') || !Object.hasOwn(input, 'expectedTag') || !Object.hasOwn(input, 'draftScope')) {
            throw invalid('Demande de couverture invalide.');
          }
          requirePrincipalSession(request, principal);
          const scope = identifier(input.draftScope);
          const bytes = input.image === null ? null : decodeBoardCoverBase64(input.image);
          const { cover, changed } = store.changeBoardCover(boardId, user.id, scope, input.expectedTag, bytes, principal);
          if (changed) live.broadcast(boardId, { type: 'board-cover-changed', tag: cover?.tag ?? null });
          return json(response, 200, { cover });
        }
        break;
      }
      case 'presentation-outline': {
        if ((itemId && itemId !== 'instructions' && itemId !== 'covers') || (url.search && (itemId !== 'instructions' || method !== 'GET'))
          || (method !== 'GET' && method !== 'PATCH') || (itemId === 'covers' && method !== 'PATCH')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'presentation_outline_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        if (itemId === 'covers') {
          const input = outlineCoverInput(await readJson(request, false, 512));
          requirePrincipalSession(request, principal);
          return json(response, 200, await boardRequests.write(boardId, 'outlineCover', member, () => [input, principal, live.hasActiveBreakout(boardId)], ({ changed, ...answer }) => {
            if (changed) publishOutlineCovers(boardId, answer.covers);
            return answer;
          }));
        }
        const paragraphHeaders = request.headersDistinct['x-canevif-outline-paragraphs'];
        if (paragraphHeaders && (paragraphHeaders.length !== 1 || paragraphHeaders[0] !== '1')) throw invalid('Format d’étape invalide.');
        const frameHeaders = request.headersDistinct['x-canevif-outline-frames'];
        if (frameHeaders && (!paragraphHeaders || frameHeaders.length !== 1 || frameHeaders[0] !== '1')) {
          throw invalid('Les étapes de zone exigent la prise en charge des paragraphes.');
        }
        const nestingHeaders = request.headersDistinct['x-canevif-outline-nesting'];
        if (nestingHeaders && (!frameHeaders || nestingHeaders.length !== 1 || nestingHeaders[0] !== '1')) {
          throw invalid('L’imbrication du plan exige la prise en charge des zones.');
        }
        const objectHeaders = request.headersDistinct['x-canevif-outline-objects'];
        if (objectHeaders && (!frameHeaders || objectHeaders.length !== 1 || objectHeaders[0] !== '1')) {
          throw invalid('Les étapes d’objet exigent la prise en charge des zones.');
        }
        const kinds = { paragraphs: Boolean(paragraphHeaders), frames: Boolean(frameHeaders), nesting: Boolean(nestingHeaders), objects: Boolean(objectHeaders) };
        if (itemId === 'instructions') {
          const markHeaders = request.headersDistinct['x-canevif-outline-marks'];
          if (markHeaders && (markHeaders.length !== 1 || markHeaders[0] !== '1')) throw invalid('Format de consigne invalide.');
          if (method === 'GET') {
            const generation = url.searchParams.get('generation');
            if (url.searchParams.size !== 2 || !generation || !/^(?:0|-?[1-9]\d*)$/u.test(generation)) {
              throw invalid('Repère de consigne invalide.');
            }
            const target = outlineInstructionTarget(url.searchParams.get('objectId'), Number(generation));
            requirePrincipalSession(request, principal);
            return json(response, 200, store.presentationOutline.readInstruction(boardId, user.id, target, principal,
              live.hasActiveBreakout(boardId), { ...kinds, marks: Boolean(markHeaders) }));
          }
          const input = outlineInstructionInput(await readJson(request, false, outlineInstructionBodyLimit));
          requirePrincipalSession(request, principal);
          return json(response, 200, await boardRequests.write(boardId, 'outlineInstruction', member, () => [input, principal, live.hasActiveBreakout(boardId), kinds], ({ changed, ...result }) => {
            if (changed) live.publishPresentationOutline(boardId, 'instructions');
            return result;
          }));
        }
        const previewHeaders = request.headersDistinct['x-canevif-outline-instructions'];
        if (previewHeaders && (previewHeaders.length !== 1 || previewHeaders[0] !== '1')) throw invalid('Format de consigne invalide.');
        const titleHeaders = request.headersDistinct['x-canevif-outline-titles'];
        if (titleHeaders && (titleHeaders.length !== 1 || titleHeaders[0] !== '1')) throw invalid('Format de titre invalide.');
        const showTitles = Boolean(titleHeaders);
        const outlineOptions = { ...kinds, showInstructions: Boolean(previewHeaders), showTitles };
        const input = method === 'PATCH' ? presentationOutlineInput(await readJson(request, false, showTitles ? 2048 : 1024), outlineOptions) : undefined;
        requirePrincipalSession(request, principal);
        if (!input) return json(response, 200, { outline: store.presentationOutline.read(boardId, user.id, principal, live.hasActiveBreakout(boardId), outlineOptions) });
        const { outline } = await boardRequests.write(boardId, 'outline', member, () => [input, principal, live.hasActiveBreakout(boardId), outlineOptions], result => {
          if (result.changed) live.publishPresentationOutline(boardId, input.action === 'rename' ? 'titles' : undefined);
          if (result.covers) publishOutlineCovers(boardId, result.covers);
          return result;
        });
        return json(response, 200, { outline });
      }
      case 'presentation-sequence': {
        const principal = organizationMemberPrincipal(request, user, hash);
        if (itemId === 'editable-export' && method === 'GET' && !url.search) {
          const pins = request.headersDistinct['x-canevif-account'];
          if (pins?.length !== 1 || pins[0] !== user.id) {
            throw new RequestError(403, 'editable_presentation_account_changed', 'Rouvrez le tableau avec le compte actif.');
          }
          const formats = request.headersDistinct['x-canevif-pptx-text-formats'];
          if (formats && (formats.length !== 1 || formats[0] !== '1')) {
            throw invalid('La version des formats du PowerPoint modifiable est invalide.');
          }
          const planners = request.headersDistinct['x-canevif-pptx-planners'];
          if (planners && (planners.length !== 1 || planners[0] !== '1' || !formats)) {
            throw invalid('La version des planificateurs du PowerPoint modifiable est invalide.');
          }
          const tables = request.headersDistinct['x-canevif-pptx-tables'];
          if (tables && (tables.length !== 1 || tables[0] !== '1' || !formats)) {
            throw invalid('La version des tableaux du PowerPoint modifiable est invalide.');
          }
          const media = request.headersDistinct['x-canevif-pptx-media'];
          if (media && (media.length !== 1 || media[0] !== '1' || !formats)) {
            throw invalid('La version des images du PowerPoint modifiable est invalide.');
          }
          requirePrincipalSession(request, principal);
          const readSlides = () => readBoard('editable', reader, { boardId, principal, options: { includeTextFormats: Boolean(formats), includePlanners: Boolean(planners), includeTables: Boolean(tables), includeMedia: Boolean(media),
            includeHighlights: readsHighlights(request) } });
          let editable = await readSlides();
          // L’inscription au journal a pu attendre : les droits et les étapes masquées se relisent avant l’envoi.
          if (editable && recordExport([boardId], user.id)) editable = await readSlides();
          return sendWritten(response, editable);
        }
        if (!itemId && method === 'GET') return sendWritten(response, await readBoard('presentationSequence', reader, { boardId, principal }));
        if (!itemId && method === 'PATCH') {
          const input = presentationSequenceInput(await readJson(request, false, presentationSequenceBodyLimit));
          requirePrincipalSession(request, principal);
          const { sequence } = await boardRequests.write(boardId, 'presentationSequence', member, [input, principal], result => {
            if (result.changed) live.broadcast(boardId, { type: 'presentation-sequence-changed' });
            return result;
          });
          return json(response, 200, { sequence });
        }
        break;
      }
      case 'timeline-milestones': {
        if (itemId || url.search || (method !== 'GET' && method !== 'PUT')) break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'timeline_milestones_account_changed', 'Le compte actif a changé. Rouvrez la chronologie.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.timelineMilestones.read(boardId, user.id, principal));
        const raw = await readJson(request, false, timelineMilestoneBodyLimit);
        requirePrincipalSession(request, principal);
        const { state } = await boardRequests.write(boardId, 'timelineMilestones', member, [timelineMilestonesInput(raw), principal], result => {
          if (result.changed) live.broadcast(boardId, { type: 'timeline-milestones-changed', version: result.state.version });
          return result;
        });
        return json(response, 200, state);
      }
      case 'presenter-notes': {
        if (!itemId || (method !== 'GET' && method !== 'PUT')) break;
        if (request.headers['x-canevif-account'] !== user.id) {
          throw new RequestError(403, 'presenter_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour accéder à vos notes de présentation.');
        }
        const frameId = segment(itemId);
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, { note: store.presenterNotes.read(boardId, user.id, frameId, principal) });
        const note = presenterNoteInput(await readJson(request, false, 16 * 1024));
        requirePrincipalSession(request, principal);
        return json(response, 200, { note: await boardRequests.write(boardId, 'presenterNote', member, [frameId, note, principal]) });
      }
      case 'frame-stages': {
        if (!itemId || !['GET', 'PUT', 'POST'].includes(method)) break;
        if (request.headers['x-canevif-account'] !== user.id) {
          throw new RequestError(403, 'frame_stage_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour accéder à votre préparation privée.');
        }
        const frameId = segment(itemId);
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.frameStages.read(boardId, user.id, frameId, principal));
        const raw = await readJson(request, false, method === 'PUT' ? frameStageBodyLimit : 1024);
        requirePrincipalSession(request, principal);
        if (method === 'PUT') {
          return json(response, 200, await boardRequests.write(boardId, 'saveFrameStage', member, [frameId, frameStageSaveInput(raw), principal]));
        }
        const { receipt } = await boardRequests.write(boardId, 'revealFrameStage', member, [frameId, frameStageRevealInput(raw), principal], result => {
          live.publishContributionOperations(boardId, result.commits);
          return result;
        });
        return json(response, 200, { receipt });
      }
      case 'room-chat': {
        if (itemId || (method !== 'GET' && method !== 'POST')) break;
        if (request.headers['x-canevif-account'] !== user.id) {
          throw new RequestError(403, 'room_chat_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour accéder à la conversation.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.roomChat.read(boardId, user.id, roomChatQuery(url.searchParams), principal));
        const input = roomChatInput(await readJson(request, false, roomChatBodyLimit));
        requirePrincipalSession(request, principal);
        const { message, created } = store.roomChat.send(boardId, user, input, principal);
        if (created) chatHints.note(boardId);
        return json(response, created ? 201 : 200, { message });
      }
      case 'archive':
        if (method === 'POST' && !itemId) {
          const recipients = store.archiveBoard(boardId, user.id, organizationMemberPrincipal(request, user, hash));
          live.refreshMembers(boardId);
          live.publishNotifications(recipients, boardId);
          return json(response, 200, { ok: true });
        }
        break;
      case 'restore':
        if (method === 'POST' && !itemId) {
          const body = await readJson(request, true, 1024);
          auth.requireSession(request);
          const { returnToSpaceId, ...unknown } = body;
          if (Object.keys(unknown).length) throw invalid('La restauration n’accepte que le salon annoncé.');
          const principal = organizationMemberPrincipal(request, user, hash);
          const spaceId = returnToSpaceId === undefined ? undefined : identifier(returnToSpaceId);
          // La recherche d’un grand tableau se refait avant, sans retenir personne ; les droits se relisent quand il paraît.
          const prepared = store.restoresInParts(boardId, user.id, principal)
            ? await creating(member, { request, response }, create => create('prepareArchivedRestore', [boardId, principal, spaceId], boardId)) : undefined;
          try { return json(response, 200, { board: await boardRequests.write(boardId, 'restoreArchive', member, [principal, spaceId, prepared]) }); }
          catch (error) { if (prepared) store.forsakeArchivedRestore(prepared); throw error; }
        }
        break;
      case 'local-data-key': {
        if (itemId || url.search || method !== 'POST') break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'board_local_data_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        const input = requireRecord(await readJson(request, false, 1024));
        requirePrincipalSession(request, principal);
        const fields = Object.keys(input).length;
        if (input.purpose === 'outbox' && fields === 2) {
          return json(response, 200, store.boardLocalDataKey(boardId, principal, input.purpose, identifier(input.draftScope)));
        }
        if (input.purpose === 'table-views' && fields === 1) {
          return json(response, 200, store.boardLocalDataKey(boardId, principal, input.purpose));
        }
        throw invalid('Usage de clé locale invalide.');
      }
      case 'favorite':
        if (!itemId && (method === 'PUT' || method === 'DELETE')) {
          const principal = organizationMemberPrincipal(request, user, hash);
          return json(response, 200, { favorite: await boardRequests.write(boardId, 'favorite', member, [method === 'PUT', principal]) });
        }
        break;
      case 'scene-placements': {
        if (itemId || url.search || method !== 'POST') break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'scene_placement_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        store.scenePlacements.authorize(boardId, user.id, principal);
        const { receipt, commits } = await withinBudget(user.id, request, scenePlacementBodyLimit, async charge => {
          const command = scenePlacementInput(await readJson(request, false, scenePlacementBodyLimit));
          requirePrincipalSession(request, principal);
          const rereads = store.scenePlacements.rereads(boardId, user.id, command, principal);
          if (rereads) charge(rereads);
          return boardRequests.write(boardId, 'placeScene', member, [command, principal], placed => {
            live.publishScenePlacement(boardId, placed.commits, placed.boardTags);
            return placed;
          });
        });
        return json(response, commits.length ? 201 : 200, { receipt });
      }
      case 'workshop': {
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if ((itemId === 'duplicate-shape' || itemId === 'duplicate-shapes') && !url.search && method === 'POST') {
          if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
            throw new RequestError(403, 'workshop_tools_account_changed', 'Rouvrez le tableau avec le compte actif.');
          }
          if (itemId === 'duplicate-shapes') {
            const input = workshopShapeBatchInput(await readJson(request, false, 16_384));
            requirePrincipalSession(request, principal);
            if (input.preparePaste) return json(response, 200, store.prepareWorkshopShapePaste(boardId, user.id, input, principal));
            const { receipt, commits, formats } = store.duplicateWorkshopShapeBatch(boardId, user.id, input, principal);
            if (commits) live.publishWorkshopShapeBatch(boardId, commits, formats);
            return json(response, commits ? 201 : 200, { receipt });
          }
          const input = workshopShapeCopyInput(await readJson(request, false, 1024));
          requirePrincipalSession(request, principal);
          const { receipt, commit, textFormat } = store.duplicateWorkshopShape(boardId, user.id, input, principal);
          if (commit) live.publishOperation(boardId, commit, textFormat);
          return json(response, commit ? 201 : 200, { receipt });
        }
        const everyTool = url.search === '?participantTools=1';
        const shapeTools = url.search === '?shapeTools=1' || everyTool;
        if (itemId === 'tools' && (!url.search || shapeTools) && (method === 'GET' || method === 'PATCH')) {
          if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
            throw new RequestError(403, 'workshop_tools_account_changed', 'Rouvrez le tableau avec le compte actif.');
          }
          if (method === 'GET') return json(response, 200, { workshopTools: workshopToolsProjection(store.workshopTools.get(boardId, user.id, principal), shapeTools, everyTool) });
          const body = await readJson(request, false, 512);
          const input = everyTool ? hiddenToolsInput(body) : workshopToolsInput(body, shapeTools);
          requirePrincipalSession(request, principal);
          const { state, changed } = store.workshopTools.update(boardId, user.id, input, principal);
          if (changed) {
            live.publishWorkshopTools(boardId, state);
            visitorLive?.invalidate();
          }
          return json(response, 200, { workshopTools: workshopToolsProjection(state, shapeTools, everyTool) });
        }
        const pauseSupported = url.searchParams.get('timerPause') === '1';
        if (method === 'GET' && !itemId) return json(response, 200, store.workshop.read(boardId, user.id, principal, pauseSupported));
        if (method === 'POST' && !itemId) {
          const pins = principal.accountPins;
          if (pins.length && (pins.length !== 1 || pins[0] !== user.id)) {
            throw new RequestError(403, 'workshop_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour continuer.');
          }
          const action = workshopAction(await readJson(request));
          requirePrincipalSession(request, principal);
          timerRate(user.id);
          return json(response, 200, await boardRequests.write(boardId, 'timer', member, [action, principal, pauseSupported], state => {
            if (action.action.startsWith('timer-')) {
              live.broadcastContribution(boardId, { type: 'workshop-timer', timer: store.workshop.liveTimer(boardId) });
              visitorPresence?.timerChanged(boardId);
              visitorAudience?.timerChanged(boardId);
            }
            return state;
          }));
        }
        break;
      }
      case 'presentation-quiz': {
        const audience = itemId === 'audience';
        if ((itemId && (!audience || !audienceQuizRankingEnabled)) || (method !== 'GET' && method !== 'POST')) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'presentation_quiz_account_changed', 'Rouvrez la présentation avec le compte actif.');
        }
        const query = presentationQuizQuery(url.searchParams, method === 'GET');
        function context() {
          const current = live.presentationQuizContext(boardId, query);
          if (!current) throw presentationQuizUnavailable();
          return current;
        }
        if (audience) {
          if (method === 'GET') {
            if (!query.run || url.searchParams.has('after')) throw invalid('Choisissez une exécution de quiz.');
            requirePrincipalSession(request, principal);
            return json(response, 200, store.presentationQuizzes.audience(boardId, user.id, principal, context, query.run));
          }
          requireCanonicalOrigin(request, audienceOrigin);
          await signedIn(limitActivity('member', user.id));
          const action = presentationQuizAudienceAction(await readJson(request, false, 512));
          const ranking = await activityWrites.write(() => {
            requirePrincipalSession(request, principal);
            return store.presentationQuizzes.audience(boardId, user.id, principal, context, action.id, action);
          });
          return json(response, 200, ranking);
        }
        if (method === 'GET') {
          requirePrincipalSession(request, principal);
          return json(response, 200, store.presentationQuizzes.read(boardId, user.id, principal, context, query));
        }
        await signedIn(limitActivity('member', user.id));
        const action = presentationQuizAction(await readJson(request, false, 12 * 1024));
        if (action.action === 'publish' && quizPublisher) {
          const result = await quizPublisher.publish({ boardId, id: action.id, userId: user.id, principal,
            readContext: context, checkSession: () => requirePrincipalSession(request, principal) });
          return json(response, 200, result);
        }
        const snapshot = await activityWrites.write(() => {
          requirePrincipalSession(request, principal);
          return store.presentationQuizzes.change(boardId, user.id, principal, context, action);
        });
        // Un quiz est une activité : qui ne suit pas la présentation apprend aussi son ouverture.
        if (action.action === 'open') live.activitiesChanged(boardId);
        if (action.action === 'abandon') quizPublisher?.warm();
        return json(response, 200, snapshot);
      }
      case 'voting': {
        if (method !== 'GET' && (method !== 'POST' || itemId)) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'voting_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour voter.');
        }
        if (method === 'GET') {
          if (!itemId) return json(response, 200, store.voting.withRemaining(boardId, store.voting.read(boardId, user.id, principal), () => live.voters(boardId)));
          if (itemId === 'history') return json(response, 200, store.voting.history(boardId, user.id, principal));
          return json(response, 200, store.voting.results(boardId, user.id, votingSessionId(segment(itemId)), principal));
        }
        await signedIn(limitActivity('member', user.id));
        const input = votingAction(await readJson(request, false, 32 * 1024));
        let changed = false;
        let snapshot;
        if (boardRequests.parallel) {
          requirePrincipalSession(request, principal);
          ({ state: snapshot, changed } = await boardRequests.vote(boardId, { member, input, principal }));
        } else snapshot = await activityWrites.write(() => {
          requirePrincipalSession(request, principal);
          return store.voting.change(boardId, user.id, input, principal, () => { changed = true; });
        });
        if (changed) {
          if (input.action === 'start') live.votingStarted(boardId);
          const startedBy = input.action === 'start' ? user.id : undefined;
          live.votingChanged(boardId, startedBy);
          visitorPresence?.votingChanged(boardId, startedBy);
        }
        return json(response, 200, store.voting.withRemaining(boardId, snapshot, () => live.voters(boardId)));
      }
      case 'activities': {
        if (itemId !== 'audience' && method !== 'POST' && method !== 'GET') break;
        const pins = request.headersDistinct['x-canevif-account'];
        if (pins?.length !== 1 || pins[0] !== user.id) {
          throw new RequestError(403, 'activity_account_changed', 'Le compte actif a changé. Rouvrez le tableau pour participer à l’activité.');
        }
        const principal = organizationMemberPrincipal(request, user, hash);
        if (itemId === 'audience') {
          if (!audienceOrigin || url.search) return failNotFound();
          if (method === 'GET') return json(response, 200, store.activityAudience.current(boardId, user.id, principal));
          if (method !== 'POST' && method !== 'PUT' && method !== 'DELETE') break;
          requireCanonicalOrigin(request, audienceOrigin);
          await signedIn(limitActivity('issue', user.id));
          const body = await readJson(request, false, 512);
          const invitation = await activityWrites.write(() => {
            requirePrincipalSession(request, principal);
            if (method === 'POST') return store.activityAudience.issue(boardId, user.id, audienceIssueInput(body), principal);
            if (method === 'PUT') return store.activityAudience.advance(boardId, user.id, audienceAdvanceInput(body), principal);
            if (Object.keys(body).length !== 1) throw invalid('Identifiant d’invitation invalide.');
            return store.activityAudience.revoke(boardId, user.id, identifier(body.id), principal);
          });
          return json(response, method === 'POST' ? 201 : 200, invitation);
        }
        if (method === 'GET') {
          if (itemId === 'history') return json(response, 200, store.activities.history(boardId, user.id, activityHistoryQuery(url.searchParams), principal));
          if (!itemId) return json(response, 200, store.activities.read(boardId, user.id, principal));
          if (url.search) return failNotFound();
          return json(response, 200, store.activities.readClosed(boardId, user.id, segment(itemId), principal));
        }
        if (itemId) {
          const input = activityExportInput(segment(itemId), await readJson(request, false, 1_024));
          requirePrincipalSession(request, principal);
          const { commits, receipt } = store.exportActivity(boardId, user.id, input, principal);
          if (commits.length) live.publishOperations(boardId, commits);
          return json(response, commits.length ? 201 : 200, receipt);
        }
        await signedIn(limitActivity('member', user.id));
        const input = activityAction(await readJson(request, false, 12 * 1024));
        let activityChanged = false;
        const snapshot = await activityWrites.write(() => {
          requirePrincipalSession(request, principal);
          return store.activities.change(boardId, user.id, input, principal, () => { activityChanged = true; });
        });
        if (activityChanged) live.activitiesChanged(boardId);
        return json(response, 200, snapshot);
      }
      case 'attachments': {
        requireAttachmentAccount(request, user.id);
        const principal = organizationMemberPrincipal(request, user, hash);
        if (!itemId && method === 'GET') return json(response, 200, {
          ...store.attachments.list(boardId, user.id, principal), ...(allowsTranscription?.(request) ? { transcriptionAvailable: true } : {}),
        });
        if (!itemId || !['GET', 'HEAD', 'PUT', 'DELETE', 'PATCH', 'POST'].includes(method)) break;
        if (method === 'POST' && !allowsTranscription?.(request)) break;
        const id = attachmentId(segment(itemId));
        if (method === 'GET' || method === 'HEAD') {
          const release = method === 'GET' ? reserveAttachmentTransfer('download', user.id, transferShare(boardId)) : undefined;
          try {
            const { file, bytes } = store.attachments.download(boardId, user.id, id, method === 'HEAD', principal);
            return sendAttachment(response, file, bytes, release);
          } catch (error) { release?.(); throw error; }
        }
        const scope = attachmentWriteScope(request);
        store.attachments.requireWrite(boardId, user.id, scope, principal);
        if (method === 'POST') return transcribeAttachment(request, response, boardId, principal, scope, id, attachmentVersion(request));
        let result;
        if (method === 'PUT') {
          const { length, name } = attachmentUploadInfo(request);
          const release = reserveAttachmentTransfer('upload', user.id, transferShare(boardId));
          try {
            const bytes = await readAttachmentBytes(request, length, release);
            requirePrincipalSession(request, principal);
            result = store.attachments.put(boardId, user.id, scope, { id, name, bytes }, principal);
          } finally { release(); }
        } else {
          const version = attachmentVersion(request);
          if (method === 'PATCH') {
            const input = await readJson(request, false, 256);
            if (input.action !== 'restore' || Object.keys(input).length !== 1) throw invalid('Rétablissement de fichier invalide.');
            requirePrincipalSession(request, principal);
            result = store.attachments.restore(boardId, user.id, scope, id, version, principal);
          } else result = store.attachments.remove(boardId, user.id, scope, id, version, principal);
        }
        if (result.changed) live.broadcast(boardId, { type: 'attachments-changed' });
        return json(response, result.changed && method === 'PUT' ? 201 : 200, result);
      }
      case 'attachment-pages': {
        if (!itemId || method !== 'POST' || url.search) break;
        let release;
        try {
          requireAttachmentAccount(request, user.id);
          const id = attachmentId(segment(itemId));
          const fileVersion = attachmentVersion(request);
          const scope = attachmentWriteScope(request);
          const principal = organizationMemberPrincipal(request, user, hash);
          store.attachments.requirePageSource(boardId, user.id, scope, id, fileVersion, principal);
          release = reserveAttachmentTransfer('publication', user.id, transferShare(boardId));
          const raw = await (release.cutWith(() => request.destroy()), readJson(request, false, attachmentPagesBodyLimit, false, release));
          release.cutWith(undefined);
          requirePrincipalSession(request, principal);
          const input = attachmentPagesInput(raw);
          const { commits, receipt } = store.publishAttachmentPages(boardId, user.id, hash, scope, id, fileVersion, input, principal);
          if (commits.length) live.publishOperations(boardId, commits);
          return json(response, commits.length ? 201 : 200, receipt);
        } catch (error) {
          if (!request.complete && !response.destroyed) response.setHeader('Connection', 'close');
          throw error;
        } finally { release?.(); }
      }
      case 'attachment-previews': {
        if (!itemId || url.search || method !== 'GET' && method !== 'PUT') break;
        requireAttachmentAccount(request, user.id);
        const principal = organizationMemberPrincipal(request, user, hash);
        const id = attachmentId(segment(itemId));
        if (method === 'GET') return sendAttachmentPreview(response, store.attachmentPreviews.read(boardId, user.id, id, principal));
        const scope = attachmentWriteScope(request);
        store.attachments.requireWrite(boardId, user.id, scope, principal);
        const version = attachmentVersion(request);
        const length = attachmentPreviewLength(request);
        const release = reserveAttachmentTransfer('preview', user.id, transferShare(boardId));
        try {
          const bytes = await readAttachmentBytes(request, length, release);
          requirePrincipalSession(request, principal);
          const { changed } = store.attachmentPreviews.save(boardId, user.id, scope, id, version, bytes, principal);
          if (changed) live.broadcast(boardId, { type: 'attachments-changed' });
          return json(response, changed ? 201 : 200, { preview: true });
        } finally { release(); }
      }
      case 'attachment-transcripts': {
        if (!itemId || !['GET', 'PUT', 'DELETE'].includes(method)) break;
        requireAttachmentAccount(request, user.id);
        const id = attachmentId(segment(itemId));
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200, store.attachmentTranscripts.read(boardId, user.id, id, principal));
        const scope = attachmentWriteScope(request);
        store.attachments.requireWrite(boardId, user.id, scope, principal);
        const fileVersion = attachmentVersion(request);
        const input = await readJson(request, false, method === 'PUT' ? transcriptBodyLimit : 256);
        requirePrincipalSession(request, principal);
        const result = method === 'PUT'
          ? writtenDuring(request, boardId, () => store.attachmentTranscripts.set(boardId, user.id, scope, id, fileVersion, attachmentTranscriptInput(input), principal))
          : store.attachmentTranscripts.remove(boardId, user.id, scope, id, fileVersion, attachmentTranscriptRemoval(input), principal);
        if (result.changed) live.broadcast(boardId, { type: 'attachments-changed' });
        return json(response, 200, result);
      }
      case 'document-export': {
        if (!itemId || method !== 'GET' || url.search) break;
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (principal.accountPins.length !== 1 || principal.accountPins[0] !== user.id) {
          throw new RequestError(403, 'document_export_account_changed', 'Rouvrez le tableau avec le compte actif.');
        }
        const validators = request.headersDistinct['if-match'];
        if (validators && (validators.length !== 1 || !/^"document-[a-f0-9]{64}"$/u.test(validators[0]))) {
          throw invalid('La vérification de la version publiée est invalide.');
        }
        requirePrincipalSession(request, principal);
        const document = store.publishedDocumentExport(boardId, user.id, segment(itemId), principal, validators?.[0]);
        if (validators) {
          response.writeHead(204, { 'Cache-Control': 'no-store', 'X-Canevif-Board-Revision': String(document.revision) });
          return response.end();
        }
        response.setHeader('ETag', document.etag);
        return json(response, 200, { text: document.text });
      }
      case 'document-suggestions': {
        if (!itemId || !['GET', 'POST'].includes(method)) break;
        if (request.headers['x-canevif-account'] !== user.id) {
          throw new RequestError(403, 'document_suggestion_account_changed', 'Le compte actif a changé. Rouvrez le document.');
        }
        const objectId = identifier(segment(itemId));
        const principal = organizationMemberPrincipal(request, user, hash);
        if (method === 'GET') return json(response, 200,
          store.documentSuggestions.read(boardId, user.id, objectId, request.headers['x-canevif-draft-scope'], principal));
        const input = documentSuggestionInput(await readJson(request, false, documentSuggestionBodyLimit));
        requirePrincipalSession(request, principal);
        const { receipt, changed, commits, conflict } = writtenDuring(request, boardId,
          () => store.documentSuggestions.change(boardId, user.id, objectId, input, principal));
        if (commits.length) live.publishContributionOperations(boardId, commits);
        if (changed) live.publishDocumentSuggestionChange(boardId, objectId);
        if (conflict) throw conflict;
        return json(response, changed && input.action === 'propose' ? 201 : 200, { receipt, changed });
      }
      case 'private-workshop': {
        const principal = organizationMemberPrincipal(request, user, hash, { requireAccountPin: true });
        if (method === 'GET' && !itemId) return json(response, 200, store.privateWorkshop.read(boardId, user.id, principal));
        if (method === 'GET') {
          const noteId = identifier(segment(itemId));
          await signedIn(heavyReads.take(user.id));
          return json(response, 200, store.privateWorkshop.readContent(boardId, user.id, noteId, principal));
        }
        if (method === 'POST' && !itemId) {
          const action = privateWorkshopAction(Number(request.headers['content-length']) > 32 * 1024
            ? await withinBudget(user.id, request, heldBodyLimit, () => readJson(request, false, heldBodyLimit)) : await readJson(request, false, 32 * 1024));
          const publish = ({ state, commits, notify }) => {
            live.publishPrivateWorkshop(boardId, commits, Boolean(state.round), notify === 'author' ? user.id : undefined);
            visitorAnimators?.refresh(boardId);
            return state;
          };
          const change = () => {
            requirePrincipalSession(request, principal);
            return publish(store.privateWorkshop.change(boardId, user.id, action, principal));
          };
          if (['close', 'reveal-own'].includes(action.action)) {
            // Chaque part s’écrit dans un poste, à sa place derrière les gestes déjà reçus.
            let laid = new Map();
            let resume;
            const news = live.revealNews(boardId);
            requirePrincipalSession(request, principal);
            store.privateWorkshop.countReveal(user.id);
            try {
              for (;;) {
                const state = await revealTurn(boardId, async () => {
                  // Le reste demeure privé : la révélation se redemande au serveur suivant.
                  if (draining || closing) throw new RequestError(503, 'service_draining', 'Le serveur redémarre. Relancez la révélation dans un instant.');
                  requirePrincipalSession(request, principal);
                  const part = await boardRequests.write(boardId, 'revealPart', member, [action, principal, laid], part => {
                    if (part) {
                      resume ??= visitorLive?.hold(boardId) ?? (() => {});
                      news.publish(part.commits, part.authors);
                    }
                    return part;
                  });
                  if (!part) return boardRequests.write(boardId, 'finishReveal', member, [action, principal, laid], publish);
                  ({ laid } = part);
                  await live.revealPause(boardId);
                });
                if (state) return json(response, 200, state);
              }
            } finally {
              news.end();
              resume?.();
            }
          }
          if (!groupCalls || action.action !== 'start') return json(response, 200, change());

          requirePrincipalSession(request, principal);
          store.privateWorkshop.checkStart(boardId, user.id, principal);
          if (response.destroyed || response.socket?.destroyed) return;
          const unconfirmed = () => new RequestError(503, 'call_cutoff_unconfirmed', 'La coupure de l’appel reste à confirmer.');
          if (groupCallRuntime?.blocksPrivateRound) throw unconfirmed();
          const cutoffDeadline = performance.now() + 5000;
          const transition = live.beginPrivateCallTransition(boardId);
          const conflict = () => new RequestError(409, 'private_round_transition', 'Un démarrage de tour privé est déjà en cours.');
          if (!transition) throw conflict();
          const waiting = Promise.withResolvers();
          const ended = () => waiting.resolve(false);
          response.once('close', ended);
          const timeout = setTimeout(ended, Math.max(1, cutoffDeadline - performance.now())).unref();
          try {
            const confirmed = await Promise.race([transition.ready, waiting.promise]);
            if (response.destroyed || response.socket?.destroyed) return;
            if (!confirmed || performance.now() >= cutoffDeadline || groupCallRuntime?.blocksPrivateRound) throw unconfirmed();
            let result;
            if (!live.commitPrivateCallTransition(transition, () => { result = change(); return true; })) throw conflict();
            return json(response, 200, result);
          } finally {
            clearTimeout(timeout);
            response.off('close', ended);
            live.abortPrivateCallTransition(transition);
          }
        }
        break;
      }
    }
    return failNotFound();
  }

  let leaving = false;
  let draining = false;
  const revealTurns = new Map();
  /** Une part de révélation à la fois par tableau : demandées ensemble, elles se suivraient sans laisser passer le reste du travail. */
  async function revealTurn(boardId, work) {
    const before = revealTurns.get(boardId);
    const { promise, resolve } = Promise.withResolvers();
    revealTurns.set(boardId, promise);
    if (before) {
      await before;
      await new Promise(next => setTimeout(next, 5));
    }
    try { return await work(); }
    finally {
      if (revealTurns.get(boardId) === promise) revealTurns.delete(boardId);
      resolve();
    }
  }
  const responses = new Set();
  const handlers = new Set();
  const ready = () => !leaving && !draining && !closing && (!pods || pods.alive()) && store.isDatabaseReady();
  const visitPlaces = createVisitPlaces(guest => store.visitorLinks.placeOf(guest));
  /** Le tableau d’une visite en cours et cette visite ; undefined sinon, et la demande reçoit ici le refus ordinaire. */
  function visitPlace(request, carried = false) {
    if (!visitorOrigin || !visitedPath.test(requestUrl(request).pathname)) return undefined;
    const guest = visitorSessionHash(request);
    const board = guest && visitPlaces.find(guest, carried ? undefined : ingress.clientAddress(request));
    return board && { board, open: true, guest };
  }
  /**
   * Le tableau d’une demande, dans ce pod comme dans celui qui la reçoit. Changer une grille depuis sa copie liée n’écrit que l’origine : la demande
   * va donc à son pod, seul à pouvoir publier ce changement dans l’ordre. `shown` : le tableau nommé.
   */
  function boardPlace(request, carried) {
    const target = podBoard(request);
    if (!target) return visitPlace(request, carried);
    const { pathname, searchParams } = requestUrl(request);
    const [, copy] = request.method === 'PATCH' && searchParams.get('view') === 'table' && linkedCopyPath.exec(pathname) || [];
    let copyId;
    try { copyId = copy && identifier(segment(copy)); } catch { return target; }
    const origin = copyId && store.syncedCopies.sourceOf(target.board, copyId);
    if (!origin) return target;
    // Sans droit sur l’origine, rien ne la cherche ni ne la prend : le pod de la copie refuse, comme pour une copie introuvable.
    const session = auth.readSession(request);
    const both = [origin, target.board];
    const readable = session && store.stillReadable(both, session.user.id, organizationMemberPrincipal(request, session.user, session.hash));
    return both.every(id => readable?.has(id)) ? { ...target, board: origin, shown: target.board } : target;
  }
  /** Ouvre la liaison d’une visite dans le pod de son tableau. */
  function visitUpgrade(request, socket, head, url) {
    if (!pods) return visitorLive.upgrade(request, socket, head, url);
    let target;
    try { target = visitPlace(request); }
    catch (error) {
      if (error.status !== 429) throw error;
      return Promise.resolve(socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n', () => socket.destroy()));
    }
    const elsewhere = { board: target?.board, current: () => false, hold: () => {} };
    // Redevenue valable entre-temps, cette visite se relie plutôt que d’ouvrir dans un pod qui ne tient pas son tableau.
    if (!target) return visitorLive.upgrade(request, socket, head, url, elsewhere);
    const { board, guest } = target;
    const refused = () => socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\nRetry-After: 1\r\n\r\n', () => socket.destroy());
    return podRelay.connect(board, request, socket, head, {
      guest, person: () => visitPlace(request)?.guest, right: () => ({ guest }), allowed: () => true,
      stranger: () => visitorLive.upgrade(request, socket, head, url, elsewhere),
      async here(leave) {
        const lease = pods.lease(board);
        const current = () => lease !== undefined && pods.lease(board) === lease && !podRelay.leaves(board);
        try { await pods.guard(board, () => visitorLive.upgrade(request, socket, head, url, { board, current, hold: () => pods.hold(board) })); }
        finally { leave(); }
      },
    }).catch(error => { if (error.code !== 'board_moving') throw error; refused(); });
  }
  /** Plusieurs pods : la demande d’un tableau se sert dans le pod qui le tient (pod-relay.mjs). */
  function serveRequest(request, response) {
    // Chaque écriture de cette demande exige que la personne reconnue par `auth` le soit encore (asker.mjs). Portée ailleurs, elle le vérifie là-bas.
    const play = (work = async () => route(request, response)) => (podRights ?? lastingAnswers).serving(response, work);
    const target = pods && boardPlace(request);
    if (!target) return play();
    if (target.guest) return podRelay.request(target, request, response, { answer: () => play(), person: () => visitPlace(request)?.guest, right: () => ({ guest: target.guest }) });
    let session;
    return podRelay.request(target, request, response, {
      // Une route qui écrit avant de vérifier le droit échoue ici faute de bail : à qui n’a pas ce droit, le même refus que dans le pod du tableau.
      answer: () => play(async () => { try { return await route(request, response); } catch (error) { throw boardRequests.told(error, target.shown ?? target.board, session?.user.id); } }),
      person() {
        if (target.note) try { return allowsBoardNoteGrants?.(request) ? delegatedNoteBearer(request) : undefined; } catch { return undefined; }
        session = auth.readSession(request);
        return session?.user.id;
      },
      // Une copie liée montre aussi d’autres tableaux, et un jeton n’a pas de session : ce qui se porte alors se coupe à tout retrait.
      right: () => target.note || !session || /synced/iu.test(request.url) ? undefined
        : { boardId: target.shown ?? target.board, userId: session.user.id, sessionHash: session.hash, principal: organizationMemberPrincipal(request, session.user, session.hash) },
      allowed: () => target.note ? store.boardNoteGrants.counted(delegatedNoteBearer(request), target.board) !== null : store.stillReadable([target.shown ?? target.board], session.user.id, organizationMemberPrincipal(request, session.user, session.hash)).has(target.shown ?? target.board),
    });
  }
  const accept = (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (strictTransport) response.setHeader('Strict-Transport-Security', strictTransport);
    // Un autre site qui ouvre Canevif n’en garde aucune prise. Un navigateur ignore cette règle en clair, et s’en plaint.
    if (secureCookies || encryptedOf(request)) response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    // A partial header may have arrived before admission was paused.
    // Après `leave`, seules restent des connexions déjà ouvertes : la leur se ferme, sans refus.
    if (draining && (!leaving || closing)) {
      response.setHeader('Connection', 'close');
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Retry-After', '1');
      return json(response, 503, { ok: false, code: 'service_draining' });
    }
    if (leaving) response.setHeader('Connection', 'close');
    if (!answers.follow(request, response)) return;
    responses.add(response);
    const finished = () => responses.delete(response);
    response.once('finish', finished);
    response.once('close', finished);
    const asked = askedLanguage(request, defaultLanguage);
    const handler = withPageLanguage(asked.language, async () => {
      const address = addressOf(request);
      if (request.method === 'GET' && address.startsWith('/api/') && !address.startsWith('/api/health') && !answers.admits(request)) {
        throw Object.assign(new RequestError(503, 'answers_waiting', 'Trop de demandes en cours. Réessayez dans un instant.'), { retryAfter: 1 });
      }
      if (isFormerPage(request.headers)) throw new RequestError(409, 'page_outdated', 'Rechargez la page pour continuer.');
      // Pas sur un fichier : un cache partagé pourrait garder le témoin avec lui.
      const former = request.url.startsWith('/api/') && formerCookies(request.headers.cookie);
      if (former) {
        request.headers.cookie = former.cookie;
        for (const answer of former.answers) response.appendHeader('Set-Cookie', answer);
      }
      return serveRequest(request, response);
    }).catch((error) => {
      if (response.headersSent || response.destroyed) return response.destroy();
      const expected = error instanceof RequestError;
      // Rien n’est certain, ou le tableau est passé à un autre pod : la page redemande avec le même identifiant.
      const lost = error.code === databaseLinkLost || isLeaseLost(error);
      if (isLeaseLost(error)) pods?.doubt();
      if (lost) response.setHeader('Retry-After', '1');
      if (!expected) console.error('Canevif request:', errorName(error));
      else if (error.retryAfter && !response.hasHeader('Retry-After')) response.setHeader('Retry-After', String(error.retryAfter));
      return json(response, expected ? error.status : lost ? 503 : 500, {
        code: expected ? error.code : 'internal_error', ...answered(expected ? error.spoken : placeLost(error) ? 'Le serveur n’a plus de place : rien ne s’enregistre pour l’instant. Prévenez la personne qui gère Canevif.' : 'Une erreur est survenue.', asked),
        ...(expected && error.objectIds && { objectIds: error.objectIds }),
      });
    });
    handlers.add(handler);
    const settled = () => handlers.delete(handler);
    void handler.then(settled, settled);
  };
  const server = (https ? https.createServer : createServer)(accept);
  // Après une coupure, ce que le processus gardait en mémoire peut différer de ce qui s’est enregistré : chaque page repart de la base.
  function databaseLost(error) {
    console.error('Canevif database:', error.code);
    live.restartConnections();
    visitorLive?.restartConnections();
    if (error.code === databaseTaken) onDatabaseTaken?.(error);
  }
  store.onDatabaseLost(databaseLost);
  if (versionCapture) server.once('listening', versionCapture.warm);
  if (quizPublisher) server.once('listening', quizPublisher.warm);
  server.once('listening', () => batchImportExecutor.warm?.());
  // OpenShift's router keeps an idle connection for up to 305 s. Closing it first, as Node does after 6 s, makes the
  // router answer 502 when it reuses the connection at that moment. `headersTimeout` runs from the start of each request,
  // so it stays at 60 s against slow headers.
  server.keepAliveTimeout = 310_000;
  const acceptUpgrade = (request, socket, head) => {
    // Node n’écoute plus cette connexion : une coupure du client, sans personne pour l’entendre, arrêterait tout le processus.
    socket.on('error', () => socket.destroy());
    if (leaving || draining) return socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nRetry-After: 1\r\n\r\n', () => socket.destroy());
    if (groupSignals && boardCallSignalRoute(request.url) === 'upgrade') {
      void groupSignals.upgrade(request, socket, head).catch(() => socket.destroy());
      return;
    }
    try {
      const url = requestUrl(request);
      if (visitorLive && url.pathname === '/api/visitors/live') void visitUpgrade(request, socket, head, url).catch(() => socket.destroy());
      else live.upgrade(request, socket, head, url);
    } catch (error) {
      console.error('Canevif WebSocket:', errorName(error));
      socket.destroy();
    }
  };
  server.on('upgrade', acceptUpgrade);
  if (pods) {
    const key = createProcessKeys(storeRules.processSecret)('pod-relay');
    // Les visites d’un tableau partent et se comptent avec ses pages.
    const rooms = visitorLive ? { ...live.rooms, people: boardId => live.rooms.people(boardId) + visitorLive.people(boardId),
      async release(boardId, until) { await live.rooms.release(boardId, until); visitorLive.moveBoard(boardId); } } : live.rooms;
    podRelay = createPodRelay({ pods, ...podSetting, keys: [key, ...key.accepted], clientAddress: ingress.clientAddress, serve: accept, upgrade: acceptUpgrade, place: boardPlace, rooms, limits: podLimits });
  }

  /**
   * À plusieurs pods, avant `drain`. Le Service et la Route n’envoient plus de connexion ici, mais celles déjà ouvertes portent encore des demandes :
   * chacune est servie une dernière fois et l’apprend par sa réponse, au lieu de recevoir un refus.
   */
  async function leave() {
    leaving = true;
    for (const response of responses) if (!response.headersSent) response.setHeader('Connection', 'close');
    await Promise.all([new Promise(resolve => setTimeout(resolve, 1000)), podRelay?.handOver()]);
  }

  async function drain() {
    draining = true;
    const deadline = Date.now() + 12000;
    for (const response of responses) if (!response.headersSent) response.setHeader('Connection', 'close');
    server.closeIdleConnections();
    while (responses.size || handlers.size) {
      if (Date.now() >= deadline) throw new Error('HTTP drain timed out');
      await Promise.race([...handlers, new Promise(resolve => setTimeout(resolve, 25))]);
    }
    server.closeIdleConnections();
    live.restartConnections();
    visitorLive?.restartConnections();
    maintenance = false;
    const quizCleanup = quizPublisher?.pause();
    activityWrites.flush();
    boardRequests.flushGuests();
    await Promise.all([quizCleanup, scheduledDiscovery?.close()]);
    scheduledDiscovery = undefined;
  }

  let closing;
  function close() {
    if (!closing) {
      ending = true;
      // An answer sent from now on must not leave its connection idle for minutes.
      server.keepAliveTimeout = 1;
      maintenance = false;
      clearInterval(visitorCleanup);
      for (const cleanup of [expiredLinks, expiredSessions, expiredFiles]) cleanup.stop();
      clearInterval(audienceCleanup);
      clearInterval(embedCleanup);
      clearInterval(liveEmbedCleanup);
      clearInterval(sessionCleanup);
      clearInterval(attachmentCleanup);
      searchForms.stop();
      clearInterval(batchImportCleanup);
      batchImportLifetime.abort(new RequestError(503, 'board_batch_import_unavailable', 'La préparation de l’import est indisponible. Réessayez.'));
      transcriber.stop();
      assistant.close();
      const quizShutdown = quizPublisher?.close();
      activityWrites.flush();
      boardRequests.flushGuests();
      chatHints.close();
      const relayShutdown = podRelay?.close();
      const groupShutdown = groupCallRuntime?.close();
      groupSignals?.close();
      visitorComments.close();
      visitorLive?.close();
      visitorPresence?.close();
      visitorAnimators?.close();
      visitorAudience?.close();
      live.close();
      podRights?.close();
      lastingAnswers?.close();
      creating.close();
      const deskShutdown = desks.close();
      const discoveryShutdown = scheduledDiscovery?.close();
      const versionCaptureShutdown = versionCapture?.close();
      const keywordShutdown = keywordExecutor.close();
      const batchImportShutdown = batchImportExecutor.close();
      closing = new Promise((complete, reject) => {
        server.close(async (error) => {
          try {
            await Promise.all([deskShutdown, discoveryShutdown, versionCaptureShutdown, keywordShutdown, batchImportShutdown, quizShutdown, groupShutdown, relayShutdown]);
            activityWrites.close();
            store.close();
            await sharedState.close();
            await pods?.close();
            if (await groupShutdown === false) reject(new Error('Group relay shutdown could not be confirmed'));
            else if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
            else complete();
          } catch (storageError) { reject(storageError); }
        });
      });
    }
    return closing;
  }
  /** L’arrêt entier. Seul, Canevif refuse aussitôt ; à plusieurs pods, il finit d’abord ce que ses connexions portent encore. */
  let stopping;
  function stop({ severalPods = false } = {}) {
    ending = true;
    stopping ??= (async () => {
      let drained = false;
      try {
        if (severalPods) await leave();
        await drain();
        drained = true;
      } finally {
        const closed = close();
        // Once drained, only connections without a complete request are left. Node does not count them as idle.
        if (drained) (https ?? server).closeAllConnections();
        await closed;
      }
    })();
    return stopping;
  }
  return { server, close, ready, stop, drain, desksReady: desks.ready, pods, relay: podRelay };
}

/** Arrêt forcé, en millisecondes après le signal, si rien ne retient le fil principal : un appel bloqué à la base le retarde, et le délai de grâce du pod tranche. */
export const forcedExit = 28_000;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopOnFormerSettings();
  try { await refuseFormerInstallation(); } catch (error) { console.error(error.message); process.exit(1); }
  let port;
  const failed = error => { console.error(startupFailure(error, port)); process.exit(1); };
  process.once('uncaughtException', failed);
  for (const line of [...ignoredSwitches(process.env), ...unknownSettings(process.env)]) console.error(line);
  port = listeningPort(process.env.PORT);
  const departure = departureDelay(process.env.CANEVIF_DEPARTURE_MS);
  const groupCallRuntime = await startBoardCallGroup();
  if (groupCallRuntime?.adapter.groupRelay.available() === false) console.error(groupCallRuntime.settings ?? callsLost(process.env));
  const dbPath = configuredDatabase();
  const tls = httpsConfig(process.env, dbPath);
  const https = tls ? await prepareHttps(tls) : undefined;
  const app = createCanevifServer({ groupCallRuntime, dbPath, https,
    // Un autre processus écrit désormais dans la base : celui-ci ne peut plus rien servir de juste.
    onDatabaseTaken(error) { console.error(error.message); process.exit(1); },
  });
  const { server } = app;
  const host = process.env.HOST ?? '127.0.0.1';
  // Une arrivée avant l’ouverture des postes se jouerait dans ce fil et retiendrait toutes les autres.
  await app.desksReady;
  await app.relay?.listen();
  await app.relay?.agree();
  server.listen(port, host, () => {
    process.off('uncaughtException', failed);
    console.log(`Canevif · ${https ? 'https' : 'http'}://${host}:${server.address().port}`);
  });
  let forced;
  let leaving;
  async function stop() {
    forced ??= setTimeout(() => process.exit(1), forcedExit).unref();
    leaving ??= setTimeout(() => {}, departure); // Le programme finit de lui-même quand plus rien ne l’occupe.
    await app.stop({ severalPods: Boolean(process.env.CANEVIF_POD_PORT) });
    clearTimeout(forced);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => { stop().catch(() => { process.exitCode = 1; }); });
  }
}
