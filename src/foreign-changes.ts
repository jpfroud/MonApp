/** Dernière écriture d’une autre personne sur chaque objet : de quoi savoir si un geste retenu écraserait son travail. */
export class ForeignChanges {
  #objects = new Map<string, number>();
  /** Avant cette révision, on ignore qui a changé quoi. */
  #known: number;
  #latest: number;

  constructor(revision: number) { this.#known = this.#latest = revision; }

  touch(objectId: string, revision: number) {
    this.#objects.set(objectId, revision);
    this.#latest = revision;
  }

  /** Un instantané ou un trou de révision ne dit pas qui a modifié quoi. */
  reset(revision: number) {
    this.#objects.clear();
    this.#known = this.#latest = revision;
  }

  /** Faux si un instantané reçu depuis empêche de le dire. */
  knows(revision: number) { return revision >= this.#known; }

  /** Une autre personne a-t-elle écrit quoi que ce soit depuis cette révision ? */
  any(revision: number) { return this.#latest > revision; }

  since(objectIds: Iterable<string>, revision: number) {
    if (revision < this.#known) return true;
    for (const id of objectIds) if ((this.#objects.get(id) ?? 0) > revision) return true;
    return false;
  }
}
