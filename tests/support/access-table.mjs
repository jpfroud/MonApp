import { randomUUID } from 'node:crypto';

/**
 * Qui passe, route par route. Chaque ligne : méthode et adresse, puis le moindre rôle servi.
 * Tableau : `viewer` < `commenter` < `editor` < `facilitator` < `owner`. Espace : `member` < `administrator` < `holder` (son propriétaire).
 * `steward` : qui modifie le tableau et administre aussi son espace ; le propriétaire du tableau seul ne suffit pas.
 * `account` : tout compte ; `application` : administration générale ; `open` : sans compte ; `visitor`, `contributor` : un lien de visite ; `read-token`, `note-token` : un connecteur.
 * Après `#`, une variante : même adresse, autre demande.
 * `{…}` se remplace par un identifiant du décor (access-world.mjs).
 */
export const boardRoutes = `
GET /api/boards/{board} viewer
PATCH /api/boards/{board} owner
DELETE /api/boards/{board} owner
POST /api/boards/{board}/share editor
PATCH /api/boards/{board}/share owner
DELETE /api/boards/{board}/share?email={address} owner
DELETE /api/boards/{board}/share?member={editor} owner
POST /api/boards/{board}/share/members editor
POST /api/boards/{board}/share/candidates editor
GET /api/boards/{board}/group-grants owner
PUT /api/boards/{board}/group-grants/{group} owner
GET /api/boards/{board}/space-colors editor
GET /api/boards/{board}/general-access viewer
PUT /api/boards/{board}/general-access owner
POST /api/boards/{board}/general-access account
POST /api/boards/{board}/invite editor
GET /api/boards/{board}/invite editor
DELETE /api/boards/{board}/invite editor
GET /api/boards/{board}/visitor-link owner
POST /api/boards/{board}/visitor-link owner
PATCH /api/boards/{board}/visitor-link/{link} owner
DELETE /api/boards/{board}/visitor-link/{link} owner
POST /api/boards/{board}/access-requests account
GET /api/boards/{board}/access-requests owner
PATCH /api/boards/{board}/access-requests/{request} owner
GET /api/boards/{board}/visitor-comments?objectId={note} viewer
POST /api/boards/{board}/comments commenter
PATCH /api/boards/{board}/comments/{comment} commenter
DELETE /api/boards/{board}/comments/{comment}?expectedVersion=1 commenter
GET /api/boards/{board}/comment-follows viewer
PATCH /api/boards/{board}/comment-follows viewer
PUT /api/boards/{board}/comment-follows/{comment} viewer
DELETE /api/boards/{board}/comment-follows/{comment} viewer
GET /api/boards/{board}/note-last-editors viewer
PUT /api/boards/{board}/note-last-editors editor
GET /api/boards/{board}/note-last-editors/{note}?observedRevision=0 viewer
GET /api/boards/{board}/object-history/{note}?observedRevision=0 viewer
GET /api/boards/{board}/history viewer
POST /api/boards/{board}/history/1 editor
POST /api/boards/{board}/area-layouts editor
POST /api/boards/{board}/grid-areas editor
POST /api/boards/{board}/connector-steps editor
POST /api/boards/{board}/connector-attachments editor
POST /api/boards/{board}/note-clusters/preview editor
POST /api/boards/{board}/note-clusters/history editor
POST /api/boards/{board}/note-color-clusters/preview editor
POST /api/boards/{board}/note-tag-clusters/preview editor
POST /api/boards/{board}/note-author-clusters/preview editor
POST /api/boards/{board}/note-keyword-clusters/preview editor
POST /api/boards/{board}/note-theme-clusters/preview editor
POST /api/boards/{board}/note-clusters editor
POST /api/boards/{board}/note-color-clusters editor
POST /api/boards/{board}/note-color-clusters/history editor
POST /api/boards/{board}/note-tag-clusters editor
POST /api/boards/{board}/note-tag-clusters/history editor
POST /api/boards/{board}/note-author-clusters editor
POST /api/boards/{board}/note-author-clusters/history editor
POST /api/boards/{board}/note-keyword-clusters editor
POST /api/boards/{board}/note-keyword-clusters/history editor
POST /api/boards/{board}/note-theme-clusters editor
POST /api/boards/{board}/note-theme-clusters/history editor
GET /api/boards/{board}/versions owner
POST /api/boards/{board}/versions owner
GET /api/boards/{board}/versions/{version} owner
PATCH /api/boards/{board}/versions/{version} owner
PATCH /api/boards/{board}/versions/{version}#objets owner
DELETE /api/boards/{board}/versions/{version} owner
POST /api/boards/{board}/versions/{version} owner
GET /api/boards/{board}/replays viewer
POST /api/boards/{board}/replays owner
GET /api/boards/{board}/replays/{replay} viewer
DELETE /api/boards/{board}/replays/{replay} owner
GET /api/boards/{board}/live-embed owner
POST /api/boards/{board}/live-embed owner
DELETE /api/boards/{board}/live-embed owner
GET /api/boards/{board}/version-embed owner
POST /api/boards/{board}/version-embed owner
DELETE /api/boards/{board}/version-embed owner
POST /api/boards/{board}/duplicate owner
PUT /api/boards/{board}/facilitators/{editor} owner
GET /api/boards/{board}/people owner
GET /api/boards/{board}/membership viewer
DELETE /api/boards/{board}/membership viewer
POST /api/boards/{board}/ownership owner
GET /api/boards/{board}/classification viewer
PUT /api/boards/{board}/classification editor
PUT /api/boards/{board}/start-view owner
DELETE /api/boards/{board}/start-view owner
GET /api/boards/{board}/appearance viewer
PATCH /api/boards/{board}/appearance editor
GET /api/boards/{board}/appearance/canvas-bounds viewer
PATCH /api/boards/{board}/appearance/canvas-bounds owner
PATCH /api/boards/{board}/appearance/settings owner
GET /api/boards/{board}/preview viewer
GET /api/boards/{board}/cover viewer
HEAD /api/boards/{board}/cover viewer
PUT /api/boards/{board}/cover owner
GET /api/boards/{board}/presentation-outline viewer
PATCH /api/boards/{board}/presentation-outline facilitator
GET /api/boards/{board}/presentation-outline/instructions?objectId={frame}&generation=0 viewer
PATCH /api/boards/{board}/presentation-outline/instructions facilitator
PATCH /api/boards/{board}/presentation-outline/covers facilitator
GET /api/boards/{board}/presentation-sequence viewer
PATCH /api/boards/{board}/presentation-sequence facilitator
GET /api/boards/{board}/presentation-sequence/editable-export viewer
GET /api/boards/{board}/timeline-milestones viewer
PUT /api/boards/{board}/timeline-milestones editor
GET /api/boards/{board}/presenter-notes/{frame} viewer
PUT /api/boards/{board}/presenter-notes/{frame} viewer
GET /api/boards/{board}/frame-stages/{frame} owner
PUT /api/boards/{board}/frame-stages/{frame} owner
POST /api/boards/{board}/frame-stages/{frame} owner
GET /api/boards/{board}/room-chat viewer
POST /api/boards/{board}/room-chat commenter
POST /api/boards/{board}/archive owner
POST /api/boards/{board}/restore owner
POST /api/boards/{board}/local-data-key editor
POST /api/boards/{board}/local-data-key#table-views viewer
PUT /api/boards/{board}/favorite viewer
DELETE /api/boards/{board}/favorite viewer
POST /api/boards/{board}/scene-placements editor
GET /api/boards/{board}/workshop viewer
POST /api/boards/{board}/workshop facilitator
GET /api/boards/{board}/workshop/tools viewer
PATCH /api/boards/{board}/workshop/tools facilitator
POST /api/boards/{board}/workshop/duplicate-shape editor
POST /api/boards/{board}/workshop/duplicate-shapes editor
GET /api/boards/{board}/presentation-quiz?presentation={missing}&frame={frame}&step=0 viewer
POST /api/boards/{board}/presentation-quiz?presentation={missing}&frame={frame}&step=0 editor
GET /api/boards/{board}/presentation-quiz/audience?presentation={missing}&frame={frame}&step=0&run={missing} owner
POST /api/boards/{board}/presentation-quiz/audience?presentation={missing}&frame={frame}&step=0 owner
GET /api/boards/{board}/voting viewer
POST /api/boards/{board}/voting facilitator
GET /api/boards/{board}/voting/history viewer
GET /api/boards/{board}/voting/{missing} viewer
GET /api/boards/{board}/activities viewer
POST /api/boards/{board}/activities editor
GET /api/boards/{board}/activities/history viewer
GET /api/boards/{board}/activities/audience owner
POST /api/boards/{board}/activities/audience owner
PUT /api/boards/{board}/activities/audience owner
DELETE /api/boards/{board}/activities/audience owner
POST /api/boards/{board}/activities/{missing} editor
GET /api/boards/{board}/attachments viewer
PUT /api/boards/{board}/attachments/{missing} editor
GET /api/boards/{board}/attachments/{file} viewer
POST /api/boards/{board}/attachments/{file} editor
HEAD /api/boards/{board}/attachments/{file} viewer
PATCH /api/boards/{board}/attachments/{file} editor
DELETE /api/boards/{board}/attachments/{file} editor
POST /api/boards/{board}/attachment-pages/{file} editor
GET /api/boards/{board}/attachment-previews/{file} viewer
PUT /api/boards/{board}/attachment-previews/{file} editor
GET /api/boards/{board}/attachment-transcripts/{file} viewer
PUT /api/boards/{board}/attachment-transcripts/{file} editor
DELETE /api/boards/{board}/attachment-transcripts/{file} editor
GET /api/boards/{board}/document-export/{document} viewer
GET /api/boards/{board}/document-suggestions/{document} editor
POST /api/boards/{board}/document-suggestions/{document} editor
GET /api/boards/{board}/private-workshop viewer
GET /api/boards/{board}/private-workshop/{missing} viewer
POST /api/boards/{board}/private-workshop facilitator
GET /api/boards/{board}/image-crops/{image} editor
PUT /api/boards/{board}/image-crops/{image} editor
POST /api/boards/{board}/object-conversion editor
POST /api/boards/{board}/object-conversion/{note} editor
GET /api/boards/{board}/sticky-reactions/{note}?revision=0 viewer
PUT /api/boards/{board}/sticky-reactions/{note} commenter
PATCH /api/boards/{board}/sticky-reactions/{note} commenter
GET /api/boards/{board}/read-grants owner
POST /api/boards/{board}/read-grants owner
DELETE /api/boards/{board}/read-grants/{missing} owner
GET /api/boards/{board}/note-grants owner
POST /api/boards/{board}/note-grants owner
DELETE /api/boards/{board}/note-grants/{missing} owner
GET /api/boards/{board}/native-archive viewer
GET /api/boards/{board}/object-lock/{note} editor
PUT /api/boards/{board}/object-lock/{note} facilitator
POST /api/boards/{board}/object-lock editor
GET /api/boards/{board}/object-lock?v3-release=1 facilitator
GET /api/boards/{board}/object-lock/{note}?v3=1 facilitator
PUT /api/boards/{board}/object-lock/{note}?v3=1 facilitator
POST /api/boards/{board}/object-lock?facilitator=1 facilitator
PUT /api/boards/{board}/object-lock?facilitator=3 facilitator
GET /api/boards/{board}/object-lock?all=1 editor
POST /api/boards/{board}/object-lock?all=1 editor
GET /api/boards/{board}/table-shared-view/{table}?generation=0 viewer
PUT /api/boards/{board}/table-shared-view/{table}?generation=0 owner
GET /api/boards/{board}/table-fields/{table} viewer
GET /api/boards/{board}/space-move owner
POST /api/boards/{board}/space-move owner
POST /api/boards/{board}/space-move/preview owner
GET /api/boards/{board}/synced-copies viewer
POST /api/boards/{board}/synced-copies editor
GET /api/boards/{board}/synced-copies/{missing} viewer
GET /api/boards/{board}/synced-copies/{missing}?view=table viewer
GET /api/boards/{board}/synced-copies/{missing}?view=cell-link&account={account}&witness={witness}&row=1&column=0&start=0&end=1 viewer
PATCH /api/boards/{board}/synced-copies/{missing}?view=table editor
PUT /api/boards/{board}/synced-copies/{missing}?view=table-presentation owner
GET /api/boards/{board}/data-discovery steward
POST /api/boards/{board}/data-discovery steward
POST /api/boards/{board}/ai/summary editor
POST /api/boards/{board}/ai/themes editor
POST /api/boards/{board}/ai/tone editor
POST /api/boards/{board}/ai/title editor
POST /api/boards/{board}/ai/correct editor
POST /api/boards/{board}/ai/rewrite editor
POST /api/boards/{board}/ai/shorten editor
POST /api/boards/{board}/ai/translate editor
POST /api/boards/{board}/ai/ideas editor
POST /api/boards/{board}/ai/mindmap editor
POST /api/boards/{board}/ai/diagram editor
POST /api/boards/{board}/ai/grid editor
POST /api/boards/{board}/ai/branch editor
POST /api/boards/{board}/ai/report editor
POST /api/boards/{board}/ai/question editor`;

