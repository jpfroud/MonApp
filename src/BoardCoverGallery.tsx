import { useEffect, useState, type CSSProperties } from 'react';
import { boardCoverPresets, boardCoverThumbnailHeight, boardCoverThumbnailWidth, makeBoardCoverPreset, makeBoardCoverThumbnail } from './board-cover-presets';
import './board-cover-gallery.css';
import { t } from './i18n/text.ts';

interface Props {
  selected?: string;
  disabled: boolean;
  onChoose: (id: string, image: () => Promise<Blob>) => void;
}

export default function BoardCoverGallery({ selected, disabled, onChoose }: Props) {
  const [previews, setPreviews] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    let closed = false;
    let position = 0;
    let frame = 0;
    const images = new Map<string, string>();

    async function render(id: string) {
      try {
        const blob = await makeBoardCoverThumbnail(id);
        if (closed) return;
        images.set(id, URL.createObjectURL(blob));
        setPreviews(new Map(images));
      } catch {
        // The color swatch stays visible when its local illustration cannot be drawn.
      } finally {
        schedule();
      }
    }

    function schedule() {
      if (closed || position === boardCoverPresets.length) return;
      frame = window.requestAnimationFrame(() => { void render(boardCoverPresets[position++].id); });
    }

    schedule();
    return () => {
      closed = true;
      window.cancelAnimationFrame(frame);
      for (const url of images.values()) URL.revokeObjectURL(url);
    };
  }, []);

  return <div className="board-cover-gallery" role="group" aria-label={t('Choisir une illustration')}>
    {boardCoverPresets.map(({ id, label, colors }) => {
      const image = previews.get(id);
      return <button key={id} type="button" className="board-cover-preset" aria-pressed={selected === id} disabled={disabled}
        onClick={() => onChoose(id, () => makeBoardCoverPreset(id))}>
        <span className="board-cover-preset-art" style={{ '--cover-colors': `linear-gradient(135deg, ${colors[0]} 0 46%, ${colors[1]} 46% 73%, ${colors[2]} 73%)` } as CSSProperties}>
          {image && <img src={image} alt="" width={boardCoverThumbnailWidth} height={boardCoverThumbnailHeight} decoding="async"/>}
        </span>
        <span>{label}</span>
      </button>;
    })}
  </div>;
}
