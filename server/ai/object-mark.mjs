// Un objet né d’une proposition de l’IA se reconnaît à son identifiant : toute version de Canevif le garde, et le schéma ne change pas.
// La marque dit d’où vient l’objet, pas qui l’a écrit : elle ne donne aucun droit.
const prefix = 'ia-';
export const aiObjectId = (unique = crypto.randomUUID()) => `${prefix}${unique}`;
export const isAiObject = id => id.startsWith(prefix);
