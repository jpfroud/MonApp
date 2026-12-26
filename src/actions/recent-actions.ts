import { frenchSources, t } from '../i18n/text.ts';
import type { ActionItem } from './action-item';
import { offer, type OfferedAction } from './understand.ts';

/** `names` : phrases françaises de la commande, les mêmes quelle que soit la langue affichée. Absentes de ce qui a été retenu avant les langues, en français. */
type Used = { label: string; names?: string[]; amount?: number };
const kept = 6;
const key = (accountId: string) => `canevif.actions:${accountId}`;

/** Proposées tant que la personne n’a encore rien lancé d’ici. */
const starters: readonly Used[] = [{ label: t('Ajouter des post-it') }, { label: t('Lancer un minuteur') }, { label: t('Tout afficher') },
  { label: t('Rechercher un objet') }, { label: t('Raccourcis clavier') }];

const isUsed = (value: unknown): value is Used => typeof value === 'object' && value !== null && 'label' in value && typeof value.label === 'string'
  && (!('amount' in value) || Number.isSafeInteger(value.amount))
  && (!('names' in value) || Array.isArray(value.names) && value.names.every(name => typeof name === 'string'));

function read(accountId: string): Used[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key(accountId)) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isUsed).slice(0, kept) : [];
  } catch { return []; }
}

/** Dernières commandes de la personne dans ce navigateur, celles qui n’existent pas ici mises de côté. */
export function recentActions(items: readonly ActionItem[], accountId: string): OfferedAction[] {
  const known = new Map(items.map(item => [item.label, item]));
  // Une commande retenue dans une autre langue se retrouve par ses phrases françaises.
  const named = items.map(item => ({ item, names: frenchSources(item.label) }));
  const resolve = (used: readonly Used[]) => used.flatMap(({ label, names, amount }) => {
    const kept = names?.length ? names : [label];
    const item = known.get(label) ?? named.find(entry => entry.names.some(name => kept.includes(name)))?.item;
    return item ? [offer(item, item.amount && amount)] : [];
  });
  const recent = resolve(read(accountId));
  return recent.length ? recent : resolve(starters);
}

export function rememberAction({ item: { label }, amount }: OfferedAction, accountId: string) {
  // Un libellé pas encore traduit s’affiche en français : il est sa propre phrase.
  const found = frenchSources(label);
  const sources = found.length ? found : [label];
  const namesOf = (other: Used) => other.names?.length ? other.names : [other.label];
  const same = (other: Used) => other.label === label || namesOf(other).some(name => sources.includes(name));
  const before = read(accountId);
  // « Group » traduit « Groupe » et « Grouper » : ce qui était déjà retenu dit lequel des deux.
  const known = before.filter(same).flatMap(namesOf);
  const told = sources.filter(name => known.includes(name));
  const used = [{ label, names: told.length ? told : sources, amount }, ...before.filter(other => !same(other))].slice(0, kept);
  try { window.localStorage.setItem(key(accountId), JSON.stringify(used)); } catch { /* Sans stockage, la liste de départ reste. */ }
}
