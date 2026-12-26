import { ArrowLeft, ArrowRight, Columns3 } from 'lucide-react';
import { BarAction, BarGroup } from './ObjectBar';
import { t } from '../i18n/text.ts';

/** Colonnes d’un planificateur : en ajouter une, déplacer celle qui est choisie. */
export default function PlannerControls({ busy, add, left, right }: {
  busy: boolean;
  add?: () => void;
  left?: () => void;
  right?: () => void;
}) {
  return <BarGroup>
    {left && <BarAction label={t('Déplacer la colonne à gauche')} busy={busy} icon={<ArrowLeft size={17} aria-hidden="true"/>} run={left}/>}
    {right && <BarAction label={t('Déplacer la colonne à droite')} busy={busy} icon={<ArrowRight size={17} aria-hidden="true"/>} run={right}/>}
    {add && <BarAction label={t('Ajouter une colonne')} busy={busy} icon={<Columns3 size={17} aria-hidden="true"/>} run={add}/>}
  </BarGroup>;
}
