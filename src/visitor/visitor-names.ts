import { markedName as frenchMarkedName, visitorName as frenchVisitorName, visitorAnimals, visitorPlace, type VisitorAnimal, type VisitorTheme } from '../../server/visitor-identity.mjs';
import type { VisitorPresenceMessage } from './presence-messages';
import { t } from '../i18n/text.ts';

/** Le nom de qui n’en donne pas, dans la langue de qui le lit. Même ordre que `visitorThemes`, sur le serveur. */
const passing: Record<VisitorTheme, readonly string[]> = {
  animals: [t('Merle de passage'), t('Coccinelle de passage'), t('Chat de passage'), t('Chien de passage'), t('Poisson de passage'), t('Grue de passage'),
    t('Lapin de passage'), t('Souris de passage'), t('Bernard-l’ermite de passage'), t('Escargot de passage'), t('Écureuil de passage'), t('Tortue de passage')],
  music: [t('Guitare de passage'), t('Piano de passage'), t('Tambour de passage'), t('Micro de passage'), t('Casque de passage'), t('Note de passage'),
    t('Vinyle de passage'), t('Radio de passage'), t('Enceinte de passage'), t('Cassette de passage'), t('Clavier de passage'), t('Cloche de passage')],
  travel: [t('Avion de passage'), t('Navire de passage'), t('Train de passage'), t('Tente de passage'), t('Montagne de passage'), t('Boussole de passage'),
    t('Carte de passage'), t('Palmier de passage'), t('Voilier de passage'), t('Vélo de passage'), t('Valise de passage'), t('Globe de passage')],
};

export const visitorName = ({ name, animal }: { name: string; animal: VisitorAnimal }, theme: VisitorTheme = 'animals') => name || passing[theme][visitorPlace(animal)];

const animals = Object.keys(visitorAnimals) as VisitorAnimal[];
const written = new Map((Object.keys(passing) as VisitorTheme[]).flatMap(theme =>
  animals.map(animal => [frenchVisitorName({ name: '', animal }, theme), visitorName({ name: '', animal }, theme)] as const)));
/** Le serveur écrit ce nom en français, pour toute la salle : chacun le relit dans sa langue. Un nom saisi ne change jamais. */
export function readName(name: string) {
  const code = /^Visiteur ([\da-f]{8,12})$/iu.exec(name)?.[1];
  return code ? t('Visiteur {code}', { code }) : written.get(name) ?? name;
}

/** Le même raccourci que sur le serveur, puis la qualité du visiteur dans la langue de la page. */
export function markedName(person: { name: string; animal?: VisitorAnimal }, longest?: number) {
  const name = readName(person.name);
  if (!person.animal) return name;
  const marked = frenchMarkedName({ ...person, name }, longest);
  return t('{name} (visiteur)', { name: marked.slice(0, marked.lastIndexOf(' (')) });
}

const named = <T extends { name: string }>(person: T): T => ({ ...person, name: readName(person.name) });
/** À l’arrivée, une fois pour toutes : curseurs, volet, suivi, présentation et réactions lisent ensuite le même nom. */
export function withReadNames(message: VisitorPresenceMessage): VisitorPresenceMessage {
  switch (message.type) {
    case 'visitor-people': case 'visitor-followers': return { ...message, people: message.people.map(named) };
    case 'visitor-focus-request': return named(message);
    case 'visitor-reactions': return { ...message, reactions: message.reactions.map(named) };
    case 'visitor-presentation': return message.presentation?.host ? { ...message, presentation: { ...message.presentation, host: named(message.presentation.host) } } : message;
    default: return message;
  }
}
