export type VisitorAnimal = 'bird' | 'bug' | 'cat' | 'dog' | 'fish' | 'crane' | 'rabbit' | 'rat' | 'shell' | 'snail' | 'squirrel' | 'turtle';
export const visitorAnimals: Record<VisitorAnimal, string>;
export type VisitorTheme = 'animals' | 'music' | 'travel';
export const visitorThemes: Record<VisitorTheme, readonly string[]>;
/** Rang de cet animal, commun à tous les thèmes. */
export function visitorPlace(animal: VisitorAnimal): number;
export const visitorNameLimit: number;
export function cleanVisitorName(value: string): string;
export function visitorName(identity: { name: string; animal: VisitorAnimal }, theme?: VisitorTheme): string;
export function withoutAddress(name: string): string;
export function markedName(person: { name: string; animal?: VisitorAnimal }, longest?: number): string;
