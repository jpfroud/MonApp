import { randomUUID } from 'node:crypto';
import { returnDelay } from './live-workshops.mjs';
import { identifier, invalid, RequestError } from './validation.mjs';

const focusKinds = new Map([
  ['shared-presentation-outline-focus', 'sticky'],
  ['shared-presentation-outline-paragraph-focus', 'text'],
  ['shared-presentation-outline-frame-focus', 'frame'],
]);
const focusKindNames = new Set(focusKinds.values());
const commandFields = new Map([
  ['shared-presentation-start', 2],
  ['shared-presentation-frame', 5],
  ...Array.from(focusKinds.keys(), type => [type, 6]),
  ['shared-presentation-frame-under-veil', 6],
  ['shared-presentation-mode', 5],
  ['shared-presentation-veil', 5],
  ['shared-presentation-comments', 5],
  ['shared-presentation-stop', 3],
  ['shared-presentation-handoff', 5],
  ['shared-presentation-accept', 4],
  ['shared-presentation-decline', 4],
  ['shared-presentation-cancel', 3],
]);
export const sharedPresentationTypes = new Set(commandFields.keys());
const offerLifetime = 30_000;
const stopped = JSON.stringify({ type: 'shared-presentation', presentation: null });
/** Finie sous voile sans que personne l’ait levé : la page reste couverte jusqu’à ce qu’on la quitte. */
const interrupted = JSON.stringify({ type: 'shared-presentation', presentation: null, interrupted: true });
const offerCleared = JSON.stringify({ type: 'shared-presentation-offer', offer: null });
const changed = () => new RequestError(409, 'shared_presentation_changed', 'Cette présentation a changé. Actualisez la zone avant de réessayer.');
const unavailable = () => new RequestError(409, 'shared_presentation_frame_unavailable', 'Cette zone ne figure plus dans cette présentation.');
const outlineUnavailable = () => new RequestError(409, 'shared_presentation_outline_unavailable', 'Cette étape ne peut plus être présentée depuis le plan.');
const offerChanged = () => new RequestError(409, 'shared_presentation_offer_changed', 'Cette invitation au pilotage n’est plus disponible.');
const veilIncompatible = () => new RequestError(409, 'shared_presentation_veil_incompatible', 'Tous les onglets du tableau doivent prendre en charge le voile.');
/** Une page qui ne connaît pas les étapes du plan peut suivre la présentation, pas la conduire. */
const canDrive = (client, state) => !state.plan || client.presentationPlan === true;
const canReceiveState = (client, state) => !state.veiled || client.presentationVeil === true;

/** Ce qu’il faut savoir de l’onglet qui présente pour tenir sa place jusqu’à son retour. */
const hostAbilities = ['presentationPlan', 'presentationVeil', 'presentationComments', 'presentationCommentPosting'];
const abilitiesOf = client => hostAbilities.filter(name => client[name] === true);
/** Tient la place de l’animateur dont la connexion est tombée : il ne reçoit rien, ne peut rien, et rien ne s’autorise en son nom. */
const absentHost = ({ boardId, room, user, tab, draftScope, abilities }) => ({ away: true, closed: true, boardId, room, tab, draftScope,
  session: { user }, ...Object.fromEntries(abilities.map(name => [name, true])) });

/** Commentaires et quiz appartiennent aux zones : une étape du plan peut aussi être un post-it, un texte ou une sous-zone. */
export const presentsRootFrame = ({ plan, frames, index }) => !plan || (frames[index].kind === 'frame' && !frames[index].parentId);
const commentsAvailable = state => state.commentsOpen && !state.host.away && state.mode === 'frames' && !state.veiled && presentsRootFrame(state);
// Ce qu’une modification d’objet peut changer dans le plan : la présence de l’étape, sa nature ou sa place parmi les zones.
const planFields = ['type', 'opacity', 'groupId', 'gridArea', 'frameParentId', 'mindMapParentId', 'prototypeTargetId', 'prototypeBranch', 'prototypeControl'];
const placeFields = ['x', 'y', 'w', 'h'];
/** Le plan n’est relu que si l’objet y est inscrit, ou s’il s’agit d’un trait de croquis ou d’une grille, qui comptent pour d’autres. */
function reshapesPlan(state, operation) {
  if (state.stale) return true;
  if (operation.kind === 'create') return state.sketches && operation.object.type === 'pen';
  if (operation.kind === 'delete') return state.sketches || state.watched.has(operation.objectId);
  const changes = field => Object.hasOwn(operation.patch, field);
  return changes('gridArea') || (state.sketches && changes('groupId'))
    || (state.watched.has(operation.objectId) && (planFields.some(changes) || (state.bounded && placeFields.some(changes))));
}
/** Un plan rempli zone par zone prend le relais des zones quand l’ajout s’arrête, pour ne pas déplacer tout le monde à la première. */
const planSettles = 1_000;

function supportsOutlineFocus(client, kind) {
  if (client.presentationOutlineFocus !== true) return false;
  if (kind === 'frame') return client.presentationOutlineFrameFocus === true;
  if (kind === 'text') return client.presentationOutlineParagraphFocus === true;
  return kind === 'sticky';
}

