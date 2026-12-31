/**
 * PDF vectoriels inventés, écrits à la main : aucun ne vient de Mural, et rien ne dit que ses exports leur ressemblent.
 * Unités du PDF, mais l’ordonnée part du haut, comme sur un tableau.
 */
const k = 0.5523;
const n = value => Number(value.toFixed(3));
const rgb = hex => [1, 3, 5].map(at => n(Number.parseInt(hex.slice(at, at + 2), 16) / 255)).join(' ');
// Latin de l’ouest : les seules lettres de WinAnsi dont ces essais ont besoin.
const winAnsi = text => [...text].map(letter => ({ '’': '\\222', '•': '\\225', '…': '\\205', 'œ': '\\234', '(': '\\(', ')': '\\)', '\\': '\\\\' })[letter]
  ?? (letter.charCodeAt(0) > 126 ? `\\${letter.charCodeAt(0).toString(8).padStart(3, '0')}` : letter)).join('');
const widths = { default: 0.556, ' ': 0.278, i: 0.222, l: 0.222, j: 0.222, t: 0.278, f: 0.278, r: 0.333, m: 0.833, w: 0.722, M: 0.833, W: 0.944, I: 0.278, '’': 0.222, '.': 0.278, ',': 0.278, '-': 0.333, s: 0.5, c: 0.5, k: 0.5, v: 0.5, x: 0.5, y: 0.5, z: 0.5 };
export const textWidth = (text, size) => [...text].reduce((sum, letter) => sum + (widths[letter] ?? (letter >= 'A' && letter <= 'Z' ? 0.68 : widths.default)), 0) * size;

