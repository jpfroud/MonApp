import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle } from 'lucide-react';
import ToolPanel from './board-shell/ToolPanel';
import { navigateChoiceGrid } from './board-shell/grid-navigation';
import { newTexts } from './canvas-object-style';
import { usePlacementDrag, type PlacementBox, type PlacementPointer, type PlaceChoice } from './use-placement-drag';
import './text-palette.css';
import { t } from './i18n/text.ts';

const choices = [
  { variant: 'heading', label: t('Titre'), shortcut: 'Ctrl+Alt+H' },
  { variant: 'paragraph', label: t('Paragraphe'), shortcut: 'Ctrl+Alt+T' },
] as const;
export type TextChoice = typeof choices[number]['variant'];

export default function TextPalette({ controls, place, placeComment, close, suspended }: {
  controls: HTMLElement; place: PlaceChoice<TextChoice>; close: () => void; suspended: boolean;
  /** Un commentaire se pose comme un texte, sur un objet ou à un point libre. */
  placeComment?: (position: PlacementPointer | undefined, commit: boolean) => PlacementBox | undefined;
}) {
  const usual = useRef<HTMLButtonElement>(null);
  const { preview, handlers, cancel } = usePlacementDrag<TextChoice | 'comment'>((choice, position, commit) =>
    choice === 'comment' ? placeComment?.(position, commit) : place(choice, position, commit), { suspended });
  useLayoutEffect(() => {
    if (document.activeElement === document.body || controls.contains(document.activeElement) || document.activeElement instanceof HTMLCanvasElement) {
      // Entrée pose le même texte qu’un clic sur le tableau.
      usual.current?.focus({ preventScroll: true });
    }
  }, [controls]);

  if (suspended) return null;
  return <>
    {createPortal(<ToolPanel title={t('Texte')} label={t('Ajouter du texte')} className="text-palette" closeLabel={t('Quitter l’outil Texte')} close={close}
      hint={t('Ajoutez un titre pour structurer, un paragraphe pour en dire plus.')}
      onKeyDown={event => {
        if (!event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing
          || event.getModifierState('AltGraph') || (event.code !== 'KeyH' && event.code !== 'KeyT')) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        cancel();
        place(event.code === 'KeyH' ? 'heading' : 'paragraph', undefined, true);
      }}>
      <div className="tool-panel__body tool-panel__tiles" onKeyDown={navigateChoiceGrid}>
        {choices.map(({ variant, label, shortcut }) =>
          <button type="button" key={variant} ref={variant === 'paragraph' ? usual : undefined} className="tool-tile" aria-label={label}
            title={`${label} (${shortcut})`} data-variant={variant} {...handlers(variant)}>
            <span className="tool-tile__art" aria-hidden="true">{variant === 'heading' ? 'Aa' : <><i/><i/><i/></>}</span>
            <span>{label}</span>
          </button>)}
        {placeComment && <button type="button" className="tool-tile" title={t('Commentaire')} data-variant="comment" {...handlers('comment')}>
          <span className="tool-tile__art" aria-hidden="true"><MessageCircle size={32} strokeWidth={1.7}/></span>
          <span>{t('Commentaire')}</span>
        </button>}
      </div>
    </ToolPanel>, controls)}
    {preview?.target && <div className="comment-drop-target" aria-hidden="true" style={{
      left: preview.target.x, top: preview.target.y, width: preview.target.width, height: preview.target.height,
    }}/>}
    {preview?.choice === 'comment' && <div className="placement-preview comment-pin-preview" aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
    }}><MessageCircle size={18}/></div>}
    {preview && preview.choice !== 'comment' && <div className="placement-preview text-palette-preview" data-variant={preview.choice} aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
      fontSize: preview.height * .7,
    }}>{newTexts[preview.choice].text}</div>}
  </>;
}
