import crew from '@/images/crew.webp';
import house from '@/images/house.webp';
import mounting from '@/images/mounting.webp';
import redroof from '@/images/redroof.webp';
import sunset from '@/images/sunset.webp';

/** Pictures of this site, shown on sample company profiles ("sample/house" in the database). */
const SAMPLE = { crew, house, mounting, redroof, sunset } as const;
export const samplePhoto = (path: string): string | null =>
  SAMPLE[path.replace(/^sample\//, '') as keyof typeof SAMPLE]?.src ?? null;
