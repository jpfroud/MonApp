import { readdirSync, readFileSync } from 'node:fs';
import { storedScene } from './content-library.mjs';
import { sceneBounds } from './shape-rotation.mjs';
import { templateCategories, templateLimits } from './template-categories.mjs';
import { boardBackgroundInput } from './board-appearance.mjs';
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
  const stored = storedScene(parts);
  const payload = JSON.stringify(stored);
  const { w, h } = sceneBounds(stored.objects);
  return {
    id: `canevif.${slug}`, name: nameText(name, 'Le nom du modèle', templateLimits.name),
    description: requiredText(description, 'La description du modèle', templateLimits.description), category,
    objects: stored.objects.length, bytes: Buffer.byteLength(payload), w, h, payload,
    ...(background !== undefined && { background: boardBackgroundInput(background) }),
  };
}

/** Un fichier invalide empêche le serveur de démarrer : l’essai du catalogue le signale avant. */
export function readTemplateCatalog(folder = templateFolder) {
  return readdirSync(folder).filter(file => file.endsWith('.json')).sort().map(file => {
    try { return readTemplateFile(file.slice(0, -5), readFileSync(new URL(file, folder), 'utf8')); }
    catch (error) { throw new Error(`Modèle ${file} : ${error.message}`, { cause: error }); }
  });
}
