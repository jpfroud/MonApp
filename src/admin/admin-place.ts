import { useEffect, useRef } from 'react';
import type { HomeView } from '../home/home-data';

/** Rubriques de la page Administration, dans l’ordre de sa colonne. */
export const adminSections = [
  { id: 'apercu', label: 'Vue d’ensemble', hint: 'L’état de l’espace et les réglages à vérifier.' },
  { id: 'membres', label: 'Membres', hint: 'Les personnes de l’espace, leurs rôles et leurs salons.' },
  { id: 'connexion', label: 'Groupes et connexion', hint: 'Les groupes de l’annuaire et la connexion d’organisation.' },
  { id: 'partage', label: 'Partage et visiteurs', hint: 'Ce que les invités et les personnes sans compte peuvent ouvrir.' },
  { id: 'donnees', label: 'Données et classification', hint: 'La sensibilité des tableaux, sa détection et la conservation des archives.' },
  { id: 'couleurs', label: 'Couleurs', hint: 'Les couleurs proposées dans tous les tableaux de l’espace.' },
  { id: 'mural', label: 'Venir de Mural', hint: 'Reprendre les tableaux de Mural, avec leurs propriétaires et leurs salons.' },
  { id: 'journal', label: 'Journal d’audit', hint: 'Les actions d’administration enregistrées dans l’espace.' },
] as const;
export type AdminSection = typeof adminSections[number]['id'];
type AdminPlace = { organizationId: string; section: AdminSection };

export const adminHref = (organizationId: string, section: AdminSection = 'apercu') =>
  `#${new URLSearchParams({ administration: organizationId, rubrique: section })}`;

/** Rubrique demandée par l’adresse ; un nom de rubrique inconnu ouvre la vue d’ensemble. */
export function adminFromUrl(): AdminPlace | null {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const organizationId = fragment.get('administration');
  if (!organizationId || new URLSearchParams(window.location.search).has('board')) return null;
  return { organizationId, section: adminSections.find(({ id }) => id === fragment.get('rubrique'))?.id ?? 'apercu' };
}

function write(hash: string, replace = false) {
  const url = new URL(window.location.href);
  url.hash = hash;
  if (url.href !== window.location.href) window.history[replace ? 'replaceState' : 'pushState'](null, '', url);
}

/** Une adresse refusée est remplacée dans l’historique. */
export function forgetAdminAddress() { if (adminFromUrl()) write('', true); }

let held = '';
export const addressHeld = () => held !== '';

/** Une boîte qui enregistre refuse toute fermeture : « Précédent » et « Suivant » la laissent en place, avec son adresse. */
export function useHeldAddress(saving: boolean) {
  useEffect(() => {
    if (!saving) return;
    held = window.location.href;
    return () => { held = ''; };
  }, [saving]);
}

type Place = { view: HomeView; organizationId: string; section?: AdminSection };

/**
 * Accorde l’adresse et la rubrique ouverte. Quitter l’administration par « Précédent » rend la page d’où l’on venait.
 * `refused` : l’espace que le serveur vient de refuser ; « Précédent » n’y ramène pas.
 */
export function useAdminAddress<P extends Place>(place: P, go: (view: HomeView, change: Partial<P>) => void, refused = '') {
  const hash = place.view === 'organization' ? adminHref(place.organizationId, place.section) : '';
  const latest = useRef({ hash, go, refused });
  latest.current = { hash, go, refused };
  const origin = useRef<P | null>(null);
  useEffect(() => { if (place.view !== 'organization') origin.current = place; }, [place]);
  useEffect(() => { if (hash || adminFromUrl()) write(hash); }, [hash]);
  useEffect(() => {
    function follow() {
      if (held) {
        if (window.location.href !== held) window.history.pushState(null, '', held);
        return;
      }
      const target = adminFromUrl();
      const { hash, go, refused } = latest.current;
      if (target && target.organizationId === refused) forgetAdminAddress();
      else if (target) {
        if (adminHref(target.organizationId, target.section) !== hash) go('organization', target as Partial<P>);
      } else if (hash) go(origin.current?.view ?? 'home', origin.current ?? {});
    }
    window.addEventListener('popstate', follow);
    window.addEventListener('hashchange', follow);
    return () => { window.removeEventListener('popstate', follow); window.removeEventListener('hashchange', follow); };
  }, []);
}
