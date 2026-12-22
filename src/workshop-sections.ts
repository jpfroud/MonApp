/** Outils d’animation du menu « Animer » qui s’ouvrent dans le volet de droite. */
export const workshopTitles = {
  private: 'Mode privé',
  vote: 'Vote',
  activities: 'Activités',
} as const;
export type WorkshopSection = keyof typeof workshopTitles;

/** Réglages courts du menu « Animer » : chacun s’ouvre dans une petite fenêtre, sans masquer le tableau. */
export const facilitationTitles = {
  timer: 'Minuteur',
  lock: 'Verrouiller des objets',
  unlock: 'Déverrouiller des objets',
  tools: 'Outils des participants',
} as const;
export type FacilitationTool = keyof typeof facilitationTitles;
