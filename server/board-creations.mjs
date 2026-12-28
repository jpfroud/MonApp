/**
 * Créer un tableau déjà rempli — importer, dupliquer, rouvrir une version, reprendre un tableau de Mural — peut occuper la base une seconde.
 * Un poste s’en charge (board-desks.mjs), un seul à la fois pour tout ce pod, par parts courtes : le contenu s’enregistre dans un tableau caché,
 * qui paraît d’un coup, droits relus. Le fil principal n’attend donc jamais la création, seulement la part en cours si lui aussi écrit.
 * Chaque compte a son tour ; ses autres demandes passent après celles de ses voisins.
 * Sans poste, chacune se joue sur place, à son tour.
 */
import { asker, askedBy } from './asker.mjs';
import { pageLanguage } from './board-words.mjs';
import { RequestError } from './validation.mjs';

/** Demandes d’un compte en route, corps compris : au-delà, leurs contenus rempliraient la mémoire. */
const mostOpen = 4;
/** Corps gardés en mémoire pour ce pod, tous comptes réunis. */
const mostBytes = 160 * 1024 * 1024;
const largestBody = 16 * 1024 * 1024;
const accountBytes = 2 * largestBody;
/** Une demande aussi légère ne compte pas : de gros envois ne la font jamais refuser. */
const lightBody = 64 * 1024;
const stopping = () => Object.assign(new RequestError(503, 'service_stopping', 'Le service redémarre. Réessayez dans un instant.'), { retryAfter: 2 });
const busy = () => Object.assign(new RequestError(429, 'rate_limited', 'Plusieurs contenus sont déjà en route. Réessayez dans une minute.'), { retryAfter: 2 });

export function createBoardCreations({ desks, lead, told = error => error }) {
  const lines = new Map(); // Compte → { open, jobs } ; l’ordre des comptes est celui des tours.
  let closed = false;
  let held = 0;
  let active; // Le compte servi.

  function next() {
    if (active || closed) return;
    for (const [userId, line] of lines) {
      const job = line.jobs.shift();
      if (!job) continue;
      active = userId;
      job();
      return;
    }
  }
  function finished() {
    // Qui vient d’être servi passe derrière les autres.
    const line = lines.get(active);
    if (line) { lines.delete(active); lines.set(active, line); }
    active = undefined;
    next();
  }

  /**
   * Prend une place avant même de lire le corps de la demande. `work(create)` ; `create(name, args, boardId)` rend la réponse du poste.
   * `demand` : { request, response } ; une page partie retire son travail s’il attend encore, et un corps sans taille compte pour le plus grand.
   * `boardId` : le tableau dont on part ; la copie passe derrière les gestes qu’il a déjà reçus.
   */
  async function creating(member, { request, response }, work) {
    const { userId } = member;
    const line = lines.get(userId) ?? { open: 0, bytes: 0, jobs: [] };
    const { 'content-length': announced, 'transfer-encoding': unsized } = request?.headers ?? {};
    const size = Math.min(largestBody, unsized ? largestBody : Number(announced ?? 0));
    const weight = size <= lightBody ? 0 : size;
    if (line.open >= mostOpen || weight && (line.bytes + weight > accountBytes || held + weight > mostBytes)) throw busy();
    held += weight;
    line.bytes += weight;
    line.open++;
    lines.set(userId, line);
    const language = pageLanguage();
    const create = (name, args, boardId) => {
      const { promise, resolve, reject } = Promise.withResolvers();
      const writer = asker() ?? member;
      const leave = error => {
        const rank = line.jobs.indexOf(job);
        if (rank < 0) return; // Déjà parti : il va à son terme.
        line.jobs.splice(rank, 1);
        reject(error);
      };
      const gone = () => leave(new DOMException('La demande est terminée.', 'AbortError'));
      const job = () => askedBy(writer, () => {
        response?.off('close', gone);
        try {
          const start = () => desks.run('creations', 'create', [name, { ...member, language }, desks.parallel, ...args], (error, value) => {
            finished();
            if (error) reject(told(error, boardId, userId)); else resolve(value);
          }, 'loose');
          if (!boardId) return start();
          lead(boardId);
          desks.turn(boardId, start);
        } catch (error) { finished(); reject(error); }
      });
      job.leave = leave;
      line.jobs.push(job);
      response?.once('close', gone);
      if (closed) leave(stopping()); else if (response?.destroyed) gone(); else next();
      return promise;
    };
    try { return await work(create); }
    finally { held -= weight; line.bytes -= weight; if (!--line.open && !line.jobs.length && lines.get(userId) === line) lines.delete(userId); }
  }
  /** À l’arrêt, ce qui attend encore ne part plus. */
  creating.close = () => {
    closed = true;
    for (const { jobs } of [...lines.values()]) for (const { leave } of [...jobs]) leave(stopping());
  };
  return creating;
}
