import { useRef, useState } from 'react';
import { Frame, Layers, Plus } from 'lucide-react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import { t } from '../i18n/text.ts';

export type OutlineAdditions = {
  /** Ce qui est sélectionné sur le tableau et peut devenir une étape. */
  selection?: () => void;
  /** Plusieurs objets choisis, absents du plan : une étape pour chacun. */
  each?: readonly string[];
  /** Zones que le plan ne contient pas encore, dans l’ordre où elles se présentent. */
  zones: readonly { id: string; label: string }[];
  add: (ids: readonly string[]) => void;
};

/** Ajout depuis le volet : la sélection du tableau s’il y en a une, sinon les zones absentes du plan. */
export function AddStep({ additions, busy }: { additions: OutlineAdditions; busy: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(false);
  const { selection, zones, add, each = [] } = additions;
  const several = each.length > 1;
  const direct = selection && !several;
  if (hint && (selection || several || zones.length)) setHint(false);
  // Le menu distingue ses lignes par leur nom : deux zones homonymes portent un numéro.
  const names = new Map<string, number>();
  const named = zones.map(({ id, label }) => {
    const count = (names.get(label) ?? 0) + 1;
    names.set(label, count);
    return { id, label: count > 1 ? `${label} (${count})` : label };
  });
  const actions: BoardContextAction[] = several ? [
    { label: t('Une étape par objet ({count})', { count: each.length }), icon: <Layers size={16}/>, run: () => add(each) },
    ...(selection ? [{ label: t('Une zone autour de la sélection'), icon: <Frame size={16}/>, run: selection }] : []),
  ] : [
    ...(zones.length > 1 ? [{ label: t('Toutes les zones ({count})', { count: zones.length }), icon: <Layers size={16}/>, run: () => add(zones.map(({ id }) => id)) }] : []),
    ...named.map(({ id, label }) => ({ label, group: t('Zones'), icon: <Frame size={16}/>, run: () => add([id]) })),
  ];
  return <>
    <button ref={trigger} type="button" className="button button-secondary" aria-disabled={busy} aria-haspopup={direct || !several && !zones.length ? undefined : 'menu'}
      aria-expanded={direct || !several && !zones.length ? undefined : open} onClick={() => {
        if (busy) return;
        if (direct) selection();
        else if (several || zones.length) setOpen(value => !value);
        else setHint(true);
      }}><Plus size={16} aria-hidden="true"/>{selection || several ? t('Ajouter la sélection') : t('Ajouter une étape')}</button>
    <p className="outline-add-hint" role="status">{hint && t('Choisissez d’abord une zone ou un objet sur le tableau.')}</p>
    {open && !direct && (several || zones.length > 0) && trigger.current && <BoardContextMenu anchor={trigger.current} label={several ? t('Ajouter la sélection') : t('Ajouter une étape')} actions={actions} close={restoreFocus => {
      setOpen(false);
      if (restoreFocus) trigger.current?.focus({ preventScroll: true });
    }}/>}
  </>;
}
