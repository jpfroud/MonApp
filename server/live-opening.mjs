import { originCanvasBounds } from './board-canvas-bounds.mjs';
import { encodeLiveScene } from './live-snapshot.mjs';
import { workshopToolsProjection } from './workshop-tools.mjs';

export const copiesTables = ({ richCopy, richTextFeatures }) => Boolean(richCopy && richTextFeatures.cellLists && richTextFeatures.cellLinks);

/** Tout ce qu’un contenu complet demande encore à la base, selon ce que la page sait lire. `client` : une connexion, ou ce qu’elle demande. */
export function openingExtras(store, boardId, client, { revision, objects }) {
  const bounds = () => { const read = store.boardCanvasBounds.read(boardId); return client.canvasCenter ? read : originCanvasBounds(read); };
  return {
    ...(client.canvasBounds && { canvasBounds: bounds() }),
    ...(client.boardSettings && { boardSettings: store.boardSettings.read(boardId) }),
    ...(client.textBackgrounds && { textBackgrounds: store.textBackgroundsForSnapshot(boardId, revision, objects) }),
    ...(client.outlineCovers && { outlineCovers: store.presentationOutline.covers(boardId) }),
    ...(client.workshopTools && { workshopTools: workshopToolsProjection(store.workshopTools.read(boardId), client.workshopShapeTools, client.participantTools) }),
    ...(client.noteEditors && { noteEditorBadges: store.hasNoteLastEditorBadges(boardId) }),
    ...(client.richTextSupported && { textFormats: store.boardTextFormatsForSnapshot(boardId, objects, client.richTextFeatures) }),
    ...(client.richTextFeatures.cells && { tableTextFormats: store.boardTableTextFormatsForSnapshot(boardId, objects) }),
    // Les colonnes de tous les tableaux, et non du seul tableau choisi : une copie doit pouvoir les emporter sans attendre.
    ...(copiesTables(client) && { tableLayouts: store.boardTableLayoutsForSnapshot(boardId, objects) }),
  };
}

const opened = ['canvasBounds', 'canvasCenter', 'boardSettings', 'textBackgrounds', 'outlineCovers', 'workshopTools', 'workshopShapeTools', 'participantTools',
  'noteEditors', 'richTextSupported', 'richTextFeatures', 'richCopy'];
/** Ce qu’un poste doit savoir de la connexion qui s’ouvre. */
export const openingRequest = client => Object.fromEntries(opened.map(name => [name, client[name]]));

/**
 * L’arrivée d’une personne, lue d’un trait : sa session, son accès, le tableau et ses suppléments. Rien ne s’y écrit entre deux lectures
 * (board-desks.mjs). `known` : révision dont le fil principal garde déjà les objets.
 */
function readOpening(store, boardId, { userId, sessionHash, principal, request, known }, extrasFor, time) {
  if (store.sessionInfo(sessionHash, time)?.user.id !== userId) return { ended: true };
  const { snapshot, ssoLease } = store.organizationSsoActive ? store.liveAdmission(boardId, principal)
    : { snapshot: store.snapshot(boardId, userId, { includeWorkshopTimer: true }) };
  const extras = extrasFor(request, snapshot);
  const animator = store.canFacilitate(boardId, userId);
  const { objects, ...metadata } = snapshot;
  // En octets : le fil principal les envoie tels quels à chaque page, au lieu de les encoder pour chacune.
  return { snapshot: metadata, scene: known === snapshot.revision ? undefined : Buffer.from(encodeLiveScene(objects)), extras, ssoLease, animator };
}

/**
 * Des arrivées simultanées. Session, accès et contenu se lisent pour chacun ; ce qui ne dépend que des objets et de ce que la page sait
 * lire ne se lit qu’une fois, et les objets encodés ne voyagent qu’une fois. Un refus ne retient pas les autres.
 */
