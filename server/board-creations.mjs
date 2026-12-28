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
const busy = () => Object.assign(new RequestError(429, 'rate_limited', 'Plusieurs contenus sont déjà en route. Réessayez dans une minute.'), { retryAfter: 2 });

export function createBoardCreations({ desks, lead, told = error => error }) {
  const lines = new Map(); // Compte → { open, jobs } ; l’ordre des comptes est celui des tours.
  let active; // Le compte servi.

  function next() {
    if (active) return;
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
   * `boardId` : le tableau dont on part ; la copie passe derrière les gestes qu’il a déjà reçus.
   */
  return async function creating(member, work) {
    const { userId } = member;
    const line = lines.get(userId) ?? { open: 0, jobs: [] };
    if (line.open >= mostOpen) throw busy();
    line.open++;
    lines.set(userId, line);
    const language = pageLanguage();
    const create = (name, args, boardId) => {
      const { promise, resolve, reject } = Promise.withResolvers();
      const writer = asker() ?? member;
      line.jobs.push(() => askedBy(writer, () => {
        try {
          const start = () => desks.run('creations', 'create', [name, { ...member, language }, desks.parallel, ...args], (error, value) => {
            finished();
            if (error) reject(told(error, boardId, userId)); else resolve(value);
          }, 'loose');
          if (!boardId) return start();
          lead(boardId);
          desks.turn(boardId, start);
        } catch (error) { finished(); reject(error); }
      }));
      next();
      return promise;
    };
    try { return await work(create); }
    finally { if (!--line.open && !line.jobs.length && lines.get(userId) === line) lines.delete(userId); }
  };
}
