/** Taille d’un post-it neuf et proportions du format rectangulaire : une seule règle pour la page et le serveur. */
export const newStickySide = 160;
export const stickyRectangleRatio = 5 / 3;

/** Style de l’objet entier que « Vider le contenu » remet à zéro. Le papier, le contour et la forme restent. */
export const stickyLookStyles = ['fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor'];

/** Chaque post-it garde son format : carré, rond ou rectangulaire. */
export function originalStickySize({ shape, w, h }) {
  return { w: shape === 'ellipse' || w === h ? newStickySide : Math.round(newStickySide * stickyRectangleRatio), h: newStickySide };
}

export function stickyLook(object, sized) {
  return { ...(sized && { w: object.w, h: object.h }), ...Object.fromEntries(stickyLookStyles.map(field => [field, object[field] ?? null])) };
}

/** Changer un style puis l’annuler écrit sa valeur ordinaire là où il n’y en avait pas : le post-it se lit pareil. */
const ordinary = { fontWeight: 'normal', fontStyle: 'normal', textAlign: 'center', textColor: '#29263d' };
export const seenStickyLook = look => Object.fromEntries(Object.entries(look).map(([field, value]) => [field, value ?? ordinary[field] ?? null]));

/** Taille et style d’un post-it vidé ; sans dimensions observées, la taille ne change pas. */
export function originalStickyLook(look, shape) {
  return stickyLook('w' in look ? originalStickySize({ shape, w: look.w, h: look.h }) : {}, 'w' in look);
}
