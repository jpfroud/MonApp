/** Outils d’animation du menu « Animer » ; chacun s’ouvre dans sa propre carte. */
export const workshopTitles = {
  timer: 'Minuteur',
  private: 'Mode privé',
  vote: 'Vote',
  activities: 'Activités',
  tools: 'Outils des participants',
  locks: 'Verrouillage',
} as const;
export type WorkshopSection = keyof typeof workshopTitles;
