import { t } from './i18n/text.ts';
const rasterTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];
const vectorType = 'image/svg+xml';
const iconTypes = ['image/x-icon', 'image/vnd.microsoft.icon'];
const photoTypes = ['image/heic', 'image/heif'];
const supportedTypes = new Set([...rasterTypes, vectorType, ...iconTypes, ...photoTypes]);
/** Certains systèmes ne donnent aucun type à ces fichiers : leur nom fait foi. */
const typesByExtension: Record<string, string> = { svg: vectorType, ico: iconTypes[0], heic: photoTypes[0], heif: photoTypes[1] };

/** Un dessin plus lourd bloquerait la page pendant sa lecture. */
export const vectorSourceLimit = 2 * 1024 * 1024;
const drawnElementLimit = 100_000;
const svgNamespace = 'http://www.w3.org/2000/svg';

export const localImageAccept = [...supportedTypes, ...Object.keys(typesByExtension).map(extension => '.' + extension)].join(',');

export function isLocalImageType(type: string): boolean {
  return supportedTypes.has(type);
}

export function localImageType({ type, name }: Pick<File, 'type' | 'name'>): string | undefined {
  if (type) return supportedTypes.has(type) ? type : undefined;
  return typesByExtension[/\.([a-z]+)$/iu.exec(name)?.[1].toLowerCase() ?? ''];
}

export const isVectorType = (type: string) => type === vectorType;
export const isPhotoType = (type: string) => photoTypes.includes(type);

/** Éléments dessinés une fois les renvois « use » dépliés : quelques lignes peuvent en demander des milliards. */
function drawnElements(root: Element) {
  const counts = new Map<Element, number>();
  const count = (element: Element): number => {
    const known = counts.get(element);
    if (known !== undefined) return known;
    counts.set(element, 0);
    let total = 1;
    // Un dessin dans le dessin échapperait à ce compte.
    if (/^(?:image|feImage)$/u.test(element.localName) && [...element.attributes].some(({ localName, value }) =>
      localName === 'href' && /^\s*data:image\/svg/iu.test(value))) total = Infinity;
    for (const child of element.children) total += count(child);
    if (element.localName === 'use') {
      const href = element.getAttribute('href') ?? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
      const target = href?.startsWith('#') ? root.ownerDocument.getElementById(href.slice(1)) : null;
      if (target) total += count(target);
    }
    counts.set(element, total);
    return total;
  };
  return count(root);
}

/** Début de la première balise, une fois passés la déclaration et les commentaires. En une passe : un dessin piégé figerait la page. */
function rootStart(source: string) {
  let at = source.indexOf('<');
  while (source[at + 1] === '!' || source[at + 1] === '?') {
    const close = source.startsWith('<!--', at) ? '-->' : source[at + 1] === '?' ? '?>' : '>';
    at = source.indexOf('<', source.indexOf(close, at) + close.length);
  }
  return at;
}

function svgRoot(source: string) {
  // Ce document reste inerte : ni script, ni ressource chargée.
  const read = (text: string) => new DOMParser().parseFromString(text, vectorType);
  let parsed = read(source);
  // Copié d’une page web, un dessin a souvent perdu son espace de noms.
  if (parsed.documentElement.localName === 'svg' && !parsed.documentElement.namespaceURI) {
    const start = rootStart(source);
    parsed = read(`${source.slice(0, start)}<svg xmlns="${svgNamespace}"${source.slice(start + 4)}`);
  }
  const root = parsed.documentElement;
  return root.namespaceURI === svgNamespace && root.localName === 'svg' && !parsed.querySelector('parsererror') ? root : undefined;
}

