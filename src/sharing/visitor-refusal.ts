/** Ce qui ferme le lien visiteur d’un tableau d’organisation. Le serveur le dit à la seule personne qui possède le tableau. */
export interface VisitorRefusals {
  links?: string;
  contribution?: string;
  /** Cette personne possède aussi l’organisation : elle peut ouvrir le réglage elle-même. */
  manages?: true;
}

const where = 'dans l’administration, rubrique « Partage et visiteurs »';
const owner = 'La personne propriétaire de l’organisation';
export const installationRefusal = 'Fermé sur cette installation. La personne qui l’exploite peut ouvrir les liens sans compte.';
const sentences: Record<string, string> = {
  installation: installationRefusal,
  application: 'Fermé pour tous les espaces par l’administration générale de Canevif.',
  'application-sso': 'Fermé : l’administration générale de Canevif n’autorise pas les visiteurs quand l’organisation impose sa propre connexion.',
  guest: 'Fermé : ce tableau appartient à une personne invitée dans l’organisation.',
  policy: `Fermé par l’organisation. ${owner} peut l’ouvrir ${where}.`,
  sso: `Fermé : l’organisation impose sa propre connexion. ${owner} peut autoriser les visiteurs ${where}.`,
  'sso-not-installed': 'Fermé : l’organisation impose sa propre connexion. Pour autoriser les visiteurs, la personne qui exploite Canevif doit d’abord installer l’option.',
  unclassified: 'Fermé tant que ce tableau n’a pas de classification. Choisissez-la avec « Classification du tableau ». Si l’espace n’en emploie pas, son propriétaire peut autoriser les tableaux sans classification dans l’administration.',
  restricted: 'Fermé : la classification de ce tableau interdit de le diffuser.',
  classification: `Fermé pour la classification de ce tableau. ${owner} peut l’autoriser ${where}.`,
};
/** La raison courte tient dans l’option « Peut modifier ». */
const short: Record<string, string> = { installation: 'fermé sur cette installation', application: 'fermé par l’administration générale', policy: 'fermé par l’organisation' };

export const refusalText = (reason: string | undefined) => (reason && sentences[reason]) || 'Les liens sans compte sont indisponibles pour ce tableau d’organisation.';
export const shortRefusal = (reason: string | undefined) => (reason && short[reason]) || 'indisponible ici';
/** Les refus que le réglage de l’organisation peut lever. */
export const opensInAdministration = (reason: string | undefined) => reason === 'policy' || reason === 'classification' || reason === 'sso';
