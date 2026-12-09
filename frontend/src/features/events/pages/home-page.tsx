import { ArrowRight, CalendarDays, Compass, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent } from '@/shared/ui/card';

const highlights = [
  {
    icon: CalendarDays,
    title: 'Важные даты',
    description: 'Следи за событиями колледжа и не пропускай самое интересное.',
  },
  {
    icon: Compass,
    title: 'Новые впечатления',
    description: 'Открывай образовательные, спортивные и культурные активности.',
  },
  {
    icon: Sparkles,
    title: 'Твоя активность',
    description: 'В будущем здесь будет удобно управлять своими регистрациями.',
  },
];

export function HomePage() {
  return (
    <>
      <section className="relative isolate overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-hero-glow" />
        <div className="container grid min-h-[560px] items-center gap-12 py-16 lg:grid-cols-[1.15fr_0.85fr] lg:py-24">
          <div className="animate-fade-in-up">
            <Badge variant="secondary" className="mb-6 gap-1.5 px-3 py-1.5">
              <Sparkles className="size-3.5" aria-hidden="true" />
              Афиша колледжа
            </Badge>
            <h1 className="max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
              Твоя студенческая жизнь <span className="text-primary">не ограничивается</span> парами.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
              CAMPUS соберёт события колледжа в одном месте: встречи, соревнования, лекции и идеи,
              которые хочется разделить с другими.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link to="/register">
                  Присоединиться <ArrowRight className="ml-2 size-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/login">У меня уже есть аккаунт</Link>
              </Button>
            </div>
            <p className="mt-5 text-xs text-muted-foreground">
              Фундамент интерфейса готов. Каталог мероприятий появится в следующем этапе.
            </p>
          </div>

          <div className="relative mx-auto w-full max-w-md animate-fade-in-up [animation-delay:120ms]">
            <div className="absolute -inset-5 rounded-[2.5rem] bg-primary/10 blur-2xl" />
            <Card className="relative overflow-hidden border-white/60 bg-card/90 shadow-[0_28px_90px_-42px_hsl(var(--primary)/0.42)] backdrop-blur">
              <div className="flex items-center justify-between border-b border-border/70 px-6 py-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">CAMPUS / TODAY</p>
                  <p className="mt-1 text-lg font-semibold">Время открытий</p>
                </div>
                <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
                  <CalendarDays className="size-5" aria-hidden="true" />
                </div>
              </div>
              <CardContent className="space-y-4 p-6">
                <div className="rounded-2xl bg-muted/70 p-5">
                  <div className="flex items-center justify-between">
                    <Badge>Образование</Badge>
                    <span className="text-xs text-muted-foreground">Скоро</span>
                  </div>
                  <div className="mt-8 h-2 w-2/3 rounded-full bg-primary/25" />
                  <div className="mt-2 h-2 w-1/2 rounded-full bg-muted-foreground/15" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-border/70 p-4">
                    <p className="text-2xl font-semibold">01</p>
                    <p className="mt-1 text-xs text-muted-foreground">Место для идей</p>
                  </div>
                  <div className="rounded-2xl border border-border/70 p-4">
                    <p className="text-2xl font-semibold">∞</p>
                    <p className="mt-1 text-xs text-muted-foreground">Возможности</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <div className="absolute -bottom-5 -left-5 hidden rounded-2xl border border-border/70 bg-card px-4 py-3 shadow-card sm:block">
              <p className="text-xs font-semibold">Будь в центре событий</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Всё важное — рядом</p>
            </div>
          </div>
        </div>
      </section>

      <section className="container pb-20 pt-4 sm:pb-24">
        <div className="mb-8 max-w-xl">
          <p className="text-sm font-semibold text-primary">Одно пространство</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Больше, чем просто расписание</h2>
          <p className="mt-3 leading-7 text-muted-foreground">
            Основа CAMPUS спроектирована так, чтобы следующие разделы органично выросли в единую
            систему.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {highlights.map(({ icon: Icon, title, description }) => (
            <Card key={title} className="border-border/70 shadow-card transition-all duration-200 hover:-translate-y-1 hover:shadow-soft">
              <CardContent className="p-6">
                <div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </div>
                <h3 className="mt-5 font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
