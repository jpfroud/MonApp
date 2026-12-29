/**
 * Ce qui, d’un atelier, ne vivait que dans la mémoire du processus qui tient le tableau : la présentation commune, les
 * sous-groupes, la vue retenue et les curseurs masqués. Le pod suivant, ou le même après un redémarrage, reprend l’atelier d’ici.
 *
 * Jamais de contenu privé : la manche privée, les votes et le minuteur ont leurs propres tables, et n’en sortent que par leurs règles.
 * Une ligne contient des identifiants, l’étape montrée, le voile, et les noms donnés aux sous-groupes. Elle s’efface quand l’activité finit,
 * quand le tableau s’archive, ou cinq minutes après que plus personne ne la tient.
 */
export const liveWorkshopKinds = ['presentation', 'breakout', 'follow'];
/** Un onglet coupé sans l’avoir voulu garde sa place ce temps : plus long que la reprise d’un pod tué et les essais de la page. */
export const returnDelay = 30_000;
/** La salle réécrit ses lignes à ce rythme ; une ligne muette depuis `forgotten` n’est à personne. */
export const touchInterval = 60_000;
export const forgotten = 5 * 60_000;

/** Fermetures que la page n’a pas voulues : coupure, tableau qui change de pod, page trop en retard, liaison qu’elle croit morte (src/live-drop.ts). Elle revient d’elle-même. */
const unwanted = new Set([1006, 1012, 1013, 4006]);
export const comesBack = code => unwanted.has(code);

const tabPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
/** L’onglet, tel que la page se nomme elle-même. Il ne prouve rien : il ne sert qu’à distinguer les onglets d’un même compte déjà vérifié. */
export const tabName = values => values.length === 1 && tabPattern.test(values[0]) ? values[0] : undefined;

export const liveWorkshopsSchema = `
  CREATE TABLE IF NOT EXISTS live_workshops (
    board_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('presentation', 'breakout', 'follow')),
    host_id TEXT,
    state TEXT NOT NULL CHECK (length(state) <= 262144),
    touched_at INTEGER NOT NULL,
    PRIMARY KEY (board_id, kind)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS live_workshops_touched ON live_workshops(touched_at);
`;

/** L’heure de PostgreSQL : l’horloge d’un pod n’efface ni n’ignore la ligne d’un autre. */
const clock = "CAST(round(unixepoch('subsec') * 1000) AS INTEGER)";

