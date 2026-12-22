/** Outils d’animation du menu « Animer » qui s’ouvrent dans le volet de droite. */
export const workshopTitles = {
  private: 'Mode privé',
  vote: 'Question à choix',
  activities: 'Activités',
} as const;
export type WorkshopSection = keyof typeof workshopTitles;

/** Réglages courts du menu « Animer » : chacun s’ouvre dans une petite fenêtre, sans masquer le tableau. */
export const facilitationTitles = {
  voting: 'Lancer un vote',
  timer: 'Minuteur',
  lock: 'Verrouiller des objets',
  unlock: 'Déverrouiller des objets',
  tools: 'Outils des participants',
} as const;
export type FacilitationTool = keyof typeof facilitationTitles;

/** Vote sur les objets du tableau ; la question à choix garde son volet. */
export const votingTitles = { setup: 'Lancer un vote', results: 'Résultats des votes' } as const;
