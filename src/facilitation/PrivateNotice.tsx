import { VenetianMask } from 'lucide-react';
import './voting.css';
import { t } from '../i18n/text.ts';

/** Mode privé vu par une personne qui n’y écrit pas. */
export default function PrivateNotice({ detail }: { detail: string }) {
  return <section className="voting-bar private-bar" aria-label={t('Mode privé en cours')}>
    <VenetianMask size={20} aria-hidden="true"/>
    <p><strong>{t('Mode privé')}</strong><span role="status">{detail}</span></p>
  </section>;
}
