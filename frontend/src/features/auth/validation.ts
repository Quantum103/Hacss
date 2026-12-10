import type { ApiError } from '@/shared/api/errors';
import type { RegisterPayload } from '@/features/auth/auth-session';

export type RegistrationValues = RegisterPayload & {
  passwordConfirmation: string;
};

export type LoginValues = {
  email: string;
  password: string;
};

export type RegistrationField = keyof RegistrationValues;
export type LoginField = keyof LoginValues;
export type FieldErrors<T extends string> = Partial<Record<T, string>>;

function characterCount(value: string): number {
  return Array.from(value).length;
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

export function validateRegistration(
  values: RegistrationValues,
): FieldErrors<RegistrationField> {
  const errors: FieldErrors<RegistrationField> = {};
  const fullName = values.fullName.trim();
  const group = values.group.trim();
  const email = values.email.trim();

  if (characterCount(fullName) < 1 || characterCount(fullName) > 120) {
    errors.fullName = 'Введите ФИО длиной от 1 до 120 символов.';
  }
  if (characterCount(group) < 1 || characterCount(group) > 120) {
    errors.group = 'Введите номер группы, указанный администратором.';
  }
  if (!isValidEmail(email)) {
    errors.email = 'Введите корректный email.';
  }
  const passwordLength = characterCount(values.password);
  if (passwordLength < 12 || passwordLength > 128) {
    errors.password = 'Пароль должен содержать от 12 до 128 символов.';
  }
  if (values.passwordConfirmation.length === 0) {
    errors.passwordConfirmation = 'Повторите пароль.';
  } else if (values.password !== values.passwordConfirmation) {
    errors.passwordConfirmation = 'Пароли не совпадают.';
  }

  return errors;
}

export function validateLogin(values: LoginValues): FieldErrors<LoginField> {
  const errors: FieldErrors<LoginField> = {};
  const identifier = values.email.trim();
  if (!identifier || (!isValidEmail(identifier) && characterCount(identifier) > 120)) {
    errors.email = 'Введите email или ФИО куратора.';
  }
  if (values.password.length === 0) {
    errors.password = 'Введите пароль.';
  } else if (characterCount(values.password) > 128) {
    errors.password = 'Пароль не должен превышать 128 символов.';
  }
  return errors;
}

export function toRegisterPayload(values: RegistrationValues): RegisterPayload {
  return {
    fullName: values.fullName.trim(),
    group: values.group.trim(),
    email: values.email.trim().toLowerCase(),
    password: values.password,
  };
}

export function serverFieldErrors<T extends string>(
  error: unknown,
  fields: readonly T[],
): FieldErrors<T> {
  if (!(error instanceof Error) || !('details' in error)) return {};
  const details = (error as ApiError).details;
  if (!details || typeof details !== 'object' || !('fields' in details)) return {};
  const serverFields = details.fields;
  if (!serverFields || typeof serverFields !== 'object') return {};

  const errors: FieldErrors<T> = {};
  for (const field of fields) {
    const message = (serverFields as Record<string, unknown>)[field];
    if (typeof message === 'string') errors[field] = message;
  }
  return errors;
}
