/**
 * Les droits entre pods (lot 44, étape D3). Écrire est déjà sûr sans rien ici : chaque écriture relit session, compte et droits sous les verrous de
 * sa transaction, communs à tous les pods. Ce fichier s’occupe de ce qu’un pod garde ouvert et de ce qu’il envoie.
 *
 * La règle : la réponse à un retrait ne part qu’une fois ce retrait appliqué partout.
 * 1. PostgreSQL enregistre le retrait et son annonce ensemble (postgres/connection.mjs, footprint.mjs) ; elle porte un numéro.
 * 2. Chaque autre pod relit alors dans la base ce que valent ses pages, ferme ou change celles qui ne vont plus, puis seulement confirme.
 * 3. Le pod qui répond retient sa réponse jusqu’à la confirmation de chaque pod en vie. Un pod isolé ne confirme pas, mais son bail finit en 5 s :
 *    il n’a alors plus rien le droit d’envoyer (`alive`), et n’est plus attendu.
 * Une annonce perdue se retrouve à la relecture de D1, en 2 s : la réponse attend d’autant. Sans certitude après `patience`, la réponse ne part
 * pas ; la page redemande et voit l’état réel.
 */
import { asking, holds, unasked } from './asker.mjs';

const patience = 60_000;
const recheck = 500;
const recall = 3000;
/** Annonces : un retrait ou un droit donné (`rights`), sa confirmation, une boîte de réception à relire, un signal à une personne. */
const seen = 'rights-seen';
const again = 'rights-again';
const tokensPerNews = 27; // 1000 caractères au plus (connection.mjs).
const peoplePerNews = 26; // Le nom du signal prend une place.
const hints = ['publishOrganizationChange', 'publishAccountNotificationsChange', 'publishAccessRequests', 'publishCommentFollowChange'];
const watch = 100;
/**
 * Ce qui ne parle ni d’un tableau ni d’une personne : l’application et ses dessins. Le reste, qu’on ne saurait pas rattacher à un droit, se coupe à
 * un retrait. L’adresse se lit comme le fait la route (`requestUrl`, index.mjs) : « /./api/… » mène aussi à un tableau. Illisible, elle est protégée.
 */
const open = /^\/(?!(?:api|scim)(?:\/|$))|^\/api\/(?:icons|emojis|health|ready)$/u;
const opens = url => { try { return open.test(new URL(url, 'http://canevif.local').pathname); } catch { return false; } };
/** Les lectures annoncées par la route (`reads`, asker.mjs), telles que `standing` les attend. */
const asks = ({ reader, reads }) => reader && reads?.length ? reads.map(read => ({ ...reader, ...read })) : [];
/** Deux demandes d’une session peuvent parler au nom de comptes différents : chacune a son verdict. */
const nameOf = ({ boardId, sessionHash, principal }) => `${boardId} ${sessionHash} ${JSON.stringify(principal?.accountPins)}`;
const unconfirmed = message => Object.assign(new Error(message), { code: 'rights_unconfirmed' });
const inParts = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, rank) => items.slice(rank * size, (rank + 1) * size));

/**
 * `live.pages()` : { boardId, userId, sessionHash, role, draftScope, principal } pour chaque page membre ouverte ici.
 * `endSessions(hashes, { renewed })` ferme tout ce que ces sessions tiennent dans ce processus.
 * `carried()` : ce que ce pod ne fait que porter pour le pod du tableau (pod-relay.mjs). Celui-ci revoit la page ; les octets déjà ici sont à nous.
 */
