import { normalizeBoardTextFormat } from '../board-rich-text.mjs';
import { boardTagLimit } from '../board-tag-rules.mjs';
import { frameHierarchyLimits } from '../frame-hierarchy.mjs';
import { normalizeObjectLink } from '../object-link.mjs';
import { phrase, say } from '../phrase.mjs';
import { stickyTagKey, stickyTagLabel, stickyTagLength, stickyTagLimit } from '../sticky-tags.mjs';
import { muralHtmlLimit, muralTextLimit, plainText, readMuralHtml } from './html-text.mjs';

/**
 * Convertit un tableau lu par l’API publique de Mural en scène d’archive Canevif. Module pur : ni réseau, ni fichier, ni DOM.
 *
 * Tout vient d’un fichier non fiable. Rien n’est recopié sans être relu : une valeur inattendue est ignorée ou signalée,
 * jamais transmise. L’import du serveur vérifie de nouveau le résultat.
 *
 * La page le fait travailler : `say` écrit le compte rendu, et les mots ajoutés au tableau, dans la langue de la personne.
 */
export const muralConversionLimits = Object.freeze({ widgets: 10_000, objects: 10_000, text: muralTextLimit, entries: 1000 });

const transparent = '#00000000';
const commentColumn = 320;
const commentGap = 24;

// [forme Canevif, simplifiée]. Absente de cette liste : un rectangle arrondi, signalé.
const shapeKinds = new Map([
  ...['rectangle', 'square', 'process'].map(name => [name, ['rectangle']]),
  ['rounded_square', ['rounded-rectangle']],
  ...['ellipse', 'circle', 'connector'].map(name => [name, ['ellipse']]),
  ...['triangle', 'triangle_smart'].map(name => [name, ['triangle']]),
  ...['diamond', 'rhombus_smart', 'decision'].map(name => [name, ['diamond']]),
  ...['hexagon', 'hexagon_smart', 'preparation'].map(name => [name, ['hexagon']]),
  ...['pentagon', 'pentagon_smart'].map(name => [name, ['pentagon']]),
  ['octagon', ['octagon']], ['star', ['star']], ['trapezoid', ['trapezoid']], ['data', ['parallelogram']], ['arrow_right', ['block-arrow']],
  ...['terminator', 'start', 'end'].map(name => [name, ['rounded-rectangle', true]]),
  ...['or', 'summing_junction'].map(name => [name, ['ellipse', true]]),
  ...['arrow_left', 'arrow_top', 'arrow_down', 'arrow_left_right'].map(name => [name, ['rectangle', true]]),
]);

const linePatterns = new Map([['solid', 'solid'], ['dashed', 'dashed'], ['dotted', 'dotted'], ['dotted-spaced', 'dotted']]);
const lineRoutes = new Map([['straight', 'straight'], ['curved', 'curve'], ['orthogonal', 'elbow']]);
const typeNames = new Map([['sticky note', phrase('Post-it')], ['text', phrase('Texte')], ['shape', phrase('Forme')], ['area', phrase('Zone')], ['arrow', phrase('Liaison')],
  ['image', phrase('Image')], ['icon', phrase('Icône')], ['file', phrase('Fichier')], ['comment', phrase('Commentaire')]]);

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
const list = value => Array.isArray(value) ? value : [];
const string = value => typeof value === 'string' ? value : '';
/** Coupe comme le serveur compte, sans laisser une moitié de caractère. */
const cut = (value, length) => value.slice(0, length).replace(/[\ud800-\udbff]$/, '');
/** Une seule ligne, sans les marques qui font lire un nom dans un autre sens. */
const line = (value, length) => cut(plainText(string(value)).replace(/[\u202a-\u202e\u2066-\u2069]/gu, '').replace(/\s+/gu, ' ').trim(), length).trim();

function number(value, minimum, maximum) {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum ? value : undefined;
}

