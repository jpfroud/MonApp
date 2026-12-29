/** Animaux de passage : le nom et le dessin d’un visiteur qui n’en donne pas. Liste commune au serveur et à la page. */
export const visitorAnimals = {
  bird: 'Merle', bug: 'Coccinelle', cat: 'Chat', dog: 'Chien', fish: 'Poisson', crane: 'Grue', rabbit: 'Lapin', rat: 'Souris',
  shell: 'Bernard-l’ermite', snail: 'Escargot', squirrel: 'Écureuil', turtle: 'Tortue',
};

/**
 * Thèmes d’avatars, choisis dans les réglages du tableau. Chacun donne douze dessins, dans l’ordre des animaux : le visiteur garde
 * son animal, que les versions précédentes savent lire, et seul le nom montré change avec le thème.
 */
export const visitorThemes = {
  animals: Object.values(visitorAnimals),
  music: ['Guitare', 'Piano', 'Tambour', 'Micro', 'Casque', 'Note', 'Vinyle', 'Radio', 'Enceinte', 'Cassette', 'Clavier', 'Cloche'],
  travel: ['Avion', 'Navire', 'Train', 'Tente', 'Montagne', 'Boussole', 'Carte', 'Palmier', 'Voilier', 'Vélo', 'Valise', 'Globe'],
};
const places = Object.keys(visitorAnimals);
export const visitorPlace = animal => places.indexOf(animal);
export const visitorNameLimit = 60;

/** Un nom tient sur une ligne, sans signe invisible qui en imiterait un autre ou retournerait le texte voisin, ni accents empilés. */
export const cleanVisitorName = value => Array.from(value.replace(/(?<=\p{Extended_Pictographic})\ufe0f/gu, '')
  // Le liant d’un émoji composé (👩‍💻) reste, entre deux dessins seulement.
  .replace(/(?!(?<=\p{Extended_Pictographic}\p{Emoji_Modifier}?)\u200d(?=\p{Extended_Pictographic}))[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800]/gu, ' ')
  .replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/\s+/gu, ' ').trim()).slice(0, visitorNameLimit).join('').replace(/\u200d$/u, '').trim();

export const visitorName = ({ name, animal }, theme = 'animals') => name || `${visitorThemes[theme][visitorPlace(animal)]} de passage`;

/** Une adresse saisie comme nom ne sort pas en entier : seul ce qui précède « @ » s’affiche. */
export const withoutAddress = name => name.replace(/(?<=\S)@\S*/gu, '');

/**
 * Personne n’a vérifié le nom d’un visiteur : là où il s’écrit sans avatar, sa qualité le suit. `longest` raccourcit le nom,
 * jamais la qualité : un nom interminable ne la repousse pas hors de la place prévue.
 */
export function markedName({ name, animal }, longest = visitorNameLimit * 2) {
  if (!animal) return name;
  if (name.length <= longest) return `${name} (visiteur)`;
  const signs = Array.from(name);
  while (signs.join('').length >= longest) signs.pop();
  return `${signs.join('').trimEnd()}… (visiteur)`;
}
