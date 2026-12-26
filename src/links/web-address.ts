import { normalizeObjectLink } from '../../server/object-link.mjs';

/** Terminaisons courantes : sans elles, un nom de fichier collé seul (« notes.md ») passerait pour un site. */
// hors traduction : terminaisons d’adresses
const commonEndings = new Set(('fr com org net eu io be ch ca lu de es it uk us nl pt at pl se no dk fi ie app dev ai co info tv me '
  + 'gouv edu gov int bzh corsica paris re pf nc mu ma tn dz sn ci').split(' ')); // hors traduction : terminaisons d’adresses
const host = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(\p{L}{2,}|xn--[a-z\d-]+)(?::\d{1,5})?(?=[/?#]|$)/iu;

/** Adresse saisie dans un champ de lien : `https://` est ajouté quand il manque, tout autre protocole est refusé. */
export function completeWebAddress(raw: string) {
  const text = raw.trim();
  if (/^https?:/iu.test(text)) return normalizeObjectLink(text);
  return host.test(text) ? normalizeObjectLink(`https://${text}`) : undefined;
}

/** Texte collé qui n’est qu’une adresse. Sans `https://`, il doit en avoir clairement l’allure. */
export function pastedWebAddress(raw: string) {
  const text = raw.trim();
  if (!/^https?:/iu.test(text)) {
    const ending = host.exec(text);
    if (!ending || !/^www\./iu.test(text) && text === ending[0] && !commonEndings.has(ending[1].toLowerCase())) return;
  }
  return completeWebAddress(text);
}

/** Site d’une adresse, tel que le navigateur le lit : un nom accentué garde sa forme `xn--`, qui ne peut pas en imiter un autre. */
export function siteOf(href: string) {
  return new URL(href).host;
}

/** Nom de site dont l’écriture lue peut en imiter une autre. */
export function mayImitateSite(href: string) {
  return siteOf(href).includes('xn--');
}

const closingMarks = new Set('.,;:!?…\'’*');
/** Fin d’une adresse sans la ponctuation qui la suit. Lu à rebours : une longue suite de signes ne coûte qu’un passage. */
export function addressEnd(text: string, marks: ReadonlySet<string> = closingMarks, end = text.length) {
  while (end > 0 && marks.has(text[end - 1])) end -= 1;
  return end;
}

export type TextPart = { text: string; href?: string };

/** Découpe un texte autour de ses adresses `http(s)` ; la ponctuation qui suit une adresse reste dehors. */
export function splitWebAddresses(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(/(?<![\p{L}\p{N}])https?:\/\/[^\s<>"«»“”]+/giu)) {
    let end = addressEnd(match[0]);
    const count = (mark: string) => match[0].slice(0, end).split(mark).length;
    if (/[)\]]/u.test(match[0][end - 1])) {
      const spare = { ')': count(')') - count('('), ']': count(']') - count('[') };
      for (let last = match[0][end - 1]; (last === ')' || last === ']') && spare[last] > 0; last = match[0][end - 1]) {
        spare[last] -= 1;
        end = addressEnd(match[0], closingMarks, end - 1);
      }
    }
    const address = match[0].slice(0, end);
    const href = normalizeObjectLink(address);
    if (!href) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: address, href });
    last = match.index + address.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
