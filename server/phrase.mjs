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

  /** Oubliée dans une réponse, elle reste une phrase française et non un objet. */
  toJSON() { return String(this); }
}

/** `phrase('{label} doit contenir entre 1 et {max} caractères.', { label: phrase('Le nom'), max })`. */
export const phrase = (template, values = {}) => template instanceof Phrase ? template : new Phrase(template, values);

/** Le mot reçu en argument, à placer dans une phrase : `phrase('{label} est vide.', { label: named(label) })`. Il se traduit à part. */
export const named = label => label instanceof Phrase ? label : new Phrase(label, {});

let speak = String;
/** La page y met sa traduction : un module qu’elle partage avec le serveur parle alors la langue de la personne. Le serveur, lui, reste en français. */
export const speakWith = translate => { speak = translate; };
/** Une phrase dite tout de suite, par un module que la page emploie aussi. */
export const say = message => speak(message);

/** Refus d’un module partagé avec la page : `message` se lit partout, `spoken` garde la phrase et ses valeurs pour la réponse du serveur. */
export const spokenError = (message, Kind = Error) => Object.assign(new Kind(say(message)), { spoken: message });

/** Champs d’une réponse : `message` pour tous, `phrase` pour une page qui traduit. */
export const spoken = message => message instanceof Phrase
  ? { message: String(message), phrase: { template: message.template, values: Object.fromEntries(Object.entries(message.values)
    .map(([name, value]) => [name, value instanceof Phrase ? spoken(value).phrase : value])) } }
  : { message };

/** L’inverse de `spoken`, pour une réponse venue d’un autre fil d’exécution du serveur. */
export const heard = ({ message, phrase: sent }) => sent ? phrase(sent.template, Object.fromEntries(Object.entries(sent.values)
  .map(([name, value]) => [name, typeof value === 'object' ? heard({ phrase: value }) : value]))) : message;

/** La même, sous le nom `reason` : pourquoi un geste est fermé. */
export const spokenReason = message => {
  const { message: reason, phrase: reasonPhrase } = spoken(message);
  return { reason, ...(reasonPhrase && { reasonPhrase }) };
};
