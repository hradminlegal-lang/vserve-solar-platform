import { Chip, WarningBanner } from '@vserve/ui';

/** Shown wherever sample companies or products appear, so nobody takes them for real ones. */
export function DemoBanner({ what }: { what: string }) {
  return (
    <WarningBanner tone="warn" title="Demo data">
      <p>{what} marked “Demo” are samples. They are not real, and nothing here can be ordered.</p>
    </WarningBanner>
  );
}
export const DemoChip = () => <Chip>Demo</Chip>;
