import { line, numbers, readPassages } from './contents.mjs';
import { jsonLine, UnusableAnswer, wrapped } from './prompts.mjs';
import { estimatedTokens, firstJson, plainText, squeezed } from './text.mjs';

// Lire tout un tableau. Trop grand pour une demande, il se lit partie par partie, puis une dernière demande réunit ce qui a été relevé.
// Ce qui reste hors de portée se compte et se dit.

const partLimit = 8;
const textCap = 2000;

/** De zone en zone, puis de haut en bas et de gauche à droite : une partie garde ensemble ce qui se lit ensemble. */
export function inReadingOrder(objects) {
  const known = new Set(objects.map(({ id }) => id));
  const inside = new Map();
  for (const object of objects) {
    const zone = known.has(object.frameParentId) && object.frameParentId !== object.id ? object.frameParentId : '';
    if (!inside.has(zone)) inside.set(zone, []);
    inside.get(zone).push(object);
  }
  const row = ({ y }) => Math.round(y / 120);
  // À l’envers : le dernier de la pile est le prochain à lire.
  const backwards = list => (list ?? []).toSorted((left, right) => row(right) - row(left) || right.x - left.x);
  const ordered = new Set();
  const pending = backwards(inside.get(''));
  while (pending.length) {
    const next = pending.pop();
    if (ordered.has(next)) continue;
    ordered.add(next);
    for (const child of backwards(inside.get(next.id))) pending.push(child);
  }
  for (const object of objects) ordered.add(object);
  return [...ordered];
}

/** Les parties à lire, dans l’ordre donné. `read` : nombre d’objets qui y tiennent ; les suivants ne seront pas lus. */
export function boardParts(items, room, limit = partLimit) {
  const parts = [];
  let part = { from: 0, lines: [] };
  let used = 0;
  let shortened = 0;
  let read = 0;
  for (const [index, item] of items.entries()) {
    let written;
    let size;
    let cap;
    for (cap of [textCap, 500, 60]) {
      written = line(item, index, cap);
      size = estimatedTokens(written) + 1;
      if (size <= room) break;
    }
    if (size > room) break;
    if (used + size > room) {
      if (parts.length + 1 >= limit) break;
      parts.push(part);
      part = { from: index, lines: [] };
      used = 0;
    }
    part.lines.push(written);
    used += size;
    read = index + 1;
    if (item.text.length > cap) shortened += 1;
  }
  if (part.lines.length) parts.push(part);
  return { parts, read, shortened };
}

const words = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]{3,}/gu) ?? [];
const common = new Set('les des une que qui quoi est sont pour par sur dans avec sans plus quel quelle quels quelles comment pourquoi combien nous vous ils elles leur leurs aux ces cette cet son ses pas the and for what which are how with'.split(' '));

/** Les objets qui partagent le plus de mots avec la question d’abord ; à égalité, l’ordre de lecture. */
export function closestFirst(items, question) {
  // Une seule lecture de chaque texte : le début de ses mots se cherche dans la liste, quelle que soit la longueur de la question.
  const asked = new Map([...new Set(words(question).filter(word => !common.has(word)).map(word => word.slice(0, 6)))].slice(0, 30).map((start, at) => [start, at]));
  const found = items.map(({ text }) => {
    const hits = new Set();
    for (const word of words(text)) for (let length = 3; length <= Math.min(6, word.length); length += 1) { const at = asked.get(word.slice(0, length)); if (at !== undefined) hits.add(at); }
    return hits;
  });
  // Un mot rare en dit plus qu’un mot présent partout.
  const weights = Array.from(asked.values(), at => Math.log(1 + items.length / (1 + found.reduce((total, hits) => total + Number(hits.has(at)), 0))));
  return items.map((item, index) => ({ item, index, score: Array.from(found[index]).reduce((total, at) => total + weights[at], 0) }))
    .sort((left, right) => right.score - left.score || left.index - right.index).map(({ item }) => item);
}

/** Ce qu’une partie a donné : un point sans renvoi à un objet de cette partie ne se garde pas. */
export function gatheredNotes(text, items, { from, lines }, most) {
  const index = new Map(items.map(({ id }, at) => [id, at + 1]));
  return readPassages(text, items).flatMap(({ text: said, sources }) => {
    const n = sources.map(id => index.get(id)).filter(at => at > from && at <= from + lines.length);
    return n.length ? [{ texte: said, n }] : [];
  }).slice(0, most);
}