export const spaceRoutes = `
GET /api/organizations/{org}/overview administrator
GET /api/organizations/{org}/members administrator
GET /api/organizations/{org}/members?details=1 administrator
GET /api/organizations/{org}/members/{member}?heir={administrator} administrator
GET /api/organizations/{org}/spaces member
POST /api/organizations/{org}/spaces member
GET /api/organizations/{org}/invites administrator
POST /api/organizations/{org}/invites administrator
DELETE /api/organizations/{org}/invites/{missing} administrator
GET /api/organizations/{org}/audit administrator
GET /api/organizations/{org}/audit/export administrator
GET /api/organizations/{org}/audit/changes administrator
GET /api/organizations/{org}/directory-groups administrator
GET /api/organizations/{org}/classification administrator
PUT /api/organizations/{org}/classification administrator
GET /api/organizations/{org}/classification/impact?version=0 administrator
POST /api/organizations/{org}/classification/publish administrator
DELETE /api/organizations/{org}/classification/draft administrator
GET /api/organizations/{org}/classification/automation administrator
PUT /api/organizations/{org}/classification/automation administrator
POST /api/organizations/{org}/classification/automation administrator
DELETE /api/organizations/{org}/classification/automation administrator
GET /api/organizations/{org}/classification/automation-impact?version=0 administrator
GET /api/organizations/{org}/data-discovery administrator
PUT /api/organizations/{org}/data-discovery administrator
GET /api/organizations/{org}/data-discovery/report administrator
GET /api/organizations/{org}/data-discovery/schedule administrator
PUT /api/organizations/{org}/data-discovery/schedule administrator
GET /api/organizations/{org}/sso/preflight administrator
GET /api/organizations/{org}/retention administrator
PUT /api/organizations/{org}/retention/{board} administrator
GET /api/organizations/{org}/activity-audience-policy administrator
PUT /api/organizations/{org}/activity-audience-policy holder
GET /api/organizations/{org}/visitor-options administrator
PUT /api/organizations/{org}/visitor-options holder
GET /api/organizations/{org}/visitor-link-policy administrator
PUT /api/organizations/{org}/visitor-link-policy holder
GET /api/organizations/{org}/ai-policy administrator
PUT /api/organizations/{org}/ai-policy holder
GET /api/organizations/{org}/file-policy administrator
PUT /api/organizations/{org}/file-policy administrator
GET /api/organizations/{org}/member-rules administrator
PUT /api/organizations/{org}/member-rules administrator
POST /api/organizations/{org}/identity-links/{member} administrator
GET /api/organizations/{org}/color-palette administrator
PUT /api/organizations/{org}/color-palette administrator
PUT /api/organizations/{org}/name administrator
GET /api/organizations/{org}/membership member
PUT /api/organizations/{org}/administrators/{member} administrator
GET /api/organizations/{org}/ownership member
PUT /api/organizations/{org}/ownership holder
DELETE /api/organizations/{org}/ownership member
POST /api/organizations/{org}/ownership/accept member
GET /api/organizations/{org}/suspensions administrator
GET /api/organizations/{org}/suspensions/{member} administrator
POST /api/organizations/{org}/reactivation member
DELETE /api/organizations/{org}/reactivation/{member} administrator
POST /api/organizations/{org}/mural-import/plan holder
POST /api/organizations/{org}/mural-import/boards holder
POST /api/organizations/{org}/mural-import/undo holder
GET /api/organizations/{org}/openings administrator
PUT /api/organizations/{org}/openings administrator
POST /api/organizations/{org}/openings/{missing} administrator
PATCH /api/spaces/{room} administrator
GET /api/spaces/{room}/removal administrator
GET /api/spaces/{room}/membership member
PUT /api/spaces/{room}/favorite member
DELETE /api/spaces/{room}/favorite account
GET /api/spaces/{room}/members administrator
PUT /api/spaces/{room}/members/{member} administrator
GET /api/spaces/{room}/group-grants administrator
PUT /api/spaces/{room}/group-grants/{group} administrator
GET /api/spaces/{room}/classification-default administrator
PUT /api/spaces/{room}/classification-default administrator
DELETE /api/spaces/{room}/membership member
DELETE /api/spaces/{room}/members/{member} administrator
DELETE /api/organizations/{org}/membership member
POST /api/organizations/{org}/suspensions administrator
DELETE /api/organizations/{org}/members/{member} administrator
DELETE /api/spaces/{room} administrator`;

