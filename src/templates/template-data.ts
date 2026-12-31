import { templateCategories } from '../../server/template-categories.mjs';
import { drawScene, scenePatience } from '../content-library/library-data';
import type { LibraryScene } from '../content-library/library-scene';
import { ApiError, request } from '../home/workspace-api';
import { languageHeader, t } from '../i18n/text.ts';
import type { BoardSummary } from '../model';

export type TemplateCategory = typeof templateCategories[number]['id'];
const categoryNames: Record<string, string> = {
  strategy: t('Stratégie'), planning: t('Organisation et suivi'), product: t('Produit'), research: t('Recherche et design'), ideas: t('Idées et ateliers'),
  prioritizing: t('Priorités'), solving: t('Amélioration et processus'), teams: t('Organisation des équipes'), meetings: t('Réunions'), reviewing: t('Bilans'),
  connecting: t('Cohésion d’équipe'), learning: t('Formation'), diagrams: t('Schémas'), other: t('Autres'),
  agile: t('Agile'), 'design-thinking': t('Design thinking'), project: t('Gestion de projet'), services: t('Services aux usagers'),
};
/** Titre d’une section de la fenêtre : ce que l’on cherche à faire. */
const goals: Record<string, string> = {
  strategy: t('Fixer un cap'), planning: t('Organiser le travail'), product: t('Concevoir un produit'), research: t('Comprendre les usagers'), ideas: t('Trouver des idées'),
  prioritizing: t('Choisir par où commencer'), solving: t('Résoudre un problème'), teams: t('Faire fonctionner l’équipe'), meetings: t('Réussir une réunion'), reviewing: t('Faire le bilan'),
  connecting: t('Créer du lien'), learning: t('Former et transmettre'), diagrams: t('Dessiner un schéma'), other: t('Autres modèles'),
  agile: t('Travailler en agile'), 'design-thinking': t('Concevoir avec les usagers'), project: t('Mener un projet'), services: t('Améliorer un service'),
};
export const categories = templateCategories.map(({ id, way }) => ({ id, name: categoryNames[id], goal: goals[id], way: Boolean(way) }));
/** Cas d’usage, puis façons de travailler. */
export const categoryGroups = [
  { id: 'uses', name: t('Cas d’usage'), categories: categories.filter(({ way }) => !way) },
  { id: 'ways', name: t('Façons de travailler'), categories: categories.filter(({ way }) => way) },
];
export const inCategory = ({ category, also }: Pick<BoardTemplate, 'category' | 'also'>, id: string) => category === id || Boolean(also?.some(other => other === id));
export type TemplateScope = 'canevif' | 'mine' | 'space';
/** `w` et `h` : la place que prend le modèle sur un tableau. `manage` : cette personne peut le modifier et le retirer. */
export type BoardTemplate = {
  id: string; scope: TemplateScope; organizationId?: string; name: string; description: string; category: TemplateCategory;
  /** Ses autres catégories, et les mots qui le trouvent aussi, dans toutes les langues : modèles livrés seulement. */
  also?: TemplateCategory[]; keywords?: string;
  /** Ses noms dans les autres langues : modèles livrés seulement. */
  otherNames?: string;
  /** Durée et nombre de personnes conseillés : modèles livrés seulement. */
  guide?: string;
  objects: number; bytes: number; w: number; h: number; manage?: true;
  /** Le tableau d’où il vient interdit maintenant la copie. Seul son auteur le voit encore. */
  suspended?: true;
  /** Le même état, sans sa cause, pour un auteur qui n’ouvre plus ce tableau. */
  unavailable?: true;
  /** Pour l’administration de l’espace : la place d’un modèle suspendu, sans son nom. Elle peut le retirer. */
  withheld?: true;
};
export type TemplateList = { templates: BoardTemplate[]; spaces: { id: string; name: string }[]; favorites: string[]; /** Modèles qui demandent de prouver son identité. */ restricted?: number };
export type TemplateDetails = Pick<BoardTemplate, 'name' | 'description' | 'category'>;

const path = '/api/templates';
const templatePath = (id: string, action = '') => `${path}/${encodeURIComponent(id)}${action}`;
/** Les modèles livrés avec Canevif arrivent dans la langue de la page ; le contenu posé, lui, ne change plus. */
const access = (accountId: string) => ({ 'X-Canevif-Account': accountId, ...languageHeader() });

