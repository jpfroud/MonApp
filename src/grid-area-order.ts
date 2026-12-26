/** Post-it dont la place change d’un ordre à l’autre, ajouts et retraits compris ; les autres se suivent toujours. */
function movedIds(seen: readonly string[], wanted: readonly string[]) {
  const position = new Map(seen.map((id, index) => [id, index]));
  const common = wanted.filter(id => position.has(id));
  const chains: { length: number; previous: number }[] = [];
  let last = -1;
  for (const [at, id] of common.entries()) {
    let chain = { length: 1, previous: -1 };
    for (let previous = 0; previous < at; previous += 1) {
      if (position.get(common[previous])! < position.get(id)! && chains[previous].length >= chain.length) {
        chain = { length: chains[previous].length + 1, previous };
      }
    }
    chains.push(chain);
    if (last < 0 || chain.length > chains[last].length) last = at;
  }
  const kept = new Set<string>();
  for (; last >= 0; last = chains[last].previous) kept.add(common[last]);
  return new Set([...seen, ...wanted].filter(id => !kept.has(id)));
}

/**
 * Reporte un changement d’ordre sur la grille telle qu’elle est devenue. Seuls les post-it que ce changement vise bougent,
 * chacun après le même voisin ; ce que d’autres ont ajouté, retiré ou déplacé entre-temps reste.
 */
export function carriedOrder(seen: readonly string[], wanted: readonly string[], now: readonly string[], moved = movedIds(seen, wanted)) {
  const [known, present] = [new Set(seen), new Set(now)];
  const order = now.filter(id => !moved.has(id));
  for (const [at, id] of wanted.entries()) {
    if (!moved.has(id) || known.has(id) && !present.has(id)) continue;
    let after = -1;
    for (let previous = at - 1; previous >= 0 && after < 0; previous -= 1) after = order.indexOf(wanted[previous]);
    order.splice(after + 1, 0, id);
  }
  return order;
}
