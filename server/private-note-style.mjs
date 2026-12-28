import { coordinate, invalid, requireRecord } from './validation.mjs';

// La forme, la taille et la couleur d’une note privée tiennent en tête de son texte, sans colonne nouvelle.
// Tous ces caractères sont de largeur nulle : l’image précédente montre la note sans rien d’étrange à l’écran.
const marker = '\u{e0001}';
const envelope = /^\u{e0001}([\u{e0020}-\u{e007e}]{9})/u;
const firstDigit = 0xe0020;
const base = 95;
/** Longueur admise en base par l’image précédente. */
export const storedTextLimit = 8192;
const minSide = 16;
const maxSide = 2000;

export const defaultPrivateNoteStyle = Object.freeze({ w: 160, h: 160, color: '#fff1a5', round: false });

const digits = (value, count) => {
  let result = '';
  for (let rest = value, index = 0; index < count; index++, rest = Math.floor(rest / base)) {
    result = String.fromCodePoint(firstDigit + rest % base) + result;
  }
  return result;
};
const number = points => points.reduce((value, point) => value * base + point.codePointAt(0) - firstDigit, 0);

function side(value) {
  const size = Math.round(coordinate(value));
  if (size < minSide || size > maxSide) throw invalid('Taille de post-it privé invalide.');
  return size;
}

export function privateNoteStyleInput(input) {
  const { w, h, color, round } = requireRecord(input);
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/iu.test(color) || typeof round !== 'boolean') throw invalid('Style de post-it privé invalide.');
  return { w: side(w), h: side(h), color: color.toLowerCase(), round };
}

/**
 * Un texte saisi ne peut pas imiter l’enveloppe, ni commencer par ce qu’une page plus ancienne en renverrait. Un marqueur
 * caché entre deux moitiés de caractère se reforme après un retrait : un seul passage les défait tous, du plus profond au premier.
 * Les espaces restent : la saisie continue pendant l’enregistrement.
 */
export function privateNoteText(text) {
  // Trop long pour être gardé, donc refusé juste après.
  if (text.length > storedTextLimit) return text;
  if (text.includes(marker)) {
    const kept = [];
    for (let index = 0; index < text.length; index += 1) {
      if (text[index] === marker[1] && kept.at(-1) === marker[0]) kept.pop();
      else kept.push(text[index]);
    }
    text = kept.join('');
  }
  return text.replace(/^[\u{e0020}-\u{e007f}]+/u, '');
}

export function packPrivateNote(text, style) {
  const plain = Object.entries(defaultPrivateNoteStyle).every(([key, value]) => style[key] === value);
  // Une note encore vide garde son enveloppe : la colonne de texte ne doit pas être vide pour l’image précédente.
  if (plain && text.trim() && !text.startsWith(marker)) return text;
  return `${marker}${digits(Number(style.round), 1)}${digits(style.w, 2)}${digits(style.h, 2)}${digits(Number.parseInt(style.color.slice(1), 16), 4)}${text}`;
}

export function unpackPrivateNote(stored) {
  const match = envelope.exec(stored);
  if (!match) return { text: stored, style: defaultPrivateNoteStyle };
  const points = Array.from(match[1]);
  const w = number(points.slice(1, 3));
  const h = number(points.slice(3, 5));
  const color = number(points.slice(5));
  const text = stored.slice(match[0].length);
  if (w < minSide || w > maxSide || h < minSide || h > maxSide || color > 0xffffff) return { text, style: defaultPrivateNoteStyle };
  return { text, style: { w, h, color: `#${color.toString(16).padStart(6, '0')}`, round: number(points.slice(0, 1)) === 1 } };
}
