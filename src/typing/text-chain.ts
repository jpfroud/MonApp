import type { BoardOperation } from '../model';
import { mergeTextEdits } from '../text-edit-merge.ts';

type Write = Extract<BoardOperation, { kind: 'update' }>;

/**
 * Écritures d’un même texte, suite par suite : dans une suite, chacune part du texte laissé par la précédente. Deux onglets fermés hors
 * connexion rendent ensemble leurs files : les écritures de l’un ne disent rien de celles de l’autre, et les reprendre comme une seule
 * perdrait les premières. Sans texte attendu, une écriture continue la dernière suite.
 */
export function textChains<Item extends Pick<Write, 'patch' | 'expectedText'>>(writes: readonly Item[]): Item[][] {
  const chains: Item[][] = [];
  for (const write of writes) {
    const previous = write.expectedText === undefined ? chains.at(-1) : chains.find(chain => chain.at(-1)!.patch.text === write.expectedText);
    if (previous) previous.push(write);
    else chains.push([write]);
  }
  return chains;
}

/** La suite de cette écriture, du premier départ au dernier état. */
export function textChain(writes: readonly Write[], refused: Write): Write[] {
  return textChains(writes).find(chain => chain.some(({ id }) => id === refused.id)) ?? [refused];
}

/** Réunit toutes ces suites au texte enregistré, l’une après l’autre. `left` : les textes qui ne s’y réunissent pas, à rendre à leur auteur. */
export function joinChains(chains: readonly (readonly Pick<Write, 'patch' | 'expectedText'>[])[], confirmed: string): { text: string; left: string[] } {
  let text = confirmed;
  const left: string[] = [];
  for (const chain of chains) {
    const written = chain.at(-1)!.patch.text ?? '';
    const joined = chain[0].expectedText === undefined ? null : mergeTextEdits(chain[0].expectedText ?? '', written, text);
    if (joined === null) left.push(written);
    else text = joined;
  }
  return { text, left };
}
