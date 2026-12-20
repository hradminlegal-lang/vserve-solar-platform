import type { BomBasis, BomCategory } from '@vserve/calc';

export const CATEGORY_LABEL: Record<BomCategory, string> = {
  mounting: 'Mounting',
  cable: 'Cable and connectors',
  protection: 'Protection',
  earthing: 'Earthing',
  labour: 'Labour',
  other: 'Other',
};
export const BASIS_LABEL: Record<BomBasis, string> = {
  per_panel: 'panel',
  per_kwp: 'kWp',
  per_string: 'string',
  per_mppt: 'MPPT in use',
  per_inverter: 'inverter',
  per_battery: 'battery',
  per_design: 'design (fixed)',
  per_dc_metre: 'metre of DC run',
  per_ac_metre: 'metre of AC run',
};
