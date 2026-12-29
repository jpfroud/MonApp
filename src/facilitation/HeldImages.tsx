import './held-images.css';
import type { BoardObject } from '../model';
import { Icon } from '../ui';
import { heldKind } from './held-images';
import { plural, t } from '../i18n/text.ts';

/** À la fin d’une manche : rien ne se pose sans que la personne le demande ici. */
export default function HeldImages({ objects, waiting, place, copy, drop }: { objects: readonly BoardObject[]; waiting: boolean; place?: () => void;
  /** Refusés par le tableau, sans droit de les y reposer : leur auteur peut encore les emporter. */
  copy?: () => void; drop: () => void }) {
  const kind = heldKind(objects);
  const count = objects.length;
  if (copy) return <div className="board-attention held-images">
    <Icon name={kind === 'drawing' ? 'edit' : 'image'} size={16}/>
    <span role="status">{plural(count, 'Un objet dessiné ou importé n’a pas été enregistré. Copiez-le pour le coller sur un autre tableau.', '{count} objets dessinés ou importés n’ont pas été enregistrés. Copiez-les pour les coller sur un autre tableau.', { count })}</span>
    <button type="button" className="button button-primary" onClick={copy}>{plural(count, 'Copier l’objet', 'Copier les objets')}</button>
    <button type="button" className="button button-secondary" onClick={drop}>{t('Abandonner')}</button>
  </div>;
  if (kind === 'drawing') return <div className="board-attention held-images">
    <Icon name="edit" size={16}/>
    <span role="status">{waiting ? plural(count, 'Votre dessin n’a pas été confirmé. Il attend la fin du mode privé.', 'Vos {count} dessins n’ont pas été confirmés. Ils attendent la fin du mode privé.', { count })
      : plural(count, 'Votre dessin n’a pas été confirmé. Regardez le tableau avant de le reposer. Reposé, il portera votre nom.', 'Vos {count} dessins n’ont pas été confirmés. Regardez le tableau avant de les reposer. Reposés, ils porteront votre nom.', { count })}</span>
    {place && <button type="button" className="button button-primary" onClick={place}>{plural(count, 'Poser mon dessin', 'Poser mes dessins')}</button>}
    <button type="button" className="button button-secondary" onClick={drop}>{t('Abandonner')}</button>
  </div>;
  return <div className="board-attention held-images">
    <Icon name={kind === 'table' ? 'panel' : 'image'} size={16}/>
    <span role="status">{waiting
      ? kind === 'image' ? plural(count, 'Votre image attend la fin du mode privé.', 'Vos {count} images attendent la fin du mode privé.', { count })
        : kind === 'table' ? plural(count, 'Votre tableau attend la fin du mode privé.', 'Vos {count} tableaux attendent la fin du mode privé.', { count })
          : t('Vos {count} objets attendent la fin du mode privé.', { count })
      : kind === 'image' ? plural(count, 'Votre image attendait la fin du mode privé.', 'Vos {count} images attendaient la fin du mode privé.', { count })
        : kind === 'table' ? plural(count, 'Votre tableau attendait la fin du mode privé.', 'Vos {count} tableaux attendaient la fin du mode privé.', { count })
          : t('Vos {count} objets attendaient la fin du mode privé.', { count })}</span>
    {place && <button type="button" className="button button-primary" onClick={place}>{kind === 'image' ? plural(count, 'Poser mon image', 'Poser mes images')
      : kind === 'table' ? plural(count, 'Poser mon tableau', 'Poser mes tableaux') : t('Poser mes objets')}</button>}
    <button type="button" className="button button-secondary" onClick={drop}>{t('Abandonner')}</button>
  </div>;
}
