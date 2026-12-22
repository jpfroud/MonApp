// Écrit par scripts/generate-icon-library.mjs. Le navigateur charge une catégorie à la fois.
const shards = {
  courantes: () => import('./paths/courantes.mjs'),
  personnes: () => import('./paths/personnes.mjs'),
  communication: () => import('./paths/communication.mjs'),
  travail: () => import('./paths/travail.mjs'),
  documents: () => import('./paths/documents.mjs'),
  temps: () => import('./paths/temps.mjs'),
  graphiques: () => import('./paths/graphiques.mjs'),
  argent: () => import('./paths/argent.mjs'),
  signes: () => import('./paths/signes.mjs'),
  fleches: () => import('./paths/fleches.mjs'),
  formes: () => import('./paths/formes.mjs'),
  texte: () => import('./paths/texte.mjs'),
  medias: () => import('./paths/medias.mjs'),
  appareils: () => import('./paths/appareils.mjs'),
  informatique: () => import('./paths/informatique.mjs'),
  securite: () => import('./paths/securite.mjs'),
  lieux: () => import('./paths/lieux.mjs'),
  transports: () => import('./paths/transports.mjs'),
  nature: () => import('./paths/nature.mjs'),
  meteo: () => import('./paths/meteo.mjs'),
  cuisine: () => import('./paths/cuisine.mjs'),
  sante: () => import('./paths/sante.mjs'),
  loisirs: () => import('./paths/loisirs.mjs'),
  maison: () => import('./paths/maison.mjs'),
  outils: () => import('./paths/outils.mjs'),
  sciences: () => import('./paths/sciences.mjs'),
};

/** Tracés des icônes courantes ou d’une catégorie, par identifiant. */
export async function loadIconPaths(shard) {
  return (await shards[shard]()).default;
}
