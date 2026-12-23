import { Smile } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { newTexts } from '../canvas-object-style';
import type { BoardObject, LastPaletteChoices } from '../model';
import { emojiDrawing, emojiSource } from '../emoji/emoji-drawings';
import { emojiId } from '../emoji/emoji-id';
import { prepareEmoji } from '../emoji/emoji-image';
import { sharpSource } from '../icon-library/placed-icons';
import type { PlaceChoice, PlacementBox, PlacementPointer } from '../use-placement-drag';
import { defaultPictogramColor, type PictogramChoice } from './IconsPanel';
import type { ImagePanelChoice } from './ImagesPanel';
import ShapeIcon from './ShapeIcon';
import { isConnectorChoice, type ShapePanelChoice } from './ShapesPanel';
import type { TablesPanelChoice } from './TablesPanel';

/** Dernier objet choisi avec chaque outil, le temps de la visite. */
export type LastChoices = LastPaletteChoices & {
  shapes?: ShapePanelChoice; icons?: PictogramChoice; images?: ImagePanelChoice; tables?: TablesPanelChoice;
};
type Choices = Required<LastChoices> & { 'mind-map': BoardObject };

type Silhouette = { className?: string; style?: CSSProperties; children?: ReactNode };
/** Ce que pose un outil glissé depuis la barre, et son aperçu pendant le geste. */
export type ToolDrag = {
  place: (position: PlacementPointer, commit: boolean) => PlacementBox | undefined;
  silhouette: (box: PlacementBox) => Silhouette;
};

/** L’aperçu d’un émoji, dont le dessin se prépare pendant le geste. */
export function emojiPreview(emoji: string, height: number) {
  void prepareEmoji(emoji);
  const drawing = emojiDrawing(emojiId(emoji));
  return drawing ? <img alt="" className="emoji-sign" data-emoji={emoji} src={emojiSource(drawing)}/> : <span style={{ fontSize: height * .8 }}>{emoji}</span>;
}

const silhouettes: { [Tool in keyof Choices]: (choice: Choices[Tool], box: PlacementBox) => Silhouette } = {
  sticky: ({ color, shape }) => ({ className: 'sticky-palette-preview',
    style: { backgroundColor: color, borderRadius: shape === 'ellipse' ? '50%' : 7 } }),
  text: (variant, { height }) => ({ className: 'text-palette-preview',
    style: { fontSize: height * .7 }, children: newTexts[variant].text }),
  shapes: choice => isConnectorChoice(choice) ? { className: 'placement-preview--connector' }
    : { className: 'placement-preview--shape', children: <ShapeIcon shape={choice.shape} w={choice.w} h={choice.h}/> },
  icons: ({ url }) => ({ className: 'placement-preview--icon', children: <img alt="" src={sharpSource(url)}/> }),
  images: (choice, { height }) => choice.kind === 'image' ? { className: 'placement-preview--image', children: <img alt="" src={choice.url}/> }
    : { className: 'placement-preview--emoji', children: emojiPreview(choice.emoji, height) },
  tables: () => ({ className: 'placement-preview--area' }),
  'mind-map': () => ({ className: 'placement-preview--area' }),
};

export function toolDrag<Tool extends keyof Choices>(tool: Tool, choice: Choices[Tool], place: PlaceChoice<Choices[Tool]>): ToolDrag {
  return { place: (position, commit) => place(choice, position, commit), silhouette: box => silhouettes[tool](choice, box) };
}

const smile = () => import('../icon-library/smile').then(({ drawSmile }) => drawSmile(defaultPictogramColor));
let askedAhead: Promise<unknown> | undefined;

/** Sans icône déjà choisie, un sourire, comme sur le bouton de l’outil. Son dessin se demande dès le début du geste, pour être prêt au moment de lâcher. */
export function firstIconDrag(place: PlaceChoice<PictogramChoice>, failed: () => void): ToolDrag {
  return {
    place: (position, commit) => {
      if (!commit) {
        askedAhead ??= smile().catch(() => {});
        return place({ label: '', url: '' }, position, false);
      }
      void smile().then(icon => { place(icon, position, true); }).catch(failed);
    },
    silhouette: () => ({ className: 'placement-preview--shape', children: <Smile/> }),
  };
}
