import type { BoardOperation } from '../model';

type Write = Extract<BoardOperation, { kind: 'update' }>;

/**
 * Les écritures qui suivent ou précèdent celle-ci : chacune part du texte laissé par la précédente. Deux onglets fermés hors connexion rendent
 * ensemble leurs files : les écritures de l’un ne disent rien de celles de l’autre, et les reprendre comme une seule perdrait les premières.
 */
export function textChain(writes: readonly Write[], refused: Write): Write[] {
  const chains: Write[][] = [];
  for (const write of writes) {
    const previous = chains.find(chain => chain.at(-1)!.patch.text === write.expectedText);
    if (previous) previous.push(write);
    else chains.push([write]);
  }
  return chains.find(chain => chain.some(({ id }) => id === refused.id)) ?? [refused];
}
