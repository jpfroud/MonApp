import { Bell, Bike, Bird, Bug, CassetteTape, Cat, Compass, Disc3, Dog, Drum, Fish, Globe, Guitar, Headphones, KeyboardMusic, Luggage, Map as MapIcon, Mic, Mountain, Music,
  Origami, Piano, Plane, Rabbit, Radio, Rat, Sailboat, Shell, Ship, Snail, Speaker, Squirrel, Tent, TrainFront, TreePalm, Turtle, type LucideIcon } from 'lucide-react';
import { createContext, use, type CSSProperties } from 'react';
import { cleanVisitorName, visitorAnimals, visitorPlace, type VisitorAnimal, type VisitorTheme } from '../../server/visitor-identity.mjs';
import { Avatar } from '../ui';
import './visitor-avatar.css';
import { t } from '../i18n/text.ts';

export { cleanVisitorName, visitorNameLimit, type VisitorAnimal } from '../../server/visitor-identity.mjs';
export { markedName, visitorName } from './visitor-names.ts';

/** Dessins de chaque thème, dans l’ordre des noms de `visitorThemes`. */
const drawings: Record<VisitorTheme, readonly LucideIcon[]> = {
  animals: [Bird, Bug, Cat, Dog, Fish, Origami, Rabbit, Rat, Shell, Snail, Squirrel, Turtle],
  music: [Guitar, Piano, Drum, Mic, Headphones, Music, Disc3, Radio, Speaker, CassetteTape, KeyboardMusic, Bell],
  travel: [Plane, Ship, TrainFront, Tent, Mountain, Compass, MapIcon, TreePalm, Sailboat, Bike, Luggage, Globe],
};
/** Thème choisi dans les réglages du tableau. */
export const VisitorThemeContext = createContext<VisitorTheme>('animals');
const animals = Object.keys(visitorAnimals) as VisitorAnimal[];
export type VisitorIdentity = { name: string; animal: VisitorAnimal; /** Choisi par la personne, même vide : rien ne le remplace. */ named?: boolean };
const storageKey = 'canevif-visiteur';

/** Le nom est gardé dans cet onglet : il ne suit ni le lien, ni la personne, d’une visite à l’autre. */
export function readVisitorIdentity(): VisitorIdentity {
  const picked = animals[crypto.getRandomValues(new Uint32Array(1))[0] % animals.length];
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null');
    if (saved && typeof saved === 'object' && 'name' in saved && 'animal' in saved && typeof saved.name === 'string') {
      const animal = animals.find(name => name === saved.animal);
      if (animal) return { name: cleanVisitorName(saved.name), animal, named: true };
    }
  } catch { /* Stockage fermé : l’identité vit le temps de la page. */ }
  return { name: '', animal: picked };
}

export function saveVisitorIdentity(identity: VisitorIdentity) {
  try { window.sessionStorage.setItem(storageKey, JSON.stringify(identity)); }
  catch { /* Stockage fermé : rien à conserver. */ }
}

/** Un thème que cette page ne connaît pas encore se montre en animaux. */
export const knownTheme = (theme: VisitorTheme | undefined): VisitorTheme => theme && Object.hasOwn(drawings, theme) ? theme : 'animals';

/** `color` : la couleur de son curseur, quand les autres voient cet avatar. */
export function VisitorAvatar({ animal, color, size }: { animal: VisitorAnimal; color?: string; size?: 'small' | 'large' }) {
  const Animal = drawings[use(VisitorThemeContext)][visitorPlace(animal)];
  return <span className="visitor-avatar" data-animal={animal} data-size={size} aria-hidden="true"
    style={color ? { '--visitor-color': color } as CSSProperties : undefined}>
    <Animal size={size === 'large' ? 30 : size === 'small' ? 15 : 18}/>
  </span>;
}

export type AvatarPerson = { name: string; color?: string; animal?: VisitorAnimal };
/** Ce que chacun lit sous le nom d’une personne venue sans compte. */
export const visitorAbility = { title: t('Visiteur'), detail: t('Venu par le lien visiteur, sans compte') };

/** Des initiales pour un membre, un animal pour qui vient sans compte. */
export function PersonAvatar({ name, color, animal, small }: AvatarPerson & { small?: boolean }) {
  return animal ? <VisitorAvatar animal={animal} color={color} size={small ? 'small' : undefined}/> : <Avatar name={name} color={color} small={small} decorative/>;
}
