import { LayoutGrid, Rows3, StickyNote, Text } from 'lucide-react';
import { useCallback, useState } from 'react';
import BoardContextMenu from '../BoardContextMenu';
import type { ExternalPasteKind, ExternalPasteMode } from '../external-board-paste';
import { pasteForms, type PastedForm } from '../paste-change';
import './paste-change.css';
import { t } from '../i18n/text.ts';

const label = t('Changer le collage');
const icons: Record<ExternalPasteKind, typeof Text> = { 'link-cards': LayoutGrid, table: LayoutGrid, block: Text, 'row-notes': StickyNote, 'cell-notes': LayoutGrid, paragraphs: Rows3 };

/** Au coin d’un collage qui vient d’être posé : le même texte, sous une autre forme, à la même place. */
export default function PasteChange({ form, choose }: { form: PastedForm; choose: (mode: ExternalPasteMode) => void }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const close = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) anchor?.focus({ preventScroll: true });
    setAnchor(undefined);
  }, [anchor]);
  return <>
    <button type="button" className="paste-change" aria-label={label} data-tooltip={label} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
      onClick={event => setAnchor(anchor ? undefined : event.currentTarget)}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 5H6.5A1.5 1.5 0 0 0 5 6.5v12A1.5 1.5 0 0 0 6.5 20h4M16 5h1.5A1.5 1.5 0 0 1 19 6.5V9"/>
        <rect x="8" y="3" width="8" height="4" rx="1.2"/>
        <path d="M13 14.5a4 4 0 0 1 7.3-1.6M21 17.5a4 4 0 0 1-7.3 1.6M20.6 10.4v2.7h-2.7M13.4 21.6v-2.7h2.7"/>
      </svg>
    </button>
    {anchor && <BoardContextMenu anchor={anchor} align="start" downward label={label} focusChecked close={close}
      actions={pasteForms(form.plan).map(({ kind, label: name, mode }) => {
        const Icon = icons[kind];
        return { label: name, icon: <Icon size={17} aria-hidden="true"/>, disabled: !mode, checked: kind === form.kind, run: () => { if (mode) choose(mode); } };
      })}/>}
  </>;
}
