import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { wholeScene } from './content-library.mjs';
import { sceneBounds } from './shape-rotation.mjs';
import { templateCategories, templateLimits } from './template-categories.mjs';
import { boardBackgroundInput } from './board-appearance.mjs';
import { parseTableText, serializeTableText } from './table-text.mjs';
import { nameText, requiredText } from './validation.mjs';

/** Un fichier par modèle : une archive de tableau à laquelle s’ajoutent `description` et `category`. Voir server/templates/README.md. */
export const templateFolder = new URL('./templates/', import.meta.url);

const keywordLimit = 200;

export function readTemplateFile(slug, text) {
  const { name, description, category, also = [], guide, keywords = '', scene } = JSON.parse(text);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug)) throw new Error('Le nom du fichier s’écrit en minuscules, chiffres et tirets.');
  if (!templateCategories.some(({ id }) => id === category)) throw new Error('La catégorie est inconnue.');
  if (!Array.isArray(also) || new Set([category, ...also]).size !== also.length + 1 || !also.every(key => templateCategories.some(({ id }) => id === key))) {
    throw new Error('Une autre catégorie est inconnue ou répétée.');
  }
  if (typeof keywords !== 'string' || keywords.length > keywordLimit) throw new Error(`Les mots voisins tiennent en ${keywordLimit} caractères.`);
  const { objects, textFormats, gridAreas, tableFields, tableFormulas, tableRowLayouts, tableTextFormats, stickyTags, textBackgrounds, background } = scene;
  // Le reste de l’archive (révision, statut, ordre de présentation) n’appartient pas au modèle.
  const parts = Object.fromEntries(Object.entries({ objects, textFormats, gridAreas, tableFields, tableFormulas, tableRowLayouts, tableTextFormats, stickyTags, textBackgrounds })
    .filter(([, value]) => value !== undefined));
  const stored = wholeScene(parts);
  const payload = JSON.stringify(stored);
  const { w, h } = sceneBounds(stored.objects);
  return {
    id: `canevif.${slug}`, name: nameText(name, 'Le nom du modèle', templateLimits.name),
    description: requiredText(description, 'La description du modèle', templateLimits.description), category,
    ...(also.length && { also }), ...(guide !== undefined && { guide: nameText(guide, 'La durée et le nombre de personnes', templateLimits.name) }), ...(keywords && { keywords }),
    objects: stored.objects.length, bytes: Buffer.byteLength(payload), w, h, payload,
    ...(background !== undefined && { background: boardBackgroundInput(background) }),
  };
}

/** Le même dessin avec ses textes dans une autre langue : `name`, `description`, `guide`, `keywords` et `texts`, du français vers cette langue ; les cases d’un tableau et les étiquettes s’y trouvent une à une. */
export function translateTemplate(text, { name, description, guide, keywords, texts }) {
  const template = JSON.parse(text);
  if (template.guide !== undefined && !guide) throw new Error('La durée et le nombre de personnes ne sont pas traduits.');
  // Ces parties portent des textes ou des positions dans le texte, que cette fonction ne sait pas encore traduire.
  for (const part of ['textFormats', 'tableFields', 'tableFormulas', 'tableTextFormats']) if (template.scene[part]?.length) throw new Error(`Un modèle traduit ne peut pas encore contenir « ${part} ».`);
  const said = value => {
    if (value && !Object.hasOwn(texts, value)) throw new Error(`Le texte « ${value} » n’est pas traduit.`);
    return value && texts[value];
  };
  const objects = template.scene.objects.map(object => ({ ...object,
    ...(typeof object.text === 'string' && { text: object.type === 'table' ? serializeTableText(parseTableText(object.text).map(row => row.map(said))) : said(object.text) }),
    ...(object.tags && { tags: object.tags.map(said) }) }));
  const { stickyTags } = template.scene;
  return JSON.stringify({ ...template, name, description, ...(template.guide !== undefined && { guide }), keywords, scene: { ...template.scene, objects,
    ...(stickyTags && { stickyTags: stickyTags.map(tag => ({ ...tag, label: said(tag.label) })) }) } });
}

/** Le modèle dans chaque langue qui a son dossier : `server/templates/<langue>/<modèle>.json`. */
function readTranslations(folder, file, text) {
  return Object.fromEntries(readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isDirectory()).flatMap(({ name: language }) => {
    const path = new URL(`${language}/${file}`, folder);
    return existsSync(path) ? [[language, readTemplateFile(file.slice(0, -5), translateTemplate(text, JSON.parse(readFileSync(path, 'utf8'))))]] : [];
  }));
}

/** Un fichier invalide empêche le serveur de démarrer : l’essai du catalogue le signale avant. */
export function readTemplateCatalog(folder = templateFolder) {
  return readdirSync(folder).filter(file => file.endsWith('.json')).sort().map(file => {
    try {
      const text = readFileSync(new URL(file, folder), 'utf8');
      const template = readTemplateFile(file.slice(0, -5), text);
      const translations = readTranslations(folder, file, text);
      // Un modèle se cherche avec les mots de chaque langue, quelle que soit celle de la page.
      const keywords = Object.values({ french: template, ...translations }).flatMap(entry => [entry.name, entry.keywords ?? '']).join(' ').trim();
      // `otherNames` : ses noms dans les autres langues. Un modèle cherché par son nom vient en tête, même sur une page dans une autre langue.
      const told = entry => {
        const otherNames = Object.values({ french: template, ...translations }).map(({ name }) => name).filter(name => name !== entry.name).join(' ');
        return { ...entry, keywords, ...(otherNames && { otherNames }) };
      };
      return { ...told(template), translations: Object.fromEntries(Object.entries(translations).map(([language, entry]) => [language, told(entry)])) };
    }
    catch (error) { throw new Error(`Modèle ${file} : ${error.message}`, { cause: error }); }
  });
}