function requireVeilCompatibility(room) {
  for (const peer of room.clients) if (!peer.presentationVeil) throw veilIncompatible();
}

function project(state, includeComments = false, includePosting = false, outlineTarget = undefined, readsPlan = true, includeLifts = false) {
  const { id, step, index, frames, host, mode, veiled, plan } = state;
  // Une page ancienne ne cadre que des zones. Une autre étape du plan lui arrive comme un objet montré sur le canevas.
  const beyondFrames = plan && !readsPlan && !veiled && !presentsRootFrame(state);
  return { id, step, frameId: frames[index].id, index, count: frames.length,
    ...((mode === 'canvas' || beyondFrames) && { canvas: true }),
    ...(plan && readsPlan && { plan: true }),
    ...(outlineTarget && { outlineTarget }),
    ...(veiled && { veiled: true }),
    ...(includeLifts && { lifts: state.lifts }),
    ...(includeComments && commentsAvailable(state) && { commentsAvailable: true }),
    ...(includePosting && commentsAvailable(state) && state.host.presentationCommentPosting && { commentsPosting: true }),
    host: { id: host.session.user.id, name: host.session.user.name } };
}

function message(presentation) {
  return JSON.stringify({ type: 'shared-presentation', presentation });
}

function affectedId(operation) {
  if (operation.kind === 'delete' || (operation.kind === 'update' && Object.hasOwn(operation.patch, 'frameParentId'))) return operation.objectId;
  if (operation.kind === 'create' && operation.object.type === 'frame') return operation.object.id;
  return undefined;
}

function touchesOutlineTarget(state, operation) {
  const { outlineTarget } = state;
  return Boolean(outlineTarget && (operation.kind === 'create' ? operation.object.id : operation.objectId) === outlineTarget.id);
}

