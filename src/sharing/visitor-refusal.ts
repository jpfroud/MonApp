import { t } from '../i18n/text.ts';
/** Ce qui ferme le lien visiteur d’un tableau d’organisation. Le serveur le dit à la seule personne qui possède le tableau. */
export interface VisitorRefusals {
  links?: string;
  contribution?: string;
  /** Cette personne possède aussi l’organisation : elle peut ouvrir le réglage elle-même. */
  manages?: true;
}

const where = t('dans l’administration, rubrique « Partage et visiteurs »');
const owner = t('La personne propriétaire de l’organisation');
/** Le protocole se lit dans la barre d’adresse : le dire n’apprend rien de l’installation à qui n’a pas à le savoir. */
export const installationRefusal = (protocol = window.location.protocol) => protocol === 'https:'
  ? t('Fermé sur cette installation. La personne qui l’exploite peut ouvrir les liens sans compte.')
  : t('Fermé : les liens sans compte demandent HTTPS, et ce Canevif s’ouvre en HTTP. La personne qui l’exploite peut l’installer en HTTPS.');
const sentences: Record<string, string> = {
  application: t('Fermé pour tous les espaces par l’administration générale de Canevif.'),
  'application-sso': t('Fermé : l’administration générale de Canevif n’autorise pas les visiteurs quand l’organisation impose sa propre connexion.'),
  guest: t('Fermé : ce tableau appartient à une personne invitée dans l’organisation.'),
  policy: t('Fermé par l’organisation. {owner} peut l’ouvrir {where}.', { owner, where }),
  sso: t('Fermé : l’organisation impose sa propre connexion. {owner} peut autoriser les visiteurs {where}.', { owner, where }),
  'sso-not-installed': t('Fermé : l’organisation impose sa propre connexion. Pour autoriser les visiteurs, la personne qui exploite Canevif doit d’abord installer l’option.'),
  unclassified: t('Fermé tant que ce tableau n’a pas de classification. Choisissez-la avec « Classification du tableau ». Si l’espace n’en emploie pas, son propriétaire peut autoriser les tableaux sans classification dans l’administration.'),
  restricted: t('Fermé : la classification de ce tableau interdit de le diffuser.'),
  classification: t('Fermé pour la classification de ce tableau. {owner} peut l’autoriser {where}.', { owner, where }),
};
/** La raison courte tient dans l’option « Peut modifier ». */
const short: Record<string, string> = { installation: t('fermé sur cette installation'), application: t('fermé par l’administration générale'), policy: t('fermé par l’organisation') };

export const refusalText = (reason: string | undefined) => reason === 'installation' ? installationRefusal() : (reason && sentences[reason]) || t('Les liens sans compte sont indisponibles pour ce tableau d’organisation.');
export const shortRefusal = (reason: string | undefined) => (reason && short[reason]) || t('indisponible ici');
/** Les refus que le réglage de l’organisation peut lever. */
export const opensInAdministration = (reason: string | undefined) => reason === 'policy' || reason === 'classification' || reason === 'sso';
