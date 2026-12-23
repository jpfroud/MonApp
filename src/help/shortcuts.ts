import { foldSearch } from '../board-panels/fold-search';

/** Ce que la personne peut faire en ce moment : la liste n’annonce que ce qui marche pour elle. */
export type ShortcutRights = {
  edit: boolean;
  /** Mode privé : seuls des post-it se posent. */
  notesOnly: boolean;
  copy: boolean;
  /** Style, copie tirée à la souris, verrou et vidage demandent le tableau en direct, hors mode privé. */
  style: boolean;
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
  pen: 'dessiner stylo', eraser: 'effacer', frame: 'cadre', text: 'écrire',
};

/** `tools` sont les outils que cette personne peut armer, dans l’ordre de la barre. */
export function shortcutSections(can: ShortcutRights, tools: readonly ShortcutTool[]): ShortcutSection[] {
  const add = can.edit && !can.notesOnly;
  const sections: ShortcutSection[] = [
    { id: 'general', title: 'Général', shortcuts: listed([
      { label: 'Trouver une action et la lancer', keys: '`Mod` + `/` ou `Mod` + `K`', also: 'commande palette' },
      { label: 'Rechercher un objet', keys: '`Mod` + `F`', also: 'chercher trouver texte' },
      can.copy && { label: 'Exporter le tableau', keys: '`Mod` + `E`', also: 'télécharger pdf image' },
      can.chat && { label: 'Écrire à côté de son curseur', keys: '`,`', also: 'discuter message bulle' },
      { label: 'Ouvrir ou fermer cette liste', keys: '`?`', also: 'raccourcis aide' },
      { label: 'Fermer, désélectionner', keys: '`Échap`', also: 'quitter annuler' },
    ]) },
    { id: 'tools', title: 'Outils', hint: can.edit ? 'Avec un post-it, une forme ou un texte sélectionné, une lettre s’écrit dedans au lieu de changer d’outil.' : undefined,
      shortcuts: listed([
        ...tools.map(({ id, label, shortcut }) => shortcut !== undefined && { label, keys: `\`${shortcut}\``, also: toolWords[id] }),
        { label: 'Passer de la flèche à la main, et retour', keys: '`Alt` + `M`' },
        add && can.drawing && { label: 'Passer de la flèche au crayon, et retour', keys: '`D`', also: 'dessiner stylo' },
        can.laser && { label: 'Pointer au laser', keys: 'Maintenir `H` et survoler', also: 'montrer' },
      ]) },
    { id: 'add', title: 'Ajouter', shortcuts: listed([
      can.edit && can.notes && { label: 'Post-it à l’endroit voulu', keys: 'Double-clic dans le vide', also: 'note' },
      can.edit && can.notes && { label: 'Post-it carré', keys: '`Ctrl` + `Alt` + `N`', also: 'note' },
      can.edit && can.notes && { label: 'Post-it large', keys: '`Ctrl` + `Alt` + `M`', also: 'note rectangle' },
      can.edit && can.notes && { label: 'Post-it rond', keys: '`Ctrl` + `Alt` + `X`', also: 'note' },
      add && can.text && { label: 'Titre', keys: '`Ctrl` + `Alt` + `H`', also: 'texte' },
      add && can.text && { label: 'Paragraphe', keys: '`Ctrl` + `Alt` + `T`', also: 'texte' },
      add && can.shapes && { label: 'Rectangle', keys: '`Ctrl` + `Alt` + `R`', also: 'forme' },
      add && can.shapes && { label: 'Ellipse', keys: '`Ctrl` + `Alt` + `O`', also: 'forme cercle' },
      add && can.shapes && { label: 'Ligne', keys: '`Ctrl` + `Alt` + `L`', also: 'trait' },
      add && can.shapes && { label: 'Connecteur, sans rien de sélectionné', keys: '`Ctrl` + `Alt` + `C`', also: 'flèche lien relier' },
      add && can.shapes && { label: 'Relier plusieurs objets à la suite', keys: 'Maintenir `C` et glisser', also: 'flèche lien connecteur' },
      add && can.images && { label: 'Image de l’ordinateur', keys: '`Ctrl` + `Alt` + `U`', also: 'photo importer' },
    ]) },
    { id: 'write', title: 'Écrire', shortcuts: listed([
      can.edit && { label: 'Écrire dans l’objet sélectionné', keys: 'La première lettre, ou `Entrée`', also: 'modifier texte' },
      add && { label: 'Gras, italique, souligné', keys: '`Mod` + `B`, `I` ou `U`', also: 'mise en forme' },
      add && { label: 'Commencer une liste', keys: '`-` ou `1.` puis `Espace`', also: 'puces numéros' },
      add && { label: 'Changer le niveau d’une liste', keys: '`Tab` ou `Maj` + `Tab`', also: 'puces retrait' },
      add && can.notes && { label: 'Post-it suivant, hors d’une liste', keys: '`Tab`', also: 'note' },
      add && can.mindMaps && { label: 'Carte mentale : sous-idée', keys: '`Tab`', also: 'branche enfant' },
      add && can.mindMaps && { label: 'Carte mentale : idée au même niveau', keys: '`Entrée`', also: 'branche' },
      can.edit && { label: 'Terminer', keys: '`Échap` ou `Mod` + `Entrée`', also: 'valider finir' },
    ]) },
    { id: 'select', title: 'Sélectionner', shortcuts: listed([
      { label: 'Tout, sauf ce qui est verrouillé', keys: '`Mod` + `A`', also: 'sélectionner tous' },
      { label: 'Tout, verrous compris', keys: '`Mod` + `Maj` + `A`', also: 'sélectionner tous verrouillé' },
      { label: 'Ajouter ou retirer un objet', keys: '`Mod` ou `Maj` + clic', also: 'plusieurs' },
      { label: 'Entourer des objets', keys: '`Mod` ou `Maj` + glisser', also: 'rectangle lasso plusieurs' },
      { label: 'Entourer, verrous compris', keys: '`Mod` + `Maj` + glisser', also: 'rectangle verrouillé' },
      !can.edit && { label: 'Ouvrir un document, un code, un graphique ou une vidéo', keys: '`Entrée`' },
      { label: 'Menu de la sélection ou du tableau', keys: '`Mod` + `Entrée` ou `Maj` + `F10`', also: 'contextuel clic droit' },
    ]) },
    { id: 'edit', title: 'Modifier', shortcuts: listed(!can.edit ? [can.copy && { label: 'Copier la sélection', keys: '`Mod` + `C`' }] : [
      { label: 'Annuler', keys: '`Mod` + `Z`', also: 'défaire revenir' },
      { label: 'Rétablir', keys: '`Mod` + `Maj` + `Z` ou `Mod` + `Y`', also: 'refaire' },
      can.copy ? { label: 'Copier, couper, coller', keys: '`Mod` + `C`, `X` ou `V`' } : { label: 'Coller', keys: '`Mod` + `V`' },
      { label: 'Dupliquer', keys: '`Mod` + `D`', also: 'copie double' },
      can.style && { label: 'Tirer une copie', keys: '`Alt` + glisser', also: 'dupliquer' },
      can.style && { label: 'Copier le style', keys: '`Mod` + `Alt` + `C`', also: 'couleur mise en forme' },
      can.style && { label: 'Appliquer le style', keys: '`Mod` + `Alt` + `V`', also: 'couleur mise en forme' },
      { label: 'Déplacer d’un point, ou de dix', keys: '`←` `↑` `→` `↓`, avec `Maj`', also: 'bouger flèches' },
      { label: 'Agrandir ou réduire', keys: '`Mod` + `Alt` + `Maj` + `+` ou `−`', also: 'taille redimensionner' },
      { label: 'Grouper', keys: '`Mod` + `G`' },
      { label: 'Dissocier', keys: '`Mod` + `Maj` + `G`', also: 'groupe dégrouper' },
      { label: 'Mettre au premier plan', keys: '`Mod` + `]` ou `Mod` + `Maj` + `↑`', also: 'devant ordre' },
      { label: 'Mettre à l’arrière-plan', keys: '`Mod` + `[` ou `Mod` + `Maj` + `↓`', also: 'derrière ordre' },
      { label: 'Ajouter ou modifier un lien', keys: '`Mod` + `Alt` + `K`', also: 'url adresse' },
      can.lock && { label: 'Verrouiller ou déverrouiller', keys: '`Mod` + `Maj` + `L`', also: 'bloquer cadenas' },
      can.animatorLock && { label: 'Verrou d’animateur', keys: '`Mod` + `Maj` + `S`', also: 'bloquer cadenas animation' },
      can.clearNotes && { label: 'Vider les post-it sélectionnés', keys: '`Mod` + `Retour arrière`', also: 'effacer texte' },
      { label: 'Supprimer', keys: '`Suppr` ou `Retour arrière`', also: 'effacer' },
    ]) },
    { id: 'view', title: 'Se déplacer et zoomer', shortcuts: listed([
      { label: 'Zoomer, dézoomer', keys: '`+` ou `−`, ou `Mod` + molette', also: 'agrandir réduire loupe' },
      { label: 'Voir tout le contenu', keys: '`0` ou `Alt` + `1`', also: 'ajuster cadrer' },
      { label: 'Voir la sélection de près', keys: '`Alt` + `2`', also: 'ajuster cadrer' },
      { label: 'Revenir à 100 %', keys: '`Mod` + `Alt` + `0`', also: 'taille réelle' },
      { label: 'Zoomer sur un point ou une zone', keys: 'Maintenir `Z`, puis cliquer ou glisser', also: 'loupe cadrer' },
      { label: 'Dézoomer depuis un point ou une zone', keys: 'Maintenir `Alt` + `Z`, puis cliquer ou glisser', also: 'loupe' },
      { label: 'Déplacer la vue à la souris', keys: 'Maintenir `Espace` et glisser', also: 'main' },
      { label: can.edit ? 'Déplacer la vue, sans rien de sélectionné' : 'Déplacer la vue', keys: '`←` `↑` `→` `↓`, plus vite avec `Maj`', also: 'flèches' },
      { label: 'Regarder un objet de près', keys: 'Maintenir `X` et survoler', also: 'agrandir loupe lire' },
    ]) },
    { id: 'present', title: 'Présenter', shortcuts: [
      { label: 'Zone suivante ou précédente', keys: '`→` ou `←`', also: 'diapositive avancer reculer' },
      { label: 'Première ou dernière zone', keys: '`Origine` ou `Fin`' },
      { label: 'Quitter la présentation', keys: '`Échap`' },
    ] },
    { id: 'reader', title: 'Au clavier et avec un lecteur d’écran', shortcuts: listed([
      { label: 'Revenir au tableau', keys: '`Alt` + `=`', also: 'canevas' },
      { label: 'Objet suivant ou précédent', keys: '`Alt` + `→` ou `←`', also: 'parcourir' },
      { label: 'Premier ou dernier objet', keys: '`Alt` + `Origine` ou `Fin`', also: 'parcourir' },
      { label: 'Type d’objet suivant ou précédent', keys: '`Alt` + `↓` ou `↑`', also: 'parcourir' },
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

const macKeys: Record<string, string> = { Mod: '⌘', Alt: 'Option' };
/** Autres noms qu’on tape pour chercher une touche. */
const spokenKeys: Record<string, string> = { '⌘': 'cmd commande', Option: 'alt', Maj: 'shift', Échap: 'esc', Entrée: 'enter', Suppr: 'del',
  'Retour arrière': 'backspace', '←': 'gauche', '→': 'droite', '↑': 'haut', '↓': 'bas', '−': '-' };

export const keyName = (key: string, mac: boolean) => (mac ? macKeys[key] : key === 'Mod' ? 'Ctrl' : undefined) ?? key;

const keysOf = (keys: string, mac: boolean) => keys.split('`').filter((_, index) => index % 2).map(key => keyName(key, mac));
const keyWords = (keys: string, mac: boolean) => keysOf(keys, mac).flatMap(name => foldSearch(`${name} ${spokenKeys[name] ?? ''}`).split(' ')).filter(Boolean);

/**
 * Un mot se cherche dans l’action, ses synonymes, sa rubrique et ses touches. Une lettre seule, ou à côté d’autres
 * touches comme dans « ctrl d », désigne une touche ; dans « revenir à 100 », elle ne compte pas.
 */
export function findShortcuts(sections: readonly ShortcutSection[], query: string, mac: boolean): ShortcutSection[] {
  const terms = foldSearch(query).split(/[\s+]+/u).filter(Boolean);
  const words = terms.filter(term => term.length > 1);
  const letters = terms.filter(term => term.length === 1);
  const known = new Set(sections.flatMap(({ shortcuts }) => shortcuts.flatMap(({ keys }) => keyWords(keys, mac))));
  const pressed = words.every(word => known.has(word));
  // « + » est à la fois une touche et le signe qui les sépare.
  if (!terms.length && query.trim()) return keep(sections, ({ keys }) => keysOf(keys, mac).includes(query.trim()));
  return keep(sections, ({ label, keys, also = '' }, section) => {
    const names = keyWords(keys, mac);
    const text = foldSearch(`${label} ${also} ${section.title} ${names.join(' ')}`);
    return words.every(word => text.includes(word)) && (!pressed || letters.every(letter => names.includes(letter)));
  });
}

const keep = (sections: readonly ShortcutSection[], match: (shortcut: Shortcut, section: ShortcutSection) => boolean) =>
  sections.map(section => ({ ...section, shortcuts: section.shortcuts.filter(shortcut => match(shortcut, section)) })).filter(({ shortcuts }) => shortcuts.length > 0);
