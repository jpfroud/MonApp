import { boardRichTextFragmentByteLimit, type BoardRichTextFragment } from './board-rich-text-fragment';

const fragmentType = 'application/x-canevif-rich-text+json';

export function writeRichTextFragment(data: DataTransfer, fragment: BoardRichTextFragment) {
  try { data.setData('text/plain', fragment.text); }
  catch { return false; }
  try { data.setData(fragmentType, JSON.stringify(fragment)); }
  catch { /* The browser can still carry the plain text. */ }
  return true;
}

export function readRichTextFragment(data: DataTransfer): { input: unknown } | undefined {
  if (!data.types.includes(fragmentType)) return;
  const raw = data.getData(fragmentType);
  if (!raw || raw.length > boardRichTextFragmentByteLimit
      || new TextEncoder().encode(raw).byteLength > boardRichTextFragmentByteLimit) return { input: null };
  try {
    const fragment = JSON.parse(raw);
    const text = data.getData('text/plain').replace(/\r\n?/gu, '\n');
    return { input: fragment?.text === text ? fragment : null };
  } catch { return { input: null }; }
}