export function readOpenings(store, boardId, asks) {
  const shared = new Map(); // Objets lus → ce que la page sait lire → suppléments.
  const extrasFor = (request, snapshot) => {
    const kinds = shared.get(snapshot.objects) ?? new Map();
    shared.set(snapshot.objects, kinds);
    const kind = JSON.stringify(request);
    if (!kinds.has(kind)) kinds.set(kind, openingExtras(store, boardId, request, snapshot));
    return kinds.get(kind);
  };
  const time = Date.now();
  let sent;
  const read = ask => {
    try {
      const value = readOpening(store, boardId, { ...ask, known: sent ?? ask.known }, extrasFor, time);
      if (value.scene !== undefined) sent = value.snapshot.revision;
      return { ok: true, value };
    } catch (error) { return { ok: false, error }; }
  };
  let workshops;
  return store.readTogether({ kind: 'arrivals' }, { boardId, asks }, () => {
    shared.clear(); // Une base distante peut rejouer ce travail.
    sent = undefined;
    // Une salle neuve reprend l’atelier que le pod précédent, ou celui-ci avant un redémarrage, y menait.
    workshops = asks.some(ask => ask.workshops) ? store.liveWorkshops.read(boardId) : undefined;
    return asks.map(read).map(outcome => outcome.ok && workshops ? { ...outcome, value: { ...outcome.value, workshops } } : outcome);
  });
}

/** Les sessions de demandes d’ouverture arrivées ensemble. Chacune se relit avec le tableau (readOpenings) : celle-ci dit seulement qui frappe. */
export function readSessions(store, _boardId, hashes) {
  const time = Date.now();
  return store.readTogether({ kind: 'sessions' }, { hashes }, () => hashes.map(hash => store.sessionInfo(hash, time)));
}
/** `readSession(hash, done)` : pendant qu’un travail lit des sessions, les suivantes attendent et partent ensemble. */
export function createSessionReads(desks, most = 100) {
  const waiting = [];
  let asked = false;
  function next() {
    let taken;
    asked = true;
    desks.run('', 'sessions', () => {
      taken = waiting.splice(0, most);
      asked = waiting.length > 0;
      if (asked) queueMicrotask(next); // Pas ici : ce poste n’est pas encore marqué occupé.
      return [taken.map(({ hash }) => hash)];
    }, (error, sessions) => {
      for (const [index, { done }] of taken.entries()) {
        try { done(error, sessions?.[index]); } catch (thrown) { console.error('Canevif live upgrade:', thrown.code ?? thrown.name); }
      }
    }, 'loose');
  }
  return (hash, done) => {
    waiting.push({ hash, done });
    if (!asked) next();
  };
}

/** Au plus autant d’arrivées dans un travail : assez pour une réunion qui commence, sans garder un poste longtemps. */
const together = 8;
/** `open(boardId, ask, done)` : `ask` rend la demande au départ du travail, ou lève un refus ; `done(error, opened)` reçoit la réponse. */
export function createOpenings(desks) {
  const waiting = new Map();
  return function open(boardId, ask, done) {
    const line = waiting.get(boardId) ?? [];
    waiting.set(boardId, line);
    line.push({ ask, done });
    const taken = [];
    const depart = () => {
      const asks = [];
      while (line.length && asks.length < together) {
        const entry = line.shift();
        try { asks.push(entry.ask()); taken.push(entry); } catch (error) { entry.done(error); }
      }
      if (!line.length && waiting.get(boardId) === line) waiting.delete(boardId);
      if (!asks.length) throw new URIError('empty'); // Un travail parti plus tôt a tout pris.
      return [asks];
    };
    desks.run(boardId, 'openings', depart, (error, outcomes) => {
      const bytes = outcomes?.find(({ value }) => value?.scene !== undefined)?.value.scene;
      const scene = bytes && Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength); // Un poste rend un simple tableau d’octets.
      const broken = [];
      for (const [index, entry] of taken.entries()) {
        const outcome = outcomes?.[index];
        // Une arrivée qui échoue en entrant ne prive pas les autres de leur réponse.
        try {
          if (error || !outcome.ok) entry.done(error ?? outcome.error);
          else entry.done(undefined, { ...outcome.value, scene });
        } catch (thrown) { broken.push(thrown); }
      }
      if (broken.length) throw broken[0]; // Le journal du serveur la garde (board-desks.mjs).
    }, 'read');
  };
}
