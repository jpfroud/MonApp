import { found, searchable, searchWords } from './search-words';
import { t, tc } from '../i18n/text.ts';

/** Ce que la personne peut faire en ce moment : la liste n’annonce que ce qui marche pour elle. */
export type ShortcutRights = {
  edit: boolean;
  /** Participation à un vote : un clic vote, rien ne se sélectionne. */
  voting: boolean;
  /** Touches du tableau lui-même. Le canevas d’une présentation commune les laisse de côté. */
  board: boolean;
  /** Mode privé : seuls des post-it se posent. */
  notesOnly: boolean;
  /** Hors ligne, un post-it à la suite attendrait l’enregistrement du précédent. */
  live: boolean;
  copy: boolean;
  /** Mise en forme d’une partie du texte, listes et post-it à la suite. */
  rich: boolean;
  /** Le style d’un objet et une zone vide se recopient en direct, même pendant une activité. */
  replicate: boolean;
  /** Pendant une activité, le style ne passe qu’entre formes et textes : celui des post-it et des traits attend sa fin. */
  anyStyle: boolean;
  /** Copie tirée à la souris, vidage et verrou attendent en plus la fin du mode privé et d’une présentation commune. */
  dragCopy: boolean;
  clearNotes: boolean;
  lock: boolean;
  /** Outils que l’animation laisse aux participants. */
  notes: boolean;
  text: boolean;
  mindMaps: boolean;
  shapes: boolean;
  images: boolean;
  drawing: boolean;
  laser: boolean;
  chat: boolean;
  /** Faux quand quelqu’un guide la vue : plus rien ne la déplace. */
  move: boolean;
  /** Faux là où « Présenter » n’est pas proposé. */
  present: boolean;
  /** Le verrou d’animateur appartient à qui anime. */
  animatorLock: boolean;
};
export type Shortcut = {
  label: string;
  /** Les touches sont entre accents graves, le reste est du texte. `Mod` devient Ctrl ou ⌘. */
  keys: string;
  /** Autres mots pour la retrouver. */
  also?: string;
};
export type ShortcutSection = { id: string; title: string; hint?: string; shortcuts: Shortcut[] };
export type ShortcutTool = { id: string; label: string; shortcut?: string };

type Entry = Shortcut | false;
const listed = (entries: readonly Entry[]) => entries.filter((entry): entry is Shortcut => entry !== false);

const toolWords: Record<string, string> = {
  select: t('flèche pointeur'), hand: t('main'), sticky: t('note'), rect: t('forme carré'), ellipse: t('forme cercle rond'), connector: t('flèche lien relier'),
  pen: t('dessiner stylo'), eraser: t('effacer'), frame: t('cadre'), text: t('écrire'), comment: t('bulle discuter remarque'),
};

