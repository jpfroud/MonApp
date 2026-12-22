import type { StepId, StepPlace } from './first-steps';

/** Ce que la personne voit et peut faire : une phrase ne promet jamais un bouton absent. */
export type StepContext = {
  owner: boolean;
  /** Le propriétaire peut donner accès par e-mail ; sinon, il invite par un lien. */
  grants: boolean;
  shapes: boolean;
  images: boolean;
  icons: boolean;
  touch: boolean;
  compact: boolean;
};

export function stepTitle(step: StepPlace, { shapes, images }: Pick<StepContext, 'shapes' | 'images'>) {
  switch (step) {
    case 'name': return 'Nommez le tableau';
    case 'note': return 'Posez un post-it';
    case 'shape': return shapes && images ? 'Ajoutez une forme ou une image' : shapes ? 'Ajoutez une forme' : 'Ajoutez une image';
    case 'move': return 'Déplacez-vous, zoomez';
    case 'share': return 'Invitez les autres';
    case 'end': return 'À vous de jouer';
  }
}

export const praises: Record<StepId, string> = {
  name: 'Le tableau a son nom',
  note: 'Premier post-it posé',
  shape: 'Le tableau prend forme',
  move: 'Vous savez vous repérer',
  share: 'Le partage, c’est ici',
};

const live = 'Chacun voit le tableau changer en direct.';

function sentence(step: StepPlace, { owner, grants, shapes, images, icons, touch, compact }: StepContext, panel?: string | null) {
  switch (step) {
    case 'name': return `${touch ? 'Touchez le nom, écrivez, puis validez' : 'Cliquez sur le nom, écrivez, puis Entrée'} : c’est lui que vous chercherez dans vos tableaux.`;
    case 'note':
      if (panel === 'sticky') return `Faites glisser une couleur sur le tableau, ou ${touch ? 'touchez-la' : 'cliquez dessus'} : la note se pose au milieu, prête à écrire.`;
      if (compact) return `${touch ? 'Touchez' : 'Cliquez sur'} ce bouton et écrivez. Une idée par post-it : ils se rangent mieux ensuite.`;
      return `Faites glisser ce bouton sur le tableau, ou ${touch ? 'touchez-le' : 'cliquez dessus'} pour choisir une couleur. ${
        touch ? 'Une idée par post-it : ils se rangent mieux ensuite.' : 'Plus vite encore : un double-clic dans le vide.'}`;
    case 'shape': {
      if (panel === 'shapes') return `Faites glisser une forme sur le tableau, ou ${touch ? 'touchez-la' : 'cliquez dessus'}. Une flèche se trace ensuite d’un objet à l’autre.`;
      const drop = touch ? '' : ' Une image se dépose aussi depuis votre ordinateur.';
      if (!images) return 'Les formes et les flèches sont ici. Une flèche relie deux objets et les suit quand ils bougent.';
      if (compact) return `${shapes ? 'Les formes et les flèches sont ici. L’appareil photo ajoute' : 'Ce bouton ajoute'} une image, les trois points ouvrent le reste.`;
      return `${shapes ? `Les formes et les flèches sont ici, ${icons ? 'les icônes et ' : ''}les images juste à côté.`
        : `Les images sont ici${icons ? ', les icônes juste à côté' : ''}.`}${drop}`;
    }
    case 'move': return touch ? 'Deux doigts font glisser le tableau et règlent le zoom. Le premier bouton montre tout d’un coup.'
      : 'Gardez Espace enfoncé et faites glisser. Zoomez avec la molette ou ces boutons ; le premier montre tout d’un coup.';
    case 'share': return owner ? `${grants ? 'Donnez accès par e-mail ou par lien' : 'Invitez par un lien'}, et choisissez qui peut modifier. ${live}`
      : `Copiez le lien du tableau et voyez qui y a accès. ${live}`;
    case 'end': return `Ce guide, la documentation et les raccourcis vous attendent ici, dans ${compact ? 'la rubrique Aide' : 'l’Aide'}.`;
  }
}

/** `panel` est le panneau d’outil ouvert : la phrase parle alors de ce qu’il contient. */
export function stepText(step: StepPlace, context: StepContext, panel?: string | null) {
  // La ponctuation double ne commence jamais une ligne.
  return sentence(step, context, panel).replace(/ (?=[:;?!»])/gu, '\u00a0');
}
