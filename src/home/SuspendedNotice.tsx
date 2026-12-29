import { useCallback, useEffect, useState } from 'react';
import { accountRequest } from '../admin/shared';
import { plural, t } from '../i18n/text.ts';
import type { SuspendedSpace } from './home-data';
import SuspendedSpaces from './SuspendedSpaces';
import { organizationsPath } from './workspace-api';
import './home.css';

/**
 * Sous « Tableau introuvable » : ce compte est désactivé dans un espace, et peut demander à y revenir. Seule la liste de ses propres
 * espaces est lue : rien ne dit si le tableau existe, ni s’il s’y trouve.
 */
export default function SuspendedNotice({ accountId }: { accountId: string }) {
  const [spaces, setSpaces] = useState<readonly SuspendedSpace[]>([]);
  const read = useCallback((signal: AbortSignal) => accountRequest(accountId)<{ suspended?: SuspendedSpace[] }>(organizationsPath, signal)
    .then(({ suspended = [] }) => { if (!signal.aborted) setSpaces(suspended); }, () => {}), [accountId]);
  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal);
    return () => controller.abort();
  }, [read]);
  if (!spaces.length) return null;
  return <section className="suspended-notice" aria-label={t('Compte désactivé')}>
    <p>{plural(spaces.length, 'Votre compte est désactivé dans un espace de travail. Si ce tableau en fait partie, demandez votre réactivation.', 'Votre compte est désactivé dans {count} espaces de travail. Si ce tableau en fait partie, demandez votre réactivation.', { count: spaces.length })}</p>
    <SuspendedSpaces spaces={spaces} accountId={accountId} changed={() => void read(AbortSignal.timeout(8_000))}/>
  </section>;
}