export const accountRoutes = `
GET /api/account/color-palette
PUT /api/account/color-palette
GET /api/content-library
GET /api/content-library/{missing}
PUT /api/content-library/{missing}
PATCH /api/content-library/{missing}
DELETE /api/content-library/{missing}
GET /api/templates
POST /api/templates
GET /api/templates/{missing}
PATCH /api/templates/{missing}
DELETE /api/templates/{missing}
PUT /api/templates/{missing}/favorite
DELETE /api/templates/{missing}/favorite
POST /api/templates/{missing}/boards
GET /api/auth/sessions
DELETE /api/auth/sessions
DELETE /api/auth/sessions/{missing}
GET /api/auth/profile
PATCH /api/auth/profile
PUT /api/auth/password
POST /api/auth/draft-key
POST /api/search
GET /api/organizations
POST /api/organizations
GET /api/people/{missing}
GET /api/organization-openings
POST /api/organization-openings/{missing}
POST /api/invites/preview
POST /api/invites/redeem
POST /api/organization-invites/preview
POST /api/organization-invites/redeem
GET /api/notifications
GET /api/notifications/preferences
PUT /api/notifications/preferences
PUT /api/notifications/preferences#choix
PATCH /api/notifications/{missing}
GET /api/boards
POST /api/boards
POST /api/boards/import
POST /api/boards/import-batch
DELETE /api/boards/import-batch
POST /api/boards/native-archive-batch
GET /api/boards/archived
GET /api/boards/archived/{missing}`;

