/**
 * Textes de l’interface dans la langue de la personne. La phrase française est écrite dans le code et sert de clé :
 * en français, rien ne se charge et rien ne change ; une phrase sans traduction reste en français.
 * Mode d’emploi : docs/engineering/langues.md. Ce fichier ne dépend de rien, pour servir aussi aux essais Node.
 */
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>;
export type Catalogue = Readonly<Record<string, string | PluralForms>>;

type Holes<S extends string> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Holes<Rest> : never;
type Tags<S extends string> = S extends `${string}<${infer Name}>${infer Rest}` ? (Name extends `/${string}` ? never : Name) | Tags<Rest> : never;
type Value = string | number;
export type Values<S extends string> = [Holes<S>] extends [never] ? [] : [values: Record<Holes<S>, Value>];
export type RichValues<S extends string, Node> = Record<Exclude<Holes<S>, Tags<S>>, Node> & Record<Tags<S>, (inside: Node) => Node>;

/** Langue de la page et format de ses dates et nombres. Fixés avant que l’application se charge : un module peut les lire en se chargeant. */
export let language = 'fr';
export let locale = 'fr-FR';
let texts = new Map<string, string | PluralForms>();
/** À joindre à une demande : le serveur écrit alors ses mots, « Groupe 1 » ou « Étape », dans la langue de la page, et la laisse traduire ses refus. */
export const languageHeader = (): Record<string, string> => ({ 'X-Canevif-Language': language });
let plurals = new Intl.PluralRules('fr');
let sources: Map<string, string[]> | undefined;

/** Les espaces insécables et fines comptent comme des espaces : elles se voient mal dans un catalogue. */
export const textKey = (text: string) => text.normalize('NFC').replace(/[\u00a0\u202f]/gu, ' ');
export const contextKey = (context: string, text: string) => `${textKey(text)} ⟦${context}⟧`;
export const pluralKey = (one: string, other: string) => `${textKey(one)} | ${textKey(other)}`;

export function installTexts(next: { language: string; locale: string; catalogues: readonly Catalogue[] }) {
  language = next.language;
  locale = next.locale;
  texts = new Map(next.catalogues.flatMap(catalogue => Object.entries(catalogue)));
  plurals = new Intl.PluralRules(next.language);
  sources = undefined;
}

export const fill = (text: string, values?: Readonly<Record<string, unknown>>) => values
  ? text.replace(/\{(\w+)\}/gu, (hole, name: string) => Object.hasOwn(values, name) ? String(values[name]) : hole) : text;

function find(key: string, french: string) {
  const found = texts.get(key);
  return typeof found === 'string' ? found : french;
}

/**
 * Phrases françaises dont ce texte affiché peut venir : un nom durable, le même dans toutes les langues. Plusieurs quand
 * la traduction les confond ; aucune si le texte n’est pas une traduction. Une phrase à un trou se relit aussi.
 */
export function frenchSources(text: string): string[] {
  if (language === 'fr') return [textKey(text)];
  if (!sources) {
    sources = new Map();
    for (const [key, translation] of texts) if (typeof translation === 'string') {
      const phrase = key.replace(/ ⟦.*⟧$/u, '');
      sources.set(translation, [...sources.get(translation) ?? [], phrase]);
    }
  }
  const whole = sources.get(text);
  if (whole) return whole;
  return [...sources].flatMap(([translation, phrases]) => {
    const [before, hole, after, ...more] = translation.split(/\{(\w+)\}/u);
    if (!hole || more.length || !(before + after).trim() || text.length <= before.length + after.length || !text.startsWith(before) || !text.endsWith(after)) return [];
    const inside = sources!.get(text.slice(before.length, text.length - after.length)) ?? [];
    return phrases.flatMap(phrase => inside.map(value => fill(phrase, { [hole]: value })));
  });
}

/** Texte brut d’une phrase, trous compris : pour `rich`. */
export const sentence = (french: string) => find(textKey(french), french);

/** `t('Tableau « {name} » archivé', { name })` : les trous sont vérifiés à la compilation. */
export function t<const S extends string>(french: S, ...[values]: Values<S>): string {
  return fill(sentence(french), values);
}

/** Même mot français, sens différents : `tc('verbe', 'Copie')`. Le contexte ne s’affiche jamais. */
export function tc<const S extends string>(context: string, french: S, ...[values]: Values<S>): string {
  return fill(find(contextKey(context, french), french), values);
}

/** `plural(count, 'Un objet reste', '{count} objets restent', { count })` : chaque langue choisit parmi ses propres formes. */
export function plural<const One extends string, const Other extends string>(count: number, one: One, other: Other, ...[values]: Values<`${One}${Other}`>): string {
  const forms = texts.get(pluralKey(one, other));
  const text = typeof forms === 'object' ? shaped(count, plurals.select(count), forms.one, forms.other) ?? forms[plurals.select(count)] ?? forms.other : undefined;
  return fill(text ?? shaped(count, frenchPlurals.select(count), one, other) ?? (frenchPlurals.select(count) === 'one' ? one : other), values);
}
const frenchPlurals = new Intl.PluralRules('fr');
/** Zéro prend le singulier en français : « 1 tableau », qui écrit son nombre en toutes lettres, ne vaut pourtant que pour un. */
const shaped = (count: number, form: string, one?: string, other?: string) =>
  form === 'one' && count !== 1 && other && [...other.matchAll(/\{\w+\}/gu)].some(([hole]) => !one?.includes(hole)) ? other : undefined;

/** Message du serveur. Un serveur d’avant les langues n’envoie que `message` : sa phrase française sert alors de clé. */
export interface ServerPhrase { template: string; values?: Record<string, Value | ServerPhrase> }
function phraseText({ template, values }: ServerPhrase): string {
  return fill(sentence(template), values && Object.fromEntries(Object.entries(values)
    .map(([name, value]) => [name, value !== null && typeof value === 'object' ? phraseText(value) : value])));
}
export function serverText(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const { message, phrase } = body as { message?: unknown; phrase?: ServerPhrase };
  if (phrase && typeof phrase === 'object' && typeof phrase.template === 'string') return phraseText(phrase);
  return typeof message === 'string' ? sentence(message) : undefined;
}
