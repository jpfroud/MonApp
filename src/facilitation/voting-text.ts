import type { VotableKind } from '../../server/voting-objects.mjs';
import { tableToCsv } from '../table';
import type { VotingResults } from './voting-api';

export const voteKindLabels: Record<VotableKind, string> = {
  sticky: 'Post-it', text: 'Texte', shape: 'Forme', image: 'Image', card: 'Carte', table: 'Tableau', frame: 'Zone', other: 'Document',
};
export const voteCount = (count: number) => `${count} vote${count > 1 ? 's' : ''}`;
export const voterCount = (count: number) => `${count} votant${count > 1 ? 's' : ''}`;
/** Un nombre seulement : le vote est anonyme, personne n’est nommé. */
export const stillVoting = (count: number) => count === 0 ? 'tout le monde a fini' : count === 1 ? '1 personne vote encore' : `${count} personnes votent encore`;
/** À un ou deux votants, un total désigne un choix : celui d’une personne seule, ou celui de l’autre par soustraction. */
export const fewVoters = (voters: number) => voters < 3;
export const fewVotersWarning = 'À un ou deux votants, le résultat peut révéler le choix de chacun.';

/** Rang partagé en cas d’égalité de votes : 1, 2, 2, 4. */
export function ranked<T extends { count: number }>(entries: readonly T[]) {
  let rank = 0;
  return entries.map((entry, index) => {
    if (index === 0 || entry.count !== entries[index - 1].count) rank = index + 1;
    return { ...entry, rank };
  });
}

/** Totaux par objet : aucune colonne, ligne ou date ne désigne un votant. */
export function votingCsv({ entries }: Pick<VotingResults, 'entries'>) {
  return tableToCsv([['Rang', 'Votes', 'Votants', 'Texte', 'Type'],
    ...ranked(entries ?? []).map(({ rank, count, voters, label, kind }) => [String(rank), String(count), String(voters), label, voteKindLabels[kind]])]);
}
