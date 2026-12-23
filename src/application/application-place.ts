import { useEffect, useState } from 'react';
import { request } from '../home/workspace-api';

/** Rubriques de l’administration générale, dans l’ordre de sa colonne. */
export const applicationSections = [
  { id: 'visiteurs', label: 'Visiteurs', hint: 'Ce que les personnes sans compte peuvent ouvrir, dans toute l’installation.' },
  { id: 'espaces', label: 'Espaces', hint: 'Tous les espaces de travail, leurs propriétaires et qui peut en créer.' },
  { id: 'comptes', label: 'Comptes', hint: 'Toutes les personnes qui ont un compte dans Canevif.' },
  { id: 'connexion', label: 'Connexion et annuaire', hint: 'Ce que règle la personne qui exploite Canevif, en lecture seule.' },
  { id: 'journal', label: 'Journal', hint: 'Les gestes de l’administration générale.' },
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

/** Ce compte administre-t-il toute l’installation ? `null` tant que le serveur n’a pas répondu. Il le revérifie à chaque requête. */
export function useApplicationRole(accountId: string) {
  const [role, setRole] = useState<{ accountId: string; granted: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void request<{ user: { id: string } | null; applicationAdministrator?: true }>('/api/auth/me', controller.signal)
      .then(answer => answer.user?.id === accountId && answer.applicationAdministrator === true, () => false)
      .then(granted => { if (!controller.signal.aborted) setRole({ accountId, granted }); });
    return () => controller.abort();
  }, [accountId]);
  return role?.accountId === accountId ? role.granted : null;
}
