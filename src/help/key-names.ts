export const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/iu.test(navigator.platform);

const macKeys: Record<string, string> = { Mod: '⌘', Alt: 'Option' };

/** Nom d’une touche sur cet ordinateur. `Mod` est Ctrl, ou ⌘ sur un Mac. */
export const keyName = (key: string, onMac: boolean) => (onMac ? macKeys[key] : key === 'Mod' ? 'Ctrl' : undefined) ?? key;
