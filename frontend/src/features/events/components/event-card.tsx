import { CalendarDays, MapPin, ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent } from '@/shared/ui/card';
import type { CampusEvent, EventCategory } from '@/shared/types/common';
import { formatEventRange } from '@/features/events/date-utils';

const categoryNames: Record<EventCategory, string> = {
  educational: 'Учебные',
  sports: 'Спортивные',
  cultural: 'Культурные',
  career: 'Карьерные',
};

export function EventCard({ event }: { event: CampusEvent }) {
  return (
    <Card className="group flex h-full flex-col overflow-hidden border-border/70 transition-all duration-200 hover:-translate-y-1 hover:border-primary/30 hover:shadow-soft">
      <CardContent className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <Badge variant="secondary">{categoryNames[event.category]}</Badge>
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide text-primary">CAMPUS</span>
        </div>
        <h2 className="mt-4 line-clamp-2 text-lg font-semibold leading-snug tracking-tight sm:text-xl">{event.title}</h2>
        <p className="mt-2 line-clamp-3 flex-1 text-sm leading-6 text-muted-foreground">{event.description}</p>
        <div className="mt-5 space-y-2.5 border-t border-border/70 pt-4 text-sm">
          <p className="flex items-start gap-2 text-foreground/85">
            <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{formatEventRange(event.startsAt, event.endsAt)}</span>
          </p>
          <p className="flex items-start gap-2 text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="line-clamp-2">{event.location}</span>
          </p>
        </div>
        <Link
          to={'/events/' + event.id}
          className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary outline-none transition-colors hover:text-primary/75 focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-ring"
        >
          Подробнее <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  );
}
