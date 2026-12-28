/**
 * Date tapée au clavier. « 27 » donne 2027 : le navigateur, lui, rend l’an 27. Rien si l’année n’est pas finie, ou d’avant 1900.
 */
export function wholeDay(value: string): string | undefined {
  const year = Number(value.slice(0, 4));
  if (year >= 10 && year < 100) return `20${value.slice(2)}`;
  return year < 1900 ? undefined : value;
}
