// Écrit par scripts/generate-icon-library.mjs. Liste fermée des icônes que le serveur reconnaît.
import courantes from './paths/courantes.mjs';
import personnes from './paths/personnes.mjs';
import communication from './paths/communication.mjs';
import travail from './paths/travail.mjs';
import documents from './paths/documents.mjs';
import temps from './paths/temps.mjs';
import graphiques from './paths/graphiques.mjs';
import argent from './paths/argent.mjs';
import signes from './paths/signes.mjs';
import fleches from './paths/fleches.mjs';
import formes from './paths/formes.mjs';
import texte from './paths/texte.mjs';
import medias from './paths/medias.mjs';
import appareils from './paths/appareils.mjs';
import informatique from './paths/informatique.mjs';
import securite from './paths/securite.mjs';
import lieux from './paths/lieux.mjs';
import transports from './paths/transports.mjs';
import nature from './paths/nature.mjs';
import meteo from './paths/meteo.mjs';
import cuisine from './paths/cuisine.mjs';
import sante from './paths/sante.mjs';
import loisirs from './paths/loisirs.mjs';
import maison from './paths/maison.mjs';
import outils from './paths/outils.mjs';
import sciences from './paths/sciences.mjs';

export const iconPaths = new Map([
  courantes,
  personnes,
  communication,
  travail,
  documents,
  temps,
  graphiques,
  argent,
  signes,
  fleches,
  formes,
  texte,
  medias,
  appareils,
  informatique,
  securite,
  lieux,
  transports,
  nature,
  meteo,
  cuisine,
  sante,
  loisirs,
  maison,
  outils,
  sciences,
].flatMap(Object.entries));
