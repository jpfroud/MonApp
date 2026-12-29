import type { VotableKind } from '../../server/voting-objects.mjs';
import { tableToCsv } from '../table';
import type { VotingResults } from './voting-api';
import { plural, t, tc } from '../i18n/text.ts';

export const voteKindLabels: Record<VotableKind, string> = {
  sticky: t('Post-it'), text: t('Texte'), shape: t('Forme'), image: t('Image'), card: t('Carte'), table: tc('à cases', 'Tableau'), frame: t('Zone'), other: t('Document'),
};
export const voteCount = (count: number) => plural(count, '{count} vote', '{count} votes', { count });
export const voterCount = (count: number) => plural(count, '{count} votant', '{count} votants', { count });
/** Un nombre seulement : le vote est anonyme, personne n’est nommé. */
export const stillVoting = (count: number) => count === 0 ? t('tout le monde a fini') : plural(count, '1 personne vote encore', '{count} personnes votent encore', { count });
/** À un ou deux votants, un total désigne un choix : celui d’une personne seule, ou celui de l’autre par soustraction. */
export const fewVoters = (voters: number) => voters < 3;
export const fewVotersWarning = t('À un ou deux votants, le résultat peut révéler le choix de chacun.');

/** Le serveur range ce nom, en français, avec le résultat d’un vote : celui d’un objet qui n’a pas de texte. */
export const shownLabel = (label: string) => label === 'Objet sans texte' ? t('Objet sans texte') : label === 'Contenu masqué' ? t('Contenu masqué') : label; // hors traduction : valeur enregistrée

/** Rang partagé en cas d’égalité de votes : 1, 2, 2, 4. */
export function ranked<T extends { count: number }>(entries: readonly T[]) {
  let rank = 0;
  return entries.map((entry, index) => {
    if (index === 0 || entry.count !== entries[index - 1].count) rank = index + 1;
    return { ...entry, rank };
  });
}

/** Totaux par objet : aucune colonne, ligne ou date ne désigne un votant. */
/** Un vote ne garde que ses cent premiers objets : ce qui manque se dit à l’écran et dans le fichier. */
export const omittedVotes = (omitted: number) => plural(omitted, 'Les 100 premiers objets sont classés ; {omitted} autres ont reçu des votes.', 'Les 100 premiers objets sont classés ; {omitted} autres ont reçu des votes.', { omitted });

export function votingCsv({ entries, omitted = 0 }: Pick<VotingResults, 'entries'> & { omitted?: number }) {
  return tableToCsv([[t('Rang'), t('Votes'), t('Votants'), t('Texte'), t('Type')],
    ...ranked(entries ?? []).map(({ rank, count, voters, label, kind }) => [String(rank), String(count), String(voters), shownLabel(label), voteKindLabels[kind]]),
    ...(omitted > 0 ? [['', '', '', omittedVotes(omitted), '']] : [])]);
}