export const applicationRoutes = `
GET /api/application/settings
PUT /api/application/settings
GET /api/application/spaces
POST /api/application/spaces
GET /api/application/spaces/{org}
PUT /api/application/spaces/{org}/owner
GET /api/application/accounts
GET /api/application/accounts/{member}
PUT /api/application/accounts/{member}/suspension
DELETE /api/application/accounts/{member}/sessions
GET /api/application/ai
POST /api/application/ai
GET /api/application/audit`;

const fresh = () => randomUUID();
const zeros = '0'.repeat(64);
const clusters = (mode = {}) => ({ scope, ids }) => ({ draftScope: scope, requestId: fresh(), noteIds: [ids.note, ids.second], ...mode });
const undo = extra => ({ scope }) => ({ action: 'undo', requestId: fresh(), draftScope: scope, ...extra });
const sorts = { color: { titles: null }, tag: {}, author: { publishNames: true }, keyword: {}, theme: ({ ids }) => ({ groups: [{ title: 'Idées', noteIds: [ids.note, ids.second] }] }) };
const backwards = ({ scope }) => ({ draftScope: scope, requestId: fresh(), previousRequestId: fresh(), direction: 'undo' });
/** Chaque demande à l’IA : sans contenu, sur tout le tableau, ou sur des objets choisis. */
const asks = { ...Object.fromEntries(['ideas', 'mindmap', 'diagram', 'grid', 'question'].map(name => [name, { prompt: 'Une demande' }])), report: {},
  ...Object.fromEntries(['themes', 'tone', 'title', 'correct', 'rewrite', 'shorten', 'translate', 'branch'].map(name => [name, { chosen: true }])) };
