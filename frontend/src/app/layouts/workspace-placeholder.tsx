import { ArrowUpRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent } from '@/shared/ui/card';
import { Button } from '@/shared/ui/button';

type WorkspacePlaceholderProps = {
  eyebrow: string;
  title: string;
  description: string;
};

export function WorkspacePlaceholder({ eyebrow, title, description }: WorkspacePlaceholderProps) {
  return (
    <section className="container py-12 sm:py-16">
      <div className="mx-auto max-w-4xl">
        <Badge variant="secondary" className="mb-5">{eyebrow}</Badge>
        <h1 className="max-w-3xl text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">{description}</p>
        <Card className="mt-9 overflow-hidden border-border/70 shadow-soft">
          <CardContent className="flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">Рабочее пространство готово к наполнению</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Здесь появятся инструменты и данные соответствующего раздела. Сейчас доступна только
                навигационная и визуальная основа.
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to="/">
                К афише <ArrowUpRight className="ml-2 size-4" aria-hidden="true" />
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