export function createPodRights({ pods, store, desks, live, visitorLive, endSessions, carried = () => [], wait = patience, report = error => console.error('Canevif pod rights:', error.code ?? error.name) }) {
  const pending = new Map(); // Numéro de retrait → { seen: pods qui ont confirmé, awaited, reviewed: ce pod l’a appliqué, since, asked }.
  const answers = new Set(); // Réponses en cours : { response, request, leaving: partie, mais pas encore arrivée }.
  let epoch = 0;
  let withdrawn = 0; // Retraits seulement.
  let closed = false;

  /** Sessions remplacées après une nouvelle preuve d’identité, selon un autre pod : leurs pages reviennent. Empreinte → heure de l’annonce. */
  const renewed = new Map();

  // — Relecture des pages de ce pod —
  let queued; // La relecture à venir, commune à tout ce qui arrive avant son départ.
  let running;
  function changed(removal) { epoch++; if (removal) withdrawn++; }
  const valid = ({ still }) => { try { return Boolean(still()); } catch { return false; } };
  const turnAhead = () => queued ??= { boards: new Set(), tokens: new Set(), cut: false, ...Promise.withResolvers() };
  /**
   * `token` : des retraits à confirmer. Seule une relecture partie après eux le peut : ils attendent donc toujours la prochaine.
   * `cut` : un droit a pu être retiré, et non seulement donné.
   */
  function review({ boardId, token, cut = true } = {}) {
    const turn = turnAhead();
    if (boardId) turn.boards.add(boardId);
    for (const one of token?.split(' ') ?? []) turn.tokens.add(one);
    turn.cut ||= cut;
    void examine();
    return turn.promise;
  }
  async function examine() {
    if (running) return;
    running = true;
    await undefined; // Les annonces lues ensemble se traitent ensemble.
    while (queued && !closed) {
      const turn = queued;
      queued = undefined;
      try { await apply(turn); confirm([...turn.tokens]); turn.resolve(); }
      catch (error) {
        report(error);
        // Rien n’est confirmé tant que la relecture n’a pas réussi.
        await new Promise(resolve => setTimeout(resolve, recheck));
        const next = turnAhead();
        for (const board of turn.boards) next.boards.add(board);
        for (const token of turn.tokens) next.tokens.add(token);
        next.cut ||= turn.cut;
        next.promise.then(turn.resolve);
      }
    }
    running = false;
  }
  /** Ce que valent encore ces pages, lu d’un trait par un poste (store.mjs, `standing`). */
  const standing = asked => new Promise((resolve, reject) => {
    desks.run('pod-rights', 'standing', [asked], (error, value) => error ? reject(error) : resolve(value), 'loose');
  });
  async function apply({ boards, cut }) {
    const pages = live.pages();
    // Une réponse partie vers un client lent : la suite ne part que si l’on sait que la personne y a toujours droit.
    const leaving = cut ? [...answers].filter(answer => answer.leaving) : [];
    const loads = cut ? carried() : [];
    const known = [...leaving.flatMap(answer => asks(answer.request)), ...loads.flatMap(({ right }) => right && !right.guest ? [right] : [])];
    const stale = new Set();
    if (pages.length || known.length) {
      const asked = [...new Map([...pages, ...known].map(page => [nameOf(page), page])).values()];
      const state = await standing(asked.map(({ boardId, userId, sessionHash, principal }) => ({ boardId, userId, sessionHash, principal })));
      const { open, access, barred } = state;
      const alive = new Set(open);
      const ended = [...new Set(pages.map(page => page.sessionHash))].filter(hash => !alive.has(hash));
      const { true: replaced, false: over } = Object.groupBy(ended, hash => renewed.has(hash));
      if (over) endSessions(over);
      if (replaced) endSessions(replaced, { renewed: true });
      const shut = new Set(barred.map(rank => nameOf(asked[rank])));
      const lost = read => !alive.has(read.sessionHash) || !access[read.boardId]?.[read.userId] || shut.has(nameOf(read));
      for (const answer of leaving) {
        const reads = asks(answer.request);
        if (answer.request.still) continue;
        if (!reads.length || reads.some(lost)) answer.response.destroy();
      }
      for (const { right, cut: stop } of loads) if (right && !right.guest && lost(right)) stop();
      for (const page of pages) {
        const { boardId, userId, role, draftScope } = page;
        const [now, scope] = access[boardId]?.[userId] ?? [];
        // La liste des personnes d’une salle change aussi quand celle qui part n’y est pas : `boards`.
        if (boards.has(boardId) || now !== role || (scope ?? undefined) !== draftScope || shut.has(nameOf(page))) stale.add(boardId);
      }
    } else for (const { response, request } of leaving) if (!request.still) response.destroy();
    for (const load of loads) if (!load.right) load.cut();
    const visits = loads.filter(({ right }) => right?.guest);
    if (visits.length) store.visitorLinks.liveStates(visits.map(({ right }) => ({ sessionHash: right.guest, linkId: null }))).forEach((state, rank) => { if (!state) visits[rank].cut(); });
    for (const { response, request } of leaving) if (request.still && !valid(request)) response.destroy();
    // Relit chaque droit dans la base au moment de fermer ou de changer la page : ce qui précède dit seulement où regarder.
    for (const boardId of stale) {
      // Un tableau qui ne se relit pas ferme ses pages : il ne retient ni les autres, ni la réponse d’un retrait qui ne le concerne pas.
      try { live.refreshMembers(boardId); } catch (error) { report(error); try { live.closeBoard(boardId); } catch (failure) { report(failure); } }
    }
    visitorLive?.review();
    // En dernier : ce qui précède vient aussi de fermer des pages.
    if (cut) live.cutUnsent();
  }

  // — Retraits faits par ce pod —
  let sweeper;
  let swept = false;
  function settle(token) {
    const entry = pending.get(token);
    if (!entry?.reviewed || !entry.awaited || [...entry.awaited].some(pod => !entry.seen.has(pod))) return;
    pending.delete(token);
    entry.resolve();
  }
  /** Une seule question à la base pour tous les retraits en attente. Un pod qui n’est plus en vie ne s’attend plus ; un pod entré depuis a tout lu. */
  function sweep() {
    swept = false;
    if (closed) return;
    const time = performance.now();
    try {
      const living = new Set(store.otherPods());
      const late = [];
      for (const [token, entry] of pending) {
        entry.awaited = entry.awaited ? new Set([...entry.awaited].filter(pod => living.has(pod))) : living;
        // Un pod entré au même instant a pu commencer ses lectures juste après l’annonce.
        if (time - entry.asked > recall && [...entry.awaited].some(pod => !entry.seen.has(pod))) { entry.asked = time; late.push(token); }
      }
      for (const part of inParts(late, tokensPerNews)) store.tellPods(again, null, part.join(' '));
    } catch (error) { report(error); }
    for (const [token, entry] of [...pending]) {
      settle(token);
      if (!pending.has(token) || time - entry.since < wait) continue;
      pending.delete(token);
      entry.reject(unconfirmed('Un pod n’a pas confirmé ce retrait.'));
    }
    clearTimeout(sweeper);
    if (pending.size) sweeper = setTimeout(() => unasked(sweep), recheck).unref();
  }
  function taken(token) {
    changed(true);
    if (closed) { // Plus rien ne relit ni n’attend ici.
      const refusal = Promise.reject(unconfirmed('Ce pod s’arrête.'));
      refusal.catch(() => {});
      return holds(refusal);
    }
    const time = performance.now();
    const entry = { seen: new Set(), asked: time, since: time, reviewed: false, ...Promise.withResolvers() };
    entry.promise.catch(() => {});
    pending.set(token, entry);
    unasked(() => {
      if (!swept) { swept = true; queueMicrotask(sweep); }
      void review().then(() => { entry.reviewed = true; settle(token); });
    });
    holds(entry.promise);
  }

  // — Ce que disent les autres pods —
  function confirm(tokens) {
    // Sans bail, rien ne part : l’autre pod attend la fin de ce bail, et la relecture d’un retour (`onMissed`) couvre le reste.
    try { for (const part of inParts(tokens, tokensPerNews)) store.tellPods(seen, String(pods.number()), part.join(' ')); } catch (error) { report(error); }
  }
  const left = [
    pods.news.on('rights', ({ subject, detail }) => {
      changed(detail !== null);
      void review({ boardId: subject, token: detail, cut: detail !== null });
    }),
    // Dans la même transaction que le retrait de l’ancienne session : les deux annonces se lisent ensemble, avant la relecture qu’elles demandent.
    pods.news.on('renewed', ({ detail }) => {
      const time = performance.now();
      for (const [hash, since] of renewed) if (time - since > wait) renewed.delete(hash);
      renewed.set(detail, time);
    }),
    pods.news.on(again, ({ detail }) => { changed(true); void review({ token: detail }); }),
    pods.news.on(seen, ({ subject, detail }) => {
      for (const token of detail.split(' ')) if (pending.has(token)) { pending.get(token).seen.add(subject); settle(token); }
    }),
    pods.news.onMissed(() => { changed(true); void review(); }),
    pods.news.on('inbox', ({ subject, detail }) => {
      for (const userId of detail.split(' ')) ring(subject, userId);
    }),
    pods.news.on('hint', ({ subject, detail }) => {
      const [name, ...people] = detail.split(' ');
      if (hints.includes(name)) for (const userId of people) spoken[name](userId, subject ?? undefined);
    }),
  ];

  // — Signaux aux personnes : chaque pod prévient les siennes —
  const ringing = new Map(); // Tableau → personnes : deux annonces lues ensemble ne font qu’un signal.
  function ring(boardId, userId) {
    if (!ringing.size) queueMicrotask(() => {
      const all = [...ringing];
      ringing.clear();
      for (const [board, people] of all) live.publishNotifications([...people], board);
    });
    if (!ringing.has(boardId)) ringing.set(boardId, new Set());
    ringing.get(boardId).add(userId);
  }
  const spoken = Object.fromEntries(hints.map(name => [name, live[name].bind(live)]));
  const telling = new Map(); // « nom tableau » → { name, boardId, people }.
  function tell() {
    const all = [...telling.values()];
    telling.clear();
    try {
      unasked(() => { for (const { name, boardId, people } of all) for (const part of inParts([...people], peoplePerNews - 2)) store.tellPods('hint', boardId ?? null, [name, ...part].join(' ')); });
    } catch (error) { report(error); } // Un signal perdu ne retire aucun droit : la page relit à sa prochaine ouverture.
  }
  for (const name of hints) live[name] = (userId, boardId) => {
    spoken[name](userId, boardId);
    if (!telling.size) queueMicrotask(tell);
    const key = `${name} ${boardId ?? ''}`;
    if (!telling.has(key)) telling.set(key, { name, boardId, people: new Set() });
    telling.get(key).people.add(userId);
  };

  store.onRights(taken);

  /** Un pod isolé n’entend plus aucun retrait, et l’autre répond dès la fin de son bail : ce qui restait à envoyer s’arrête donc avec lui. */
  const watcher = setInterval(() => {
    if (pods.alive()) return;
    for (const { response, leaving } of answers) if (leaving) response.destroy();
    for (const load of carried()) if (load.waits()) load.cut();
    live.cutUnsent();
  }, watch).unref();

  const withdrawnError = () => Object.assign(new Error('Droit retiré pendant la demande.'), { code: 'rights_withdrawn' });
  /** Ce qu’une réponse attend ou doit relire avant de partir. */
  async function sendable(request, reader, response) {
    if (request.removals) { // Un retrait peut encore s’ajouter pendant l’attente.
      for (let count = 0; count < request.removals.length;) { count = request.removals.length; await Promise.all(request.removals); }
    }
    if (withdrawn === request.began) return;
    if (request.still && response.statusCode < 400 && !valid(request)) throw withdrawnError();
    if (!reader) return;
    // Un droit a changé pendant cette demande : ce qu’elle a lu avant ne part que si la personne y a toujours droit.
    const reads = response.statusCode < 400 ? asks({ ...request, reader }) : [];
    // Une lecture qui ne dit pas ce qu’elle montre se redemande. Une redirection ne montre rien : le retour d’une connexion par exemple.
    if (!reads.length && response.statusCode < 300 && response.req.method === 'GET') throw withdrawnError();
    const { open, access, barred } = store.standing(reads.length ? reads : [{ boardId: '', ...reader }]);
    if (!open.length || barred.length || reads.some(({ boardId, userId }) => !access[boardId]?.[userId])) {
      throw withdrawnError();
    }
  }
  return {
    /** Change à chaque droit changé : ce qui a été lu avant se relit. `withdrawn` : aux retraits seulement. */
    epoch: () => epoch,
    withdrawn: () => withdrawn,
    /** Joue une demande HTTP (`asking`) ; sa réponse, d’où qu’elle vienne, attend les retraits que la demande a faits. */
    serving(response, work) {
      const request = { began: withdrawn };
      const answer = { response, request, leaving: false };
      const free = opens(response.req.url);
      if (!free) {
        answers.add(answer);
        response.once('close', () => answers.delete(answer));
      }
      const { end, write } = response;
      // Une réponse par morceaux est en route dès le premier ; la route relit ses droits avant chacun.
      response.write = (...args) => { answer.leaving = true; return write.apply(response, args); };
      const leave = args => {
        // Un pod figé après sa lecture se réveille sans bail : un retrait a pu recevoir sa réponse entre-temps.
        if (!free && !pods.alive()) return response.destroy();
        answer.leaving = true;
        return end.apply(response, args);
      };
      response.end = (...args) => {
        response.end = end;
        if (!request.removals && withdrawn === request.began) return leave(args);
        sendable(request, request.reader, response).then(() => leave(args), error => { report(error); response.destroy(); });
        return response;
      };
      return asking(work, request);
    },
    review,
    close() {
      closed = true;
      for (const stop of left) stop();
      clearInterval(watcher);
      clearTimeout(sweeper);
      for (const { reject } of pending.values()) reject(unconfirmed('Ce pod s’arrête.'));
      pending.clear();
    },
  };
}
