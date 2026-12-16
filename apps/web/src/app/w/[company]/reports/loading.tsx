import { Skeleton } from '@vserve/ui';

export default function Loading() {
  return (
    <div className="flex max-w-3xl flex-col gap-4" aria-busy="true" aria-label="Loading reports">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-24" />
      <Skeleton className="h-64" />
    </div>
  );
}
