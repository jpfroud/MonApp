import type { Landing } from '../use-unaimed-landing';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { arrange, type Arrangement } from '../arrange';
import { clipboardSelectionCenter, detachExternalLinks } from '../clipboard';
import { clipboardImages, noClipboardImage } from '../clipboard-exchange';
import { embeddedImages, vectorFromText } from '../image-formats';
import { acceptsLocalImages, imageFromFile, isStilledGif, localImageBatchNotice, stilledGifNotice, placeImageDropBatch } from '../board-files';
import { losesStyle, placeExternalBoardPaste, prepareExternalBoardPaste, readSpreadsheetPaste, withoutEndBreaks, type ExternalBoardPaste, type ExternalPasteMode } from '../external-board-paste';
import { textOfHtml } from '../pasted-html';
import { creationAllowed, offeredPaste, workshopToolUnavailable } from '../facilitation/participant-limits';
import { maskedInvitationNotice, withoutSecretLinks } from '../links/link-card';
import type { MindMapRelation } from '../mind-map';
import type { BoardObject, BoardOperation, CanvasProps, Point } from '../model';
import { htmlHoldsText, readStyledPaste, styledHtmlLimit, styledParagraph } from '../styled-paste';
import { slipsUnderCover, underCover, underCoverNotice, withoutCovered, type CoveredView } from '../outline/covers';
import { defaultStickyColor } from '../sticky-appearance';
import { parseTableText, serializeTableText, type TableRows } from '../table';
import { followCell, layoutTable, readTableStyle, writeTableStyle } from '../table-style';
import { isSameLine, mergeCellText } from '../table-cells/merge-cell';
import { settleTable } from '../table-size';
import { besideSelection, shownPlaces } from '../copy-place';
import { linkedCopy } from '../linked-object';
import { selectionBounds } from '../selection-scale';
import type { TableContentChange } from '../table-structure';
import type { TableCellEdit, TableCellSelection } from '../table-cells/table-cells-model';
import { joinSketch, type Sketch } from '../drawing/sketch';
import { capGroups, closedAreas } from '../drawing/cut-guards';
import { strokePieces } from '../drawing/stroke-cut';
import { fitsOnCanvas } from '../../server/canvas-area.mjs';
import { visitorCreationFields } from '../../server/visitor-edit-fields.mjs';
import { visitorEditLimit, type VisitorEdit } from './edits';
import { areaContentSelection } from '../frame-layout';
import { branchGesture, copyGesture, creatable, creationGesture, removalGesture, visitorCopy, type VisitorGesture } from './scene';
import { isTouchScreen } from '../use-compact-board';
import { roomForText } from '../canvas-object-style';
import { canvasSize, fitToView, keepInView, type PhoneView } from '../view-fit';
import type { VisitorEditing } from './use-visitor-edits';
import { usePatientPlacement } from '../images/use-patient-placement';
import { t } from '../i18n/text.ts';

type CanvasModule = typeof import('../Canvas');
type PlacementKind = Parameters<CanvasModule['createCanvasObjectAt']>[1];
type PastedBounds = ReturnType<typeof placeExternalBoardPaste>['bounds'];
type Copied = { id: string; objects: BoardObject[]; formats: VisitorEditing['formats'] };
/** Repère posé dans le presse-papiers : le contenu copié, lui, ne quitte pas la page. */
const clipboardMark = 'application/x-canevif-visite';
const recopied = t('Ces objets ne sont plus dans le presse-papiers de cette visite. Copiez-les de nouveau.');

const text = (error: unknown) => error instanceof Error ? error.message : t('Cette action n’a pas abouti.');

async function readClipboard() {
  const data = new DataTransfer();
  if (typeof navigator.clipboard.read !== 'function') {
    data.setData('text/plain', await navigator.clipboard.readText());
    return data;
  }
  const items = await navigator.clipboard.read();
  const plain = items.find(({ types }) => types.includes('text/plain'));
  if (plain) data.setData('text/plain', await (await plain.getType('text/plain')).text());
  const rich = items.find(({ types }) => types.includes('text/html'));
  if (rich) {
    const html = await rich.getType('text/html').catch(() => undefined);
    if (html && html.size <= styledHtmlLimit) data.setData('text/html', await html.text());
  }
  const picture = items.find(({ types }) => types.some(type => type.startsWith('image/')));
  const type = picture?.types.find(kind => kind.startsWith('image/'));
  if (picture && type) data.items.add(new File([await picture.getType(type)], 'image', { type }));
  return data;
}

