import { normalizeObjectLink } from '../server/object-link.mjs';
import { t } from './i18n/text.ts';

export const drawioImportLimits = Object.freeze({
  fileBytes: 2 * 1024 * 1024,
  inflatedPageBytes: 512 * 1024,
  expandedBytes: 3 * 1024 * 1024,
  compressedPageBytes: 256 * 1024,
  pages: 30,
  cells: 768,
  pageObjects: 199,
  objects: 512,
});

const deflateChunkBytes = 256;
const xmlElementLimit = 4_096;
const linkedWrappers = new Set(['UserObject', 'object']);
const linkedAttributes = new Set(['id', 'label', 'link', 'linkTarget']);
const xmlElements = new Set(['mxfile', 'diagram', 'mxGraphModel', 'root', 'mxCell', 'mxGeometry', 'Array', 'mxPoint', ...linkedWrappers]);

function checkLinkedAttributes(wrapper: Element) {
  if (Array.from(wrapper.attributes).some(({ name, namespaceURI }) => namespaceURI || !linkedAttributes.has(name))) {
    throw new Error(t('Un attribut de l’enveloppe Draw.io avec un lien n’est pas pris en charge.'));
  }
}

export function readDrawioLinkedShape(wrapper: Element) {
  const [element] = wrapper.children;
  if (!linkedWrappers.has(wrapper.localName) || wrapper.namespaceURI || wrapper.children.length !== 1
    || wrapper.textContent?.trim() || element.localName !== 'mxCell' || element.namespaceURI
    || element.getAttribute('vertex') !== '1' || ![null, '0'].includes(element.getAttribute('edge'))
    || ['id', 'value', 'source', 'target'].some(name => element.hasAttribute(name))) {
    throw new Error(t('Une enveloppe Draw.io avec un lien doit contenir une seule forme feuille prise en charge.'));
  }
  checkLinkedAttributes(wrapper);
  const linkUrl = normalizeObjectLink(wrapper.getAttribute('link'));
  const target = wrapper.getAttribute('linkTarget');
  if (!linkUrl || target !== null && target !== '_blank') {
    throw new Error(t('Un lien de forme Draw.io doit être une adresse HTTP ou HTTPS complète, sans identifiants.'));
  }
  return { element, label: wrapper.getAttribute('label'), linkUrl };
}

/** Une expression rationnelle relirait tout le fichier pour chaque commentaire jamais fermé. */
function withoutComments(source: string) {
  let kept = '';
  let from = 0;
  for (let start = source.indexOf('<!--'); start >= 0; start = source.indexOf('<!--', from)) {
    const end = source.indexOf('-->', start + 4);
    if (end < 0) throw new Error(t('Le XML du fichier Draw.io est invalide.'));
    kept += source.slice(from, start);
    from = end + 3;
  }
  return kept + source.slice(from);
}

export function checkDrawioXml(source: string) {
  const body = source.replace(/^\s*<\?xml\s[^?]*\?>/u, '');
  if (/<!\s*(?:doctype|entity)\b|<\?|<!\[CDATA\[/iu.test(body)) {
    throw new Error(t('Les déclarations XML actives et les sections CDATA sont refusées.'));
  }
  let elements = 0;
  for (const [tag, name] of withoutComments(body).matchAll(/<\/?([A-Za-z_][\w.:-]*)(?=[\s/>])/gu)) {
    if (!xmlElements.has(name)) throw new Error(t('Le fichier Draw.io contient un élément, une image ou un groupe non pris en charge.'));
    if (tag[1] !== '/' && ++elements > xmlElementLimit) throw new Error(t('Le XML du fichier Draw.io contient trop d’éléments.'));
  }
}

export function readDrawioXml(source: string): Element {
  checkDrawioXml(source);
  const document = new DOMParser().parseFromString(source, 'application/xml');
  if (document.doctype || document.getElementsByTagName('parsererror').length) throw new Error(t('Le XML du fichier Draw.io est invalide.'));
  const elements = document.getElementsByTagName('*');
  if (elements.length > xmlElementLimit) throw new Error(t('Le XML du fichier Draw.io contient trop d’éléments.'));
  for (const element of elements) {
    if (element.namespaceURI || !xmlElements.has(element.localName)) throw new Error(t('Le fichier Draw.io contient un élément non pris en charge.'));
    if (linkedWrappers.has(element.localName)) {
      const parent = element.parentElement;
      if (parent?.localName !== 'root' || parent.parentElement?.localName !== 'mxGraphModel') {
        throw new Error(t('Une enveloppe Draw.io avec un lien doit appartenir aux cellules d’une page.'));
      }
      checkLinkedAttributes(element);
      continue;
    }
    for (const { name, namespaceURI } of element.attributes) {
      if (namespaceURI || /^(?:on|src$|href$|link$|linkTarget$|image$|backgroundImage$|animation$|placeholders$)/iu.test(name)) {
        throw new Error(t('Les liens, images et contenus actifs du fichier Draw.io sont refusés.'));
      }
    }
  }
  return document.documentElement;
}

function readBase64(encoded: string) {
  const compact = encoded.replace(/[\t \r\n]/gu, '');
  if (!compact || compact.length > Math.ceil(drawioImportLimits.compressedPageBytes / 3) * 4
    || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(compact)) {
    throw new Error(t('Une page Draw.io compressée est invalide ou trop volumineuse.'));
  }
  const bytes = Uint8Array.from(atob(compact), character => character.charCodeAt(0));
  if (bytes.length > drawioImportLimits.compressedPageBytes) throw new Error(t('Une page Draw.io compressée est trop volumineuse.'));
  return bytes;
}

export async function inflateDrawioPage(encoded: string, remainingBytes: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const limit = Math.min(remainingBytes, drawioImportLimits.inflatedPageBytes);
  if (limit <= 0) throw new Error(t('La taille décompressée du dessin Draw.io dépasse la limite autorisée.'));
  const bytes = readBase64(encoded);
  const { Inflate } = await import('fflate');
  signal.throwIfAborted();
  const output = new Uint8Array(limit);
  let length = 0;
  let oversized = false;
  const inflater = new Inflate(chunk => {
    if (length + chunk.length > output.length) {
      oversized = true;
      throw new Error(t('Limite de décompression Draw.io dépassée.'));
    }
    output.set(chunk, length);
    length += chunk.length;
  });
  // Small blocks bound the temporary DEFLATE expansion before each output size check.
  try {
    for (let start = 0; start < bytes.length; start += deflateChunkBytes) {
      signal.throwIfAborted();
      const end = Math.min(start + deflateChunkBytes, bytes.length);
      inflater.push(bytes.subarray(start, end), end === bytes.length);
    }
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(output.subarray(0, length));
    return { source: decodeURIComponent(raw), bytes: length };
  } catch {
    signal.throwIfAborted();
    if (oversized) throw new Error(t('La taille décompressée du dessin Draw.io dépasse la limite autorisée.'));
    throw new Error(t('Une page Draw.io compressée est illisible.'));
  }
}
