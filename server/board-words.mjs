import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Mots que le serveur écrit sur un tableau : ils y restent, dans la langue de la page qui les demande, comme un modèle livré.
 * La page l’annonce par l’en-tête `X-Canevif-Language` ; sans lui, `askedLanguage` (language.mjs) la cherche. Une langue inconnue donne l’anglais.
 * Ce module ne sert qu’au serveur. Un refus ou une explication passe par `phrase.mjs`.
 */
const page = new AsyncLocalStorage();
export const withPageLanguage = (language, work) => page.run(language, work);
/** Pour la confier à un autre fil d’exécution, qui ne la connaît pas. */
export const pageLanguage = () => page.getStore();

const written = {
  groupTitle: { fr: 'Groupe {number}', en: 'Group {number}' },
  authorTitle: { fr: 'Auteur {number}', en: 'Author {number}' },
  unknownAuthor: { fr: 'Attribution indisponible', en: 'Author unavailable' },
  anonymousAuthors: { fr: 'Contributions anonymes', en: 'Anonymous contributions' },
  noTag: { fr: 'Sans étiquette', en: 'No tag' },
  noKeyword: { fr: 'Aucun mot-clé commun', en: 'No shared keyword' },
  step: { fr: 'Étape', en: 'Step' },
  linkedCopy: { fr: 'Copie liée', en: 'Linked copy' },
  publishedArea: { fr: 'Zone publiée', en: 'Published area' },

  question: { fr: 'Question', en: 'Question' },
  answers: { fr: 'Réponses', en: 'Answers' },
  answer: { fr: 'Réponse', en: 'Answer' },
  rating: { fr: 'Note', en: 'Rating' },
  occurrences: { fr: 'Occurrences', en: 'Count' },
  word: { fr: 'Mot', en: 'Word' },
  choice: { fr: 'Choix', en: 'Choice' },
  points: { fr: 'Points', en: 'Points' },
  solution: { fr: 'Solution', en: 'Solution' },
  selections: { fr: 'Sélections', en: 'Selections' },
  average: { fr: 'Moyenne', en: 'Average' },
  minimum: { fr: 'Minimum', en: 'Minimum' },
  maximum: { fr: 'Maximum', en: 'Maximum' },
  correctAnswers: { fr: 'Bonnes réponses', en: 'Correct answers' },
  correctAnswer: { fr: 'Bonne réponse', en: 'Correct answer' },
  totalSelections: { fr: 'Total des sélections', en: 'Total selections' },
  history: { fr: 'Historique', en: 'History' },
  oneOmitted: { fr: '1 libellé supplémentaire omis de la projection.', en: '1 more label isn’t shown.' },
  omitted: { fr: '{count} libellés supplémentaires omis de la projection.', en: '{count} more labels aren’t shown.' },
  historyLimited: { fr: 'La projection historique est limitée à 100 libellés.', en: 'The history shows up to 100 labels.' },
  rowAndColumn: { fr: 'Ligne / colonne', en: 'Row / column' },
  matrixCell: { fr: 'Ligne · {row}\nColonne · {column}\nRéponses · {count}', en: 'Row · {row}\nColumn · {column}\nAnswers · {count}' },
};
const locales = { fr: 'fr-FR', en: 'en-GB' };
const known = () => Object.hasOwn(locales, page.getStore() ?? '') ? page.getStore() : 'en';

/** `boardWord('groupTitle', { number: 2 })`. */
export const boardWord = (name, values = {}) => (written[name][known()] ?? written[name].en)
  .replace(/\{(\w+)\}/gu, (hole, key) => Object.hasOwn(values, key) ? String(values[key]) : hole);
export const boardNumber = (value, options) => new Intl.NumberFormat(locales[known()], options).format(value);
