import { useEffect, useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import type { LockLevel } from '../use-lock-level';
import { BarAction, BarMenu, useObjectBar } from './ObjectBar';
import { t } from '../i18n/text.ts';

export type LockLevels = {
  /** Relit auprès du serveur qui peut lever le verrou en place ; absent, le menu ne le précise pas. */
  read?: (signal: AbortSignal) => Promise<LockLevel | undefined>;
  choose: (level: 'member' | 'facilitator') => void;
  /** La sélection a changé pendant l’appui : le choix n’a pas été appliqué. */
  interrupted?: () => void;
};

const shortcuts = { facilitator: ['Control+Shift+S Meta+Shift+S', t('Ctrl+Maj+S')], member: ['Control+Shift+L Meta+Shift+L', t('Ctrl+Maj+L')] } as const;

function LockMenu({ locked, busy, levels }: { locked: boolean; busy?: boolean; levels: LockLevels }) {
  const open = useObjectBar().open?.id === 'lock';
  const [level, setLevel] = useState<LockLevel>();
  const { read } = levels;
  useEffect(() => {
    if (!open || !locked || !read) { setLevel(undefined); return; }
    const controller = new AbortController();
    // Sans réponse, le menu reste utilisable : il n’indique simplement pas le choix en place.
    read(controller.signal).then(current => { if (!controller.signal.aborted) setLevel(current); }, () => {});
    return () => controller.abort();
  // La lecture suit l’ouverture du menu, pas chaque rendu du tableau.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, locked, Boolean(read)]);
  return <BarMenu id="lock" label={t('Options de verrouillage')} className="object-bar__button--split" endsText toggles busy={busy} align="start"
    icon={<ChevronDown size={12} strokeWidth={2.6} aria-hidden="true"/>}
    choices={([['facilitator', t('Seuls les animateurs peuvent déverrouiller')], ['member', t('Tout membre peut déverrouiller')]] as const).map(([value, label]) => ({
      label, checked: level === value, shortcut: shortcuts[value][0], shortcutText: shortcuts[value][1], interrupted: levels.interrupted,
      run: () => { if (level !== value) levels.choose(value); },
    }))}/>;
}

/** Verrou de la sélection ; l’animateur choisit en plus qui pourra le lever. */
export default function LockControl<Seen>({ locked, label, busy, description, seen, toggle, levels }: {
  locked: boolean;
  label: string;
  busy?: boolean;
  description?: string;
  /** Verrous que la personne a sous les yeux : un clic les change, jamais ceux posés pendant l’appui. */
  seen?: Seen;
  toggle: (seen?: Seen) => void;
  levels?: LockLevels;
}) {
  return <>
    <BarAction label={label} icon={<Lock size={17} aria-hidden="true"/>} className={locked ? 'object-bar__button--on' : ''}
      endsText busy={busy} description={description} seen={seen} run={toggle}/>
    {levels && <LockMenu locked={locked} busy={busy} levels={levels}/>}
  </>;
}
