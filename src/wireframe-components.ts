import type { BoardObject, Point } from './model';
import { t } from './i18n/text.ts';

export const wireframeKinds = Object.freeze({
  desktop: t('Écran d’ordinateur'),
  tablet: t('Écran de tablette'),
  phone: t('Écran de téléphone'),
  button: t('Bouton'),
  field: t('Champ de saisie'),
  checkbox: t('Case à cocher'),
  interactiveCheckbox: t('Case à cocher interactive'),
  radio: t('Bouton radio'),
  tabs: t('Onglets'),
  navigation: t('Navigation'),
});

export type WireframeKind = keyof typeof wireframeKinds;

type Part = Omit<BoardObject, 'id' | 'groupId' | 'frameParentId'>;

const surface = '#f8fafc';
const border = '#63758a';
const ink = '#26354b';
const accent = '#4b3b82';
const worldLimit = 1e8;

function screen(text: string, w: number, h: number): Part {
  return { type: 'frame', text, x: 0, y: 0, w, h, fill: surface, stroke: border, strokeWidth: 2 };
}

function control(text: string, x: number, w: number, selected = false): Part {
  return {
    type: 'rect', shape: 'rounded-rectangle', text, x, y: 0, w, h: 52,
    fill: selected ? accent : surface, stroke: selected ? accent : border, strokeWidth: 2,
    textColor: selected ? '#ffffff' : ink, fontSize: 16, fontWeight: selected ? 'bold' : 'normal', textAlign: 'center',
  };
}

function choice(type: 'rect' | 'ellipse', text: string): Part[] {
  return [
    { type, shape: type === 'ellipse' ? 'ellipse' : 'rounded-rectangle', x: 0, y: 0, w: 30, h: 30,
      fill: surface, stroke: border, strokeWidth: 2 },
    { type: 'text', text, x: 44, y: 4, w: 152, h: 28, fontSize: 17 },
  ];
}

const components: Record<WireframeKind, readonly Part[]> = {
  desktop: [screen(t('Bureau'), 1280, 720)],
  tablet: [screen(t('Tablette'), 768, 1024)],
  phone: [screen(t('Téléphone'), 390, 844)],
  button: [control(t('Continuer'), 0, 168, true)],
  field: [{ ...control(t('Saisir du texte'), 0, 248), textAlign: 'left' }],
  checkbox: choice('rect', t('Case à cocher')),
  interactiveCheckbox: [{ ...control(t('Case à cocher'), 0, 208), prototypeControl: 'checkbox' }],
  radio: choice('ellipse', 'Option'),
  tabs: [control(t('Général'), 0, 104, true), control(t('Détails'), 112, 104), control(t('Historique'), 224, 104)],
  navigation: [control(t('Accueil'), 0, 112, true), control(t('Activité'), 124, 112), control(t('Profil'), 248, 112)],
};

/** Composants dont chaque élément est permis. */
export function availableWireframes(allows: (part: Part) => boolean) {
  return (Object.keys(components) as WireframeKind[]).filter(kind => components[kind].every(allows));
}

export function wireframeObjects(kind: WireframeKind, center: Point,
  { parentFrameId, id = () => crypto.randomUUID() }: { parentFrameId?: string | null; id?: () => string } = {}) {
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) throw new Error(t('Position de la maquette invalide.'));
  const parts = components[kind];
  const w = Math.max(...parts.map(part => part.x + part.w));
  const h = Math.max(...parts.map(part => part.y + part.h));
  const x = Math.max(-worldLimit, Math.min(worldLimit - w, center.x - w / 2));
  const y = Math.max(-worldLimit, Math.min(worldLimit - h, center.y - h / 2));
  const usedIds = new Set(parentFrameId ? [parentFrameId] : []);
  function nextId() {
    const value = id();
    if (usedIds.has(value)) throw new Error(t('Identifiant de la maquette déjà utilisé.'));
    usedIds.add(value);
    return value;
  }

  const groupId = parts.length > 1 ? nextId() : undefined;
  const objects: BoardObject[] = parts.map(part => ({
    ...part, id: nextId(), x: x + part.x, y: y + part.y,
    ...(groupId && { groupId }), ...(parentFrameId && { frameParentId: parentFrameId }),
  }));
  return { objects, bounds: { x, y, w, h } };
}
