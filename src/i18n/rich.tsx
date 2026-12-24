import { Fragment, type ReactNode } from 'react';
import { sentence, type RichValues } from './text.ts';

/**
 * Phrase où un trou ou un passage est un élément de la page :
 * `rich('{who} vous invite. <link>Lire l’aide</link>', { who: <strong>…</strong>, link: text => <a …>{text}</a> })`.
 * La traduction place les trous et les passages où sa grammaire les veut.
 */
export function rich<const S extends string>(french: S, values: RichValues<S, ReactNode>): ReactNode {
  return parts(sentence(french), values as Record<string, ReactNode | ((inside: ReactNode) => ReactNode)>);
}

function parts(text: string, values: Record<string, ReactNode | ((inside: ReactNode) => ReactNode)>): ReactNode {
  return text.split(/(<(\w+)>.*?<\/\2>|\{\w+\})/su).flatMap<ReactNode>((part, index, all) => {
    // `split` rend aussi le nom du passage, capturé à part : il se saute.
    if (index % 3 === 2 || !part) return [];
    if (index % 3 === 0) return [part];
    const name = all[index + 1];
    const value = values[name ?? part.slice(1, -1)];
    if (name && typeof value === 'function') return [<Fragment key={index}>{value(parts(part.slice(name.length + 2, -name.length - 3), values))}</Fragment>];
    return [<Fragment key={index}>{typeof value === 'function' ? part : value}</Fragment>];
  });
}
