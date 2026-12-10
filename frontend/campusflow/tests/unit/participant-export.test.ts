import { describe, expect, it } from 'vitest'
import { buildParticipantsExportQuery } from '../../src/lib/participant-export'

describe('Параметры CSV-экспорта участников', () => {
  it('передаёт статус, поиск по ФИО, группу и сортировку', () => {
    const query = new URLSearchParams(buildParticipantsExportQuery({
      status: 'active',
      search: '  Иван Иванов  ',
      group: 'ИС-21',
      sort: 'date',
    }))

    expect(query.get('status')).toBe('active')
    expect(query.get('search')).toBe('Иван Иванов')
    expect(query.get('group')).toBe('ИС-21')
    expect(query.get('sort')).toBe('date')
  })

  it('поддерживает отменённые регистрации', () => {
    const query = new URLSearchParams(buildParticipantsExportQuery({
      status: 'cancelled',
      search: '',
      group: '',
      sort: 'name',
    }))

    expect(query.get('status')).toBe('cancelled')
    expect(query.has('search')).toBe(false)
    expect(query.has('group')).toBe(false)
    expect(query.get('sort')).toBe('name')
  })

  it('явно запрашивает все статусы и не отправляет пустые фильтры', () => {
    const query = new URLSearchParams(buildParticipantsExportQuery({
      status: '',
      search: '   ',
      group: '',
      sort: 'name',
    }))

    expect(query.get('status')).toBe('all')
    expect(query.has('search')).toBe(false)
    expect(query.has('group')).toBe(false)
  })

  it('корректно кодирует специальные символы в значениях фильтров', () => {
    const query = buildParticipantsExportQuery({
      status: 'active',
      search: 'Иван, "Иваныч"',
      group: 'ИС;21',
      sort: 'name',
    })

    expect(query).toContain('search=')
    expect(query).toContain('group=')
    expect(new URLSearchParams(query).get('search')).toBe('Иван, "Иваныч"')
    expect(new URLSearchParams(query).get('group')).toBe('ИС;21')
  })
})
