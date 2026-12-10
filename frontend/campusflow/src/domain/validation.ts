import { dayCount, isDay } from './dates'
import {
  categories,
  coverLabels,
  DomainError,
  type Category,
  type Cover,
  type EventData,
  type LoginInput,
  type Period,
  type ProfileInput,
  type RegisterInput,
} from './model'

type Fields = Record<string, unknown>
type FieldErrors = Record<string, string>

export function record(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError(400, 'INVALID_BODY', 'Проверьте переданные данные.')
  }
  return value as Fields
}

function raw(fields: Fields, key: string) {
  return typeof fields[key] === 'string' ? fields[key] : ''
}

function text(fields: Fields, key: string) {
  return raw(fields, key).trim()
}

export function isCategory(value: string): value is Category {
  return Object.hasOwn(categories, value)
}

export function isCover(value: string): value is Cover {
  return Object.hasOwn(coverLabels, value)
}

function bounded(errors: FieldErrors, key: string, value: string, min: number, max: number, label: string) {
  if (value.length < min) errors[key] = label
  else if (value.length > max) errors[key] = `Максимум ${max} символов.`
}

function check(errors: FieldErrors) {
  if (Object.keys(errors).length) {
    throw new DomainError(400, 'VALIDATION', 'Проверьте выделенные поля.', errors)
  }
}

function email(fields: Fields, errors: FieldErrors) {
  const value = text(fields, 'email').toLowerCase()
  if (value.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    errors.email = 'Введите адрес в формате name@example.test.'
  }
  return value
}

export function loginInput(value: unknown): LoginInput {
  const fields = record(value)
  const errors: FieldErrors = {}
  const address = email(fields, errors)
  const password = raw(fields, 'password')
  bounded(errors, 'password', password, 1, 128, 'Введите демопароль.')
  check(errors)
  return { email: address, password }
}

export function registerInput(value: unknown): RegisterInput {
  const fields = record(value)
  const errors: FieldErrors = {}
  const address = email(fields, errors)
  const password = raw(fields, 'password')
  const confirmation = raw(fields, 'confirmation')
  const fullName = text(fields, 'fullName')
  const groupId = text(fields, 'groupId')
  bounded(errors, 'fullName', fullName, 2, 100, 'Укажите имя и фамилию.')
  bounded(errors, 'password', password, 12, 128, 'Используйте минимум 12 символов.')
  if (!confirmation || confirmation !== password) errors.confirmation = 'Пароли должны совпадать.'
  if (!groupId) errors.groupId = 'Выберите группу.'
  check(errors)
  return { fullName, groupId, email: address, password, confirmation }
}

export function profileInput(value: unknown): ProfileInput {
  const fields = record(value)
  const errors: FieldErrors = {}
  const fullName = text(fields, 'fullName')
  const address = email(fields, errors)
  bounded(errors, 'fullName', fullName, 2, 100, 'Укажите имя и фамилию.')
  check(errors)
  return { fullName, email: address }
}

function isoInstant(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return false
  const parsed = Date.parse(value)
  return Number.isFinite(parsed)
    && new Date(parsed).toISOString().replace(/\.000Z$/, 'Z') === value.replace(/\.000Z$/, 'Z')
}

export function eventInput(value: unknown): EventData {
  const fields = record(value)
  const errors: FieldErrors = {}
  const title = text(fields, 'title')
  const description = text(fields, 'description')
  const startsAt = text(fields, 'startsAt')
  const endsAt = text(fields, 'endsAt')
  const location = text(fields, 'location')
  const organizerName = text(fields, 'organizerName')
  const category = text(fields, 'category')
  const cover = text(fields, 'cover')
  bounded(errors, 'title', title, 3, 100, 'Введите название события.')
  bounded(errors, 'description', description, 12, 1800, 'Добавьте описание от 12 символов.')
  bounded(errors, 'location', location, 2, 100, 'Укажите место проведения.')
  bounded(errors, 'organizerName', organizerName, 2, 100, 'Укажите организатора.')
  if (!isoInstant(startsAt)) errors.startsAt = 'Укажите корректные дату и время начала.'
  if (endsAt && (!isoInstant(endsAt) || Date.parse(endsAt) <= Date.parse(startsAt))) {
    errors.endsAt = 'Окончание должно быть позже начала.'
  }
  if (!isCategory(category)) errors.category = 'Выберите категорию.'
  if (!isCover(cover)) errors.cover = 'Выберите постер.'
  check(errors)
  return {
    title, description, startsAt, endsAt: endsAt || undefined, location, organizerName,
    category: category as Category, cover: cover as Cover,
  }
}

export function periodInput(value: unknown): Period {
  const fields = record(value)
  const from = text(fields, 'from')
  const to = text(fields, 'to')
  const category = text(fields, 'category')
  if (!isDay(from) || !isDay(to) || from > to || dayCount(from, to) > 366) {
    throw new DomainError(400, 'INVALID_PERIOD', 'Выберите корректный период до 366 дней.')
  }
  if (category && !isCategory(category)) {
    throw new DomainError(400, 'INVALID_CATEGORY', 'Выберите категорию из списка.')
  }
  return { from, to, category: isCategory(category) ? category : undefined }
}
