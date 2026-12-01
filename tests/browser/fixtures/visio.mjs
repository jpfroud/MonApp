import { strToU8, zipSync } from 'fflate';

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

export function visioFixture({ external = false, activePart = false, dtd = false, count = 2 } = {}) {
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
  add('[Content_Types].xml', `<Types xmlns="${opc}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${contentTypes.map(([path, type]) => `<Override PartName="/${path}" ContentType="${type}"/>`).join('')}</Types>`);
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
  add('visio/pages/_rels/pages.xml.rels', relationships(order.slice().sort((a, b) => a - b).map(index => [20 + index, 'page', `page${index}.xml`])));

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
  const connect = (at, shapeId, part) => `<Connect FromSheet="7" FromCell="${at}X" FromPart="${part}" ToSheet="${shapeId}" ToCell="PinX" ToPart="3"/>`;
  const connections = `<Connects>${connect('Begin', 1, 9)}${connect('End', 2, 12)}</Connects>`;
  for (const index of order) {
    const content = index === 2 ? records.join('') : shape(1, 'Rect', transform(4, 5.75, 3, 1.25) + rectangle(3, 1.25) +
      label(index === 3 ? 'FondConfidentiel' : 'Suivi en cours'));
    const doctype = dtd && index === 2 ? '<!DOCTYPE PageContents>' : '';
    add(`visio/pages/page${index}.xml`, `${doctype}<PageContents ${ns}><Shapes>${content}</Shapes>${index === 2 ? connections : ''}</PageContents>`);
  }
  if (external) add('visio/pages/_rels/page2.xml.rels', relationships([[1, `${office}/hyperlink`, 'https://example.test/visio-external', true]]));
  if (activePart) parts['visio/vbaProject.bin'] = new Uint8Array([0]);

  return zipSync(parts, { level: 5, mtime: new Date('2020-01-01T00:00:00Z') });
}
