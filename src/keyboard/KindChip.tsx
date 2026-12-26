import { Keys } from '../help/Keys';
import { t } from '../i18n/text.ts';
import type { WalkedKind } from './kind-walk';
import './kind-chip.css';

/** Type parcouru au clavier : il reste écrit en bas du tableau jusqu’à Échap, sous les messages en cours. */
export default function KindChip({ walked }: { walked: WalkedKind }) {
  return <p className="kind-chip" data-testid="walked-kind"><strong>{walked.label}</strong><span><Keys value={t('`Alt` + `→` : suivant')}/></span><span><Keys value={t('`Échap` : tous les objets')}/></span></p>;
}
