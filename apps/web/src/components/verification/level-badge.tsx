import { Badge } from '@vserve/ui';
import Link from 'next/link';
import type { Level } from '@/lib/verification/rules';

/** Level shown as trust.md says: Basic is a text line; Verified and Pro are badges. Links to the explanation. */
export function LevelBadge({ level }: { level: Exclude<Level, 'unverified'> }) {
  return (
    <Link
      href={`/trust/levels#${level}`}
      className="inline-flex min-h-12 items-center gap-2"
      aria-label={`What "${level === 'basic' ? 'Registered business' : level === 'pro' ? 'Pro' : 'Verified'}" means`}
    >
      {level === 'basic' ? (
        <span className="text-sm font-bold">Registered business</span>
      ) : (
        <Badge kind={level} />
      )}
    </Link>
  );
}
