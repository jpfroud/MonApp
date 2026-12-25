/**
 * Annonces entre pods (lot 44, étape D1).
 *
 * Écrire : `store.tellPods(kind, subject, detail)`, dans la transaction du changement. L’annonce existe si et seulement si le changement est
 * enregistré. Elle porte des identifiants, jamais un contenu, un nom, une adresse ni un jeton : chaque pod relit lui-même ce qu’elle désigne.
 *
 * Lire : `pods.news.on(kind, ({ subject, detail }) => …)`. Un signal PostgreSQL, parti après l’enregistrement, réveille les autres pods ; s’il
 * se perd, chacun relit toutes les 2 s. Une annonce enregistrée arrive au moins une fois à chaque autre pod en vie, sans ordre garanti entre
 * deux tableaux. Un pod ne reçoit pas les siennes.
 * `pods.news.onMissed(() => …)` : ce pod a pu en manquer (base injoignable longtemps, bail perdu). Tout ce qu’il gardait en mémoire se relit.
 */

export const newsRelay = 2000;
/** Une annonce s’efface au-delà ; un pod resté sans lire plus de la moitié de ce temps considère qu’il en a manqué. */
export const newsLife = 600_000;
/** Annonces lues d’un coup ; les suivantes viennent aussitôt après. */
export const newsPage = 2000;

/** Côté fil principal : distribue ce que lit le fil du bail. Un abonné qui échoue n’empêche pas les autres. */
export function createPodNews({ report = error => console.error('Canevif pod news:', error.code ?? error.name) } = {}) {
  const listeners = new Map();
  const missed = new Set();
  const tell = (among, ...args) => { for (const listener of [...among ?? []]) try { listener(...args); } catch (error) { report(error); } };
  const kept = (among, listener) => { among.add(listener); return () => among.delete(listener); };
  return {
    on(kind, listener) {
      if (!listeners.has(kind)) listeners.set(kind, new Set());
      return kept(listeners.get(kind), listener);
    },
    onMissed: listener => kept(missed, listener),
    deliver(news) { for (const { kind, subject, detail } of news) tell(listeners.get(kind), { subject, detail }); },
    miss() { tell(missed); },
  };
}

/**
 * Côté fil du bail : ne manque aucune annonce, quel que soit l’ordre des enregistrements. Une transaction encore invisible à une lecture porte un
 * numéro au moins égal au `xmin` de cette lecture : la suivante repart de là et écarte ce qu’elle a déjà rendu.
 */
export function createNewsReader({ now = () => performance.now() } = {}) {
  let from;
  let seen = new Map(); // Rang → numéro de sa transaction, pour ce qui peut encore reparaître.
  let readAt;
  // La borne et les lignes viennent d’une seule instruction, donc du même instantané.
  const start = `SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS xmin, (SELECT coalesce(json_agg(json_build_object('rank', rank::text, 'xact', xact::text)), '[]')
    FROM cv_news WHERE xact >= pg_snapshot_xmin(pg_current_snapshot())) AS found`;
  const next = `SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS xmin, (SELECT coalesce(json_agg(json_build_object('rank', rank::text, 'xact', xact::text, 'pod', pod::text,
    'kind', kind, 'subject', subject, 'detail', detail) ORDER BY rank), '[]')
    FROM (SELECT * FROM cv_news WHERE xact >= $1::text::xid8 AND rank <> ALL ($2::bigint[]) ORDER BY rank LIMIT ${newsPage}) AS unread) AS found`;
  return {
    /** Tout est à relire : la prochaine lecture prend un nouveau départ. */
    restart() { from = undefined; },
    /** `query(text, values)` rend des lignes. `own` : le numéro de ce pod. `more` : la page est pleine, d’autres annonces attendent. */
    async read(query, own) {
      const asked = now();
      const first = from === undefined;
      if (first) seen = new Map();
      const missed = !first && asked - readAt > newsLife / 2;
      const [{ xmin, found }] = first ? await query(start) : await query(next, [from, [...seen.keys()]]);
      const more = !first && found.length === newsPage;
      for (const { rank, xact } of found) seen.set(rank, xact);
      // Une page pleine ne dit rien de la suite : la borne n’avance qu’une fois tout lu.
      if (!more) {
        from = xmin;
        for (const [rank, xact] of seen) if (BigInt(xact) < BigInt(xmin)) seen.delete(rank);
      }
      readAt = asked;
      const news = first ? [] : found.filter(({ pod }) => pod !== String(own));
      return { news: news.map(({ kind, subject, detail }) => ({ kind, subject, detail })), missed, more };
    },
  };
}