export function createLiveWorkshops(db) {
  const statement = Object.fromEntries(Object.entries({
    read: `SELECT l.kind, l.host_id AS "hostId", l.state, u.name AS "hostName" FROM live_workshops l LEFT JOIN users u ON u.id = l.host_id
      WHERE l.board_id = ? AND l.touched_at > ${clock} - ${forgotten}`,
    write: `INSERT INTO live_workshops (board_id, kind, host_id, state, touched_at) VALUES (?, ?, ?, ?, ${clock})
      ON CONFLICT (board_id, kind) DO UPDATE SET host_id = excluded.host_id, state = excluded.state, touched_at = excluded.touched_at`,
    has: `SELECT 1 AS found FROM live_workshops WHERE board_id = ? AND kind = ? AND touched_at > ${clock} - ${forgotten}`,
    erase: 'DELETE FROM live_workshops WHERE board_id = ? AND kind = ?',
    name: 'SELECT name FROM users WHERE id = ?',
    discard: 'DELETE FROM live_workshops WHERE board_id = ?',
    sweep: `DELETE FROM live_workshops WHERE touched_at <= ${clock} - ${forgotten}`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));
  return {
    hostName: userId => userId ? statement.name.get(userId)?.name ?? null : null,
    /** { presentation?, breakout?, follow? } : chacun { hostId, hostName, …état }, ou null pour une ligne illisible. */
    read(boardId) {
      const found = {};
      for (const { kind, hostId, hostName, state } of statement.read.all(boardId)) {
        try { found[kind] = { ...JSON.parse(state), hostId, hostName }; } catch { found[kind] = null; }
      }
      return found;
    },
    has: (boardId, kind) => Boolean(statement.has.get(boardId, kind)),
    /** `kept` : { hostId, …état }, ou null une fois l’activité finie. */
    write(boardId, kind, kept) {
      if (!kept) return void statement.erase.run(boardId, kind);
      const { hostId = null, ...state } = kept;
      statement.write.run(boardId, kind, hostId, JSON.stringify(state));
    },
    discard(boardId) { statement.discard.run(boardId); },
    sweep() { statement.sweep.run(); },
  };
}

/** Essais d’une écriture après la fermeture de sa salle. */
const orphanRetries = 30;

/**
 * Enregistre l’état de chaque atelier : une écriture à la fois par activité, la dernière version seulement. `then(kept)` suit la première
 * écriture qui porte cette version ou une plus récente, et reçoit ce qui est alors en base : des changements sans fin ne la retardent pas.
 */
export function createWorkshopKeeper({ save, alive = () => true, onError = () => false, retryDelay = 1_000,
  report = error => console.error('Canevif live workshop:', error.code ?? error.name) }) {
  const boards = new Map(); // Tableau → activité → { wanted, saved, saving, timer, then }.
  const settled = lane => !lane.saving && lane.wanted === lane.saved;
  function forget(boardId) {
    const lanes = boards.get(boardId);
    for (const [kind, lane] of lanes ?? []) if (settled(lane)) lanes.delete(kind);
    if (!lanes?.size) boards.delete(boardId);
  }
  function drop(boardId, kind) {
    const lanes = boards.get(boardId);
    clearTimeout(lanes?.get(kind)?.timer);
    lanes?.delete(kind);
    if (!lanes?.size) boards.delete(boardId);
  }
  /** Une annonce qui échoue ne prive pas les suivantes. */
  function announce(lane, boardId) {
    const ready = lane.then.filter(({ version }) => version <= lane.savedVersion);
    lane.then = lane.then.filter(({ version }) => version > lane.savedVersion);
    if (!alive(boardId)) return;
    const kept = ready.length ? JSON.parse(lane.saved) : undefined;
    for (const { then } of ready) try { then(kept); } catch (error) { report(error); }
  }
  function advance(boardId, kind, lane) {
    if (lane.saving || lane.timer) return;
    if (lane.wanted === lane.saved && !lane.again) {
      lane.savedVersion = lane.version; // Redemandé pendant son écriture, le même état n’en attend pas une autre.
      announce(lane, boardId);
      if (!alive(boardId)) forget(boardId);
      return;
    }
    const text = lane.wanted;
    const { version } = lane;
    Object.assign(lane, { saving: true, again: false });
    save(boardId, kind, JSON.parse(text), error => {
      lane.saving = false;
      if (boards.get(boardId)?.get(kind) !== lane) return;
      if (!error) {
        Object.assign(lane, { saved: text, savedVersion: version });
        if (lane.wanted !== text) announce(lane, boardId);
      }
      // Bail perdu : ce pod n’a plus rien à y dire. Salle fermée : une pause pas encore enregistrée s’essaie encore un peu.
      else if (onError(boardId, error) || (!alive(boardId) && ++lane.orphaned > orphanRetries)) return drop(boardId, kind);
      else {
        // L’écriture a pu passer sans que sa réponse arrive : ce que la base garde n’est plus connu.
        lane.saved = undefined;
        lane.timer = setTimeout(() => { lane.timer = undefined; advance(boardId, kind, lane); }, retryDelay).unref();
        return;
      }
      advance(boardId, kind, lane);
    });
  }
  return {
    /** `kept` : ce que la base doit garder, ou null une fois l’activité finie. */
    keep(boardId, kind, kept, then) {
      const lanes = boards.get(boardId) ?? new Map();
      boards.set(boardId, lanes);
      const lane = lanes.get(kind) ?? { wanted: undefined, saved: undefined, version: 0, savedVersion: 0, orphaned: 0, saving: false, timer: undefined, then: [] };
      lanes.set(kind, lane);
      lane.wanted = JSON.stringify(kept ?? null);
      lane.version++;
      lane.orphaned = 0;
      if (!lane.saving && lane.wanted === lane.saved) lane.savedVersion = lane.version;
      if (then) lane.then.push({ version: lane.version, then });
      advance(boardId, kind, lane);
    },
    /** Quand ce qui est déjà demandé est enregistré ; aussitôt si rien n’attend. */
    settled(boardId, kind, then) {
      const lane = boards.get(boardId)?.get(kind);
      if (!lane || settled(lane)) then(lane?.saved && JSON.parse(lane.saved)); else lane.then.push({ version: lane.version, then });
    },
    /** L’état repris d’un autre pod est déjà en base. */
    adopt(boardId, kind, kept) {
      const lanes = boards.get(boardId) ?? new Map();
      boards.set(boardId, lanes);
      const text = JSON.stringify(kept);
      lanes.set(kind, { wanted: text, saved: text, version: 0, savedVersion: 0, orphaned: 0, saving: false, timer: undefined, then: [] });
    },
    /**
     * Réécrit en entier ce que la base garde : l’atelier vit encore. Une ligne effacée pendant une longue coupure revient ainsi, et un autre pod
     * ne croit pas fini un atelier en cours.
     */
    refresh(boardId) {
      for (const [kind, lane] of boards.get(boardId) ?? []) {
        if (!settled(lane) || lane.saved === undefined || lane.saved === 'null') continue;
        lane.again = true;
        advance(boardId, kind, lane);
      }
    },
    /** Ce qui n’est pas encore en base l’emporte sur ce qu’une nouvelle salle vient d’y lire. */
    pending(boardId, kind) {
      const lane = boards.get(boardId)?.get(kind);
      return lane && !settled(lane) ? { kept: JSON.parse(lane.wanted) } : undefined;
    },
    busy: (boardId, kind) => [...boards.get(boardId) ?? []].some(([name, lane]) => (kind === undefined || name === kind) && !settled(lane)),
    /** Un atelier y est enregistré : sa ligne se réécrit de temps en temps. */
    holds: boardId => [...boards.get(boardId)?.values() ?? []].some(({ saved }) => saved !== undefined && saved !== 'null'),
    forget,
    /** Un autre pod a tenu le tableau : la base seule fait foi. */
    abandon(boardId) { for (const kind of [...boards.get(boardId)?.keys() ?? []]) drop(boardId, kind); },
    close() {
      for (const lanes of boards.values()) for (const { timer } of lanes.values()) clearTimeout(timer);
      boards.clear();
    },
  };
}
