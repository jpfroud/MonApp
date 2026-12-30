import { ArrowLeft, ArrowRight, Columns3, Settings2 } from 'lucide-react';
import { BarAction, BarGroup } from './ObjectBar';
import { t } from '../i18n/text.ts';

/** Colonnes d’un planificateur : en ajouter une, déplacer celle qui est choisie, ouvrir le volet de ses noms. */
export default function PlannerControls({ busy, open, settings, add, left, right }: {
  busy: boolean;
  open: boolean;
  settings: () => void;
  add?: () => void;
  left?: () => void;
  right?: () => void;
}) {
  return <BarGroup>
    {left && <BarAction label={t('Déplacer la colonne à gauche')} busy={busy} icon={<ArrowLeft size={17} aria-hidden="true"/>} run={left}/>}
    {right && <BarAction label={t('Déplacer la colonne à droite')} busy={busy} icon={<ArrowRight size={17} aria-hidden="true"/>} run={right}/>}
    {add && <BarAction label={t('Ajouter une colonne')} busy={busy} icon={<Columns3 size={17} aria-hidden="true"/>} run={add}/>}
    <BarAction label={t('Titre et colonnes')} pressed={open} icon={<Settings2 size={17} aria-hidden="true"/>} run={settings}/>
  </BarGroup>;
}