/** Corps bien formés : sans eux, une route qui lit la demande avant le droit répondrait 400 à tout le monde et ne prouverait rien. */
export const bodies = {
  'PATCH /api/boards/{board}': { name: 'Nouveau nom' },
  'PATCH /api/boards/{board}/share': ({ ids }) => ({ userId: ids.editor, role: 'viewer', expectedRole: 'editor' }),
  'DELETE /api/boards/{board}/share?email={address}': undefined,
  'POST /api/boards/{board}/share/members': ({ ids }) => ({ userId: ids.member, role: 'viewer' }),
  'POST /api/boards/{board}/share/candidates': { query: 'me' },
  'PUT /api/boards/{board}/group-grants/{group}': { role: 'viewer', expectedRole: null },
  'PUT /api/boards/{board}/general-access': { audience: 'members', role: 'viewer' },
  'POST /api/boards/{board}/invite': { role: 'viewer', durationHours: 24 },
  'DELETE /api/boards/{board}/invite': { id: '0'.repeat(32) },
  'POST /api/boards/{board}/visitor-link': { durationHours: 1, role: 'read' },
  'PATCH /api/boards/{board}/visitor-link/{link}': { durationHours: 2 },
  'POST /api/boards/{board}/access-requests': { role: 'editor' },
  'PATCH /api/boards/{board}/access-requests/{request}': { action: 'dismiss' },
  'POST /api/boards/{board}/comments': { text: 'Un avis' },
  'PATCH /api/boards/{board}/comments/{comment}': { resolved: true },
  'PATCH /api/boards/{board}/comment-follows': { followAll: true },
  'PUT /api/boards/{board}/note-last-editors': ({ scope, ids }) => ({ ids: [ids.note], show: true, observedRevision: 0, draftScope: scope }),
  'POST /api/boards/{board}/history/1': ({ scope }) => ({ operationId: fresh(), draftScope: scope }),
  'POST /api/boards/{board}/connector-steps': undo({ previousRequestId: fresh() }),
  'POST /api/boards/{board}/connector-attachments': undo({ previousRequestId: fresh() }),
  'POST /api/boards/{board}/note-clusters/preview': ({ scope, ids }) => ({ draftScope: scope, requestId: fresh(), noteIds: [ids.note, ids.second], title: 'Idées' }),
  'POST /api/boards/{board}/note-clusters': clusters({ title: 'Idées', previewToken: `${Date.now()}.${'A'.repeat(43)}` }),
  ...Object.fromEntries(Object.entries(sorts).flatMap(([name, extra]) => [
    [`POST /api/boards/{board}/note-${name}-clusters`, context => clusters({ ...typeof extra === 'function' ? extra(context) : extra, previewToken: `${Date.now()}.${'A'.repeat(43)}` })(context)],
    [`POST /api/boards/{board}/note-${name}-clusters/history`, backwards]])),
  ...Object.fromEntries(Object.entries(asks).map(([name, { chosen, ...extra }]) => [`POST /api/boards/{board}/ai/${name}`,
    ({ scope, ids }) => ({ draftScope: scope, objectIds: chosen ? [ids.note] : [], ...extra })])),
  'PUT /api/notifications/preferences': { cardAssignments: true },
  'PUT /api/notifications/preferences#choix': { kind: 'mention', enabled: true },
  'PATCH /api/boards/{board}/versions/{version}#objets': ({ scope, ids }) => ({ operationId: fresh(), draftScope: scope, objectId: ids.note, expectedText: 'note à lire' }),
  'POST /api/boards/{board}/local-data-key#table-views': { purpose: 'table-views' },
  'POST /api/boards/{board}/note-clusters/history': ({ scope }) => ({ draftScope: scope, requestId: fresh(), previousRequestId: fresh(), direction: 'undo' }),
  'POST /api/boards/{board}/note-color-clusters/preview': clusters({ titles: null }),
  'POST /api/boards/{board}/note-tag-clusters/preview': clusters(),
  'POST /api/boards/{board}/note-author-clusters/preview': clusters({ publishNames: true }),
  'POST /api/boards/{board}/note-keyword-clusters/preview': clusters(),
  'POST /api/boards/{board}/note-theme-clusters/preview': ({ scope, ids }) => clusters({ groups: [{ title: 'Idées', noteIds: [ids.note, ids.second] }] })({ scope, ids }),
  'POST /api/boards/{board}/versions': { name: 'Avant l’atelier' },
  'PATCH /api/boards/{board}/versions/{version}': { name: 'Après', expectedName: 'Avant' },
  'POST /api/boards/{board}/versions/{version}': { name: 'Copie' },
  'POST /api/boards/{board}/replays': ({ ids }) => ({ versionId: ids.version }),
  'POST /api/boards/{board}/duplicate': { name: 'Copie' },
  'PUT /api/boards/{board}/facilitators/{editor}': { facilitator: true },
  'POST /api/boards/{board}/ownership': ({ ids }) => ({ userId: ids.editor }),
  'PUT /api/boards/{board}/start-view': { x: 0, y: 0, zoom: 1 },
  'PATCH /api/boards/{board}/appearance': ({ scope }) => ({ background: 'night', draftScope: scope }),
  'PATCH /api/boards/{board}/appearance/canvas-bounds': ({ scope }) => ({ bounds: null, expectedVersion: 0, draftScope: scope }),
  'PATCH /api/boards/{board}/appearance/settings': ({ scope }) => ({ linkContent: false, expectedVersion: 0, draftScope: scope }),
  'PUT /api/boards/{board}/classification': ({ scope }) => ({ expectedVersion: 0, catalogVersion: 0, labelId: null, draftScope: scope }),
  'POST /api/boards/{board}/live-embed': () => ({ requestId: fresh(), parentOrigin: 'https://intranet.example.test', lifetime: '1h' }),
  'DELETE /api/boards/{board}/live-embed': () => ({ id: fresh() }),
  'DELETE /api/boards/{board}/version-embed': () => ({ id: fresh() }),
  'PUT /api/boards/{board}/timeline-milestones': ({ scope }) => ({ expectedVersion: 0, draftScope: scope, milestones: [] }),
  'PUT /api/boards/{board}/frame-stages/{frame}': ({ scope }) => ({ draftScope: scope, frameRevision: 1, expectedVersion: null, notes: [] }),
  'POST /api/boards/{board}/frame-stages/{frame}': ({ scope }) => ({ draftScope: scope, frameRevision: 1, expectedVersion: fresh(), operationId: fresh() }),
  'PUT /api/boards/{board}/cover': ({ scope }) => ({ image: null, expectedTag: null, draftScope: scope }),
  'PATCH /api/boards/{board}/presentation-outline': ({ scope, ids }) => ({ action: 'remove', objectId: ids.frame, observedRevision: 0, expectedVersion: zeros, draftScope: scope }),
  'PATCH /api/boards/{board}/presentation-outline/instructions': ({ scope, ids }) => ({ objectId: ids.frame, generation: 0, text: 'Consigne', expectedVersion: null, expectedOutlineVersion: zeros,
    observedRevision: 0, draftScope: scope }),
  'PATCH /api/boards/{board}/presentation-outline/covers': ({ scope, ids }) => ({ action: 'hide', objectId: ids.frame, generation: 0, draftScope: scope }),
  'PATCH /api/boards/{board}/presentation-sequence': ({ scope, ids }) => ({ expectedVersion: zeros, draftScope: scope, frames: [{ id: ids.frame, omitted: false }] }),
  'PUT /api/boards/{board}/presenter-notes/{frame}': { text: 'À dire', expectedVersion: null, frameRevision: 0 },
  'POST /api/boards/{board}/room-chat': () => ({ id: fresh(), text: 'Bonjour' }),
  'POST /api/boards/{board}/local-data-key': ({ scope }) => ({ purpose: 'outbox', draftScope: scope }),
  'POST /api/boards/{board}/scene-placements': ({ scope }) => ({ action: 'place', id: fresh(), draftScope: scope, scene: { objects: [{ id: fresh(), type: 'text', x: 0, y: 0, w: 100, h: 40, text: 'Posé' }] } }),
  'POST /api/boards/{board}/workshop': { action: 'timer-start', durationSeconds: 60 },
  'POST /api/boards/{board}/workshop/duplicate-shape': ({ scope, ids }) => ({ requestId: fresh(), draftScope: scope, sourceId: ids.note, observedRevision: 0, objectId: fresh() }),
  'POST /api/boards/{board}/workshop/duplicate-shapes': ({ scope, ids }) => ({ draftScope: scope, observedRevision: 0, preparePaste: [ids.note] }),
  'POST /api/boards/{board}/presentation-quiz?presentation={missing}&frame={frame}&step=0': ({ ids }) => ({ action: 'create', id: fresh(), frames: [ids.frame, fresh()], finalFrame: fresh() }),
  'POST /api/boards/{board}/presentation-quiz/audience?presentation={missing}&frame={frame}&step=0': () => ({ action: 'publish', id: fresh() }),
  'POST /api/boards/{board}/voting': () => ({ action: 'start', id: fresh(), name: 'Vote', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null }),
  'POST /api/boards/{board}/activities': () => ({ action: 'start', id: fresh(), kind: 'scale', prompt: 'Une question', settings: { minLabel: 'non', maxLabel: 'oui', steps: 5 } }),
  'POST /api/boards/{board}/activities/audience': () => ({ activityId: fresh(), lifetimeMinutes: 10 }),
  'PUT /api/boards/{board}/activities/audience': () => ({ id: fresh(), expectedActivityId: fresh(), activityId: fresh() }),
  'DELETE /api/boards/{board}/activities/audience': () => ({ id: fresh() }),
  'POST /api/boards/{board}/activities/{missing}': ({ scope }) => ({ format: 'notes', requestId: fresh(), draftScope: scope, x: 0, y: 0 }),
  'PUT /api/boards/{board}/attachment-transcripts/{file}': { expectedVersion: null, cues: [{ startMs: 0, endMs: 1000, text: 'Bonjour' }] },
  'POST /api/boards/{board}/private-workshop': { action: 'start', anonymous: true, allowOthersToClose: false },
  'PUT /api/boards/{board}/sticky-reactions/{note}': { kind: 'approve', present: true, createdRevision: 0 },
  'PATCH /api/boards/{board}/sticky-reactions/{note}': { kind: 'approve', observedRevision: 0 },
  'POST /api/boards/{board}/read-grants': { label: 'Lecture', lifetime: '1h' },
  'POST /api/boards/{board}/note-grants': { label: 'Notes', lifetime: '1h' },
  'PUT /api/boards/{board}/object-lock/{note}': ({ scope }) => ({ operationId: fresh(), draftScope: scope, expectedGeneration: 0, expectedToken: null, mode: 'facilitator' }),
  'PUT /api/boards/{board}/object-lock/{note}?v3=1': ({ scope }) => ({ operationId: fresh(), draftScope: scope, expectedGeneration: 0, expectedToken: null, mode: 'facilitator' }),
  'POST /api/boards/{board}/object-lock': ({ scope, ids }) => ({ requestId: fresh(), draftScope: scope, observedRevision: 0,
    items: [ids.note, ids.second].map(objectId => ({ objectId, locked: true, expectedLocked: false })) }),
  'POST /api/boards/{board}/object-lock?facilitator=1': ({ scope, ids }) => ({ draftScope: scope, observedRevision: 0, objectIds: [ids.note, ids.second] }),
  'PUT /api/boards/{board}/object-lock?facilitator=3': ({ scope, ids }) => ({ draftScope: scope, observedRevision: 0, objectIds: [ids.note, ids.second], requestId: fresh(), version: zeros, mode: 'facilitator' }),
  'POST /api/boards/{board}/object-lock?all=1': ({ scope }) => ({ action: 'apply', requestId: fresh(), draftScope: scope, expectedVersion: zeros }),
  'PUT /api/boards/{board}/table-shared-view/{table}?generation=0': ({ scope }) => ({ expectedTag: null, draftScope: scope, view: null }),
  'POST /api/boards/{board}/space-move': ({ scope, ids }) => ({ destinationSpaceId: ids.place, draftScope: scope, previewToken: `${Date.now()}.${'A'.repeat(43)}` }),
  'POST /api/boards/{board}/space-move/preview': ({ scope, ids }) => ({ destinationSpaceId: ids.place, draftScope: scope }),
  'POST /api/boards/{board}/synced-copies': ({ scope, ids }) => ({ id: fresh(), sourceBoardId: ids.board, sourceObjectId: ids.note, draftScope: scope, x: 0, y: 0 }),
  'POST /api/boards/{board}/data-discovery': ({ scope }) => ({ draftScope: scope }),
  'POST /api/boards/{board}/ai/summary': ({ scope, ids }) => ({ draftScope: scope, objectIds: [ids.note] }),
  'POST /api/organizations/{org}/spaces': { name: 'Autre salon' },
  'POST /api/organizations/{org}/invites': { role: 'member', durationHours: 24 },
  'PUT /api/organizations/{org}/administrators/{member}': { role: 'administrator', expectedRole: 'member' },
  'PUT /api/organizations/{org}/ownership': ({ ids }) => ({ userId: ids.administrator }),
  'PUT /api/organizations/{org}/openings': { listed: false, openEntry: false, expectedRevision: 0 },
  'DELETE /api/spaces/{room}': { destinationSpaceId: null, token: zeros },
  'PATCH /api/spaces/{room}': { name: 'Salon renommé' },
  'PUT /api/spaces/{room}/members/{member}': { role: 'viewer', expectedRole: null },
  'DELETE /api/spaces/{room}/members/{member}': { expectedRole: 'viewer' },
  'PUT /api/spaces/{room}/group-grants/{group}': { role: 'viewer', expectedRole: null },
  'POST /api/boards/{board}/area-layouts': ({ scope, ids }) => {
    const at = noteIds => ({ x: 400, y: 0, w: 300, h: 200, parentId: null, noteIds, notes: [] });
    return { id: fresh(), draftScope: scope, observedRevision: 0, areaId: ids.frame, expected: at(null), next: at([]) };
  },
  'POST /api/boards/{board}/grid-areas': ({ scope, ids }) => ({ id: fresh(), draftScope: scope, observedRevision: 0, notes: [],
    areas: [{ id: ids.frame, expected: { x: 400, y: 0, w: 300, h: 200, text: 'Zone', noteIds: [] }, next: { x: 400, y: 0, w: 300, text: 'Titre', noteIds: [] } }] }),
  'PUT /api/boards/{board}/image-crops/{image}': () => ({ requestId: fresh(), action: 'undo', previousId: fresh() }),
  'PATCH /api/boards/{board}/workshop/tools': ({ scope }) => ({ expectedVersion: 0, draftScope: scope, active: true, images: true, drawing: true }),
  'POST /api/boards/{board}/document-suggestions/{document}': ({ scope }) => ({ action: 'propose', id: fresh(), draftScope: scope, generation: 1, target: { kind: 'title' }, expectedText: 'Titre', text: 'Autre titre' }),
  'POST /api/boards/{board}/object-conversion/{note}': ({ scope, object }) => ({ requestId: fresh(), draftScope: scope, observedRevision: 0, currentObject: object, currentFormat: null, target: 'text' }),
  'POST /api/boards/{board}/object-conversion': ({ scope, object }) => ({ items: [{ requestId: fresh(), draftScope: scope, observedRevision: 0, currentObject: object, currentFormat: null, target: 'text', look: null }] }),
  'PATCH /api/boards/{board}/synced-copies/{missing}?view=table': ({ scope }) => ({ id: fresh(), draftScope: scope, expectedText: null, expectedTableFields: { generation: 1, fields: null }, text: '' }),
  'PUT /api/boards/{board}/synced-copies/{missing}?view=table-presentation': ({ scope }) => ({ draftScope: scope, copyGeneration: 1, sourceGeneration: 1, expectedTag: null, presentation: null }),
  'PUT /api/organizations/{org}/classification': { expectedVersion: 0, catalog: { labels: [] } },
  'POST /api/organizations/{org}/classification/publish': { expectedVersion: 0 },
  'DELETE /api/organizations/{org}/classification/draft': { expectedVersion: 0 },
  'PUT /api/organizations/{org}/retention/{board}': { held: true, expectedVersion: 0 },
  'PUT /api/organizations/{org}/activity-audience-policy': { enabled: true, expectedVersion: 0 },
  'PUT /api/organizations/{org}/visitor-options': { visitorsUnderSso: false, maxHours: 24, expectedRevision: 0 },
  'PUT /api/organizations/{org}/visitor-link-policy': { mode: 'closed', expectedVersion: 1, allowedLabelIds: [] },
  'PUT /api/organizations/{org}/ai-policy': { enabled: false, blockedLabels: [], expectedRevision: 0 },
  'PUT /api/organizations/{org}/file-policy': { mode: 'all', kinds: [], expectedRevision: 0 },
  'PUT /api/organizations/{org}/member-rules': { editorsInvite: true, membersCreateRooms: true, expectedRevision: 0 },
  'PUT /api/organizations/{org}/color-palette': { colors: ['#112233'], revision: 0 },
  'PUT /api/organizations/{org}/name': { name: 'Espace renommé' },
  'POST /api/organizations/{org}/suspensions': ({ ids }) => ({ userIds: [ids.member] }),
  'POST /api/organizations/{org}/openings/{missing}': { action: 'decline' },
};

