import { foldSearch } from '../board-panels/fold-search';
import { tc } from '../i18n/text.ts';

export const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/iu.test(navigator.platform);

const macKeys: Record<string, string> = { Mod: '⌘', Alt: 'Option' };

/** Nom d’une touche sur cet ordinateur. `Mod` est Ctrl, ou ⌘ sur un Mac. */
export const keyName = (key: string, onMac: boolean) => (onMac ? macKeys[key] : key === 'Mod' ? 'Ctrl' : undefined) ?? key;

/** Autres noms qu’on tape pour chercher une touche. */
const spokenKeys: Record<string, string> = { '⌘': tc('touche cherchée', 'cmd commande'), Option: 'alt', [tc('touche', 'Maj')]: tc('touche cherchée', 'shift'),
  [tc('touche', 'Échap')]: tc('touche cherchée', 'esc'), [tc('touche', 'Entrée')]: tc('touche cherchée', 'enter'), [tc('touche', 'Suppr')]: tc('touche cherchée', 'del'),
  [tc('touche', 'Retour arrière')]: tc('touche cherchée', 'backspace'), '←': tc('touche cherchée', 'gauche'), '→': tc('touche cherchée', 'droite'),
  '↑': tc('touche cherchée', 'haut'), '↓': tc('touche cherchée', 'bas'), '−': '-' };

/** Les touches d’un texte, entre accents graves, sous tous les noms qu’on peut taper. */
export const keyWords = (text: string, onMac: boolean) => text.split('`').filter((_, index) => index % 2).map(key => keyName(key, onMac))
  .flatMap(name => foldSearch(`${name} ${spokenKeys[name] ?? ''}`).split(' ')).filter(Boolean);
