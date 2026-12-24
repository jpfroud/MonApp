import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { wholeScene } from './content-library.mjs';
import { sceneBounds } from './shape-rotation.mjs';
import { templateCategories, templateLimits } from './template-categories.mjs';
import { boardBackgroundInput } from './board-appearance.mjs';
import { parseTableText, serializeTableText } from './table-text.mjs';
import { nameText, requiredText } from './validation.mjs';

/** Un fichier par modèle : une archive de tableau à laquelle s’ajoutent `description` et `category`. Voir server/templates/README.md. */
export const templateFolder = new URL('./templates/', import.meta.url);

export function readTemplateFile(slug, text) {
  const { name, description, category, scene } = JSON.parse(text);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug)) throw new Error('Le nom du fichier s’écrit en minuscules, chiffres et tirets.');
  if (!templateCategories.some(({ id }) => id === category)) throw new Error('La catégorie est inconnue.');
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
    objects: stored.objects.length, bytes: Buffer.byteLength(payload), w, h, payload,
    ...(background !== undefined && { background: boardBackgroundInput(background) }),
  };
}

/** Le même dessin avec ses textes dans une autre langue. `words` : `name`, `description` et `texts`, du français vers cette langue ; les cases d’un tableau s’y trouvent une à une. */
export function translateTemplate(text, { name, description, texts }) {
  const template = JSON.parse(text);
  // Ces parties portent des textes ou des positions dans le texte, que cette fonction ne sait pas encore traduire.
  for (const part of ['textFormats', 'stickyTags', 'tableFields']) if (template.scene[part]?.length) throw new Error(`Un modèle traduit ne peut pas encore contenir « ${part} ».`);
  const said = value => {
    if (value && !Object.hasOwn(texts, value)) throw new Error(`Le texte « ${value} » n’est pas traduit.`);
    return value && texts[value];
  };
  const objects = template.scene.objects.map(object => typeof object.text !== 'string' ? object
    : { ...object, text: object.type === 'table' ? serializeTableText(parseTableText(object.text).map(row => row.map(said))) : said(object.text) });
  return JSON.stringify({ ...template, name, description, scene: { ...template.scene, objects } });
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
      return { ...readTemplateFile(file.slice(0, -5), text), translations: readTranslations(folder, file, text) };
    }
    catch (error) { throw new Error(`Modèle ${file} : ${error.message}`, { cause: error }); }
  });
}
