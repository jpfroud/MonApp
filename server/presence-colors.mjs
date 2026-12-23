/** Les six premières viennent de l’identifiant, comme dans les commentaires ; les autres servent quand plusieurs personnes tombent sur la même. */
const ownColors = ['#7b4dd8', '#0f8278', '#bb496a', '#4169cc', '#bf711d', '#407536'];
const spareColors = ['#a13fae', '#8a5a2b', '#b83a2e', '#1f7396', '#6b6a12', '#55607a'];

export function presenceColor(id) {
  return ownColors[Number.parseInt(id.slice(0, 4), 16) % ownColors.length] ?? ownColors[0];
}

/** Couleur d’une personne qui arrive : la sienne, ou la première qu’aucune personne présente ne porte. Au-delà de douze, elles se répètent. */
export function freePresenceColor(id, taken) {
  const own = presenceColor(id);
  if (!taken.has(own)) return own;
  return [...ownColors, ...spareColors].find(color => !taken.has(color)) ?? own;
}
