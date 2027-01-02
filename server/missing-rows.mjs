/**
 * Complète ce qu’une version d’avant n’écrivait pas encore. Chercher ne retient personne ; écrire prend le verrou de toutes les écritures, et le
 * garderait le temps de parcourir la table : sur une grande base, chaque pod qui démarre arrêterait alors tous les autres, pour ne rien ajouter.
 */
export function fillMissing(db, into, select) {
  if (db.prepare(`SELECT EXISTS (${select}) AS missing`).get().missing) db.exec(`INSERT INTO ${into} ${select}`);
}
