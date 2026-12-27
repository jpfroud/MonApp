import type { StepId, StepPlace } from './first-steps';
import { t } from '../i18n/text.ts';

/** Ce que la personne voit et peut faire : une phrase ne promet jamais un bouton absent. */
export type StepContext = {
  owner: boolean;
  shapes: boolean;
  images: boolean;
  icons: boolean;
  touch: boolean;
  compact: boolean;
};

export function stepTitle(step: StepPlace, { shapes, images }: Pick<StepContext, 'shapes' | 'images'>) {
  switch (step) {
    case 'name': return t('Nommez le tableau');
    case 'note': return t('Posez un post-it');
    case 'shape': return shapes && images ? t('Ajoutez une forme ou une image') : shapes ? t('Ajoutez une forme') : t('Ajoutez une image');
    case 'move': return t('Déplacez-vous, zoomez');
    case 'share': return t('Invitez les autres');
    case 'end': return t('À vous de jouer');
  }
}

export const praises: Record<StepId, string> = {
  name: t('Le tableau a son nom'),
  note: t('Premier post-it posé'),
  shape: t('Le tableau prend forme'),
  move: t('Vous savez vous repérer'),
  share: t('Le partage, c’est ici'),
};

function sentence(step: StepPlace, { owner, shapes, images, icons, touch, compact }: StepContext, panel?: string | null) {
  switch (step) {
    case 'name': return touch ? t('Touchez le nom, écrivez, puis validez : c’est lui que vous chercherez dans vos tableaux.')
      : t('Cliquez sur le nom, écrivez, puis Entrée : c’est lui que vous chercherez dans vos tableaux.');
    case 'note':
      if (panel === 'sticky') return touch ? t('Faites glisser une couleur sur le tableau, ou touchez-la : le post-it se pose au milieu, prêt à écrire.')
        : t('Faites glisser une couleur sur le tableau, ou cliquez dessus : le post-it se pose au milieu, prêt à écrire.');
      if (compact) return touch ? t('Touchez ce bouton et écrivez. Une idée par post-it : ils se rangent mieux ensuite.')
        : t('Cliquez sur ce bouton et écrivez. Une idée par post-it : ils se rangent mieux ensuite.');
      return touch ? t('Faites glisser ce bouton sur le tableau, ou touchez-le pour choisir une couleur. Une idée par post-it : ils se rangent mieux ensuite.')
        : t('Faites glisser ce bouton sur le tableau, ou cliquez dessus pour choisir une couleur. Plus vite encore : un double-clic dans le vide.');
    case 'shape': {
      if (panel === 'shapes') return touch ? t('Faites glisser une forme sur le tableau, ou touchez-la. Une flèche se trace ensuite d’un objet à l’autre.')
        : t('Faites glisser une forme sur le tableau, ou cliquez dessus. Une flèche se trace ensuite d’un objet à l’autre.');
      if (!images) return t('Les formes et les flèches sont ici. Une flèche relie deux objets et les suit quand ils bougent.');
      if (compact) return shapes ? t('Les formes et les flèches sont ici. L’appareil photo ajoute une image, les trois points ouvrent le reste.')
        : t('Ce bouton ajoute une image, les trois points ouvrent le reste.');
      const places = shapes ? icons ? t('Les formes et les flèches sont ici, les icônes et les images juste à côté.') : t('Les formes et les flèches sont ici, les images juste à côté.')
        : icons ? t('Les images sont ici, les icônes juste à côté.') : t('Les images sont ici.');
      return touch ? places : `${places} ${t('Une image se dépose aussi depuis votre ordinateur.')}`;
    }
    case 'move': return touch ? t('Deux doigts font glisser le tableau et règlent le zoom. Le premier bouton montre tout d’un coup.')
      : t('Gardez Espace enfoncé et faites glisser. Zoomez avec la molette ou ces boutons ; le premier montre tout d’un coup.');
    case 'share': return owner ? t('Donnez une adresse et choisissez ce que la personne pourra faire. Chacun voit le tableau changer en direct.')
      : t('Copiez le lien du tableau et voyez qui y a accès. Chacun voit le tableau changer en direct.');
    case 'end': return compact ? t('Ce guide, la documentation et les raccourcis vous attendent ici, dans la rubrique Aide.')
      : t('Ce guide, la documentation et les raccourcis vous attendent ici, dans l’Aide.');
  }
}

/** `panel` est le panneau d’outil ouvert : la phrase parle alors de ce qu’il contient. */
export function stepText(step: StepPlace, context: StepContext, panel?: string | null) {
  // La ponctuation double ne commence jamais une ligne.
  return sentence(step, context, panel).replace(/ (?=[:;?!»])/gu, '\u00a0');
}
