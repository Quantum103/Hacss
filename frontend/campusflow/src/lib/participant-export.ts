export type ParticipantExportFilters = {
  status: 'active' | 'cancelled' | ''
  search: string
  group: string
  sort: 'name' | 'date'
}

export function buildParticipantsExportQuery(filters: ParticipantExportFilters): string {
  const query = new URLSearchParams()
  query.set('status', filters.status || 'all')

  const search = filters.search.trim()
  if (search) query.set('search', search)
  if (filters.group) query.set('group', filters.group)
  query.set('sort', filters.sort)

  return query.toString()
}