export const templateMessage = (error: unknown) => error instanceof Error && error.name !== 'TimeoutError' && !(error instanceof TypeError)
  ? error.message : t('Les modèles ne répondent pas. Vérifiez votre connexion.');
/** Retiré, ou plus accessible à cette personne. */
export const isGone = (error: unknown) => error instanceof ApiError && error.code === 'template_not_found';

export const listTemplates = (accountId: string, signal: AbortSignal) => request<TemplateList>(path, signal, 'GET', undefined, access(accountId))
  .then(list => ({ ...list, templates: list.templates.map(template => template.withheld ? { ...template, name: t('Modèle indisponible') } : template) }));

export function publishTemplate(accountId: string, input: TemplateDetails & { requestId: string; boardId: string; organizationId: string | null }, signal: AbortSignal) {
  return request<{ template: BoardTemplate; /** Objets restés sur le tableau. */ omitted: number }>(path, signal, 'POST', input, access(accountId), scenePatience);
}

export async function updateTemplate(accountId: string, id: string, input: TemplateDetails, signal: AbortSignal) {
  return (await request<{ template: BoardTemplate }>(templatePath(id), signal, 'PATCH', input, access(accountId))).template;
}

export const removeTemplate = (accountId: string, id: string, signal: AbortSignal) => request(templatePath(id), signal, 'DELETE', undefined, access(accountId));

export const markTemplate = (accountId: string, id: string, favorite: boolean, signal: AbortSignal) =>
  request(templatePath(id, '/favorite'), signal, favorite ? 'PUT' : 'DELETE', undefined, access(accountId));

export async function createBoardFromTemplate(accountId: string, id: string, input: { name: string; spaceId?: string; organizationId?: string }) {
  return (await request<{ board: BoardSummary }>(templatePath(id, '/boards'), new AbortController().signal, 'POST', input, access(accountId), scenePatience)).board;
}

/** Modèles lus et dessinés pour le compte connecté ; jetés au changement de compte. Le contenu d’un modèle ne change jamais. */
let owner: string | undefined;
let scenes = new Map<string, { scene: Promise<LibraryScene>; bytes: number }>();
let images = new Map<string, Promise<string | undefined>>();
const keptBytes = 32 * 1024 * 1024;

export function clearTemplates() {
  for (const image of images.values()) void image.then(url => { if (url) URL.revokeObjectURL(url); }, () => undefined);
  owner = undefined;
  scenes = new Map();
  images = new Map();
}

function belongTo(accountId: string) {
  if (owner === accountId) return;
  clearTemplates();
  owner = accountId;
}

export function readTemplateScene(accountId: string, { id, bytes }: Pick<BoardTemplate, 'id' | 'bytes'>): Promise<LibraryScene> {
  belongTo(accountId);
  const known = scenes.get(id);
  if (known) return known.scene;
  const kept = scenes;
  const scene = request<{ scene: LibraryScene }>(templatePath(id), new AbortController().signal, 'GET', undefined, access(accountId), scenePatience).then(answer => answer.scene);
  kept.set(id, { scene, bytes });
  for (let total = [...kept.values()].reduce((sum, entry) => sum + entry.bytes, 0); total > keptBytes && kept.size > 1;) {
    const [oldest, entry] = kept.entries().next().value!;
    kept.delete(oldest);
    total -= entry.bytes;
  }
  scene.catch(() => { if (kept.get(id)?.scene === scene) kept.delete(id); });
  return scene;
}

/** Adresse du dessin d’un modèle, ou rien si le navigateur n’a pas pu le dessiner. */
export function drawTemplate(accountId: string, template: BoardTemplate): Promise<string | undefined> {
  if (template.withheld) return Promise.resolve(undefined);
  belongTo(accountId);
  const known = images.get(template.id);
  if (known) return known;
  const kept = images;
  const image = readTemplateScene(accountId, template).then(drawScene).then(({ picture }) => picture ? URL.createObjectURL(picture) : undefined);
  kept.set(template.id, image);
  image.catch(() => { if (kept.get(template.id) === image) kept.delete(template.id); });
  return image;
}