export function createSharedPresentations({ send, distribute, verifyEditor, editorScope, flushOperations, readDeck, readPlan = () => ({ steps: [] }), isLiveRootFrame,
  requireFreeView, resolveOutlineTarget = () => null, canReceiveOutlineTarget = () => false, announce = () => {},
  keep = (_room, _kept, then) => then?.(), whenKept = (_room, then) => then() },
  { now = () => performance.now(), graceMs = returnDelay } = {}) {
  /** Ce que garde la base : des identifiants et des réglages, jamais le contenu d’une étape. */
  function keptState(state) {
    const { id, step, index, plan, mode, veiled, lifts, commentsOpen, host, scope, offer } = state;
    const shown = state.outlineTarget ?? state.resting;
    return { hostId: host.session.user.id, tab: host.tab, scope, abilities: abilitiesOf(host), id, step, index, frameId: state.frames[index].id, plan, mode, veiled, lifts, commentsOpen,
      ...(shown && { target: { id: shown.id, generation: shown.generation, kind: shown.kind ?? 'sticky' } }),
      ...(offer && { offer: { id: offer.id, targetUserId: offer.targetUserId, until: Date.now() + Math.max(0, Math.round(offer.deadline - now())) } }) };
  }
  const save = (room, then) => keep(room, keptState(room.sharedPresentation), then);
  const tell = (client, payload) => { if (!client.away) send(client, payload); };

  /** La place reste gardée le temps que la page revienne d’elle-même ; au-delà, la présentation se termine comme après un départ. */
  function awaitHost(state) {
    clearTimeout(state.waiting);
    state.waiting = setTimeout(() => {
      const { room } = state.host;
      if (state.host.away && room.sharedPresentation === state) stop(room);
    }, graceMs).unref();
  }
  function hostLeaves(state) {
    const { room, boardId, tab, draftScope, session: { user } } = state.host;
    state.host = absentHost({ boardId, room, user, tab, draftScope, abilities: abilitiesOf(state.host) });
    awaitHost(state);
    // L’objet montré n’est plus vérifié par personne : il disparaît jusqu’au retour, et les commentaires attendent.
    const { outlineTarget } = state;
    if (outlineTarget) { state.outlineTarget = undefined; state.resting = outlineTarget; }
    if (outlineTarget) state.step++;
    if (outlineTarget || state.commentsOpen) publish(room);
  }
  const returning = (client, { host }) => host !== client && host.session.user.id === client.session.user.id && host.tab === client.tab
    && (host.away || client.tab !== undefined);
  function hostReturns(client, state) {
    const { room } = client;
    clearTimeout(state.waiting);
    state.waiting = undefined;
    if (editorScope(client) !== state.scope || !canReceiveState(client, state) || !canDrive(client, state)) {
      if (room.sharedPresentation === state) stop(room);
      return;
    }
    if (room.sharedPresentation !== state) return;
    const { resting } = state;
    state.host = client;
    state.resting = undefined;
    if (resting && state.mode === 'canvas' && !state.veiled) state.outlineTarget = readOutlineTarget(client, resting.id, resting.generation, resting.kind ?? 'sticky') ?? undefined;
    if (room.sharedPresentation !== state) return;
    if (state.outlineTarget) state.step++;
    publish(room, true);
    if (room.sharedPresentation === state) sendOfferStatus(client, state.id, Boolean(state.offer));
  }
  function verifyCommentAuthority(state) {
    if (!commentsAvailable(state)) return true;
    const { host, scope } = state;
    const { room } = host;
    const currentScope = editorScope(host);
    // Rechecking a revoked host can detach it and stop the presentation.
    if (room.sharedPresentation !== state) return false;
    if (currentScope === scope) return true;
    stop(room);
    return false;
  }

  function readOutlineTarget(client, id, generation, kind) {
    if (!supportsOutlineFocus(client, kind)) return null;
    const target = resolveOutlineTarget(client, id, generation, kind);
    if (target?.id !== id || target.generation !== generation || (target.kind ?? 'sticky') !== kind
      || !Number.isSafeInteger(target.sourceRevision) || target.sourceRevision < 0) return null;
    return { id, generation, sourceRevision: target.sourceRevision, ...(kind !== 'sticky' && { kind }) };
  }

  function refreshOutlineTarget(state) {
    if (!state.outlineTarget) return false;
    const { host, scope, outlineTarget } = state;
    const { room } = host;
    const currentScope = editorScope(host);
    if (room.sharedPresentation !== state) return false;
    if (currentScope !== scope) {
      stop(room);
      return false;
    }
    const target = state.mode === 'canvas' && !state.veiled && !room.privateRoundActive && !room.breakoutSession
      ? readOutlineTarget(host, outlineTarget.id, outlineTarget.generation, outlineTarget.kind ?? 'sticky') : null;
    if (room.sharedPresentation !== state) return false;
    state.outlineTarget = target ?? undefined;
    if (target) return false;
    state.step++;
    return true;
  }

  /** L’étape du plan, telle qu’une page ancienne sait la montrer. */
  function stepAsTarget(state) {
    const { id, generation, kind = 'sticky', parentId } = state.frames[state.index];
    if (!state.plan || state.mode === 'canvas' || state.veiled || parentId || !focusKindNames.has(kind)) return undefined;
    return readOutlineTarget(state.host, id, generation, kind) ?? undefined;
  }

  /** `shared` garde, le temps d’une publication, la cible commune aux pages anciennes. */
  function outlineForClient(client, state, shared = {}) {
    if (!state.outlineTarget && !client.presentationPlan && !presentsRootFrame(state) && !('target' in shared)) shared.target = stepAsTarget(state);
    const target = state.outlineTarget ?? (client.presentationPlan ? undefined : shared.target);
    return target && supportsOutlineFocus(client, target.kind ?? 'sticky') && canReceiveOutlineTarget(client) ? target : undefined;
  }

  function sendCheckedState(client, state, includeFrames) {
    if (!canReceiveState(client, state)) return;
    const target = outlineForClient(client, state);
    if (client.room.sharedPresentation !== state) return;
    const presentation = project(state, client.presentationComments, client.presentationCommentPosting, target, client.presentationPlan === true, client.tab !== undefined);
    if (state.host === client) {
      presentation.canControl = true;
      if (client.presentationVeil) presentation.veilSupported = true;
      if (client.presentationComments) presentation.commentsSupported = true;
      if (includeFrames) presentation.frameIds = state.frames.map(frame => frame.id);
    }
    send(client, message(presentation));
  }

  function sendState(client, state, includeFrames = false) {
    if (!verifyCommentAuthority(state)) return;
    if (state.outlineTarget) flushOperations(client.room);
    if (client.room.sharedPresentation !== state) return;
    if (refreshOutlineTarget(state)) return publish(client.room, true);
    if (client.room.sharedPresentation === state) sendCheckedState(client, state, includeFrames);
  }

  /** La base garde encore le voile que la salle vient de lever : la révélation attend son enregistrement. */
  const reveals = (state, kept) => Boolean(kept?.veiled && kept.id === state.id && !state.veiled);
  /** À une personne qui arrive, rien ne se montre que la base ne sache déjà. */
  function whenShowable(room, state, then) {
    whenKept(room, kept => {
      if (room.sharedPresentation !== state) return;
      if (reveals(state, kept)) whenShowable(room, state, then); else then();
    });
  }
  /** Ce qui cache part tout de suite ; l’enregistrement suit. */
  function hide(room) {
    save(room);
    deliver(room, false);
  }
  /** S’enregistre, puis se montre : personne ne voit une étape ou une révélation qu’un pod tué ferait oublier. */
  function publish(room, includeFrames = false) {
    const state = room.sharedPresentation;
    if (!state) return announce(room);
    state.withFrames ||= includeFrames;
    if (state.publishing) return save(room);
    state.publishing = true;
    save(room, kept => {
      state.publishing = false;
      if (room.sharedPresentation !== state) return;
      if (reveals(state, kept)) return publish(room);
      const frames = state.withFrames;
      state.withFrames = false;
      state.lifting = false;
      deliver(room, frames);
    });
  }

  function deliver(room, includeFrames) {
    announce(room);
    const state = room.sharedPresentation;
    if (!state || !verifyCommentAuthority(state)) return;
    if (state.outlineTarget) flushOperations(room);
    if (room.sharedPresentation !== state) return;
    if (refreshOutlineTarget(state)) return publish(room, includeFrames);
    if (room.sharedPresentation !== state) return;
    if (!state.host.away) sendCheckedState(state.host, state, includeFrames);
    if (room.sharedPresentation !== state) return;
    // Une seule écriture par sorte de page, quel que soit le nombre de personnes.
    const payloads = new Map();
    const shared = {};
    for (const client of room.clients) {
      if (client !== state.host && canReceiveState(client, state)) {
        const target = outlineForClient(client, state, shared);
        if (room.sharedPresentation !== state) return;
        const comments = !target && Boolean(client.presentationComments || client.presentationCommentPosting);
        const posting = !target && Boolean(client.presentationCommentPosting);
        const plan = client.presentationPlan === true;
        const lifts = client.tab !== undefined;
        const key = `${comments}:${posting}:${plan}:${Boolean(target)}:${lifts}`;
        if (!payloads.has(key)) payloads.set(key, message(project(state, comments, posting, target, plan, lifts)));
        send(client, payloads.get(key));
      }
    }
  }

  function sendOfferStatus(client, sessionId, pending) {
    tell(client, JSON.stringify({ type: 'shared-presentation-offer-status', sessionId, pending }));
  }

  function clearOffer(state, offerHost = state.host) {
    const offer = state.offer;
    if (!offer) return;
    state.offer = undefined;
    const { room } = state.host;
    if (room.sharedPresentation === state) save(room);
    clearTimeout(offer.timer);
    for (const client of offer.recipients.keys()) send(client, offerCleared);
    sendOfferStatus(offerHost, state.id, false);
  }

  function forgetRecipient(state, client, notify, returns = false) {
    const offer = state.offer;
    if (!offer?.recipients.delete(client)) return;
    if (!offer.recipients.size && !returns) clearOffer(state);
    if (notify) send(client, offerCleared);
  }

  function sendOffer(client, state, offer, scope) {
    const expiresInMs = Math.min(offerLifetime, Math.ceil(offer.deadline - now()));
    if (expiresInMs <= 0) return clearOffer(state);
    if (scope) offer.recipients.set(client, scope);
    const { id, name } = state.host.session.user;
    send(client, JSON.stringify({ type: 'shared-presentation-offer', offer: {
      id: offer.id, sessionId: state.id, host: { id, name }, expiresInMs,
    } }));
  }

  function attachOffer(client, state, offer) {
    if (!offer || client.room.sharedPresentation !== state || state.offer !== offer
        || !canReceiveState(client, state) || !canDrive(client, state) || offer.targetUserId !== client.session.user.id || offer.recipients.has(client)) return;
    const scope = editorScope(client);
    if (!scope || client.room.sharedPresentation !== state || state.offer !== offer) return;
    sendOffer(client, state, offer, scope);
  }

  function offerControl(state, targetUserId) {
    const { room } = state.host;
    const recipients = new Map();
    if (targetUserId !== state.host.session.user.id) {
      for (const client of room.clientsByUser.get(targetUserId) ?? []) {
        if (!canReceiveState(client, state) || !canDrive(client, state)) continue;
        const scope = editorScope(client);
        if (scope) recipients.set(client, scope);
      }
    }
    if (!recipients.size && targetUserId !== state.host.session.user.id && [...room.clientsByUser.get(targetUserId) ?? []].some(client => !canDrive(client, state) && editorScope(client))) {
      throw new RequestError(409, 'shared_presentation_target_unavailable', 'La page de cette personne est trop ancienne pour conduire le plan. Demandez-lui de la recharger.');
    }
    if (!recipients.size) {
      throw new RequestError(409, 'shared_presentation_target_unavailable', 'La personne choisie doit être connectée et pouvoir modifier ce tableau.');
    }
    clearOffer(state);
    if (room.sharedPresentation !== state) return;
    const offer = { id: randomUUID(), targetUserId, deadline: now() + offerLifetime, recipients };
    state.offer = offer;
    offer.timer = setTimeout(() => {
      if (state.offer === offer) clearOffer(state);
    }, offerLifetime).unref();
    for (const client of recipients.keys()) {
      if (state.offer !== offer) break;
      sendOffer(client, state, offer);
    }
    if (room.sharedPresentation !== state || state.offer !== offer) return;
    save(room);
    sendOfferStatus(state.host, state.id, true);
  }

  function answerOffer(client, state, id, offerId, scope, accept) {
    const offer = state?.offer;
    if (!offer || state.id !== id || offer.id !== offerId || offer.targetUserId !== client.session.user.id
      || offer.recipients.get(client) !== scope) throw offerChanged();
    if (offer.deadline <= now()) {
      clearOffer(state);
      throw offerChanged();
    }
    const { room } = client;
    // Accepter en l’absence de l’animateur demande encore ses droits ; les perdre ici n’est pas sûr, on attend son retour.
    if (state.host.away && accept && editorScope(state.host) !== state.scope) throw offerChanged();
    if (room.privateRoundActive || (!state.host.away && editorScope(state.host) !== state.scope)) {
      stop(room);
      throw offerChanged();
    }
    if (!accept) return clearOffer(state);
    if (!canReceiveState(client, state) || !canDrive(client, state) || editorScope(client) !== scope) throw offerChanged();
    const offerHost = state.host;
    clearTimeout(state.waiting);
    state.host = client;
    state.scope = scope;
    state.outlineTarget = state.resting = undefined;
    if (!client.presentationComments) state.commentsOpen = false;
    state.step++;
    clearOffer(state, offerHost);
    const { step } = state;
    // Une page ancienne présentait les zones ; celle qui prend la main connaît le plan.
    if (room.sharedPresentation === state && !state.plan) refreshPlan(room, true);
    if (room.sharedPresentation === state && state.step === step) publish(room, true);
  }

  /** `ending` : « commande » si l’animateur termine, « manche » si une manche privée l’arrête ; sinon, elle s’interrompt. */
  function stop(room, ending) {
    const state = room.sharedPresentation;
    if (!state) return;
    room.sharedPresentation = undefined;
    clearTimeout(state.settling);
    clearTimeout(state.waiting);
    clearOffer(state);
    // Aux visiteurs aussi : terminée exprès, elle se découvre ; sinon la page reste couverte.
    room.presentationEnded = ending && state.id;
    const tellEveryone = () => {
      if (room.sharedPresentation === undefined) announce(room);
      if (!state.veiled) return distribute(room, stopped);
      for (const client of room.clients) {
        if (canReceiveState(client, state)) send(client, !ending && client.tab ? interrupted : stopped);
      }
    };
    // Terminée par une commande : effacée d’abord, elle ne reviendra pas après une panne.
    if (ending === 'commande') return keep(room, null, tellEveryone);
    keep(room, null);
    tellEveryone();
  }

  function prune(room, removed) {
    const state = room.sharedPresentation;
    if (!state || !removed.size) return;
    let nearest = state.index;
    while (nearest < state.frames.length && removed.has(state.frames[nearest].id)) nearest++;
    if (nearest === state.frames.length) {
      nearest = state.index - 1;
      while (nearest >= 0 && removed.has(state.frames[nearest].id)) nearest--;
    }
    if (nearest < 0) return stop(room);
    const nextId = state.frames[nearest].id;
    if (nextId !== state.frames[state.index].id) state.commentsOpen = false;
    state.frames = state.frames.filter(frame => !removed.has(frame.id));
    for (const id of removed) state.byId.delete(id);
    // Removing a focused frame from the deck and the outline is one presentation step.
    if (state.outlineTarget?.kind === 'frame' && removed.has(state.outlineTarget.id)) state.outlineTarget = undefined;
    state.index = state.frames.findIndex(frame => frame.id === nextId);
    state.step++;
    publish(room, true);
  }

  /** Relit l’ordre : le plan s’il a des étapes, sinon les zones. L’étape présentée reste, ou laisse la place à la suivante. */
  function refreshPlan(room, settled = false) {
    const state = room.sharedPresentation;
    if (!state || (!state.plan && !state.host.presentationPlan)) return;
    const { boardId } = state.host;
    const { steps, ...reading } = readPlan(boardId);
    state.stale = false;
    const plan = steps.length > 0;
    clearTimeout(state.settling);
    if (!plan && !state.plan) return;
    if (!state.plan && !settled) {
      state.settling = setTimeout(() => {
        if (room.sharedPresentation !== state) return;
        try { refreshPlan(room, true); }
        catch (error) {
          console.error('Canevif shared presentation:', error.code ?? error.name);
          stop(room);
        }
      }, planSettles).unref();
      return;
    }
    Object.assign(state, { watched: new Set(), sketches: false, bounded: false }, reading);
    const frames = plan ? steps : readDeck(boardId);
    if (!frames.length) return stop(room);
    const same = plan === state.plan && frames.length === state.frames.length && frames.every((frame, index) => {
      const former = state.frames[index];
      return frame.id === former.id && frame.generation === former.generation && frame.kind === former.kind && frame.parentId === former.parentId;
    });
    if (same) return;
    const current = state.frames[state.index];
    const places = new Map(frames.map((frame, index) => [frame.id, index]));
    const nearest = [current, ...state.frames.slice(state.index + 1), ...state.frames.slice(0, state.index).reverse()].find(frame => places.has(frame.id));
    if (nearest !== current) state.commentsOpen = false;
    state.plan = plan;
    state.frames = frames;
    state.byId = new Map(frames.map(frame => [frame.id, frame]));
    state.index = places.get(nearest?.id) ?? 0;
    if (state.outlineTarget?.kind === 'frame' && !state.byId.has(state.outlineTarget.id)) state.outlineTarget = undefined;
    if (!presentsRootFrame(state)) state.commentsOpen = false;
    state.step++;
    publish(room, true);
  }

  function start(client, scope, time, firstId) {
    const { room, boardId } = client;
    const current = room.sharedPresentation;
    if (current?.host === client) return sendState(client, current, true);
    // La même personne, page rechargée pendant la coupure : elle retrouve sa présentation au lieu d’attendre qu’elle expire.
    if (current?.host.away && current.host.session.user.id === client.session.user.id) return hostReturns(client, current);
    if (current) throw new RequestError(409, 'shared_presentation_active', 'Une présentation est déjà en cours sur ce tableau.');
    if (room.privateRoundActive) throw new RequestError(409, 'shared_presentation_private', 'La présentation est suspendue pendant l’atelier privé.');
    if (room.breakoutSession) throw new RequestError(409, 'shared_presentation_breakout_active', 'Terminez les groupes d’atelier avant de lancer la présentation commune.');
    requireFreeView(client);
    if (!room.sharedPresentationBudget || time - room.sharedPresentationBudget.since >= 1_000) {
      room.sharedPresentationBudget = { since: time, attempts: 0 };
    }
    if (room.sharedPresentationBudget.attempts >= 8) {
      throw new RequestError(429, 'shared_presentation_rate_limited', 'Attendez un instant avant de lancer une autre présentation.');
    }
    room.sharedPresentationBudget.attempts++;
    const { steps, ...reading } = client.presentationPlan ? readPlan(boardId) : { steps: [] };
    const plan = steps.length > 0;
    const frames = plan ? steps : readDeck(boardId);
    if (!frames.length) throw new RequestError(409, 'shared_presentation_empty', 'Ajoutez une étape au plan, ou une zone au tableau, pour présenter à plusieurs.');
    const index = Math.max(0, frames.findIndex(frame => frame.id === firstId));
    room.sharedPresentation = { id: randomUUID(), step: 0, index, plan, mode: 'frames', veiled: false, lifts: 0, commentsOpen: false, host: client, scope, frames,
      byId: new Map(frames.map(frame => [frame.id, frame])), watched: new Set(), ...reading };
    publish(room, true);
  }

  function commentContext(client, { id, step, frameId }) {
    const { room } = client;
    const state = room.sharedPresentation;
    const frame = state?.frames[state.index];
    if (client.closed || client.accessRevoked || !client.presentationCommentPosting
      || !state?.host.presentationCommentPosting || room.privateRoundActive || !commentsAvailable(state)
      || id !== state.id || step !== state.step || frameId !== frame.id) {
      throw new RequestError(409, 'shared_presentation_comments_unavailable', 'Les commentaires de la zone sont indisponibles.');
    }
    return { state, frame };
  }

  return {
    commentContext,
    /** Ce qui se refuse sans rien attendre : la forme du message et le droit de l’envoyer. */
    admit(client, input, bytes) {
      if (bytes > 1024) throw invalid('Commande de présentation invalide.');
      const { type, draftScope } = input;
      // Commencer à l’étape déjà affichée : seule une page qui suit le plan le demande.
      const startsAt = type === 'shared-presentation-start' && client.presentationPlan && Object.hasOwn(input, 'frameId');
      const restores = type === 'shared-presentation-veil' && input.forgotten === true;
      if (Object.keys(input).length !== commandFields.get(type) + Number(startsAt) + Number(restores)) throw invalid('Commande de présentation invalide.');
      const scope = identifier(draftScope);
      verifyEditor(client, scope);
      return { type, startsAt, restores, scope };
    },
    handle(client, input, bytes, time) {
      const { type, startsAt, restores, scope } = this.admit(client, input, bytes);
      const { room, boardId } = client;
      if (client.closed) return;
      flushOperations(room);
      if (client.closed) return;
      if (type === 'shared-presentation-start') return start(client, scope, time, startsAt ? identifier(input.frameId) : undefined);
      const id = identifier(input.id);
      const state = room.sharedPresentation;
      if (type === 'shared-presentation-accept' || type === 'shared-presentation-decline') {
        return answerOffer(client, state, id, identifier(input.offerId), scope, type === 'shared-presentation-accept');
      }
      if (!state) throw changed();
      if (state.host !== client) {
        throw new RequestError(403, 'shared_presentation_host_required', 'Seul l’onglet animateur peut piloter cette présentation.');
      }
      if (id !== state.id) { sendState(client, state, true); throw changed(); }
      if (type === 'shared-presentation-stop') return stop(room, 'commande');
      if (type === 'shared-presentation-cancel') {
        if (state.offer) clearOffer(state);
        else sendOfferStatus(client, state.id, false);
        return;
      }
      if (!Number.isSafeInteger(input.step) || input.step < 0) throw invalid('Étape de présentation invalide.');
      if (input.step !== state.step) { sendState(client, state, true); throw changed(); }
      if (type === 'shared-presentation-handoff') return offerControl(state, identifier(input.targetUserId));
      const underVeil = type === 'shared-presentation-frame-under-veil';
      const focusKind = underVeil ? 'frame' : focusKinds.get(type);
      if (focusKind) {
        const objectId = identifier(input.objectId);
        const { generation } = input;
        if (!Number.isSafeInteger(generation)) throw invalid('Version de l’étape invalide.');
        if (state.mode !== 'canvas' || state.veiled || room.privateRoundActive || room.breakoutSession
          || (underVeil && !client.presentationOutlineFrameVeil)) throw outlineUnavailable();
        const target = readOutlineTarget(client, objectId, generation, focusKind);
        if (!target || room.sharedPresentation !== state) throw outlineUnavailable();
        if (underVeil) {
          const index = state.frames.findIndex(frame => frame.id === objectId && frame.generation === generation);
          if (index < 0) throw unavailable();
          requireVeilCompatibility(room);
          state.index = index;
          state.mode = 'frames';
          state.veiled = true;
          state.commentsOpen = false;
          state.outlineTarget = undefined;
        } else {
          state.outlineTarget = target;
          // Revenir aux étapes reprend à celle qu’on vient de montrer.
          const shown = state.plan ? state.frames.findIndex(frame => frame.id === objectId) : -1;
          if (shown >= 0) state.index = shown;
        }
        state.step++;
        return underVeil ? hide(room) : publish(room);
      }
      if (type === 'shared-presentation-comments') {
        const { enabled } = input;
        if (typeof enabled !== 'boolean') throw invalid('Ouverture des commentaires invalide.');
        if (!client.presentationComments || state.mode !== 'frames' || state.veiled || room.privateRoundActive) {
          throw new RequestError(409, 'shared_presentation_comments_unavailable', 'Les commentaires de la zone sont indisponibles.');
        }
        const frame = state.frames[state.index];
        if (!presentsRootFrame(state)) throw new RequestError(409, 'shared_presentation_comments_unavailable', 'Les commentaires suivent les zones, pas les autres étapes.');
        if (!isLiveRootFrame(boardId, frame.id, frame.generation)) {
          prune(room, new Set([frame.id]));
          throw unavailable();
        }
        if (enabled === state.commentsOpen) return sendState(client, state);
        state.commentsOpen = enabled;
        state.step++;
        return publish(room);
      }
      if (type === 'shared-presentation-veil') {
        const { veiled } = input;
        if (typeof veiled !== 'boolean') throw invalid('Visibilité de la projection invalide.');
        if (!client.presentationVeil) throw veilIncompatible();
        if (veiled === state.veiled) return sendState(client, state);
        // Une zone présentée sous sa pause depuis le canevas : une panne a fait oublier les deux.
        if (state.mode === 'canvas' && !(veiled && restores)) {
          throw new RequestError(409, 'shared_presentation_canvas_active', 'Revenez aux zones avant de masquer la projection.');
        }
        if (veiled) requireVeilCompatibility(room);
        state.veiled = veiled;
        if (veiled && state.mode === 'canvas') Object.assign(state, { mode: 'frames', outlineTarget: undefined, resting: undefined });
        if (veiled) state.commentsOpen = false; else state.lifts++;
        state.lifting = !veiled;
        state.step++;
        if (veiled) hide(room); else publish(room);
        const offer = state.offer;
        if (!veiled && offer && room.sharedPresentation === state) {
          for (const peer of room.clientsByUser.get(offer.targetUserId) ?? []) {
            if (!peer.presentationVeil) attachOffer(peer, state, offer);
          }
        }
        return;
      }
      if (type === 'shared-presentation-mode') {
        const { mode } = input;
        if (mode !== 'canvas' && mode !== 'frames') throw invalid('Mode de présentation invalide.');
        if (mode === 'canvas' && state.veiled) {
          throw new RequestError(409, 'shared_presentation_veiled', 'Révélez la projection avant de revenir au canevas.');
        }
        if (mode === state.mode) return sendState(client, state);
        state.mode = mode;
        state.outlineTarget = undefined;
        state.commentsOpen = false;
        state.step++;
        return publish(room);
      }
      if (state.mode === 'canvas') {
        throw new RequestError(409, 'shared_presentation_canvas_active', 'Revenez aux zones avant de changer de zone.');
      }
      const frameId = identifier(input.frameId);
      const frame = state.byId.get(frameId);
      if (!frame) throw unavailable();
      if (!state.plan && !isLiveRootFrame(boardId, frame.id, frame.generation)) {
        prune(room, new Set([frameId]));
        throw unavailable();
      }
      const index = state.frames.findIndex(candidate => candidate.id === frameId);
      if (index === state.index) return sendState(client, state);
      state.index = index;
      state.commentsOpen = false;
      state.step++;
      publish(room);
    },
    attach(client) {
      const { room } = client;
      const state = room.sharedPresentation;
      if (!state) return;
      if (returning(client, state)) return hostReturns(client, state);
      if (!canReceiveState(client, state)) return;
      whenShowable(room, state, () => {
        if (client.closed || !canReceiveState(client, state)) return;
        sendState(client, state);
        attachOffer(client, state, state.offer);
      });
    },
    /** `returns` : la connexion est tombée sans que la page l’ait voulu, elle se reconnecte. */
    detach(client, returns = false) {
      const state = client.room.sharedPresentation;
      if (!state) return;
      if (state.host === client) return returns ? hostLeaves(state) : stop(client.room);
      forgetRecipient(state, client, false, returns);
    },
    /** La personne qui présente a changé de nom : les bandeaux et la proposition en cours le portent aussitôt. */
    renamed(room, userId, name) {
      const state = room.sharedPresentation;
      if (state?.host.session.user.id !== userId) return;
      if (state.host.away) state.host.session.user = { ...state.host.session.user, name };
      if (state.offer) for (const client of [...state.offer.recipients.keys()]) if (state.offer) sendOffer(client, state, state.offer);
      if (room.sharedPresentation === state) publish(room);
    },
    /** La salle se vide ou change de pod : ses délais s’arrêtent, ce qui est en base y reste. */
    abandon(room) {
      const state = room.sharedPresentation;
      if (!state) return;
      room.sharedPresentation = undefined;
      clearTimeout(state.settling);
      clearTimeout(state.waiting);
      clearTimeout(state.offer?.timer);
    },
    /** Reprend une présentation enregistrée. Ses étapes se relisent ; faute de pouvoir la reprendre telle quelle, elle est finie. */
    resume(room, saved) {
      const { boardId } = room;
      const abilities = hostAbilities.filter(name => saved.abilities?.includes(name));
      const user = { id: saved.hostId, name: saved.hostName };
      const host = absentHost({ boardId, room, user, tab: saved.tab, draftScope: saved.scope, abilities });
      const { steps, ...reading } = host.presentationPlan ? readPlan(boardId) : { steps: [] };
      const plan = steps.length > 0;
      const frames = plan ? steps : readDeck(boardId);
      if (room.privateRoundActive || !saved.hostName || !frames.length || (saved.mode !== 'frames' && saved.mode !== 'canvas')
        || !Number.isSafeInteger(saved.step) || typeof saved.veiled !== 'boolean') return keep(room, null);
      const found = frames.findIndex(frame => frame.id === saved.frameId);
      const state = { id: saved.id, step: saved.step + Number(found < 0), index: found < 0 ? Math.max(0, Math.min(saved.index, frames.length - 1)) : found, plan, mode: saved.mode, veiled: saved.veiled, lifts: Number.isSafeInteger(saved.lifts) ? saved.lifts : 0,
        commentsOpen: found >= 0 && saved.commentsOpen === true, host, scope: saved.scope, frames, byId: new Map(frames.map(frame => [frame.id, frame])), watched: new Set(), ...reading };
      if (saved.target) state.resting = saved.target;
      if (state.commentsOpen && !presentsRootFrame(state)) state.commentsOpen = false;
      room.sharedPresentation = state;
      const left = saved.offer ? Math.min(offerLifetime, saved.offer.until - Date.now()) : 0;
      if (left > 0) {
        const offer = { id: saved.offer.id, targetUserId: saved.offer.targetUserId, deadline: now() + left, recipients: new Map() };
        offer.timer = setTimeout(() => { if (state.offer === offer) clearOffer(state); }, left).unref();
        state.offer = offer;
      }
      awaitHost(state);
      save(room);
    },
    revalidate(client, canEdit) {
      const state = client.room.sharedPresentation;
      if (!state) return;
      if (state.host === client && (!canEdit || state.scope !== client.draftScope)) return stop(client.room);
      const invitedScope = state.offer?.recipients.get(client);
      if (invitedScope && (!canEdit || invitedScope !== client.draftScope)) forgetRecipient(state, client, true);
      if (state.outlineTarget && client.presentationOutlineFocus === true) whenShowable(client.room, state, () => { if (!client.closed) sendState(client, state); });
    },
    /** Ce que suit un public sans commande : l’étape en cours, et l’objet montré quand on présente depuis le plan ; ou `ended`, celle qui vient de finir exprès. */
    audience({ sharedPresentation: state, presentationEnded }) {
      if (!state) return presentationEnded ? { ended: presentationEnded } : undefined;
      const shown = project(state, false, false, state.outlineTarget, true, true);
      // Une pause levée qui n’est pas encore en base ne l’est pour personne.
      return state.lifting ? { ...shown, veiled: true, lifts: state.lifts - 1 } : shown;
    },
    pause(room) { if (room.privateRoundActive) stop(room, 'manche'); },
    stop,
    outlineChanged(room) {
      if (room?.sharedPresentation) refreshPlan(room);
      if (room?.sharedPresentation?.outlineTarget) publish(room);
    },
    /** Une étape masquée revient avec l’objet qui va être annoncé : le plan se relira juste après. */
    stepRestored({ sharedPresentation: state }) { if (state) state.stale = true; },
    affects(room, operation) {
      const state = room.sharedPresentation;
      return Boolean(state && (state.plan && reshapesPlan(state, operation) || state.byId.has(affectedId(operation)) || touchesOutlineTarget(state, operation)));
    },
    sceneChanged(room, commits) {
      const state = room.sharedPresentation;
      if (!state) return;
      if (state.plan) {
        const { step } = state;
        if (commits.some(({ op }) => reshapesPlan(state, op))) refreshPlan(room);
        if (room.sharedPresentation === state && state.step === step && commits.some(({ op }) => touchesOutlineTarget(state, op))) publish(room);
        return;
      }
      const removed = new Set();
      for (const { op } of commits) {
        const id = affectedId(op);
        const frame = state.byId.get(id);
        if (frame && !removed.has(id) && !isLiveRootFrame(state.host.boardId, id, frame.generation)) removed.add(id);
      }
      if (removed.size) return prune(room, removed);
      if (commits.some(({ op }) => touchesOutlineTarget(state, op))) publish(room);
    },
  };
}