/** Les notes réunies pour la dernière demande, raccourcies jusqu’à ce que tout tienne. */
export function fittedNotes(notes, room) {
  for (const cap of [800, 400, 200, 100, 60]) {
    const lines = notes.map(({ texte, n }) => jsonLine({ texte: texte.length > cap ? `${texte.slice(0, cap).toWellFormed()}…` : texte, n: n.slice(0, 12) }));
    if (estimatedTokens(lines.join('\n')) <= room) return lines;
  }
  return undefined;
}

const cited = 'précédé de « - » et terminé par les numéros des objets dont il vient, entre crochets, par exemple [1, 4]';
const notesAre = gathered => gathered ? ' Ce sont des notes déjà relevées sur le tableau : "n" donne les numéros des objets dont chacune vient.' : '';
const votes = '"voix" donne les votes reçus par un contenu.';

const reportPart = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['texte', 'n'],
  properties: { texte: { type: 'string' }, n: { type: 'array', items: { type: 'integer' } } } } };

function readPoints(listed, items, most) {
  return (Array.isArray(listed) ? listed : []).flatMap(entry => {
    const text = plainText(typeof entry === 'string' ? entry : typeof entry?.texte === 'string' ? entry.texte : '', 600).replace(/^[-•]\s+/u, '');
    return text ? [{ text, sources: numbers(entry.n ?? [], items.length).map(n => items[n - 1].id) }] : [];
  }).slice(0, most);
}

export const wholeBoard = {
  report: {
    minimum: 1, reads: 'board', options: () => ({}),
    gather: (lines, { points }) => wrapped(lines, `Ces contenus sont une partie du tableau d’un atelier. Relève ce qui compte pour son compte rendu : idées, désaccords, décisions prises, actions à faire, contenus qui ont reçu le plus de voix. ${votes} Écris ${points} points au plus, un par ligne, chacun ${cited}. Commence une décision par « Décision : » et une action par « Action : ». Réponds seulement par ces points.`),
    schema: () => ({ type: 'object', additionalProperties: false, required: ['synthese', 'decisions', 'actions'], properties: { synthese: reportPart, decisions: reportPart, actions: reportPart } }),
    messages: (lines, _, { gathered }) => wrapped(lines, `Fais le compte rendu de cet atelier.${notesAre(gathered)} "synthese" : trois à huit points sur ce qui s’est dit, désaccords compris. "decisions" : seulement ce que les contenus disent décidé. "actions" : seulement ce qu’ils disent à faire, avec la personne et la date si elles y sont écrites. ${gathered ? '' : `${votes} `}Un vote n’est pas une décision. Laisse une liste vide plutôt que d’inventer. "n" donne les numéros des objets dont vient chaque point.
Réponds seulement par un objet JSON de cette forme : {"synthese":[{"texte":"…","n":[1,4]}],"decisions":[],"actions":[]}`),
    read(text, items) {
      const answer = firstJson(text);
      const report = { summary: readPoints(answer?.synthese, items, 10), decisions: readPoints(answer?.decisions, items, 20), actions: readPoints(answer?.actions, items, 20) };
      if (!Object.values(report).some(({ length }) => length)) throw new UnusableAnswer('Ta réponse n’était pas l’objet JSON demandé, avec les clés "synthese", "decisions" et "actions".');
      return { report };
    },
  },
  question: {
    minimum: 1, reads: 'board', prompted: true, options: () => ({}), order: closestFirst,
    gather: (lines, { prompt, points }) => wrapped(lines, `Ces contenus sont une partie d’un tableau. Relève seulement ce qui aide à répondre à cette question : ${jsonLine(prompt)}
Écris ${points} points au plus, un par ligne, chacun ${cited}. Si rien n’y répond, écris seulement « Rien ».`),
    /** Rien de relevé nulle part : inutile de demander au modèle d’en tirer une réponse. */
    nothing: () => ({ passages: [] }),
    messages: (lines, _, { prompt, gathered }) => wrapped(lines, `Réponds à cette question à partir de ces contenus seulement : ${jsonLine(prompt)}
${notesAre(gathered).trim()}${gathered ? ' ' : `${votes} `}Réponds en une à trois phrases, ou en quelques points s’il y a plusieurs éléments, chacun ${cited.replace('précédé de « - » et ', '')}. Si rien n’y répond, dis-le en une phrase, sans deviner.`, 'Réponds dans la langue de la question.'),
    preview: text => plainText(squeezed(text.slice(0, 8000)).replace(/\s?\[[\d\s,;]{0,200}(?:\]|$)/gu, ''), 6000),
    read(text, items) {
      const passages = readPassages(text, items);
      if (!passages.length) throw new UnusableAnswer('Ta réponse était vide.');
      return { passages };
    },
  },
};
