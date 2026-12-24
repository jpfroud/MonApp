import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { rich } from '../i18n/rich.tsx';
import { iconCategories, type LibraryIcon } from './catalog';

/** Une catégorie entre en page un peu avant qu’on la voie : son lot de tracés a le temps d’arriver. */
const ahead = '320px 0px';

function Category({ label, icons, shown, near, entered, children }: { label: string; icons: readonly LibraryIcon[]; shown: boolean; near: () => void; entered: () => void; children: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const arrive = useRef(near);
  arrive.current = near;
  useEffect(() => {
    if (shown) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) arrive.current();
    }, { root: section.current!.closest('.tool-panel__body'), rootMargin: ahead });
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, [shown]);
  return <section ref={section} className="tool-panel__group icons-panel__category" onFocus={entered}>
    <h3>{label} <small>{rich('{count}<quiet> icônes</quiet>', { count: icons.length, quiet: text => <span className="sr-only">{text}</span> })}</small></h3>
    {/* La place des icônes est tenue d’avance : la barre de défilement ne saute pas. */}
    {shown ? children : <div className="icons-panel__reserve" style={{ '--rows-5': Math.ceil(icons.length / 5), '--rows-6': Math.ceil(icons.length / 6) } as CSSProperties}/>}
  </section>;
}

/** Toutes les catégories à la suite, sous leurs titres : une seule liste à faire défiler. Au clavier, entrer dans l’une prépare ses voisines : Tab n’en saute aucune. */
export default function IconCategories({ shown, show, grid }: {
  /** Catégories déjà approchées ; elles restent en page. */
  shown: readonly string[];
  show: (...ids: string[]) => void;
  grid: (label: string, icons: readonly LibraryIcon[]) => ReactNode;
}) {
  return iconCategories.map(({ id, label, icons }, index) => <Category key={id} label={label} icons={icons} shown={shown.includes(id)} near={() => show(id)}
    entered={() => show(...[index - 1, index + 1].flatMap(place => iconCategories[place]?.id ?? []))}>
    {grid(label, icons)}
  </Category>);
}
