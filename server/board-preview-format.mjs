/** Champs propres à chaque objet ; les autres forment son aspect, partagé par ses semblables. */
const ownFields = ['text', 'url', 'fromId', 'toId', 'mindMapParentId', 'frameParentId'];

/** Écriture compacte d’une miniature : chaque aspect une seule fois, puis `[aspect, x, y, identifiant, champs propres]` par objet. */
export function packPreview(objects) {
  const styles = [];
  const ranks = new Map();
  const rows = objects.map(({ id, x, y, points, ...object }) => {
    const own = Object.fromEntries(ownFields.filter(field => object[field] !== undefined).map(field => [field, object[field]]));
    if (points) own.points = points.flatMap(point => [point.x, point.y]);
    for (const field of ownFields) delete object[field];
    const key = JSON.stringify(object);
    if (!ranks.has(key)) ranks.set(key, styles.push(object) - 1);
    return [ranks.get(key), x, y, id, ...(Object.keys(own).length ? [own] : [])];
  });
  return { styles, objects: rows };
}

export function unpackPreview({ styles, objects }) {
  return objects.map(([style, x, y, id, { points, ...own } = {}]) => ({ ...styles[style], ...own, id, x, y,
    ...(points && { points: Array.from({ length: points.length / 2 }, (_, index) => ({ x: points[index * 2], y: points[index * 2 + 1] })) }) }));
}
