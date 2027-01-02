import { readFileSync } from 'node:fs';

/**
 * PDF synthétique qui suit la grammaire d’un export réel de tableau (PDFKit), décrite sans aucun contenu : arbre de « q … Q » emboîtés,
 * repère vers le bas, quatre côtés suivis chacun d’une courbe de coin, texte écrit morceau par morceau dans sa boîte de découpe.
 * Textes inventés, police libre (Noto Sans).
 */
const bytes = readFileSync(new URL('../../src/assets/noto-sans/NotoSans-Regular.ttf', import.meta.url));
function fontTables() {
  const tables = new Map();
  for (let index = 0; index < bytes.readUInt16BE(4); index += 1) { const at = 12 + 16 * index; tables.set(bytes.toString('latin1', at, at + 4), bytes.readUInt32BE(at + 8)); }
  const cmap = tables.get('cmap'), unit = bytes.readUInt16BE(tables.get('head') + 18), metrics = bytes.readUInt16BE(tables.get('hhea') + 34);
  let table;
  for (let index = 0; index < bytes.readUInt16BE(cmap + 2); index += 1) { const at = cmap + bytes.readUInt32BE(cmap + 8 + 8 * index); if (bytes.readUInt16BE(at) === 4) table = at; }
  const segments = bytes.readUInt16BE(table + 6) / 2;
  const glyph = letter => {
    const code = letter.codePointAt(0);
    for (let index = 0; index < segments; index += 1) {
      const end = bytes.readUInt16BE(table + 14 + 2 * index), start = bytes.readUInt16BE(table + 16 + 2 * segments + 2 * index);
      if (code > end) continue;
      if (code < start) return 0;
      const delta = bytes.readUInt16BE(table + 16 + 4 * segments + 2 * index), offsetAt = table + 16 + 6 * segments + 2 * index, offset = bytes.readUInt16BE(offsetAt);
      const found = offset ? bytes.readUInt16BE(offsetAt + offset + 2 * (code - start)) : code;
      return found ? (found + delta) & 0xffff : 0;
    }
    return 0;
  };
  return { glyph, width: id => bytes.readUInt16BE(tables.get('hmtx') + 4 * Math.min(id, metrics - 1)) / unit };
}
const { glyph, width } = fontTables();
export const measure = (text, size) => [...text].reduce((sum, letter) => sum + width(glyph(letter)), 0) * size;
const n = value => String(Number(value.toFixed(3)));
const rgb = hex => [1, 3, 5].map(at => n(Number.parseInt(hex.slice(at, at + 2), 16) / 255)).join(' ');
const hex4 = value => value.toString(16).padStart(4, '0');

