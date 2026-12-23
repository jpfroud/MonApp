import { oversizedPicture } from '../../server/picture-size.mjs';

const known = new Map<string, boolean>();

/** Image enregistrée avant la limite de pixels, qui figerait la page de chacun. La réponse sert à chaque dessin : elle se garde. */
export function heavyPicture(url: string) {
  let heavy = known.get(url);
  if (heavy === undefined) {
    heavy = oversizedPicture(url);
    if (known.size >= 500) known.delete(known.keys().next().value!);
    known.set(url, heavy);
  }
  return heavy;
}
