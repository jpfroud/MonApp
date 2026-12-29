/** Ce qu’un poste sait faire (board-desks.mjs), le même travail dans un autre fil ou sur place, et le passage des erreurs d’un fil à l’autre. */
import { askedBy } from './asker.mjs';
import { boardImportInput } from './board-import-input.mjs';
import { readFor } from './board-reads.mjs';
import { withPageLanguage } from './board-words.mjs';
import { databaseLinkLost, databaseTaken, isLeaseLost } from './database.mjs';
import { readOpenings, readSessions } from './live-opening.mjs';
import { muralBoardInput } from './mural/bulk-import-input.mjs';
import { Phrase } from './phrase.mjs';
import { invalid, requireRecord, RequestError } from './validation.mjs';

/** Écritures d’un seul tableau qu’un poste accepte par leur nom. Chacune relit la session et les droits dans sa transaction, et ne demande rien à une salle. */
const commands = new Set(['applyMemberOperation', 'applyOperation', 'applyDiagramMove', 'applyDocumentMerge', 'applyRichText', 'applyRichCell', 'applyTextBackground',
  'applyColorBatch', 'applyRichCopyBatch', 'applyFrameDropBatch', 'applyAreaBatch', 'applyGroupBatch', 'applyPasteChange', 'applyStrokeCut', 'applyHeldEdit', 'applyStickyClearBatch',
  'applyMindMapRichFontBatch', 'applyStickyRichFontBatch', 'applyObjectRichFontBatch', 'applyStickyStyleBatch', 'applyLayerStepBatch', 'applyImageSizeBatch',
  'applyStickyFormattingBatch', 'applyMindMapStyleBatch', 'applyConnectionStyleBatch', 'applyConnectedShapeBatch', 'applyOperationBatch',
  'changeIndependentTableCopy', 'changeIndependentTableCopyGroup']);
/**
 * Demandes HTTP d’un membre (board-requests.mjs). Une session peut se fermer sur un autre pod : PostgreSQL la relit sous les verrous de
 * l’écriture (`askedBy`), comme les droits. La lire avant donne seulement un refus plus tôt.
 */
