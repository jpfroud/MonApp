import { t } from './i18n/text.ts';

/** Outils d’animation du menu « Animer » qui s’ouvrent dans le volet de droite. */
export const workshopTitles = {
  vote: t('Question à choix'),
  activities: t('Activités'),
} as const;
export type WorkshopSection = keyof typeof workshopTitles;

/** Réglages courts du menu « Animer » : chacun s’ouvre dans une petite fenêtre, sans masquer le tableau. */
export const facilitationTitles = {
  voting: t('Lancer un vote'),
  timer: t('Minuteur'),
  private: t('Mode privé'),
  lock: t('Verrouiller des objets'),
  unlock: t('Déverrouiller des objets'),
  tools: t('Outils des participants'),
} as const;
export type FacilitationTool = keyof typeof facilitationTitles;

/** Vote sur les objets du tableau ; la question à choix garde son volet. */
export const votingTitles = { setup: t('Lancer un vote'), results: t('Résultats des votes') } as const;
