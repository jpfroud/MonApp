import { skinTones, type SkinTone } from './skin-tone';

/** Derniers émojis posés, sans teinte, et teinte choisie. Sans compte, ils valent pour cette page. */
export type EmojiPreferences = { recent: readonly string[]; tone: SkinTone };
export const recentEmojiLimit = 12;
const untouched: EmojiPreferences = { recent: [], tone: 0 };
const key = (accountId: string) => `canevif.emoji.v1:${accountId}`;
let unsaved = untouched;

export function readEmojiPreferences(accountId?: string): EmojiPreferences {
  if (!accountId) return unsaved;
  try {
    const stored = JSON.parse(window.localStorage.getItem(key(accountId)) ?? 'null') as { recent?: unknown; tone?: unknown } | null;
    return { recent: Array.isArray(stored?.recent) ? stored.recent.filter(item => typeof item === 'string' && item.length <= 40).slice(0, recentEmojiLimit) : [],
      tone: skinTones.find(tone => tone === stored?.tone) ?? 0 };
  } catch { return untouched; }
}

export function saveEmojiPreferences(accountId: string | undefined, preferences: EmojiPreferences) {
  if (!accountId) { unsaved = preferences; return; }
  try { window.localStorage.setItem(key(accountId), JSON.stringify(preferences)); } catch { /* Le choix vaut encore pour ce panneau. */ }
}

export const withRecentEmoji = (recent: readonly string[], emoji: string) => [emoji, ...recent.filter(item => item !== emoji)].slice(0, recentEmojiLimit);