const requests = {
  createComment: (store, boardId, userId, ...rest) => store.createComment(boardId, userId, ...rest),
  moveComment: (store, boardId, userId, ...rest) => store.moveComment(boardId, userId, ...rest),
  updateComment: (store, boardId, userId, ...rest) => store.updateComment(boardId, userId, ...rest),
  resolveComment: (store, boardId, userId, ...rest) => store.resolveComment(boardId, userId, ...rest),
  timer: (store, boardId, userId, ...rest) => store.workshop.change(boardId, userId, ...rest),
  toggleReaction: (store, boardId, userId, ...rest) => store.stickyReactions.toggle(boardId, userId, ...rest),
  writeReaction: (store, boardId, userId, ...rest) => store.stickyReactions.write(boardId, userId, ...rest),
  facilitatorLock: (store, boardId, userId, ...rest) => store.facilitatorLock(boardId, userId, ...rest),
  facilitatorLockBatch: (store, boardId, userId, ...rest) => store.facilitatorLockBatch(boardId, userId, ...rest),
  unlockAll: (store, boardId, userId, ...rest) => store.applyStickyUnlockAll(boardId, userId, ...rest),
  stickyLocks: (store, boardId, userId, ...rest) => store.changeStickyLocks(boardId, userId, ...rest),
  imageCrop: (store, boardId, userId, ...rest) => store.changeImageCropAction(boardId, userId, ...rest),
  convertObject: (store, boardId, userId, ...rest) => store.convertBoardObject(boardId, userId, ...rest),
  convertObjects: (store, boardId, userId, ...rest) => store.convertBoardObjects(boardId, userId, ...rest),
  connectorAttachment: (store, boardId, userId, ...rest) => store.connectorAttachment(boardId, userId, ...rest),
  cluster: (store, boardId, userId, mode, action, ...rest) => noteClusters(store, mode)[action](boardId, userId, ...rest),
  outline: (store, boardId, userId, ...rest) => store.presentationOutline.set(boardId, userId, ...rest),
  outlineCover: (store, boardId, userId, ...rest) => store.presentationOutline.setCover(boardId, userId, ...rest),
  outlineInstruction: (store, boardId, userId, ...rest) => store.presentationOutline.setInstruction(boardId, userId, ...rest),
  presentationSequence: (store, boardId, userId, ...rest) => store.presentationSequences.set(boardId, userId, ...rest),
  timelineMilestones: (store, boardId, userId, ...rest) => store.timelineMilestones.update(boardId, userId, ...rest),
  presenterNote: (store, boardId, userId, ...rest) => store.presenterNotes.set(boardId, userId, ...rest),
  saveFrameStage: (store, boardId, userId, ...rest) => store.frameStages.save(boardId, userId, ...rest),
  restoreArchive: (store, boardId, userId, ...rest) => store.restoreArchivedBoard(boardId, userId, ...rest),
  areaLayout: (store, boardId, userId, ...rest) => store.writeAreaLayout(boardId, userId, ...rest),
  gridAreaPlan: (store, boardId, userId, ...rest) => store.writeGridAreaPlan(boardId, userId, ...rest),
  favorite: (store, boardId, userId, ...rest) => store.setFavorite(boardId, userId, ...rest),
  placeScene: (store, boardId, userId, ...rest) => store.scenePlacements.change(boardId, userId, ...rest),
  /** Jusqu’à une quinzaine de mégaoctets à écrire : le fil principal ne fait que les passer. */
  saveVersion: (store, boardId, userId, ...rest) => store.versions.saveNamedCapture(boardId, userId, ...rest),
  revealPart: (store, boardId, userId, ...rest) => store.privateWorkshop.revealPart(boardId, userId, ...rest),
  finishReveal: (store, boardId, userId, ...rest) => store.privateWorkshop.change(boardId, userId, ...rest),
  revealFrameStage: (store, boardId, userId, ...rest) => store.frameStages.reveal(boardId, userId, ...rest),
};
/** Ce qui est à la personne, pas au tableau : chaque pod l’écrit, sans tenir ce tableau (podBoard, pod-relay.mjs). */
const personal = new Set(['favorite']);
/** Les regroupements de post-it, par façon de regrouper. */
export const noteClusters = (store, mode) => ({
  manual: { preview: store.previewNoteCluster, apply: store.applyNoteCluster, history: store.changeNoteClusterHistory },
  color: { preview: store.previewNoteColorClusters, apply: store.applyNoteColorClusters, history: store.changeNoteColorClusterHistory },
  tags: store.noteTagClusters, authors: store.noteAuthorClusters, keywords: store.noteKeywordClusters, themes: store.noteThemeClusters,
})[mode];
/** Demandes d’un visiteur : sa visite, le lien et ses droits se relisent dans la transaction de l’écriture. */
const visits = {
  note: (store, ...input) => store.visitorLinks.writeNote(...input),
  comment: (store, ...input) => store.visitorLinks.writeComment(...input),
  enter: (store, ...input) => store.visitorLinks.redeem(...input),
  leave: (store, ...input) => store.visitorLinks.leave(...input),
};
/** Le public d’une activité, sans compte : chacune relit son droit dans sa transaction. */
const audiences = {
  join: (store, ...input) => store.activityAudience.join(...input),
  answer: (store, ...input) => store.activityAudience.answer(...input),
  rank: (store, ...input) => store.activityAudience.enrollQuizRanking(...input),
  leave: (store, ...input) => store.activityAudience.leave(...input),
};
/** Un tableau créé déjà rempli (board-creations.mjs). `parts` : par parts courtes, pour que les autres écritures passent entre elles. */
const creations = {
  importBoard(store, userId, parts, bytes, headers, principal) {
    const { requestId, name, objects, options } = boardImportInput(bytes, userId, headers);
    return store.importBoard(userId, name, objects, options, requestId, principal, parts);
  },
  /** Deux cents objets au plus : une seule écriture. */
  createFromTemplate: (store, userId, _parts, ...rest) => store.boardTemplates.createBoard(userId, ...rest),
  prepareArchivedRestore: (store, userId, _parts, boardId, ...rest) => store.prepareArchivedRestore(boardId, userId, ...rest),
  duplicateBoard: (store, userId, parts, boardId, ...rest) => store.duplicateBoard(boardId, userId, ...rest, parts),
  restoreVersion: (store, userId, parts, boardId, ...rest) => store.versions.restore(boardId, userId, ...rest, parts),
  importMural(store, _userId, parts, organizationId, principal, bytes) {
    let input;
    try { input = requireRecord(JSON.parse(Buffer.from(bytes).toString('utf8'))); } catch { throw invalid('Données JSON invalides.'); }
    return store.muralBulkImport.importOne(organizationId, principal, muralBoardInput(input), parts);
  },
};
function requireMember(store, { userId, sessionHash }) {
  if (store.sessionInfo(sessionHash)?.user.id !== userId) throw new RequestError(401, 'unauthorized', 'Connectez-vous pour continuer.');
}
/** Chaque travail est un appel synchrone du stockage. Une écriture ne sort pas de son tableau : ses droits se relisent dans sa transaction. */
export const deskWork = {
  group: (store, boardId, requests) => requests.length ? store.withinBoard(boardId, () => store.commitCanvasOperations(requests)) : [],
  command(store, boardId, name, ...args) {
    if (!commands.has(name)) throw new Error(`Écriture inconnue d’un poste : ${name}`);
    return store.withinBoard(boardId, () => store[name](boardId, ...args));
  },
  /** La même écriture, faite par sa page pendant une manche privée. */
  privateCommand: (store, ...given) => store.writtenInPrivate(() => deskWork.command(store, ...given)),
  /** La même, avec ce que voyait son auteur (seen-writes.mjs). */
  seenCommand: (store, boardId, seen, fromPrivateRound, ...given) => store.withSeen(seen, () => deskWork[fromPrivateRound ? 'privateCommand' : 'command'](store, boardId, ...given)),
  request(store, boardId, name, member, ...args) {
    if (!Object.hasOwn(requests, name)) throw new Error(`Demande inconnue d’un poste : ${name}`);
    requireMember(store, member);
    const work = () => requests[name](store, boardId, member.userId, ...args);
    try { return askedBy(member, () => withPageLanguage(member.language, () => personal.has(name) ? work() : store.withinBoard(boardId, work))); }
    catch (error) {
      // Le bail peut manquer avant même que les droits soient lus : à qui n’en a pas, rien ne dit que ce tableau existe.
      if (isLeaseLost(error) && !store.reaches(boardId, member.userId)) throw new RequestError(404, 'board_not_found', 'Tableau introuvable.');
      throw error;
    }
  },
  create(store, _line, name, member, parts, ...args) {
    if (!Object.hasOwn(creations, name)) throw new Error(`Création inconnue d’un poste : ${name}`);
    requireMember(store, member);
    return askedBy(member, () => withPageLanguage(member.language, () => creations[name](store, member.userId, parts, ...args)));
  },
  /** Sans poste, le tableau de la visite n’est pas toujours connu d’avance : l’écriture le trouve elle-même. */
  visit(store, boardId, name, ...input) {
    if (!Object.hasOwn(visits, name)) throw new Error(`Demande de visiteur inconnue d’un poste : ${name}`);
    const work = () => visits[name](store, ...input);
    return boardId ? store.withinBoard(boardId, work) : work();
  },
  /**
   * Des votes arrivés ensemble, de membres et de visiteurs : un refus ne retient pas les autres. `changed` : un vote a commencé, fini ou
   * disparu. `present` : les personnes dans la salle, si un visiteur vote ; sa réponse compte ceux qui votent encore.
   */
  ballots: (store, boardId, ballots, present) => store.withinBoard(boardId, () => store.commitActivityRequests(ballots.map(({ member, visitor, input, principal }) => () => {
    if (visitor) return { state: store.voting.voteVisitor(...visitor, input, present && (() => present)), changed: false };
    requireMember(store, member);
    let changed = false;
    const state = store.voting.change(boardId, member.userId, input, principal, () => { changed = true; });
    return { state, changed };
  }))),
  /** Des participations arrivées ensemble : un refus ne retient pas les autres. */
  audience: (store, _line, asked) => store.commitActivityRequests(asked.map(([name, input]) => () => {
    if (!Object.hasOwn(audiences, name)) throw new Error(`Participation inconnue d’un poste : ${name}`);
    return audiences[name](store, ...input);
  })),
  /** Un post-it créé, changé ou retiré avec un jeton : le jeton et le tableau se relisent dans la transaction. */
  tokenNote(store, boardId, action, ...input) {
    if (action !== 'create' && action !== 'change') throw new Error(`Demande par jeton inconnue d’un poste : ${action}`);
    const [token, ...rest] = input;
    return store.withinBoard(boardId, () => store.boardNoteGrants[action](token, boardId, ...rest));
  },
  typing: (store, boardId, streams) => store.typingVerdicts(boardId, streams),
  motions: (store, boardId, streams) => store.motionVerdicts(boardId, streams),
  /** L’atelier en cours (live-workshops.mjs) : `kept` null l’efface. */
  workshop: (store, boardId, kind, kept) => store.withinBoard(boardId, () => store.liveWorkshops.write(boardId, kind, kept)),
  openings: readOpenings,
  sessions: readSessions,
  standing: (store, _name, pages) => store.standing(pages),
  reading: readFor,
  /** La réponse d’une publication intégrée, que tous ses lecteurs partageront (embed-answers.mjs). Elle relit son droit. */
  embed: (store, _line, live, id, token, language) => withPageLanguage(language, () => live ? store.liveBoardEmbeds.read(id, token) : store.versionEmbeds.answer(id, token)),
};

