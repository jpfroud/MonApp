import { VenetianMask } from 'lucide-react';
import './voting.css';

/** Mode privé vu par une personne qui n’y écrit pas. */
export default function PrivateNotice({ detail }: { detail: string }) {
  return <section className="voting-bar private-bar" aria-label="Mode privé en cours">
    <VenetianMask size={20} aria-hidden="true"/>
    <p><strong>Mode privé</strong><span role="status">{detail}</span></p>
  </section>;
}
