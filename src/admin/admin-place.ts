import { useEffect, useLayoutEffect, useRef } from 'react';
import { accountFromUrl, accountHref, type AccountSection } from '../account/account-place';
import { applicationFromUrl, applicationHref, type ApplicationSection } from '../application/application-place';
import type { HomeView } from '../home/home-data';
import { forgetKeptPlace, keepPlace, keptPlace, samePlace } from '../home/home-history';
import { t } from '../i18n/text.ts';

/** Rubriques de la page Administration, dans l’ordre de sa colonne. */
export const adminSections = [
  { id: 'apercu', label: t('Vue d’ensemble'), hint: t('L’état de l’espace et les réglages à vérifier.') },
  { id: 'membres', label: t('Membres'), hint: t('Les personnes de l’espace, leurs rôles et leurs salons.') },
  { id: 'connexion', label: t('Groupes et connexion'), hint: t('Les groupes de l’annuaire et la connexion d’organisation.') },
  { id: 'partage', label: t('Partage et visiteurs'), hint: t('Ce que les invités et les personnes sans compte peuvent ouvrir.') },
  { id: 'donnees', label: t('Données et classification'), hint: t('La sensibilité des tableaux, sa détection et la conservation des archives.') },
  { id: 'couleurs', label: t('Couleurs'), hint: t('Les couleurs proposées dans tous les tableaux de l’espace.') },
  { id: 'mural', label: t('Venir de Mural'), hint: t('Reprendre les tableaux de Mural, avec leurs propriétaires et leurs salons.') },
  { id: 'journal', label: t('Journal d’audit'), hint: t('Les actions d’administration enregistrées dans l’espace.') },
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

type Place = { view: HomeView; organizationId: string; section?: AdminSection; accountSection?: AccountSection; applicationSection?: ApplicationSection; /** Tableau dont la page « Personnes » est ouverte. */ boardId?: string; personId?: string };

export const peopleHref = (boardId: string) => `#${new URLSearchParams({ personnes: boardId })}`;
function peopleFromUrl() {
  return new URLSearchParams(window.location.search).has('board') ? null : new URLSearchParams(window.location.hash.slice(1)).get('personnes');
}

export const personHref = (personId: string) => `#${new URLSearchParams({ personne: personId })}`;
function personFromUrl() {
  return new URLSearchParams(window.location.search).has('board') ? null : new URLSearchParams(window.location.hash.slice(1)).get('personne');
}

/** Page de l’accueil qui a sa propre adresse : l’administration d’un espace, les réglages du compte, les personnes d’un tableau ou une personne. */
export function pageFromUrl(): Partial<Place> & Pick<Place, 'view'> | null {
  const administration = adminFromUrl();
  if (administration) return { view: 'organization', ...administration };
  const applicationSection = applicationFromUrl();
  if (applicationSection) return { view: 'application', applicationSection };
  const boardId = peopleFromUrl();
  if (boardId) return { view: 'people', boardId };
  const personId = personFromUrl();
  if (personId) return { view: 'person', personId };
  const account = accountFromUrl();
  return account && (account === 'espaces' ? { view: 'spaces' } : { view: 'account', accountSection: account });
}
export const pageHref = ({ view, organizationId, section, accountSection, applicationSection, boardId, personId }: Pick<Place, 'view'> & Partial<Place>) => view === 'organization' ? adminHref(organizationId ?? '', section)
  : view === 'application' ? applicationHref(applicationSection) : view === 'spaces' ? accountHref('espaces') : view === 'account' ? accountHref(accountSection)
    : view === 'people' && boardId ? peopleHref(boardId) : view === 'person' && personId ? personHref(personId) : '';

/** Une adresse refusée est remplacée dans l’historique. */
/** La page ouverte n’est plus à montrer : la suivante la remplace dans l’historique. */
export function forgetAdminAddress() {
  if (!pageFromUrl()) { forgetKeptPlace(); return; }
  const url = new URL(window.location.href);
  url.hash = '';
  window.history.replaceState(null, '', url);
}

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

/**
 * Accorde l’adresse, l’historique et la page ouverte : « Précédent » rend la page d’où l’on venait, avec ou sans adresse à elle.
 * `refused` : l’espace que le serveur vient de refuser ; « Précédent » n’y ramène pas.
 */
export function useAdminAddress<P extends Place>(accountId: string, place: P, go: (view: HomeView, change: Partial<P>, back?: boolean) => void, refused = '') {
  const hash = pageHref(place);
  const latest = useRef({ accountId, place, hash, go, refused });
  latest.current = { accountId, place, hash, go, refused };
  const first = useRef(true);
  const origin = useRef<P | null>(null);
  useLayoutEffect(() => { if (!pageHref(place)) origin.current = place; }, [place]);
  // Avant l’affichage : « Précédent », demandé dès que la page se montre, trouve déjà l’historique et son écoute en place.
  useLayoutEffect(() => {
    const url = new URL(window.location.href);
    if (hash || pageFromUrl()) url.hash = hash;
    keepPlace(accountId, place, url.href, first.current);
    first.current = false;
  }, [accountId, hash, place]);
  useLayoutEffect(() => {
    function follow() {
      const { accountId, place, hash, go, refused } = latest.current;
      if (held) {
        if (window.location.href !== held || !samePlace(keptPlace<P>(accountId), place)) keepPlace(accountId, place, held, false);
        return;
      }
      // La page d’un tableau remplace l’accueil : elle ne le fait pas changer de page au passage.
      if (new URLSearchParams(window.location.search).has('board')) return;
      const target = pageFromUrl();
      const kept = keptPlace<P>(accountId);
      const { href } = new URL(hash || window.location.pathname + window.location.search, window.location.href);
      const shown = [...document.querySelectorAll('dialog:modal')].at(-1);
      // Une étape déjà vue, et non une adresse tapée ou un lien suivi : ceux-là mènent toujours à leur page. Une page qui a son adresse,
      // comme une rubrique de l’administration, se quitte avec sa boîte.
      if (shown && kept && !hash) {
        // Une fenêtre est ouverte : « Précédent » s’adresse à elle, comme Échap. Elle se ferme, ou demande avant de perdre une saisie ; la page dessous reste.
        if (window.location.href === href && samePlace(kept, place)) return;
        keepPlace(accountId, place, href, false);
        shown.dispatchEvent(new Event('cancel', { cancelable: true }));
        return;
      }
      if (target?.organizationId && target.organizationId === refused) forgetAdminAddress();
      else if (kept && pageHref(kept) === (target ? pageHref(target) : '')) {
        if (!samePlace(kept, place)) go(kept.view, kept, true);
      } else if (target) {
        if (pageHref(target) !== hash) go(target.view, target as Partial<P>);
      } else if (hash) go(origin.current?.view ?? 'home', origin.current ?? {});
    }
    window.addEventListener('popstate', follow);
    window.addEventListener('hashchange', follow);
    return () => { window.removeEventListener('popstate', follow); window.removeEventListener('hashchange', follow); };
  }, []);
}