export class PdfkitBoard {
  constructor(w = 4000, h = 1750.02) {
    Object.assign(this, { w, h, ink: [], used: new Map(), images: 0, links: [] });
    this.write(`1 0 0 -1 0 ${n(h)} cm`, 'q', `0 0 ${n(w)} ${n(h)} re`, '/DeviceRGB cs 0.98 0.98 0.98 scn', '/Gs100 gs', 'f', 'Q');
  }
  write(...lines) { this.ink.push(...lines); return this; }
  /** Un objet à (x, y) de son parent ; `inside` pose ce qu’il contient, dans le même « q … Q ». */
  object(x, y, paint, { rotate = 0 } = {}) {
    const turn = rotate * Math.PI / 180;
    this.write('q', '1 0 0 1 0 0 cm', `1 0 0 1 ${n(x)} ${n(y)} cm`, '1 0 0 1 0 0 cm');
    if (rotate) this.write([Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 0, 0].map(value => value.toFixed(6)).join(' ') + ' cm');
    this.write('q', 'Q');
    paint(this);
    return this.write('q', 'BT', 'ET', 'Q', 'Q');
  }
  outline(w, h, { fill, stroke, width: line = 1, radius = 0, fillAlpha = 1, strokeAlpha = 1, at = 0 }) {
    const c = radius * 0.4477, [l, t, r, b] = [at, at, at + w, at + h], corner = (...points) => points.map(n).join(' ') + ' c';
    this.write(`${n(l + radius)} ${n(t)} m`, `${n(r - radius)} ${n(t)} l`, corner(r - c, t, r, t + c, r, t + radius), `${n(r)} ${n(b - radius)} l`, corner(r, b - c, r - c, b, r - radius, b),
      `${n(l + radius)} ${n(b)} l`, corner(l + c, b, l, b - c, l, b - radius), `${n(l)} ${n(t + radius)} l`, corner(l, t + c, l + c, t, l + radius, t), 'h');
    if (stroke) this.write(`${n(line)} w`, '[] 0 d', `/DeviceRGB CS ${rgb(stroke)} SCN`, `/Gt${Math.round(strokeAlpha * 100)} gs`);
    if (fill) this.write(`/DeviceRGB cs ${rgb(fill)} scn`, `/Gs${Math.round(fillAlpha * 100)} gs`);
    return this.write(fill && stroke ? 'B' : fill ? 'f' : 'S');
  }
  /** Lignes déjà coupées, dans une boîte ; chaque ligne est une suite de morceaux `[texte, { bold }]`. */
  lettering(w, h, lines, { size = 26, color = '#1a1a1a', align = 'center', border = 1.5, middle = true } = {}) {
    const inner = w - 2 * border, high = h - 2 * border, step = size * 1.21;
    const top = middle ? Math.max(0, (high - step * lines.length) / 2) : 6.5;
    this.write(`${n(border)} ${n(border)} ${n(inner)} ${n(high)} re W n`, `1 0 0 1 ${n(border)} ${n(border)} cm`, 'q', `1 0 0 1 6.5 ${n(top)} cm`);
    lines.forEach((line, index) => {
      const parts = Array.isArray(line) ? line : [[line, {}]], long = parts.reduce((sum, [text]) => sum + measure(text, size), 0);
      let x = align === 'center' ? (inner - 13 - long) / 2 : align === 'right' ? inner - 13 - long : 0;
      for (const [text, { bold = false } = {}] of parts) {
        for (const letter of text) this.used.set(glyph(letter), letter);
        const half = Math.ceil(text.length / 2), code = part => `<${[...part].map(letter => hex4(glyph(letter))).join('')}>`;
        this.write(`/DeviceRGB cs ${rgb(color)} scn`, '/Gs100 gs', 'q', `1 0 0 -1 0 ${n(this.h)} cm`, 'BT', `1 0 0 1 ${n(x)} ${n(this.h - index * step - size * 0.95)} Tm`, `/${bold ? 'F2' : 'F1'} ${size} Tf`,
          `[${code(text.slice(0, half))} 0 ${code(text.slice(half))} 0] TJ`, 'ET', 'Q');
        x += measure(text, size);
      }
    });
    return this.write('Q');
  }
  shape(x, y, w, h, look, lines, words = {}, inside) {
    return this.object(x, y, board => {
      board.outline(w, h, look);
      if (lines) board.lettering(w, h, lines, words);
      inside?.(board);
    }, look);
  }
  words(x, y, w, h, lines, words) { return this.object(x, y, board => board.write('q').lettering(w, h, lines, { align: 'left', middle: false, border: 0, ...words }).write('Q')); }
  stroke(x, y, path, { color = '#333333', width: line = 3 } = {}) { return this.object(x, y, board => board.write(path, `${n(line)} w`, '[] 0 d', `/DeviceRGB CS ${rgb(color)} SCN`, '/Gt100 gs', 'S')); }
  /** Une image de w × h, rognée par sa boîte comme le ferait un recadrage si `crop` en donne une. */
  picture(x, y, w, h, { rotate = 0, crop, alpha = 1 } = {}) {
    this.images = 1;
    return this.object(x, y, board => {
      board.write('q', `/Gs${Math.round(alpha * 100)} gs`);
      if (crop) board.write(`${crop.map(n).join(' ')} re W n`);
      board.write(`${n(w)} 0 0 ${n(-h)} 0 ${n(h)} cm`, '/I1 Do', 'Q');
    }, { rotate });
  }
  /** Une flèche droite : son trait, puis sa pointe pleine, chacune dans son bloc. */
  arrow(x0, y0, x1, y1, { color = '#333333', width: line = 3, head = 15, open = false } = {}) {
    const long = Math.hypot(x1 - x0, y1 - y0), turn = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
    return this.object(x0, y0, board => {
      board.write('q', `0 0 m ${n(x1 - x0)} ${n(y1 - y0)} l`, `${n(line)} w`, '[] 0 d', `/DeviceRGB CS ${rgb(color)} SCN`, '/Gt100 gs', 'S', 'Q');
      board.object(x1 - x0, y1 - y0, tip => open ? tip.write(`${n(-head)} ${n(-head / 2)} m 0 0 l ${n(-head)} ${n(head / 2)} l`, `${n(line)} w`, `/DeviceRGB CS ${rgb(color)} SCN`, '/Gt100 gs', 'S')
        : tip.write(`0 0 m ${n(-head)} ${n(-head / 2)} l ${n(-head)} ${n(head / 2)} l h`, `/DeviceRGB cs ${rgb(color)} scn`, '/Gs100 gs', 'f'), { rotate: turn });
      if (!long) throw new Error('Flèche sans longueur');
    });
  }
  /** Une adresse posée sur la page, en coordonnées du tableau. */
  address(x, y, w, h, url) { this.links.push({ x, y, w, h, url }); return this; }
  /** Une forme peinte deux fois : d’abord dans son propre bloc, puis dans celui qui porte son texte. */
  twice(x, y, w, h, look, lines, words = {}) {
    return this.object(x, y, board => {
      board.write('q').outline(w, h, look).write('Q').outline(w, h, look);
      if (lines) board.lettering(w, h, lines, words);
    }, look);
  }
  /** Un texte court dans son seul bloc, sans boîte de découpe. */
  label(x, y, text, { size = 20, color = '#1a1a1a' } = {}) {
    for (const letter of text) this.used.set(glyph(letter), letter);
    return this.write('q', `1 0 0 1 ${n(x)} ${n(y)} cm`, `/DeviceRGB cs ${rgb(color)} scn`, '/Gs100 gs', `1 0 0 -1 0 ${n(this.h)} cm`, 'BT', `1 0 0 1 0 ${n(this.h)} Tm`, `/F1 ${size} Tf`, `[<${[...text].map(letter => hex4(glyph(letter))).join('')}>] TJ`, 'ET', 'Q');
  }
  file() {
    const unicode = [...this.used].map(([id, letter]) => `<${hex4(id)}> <${[...Buffer.from(letter, 'utf16le').swap16()].map(byte => byte.toString(16).padStart(2, '0')).join('')}>`);
    const map = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000><ffff> endcodespacerange\n${unicode.length} beginbfchar\n${unicode.join('\n')}\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    const stream = body => Buffer.concat([Buffer.from(`<< /Length ${body.length} >>\nstream\n`), Buffer.from(body), Buffer.from('\nendstream')]);
    const widths = `[${[...this.used.keys()].map(id => `${id} [${Math.round(width(id) * 1000)}]`).join(' ')}]`;
    const face = (name, descendant) => `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode 6 0 R >>`;
    const inner = (name, descriptor) => `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /W ${widths} /CIDToGIDMap /Identity >>`;
    const descriptor = name => `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [-600 -300 2000 1100] /ItalicAngle 0 /Ascent 1069 /Descent -293 /CapHeight 714 /StemV 80 /FontFile2 5 0 R >>`;
    const states = Array.from({ length: 101 }, (_, index) => `/Gs${index} << /ca ${index / 100} >> /Gt${index} << /CA ${index / 100} >>`).join(' ');
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(this.w)} ${n(this.h)}] /Contents 4 0 R /Resources << /ExtGState << ${states} >> /Font << /F1 7 0 R /F2 8 0 R >>${this.images ? ' /XObject << /I1 14 0 R >>' : ''} >>${this.links.length ? ` /Annots [${this.links.map(({ x, y, w, h, url }) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${n(x)} ${n(this.h - y - h)} ${n(x + w)} ${n(this.h - y)}] /A << /S /URI /URI (${url}) >> >>`).join(' ')}]` : ''} >>`,
      stream(Buffer.from(this.ink.join('\n'))), stream(bytes), stream(Buffer.from(map)), face('ABCDEF+NotoSans-Regular', 9), face('ABCDEF+NotoSans-Bold', 10), inner('ABCDEF+NotoSans-Regular', 11), inner('ABCDEF+NotoSans-Bold', 12),
      descriptor('ABCDEF+NotoSans-Regular'), descriptor('ABCDEF+NotoSans-Bold'), '<< /Producer (PDFKit) /Creator (PDFKit) >>',
      // Un damier de quatre couleurs : chaque coin se reconnaît, même tourné.
      ...this.images ? [Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length 12 >>\nstream\n'), Buffer.from([220, 30, 30, 30, 160, 60, 40, 70, 210, 240, 200, 40]), Buffer.from('\nendstream')])] : []];
    const parts = [Buffer.from('%PDF-1.3\n')], offsets = [];
    let length = parts[0].length;
    objects.forEach((body, index) => { const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), Buffer.from(body), Buffer.from('\nendobj\n')]); offsets.push(length); parts.push(part); length += part.length; });
    parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 13 0 R >>\nstartxref\n${length}\n%%EOF\n`));
    return Buffer.concat(parts);
  }
}

/** Zones avec titre, zones imbriquées, rectangles bordés, post-it nus, textes de toutes tailles, traits, dessins et ombre. */
export function retrospectiveBoard() {
  const board = new PdfkitBoard(4000, 1750.02);
  board.words(80, 40, 1500, 280, ['Bilan'], { size: 216 });
  // Une zone : son fond, puis sa bordure décalée d’une demi-épaisseur, son titre, et son contenu emboîté.
  board.object(80, 360, area => {
    area.outline(1200, 1200, { fill: '#e8f0fe', fillAlpha: 0.2 }).outline(1197, 1197, { stroke: '#5b7cfa', width: 3, at: 1.5 });
    area.words(20, 10, 900, 60, ['Ce qui a marché'], { size: 40 });
    area.shape(60, 120, 300, 200, { fill: '#ffe27a', stroke: '#c9a400', width: 3 }, ['Une idée assez longue', 'pour tenir sur deux', 'lignes'].slice(0, 3));
    area.shape(420, 120, 300, 200, { fill: '#a9e8c1', stroke: '#2c8a55', width: 3 }, ['Oui', 'Non']);
    area.shape(780, 120, 200, 200, { fill: '#ffb9c9' });
    area.object(60, 400, inner => {
      inner.outline(900, 600, { fill: '#ffffff' }).outline(898, 598, { stroke: '#999999', width: 2, at: 1 });
      inner.shape(40, 60, 300, 200, { fill: '#bcd9ff', stroke: '#2458a6', width: 3 }, [[['Mot ', {}], ['gras', { bold: true }]]]);
    });
  });
  board.shape(1400, 400, 300, 160, { fill: '#ffffff', stroke: '#333333', width: 3, radius: 24 }, ['Départ']);
  board.shape(1400, 640, 300, 160, { fill: '#333333', fillAlpha: 0, stroke: '#d33333', width: 3 }, ['Sans fond']);
  board.shape(1400, 880, 300, 160, { fill: '#ffd4a8', stroke: '#000000', strokeAlpha: 0, width: 3 }, ['Sans bord'], {}).shape(1400, 1120, 200, 200, { fill: '#ffe27a', stroke: '#c9a400', width: 3, rotate: 15 }, ['Penché']);
  board.stroke(1800, 400, '0 0 m 0 900 l', { width: 48, color: '#5b7cfa' }).stroke(1900, 400, '0 0 m 500 0 l').stroke(1900, 500, '0 0 m 80 -60 160 90 260 20 c 300 0 340 40 400 10 c', { color: '#cc00cc', width: 6 });
  board.words(1980, 480, 80, 60, ['3'], { size: 32 });
  board.object(2500, 400, card => card.outline(408, 308, { fill: '#000000', fillAlpha: 0.1, at: -4 }).outline(400, 300, { fill: '#ffffff' }));
  // Post-it sans bord : carrés et 5 sur 3, avec ou sans mots ; à côté, un bandeau coloré qui n’en est pas un.
  board.shape(2500, 1100, 138, 138, { fill: '#a9e8c1' }, ['Carré'], { size: 20 }).shape(2660, 1100, 230, 138, { fill: '#ffb9c9' }, ['Large'], { size: 20 }).shape(2910, 1100, 230, 138, { fill: '#ffb9c9' });
  board.shape(2500, 1300, 540, 130, { fill: '#bcd9ff' }, ['Un bandeau'], { size: 32 });
  // Tracés invisibles, puis une icône faite de deux dessins pleins.
  board.object(3300, 400, empty => empty.write('0 0 m 200 0 l 200 90 l h', '0 w', '/DeviceRGB CS 0 0 0 SCN', '/Gt0 gs', '/DeviceRGB cs 0 0 0 scn', '/Gs0 gs', 'S'));
  board.object(3300, 600, icon => icon.write('/DeviceRGB cs 0 0 0 scn', '/Gs100 gs', '0 0 m 47 10 l 30 30 l 44 69 l 12 50 l h f', '10 60 m 40 0 90 40 60 70 c 50 90 20 95 30 80 c 5 78 12 70 10 60 c h f'));
  board.words(2500, 800, 460, 200, ['Un texte libre qui passe à la', 'ligne tout seul.', 'Puis un vrai retour.'], { size: 32 });
  return board;
}

const lorem = 'Les participantes décrivent précisément les difficultés rencontrées pendant la préparation des ateliers de septembre et proposent une organisation plus régulière des rendez-vous communs avec les responsables ?'.split(' ');
/** Coupe des mots comme le ferait Mural, à la largeur offerte. */
function folded(words, room, size) {
  const lines = [];
  for (const word of words) {
    const next = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && measure(next, size) <= room) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}
/** Un tableau très large où chaque texte remplit presque sa boîte, une carte au nombre énorme et un trait sans longueur. */
export function denseBoard() {
  const board = new PdfkitBoard(9000.76, 1750.02), looks = [[800, 80, 26], [350, 170, 26], [138, 138, 16], [230, 138, 20], [300, 200, 26], [420, 110, 24], [540, 130, 32], [260, 90, 22]];
  let x = 60, y = 60, from = 0;
  for (let index = 0; index < 64; index += 1) {
    const [w, h, size] = looks[index % looks.length], border = index % 3 && w > 230 ? 3 : 0, room = w - 2 * (border / 2) - 13, count = Math.max(1, Math.floor((h - border) / (size * 1.21)));
    let words = [];
    // Autant de mots que la boîte en montre dans l’original.
    for (let at = 0; at < 60; at += 1) {
      const more = [...words, lorem[(from + at) % lorem.length]];
      if (more.some(word => measure(word, size) > room) || folded(more, room, size).length > count) break;
      words = more;
    }
    from += words.length;
    if (x + w > 8800) { x = 60; y += 260; }
    board.shape(x, y, w, h, { fill: ['#ffe27a', '#bcd9ff', '#a9e8c1'][index % 3], ...(border && { stroke: '#2458a6', width: border }) }, folded(words, room, size), { size, border: border / 2 });
    x += w + 60;
  }
  board.object(6000, 1380, card => card.outline(536, 336, { fill: '#383838', fillAlpha: 0.1, at: -3 }).outline(530, 330, { fill: '#ffffff', stroke: '#cccccc', width: 1 })
    .words(30, 20, 460, 40, [[['Total', { bold: true }]]], { size: 24, color: '#2458a6' }).words(30, 70, 460, 250, ['42'], { size: 216 }));
  // Des chiffres énormes dans des post-it, et des citations que leur guillemet fait déborder.
  [82, 90, 100, 100, 130].forEach((size, index) => board.shape(200 + index * 160, 1560, 138, 138, { fill: '#ffe27a' }, [[[String(index + 1), { bold: true }]]], { size, border: 0 }));
  const quotes = ['« Nous voulons surtout préparer ensemble les prochaines rencontres de la rentrée »', '“ Nous voulons surtout préparer ensemble les prochaines rencontres de rentrée ”', '" Nous voulons préparer ensemble les toutes prochaines rencontres de rentrée "'];
  for (let index = 0; index < 12; index += 1) { const w = 262 + index * 9, lines = folded(quotes[index % 3].split(' '), w - 13, 30); board.words(1200 + index * 380, 1200, w, lines.length * 36.3 + 13, lines, { size: 30 }); }
  // Un corps de plusieurs lignes, puis un grand nombre juste dessous.
  const body = folded(lorem.slice(0, 16), 447, 26);
  board.object(7300, 1160, card => card.outline(500, 520, { fill: '#ffffff', stroke: '#cccccc', width: 1 }).words(20, 10, 460, body.length * 31.5, body, { size: 26 }).words(20, 10 + body.length * 31.5, 460, 220, ['73'], { size: 180 }));
  board.object(7000, 1200, empty => empty.write('1.5 1.5 m 1.5 1.5 l', '3 w', '[] 0 d', '/DeviceRGB CS 0 0 0 SCN', '/Gt100 gs', 'S'));
  return board;
}

/** Ce qu’un atelier mêle vraiment : images posées, tournées et rognées, flèches entre post-it, objets et textes inclinés, dans une zone et dehors. */
export function mixedBoard() {
  const board = new PdfkitBoard(5200, 3000);
  board.object(100, 100, area => {
    area.outline(2000, 1400, { fill: '#e8f0fe', fillAlpha: 0.4 }).outline(1997, 1397, { stroke: '#5b7cfa', width: 3, at: 1.5 });
    area.words(20, 10, 900, 60, ['Parcours'], { size: 40 });
    area.shape(100, 200, 200, 200, { fill: '#ffe27a' }, ['Départ'], { size: 24 }).shape(700, 200, 200, 200, { fill: '#a9e8c1' }, ['Arrivée'], { size: 24 });
    area.arrow(300, 300, 700, 300).picture(1000, 200, 320, 240).picture(1500, 200, 320, 240, { rotate: 20 });
    area.shape(200, 700, 200, 200, { fill: '#ffb9c9', rotate: -12 }, ['Penché', 'deux lignes'], { size: 24 });
  });
  board.shape(2400, 200, 300, 160, { fill: '#ffffff', stroke: '#333333', width: 3 }, ['Étape 1']).shape(3000, 700, 300, 160, { fill: '#ffffff', stroke: '#333333', width: 3 }, ['Étape 2']);
  board.arrow(2700, 280, 3000, 780).arrow(3150, 860, 3150, 1300, { open: true }).shape(3000, 1300, 300, 160, { fill: '#ffffff', stroke: '#333333', width: 3 }, ['Étape 3']);
  board.picture(3600, 200, 600, 400, { crop: [100, 50, 300, 200] }).picture(3600, 800, 300, 300, { alpha: 0.5 });
  board.object(4300, 300, text => text.write('q').lettering(500, 60, ['Un titre incliné'], { size: 36, align: 'left', middle: false, border: 0 }).write('Q'), { rotate: 30 });
  board.object(4300, 1200, text => text.write('q').lettering(500, 60, ['À la verticale'], { size: 36, align: 'left', middle: false, border: 0 }).write('Q'), { rotate: -90 });
  return board;
}

const keepGlyph = (board, letter) => board.used.set(glyph(letter), letter);
/** Ce qu’un second atelier ajoute : formes peintes deux fois, rangée d’icônes et leurs libellés, titres voisins, liens partiels, lignes centrées décalées. */
export function iconsBoard() {
  const board = new PdfkitBoard(4200, 2200), yellow = { fill: '#ffe27a', radius: 8 }, green = { fill: '#a9e8c1', radius: 8 };
  for (let index = 0; index < 6; index += 1) board.twice(100 + index * 320, 100, 288, 168, index % 2 ? yellow : green, [`Note ${index}`], { size: 24, border: 0 });
  board.twice(2100, 100, 400, 120, { fill: '#2458a6', radius: 24 }, ['Un bouton'], { size: 28, color: '#ffffff', border: 0 });
  // Deux notes vraiment empilées, différentes ; puis deux pareilles, séparées par un trait.
  board.shape(2600, 100, 168, 168, yellow, ['Dessous'], { size: 20, border: 0 }).shape(2600, 100, 168, 168, green, ['Dessus'], { size: 20, border: 0 });
  board.shape(2900, 100, 168, 168, yellow).stroke(2880, 184, '0 0 m 220 0 l').shape(2900, 100, 168, 168, yellow);
  // Une rangée d’icônes : un disque et un corps dans un même bloc, un libellé chacun, presque collés.
  let x = 100;
  for (const word of ['Nord', 'Sud', 'Est']) {
    const wide = measure(word, 20);
    board.object(x, 500, icon => icon.write('/DeviceRGB cs 0.2 0.3 0.8 scn', '/Gs100 gs', '12 8 m 12 12.4 8.4 16 4 16 c -0.4 16 -4 12.4 -4 8 c -4 3.6 -0.4 0 4 0 c 8.4 0 12 3.6 12 8 c h f', '-8 40 m -8 26 -2 18 4 18 c 10 18 16 26 16 40 c 9 34 1 46 -8 40 c h f'));
    board.label(x, 570, word, { size: 20 });
    x += wide + 2;
  }
  // Le corps d’abord, le disque ensuite, chacun dans son bloc, sous une même découpe ; puis une forme seule sous la sienne.
  const inked = (path, color) => ['q', '1 0 0 1 0 0 cm', `/DeviceRGB cs ${color} scn`, '/Gs100 gs', path, 'f', 'Q'];
  const disc = '12 8 m 12 12.4 8.4 16 4 16 c -0.4 16 -4 12.4 -4 8 c -4 3.6 -0.4 0 4 0 c 8.4 0 12 3.6 12 8 c h';
  for (let index = 0; index < 4; index += 1) {
    board.write('q', `1 0 0 1 ${700 + index * 60} 500 cm`, 'q', '0.8 0 0 0.8 0 0 cm', 'q', '-10 -2 36 54 re W n', '1.1 0 0 1.1 0 0 cm', 'q',
      ...inked('-8 40 m -8 26 -2 18 4 18 c 10 18 16 26 16 40 c 9 34 1 46 -8 40 c h', '0.2 0.3 0.8'), ...inked(disc, '0.9 0.5 0.1'), 'Q', 'Q', 'Q', 'Q');
  }
  board.write('q', '1 0 0 1 1000 500 cm', 'q', '-10 -2 36 54 re W n', ...inked('0 0 m 24 0 l 24 30 l 0 30 l h', '0.2 0.6 0.4'), 'Q', 'Q');
  // Une zone dont le grand titre est un peu plus bas que le petit titre d’un rectangle posé dedans.
  board.object(100, 700, area => {
    area.outline(1600, 1200, { fill: '#eef3ff' }).outline(1597, 1197, { stroke: '#5b7cfa', width: 3, at: 1.5 });
    area.object(900, 20, inner => { inner.outline(600, 500, { fill: '#ffffff' }); inner.words(20, 8, 400, 40, ['Petit titre'], { size: 20 }); inner.shape(40, 100, 168, 168, yellow, ['a'], { size: 20, border: 0 }); });
    area.words(40, 50, 700, 80, ['Grand titre'], { size: 56 });
    area.shape(60, 300, 168, 168, yellow, ['b'], { size: 20, border: 0 }).shape(300, 300, 168, 168, green, ['c'], { size: 20, border: 0 });
  });
  // Un lien sur la première ligne seulement, dans un post-it ; un autre sur tout un texte.
  board.shape(1900, 700, 288, 168, yellow, ['Voir le guide', 'avant lundi'], { size: 24, border: 0 }).address(1900 + (288 - measure('Voir le guide', 24)) / 2, 754, measure('Voir le guide', 24), 30, 'https://exemple.test/guide');
  board.words(1900, 1000, 500, 40, ['Tout mène au site'], { size: 24 }).address(1900, 1000, 300, 36, 'https://exemple.test/site');
  // Le lien de la première ligne est écrit deux fois : sans encre à sa place, puis pour de vrai après les autres lignes, dans un sous-bloc décalé.
  board.object(2300, 700, note => {
    const size = 22, word = 'Le guide', dash = ' - à lire', left = (288 - measure(word + dash, size)) / 2, blue = '#1a56db';
    note.outline(288, 168, yellow).write('q', '0 0 288 168 re W n', '1 0 0 1 0 30 cm');
    const run = (text, x, y, { color = '#1a1a1a', alpha = 100 } = {}) => {
      for (const letter of text) keepGlyph(note, letter);
      note.write('q', `/DeviceRGB cs ${rgb(color)} scn`, `/Gs${alpha} gs`, `1 0 0 -1 0 ${n(note.h)} cm`, 'BT', `1 0 0 1 ${n(x)} ${n(note.h - y)} Tm`, `/F1 ${size} Tf`, `[<${[...text].map(letter => hex4(glyph(letter))).join('')}>] TJ`, 'ET', 'Q');
    };
    run(word, left, 24, { alpha: 0 });
    run(dash, left + measure(word, size), 24);
    run('avant la réunion', (288 - measure('avant la réunion', size)) / 2, 52);
    run('de jeudi', (288 - measure('de jeudi', size)) / 2, 80);
    note.write('q', `1 0 0 1 ${n(left)} 0 cm`, 'q').outline(measure(word, size), 28, { stroke: '#000000', strokeAlpha: 0, radius: 4 });
    run(word, 0, 24, { color: blue });
    note.write('q', `0 27 m ${n(measure(word, size))} 27 l`, '1 w', `/DeviceRGB CS ${rgb(blue)} SCN`, '/Gt100 gs', 'S', 'Q', 'Q', 'Q', 'Q');
  }).address(2300 + (288 - measure('Le guide - à lire', 22)) / 2, 734, measure('Le guide', 22), 26, 'https://exemple.test/lire');
  // Plusieurs lignes entières dans un cadre transparent, dont la plus longue le remplit presque.
  const verses = ['Premier point, avec une explication qui occupe presque toute la largeur', 'Deuxième point plus court', 'Troisième point'], full = measure(verses[0], 24) + 20;
  board.object(2700, 700, card => card.outline(full, 320, { fill: '#ffffff', fillAlpha: 0, stroke: '#333333', width: 2 }).words(4, 10, full - 8, 110, verses, { size: 24 }));
  // Les mêmes, écrites ligne à ligne sans boîte de découpe.
  board.object(2700, 1100, card => { card.outline(full, 320, { fill: '#ffffff', fillAlpha: 0, stroke: '#333333', width: 2 }); verses.forEach((line, index) => card.label(10, 30 + index * 29, line.replace('point', 'vers'), { size: 24 })); });
  // Centré, sauf que la première ligne finit par une espace et un tiret.
  const first = 'Alpha beta ', size = 24;
  board.object(1900, 1200, card => {
    card.outline(420, 200, { fill: '#ffffff', stroke: '#333333', width: 2 }).write('q');
    for (const [index, line] of [`${first}-`, 'gamma delta epsilon', 'zeta'].entries()) card.label((420 - measure(index ? line : first.trim(), size)) / 2 + (index ? 0 : 14), 70 + index * 29, line, { size });
    card.write('Q');
  });
  board.words(100, 2000, 1180, 60, ['Une longue phrase d’une seule ligne que la police du tableau, plus large que celle du PDF, ferait sortir de sa boîte'], { size: 22 });
  return board;
}
