/**
 * Phrase à trous que la page peut traduire : son modèle français, qui l’identifie, et ses valeurs.
 * Une phrase sans trou reste une simple chaîne. Une page plus ancienne lit toujours `message`, déjà rempli en français.
 */
export class Phrase {
  constructor(template, values) {
    this.template = template;
    this.values = values;
  }

  toString() {
    return this.template.replace(/\{(\w+)\}/gu, (hole, name) => Object.hasOwn(this.values, name) ? String(this.values[name]) : hole);
  }
}

/** `phrase('{label} doit contenir entre 1 et {max} caractères.', { label: phrase('Le nom'), max })`. */
export const phrase = (template, values = {}) => template instanceof Phrase ? template : new Phrase(template, values);

/** Champs d’une réponse : `message` pour tous, `phrase` pour une page qui traduit. */
export const spoken = message => message instanceof Phrase
  ? { message: String(message), phrase: { template: message.template, values: Object.fromEntries(Object.entries(message.values)
    .map(([name, value]) => [name, value instanceof Phrase ? spoken(value).phrase : value])) } }
  : { message };

/** La même, sous le nom `reason` : pourquoi un geste est fermé. */
export const spokenReason = message => {
  const { message: reason, phrase: reasonPhrase } = spoken(message);
  return { reason, ...(reasonPhrase && { reasonPhrase }) };
};
