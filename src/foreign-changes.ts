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

  /** Après une coupure, l’instantané comparé à ce que la page montrait : seuls ces objets-là ont pu changer ailleurs. */
  resume(revision: number, changed: Iterable<string>) {
    for (const id of changed) this.#objects.set(id, revision);
    this.#latest = revision;
  }

  /** Une autre personne a-t-elle écrit quoi que ce soit depuis cette révision ? */
  any(revision: number) { return this.#latest > revision; }

  /** Dernière révision connue de cet objet, ou zéro. */
  last(objectId: string) { return this.#objects.get(objectId) ?? 0; }

  since(objectIds: Iterable<string>, revision: number) {
    if (revision < this.#known) return true;
    for (const id of objectIds) if ((this.#objects.get(id) ?? 0) > revision) return true;
    return false;
  }
}
