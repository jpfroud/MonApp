export type VisitorAnimal = 'bird' | 'bug' | 'cat' | 'dog' | 'fish' | 'crane' | 'rabbit' | 'rat' | 'shell' | 'snail' | 'squirrel' | 'turtle';
export const visitorAnimals: Record<VisitorAnimal, string>;
export const visitorNameLimit: number;
export function cleanVisitorName(value: string): string;
export function visitorName(identity: { name: string; animal: VisitorAnimal }): string;
export function withoutAddress(name: string): string;
export function markedName(person: { name: string; animal?: VisitorAnimal }, longest?: number): string;
