import { Skeleton } from '@vserve/ui';

export default function Loading() {
  return (
    <div
      className="mx-auto flex max-w-2xl flex-col gap-4"
      aria-busy="true"
      aria-label="Loading lead"
    >
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-40" />
      <Skeleton className="h-40" />
    </div>
  );
}
