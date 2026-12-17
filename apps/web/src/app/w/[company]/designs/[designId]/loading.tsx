import { Skeleton } from '@vserve/ui';

export default function Loading() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading the design">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-[60vh]" />
    </div>
  );
}
