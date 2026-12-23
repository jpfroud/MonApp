import { Bird, Bug, Cat, Dog, Fish, Origami, Rabbit, Rat, Shell, Snail, Squirrel, Turtle } from 'lucide-react';

/** Animaux de passage : un nom et un dessin pour qui n’en donne pas. */
const animals = {
  bird: ['Merle', Bird], bug: ['Coccinelle', Bug], cat: ['Chat', Cat], dog: ['Chien', Dog], fish: ['Poisson', Fish], crane: ['Grue', Origami],
  rabbit: ['Lapin', Rabbit], rat: ['Souris', Rat], shell: ['Bernard-l’ermite', Shell], snail: ['Escargot', Snail], squirrel: ['Écureuil', Squirrel], turtle: ['Tortue', Turtle],
} as const;
export type VisitorAnimal = keyof typeof animals;
export const visitorAnimals = Object.keys(animals) as VisitorAnimal[];
export const visitorNameLimit = 60;
export type VisitorIdentity = { name: string; animal: VisitorAnimal };
const storageKey = 'canevif-visiteur';

export const visitorName = ({ name, animal }: VisitorIdentity) => name || `${animals[animal][0]} de passage`;

export const cleanVisitorName = (value: string) => value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, visitorNameLimit);

/** Le nom reste dans cet onglet : il ne suit ni le lien, ni la personne, d’une visite à l’autre. */
export function readVisitorIdentity(): VisitorIdentity {
  const picked = visitorAnimals[crypto.getRandomValues(new Uint32Array(1))[0] % visitorAnimals.length];
  try {
    const saved: unknown = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null');
    if (saved && typeof saved === 'object' && 'name' in saved && 'animal' in saved && typeof saved.name === 'string') {
      const animal = visitorAnimals.find(name => name === saved.animal);
      if (animal) return { name: cleanVisitorName(saved.name), animal };
    }
  } catch { /* Stockage fermé : l’identité vit le temps de la page. */ }
  return { name: '', animal: picked };
}

export function saveVisitorIdentity(identity: VisitorIdentity) {
  try { window.sessionStorage.setItem(storageKey, JSON.stringify(identity)); }
  catch { /* Stockage fermé : rien à conserver. */ }
}

export function VisitorAvatar({ identity: { name, animal }, large }: { identity: VisitorIdentity; large?: boolean }) {
  const Animal = animals[animal][1];
  const initials = Array.from(name.split(' ').filter(Boolean).slice(0, 2), word => Array.from(word)[0]?.toLocaleUpperCase('fr')).join('');
  return <span className="visitor-avatar" data-animal={animal} data-large={large || undefined} aria-hidden="true">
    {initials || <Animal size={large ? 30 : 18}/>}
  </span>;
}
