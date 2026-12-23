import { found, searchable, searchWords } from './search-words';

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
  select: 'flèche pointeur', hand: 'main', sticky: 'note', rect: 'forme carré', ellipse: 'forme cercle rond', connector: 'flèche lien relier',
  pen: 'dessiner stylo', eraser: 'effacer', frame: 'cadre', text: 'écrire', comment: 'bulle discuter remarque',
};

/** `tools` sont les outils que cette personne peut armer, dans l’ordre de la barre. */
export function shortcutSections(can: ShortcutRights, tools: readonly ShortcutTool[]): ShortcutSection[] {
  const add = can.edit && !can.notesOnly;
  const select = !can.voting;
  const sections: ShortcutSection[] = [
    { id: 'general', title: 'Général', shortcuts: listed([
      { label: 'Trouver une action et la lancer', keys: '`Mod` + `/` ou `Mod` + `K`', also: 'commande palette' },
      { label: 'Rechercher un objet', keys: '`Mod` + `F`', also: 'chercher trouver texte' },
      can.copy && can.board && { label: 'Exporter le tableau', keys: '`Mod` + `E`', also: 'télécharger pdf image' },
      can.chat && { label: 'Écrire à côté de son curseur, sans rien de sélectionné', keys: '`,`', also: 'discuter message bulle' },
      { label: 'Ouvrir ou fermer cette liste', keys: '`?`', also: 'raccourcis touches clavier aide' },
      { label: select ? 'Fermer, désélectionner' : 'Fermer', keys: '`Échap`', also: 'quitter annuler' },
    ]) },
    { id: 'vote', title: 'Voter', shortcuts: listed([
      can.voting && { label: 'Voter pour un objet', keys: 'Clic' },
      can.voting && { label: 'Retirer un vote', keys: '`Maj` + clic', also: 'enlever annuler' },
      can.voting && { label: 'Déplacer la vue pendant le vote', keys: 'Glisser', also: 'main bouger' },
      can.voting && can.board && { label: 'Menu du tableau', keys: '`Mod` + `Entrée` ou `Maj` + `F10`', also: 'contextuel clic droit' },
    ]) },
    { id: 'tools', title: 'Outils', hint: can.edit ? 'Avec un seul post-it, texte, forme ou carte sélectionné, ce que vous tapez s’écrit dedans. Échap rend ces touches aux outils.' : undefined,
      shortcuts: listed(can.voting ? [] : [
        ...tools.map(({ id, label, shortcut }) => shortcut !== undefined && (can.move || id !== 'hand') && { label, keys: `\`${shortcut}\``, also: toolWords[id] }),
        can.board && can.move && { label: 'Passer de la flèche à la main, et retour', keys: '`Alt` + `M`' },
        add && can.board && can.drawing && { label: 'Passer de la flèche au crayon, et retour', keys: '`D`', also: 'dessiner stylo' },
        can.laser && { label: 'Pointer au laser', keys: 'Maintenir `H` et survoler', also: 'montrer' },
      ]) },
    { id: 'add', title: 'Ajouter', shortcuts: listed([
      can.edit && can.notes && { label: 'Post-it à l’endroit voulu', keys: 'Double-clic dans le vide', also: 'note' },
      ...(!can.board ? [] : [
        can.edit && can.notes && { label: 'Post-it carré', keys: '`Ctrl` + `Alt` + `N`', also: 'note' },
        can.edit && can.notes && { label: 'Post-it large', keys: '`Ctrl` + `Alt` + `M`', also: 'note rectangle' },
        can.edit && can.notes && { label: 'Post-it rond', keys: '`Ctrl` + `Alt` + `X`', also: 'note' },
        add && can.text && { label: 'Titre', keys: '`Ctrl` + `Alt` + `H`', also: 'texte' },
        add && can.text && { label: 'Paragraphe', keys: '`Ctrl` + `Alt` + `T`', also: 'texte' },
        add && can.notes && { label: 'Post-it dans une cellule de tableau', keys: '`Alt` + double-clic', also: 'note ligne colonne' },
        add && can.shapes && { label: 'Rectangle', keys: '`Ctrl` + `Alt` + `R`', also: 'forme' },
        add && can.shapes && { label: 'Ellipse', keys: '`Ctrl` + `Alt` + `O`', also: 'forme cercle' },
        add && can.shapes && { label: 'Ligne', keys: '`Ctrl` + `Alt` + `L`', also: 'trait' },
        add && can.shapes && { label: 'Connecteur, sans rien de sélectionné', keys: '`Ctrl` + `Alt` + `C`', also: 'flèche lien liaison relier' },
        add && can.shapes && { label: 'Relier plusieurs objets à la suite', keys: 'Maintenir `C` et glisser', also: 'flèche lien connecteur' },
        add && can.images && { label: 'Image de l’ordinateur', keys: '`Ctrl` + `Alt` + `U`', also: 'photo importer' },
      ]),
    ]) },
    { id: 'write', title: 'Écrire', shortcuts: listed([
      can.edit && { label: 'Écrire dans l’objet sélectionné', keys: 'La première lettre, ou `Entrée`', also: 'modifier texte' },
      add && can.rich && { label: 'Gras, italique, souligné', keys: '`Mod` + `B`, `I` ou `U`', also: 'mise en forme' },
      add && can.rich && { label: 'Surligner, ou retirer le surlignage', keys: '`Mod` + `Maj` + `H`', also: 'fluo couleur mise en forme' },
      add && can.rich && { label: 'Commencer une liste', keys: '`-` ou `1.` puis `Espace`', also: 'puces numéros' },
      add && can.rich && { label: 'Changer le niveau d’une liste', keys: '`Tab` ou `Maj` + `Tab`', also: 'puces retrait' },
      add && can.rich && can.live && can.notes && { label: 'Post-it suivant, hors d’une liste', keys: '`Tab`', also: 'note' },
      add && can.mindMaps && { label: 'Carte mentale : sous-idée', keys: '`Tab`', also: 'branche enfant' },
      add && can.mindMaps && { label: 'Carte mentale : idée au même niveau', keys: '`Entrée`', also: 'branche' },
      add && can.mindMaps && { label: 'Carte mentale : idée voisine', keys: 'Une flèche', also: 'branche parcourir naviguer' },
      can.edit && { label: 'Terminer', keys: '`Échap` ou `Mod` + `Entrée`', also: 'valider finir' },
    ]) },
    { id: 'select', title: 'Sélectionner', shortcuts: listed([
      select && { label: 'Tout, sauf ce qui est verrouillé', keys: '`Mod` + `A`', also: 'sélectionner tous' },
      select && { label: 'Tout, verrous compris', keys: '`Mod` + `Maj` + `A`', also: 'sélectionner tous verrouillé' },
      select && { label: 'Ajouter ou retirer un objet', keys: '`Mod` ou `Maj` + clic', also: 'plusieurs' },
      select && { label: 'Entourer des objets', keys: '`Mod` ou `Maj` + glisser', also: 'rectangle lasso plusieurs' },
      select && { label: 'Entourer, verrous compris', keys: '`Mod` + `Maj` + glisser', also: 'rectangle verrouillé' },
      select && !can.edit && { label: 'Ouvrir un document, un code, un graphique ou une vidéo', keys: '`Entrée`' },
      select && can.board && { label: 'Menu de la sélection ou du tableau', keys: '`Mod` + `Entrée` ou `Maj` + `F10`', also: 'contextuel clic droit' },
    ]) },
    { id: 'edit', title: 'Modifier', shortcuts: listed(!can.edit ? [select && can.copy && { label: 'Copier la sélection', keys: '`Mod` + `C`' }] : [
      { label: 'Annuler', keys: '`Mod` + `Z`', also: 'défaire revenir' },
      { label: 'Rétablir', keys: '`Mod` + `Maj` + `Z` ou `Mod` + `Y`', also: 'refaire' },
      can.copy ? { label: 'Copier, couper, coller', keys: '`Mod` + `C`, `X` ou `V`' } : { label: 'Coller', keys: '`Mod` + `V`' },
      { label: 'Dupliquer', keys: '`Mod` + `D`', also: 'copie double' },
      can.dragCopy && { label: 'Tirer une copie', keys: '`Alt` + glisser', also: 'dupliquer' },
      add && can.replicate && { label: 'Dupliquer une zone sans son contenu', keys: '`Alt` + `Maj` + glisser la zone', also: 'tirer copie vide' },
      can.replicate && { label: can.anyStyle ? 'Copier le style' : 'Copier le style d’une forme ou d’un texte', keys: '`Mod` + `Alt` + `C`', also: 'couleur mise en forme' },
      can.replicate && { label: can.anyStyle ? 'Appliquer le style' : 'Appliquer le style à une forme ou à un texte', keys: '`Mod` + `Alt` + `V`', also: 'couleur mise en forme' },
      { label: 'Déplacer d’un point, ou de dix', keys: '`←` `↑` `→` `↓`, avec `Maj`', also: 'bouger flèches' },
      can.board && { label: 'Agrandir ou réduire', keys: '`Mod` + `Alt` + `Maj` + `+` ou `−`', also: 'taille redimensionner' },
      { label: 'Grouper', keys: '`Mod` + `G`' },
      { label: 'Dissocier', keys: '`Mod` + `Maj` + `G`', also: 'grouper dégrouper' },
      can.board && { label: 'Mettre au premier plan', keys: '`Mod` + `]` ou `Mod` + `Maj` + `↑`', also: 'devant ordre' },
      can.board && { label: 'Mettre à l’arrière-plan', keys: '`Mod` + `[` ou `Mod` + `Maj` + `↓`', also: 'derrière ordre' },
      can.board && { label: 'Ajouter ou modifier un lien', keys: '`Mod` + `Alt` + `K`', also: 'url adresse' },
      can.lock && { label: 'Verrouiller ou déverrouiller', keys: '`Mod` + `Maj` + `L`', also: 'bloquer cadenas' },
      can.animatorLock && { label: 'Verrou d’animateur', keys: '`Mod` + `Maj` + `S`', also: 'bloquer cadenas animation' },
      can.clearNotes && { label: 'Vider les post-it sélectionnés', keys: '`Mod` + `Retour arrière`', also: 'effacer texte' },
      { label: 'Supprimer', keys: '`Suppr` ou `Retour arrière`', also: 'effacer' },
    ]) },
    { id: 'view', title: 'Se déplacer et zoomer', shortcuts: listed([
      ...(!can.move ? [] : [
        { label: 'Zoomer, dézoomer', keys: '`+` ou `−`, ou `Mod` + molette', also: 'agrandir réduire loupe' },
        { label: 'Voir tout le contenu', keys: '`0` ou `Alt` + `1`', also: 'ajuster cadrer' },
        select && { label: 'Voir la sélection de près', keys: '`Alt` + `2`', also: 'ajuster cadrer' },
        { label: 'Revenir à 100 %', keys: '`Mod` + `Alt` + `0`', also: 'taille réelle' },
        { label: 'Zoomer sur un point ou une zone', keys: 'Maintenir `Z`, puis cliquer ou glisser', also: 'loupe cadrer' },
        { label: 'Dézoomer depuis un point ou une zone', keys: 'Maintenir `Alt` + `Z`, puis cliquer ou glisser', also: 'loupe' },
        { label: 'Déplacer la vue à la souris', keys: 'Maintenir `Espace` et glisser', also: 'main' },
        can.board && { label: can.edit ? 'Déplacer la vue, sans rien de sélectionné' : 'Déplacer la vue', keys: '`←` `↑` `→` `↓`, plus vite avec `Maj`', also: 'flèches' },
      ]),
      can.board && { label: 'Masquer ou afficher les commentaires', keys: '`Maj` + `C`', also: 'pastille bulle cacher' },
      can.board && { label: 'Mode concentration : moins de barres', keys: '`Maj` + `F`', also: 'focus cacher masquer outils' },
      { label: 'Regarder un objet de près', keys: 'Maintenir `X` et survoler', also: 'agrandir loupe lire' },
    ]) },
    { id: 'present', title: 'Présenter', shortcuts: !can.present ? [] : [
      { label: 'Étape suivante ou précédente', keys: '`→` ou `←`, `↓` ou `↑`, `Page suiv.` ou `Page préc.`', also: 'zone diapositive avancer reculer télécommande' },
      { label: 'Première ou dernière étape', keys: '`Origine` ou `Fin`', also: 'zone' },
      { label: 'Quitter la présentation', keys: '`Échap`, deux fois en plein écran' },
    ] },
    { id: 'reader', title: 'Au clavier et avec un lecteur d’écran', shortcuts: listed(!can.board ? [] : [
      { label: 'Revenir au tableau', keys: '`Alt` + `=`', also: 'canevas' },
      { label: 'Objet suivant ou précédent', keys: '`Alt` + `→` ou `←`', also: 'parcourir' },
      { label: 'Premier ou dernier objet', keys: '`Alt` + `Origine` ou `Fin`', also: 'parcourir' },
      { label: 'Ne parcourir qu’un type d’objet', keys: '`Alt` + `↓` ou `↑`, puis `Échap` pour tous', also: 'choisir famille' },
      { label: 'Changer l’ordre de lecture', keys: '`Alt` + `R`' },
      !can.notesOnly && { label: 'Entrer dans une zone ou un groupe', keys: '`Alt` + `H`' },
      !can.notesOnly && { label: 'En sortir', keys: '`Alt` + `Maj` + `H`', also: 'zone groupe' },
      !can.notesOnly && { label: 'Parcourir à plat ou par niveau', keys: '`Alt` + `N`' },
      { label: 'Dire l’objet sélectionné', keys: '`Alt` + `D`', also: 'annoncer' },
      { label: 'Dire tout son texte', keys: '`Alt` + `C`', also: 'annoncer contenu' },
      { label: 'Résumer le tableau', keys: '`Alt` + `I`', also: 'annoncer nombre' },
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
