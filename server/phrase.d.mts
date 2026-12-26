export class Phrase {
  constructor(template: string, values: Record<string, unknown>);
  template: string;
  values: Record<string, string | number>;
  toString(): string;
  toJSON(): string;
}
export function phrase(template: string | Phrase, values?: Record<string, unknown>): Phrase;
export function named(label: string | Phrase): Phrase;
export function speakWith(translate: (message: string | Phrase) => string): void;
export function say(message: string | Phrase): string;
