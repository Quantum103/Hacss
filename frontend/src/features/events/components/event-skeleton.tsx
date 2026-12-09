import { Skeleton } from '@/shared/ui/skeleton';

export function EventSkeleton() {
  return (
    <div className="rounded-2xl border border-border/70 p-5 sm:p-6" aria-hidden="true">
      <div className="flex items-center justify-between">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-5 w-16" />
      </div>
      <Skeleton className="mt-5 h-6 w-4/5" />
      <Skeleton className="mt-3 h-4 w-full" />
      <Skeleton className="mt-2 h-4 w-2/3" />
      <div className="mt-6 border-t border-border/70 pt-4">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="mt-3 h-4 w-2/5" />
      </div>
      <Skeleton className="mt-6 h-4 w-28" />
    </div>
  );
}

export function EventSkeletonGrid() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => <EventSkeleton key={index} />)}
    </div>
  );
}
