// Sans dépendance : la page lit aussi des modules du serveur qui s’en servent.
/**
 * Ce qu’un travail tient en mémoire appartient à sa transaction, jamais au processus : `transactionState(db, create)` rend un accès
 * qui donne la même valeur pendant toute la transaction en cours, une neuve à la suivante, et undefined hors transaction.
 * Un travail rejoué par une base distante repart lui aussi d’une valeur neuve ; un travail annulé n’en laisse aucune.
 */
const states = new WeakMap(); // Connexion → { current }, car une connexion ne porte qu’une transaction à la fois.
export const stateOf = db => states.get(db) ?? states.set(db, { current: undefined }).get(db);
export function transactionState(db, create) {
  const held = stateOf(db);
  const key = Symbol('état de transaction');
  return () => {
    const { current } = held;
    if (!current) return undefined;
    if (!current.has(key)) current.set(key, create());
    return current.get(key);
  };
}

/** Ce qu’une base distante défait en mémoire avant de rejouer le travail en cours ; un refus ordinaire, lui, garde ce qu’il a compté. */
export function beforeReplay(db, undo) {
  const held = stateOf(db);
  if (held.current) (held.undo ??= []).push(undo);
}
