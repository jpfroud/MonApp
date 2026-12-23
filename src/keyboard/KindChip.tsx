import { Keys } from '../help/Keys';
import type { WalkedKind } from './kind-walk';
import './kind-chip.css';

/** Type parcouru au clavier : il reste écrit en bas du tableau jusqu’à Échap, sous les messages en cours. */
export default function KindChip({ walked }: { walked: WalkedKind }) {
  return <p className="kind-chip" data-testid="walked-kind"><strong>{walked.label}</strong><span><Keys value="`Alt` + `→` : suivant"/></span><span><Keys value="`Échap` : tous les objets"/></span></p>;
}
