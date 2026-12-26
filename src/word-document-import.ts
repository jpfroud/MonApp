import { boardDocumentLimits, encodeBoardDocument, type BoardDocument } from '../server/board-document.mjs';
import { readOfficeArchive } from './office-package-xml.ts';
import { openOfficePackage } from './pptx-package.ts';
import { t } from './i18n/text.ts';

export const wordDocumentFileLimit = 2 * 1024 * 1024;

const wordNamespaces = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);
const relationNamespaces = [
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
  'http://schemas.microsoft.com/office/2007/relationships',
];
const wordMainMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const styleContentTypes = new Map([
  ['styles', 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml'],
  ['stylesWithEffects', 'application/vnd.ms-word.stylesWithEffects+xml'],
]);
const activeElements = ['altChunk', 'attachedTemplate', 'dataBinding', 'control', 'object', 'subDoc',
  'fldSimple', 'fldChar', 'instrText', 'alternateContent'];
const hiddenProperties = new Set(['vanish', 'webHidden', 'specVanish']);
const paragraphMarkers = new Set(['bookmarkStart', 'bookmarkEnd', 'proofErr']);
const revisionMarkers = /^(?:ins|del|moveFrom|moveTo|conflictIns|conflictDel)$|(?:Change|RangeStart|RangeEnd)$/u;

type StyleType = 'paragraph' | 'character';
type SimpleWordDocument = { document: BoardDocument; text: string };

function invalid(): never {
  throw new Error(t('La structure du fichier Word est invalide.'));
}

function unsupported(): never {
  throw new Error(t('Ce fichier Word contient des éléments non pris en charge. Importez un document simple composé de titres et de paragraphes.'));
}

function isWord(element: Element, ns: string, name: string) {
  return element.namespaceURI === ns && element.localName === name;
}

function child(parent: Element | undefined, ns: string, name: string) {
  let found: Element | undefined;
  for (const element of parent?.children ?? []) {
    if (!isWord(element, ns, name)) continue;
    if (found) invalid();
    found = element;
  }
  return found;
}

function on(value: string | null) {
  return value !== '0' && value !== 'false' && value !== 'off';
}

function visibleWordStyles(root: Element | undefined, ns: string) {
  if (root && !isWord(root, ns, 'styles')) invalid();
  const catalog = new Map<string, { type: StyleType; element: Element }>();
  const defaults = new Map<StyleType, string>();
  for (const style of root?.children ?? []) {
    if (!isWord(style, ns, 'style')) continue;
    const type = style.getAttributeNS(ns, 'type');
    if (type !== 'paragraph' && type !== 'character') continue;
    const id = style.getAttributeNS(ns, 'styleId');
    if (!id || id.length > 128 || catalog.has(id)) invalid();
    catalog.set(id, { type, element: style });
    const defaultAttribute = style.getAttributeNS(ns, 'default');
    if (defaultAttribute !== null && on(defaultAttribute)) {
      if (defaults.has(type)) invalid();
      defaults.set(type, id);
    }
  }

  const used = new Set<string>();
  const checking = new Set<string>();
  function checkStyle(id: string | null, type: StyleType, linked = false) {
    const style = id ? catalog.get(id) : undefined;
    if (linked && id && checking.has(id)) return;
    if (!id || !style || style.type !== type || checking.has(id) || checking.size >= 32) {
      throw new Error(t('Un style utilisé dans ce fichier Word ne peut pas être vérifié.'));
    }
    if (used.has(id)) return;
    checking.add(id);
    const parent = child(style.element, ns, 'basedOn');
    if (parent) checkStyle(parent.getAttributeNS(ns, 'val'), type);
    checkProperties(child(style.element, ns, 'pPr'));
    checkProperties(child(style.element, ns, 'rPr'));
    // A linked style can combine paragraph and run properties. Its reciprocal link is expected.
    const linkedId = child(style.element, ns, 'link')?.getAttributeNS(ns, 'val');
    const linkedStyle = linkedId ? catalog.get(linkedId) : undefined;
    if (linkedStyle && linkedStyle.type !== type) checkStyle(linkedId ?? null, linkedStyle.type, true);
    checking.delete(id);
    used.add(id);
  }

  function checkProperties(properties: Element | undefined) {
    if (!properties) return;
    for (const field of properties.getElementsByTagNameNS('*', '*')) {
      const { localName } = field;
      if (revisionMarkers.test(localName)) unsupported();
      if (field.namespaceURI !== ns) continue;
      if (hiddenProperties.has(localName) && on(field.getAttributeNS(ns, 'val'))) {
        throw new Error(t('Ce fichier Word contient du texte ou des marques de paragraphe masqués.'));
      }
      if (localName === 'numPr') unsupported();
      if (localName === 'pStyle' || localName === 'rStyle') {
        checkStyle(field.getAttributeNS(ns, 'val'), localName === 'pStyle' ? 'paragraph' : 'character');
      }
    }
  }

  checkProperties(child(root, ns, 'docDefaults'));
  for (const [type, id] of defaults) checkStyle(id, type);

  function paragraphRole(properties: Element | undefined) {
    const id = child(properties, ns, 'pStyle')?.getAttributeNS(ns, 'val') ?? defaults.get('paragraph');
    const style = id ? catalog.get(id)?.element : undefined;
    const name = child(style, ns, 'name')?.getAttributeNS(ns, 'val') ?? '';
    if ((id && /^(?:title|titre)$/iu.test(id)) || /^(?:title|titre)$/iu.test(name)) return 'title';
    const outline = child(properties, ns, 'outlineLvl') ?? child(child(style, ns, 'pPr'), ns, 'outlineLvl');
    if ((id && /^(?:heading|titre)[1-9]$/iu.test(id)) || /^[0-8]$/u.test(outline?.getAttributeNS(ns, 'val') ?? '')) return 'heading';
    return 'paragraph';
  }

  return { checkProperties, paragraphRole };
}

function readRun(run: Element, ns: string, checkProperties: (element: Element | undefined) => void) {
  checkProperties(child(run, ns, 'rPr'));
  const fragments: string[] = [];
  for (const element of run.children) {
    if (element.namespaceURI !== ns) unsupported();
    if (element.localName === 'rPr') continue;
    if (element.children.length) unsupported();
    if (element.localName === 't') fragments.push(element.textContent ?? '');
    else if (element.localName === 'tab') fragments.push('\t');
    else if (element.localName === 'cr') fragments.push('\n');
    else if (element.localName === 'br' && [null, 'textWrapping'].includes(element.getAttributeNS(ns, 'type'))) fragments.push('\n');
    else unsupported();
  }
  return fragments.join('');
}

export function projectWordDocument(root: Element, styleParts: readonly Element[] = [], id = () => crypto.randomUUID()): SimpleWordDocument {
  const ns = root.namespaceURI;
  if (!ns || !wordNamespaces.has(ns) || root.localName !== 'document') invalid();
  const body = child(root, ns, 'body');
  if (!body) invalid();
  const styles = (styleParts.length ? styleParts : [undefined]).map(part => visibleWordStyles(part, ns));
  const checkProperties = (properties: Element | undefined) => {
    for (const style of styles) style.checkProperties(properties);
  };
  const document: BoardDocument = { title: '', blocks: [] };
  const last = body.lastElementChild;
  for (const paragraph of body.children) {
    if (paragraph === last && isWord(paragraph, ns, 'sectPr')) {
      checkProperties(paragraph);
      continue;
    }
    if (!isWord(paragraph, ns, 'p')) unsupported();
    const properties = child(paragraph, ns, 'pPr');
    checkProperties(properties);
    const role = styles[0].paragraphRole(properties);
    const fragments: string[] = [];
    for (const element of paragraph.children) {
      if (element === properties || (element.namespaceURI === ns && paragraphMarkers.has(element.localName) && !element.children.length)) continue;
      if (!isWord(element, ns, 'r')) unsupported();
      fragments.push(readRun(element, ns, checkProperties));
    }
    const text = fragments.join('');
    if (role === 'title' && !document.title && !document.blocks.length && text.trim()) document.title = text;
    else {
      if (document.blocks.length >= boardDocumentLimits.blocks) {
        throw new Error(t('Le document accepte jusqu’à 64 blocs.'));
      }
      document.blocks.push({ id: id(), kind: role === 'paragraph' ? 'paragraph' : 'heading', text });
    }
  }
  if (!document.title.trim() && document.blocks.every(block => !block.text.trim())) {
    throw new Error(t('Le corps de ce fichier Word est vide.'));
  }
  return { document, text: encodeBoardDocument(document) };
}

export async function readWordDocument(bytes: Uint8Array, signal: AbortSignal): Promise<SimpleWordDocument> {
  signal.throwIfAborted();
  if (!bytes.length || bytes.length > wordDocumentFileLimit) {
    throw new Error(t('Sélectionnez un fichier Word .docx de 2 Mio maximum.'));
  }
  const pkg = await openOfficePackage(bytes, 'Word');
  signal.throwIfAborted();
  const archive = readOfficeArchive(pkg, { label: 'Word', relationNamespaces, activeElements });
  const mains = [...archive.relationsFor('').values()].filter(relation => relation.kind === 'officeDocument');
  const main = mains[0]?.target;
  if (mains.length !== 1 || !main || archive.contentType(main) !== wordMainMime) {
    throw new Error(t('Sélectionnez un document Word .docx sans macros.'));
  }
  const relations = [...archive.relationsFor(main).values()];
  const styles: Element[] = [];
  for (const [kind, mime] of styleContentTypes) {
    const versions = relations.filter(relation => relation.kind === kind);
    const path = versions[0]?.target;
    if (versions.length > 1 || path && archive.contentType(path) !== mime) invalid();
    if (path) styles.push(archive.read(path));
  }
  const imported = projectWordDocument(archive.read(main), styles);
  signal.throwIfAborted();
  return imported;
}
