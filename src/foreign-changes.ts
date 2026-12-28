/** Dernière écriture d’une autre personne sur chaque objet : de quoi savoir si un geste retenu écraserait son travail. */
export class ForeignChanges {
  #objects = new Map<string, number>();
  /** La même chose, gardée après une reconnexion : au plus tard à cette révision pour ce qui a été manqué. */
  #written = new Map<string, number>();
  /** Avant cette révision, on ignore qui a changé quoi. */
  #known: number;
  #latest: number;

  constructor(revision: number) { this.#known = this.#latest = revision; }

  touch(objectId: string, revision: number) {
    this.#objects.set(objectId, revision);
    this.#written.set(objectId, revision);
    this.#latest = revision;
  }

  /** Changé pendant une coupure, d’après l’instantané reçu à cette révision. */
  miss(objectId: string, revision: number) { this.#written.set(objectId, revision); }

  /** Un instantané ou un trou de révision ne dit pas qui a modifié quoi. */
  reset(revision: number) {
    this.#objects.clear();
    this.#known = this.#latest = revision;
  }

  /** Une autre personne a-t-elle écrit cet objet depuis cette révision, avant, pendant ou après une coupure ? */
  touched(objectId: string, revision: number) { return (this.#written.get(objectId) ?? 0) > revision; }

  /** Une autre personne a-t-elle écrit quoi que ce soit depuis cette révision ? */
  any(revision: number) { return this.#latest > revision; }

  since(objectIds: Iterable<string>, revision: number) {
    if (revision < this.#known) return true;
    for (const id of objectIds) if ((this.#objects.get(id) ?? 0) > revision) return true;
    return false;
  }
}
