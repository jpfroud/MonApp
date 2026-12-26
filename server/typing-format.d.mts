import type { BoardLabelTextFormat } from './board-rich-text.mjs';

export type TypingStyle = Omit<BoardLabelTextFormat['label'], 'basis'>;
export const typingFormatLimit: number;
export function typingStyle(format: BoardLabelTextFormat | null | undefined, text: string): TypingStyle | null | undefined;
export function readTypingStyle(style: unknown, text: string): TypingStyle | null | undefined;
export function typingLabelFormat(style: TypingStyle | null, text: string): BoardLabelTextFormat | null;
