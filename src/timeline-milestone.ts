export const timelineMilestoneColors = ['teal', 'blue', 'amber', 'violet', 'red', 'neutral'] as const;
export type TimelineMilestoneColor = typeof timelineMilestoneColors[number];

export const timelineMilestoneColorLabels: Record<TimelineMilestoneColor, string> = {
  teal: 'Turquoise', blue: 'Bleu', amber: 'Ambre', violet: 'Violet', red: 'Rouge', neutral: 'Gris',
};

export type TimelineMilestone = { id: string; date: string; title: string; color: TimelineMilestoneColor };
export type TimelineMilestoneState = { version: number; milestones: TimelineMilestone[] };
export type TimelineMilestoneAccess = {
  revision: number;
  canEdit: boolean;
  read: (signal: AbortSignal) => Promise<TimelineMilestoneState>;
  save: (expectedVersion: number, milestones: TimelineMilestone[], signal: AbortSignal) => Promise<TimelineMilestoneState>;
};

export const timelineMilestoneLimit = 50;
export const timelineMilestoneTitleLimit = 120;