/** Gestes d’un invité sur la scène : chacun part en une fois et s’annule en une fois. */
export function useVisitorGestures({ landing, editing, objects, covered, selection, module, say, select, type, show, reveal, holdView, view, sketch, connectorStyle, busy }: {
  landing: Landing;
  sketch: RefObject<Sketch | undefined>;
  connectorStyle: CanvasProps['connectorStyle'];
  editing: VisitorEditing;
  /** Tout le tableau, objets protégés ou masqués compris. */
  objects: BoardObject[];
  covered: CoveredView;
  selection: BoardObject[];
  module: CanvasModule;
  say: (message: string) => void;
  select: (ids: string[]) => void;
  /** Ouvre la saisie de l’objet qui vient d’être posé. */
  type: (id: string) => void;
  /** Centre la vue sur ce qui vient d’être collé. */
  show: (bounds: PastedBounds) => void;
  /** Fait glisser la vue si une copie posée à côté en est sortie. */
  reveal: (bounds: PastedBounds) => void;
  /** La première image d’un tableau vide ne déplace pas la vue. */
  holdView: () => void;
  /** Cadre visible, sur un petit écran seulement. */
  view: () => PhoneView | undefined;
  /** Une saisie est ouverte, ou un vote ferme les modifications : une image lue attend. */
  busy: () => 'typing' | 'closed' | undefined;
}) {
  const [kept, setKept] = useState<Copied>();
  const [areaRemoval, setAreaRemoval] = useState<{ title: string; count: number; mixed: boolean }>();
  const [externalPaste, setExternalPaste] = useState<{ plan: ExternalBoardPaste; point: Point; images?: File[]; error?: string }>();
  const [openedCells, setOpenedCells] = useState<TableCellSelection | null>(null);
  const [reading, setReading] = useState(false);
  /** Dernière taille de post-it enregistrée pendant la visite : le prochain post-it la reprend, comme pour un membre. */
  const confirmedSize = useRef<Pick<BoardObject, 'w' | 'h'>>(undefined);
  const cells = openedCells && selection.length === 1 && selection[0].id === openedCells.id ? openedCells : null;

  /** Un objet posé ou glissé sous un rideau disparaîtrait aussitôt : même refus que pour un membre. */
  const slips = (edits: readonly VisitorEdit[]) => covered.panels.length > 0 && (edits.some(edit => edit.kind === 'create' && underCover(covered.panels, edit.object))
    || slipsUnderCover(objects, covered.panels, new Map(edits.flatMap(edit => edit.kind === 'update' ? [[edit.objectId, edit.patch]] : []))));
  function landsUnderCover(edits: readonly VisitorEdit[]) {
    if (!slips(edits)) return false;
    say(underCoverNotice);
    return true;
  }

  const submit: VisitorEditing['submit'] = (edits, options) => !landsUnderCover(edits) && editing.submit(edits, options);

  function send(gesture: VisitorGesture) {
    if ('refusal' in gesture) {
      say(gesture.refusal);
      return false;
    }
    if (landsUnderCover(gesture.edits)) return false;
    if (gesture.edits.some(edit => edit.kind === 'create' && !creationAllowed(editing.hiddenTools, edit.object))) {
      say(workshopToolUnavailable);
      return false;
    }
    const sent = editing.submit(gesture.edits, { whole: true });
    if (sent && gesture.notice) say(gesture.notice);
    return sent;
  }

  function create(created: BoardObject[], then?: 'type', formats?: ReturnType<typeof placeExternalBoardPaste>['formats']) {
    if (!created.length || !send(creationGesture(objects, created, formats && new Map(formats.map(({ objectId, format }) => [objectId, format]))))) return false;
    select(created.map(({ id }) => id));
    if (then) type(created[0].id);
    return true;
  }

  function insert(point: Point, kind: PlacementKind, centered = false) {
    const textWidth = roomForText(view());
    let object = module.createCanvasObjectAt(point, kind, 0, textWidth);
    // Au clavier, l’objet se centre dans la vue ; depuis un menu, il part du point choisi.
    if (kind === 'connector') Object.assign(object, connectorStyle);
    if (centered && kind !== 'line') object = module.createCanvasObjectAt({ x: point.x - object.w / 2, y: point.y - object.h / 2 }, kind, 0, textWidth);
    if (kind === 'frame') object = keepInView({ ...object, ...fitToView(object, view(), canvasSize(editing.canvasBounds)) }, view());
    const { made, show } = landing.land(point, at => ({ ...object, x: object.x + at.x - point.x, y: object.y + at.y - point.y }), moved => [moved]);
    if (!create([made], object.type === 'text' || object.type === 'frame' ? 'type' : undefined)) return false;
    show();
    return true;
  }

  function rememberSize({ w, h }: Pick<BoardObject, 'w' | 'h'>) {
    confirmedSize.current = { w, h };
  }

  const operation: CanvasProps['onOperation'] = (next, intent) => {
    if (next.kind === 'create' && next.object.type === 'pen' && sketch.current) {
      // Un invité ne groupe pas des objets déjà posés : chaque trait naît dans son croquis.
      const { groupId } = joinSketch(sketch.current, next.object, id => objects.find(object => object.id === id));
      return send(creationGesture(objects, [{ ...next.object, groupId }]));
    }
    if (next.kind === 'create') return send(creationGesture(objects, [next.object]));
    const note = intent === 'sticky-resize' && next.kind === 'update' && objects.find(({ id }) => id === next.objectId);
    return submit([next], note ? { accept: () => rememberSize({ ...note, ...next.patch }) } : undefined);
  };

  function operations(next: BoardOperation[], whole = false) {
    const created = next.flatMap(item => item.kind === 'create' ? [item.object] : []);
    if (created.length === next.length) return void send(creationGesture(objects, created));
    // Un étirement coupé en deux envois demanderait deux annulations.
    submit(next, { whole: whole || next.some(item => item.kind === 'update' && item.patch.w !== undefined) });
  }

  function remove(targets = selection, content?: 'keep' | 'remove') {
    const ids = targets.map(({ id }) => id);
    if (!ids.length) return;
    const gesture = removalGesture(objects, ids, content);
    if ('ask' in gesture) return setAreaRemoval(gesture.ask);
    setAreaRemoval(undefined);
    if ('refusal' in gesture) return say(gesture.refusal);
    // Un connecteur ajouté entre-temps se détache aussi : le geste se recalcule sur la version du serveur.
    const sent = editing.submit(gesture.edits, { rebase: current => {
      const next = removalGesture(current, ids.filter(id => current.some(object => object.id === id)), content);
      return 'refusal' in next ? next.refusal : 'ask' in next ? t('Le contenu de la zone vient de changer. Recommencez la suppression.') : next.edits;
    } });
    if (sent) select([]);
  }

  function erase(touched: readonly string[], cuts?: ReadonlyMap<string, Point[][]>) {
    const closed = closedAreas(objects);
    const mixed = new Set(objects.flatMap(({ groupId, type, locked }) => groupId && (type !== 'pen' || locked) ? [groupId] : []));
    // Un morceau redessiné sortirait de sa zone fermée, ou d’un groupe qui tient autre chose que des traits : ce trait-là reste entier.
    const ids = cuts ? touched.filter(id => {
      const stroke = objects.find(object => object.id === id);
      const pieces = cuts.get(id)?.length ?? 0;
      return !pieces || !stroke || !(stroke.groupId && mixed.has(stroke.groupId)) && !closed(stroke.frameParentId, pieces);
    }) : touched;
    // Un envoi accepté efface le message affiché : celui-ci vient donc après.
    const explain = () => { if (ids.length < touched.length) say(t('Un trait d’une zone fermée ou d’un groupe mixte ne se coupe pas. Choisissez « Trait entier » pour l’effacer.')); };
    if (!ids.length) { explain(); return false; }
    const cut = cuts && ids.flatMap(id => {
      const stroke = objects.find(object => object.id === id);
      const pieces = cuts.get(id);
      return stroke && pieces?.length ? [{ id, ...strokePieces(stroke, pieces) }] : [];
    });
    if (cut?.length) {
      const removal = removalGesture(objects, ids);
      if ('refusal' in removal) say(removal.refusal);
      if (!('edits' in removal)) return false;
      // Un invité ne réécrit pas un tracé existant : ce qui reste est redessiné, et le trait d’origine s’en va.
      const drawn = cut.flatMap(({ id, kept, added }) => {
        const stroke = objects.find(object => object.id === id)!;
        // Ne repartent que les champs qu’un invité peut donner, et ceux qui rangent le trait à sa place.
        return [{ ...stroke, ...kept, id: crypto.randomUUID() }, ...added].map(piece => Object.fromEntries(Object.entries(piece)
          .filter(([field, value]) => value != null && (visitorCreationFields.get('pen')?.has(field)
            || ['id', 'type', 'groupId', 'frameParentId'].includes(field)))) as unknown as BoardObject);
      });
      const pieces: VisitorEdit[] = capGroups(drawn, objects.filter(({ id }) => !ids.includes(id)))
        .map(object => ({ id: crypto.randomUUID(), kind: 'create' as const, object }));
      if (pieces.length + removal.edits.length > visitorEditLimit) {
        say(t('Ce passage de gomme touche trop de traits. Reprenez-le en plusieurs fois.'));
        return false;
      }
      const sent = submit([...pieces, ...removal.edits], { whole: true });
      if (sent) explain();
      return sent;
    }
    const gesture = removalGesture(objects, ids);
    if ('edits' in gesture) {
      const sent = submit(gesture.edits, { whole: true });
      if (sent) explain();
      return sent;
    }
    if ('refusal' in gesture) say(gesture.refusal);
    return false;
  }

  function place(source: BoardObject[], formats: VisitorEditing['formats'], point: Point) {
    const { made: gesture, show } = landing.land(point, at => copyGesture(objects, source, formats, at),
      made => 'refusal' in made ? [] : made.edits.flatMap(edit => edit.kind === 'create' ? [edit.object] : []));
    if (!send(gesture)) return false;
    if (gesture.ids?.length) select(gesture.ids);
    show();
    return true;
  }

  /** Une zone emporte son contenu dans la copie, sauf ce qu’un rideau cache. */
  const withContent = (sources = selection) => {
    const whole = areaContentSelection(objects, sources.map(({ id }) => id));
    const content = withoutCovered(whole, covered.hidden);
    return { content, partial: content.length < whole.length };
  };

  function keep(cut = false) {
    const { content, partial } = withContent();
    if (cut && partial) return void say(t('Le plan masque une partie de la zone. Faites-la révéler avant de la couper.'));
    const id = crypto.randomUUID();
    setKept({ id, objects: content, formats: editing.formats });
    if (cut) remove(selection.filter(object => !object.locked), 'remove');
    return id;
  }
  function copy(data: DataTransfer, cut = false) {
    if (!selection.length) return false;
    const mark = keep(cut);
    if (mark) data.setData(clipboardMark, mark);
    return mark !== undefined;
  }
  /** Le menu n’a pas accès au repère : vider le presse-papiers du système évite de recoller un contenu plus ancien au clavier. */
  function keepFromMenu(cut = false) {
    if (keep(cut)) void navigator.clipboard?.writeText('').catch(() => undefined);
  }
  function duplicate() {
    const { content, partial } = withContent();
    if (!content.length) return;
    try {
      const read = (id: string) => objects.find(object => object.id === id);
      const source = detachExternalLinks(content, read);
      const gesture = copyGesture(objects, source, editing.formats, undefined, besideSelection(source, read, editing.canvasBounds, () => objects));
      if (!send(gesture)) return;
      if (gesture.ids?.length) select(gesture.ids);
      if ('edits' in gesture) reveal(selectionBounds(shownPlaces(gesture.edits.flatMap(edit => edit.kind === 'create' ? [edit.object] : []))));
      if (partial) say(t('Zone dupliquée sans le contenu que le plan masque.'));
    } catch (error) { say(text(error)); }
  }
  function drop(sources: BoardObject[], translation: Point) {
    const { content, partial } = withContent(sources);
    if (!content.length) return;
    const { x, y } = clipboardSelectionCenter(content);
    if (place(content, editing.formats, { x: x + translation.x, y: y + translation.y }) && partial) say(t('Zone dupliquée sans le contenu que le plan masque.'));
  }
  // Au lâcher, la copie suit le tableau et le plan tels qu’ils sont devenus pendant le geste.
  const latest = useRef({ objects, drop });
  useLayoutEffect(() => { latest.current = { objects, drop }; });
  /** Alt+glisser : les objets à peindre pendant le geste, puis leur copie là où il finit. */
  function prepareCopy(ids: string[]) {
    const sources = ids.flatMap(id => objects.find(object => object.id === id) ?? []);
    if (!sources.length || sources.length !== ids.length) return;
    // La page invitée peut relire un objet sans qu’il ait changé.
    const same = (source: BoardObject) => {
      const now = latest.current.objects.find(object => object.id === source.id);
      return now === source || JSON.stringify(now) === JSON.stringify(source);
    };
    try {
      return { objects: detachExternalLinks(withContent(sources).content, id => objects.find(object => object.id === id)),
        current: () => sources.every(same),
        place: (translation: Point) => latest.current.drop(sources, translation) };
    } catch { return; }
  }

  const waitingImages = useRef(0);
  const placeReadImages = usePatientPlacement<{ images: BoardObject[]; point: Point }>({
    state: () => !editing.tools?.images ? 'refused' : editing.scope === null ? 'closed' : busy() ?? 'open',
    place: ({ images, point }) => {
      const { made, show } = landing.land(point, at => placeImageDropBatch(images, at), laid => laid);
      if (placed.current(made)) show();
    },
    waiting: state => say(state === 'typing' ? t('Les images ajoutées se poseront à la fin de votre saisie.') : t('Les images ajoutées se poseront dès que le tableau sera de nouveau modifiable.')),
    refused: () => say(t('Les images n’ont pas été ajoutées : vous ne pouvez plus modifier ce tableau.')),
    count: waitingImages,
  });
  // Quitter la page perdrait une image en préparation.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!reading && !waitingImages.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [reading]);

  async function importImages(files: readonly File[], point: Point) {
    if (!files.length) return;
    if (reading) return say(t('Attendez la fin de l’ajout en cours, puis recommencez.'));
    if (!editing.tools?.images) return say(workshopToolUnavailable);
    if (!acceptsLocalImages(files)) return say(localImageBatchNotice);
    setReading(true);
    try {
      const images: BoardObject[] = [];
      for (const file of files) images.push(await imageFromFile(file, point, undefined, true));
      if (images.some(isStilledGif)) say(stilledGifNotice);
      placeReadImages({ images, point });
    } catch (error) { say(text(error)); }
    finally { setReading(false); }
  }

  /** Chaque image part seule : ensemble, elles dépasseraient la taille d’une demande. */
  const placed = useRef<(images: BoardObject[]) => boolean>(() => false);
  useLayoutEffect(() => {
    placed.current = images => {
      holdView();
      const sent = images.filter(image => send(creationGesture(objects, [image])));
      if (sent.length) select(sent.map(({ id }) => id));
      return sent.length > 0;
    };
  });

  const layPaste = (mode: ExternalPasteMode, point: Point) => landing.land(point,
    at => placeExternalBoardPaste(mode, at, defaultStickyColor, undefined, module.fittedTextHeight, roomForText(view())), laid => laid.objects);
  function pastePlaced(mode: ExternalPasteMode, point: Point) {
    const { made, show } = layPaste(mode, point);
    if (create(made.objects, undefined, made.formats)) show();
  }

  function paste(data: DataTransfer, point: Point, asImage = false) {
    setExternalPaste(undefined);
    if (asImage) {
      const images = clipboardImages(data);
      if (images.length) void importImages(images, point);
      else say(noClipboardImage);
      return true;
    }
    const mark = data.getData(clipboardMark);
    if (mark) {
      if (kept?.id === mark) place(kept.objects, kept.formats, point);
      else say(recopied);
      return true;
    }
    const html = data.getData('text/html');
    const written = data.getData('text/plain');
    const plain = written.trim() || data.files.length ? written : textOfHtml(html);
    const safe = withoutSecretLinks(plain, window.location.origin);
    const reportMasked = () => { if (safe !== plain) say(maskedInvitationNotice); };
    try {
      const spreadsheet = readSpreadsheetPaste(plain, html);
      const drawing = vectorFromText(plain);
      const images = drawing ? [drawing] : clipboardImages(data);
      if (images.length && !spreadsheet && (drawing || !plain.trim() || !htmlHoldsText(html))) {
        void importImages(images, point);
        return true;
      }
      if (!plain && !html && kept) {
        place(kept.objects, kept.formats, point);
        return true;
      }
      if (!plain.trim()) {
        if (!written && !html) return false;
        const embedded = embeddedImages(html);
        if (embedded.files.length) void importImages(embedded.files, point);
        else say(embedded.linked ? t('Cette image n’est qu’un lien vers un autre site. Enregistrez-la sur votre appareil, puis ajoutez le fichier.')
          : t('Ce que vous avez copié ne contient ni texte ni image que Canevif sache lire.'));
        return true;
      }
      if (spreadsheet?.kind === 'cell') {
        pastePlaced({ kind: 'row-notes', texts: [withoutSecretLinks(spreadsheet.text, window.location.origin)] }, point);
        reportMasked();
        return true;
      }
      // Le serveur refuse les liens d’un visiteur : leurs mots se collent sans eux.
      const support = { lists: true, links: false };
      const styled = spreadsheet ? undefined : readStyledPaste(plain, html, window.location.origin);
      const plan = prepareExternalBoardPaste(plain, spreadsheet, undefined, styled, support);
      if (plan) {
        setExternalPaste({ plan, point, images: images.length ? images : undefined });
        return true;
      }
      if (plain.length > 8192) throw new Error(t('Le texte dépasse les 8 192 caractères disponibles par objet.'));
      if (styled) {
        const piece = styledParagraph(styled.lines[0], support);
        pastePlaced({ kind: 'paragraphs', texts: [piece.text], styles: [piece] }, point);
        return true;
      }
      pastePlaced({ kind: 'block', text: withoutEndBreaks(safe) }, point);
      reportMasked();
    } catch (error) { say(text(error)); }
    return true;
  }

  /** Depuis le menu, la page lit elle-même le presse-papiers ; à défaut, elle reprend ce qui a été copié pendant la visite. */
  const pasted = useRef<(data: DataTransfer | undefined, point: Point, asImage?: boolean) => void>(() => undefined);
  useLayoutEffect(() => {
    pasted.current = (data, point, asImage) => {
      if (data && paste(data, point, asImage)) return;
      if (kept && !asImage) place(kept.objects, kept.formats, point);
      else say(data ? t('Le presse-papiers est vide.') : isTouchScreen() ? t('Autorisez votre navigateur à coller, puis réessayez.') : t('Utilisez Ctrl+V ou ⌘V pour coller depuis le presse-papiers.'));
    };
  });
  async function pasteHere(point: Point, asImage = false) {
    let data: DataTransfer | undefined;
    try { data = await readClipboard(); }
    catch { data = undefined; }
    pasted.current(data, point, asImage);
  }

  function applyExternalPaste(mode: ExternalPasteMode) {
    if (!externalPaste) return;
    try {
      const { made: placed } = layPaste(mode, externalPaste.point);
      const { objects: laid, bounds } = placed;
      const gesture = creationGesture(objects, laid);
      if ('refusal' in gesture) throw new Error(gesture.refusal);
      if (!create(laid, undefined, placed.formats)) throw new Error(t('Le tableau n’est pas prêt à recevoir ce collage. Réessayez après la synchronisation.'));
      setExternalPaste(undefined);
      if (losesStyle(mode, placed)) say(t('Le texte est collé sans sa mise en forme, trop riche pour cette forme.'));
      // Sous la souris, la vue ne bouge que si le collage en dépasse.
      if (landing.isUnderMouse(externalPaste.point)) reveal(bounds);
      else show(bounds);
    } catch (error) { setExternalPaste({ ...externalPaste, error: text(error) }); }
  }

  function arrangeSelection(action: Arrangement) {
    submit(arrange(objects, selection, action).map(({ objectId, patch }) => ({ id: crypto.randomUUID(), kind: 'update', objectId, patch })));
  }

  function growMindMap(nodeId: string, relation: MindMapRelation) {
    const grown = branchGesture(objects, nodeId, relation, edits => !slips(edits));
    if (!grown || !send(grown.gesture)) return false;
    select([grown.id]);
    type(grown.id);
    return true;
  }

  /** Le changement se recalcule si quelqu’un a écrit dans le tableau entre-temps : ses lignes ne sont jamais perdues. Rend faux quand rien ne part. */
  function changeTable(id: string, next: (table: BoardObject, rows: TableRows) => TableContentChange | string, draft?: string) {
    const edits = (current: readonly BoardObject[]) => {
      const table = current.find(object => object.id === id);
      if (table?.type !== 'table' || table.locked) return t('Ce tableau ne peut plus être modifié.');
      let patch;
      try {
        const asked = next(table, parseTableText(table.text));
        if (typeof asked === 'string') return asked;
        const change = settleTable(table, asked);
        patch = { ...change.look, ...(change.rows && { text: serializeTableText(change.rows) }), ...(change.style && { points: writeTableStyle(change.style) }), ...change.box };
      } catch (cause) { return cause instanceof Error ? cause.message : t('Le tableau n’a pas pu être modifié. Réessayez.'); }
      return Object.keys(patch).length ? [{ id: crypto.randomUUID(), kind: 'update' as const, objectId: id, patch }] : [];
    };
    const first = edits(objects);
    const refused = typeof first === 'string' ? first : undefined;
    if (typeof first !== 'string' && (!first.length || editing.submit(first, { rebase: edits, ...(draft && { draft }) }))) return true;
    if (draft) editing.keepDraft(draft);
    if (refused) say(refused);
    else if (!draft && editing.returns) say(t('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.'));
    return false;
  }

  function writeCells(id: string, changes: readonly TableCellEdit[]) {
    if (!changes.length) return Promise.resolve(true);
    return Promise.resolve(changeTable(id, (table, rows) => {
      const next = rows.map(row => [...row]);
      const { all: shown } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
      const steps: NonNullable<TableContentChange['steps']>[number][] = [];
      for (const { before, text: value, base, ...origin } of changes) {
        const cell = base === undefined ? origin : followCell(parseTableText(base), rows, origin);
        const now = cell && rows[cell.row]?.[cell.column], overtaken = now !== undefined && now !== before && now !== value;
        const merged = cell && overtaken && changes.length === 1 && !origin.replaced && base !== undefined && isSameLine(parseTableText(base), rows, origin, cell) ? mergeCellText(readTableStyle(table.points), undefined, cell, before, value, now) : null;
        if (merged !== null) { next[cell!.row][cell!.column] = merged; steps.push({ row: cell!.row, column: cell!.column, steps: [{ text: merged, joined: { before, mine: value } }] }); continue; }
        if (!cell || now === undefined || overtaken || !shown.some(({ row, column }) => row === cell.row && column === cell.column)) return t('Cette cellule vient d’être modifiée par quelqu’un d’autre.');
        next[cell.row][cell.column] = value;
      }
      return { rows: next, ...(steps.length && { steps }) };
    }, changes.length === 1 ? changes[0].text : undefined));
  }

  /** Suite d’un objet depuis ses points de connexion, comme pour un membre. */
  const linkedObjects: CanvasProps['linkedObjects'] = {
    figures: editing.looks,
    beside: (source, side) => {
      if (!creatable(source)) return t('Cette sélection contient un objet que les visiteurs ne peuvent pas copier.');
      if (!creationAllowed(editing.hiddenTools, source)) return workshopToolUnavailable;
      const copy = linkedCopy(source, side, { grid: objects.find(({ id }) => id === source.frameParentId), bounds: editing.canvasBounds });
      return copy ? visitorCopy(copy) : t('Il n’y a pas la place de ce côté du tableau.');
    },
    create: ([object, line]) => {
      if (editing.canvasBounds && !fitsOnCanvas(editing.canvasBounds, object)) {
        say(t('Relâchez la liaison plus loin du bord pour placer cet objet dans le tableau.'));
        return false;
      }
      return create([visitorCopy(object), line]);
    },
  };

  const tableCells: CanvasProps['tableCells'] = { selection: cells, change: setOpenedCells, write: writeCells, edit: (id, next, typed) => { changeTable(id, next, typed); }, duplicate,
    onDraft: dirty => { editing.drafting.current = dirty; } };
  return { submit, create, insert, operation, operations, remove, erase, copy, paste, keep: keepFromMenu, pasteHere, prepareCopy, importImages, arrangeSelection, growMindMap, changeTable,
    duplicate, linkedObjects, stickySize: () => confirmedSize.current, rememberSize, tableCells, setOpenedCells,
    areaRemoval, cancelRemoval: () => setAreaRemoval(undefined),
    externalPaste: externalPaste && { ...externalPaste, plan: offeredPaste(editing.hiddenTools, externalPaste.plan) }, applyExternalPaste,
    pasteAsImage: externalPaste?.images && creationAllowed(editing.hiddenTools, { type: 'image' }) ? () => {
      setExternalPaste(undefined);
      void importImages(externalPaste.images!, externalPaste.point);
    } : undefined, closeExternalPaste: () => setExternalPaste(undefined) };
}
export type VisitorGestures = ReturnType<typeof useVisitorGestures>;