/** Routes sans compte, chacune avec sa propre preuve : essais visitor-*, activity-audience-*, version-embeds, board-read-grants, board-note-grants, scim-* et oidc-*, et la seconde moitié de access-matrix. */
export const openRoutes = `
/api/icons
/api/emojis
/api/health
/api/ready
/api/auth/me
/api/auth/register
/api/auth/login
/api/auth/logout
/api/auth/oidc/config
/api/auth/oidc/start
/api/auth/oidc/link
/api/auth/oidc/unlink
/api/auth/oidc/complete-login
/api/auth/oidc/associate
/api/auth/oidc/cancel
/api/auth/oidc/verify
/api/auth/oidc/complete-verification
/api/visitors/redeem
/api/visitors/board
/api/visitors/notes
/api/visitors/voting
/api/visitors/presentation
/api/visitors/comments
/api/visitors/session
/api/visitors/live
/api/audience/quiz-ranking
/api/audience/join
/api/audience/round
/api/audience/session
/api/embeds
/api/embeds/live`;

const step = (...names) => ({ scope, ids }) => ({ draftScope: scope, ...Object.fromEntries(names.map(name => [name, /^(?:step|generation|x|y)$/u.test(name) ? 0 : ids.missing])) });
const presented = { frame: ['frameId'], 'frame-under-veil': ['objectId', 'generation'], mode: ['mode'], veil: ['veiled'], comments: ['open'], handoff: ['targetUserId'],
  'outline-focus': ['objectId', 'generation'], 'outline-paragraph-focus': ['objectId', 'generation'], 'outline-frame-focus': ['objectId', 'generation'] };
