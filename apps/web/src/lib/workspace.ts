/** Workspace sections, shared by server pages and the client navigation. */
export const WORKSPACE_SECTIONS = [
  'pipeline',
  'leads',
  'designs',
  'quotes',
  'parts',
  'campaigns',
  'store',
  'reports',
  'team',
  'settings',
] as const;
export type WorkspaceSection = (typeof WORKSPACE_SECTIONS)[number];

const LABELS: Record<WorkspaceSection, string> = {
  pipeline: 'Pipeline',
  leads: 'Leads',
  designs: 'Designs',
  quotes: 'Quotes',
  parts: 'Parts',
  campaigns: 'Campaigns',
  store: 'Store',
  reports: 'Reports',
  team: 'Team',
  settings: 'Settings',
};

export function sectionLabel(s: WorkspaceSection): string {
  return LABELS[s];
}
