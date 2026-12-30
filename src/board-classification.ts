import { t } from './i18n/text.ts';
export const classificationColors = ['neutral', 'teal', 'blue', 'amber', 'violet', 'red'] as const;

export type ClassificationColor = typeof classificationColors[number];
export type ClassificationLabel = {
  id: string;
  name: string;
  description: string;
  color: ClassificationColor;
  guidelineUrl: string | null;
  restrictReplication?: true;
};
export type ClassificationCatalog = { labels: ClassificationLabel[]; defaultId: string | null };
export type ClassificationState = {
  version: number;
  publishedVersion: number;
  published: ClassificationCatalog | null;
  draft: ClassificationCatalog | null;
};
export type BoardClassification = {
  version: number;
  catalogVersion: number;
  labelId: string | null;
  labels: ClassificationLabel[];
  automatic?: { baseLabelId: string | null; restrictReplication: boolean };
};
export type ClassificationAudit = {
  previous: Pick<ClassificationLabel, 'id' | 'name'> | null;
  label: Pick<ClassificationLabel, 'id' | 'name'> | null;
  reason: string | null;
  /** Ce que l’ancien niveau interdisait. `automatic` : l’analyse l’avait posé. `at` et `actorId` : sur la ligne d’un départ. */
  lifted?: { restrictions?: ('copy' | 'ai' | 'visitors')[]; automatic?: true; at?: string; actorId?: string };
};
export type ClassificationImpactChange = 'added' | 'removed' | 'name' | 'description' | 'color' | 'guide' | 'rank' | 'replication' | 'orphaned';
type ImpactLevel = Pick<ClassificationLabel, 'id' | 'name' | 'color' | 'restrictReplication'> & { rank: number };
type LevelChange = { previous: ImpactLevel | null; next: ImpactLevel | null };
export type ClassificationImpact = {
  version: number;
  publishedVersion: number;
  hasDraft: boolean;
  defaultChange: LevelChange | null;
  rows: (LevelChange & {
    id: string;
    changes: ClassificationImpactChange[];
    counts: { active: number; recoverable: number; spaces: number; rules?: number };
    blocked: boolean;
  })[];
  /** Tableaux que la personne n’ouvre pas ; `unprotected` : le dernier niveau qui interdit la copie disparaîtrait. */
  closed?: number;
  unprotected?: boolean;
  blocked: boolean;
};

export const initialClassificationCatalog: ClassificationCatalog = {
  defaultId: 'internal',
  labels: [
    { id: 'public', name: t('Public'), description: t('Information destinée à être diffusée.'), color: 'teal', guidelineUrl: null },
    { id: 'internal', name: t('Interne'), description: t('Information utilisée dans l’organisation.'), color: 'blue', guidelineUrl: null },
    { id: 'confidential', name: t('Confidentiel'), description: t('Information sensible à diffusion limitée.'), color: 'amber', guidelineUrl: null },
    { id: 'restricted', name: t('Restreint'), description: t('Information réservée aux personnes habilitées.'), color: 'red', guidelineUrl: null },
  ],
};

/** Du moins au plus sensible : un niveau restreint, puis un plus sensible qui ne l’est pas. */
export function contradictedOrder<Level>(levels: readonly Level[], restricted: (level: Level) => boolean): { strict: Level; open: Level } | undefined {
  const strict = levels.findIndex(restricted);
  const open = strict < 0 ? undefined : levels.slice(strict + 1).find(level => !restricted(level));
  return open && { strict: levels[strict], open };
}
