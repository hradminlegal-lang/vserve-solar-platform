import type { CampaignSpend } from './attribution';

export const CHANNELS = ['meta', 'google', 'tiktok', 'print', 'event', 'other'] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = {
  meta: 'Facebook / Instagram',
  google: 'Google',
  tiktok: 'TikTok',
  print: 'Print',
  event: 'Event',
  other: 'Other',
};

export interface Campaign extends CampaignSpend {
  utmCampaign: string | null;
  startsOn: string | null;
  endsOn: string | null;
}

export interface NewCampaign {
  name: string;
  channel: Channel;
  utmCampaign: string | null;
  startsOn: string | null;
  endsOn: string | null;
}

export type CR<T = void> = { ok: true; value: T } | { ok: false; message: string };

export interface CampaignService {
  list(companyId: string): Promise<Campaign[]>;
  create(companyId: string, c: NewCampaign): Promise<CR>;
  /** Sets one month's spend (centavos); 0 removes the month. */
  setSpend(companyId: string, campaignId: string, month: string, centavos: number): Promise<CR>;
}
