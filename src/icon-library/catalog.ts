import { t } from '../i18n/text.ts';
import { words } from '../i18n/words.ts';
import appareils from './names/appareils.ts';
import argent from './names/argent.ts';
import communication from './names/communication.ts';
import cuisine from './names/cuisine.ts';
import documents from './names/documents.ts';
import fleches from './names/fleches.ts';
import formes from './names/formes.ts';
import graphiques from './names/graphiques.ts';
import informatique from './names/informatique.ts';
import lieux from './names/lieux.ts';
import loisirs from './names/loisirs.ts';
import maison from './names/maison.ts';
import medias from './names/medias.ts';
import meteo from './names/meteo.ts';
import nature from './names/nature.ts';
import outils from './names/outils.ts';
import personnes from './names/personnes.ts';
import sante from './names/sante.ts';
import sciences from './names/sciences.ts';
import securite from './names/securite.ts';
import signes from './names/signes.ts';
import temps from './names/temps.ts';
import texte from './names/texte.ts';
import transports from './names/transports.ts';
import travail from './names/travail.ts';

/** `french` : le nom et les synonymes français, quand `label` et `synonyms` sont dans une autre langue. */
export type LibraryIcon = { readonly id: string; readonly label: string; readonly synonyms: string; readonly french?: string; readonly category: string };
export type IconCategory = { readonly id: string; readonly label: string; readonly icons: readonly LibraryIcon[] };

/** Noms dans la langue de la page, `nom|synonymes` par identifiant. Vide en français. */
const translated = words('icons');
const category = (id: string, label: string, names: string): IconCategory => ({ id, label,
  icons: names.trim().split(/\r?\n/u).map(line => {
    const [icon, name, synonyms] = line.split('|');
    if (!Object.hasOwn(translated, icon)) return { id: icon, label: name, synonyms, category: id };
    const [label, others] = translated[icon].split('|');
    return { id: icon, label, synonyms: others, french: `${name}, ${synonyms}`, category: id };
  }) });

/** Catégories dans l’ordre du panneau, des sujets d’atelier aux plus spécialisés. */
export const iconCategories: readonly IconCategory[] = [
  category('personnes', t('Personnes et gestes'), personnes),
  category('communication', t('Communication'), communication),
  category('travail', t('Idées et travail'), travail),
  category('documents', t('Documents'), documents),
  category('temps', t('Temps et calendrier'), temps),
  category('graphiques', t('Graphiques et données'), graphiques),
  category('argent', t('Argent et achats'), argent),
  category('signes', t('Signes et symboles'), signes),
  category('fleches', t('Flèches'), fleches),
  category('formes', t('Formes et mathématiques'), formes),
  category('texte', t('Texte et mise en page'), texte),
  category('medias', t('Image, son et vidéo'), medias),
  category('appareils', t('Appareils'), appareils),
  category('informatique', t('Informatique et réseau'), informatique),
  category('securite', t('Sécurité'), securite),
  category('lieux', t('Lieux et bâtiments'), lieux),
  category('transports', t('Transports'), transports),
  category('nature', t('Nature et animaux'), nature),
  category('meteo', t('Météo et énergie'), meteo),
  category('cuisine', t('Cuisine et boissons'), cuisine),
  category('sante', t('Santé'), sante),
  category('loisirs', t('Sport et loisirs'), loisirs),
  category('maison', t('Maison et vêtements'), maison),
  category('outils', t('Outils et chantier'), outils),
  category('sciences', t('Sciences et école'), sciences),
];

/** Icônes montrées avant toute recherche. Leurs tracés forment un lot à part, chargé à l’ouverture du panneau. */
export const commonIcons: readonly LibraryIcon[] = [
  'lightbulb', 'star', 'heart', 'flag', 'target',
  'users', 'user', 'thumbs-up', 'thumbs-down', 'message-circle',
  'circle-check', 'circle-x', 'circle-question-mark', 'triangle-exclamation-point', 'info',
  'calendar', 'clock', 'search', 'settings', 'lock',
  'chart-column', 'trending-up', 'rocket', 'trophy', 'zap',
  'house', 'map-pin', 'mail', 'phone', 'shopping-cart',
].map(id => iconCategories.flatMap(group => group.icons).find(icon => icon.id === id)!);
