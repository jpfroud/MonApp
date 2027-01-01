import { readdirSync, readFileSync } from 'node:fs';
import { Phrase, spoken } from './phrase.mjs';

/**
 * L’anglais d’une phrase française du serveur, pour qui n’a pas de page qui traduise : une commande, un programme qui appelle l’API.
 * Les catalogues sont ceux de la page ; lus une fois, à la première phrase. Une phrase sans traduction reste telle quelle.
 */
const folder = new URL('../src/i18n/en/', import.meta.url);
let texts;
function catalogue() {
  if (texts) return texts;
  texts = new Map();
  // Sans catalogue, un refus part en français : il ne doit jamais manquer.
  try { for (const name of readdirSync(folder)) if (name.endsWith('.json') && name !== 'language.json') {
    for (const [key, text] of Object.entries(JSON.parse(readFileSync(new URL(name, folder), 'utf8')))) texts.set(key, text);
  } } catch (error) { console.error('Canevif English texts:', error.code ?? error.name); }
  return texts;
}
const sentence = text => {
  const found = catalogue().get(text.normalize('NFC').replace(/[\u00a0\u202f]/gu, ' '));
  return typeof found === 'string' ? found : text;
};

export const inEnglish = message => message instanceof Phrase
  ? String(new Phrase(sentence(message.template), Object.fromEntries(Object.entries(message.values).map(([name, value]) => [name, value instanceof Phrase ? inEnglish(value) : value]))))
  : sentence(String(message));

/** Un refus, pour qui l’a demandé : la page traduit elle-même ; un autre programme reçoit la phrase de sa langue. */
export const answered = (message, { language, page }) => page || language === 'fr' ? spoken(message) : { message: inEnglish(message) };
