import { t } from '../i18n/text.ts';
import type { ActionItem } from './action-item';

const names = () => ({ pen: t('Crayon'), eraser: t('Gomme'), pdf: t('Exporter en PDF'), question: t('Question à choix'), activities: t('Activités'), look: t('Apparence du tableau'),
  gather: t('Rassembler les participants ici'), timeline: t('Chronologie du tableau'), kanban: t('Vue Kanban'), cards: t('Table des cartes'), images: t('Panneau {label}', { label: t('Images') }),
  share: t('Partager'), fit: t('Tout afficher'), people: t('Personnes'), mermaid: t('Insérer un diagramme Mermaid'), mindMap: t('Créer une carte mentale'), csv: t('Importer un CSV') });

/** Mots courants, ou ceux d’autres tableaux blancs, qui ne figurent pas dans le nom de la commande. Français et anglais se lisent dans les deux langues. */
// hors traduction : mots d’une demande, jamais affichés.
const spoken = `pen: dessin dessiner stylo feutre pinceau main levee draw drawing pencil brush
eraser: effacer erase
pdf: imprimer impression print
question: sondage sonder quiz question reponse poll
activities: sondage quiz brise glace icebreaker
look: fond couleur arriere plan papier theme background
gather: reunir tout monde suivez moi amener attirer attention follow summon everyone
timeline: frise calendrier planning dates echeance roadmap calendar timeline
kanban: taches tache colonnes tasks
cards: taches tache tasks
images: gif photo
share: visiteur invite acces droits visitor guest
fit: zoom ajuster ecran cadrer
people: participants membres suivre
mermaid: schema sequence uml
mindMap: mindmap arbre branche idees
csv: tableur donnees`;

let words: Map<string, string> | undefined;

export const withEverydayWords = (items: readonly ActionItem[]): ActionItem[] => {
  words ??= new Map(spoken.split('\n').map(line => { const [name, more] = line.split(': '); return [names()[name as keyof ReturnType<typeof names>], more]; }));
  return items.map(item => { const more = words!.get(item.label); return more ? { ...item, words: item.words ? `${item.words} ${more}` : more } : item; });
};
