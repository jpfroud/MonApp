import { Dialog } from '../ui';
import type { VisitorEditing } from './use-visitor-edits';

type Shortcut = [label: string, key: string];

/** Raccourcis réellement ouverts à l’invité : ceux de l’animation, du verrou et de l’export n’y figurent pas. */
export default function VisitorShortcuts({ tools, close }: { tools: VisitorEditing['tools']; close: () => void }) {
  const groups: [title: string, shortcuts: Shortcut[]][] = [
    ['Outils', [['Sélection', 'V'], ['Déplacer la vue', 'H'],
      ...(tools?.sticky ? [['Post-it', 'N']] satisfies Shortcut[] : []), ...(tools?.text ? [['Texte', 'T']] satisfies Shortcut[] : []),
      ...(tools?.tables ? [['Zone', 'F']] satisfies Shortcut[] : []),
      ...(tools?.shapes ? [['Rectangle', 'R'], ['Ellipse', 'O'], ['Connecteur', 'L']] satisfies Shortcut[] : []),
      ...(tools?.drawing ? [['Dessiner', 'P'], ['Alterner le crayon et la sélection', 'D'], ['Gomme', 'E']] satisfies Shortcut[] : [])]],
    ...(tools ? [['Ajouter', [
      ...(tools.sticky ? [['Ajouter un post-it carré', 'Ctrl + Alt + N'], ['Ajouter un post-it large', 'Ctrl + Alt + M'], ['Ajouter un post-it rond', 'Ctrl + Alt + X']] satisfies Shortcut[] : []),
      ...(tools.text ? [['Ajouter un titre', 'Ctrl + Alt + H'], ['Ajouter un paragraphe', 'Ctrl + Alt + T']] satisfies Shortcut[] : []),
      ...(tools.shapes ? [['Ajouter un rectangle', 'Ctrl + Alt + R'], ['Ajouter une ellipse', 'Ctrl + Alt + O'], ['Ajouter une ligne', 'Ctrl + Alt + L']] satisfies Shortcut[] : []),
      ...(tools.images ? [['Importer une image', 'Ctrl + Alt + U']] satisfies Shortcut[] : [])]] satisfies [string, Shortcut[]],
    ['Modifier', [['Annuler', 'Ctrl / ⌘ + Z'], ['Rétablir', 'Ctrl / ⌘ + Maj + Z'], ['Copier, couper et coller', 'Ctrl / ⌘ + C, X, V'],
      ['Dupliquer la sélection', 'Ctrl / ⌘ + D'], ['Mettre la sélection au premier plan', 'Ctrl / ⌘ + ]'], ['Mettre la sélection à l’arrière-plan', 'Ctrl / ⌘ + ['],
      ['Supprimer la sélection', 'Suppr']]] satisfies [string, Shortcut[]]] : []),
    ['Sélectionner', [['Sélectionner les objets déverrouillés', 'Ctrl / ⌘ + A'], ['Ajouter ou retirer un objet', 'Ctrl / ⌘ ou Maj + clic'],
      ['Ouvrir les actions contextuelles du canevas', 'Ctrl / ⌘ + Entrée ou Maj + F10']]],
    ['Se déplacer et zoomer', [['Mode concentration : moins de barres', 'Maj + F'], ['Ajuster au contenu', '0 ou Alt + 1'], ['Ajuster à la sélection', 'Alt + 2'], ['Revenir à la taille réelle', 'Ctrl / ⌘ + Alt + 0'],
      ['Zoomer', '+ ou −'], ['Déplacer la vue sans objet modifiable sélectionné', 'Flèches, plus vite avec Maj'], ['Déplacer la vue pendant l’édition', 'Maintenir Espace et glisser']]],
    ['Parcourir au clavier et avec un lecteur d’écran', [['Revenir au canevas', 'Alt + ='], ['Parcourir les objets du canevas', 'Alt + ← / →'],
      ['Sélectionner le premier ou le dernier objet', 'Alt + Origine / Fin']]],
  ];
  return <Dialog title="Raccourcis clavier" icon="keyboard" onClose={close}>{groups.map(([title, shortcuts]) => <section key={title} className="shortcut-group">
    <h3>{title}</h3>
    <dl className="shortcut-list">{shortcuts.map(([label, key]) => <div key={label}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
  </section>)}</Dialog>;
}
