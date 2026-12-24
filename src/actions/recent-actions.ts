import { t } from '../i18n/text.ts';
import type { ActionItem } from './action-item';
import { offer, type OfferedAction } from './understand.ts';

type Used = { label: string; amount?: number };
const kept = 6;
const key = (accountId: string) => `canevif.actions:${accountId}`;

/** Proposées tant que la personne n’a encore rien lancé d’ici. */
const starters: readonly Used[] = [{ label: 'Ajouter des post-it' }, { label: 'Lancer un minuteur' }, { label: t('Tout afficher') },
  { label: t('Rechercher un objet') }, { label: t('Raccourcis clavier') }];

const isUsed = (value: unknown): value is Used => typeof value === 'object' && value !== null && 'label' in value && typeof value.label === 'string'
  && (!('amount' in value) || Number.isSafeInteger(value.amount));

function read(accountId: string): Used[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key(accountId)) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isUsed).slice(0, kept) : [];
  } catch { return []; }
}

/** Dernières commandes de la personne dans ce navigateur, celles qui n’existent pas ici mises de côté. */
export function recentActions(items: readonly ActionItem[], accountId: string): OfferedAction[] {
  const known = new Map(items.map(item => [item.label, item]));
  const resolve = (used: readonly Used[]) => used.flatMap(({ label, amount }) => {
    const item = known.get(label);
    return item ? [offer(item, item.amount && amount)] : [];
  });
  const recent = resolve(read(accountId));
  return recent.length ? recent : resolve(starters);
}

export function rememberAction({ item: { label }, amount }: OfferedAction, accountId: string) {
  const used = [{ label, amount }, ...read(accountId).filter(other => other.label !== label)].slice(0, kept);
  try { window.localStorage.setItem(key(accountId), JSON.stringify(used)); } catch { /* Sans stockage, la liste de départ reste. */ }
}
