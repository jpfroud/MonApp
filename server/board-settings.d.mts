import type { VisitorTheme } from './visitor-identity.mjs';

export type BoardSettings = { version: number; avatars: VisitorTheme; linkContent: boolean; editorsInvite?: boolean; animatorsShown?: boolean };
export const boardSettingsRow: string;
export function isBoardSettings(value: unknown): value is BoardSettings;
