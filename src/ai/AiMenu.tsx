import { Heading, Languages, Layers, Lightbulb, Network, Scissors, ScrollText, Smile, Sparkles, SpellCheck } from 'lucide-react';
import { BarGroup, BarMenu, type BarChoice } from '../object-bar/ObjectBar';
import type { BoardObject } from '../model';
import type { AiSelectionFeature } from './ai-request';
import { t } from '../i18n/text.ts';

/** Limite d’une demande, la même que sur le serveur. */
const aiObjectLimit = 199;

const written = (object: BoardObject) => Boolean(object.text?.trim());
/** Un post-it groupé ou verrouillé ne se range pas ailleurs : il reste hors du tri. */
const sortable = (object: BoardObject) => object.type === 'sticky' && written(object) && !object.locked && !object.groupId;

/** Ce que l’IA sait faire de la sélection. `objects` contient aussi le contenu des zones choisies. */
export default function AiMenu({ objects, features, sorts, rewritable, grow, ask }: {
  objects: readonly BoardObject[]; features: readonly string[];
  /** Les post-it peuvent être rangés dans de nouvelles zones. */
  sorts: boolean;
  /** Vrai si le texte de l’objet peut être remplacé. */
  rewritable: (object: BoardObject) => boolean;
  /** Présent quand un seul nœud de carte mentale est choisi. */
  grow?: () => void;
  ask: (feature: AiSelectionFeature, ids: string[]) => void;
}) {
  const texts = objects.filter(written).map(({ id }) => id);
  const notes = sorts ? objects.filter(sortable).map(({ id }) => id) : [];
  const plain = texts.length ? objects.filter(object => written(object) && object.type !== 'code' && rewritable(object)).map(({ id }) => id) : [];
  const offers: [AiSelectionFeature, string, typeof Sparkles, string[], number][] = [
    ['summary', t('Résumer'), ScrollText, texts, 1], ['themes', t('Regrouper par thème'), Layers, notes, 3], ['tone', t('Regrouper par ton'), Smile, notes, 2], ['title', t('Proposer un titre'), Heading, texts, 1],
    ['correct', t('Corriger l’orthographe'), SpellCheck, plain, 1], ['rewrite', t('Réécrire plus clairement'), Lightbulb, plain, 1], ['shorten', t('Raccourcir'), Scissors, plain, 1], ['translate', t('Traduire…'), Languages, plain, 1]];
  const choices = offers.flatMap(([feature, label, Icon, ids, minimum]): BarChoice[] => features.includes(feature) && ids.length >= minimum
    ? [{ label: ids.length > aiObjectLimit ? t('{label} : {aiObjectLimit} objets au plus', { label, aiObjectLimit }) : label, icon: <Icon size={16}/>, disabled: ids.length > aiObjectLimit, run: () => ask(feature, ids) }] : []);
  if (grow && features.includes('branch')) choices.unshift({ label: t('Prolonger la branche'), icon: <Network size={16}/>, run: grow });
  if (!choices.length) return null;
  return <BarGroup><BarMenu id="ai" label={t('Demander à l’IA')} text={t('IA')} icon={<Sparkles size={17} aria-hidden="true"/>} chevron aside choices={choices}/></BarGroup>;
}
