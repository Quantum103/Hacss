import { createSeed, type DemoState } from './seed'

const storeName = 'demo'
const stateKey = 'state'

export interface Repository {
  read(): Promise<DemoState>
  change<T>(update: (state: DemoState) => T): Promise<T>
}

export function createRepository(
  name = 'campusflow-demo',
  now: () => Date = () => new Date(),
): Repository {
  let connection: Promise<IDBDatabase> | undefined

  function open() {
    if (connection) return connection
    const promise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName).put(createSeed(now()), stateKey)
        }
      }
      request.onsuccess = () => {
        const database = request.result
        database.onversionchange = () => {
          database.close()
          connection = undefined
        }
        resolve(database)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Закройте другую вкладку CampusFlow и повторите.'))
    })
    connection = promise.catch((error: unknown) => {
      connection = undefined
      throw error
    })
    return connection
  }

  async function transaction<T>(mode: IDBTransactionMode, update: (state: DemoState) => T) {
    const database = await open()
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode)
      const store = transaction.objectStore(storeName)
      const request = store.get(stateKey)
      let result: T
      request.onsuccess = () => {
        try {
          const state = (request.result as DemoState | undefined) ?? createSeed(now())
          result = update(state)
          if (mode === 'readwrite') store.put(state, stateKey)
        } catch (error) {
          reject(error)
          transaction.abort()
        }
      }
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = () => reject(transaction.error ?? request.error)
      transaction.onabort = () => reject(transaction.error ?? new Error('Изменение не сохранено.'))
    })
  }

  return {
    read: () => transaction('readonly', (state) => state),
    change: (update) => transaction('readwrite', update),
  }
}
