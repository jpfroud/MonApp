import { ArrowRight, ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { navigateChoiceGrid } from '../board-shell/grid-navigation';
import type { useIconDrag } from '../icon-library/use-icon-drag';
import type { ImagePanelChoice } from '../board-shell/ImagesPanel';
import type { EmojiPreferences } from './emoji-preferences';
import { prepareEmoji } from './emoji-image';
import EmojiSign, { loadEmojiSigns } from './EmojiSign';
import { emojiFamilies, findEmojis, type Emoji } from './emojis';
import { skinToneLabels, skinTones, tonedEmoji } from './skin-tone';
import { plural, t } from '../i18n/text.ts';
import './emoji-browser.css';

const emojiSize = 72;
/** Avant tout choix, ceux qui servent le plus dans un atelier. */
const popular = ['👍', '❤️', '😀', '🎉', '✅', '💡', '🚀', '👏', '🔥', '⭐', '❓', '🙏', '👀', '⚠️'];
const shownResults = 240;

type Handlers = ReturnType<typeof useIconDrag<ImagePanelChoice>>['handlers'];

function EmojiGrid({ emojis, tone, held, handlers, label }: { emojis: readonly Emoji[]; tone: number; held?: string; handlers: Handlers; label: string }) {
  const [stop, setStop] = useState('');
  const first = emojis.some(({ emoji }) => emoji === stop) ? stop : emojis[0]?.emoji;
  const signs = emojis.map(entry => entry.toned ? tonedEmoji(entry.emoji, tone) : entry.emoji);
  const wanted = signs.join(' ');
  useEffect(() => loadEmojiSigns(wanted.split(' ')), [wanted]);
  return <div className="tool-panel__grid tool-panel__grid--emoji" role="group" aria-label={label} onKeyDown={navigateChoiceGrid}>
    {emojis.map((entry, index) => {
      const emoji = signs[index];
      return <button key={entry.emoji} type="button" aria-label={entry.label} title={entry.label} tabIndex={entry.emoji === first ? 0 : -1}
        data-held={emoji === held || undefined} onFocus={() => { setStop(entry.emoji); void prepareEmoji(emoji); }} onPointerEnter={() => void prepareEmoji(emoji)} {...handlers({ kind: 'emoji', emoji, plain: entry.emoji, label: entry.label, w: emojiSize, h: emojiSize })}>
        <EmojiSign emoji={emoji}/></button>;
    })}
  </div>;
}

/** Tous les émojis, ou seulement quelques-uns avec `extract`, suivis d’un lien vers la liste entière. */
export default function EmojiBrowser({ query, extract, preferences, changeTone, held, handlers }: {
  query: string;
  extract?: () => void;
  preferences: EmojiPreferences;
  changeTone: (tone: EmojiPreferences['tone']) => void;
  /** Émoji tenu au doigt. */
  held?: string;
  handlers: Handlers;
}) {
  const families = emojiFamilies();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set([families[0].id]));
  const { recent, tone } = preferences;
  const byEmoji = useMemo(() => new Map(families.flatMap(({ emojis }) => emojis.map(entry => [entry.emoji, entry] as const))), [families]);
  const found = useMemo(() => query.trim() ? findEmojis(query) : undefined, [query]);
  const pick = (emojis: readonly string[]) => emojis.flatMap(emoji => byEmoji.get(emoji) ?? []);

  useEffect(() => { if (!extract) loadEmojiSigns(skinTones.map(choice => tonedEmoji('✋', choice))); }, [extract]);

  if (extract) {
    const shown = found?.slice(0, 12) ?? pick([...new Set([...recent, ...popular])]).slice(0, 12);
    if (!shown.length) return null;
    return <section className="tool-panel__group" aria-label={t('Émojis')}>
      <button type="button" className="images-panel__more" onClick={extract} aria-label={t('Voir tous les émojis')}><h3>{t('Émojis')}</h3><ArrowRight size={16} aria-hidden="true"/></button>
      <EmojiGrid emojis={shown} tone={tone} held={held} handlers={handlers} label={t('Émojis')}/>
    </section>;
  }
  return <>
    <div className="tool-panel__body">
      {found ? found.length ? <>
        <p className="sr-only" role="status">{plural(found.length, 'Un émoji trouvé.', '{count} émojis trouvés.', { count: found.length })}</p>
        <EmojiGrid emojis={found.slice(0, shownResults)} tone={tone} held={held} handlers={handlers} label={t('Résultats')}/>
        {found.length > shownResults && <p className="tool-panel__empty">{t('Précisez la recherche pour voir les autres.')}</p>}
      </> : <p className="tool-panel__empty" role="status">{t('Aucun émoji trouvé.')}</p> : <>
        {recent.length > 0 && <section className="tool-panel__group" aria-label={t('Récents')}><h3>{t('Récents')}</h3>
          <EmojiGrid emojis={pick(recent)} tone={tone} held={held} handlers={handlers} label={t('Récents')}/></section>}
        {families.map(({ id, label, emojis }) => <details key={id} className="tool-panel__section" open={open.has(id)}
          onToggle={event => {
            const shown = event.currentTarget.open;
            setOpen(current => {
              if (current.has(id) === shown) return current;
              const next = new Set(current);
              if (shown) next.add(id); else next.delete(id);
              return next;
            });
          }}>
          <summary>{label}<ChevronDown size={16} aria-hidden="true"/></summary>
          {open.has(id) && <EmojiGrid emojis={emojis} tone={tone} held={held} handlers={handlers} label={label}/>}
        </details>)}
      </>}
    </div>
    <div className="emoji-tones" role="group" aria-label={t('Teinte de peau')}>
      {skinTones.map(choice => <button key={choice} type="button" aria-label={skinToneLabels[choice]} title={skinToneLabels[choice]}
        aria-pressed={choice === tone} onClick={() => changeTone(choice)}><EmojiSign emoji={tonedEmoji('✋', choice)}/></button>)}
    </div>
  </>;
}
