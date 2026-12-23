/** Pages des réglages du compte, dans l’ordre de leur colonne. */
export const accountSections = [
  { id: 'profil', label: 'Profil', hint: 'Votre nom, votre adresse et votre mot de passe.' },
  { id: 'navigation', label: 'Navigation', hint: 'La souris, le pavé tactile et les gestes sur un tableau, dans ce navigateur.' },
  { id: 'notifications', label: 'Notifications', hint: 'Ce dont Canevif vous prévient, et où.' },
  { id: 'espaces', label: 'Espaces', hint: 'Les espaces de travail dont vous êtes membre.' },
  { id: 'sessions', label: 'Sessions', hint: 'Les navigateurs où votre compte est ouvert.' },
] as const;
export type AccountSection = typeof accountSections[number]['id'];

export const accountHref = (section: AccountSection = 'profil') => `#${new URLSearchParams({ compte: section })}`;

/** Page demandée par l’adresse ; un nom inconnu ouvre le profil. */
export function accountFromUrl(): AccountSection | null {
  const section = new URLSearchParams(window.location.hash.slice(1)).get('compte');
  if (section === null || new URLSearchParams(window.location.search).has('board')) return null;
  return accountSections.find(({ id }) => id === section)?.id ?? 'profil';
}