export class Sheet {
  constructor(width = 1600, height = 1000) { Object.assign(this, { width, height, ink: [], resources: new Map(), images: [], links: [], layers: [] }); }
  y(value) { return n(this.height - value); }
  write(...lines) { this.ink.push(...lines); return this; }
  within(paint, { alpha = 1, rotate = 0, cx = 0, cy = 0, clip } = {}) {
    this.write('q');
    if (alpha < 1) this.write(`/A${Math.round(alpha * 100)} gs`);
    if (clip) this.write(`${n(clip[0])} ${this.y(clip[1] + clip[3])} ${n(clip[2])} ${n(clip[3])} re W n`);
    if (rotate) {
      const turn = -rotate * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn), py = this.height - cy;
      this.write([cos, sin, -sin, cos, cx - cx * cos + py * sin, py - cx * sin - py * cos].map(value => value.toFixed(6)).join(' ') + ' cm');
    }
    paint(this);
    return this.write('Q');
  }
  finish(fill, stroke, width = 1) { return [fill && `${rgb(fill)} rg`, stroke && `${rgb(stroke)} RG ${width} w`].filter(Boolean).join(' '); }
  paint(path, { fill, stroke, width, dash }) {
    return this.write(this.finish(fill, stroke, width), `[${dash?.join(' ') ?? ''}] 0 d`, path, fill && stroke ? 'B' : fill ? 'f' : 'S');
  }
  rect(x, y, w, h, look) { return this.paint(`${n(x)} ${this.y(y + h)} ${n(w)} ${n(h)} re`, look); }
  round(x, y, w, h, r, look) {
    const [l, b, t, right] = [x, this.height - y - h, this.height - y, x + w], c = r * (1 - k);
    return this.paint([`${n(l + r)} ${n(b)} m ${n(right - r)} ${n(b)} l`, `${n(right - c)} ${n(b)} ${n(right)} ${n(b + c)} ${n(right)} ${n(b + r)} c ${n(right)} ${n(t - r)} l`,
      `${n(right)} ${n(t - c)} ${n(right - c)} ${n(t)} ${n(right - r)} ${n(t)} c ${n(l + r)} ${n(t)} l`, `${n(l + c)} ${n(t)} ${n(l)} ${n(t - c)} ${n(l)} ${n(t - r)} c ${n(l)} ${n(b + r)} l`,
      `${n(l)} ${n(b + c)} ${n(l + c)} ${n(b)} ${n(l + r)} ${n(b)} c h`].join(' '), look);
  }
  ellipse(x, y, w, h, look) {
    const [cx, cy, a, b] = [x + w / 2, this.height - y - h / 2, w / 2, h / 2], p = (dx, dy) => `${n(cx + a * dx)} ${n(cy + b * dy)}`;
    return this.paint(`${p(1, 0)} m ${p(1, k)} ${p(k, 1)} ${p(0, 1)} c ${p(-k, 1)} ${p(-1, k)} ${p(-1, 0)} c ${p(-1, -k)} ${p(-k, -1)} ${p(0, -1)} c ${p(k, -1)} ${p(1, -k)} ${p(1, 0)} c h`, look);
  }
  polygon(points, look) { return this.paint(points.map(([x, y], index) => `${n(x)} ${this.y(y)} ${index ? 'l' : 'm'}`).join(' ') + ' h', look); }
  line(points, look) { return this.paint(points.map(([x, y], index) => `${n(x)} ${this.y(y)} ${index ? 'l' : 'm'}`).join(' '), look); }
  curve([x, y], [ax, ay, bx, by, cx, cy], look) { return this.paint(`${n(x)} ${this.y(y)} m ${n(ax)} ${this.y(ay)} ${n(bx)} ${this.y(by)} ${n(cx)} ${this.y(cy)} c`, look); }
  /** `letters` : lettre à lettre, comme certains générateurs. `mode` 3 : invisible. */
  text(x, y, text, { size = 16, color = '#222222', bold, italic, letters, mode = 0, align = 'left' } = {}) {
    const from = align === 'center' ? x - textWidth(text, size) / 2 : x, font = bold ? 'F2' : italic ? 'F3' : 'F1';
    this.write(`BT ${rgb(color)} rg ${mode} Tr /${font} ${size} Tf`);
    if (letters) { let at = from; for (const letter of text) { this.write(`1 0 0 1 ${n(at)} ${this.y(y)} Tm (${winAnsi(letter)}) Tj`); at += textWidth(letter, size); } }
    else this.write(`1 0 0 1 ${n(from)} ${this.y(y)} Tm (${winAnsi(text)}) Tj`);
    return this.write('ET');
  }
  note(x, y, fill, lines, { side = 138, size = 16, shadow = true, ...options } = {}) {
    return this.within(sheet => {
      if (shadow) sheet.within(under => under.rect(x + 2, y + 4, side, side, { fill: '#000000' }), { alpha: 0.2 });
      sheet.rect(x, y, side, side, { fill });
      lines.forEach((line, index) => sheet.text(x + side / 2, y + side / 2 + (index - (lines.length - 1) / 2) * size * 1.25 + size * 0.35, line, { size, align: 'center' }));
    }, { cx: x + side / 2, cy: y + side / 2, ...options });
  }
  /** Damier de deux couleurs ; `soft` : ombre floue faite d’une image noire et d’un masque. */
  image(x, y, w, h, { colors = ['#1155cc', '#cc5511'], soft = false } = {}) {
    const name = `I${this.images.length}`;
    this.images.push({ name, colors, soft });
    return this.write('q', `${n(w)} 0 0 ${n(h)} ${n(x)} ${this.y(y + h)} cm`, `/${name} Do`, 'Q');
  }
  gradient(x, y, w, h) { return this.write('q', `${n(x)} ${this.y(y + h)} ${n(w)} ${n(h)} re W n`, `${n(w)} 0 0 ${n(h)} ${n(x)} ${this.y(y + h)} cm`, '/S0 sh', 'Q'); }
  hidden(paint) { this.write('/OC /Cache BDC'); paint(this); return this.write('EMC'); }
  link(x, y, w, h, url) { this.links.push({ box: [n(x), this.y(y + h), n(x + w), this.y(y)], url }); return this; }
}

