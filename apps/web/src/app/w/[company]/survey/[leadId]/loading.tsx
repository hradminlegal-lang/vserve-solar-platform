import { Skeleton } from '@vserve/ui';

export default function Loading() {
  return (
    <div
      className="mx-auto flex max-w-xl flex-col gap-4"
      aria-busy="true"
      aria-label="Loading survey"
    >
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64" />
      <Skeleton className="h-64" />
    </div>
  );
}