const plainPhrase = value => value instanceof Phrase
  ? { template: value.template, values: Object.fromEntries(Object.entries(value.values).map(([name, item]) => [name, plainPhrase(item)])) } : value;
const livePhrase = value => value !== null && typeof value === 'object'
  ? new Phrase(value.template, Object.fromEntries(Object.entries(value.values).map(([name, item]) => [name, livePhrase(item)]))) : value;

/** Un refus garde sa classe, son code et sa phrase à traduire ; une autre erreur, son code et son texte pour le journal. */
export function sentError(error) {
  if (error instanceof RequestError) {
    const { message, stack, spoken, ...fields } = error;
    return { refusal: true, spoken: plainPhrase(spoken), fields };
  }
  return { message: String(error?.message ?? error), name: error?.name, code: error?.code, errcode: error?.errcode, postgres: error?.postgres };
}
export function receivedError({ refusal, spoken, fields, message, name, code, errcode, postgres }) {
  if (refusal) return Object.assign(new RequestError(fields.status, fields.code, livePhrase(spoken)), fields);
  return Object.assign(new Error(message), { name, code, ...(errcode !== undefined && { errcode }), ...(postgres !== undefined && { postgres }) });
}

/** Les réponses d’un envoi groupé, gestes, bulletins ou arrivées, portent leurs refus : { ok, value: { rejection } } ou { ok, error }. */
const outcomes = (name, value, convert) => !['group', 'ballots', 'openings', 'audience'].includes(name) || !value ? value : value.map(outcome => (outcome.ok
  ? outcome.value?.rejection ? { ...outcome, value: { ...outcome.value, rejection: convert(outcome.value.rejection) } } : outcome
  : { ...outcome, error: convert(outcome.error) }));
/** Un commentaire changé entre-temps revient avec son état et le refus à dire. */
const answered = (name, value, convert) => name === 'request' && value?.conflict ? { ...value, conflict: convert(value.conflict) } : outcomes(name, value, convert);
export const sentValue = (name, value) => answered(name, value, sentError);
export const receivedValue = (name, value) => answered(name, value, receivedError);

/** Ce qu’un autre fil vient d’apprendre et que ce stockage garde en mémoire. */
export function hearNews(store, events) {
  for (const [kind, value] of events) {
    if (kind === 'passages') store.recallPassages(value);
    else if (kind === 'covers') store.noteRestoredCovers(value);
    else if (kind === 'objects') store.forgetObjects(value);
  }
}

export const lostWith = reason => Object.assign(new Error(`Poste du serveur arrêté : ${reason}`), { code: databaseLinkLost });
export const isLost = error => error?.code === databaseLinkLost || error?.code === databaseTaken;
