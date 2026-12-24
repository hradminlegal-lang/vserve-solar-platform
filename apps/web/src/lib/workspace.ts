/** Workspace sections, shared by server pages and the client navigation. */
export const WORKSPACE_SECTIONS = [
  'pipeline',
  'requests',
  'leads',
  'designs',
  'quotes',
  'projects',
  'service',
  'hire',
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
  requests: 'Requests',
  leads: 'Leads',
  designs: 'Designs',
  quotes: 'Quotes',
  projects: 'Projects',
  service: 'Service',
  hire: 'Hire',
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
