import { isAddress } from './access';
import { t } from '../i18n/text.ts';

/** Un tableau garde 50 invitations actives : une liste n’en demande pas plus. */
export const mostListedAddresses = 50;
export const largestAddressList = 64 * 1024;

export type AddressRefusal = 'invalid' | 'columns' | 'double' | 'self' | 'present' | 'beyond';
export interface AddressLine { /** Rang dans le fichier, à partir de 1. */ line: number; address: string; refusal?: AddressRefusal }

const refusals: Record<AddressRefusal, string> = {
  invalid: t('adresse incomplète'), columns: t('une seule colonne attendue'), double: t('déjà dans la liste'),
  self: t('votre adresse'), present: t('a déjà accès'), beyond: t('au-delà des {mostListedAddresses} premières', { mostListedAddresses }),
};
export const refusalLabel = (refusal: AddressRefusal) => refusals[refusal];

const unquoted = (cell: string) => {
  const text = cell.trim();
  return /^".*"$/u.test(text) ? text.slice(1, -1).replaceAll('""', '"').trim() : text;
};

/** Une adresse par ligne, dans une seule colonne. Un titre de colonne se passe, une ligne vide aussi ; tout le reste s’explique. */
export function readAddressList(text: string, { own, present }: { own?: string; present: readonly string[] }): AddressLine[] {
  const seen = new Set<string>();
  const members = new Set(present.map(address => address.toLowerCase()));
  const lines: AddressLine[] = [];
  let first = true;
  let kept = 0;
  text.replace(/^\uFEFF/u, '').split(/\r\n|\n|\r/u).forEach((row, index) => {
    const cells = row.split(/[;,\t]/u).map(unquoted).filter(Boolean);
    if (!cells.length) return;
    const title = first && cells.length === 1 && !cells[0].includes('@');
    first = false;
    if (title) return;
    const address = cells.join(' ; ').slice(0, 254);
    const key = address.toLowerCase();
    const refusal = cells.length > 1 ? 'columns' : cells[0].length > 254 || !isAddress(address) ? 'invalid' : seen.has(key) ? 'double'
      : key === own?.toLowerCase() ? 'self' : members.has(key) ? 'present' : kept >= mostListedAddresses ? 'beyond' : undefined;
    seen.add(key);
    if (!refusal) kept += 1;
    lines.push({ line: index + 1, address, ...(refusal && { refusal }) });
  });
  return lines;
}
