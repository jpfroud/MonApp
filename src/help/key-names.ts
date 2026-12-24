import { foldSearch } from '../board-panels/fold-search';

export const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/iu.test(navigator.platform);

const macKeys: Record<string, string> = { Mod: '⌘', Alt: 'Option' };

/** Nom d’une touche sur cet ordinateur. `Mod` est Ctrl, ou ⌘ sur un Mac. */
export const keyName = (key: string, onMac: boolean) => (onMac ? macKeys[key] : key === 'Mod' ? 'Ctrl' : undefined) ?? key;

/** Autres noms qu’on tape pour chercher une touche. */
// hors traduction : mots cherchés, traités avec la tranche « aide ».
const spokenKeys: Record<string, string> = { '⌘': 'cmd commande', Option: 'alt', Maj: 'shift', Échap: 'esc', Entrée: 'enter', Suppr: 'del',
  'Retour arrière': 'backspace', '←': 'gauche', '→': 'droite', '↑': 'haut', '↓': 'bas', '−': '-' };

/** Les touches d’un texte, entre accents graves, sous tous les noms qu’on peut taper. */
export const keyWords = (text: string, onMac: boolean) => text.split('`').filter((_, index) => index % 2).map(key => keyName(key, onMac))
  .flatMap(name => foldSearch(`${name} ${spokenKeys[name] ?? ''}`).split(' ')).filter(Boolean);
