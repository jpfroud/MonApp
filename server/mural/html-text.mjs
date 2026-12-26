const styleTags = new Map([
  ['b', { bold: true }], ['strong', { bold: true }], ['i', { italic: true }], ['em', { italic: true }],
  ['u', { underline: true }], ['s', { strikethrough: true }], ['strike', { strikethrough: true }], ['del', { strikethrough: true }],
]);
const blockTags = new Set(['p', 'div', 'li', 'ul', 'ol']);
const hiddenTags = new Set(['script', 'style']);
const entities = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', '\''], ['nbsp', ' ']]);
const listDepth = 3;
/** Au-delà, une page construite pour coûter cher : le texte brut suffit. */
export const muralHtmlLimit = 200_000;
/** Texte le plus long d’un objet. La lecture s’arrête dès qu’il est dépassé. */
export const muralTextLimit = 8192;

function decoded(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/giu, (match, decimal, hexadecimal, name) => {
    if (name) return entities.get(name.toLowerCase()) ?? match;
    const code = decimal ? Number(decimal) : Number.parseInt(hexadecimal, 16);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

/** Caractères que le texte d’un objet ne garde pas : commandes, sauf saut de ligne et tabulation, et demi-caractères. */
export function plainText(value) {
  return String(value).toWellFormed().replace(/\r\n?/gu, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ufffd]/gu, '');
}

function tagColor(attributes) {
  return /\bcolor\s*:\s*(#[\da-f]{6})(?:[\da-f]{2})?\b/iu.exec(attributes.slice(0, 500))?.[1].toLowerCase();
}

/**
 * Lit le `htmlText` de Mural sans jamais produire de HTML : du texte, des plages mises en forme et des lignes de liste.
 * Les balises inconnues disparaissent, leur texte reste.
 */
export function readMuralHtml(html) {
  const runs = [];
  const list = [];
  const styles = [];
  const lists = [];
  let text = '';
  // Suivi à part : relire la fin d’un texte qui s’allonge le recopie à chaque fois.
  let atLineStart = false;
  let breakBefore = false;
  let hidden = '';

  function write(value) {
    const part = plainText(decoded(value));
    if (!part) return;
    if (breakBefore && text) text += '\n';
    breakBefore = false;
    const start = text.length;
    text += part;
    atLineStart = part.endsWith('\n');
    const style = Object.assign({}, ...styles.map(entry => entry.style));
    if (Object.keys(style).length) runs.push({ start, end: text.length, ...style });
  }

  for (const [, closing, rawName, attributes = '', content] of html.matchAll(/<(\/?)([a-z][a-z\d]{0,15})\b([^<>]*)>|([^<]+|<)/giu)) {
    if (text.length > muralTextLimit) break;
    if (content !== undefined) {
      if (!hidden) write(content);
      continue;
    }
    const name = rawName.toLowerCase();
    if (hidden) {
      if (closing && name === hidden) hidden = '';
      continue;
    }
    if (hiddenTags.has(name)) {
      if (!closing) hidden = name;
      continue;
    }
    if (name === 'br') {
      if (breakBefore && text) text += '\n';
      breakBefore = false;
      text += '\n';
      atLineStart = true;
      continue;
    }
    if (blockTags.has(name)) breakBefore = text !== '' && !atLineStart;
    if (name === 'ul' || name === 'ol') {
      if (closing) lists.pop();
      else lists.push(name === 'ol' ? 'ordered' : 'bullet');
    } else if (name === 'li' && !closing) {
      if (breakBefore) {
        text += '\n';
        atLineStart = true;
      }
      breakBefore = false;
      const previous = list.at(-1);
      const adjacent = previous && text.indexOf('\n', previous.start) + 1 === text.length;
      const depth = adjacent ? Math.min(lists.length || 1, previous.depth + 1, listDepth) : 1;
      // Une puce vide suivie d’une autre commence au même endroit : une seule ligne la porte.
      if (previous?.start !== text.length || !list.length) list.push({ start: text.length, kind: lists.at(-1) ?? 'bullet', depth });
    } else if (closing) {
      const index = styles.findLastIndex(entry => entry.name === name);
      if (index >= 0) styles.splice(index, 1);
    } else if (styles.length < 32) {
      const color = name === 'span' ? tagColor(attributes) : undefined;
      const style = styleTags.get(name) ?? (name === 'span' ? color ? { color } : {} : undefined);
      if (style) styles.push({ name, style });
    }
  }
  return { text, runs, list };
}
