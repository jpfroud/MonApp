import { useCallback, useEffect, useRef, useState } from 'react';
import { request, useRevalidation } from '../home/workspace-api';
import { t } from '../i18n/text.ts';

/** Rubriques de l’administration générale, dans l’ordre de sa colonne. */
export const applicationSections = [
  { id: 'visiteurs', label: t('Visiteurs'), hint: t('Ce que les personnes sans compte peuvent ouvrir, dans toute l’installation.') },
  { id: 'espaces', label: t('Espaces'), hint: t('Tous les espaces de travail, leurs propriétaires et qui peut en créer.') },
  { id: 'comptes', label: t('Comptes'), hint: t('Toutes les personnes qui ont un compte dans Canevif.') },
  { id: 'connexion', label: t('Connexion et annuaire'), hint: t('Ce que règle la personne qui exploite Canevif, en lecture seule.') },
  { id: 'journal', label: t('Journal'), hint: t('Les gestes de l’administration générale.') },
] as const;
export type ApplicationSection = typeof applicationSections[number]['id'];

const name = 'administration-generale';
export const applicationHref = (section: ApplicationSection = 'visiteurs') => `#${new URLSearchParams({ [name]: section })}`;

/** Rubrique demandée par l’adresse ; un nom inconnu ouvre la première. */
export function applicationFromUrl(): ApplicationSection | null {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (!fragment.has(name) || new URLSearchParams(window.location.search).has('board')) return null;
  return applicationSections.find(({ id }) => id === fragment.get(name))?.id ?? 'visiteurs';
}

/** Ce compte administre-t-il toute l’installation ? `null` tant que le serveur n’a pas répondu : une panne n’est pas un refus, la lecture reprend. */
export function useApplicationRole(accountId: string) {
  const [role, setRole] = useState<{ accountId: string; granted: boolean } | null>(null);
  const reading = useRef<AbortController | null>(null);
  const refresh = useCallback(() => {
    reading.current?.abort();
    const read = new AbortController();
    reading.current = read;
    void request<{ user: { id: string } | null; applicationAdministrator?: true }>('/api/auth/me', read.signal).then(answer => {
      if (!read.signal.aborted) setRole({ accountId, granted: answer.user?.id === accountId && answer.applicationAdministrator === true });
    }).catch(() => {});
  }, [accountId]);
  useEffect(() => {
    refresh();
    return () => reading.current?.abort();
  }, [refresh]);
  useRevalidation(refresh);
  return role?.accountId === accountId ? role.granted : null;
}
