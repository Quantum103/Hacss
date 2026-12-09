import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { EventCategory } from '@/shared/types/common';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export type EventFilterValues = {
  category: EventCategory | '';
  sort: 'startsAt' | 'createdAt';
  order: 'asc' | 'desc';
};

type EventFiltersProps = {
  search: string;
  values: EventFilterValues;
  onSearchChange: (value: string) => void;
  onChange: (values: EventFilterValues) => void;
  onReset: () => void;
};

export function EventFilters({ search, values, onSearchChange, onChange, onReset }: EventFiltersProps) {
  return (
    <div className="rounded-2xl border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(170px,0.7fr)_minmax(170px,0.7fr)_auto]">
        <label className="relative block">
          <span className="sr-only">Поиск по названию и описанию</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder="Найти мероприятие…" className="pl-10" />
        </label>
        <label className="block">
          <span className="sr-only">Категория</span>
          <select
            value={values.category}
            onChange={(event) => onChange({ ...values, category: event.target.value as EventCategory | '' })}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Все категории</option>
            <option value="educational">Учебные</option>
            <option value="sports">Спортивные</option>
            <option value="cultural">Культурные</option>
            <option value="career">Карьерные</option>
          </select>
        </label>
        <label className="block">
          <span className="sr-only">Сортировка</span>
          <select
            value={values.sort + ':' + values.order}
            onChange={(event) => {
              const [sort, order] = event.target.value.split(':') as ['startsAt' | 'createdAt', 'asc' | 'desc'];
              onChange({ ...values, sort, order });
            }}
            className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="startsAt:asc">Сначала ближайшие</option>
            <option value="startsAt:desc">Сначала поздние</option>
            <option value="createdAt:desc">Сначала новые</option>
            <option value="createdAt:asc">Сначала старые</option>
          </select>
        </label>
        <Button type="button" variant="outline" onClick={onReset} className="gap-2">
          <X className="size-4" aria-hidden="true" /> Сбросить
        </Button>
      </div>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
        Поиск, категория и период применяются одновременно.
      </p>
    </div>
  );
}
