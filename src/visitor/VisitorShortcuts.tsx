import { Dialog } from '../ui';
import type { VisitorEditing } from './use-visitor-edits';
import { t, tc } from '../i18n/text.ts';

type Shortcut = [label: string, key: string];

/** Raccourcis réellement ouverts à l’invité : ceux de l’animation, du verrou et de l’export n’y figurent pas. */
export default function VisitorShortcuts({ tools, comments, close }: { tools: VisitorEditing['tools']; comments: boolean; close: () => void }) {
  const groups: [title: string, shortcuts: Shortcut[]][] = [
    [t('Outils'), [[t('Sélection'), 'V'], [t('Déplacer la vue'), 'H'],
      ...(tools?.sticky ? [[t('Post-it'), 'N']] satisfies Shortcut[] : []), ...(tools?.text ? [[t('Texte'), 'T']] satisfies Shortcut[] : []),
      ...(comments ? [[t('Commentaire'), 'C']] satisfies Shortcut[] : []),
      ...(tools?.tables ? [[t('Zone'), 'F']] satisfies Shortcut[] : []),
      ...(tools?.shapes ? [[t('Rectangle'), 'R'], [t('Ellipse'), 'O'], [t('Connecteur'), 'L']] satisfies Shortcut[] : []),
      ...(tools?.drawing ? [[t('Dessiner'), 'P'], [t('Alterner le crayon et la sélection'), 'D'], [t('Gomme'), 'E']] satisfies Shortcut[] : [])]],
    ...(tools ? [[t('Ajouter'), [
      ...(tools.sticky ? [[t('Ajouter un post-it carré'), t('Ctrl + Alt + N')], [t('Ajouter un post-it large'), t('Ctrl + Alt + M')], [t('Ajouter un post-it rond'), t('Ctrl + Alt + X')]] satisfies Shortcut[] : []),
      ...(tools.text ? [[t('Ajouter un titre'), t('Ctrl + Alt + H')], [t('Ajouter un paragraphe'), t('Ctrl + Alt + T')]] satisfies Shortcut[] : []),
      ...(tools.shapes ? [[t('Ajouter un rectangle'), t('Ctrl + Alt + R')], [t('Ajouter une ellipse'), t('Ctrl + Alt + O')], [tc('trait', 'Ajouter une ligne'), t('Ctrl + Alt + L')]] satisfies Shortcut[] : []),
      ...(tools.images ? [[t('Importer une image'), t('Ctrl + Alt + U')]] satisfies Shortcut[] : [])]] satisfies [string, Shortcut[]],
    [t('Modifier'), [[tc('geste', 'Annuler'), t('Ctrl / ⌘ + Z')], [t('Rétablir'), t('Ctrl / ⌘ + Maj + Z')], [t('Copier, couper et coller'), t('Ctrl / ⌘ + C, X, V')],
      [t('Dupliquer la sélection'), t('Ctrl / ⌘ + D')], [t('Mettre la sélection au premier plan'), t('Ctrl / ⌘ + ]')], [t('Mettre la sélection à l’arrière-plan'), t('Ctrl / ⌘ + [')],
      [t('Avancer ou reculer la sélection sans crochets'), t('Ctrl / ⌘ + Maj + ↑ / ↓')], [t('Supprimer la sélection'), t('Suppr')]]] satisfies [string, Shortcut[]]] : []),
    [t('Sélectionner'), [[t('Rechercher dans le tableau'), t('Ctrl / ⌘ + F')], [t('Sélectionner les objets déverrouillés'), t('Ctrl / ⌘ + A')], [t('Ajouter ou retirer un objet'), t('Ctrl / ⌘ ou Maj + clic')],
      [t('Ouvrir les actions contextuelles du canevas'), t('Ctrl / ⌘ + Entrée ou Maj + F10')]]],
    [t('Se déplacer et zoomer'), [[t('Mode concentration : moins de barres'), t('Maj + F')], [t('Ajuster au contenu'), t('0 ou Alt + 1')], [t('Ajuster à la sélection'), t('Alt + 2')], [t('Revenir à la taille réelle'), t('Ctrl / ⌘ + Alt + 0, au pavé numérique en AZERTY')],
      [t('Zoomer'), t('+ ou −')], [t('Déplacer la vue sans objet modifiable sélectionné'), t('Flèches, plus vite avec Maj')], [t('Déplacer la vue pendant l’édition'), t('Maintenir Espace et glisser')]]],
    [t('Parcourir au clavier et avec un lecteur d’écran'), [[t('Revenir au canevas'), t('Alt + =')], [t('Parcourir les objets du canevas'), t('Alt + ← / →')],
      [t('Sélectionner le premier ou le dernier objet'), t('Alt + Origine / Fin')], [t('Ne parcourir qu’un type d’objet'), t('Alt + ↓ / ↑, puis Échap pour tous')],
      [t('Dire l’objet sélectionné'), t('Alt + D')], [t('Lire tout son texte'), t('Alt + C')]]],
  ];
  return <Dialog title={t('Raccourcis clavier')} icon="keyboard" onClose={close}>{groups.map(([title, shortcuts]) => <section key={title} className="shortcut-group">
    <h3>{title}</h3>
    <dl className="shortcut-list">{shortcuts.map(([label, key]) => <div key={label}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
  </section>)}</Dialog>;
}