/** Couleur `#RRGGBBAA` de Mural : opaque sans son canal alpha, transparente comme dans la palette de Canevif. */
function color(value) {
  const match = /^#([\da-f]{6})([\da-f]{2})?$/iu.exec(string(value));
  if (!match) return undefined;
  const alpha = (match[2] ?? 'ff').toLowerCase();
  return alpha === '00' ? transparent : `#${match[1].toLowerCase()}${alpha === 'ff' ? '' : alpha}`;
}

function defined(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

function person(value, hidden = false) {
  if (hidden) return say(phrase('Une personne'));
  const { firstName, lastName, alias } = record(value);
  return line([string(firstName), string(lastName)].join(' '), 80) || line(alias, 80) || say(phrase('Une personne'));
}

/**
 * Rang de chaque élément que Mural cache, directement ou par ce dont il dépend : sa zone ou son contenant, l’élément qu’il commente.
 * Une dépendance que la réponse ne contient pas compte comme cachée : rien ne dit qu’elle était visible.
 * La liste entière est lue, même au-delà de ce qui sera repris.
 */
function concealedRanks(rawWidgets) {
  const ranks = new Map();
  const dependents = new Map();
  const hidden = [];
  const reference = value => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const elements = rawWidgets.map(record);
  const known = value => ranks.has(reference(value));
  for (const [index, { id }] of elements.entries()) if (reference(id)) ranks.set(reference(id), index);
  for (const [index, data] of elements.entries()) {
    const needs = [data.parentId, data.type === 'comment' ? data.referenceWidgetId : undefined].map(reference).filter(Boolean);
    if (data.invisible === true || data.hidden === true || needs.some(id => !known(id))) hidden.push(index);
    for (const id of needs) {
      if (!dependents.has(id)) dependents.set(id, []);
      dependents.get(id).push(index);
    }
  }
  const concealed = new Set(hidden);
  while (hidden.length) {
    for (const index of dependents.get(reference(elements[hidden.pop()].id)) ?? []) {
      if (concealed.has(index)) continue;
      concealed.add(index);
      hidden.push(index);
    }
  }
  const hiddenIds = new Set([...concealed].map(index => reference(elements[index].id)));
  return { concealed, /** Vrai pour une référence cachée ou introuvable. */ conceals: value => Boolean(reference(value)) && (!known(value) || hiddenIds.has(reference(value))) };
}

/**
 * @param source `{ mural, widgets, tags, votes }`, tels que l’outil d’extraction les écrit.
 * @param options.images images prêtes, par identifiant d’élément Mural : `{ url, cropped }`.
 */
export function convertMural(source, { images = new Map() } = {}) {
  const { mural: rawMural, widgets: rawWidgets, tags: rawTags, votes: rawVotes } = record(source);
  const mural = record(rawMural);
  const counts = { imported: 0, simplified: 0, lost: 0 };
  const entries = [];
  const outcome = new Map();
  let hiddenEntries = 0;

  function note(widget, level, reason) {
    const key = widget.key;
    if (outcome.get(key) !== 'lost') outcome.set(key, level);
    if (entries.length >= muralConversionLimits.entries) {
      hiddenEntries += 1;
      return;
    }
    const box = widget.box;
    entries.push({ level, type: widget.typeName, label: widget.concealed ? '' : widget.label, reason: say(reason),
      ...(box && { x: Math.round(box.x), y: Math.round(box.y) }),
      ...(level === 'simplified' && { objectId: widget.objectId }) });
  }

  // 1. Relire les éléments et leur donner un identifiant stable d’un import à l’autre.
  const { concealed, conceals } = concealedRanks(list(rawWidgets));
  const widgets = [];
  const byId = new Map();
  const objectIds = new Set();
  for (const [index, raw] of list(rawWidgets).slice(0, muralConversionLimits.widgets).entries()) {
    const data = record(raw);
    const id = string(data.id);
    let objectId = /^[\w.:-]{1,36}$/u.test(id) ? `m-${id}` : `mx-${index}`;
    if (objectIds.has(objectId)) objectId = `mx-${index}`;
    objectIds.add(objectId);
    const type = string(data.type);
    const widget = { key: index, concealed: concealed.has(index), data, type, objectId, style: record(data.style),
      typeName: say(typeNames.get(type) ?? phrase('Élément inconnu')), label: line(data.text, 60) || line(data.title, 60) || line(data.message, 60) };
    widgets.push(widget);
    if (id && !byId.has(id)) byId.set(id, widget);
  }
  const omittedWidgets = Math.max(0, list(rawWidgets).length - muralConversionLimits.widgets);

  // 2. Places : celles d’un élément rangé dans une zone partent du coin de cette zone.
  function areaOf(widget) {
    const parent = byId.get(string(widget.data.parentId));
    return parent?.type === 'area' && parent !== widget ? parent : undefined;
  }
  function place(widget) {
    const chain = [];
    const visited = new Set();
    for (let current = widget; current && !current.placed; current = areaOf(current)) {
      if (visited.has(current)) {
        current.cycle = true;
        break;
      }
      visited.add(current);
      chain.push(current);
    }
    for (const current of chain.reverse()) {
      const area = current.cycle ? undefined : areaOf(current);
      const x = number(current.data.x, -1e7, 1e7);
      const y = number(current.data.y, -1e7, 1e7);
      const w = number(current.data.width, 0, 1e6);
      const h = number(current.data.height ?? 0, 0, 1e6);
      current.placed = true;
      if (x === undefined || y === undefined || w === undefined || h === undefined || area && !area.box) continue;
      const box = { x: x + (area?.box.x ?? 0), y: y + (area?.box.y ?? 0), w, h };
      if (Math.abs(box.x) > 1e7 || Math.abs(box.y) > 1e7) continue;
      current.box = box;
      current.area = area;
    }
  }
  for (const widget of widgets) place(widget);

  const kept = [];
  for (const widget of widgets) {
    if (!typeNames.has(widget.type)) note(widget, 'lost', line(widget.type, 40) ? phrase('Type d’élément inconnu : « {type} ».', { type: line(widget.type, 40) }) : phrase('Type d’élément inconnu.'));
    else if (widget.concealed) note(widget, 'lost', phrase('Caché dans Mural, ou lié à un élément caché ou absent : non repris, pour ne pas le montrer à tous.'));
    else if (!widget.box) note(widget, 'lost', phrase('Place ou dimensions illisibles.'));
    else kept.push(widget);
  }

  // 3. Ordre : une zone, puis son contenu, chacun selon son plan dans Mural.
  const children = new Map();
  for (const widget of kept) {
    const area = widget.area && outcome.get(widget.area.key) !== 'lost' ? widget.area : undefined;
    widget.area = area;
    if (!children.has(area)) children.set(area, []);
    children.get(area).push(widget);
  }
  const ordered = [];
  const pending = [{ siblings: children.get(undefined) ?? [], index: 0, depth: 0 }];
  for (const siblings of children.values()) {
    siblings.sort((left, right) => (number(left.data.stackingOrder, -1e9, 1e9) ?? 0) - (number(right.data.stackingOrder, -1e9, 1e9) ?? 0) || left.key - right.key);
  }
  while (pending.length) {
    const step = pending.at(-1);
    if (step.index >= step.siblings.length) {
      pending.pop();
      continue;
    }
    const widget = step.siblings[step.index++];
    // Une zone et son contenu tiennent dans les limites de Canevif ; au-delà, l’objet garde sa place, hors de la zone.
    const root = widget.area?.root ?? widget;
    if (widget.area && !widget.area.detached && widget.area.depth + 1 <= frameHierarchyLimits.depth && root.members < frameHierarchyLimits.members) {
      widget.depth = widget.area.depth + 1;
      widget.root = root;
      root.members += 1;
    } else {
      if (widget.area) {
        widget.area = undefined;
        note(widget, 'simplified', phrase('Sorti de sa zone, qui dépasse {members} objets ou {depth} niveaux.', frameHierarchyLimits));
      }
      widget.depth = 0;
      widget.root = widget;
      widget.members = 1;
    }
    ordered.push(widget);
    if (children.has(widget)) pending.push({ siblings: children.get(widget), index: 0 });
  }

  // 4. Contenu.
  const keptSet = new Set(kept);
  const objects = [];
  const textFormats = [];
  const missingImages = [];
  const comments = [];
  const usedTags = new Map();
  const tagsById = new Map();
  for (const raw of list(rawTags).slice(0, 5000)) {
    const { id, text, backgroundColor } = record(raw);
    if (typeof id === 'string') tagsById.set(id, { text: line(text, 200), color: /^#[\da-f]{6}/iu.exec(string(backgroundColor))?.[0].toLowerCase() });
  }

  function textOf(widget, { rich = true } = {}) {
    const { data, style } = widget;
    const html = string(data.htmlText);
    // La réponse d’un « text » n’annonce pas de HTML, mais sa création en accepte : ses balises connues sont lues.
    const markup = html || (widget.type === 'text' && /<\/?(?:b|i|u|s|ul|ol|li|span|br|p|div)\b[^<>]*>/iu.test(string(data.text)) ? data.text : '');
    let content = markup && markup.length <= muralHtmlLimit ? readMuralHtml(markup) : { text: plainText(string(data.text)), runs: [], list: [] };
    if (markup.length > muralHtmlLimit) note(widget, 'simplified', phrase('Mise en forme trop longue : seul le texte est repris.'));
    if (content.text.length > muralConversionLimits.text) {
      content = { text: cut(content.text, muralConversionLimits.text), runs: [], list: [] };
      note(widget, 'simplified', phrase('Texte coupé à {max} caractères, sans mise en forme.', { max: muralConversionLimits.text }));
    }
    if (rich) {
      const defaults = defined({ underline: style.underline === true || undefined, strikethrough: style.strike === true || undefined });
      const label = { basis: content.text, ...(Object.keys(defaults).length && { defaults }),
        ...(content.runs.length && { runs: content.runs }), ...(content.list.length && { list: content.list }) };
      if (content.text && Object.keys(label).length > 1) {
        try { textFormats.push({ objectId: widget.objectId, format: normalizeBoardTextFormat({ version: 1, label }, { kind: 'label', text: content.text }) }); }
        catch { note(widget, 'simplified', phrase('Mise en forme trop riche : seul le texte est repris.')); }
      }
    }
    return content.text;
  }

  function typography({ style }) {
    return defined({
      fontSize: number(style.fontSize, 1, 2000),
      fontWeight: style.bold === true ? 'bold' : undefined, fontStyle: style.italic === true ? 'italic' : undefined,
      textAlign: ['left', 'center', 'right'].includes(style.textAlign) ? style.textAlign : undefined,
    });
  }

  function link(widget, value) {
    if (typeof value !== 'string' || !value) return {};
    const linkUrl = normalizeObjectLink(value);
    if (linkUrl) return { linkUrl };
    note(widget, 'simplified', phrase('Lien retiré : ce n’est pas une adresse web complète.'));
    return {};
  }

  function rotation(widget, supported) {
    const degrees = number(widget.data.rotation, -360, 360) ?? 0;
    const turned = degrees > 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
    if (!turned) return {};
    if (supported && widget.box.w > 0 && widget.box.h > 0) return { rotation: turned, rotationActive: true };
    note(widget, 'simplified', phrase('Remis droit : cet objet ne s’incline pas dans Canevif.'));
    return {};
  }

  function tagsOf(widget) {
    const labels = new Map();
    for (const raw of list(widget.data.tags).slice(0, 1000)) {
      const known = tagsById.get(raw);
      const shortened = stickyTagLabel(cut(known?.text ?? '', stickyTagLength));
      if (!known || !shortened) {
        note(widget, 'simplified', phrase('Une étiquette sans nom connu a été retirée.'));
        continue;
      }
      const key = stickyTagKey(shortened);
      if (labels.has(key)) continue;
      if (labels.size >= stickyTagLimit || !usedTags.has(key) && usedTags.size >= boardTagLimit) {
        note(widget, 'simplified', phrase('Étiquette « {name} » retirée : limite atteinte.', { name: shortened }));
        continue;
      }
      if (shortened !== known.text) note(widget, 'simplified', phrase('Étiquette raccourcie : « {name} ».', { name: shortened }));
      if (!usedTags.has(key)) usedTags.set(key, { label: shortened, ...(known.color && { color: known.color }) });
      labels.set(key, usedTags.get(key).label);
    }
    return labels.size ? { tags: [...labels.values()] } : {};
  }

  function push(widget, fields) {
    const { box, data, area, objectId } = widget;
    if (data.lockedByFacilitator === true) note(widget, 'simplified', phrase('Verrou d’animateur devenu un verrou ordinaire.'));
    objects.push({ id: objectId, ...box, ...fields, layer: objects.length,
      ...(area && { frameParentId: area.objectId }), ...((data.locked === true || data.lockedByFacilitator === true) && { locked: true }) });
    if (!outcome.has(widget.key)) outcome.set(widget.key, 'imported');
  }

  /** Un cadre lisible à la place d’un contenu qui n’est pas repris : on voit où il manque quelque chose. */
  function placeholder(widget, text, fields = {}) {
    widget.box = { ...widget.box, w: Math.max(widget.box.w, 40), h: Math.max(widget.box.h, 40) };
    push(widget, { type: 'rect', shape: 'rounded-rectangle', fill: '#f1f3f5', stroke: '#868e96', strokeWidth: 1, fontSize: 14, text, ...fields });
  }

  const converters = {
    'sticky note'(widget) {
      const { style, data } = widget;
      const round = data.shape === 'circle';
      push(widget, { type: 'sticky', shape: round ? 'ellipse' : 'rectangle', ...defined({ fill: color(style.backgroundColor) }),
        text: textOf(widget), ...typography(widget), ...rotation(widget, true), ...link(widget, data.hyperlink), ...tagsOf(widget) });
    },
    text(widget) {
      const { style, data } = widget;
      const text = textOf(widget);
      const background = color(style.backgroundColor);
      if (background && background !== transparent) note(widget, 'simplified', phrase('Fond de texte retiré.'));
      if (!widget.box.h) widget.box = { ...widget.box, h: Math.min(1e6, Math.ceil((number(style.fontSize, 1, 2000) ?? 24) * 1.4 * text.split('\n').length)) };
      push(widget, { type: 'text', text, ...typography(widget), ...rotation(widget, true), ...link(widget, data.hyperlink) });
    },
    shape(widget) {
      const { style, data } = widget;
      const [shape, approximate] = shapeKinds.get(data.shape) ?? ['rounded-rectangle', true];
      if (approximate) note(widget, 'simplified', phrase('Forme « {name} » remplacée par une forme proche.', { name: line(data.shape, 40) || phrase('inconnue') }));
      const ellipse = shape === 'ellipse';
      push(widget, { type: ellipse ? 'ellipse' : 'rect', ...(!ellipse && { shape }), text: textOf(widget), ...typography(widget),
        ...defined({ fill: color(style.backgroundColor), stroke: color(style.borderColor), textColor: color(style.fontColor),
          strokeWidth: number(style.borderWidth, 0, 32) }),
        ...rotation(widget, ellipse || shape === 'rectangle' || shape === 'rounded-rectangle') });
      if (style.borderStyle === 'dotted') note(widget, 'simplified', phrase('Contour pointillé devenu plein.'));
    },
    area(widget) {
      const { style, data } = widget;
      if (data.layout === 'column' || data.layout === 'row') note(widget, 'simplified', phrase('Rangement automatique de la zone retiré : les objets gardent leur place.'));
      push(widget, { type: 'frame', shape: 'rectangle', text: line(data.title, 500), fontWeight: 'bold',
        ...defined({ fill: color(style.backgroundColor), stroke: color(style.borderColor), strokeWidth: number(style.borderWidth, 0, 32),
          linePattern: linePatterns.get(style.borderStyle), fontSize: number(style.titleFontSize, 1, 2000) }),
        ...(data.showTitle === false && { frameTitleHidden: true }), ...rotation(widget, false) });
    },
    arrow(widget) {
      const { style, data, box } = widget;
      const points = list(data.points).slice(0, 8192).map(raw => ({ x: number(record(raw).x, -1e6, 1e6), y: number(record(raw).y, -1e6, 1e6) }));
      const usable = points.length >= 2 && points.every(({ x, y }) => x !== undefined && y !== undefined);
      const ends = { fromId: attached(data.startRefId, widget), toId: attached(data.endRefId, widget) };
      if (!usable && !(ends.fromId && ends.toId)) return note(widget, 'lost', phrase('Tracé illisible.'));
      // À confirmer au premier essai réel : la documentation ne dit pas si les points partent de l’élément ou du tableau.
      const [start, end] = usable ? [points[0], points.at(-1)] : [{ x: 0, y: 0 }, { x: box.w, y: box.h }];
      const left = Math.min(start.x, end.x);
      const top = Math.min(start.y, end.y);
      widget.box = { x: box.x + left, y: box.y + top, w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
      if (widget.box.w > 1e6 || widget.box.h > 1e6) return note(widget, 'lost', phrase('Tracé démesuré.'));
      if (points.length > 2 && data.arrowType !== 'straight') note(widget, 'simplified', phrase('Coudes et courbes retracés entre les deux extrémités.'));
      const label = record(data.label);
      const besideHidden = conceals(data.startRefId) || conceals(data.endRefId);
      if (besideHidden && list(label.labels).length) note(widget, 'simplified', phrase('Libellé retiré : la liaison touche un élément caché ou absent.'));
      const labels = (besideHidden ? [] : list(label.labels)).map(entry => plainText(string(record(entry).text)).trim()).filter(Boolean);
      if (labels.length > 1) note(widget, 'simplified', phrase('Plusieurs libellés réunis en un seul.'));
      const joined = labels.join('\n');
      if (joined.length > 512) note(widget, 'simplified', phrase('Libellé de liaison coupé à 512 caractères.'));
      const format = record(label.format);
      for (const [refId, objectId] of [[data.startRefId, ends.fromId], [data.endRefId, ends.toId]]) {
        if (refId && !objectId) note(widget, 'simplified', phrase('Extrémité détachée : l’objet relié n’est pas repris.'));
      }
      push(widget, { type: ends.fromId || ends.toId ? 'connector' : 'arrow', points: [start, end].map(({ x, y }) => ({ x: x - left, y: y - top })),
        lineAnchors: 'outline', lineRoute: lineRoutes.get(data.arrowType) ?? 'straight', ...defined(ends),
        lineStartArrow: data.tip === 'double' ? 'arrow' : 'none', lineEndArrow: data.tip === 'no tip' ? 'none' : 'arrow',
        ...defined({ stroke: color(style.strokeColor), strokeWidth: number(style.strokeWidth, 0, 32), linePattern: linePatterns.get(style.strokeStyle) }),
        ...(joined && { text: cut(joined, 512), ...typography({ style: format }), ...defined({ textColor: color(format.color) }) }) });
    },
    image(widget) {
      const { data } = widget;
      const image = images.get(string(data.id));
      if (!image) {
        missingImages.push(string(data.id));
        note(widget, 'simplified', phrase('Image non récupérée : un cadre marque sa place.'));
        return placeholder(widget, say(widget.label ? phrase('Image non récupérée : {name}', { name: widget.label }) : phrase('Image non récupérée')), link(widget, data.link));
      }
      if (data.mask && !image.cropped) note(widget, 'simplified', phrase('Image montrée sans son recadrage.'));
      const alt = line(data.description, 240) || line(data.title, 240);
      push(widget, { type: 'image', url: image.url, ...(/[^\s\p{Default_Ignorable_Code_Point}]/u.test(alt.normalize('NFC')) && { imageAlt: cut(alt.normalize('NFC'), 240) }),
        ...rotation(widget, false), ...link(widget, data.link) });
      const caption = data.showCaption === true ? line(data.caption, 2000) : '';
      if (caption) {
        const { x, y, w, h } = widget.box;
        const inside = widget.area && widget.root.members < frameHierarchyLimits.members;
        if (inside) widget.root.members += 1;
        objects.push({ id: `mural-legende-${widget.key}`, type: 'text', x, y: y + h + 4, w: Math.max(w, 40), h: 24, text: caption, fontSize: 14, textAlign: 'center',
          layer: objects.length, ...(inside && { frameParentId: widget.area.objectId }) });
      }
    },
    icon(widget) {
      const name = line(widget.data.title, 80) || line(widget.data.name, 80) || say(phrase('Icône'));
      note(widget, 'simplified', phrase('Icône « {name} » remplacée par son nom.', { name }));
      placeholder(widget, name, { fill: transparent, ...defined({ stroke: color(widget.style.color) }) });
    },
    file(widget) {
      note(widget, 'simplified', phrase('Fichier non repris : un cadre porte son nom.'));
      placeholder(widget, say(phrase('Fichier : {name}', { name: line(widget.data.title, 200) || phrase('sans nom') })));
    },
    comment(widget) {
      comments.push(widget);
    },
  };

  function attached(refId, widget) {
    const target = byId.get(string(refId));
    return target && target !== widget && keptSet.has(target) && !['arrow', 'comment'].includes(target.type) ? target.objectId : undefined;
  }

  for (const widget of ordered) converters[widget.type](widget);

  // 5. Commentaires et votes : rangés à droite du tableau, où ils ne couvrent rien.
  const side = [];
  const message = (name, html) => say(phrase('{name} : {text}', { name, text: plainText(string(html)).trim() }));
  for (const widget of comments) {
    const { data } = widget;
    const place = byId.get(string(data.referenceWidgetId))?.label;
    const text = [message(person(data.createdBy, data.hideOwner === true), data.message),
      ...list(data.replies).slice(0, 200).map(raw => `↳ ${message(person(record(raw).user), record(raw).message)}`),
      ...(place ? [say(phrase('À propos de : {name}', { name: place }))] : []), ...(data.resolvedOn || data.resolvedBy ? [say(phrase('Résolu dans Mural'))] : [])].join('\n');
    note(widget, 'simplified', phrase('Commentaire repris en post-it, dans la zone « Repris de Mural » à droite du tableau.'));
    if (text.length > muralConversionLimits.text) note(widget, 'simplified', phrase('Conversation coupée : trop longue pour un post-it.'));
    side.push({ id: widget.objectId, fill: '#fff3bf', text: cut(text, muralConversionLimits.text) });
  }
  for (const [index, raw] of list(rawVotes).slice(0, 100).entries()) {
    const { title, results } = record(raw);
    const lines = list(results).slice(0, 5000).map(record).filter(({ widgetId, totalVotes }) => number(totalVotes, 1, 1e6) && !byId.get(string(widgetId))?.concealed)
      .sort((left, right) => right.totalVotes - left.totalVotes).slice(0, 50)
      .map(({ widgetId, totalVotes }) => `${totalVotes} · ${byId.get(string(widgetId))?.label || say(phrase('Élément sans texte'))}`);
    side.push({ id: `mural-vote-${index}`, fill: '#d0ebff', text: [say(phrase('Vote « {name} »', { name: line(title, 120) || phrase('sans titre') })), ...lines].join('\n') });
  }
  const right = objects.reduce((edge, { x, w }) => Math.max(edge, x + w), 0);
  const top = objects.reduce((edge, { y }) => Math.min(edge, y), objects.length ? Infinity : 0);
  const perArea = frameHierarchyLimits.members - 1;
  for (let start = 0; start < side.length; start += perArea) {
    const notes = side.slice(start, start + perArea);
    const columns = Math.ceil(Math.sqrt(notes.length));
    const cell = commentColumn + commentGap;
    const x = right + 200 + (start / perArea) * (25 * cell + 200);
    const id = `mural-repris-${start / perArea}`;
    objects.push({ id, type: 'frame', shape: 'rectangle', x, y: top, w: columns * cell + commentGap,
      h: Math.ceil(notes.length / columns) * cell + commentGap + 60, fill: '#ffffff', fontSize: 36, fontWeight: 'bold', text: say(phrase('Repris de Mural')), layer: objects.length });
    notes.forEach(({ id: noteId, fill, text }, index) => objects.push({ id: noteId, type: 'sticky', shape: 'rectangle', fill, text, fontSize: 14, textAlign: 'left',
      x: x + commentGap + (index % columns) * cell, y: top + 60 + commentGap + Math.floor(index / columns) * cell,
      w: commentColumn, h: commentColumn, layer: objects.length, frameParentId: id }));
  }

  for (const level of outcome.values()) counts[level] += 1;
  counts.lost += omittedWidgets;
  const general = [phrase('Les dessins à main levée ne sont pas fournis par Mural : vérifiez-les sur le tableau d’origine.'),
    phrase('Les auteurs et les dates des objets ne sont pas repris.')];
  if (omittedWidgets) general.push(phrase('{count} éléments au-delà de {max} ne sont pas repris.', { count: omittedWidgets, max: muralConversionLimits.widgets }));
  if (objects.length > muralConversionLimits.objects) general.push(phrase('Ce tableau dépasse {max} objets : il ne peut pas être importé d’un bloc.', { max: muralConversionLimits.objects }));
  if (hiddenEntries) general.push(phrase('{count} autres remarques ne sont pas détaillées.', { count: hiddenEntries }));
  const background = color(mural.backgroundColor);
  if (background && background !== '#ffffff' && background !== transparent) general.push(phrase('La couleur de fond du tableau n’est pas reprise.'));
  return {
    name: line(mural.title, 120) || say(phrase('Tableau sans titre')),
    scene: { objects, textFormats, ...(background === '#ffffff' && { background: 'white' }), ...(usedTags.size && { stickyTags: [...usedTags.values()] }) },
    missingImages, importable: objects.length > 0 && objects.length <= muralConversionLimits.objects,
    report: { counts, entries, general: general.map(say) },
  };
}

const levels = new Map([['lost', phrase('Perdu')], ['simplified', phrase('Simplifié')]]);

/** Compte rendu à lire ou à garder. Les textes du tableau y figurent : il est aussi confidentiel que lui. */
export function muralReportText({ name, report: { counts, entries, general } }) {
  return [name, say(phrase('{imported} importés, {simplified} simplifiés, {lost} perdus', counts)), '', ...general.map(text => `• ${text}`),
    ...[...levels].flatMap(([level, title]) => {
      const lines = entries.filter(entry => entry.level === level);
      return lines.length ? ['', say(title), ...lines.map(entry => `• ${say(entryPhrase(entry))}`)] : [];
    })].join('\n');
}

function entryPhrase({ type, label, reason, x, y }) {
  if (x === undefined) return label ? phrase('{type} « {label} » : {reason}', { type, label, reason }) : phrase('{type} : {reason}', { type, reason });
  return label ? phrase('{type} « {label} » (x {x}, y {y}) : {reason}', { type, label, reason, x, y }) : phrase('{type} (x {x}, y {y}) : {reason}', { type, reason, x, y });
}