/** Longueur en pixels ; un pourcentage ou une unité relative ne dit rien de la taille du dessin. */
function pixels(value: string | null | undefined) {
  const match = /^\s*(\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in|em|rem)?\s*(?:!\s*important\s*)?$/iu.exec(value ?? '');
  const length = match ? Number(match[1]) * { px: 1, em: 16, rem: 16, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[(match[2] ?? 'px').toLowerCase()]! : 0;
  return Number.isFinite(length) && length > 0 ? length : undefined;
}

/**
 * Prépare un dessin SVG pour une balise image, où il ne peut ni exécuter de script ni charger d’adresse.
 * Sa taille est récrite : sans elle, Firefox ne dessine rien ; avec la sienne, un dessin piégé pourrait être immense.
 */
export function sizedVector(source: string, side: number) {
  const root = svgRoot(source);
  if (!root) throw new Error(t('Ce dessin SVG est illisible.'));
  if (drawnElements(root) > drawnElementLimit) throw new Error(t('Ce dessin SVG est trop complexe. Enregistrez-le en PNG pour l’ajouter.'));
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/u).map(Number);
  const boxed = box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0;
  // Comme dans une page, `style` l’emporte sur l’attribut.
  const given = (name: 'width' | 'height') => pixels(new RegExp(`(?:^|;)\\s*${name}\\s*:([^;]*)`, 'iu').exec(root.getAttribute('style') ?? '')?.[1]) ?? pixels(root.getAttribute(name));
  const givenWidth = given('width');
  const givenHeight = given('height');
  const ratio = boxed ? box[2] / box[3] : givenWidth && givenHeight ? givenWidth / givenHeight : 2;
  const width = givenWidth ?? (givenHeight ? givenHeight * ratio : boxed ? box[2] : 300);
  const height = givenHeight ?? width / ratio;
  const scale = side / Math.max(width, height);
  const drawn = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  if (!boxed) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const look = root.getAttribute('style')?.replace(/(^|;)\s*(?:width|height)\s*:[^;]*/giu, '$1');
  if (look !== undefined) root.setAttribute('style', look);
  root.setAttribute('width', String(drawn.width));
  root.setAttribute('height', String(drawn.height));
  // Du HTML dans le dessin interdirait de relire l’image ; les logiciels qui en mettent prévoient un texte de secours.
  for (const embedded of [...root.getElementsByTagNameNS(svgNamespace, 'foreignObject')]) embedded.remove();
  return { source: new XMLSerializer().serializeToString(root), width, height, drawn };
}

/** Le code d’un dessin SVG, collé tel quel, vaut son fichier. */
export function vectorFromText(text: string): File | undefined {
  const start = text.slice(0, 2048).replace(/^\uFEFF/u, '').trimStart();
  if (!/^(?:<\?xml|<!--|<!DOCTYPE\s+svg|<svg[\s>])/iu.test(start) || !/<\/svg>\s*$/u.test(text.slice(-64)) || text.length > vectorSourceLimit) return;
  return svgRoot(text.replace(/^\uFEFF/u, '').trimStart()) ? new File([text], 'dessin.svg', { type: vectorType }) : undefined;
}

/** Images que porte un HTML copié : celles qu’il contient deviennent des fichiers ; `linked` dit s’il n’en désigne que par une adresse. */
export function embeddedImages(html: string): { files: File[]; linked: boolean } {
  if (!/<img\s/iu.test(html)) return { files: [], linked: false };
  // Ce document reste inerte : aucune adresse n’est chargée.
  const sources = [...new DOMParser().parseFromString(html, 'text/html').images].map(image => image.getAttribute('src') ?? '');
  const files = sources.slice(0, 20).flatMap((source, index) => {
    const found = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-z\d+/=\s]+)$/iu.exec(source);
    if (!found) return [];
    try { return [new File([Uint8Array.from(atob(found[2]), character => character.charCodeAt(0))], `image-${index + 1}.${found[1].slice(6)}`, { type: found[1].toLowerCase() })]; }
    catch { return []; }
  });
  return { files, linked: !files.length && sources.some(source => /^(?:https?:)?\/\//iu.test(source)) };
}
