/**
 * À un seul pod : une réponse longue à partir, vers un réseau lent ou un client qui ne lit plus, relit son droit au fil de l’envoi et s’arrête s’il
 * n’est plus là. Le contenu date d’avant le retrait, mais la suite ne part pas. À plusieurs pods, pod-rights.mjs le fait au retrait même.
 *
 * Seules les réponses encore en route au bout d’une demi-période coûtent quelque chose : deux questions à la base au plus pour toutes, une pour les
 * comptes et une pour les visites, chaque droit n’y figurant qu’une fois.
 */
import { asking, unasked } from './asker.mjs';
import { visitHolds } from './visitor-links.mjs';

export function createLastingAnswers({ store, every = 1000, report = error => console.error('Canevif lasting answers:', error.code ?? error.name) }) {
  const answers = new Set(); // { response, request, since }
  let timer;

  /** Au nom de qui part cette réponse, pour chaque tableau montré ; sans tableau annoncé, sa session suffit. */
  const asked = ({ request: { reader, reads } }) => reader ? (reads?.length ? reads : [{ boardId: '' }]).map(read => ({ ...reader, ...read })) : [];
  const nameOf = ({ boardId, userId, sessionHash, principal }) => JSON.stringify([boardId, userId, sessionHash, principal]);
  const visitOf = ({ sessionHash, linkId, scope, comments }) => JSON.stringify([sessionHash, linkId, scope, comments]);
  /** Coupe les réponses dont un droit n’est plus là. Une base muette un instant ne coupe personne : la question revient. */
  function judge(late, rights, name, missing) {
    const lines = new Map(late.flatMap(answer => rights(answer).map(right => [name(right), right])));
    if (!lines.size) return;
    try {
      const lost = new Set(missing([...lines.values()]).map(name));
      for (const answer of late) if (rights(answer).some(right => lost.has(name(right)))) answer.response.destroy();
    } catch (error) { report(error); }
  }
  function review() {
    timer = undefined;
    const late = [...answers].filter(({ response, since }) => response.statusCode < 400 && performance.now() - since >= every / 2);
    judge(late, asked, nameOf, reads => {
      const { open, access, barred } = store.standing(reads);
      const [alive, shut] = [new Set(open), new Set(barred)];
      return reads.filter((read, rank) => !alive.has(read.sessionHash) || shut.has(rank) || read.boardId && !access[read.boardId]?.[read.userId]);
    });
    judge(late, ({ request: { visit } }) => visit ? [visit] : [], visitOf, visits => {
      const states = store.visitorLinks.liveStates(visits);
      return visits.filter((visit, rank) => !visitHolds(states[rank], visit));
    });
    plan();
  }
  // Hors de toute demande : la minuterie n’en retient aucune.
  function plan() { if (answers.size) timer ??= unasked(() => setTimeout(review, every).unref()); }

  return {
    serving(response, work) {
      const request = {};
      const { write, end } = response;
      let leaving = false;
      const leave = () => {
        // Le client est parti avant sa réponse : « close » est déjà passé et ne reviendra pas.
        if (leaving || response.destroyed) return;
        leaving = true;
        const answer = { response, request, since: performance.now() };
        answers.add(answer);
        response.once('close', () => answers.delete(answer));
        plan();
      };
      response.write = (...args) => { leave(); return write.apply(response, args); };
      response.end = (...args) => { leave(); return end.apply(response, args); };
      return asking(work, request);
    },
    /** Pour les essais : les réponses suivies. */
    size: () => answers.size,
    close() { clearTimeout(timer); answers.clear(); },
  };
}
