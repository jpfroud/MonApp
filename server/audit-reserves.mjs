/** Lignes gardées par réserve et par espace ou annuaire. */
export const auditRetention = 10_000;
/** Compter une réserve pleine coûte quelques millisecondes : l’effacement attend quelques écritures, la lecture ignore déjà ce qui dépasse. */
const writesBetweenTrims = 100;

/**
 * Un journal partagé en réserves : répéter une action ne chasse que les actions de sa réserve.
 * `reserves` nomme les types de chaque réserve ; la dernière, sans liste, reçoit tout le reste, types inconnus compris.
 */
export function createAuditReserves(db, { table, scope, reserves }) {
  const quoted = types => types.map(type => `'${type}'`).join(', ');
  const named = reserves.flat();
  const conditions = [...reserves.map(types => `type IN (${quoted(types)})`), `type NOT IN (${quoted(named)})`];
  const boundaries = conditions.map(condition => db.prepare(
    `SELECT ordinal FROM ${table} WHERE ${scope} = ? AND ${condition} ORDER BY ordinal DESC LIMIT 1 OFFSET ${auditRetention - 1}`));
  const trims = conditions.map(condition => db.prepare(`DELETE FROM ${table} WHERE ${scope} = ? AND ordinal < ? AND ${condition}`));
  const countdown = new Map();
  const reserveOf = type => { const index = reserves.findIndex(types => types.includes(type)); return index < 0 ? reserves.length : index; };
  const floor = (scopeId, index) => boundaries[index].get(scopeId)?.ordinal ?? 0;

  return {
    /** Première ligne gardée de chaque réserve ; 0 tant qu’elle n’est pas pleine. */
    floors: scopeId => conditions.map((_, index) => floor(scopeId, index)),
    reserveOf,
    /** Le plus ancien rang gardé pour une ligne, en SQL, à partir de paramètres nommés @floor0, @floor1… */
    floorSql: `CASE ${conditions.slice(0, -1).map((condition, index) => `WHEN ${condition} THEN @floor${index}`).join(' ')} ELSE @floor${reserves.length} END`,
    /** Après chaque écriture. La première d’un démarrage efface toujours : un arrêt n’allonge pas le journal. */
    trim(scopeId, type) {
      const index = reserveOf(type);
      const key = `${index}:${scopeId}`;
      const left = countdown.get(key) ?? 0;
      if (left > 0) { countdown.set(key, left - 1); return; }
      countdown.set(key, writesBetweenTrims - 1);
      const first = floor(scopeId, index);
      if (first) trims[index].run(scopeId, first);
    },
  };
}
