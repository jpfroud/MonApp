import { crc32, deflateSync } from 'node:zlib';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { powerPointFixture } from './powerpoint.mjs';

// Synthetic ShapeSheet values use Visio's internal inches even for cells displayed in millimeters.
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relationship = 'http://schemas.microsoft.com/visio/2010/relationships';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const opc = 'http://schemas.openxmlformats.org/package/2006';
const ns = `xmlns="http://schemas.microsoft.com/office/visio/2011/1/core" xmlns:r="${office}" xml:space="preserve"`;
const mime = 'application/vnd.ms-visio';
const pageMetrics = { w: 210 / 25.4, h: 297 / 25.4 };
const rel = id => `<Rel r:id="rId${id}"/>`;
const cell = (name, value, unit = '') => `<Cell N="${name}" V="${value}"${unit ? ` U="${unit}"` : ''}/>`;
const cells = (values, unit) => Object.entries(values).map(([name, value]) => cell(name, value, unit)).join('');
const transform = (pinX, pinY, width, height) => cells({
  PinX: pinX, PinY: pinY, Width: width, Height: height, LocPinX: width / 2, LocPinY: height / 2,
}, 'MM');
const row = (kind, index, values) => `<Row T="${kind}" IX="${index}">${cells(values)}</Row>`;
const geometry = (rows, hidden = false) => `<Section N="Geometry" IX="0">${cells({ NoFill: Number(hidden), NoLine: Number(hidden), NoShow: 0 })}${rows}</Section>`;
const polygon = (points, hidden = false) => geometry(points.map(([X, Y], index) => row(index ? 'LineTo' : 'MoveTo', index + 1, { X, Y })).join(''), hidden);
const rectangle = (w, h, hidden = false) => polygon([[0, 0], [w, 0], [w, h], [0, h], [0, 0]], hidden);
const diamond = (w, h) => polygon([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2], [w / 2, 0]]);
const ellipse = (w, h) => geometry(row('Ellipse', 1, { X: w / 2, Y: h / 2, A: w, B: h / 2, C: w / 2, D: h }));
const label = value => `<Text><cp IX="0"/><pp IX="0"/>${value}</Text>`;
const shape = (id, name, content, master = '') => `<Shape ID="${id}" Name="${name}" NameU="${name}" Type="Shape"${master ? ` Master="${master}"` : ''}>${content}</Shape>`;
const relationships = items => `<Relationships xmlns="${opc}/relationships">${items.map(([id, kind, target, external]) =>
  `<Relationship Id="rId${id}" Type="${kind.includes('/') ? kind : `${relationship}/${kind}`}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

export const visioFixtureTitles = ['Analyse & décisions', 'Suivi d’équipe'];
export const visioMetricPage = pageMetrics;
export const visioFixtureText = 'Compte rendu & décisions\nÀ vérifier';

