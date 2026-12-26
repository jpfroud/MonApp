export type EmojiCrop = { id: string; left: number; top: number; width: number; height: number };
export const emojiIdPattern: RegExp;
export const emojiSide: number;
export function emojiIdOf(url: string): string | undefined;
export function emojiCropOf(url: string): EmojiCrop | undefined;
export function emojiOriginalOf(url: string): string | undefined;
export function encodeEmojiCrop(cropped: string, originalUrl: string, corner: { left: number; top: number }): string | undefined;
