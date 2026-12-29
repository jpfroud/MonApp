import { heavyPicture } from '../images/heavy-picture.ts';
import { ArrowRight, Camera, ImageUp } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { pictogramColor } from '../../server/icons/color.mjs';
import type EmojiBrowserType from '../emoji/EmojiBrowser';
import { readEmojiPreferences, saveEmojiPreferences, withRecentEmoji, type EmojiPreferences } from '../emoji/emoji-preferences';
import { emojiCropOf, emojiIdOf } from '../../server/emojis/image.mjs';
import type { BoardObject } from '../model';
import { useIconDrag } from '../icon-library/use-icon-drag';
import type { PlaceChoice } from '../use-placement-drag';
import { navigateChoiceGrid } from './grid-navigation';
import PanelSearch, { matchesSearch } from './PanelSearch';
import PlacementPreview from './PlacementPreview';
import { emojiPreview } from './quick-place';
import ToolPanel from './ToolPanel';
import { loadWords } from '../i18n/language.ts';
import { t } from '../i18n/text.ts';

/** `plain` : l’émoji sans sa teinte, tel que les récents le gardent. */
export type ImagePanelChoice = { kind: 'emoji'; emoji: string; plain?: string; label: string; w: number; h: number }
  | { kind: 'image'; url: string; label: string; w: number; h: number };

const emojiSize = 72;
const reusedLimit = 24;
const tabs = [['all', t('Tout')], ['emojis', t('Émojis')], ['images', t('Images')]] as const;

/** Images déjà posées sur le tableau, sans doublon ni pictogramme, pour les replacer sans les réimporter. */
function reusableImages(objects: readonly BoardObject[]): ImagePanelChoice[] {
  const images = new Map<string, ImagePanelChoice>();
  for (let index = objects.length - 1; index >= 0 && images.size < reusedLimit; index--) {
    const { type, url, w, h, imageAlt } = objects[index];
    if (type !== 'image' || !url || images.has(url) || w <= emojiSize && h <= emojiSize || pictogramColor(url) || emojiIdOf(url) || emojiCropOf(url) || heavyPicture(url)) continue;
    const scale = Math.min(1, 280 / Math.max(w, h));
    images.set(url, { kind: 'image', url, label: imageAlt || t('Image {number}', { number: images.size + 1 }), w: w * scale, h: h * scale });
  }
  return [...images.values()];
}

export default function ImagesPanel({ objects, accountId, choose, take, drop, place, surface, close }: {
  objects: readonly BoardObject[];
  /** Compte dont les émojis récents et la teinte sont gardés ; un visiteur n’en a pas. */
  accountId?: string;
  choose: () => void;
  /** Ouvre l’appareil photo ; proposé seulement au doigt. */
  take: () => void;
  drop: (files: readonly File[]) => void;
  place: PlaceChoice<ImagePanelChoice>;
  surface: HTMLElement | null;
  close: () => void;
}) {
  const [tab, setTab] = useState<typeof tabs[number][0]>('all');
  const [query, setQuery] = useState('');
  const [hovered, setHovered] = useState(false);
  const [preferences, setPreferences] = useState(() => readEmojiPreferences(accountId));
  /** Les émojis se chargent à l’ouverture : `undefined` pendant ce temps, `null` en cas d’échec. */
  const [EmojiBrowser, setEmojiBrowser] = useState<typeof EmojiBrowserType | null>();
  useEffect(() => {
    let active = true;
    void loadWords('emojis').then(() => import('../emoji/EmojiBrowser')).then(module => { if (active) setEmojiBrowser(() => module.default); },
      () => { if (active) setEmojiBrowser(null); });
    return () => { active = false; };
  }, []);
  const keep = (next: EmojiPreferences) => { setPreferences(next); saveEmojiPreferences(accountId, next); };
  const list = useRef<HTMLDivElement>(null);
  const { preview, held, handlers } = useIconDrag<ImagePanelChoice>(list, (choice, position, commit) => {
    if (commit && choice.kind === 'emoji') keep({ ...preferences, recent: withRecentEmoji(preferences.recent, choice.plain ?? choice.emoji) });
    return place(choice, position, commit);
  });
  const reused = useMemo(() => reusableImages(objects), [objects]);
  const images = reused.filter(({ label }) => matchesSearch(label, query));
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const searching = Boolean(query.trim());

  const importing = !searching && <>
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
      <ImageUp size={26} aria-hidden="true"/><strong>{t('Importer une image')}</strong>
      <small><span className="images-panel__mouse">{t('six au plus à la fois ; vous pouvez aussi les glisser ou les coller sur le tableau')}</span>
        <span className="images-panel__touch">{t('six photos au plus à la fois')}</span></small>
    </button>
    <button type="button" className="images-panel__camera" onClick={take}><Camera size={20} aria-hidden="true"/>{t('Prendre une photo')}</button>
  </>;
  const grid = (shown: readonly ImagePanelChoice[]) => <div className="images-panel__grid" onKeyDown={navigateChoiceGrid}>
    {shown.map(image => image.kind === 'image' && <button key={image.url} type="button" aria-label={image.label} title={image.label} data-held={held?.kind === 'image' && held.url === image.url || undefined} {...handlers(image)}>
      <img alt="" src={image.url} draggable={false}/>
    </button>)}
  </div>;
  const emojis = (extract?: () => void) => EmojiBrowser
    ? <EmojiBrowser query={query} extract={extract} preferences={preferences} changeTone={tone => keep({ ...preferences, tone })} held={held?.kind === 'emoji' ? held.emoji : undefined} handlers={handlers}/>
    : <p className="tool-panel__empty" role="status">{EmojiBrowser === null ? t('Émojis indisponibles. Rouvrez les images ou rechargez la page.') : t('Chargement…')}</p>;

  return <ToolPanel id="images-panel" title={t('Images')} className="images-panel" ref={list} close={close}>
    <PanelSearch label={t('Rechercher une image ou un émoji')} placeholder={tab === 'emojis' ? t('Cœur, fusée, bravo…') : tab === 'images' ? t('Nom d’une image') : t('Images et émojis')}
      value={query} change={setQuery}/>
    <div className="tool-panel__tabs" role="group" aria-label={t('Type d’image')}>
      {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}><span>{label}</span></button>)}
    </div>
    {tab === 'emojis' ? emojis() : <div className="tool-panel__body">
      {importing}
      {tab === 'all' && emojis(() => setTab('emojis'))}
      {images.length > 0 && <section className="tool-panel__group" aria-label={t('Déjà sur ce tableau')}>
        {tab === 'all' ? <button type="button" className="images-panel__more" onClick={() => setTab('images')} aria-label={t('Voir toutes les images')}>
          <h3>{t('Déjà sur ce tableau')}</h3><ArrowRight size={16} aria-hidden="true"/></button> : <h3>{t('Déjà sur ce tableau')}</h3>}
        {grid(tab === 'all' ? images.slice(0, 6) : images)}
      </section>}
      {tab === 'images' && searching && !images.length && <p className="tool-panel__empty" role="status">{t('Aucune image trouvée sur ce tableau.')}</p>}
    </div>}
    <PlacementPreview surface={surface} box={preview} className={`placement-preview--${preview?.choice.kind ?? 'image'}`}>
      {preview?.choice.kind === 'image' ? <img alt="" src={preview.choice.url}/>
        : preview?.choice.kind === 'emoji' && emojiPreview(preview.choice.emoji, preview.height)}
    </PlacementPreview>
  </ToolPanel>;
}
