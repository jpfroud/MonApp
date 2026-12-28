import { t } from '../i18n/text.ts';
import type { IconName } from '../ui';

/** Catégories, dans l’ordre des boutons et de la liste. */
// hors traduction : identifiants, affichés par `categoryLabels`.
export const actionCategories = ['Créer', 'Ranger', 'Animer', 'Ouvrir', 'Exporter', 'Apprendre'] as const;
export type ActionCategory = typeof actionCategories[number];
export const categoryLabels: Record<ActionCategory, string> = {
  Créer: t('Créer'), Ranger: t('Ranger'), Animer: t('Animer'), Ouvrir: t('Ouvrir'), Exporter: t('Exporter'), Apprendre: t('Apprendre'),
};

/** Nombre que la personne peut écrire dans sa demande : « ajouter 25 post-it », « minuteur 5 minutes ». */
export type ActionAmount = {
  /** `duration` : en secondes ; un nombre seul compte des minutes. */
  kind: 'count' | 'duration';
  max: number;
  /** Proposé tant que la demande ne donne pas de nombre. */
  initial: number;
  label: (amount: number) => string;
  /** Réponse à un nombre qui ne convient pas. */
  refusal: string;
  run: (amount: number) => void;
};

export type ActionItem = {
  icon: IconName;
  /** Affiché, et sert de nom à la commande : unique dans la fenêtre. */
  label: string;
  group: ActionCategory;
  /** Autres mots par lesquels on la cherche. */
  words?: string;
  /** Ce qui manque pour lancer la commande : elle reste dans la liste et le dit. */
  unavailable?: string;
  /** Réglage qui se met ou s’enlève : son état s’annonce. */
  checked?: boolean;
} & ({ action: () => void; amount?: undefined } | { amount: ActionAmount; action?: undefined });

type Ungrouped<T> = T extends unknown ? Omit<T, 'group'> : never;
export const actionGroup = (group: ActionCategory, items: readonly Ungrouped<ActionItem>[]) => items.map((item): ActionItem => ({ ...item, group }));
