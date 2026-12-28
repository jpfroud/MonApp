import { chartDataBook } from './pptx-package.ts';
import { t } from './i18n/text.ts';
export interface OfficePackageReader {
  paths: readonly string[];
  read(path: string, maxBytes: number): Uint8Array | undefined;
}

interface OfficeArchiveOptions {
  label: string;
  relationNamespaces: readonly string[];
  activeElements: readonly string[];
  hasActiveContent?: (element: Element) => boolean;
  ignoreExternalRelationships?: boolean;
}

interface Relation { kind: string; type: string; target: string }

const opc = 'http://schemas.openxmlformats.org/package/2006';
const activeTypes = /(?:macroEnabled|vbaProject|activeX|oleObject|webExtension)/iu;
const activeParts = /(?:^|\/)(?:embeddings|activeX|controls|webextensions)(?:\/|$)|(?:^|\/)(?:vbaProject[^/]*\.bin|vbaData\.xml)$/iu;
const xmlPartLimit = 512 * 1024;
const xmlTotalLimit = 6 * 1024 * 1024;
export const sharedPartLimit = 4 * 1024 * 1024;

export function readOfficeArchive(pkg: OfficePackageReader, options: OfficeArchiveOptions) {
  const activeElements = new Set(options.activeElements.map(name => name.toLowerCase()));

  function invalid(message = t('La structure du fichier {label} est invalide.', { label: options.label })): never {
    throw new Error(message);
  }

  function activeContent(): never {
    return invalid(t('Les liens externes, actions et contenus actifs du fichier {label} ne sont pas pris en charge.', { label: options.label }));
  }

  function targetPath(source: string, target: string) {
    if (!target || target.length > 1_024 || /[\\?#\u0000-\u0020\u007f]/u.test(target)) invalid();
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/iu.test(target)) activeContent();
    const absolute = target.startsWith('/');
    const path = absolute ? [] : source.split('/').slice(0, -1);
    for (const segment of (absolute ? target.slice(1) : target).split('/')) {
      if (!/^[\w.\[\]~%-]+$/u.test(segment)) invalid();
      if (segment === '.') continue;
      if (segment === '..') {
        if (!path.length) invalid();
        path.pop();
      } else {
        segmentKey(segment);
        path.push(segment);
      }
    }
    if (!path.length) invalid();
    return path.join('/');
  }

  function segmentKey(segment: string) {
    let decoded: string;
    try { decoded = decodeURIComponent(segment); } catch { return invalid(); }
    if (decoded === '.' || decoded === '..' || /[/\\:\u0000-\u001f\u007f]/u.test(decoded)) invalid();
    return decoded.toLowerCase();
  }

  function partKey(path: string) {
    return path.split('/').map(segmentKey).join('/');
  }

  function relationsPart(source: string) {
    if (!source) return '_rels/.rels';
    const slash = source.lastIndexOf('/') + 1;
    return `${source.slice(0, slash)}_rels/${source.slice(slash)}.rels`;
  }

  function sourceOfRelations(path: string) {
    if (path.toLowerCase() === '_rels/.rels') return '';
    const match = /^(.*\/)?_rels\/([^/]+)\.rels$/iu.exec(path);
    if (!match) return invalid();
    return (match[1] ?? '') + match[2];
  }

  function decodeXml(bytes: Uint8Array) {
    let source: string;
    try {
      const encoding = bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be'
        : bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8';
      source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch { return invalid(t('Un document XML du fichier {label} est illisible.', { label: options.label })); }
    const body = source.replace(/^\s*<\?xml\s[^?]*\?>/u, '');
    if (/<!\s*(?:doctype|entity)\b|<\?/iu.test(body)) {
      return invalid(t('Les déclarations XML actives ne sont pas prises en charge.'));
    }
    const document = new DOMParser().parseFromString(source, 'application/xml');
    if (document.doctype || document.getElementsByTagName('parsererror').length) {
      return invalid(t('Un document XML du fichier {label} est invalide.', { label: options.label }));
    }
    const elements = document.getElementsByTagName('*');
    if (elements.length > 18_000) invalid(t('Un document XML du fichier {label} est trop complexe.', { label: options.label }));
    for (const node of elements) {
      if (activeElements.has(node.localName.toLowerCase()) || options.hasActiveContent?.(node)) {
        activeContent();
      }
    }
    return document.documentElement;
  }

  const names = new Map<string, string>();
  for (const path of pkg.paths) {
    const key = partKey(path);
    if (names.has(key)) invalid(t('Le fichier {label} contient des parties en double.', { label: options.label }));
    if (activeParts.test(key)) activeContent();
    names.set(key, path);
  }
  const xml = new Map<string, Element>();
  let xmlTotal = 0;
  /** `limit` : une partie commune à tout le fichier, comme les textes d’un classeur, peut dépasser la limite des autres. */
  function read(path: string, limit = xmlPartLimit) {
    const name = names.get(partKey(path));
    if (!name) return invalid(t('Une partie du fichier {label} est manquante.', { label: options.label }));
    const cached = xml.get(name);
    if (cached) return cached;
    const bytes = pkg.read(name, Math.min(limit, xmlTotalLimit - xmlTotal));
    if (!bytes?.length) return invalid(t('Un document XML du fichier {label} est vide ou dépasse la limite.', { label: options.label }));
    xmlTotal += bytes.length;
    const root = decodeXml(bytes);
    xml.set(name, root);
    return root;
  }
  const types = read('[Content_Types].xml');
  if (types.namespaceURI !== `${opc}/content-types` || types.localName !== 'Types') invalid();
  const defaults = new Map<string, string>();
  const overrides = new Map<string, string>();
  for (const type of types.children) {
    if (type.namespaceURI !== types.namespaceURI) invalid();
    const content = type.getAttribute('ContentType');
    if (!content || content.length > 200) invalid();
    if (activeTypes.test(content)) activeContent();
    if (type.localName === 'Default') {
      const extension = type.getAttribute('Extension')?.toLowerCase();
      if (!extension || !/^[a-z\d]+$/u.test(extension) || defaults.has(extension)) invalid();
      defaults.set(extension, content);
    } else if (type.localName === 'Override') {
      const path = type.getAttribute('PartName');
      if (!path?.startsWith('/')) invalid();
      const key = partKey(targetPath('', path));
      if (overrides.has(key)) invalid();
      overrides.set(key, content);
    } else invalid();
  }
  function contentType(path: string) {
    const key = partKey(path);
    return overrides.get(key) ?? defaults.get(key.slice(key.lastIndexOf('.') + 1));
  }
  const allRelations = new Map<string, Map<string, Relation>>();
  for (const path of names.values()) {
    if (!path.toLowerCase().endsWith('.rels')) continue;
    const source = sourceOfRelations(path);
    const root = read(path);
    if (root.localName !== 'Relationships' || root.namespaceURI !== `${opc}/relationships`) invalid();
    const relations = new Map<string, Relation>();
    const relationIds = new Set<string>();
    for (const relation of root.children) {
      if (relation.localName !== 'Relationship' || relation.namespaceURI !== root.namespaceURI) invalid();
      const id = relation.getAttribute('Id');
      const type = relation.getAttribute('Type');
      const target = relation.getAttribute('Target');
      if (!id || id.length > 128 || !type || type.length > 300 || target === null || relationIds.has(id)) invalid();
      relationIds.add(id);
      const mode = relation.getAttribute('TargetMode');
      if (mode === 'External' && options.ignoreExternalRelationships) continue;
      const suffix = type.slice(type.lastIndexOf('/') + 1);
      // Le classeur des chiffres d’un graphique : écarté à l’ouverture du paquet, jamais lu.
      if (suffix === 'package' && chartDataBook.test(targetPath(source, target))) continue;
      if (mode && mode !== 'Internal' || activeTypes.test(suffix) || suffix === 'package' || suffix === 'control' || suffix === 'audio' || suffix === 'video') {
        activeContent();
      }
      const canonical = options.relationNamespaces.some(namespace => type === `${namespace}/${suffix}`);
      const resolved = targetPath(source, target);
      relations.set(id, { kind: canonical ? suffix : '', type, target: names.get(partKey(resolved)) ?? resolved });
    }
    allRelations.set(partKey(path), relations);
  }
  const relationsFor = (part: string) => allRelations.get(partKey(relationsPart(part))) ?? new Map<string, Relation>();
  return { names, read, contentType, relationsFor, partKey };
}