/** `tools` sont les outils que cette personne peut armer, dans l’ordre de la barre. */
export function shortcutSections(can: ShortcutRights, tools: readonly ShortcutTool[]): ShortcutSection[] {
  const add = can.edit && !can.notesOnly;
  const select = !can.voting;
  const sections: ShortcutSection[] = [
    { id: 'general', title: t('Général'), shortcuts: listed([
      { label: t('Trouver une action et la lancer'), keys: t('`Mod` + `/` ou `Mod` + `K`'), also: t('commande palette') },
      { label: t('Rechercher un objet'), keys: '`Mod` + `F`', also: t('chercher trouver texte') },
      can.copy && can.board && { label: t('Exporter le tableau'), keys: '`Mod` + `E`', also: t('télécharger pdf image') },
      can.chat && { label: t('Écrire à côté de son curseur, sans rien de sélectionné'), keys: '`,`', also: t('discuter message bulle') },
      { label: t('Ouvrir ou fermer cette liste'), keys: '`?`', also: t('raccourcis touches clavier aide') },
      { label: select ? t('Fermer, désélectionner') : t('Fermer'), keys: t('`Échap`'), also: t('quitter annuler') },
    ]) },
    { id: 'vote', title: t('Voter'), shortcuts: listed([
      can.voting && { label: t('Voter pour un objet'), keys: t('Clic') },
      can.voting && { label: t('Retirer un vote'), keys: t('`Maj` + clic'), also: t('enlever annuler') },
      can.voting && { label: t('Déplacer la vue pendant le vote'), keys: t('Glisser'), also: t('main bouger') },
      can.voting && can.board && { label: t('Menu du tableau'), keys: t('`Mod` + `Entrée` ou `Maj` + `F10`'), also: t('contextuel clic droit') },
    ]) },
    { id: 'tools', title: t('Outils'), hint: can.edit ? t('Avec un seul post-it, texte, forme ou carte sélectionné, ce que vous tapez s’écrit dedans. Échap rend ces touches aux outils.') : undefined,
      shortcuts: listed(can.voting ? [] : [
        ...tools.map(({ id, label, shortcut }) => shortcut !== undefined && (can.move || id !== 'hand') && { label, keys: `\`${shortcut}\``, also: toolWords[id] }),
        can.board && can.move && { label: t('Passer de la flèche à la main, et retour'), keys: '`Alt` + `M`' },
        add && can.board && can.drawing && { label: t('Passer de la flèche au crayon, et retour'), keys: '`D`', also: t('dessiner stylo') },
        can.laser && { label: t('Pointer au laser'), keys: t('Maintenir `H` et survoler'), also: t('montrer') },
      ]) },
    { id: 'add', title: t('Ajouter'), shortcuts: listed([
      can.edit && can.notes && { label: t('Post-it à l’endroit voulu'), keys: t('Double-clic dans le vide'), also: t('note') },
      ...(!can.board ? [] : [
        can.edit && can.notes && { label: t('Post-it carré'), keys: '`Ctrl` + `Alt` + `N`', also: t('note') },
        can.edit && can.notes && { label: t('Post-it large'), keys: '`Ctrl` + `Alt` + `M`', also: t('note rectangle') },
        can.edit && can.notes && { label: t('Post-it rond'), keys: '`Ctrl` + `Alt` + `X`', also: t('note') },
        add && can.text && { label: t('Titre'), keys: '`Ctrl` + `Alt` + `H`', also: t('texte') },
        add && can.text && { label: t('Paragraphe'), keys: '`Ctrl` + `Alt` + `T`', also: t('texte') },
        add && can.notes && { label: t('Post-it dans une cellule de tableau'), keys: t('`Alt` + double-clic'), also: t('note ligne colonne') },
        add && can.shapes && { label: t('Rectangle'), keys: '`Ctrl` + `Alt` + `R`', also: t('forme') },
        add && can.shapes && { label: t('Ellipse'), keys: '`Ctrl` + `Alt` + `O`', also: t('forme cercle') },
        add && can.shapes && { label: t('Ligne'), keys: '`Ctrl` + `Alt` + `L`', also: t('trait') },
        add && can.shapes && { label: t('Connecteur, sans rien de sélectionné'), keys: '`Ctrl` + `Alt` + `C`', also: t('flèche lien liaison relier') },
        add && can.shapes && { label: t('Poser l’outil choisi au milieu de la vue'), keys: t('`Entrée`'), also: t('forme zone tableau ligne clavier') },
        add && can.shapes && { label: t('Relier plusieurs objets à la suite'), keys: t('Maintenir `C` et glisser'), also: t('flèche lien connecteur') },
        add && can.shapes && can.board && { label: t('Créer l’objet suivant, relié'), keys: t('`Alt` + `Maj` + `←` `↑` `→` ou `↓`'), also: t('flèche lien connecteur suite même') },
        add && can.images && { label: t('Image de l’ordinateur'), keys: '`Ctrl` + `Alt` + `U`', also: t('photo importer') },
      ]),
    ]) },
    { id: 'write', title: t('Écrire'), shortcuts: listed([
      can.edit && { label: t('Écrire dans l’objet sélectionné'), keys: t('La première lettre, ou `Entrée`'), also: t('modifier texte') },
      add && can.rich && { label: t('Gras, italique, souligné'), keys: t('`Mod` + `B`, `I` ou `U`'), also: t('mise en forme') },
      add && can.rich && { label: t('Surligner, ou retirer le surlignage'), keys: t('`Mod` + `Maj` + `H`'), also: t('fluo couleur mise en forme') },
      add && can.rich && { label: t('Commencer une liste'), keys: t('`-` ou `1.` puis `Espace`'), also: t('puces numéros') },
      add && can.rich && { label: t('Changer le niveau d’une liste'), keys: t('`Tab` ou `Maj` + `Tab`'), also: t('puces retrait') },
      add && can.rich && can.live && can.notes && { label: t('Post-it suivant, hors d’une liste'), keys: '`Tab`', also: t('note') },
      add && can.mindMaps && { label: t('Carte mentale : sous-idée'), keys: '`Tab`', also: t('branche enfant') },
      add && can.mindMaps && { label: t('Carte mentale : idée au même niveau'), keys: t('`Entrée`'), also: t('branche') },
      add && can.mindMaps && { label: t('Carte mentale : idée voisine'), keys: t('Une flèche'), also: t('branche parcourir naviguer') },
      can.edit && { label: tc('texte', 'Terminer'), keys: t('`Échap` ou `Mod` + `Entrée`'), also: t('valider finir') },
    ]) },
    { id: 'select', title: t('Sélectionner'), shortcuts: listed([
      select && { label: t('Tout, sauf ce qui est verrouillé'), keys: '`Mod` + `A`', also: t('sélectionner tous') },
      select && { label: t('Tout, verrous compris'), keys: t('`Mod` + `Maj` + `A`'), also: t('sélectionner tous verrouillé') },
      select && { label: t('Ajouter ou retirer un objet'), keys: t('`Mod` ou `Maj` + clic'), also: t('plusieurs') },
      select && { label: t('Entourer des objets'), keys: t('`Mod` ou `Maj` + glisser'), also: t('rectangle lasso plusieurs') },
      select && { label: t('Entourer, verrous compris'), keys: t('`Mod` + `Maj` + glisser'), also: t('rectangle verrouillé') },
      select && !can.edit && { label: t('Ouvrir un document, un code, un graphique ou une vidéo'), keys: t('`Entrée`') },
      select && can.board && { label: t('Menu de la sélection ou du tableau'), keys: t('`Mod` + `Entrée` ou `Maj` + `F10`'), also: t('contextuel clic droit') },
    ]) },
    { id: 'edit', title: t('Modifier'), shortcuts: listed(!can.edit ? [select && can.copy && { label: t('Copier la sélection'), keys: '`Mod` + `C`' }] : [
      { label: tc('geste', 'Annuler'), keys: '`Mod` + `Z`', also: t('défaire revenir') },
      { label: t('Rétablir'), keys: t('`Mod` + `Maj` + `Z` ou `Mod` + `Y`'), also: t('refaire') },
      can.copy ? { label: t('Copier, couper, coller'), keys: t('`Mod` + `C`, `X` ou `V`') } : { label: t('Coller'), keys: '`Mod` + `V`' },
      { label: t('Dupliquer'), keys: '`Mod` + `D`', also: t('copie double') },
      can.dragCopy && { label: t('Tirer une copie'), keys: t('`Alt` + glisser'), also: t('dupliquer') },
      add && can.replicate && { label: t('Dupliquer une zone sans son contenu'), keys: t('`Alt` + `Maj` + glisser la zone'), also: t('tirer copie vide') },
      can.replicate && { label: can.anyStyle ? t('Copier le style') : t('Copier le style d’une forme ou d’un texte'), keys: '`Mod` + `Alt` + `C`', also: t('couleur mise en forme') },
      can.replicate && { label: can.anyStyle ? t('Appliquer le style') : t('Appliquer le style à une forme ou à un texte'), keys: '`Mod` + `Alt` + `V`', also: t('couleur mise en forme') },
      { label: t('Déplacer d’un point, ou de dix'), keys: t('`←` `↑` `→` `↓`, avec `Maj`'), also: t('bouger flèches') },
      can.board && { label: t('Agrandir ou réduire'), keys: t('`Mod` + `Alt` + `Maj` + `+` ou `−`'), also: t('taille redimensionner') },
      { label: t('Grouper'), keys: '`Mod` + `G`' },
      { label: t('Dissocier'), keys: t('`Mod` + `Maj` + `G`'), also: t('grouper dégrouper') },
      can.board && { label: t('Mettre au premier plan'), keys: t('`Mod` + `]` ou `Mod` + `Maj` + `↑`'), also: t('devant ordre') },
      can.board && { label: t('Mettre à l’arrière-plan'), keys: t('`Mod` + `[` ou `Mod` + `Maj` + `↓`'), also: t('derrière ordre') },
      can.board && { label: t('Ajouter ou modifier un lien'), keys: '`Mod` + `Alt` + `K`', also: t('url adresse') },
      can.lock && { label: t('Verrouiller ou déverrouiller'), keys: t('`Mod` + `Maj` + `L`'), also: t('bloquer cadenas') },
      can.animatorLock && { label: t('Verrou d’animateur'), keys: t('`Mod` + `Maj` + `S`'), also: t('bloquer cadenas animation') },
      can.clearNotes && { label: t('Vider les post-it sélectionnés'), keys: t('`Mod` + `Retour arrière`'), also: t('effacer texte') },
      { label: t('Supprimer'), keys: t('`Suppr` ou `Retour arrière`'), also: t('effacer') },
    ]) },
    { id: 'view', title: t('Se déplacer et zoomer'), shortcuts: listed([
      ...(!can.move ? [] : [
        { label: t('Zoomer, dézoomer'), keys: t('`+` ou `−`, ou `Mod` + molette'), also: t('agrandir réduire loupe') },
        { label: t('Voir tout le contenu'), keys: t('`0` ou `Alt` + `1`'), also: t('ajuster cadrer') },
        select && { label: t('Voir la sélection de près'), keys: '`Alt` + `2`', also: t('ajuster cadrer') },
        { label: t('Revenir à 100 %'), keys: t('`Mod` + `Alt` + `0`, du pavé numérique en AZERTY'), also: t('taille réelle') },
        { label: t('Zoomer sur un point ou une zone'), keys: t('Maintenir `Z`, puis cliquer ou glisser'), also: t('loupe cadrer') },
        { label: t('Dézoomer depuis un point ou une zone'), keys: t('Maintenir `Alt` + `Z`, puis cliquer ou glisser'), also: t('loupe') },
        { label: t('Déplacer la vue à la souris'), keys: t('Maintenir `Espace` et glisser'), also: t('main') },
        can.board && { label: can.edit ? t('Déplacer la vue, sans rien de sélectionné') : t('Déplacer la vue'), keys: t('`←` `↑` `→` `↓`, plus vite avec `Maj`'), also: t('flèches') },
      ]),
      can.board && { label: t('Masquer ou afficher les commentaires'), keys: t('`Maj` + `C`'), also: t('pastille bulle cacher') },
      can.board && { label: t('Mode concentration : moins de barres'), keys: t('`Maj` + `F`'), also: t('focus cacher masquer outils') },
      { label: t('Regarder un objet de près'), keys: t('Maintenir `X` et survoler'), also: t('agrandir loupe lire') },
    ]) },
    { id: 'present', title: t('Présenter'), shortcuts: !can.present ? [] : [
      { label: t('Étape suivante ou précédente'), keys: t('`→` ou `←`, `↓` ou `↑`, `Page suiv.` ou `Page préc.`'), also: t('zone diapositive avancer reculer télécommande') },
      { label: t('Première ou dernière étape'), keys: t('`Origine` ou `Fin`'), also: t('zone') },
      { label: t('Quitter la présentation'), keys: t('`Échap`, deux fois en plein écran') },
    ] },
    { id: 'reader', title: t('Au clavier et avec un lecteur d’écran'), shortcuts: listed(!can.board ? [] : [
      { label: t('Revenir au tableau'), keys: '`Alt` + `=`', also: t('canevas') },
      { label: t('Objet suivant ou précédent'), keys: t('`Alt` + `→` ou `←`'), also: t('parcourir') },
      { label: t('Premier ou dernier objet'), keys: t('`Alt` + `Origine` ou `Fin`'), also: t('parcourir') },
      { label: t('Ne parcourir qu’un type d’objet'), keys: t('`Alt` + `↓` ou `↑`, puis `Échap` pour tous'), also: t('choisir famille') },
      { label: t('Changer l’ordre de lecture'), keys: '`Alt` + `R`' },
      !can.notesOnly && { label: t('Entrer dans une zone ou un groupe'), keys: '`Alt` + `H`' },
      !can.notesOnly && { label: t('En sortir'), keys: t('`Alt` + `Maj` + `H`'), also: t('zone groupe') },
      !can.notesOnly && { label: t('Parcourir à plat ou par niveau'), keys: '`Alt` + `N`' },
      { label: t('Dire l’objet sélectionné'), keys: '`Alt` + `D`', also: t('annoncer') },
      { label: t('Dire tout son texte'), keys: '`Alt` + `C`', also: t('annoncer contenu') },
      { label: t('Résumer le tableau'), keys: '`Alt` + `I`', also: t('annoncer nombre') },
    ]) },
  ];
  return sections.filter(({ shortcuts }) => shortcuts.length > 0);
}

/** Lignes où chaque mot cherché se trouve : dans l’action, ses synonymes, sa rubrique, ses touches ou son geste. */
export function findShortcuts(sections: readonly ShortcutSection[], query: string, mac: boolean): readonly ShortcutSection[] {
  if (!query.trim()) return sections;
  const read = sections.map(section => section.shortcuts.map(shortcut => searchable(`${shortcut.label} ${shortcut.also ?? ''} ${section.title} ${shortcut.keys}`, mac)));
  const words = searchWords(query, read.flat());
  return sections.map((section, at) => ({ ...section, shortcuts: section.shortcuts.filter((_, index) => words.every(word => found(read[at][index], word))) }))
    .filter(({ shortcuts }) => shortcuts.length > 0);
}
