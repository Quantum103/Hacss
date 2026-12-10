import { describe, expect, it, vi } from 'vitest'
import { fetchAllPages, type PaginatedResponse } from '../../src/lib/page-loader'

type Item = { id: string; value: number }

function makeResponse(items: Item[], page: number, pageSize: number): PaginatedResponse<Item> {
  const totalPages = items.length === 0 ? 0 : Math.ceil(items.length / pageSize)
  return {
    data: items.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, totalItems: items.length, totalPages },
  }
}

describe('Последовательная загрузка страниц', () => {
  it('возвращает одну страницу и не запрашивает следующую без необходимости', async () => {
    const items = [{ id: 'a', value: 1 }, { id: 'b', value: 2 }]
    const loadPage = vi.fn(async (page: number) => makeResponse(items, page, 100))

    await expect(fetchAllPages(loadPage, (item) => item.id)).resolves.toEqual(items)
    expect(loadPage.mock.calls.map(([page]) => page)).toEqual([1])
  })

  it('загружает страницы последовательно и учитывает неполную последнюю страницу', async () => {
    const items = Array.from({ length: 4 }, (_, index) => ({ id: String(index), value: index }))
    const loadPage = vi.fn(async (page: number) => makeResponse(items, page, 3))

    await expect(fetchAllPages(loadPage, (item) => item.id)).resolves.toEqual(items)
    expect(loadPage.mock.calls.map(([page]) => page)).toEqual([1, 2])
  })

  it('поддерживает более 100 записей и запрашивает все фактические страницы', async () => {
    const items = Array.from({ length: 245 }, (_, index) => ({ id: String(index), value: index }))
    const loadPage = vi.fn(async (page: number) => makeResponse(items, page, 100))

    const result = await fetchAllPages(loadPage, (item) => item.id)
    expect(result).toHaveLength(245)
    expect(loadPage.mock.calls.map(([page]) => page)).toEqual([1, 2, 3])
  })

  it('корректно завершает работу для пустого списка', async () => {
    const loadPage = vi.fn(async (page: number) => makeResponse([], page, 100))

    await expect(fetchAllPages(loadPage, (item) => item.id)).resolves.toEqual([])
    expect(loadPage).toHaveBeenCalledTimes(1)
  })

  it('останавливается с ошибкой при пустой промежуточной странице', async () => {
    const loadPage = vi.fn(async (page: number) => page === 1
      ? { data: [{ id: 'a', value: 1 }], pagination: { page: 1, pageSize: 1, totalItems: 2, totalPages: 2 } }
      : { data: [], pagination: { page: 2, pageSize: 1, totalItems: 2, totalPages: 2 } })

    await expect(fetchAllPages(loadPage, (item) => item.id)).rejects.toThrow('страница 2 пуста')
    expect(loadPage.mock.calls.map(([page]) => page)).toEqual([1, 2])
  })

  it('не возвращает неполный результат при ошибке промежуточного запроса', async () => {
    const loadPage = vi.fn(async (page: number) => {
      if (page === 2) throw new Error('network failure')
      return { data: [{ id: 'a', value: 1 }], pagination: { page: 1, pageSize: 1, totalItems: 2, totalPages: 2 } }
    })

    await expect(fetchAllPages(loadPage, (item) => item.id)).rejects.toThrow('network failure')
    expect(loadPage.mock.calls.map(([page]) => page)).toEqual([1, 2])
  })

  it('отвергает отсутствующие или противоречивые метаданные пагинации', async () => {
    await expect(fetchAllPages(async () => ({ data: [{ id: 'a', value: 1 }] }), (item) => item.id))
      .rejects.toThrow('метаданные страниц')
    await expect(fetchAllPages(async () => ({
      data: [{ id: 'a', value: 1 }],
      pagination: { page: 1, pageSize: 1, totalItems: 3, totalPages: 1 },
    }), (item) => item.id)).rejects.toThrow('totalPages')
  })

  it('защищает от повторяющихся записей между страницами', async () => {
    const loadPage = vi.fn(async (page: number) => page === 1
      ? { data: [{ id: 'a', value: 1 }, { id: 'b', value: 2 }], pagination: { page: 1, pageSize: 2, totalItems: 4, totalPages: 2 } }
      : { data: [{ id: 'b', value: 2 }, { id: 'c', value: 3 }], pagination: { page: 2, pageSize: 2, totalItems: 4, totalPages: 2 } })

    await expect(fetchAllPages(loadPage, (item) => item.id)).rejects.toThrow('уникальных записей 3 из 4')
  })

  it('не начинает сотни или тысячи запросов при ошибочном totalPages', async () => {
    const loadPage = vi.fn(async () => ({
      data: [{ id: 'a', value: 1 }],
      pagination: { page: 1, pageSize: 1, totalItems: 1001, totalPages: 1001 },
    }))

    await expect(fetchAllPages(loadPage, (item) => item.id)).rejects.toThrow('лимит 1000')
    expect(loadPage).toHaveBeenCalledTimes(1)
  })

  it('отвергает номер страницы, не совпадающий с запрошенным', async () => {
    const loadPage = vi.fn(async () => ({
      data: [{ id: 'a', value: 1 }],
      pagination: { page: 1, pageSize: 1, totalItems: 2, totalPages: 2 },
    }))

    await expect(fetchAllPages(loadPage, (item) => item.id)).rejects.toThrow('ожидалась страница 2')
  })
})
