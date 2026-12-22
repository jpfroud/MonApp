import { useState } from 'react';
import { Tag } from 'lucide-react';
import type { BoardTag } from '../board-tags';
import { stickyTagKey } from '../sticky-tags';
import { BarPanel, useWhenReady } from './ObjectBar';
import TagPicker, { type TagChange, type TaggedNote, type TagPickerProps } from './TagPicker';

const carries = (note: TaggedNote, key: string) => Boolean(note.tags?.some(label => stickyTagKey(label) === key));

/**
 * Étiquettes d’un ou de plusieurs post-it. Les demandes partent d’ici et non du panneau : le fermer ne perd pas
 * celles qui attendent leur tour.
 */
export default function TagControl({ pending, open, change, changeEverywhere, ...panel }: Omit<TagPickerProps, 'dropped' | 'apply' | 'save'> & {
  /** Faux si la demande n’a pas pu partir ; `refused` si le tableau la refuse ensuite. */
  change: (tag: BoardTag, remove: boolean, refused?: () => void) => boolean;
  /** Modifie une étiquette sur tout le tableau. Faux si la demande n’a pas pu partir. */
  changeEverywhere: (change: TagChange) => boolean;
}) {
  const { notes, limit } = panel;
  const several = notes.length > 1;
  const [dropped, setDropped] = useState<readonly string[]>([]);
  // Celles d’un seul post-it s’enchaînent sans attendre de réponse, une fois sa création confirmée ; celles d’une
  // sélection partent une à une, chacune sur les étiquettes du moment.
  const apply = useWhenReady((tag: BoardTag, remove: boolean, refused?: () => void) => {
    const key = stickyTagKey(tag.label);
    const changed = notes.filter(note => carries(note, key) === remove);
    if (!changed.length) return;
    if (!remove && changed.some(note => (note.tags?.length ?? 0) >= limit) || !change(tag, remove, refused)) refused?.();
  }, { busy: several ? pending : pending || undefined, dropped: ({ label }, _remove, refused) => { setDropped(labels => [...labels, label]); refused?.(); } });
  const save = useWhenReady((change: TagChange) => { if (!changeEverywhere(change)) change.refused(); },
    { busy: pending, dropped: change => change.refused() });

  return <BarPanel id="tags" label={several ? 'Étiquettes de la sélection' : 'Étiquettes du post-it'} icon={<Tag size={17} aria-hidden="true"/>}
    endsText={!several} className={!several && notes[0]?.tags?.length ? 'object-bar__button--set' : ''} panelClass="tag-panel">
    <TagPicker {...panel} pending={pending} dropped={dropped} open={() => { setDropped([]); open(); }}
      apply={(...request) => { setDropped([]); apply(...request); }} save={save}/>
  </BarPanel>;
}
