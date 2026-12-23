import { heavyPicture } from '../images/heavy-picture.ts';
import { Camera, ImageUp } from 'lucide-react';
import { useMemo, useState, type DragEvent } from 'react';
import { pictogramColor } from '../../server/icons/color.mjs';
import type { BoardObject } from '../model';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';
import { emojiGroups } from './emojis';
import { navigateChoiceGrid } from './grid-navigation';
import PanelSearch, { matchesSearch } from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import ToolPanel from './ToolPanel';

export type ImagePanelChoice = { kind: 'emoji'; emoji: string; label: string; w: number; h: number }
  | { kind: 'image'; url: string; label: string; w: number; h: number };

const emojiSize = 72;
const reusedLimit = 24;

/** Images déjà posées sur le tableau, sans doublon ni pictogramme, pour les replacer sans les réimporter. */
function reusableImages(objects: readonly BoardObject[]): ImagePanelChoice[] {
  const images = new Map<string, ImagePanelChoice>();
  for (let index = objects.length - 1; index >= 0 && images.size < reusedLimit; index--) {
    const { type, url, w, h, imageAlt } = objects[index];
    if (type !== 'image' || !url || images.has(url) || w <= emojiSize && h <= emojiSize || pictogramColor(url) || heavyPicture(url)) continue;
    const scale = Math.min(1, 280 / Math.max(w, h));
    images.set(url, { kind: 'image', url, label: imageAlt || `Image ${images.size + 1}`, w: w * scale, h: h * scale });
  }
  return [...images.values()];
}

export default function ImagesPanel({ objects, choose, take, drop, place, surface, close }: {
  objects: readonly BoardObject[];
  choose: () => void;
  /** Ouvre l’appareil photo ; proposé seulement au doigt. */
  take: () => void;
  drop: (files: readonly File[]) => void;
  place: PlaceChoice<ImagePanelChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const [tab, setTab] = useState<'images' | 'emojis'>('images');
  const [query, setQuery] = useState('');
  const [hovered, setHovered] = useState(false);
  const { preview, handlers } = usePlacementDrag(place);
  const images = useMemo(() => reusableImages(objects), [objects]);
  const emojis = emojiGroups.map(group => ({ ...group,
    emojis: group.emojis.filter(([, label]) => matchesSearch(`${label} ${group.label}`, query)) })).filter(group => group.emojis.length);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return <ToolPanel id="images-panel" title="Images" className="images-panel" close={close} hint="Illustrez votre tableau.">
    <div className="tool-panel__tabs" role="group" aria-label="Type d’image">
      {([['images', 'Images'], ['emojis', 'Emojis']] as const).map(([id, label]) =>
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><span>{label}</span></button>)}
    </div>
    {tab === 'emojis' && <PanelSearch label="Rechercher un emoji" placeholder="Rechercher un emoji" value={query} change={setQuery}/>}
    <div className="tool-panel__body">
      {tab === 'images' ? <>
        <button type="button" className="images-panel__drop" data-hovered={hovered || undefined} onClick={choose}
          onDragOver={event => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setHovered(true);
          }}
          onDragLeave={() => setHovered(false)}
          onDrop={event => {
            if (!carriesFiles(event)) return;
            event.preventDefault();
            setHovered(false);
            drop([...event.dataTransfer.files]);
          }}>
          <ImageUp size={26} aria-hidden="true"/><strong>Importer une image</strong>
          <small><span className="images-panel__mouse">six au plus à la fois ; vous pouvez aussi les glisser ou les coller sur le tableau</span>
            <span className="images-panel__touch">six photos au plus à la fois</span></small>
        </button>
        <button type="button" className="images-panel__camera" onClick={take}><Camera size={20} aria-hidden="true"/>Prendre une photo</button>
        {images.length > 0 && <section className="tool-panel__group" aria-label="Déjà sur ce tableau"><h3>Déjà sur ce tableau</h3>
          <div className="images-panel__grid" onKeyDown={navigateChoiceGrid}>
            {images.map(image => image.kind === 'image' && <button key={image.url} type="button" aria-label={image.label} title={image.label} {...handlers(image)}>
              <img alt="" src={image.url} draggable={false}/>
            </button>)}
          </div>
        </section>}
      </> : emojis.length ? emojis.map(group => <section key={group.label} className="tool-panel__group" aria-label={group.label}>
        <h3>{group.label}</h3>
        <div className="tool-panel__grid tool-panel__grid--emoji" onKeyDown={navigateChoiceGrid}>
          {group.emojis.map(([emoji, label]) => <button key={emoji} type="button" aria-label={label} title={label}
            {...handlers({ kind: 'emoji', emoji, label, w: emojiSize, h: emojiSize })}><span aria-hidden="true">{emoji}</span></button>)}
        </div>
      </section>) : <p className="tool-panel__empty" role="status">Aucun emoji trouvé.</p>}
    </div>
    <PlacementPreview surface={surface} box={preview} className={`placement-preview--${preview?.choice.kind ?? 'image'}`}>
      {preview?.choice.kind === 'image' ? <img alt="" src={preview.choice.url}/>
        : preview?.choice.kind === 'emoji' && <span style={{ fontSize: preview.height * 0.8 }}>{preview.choice.emoji}</span>}
    </PlacementPreview>
  </ToolPanel>;
}
