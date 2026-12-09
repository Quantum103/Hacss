import { AlertCircle } from 'lucide-react';
import { Button } from '@/shared/ui/button';

type ErrorStateProps = {
  title?: string;
  description?: string;
  onRetry?: () => void;
};

export function ErrorState({
  title = 'Что-то пошло не так',
  description = 'Не удалось выполнить запрос. Попробуйте ещё раз.',
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-destructive/20 bg-destructive/5 px-6 py-10 text-center">
      <div className="grid size-11 place-items-center rounded-xl bg-destructive/10 text-destructive">
        <AlertCircle className="size-5" aria-hidden="true" />
      </div>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">{description}</p>
      {onRetry && <Button className="mt-5" variant="outline" size="sm" onClick={onRetry}>Повторить</Button>}
    </div>
  );
}
