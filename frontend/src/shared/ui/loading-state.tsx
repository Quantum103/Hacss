import { LoaderCircle } from 'lucide-react';

type LoadingStateProps = {
  label?: string;
  className?: string;
};

export function LoadingState({ label = 'Загрузка…', className }: LoadingStateProps) {
  return (
    <div className={`flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground ${className ?? ''}`} role="status" aria-live="polite">
      <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