function pngChunk(kind, data) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(kind, 4, 'ascii');
  chunk.set(data, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

export function visioPngFixture({ width = 24, height = 18, animated = false, corruptPixels = false } = {}) {
  const original = Buffer.from(unzipSync(powerPointFixture())['ppt/media/picture.png']);
  const header = Buffer.from(original.subarray(16, 29));
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  const generated = width !== 24 || height !== 18;
  if (generated) {
    header.writeUInt8(1, 8);
    header.writeUInt8(0, 9);
  }
  const chunks = [original.subarray(0, 8), pngChunk('IHDR', header)];
  if (animated) {
    const control = Buffer.alloc(8);
    control.writeUInt32BE(1, 0);
    const frame = Buffer.alloc(26);
    frame.writeUInt32BE(width, 4);
    frame.writeUInt32BE(height, 8);
    frame.writeUInt16BE(1, 20);
    frame.writeUInt16BE(10, 22);
    chunks.push(pngChunk('acTL', control), pngChunk('fcTL', frame));
  }
  if (corruptPixels || generated) {
    const scanlines = Buffer.alloc(corruptPixels ? 1 : (1 + Math.ceil(width / 8)) * height);
    chunks.push(pngChunk('IDAT', deflateSync(scanlines)), pngChunk('IEND', Buffer.alloc(0)));
  } else chunks.push(original.subarray(33));
  return Buffer.concat(chunks);
}

export function visioInterlacedPngFixture() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(24, 0);
  header.writeUInt32BE(18, 4);
  header[8] = 1;
  header[12] = 1;
  // The seven pass sizes include one filter byte per scanline.
  const scanlines = Buffer.alloc(6 + 6 + 4 + 10 + 12 + 27 + 36);
  const compressed = deflateSync(scanlines);
  return Buffer.concat([
    visioPngFixture().subarray(0, 8), pngChunk('IHDR', header),
    pngChunk('IDAT', compressed.subarray(0, 4)), pngChunk('IDAT', compressed.subarray(4)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Synthetic 24 × 18 JPEGs with red, green, blue and yellow quadrants in reading order.
const baselineJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAgMDAwMDBAcFBAQEBAkGBwUHCgkLCwoJCgoMDREODAwQDAoKDhQPEBES' +
  'ExMTCw4UFhQSFhESExL/2wBDAQMDAwQEBAgFBQgSDAoMEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhIS' +
  'EhISEhISEhL/wAARCAASABgDAREAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAACAcJ/8QALhAAAAIFBw0AAAAAAAAAAAAAABEB' +
  'AwQFFQIHEhMUFtEICUVGVFWDhZGTlMLE/8QAGAEAAwEBAAAAAAAAAAAAAAAABQcICQr/xAAzEQAAAwMIBQ0AAAAAAAAAAAAAERIB' +
  'AgMEBQYIExUxVRaEk8TSFBcjQkRFRlOBgpLC0f/aAAwDAQACEQMRAD8Ai4SQ0gFEmj0twfcD5f1fUQFXm7h1ndxRAPEAgVRdu21r' +
  '70rEaxc39Esrk+xh8Is7TylWZx9tE4gr8hFmUv2/EbVK3hUQ+qtUhC2gdpMqRkZI6IELV05qkExXHdMByTr5QqydZDUmwJSGMMja' +
  'R4G0sWg3M8R+ky78a2V2ZItulSo1JWpKkumRGTDwYFhdZy7odfhq8BC17Th57/yb+g1oZRvL4Oyc4RkqOgAJ8L/N+a+8u+kZ717/' +
  'AA/rO7hh0D7R7fsF8M9wwh//2Q==';
const progressiveJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAgMDAwMDBAcFBAQEBAkGBwUHCgkLCwoJCgoMDREODAwQDAoKDhQPEBES' +
  'ExMTCw4UFhQSFhESExL/2wBDAQMDAwQEBAgFBQgSDAoMEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhISEhIS' +
  'EhISEhISEhL/wgARCAASABgDAREAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAABwYI/8QAGAEAAwEBAAAAAAAAAAAAAAAABAYH' +
  'CAn/2gAMAwEAAhADEAAAAYtI0hRDwCiHgAprGzrELOWIUbkroAnr+e2Ffz2w/wD/xAAdEAABAwUBAAAAAAAAAAAAAAAAAgMQAQUG' +
  'BxMU/9oACAEBAAEFAi0R1WYImj55WY1/H//EACoRAAEBBAYLAAAAAAAAAAAAABECAAEFEBIVMVSS0QQHFCIjQ0SBg8HD/9oACAED' +
  'AQE/AW159B5PnKvoreV41ZtoanxM7dxaNlPeBtBIIc1TQ27owuylAeZ29y//xAAqEQAAAggCCwAAAAAAAAAAAAADEQABAgQHEBIU' +
  'BRMWMUFFUlSDkZLD0f/aAAgBAgEBPwFB9ktH8J5UPwZ+JGl1AcbG0YUGeYdKqTKjWSXbxxr7yjvu/qeuX//EACUQAAADBAsAAAAA' +
  'AAAAAAAAAAABAwQQERMCEiEyM1KBg5GSwv/aAAgBAQAGPwIK6Ov0uQ3TiJSEuFa3MMJLoTm/b9O//8QAGxAAAQQDAAAAAAAAAAAA' +
  'AAAAABAgIYFh8PH/2gAIAQEAAT8hNdp3ZikTCzWI/9oADAMBAAIAAwAAABBN8Jf/AP/EABoRAAICAwAAAAAAAAAAAAAAAAERICEx' +
  'cYH/2gAIAQMBAT8QgRiyjVunSBJoPAjGD//EAB8RAAIBAgcAAAAAAAAAAAAAAAERABAxICFBYcHR8f/aAAgBAgEBPxCc1UG3mloO' +
  'SGmU7Mq5npu8Ff/EAB0QAAEDBQEAAAAAAAAAAAAAABEAASEQIGHB8JH/2gAIAQEAAT8QqPWbWFZWeYkCG8ZdRqz/AP/Z';

const progressiveGrayJpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRE' +
  'NDg8QEBEQCgwSExIQEw8QEBD/wgALCAASABgBAREA/8QAFQABAQAAAAAAAAAAAAAAAAAABgf/2gAIAQEAAAABgidQ9UqQKl' +
  'V//8QAFxABAQEBAAAAAAAAAAAAAAAABQAQFf/aAAgBAQABBQKFzlmQZRlyi8Dz/8QAIBAAAAUEAwEAAAAAAAAAAAAAAAIDB' +
  'BA1gpPBJUJDYf/aAAgBAQAGPwILW7inNcJQtxzXr4l+imtcJYWt3H//xAAZEAACAwEAAAAAAAAAAAAAAAAA8BAgwYH/2gAI' +
  'AQEAAT8hmHjBOHAgZRP/2gAIAQEAAAAQ33//xAAWEAEBAQAAAAAAAAAAAAAAAAABICH/2gAIAQEAAT8QjKKdPMZJf//Z';

export function visioProgressiveGrayFixture() {
  return Buffer.from(progressiveGrayJpeg, 'base64');
}

export function visioProgressiveColorScansFixture({ firstComponentQuantizers = [1], width = 24, height = 18 } = {}) {
  const segment = (marker, payload) => Buffer.from([0xff, marker, 0, payload.length + 2, ...payload]);
  const quantizer = value => segment(0xdb, [0, ...Array(64).fill(value)]);
  const frame = segment(0xc2, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const zeroCode = [1, ...Array(15).fill(0), 0];
  const huffman = segment(0xc4, [0, ...zeroCode, 0x10, ...zeroCode]);
  const dc = component => segment(0xda, [1, component, 0, 0, 0, 0]);
  const ac = component => segment(0xda, [1, component, 0, 1, 63, 0]);
  // Each scan codes one zero bit per block and then pads the last byte with ones.
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  const entropy = Buffer.alloc(Math.ceil(blocks / 8));
  if (blocks % 8) entropy[entropy.length - 1] = (1 << (8 - blocks % 8)) - 1;
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), quantizer(1), frame, huffman,
    dc(1), entropy, ...firstComponentQuantizers.map(quantizer), ac(1), entropy,
    // All scans of a component finish before the next component reuses the destination.
    quantizer(2), dc(2), entropy, ac(2), entropy,
    quantizer(3), dc(3), entropy, ac(3), entropy,
    Buffer.from([0xff, 0xd9]),
  ]);
}

export function visioJpegFixture({
  progressive = false, orientation, width, height, truncated = false, invalidQuantizer = false, invalidProgressiveScan = false,
} = {}) {
  const bytes = Buffer.from(progressive ? progressiveJpeg : baselineJpeg, 'base64');
  if (invalidProgressiveScan) {
    if (!progressive) throw new Error('Choisissez la fixture progressive.');
    const scan = bytes.lastIndexOf(Buffer.from([0xff, 0xda]));
    const headerEnd = scan + 2 + bytes.readUInt16BE(scan + 2);
    bytes[headerEnd - 2] = 64; // Invalid spectral end in the last scan. Keep the end-of-image marker.
  }
  if (invalidQuantizer) {
    const table = bytes.indexOf(Buffer.from([0xff, 0xdb]));
    bytes[table + 5] = 0;
  }
  if (width !== undefined || height !== undefined) {
    const frame = bytes.indexOf(Buffer.from([0xff, progressive ? 0xc2 : 0xc0]));
    if (width !== undefined) bytes.writeUInt16BE(width, frame + 7);
    if (height !== undefined) bytes.writeUInt16BE(height, frame + 5);
  }
  const image = truncated ? bytes.subarray(0, -2) : bytes;
  if (orientation === undefined) return image;
  const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000100000000000000', 'hex');
  exif.writeUInt16LE(orientation, 28);
  return Buffer.concat([image.subarray(0, 2), exif, image.subarray(2)]);
}

export function visioFixture({ external = false, activePart = false, dtd = false, count = 2, embeddedPng = false,
  embeddedJpeg = false, pageRelationship = 'page' } = {}) {
  const embedded = embeddedJpeg || embeddedPng;
  const picture = embedded && (embedded === true ? {} : embedded);
  const extension = embeddedJpeg ? 'jpg' : 'png';
  const mimeType = picture?.contentType ?? (embeddedJpeg ? 'image/jpeg' : 'image/png');
  const pictureName = picture?.partName ?? `image-recette.${extension}`;
  const foreground = [2, 1, ...Array.from({ length: count - 2 }, (_, index) => index + 4)];
  const order = [foreground[0], 3, ...foreground.slice(1)];
  const parts = {};
  const add = (path, xml) => { parts[path] = strToU8(declaration + xml); };
  const contentTypes = [
    ['visio/document.xml', `${mime}.drawing.main+xml`], ['visio/pages/pages.xml', `${mime}.pages+xml`],
    ['visio/masters/masters.xml', `${mime}.masters+xml`], ['visio/masters/master1.xml', `${mime}.master+xml`],
    ...order.map(index => [`visio/pages/page${index}.xml`, `${mime}.page+xml`]),
    ...(activePart ? [['visio/vbaProject.bin', 'application/vnd.ms-office.vbaProject']] : []),
  ];
  const pictureContentType = picture ? (picture.partName
    ? `<Override PartName="/visio/media/${pictureName}" ContentType="${mimeType}"/>`
    : `<Default Extension="${extension}" ContentType="${mimeType}"/>`) : '';
  add('[Content_Types].xml', `<Types xmlns="${opc}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${pictureContentType}${contentTypes.map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`).join('')}</Types>`);
  add('_rels/.rels', relationships([[1, 'document', 'visio/document.xml']]));
  add('visio/document.xml', `<VisioDocument ${ns}/>`);
  add('visio/_rels/document.xml.rels', relationships([[1, 'pages', 'pages/pages.xml'], [2, 'masters', 'masters/masters.xml'],
    ...(activePart ? [[3, `${office}/vbaProject`, 'vbaProject.bin']] : [])]));
  add('visio/masters/masters.xml', `<Masters ${ns}><Master ID="7" Name="Repère elliptique" NameU="Repère elliptique">${rel(1)}</Master></Masters>`);
  add('visio/masters/_rels/masters.xml.rels', relationships([[1, 'master', 'master1.xml']]));
  add('visio/masters/master1.xml', `<MasterContents ${ns}><Shapes>${shape(1, 'Repère', transform(0.9, 0.6, 1.8, 1.2) + ellipse(1.8, 1.2) + cells({ FillForegnd: '#79DEC7', FillPattern: 1, LineColor: '#168170', LinePattern: 1 }))}</Shapes></MasterContents>`);
  const pageShape = (index) => {
    const name = index === 2 ? 'Analyse &amp; décisions' : index === 1 ? 'Suivi d’équipe' : index === 3 ? 'Fond interne' : `Page ${index}`;
    const page = index === 2 ? pageMetrics : { w: 11, h: 8.5 };
    const layer = index === 2 ? '<Section N="Layer"><Row IX="0">' + cell('Name', 'Couche masquée') + cell('Visible', 0) +
      '</Row><Row IX="1">' + cell('Name', 'Couche visible') + cell('Visible', 1) + '</Row></Section>' : '';
    return `<Page ID="${index}" Name="${name}" NameU="${name}"${index === 3 ? ' Background="1"' : ''}>` +
      `<PageSheet>${cells({ PageWidth: page.w, PageHeight: page.h }, 'MM')}${layer}</PageSheet>${rel(20 + index)}</Page>`;
  };
  add('visio/pages/pages.xml', `<Pages ${ns}>${order.map(pageShape).join('')}</Pages>`);
  add('visio/pages/_rels/pages.xml.rels', relationships(order.slice().sort((a, b) => a - b)
    .map(index => [20 + index, index === 2 ? pageRelationship : 'page', `page${index}.xml`])));

  const records = [
    shape(1, 'Rect', transform(1.8, 7, 2, 1.2) + rectangle(2, 1.2) + cell('LayerMember', '0;1') + label('Dossier reçu')),
    shape(2, 'Decision', transform(5.5, 6.8, 2, 1.6) + diamond(2, 1.6) + label('Valider le dossier')),
    shape(3, 'MasterSymbol', transform(5.5, 9, 1.8, 1.2) + label('Jalon hérité'), 7),
    shape(4, 'Annotation', transform(3.5, 4.6, 3, 1.1) + cells({ FillPattern: 0, LinePattern: 0 }) + rectangle(3, 1.1, true) +
      label('Compte rendu &amp; <cp IX="1"/>décisions\n<pp IX="1"/>À vérifier')),
    shape(5, 'LibelleMasque', transform(1.8, 9, 2, 1.2) + rectangle(2, 1.2) + cell('HideText', 1) + label('FicheConfidentielle')),
    shape(6, 'CalqueMasque', transform(5.5, 3, 2, 1.2) + rectangle(2, 1.2) + cell('LayerMember', 0) + label('CoucheConfidentielle')),
    shape(7, 'Liaison', cells({ BeginX: 2.8, BeginY: 7, EndX: 4.5, EndY: 6.8 }, 'MM') + cells({ BeginArrow: 0, EndArrow: 4 }) + label('Décision à suivre')),
  ];
  if (picture) {
    const height = picture.height ?? 1.125;
    records.push('<Shape ID="99" Name="Image embarquée" Type="Foreign">' +
      transform(3, 2.5, 1.5, height) + cells({ ImgOffsetX: 0, ImgOffsetY: 0, ImgWidth: 1.5, ImgHeight: height }) +
      (picture.hidden ? cell('LayerMember', 0) : '') +
      `<ForeignData ForeignType="Bitmap" CompressionType="${picture.compression ?? 'PNG'}">${rel(99)}${picture.duplicateRel ? rel(99) : ''}</ForeignData></Shape>`);
    if (!picture.missing) parts[`visio/media/${pictureName}`] = picture.bytes ?? (embeddedJpeg ? visioJpegFixture() : visioPngFixture());
  }
  const connect = (at, shapeId, part) => `<Connect FromSheet="7" FromCell="${at}X" FromPart="${part}" ToSheet="${shapeId}" ToCell="PinX" ToPart="3"/>`;
  const connections = `<Connects>${connect('Begin', 1, 9)}${connect('End', 2, 12)}</Connects>`;
  for (const index of order) {
    const content = index === 2 ? records.join('') : shape(1, 'Rect', transform(4, 5.75, 3, 1.25) + rectangle(3, 1.25) +
      label(index === 3 ? 'FondConfidentiel' : 'Suivi en cours'));
    const doctype = dtd && index === 2 ? '<!DOCTYPE PageContents>' : '';
    add(`visio/pages/page${index}.xml`, `${doctype}<PageContents ${ns}><Shapes>${content}</Shapes>${index === 2 ? connections : ''}</PageContents>`);
  }
  if (picture || external) add('visio/pages/_rels/page2.xml.rels', relationships([
    ...(picture ? [[99, picture.relationship ?? `${office}/image`, `../media/${pictureName}`]] : []),
    ...(external ? [[1, `${office}/hyperlink`, 'https://example.test/visio-external', true]] : []),
  ]));
  if (activePart) parts['visio/vbaProject.bin'] = new Uint8Array([0]);

  return zipSync(parts, { level: 5, mtime: new Date('2020-01-01T00:00:00Z') });
}
