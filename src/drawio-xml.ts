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
const xmlElements = new Set(['mxfile', 'diagram', 'mxGraphModel', 'root', 'mxCell', 'mxGeometry', 'Array', 'mxPoint']);

export function checkDrawioXml(source: string) {
  const body = source.replace(/^\s*<\?xml\s[^?]*\?>/u, '');
  if (/<!\s*(?:doctype|entity)\b|<\?|<!\[CDATA\[/iu.test(body)) {
    throw new Error('Les déclarations XML actives et les sections CDATA sont refusées.');
  }
  let elements = 0;
  for (const [tag, name] of body.replace(/<[!]--[\s\S]*?-->/gu, '').matchAll(/<\/?([A-Za-z_][\w.:-]*)(?=[\s/>])/gu)) {
    if (!xmlElements.has(name)) throw new Error('Le fichier Draw.io contient un élément, une image ou un groupe non pris en charge.');
    if (tag[1] !== '/' && ++elements > xmlElementLimit) throw new Error('Le XML du fichier Draw.io contient trop d’éléments.');
  }
}

export function readDrawioXml(source: string): Element {
  checkDrawioXml(source);
  const document = new DOMParser().parseFromString(source, 'application/xml');
  if (document.doctype || document.getElementsByTagName('parsererror').length) throw new Error('Le XML du fichier Draw.io est invalide.');
  const elements = document.getElementsByTagName('*');
  if (elements.length > xmlElementLimit) throw new Error('Le XML du fichier Draw.io contient trop d’éléments.');
  for (const element of elements) {
    if (element.namespaceURI || !xmlElements.has(element.localName)) throw new Error('Le fichier Draw.io contient un élément non pris en charge.');
    for (const { name, namespaceURI } of element.attributes) {
      if (namespaceURI || /^(?:on|src$|href$|link$|image$|backgroundImage$|animation$|placeholders$)/iu.test(name)) {
        throw new Error('Les liens, images et contenus actifs du fichier Draw.io sont refusés.');
      }
    }
  }
  return document.documentElement;
}

function readBase64(encoded: string) {
  const compact = encoded.replace(/[\t \r\n]/gu, '');
  if (!compact || compact.length > Math.ceil(drawioImportLimits.compressedPageBytes / 3) * 4
    || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(compact)) {
    throw new Error('Une page Draw.io compressée est invalide ou trop volumineuse.');
  }
  const bytes = Uint8Array.from(atob(compact), character => character.charCodeAt(0));
  if (bytes.length > drawioImportLimits.compressedPageBytes) throw new Error('Une page Draw.io compressée est trop volumineuse.');
  return bytes;
}

export async function inflateDrawioPage(encoded: string, remainingBytes: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const limit = Math.min(remainingBytes, drawioImportLimits.inflatedPageBytes);
  if (limit <= 0) throw new Error('La taille décompressée du dessin Draw.io dépasse la limite autorisée.');
  const bytes = readBase64(encoded);
  const { Inflate } = await import('fflate');
  signal.throwIfAborted();
  const output = new Uint8Array(limit);
  let length = 0;
  let oversized = false;
  const inflater = new Inflate(chunk => {
    if (length + chunk.length > output.length) {
      oversized = true;
      throw new Error('Limite de décompression Draw.io dépassée.');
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
    if (oversized) throw new Error('La taille décompressée du dessin Draw.io dépasse la limite autorisée.');
    throw new Error('Une page Draw.io compressée est illisible.');
  }
}
