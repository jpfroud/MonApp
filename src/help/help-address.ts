/** Adresse de l’aide, ou d’une de ses rubriques. */
export const helpAddress = (topic?: string) => `/aide${topic ? `#${topic}` : ''}`;

/** L’aide s’ouvre à côté : le travail en cours reste où il est. */
export const openHelp = (topic?: string) => { window.open(helpAddress(topic), '_blank', 'noopener'); };
