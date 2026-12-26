import { requiresCsvFormulaEscape } from '../table.ts';
import { t, tc } from '../i18n/text.ts';

export type BoardPerson = {
  userId: string; name: string; email: string; role: 'owner' | 'editor' | 'commenter' | 'viewer'; facilitator?: true;
  directRole?: BoardPerson['role'] | null; inheritedRole?: Exclude<BoardPerson['role'], 'owner'> | null; groupRole?: Exclude<BoardPerson['role'], 'owner'>;
  type: 'member' | 'guest'; active: boolean; /** Jour de sa dernière modification, sans l’heure. */ lastEdit: string | null;
};

const rights = { owner: t('Propriétaire'), editor: t('Peut modifier'), commenter: t('Peut commenter'), viewer: t('Peut voir') } as const;
export const rightLabel = ({ role, facilitator }: Pick<BoardPerson, 'role' | 'facilitator'>) => facilitator ? t('Peut animer') : rights[role];
export const typeLabel = ({ type }: Pick<BoardPerson, 'type'>) => type === 'guest' ? t('Invité') : t('Membre');
export const stateLabel = ({ active }: Pick<BoardPerson, 'active'>) => active ? t('Actif') : t('Désactivé');
/** Dupliquer et inviter reviennent au propriétaire ; les fichiers d’un invité suivent le réglage de son espace. */
export const mayDownload = ({ type }: Pick<BoardPerson, 'type'>) => type === 'guest' ? t('Selon l’espace') : t('Oui');
export const ownerOnly = ({ role }: Pick<BoardPerson, 'role'>) => role === 'owner' ? t('Oui') : t('Non');

/** Un tableur lit =, +, - ou @ en tête comme une formule : une apostrophe en fait un texte. */
const cell = (value: string) => `"${(requiresCsvFormulaEscape(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export function peopleCsv(people: readonly BoardPerson[]) {
  const rows = [[t('Nom'), t('Adresse'), t('Type'), t('État'), tc('personne', 'Dernière modification'), t('Droit'), t('Télécharger'), t('Dupliquer'), t('Inviter')],
    ...people.map(person => [person.name, person.email, typeLabel(person), stateLabel(person), person.lastEdit ?? '', rightLabel(person), mayDownload(person), ownerOnly(person), ownerOnly(person)])];
  return `\uFEFF${rows.map(row => row.map(cell).join(';')).join('\r\n')}\r\n`;
}
