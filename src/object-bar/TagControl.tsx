import { useState } from 'react';
import { Tag } from 'lucide-react';
import type { BoardTag } from '../board-tags';
import { stickyTagKey } from '../sticky-tags';
import { BarPanel, useWhenReady } from './ObjectBar';
import TagPicker, { type TagChange, type TaggedNote, type TagPickerProps } from './TagPicker';
import { t } from '../i18n/text.ts';

const carries = (note: TaggedNote, key: string) => Boolean(note.tags?.some(label => stickyTagKey(label) === key));

/**
 * Étiquettes d’un ou de plusieurs post-it. Les demandes partent d’ici et non du panneau : le fermer ne perd pas
 * celles qui attendent leur tour.
 */
export default function TagControl({ pending, open, change, changeEverywhere, ...panel }: Omit<TagPickerProps, 'dropped' | 'sent' | 'apply' | 'save'> & {
  /** Faux si la demande n’a pas pu partir ; `refused` si le tableau la refuse ensuite. */
  change: (tag: BoardTag, remove: boolean, refused?: () => void) => boolean;
  /** Modifie une étiquette sur tout le tableau. Faux si la demande n’a pas pu partir. */
  changeEverywhere: (change: TagChange) => boolean;
}) {
  const { notes, limit } = panel;
  const several = notes.length > 1;
  const [dropped, setDropped] = useState<readonly string[]>([]);
  const [sent, setSent] = useState(false);
  const clear = () => { setDropped([]); setSent(false); };
  const lose = ({ label }: BoardTag, refused?: () => void) => {
    setDropped(labels => labels.includes(label) ? labels : [...labels, label]);
    refused?.();
  };
  // Celles d’un seul post-it s’enchaînent sans attendre de réponse, une fois confirmés sa création et les changements
  // groupés ; celles d’une sélection partent une à une, chacune sur les étiquettes du moment.
  const apply = useWhenReady((tag: BoardTag, remove: boolean, refused?: () => void) => {
    const key = stickyTagKey(tag.label);
    const changed = notes.filter(note => carries(note, key) === remove);
    if (!changed.length) return;
    if (!remove && changed.some(note => (note.tags?.length ?? 0) >= limit)) refused?.();
    else if (!change(tag, remove, refused)) lose(tag, refused);
  }, { busy: several ? pending : pending || undefined, dropped: (tag, _remove, refused) => lose(tag, refused) });
  const save = useWhenReady((change: TagChange) => { if (!changeEverywhere(change)) change.refused(); },
    { busy: pending, dropped: change => change.refused() });

  return <BarPanel id="tags" label={several ? t('Étiquettes de la sélection') : t('Étiquettes du post-it')} icon={<Tag size={17} aria-hidden="true"/>}
    endsText={!several} className={!several && notes[0]?.tags?.length ? 'object-bar__button--set' : ''} panelClass="tag-panel">
    <TagPicker {...panel} pending={pending} dropped={dropped} sent={sent} open={() => { clear(); open(); }}
      apply={(...request) => { clear(); apply(...request); }}
      save={change => { clear(); const withdraw = save(change); return () => { if (!withdraw()) setSent(true); }; }}/>
  </BarPanel>;
}
