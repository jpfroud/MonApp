import { strToU8, zipSync } from 'fflate';

const opc = 'http://schemas.openxmlformats.org/package/2006';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const effects = 'http://schemas.microsoft.com/office/2007/relationships';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wordTypes = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const style = (id, name, properties = '') =>
  '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/>' + properties + '</w:style>';
const styles = hidden =>
  '<w:styles xmlns:w="' + word + '"><w:style w:default="1" w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + style('Title', 'Title', '<w:basedOn w:val="Normal"/>')
  + style('Heading1', 'Heading 1', hidden ? '<w:rPr><w:vanish/></w:rPr>' : '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>')
  + '</w:styles>';
const relationship = (id, type, target, external = false) =>
  '<Relationship Id="' + id + '" Type="' + type + '" Target="' + target + '"' + (external ? ' TargetMode="External"' : '') + '/>';
const relationships = (...items) => '<Relationships xmlns="' + opc + '/relationships">' + items.join('') + '</Relationships>';

export const wordSample = {
  title: 'Compte rendu & décisions',
  heading: 'Prochaine étape',
  paragraph: '  Texte <table> & suivi.\nAller\tRetour ☀️ ',
};

export function wordFixture({ hidden = false, external = false, dtd = false, activePart = false, legacy = false } = {}) {
  const files = {
    '[Content_Types].xml': '<Types xmlns="' + opc + '/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="' + wordTypes + '.document.main+xml"/>'
      + '<Override PartName="/word/styles.xml" ContentType="' + wordTypes + '.styles+xml"/>'
      + (legacy ? '' : '<Override PartName="/word/stylesWithEffects.xml" ContentType="application/vnd.ms-word.stylesWithEffects+xml"/>')
      + '</Types>',
    '_rels/.rels': relationships(relationship('rId1', office + '/officeDocument', 'word/document.xml')),
    'word/_rels/document.xml.rels': relationships(relationship('rId1', office + '/styles', 'styles.xml'),
      ...(legacy ? [] : [relationship('rId2', effects + '/stylesWithEffects', 'stylesWithEffects.xml')]),
      ...(external ? [relationship('rId3', office + '/hyperlink', 'https://example.test/unread', true)] : [])),
    'word/document.xml': (dtd ? '<!DOCTYPE w:document>' : '')
      + '<w:document xmlns:w="' + word + '"><w:body>'
      + '<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Compte rendu &amp; décisions</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Prochaine étape</w:t></w:r></w:p>'
      + '<w:p><w:bookmarkStart w:id="0" w:name="passage"/><w:r><w:t xml:space="preserve">  Texte &lt;table&gt; &amp; suivi.</w:t></w:r>'
      + '<w:r><w:br/><w:t>Aller</w:t><w:tab/><w:t xml:space="preserve">Retour ☀️ </w:t></w:r><w:bookmarkEnd w:id="0"/></w:p>'
      + '<w:sectPr/></w:body></w:document>',
    'word/styles.xml': styles(false),
    ...(legacy ? {} : { 'word/stylesWithEffects.xml': styles(hidden) }),
    ...(activePart ? { 'word/vbaProject.bin': 'inactive test bytes' } : {}),
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(header + text)])), { level: 6 }));
}
