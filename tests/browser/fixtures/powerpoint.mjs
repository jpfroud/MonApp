import { strToU8, zipSync } from 'fflate';

// Hand-authored PresentationML. Image samples were made with System.Drawing.
const imagePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABgAAAASCAYAAABB7B6eAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAArSURBVDhPY3hkHPSflpgBXYDaeNQCgnjUAoJ41AKCeNQCgnjUAoKY5hYAAMtlDF30EfsuAAAAAElFTkSuQmCC', 'base64');
const imageJpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxSiiiv7IPx8KKKKACiiigAooooA//2Q==', 'base64');
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const opc = 'http://schemas.openxmlformats.org/package/2006';
const content = 'application/vnd.openxmlformats-officedocument';
const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const map = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const transform = (x, y, w, h) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const text = (name, content, geometry, ph = '') => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${geometry}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${content}</p:txBody></p:sp>`;
const run = value => `<a:r><a:rPr sz="1800"><a:solidFill><a:srgbClr val="204060"/></a:solidFill></a:rPr><a:t>${value}</a:t></a:r>`;

export function powerPointFixture({ external = false, strict = false, count = 2, dtd = false } = {}) {
  const p = strict ? 'http://purl.oclc.org/ooxml/presentationml/main' : 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const a = strict ? 'http://purl.oclc.org/ooxml/drawingml/main' : 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const r = strict ? 'http://purl.oclc.org/ooxml/officeDocument/relationships' : 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ns = `xmlns:p="${p}" xmlns:a="${a}" xmlns:r="${r}"`;
  const relationships = items => `<Relationships xmlns="${opc}/relationships">${items.map(([id, kind, target, isExternal]) =>
    `<Relationship Id="${id}" Type="${r}/${kind}" Target="${target}"${isExternal ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  const order = [2, 1, ...Array.from({ length: count - 2 }, (_, index) => index + 3)];
  const standard = [
    ['ppt/presentation.xml', 'presentationml.presentation.main'], ['ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'],
    ['ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'], ['ppt/theme/theme1.xml', 'theme'],
    ['ppt/notesSlides/notesSlide1.xml', 'presentationml.notesSlide'], ['ppt/notesMasters/notesMaster1.xml', 'presentationml.notesMaster'],
    ...order.map(index => [`ppt/slides/slide${index}.xml`, 'presentationml.slide']),
  ];
  const parts = {};
  const add = (path, xml) => { parts[path] = strToU8(declaration + xml); };
  add('[Content_Types].xml', `<Types xmlns="${opc}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${standard.map(([name, type]) => `<Override PartName="/${name}" ContentType="${content}.${type}+xml"/>`).join('')}</Types>`);
  add('_rels/.rels', relationships([['rId1', 'officeDocument', 'ppt/presentation.xml']]));
  add('ppt/presentation.xml', `<p:presentation ${ns}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId9"/></p:notesMasterIdLst><p:sldIdLst>${order.map((index, rank) => `<p:sldId id="${256 + rank}" r:id="rId${20 + index}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  add('ppt/_rels/presentation.xml.rels', relationships([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
    ['rId9', 'notesMaster', 'notesMasters/notesMaster1.xml'], ...order.slice().sort((x, y) => x - y).map(index => [`rId${20 + index}`, 'slide', `slides/slide${index}.xml`])]));
  add('ppt/slideMasters/slideMaster1.xml', `<p:sldMaster ${ns}><p:cSld><p:spTree>${group}</p:spTree></p:cSld>${map}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);
  add('ppt/slideMasters/_rels/slideMaster1.xml.rels', relationships([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']]));
  const placeholder = '<p:ph type="title"/>';
  add('ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${ns} type="titleOnly"><p:cSld name="Titre"><p:spTree>${group}${text('Titre hérité', '<a:p/>', transform(710000, 470000, 7600000, 700000), placeholder)}</p:spTree></p:cSld></p:sldLayout>`);
  add('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relationships([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
  const hues = { dk1: '202020', lt1: 'FFFFFF', dk2: '23384D', lt2: 'EEEEEE', accent1: '2973CA', accent2: 'BD334F',
    accent3: '629945', accent4: '825DA7', accent5: 'AA7746', accent6: '449C9D', hlink: '1769E0', folHlink: '714F8D' };
  const palette = Object.entries(hues).map(([key, value]) => `<a:${key}><a:srgbClr val="${value}"/></a:${key}>`).join('');
  const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  add('ppt/theme/theme1.xml', `<a:theme xmlns:a="${a}" name="Synthétique"><a:themeElements><a:clrScheme name="Synthétique">${palette}</a:clrScheme><a:fontScheme name="Synthétique"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Synthétique"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln>${solid}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
  add('ppt/notesMasters/notesMaster1.xml', `<p:notesMaster ${ns}><p:cSld><p:spTree>${group}</p:spTree></p:cSld>${map}</p:notesMaster>`);
  add('ppt/notesMasters/_rels/notesMaster1.xml.rels', relationships([['rId1', 'theme', '../theme/theme1.xml']]));
  add('ppt/notesSlides/notesSlide1.xml', `<p:notes ${ns}><p:cSld><p:spTree>${group}${text('Note hors scène', `<a:p>${run('TopazePapyrus, note de présentation ignorée.')}</a:p>`, transform(100000, 100000, 1500000, 200000), '<p:ph type="body"/>')}</p:spTree></p:cSld></p:notes>`);
  add('ppt/notesSlides/_rels/notesSlide1.xml.rels', relationships([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', '../slides/slide2.xml']]));
  for (const index of order) {
    const title = index === 2 ? 'Ordre &amp; décisions' : index === 1 ? null : `Cadre synthétique ${index}`;
    const contents = index === 2
      ? text('Texte modifiable', `<a:p>${run('Décider')}${run(' ensemble')}<a:br/>${run('Première ligne.')}</a:p><a:p>${run('Seconde édition.')}</a:p>`, transform(914400, 1060000, 4100000, 1300000))
      : text('Titre modifiable', `<a:p>${run('Retours d’équipe')}</a:p>`, '', placeholder);
    const basicShape = index === 2 ? `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Jalon"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${transform(914400, 2930000, 2200000, 900000)}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="79DEC7"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="168170"/></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p>${run('Jalon de l’atelier')}</a:p></p:txBody></p:sp>` : '';
    const bitmap = index === 1 || index === 2;
    const picture = bitmap ? `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Image embarquée" descr="Échantillon coloré"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:${external && index === 2 ? 'link' : 'embed'}="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${transform(5600000, 2200000, 1524000, 1143000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>` : '';
    add(`ppt/slides/slide${index}.xml`, `${dtd && index === 2 ? '<!DOCTYPE p:sld>' : ''}<p:sld ${ns}><p:cSld${title ? ` name="${title}"` : ''}><p:spTree>${group}${contents}${basicShape}${picture}</p:spTree></p:cSld></p:sld>`);
    add(`ppt/slides/_rels/slide${index}.xml.rels`, relationships([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ...(bitmap ? [['rId2', 'image', external && index === 2 ? 'https://example.test/pptx-embedded-picture' : index === 2 ? '../media/picture.jpeg' : '../media/picture.png', external && index === 2]] : []),
      ...(index === 2 ? [['rId3', 'notesSlide', '../notesSlides/notesSlide1.xml']] : []),
    ]));
  }
  parts['ppt/media/picture.png'] = imagePng;
  parts['ppt/media/picture.jpeg'] = imageJpeg;
  return zipSync(parts, { level: 5, mtime: new Date('2020-01-01T00:00:00Z') });
}
