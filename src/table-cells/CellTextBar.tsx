import { Bold, Code, Italic, Link } from 'lucide-react';
import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import { secretLink } from '../links/link-card';
import { completeWebAddress } from '../links/web-address';
import type { BoardObject } from '../model';
import type { TableCellSelection } from './table-cells-model';
import { commonLook, looksOf } from './table-text-format';
import './cell-text-bar.css';
import { t } from '../i18n/text.ts';

export type CellMark = 'bold' | 'italic' | 'code';

/** Petite barre au-dessus de la cellule en cours de saisie. Un clic laisse le curseur dans la cellule. */
export default function CellTextBar({ ref, table, selection, left, top, below, stuck, mark, link, back }: {
  ref: RefObject<HTMLDivElement | null>;
  table: BoardObject;
  selection: TableCellSelection;
  left: number;
  top: number;
  /** Sous la cellule : au-dessus de l’en-tête se tient déjà la barre du tableau. */
  below: boolean;
  /** Cellule d’un rang figé : la barre suit le bord de la vue avec elle. */
  stuck: { 'data-rows'?: string; 'data-columns'?: string };
  mark: (mark: CellMark) => void;
  /** Écrit l’adresse dans la cellule, là où était le curseur. */
  link: (href: string) => void;
  /** Rend le clavier à la cellule. */
  back: () => void;
}) {
  const [address, setAddress] = useState<string | null>(null);
  const [wrong, setWrong] = useState('');
  const linking = address !== null;
  // Une cellule au bord droit de l’écran : la barre recule pour rester entière.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.setProperty('--back', '0px');
    const { right } = element.getBoundingClientRect();
    element.style.setProperty('--back', `${Math.min(0, window.innerWidth - 8 - right)}px`);
  }, [ref, left, linking]);
  const looks = looksOf(table, selection);
  const marks = [
    { id: 'bold', label: t('Gras'), icon: <Bold aria-hidden="true"/>, on: commonLook(looks, 'bold') === true },
    { id: 'italic', label: t('Italique'), icon: <Italic aria-hidden="true"/>, on: commonLook(looks, 'italic') === true },
    { id: 'code', label: t('Code'), icon: <Code aria-hidden="true"/>, on: commonLook(looks, 'family') === 'mono' },
  ] as const;
  function insert() {
    const href = completeWebAddress(address ?? '');
    if (!href) { setWrong(t('Adresse web incomplète.')); return; }
    // L’adresse se lirait dans la cellule, avec l’accès qu’elle donne.
    if (secretLink(href)) { setWrong(t('Ce lien donne un accès : il ne s’écrit pas dans un tableau.')); return; }
    setAddress(null);
    link(href);
  }
  return <div ref={ref} className="cell-text-bar" role="toolbar" aria-label={t('Mise en forme de la cellule')} data-below={below || undefined} data-stuck-rows={stuck['data-rows'] === 'stuck' || undefined} data-stuck-columns={stuck['data-columns'] === 'stuck' || undefined} style={{ left, top } as CSSProperties}
    onPointerDown={event => { event.stopPropagation(); if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); }}
    onDoubleClick={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setAddress(null);
      back();
    }}>
    {address === null ? <>
      {marks.map(({ id, label, icon, on }) => <button type="button" key={id} aria-label={label} title={label} aria-pressed={on} onClick={() => mark(id)}>{icon}</button>)}
      <button type="button" aria-label={t('Ajouter un lien')} title={t('Ajouter un lien')} onClick={() => { setWrong(''); setAddress(''); }}><Link aria-hidden="true"/></button>
    </> : <form onSubmit={event => { event.preventDefault(); insert(); }}>
      <input autoFocus inputMode="url" aria-label={t('Adresse du lien')} placeholder={t('exemple.fr')} aria-invalid={Boolean(wrong) || undefined} value={address}
        onChange={event => { setWrong(''); setAddress(event.currentTarget.value); }}/>
      <button type="submit">{t('Ajouter')}</button>
      {wrong && <small role="alert">{wrong}</small>}
    </form>}
  </div>;
}