/** Assemble des pages en un fichier, avec sa table de références. `extra` : entrées du catalogue, pour les fichiers piégés. */
export function pdfFile(sheets, { extra = '', producer } = {}) {
  const objects = [undefined, undefined];
  const add = body => objects.push(body) && objects.length;
  const stream = (body, entries = '') => add(Buffer.concat([Buffer.from(`<< ${entries} /Length ${body.length} >>\nstream\n`), Buffer.from(body, 'latin1'), Buffer.from('\nendstream')]));
  const fonts = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'].map(name => add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`));
  const layer = add('<< /Type /OCG /Name (Cache) >>');
  const shading = add('<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 1 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >> >>');
  const alphas = Array.from({ length: 99 }, (_, index) => `/A${index + 1} << /ca ${(index + 1) / 100} /CA ${(index + 1) / 100} >>`).join(' ');
  // Masque de luminosité : un grand rectangle blanc montre, un rectangle noir, qui découpe aussi, cache.
  const mask = stream('1 g 0 0 1600 1000 re f 0 g 600 480 400 60 re W f', '/Type /XObject /Subtype /Form /BBox [0 0 1600 1000] /Group << /S /Transparency /CS /DeviceGray >> /Resources << >>');
  const kids = sheets.map(sheet => {
    const images = sheet.images.map(({ name, colors, soft }) => {
      const side = 24;
      const cells = Array.from({ length: side * side }, (_, index) => (Math.floor(index % side / 6) + Math.floor(index / side / 6)) % 2);
      const points = Buffer.from(cells.flatMap(cell => soft ? [0, 0, 0] : [1, 3, 5].map(at => Number.parseInt(colors[cell].slice(at, at + 2), 16))));
      const mask = soft ? stream(Buffer.from(cells.map((_, index) => { const edge = Math.min(index % side, side - 1 - index % side, Math.floor(index / side), side - 1 - Math.floor(index / side)); return Math.min(80, edge * 25); })).toString('latin1'),
        `/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceGray /BitsPerComponent 8`) : undefined;
      return `/${name} ${stream(points.toString('latin1'), `/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /ColorSpace /DeviceRGB /BitsPerComponent 8${mask ? ` /SMask ${mask} 0 R` : ''}`)} 0 R`;
    });
    const contents = stream(sheet.ink.join('\n'));
    const links = sheet.links.map(({ box, url }) => add(`<< /Type /Annot /Subtype /Link /Rect [${box.join(' ')}] /Border [0 0 0] /A << /S /URI /URI (${url}) >> >>`));
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${sheet.width} ${sheet.height}] /Contents ${contents} 0 R /Annots [${links.map(id => `${id} 0 R`).join(' ')}]`
      + ` /Resources << /Font << /F1 ${fonts[0]} 0 R /F2 ${fonts[1]} 0 R /F3 ${fonts[2]} 0 R >> /ExtGState << ${alphas} /Masked << /SMask << /S /Luminosity /G ${mask} 0 R >> >> >> /Shading << /S0 ${shading} 0 R >> /Pattern << /P0 << /PatternType 2 /Shading ${shading} 0 R /Matrix [1600 0 0 1000 0 0] >> >> /Properties << /Cache ${layer} 0 R >> /XObject << ${images.join(' ')} >> >> >>`);
  });
  objects[0] = `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [${layer} 0 R] /D << /OFF [${layer} 0 R] >> >> ${extra} >>`;
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(id => `${id} 0 R`).join(' ')}] >>`;
  const info = producer && add(`<< /Producer (${producer}) /Title (Titre secret) /Author (Autrice secrète) >>`);
  const parts = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')], offsets = [];
  let length = parts[0].length;
  for (const [index, body] of objects.entries()) {
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'), Buffer.from('\nendobj\n')]);
    offsets.push(length);
    parts.push(part);
    length += part.length;
  }
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${info ? `/Info ${info} 0 R ` : ''}>>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** Un atelier inventé : tout ce que la reprise sait reconnaître, et ce qu’elle doit garder en image. */
export function workshopSheet() {
  const sheet = new Sheet();
  sheet.rect(0, 0, 1600, 1000, { fill: '#ffffff' });
  sheet.rect(40, 80, 640, 420, { fill: '#eef2f5', stroke: '#8899a6', width: 2 }).text(56, 116, 'Zone des idées', { size: 24, bold: true });
  sheet.note(80, 160, '#ffe27a', ['Une première', 'idée assez', 'longue']).note(270, 160, '#a9e8c1', ['Oui']).note(460, 160, '#ffb9c9', ['Penché'], { rotate: 12 });
  sheet.image(70, 322, 168, 168, { soft: true }).note(80, 330, '#bcd9ff', ['Ombre floue'], { shadow: false });
  sheet.text(760, 90, 'Titre de l’atelier', { size: 44, bold: true, color: '#0b3d91' });
  ['Un paragraphe libre qui occupe', 'plusieurs lignes parce que sa', 'largeur est limitée.'].forEach((line, index) => sheet.text(760, 140 + index * 20, line, { letters: index === 1 }));
  sheet.round(760, 260, 200, 100, 14, { fill: '#ffffff', stroke: '#dd3333', width: 3 }).text(860, 316, 'Départ', { align: 'center' });
  sheet.rect(1200, 260, 180, 100, { fill: '#ddeeff', stroke: '#333333', width: 2 }).text(1290, 316, 'Arrivée', { align: 'center' });
  sheet.line([[962, 310], [1187, 310]], { stroke: '#333333', width: 3 }).polygon([[1199, 310], [1186, 303], [1186, 317]], { fill: '#333333' });
  sheet.polygon([[860, 520], [960, 590], [860, 660], [760, 590]], { fill: '#ffcc66', stroke: '#aa6600', width: 2 });
  sheet.ellipse(1040, 520, 160, 110, { fill: '#d9f2e6', stroke: '#006633', width: 2 });
  sheet.curve([1260, 600], [1320, 480, 1380, 720, 1480, 580], { stroke: '#cc00cc', width: 4 });
  sheet.image(80, 560, 220, 140);
  sheet.gradient(360, 560, 160, 120);
  sheet.link(760, 60, 360, 40, 'https://exemple.test/page');
  return sheet;
}
