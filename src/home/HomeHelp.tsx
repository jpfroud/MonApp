import { Dialog } from '../ui';

const topics = [
  ['Créer', '« Nouveau tableau » demande un nom et un emplacement. La flèche à côté ouvre les salons et les imports.'],
  ['Retrouver', 'La recherche du haut propose les tableaux et les salons. Entrée cherche aussi dans les textes et les commentaires.'],
  ['Ranger', 'L’étoile garde un tableau dans Favoris. Un salon réunit les tableaux d’une équipe et leurs accès.'],
  ['Partager', 'Ouvrez le menu ⋮ d’un tableau pour gérer ses accès, le copier, le déplacer ou l’archiver.'],
  ['Sélectionner', 'Ctrl ou ⌘ et clic ajoute un tableau à la sélection, Maj et clic prend tout l’intervalle, Échap la quitte.'],
];

export default function HomeHelp({ restoreFocus, close }: { restoreFocus: HTMLElement | null; close: () => void }) {
  return <Dialog title="Aide" icon="spark" restoreFocus={restoreFocus} onClose={close}>
    <dl className="home-help">{topics.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
    <p className="field-hint">Dans un tableau, le menu Aide donne la liste des raccourcis clavier.</p>
    <div className="dialog-actions"><button type="button" className="button button-primary" onClick={close}>Terminé</button></div>
  </Dialog>;
}
