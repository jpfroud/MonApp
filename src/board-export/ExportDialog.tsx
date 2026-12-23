import { Crop } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { laidOverText, linkedCopiesText, outsidePagesText } from '../export-coverage';
import type { PageArea } from '../pdf-page-tiles';
import { Dialog } from '../ui';
import { exportCommand, filledFormat, formatHint, formatLabel, imageSizes, keepExportChoice, lostSelection, offeredContents, offeredFormats, openingChoice, possibleChoice,
  rasterSize, readExportChoice, sizedFormat, type ExportChoice, type ExportContent, type ExportOffer, type ImageFill, type ImageSize } from './export-choice';
import './export-dialog.css';

/** Ce qu’un fichier laisserait de côté. */
export type ExportGaps = { zones: number; editable: number; laidOver: number; linked: number; covered: boolean };

const sizeNames: Record<ImageSize, string> = { normal: 'Normale', high: 'Haute' };
const count = new Intl.NumberFormat('fr');

/** Fenêtre unique d’export : un format, ce qu’il contient, puis le téléchargement. Rien ne part avant la dernière commande. */
export default function ExportDialog({ refusal, offer, framesOnly, gaps, busy, area, boardColor, measure, opening, restoreFocus, pickArea, run, close }: {
  /** Raison pour laquelle aucun export n’est possible, à la place des choix. */
  refusal?: string;
  offer: ExportOffer;
  /** La sélection ne contient que des zones : le PDF leur donne une page chacune. */
  framesOnly: boolean;
  gaps: ExportGaps;
  busy: boolean;
  /** Partie déjà cadrée. */
  area?: PageArea;
  boardColor: { label: string; surface: string };
  measure: (content: ExportContent) => PageArea | undefined;
  /** Choix de départ, quand la fenêtre s’ouvre depuis une sélection ou revient du cadrage. */
  opening?: Partial<ExportChoice>;
  restoreFocus?: HTMLElement | null;
  pickArea: (choice: ExportChoice) => void;
  run: (choice: ExportChoice) => void;
  close: () => void;
}) {
  const [wanted, setWanted] = useState<ExportChoice>(() => openingChoice(readExportChoice(), opening, offer));
  const first = useRef<HTMLInputElement>(null);
  const choice = possibleChoice(wanted, offer);
  const { format, content, size, fill } = choice;
  const change = (next: Partial<ExportChoice>) => setWanted(current => ({ ...current, ...next }));
  const contents = offeredContents(format, offer);
  const lost = lostSelection(wanted, offer);
  const long = format === 'pdf' || format === 'pptx' || format === 'pptx-editable' || format === 'png' && size === 'high';
  const held = lost || long && busy;
  const separateFrames = format === 'pdf' && content === 'selection' && framesOnly;
  const box = sizedFormat(format) && !(content === 'part' && !area) ? measure(content) : undefined;
  const toFrame = content === 'part' && !area;

  const contentNames: Record<ExportContent, string> = {
    board: 'Tout le tableau',
    selection: `La sélection (${count.format(offer.selection)} ${offer.selection > 1 ? 'objets' : 'objet'})`,
    part: area ? 'La partie cadrée' : 'Une partie à cadrer',
    zones: `Une page par zone, dans l’ordre du plan (${count.format(offer.zones)})`,
  };
  const left = format === 'pptx-editable' ? gaps.editable : content === 'zones' ? gaps.zones : 0;
  const notes = [
    left > 0 && `Par zone : ${outsidePagesText(left)}`,
    separateFrames && gaps.laidOver > 0 && laidOverText(gaps.laidOver),
    format === 'svg' && content === 'part' && 'Un objet coupé par le cadre garde tout son contenu dans le fichier SVG.',
    lost && 'La sélection n’existe plus. Choisissez ce qu’il faut exporter.',
    gaps.linked > 0 && content !== 'selection' && linkedCopiesText(gaps.linked),
    gaps.covered && (content === 'board' || content === 'zones') && 'Les étapes masquées du plan sont exportées avec leur contenu.',
    long && busy && 'Un export est déjà en cours.',
  ].filter(Boolean);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (held) return;
    keepExportChoice(choice);
    if (toFrame) pickArea(choice);
    else run(choice);
  }

  if (refusal) return <Dialog title="Exporter" icon="download" onClose={close} restoreFocus={restoreFocus}><p role="status">{refusal}</p></Dialog>;
  return <Dialog title="Exporter" icon="download" onClose={close} restoreFocus={restoreFocus} initialFocus={first}>
    <form className="export-form" onSubmit={submit}>
      <fieldset className="export-formats">
        <legend>Format</legend>
        {offeredFormats(offer).map(name => <label key={name}><input ref={name === format ? first : undefined} type="radio" name="export-format" value={name}
          checked={name === format} onChange={() => change({ format: name })}/><span>{formatLabel(name)}</span></label>)}
        <p className="field-hint" aria-live="polite">{formatHint(format)}</p>
      </fieldset>
      {contents.length > 1 && <fieldset className="export-choices">
        <legend>Contenu</legend>
        {contents.map(name => <label key={name}><input type="radio" name="export-content" value={name} checked={!lost && name === content}
          onChange={() => change({ content: name })}/><span>{contentNames[name]}</span></label>)}
        {content === 'part' && area && <button type="button" className="button button-secondary" onClick={() => pickArea(choice)}><Crop size={15} aria-hidden="true"/> Recadrer</button>}
      </fieldset>}
      {sizedFormat(format) && <fieldset className="export-choices">
        <legend>Taille</legend>
        {(Object.keys(imageSizes) as ImageSize[]).map(name => {
          const pixels = box && rasterSize(box, imageSizes[name].side, imageSizes[name].scale);
          return <label key={name}><input type="radio" name="export-size" value={name} checked={name === size} onChange={() => change({ size: name })}/>
            <span>{sizeNames[name]}{pixels && <small>{count.format(pixels.width)} × {count.format(pixels.height)} pixels</small>}</span></label>;
        })}
      </fieldset>}
      {filledFormat(format) && <fieldset className="export-choices export-fills">
        <legend>Fond</legend>
        {(['white', 'board', ...(format === 'png' ? ['transparent'] as const : [])] as ImageFill[]).map(name => <label key={name}>
          <input type="radio" name="export-fill" value={name} checked={name === fill} onChange={() => change({ fill: name })}/>
          <i aria-hidden="true" data-fill={name} style={name === 'board' ? { background: boardColor.surface } : undefined}/>
          <span>{name === 'white' ? 'Blanc' : name === 'board' ? `Celui du tableau (${boardColor.label})` : 'Transparent'}</span></label>)}
      </fieldset>}
      {notes.length > 0 && <div className="export-notes" role="status">{notes.map(note => <p key={String(note)}>{note}</p>)}</div>}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={close}>Annuler</button>
        <button className="button button-primary" disabled={held}>{toFrame ? 'Cadrer la partie' : exportCommand(format, content, framesOnly)}</button>
      </div>
    </form>
  </Dialog>;
}
