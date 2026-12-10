export type PageMetadata = {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

export type PaginatedResponse<T> = {
  data: T[]
  pagination?: Partial<PageMetadata>
}

const DEFAULT_MAX_PAGES = 1000

function invalidPagination(message: string): never {
  throw new Error(`Не удалось полностью загрузить список: некорректная пагинация (${message}).`)
}

function validatePage<T>(
  response: PaginatedResponse<T> | undefined,
  requestedPage: number,
): PageMetadata {
  if (!response || !Array.isArray(response.data) || !response.pagination) {
    return invalidPagination('сервер не вернул данные или метаданные страниц')
  }

  const { page, pageSize, totalItems, totalPages } = response.pagination
  if (typeof page !== 'number' || !Number.isSafeInteger(page) || page !== requestedPage) {
    return invalidPagination(`ожидалась страница ${requestedPage}, получена ${String(page)}`)
  }
  if (typeof pageSize !== 'number' || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return invalidPagination(`недопустимый pageSize: ${String(pageSize)}`)
  }
  if (typeof totalItems !== 'number' || !Number.isSafeInteger(totalItems) || totalItems < 0) {
    return invalidPagination(`недопустимый totalItems: ${String(totalItems)}`)
  }
  if (typeof totalPages !== 'number' || !Number.isSafeInteger(totalPages) || totalPages < 0) {
    return invalidPagination(`недопустимый totalPages: ${String(totalPages)}`)
  }

  const expectedPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize)
  if (totalPages !== expectedPages) {
    return invalidPagination(`totalPages=${totalPages}, ожидается ${expectedPages}`)
  }
  if (totalPages > 0 && requestedPage > totalPages) {
    return invalidPagination(`страница ${requestedPage} выходит за totalPages=${totalPages}`)
  }
  if (response.data.length > pageSize) {
    return invalidPagination(`страница содержит больше pageSize (${pageSize}) записей`)
  }
  if (totalItems === 0 && response.data.length !== 0) {
    return invalidPagination('пустой список содержит записи')
  }
  if (totalItems > 0 && response.data.length === 0) {
    return invalidPagination(`страница ${requestedPage} пуста при totalItems=${totalItems}`)
  }

  return { page, pageSize, totalItems, totalPages }
}

/**
 * Loads one paginated endpoint sequentially, trusting only its pagination
 * metadata. It fails instead of returning a partial list when metadata is
 * missing, inconsistent, truncated, or exceeds the safety limit.
 */
export async function fetchAllPages<T>(
  loadPage: (page: number) => Promise<PaginatedResponse<T> | undefined>,
  getKey: (item: T) => string,
  maxPages = DEFAULT_MAX_PAGES,
): Promise<T[]> {
  if (!Number.isSafeInteger(maxPages) || maxPages < 1) {
    throw new Error('Лимит загрузки страниц должен быть положительным целым числом.')
  }

  const first = await loadPage(1)
  const firstMeta = validatePage(first, 1)
  if (firstMeta.totalPages > maxPages) {
    throw new Error(
      `Не удалось полностью загрузить список: найдено страниц ${firstMeta.totalPages}, лимит ${maxPages}.`,
    )
  }
  if (firstMeta.totalPages === 0) return []

  const items: T[] = []
  const keys = new Set<string>()

  for (let page = 1; page <= firstMeta.totalPages; page += 1) {
    const response = page === 1 ? first : await loadPage(page)
    const metadata = validatePage(response, page)
    if (
      metadata.pageSize !== firstMeta.pageSize
      || metadata.totalItems !== firstMeta.totalItems
      || metadata.totalPages !== firstMeta.totalPages
    ) {
      return invalidPagination('метаданные изменились во время загрузки')
    }

    for (const item of response!.data) {
      const key = getKey(item)
      if (typeof key !== 'string' || key.length === 0) {
        return invalidPagination('запись не содержит уникальный идентификатор')
      }
      if (!keys.has(key)) {
        keys.add(key)
        items.push(item)
      }
    }
  }

  if (items.length !== firstMeta.totalItems) {
    return invalidPagination(
      `получено уникальных записей ${items.length} из ${firstMeta.totalItems}`,
    )
  }

  return items
}