/** Messages d’une page ouverte, avec le moindre rôle servi. `body` : le reste du message, pour que le refus vienne bien du droit. */
export const liveMessages = {
  ...Object.fromEntries(['presence', 'view', 'follow', 'follow-release', 'sticky-reactions-watch', 'sticky-reaction-counts-watch', 'visitor-comments-watch', 'visitor-comments-unwatch',
    'call-join', 'call-leave', 'call-signal', 'call-screen', 'call-group-screen', 'laser-clear'].map(type => [type, { least: 'viewer' }])),
  reaction: { least: 'commenter', body: { kind: '👍' } },
  'shared-presentation-comment-view': { least: 'commenter', body: ({ ids }) => ({ open: true, id: ids.missing, step: 0, frameId: ids.missing }) },
  'shared-presentation-comment-post': { least: 'commenter', body: ({ ids, text }) => ({ requestId: fresh(), text, id: ids.missing, step: 0, frameId: ids.missing }) },
  // Refusés sans un mot : la frappe et les gestes partent plusieurs fois par seconde.
  typing: { least: 'editor', silent: true, body: ({ ids, text }) => ({ epoch: ids.missing, objectId: ids.missing, text }) },
  'object-motion': { least: 'editor', silent: true, body: ({ ids }) => ({ ids: [ids.missing], dx: 1, dy: 1 }) },
  'cursor-chat': { least: 'editor', body: ({ ids, text }) => ({ epoch: ids.missing, text }) },
  'focus-request': { least: 'editor' },
  'focus-request gather': { least: 'facilitator', body: { mode: 'gather' } },
  'call-start': { least: 'editor' },
  // Modifier un objet tenu par l’animation.
  'op-batch-held-edit': { least: 'facilitator', body: ({ scope, ids }) => ({ draftScope: scope, id: fresh(), operations: [{ id: fresh(), kind: 'delete', objectId: ids.missing }] }) },
  'follow-hold': { least: 'facilitator', body: { active: true } },
  'cursor-policy': { least: 'facilitator', body: { animatorsOnly: true } },
  'reaction-policy': { least: 'facilitator', body: { animatorsOnly: true } },
  laser: { least: 'facilitator', body: { points: [{ x: 1, y: 1 }] } },
  'breakout-start': { least: 'facilitator', body: step('rooms', 'assignments') },
  'breakout-join': { least: 'editor', body: step('id', 'frameId') },
  'breakout-leave': { least: 'editor', body: step('id') },
  'breakout-assign': { least: 'facilitator', body: step('id', 'userId', 'frameId') },
  'breakout-stop': { least: 'facilitator', body: step('id') },
  'shared-presentation-start': { least: 'editor', body: step() },
  'shared-presentation-stop': { least: 'editor', body: step('id') },
  'shared-presentation-cancel': { least: 'editor', body: step('id') },
  'shared-presentation-accept': { least: 'editor', body: step('id', 'offerId') },
  'shared-presentation-decline': { least: 'editor', body: step('id', 'offerId') },
  ...Object.fromEntries(Object.entries(presented).map(([name, fields]) => [`shared-presentation-${name}`, { least: 'editor', body: step('id', 'step', ...fields) }])),
  ...Object.fromEntries(['table-independent-copy', 'table-independent-copy-group'].map(type => [type, { least: 'editor', body: () => ({ command: { id: fresh() } }) }])),
  // Toute écriture sur le tableau : le droit se lit avant la forme du lot.
  ...Object.fromEntries(['op', 'op-list', 'op-batch', 'op-diagram-move', 'op-document-merge', 'op-rich-text', 'op-rich-cell', 'op-text-background', 'op-batch-create', 'op-batch-delete',
    'op-batch-create-rich-text', 'op-batch-delete-rich-text', 'op-batch-remove-with-text-formats', 'op-batch-restore-removed-with-text-formats', 'op-batch-cut-with-sketches',
    'op-batch-restore-cut-with-sketches', 'op-batch-cut-grid-areas', 'op-batch-create-grid-areas', 'op-batch-delete-grid-areas', 'op-batch-sticky-style', 'op-batch-connection-style',
    'op-batch-area', 'op-batch-group', 'op-batch-connected-shape', 'op-batch-image-size', 'op-batch-layer-step', 'op-batch-mind-map-rich-font', 'op-batch-sticky-rich-font',
    'op-batch-object-rich-font', 'op-batch-duplicate-notes', 'op-batch-paste-change', 'op-batch-sticky-clear', 'op-batch-stroke-cut', 'op-batch-colors', 'op-batch-frame-drop']
    .map(type => [type, { least: 'editor', body: ({ scope, text }) => {
      const operation = { id: fresh(), kind: 'create', object: { id: fresh(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text } };
      return { draftScope: scope, ...(type.startsWith('op-batch') ? { id: fresh(), operations: [operation] } : type === 'op-list' ? { ops: [operation] } : { op: operation }) };
    } }])),
};
